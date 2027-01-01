#!/usr/bin/env bash
# CI only. The running-app gates load Playwright, ws and the QR tools from two fixed paths of the development machine
# (/opt/npm-tools/node_modules and /tmp/qrtools/node_modules). On a CI runner those paths do not exist, so this points
# each of them at the lockfile install (node_modules after `npm ci`): the same packages at the versions pinned in
# package-lock.json. A path that already exists is left alone, so this changes nothing on the development machine.
set -eu
cd "$(dirname "$0")/.."
NM="$PWD/node_modules"
[ -d "$NM/playwright" ] && [ -d "$NM/ws" ] || { echo "ci_tool_paths: run npm ci first (node_modules/playwright or node_modules/ws is missing)"; exit 1; }
for d in /opt/npm-tools /tmp/qrtools; do
  if [ -e "$d/node_modules" ]; then echo "ci_tool_paths: $d/node_modules exists, left alone"; continue; fi
  if mkdir -p "$d" 2>/dev/null; then ln -s "$NM" "$d/node_modules"; else sudo mkdir -p "$d"; sudo ln -s "$NM" "$d/node_modules"; fi
  echo "ci_tool_paths: $d/node_modules -> $NM"
done
for m in playwright/index.js ws/index.js; do [ -f "/opt/npm-tools/node_modules/$m" ] || { echo "ci_tool_paths: /opt/npm-tools/node_modules/$m is missing"; exit 1; }; done
for m in qrcode jsqr pngjs; do [ -d "/tmp/qrtools/node_modules/$m" ] || { echo "ci_tool_paths: /tmp/qrtools/node_modules/$m is missing"; exit 1; }; done
