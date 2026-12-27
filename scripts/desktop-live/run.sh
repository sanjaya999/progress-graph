set -euo pipefail
umask 077
mkdir shots
export LIBGL_ALWAYS_SOFTWARE=1
unset WAYLAND_DISPLAY
convert -size 300x160 gradient:teal-gold "$RUNNER_TEMP/sky.png"
python3 -u scripts/desktop-live/pair.py
