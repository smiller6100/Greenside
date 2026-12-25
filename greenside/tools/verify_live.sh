#!/usr/bin/env bash
# Read-only check of a deployed Greenside: which revision is live, and that it answers.
#   bash tools/verify_live.sh <base URL> [<expected commit>]
#   e.g. bash tools/verify_live.sh https://<the live host> 537c86c
#   exit 0  every check passed (and, when a commit was given, the live build is that revision)
#   exit 1  a check failed          exit 2  wrong usage
# What it does: GET requests only, without any account, to a short fixed list of paths (the P array below). It sends
# no body and no credential, signs in to nothing and changes nothing. It never asks for /api/courses/<id> or
# /api/holemap (those can start provider look-ups): the script refuses those paths even if a later edit adds one.
# The revision comes from /version.json, written at build time (scripts/buildStamp.ts): `commit` is the commit that was
# built, `tree` is its content. A promotion to the live branch is a new commit with the tree of the reviewed commit,
# so the expected commit matches when either its own id or its tree equals the stamp. Comparing trees needs this
# script to run inside the repository with that commit present; give the full 40-character id otherwise.
# Run it only when the owner has asked for a live check. It is never run by a test against the live site.
set -u
BASE="${1:-}"; WANT="${2:-}"
case "$BASE" in http://*|https://*) ;; *) echo "usage: bash tools/verify_live.sh <base URL> [<expected commit>]"; exit 2;; esac
BASE="${BASE%/}"
command -v curl >/dev/null 2>&1 && command -v node >/dev/null 2>&1 || { echo "verify_live: needs curl and node"; exit 2; }
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
PASS=0; FAIL=0
ok() { PASS=$((PASS+1)); echo "  ok    $*"; }
no() { FAIL=$((FAIL+1)); echo "  FAIL  $*"; }

# The only way this script talks to the site: one GET, no body, no credential, no redirect followed.
# Sets CODE (HTTP status, 000 when there was no answer) and CTYPE; the body is in $TMP/body.
get() {
  case "$1" in /api/courses/*|/api/holemap*) echo "verify_live: refusing to request $1"; exit 2;; esac
  case "$1" in /*) ;; *) echo "verify_live: refusing a path that does not start with /: $1"; exit 2;; esac
  local out
  out=$(curl -sS --max-time 20 -X GET -H 'Cache-Control: no-cache' -o "$TMP/body" -w '%{http_code}\t%{content_type}' "$BASE$1" 2>"$TMP/err") || out="000	"
  CODE="${out%%	*}"; CTYPE="${out#*	}"
}

echo "verify_live: $BASE (read-only GET requests)"

# 1. the revision
get /version.json
STAMP=$(node -e '
  const fs = require("fs"); let j = null; try { j = JSON.parse(fs.readFileSync(process.argv[1], "utf8")); } catch { /* not JSON */ }
  const hex = (v) => typeof v === "string" && /^[0-9a-f]{40}$/.test(v);
  if (!j || !hex(j.commit) || !hex(j.tree) || typeof j.dirty !== "boolean") process.exit(1);
  console.log([j.commit, j.tree, j.dirty ? "dirty" : "clean", String(j.built || "")].join(" "));' "$TMP/body" 2>/dev/null) || STAMP=""
if [ "$CODE" != "200" ] || [ -z "$STAMP" ]; then
  no "/version.json: no build stamp (status $CODE, ${CTYPE:-no content type}). A build from before the stamp answers with the app page here; its revision cannot be confirmed by this script"
  LIVE_COMMIT=""; LIVE_TREE=""
else
  read -r LIVE_COMMIT LIVE_TREE LIVE_DIRTY LIVE_BUILT <<<"$STAMP"
  ok "/version.json: commit $LIVE_COMMIT, tree $LIVE_TREE, built $LIVE_BUILT"
  if [ "$LIVE_DIRTY" = "clean" ]; then ok "the build was made from a clean checkout of that commit"
  else no "the build was made with uncommitted changes: it is not exactly that commit"; fi
fi
if [ -n "$WANT" ]; then
  FULL=$(git rev-parse --verify -q "${WANT}^{commit}" 2>/dev/null) || FULL=""
  TREE=""; [ -n "$FULL" ] && TREE=$(git rev-parse --verify -q "${FULL}^{tree}" 2>/dev/null)
  [ -z "$FULL" ] && FULL="$WANT"
  if [ -z "$LIVE_COMMIT" ]; then no "expected $WANT: not confirmed (no build stamp)"
  elif [ "$LIVE_COMMIT" = "$FULL" ]; then ok "live revision is the expected commit $FULL"
  elif [ -n "$TREE" ] && [ "$LIVE_TREE" = "$TREE" ]; then ok "live revision has exactly the content of the expected commit $FULL (same tree $TREE; live commit $LIVE_COMMIT is its promotion)"
  else no "live revision is NOT the expected one: live commit $LIVE_COMMIT (tree $LIVE_TREE), expected $FULL${TREE:+ (tree $TREE)}"; fi
else
  echo "  note  no expected commit given: the revision above is reported, not compared"
fi

# 2. the app shell and its main script
get /
if [ "$CODE" = "200" ] && grep -q 'id="root"' "$TMP/body"; then ok "/ answers with the app page"; else no "/ did not answer with the app page (status $CODE)"; fi
ASSET=$(grep -oE '/assets/[A-Za-z0-9._-]+\.js' "$TMP/body" | head -1)
if [ -z "$ASSET" ]; then no "the app page names no script under /assets/"
else
  get "$ASSET"
  case "$CTYPE" in *javascript*) T=1;; *) T=0;; esac
  if [ "$CODE" = "200" ] && [ "$T" = 1 ] && [ -s "$TMP/body" ]; then ok "$ASSET is served as a script"; else no "$ASSET: status $CODE, ${CTYPE:-no content type}"; fi
fi

# 3. the offline shell files
get /sw.js
if [ "$CODE" = "200" ] && grep -q 'addEventListener("fetch"' "$TMP/body"; then
  ok "/sw.js is served"
  if grep -q '"/version.json"' "$TMP/body"; then ok "/sw.js leaves /version.json to the network"; else no "/sw.js does not exclude /version.json from its cache"; fi
else no "/sw.js: status $CODE"; fi
get /manifest.webmanifest
if [ "$CODE" = "200" ] && grep -q '"name"' "$TMP/body"; then ok "/manifest.webmanifest is served"; else no "/manifest.webmanifest: status $CODE"; fi

# 4. the Worker answers, and refuses account data without a sign-in
get /api/version
if [ "$CODE" = "200" ] && grep -q '"version"' "$TMP/body"; then ok "/api/version: $(head -c 80 "$TMP/body")"; else no "/api/version: status $CODE"; fi
for P in /api/account/me /api/friends /api/friends/view/verifylive0000 /api/account/card/verifylive0000; do
  get "$P"
  if [ "$CODE" = "401" ]; then ok "$P without a sign-in: 401"; else no "$P without a sign-in answered $CODE (expected 401)"; fi
done

echo "verify_live: $PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ] && [ "$PASS" -gt 0 ]
