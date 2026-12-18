// SPDX-License-Identifier: GPL-2.0-or-later
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Slider} from 'resource:///org/gnome/shell/ui/slider.js';
import {Players, clockTime, command, controlState, localDuration, readPosition} from './players.js';

const PANEL = 'dash-to-panel@jderose9.github.com';

function playerFor(window, players) {
    const app = Shell.WindowTracker.get_default().get_window_app(window);
    const ids = [app?.get_id(), window.get_gtk_application_id(),
        window.get_wm_class(), window.get_wm_class_instance(), window.get_sandboxed_app_id?.()];
    return players.find(ids, app?.get_name(), window.get_pid());
}

// GNOME 46 and 47 use vertical. GNOME 51 removed it.
const VERTICAL_LAYOUT = 'orientation' in St.BoxLayout.prototype
    ? {orientation: Clutter.Orientation.VERTICAL}
    : {vertical: true};

const BACKGROUND = 'background-color: rgba(26, 26, 30, 0.94);';

function updateButtonStyle(button) {
    const active = button.has_style_pseudo_class('active');
    const highlighted = button.has_style_pseudo_class('hover') ||
        button.has_style_pseudo_class('focus');
    const opacity = active ? 0.26 : highlighted ? 0.16 : 0;
    button.style = 'padding: 6px 10px; border-radius: 16px;' +
        (opacity ? ` background-color: rgba(255, 255, 255, ${opacity});` : '');
}

function addProgress(bar, players, player, pid) {
    const progress = new St.BoxLayout({
        ...VERTICAL_LAYOUT,
        style_class: 'd2p-audio-progress',
        style: BACKGROUND + ' padding: 2px 12px 6px; color: #f6f5f4; font-size: 11px;',
        visible: false,
    });
    const slider = new Slider(0);
    slider.style = 'height: 18px; -barlevel-height: 4px; -slider-handle-radius: 5px;' +
        ' -barlevel-background-color: rgba(255, 255, 255, 0.24);' +
        ' -barlevel-active-background-color: #99c1f1; color: #ffffff;';
    slider.accessible_name = 'Position de lecture';
    slider.reactive = slider.can_focus = false;
    const times = new St.BoxLayout();
    const elapsed = new St.Label({text: '0:00', x_expand: true});
    times.add_child(elapsed);
    const total = new St.Label();
    times.add_child(total);
    progress.add_child(slider);
    progress.add_child(times);
    bar.add_child(progress);

    let state;
    let length = 0;
    let cancel;
    let timeout = 0;
    let dragging = false;
    let updating = false;
    let pending = false;
    let revision = 0;

    function seek() {
        if (!length || !slider.reactive)
            return;
        revision++;
        const target = Math.min(length - 1, Math.round(slider.value * length));
        players.seek(player, state.track, target);
    }

    slider.connect('drag-begin', () => { dragging = true; });
    slider.connect('drag-end', () => {
        dragging = false;
        seek();
    });
    slider.connect('notify::value', () => {
        if (!length)
            return;
        elapsed.text = clockTime(slider.value * length);
        if (!updating && !dragging)
            seek();
    });
    slider.connect('button-release-event', () => Clutter.EVENT_STOP);

    function refresh() {
        if (!length || !bar.mapped || pending || dragging)
            return GLib.SOURCE_CONTINUE;
        pending = true;
        const request = revision;
        readPosition(player, cancel, position => {
            pending = false;
            if (request !== revision || dragging || !Number.isFinite(position))
                return;
            position = players.displayPosition(player, state.track, position);
            updating = true;
            slider.value = Math.max(0, Math.min(1, position / length));
            // GNOME 51 keeps the last drag/scroll value as the next keyboard step's base.
            if ('_unsnappedValue' in slider)
                slider._unsnappedValue = null;
            elapsed.text = clockTime(Math.max(0, Math.min(length, position)));
            updating = false;
            if (timeout) {
                GLib.Source.remove(timeout);
                timeout = 0;
            }
            if (!progress.visible) {
                bar.style = CONTROLS_STYLE;
                progress.show();
            }
            total.text = clockTime(length);
            slider.reactive = slider.can_focus = state.seekable;
        });
        return GLib.SOURCE_CONTINUE;
    }

    bar.connect('notify::mapped', refresh);
    const timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1000, refresh);
    bar.connect('destroy', () => {
        cancel?.cancel();
        GLib.Source.remove(timer);
        if (timeout)
            GLib.Source.remove(timeout);
    });

    return next => {
        const sameTrack = state && ['track', 'length', 'path', 'probeTitle']
            .every(key => state[key] === next[key]);
        state = next;
        if (sameTrack) {
            if (length && progress.visible && !timeout)
                slider.reactive = slider.can_focus = state.seekable;
            return;
        }

        // Keep the last frame read-only while the new track is loading.
        cancel?.cancel();
        const request = new Gio.Cancellable();
        cancel = request;
        pending = false;
        slider.reactive = slider.can_focus = false;
        if (progress.visible && !timeout) {
            timeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 2000, () => {
                timeout = 0;
                progress.hide();
                bar.style = BUTTONS_ONLY_STYLE;
                return GLib.SOURCE_REMOVE;
            });
        }
        length = state.length;
        if (length) {
            refresh();
        } else if (state.path || state.probeTitle) {
            localDuration(pid, state.probeTitle, state.path, request).then(duration => {
                if (duration && !request.is_cancelled()) {
                    length = duration;
                    refresh();
                }
            }).catch(() => {
                // Access to /proc or ffprobe may be unavailable.
            });
        }
    };
}

