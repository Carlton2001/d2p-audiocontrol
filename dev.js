// Loaded explicitly from Looking Glass. Never included in the extension archive.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const dir = Gio.File.new_for_uri(import.meta.url).get_parent().get_child('.reload');
const uuid = 'd2p-audiocontrol@carlton2001.github.io';
let session;

export async function start() {
    if (session)
        return session.reload();

    const extension = Main.extensionManager.lookup(uuid);
    const original = extension?.stateObj;
    if (!original?._state || !extension.stylesheet)
        throw new Error('Active d’abord Dash to Panel Audio Control.');

    const monitor = dir.monitor_directory(Gio.FileMonitorFlags.NONE, null);
    const disable = original.disable;
    let active = original;
    let current = null;
    let requested = null;
    let generation = 0;

    async function reload() {
        const [, bytes] = dir.get_child('current').load_contents(null);
        const name = new TextDecoder().decode(bytes);
        if (!/^build-[a-zA-Z0-9]+$/.test(name))
            throw new Error('Version de développement invalide');
        if (requested === name)
            return current;
        requested = name;
        const ticket = ++generation;
        if (current === name)
            return name;

        const build = dir.get_child(name);
        const result = build.get_child('result').get_path();
        try {
            await activate(build, ticket);
        } catch (error) {
            if (ticket === generation)
                GLib.file_set_contents(result, String(error));
            throw error;
        }
        if (ticket !== generation)
            return;
        current = name;
        GLib.file_set_contents(result, `OK ${name}`);
        return name;
    }

    async function activate(build, ticket) {
        const {default: AudioControl} = await import(build.get_child('extension.js').get_uri());
        if (ticket !== generation)
            return;

        const next = new AudioControl({...extension.metadata, dir: extension.dir, path: extension.path});
        const theme = St.ThemeContext.get_for_stage(global.stage).get_theme();
        const css = build.get_child('stylesheet.css');
        // Validate the new stylesheet before removing the working version.
        theme.load_stylesheet(css);
        try {
            if (active === original)
                disable.call(original);
            else
                active.disable();
            next.enable();
        } catch (error) {
            theme.unload_stylesheet(css);
            try {
                next.disable();
            } catch (cleanupError) {
                console.error(cleanupError);
            }
            active.enable();
            throw error;
        }
        theme.unload_stylesheet(extension.stylesheet);
        extension.stylesheet = css;
        active = next;
    }

    original.disable = () => {
        ++generation;
        monitor.cancel();
        session = null;
        original.disable = disable;
        active.disable();
    };
    session = {reload};
    monitor.connect('changed', (_, file) => {
        if (file.get_basename() === 'current' && file.query_exists(null))
            reload().catch(error => console.error('[d2p-audiocontrol]', error));
    });
    return reload();
}
