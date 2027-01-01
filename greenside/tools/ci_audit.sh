#!/usr/bin/env bash
# One browser audit of the release gate, with the same verdict rule and manifest as the suites and the running-app gates.
#   bash tools/ci_audit.sh a11y|premium        (from greenside/, after `npx vite build` and the worker bundle)
# The audit's command is the AUDITS table of tools/ci_plan.mjs. Green only when the command exits 0 AND its last summary
# line says N passed (N above 0), 0 failed. The log goes to ci-logs/audit_<id>.txt and one manifest row to
# ci-logs/manifest_audit_<id>.tsv (AUDIT_LOG_DIR changes the directory); `node tools/ci_plan.mjs averify` reads the rows.
set -u -o pipefail
cd "$(dirname "$0")/.."
ID="${1:-}"
CMD=$(node -e 'import("./tools/ci_plan.mjs").then((m) => { const c = m.AUDITS[process.argv[1]]; if (!c) process.exit(1); console.log(c); })' "$ID") \
  || { echo "ci_audit: unknown audit '$ID' (known: a11y, premium)"; exit 2; }
DIR="${AUDIT_LOG_DIR:-ci-logs}"; mkdir -p "$DIR"
LOG="$DIR/audit_$ID.txt"; MAN="$DIR/manifest_audit_$ID.tsv"
{ echo "# shard audit:$ID"; echo "# commit ${GITHUB_SHA:-$(git rev-parse HEAD 2>/dev/null || echo unknown)}"; } > "$MAN"
t0=$(date +%s)
$CMD 2>&1 | tee "$LOG"; r=${PIPESTATUS[0]}
d=$(( $(date +%s) - t0 ))
s=$(grep -E "[0-9]+ passed, [0-9]+ failed" "$LOG" | tail -1)
p=$(printf '%s' "$s" | grep -oE "[0-9]+ passed" | tail -1 | grep -oE "[0-9]+"); x=$(printf '%s' "$s" | grep -oE "[0-9]+ failed" | tail -1 | grep -oE "[0-9]+")
RC=1; ST=FAIL
if [ "$r" -eq 0 ] && [ "${p:-0}" -gt 0 ] && [ "${x:-1}" -eq 0 ]; then RC=0; ST=OK; fi
printf '%s\taudit:%s\t%s\t%s\t%s\t%s\n' "$ST" "$ID" "${p:-0}" "${x:-0}" "$d" "$ID" >> "$MAN"
echo "# exit $RC" >> "$MAN"
echo "== audit $ID: $ST (${p:-0} passed, ${x:-no summary} failed, command exit $r, ${d}s) =="
exit $RC
