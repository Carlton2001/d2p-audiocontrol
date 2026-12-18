# Dash to Panel Audio Control

Control media playback from Dash to Panel window previews. This extension was developed for GNOME Shell 51 with Dash to Panel 74. Enable window previews in Dash to Panel preferences before using it.

## Releases

Download the `.shell-extension.zip` asset from the [latest release](https://github.com/Carlton2001/d2p-audiocontrol/releases/latest) and follow [step 3](#3-install-and-enable-the-extension). The automatically generated source archives are for development.

GitHub Actions runs the tests and builds the extension on every push to `main`. To publish a release, tag the commit you want to ship and push the tag. Replace `v1.0.0` with the desired version.

```sh
git tag v1.0.0
git push origin v1.0.0
```

Only tags matching `vMAJOR.MINOR.PATCH` trigger publication. Once the tests and build pass, GitHub Actions creates a release with generated notes and attaches the installable ZIP. GNOME Extensions assigns its own version number on submission.

## Local installation

This repository contains the source code. Use the `gnome-extensions` command included with GNOME Shell to build an installable ZIP archive.

### 1. Get the source code

If you already have a copy of the project, open a terminal in the repository root and skip to step 2. Otherwise, run these commands.

```sh
git clone https://github.com/Carlton2001/d2p-audiocontrol.git
cd d2p-audiocontrol
```

### 2. Build the ZIP archive

Run this command from the directory containing `metadata.json`.

```sh
gnome-extensions pack --force --extra-source=players.js --extra-source=LICENSE .
```

This creates **`d2p-audiocontrol@carlton2001.github.io.shell-extension.zip`** in the current directory. The `--extra-source=players.js` option includes the module that communicates with MPRIS media players. The `--force` option overwrites the existing ZIP archive, if any.

### 3. Install and enable the extension

Install the ZIP archive without extracting it. This command replaces any installed version with the same UUID. If you used the previous UUID, disable the old extension before enabling the new one.

```sh
gnome-extensions install --force d2p-audiocontrol@carlton2001.github.io.shell-extension.zip
```

Log out of GNOME, log back in, then enable the extension.

```sh
gnome-extensions enable d2p-audiocontrol@carlton2001.github.io
```

## Verify playback controls

Play a track in Soliton and hover over its panel icon. Click **Pause**, then **Play**. Check that the button also updates when you pause or resume playback in Soliton. Try **Previous** and **Next** with a playlist. Unavailable controls appear grayed out. Hover over the icon of an app without a media player and check that the controls disappear.

### Playback progress

The progress bar below the buttons shows the elapsed time and total duration. Click the bar or drag the slider to seek within a track or video. The extension checks the playback position once per second while the preview is visible.

When MPRIS omits the duration, the extension can use optional `ffprobe` to check local audio or video files open in the window process via `/proc`. It matches the file by local path or title. The bar stays hidden if the duration or playback position remains unavailable.

The bar is read-only when the player disallows seeking. Otherwise, the extension uses `SetPosition` with a valid track ID and relative `Seek` without one.

## Limitations

To match a window to a player, the extension checks the window’s process first, followed by the launcher ID, player name, and MPRIS service name. If several players match at the same priority, the extension prefers one that is currently playing.

Controls appear only when the extension can match a window to a controllable MPRIS service. Multiple windows or tabs may share a player. Available controls depend on the player and the media.

The extension relies on Dash to Panel internals. Updates to Dash to Panel may require changes to the extension.

## Development without logging out

With the extension enabled, run `./reload` from the repository root. The first time you run it, press Alt+F2, type `lg`, and press Enter to open Looking Glass. Paste the command printed by the script. It loads the latest prepared build and listens for future reload requests. Only run this command in a trusted repository because the code runs inside GNOME Shell.

The agent then runs `./reload` after making changes. Each run copies the JavaScript files into a new directory under `.reload/` to bypass the module cache. The message `OK build-…` confirms activation. Prepared builds remain on disk, and loaded modules stay in memory until the session ends.

Disabling the extension stops the loader. Re-enabling it restores the code originally loaded for the session. The installed files remain unchanged. To make changes permanent, follow the [local installation instructions](#local-installation).

## GNOME Extensions submission

Submit the installable ZIP at [GNOME Extensions](https://extensions.gnome.org/upload/). Keep the UUID unchanged for updates. Before submitting, test each declared GNOME Shell version with Dash to Panel enabled, disabled, and re-enabled. Check that disabling this extension removes the controls while leaving the previews usable.

For reviewers, the extension listens for Dash to Panel’s panel and preview events and adds controls to matching previews. It communicates with media players over the session bus using MPRIS. It does not enable or disable Dash to Panel. The development loader is excluded from the archive.

## License

Dash to Panel Audio Control is licensed under the [GNU General Public License, version 2 or later](LICENSE) (GPL-2.0-or-later).
