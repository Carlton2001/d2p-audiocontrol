// SPDX-License-Identifier: GPL-2.0-or-later
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Slider} from 'resource:///org/gnome/shell/ui/slider.js';
import {Players, clockTime, command, localDuration, playbackInfo, property, readPosition} from './players.js';

const PANEL = 'dash-to-panel@jderose9.github.com';

function playerFor(window, players) {
    const app = Shell.WindowTracker.get_default().get_window_app(window);
    const ids = [app?.get_id(), window.get_gtk_application_id(),
        window.get_wm_class(), window.get_wm_class_instance(), window.get_sandboxed_app_id?.()];
    return players.find(ids, app?.get_name(), window.get_pid());
}

const BACKGROUND = 'background-color: rgba(26, 26, 30, 0.94);';

function updateButtonStyle(button) {
    const active = button.has_style_pseudo_class('active');
    const highlighted = button.has_style_pseudo_class('hover') ||
        button.has_style_pseudo_class('focus');
    const opacity = active ? 0.26 : highlighted ? 0.16 : 0;
    button.style = 'padding: 6px 10px; border-radius: 16px;' +
        (opacity ? ` background-color: rgba(255, 255, 255, ${opacity});` : '');
}

function addProgress(bar, player, pendingSeeks, pid) {
    const {length, title, path, track, relative} = playbackInfo(property(player, 'Metadata'));
    if (length) {
        showProgress(bar, player, pendingSeeks, length, track, relative);
    } else if (path || title) {
        const cancel = new Gio.Cancellable();
        bar.connect('destroy', () => cancel.cancel());
        localDuration(pid, title, path, cancel).then(duration => {
            if (duration && !cancel.is_cancelled())
                showProgress(bar, player, pendingSeeks, duration, track, relative);
        }).catch(() => {
            // Access to /proc or ffprobe may be unavailable.
        });
    }
}

function showProgress(bar, player, pendingSeeks, length, track, relative) {
    const seekable = property(player, 'CanSeek');
    const progress = new St.BoxLayout({
        orientation: Clutter.Orientation.VERTICAL,
        style_class: 'd2p-audio-progress',
        style: BACKGROUND + ' padding: 2px 12px 6px; color: #f6f5f4; font-size: 11px;',
        visible: false,
    });
    const slider = new Slider(0);
    slider.style = 'height: 18px; -barlevel-height: 4px; -slider-handle-radius: 5px;' +
        ' -barlevel-background-color: rgba(255, 255, 255, 0.24);' +
        ' -barlevel-active-background-color: #99c1f1; color: #ffffff;';
    slider.accessible_name = 'Position de lecture';
    slider.reactive = slider.can_focus = Boolean(seekable);
    const times = new St.BoxLayout();
    const elapsed = new St.Label({x_expand: true});
    times.add_child(elapsed);
    times.add_child(new St.Label({text: clockTime(length)}));
    progress.add_child(slider);
    progress.add_child(times);
    bar.add_child(progress);

    let dragging = false;
    let updating = false;
    let pending = false;
    let revision = 0;
    const cancel = new Gio.Cancellable();

    function seek() {
        if (!seekable)
            return;
        revision++;
        const target = Math.min(length - 1, Math.round(slider.value * length));
        pendingSeeks.set(player, {track, target, started: GLib.get_monotonic_time()});
        if (relative) {
            const request = revision;
            readPosition(player, cancel, position => {
                if (request === revision && Number.isSafeInteger(position) &&
                    playbackInfo(property(player, 'Metadata')).track === track)
                    command(player, 'Seek', new GLib.Variant('(x)', [target - position]));
            });
        } else {
            command(player, 'SetPosition', new GLib.Variant('(ox)', [track, target]));
        }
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
            const seek = pendingSeeks.get(player);
            if (seek && seek.track === track) {
                const age = GLib.get_monotonic_time() - seek.started;
                // Some players briefly report the old position even after replying.
                if (age < 2_500_000 && Math.abs(position - seek.target) > age + 500_000)
                    position = seek.target;
                else
                    pendingSeeks.delete(player);
            }
            updating = true;
            slider.value = Math.max(0, Math.min(1, position / length));
            elapsed.text = clockTime(Math.max(0, Math.min(length, position)));
            updating = false;
            if (!progress.visible) {
                bar.style = CONTROLS_STYLE;
                progress.show();
            }
        });
        return GLib.SOURCE_CONTINUE;
    }

    bar.connect('notify::mapped', refresh);
    refresh();
    const timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1000, refresh);
    bar.connect('destroy', () => {
        cancel.cancel();
        GLib.Source.remove(timer);
    });
}

const CONTROLS_STYLE = 'spacing: 4px; color: #ffffff;';

function controls(player, pendingSeeks, pid) {
    const bar = new St.BoxLayout({
        style_class: 'd2p-audio-controls',
        style: CONTROLS_STYLE + ' padding-bottom: 8px;',
        orientation: Clutter.Orientation.VERTICAL,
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
    function button(label, icon, method, capability) {
        const enabled = property(player, capability) === true;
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
    button('Précédent', 'skip-backward', 'Previous', 'CanGoPrevious');
    if (property(player, 'PlaybackStatus') === 'Playing')
        button('Pause', 'playback-pause', 'PlayPause', 'CanPause');
    else
        button('Lecture', 'playback-start', 'PlayPause', 'CanPlay');
    button('Suivant', 'skip-forward', 'Next', 'CanGoNext');
    addProgress(bar, player, pendingSeeks, pid);
    return bar;
}

export default class AudioControl extends Extension {
    enable() {
        // Previews can be rebuilt while a player is still applying SetPosition.
        this._pendingSeeks = new WeakMap();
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
                    this._bars.get(preview)?.destroy();
                    if (!preview.window)
                        continue;
                    const player = playerFor(preview.window, this._players);
                    if (!player || !property(player, 'CanControl'))
                        continue;
                    const bar = controls(player, this._pendingSeeks, preview.window.get_pid());
                    // A bottom title is the sibling immediately after the thumbnail.
                    const footer = bin?.get_next_sibling();
                    if (footer)
                        bar.margin_bottom = footer.get_preferred_height(-1)[1];
                    bar.connect('destroy', () => this._bars.delete(preview));
                    this._bars.set(preview, bar);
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
        for (const bar of this._bars.values())
            bar.destroy();
    }

    disable() {
        Main.extensionManager.disconnect(this._state);
        this._panel?.disconnectObject(this);
        this._panel = null;
        this._players.destroy();
        this._players = null;
        this._pendingSeeks = null;
        this._detach();
        if (this._idle)
            GLib.Source.remove(this._idle);
        this._idle = 0;
    }
}
