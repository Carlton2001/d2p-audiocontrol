import {Players, playbackInfo} from '../players.js';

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
