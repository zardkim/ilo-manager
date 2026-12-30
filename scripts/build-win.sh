#!/usr/bin/env bash
# Builds the Windows x64 installer on Linux; Wine comes from the builder image.
set -euo pipefail
cd "$(dirname "$0")/.."
npm run check
mkdir -p "$HOME/.cache/electron" "$HOME/.cache/electron-builder"
docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp/home -e WINEDEBUG=-all \
  -v "$PWD:/project" -w /project \
  -v "$HOME/.cache/electron:/tmp/cache/electron" \
  -v "$HOME/.cache/electron-builder:/tmp/cache/electron-builder" \
  -e ELECTRON_CACHE=/tmp/cache/electron -e ELECTRON_BUILDER_CACHE=/tmp/cache/electron-builder \
  electronuserland/builder:wine \
  bash -c 'mkdir -p "$HOME" && node_modules/.bin/electron-builder --win --x64 --publish never'
(cd dist && sha256sum iLO-Manager-Setup-*.exe | tee SHA256SUMS)
