#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cp reload dev.js stylesheet.css "$tmp"
# Exercise real GJS imports and file monitoring with a stand-in for GNOME Shell.
sed -e '/^import St /d' -e '/^import \* as Main /d' dev.js > "$tmp/test.js"
cd "$tmp"
cat >> test.js <<'JS'
const global = {stage: {}};
const theme = {load_stylesheet() {}, unload_stylesheet() {}};
const St = {ThemeContext: {get_for_stage: () => ({get_theme: () => theme})}};
const extension = {stateObj: {_state: 1, disable() {}, enable() {}}, stylesheet: {}};
const Main = {extensionManager: {lookup: () => extension}};
await start();
const loop = new GLib.MainLoop(null, false);
GLib.timeout_add(0, 100, () => {
    if (!GLib.file_test('stop', GLib.FileTest.EXISTS))
        return true;
    extension.stateObj.disable();
    loop.quit();
    return false;
});
await loop.runAsync();
JS
cat > extension.js <<'JS'
import {value} from './players.js';
import GLib from 'gi://GLib';
export default class {
    enable() { GLib.file_set_contents('active', value); }
    disable() { GLib.file_set_contents('active', 'disabled'); }
}
JS
echo "export const value = 'first';" > players.js
./reload &
first=$!
while [ ! -f .reload/current ]; do sleep 0.05; done
gjs -m test.js &
monitor=$!
trap 'touch stop; wait "$monitor" 2>/dev/null || true; rm -rf "$tmp"' EXIT
wait "$first"
test "$(cat active)" = first
echo "export const value = 'second';" > players.js
./reload
test "$(cat active)" = second
echo 'invalid syntax' > players.js
if ./reload; then exit 1; else test "$?" = 1; fi
test "$(cat active)" = second
echo "export const value = 'third';" > players.js
./reload
test "$(cat active)" = third
touch stop
wait "$monitor"
test "$(cat active)" = disabled
