#!/usr/bin/env bash
# Puts everything the app needs in one folder: stage.sh <folder>. Run after the release build.
set -euo pipefail
out=$1
suffix=""
[[ "${RUNNER_OS:-}" == Windows ]] && suffix=.exe
rm -rf "$out" && mkdir -p "$out"
cp "target/release/progress-graph$suffix" "codec/pg-voice$suffix" "media/target/release/progress-media$suffix" "$out/"
cp assets/OFL.txt "$out/Roboto-Flex-license.txt"
cp codec/FFmpeg-LGPL.txt codec/Opus-license.txt "$out/"
cp codec/codec.sh "$out/pg-voice-build.sh"
python packaging/notices.py "$out/Third-party-licenses.txt"
if [[ "${RUNNER_OS:-}" == Linux ]]; then
  # A desktop may lack these, or have a different OpenSSL. Graphics, window and sound libraries
  # must come from the system, because they belong to its drivers and servers.
  mkdir "$out/lib"
  ldd "$out/progress-media" | tee rtc.txt
  if grep -q "not found" rtc.txt; then exit 1; fi
  ldd "$out/progress-graph" | tee needed.txt
  ! grep "not found" needed.txt
  for name in libssl.so.3 libcrypto.so.3 libxkbcommon.so.0 libxkbcommon-x11.so.0 libxcb-xkb.so.1 libXss.so.1; do
    file=$(awk -v n="$name" '$1==n{print $3}' needed.txt)
    [[ -z "$file" ]] || cp -L "$file" "$out/lib/$name"
  done
  patchelf --force-rpath --set-rpath '$ORIGIN/lib' "$out/progress-graph"
  for file in "$out"/lib/*; do patchelf --force-rpath --set-rpath '$ORIGIN' "$file"; done
  echo "Newest glibc needed:"
  objdump -T "$out/progress-graph" "$out"/lib/* | grep -o 'GLIBC_[0-9.]*' | sort -Vu | tail -1
elif [[ "${RUNNER_OS:-}" == macOS ]]; then
  # Only libraries that every Mac has.
  ! otool -L "$out/progress-graph" "$out/pg-voice" "$out/progress-media" | grep -E '^\s' | grep -vE '^\s+(/usr/lib/|/System/)'
fi
ls -lh "$out"
