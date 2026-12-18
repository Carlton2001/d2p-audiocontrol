// SPDX-License-Identifier: GPL-2.0-or-later
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

const ROOT = 'org.mpris.MediaPlayer2';
const PATH = '/org/mpris/MediaPlayer2';
const DBUS = 'org.freedesktop.DBus';

function normalize(value) {
    return value?.trim().toLowerCase().replace(/\.desktop$/, '');
}

// Compare whole names only. Avoid generic suffixes such as com.vendor.Player.
function shortName(id) {
    const parts = id.split('.');
    const token = (parts.length >= 3 ? parts.at(-1) : id).replace(/[ _-]/g, '');
    return /^(player|browser|music|video|audio|app|media|web|audioplayer|videoplayer|mediaplayer|musicplayer|electron|unknown)$/.test(token)
        ? '' : token;
}

function score(entry, ids, names, pid) {
    if (pid > 0 && entry.pid === pid)
        return 5;
    if (entry.id && ids.includes(entry.id))
        return 4;
    if (entry.identity && names.has(shortName(entry.identity)))
        return 3;
    if (entry.id && names.has(shortName(entry.id)))
        return 2;
    if (entry.service && (ids.includes(entry.service) || names.has(shortName(entry.service))))
        return 1;
    return 0;
}

function proxy(bus, name, iface, cancel) {
    return new Promise((resolve, reject) => {
        Gio.DBusProxy.new(bus, Gio.DBusProxyFlags.DO_NOT_AUTO_START, null,
            name, PATH, iface, cancel, (_, result) => {
                try {
                    resolve(Gio.DBusProxy.new_finish(result));
                } catch (error) {
                    reject(error);
                }
            });
    });
}

export function property(player, key) {
    return player.get_cached_property(key)?.deepUnpack();
}

export function clockTime(microseconds) {
    const seconds = Math.floor(microseconds / 1e6);
    const minutes = Math.floor(seconds / 60);
    const pad = n => String(n).padStart(2, '0');
    const prefix = minutes >= 60 ? Math.floor(minutes / 60) + ':' + pad(minutes % 60) : minutes;
    return prefix + ':' + pad(seconds % 60);
}

export function readPosition(player, cancel, done) {
    // MPRIS does not emit PropertiesChanged as playback advances.
    player.call('org.freedesktop.DBus.Properties.Get',
        new GLib.Variant('(ss)', [ROOT + '.Player', 'Position']),
        Gio.DBusCallFlags.NO_AUTO_START, 2000, cancel, (source, result) => {
            let position;
            try {
                position = source.call_finish(result).deepUnpack()[0].deepUnpack();
            } catch {
                // Some streams have a duration but no readable position.
            }
            if (!cancel.is_cancelled())
                done(position);
        });
}

export function command(player, method, params = null) {
    player.call(method, params, Gio.DBusCallFlags.NO_AUTO_START, 3000, null,
        (source, result) => {
            try {
                source.call_finish(result);
            } catch (error) {
                console.warn(`MPRIS ${method}: ${error.message}`);
            }
        });
}

export class Players {
    constructor(changed) {
        this.bus = Gio.DBus.session;
        this.changed = changed;
        this.entries = new Map();
        this.cancel = new Gio.Cancellable();
        this.watch = this.bus.signal_subscribe(DBUS, DBUS, 'NameOwnerChanged',
            '/org/freedesktop/DBus', null, Gio.DBusSignalFlags.NONE,
            (_, sender, path, iface, signal, params) => {
                const [name, , owner] = params.deepUnpack();
                if (!name.startsWith(ROOT + '.'))
                    return;
                this.remove(name);
                if (owner)
                    this.add(name);
                this.changed();
            });
        this.bus.call(DBUS, '/org/freedesktop/DBus', DBUS, 'ListNames', null,
            null, Gio.DBusCallFlags.NONE, 3000, this.cancel, (source, result) => {
                try {
                    const [names] = source.call_finish(result).deepUnpack();
                    if (this.cancel.is_cancelled())
                        return;
                    for (const name of names) {
                        if (name.startsWith(ROOT + '.') && !this.entries.has(name))
                            this.add(name);
                    }
                } catch (error) {
                    if (!this.cancel.is_cancelled())
                        console.warn(error);
                }
            });
    }

    async add(name) {
        const entry = {};
        this.entries.set(name, entry);
        try {
            const [root, player] = await Promise.all([
                proxy(this.bus, name, ROOT, this.cancel),
                proxy(this.bus, name, ROOT + '.Player', this.cancel),
            ]);
            if (this.entries.get(name) !== entry || !player.g_name_owner)
                return;
            entry.id = normalize(property(root, 'DesktopEntry'));
            entry.identity = normalize(property(root, 'Identity'));
            entry.service = normalize(name.slice(ROOT.length + 1)
                .replace(/\.(?:instance|pid)?[\d_-]+$/i, ''));
            entry.player = player;
            entry.signal = player.connect('g-properties-changed', this.changed);
            // The unique owner avoids matching a replacement process after a restart.
            this.bus.call(DBUS, '/org/freedesktop/DBus', DBUS, 'GetConnectionUnixProcessID',
                new GLib.Variant('(s)', [player.g_name_owner]), null,
                Gio.DBusCallFlags.NONE, 3000, this.cancel, (source, result) => {
                    try {
                        [entry.pid] = source.call_finish(result).deepUnpack();
                    } catch {
                        // The bus may hide process IDs or the player may have exited.
                        return;
                    }
                    if (this.entries.get(name) === entry)
                        this.changed();
                });
            this.changed();
        } catch (error) {
            if (!this.cancel.is_cancelled())
                console.warn(error);
        }
    }

    find(windowIds, appName, pid) {
        const ids = windowIds.map(normalize).filter(Boolean);
        const names = new Set([...ids, normalize(appName)].filter(Boolean).map(shortName));
        names.delete('');
        let match = null;
        let best = 0;
        for (const entry of this.entries.values()) {
            const {player} = entry;
            if (!player || !property(player, 'CanControl'))
                continue;
            const rank = score(entry, ids, names, pid);
            if (!rank)
                continue;
            const priority = rank * 2 + Number(property(player, 'PlaybackStatus') === 'Playing');
            if (priority > best) {
                best = priority;
                match = player;
            }
        }
        return match;
    }

    remove(name) {
        const entry = this.entries.get(name);
        if (entry?.signal)
            entry.player.disconnect(entry.signal);
        this.entries.delete(name);
    }

    destroy() {
        this.bus.signal_unsubscribe(this.watch);
        this.cancel.cancel();
        for (const name of this.entries.keys())
            this.remove(name);
    }
}
