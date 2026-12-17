#!/usr/bin/env bash
# Generate all app icons from one source image, fitted to the macOS icon grid.
#
# macOS app icons draw an 824x824 shape centred on a 1024x1024 canvas
# (Apple Human Interface Guidelines). A source that fills more of its canvas
# looks bigger than other icons in the Dock. This script measures the visible
# content of the source, scales it to that grid ratio, centres it on a
# transparent canvas, then runs `tauri icon`.
#
# Usage: scripts/make-icon.sh [source.svg|source.png]
# Requires ImageMagick (`magick`).
set -euo pipefail

cd "$(dirname "$0")/.."

SRC="${1:-../assets/lampwick-icon.svg}"
CANVAS=1024
# Apple macOS icon grid: shape size relative to the canvas.
GRID_RATIO="824/1024"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# Render the source at the canvas size, keep transparency.
magick -background none -density 384 "$SRC" -resize "${CANVAS}x${CANVAS}" "$TMP/source.png"

# Trim transparent margins, scale the content to the grid size, centre it.
SHAPE=$(awk "BEGIN { printf \"%d\", $CANVAS * $GRID_RATIO + 0.5 }")
magick "$TMP/source.png" -trim +repage \
  -resize "${SHAPE}x${SHAPE}" \
  -background none -gravity center -extent "${CANVAS}x${CANVAS}" \
  "$TMP/icon.png"

pnpm tauri icon "$TMP/icon.png"
rm -rf src-tauri/icons/android src-tauri/icons/ios
