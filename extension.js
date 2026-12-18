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

function addProgress(bar, players, state, pid, previousProgress) {
    const {length, probeTitle, path} = state;
    const {seekable} = state;
    const progress = new St.BoxLayout({
        ...VERTICAL_LAYOUT,
        style_class: 'd2p-audio-progress',
        style: BACKGROUND + ' padding: 2px 12px 6px; color: #f6f5f4; font-size: 11px;',
        visible: !!previousProgress,
    });
    const slider = new Slider(previousProgress?.value ?? 0);
    slider.style = 'height: 18px; -barlevel-height: 4px; -slider-handle-radius: 5px;' +
        ' -barlevel-background-color: rgba(255, 255, 255, 0.24);' +
        ' -barlevel-active-background-color: #99c1f1; color: #ffffff;';
    slider.accessible_name = 'Position de lecture';
    slider.reactive = slider.can_focus = false;
    const times = new St.BoxLayout();
    const elapsed = new St.Label({text: previousProgress?.elapsed ?? '0:00', x_expand: true});
    times.add_child(elapsed);
    const total = new St.Label({text: previousProgress?.total ?? ''});
    times.add_child(total);
    progress.add_child(slider);
    progress.add_child(times);
    bar.add_child(progress);

    const cancel = new Gio.Cancellable();
    let timeout = 0;
    if (previousProgress) {
        // Keep the last frame read-only until the new position and duration are both ready.
        timeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 2000, () => {
            timeout = 0;
            progress.hide();
            bar.style = BUTTONS_ONLY_STYLE;
            return GLib.SOURCE_REMOVE;
        });
    }
    bar.connect('destroy', () => {
        cancel.cancel();
        if (timeout)
            GLib.Source.remove(timeout);
    });

    function start(duration) {
        bindProgress(bar, players, state, duration, slider, elapsed, cancel, () => {
            if (timeout) {
                GLib.Source.remove(timeout);
                timeout = 0;
            }
            bar.style = CONTROLS_STYLE;
            total.text = clockTime(duration);
            progress.show();
            slider.reactive = slider.can_focus = seekable;
        });
    }

    if (length) {
        start(length);
    } else if (path || probeTitle) {
        localDuration(pid, probeTitle, path, cancel).then(duration => {
            if (duration && !cancel.is_cancelled())
                start(duration);
        }).catch(() => {
            // Access to /proc or ffprobe may be unavailable.
        });
    }
    return () => progress.visible
        ? {value: slider.value, elapsed: elapsed.text, total: total.text}
        : null;
}

function bindProgress(bar, players, state, length, slider, elapsed, cancel, reveal) {
    const {player, track, seekable} = state;
    let dragging = false;
    let updating = false;
    let pending = false;
    let revision = 0;

    function seek() {
        if (!seekable)
            return;
        revision++;
        const target = Math.min(length - 1, Math.round(slider.value * length));
        players.seek(player, track, target);
    }

    slider.connect('drag-begin', () => { dragging = true; });
    slider.connect('drag-end', () => {
        dragging = false;
        seek();
    });
    slider.connect('notify::value', () => {
        elapsed.text = clockTime(slider.value * length);
        if (!updating && !dragging)
            seek();
    });
    slider.connect('button-release-event', () => Clutter.EVENT_STOP);

    function refresh() {
        if (!bar.mapped || pending || dragging)
            return GLib.SOURCE_CONTINUE;
        pending = true;
        const request = revision;
        readPosition(player, cancel, position => {
            pending = false;
            if (request !== revision || dragging || !Number.isFinite(position))
                return;
            position = players.displayPosition(player, track, position);
            updating = true;
            slider.value = Math.max(0, Math.min(1, position / length));
            // GNOME 51 keeps the last drag/scroll value as the next keyboard step's base.
            if ('_unsnappedValue' in slider)
                slider._unsnappedValue = null;
            elapsed.text = clockTime(Math.max(0, Math.min(length, position)));
            updating = false;
            if (reveal) {
                reveal();
                reveal = null;
            }
        });
        return GLib.SOURCE_CONTINUE;
    }

    bar.connect('notify::mapped', refresh);
    refresh();
    const timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1000, refresh);
    bar.connect('destroy', () => GLib.Source.remove(timer));
}

const CONTROLS_STYLE = 'spacing: 4px; color: #ffffff;';

const BUTTONS_ONLY_STYLE = CONTROLS_STYLE + ' padding-bottom: 8px;';

function controls(players, state, pid, previousProgress) {
    const {player} = state;
    const bar = new St.BoxLayout({
        style_class: 'd2p-audio-controls',
        style: previousProgress ? CONTROLS_STYLE : BUTTONS_ONLY_STYLE,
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
    function button(label, icon, method, enabled) {
        const actor = new St.Button({
            accessible_name: label,
            reactive: enabled, can_focus: enabled, opacity: enabled ? 255 : 90,
            child: new St.Icon({icon_name: 'media-' + icon + '-symbolic', icon_size: 20}),
        });
        updateButtonStyle(actor);
        actor.connect('notify::pseudo-class', updateButtonStyle);
        actor.connect('clicked', () => command(player, method));
        buttons.add_child(actor);
    }
    button('Précédent', 'skip-backward', 'Previous', state.previous);
    if (state.playing)
        button('Pause', 'playback-pause', 'Pause', state.toggle);
    else
        button('Lecture', 'playback-start', 'Play', state.toggle);
    button('Suivant', 'skip-forward', 'Next', state.next);
    const snapshot = addProgress(bar, players, state, pid, previousProgress);
    return {bar, snapshot};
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
                    // Preserve drags and ongoing probes on unrelated MPRIS updates.
                    if (state && current?.window === window &&
                        Object.keys(state).every(key => state[key] === current.state[key]))
                        continue;
                    const previousProgress = !!current && current.window === window &&
                        current.state.player === player ? current.snapshot() : null;
                    current?.bar.destroy();
                    if (!player)
                        continue;
                    const {bar, snapshot} = controls(this._players, state, window.get_pid(), previousProgress);
                    // A bottom title is the sibling immediately after the thumbnail.
                    const footer = bin?.get_next_sibling();
                    if (footer)
                        bar.margin_bottom = footer.get_preferred_height(-1)[1];
                    bar.connect('destroy', () => this._bars.delete(preview));
                    this._bars.set(preview, {bar, snapshot, window, state});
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
