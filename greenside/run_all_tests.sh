#!/usr/bin/env bash
# A.2e full regression runner: builds every bundle, then runs all maintained non-browser suites.
#
# RUNNER (hardened 2026-12-16) - the verdict comes from process exit status, not from output parsing alone.
#   * The merge-marker guard runs first; if it fails the runner stops before building anything.
#   * Every bundle is deleted before it is rebuilt, and ANY compilation failure stops the runner immediately
#     (exit 1) - no suite can ever run against a stale bundle.
#   * A suite passes only if ALL hold: its process exits 0, it did not time out, it printed a summary line of the
#     form "N passed, M failed" (the last such line counts), M == 0 and N > 0. Output that merely contains "OK",
#     a checkmark or "all passed" is never accepted. Exit 0 with M > 0 is reported as a harness defect and fails.
#   * The runner exits 0 only if every bundle built and every suite passed; otherwise it exits 1.
#
# HOW TO REGISTER (keep these exact one-line forms so parallel merges stay mechanical):
#   bundle <entry.ts> <out>_bundle.mjs [extra esbuild flags]       e.g. bundle src/lib/pace.ts pace_bundle.mjs
#     (--bundle --format=esm are implied; put extra flags such as --alias:react=./worker/_mock_react.mjs after <out>)
#   run "<label>" "<runner>" <file> ["ENV=value ..."]               e.g. run "pace (unit)" "node" worker/p5_pace_test.mjs
#     The test must print "N passed, M failed" and exit non-zero when M > 0 or when it crashes.
#   A legacy line "npx esbuild ... --outfile=x_bundle.mjs >/dev/null 2>&1 && echo ok" is still fail-fast (npx is
#   wrapped below), but new lines should use `bundle`.
# Self-test of this runner (sandboxed copy, deliberate failures): worker/runner_selftest.mjs.
# Env: TEST_PACE=<n> gives every fixed 20-600 ms pause of a test process n times as long (tools/ci_pace.mjs; CI uses 3, because a
#      shared runner answers more slowly than the pauses assume). Assertions are unchanged. Default 1.
#      RUN_TIMEOUT=<seconds> per-suite wall-clock limit (default 900; needs coreutils `timeout`).
#      RUNNER_LOG=<path> (STATS-CI) also writes the complete run to <path>: a header with the exact commit SHA (and
#      whether the tree had uncommitted changes), node version and start time, every per-suite line with its counts,
#      the TOTAL/RESULT lines and the runner's exit code. The runner's own exit status is unchanged.
# CI plan (2026-12-24; docs/PROCESS_EFFICIENCY.md). With none of these set the runner runs every registered suite, as
# before. The registered suites are queued first and then run, so the order and the selection can be decided once:
#      order: suites measured at 2s or less (tools/ci_durations.tsv: the static and pure-unit suites) run first, then
#        the rest in registration order, so a broken build fails in the first seconds. FAST_FIRST=0 keeps the
#        registration order.
#      SHARD=<i>/<n> runs only shard i of n. The assignment is deterministic and balanced by measured duration
#        (node tools/ci_plan.mjs plan <n>); `node tools/ci_plan.mjs verify` proves afterwards that the shards together
#        ran every registered suite exactly once. The merge-marker guard and the bundle build run in every shard.
#      ONLY="<file> <file> ..." runs only those registered suite files (used by run_changed_tests.sh). A file that is
#        not registered is an error, and a selection of zero suites is a failure, never a green run.
#      LIST=1 prints the selected suite files in execution order and exits without building or running anything.
#      FAIL_FAST=1 stops at the first failing suite (the result is FAIL; the suites not run are counted in the log).
#      RUNNER_MANIFEST=<path> writes one tab-separated row per suite (status, file, passed, failed, seconds, name),
#        a "# shard" header and a final "# exit <code>" line: the input of `ci_plan.mjs verify`.
#      These variables are read once and removed from the environment, so a suite that runs a sandboxed copy of this
#      runner (worker/runner_selftest.mjs) is never sharded, filtered or written into the real manifest.
set -u -o pipefail
cd "$(dirname "$0")"
# ---- STATS-CI: exact run log (re-exec through tee; the child sees RUNNER_LOG empty, so nested sandbox runs never append) ----
if [ -n "${RUNNER_LOG:-}" ]; then
  _log="$RUNNER_LOG"; mkdir -p "$(dirname "$_log")" 2>/dev/null
  _sha=$(git rev-parse HEAD 2>/dev/null || echo "unknown"); _dirty=$(git status --porcelain --untracked-files=no 2>/dev/null | wc -l | tr -d ' ')
  { echo "# run_all_tests.sh log"
    echo "# commit: ${GITHUB_SHA:-$_sha}$([ "${_dirty:-0}" != "0" ] && echo " (+${_dirty} uncommitted tracked changes)")"
    echo "# branch: ${GITHUB_REF_NAME:-$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo unknown)}"
    echo "# node: $(node -v 2>/dev/null) · RUN_TIMEOUT=${RUN_TIMEOUT:-900}s · started $(date -u +%Y-%m-%dT%H:%M:%SZ)"
    echo "# host: ${GITHUB_ACTIONS:+GitHub Actions run ${GITHUB_RUN_ID:-?} attempt ${GITHUB_RUN_ATTEMPT:-?}}${GITHUB_ACTIONS:-local}"; echo; } >"$_log"
  RUNNER_LOG= bash "$0" "$@" 2>&1 | tee -a "$_log"; _rc=${PIPESTATUS[0]}
  echo "# runner exit code: $_rc · finished $(date -u +%Y-%m-%dT%H:%M:%SZ)" >>"$_log"
  exit "$_rc"
fi
_SHARD="${SHARD:-}"; _ONLY="${ONLY:-}"; _LIST="${LIST:-}"; _FAIL_FAST="${FAIL_FAST:-}"; _FAST_FIRST="${FAST_FIRST:-1}"; _MANIFEST="${RUNNER_MANIFEST:-}"
unset SHARD ONLY LIST FAIL_FAST FAST_FIRST RUNNER_MANIFEST
if [ -n "$_SHARD" ] && [ -n "$_ONLY" ]; then echo "== RESULT: FAIL - SHARD and ONLY cannot be combined =="; exit 1; fi
_finish() { [ -n "$_MANIFEST" ] && echo "# exit $1" >>"$_MANIFEST"; exit "$1"; }
if [ -n "$_MANIFEST" ] && [ "$_LIST" != 1 ]; then
  mkdir -p "$(dirname "$_MANIFEST")" 2>/dev/null
  _msha=$(git rev-parse --verify -q HEAD 2>/dev/null) || _msha="unknown"
  { echo "# shard ${_SHARD:-1/1}"; echo "# commit ${GITHUB_SHA:-$_msha}"; } >"$_MANIFEST"
