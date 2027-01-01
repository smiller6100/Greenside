#!/usr/bin/env bash
# Every test of the course data engine, each on its own, two at a time. No network: the test clubs are servers on this machine.
#   PY=env/bin/python bash tools/courses/run_tests.sh        (from greenside/; needs requirements.txt and Tesseract 5)
# Green only when every test_*.py here exits 0 with a last line "N passed, 0 failed", N above 0. A test that is missing its library fails; none is skipped.
set -u; cd "$(dirname "$0")/../.."; PY="${PY:-python3}"; OUT="${ENGINE_LOG_DIR:-$(mktemp -d)}"; mkdir -p "$OUT"; export OMP_THREAD_LIMIT=1 NEED_BROWSER=1 PYTHONDONTWRITEBYTECODE=1 PY OUT
one() { t=$(basename "$1" .py); s=$(date +%s); "$PY" "$1" > "$OUT/$t.txt" 2>&1; r=$?; l=$(grep -E '[0-9]+ passed, [0-9]+ failed' "$OUT/$t.txt" | tail -1); if [ $r -eq 0 ] && printf '%s' "$l" | grep -qE '(^|[^0-9])[1-9][0-9]* passed, 0 failed'; then w=OK; else w=FAIL; fi; echo "$w $t: ${l:-no summary, exit $r} ($(( $(date +%s) - s )) s)"; [ $w = OK ] || { grep -E 'FAIL|Error' "$OUT/$t.txt" | head -20; tail -5 "$OUT/$t.txt"; }; }
export -f one; ls tools/courses/test_*.py | xargs -P "${JOBS:-2}" -I{} bash -c 'one {}' | tee "$OUT/result.txt"
n=$(ls tools/courses/test_*.py | wc -l); g=$(grep -c '^OK ' "$OUT/result.txt"); echo "== data engine: $g of $n tests green =="; [ "$n" -gt 0 ] && [ "$g" -eq "$n" ]
