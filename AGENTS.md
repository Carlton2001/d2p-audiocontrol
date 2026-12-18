# Project instructions

## Writing and communication

- Always reply in French. Write brief, precise commit messages in English, with one line per change.
- List your assumptions. If a request is ambiguous, explain the possible interpretations and ask the user which one to follow. Point out any contradictions.
- When a decision involves trade-offs, present two or three options, explain the trade-offs, and identify the simplest option.

## Hot reloading by the agent

The user wants the agent to test and reload changes in their GNOME session without logging out.

1. From the repository root, review the changes you are about to load, including untracked files. The code will run inside GNOME Shell. Run `sh tests/reload.sh` to test the loader with GJS. The test deliberately triggers a syntax error and should exit with code 0.
2. Run `./reload` yourself after any change to `extension.js`, `players.js`, or `stylesheet.css`. If you add local dependencies, include them in both the files the script copies and the extension package. Documentation-only changes do not require a reload.
3. Check the output. Exit code 0 and the message `OK build-…` confirm that the build is active. They do not verify its appearance. For exit code 1, diagnose the error, fix it, and try again. For exit code 2, read the result if available with `cat ".reload/$(cat .reload/current)/result"` and check that the extension is active with `gnome-extensions info d2p-audiocontrol@carlton2001.github.io`.
4. If the loader is inactive, ask the user only to start it in Looking Glass. Give them the exact line printed by `./reload` to paste after pressing Alt+F2 and entering `lg`. This step also loads the prepared build. Verify the acknowledgment, then resume handling reloads yourself. GNOME normally blocks remote Eval calls. Do not enable unsafe mode.
5. The loader stops when the extension is disabled or the user logs out. The script leaves the installed version intact. GJS still caches `dev.js`, and the loader does not reload metadata. Exclude the loader and `.reload/` from the distribution archive.
