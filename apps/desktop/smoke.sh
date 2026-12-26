#!/usr/bin/env bash
set -euo pipefail
export LIBGL_ALWAYS_SOFTWARE=1
export XDG_RUNTIME_DIR="${RUNNER_TEMP}/runtime"
mkdir -m700 -p "$XDG_RUNTIME_DIR" shots
"$1" &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
window=$(timeout 40 xdotool search --sync --onlyvisible --name '^Progress Graph$' | head -1)
sleep 4
kill -0 "$pid"
import -window "$window" shots/login.png
