#!/usr/bin/env bash
# WS-H — permanent guard against unresolved merge-conflict markers. Scans every TRACKED text source file under
# greenside/ (code, styles, html, markdown, config) for lines that are exactly a conflict marker:
#   "<<<<<<< ..."  "======="  ">>>>>>> ..."   (also the diff3 base marker "||||||| ...")
# Only text extensions are listed and grep -I skips binary content, so images/fonts are never scanned. Exit 1 and list file:line on any hit.
# Used as the FIRST suite of run_all_tests.sh and as a pre-build step in .github/workflows/deploy.yml.
set -u
cd "$(dirname "$0")/.."
files=$(git ls-files -- '*.ts' '*.tsx' '*.js' '*.mjs' '*.mts' '*.cjs' '*.jsx' '*.css' '*.html' '*.md' '*.json' '*.jsonc' '*.sh' '*.yml' '*.yaml' '*.toml' '*.txt' 2>/dev/null)
if [ -z "$files" ]; then echo "merge-marker check: no tracked files found (not a git checkout?)"; echo "merge markers: 0 passed, 1 failed"; exit 1; fi
hits=$(printf '%s\n' "$files" | tr '\n' '\0' | xargs -0 grep -I -n -E '^(<<<<<<<( |$)|=======$|>>>>>>>( |$)|\|\|\|\|\|\|\|( |$))' -- 2>/dev/null)
n=$(printf '%s\n' "$files" | wc -l | tr -d ' ')
if [ -n "$hits" ]; then
  echo "Unresolved merge-conflict markers found:"; printf '%s\n' "$hits"
  echo "merge markers: 0 passed, 1 failed ($n files scanned)"; exit 1
fi
echo "merge markers: 1 passed, 0 failed ($n files scanned)"
