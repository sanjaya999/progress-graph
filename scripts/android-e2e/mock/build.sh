#!/usr/bin/env bash
# build.sh <out.mjs>: the offline store as one file for Node. Needs esbuild, and zod on NODE_PATH.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
"${ESBUILD:-esbuild}" "$here/backend.ts" --bundle --platform=node --format=esm --log-level=error --outfile="$1" \
  --alias:@progress-graph/core="$here/../../../packages/core/src/index.ts" \
  --alias:expo-sqlite="$here/sqlite.mjs" \
  --alias:@react-native-async-storage/async-storage="$here/phone-only.mjs" \
  --alias:expo-secure-store="$here/phone-only.mjs" \
  --alias:expo-file-system="$here/phone-only.mjs" \
  --alias:expo/fetch="$here/phone-only.mjs" \
  --alias:@noble/ciphers/chacha="$here/phone-only.mjs" \
  --alias:@noble/curves/ed25519="$here/phone-only.mjs" \
  --alias:@noble/hashes/hkdf="$here/phone-only.mjs" \
  --alias:@noble/hashes/sha2="$here/phone-only.mjs"
