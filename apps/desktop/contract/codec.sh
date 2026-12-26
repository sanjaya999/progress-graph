#!/usr/bin/env bash
set -euo pipefail
# Rebuild the audio and camera helper from unmodified upstream sources.
base="$PWD"
mkdir -p codec
prefix="$base/build-opus"
suffix=""
static=""
if [[ "${MSYSTEM:-}" == UCRT64 ]]; then
  prefix=$(cygpath -m "$prefix")
  suffix=".exe"
  # Otherwise it needs DLLs that only a developer's Windows has.
  static="-static"
fi
jobs=4
for spec in FFmpeg/FFmpeg:b591b1fc0f69af869a2462963b96ef8aeeb456b6 xiph/opus:22244de5a79bd1d6d623c32e72bf1954b56235be; do
  repo=${spec%:*}
  version=${spec#*:}
  dir=${repo#*/}
  curl -fsSL --retry 4 "https://codeload.github.com/$repo/tar.gz/$version" -o "$dir.tar.gz"
  mkdir -p "$dir"
  tar -xzf "$dir.tar.gz" --strip-components=1 -C "$dir"
done
cmake -S opus -B opus-build -G Ninja -DCMAKE_INSTALL_PREFIX="$prefix" \
  -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DOPUS_INSTALL_PKG_CONFIG_MODULE=ON
cmake --build opus-build -j "$jobs" --target install
export PKG_CONFIG_PATH="$prefix/lib/pkgconfig"
cd FFmpeg
case "$(uname -s)" in
  Darwin) capture=(--enable-avfoundation --enable-indev=avfoundation); device=avfoundation ;;
  MINGW*|MSYS*|UCRT*) capture=(--enable-indev=dshow); device=dshow ;;
  *) capture=(--enable-indev=v4l2); device=video4linux2 ;;
esac
./configure --disable-everything --disable-autodetect --disable-doc --disable-network \
  --disable-x86asm --disable-debug --disable-ffplay --disable-ffprobe --disable-shared \
  --enable-static --disable-gpl --disable-nonfree --enable-libopus --pkg-config-flags=--static \
  "${capture[@]}" --enable-protocol=pipe --enable-demuxer=rawvideo,pcm_s16le,matroska,mov,aac,ogg \
  --enable-decoder=pcm_s16le,opus,aac,vorbis,rawvideo,mjpeg --enable-parser=opus,aac,vorbis,mjpeg \
  --enable-muxer=webm,pcm_s16le,rawvideo --enable-encoder=libopus,pcm_s16le,rawvideo \
  --enable-filter=aresample,anull,aformat,atrim,fps,pad,scale,format,null,trim --extra-ldflags="-L$prefix/lib $static" \
  --extra-cflags="-I$prefix/include"
make -j"$jobs" "ffmpeg$suffix"
"./ffmpeg$suffix" -hide_banner -devices > devices.txt 2>&1
grep "$device" devices.txt
# Pass synthetic camera frames through the same filters as real capture.
dd if=/dev/zero bs=6144 count=5 2>/dev/null | "./ffmpeg$suffix" -nostdin -v error \
  -f rawvideo -video_size 64x64 -pixel_format yuv420p -i pipe:0 -an \
  -vf 'scale=640:360:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=640:360:(ow-iw)/2:(oh-ih)/2,fps=30' \
  -pix_fmt yuv420p -f rawvideo pipe:1 > synthetic.yuv
test "$(wc -c < synthetic.yuv)" -ge 345600
cp "ffmpeg$suffix" "$base/codec/pg-voice$suffix"
cp COPYING.LGPLv2.1 "$base/codec/FFmpeg-LGPL.txt"
cp "$base/opus/COPYING" "$base/codec/Opus-license.txt"
cp "$base/contract/codec.sh" "$base/codec/"