fi
exec 3>&2   # RUNNER: original stderr, so fail-fast messages show even when a legacy line redirects to /dev/null
F() { grep -v -E 'workerd@|io-context|jsg/util|sentry|async-io|DNS lookup|overpass|openstreetmap|arcgis|ExperimentalWarning|--import|Serialized' ; }

RUN_TIMEOUT=${RUN_TIMEOUT:-900}
if command -v timeout >/dev/null 2>&1; then _TO="timeout -k 15 $RUN_TIMEOUT"; else _TO=""; fi
RUN_T0=$SECONDS

# ---- bundle helpers (RUNNER) ----
_esbuild_strict() { # <esbuild args...>  (must contain --outfile=<path>)
  local out="" a
  for a in "$@"; do case "$a" in --outfile=*) out="${a#--outfile=}";; esac; done
  if [ -z "$out" ]; then echo "  BUNDLE FAILED: esbuild call without --outfile= ($*)" >&3; exit 1; fi
  rm -f -- "$out"   # never leave a stale bundle behind
  local log rc; log=$(command npx esbuild "$@" 2>&1); rc=$?
  if [ $rc -ne 0 ] || [ ! -s "$out" ]; then
    rm -f -- "$out"
    { echo "  BUNDLE FAILED: $out (esbuild exit $rc)"; printf '%s\n' "$log" | tail -25 | sed 's/^/    /'
      echo "== RESULT: FAIL - bundle compilation failed; no suites were run =="; } >&3
    exit 1
  fi
}
npx() { if [ "${1:-}" = "esbuild" ]; then [ "$_LIST" = 1 ] && return 0; shift; _esbuild_strict "$@"; else command npx "$@"; fi; }
bundle() { # <entry> <out> [extra esbuild flags...]
  [ "$_LIST" = 1 ] && return 0
  local entry="$1" out="$2"; shift 2
  _esbuild_strict "$entry" --bundle --format=esm "$@" --outfile="$out"
  echo "  ${out%.mjs} ok"
}

# ---- suite helper (RUNNER) ----
TOTAL_PASS=0; TOTAL_FAIL=0; SUITES_OK=0; SUITES_BAD=0; BAD_LIST=""
_DEFER=0; Q_N=0; Q_NAME=(); Q_RUNNER=(); Q_FILE=(); Q_ENV=()
run() { # name runner file [env]   (queued between the SUITES markers, run by _run_queue; run at once elsewhere)
  if [ "$_DEFER" = 1 ]; then Q_NAME[$Q_N]="$1"; Q_RUNNER[$Q_N]="$2"; Q_FILE[$Q_N]="$3"; Q_ENV[$Q_N]="${4:-}"; Q_N=$((Q_N+1)); return 0; fi
  _run_now "$@"
}
_in() { case "
$1
" in *"
$2
"*) return 0;; esac; return 1; }   # <newline-separated list> <item>
_run_queue() {
  local plan="tools/ci_plan.mjs" sel="" quick="" order="" i f n=0 all=""
  for ((i=0; i<Q_N; i++)); do all="$all
${Q_FILE[$i]}"; done
  if [ -n "$_SHARD" ]; then
    case "$_SHARD" in [1-9]*/[1-9]*) ;; *) echo "== RESULT: FAIL - SHARD must be <i>/<n> (got '$_SHARD') =="; _finish 1;; esac
    sel=$(node "$plan" shard "${_SHARD%/*}" "${_SHARD#*/}") || { echo "== RESULT: FAIL - no shard plan for SHARD=$_SHARD =="; _finish 1; }
  elif [ -n "$_ONLY" ]; then
    sel=$(printf '%s\n' $_ONLY)
    for f in $sel; do _in "$all" "$f" || { echo "== RESULT: FAIL - ONLY names a file that is not a registered suite: $f =="; _finish 1; }; done
  fi
  if [ "$_FAST_FIRST" = 1 ] && [ -f "$plan" ] && [ -f tools/ci_durations.tsv ]; then quick=$(node "$plan" quick 2>/dev/null) || quick=""; fi
  local pass
  for pass in quick rest; do
    for ((i=0; i<Q_N; i++)); do
      f="${Q_FILE[$i]}"
      if [ -n "$_SHARD$_ONLY" ] && ! _in "$sel" "$f"; then continue; fi
      if _in "$quick" "$f"; then [ $pass = quick ] || continue; else [ $pass = rest ] || continue; fi
      order="$order $i"; n=$((n+1))
    done
  done
  if [ "$_LIST" = 1 ]; then for i in $order; do echo "${Q_FILE[$i]}"; done; exit 0; fi
  [ -n "$_SHARD$_ONLY" ] && echo "   selection: $n of $Q_N registered suites${_SHARD:+ (shard $_SHARD)}"
  if [ "$n" -eq 0 ]; then echo "== RESULT: FAIL - no suite was selected; nothing was tested =="; _finish 1; fi
  local done_n=0
  for i in $order; do
    _run_now "${Q_NAME[$i]}" "${Q_RUNNER[$i]}" "${Q_FILE[$i]}" "${Q_ENV[$i]}"; done_n=$((done_n+1))
    if [ "$_FAIL_FAST" = 1 ] && [ "$SUITES_BAD" -ne 0 ]; then
      [ "$done_n" -lt "$n" ] && { echo "   FAIL_FAST: stopped at the first failing suite; $((n-done_n)) selected suites were NOT run"; BAD_LIST="$BAD_LIST
    - $((n-done_n)) suites not run (FAIL_FAST)"; }
      break
    fi
  done
}
_run_now() { # name runner file [env]
  local name="$1" runner="$2" file="$3" envv="${4:-}"
  local raw rc t0=$SECONDS
  raw=$(mktemp "${TMPDIR:-/tmp}/gs_suite.XXXXXX")
  [ "$runner" = node ] && [ "${TEST_PACE:-1}" != 1 ] && [ -f tools/ci_pace.mjs ] && runner="node --import ./tools/ci_pace.mjs"
  if [ ! -f "$file" ]; then echo "runner: test file not found: $file" >"$raw"; rc=127
  else eval "$envv $_TO $runner $file" >"$raw" 2>&1 </dev/null; rc=$?; fi
  local out; out=$(F <"$raw"); rm -f -- "$raw"
  local res p=0 f=0 why=""
  res=$(printf '%s\n' "$out" | grep -oiE '(^|[^0-9])[0-9]+ passed, [0-9]+ failed' | tail -1 | sed -E 's/^[^0-9]+//')
  if [ -n "$res" ]; then
    p=$(printf '%s' "$res" | sed -E 's/^([0-9]+) passed.*/\1/'); f=$(printf '%s' "$res" | sed -E 's/.* ([0-9]+) failed$/\1/')
  fi
  if [ -n "$_TO" ] && [ $rc -eq 124 ]; then why="TIMEOUT after ${RUN_TIMEOUT}s"
  elif [ -z "$res" ]; then why="NO SUMMARY LINE (expected 'N passed, M failed')"
  elif [ "$f" -gt 0 ]; then why="$f failed"
  elif [ "$p" -eq 0 ]; then why="no assertions ran (0 passed)"; fi
  if [ $rc -ne 0 ]; then why="${why:+$why; }exit code $rc"
  elif [ -n "$why" ] && [ "$f" -gt 0 ]; then why="$why; exited 0 despite failures (harness defect)"; fi
  TOTAL_PASS=$((TOTAL_PASS+p))
  local line; line=$(printf '%s\n' "$out" | grep -iE '[0-9]+ passed, [0-9]+ failed' | tail -1 | sed -E 's/^[[:space:]]+//')
  if [ -z "$why" ]; then
    SUITES_OK=$((SUITES_OK+1)); printf "  OK   %-34s %s (%ss)\n" "$name" "$line" "$((SECONDS-t0))"
    [ -n "$_MANIFEST" ] && [ "$_DEFER" = 2 ] && printf 'OK\t%s\t%s\t%s\t%s\t%s\n' "$file" "$p" "$f" "$((SECONDS-t0))" "$name" >>"$_MANIFEST"
  else
    [ -n "$_MANIFEST" ] && [ "$_DEFER" = 2 ] && printf 'FAIL\t%s\t%s\t%s\t%s\t%s\n' "$file" "$p" "$f" "$((SECONDS-t0))" "$name" >>"$_MANIFEST"
    [ "$f" -gt 0 ] || f=1
    TOTAL_FAIL=$((TOTAL_FAIL+f)); SUITES_BAD=$((SUITES_BAD+1)); BAD_LIST="$BAD_LIST
    - $name ($file): $why"
    printf "  FAIL %-34s %s [%s] (%ss)\n" "$name" "${line:-}" "$why" "$((SECONDS-t0))"
    { printf '%s\n' "$out" | grep -iE 'FAIL|Error|assert' | head -5; printf '%s\n' "$out" | tail -8; } | sed 's/^/       | /'
  fi
}

