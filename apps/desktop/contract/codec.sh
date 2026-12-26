#!/usr/bin/env bash
set -euo pipefail
# Rebuild the audio-only helper from unmodified upstream sources.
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
./configure --disable-everything --disable-autodetect --disable-doc --disable-network \
  --disable-x86asm --disable-debug --disable-ffplay --disable-ffprobe --disable-shared \
  --enable-static --disable-gpl --disable-nonfree --enable-libopus --pkg-config-flags=--static \
  --enable-protocol=pipe --enable-demuxer=pcm_s16le,matroska,mov,aac,ogg \
  --enable-decoder=pcm_s16le,opus,aac,vorbis --enable-parser=opus,aac,vorbis \
  --enable-muxer=webm,pcm_s16le --enable-encoder=libopus,pcm_s16le \
  --enable-filter=aresample,anull,aformat,atrim --extra-ldflags="-L$prefix/lib $static" \
  --extra-cflags="-I$prefix/include"
make -j"$jobs" "ffmpeg$suffix"
cp "ffmpeg$suffix" "$base/codec/pg-voice$suffix"
cp COPYING.LGPLv2.1 "$base/codec/FFmpeg-LGPL.txt"
cp "$base/opus/COPYING" "$base/codec/Opus-license.txt"
cp "$base/contract/codec.sh" "$base/codec/"
