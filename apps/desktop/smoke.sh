#!/usr/bin/env bash
set -euo pipefail
export LIBGL_ALWAYS_SOFTWARE=1
export XDG_RUNTIME_DIR="${RUNNER_TEMP}/runtime"
mkdir -m700 -p "$XDG_RUNTIME_DIR" shots
for screen in login expired email register overview settings ringing ringing-video voice video devices-call period friends more report list dm group newgroup recovery unlock waiting setup details devices empty offline; do
  for width in wide narrow; do
  for theme in light dark; do
    PG_SCREENSHOT="$screen-$width-$theme" "$1" &
    pid=$!
    trap 'kill "$pid" 2>/dev/null || true' EXIT
    window=$(timeout 40 xdotool search --sync --onlyvisible --name '^Progress Graph$' | head -1)
    xdotool mousemove 5 5
    sleep 0.9
    kill -0 "$pid"
    import -window "$window" "shots/$screen-$width-$theme.png"
    kill "$pid"
    wait "$pid" || true
    trap - EXIT
  done
done
done
for scale in 1.25 1.5 2; do
  for theme in light dark; do
    GPUI_X11_SCALE_FACTOR="$scale" PG_SCREENSHOT="dm-$theme" "$1" &
    pid=$!
    trap 'kill "$pid" 2>/dev/null || true' EXIT
    window=$(timeout 40 xdotool search --sync --onlyvisible --name '^Progress Graph$' | head -1)
    width=$(awk -v s="$scale" 'BEGIN { print 420*s }')
    height=$(awk -v s="$scale" 'BEGIN { print 820*s }')
    xdotool windowsize "$window" "$width" "$height" windowmove "$window" 0 0
    sleep 1
    shot="shots/chat-420-$scale-$theme.png"
    import -window "$window" "$shot"
    test "$(identify -format %w "$shot")" = "$width"
    kill "$pid"
    wait "$pid" || true
    trap - EXIT
  done
done