const CONTROLS_STYLE = 'spacing: 4px; color: #ffffff;';

const BUTTONS_ONLY_STYLE = CONTROLS_STYLE + ' padding-bottom: 8px;';

function controls(players, player, pid) {
    let state;
    const bar = new St.BoxLayout({
        style_class: 'd2p-audio-controls',
        style: BUTTONS_ONLY_STYLE,
        ...VERTICAL_LAYOUT,
        x_align: Clutter.ActorAlign.FILL,
        y_align: Clutter.ActorAlign.END,
        x_expand: true, y_expand: true,
    });
    const buttons = new St.BoxLayout({
        style_class: 'd2p-audio-buttons',
        style: BACKGROUND + ' border: 1px solid rgba(255, 255, 255, 0.16); border-radius: 17px;',
        x_align: Clutter.ActorAlign.CENTER,
    });
    bar.add_child(buttons);
    function button(label, icon, action) {
        const actor = new St.Button({
            accessible_name: label,
            child: new St.Icon({icon_name: 'media-' + icon + '-symbolic', icon_size: 20}),
        });
        updateButtonStyle(actor);
        actor.connect('notify::pseudo-class', updateButtonStyle);
        actor.connect('clicked', () => command(player, action()));
        buttons.add_child(actor);
        return actor;
    }

    function setEnabled(actor, enabled) {
        actor.reactive = actor.can_focus = enabled;
        actor.opacity = enabled ? 255 : 90;
    }

    const previous = button('Précédent', 'skip-backward', () => 'Previous');
    const toggle = button('Lecture', 'playback-start', () => state.playing ? 'Pause' : 'Play');
    const next = button('Suivant', 'skip-forward', () => 'Next');
    const updateProgress = addProgress(bar, players, player, pid);

    function update(value) {
        if (state && Object.keys(value).every(key => value[key] === state[key]))
            return;
        if (state?.playing !== value.playing) {
            toggle.accessible_name = value.playing ? 'Pause' : 'Lecture';
            toggle.get_child().icon_name = value.playing
                ? 'media-playback-pause-symbolic' : 'media-playback-start-symbolic';
        }
        state = value;
        setEnabled(previous, state.previous);
        setEnabled(toggle, state.toggle);
        setEnabled(next, state.next);
        updateProgress(state);
    }

    return {bar, update};
}

export default class AudioControl extends Extension {
    enable() {
        this._menus = new Set();
        this._bars = new Map();
        this._bins = new Set();
        this._players = new Players(() => this._queue());
        this._state = Main.extensionManager.connect('extension-state-changed', (_, ext) => {
            if (ext?.uuid === PANEL)
                this._bind();
        });
        this._bind();
    }

    _bind() {
        this._panel?.disconnectObject(this);
        this._panel = global.dashToPanel;
        this._panel?.connectObject('panels-created', () => this._attach(), this);
        this._attach();
    }

    _attach() {
        this._detach();
        for (const panel of this._panel?.panels ?? []) {
            const menu = panel.taskbar?.previewMenu;
            if (!menu?._box)
                continue;
            this._menus.add(menu);
            menu.connectObject('open-state-changed', () => this._queue(),
                'destroy', () => this._menus.delete(menu), this);
            menu._box.connectObject('child-added', () => this._queue(), this);
        }
        this._queue();
    }

    _queue() {
        // Dash to Panel assigns the window after inserting the preview.
        if (this._idle)
            return;
        this._idle = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._idle = 0;
            for (const menu of this._menus) {
                for (const preview of menu._box.get_children()) {
                    // Dash to Panel reuses previews when hovering another app.
                    const bin = preview._previewBin;
                    if (bin && !this._bins.has(bin)) {
                        this._bins.add(bin);
                        bin.connectObject('child-added', () => this._queue(),
                            'destroy', () => this._bins.delete(bin), this);
                    }
                    const current = this._bars.get(preview);
                    const window = preview.window;
                    const player = window && playerFor(window, this._players);
                    const state = player && controlState(player);
                    if (state && current?.window === window && current.player === player) {
                        current.update(state);
                        continue;
                    }
                    current?.bar.destroy();
                    if (!player)
                        continue;
                    const {bar, update} = controls(this._players, player, window.get_pid());
                    update(state);
                    // A bottom title is the sibling immediately after the thumbnail.
                    const footer = bin?.get_next_sibling();
                    if (footer)
                        bar.margin_bottom = footer.get_preferred_height(-1)[1];
                    bar.connect('destroy', () => this._bars.delete(preview));
                    this._bars.set(preview, {bar, update, window, player});
                    preview.add_child(bar);
                }
            }
            return GLib.SOURCE_REMOVE;
        });
    }

    _detach() {
        for (const menu of this._menus) {
            menu.disconnectObject(this);
            menu._box.disconnectObject(this);
        }
        this._menus.clear();
        for (const bin of this._bins)
            bin.disconnectObject(this);
        this._bins.clear();
        for (const {bar} of this._bars.values())
            bar.destroy();
    }

    disable() {
        Main.extensionManager.disconnect(this._state);
        this._panel?.disconnectObject(this);
        this._panel = null;
        this._players.destroy();
        this._players = null;
        this._detach();
        if (this._idle)
            GLib.Source.remove(this._idle);
        this._idle = 0;
    }
}
