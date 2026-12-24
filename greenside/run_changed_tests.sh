#!/usr/bin/env bash
# Targeted test run: only the registered suites and running-app gates that cover what changed.
#   bash run_changed_tests.sh                     files changed against HEAD~1, plus uncommitted and untracked files
#   bash run_changed_tests.sh --base origin/stage-a-live-course
#   bash run_changed_tests.sh --list              say what would run; run nothing
#   bash run_changed_tests.sh --gates=related     only the gates that name a test id / API path from the changed files
#   bash run_changed_tests.sh --gates=none        suites only
#   bash run_changed_tests.sh src/lib/pace.ts     an explicit file list instead of git
# The mapping is derived, not hand-kept (tools/changed_tests.mjs explains how). It falls back to the FULL suite run when
# the runner, the toolchain or a file covered by more than half of the suites changed, and to ALL gates when app source
# changed. It is the inner loop while working; the full regression in CI stays the gate for a branch and for a deploy.
# Gates need Playwright's Chromium on this machine and are run with SHOTS=0. Exit 1 if anything selected fails.
set -u -o pipefail
cd "$(dirname "$0")"
LIST=0; ARGS=()
for a in "$@"; do if [ "$a" = "--list" ]; then LIST=1; else ARGS+=("$a"); fi; done
node tools/changed_tests.mjs ${ARGS[@]+"${ARGS[@]}"} || exit 2
PLAN=$(node tools/changed_tests.mjs --json ${ARGS[@]+"${ARGS[@]}"}) || exit 2
field() { printf '%s' "$PLAN" | node -e 'let s="";process.stdin.on("data",(d)=>s+=d).on("end",()=>{const p=JSON.parse(s);const v=p[process.argv[1]];console.log(Array.isArray(v)?v.join(" "):String(v));})' "$1"; }
FULL=$(field full); SUITES=$(field suites); GATES=$(field gates); ALLG=$(field allGates)
if [ "$FULL" != "true" ] && [ -z "$SUITES" ] && [ -z "$GATES" ]; then echo "== nothing registered covers these changes; nothing was run =="; exit 0; fi
[ "$LIST" = 1 ] && { [ "$FULL" = "true" ] || printf '%s\n' $SUITES; printf '%s\n' $GATES; exit 0; }
rc=0
if [ "$FULL" = "true" ]; then bash run_all_tests.sh || rc=1
elif [ -n "$SUITES" ]; then ONLY="$SUITES" bash run_all_tests.sh || rc=1; fi
if [ -n "$GATES" ]; then
  echo "== building the app for the running-app gates =="
  npx vite build >/dev/null 2>&1 || { echo "== RESULT: FAIL - vite build failed =="; exit 1; }
  npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs --log-level=error || { echo "== RESULT: FAIL - worker bundle failed =="; exit 1; }
  if [ "$ALLG" = "true" ]; then bash ux/run_app_gates.sh || rc=1; else GATES_ONLY="$GATES" bash ux/run_app_gates.sh || rc=1; fi
fi
[ $rc -eq 0 ] && echo "== changed-tests RESULT: PASS ==" || echo "== changed-tests RESULT: FAIL =="
exit $rc
