#!/bin/sh
# Build the store upload: a zip of src/ (same file for Chrome, Edge and Firefox).
set -eu
cd "$(dirname "$0")/.."
v=$(node -p "require('./src/manifest.json').version")
mkdir -p dist
rm -f "dist/aegis-xray-$v.zip"
(cd src && zip -qrX "../dist/aegis-xray-$v.zip" . -x '.*')
echo "dist/aegis-xray-$v.zip"
