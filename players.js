// SPDX-License-Identifier: GPL-2.0-or-later
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

const ROOT = 'org.mpris.MediaPlayer2';
const PATH = '/org/mpris/MediaPlayer2';
const DBUS = 'org.freedesktop.DBus';

function normalize(value) {
    return typeof value === 'string' ? value.trim().toLowerCase().replace(/\.desktop$/, '') : '';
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
            if (!player || property(player, 'CanControl') !== true)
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

    // A preview can disappear while the relative seek is waiting for Position.
    // Keep the request with its player, shared by all previews of that player.
    seek(player, track, target) {
        const entry = this.entries.get(player.g_name);
        if (entry?.player !== player || property(player, 'CanSeek') !== true)
            return;
        const info = playbackInfo(property(player, 'Metadata'));
        if (info.track !== track)
            return;

        const seek = {track, target, started: null};
        entry.seek = seek;
        if (!info.relative) {
            seek.started = GLib.get_monotonic_time();
            command(player, 'SetPosition', new GLib.Variant('(ox)', [track, target]));
            return;
        }

        readPosition(player, this.cancel, position => {
            if (this.entries.get(player.g_name) !== entry || entry.seek !== seek)
                return;
            if (!Number.isSafeInteger(position) || position < 0 ||
                property(player, 'CanSeek') !== true ||
                playbackInfo(property(player, 'Metadata')).track !== track) {
                entry.seek = null;
                return;
            }
            seek.started = GLib.get_monotonic_time();
            command(player, 'Seek', new GLib.Variant('(x)', [target - position]));
        });
    }

    displayPosition(player, track, position) {
        const entry = this.entries.get(player.g_name);
        const seek = entry?.seek;
        if (entry?.player !== player || !seek || seek.track !== track)
            return position;
        if (seek.started === null)
            return seek.target;

        // Some players briefly report the old position even after replying.
        const age = GLib.get_monotonic_time() - seek.started;
        if (age < 2_500_000 && Math.abs(position - seek.target) > age + 500_000)
            return seek.target;
        entry.seek = null;
        return position;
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

function asyncCall(source, method, ...args) {
    return new Promise((resolve, reject) => {
        source[method + '_async'](...args, (_, result) => {
            try {
                resolve(source[method + '_finish'](result));
            } catch (error) {
                reject(error);
            }
        });
    });
}

export function playbackInfo(metadata) {
    const value = key => metadata?.[key]?.deepUnpack();
    const length = value('mpris:length');
    const id = value('mpris:trackid');
    const relative = typeof id !== 'string' || !GLib.Variant.is_object_path(id) ||
        id === '/org/mpris/MediaPlayer2/TrackList/NoTrack';
    const title = value('xesam:title');
    const url = value('xesam:url');
    const path = typeof url === 'string' && url.startsWith('file:///') ?
        Gio.File.new_for_uri(url).get_path() : null;
    return {
        length: Number.isSafeInteger(length) && length > 0 ? length : null,
        // A remote stream may share a title with an unrelated open file.
        probeTitle: (!url || path) && typeof title === 'string' ? title : null,
        path, relative,
        track: relative ? JSON.stringify([url, title, value('xesam:artist'), length]) : id,
    };
}

export function controlState(player) {
    const playing = property(player, 'PlaybackStatus') === 'Playing';
    return {
        player,
        ...playbackInfo(property(player, 'Metadata')),
        playing,
        previous: property(player, 'CanGoPrevious') === true,
        toggle: property(player, playing ? 'CanPause' : 'CanPlay') === true,
        next: property(player, 'CanGoNext') === true,
        seekable: property(player, 'CanSeek') === true,
    };
}

// Flatpak's D-Bus owner can be a proxy. Only probe files open in the window
// process, using the local URL or title for matching, never as ffprobe input.
export async function localDuration(pid, title, path, cancel) {
    if (!(pid > 0) || !(title || path))
        return null;
    const directory = Gio.File.new_for_path(`/proc/${pid}/fd`);
    const files = await asyncCall(directory, 'enumerate_children',
        'standard::name,standard::symlink-target', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS,
        GLib.PRIORITY_LOW, cancel);
    try {
        for (;;) {
            const batch = await asyncCall(files, 'next_files', 64, GLib.PRIORITY_LOW, cancel);
            if (!batch.length)
                return null;
            for (const info of batch) {
                const target = info.get_symlink_target();
                if (!/\.(flac|mp3|ogg|opus|m4a|wav|aac|oga|wma|ape|wv|mp4|mkv|webm|mov|avi|m4v|ogv|mpeg|mpg)$/i.test(target))
                    continue;
                const matchesPath = path && target === path;
                if (!matchesPath && (!title || (path && !target.startsWith('/run/flatpak/doc/'))))
                    continue;
                const probe = Gio.Subprocess.new(['ffprobe', '-v', 'error',
                    '-protocol_whitelist', 'file', '-show_entries',
                    'format=duration:format_tags=title', '-of', 'json',
                    files.get_child(info).get_path()],
                Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
                const timeout = GLib.timeout_add(GLib.PRIORITY_LOW, 2000, () => {
                    probe.force_exit();
                    return GLib.SOURCE_CONTINUE;
                });
                try {
                    const [, output] = await asyncCall(probe, 'communicate_utf8', null, cancel);
                    if (!probe.get_successful())
                        continue;
                    const {format} = JSON.parse(output);
                    const tags = format?.tags ?? {};
                    const duration = Math.round(Number(format?.duration) * 1e6);
                    if ((matchesPath || (tags.title ?? tags.TITLE) === title) &&
                        Number.isSafeInteger(duration) && duration > 0)
                        return duration;
                } finally {
                    GLib.Source.remove(timeout);
                    if (cancel.is_cancelled())
                        probe.force_exit();
                }
            }
        }
    } finally {
        await asyncCall(files, 'close', GLib.PRIORITY_LOW, null);
    }
}
