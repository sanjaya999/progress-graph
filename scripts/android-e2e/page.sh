#!/usr/bin/env bash
# One page's script, $PAGE.mjs, on a fresh emulator.
set -euo pipefail

# `adb root` starts adb on the phone anew, and a phone that has just booted can hang up in the middle of it.
as_root() {
  local try
  for try in 1 2 3 4 5 6; do
    timeout 60 adb wait-for-device || true
    timeout 30 adb root || true
    sleep 2
    timeout 60 adb wait-for-device || true
    if [ "$(timeout 15 adb shell id -u 2>/dev/null | tr -d '\r')" = 0 ]; then return 0; fi
    echo "adb is not root yet, try $try"
    sleep 3
  done
  echo 'adb never became root' >&2
  return 1
}

as_root
# The made-up days are UTC days, so the phone's have to be too.
adb shell 'setprop persist.sys.timezone UTC; settings put secure show_ime_with_hard_keyboard 1'
# `all` means every page, so the page All is called all-tab.
SCRIPT="${PAGE%-tab}" exec bash "$(dirname "$0")/tasks.sh"