if [ "$_LIST" != 1 ]; then
echo "== merge-marker guard =="
run "merge-marker guard (first)"    "bash" scripts/check_merge_markers.sh
if [ "$SUITES_BAD" -ne 0 ]; then echo "== RESULT: FAIL - unresolved merge markers; nothing else was run =="; _finish 1; fi

echo "== building bundles =="
fi
# RUNNER:BUNDLES-BEGIN
bundle worker/_reg_rt_entry.ts      reg_rt_bundle.mjs
bundle worker/index.ts              worker_bundle.mjs
bundle src/lib/golf.ts              golf_bundle.mjs
bundle worker/_rt_entry.ts          rt_bundle.mjs
bundle src/lib/tz.ts                tz_bundle.mjs
bundle worker/cardSanitize.ts      card_sanitize_bundle.mjs
bundle worker/pinSuggest.ts        pinsuggest_bundle.mjs
bundle src/lib/courseAlias.ts      course_alias_bundle.mjs
bundle worker/providerCards.ts     provider_cards_bundle.mjs
bundle worker/osmCourse.ts         worker/osmcourse_bundle.mjs
bundle worker/scanCard.ts          worker/scancard_bundle.mjs
bundle src/lib/courseSetup.ts       worker/coursesetup_bundle.mjs
bundle src/lib/cardScope.ts         worker/cardscope_bundle.mjs
bundle src/lib/courseReady.ts       worker/courseready_bundle.mjs
bundle worker/stateSurvey.ts        worker/statesurvey_bundle.mjs
bundle src/lib/clubCard.ts          worker/clubcard_bundle.mjs
bundle tools/courses/assemble.ts   worker/assemble_bundle.mjs --platform=node
bundle src/lib/cardLevel.ts         worker/cardlevel_bundle.mjs
bundle worker/cardValidate.ts        worker/cardvalidate_bundle.mjs
bundle src/lib/useRound.ts          uc_bundle.mjs --alias:react=./worker/_mock_react.mjs
bundle src/lib/account.ts           acct_bundle.mjs
bundle src/lib/outbox.ts            outbox_bundle.mjs
bundle src/lib/pickQueue.ts         pickqueue_bundle.mjs
bundle src/lib/holeNav.ts           holenav_bundle.mjs
bundle src/lib/gpsPolicy.ts         gpspolicy_bundle.mjs
bundle src/lib/bag.ts               bag_bundle.mjs
bundle src/lib/caddie.ts            caddie_bundle.mjs
bundle worker/weather.ts            weather_bundle.mjs
bundle src/lib/scorecardImport.ts   scimport_bundle.mjs
bundle src/lib/history.ts           hist_bundle.mjs
bundle src/lib/handicap.ts          hcp_bundle.mjs --alias:react=./worker/_mock_react.mjs
bundle src/lib/highlights.ts        highlights_bundle.mjs
bundle src/lib/pace.ts              pace_bundle.mjs
bundle src/lib/playPlan.ts          playplan_bundle.mjs
bundle worker/_intel_entry.ts       intel_bundle.mjs
bundle worker/_intel8_entry.ts      intel8_bundle.mjs   # INTEL8
bundle src/lib/tournament.ts        tourcore_bundle.mjs
bundle worker/tournament.ts         tourengine_bundle.mjs
bundle worker/_t5_entry.ts          t5formats_bundle.mjs   # WS-T5
bundle worker/_pstats_entry.ts      pstats_bundle.mjs
bundle worker/_sim_entry.ts         sim_bundle.mjs   # simulator golf
bundle worker/_past_entry.ts        past_bundle.mjs   # Add a past round: one card
bundle worker/_cupstats_entry.ts    cupstats_bundle.mjs   # WS-CUPSTATS
bundle src/lib/tourFormats.ts       tourformats_bundle.mjs
bundle src/lib/roundDelta.ts        rounddelta_bundle.mjs   # WS-DELTA
bundle worker/roundStore.ts         roundstore_bundle.mjs   # STORE
bundle worker/commissioners.ts     commish_bundle.mjs   # COMMISH
bundle worker/facilityAuth.ts       facauth_bundle.mjs   # COURSE-COMP
bundle worker/fixtures/prestore_0866fa9/worker/index.ts prestore_bundle.mjs   # STORE2 (pre-STORE production build, rollback test)
bundle worker/_tour7_entry.ts       tour7_bundle.mjs   # TOUR7
bundle worker/_whs8_entry.ts        whs8_bundle.mjs    # WHS8
bundle worker/_statsci_entry.ts      statsci_bundle.mjs   # STATS-CI
bundle worker/_stats9_entry.ts       stats9_bundle.mjs   # STATS9
bundle worker/_p16_entry.ts          p16_bundle.mjs      # Package 16
bundle worker/_p16b_entry.ts         p16b_bundle.mjs --external:react     # Package 16 Phase B
bundle worker/_shapes_entry.ts       shapes_bundle.mjs --external:react     # mapped shapes: the one rule
bundle src/lib/spectDelta.ts         spectdelta_bundle.mjs   # SPECT
bundle worker/spectRoutes.ts        spectroutes_bundle.mjs   # SPECT
bundle src/lib/gs2Link.ts           gs2link_bundle.mjs   # Workstream G
bundle worker/spectHub.ts           specthub_bundle.mjs   # SPECT
bundle worker/_clean8_entry.ts       clean8_bundle.mjs   # CLEAN8
bundle worker/publicSchemas.ts       pubschemas_bundle.mjs   # PRIV8
bundle worker/_games9_entry.ts        games9_bundle.mjs   # GAMES9
bundle src/lib/compContext.ts        ctx9_bundle.mjs   # CTX9
bundle worker/_p13nav_entry.ts       p13nav_bundle.mjs # P13 addresses + Course Management figures
bundle worker/_cup9_entry.ts         cup9_bundle.mjs   # CUP9
bundle src/lib/opsReport.ts           ops_report_bundle.mjs     # P18 the club's day, week and month
bundle tools/courses/layouts.ts       layouts_bundle.mjs --platform=node   # P18A which hole of the map is which hole of the card
bundle src/lib/courseToday.ts         course_today_bundle.mjs  # P18 the course as it is today
bundle src/lib/holeAssoc.ts           assoc_bundle.mjs  # P12 course measurement + hole association
bundle worker/_rv1_entry.ts           rv1_bundle.mjs --alias:react=./worker/_mock_react.mjs   # RV1
bundle worker/_rv2_entry.ts           rv2_bundle.mjs   # RV2
bundle worker/sharedMap.ts            sharedmap_bundle.mjs  # P12R3 shared-map identity / load / bank path (fail-closed tests)
bundle worker/mapCenter.ts            mapcenter_bundle.mjs  # P12R3 Mapping Center store (module-level test on node:sqlite)
bundle worker/sandboxSim.ts sandboxsim_bundle.mjs   # P13 (workstream D)
bundle worker/_p15live_entry.ts p15live_bundle.mjs   # P15 (workstream F)
bundle worker/displayCourse.ts displaycourse_bundle.mjs   # GAP3
bundle worker/cardCorrect.ts          cardcorrect_bundle.mjs  # P12E round course / tee correction (pure validators)
bundle worker/entitlements.ts         entitle_bundle.mjs  # P12 final (H) entitlement decision (pure)
bundle src/lib/teeCat.ts              teecat_bundle.mjs  # FINAL 2 tee categories (pure rules)
bundle worker/_build_entry.ts        build_bundle.mjs  # P17-3 holes proposed from the scorecard and the ground (pure)
# RUNNER:BUNDLES-END

