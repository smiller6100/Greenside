#!/usr/bin/env bash
# Block until every GitHub Actions run for a commit has finished, then print ONE line and exit.
#   bash greenside/tools/ci_wait.sh <sha>          (a full or short SHA; default: HEAD)
#   exit 0  every run concluded success (skipped/neutral runs do not count against it)
#   exit 1  at least one run failed, was cancelled or timed out
#   exit 2  no run appeared, the wait timed out, or gh could not be used
# One call replaces polling by hand. It is read-only: it lists runs and nothing else.
# Env: CI_WAIT_TIMEOUT seconds to wait in total (default 3600) · CI_WAIT_INTERVAL seconds between checks (default 30)
#      CI_WAIT_APPEAR seconds to wait for the first run to appear after a push (default 180) · GH_REPO owner/name
set -u
cd "$(dirname "$0")/.."
SHA="${1:-HEAD}"
FULL=$(git rev-parse --verify -q "${SHA}^{commit}" 2>/dev/null) || FULL="$SHA"
SHORT=$(printf '%s' "$FULL" | cut -c1-7)
TIMEOUT="${CI_WAIT_TIMEOUT:-3600}"; EVERY="${CI_WAIT_INTERVAL:-30}"; APPEAR="${CI_WAIT_APPEAR:-180}"
command -v gh >/dev/null 2>&1 || { echo "$SHORT CI: UNKNOWN - the gh CLI is not installed"; exit 2; }
T0=$(date +%s); LAST=""
while :; do
  NOW=$(( $(date +%s) - T0 ))
  if OUT=$(gh api "repos/${GH_REPO:-smiller6100/Greenside}/actions/runs?head_sha=$FULL&per_page=50" \
      --jq '.workflow_runs[] | "\(.status)\t\(.conclusion // "")\t\(.name)\t\(.html_url)"' 2>&1); then
    LAST="$OUT"
    N=$(printf '%s\n' "$OUT" | grep -c .)
    PENDING=$(printf '%s\n' "$OUT" | grep . | grep -vc '^completed	')
    if [ "$N" -gt 0 ] && [ "$PENDING" -eq 0 ]; then
      BAD=$(printf '%s\n' "$OUT" | grep . | awk -F'\t' '$2!="success" && $2!="skipped" && $2!="neutral"' | grep -c .)
      GOOD=$(printf '%s\n' "$OUT" | awk -F'\t' '$2=="success"' | grep -c .)
      DETAIL=$(printf '%s\n' "$OUT" | grep . | awk -F'\t' '{printf "%s%s: %s (%s)", (NR>1?"; ":""), $3, $2, $4}')
      if [ "$BAD" -gt 0 ]; then echo "$SHORT CI: FAIL after ${NOW}s - $DETAIL"; exit 1; fi
      if [ "$GOOD" -eq 0 ]; then echo "$SHORT CI: UNKNOWN after ${NOW}s (no run succeeded) - $DETAIL"; exit 2; fi
      echo "$SHORT CI: PASS after ${NOW}s - $DETAIL"; exit 0
    fi
    if [ "$N" -eq 0 ] && [ "$NOW" -ge "$APPEAR" ]; then echo "$SHORT CI: NONE - no workflow run for this commit after ${NOW}s (is it pushed to a branch that has a workflow?)"; exit 2; fi
  else
    ERR=$(printf '%s' "$OUT" | head -1)
    if [ "$NOW" -ge "$APPEAR" ]; then echo "$SHORT CI: UNKNOWN - gh failed: $ERR"; exit 2; fi
  fi
  if [ "$NOW" -ge "$TIMEOUT" ]; then
    echo "$SHORT CI: TIMEOUT after ${NOW}s - $(printf '%s\n' "$LAST" | grep . | awk -F'\t' '{printf "%s%s: %s", (NR>1?"; ":""), $3, ($1=="completed"?$2:$1)}')"; exit 2
  fi
  sleep "$EVERY"
done
