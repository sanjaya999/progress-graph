#!/usr/bin/env bash
# One page's script, $PAGE.mjs, on a fresh emulator.
set -euo pipefail
# The made-up days are UTC days, so the phone's have to be too.
adb root
adb wait-for-device
adb shell 'setprop persist.sys.timezone UTC; settings put secure show_ime_with_hard_keyboard 1'
SCRIPT="$PAGE" exec bash "$(dirname "$0")/tasks.sh"
