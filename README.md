# Dash to Panel Audio Control

Play, pause, skip tracks, and seek through audio or video directly from Dash to Panel window previews.

## Requirements

- GNOME Shell 46–51
- [Dash to Panel](https://github.com/home-sweet-gnome/dash-to-panel) with **Window Previews** enabled in its preferences
- A media player that supports MPRIS, the Linux media control interface

The extension was developed on GNOME Shell 51 with Dash to Panel 74. GNOME Shell 46–50 have not yet been tested. Updates to Dash to Panel may affect compatibility.

## Installation

Download the `.shell-extension.zip` file from the [latest release](https://github.com/Carlton2001/d2p-audiocontrol/releases/latest). Leave it zipped and open a terminal in the download folder.

Run the following command to install the extension or replace an existing installation. If you have an older version with a different UUID, disable it first.

```sh
gnome-extensions install --force d2p-audiocontrol@carlton2001.github.io.shell-extension.zip
```

On GNOME Shell 46–50, log out and back in after installation, then [enable the extension](#enable-the-extension).

### First installation without logging out (GNOME Shell 51)

On GNOME Shell 51, you can register the newly installed extension in the current session using Looking Glass. Only run code you trust here, as it runs inside GNOME Shell.

1. Press **Alt+F2**, type `lg`, and press **Enter**.
2. In the **Evaluator** tab, paste the entire line below and press **Enter**.

```js
await (async () => { const id = 'd2p-audiocontrol@carlton2001.github.io', manager = Main.extensionManager; if (manager.lookup(id)) return 'Already registered'; const {ExtensionType} = await import('resource:///org/gnome/shell/misc/extensionUtils.js'); const dir = Gio.File.new_for_path(GLib.get_user_data_dir()).resolve_relative_path('gnome-shell/extensions/' + id); await manager.loadExtension(manager.createExtensionObject(id, dir, ExtensionType.PER_USER)); return 'Registered'; })()
```

3. Press **Esc** to close Looking Glass, then run the enable command below in your terminal.

### Updates and fallback

If you are updating an existing installation or Looking Glass reports an error, log out and back in before enabling the extension. GNOME Shell [caches loaded JavaScript modules](https://gjs.guide/extensions/development/creating.html), so disabling and re-enabling an extension may keep the previous code running.

### Enable the extension

```sh
gnome-extensions enable d2p-audiocontrol@carlton2001.github.io
```

## Using the controls

Start playback, then hover over the player’s icon in Dash to Panel. In the window preview, click **Play** or **Pause** to toggle playback. Use **Previous** and **Next** to change tracks. Buttons are grayed out when the player does not support an action.

The progress bar shows elapsed time and total duration. Click the bar or drag the slider to jump to another point. If the player does not allow seeking, the bar is read-only.

## Why are controls missing?

- **No playback buttons** — The extension needs to match the window to a controllable MPRIS player. Several windows or browser tabs may share a single player.
- **No progress bar** — The extension needs both the playback position and the media duration to show the bar.

If the player omits the duration, the extension can use `ffprobe` (optional) to read it from a local media file. It checks the files held open by the window’s process via `/proc` and matches them by path or title.

## License

Dash to Panel Audio Control is licensed under the [GNU General Public License, version 2 or later](LICENSE) (GPL-2.0-or-later).
