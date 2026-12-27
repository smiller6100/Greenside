#!/usr/bin/env bash
# Refuses a tree that would reopen the friends exposure (docs/review/p12/accept/RECOVERY_SECURITY.md).
#   bash tools/privacy_deploy_guard.sh [--earlier-consent-build] [<greenside directory>]
#   (default directory: this checkout)   exit 0 = may be deployed
# Build 19749e4 served any signed-in golfer another account's ten latest round snapshots through
# GET /api/account/card/<id>. A tree passes only when
#   1. nothing reads an account's rounds without that account's secret: the account object has no "/card" read and the
#      Worker never fetches it; and
#   2. it is one of the two builds that are known to be closed, and it carries and registers the test that proves it:
#        the consent build   worker/privx_matrix_test.mjs registered in run_all_tests.sh, and the friendship check on
#                            both accounts (worker/friendRoutes.ts, worker/friends.ts); or
#        the patched rollback (rollback-19749e4-privacy)   worker/rollback_privacy_test.mjs registered, and the card
#                            route answering with no rounds.
# A consent build from before the route-matrix test existed (the live build 41550ee = dev 92690e7 is one) has the
# friendship checks and worker/wsg_friends_test.mjs but not the matrix test. It is refused by default, so a new
# deploy can never drop the matrix test; --earlier-consent-build accepts it, for a deliberate rollback to that build
# only. The deploy workflow never passes that option.
# This is a check of the files, so it is quick and needs no install. It does not replace the tests it asks for: the
# regression gate runs them against the built Worker before any deploy. Bare 19749e4 fails every part of this.
# Limit: a workflow can only guard a tree that contains it. Before promoting ANY tree to the live branch, run this
# script from a current checkout against that tree (RECOVERY_SECURITY.md, "Before any promotion").
set -u
EARLIER=0; if [ "${1:-}" = "--earlier-consent-build" ]; then EARLIER=1; shift; fi
DIR="${1:-$(cd "$(dirname "$0")/.." && pwd)}"
bad=0; say() { echo "  REFUSED: $*"; bad=1; }
has() { [ -f "$DIR/$1" ] && grep -qE -- "$2" "$DIR/$1"; }
registered() { [ -f "$DIR/$1" ] && [ -s "$DIR/$1" ] && [ -f "$DIR/run_all_tests.sh" ] && grep -qE "^run \"[^\"]+\" +\"node\" +$1( |\$)" "$DIR/run_all_tests.sh"; }
echo "privacy deploy guard: $DIR"
[ -f "$DIR/worker/index.ts" ] && [ -f "$DIR/worker/UserProfile.ts" ] || { echo "  REFUSED: not a Greenside tree (worker/index.ts or worker/UserProfile.ts is missing)"; echo "PRIVACY GUARD FAIL"; exit 1; }
# 1. the open read is gone
has worker/UserProfile.ts 'endsWith\("/card"\)' && say "worker/UserProfile.ts answers \"/card\" without the account secret (the 19749e4 exposure)"
has worker/index.ts 'https://do/card["`?]' && say "worker/index.ts fetches the account object's \"/card\" read (the 19749e4 exposure)"
# the refusal has to stand in the route itself: the same line elsewhere in the file proves nothing about this one
refuses() { [ -f "$DIR/worker/friends.ts" ] && grep -F -A4 "path.endsWith(\"$1\")" "$DIR/worker/friends.ts" | grep -qE '!\(await s\.get\("fr2:" \+ viewer\)\)\) return J\(.*, 403\)'; }
# 2. one of the two closed builds, with its test registered
consent() {
  # other routes ask /fr/has too, so it counts only where its refusal follows it: in the friend view
  [ -f "$DIR/worker/friendRoutes.ts" ] && grep -F -A1 '/fr/has?id=' "$DIR/worker/friendRoutes.ts" | grep -qE 'friend !== true\) return refuse\(\)' || say "worker/friendRoutes.ts: the viewer-side friendship check (/fr/has) is missing"
  has worker/friendRoutes.ts '/fr-peer/view\?viewer=' || say "worker/friendRoutes.ts: the owner-side consent read (/fr-peer/view) is missing"
  refuses /fr-peer/view || say "worker/friends.ts: the owner's object no longer refuses a viewer it holds no friendship with"
  if has worker/friends.ts 'endsWith\("/fr-peer/list"\)'; then refuses /fr-peer/list || say "worker/friends.ts: the shared friends list no longer refuses a viewer who is not a friend"; fi
  # builds with the one lookup question (Package 14 closeout on): it refuses a golfer who was blocked, whichever way they look
  if has worker/friendRoutes.ts 'function lookUp\('; then
    grep -F -A2 'path.endsWith("/fr-peer/findable")' "$DIR/worker/friends.ts" | grep -qE '\(await s\.get\("blk:" \+ viewer\)\)\) return J\(\{ ok: false \}\)' || say "worker/friends.ts: a golfer who was blocked can look the account up again"
  fi
}
if registered worker/privx_matrix_test.mjs; then
  kind="consent build"
  has worker/privx_matrix_test.mjs '/api/account/card/' || say "worker/privx_matrix_test.mjs no longer checks the account-card route"
  has worker/privx_matrix_test.mjs '/api/friends/view/' || say "worker/privx_matrix_test.mjs no longer checks the friend view"
  consent
elif registered worker/rollback_privacy_test.mjs; then
  kind="patched rollback build"
  has worker/index.ts 'rounds: \[\] \}' || say "worker/index.ts: the card route does not answer with no rounds"
  has worker/rollback_privacy_test.mjs '/api/account/card/' || say "worker/rollback_privacy_test.mjs does not check the account-card route"
elif registered worker/wsg_friends_test.mjs && [ -f "$DIR/worker/friendRoutes.ts" ]; then
  kind="consent build from before the route-matrix test"
  consent
  if [ "$EARLIER" -ne 1 ]; then say "worker/privx_matrix_test.mjs is not present and registered. A new deploy must carry it. For a deliberate rollback to this earlier consent build only: --earlier-consent-build"; fi
else
  kind="unknown build"
  say "neither worker/privx_matrix_test.mjs nor worker/rollback_privacy_test.mjs is present and registered in run_all_tests.sh"
fi
if [ "$bad" -ne 0 ]; then echo "PRIVACY GUARD FAIL ($kind): this tree must not be deployed"; exit 1; fi
echo "PRIVACY GUARD OK ($kind)"