[ "$_LIST" = 1 ] || echo "== running suites =="
_DEFER=1   # the registrations below are queued; _run_queue (after the END marker) selects, orders and runs them
# RUNNER:SUITES-BEGIN
run "RUNNER self-test (sandboxed)"  "node" worker/runner_selftest.mjs   # RUNNER
run "phase0 (org core)"            "npx tsx" worker/phase0_test.mts
run "phase0 integration"           "npx tsx" worker/phase0_integration_test.mts
run "phase1 org"                   "npx tsx" worker/phase1_org_test.mts
run "stage_a GPS identity/consent" "node --experimental-strip-types" worker/stage_a_gps_test.mts
run "stage_a runtime"              "node" worker/stage_a_runtime_test.mjs
run "stage_a worker auth"          "node" worker/stage_a_worker_auth_test.mjs
run "stage_a consent client"       "node" worker/stage_a_consent_client_test.mjs
run "stage_a1 tz"                  "node" worker/stage_a1_tz_test.mjs "TZ=Asia/Tokyo"
run "stage_a2a registration"       "node" worker/stage_a2a_reg_test.mjs
run "stage_a2b registration"       "node" worker/stage_a2b_reg_test.mjs
run "stage_a2c registration"       "node" worker/stage_a2c_reg_test.mjs
run "stage_a2d scoring"            "node" worker/stage_a2d_scoring_test.mjs
run "stage_a2d recovery"           "node" worker/stage_a2d_recovery_test.mjs
run "stage_a2d hcp math"           "node" worker/stage_a2d_hcp_math_test.mjs
run "stage_a2e e2e (144/36)"       "node" worker/stage_a2e_e2e_test.mjs
run "stage_a2e perf/reliability"   "node" worker/stage_a2e_perf_test.mjs
run "stage_a2e formats-default"    "node" worker/stage_a2e_formats_test.mjs
run "stage_a2e reset verify (real)" "node" worker/stage_a2e_reset_verify_test.mjs
run "stage_a2e pilot security"     "node" worker/stage_a2e_pilot_security_test.mjs
run "stage_a2f F1 secure reset"    "node" worker/stage_a2f_reset_test.mjs
run "stage_a2f F2 claim lifecycle" "node" worker/stage_a2f_claim_test.mjs
run "stage_a2f F3 containment"     "node" worker/stage_a2f_containment_test.mjs
run "stage_a2f F5 pilot (prod org)" "node" worker/stage_a2f_pilot_security_test.mjs
run "stage_a2f preflight (#1,#2,#4)" "node" worker/stage_a2f_preflight_test.mjs
run "stage_a2g team-aware grouping" "node" worker/stage_a2g_grouping_test.mjs
run "ux standings (fresh outing)"   "node" worker/stage_ux_standings_test.mjs
run "stage_a2h auto-form groups"    "node" worker/stage_a2h_autoform_test.mjs
run "stage_a2h corrections"         "node" worker/stage_a2h_corrections_test.mjs
run "stage_a3 grouping foundations" "node" worker/stage_a3_groups_test.mjs
run "stage_a3 group check-in (QR)"   "node" worker/stage_a3_checkin_test.mjs
run "stage_a3 identity (ownership)"  "node" worker/stage_a3_identity_test.mjs
run "stage_a3 candidate vs invite"   "node" worker/stage_a3_candidate_test.mjs
run "stage_a3 entry-paths matrix"    "node" worker/stage_a3_entrypaths_test.mjs
run "stage_a3 reliability (final)"   "node" worker/stage_a3_reliability_test.mjs
run "stage_a3 recovery (D4)"         "node" worker/stage_a3_recovery_test.mjs
run "stage_a3 unified join (code)"   "node" worker/stage_a3_join_test.mjs
run "stage_a3 walk-up modes (D5)"    "node" worker/stage_a3_walkup_test.mjs
run "stage_a3 field scale (144/36)"  "node" worker/stage_a3_scale_test.mjs
run "cup multicourse (Ryder)"      "node" worker/cup_multicourse_test.mjs
run "cup ownership (Ryder)"        "node" worker/cup_ownership_test.mjs
run "cup stats (Ryder)"            "node" worker/cup_stats_test.mjs
run "cup invite (Ryder R-SHARED-2)" "node" worker/cup_invite_test.mjs
run "cup match status (Ryder hub)"  "node" worker/cup_matchstatus_test.mjs
run "cup roster security (Ryder)"  "node" worker/cup_roster_security_test.mjs
run "cup seat security 2 (Ryder)" "node" worker/cup_seat_security2_test.mjs
run "cup commissioner security (WS-B)" "node" worker/cup_commish_security_test.mjs
run "A1 score-op integrity (Cup+Round)" "node" worker/a1_score_ops_test.mjs
run "P0-CUP Cup op recovery (rev gate)" "node" worker/p0cup_ops_test.mjs
run "package A history contract"   "node" worker/package_a_history_test.mjs
run "package A acceptance (2acct)"  "node" worker/package_a_acceptance_test.mjs
run "package A client corrections"  "node" worker/package_a_client_test.mjs
run "package B1 scoring sync (DO)"   "node" worker/b1_scoring_sync_test.mjs
run "package B1 durable outbox"      "node" worker/b1_outbox_test.mjs
run "XG side-game pick queue (wolf / BBB / press intents)" "node" worker/xg_pickqueue_test.mjs
run "side-game pick operations (desired state, duplicates, two golfers, old clients)" "node" worker/pick_ops_test.mjs
run "package B1 D-closure (D02/D04)" "node" worker/b1_dclosure_test.mjs
run "package B2 scoring correctness" "node" worker/b2_scoring_correctness_test.mjs
run "package B2 account convergence"  "node" worker/b2_account_history_test.mjs
run "package B3 preferences"       "node" worker/b3_prefs_test.mjs
run "unit display propagation"      "node" worker/unit_display_test.mjs
run "shared hole logic + eligibility" "node" worker/format_parity_test.mjs
run "shared hole adapters (pure rules)" "node" worker/hole_adapter_test.mjs
run "P3 course intel (pure rules)"   "node" worker/p3_course_intel_test.mjs
run "P3 catalog routes (worker+DOs)" "node" worker/p3_catalog_routes_test.mjs
run "P3b tee geometry + map keys"   "node" worker/p3b_tee_geometry_test.mjs
run "P3b map keys routes (worker+DOs)" "node" worker/p3b_map_keys_routes_test.mjs
run "P3b later course association"  "node" worker/p3b_later_assoc_test.mjs
run "P3b scorecard corpus"           "node" worker/p3b_scorecard_corpus_test.mjs
run "WS-CID map identity (pure)"     "node" worker/cid_map_identity_test.mjs
run "WS-CID map identity routes"     "node" worker/cid_map_identity_routes_test.mjs
run "owner3 fairway stat schema"     "npx tsx" worker/owner3_fairway_test.mts
run "hole-experience pref integrity" "node" worker/hole_experience_prefs_test.mjs
run "useGps lifecycle"              "node" worker/gps_lifecycle_test.mjs
run "shot tracking (shared)"          "node" worker/shot_tracking_test.mjs
run "package B3 handicap (9-hole)" "node" worker/b3_handicap_test.mjs
run "package B3 course integrity"  "node" worker/b3_integrity_test.mjs
run "package B4 hole nav + QA/QC"  "node" worker/b4_holenav_test.mjs
run "package B4 gps policy"        "node" worker/b4_gpspolicy_test.mjs
run "package B5 my bag + club rec" "node" worker/b5_bag_test.mjs
run "package B5 scorecard import"  "node" worker/b5_import_test.mjs
run "package B5 personal bests"    "node" worker/b5_highlights_test.mjs
run "hole merge"                   "node" worker/hole_merge_test.mjs
run "x-screen consistency (hcp)"   "node" worker/xscreen_consistency_test.mjs
run "P5 pace intelligence (unit)"   "node" worker/p5_pace_test.mjs
run "P5 pace/ranger worker routes"  "node" worker/p5_ranger_test.mjs
run "F course intelligence (unit)"  "node" worker/p5_intel_test.mjs
run "F intel routes (TV/prog/rpt)"  "node" worker/p5_intel_routes_test.mjs
run "F2 intel routes (shared/TV/rpt)" "node" worker/p5_intel2_routes_test.mjs
run "WS-F intel (unit: obs/conf/TV)"  "node" worker/p5_intel3_test.mjs
run "WS-F intel routes (consent/TV)" "node" worker/p5_intel3_routes_test.mjs
run "WS-CID consent tombstones (pure)" "node" worker/cid_consent_test.mjs
run "WS-CID consent hardening routes" "node" worker/cid_consent_routes_test.mjs
run "P4 league core (pure)"        "node" worker/p4_league_core_test.mjs
run "P4 league DO endpoints"        "node" worker/p4_league_do_test.mjs
run "P4 league integrity (pure)"   "node" worker/p4_league_integrity_core_test.mjs
run "P4 league integrity (DO)"     "node" worker/p4_league_integrity_test.mjs
run "Integrity2 league (pure)"      "node" worker/integrity2_league_core_test.mjs
run "Integrity2 league (DO, adv.)"  "node" worker/integrity2_league_test.mjs
run "T1 tournament rules (pure)"    "node" worker/t1_tournament_core_test.mjs
run "T0 tournaments (full worker)"  "node" worker/t0_tournament_test.mjs
run "T2 tournaments multi-round"    "node" worker/t2_tournament_multiround_test.mjs
run "WS-H personal stats pipeline"  "node" worker/ws_h_stats_test.mjs
run "WS-SV stats exclude impossible values" "node" worker/ws_sv_stats_test.mjs
run "WS-SV score/stat integrity (server paths)" "node" worker/ws_sv_integrity_test.mjs
run "SV2 putts/strokes corrections (every format)" "node" worker/ws_sv2_corrections_test.mjs
run "Simulator golf: record, card reader, statistics" "node" worker/sim_unit_test.mjs
run "Add a past round: one card, outdoor or simulator" "node" worker/past_card_test.mjs
run "Simulator golf: scan route, storage, privacy" "node" worker/sim_routes_test.mjs
run "WS-CUPSTATS cup history export" "node" worker/ws_cupstats_test.mjs
run "CUPSTATS2 cup history integrity" "node" worker/ws_cupstats2_test.mjs
run "T3 tournament formats (pure)" "node" worker/t3_tourformats_core_test.mjs
run "T3 tournaments admin (worker)" "node" worker/t3_tournament_admin_test.mjs
run "T3 large field 144 (perf)"     "node" worker/t3_tournament_largefield_test.mjs
run "Integrity3 tournament gate"   "node" worker/integrity3_tour_gate_test.mjs
run "Integrity3 league journeys"   "node" worker/integrity3_league_test.mjs
run "T5 tournament formats (pure)" "node" worker/t5_tourformats_core_test.mjs          # WS-T5
run "T5 formats + sharing (worker)" "node" worker/t5_tournament_formats_test.mjs     # WS-T5
run "T6 tournaments (worker)" "node" worker/t6_tournament_test.mjs
run "WS-LG league card readiness"  "node" worker/wslg_league_readiness_test.mjs
run "P0-TOUR distributed integrity" "node" worker/p0_tour_integrity_test.mjs
run "TOUR4 tournament integrity 2" "node" worker/tour4_integrity_test.mjs
run "COURSE-COMP club vs private competitions" "node" worker/coursecomp_test.mjs
run "TOUR7 live privacy (raw frames)" "node" worker/tour7_live_privacy_test.mjs
run "TOUR7 WHS allowances (pure)" "node" worker/tour7_whs_test.mjs
run "TOUR7 formats + integrity" "node" worker/tour7_formats_test.mjs
run "WHS8 independent WHS fixtures (pure)" "node" worker/whs8_fixtures_test.mjs
run "WHS8 tournament WHS correctness (worker)" "node" worker/whs8_formats_test.mjs
# WS-DELTA — versioned delta broadcasts (pure, mixed legacy/delta clients on the real DO, 144-golfer bench)
run "WS-DELTA delta core (pure)"    "node" worker/delta_unit_test.mjs
run "WS-DELTA mixed clients (DO)"   "node" worker/delta_broadcast_test.mjs
run "WS-DELTA large-field bench"    "node" worker/delta_largefield_bench.mjs
run "STORE layer (pure, crash points)" "node" worker/store_unit_test.mjs
run "STORE real DO restarts + old-format round trip" "node" worker/store_round_test.mjs
run "STORE2 rollback (real old build vs new)" "node" worker/store_rollback_test.mjs
run "LGCID league readiness states" "node" worker/lgcid_readiness_test.mjs
run "LGCID admin claimmap" "node" worker/lgcid_claimmap_test.mjs
run "LGCID consent re-consent/races" "node" worker/lgcid_consent_routes_test.mjs
run "LGDASH9 league start + dashboard" "node" worker/lgdash9_start_test.mjs
run "P10 league start (B provenance, C recovery, D account binding, F coords)" "node" worker/p10_league_start_test.mjs
run "P11 course data (provider ids, scanned rows, aliases)" "node" worker/p11_course_data_test.mjs
run "P11 real-course corpus (official cards)" "node" worker/p11_corpus_test.mjs
run "P11 identity, coordinate provenance, provider validation" "node" worker/p11_identity_test.mjs
run "P11 competition course gate (server side)" "node" worker/p11_gate_test.mjs
run "P11 course reconciliation tool" "node" worker/p11_reconcile_test.mjs
run "P11 OSM hole generation (real Brandybrook OSM data)" "node" worker/p11_osm_brandybrook_test.mjs
run "P11 nine-hole and 27-hole stroke allocation" "node" worker/p11_nine_hole_strokes_test.mjs
run "P11 universal course mapper (admin, real OSM data)" "node" worker/p11_mapper_test.mjs
run "P11 capacity: 20 courses / 400 golfers / outage recovery" "node" worker/capacity20_bench.mjs
run "P12 course measurement + hole association (real Marquette GC OSM)" "node" worker/p12_assoc_test.mjs
run "P12 Course Data Admin workspace (server)" "node" worker/p12_admin_test.mjs
run "P12 sandbox club + synthetic test course" "node" worker/p12_sandbox_test.mjs
run "P12R map integrity (review findings, real OSM fixtures)" "node" worker/p12r_integrity_test.mjs
run "P12R real-course corpus (official Legend cards vs OSM)" "node" worker/p12_realcourse_test.mjs
run "P12R3 shared-map integrity + verified-map conflicts (real OSM fixtures)" "node" worker/p12r3_integrity_test.mjs
run "P12R3 universal OSM engine + worldwide corpus (geometry only)" "node" worker/p12r3_universal_test.mjs
run "P12R history: deletion generations" "node" worker/p12r_history_test.mjs
run "P12E round course / tee correction + history integrity" "node" worker/p12e_correct_test.mjs
run "P12R rollback safety (Package 11 build on current data)" "node" worker/p12r_rollback_test.mjs
run "P12R3 sandbox and account security" "node" worker/p12r3_sandbox_test.mjs
run "P12R3 review: map authority (rename, cache, partial card, layout publish, admin pin)" "node" worker/p12r3_review_test.mjs
run "P12R3 account-based platform administration" "node" worker/p12r3_adminauth_test.mjs
run "P12 final commercial readiness (entitlements, admin recovery, health, export)" "node" worker/p12f_commercial_test.mjs
run "P12 final cross-tenant access matrix" "node" worker/p12f_tenant_matrix_test.mjs
run "P12R3 integration (admin gate x shared map x workspace x sandbox x engine)" "node" worker/p12r3_integration_test.mjs
run "P12R3 mapping workspace workflow (draft, preview, publish, revisions)" "node" worker/p12r3_workspace_test.mjs
run "P12R3 Mapping Center (automatic review tasks, dedup, caps, outage, revalidation)" "node" worker/p12r3_mapcenter_test.mjs
run "DISPLAY-B course displays (course independent of live activity, markers, privacy, tenants, holds, fallbacks)" "node" worker/display_course_test.mjs
run "GAP3 course display completion (several courses, composed nines, push socket, provider recovery, branding on displays)" "node" worker/display_gap3_test.mjs
run "P12F tee distances along the centreline + selected-tee validation (own tees kept, wrong courses rejected)" "node" worker/p12f_teefit_test.mjs
run "P12F stored-map audit (read-only, paged) + Mapping Center capture (missing courses, card conflicts, duplicates, provider failures)" "node" worker/p12f_mapaudit_test.mjs
run "P12F league start course validation (catalogued validated, custom card unvalidated)" "node" worker/p12f_league_gate_test.mjs
run "P12R3 golfer pin suggestions (plausibility, binding, abuse controls, review)" "node" worker/p12r3_pins_test.mjs
run "P12R3 nine-to-loop assignment (27/36-hole fixtures, banking, admin apply with a loop)" "node" worker/p12r3_loops_test.mjs
run "P12R3 card unit (recorded per course; metric card end to end)" "node" worker/p12r3_cardunit_test.mjs
run "P12R3 structural hold policy (outside the boundary / reversed, no false hold on real courses)" "node" worker/p12r3_structhold_test.mjs
run "P12R3 integration 2 (Mapping Center x pins x structural holds x loop assignment)" "node" worker/p12r3_integration2_test.mjs
run "P12R3 Mapping Center store (large queue order and totals, met again, golfer-driven outage re-check, no-location task)" "node" worker/p12r3_mcstore_test.mjs
run "P12R3 upgrade paths (Package 11 banked map that fails the card; round-2 pin suggestions)" "node" worker/p12r3_upgrade_test.mjs
run "P12R3 administrator geometry (far-from-course rule, audited override)" "node" worker/p12r3_admingeo_test.mjs
run "P12F publish without imagery (audited acknowledgement) + course location from the workspace" "node" worker/p12f_noref_test.mjs
run "P13 sandbox experience (simulation, audited reset, every test-club event isolated)" "node" worker/p13_sandbox_test.mjs
run "P15 Live Course (who is out now, every format, one state, simulation, consent)" "node" worker/p15_live_test.mjs
run "P13 canonical course identity across entry points; no admin access by selecting a course" "node" worker/p13_identity_test.mjs
run "PREMIUM audit rules" "node" worker/premium_audit_checks_test.mjs
run "STATS-CI fairway stats (all sources + Cup)" "node" worker/statsci_fairway_test.mjs
run "STATS9 fairway direction integrity + Stats semantics" "node" worker/stats9_test.mjs
run "P16 round report" "node" worker/p16_report_test.mjs
run "P16 course intelligence" "node" worker/p16_intel_test.mjs
run "P16 issues" "node" worker/p16_issues_test.mjs
run "P16 upgrade, rollback to the live release and the clean-up timer" "node" worker/p16_rollback_test.mjs
run "P16B tracked shots: owner, two phones, deletion, club distances" "node" worker/p16b_shots_test.mjs
run "P16B tracked shots when things go wrong: late answers, limits, expiry, test rounds, carry" "node" worker/p16b_sync_test.mjs
run "P16B upgrade from Phase A, rollback to it, forward again" "node" worker/p16b_rollback_test.mjs
run "COMMISH multiple commissioners" "node" worker/commish_test.mjs
run "INTEL-NAV intelligence (unit)" "node" worker/intelnav_unit_test.mjs
run "INTEL-NAV routes (dedup/authz)" "node" worker/intelnav_routes_test.mjs
run "INTEL8 intelligence (unit)" "node" worker/intel8_test.mjs
run "INTEL8 routes (alias/children)" "node" worker/intel8_routes_test.mjs
run "SPECT spectator delta core (pure)" "node" worker/spect_unit_test.mjs
run "SPECT spectator sockets + legacy reads (DO)" "node" worker/spect_test.mjs
run "OWNER5-HOLE OSM hole-way orientation" "node" worker/owner5_holemap_orient_test.mjs
run "OWNER5B resume landing" "node" worker/owner5b_resume_test.mjs
run "CLEAN8 data source + §11 invariants" "node" worker/clean8_test.mjs
run "DESK8 public status + desktop shell routing" "node" worker/desk8_status_test.mjs
run "PRIV8 public allowlists (raw wire)" "node" worker/priv8_test.mjs
run "ROUND8 home resume" "node" worker/round8_resume_test.mjs
run "FACSEC8 facility staff authority" "node" worker/facsec8_test.mjs
run "PREMIUM ops staff roster names" "node" worker/prem_ops_staffnames_test.mjs
run "CTX9 competition context + authority" "node" worker/ctx9_test.mjs
run "P15-E delete a competition + staff authority is not participation" "node" worker/p15_delete_test.mjs
run "P15 review: repeated, final and interrupted deletions" "node" worker/p15_review_test.mjs
run "P15 release: team results, reopened results, simultaneous deletions" "node" worker/p15_release_test.mjs
run "P15 review: sharing with a club needs both sides" "node" worker/p15_consent_test.mjs
run "Shared for pace, never scores" "node" worker/s1_pace_scores_test.mjs
run "P15 review: course questions for a person, trustworthy handicap inputs" "node" worker/p15_data_test.mjs
run "P13 personal and Course Management addresses, dashboard figures, golfer view of a club event" "node" worker/p13_cmdash_test.mjs
run "PERF8 update safety + PWA/code-split contract" "node" worker/perf8_unit_test.mjs
run "MODAL9 popup dismissal contract (static)" "node" worker/modal9_static_test.mjs
run "LOAD9 loading: 4404 socket, durable push skip, loader contract" "node" worker/load9_unit_test.mjs
run "GAMES9 game catalog fixtures (pure)" "node" worker/games9_test.mjs
run "LGSCHED9 schedule + event rules (pure)" "node" worker/lgsched9_core_test.mjs
run "LGSCHED9 league scheduling (DO)" "node" worker/lgsched9_league_test.mjs
run "CUP9 Ryder Cup WHS/concessions/stop policy/privacy" "node" worker/cup9_test.mjs
run "WSF shotgun allocation (pure + tournament engine)" "node" worker/wsf_shotgun_test.mjs
run "WSF league season: schedules, make-up, commissioner, account attach" "node" worker/wsf_league_season_test.mjs
run "WSF Ryder Cup team points, halves, concessions, early finishes, finalize" "node" worker/wsf_cup_points_test.mjs
run "CUP9 clubhouse display sockets + revocation" "node" worker/cup9_tv_test.mjs
run "CUP9 private tournament child rounds (intel)" "node" worker/cup9_intel_test.mjs
run "CUP9 intel association evidence set (precision/recall)" "node" worker/cup9_intel_eval_test.mjs
run "PAR9 scorecard trust (pure)" "node" worker/par9_scorecard_test.mjs
run "PAR9 scorecard-first routes (worker+DOs)" "node" worker/par9_routes_test.mjs
run "WSG friends with consent (security)" "node" worker/wsg_friends_test.mjs
run "P13 invitations: one scheme, participation only" "node" worker/p13_invite_test.mjs
run "P13 planned rounds: replies, privacy, one round" "node" worker/p13_play_test.mjs
run "P14 golfer search, schedule, notifications, plan names" "node" worker/p14_friends_test.mjs
run "Privacy closure: who can read another account (route matrix)" "node" worker/privx_matrix_test.mjs
run "Privacy closure: live-build data, patched rollback, roll-forward" "node" worker/privx_recovery_test.mjs
run "WSG event branding validation (sponsors)" "node" worker/wsg_sponsors_test.mjs
run "WSG registration links stay in their event" "node" worker/wsg_links_test.mjs
run "WSG GS2 link rules for the scanner (pure)" "node" worker/wsg_gs2link_test.mjs
run "GAP4 sandbox competitions tester-only, account league list, rate limits + audit, deletion request, course claims" "node" worker/gap4_test.mjs
run "P12F cross-stream integration (displays x sandbox, Mapping Center one path, league gate x corrections, friends x sandbox, entitlements)" "node" worker/p12f_integration_test.mjs
run "FINAL 2 tee categories (lib, everyday per-golfer cards, outing, league, tournament, Ryder Cup, history per-golfer correction)" "node" worker/final2_teecat_test.mjs
run "FINAL geocode miss memo (provider demand)" "node" worker/final_geocode_miss_test.mjs
run "GAP1 map warm-up during a provider outage (provider memo)" "node" worker/gap1_warm_outage_test.mjs
run "GAP1 identity model: revisions on rounds, tasks and pins" "node" worker/gap1_identity_test.mjs
run "GAP1 numbering inference (decisive margin) + wrong nine pairs" "node" worker/gap1_numbering_test.mjs
run "FINAL capacity: mixed scenario, 3 courses / 60 golfers (local simulation)" "node" worker/capacity_mixed_bench.mjs "CAPM_COURSES=3"
run "RV1 security: IPv6 /64 rate-limit keys, friend-request inbox" "node" worker/rv1_security_test.mjs
run "RV1 upgrade from the live build: admin resolutions and pin bindings survive" "node" worker/rv1_upgrade_test.mjs
run "RV1 mapping: numbering needs ground routing, card-numbered maps unbanked, one-tee nines" "node" worker/rv1_mapping_test.mjs
run "WCA: guidance only from a positively validated or verified map; wrong pairings shown: zero" "node" worker/wca_validation_test.mjs
# QA4 — par order alone must not establish physical course identity. The verifier's adversarial corpus (another course's real
# holes re-ordered to the map's par order; scaled tees; the other nine of the same facility), own cards, identity evidence,
# the Mapping Center task and the club-display drawing rule. Bundles: worker, assoc, displaycourse (built above).
run "P13 the owner's 17 real course records with real OpenStreetMap data, as a golfer's phone asks" "node" worker/p13_realcatalog_test.mjs
run "P13 corrected scorecards on rounds already played; maps drawn during the editor fault" "node" worker/p13_corrected_test.mjs
run "P13 Smart Caddie calculations and shared course weather" "node" worker/p13_caddie_test.mjs
run "P16B-2 hazard distances, recorded aim, spread, room from it" "node" worker/p16c_caddie_test.mjs
run "P16B-2 distance arcs: geometry, units, zoom" "node" worker/p16c_arcs_test.mjs
run "Hole View: at the course or away from it" "node" worker/p16d_range_test.mjs
run "Course search: services that do not answer, courses found on the map" "node" worker/course_search_test.mjs
run "Maps judged hole by hole: one conflicting hole never takes a whole course away, a wrong card still does" "node" worker/hole_apart_test.mjs
run "Mapped shapes: whole lakes and rivers, islands, what is held back, saved and verified maps" "node" worker/map_shapes_test.mjs
run "A state on OpenStreetMap, course by course: whole list, asked again, read only" "node" worker/state_survey_test.mjs
run "A whole state read offline from an OpenStreetMap file: the same rules, only what changed" "node" worker/osm_offline_test.mjs
run "Course builder: found or made by hand, drafts, filled from the map, published once" "node" worker/course_builder_test.mjs
run "Build Course: holes placed by the whole course, proposals reviewed before anybody plays them, heights on request" "node" worker/course_build_test.mjs
run "A photographed scorecard: every value read or unknown; link code; map cards and handicaps" "node" worker/scan_card_test.mjs
run "Course authority: GS2, a linked club's owner and administrators, nobody else; access ends at once" "node" worker/course_access_test.mjs
run "The club's report for a day, a week or a month: evidence, gaps and the same lines as a spreadsheet" "node" worker/ops_report_test.mjs
run "The course today: pins, closures, words and tasks by the club, nothing in the map or the scorecard" "node" worker/course_today_test.mjs
run "P18A: staff permission is the last thing read before an answer leaves" "node" worker/p18a_access_test.mjs
run "P18A: a temporary change belongs to one hole of one course, on the map it was placed on" "node" worker/p18a_today_test.mjs
run "P18A: starter and ranger record real groups, once, and a correction apart" "node" worker/p18a_field_test.mjs
run "P18A: the club report: every event the club runs, on the days it was played, nothing on too few" "node" worker/p18a_report_test.mjs
run "P18 M6: outings repeated day by day, the waiting list fills an opening and tells the golfer" "node" worker/p18m_events_test.mjs
run "P18 M6: the club report beside the days before it, who came back as a number, when groups go out" "node" worker/p18m_report_test.mjs
run "P18 M6: who may join a league by its code; places, waiting list, an answer to one golfer" "node" worker/p18m_league_test.mjs
run "P18A: several nines on one map, holes without a number, holes that are not drawn" "node" worker/course_layouts_test.mjs
run "Scorecard rows: a tee's own, the women's, two printed values, pairs of nines; 19 club cards" "node" worker/card_scope_test.mjs
run "Prepared courses: preview, one record each, nothing written over, taken back" "node" worker/course_package_test.mjs
run "Prepared course data: administrators only, no file of the app carries it, batches as a file" "node" worker/prepared_data_test.mjs
run "Course packages made from a reading: only what is certain, the rest asked" "node" worker/course_assemble_test.mjs
run "P13 upgrade from the live build, rollback and forward again" "node" worker/p13_upgrade_test.mjs
run "P13 privacy across upgrade, the prepared rollback and forward recovery" "node" worker/p13_rollback_test.mjs
run "P14 Ryder Cup golfers without a handicap" "node" worker/p14_cuphcp_test.mjs
run "P15 the standing in the hole selector: every game, segment, side and tone" "node" worker/hole_standing_test.mjs
run "P14 upgrade, rollback to the live release and forward recovery" "node" worker/p14_rollback_test.mjs
run "P15 upgrade, rollback to the live release and forward recovery" "node" worker/p15_rollback_test.mjs
run "P18 upgrade from the live release, rollback to it, and forward again" "node" worker/p18_rollback_test.mjs
run "P13 competitive rounds, league weeks and club suggestions" "node" worker/p13_compete_test.mjs
run "P13 Ryder Cup changes made while a course is being checked" "node" worker/p13_cuprace_test.mjs
run "QA4: par order alone never establishes course identity (76,250 re-ordered wrong pairings shown: zero)" "node" worker/qa4_parorder_test.mjs
run "RV1 units: league label, outing foursomes, map ends, loopback host" "node" worker/rv1_units_test.mjs
run "RV2 units: Cup team labels, test-round state, diagram credit, season dates" "node" worker/rv2_units_test.mjs
run "RV2 league guard: a tournament round is not a league card; platform-owner flag" "node" worker/rv2_league_guard_test.mjs
run "Release safeguards: deploy gating, exactly-once proof for gates and audits, privacy deploy guard, build stamp, live check" "node" worker/release_guard_test.mjs
run "Gate registry: no browser test outside the release gates without a documented reason" "node" ux/registry_static_test.mjs
run "Test site: separate Worker, storage and address; marked build; seeding refuses the live site" "node" worker/test_site_test.mjs
run "Type check: no new type error in the client or the server, baseline current" "node" worker/typecheck_baseline_test.mjs
# RUNNER:SUITES-END
_DEFER=2; _run_queue

echo ""
echo "== TOTAL: $TOTAL_PASS passed, $TOTAL_FAIL failed across suites ($SUITES_OK suites green, $SUITES_BAD suites with issues) in $((SECONDS-RUN_T0))s =="
if [ "$SUITES_OK" -eq 0 ] || [ "$SUITES_BAD" -ne 0 ] || [ "$TOTAL_FAIL" -ne 0 ]; then
  echo "== RESULT: FAIL ==${BAD_LIST}"; _finish 1
fi
echo "== RESULT: PASS =="
_finish 0
