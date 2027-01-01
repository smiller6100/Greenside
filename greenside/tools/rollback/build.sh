#!/usr/bin/env bash
# Prepare the privacy-safe rollback to the release before Package 13 (b9729a6).
#   bash tools/rollback/build.sh <empty directory>
# It writes the patched source tree there and checks it with the privacy guard. It commits, pushes and deploys NOTHING.
# Why a patch: b9729a6 has no "Find me by username" switch, so on its own it would make golfers who switched it off
# findable again. The patch makes it read (never write) that stored choice. Never roll back to bare b9729a6.
# Promotion, only when the owner asks: docs/review/p13/ACCEPTANCE.md, section 14.
set -euo pipefail
OUT="${1:?a new, empty directory}"; HERE="$(cd "$(dirname "$0")" && pwd)"; BASE=b9729a67344b7780b4a414a8039c4c68d24ce306; TOP="$(git -C "$HERE" rev-parse --show-toplevel)"
mkdir -p "$OUT"; [ -z "$(ls -A "$OUT")" ] || { echo "$OUT is not empty"; exit 1; }
git -C "$TOP" cat-file -e "$BASE^{commit}" 2>/dev/null || git -C "$TOP" fetch --quiet --depth=1 origin "$BASE"
git -C "$TOP" archive "$BASE" ${ONLY:-} | tar -x -C "$OUT"
( cd "$OUT/greenside" && GIT_CEILING_DIRECTORIES="$OUT" git apply --whitespace=nowarn "$HERE/b9729a6-privacy.patch" )
bash "$HERE/../privacy_deploy_guard.sh" "$OUT/greenside"
echo "ready: $OUT/greenside (b9729a6 + tools/rollback/b9729a6-privacy.patch)"
