import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {Players, controlState, playbackInfo} from '../players.js';

function entry(fields, playing = false, controllable = true) {
    const props = {CanControl: controllable, PlaybackStatus: playing ? 'Playing' : 'Paused'};
    return {...fields, player: {get_cached_property: key => ({deepUnpack: () => props[key]})}};
}

const firefox = entry({id: 'firefox', pid: 101});
const other = entry({id: 'firefox', pid: 102}, true);
const vlc = entry({service: 'vlc'});
const audio = entry({identity: 'audio player', id: 'org.gnome.decibels'});
const custom = entry({identity: 'example music'});
const brave = entry({id: 'brave-browser', pid: 104});
const gapless = entry({id: 'com.github.neithern.g4music', identity: 'gapless'});
const soliton = entry({id: 'io.github.carlton2001.soliton'});
const disabled = entry({id: 'disabled', pid: 123}, true, false);
const players = Object.create(Players.prototype);
players.entries = [firefox, other, vlc, audio, custom, brave, gapless, soliton, disabled, {}];

function check(expected, id, name, pid) {
    const actual = players.find([id, null], name, pid);
    if (actual !== (expected?.player ?? null))
        throw new Error(`Correspondance inattendue pour ${id} / ${name} / ${pid}`);
}

check(other, 'org.mozilla.firefox.desktop');
check(firefox, 'Firefox', null, 101);
check(firefox, null, null, 101);
check(vlc, 'org.videolan.VLC.desktop');
check(audio, 'decibels');
check(custom, null, 'Example Music');
check(null, 'com.brave.Browser.desktop');
check(brave, 'com.brave.Browser.desktop', null, 104);
check(gapless, 'com.github.neithern.g4music.desktop');
check(soliton, 'io.github.Carlton2001.Soliton.desktop');
check(null, 'disabled', null, 123);
check(null, 'org.example.Player', 'Audio Player');
check(null, 'firefox-helper');
check(null, null, null, 0);
print('14 tests de correspondance réussis');

for (const [id, length, relative, duration] of [
    ['/track/1', 123, false, 123],
    ['/track/1', 0, false, null],
    [undefined, 123, true, 123],
    ['invalid', -1, true, null],
    ['/org/mpris/MediaPlayer2/TrackList/NoTrack', undefined, true, null],
]) {
    const info = playbackInfo({
        'mpris:trackid': {deepUnpack: () => id},
        'mpris:length': {deepUnpack: () => length},
    });
    if (info.relative !== relative || info.length !== duration || (!relative && info.track !== id))
        throw new Error(`Métadonnées mal interprétées pour ${id} / ${length}`);
}
print('5 tests de progression réussis');

const metadata = {'xesam:title': new GLib.Variant('s', 'Test')};
if (playbackInfo(metadata).probeTitle !== 'Test')
    throw new Error('Recherche par titre impossible sans URL');
metadata['xesam:url'] = new GLib.Variant('s', 'https://example.org/stream');
if (playbackInfo(metadata).probeTitle || playbackInfo(metadata).path)
    throw new Error('Recherche locale pour un flux distant');
metadata['xesam:url'] = new GLib.Variant('s', 'file:///tmp/Un%20test.mp3');
if (playbackInfo(metadata).path !== '/tmp/Un test.mp3')
    throw new Error('Chemin local mal décodé');
print('3 tests de sélection des fichiers locaux réussis');

// Delay Position replies to exercise races between previews without a live player.
const replies = [];
const commands = [];
const props = {
    Metadata: new GLib.Variant('a{sv}', metadata),
    CanPlay: new GLib.Variant('b', true),
    CanSeek: new GLib.Variant('b', true),
};
const player = {
    g_name: 'org.mpris.MediaPlayer2.Test',
    get_cached_property: key => props[key],
    call(method, params, flags, timeout, cancel, done) {
        if (method === 'org.freedesktop.DBus.Properties.Get')
            replies.push(position => done(this, new GLib.Variant('(v)', [new GLib.Variant('x', position)])));
        else
            commands.push([method, ...params.deepUnpack()]);
    },
    call_finish: result => result,
};
players.entries = new Map([[player.g_name, {player}]]);
players.cancel = new Gio.Cancellable();
const state = controlState(player);
props.Volume = new GLib.Variant('d', 0.3);
const updated = controlState(player);
if (!state.toggle || Object.keys(updated).some(key => state[key] !== updated[key]))
    throw new Error('Le volume modifie les commandes');
props.PlaybackStatus = new GLib.Variant('s', 'Playing');
if (controlState(player).toggle)
    throw new Error('Pause proposée sans CanPause');

players.seek(player, state.track, 10e6);
players.seek(player, state.track, 20e6);
if (players.displayPosition(player, state.track, 5e6) !== 20e6)
    throw new Error('Cible relative perdue pendant la lecture de Position');
replies.pop()(25e6);
replies.pop()(5e6);
if (players.displayPosition(player, state.track, 25e6) !== 20e6 ||
    players.displayPosition(player, state.track, 20e6) !== 20e6 ||
    players.displayPosition(player, state.track, 30e6) !== 30e6)
    throw new Error('Mauvaise synchronisation de la position');

players.seek(player, state.track, 40e6);
metadata['mpris:trackid'] = new GLib.Variant('o', '/track/2');
props.Metadata = new GLib.Variant('a{sv}', metadata);
replies.pop()(10e6);
players.seek(player, state.track, 50e6);
players.seek(player, '/track/2', 60e6);
props.CanSeek = new GLib.Variant('b', false);
players.seek(player, '/track/2', 70e6);
if (replies.length || JSON.stringify(commands) !==
    JSON.stringify([['Seek', -5e6], ['SetPosition', '/track/2', 60e6]]))
    throw new Error('Commandes de déplacement inattendues : ' + JSON.stringify(commands));
print('Tests des commandes et des déplacements concurrents réussis');
