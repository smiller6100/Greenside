#!/usr/bin/env bash
# A.2e full regression runner: builds every bundle, then runs all maintained non-browser suites.
set -o pipefail
cd "$(dirname "$0")"
F() { grep -v -E 'workerd@|io-context|jsg/util|sentry|async-io|DNS lookup|overpass|openstreetmap|arcgis|ExperimentalWarning|--import|Serialized' ; }

echo "== building bundles =="
npx esbuild worker/_reg_rt_entry.ts --bundle --format=esm --outfile=reg_rt_bundle.mjs >/dev/null 2>&1 && echo "  reg_rt_bundle ok"
npx esbuild worker/index.ts         --bundle --format=esm --outfile=worker_bundle.mjs >/dev/null 2>&1 && echo "  worker_bundle ok"
npx esbuild src/lib/golf.ts         --bundle --format=esm --outfile=golf_bundle.mjs   >/dev/null 2>&1 && echo "  golf_bundle ok"
npx esbuild worker/_rt_entry.ts     --bundle --format=esm --outfile=rt_bundle.mjs      >/dev/null 2>&1 && echo "  rt_bundle ok"
npx esbuild src/lib/tz.ts           --bundle --format=esm --outfile=tz_bundle.mjs       >/dev/null 2>&1 && echo "  tz_bundle ok"
npx esbuild src/lib/useRound.ts     --bundle --format=esm --alias:react=./worker/_mock_react.mjs --outfile=uc_bundle.mjs >/dev/null 2>&1 && echo "  uc_bundle ok"
npx esbuild src/lib/account.ts      --bundle --format=esm --outfile=acct_bundle.mjs >/dev/null 2>&1 && echo "  acct_bundle ok"
npx esbuild src/lib/outbox.ts       --bundle --format=esm --outfile=outbox_bundle.mjs >/dev/null 2>&1 && echo "  outbox_bundle ok"
npx esbuild src/lib/holeNav.ts      --bundle --format=esm --outfile=holenav_bundle.mjs >/dev/null 2>&1 && echo "  holenav_bundle ok"
npx esbuild src/lib/gpsPolicy.ts    --bundle --format=esm --outfile=gpspolicy_bundle.mjs >/dev/null 2>&1 && echo "  gpspolicy_bundle ok"
npx esbuild src/lib/bag.ts          --bundle --format=esm --outfile=bag_bundle.mjs >/dev/null 2>&1 && echo "  bag_bundle ok"
npx esbuild src/lib/clubrec.ts      --bundle --format=esm --outfile=clubrec_bundle.mjs >/dev/null 2>&1 && echo "  clubrec_bundle ok"
npx esbuild src/lib/scorecardImport.ts --bundle --format=esm --outfile=scimport_bundle.mjs >/dev/null 2>&1 && echo "  scimport_bundle ok"
npx esbuild src/lib/history.ts      --bundle --format=esm --outfile=hist_bundle.mjs >/dev/null 2>&1 && echo "  hist_bundle ok"
npx esbuild src/lib/handicap.ts     --bundle --format=esm --alias:react=./worker/_mock_react.mjs --outfile=hcp_bundle.mjs >/dev/null 2>&1 && echo "  hcp_bundle ok"
npx esbuild src/lib/highlights.ts    --bundle --format=esm --outfile=highlights_bundle.mjs >/dev/null 2>&1 && echo "  highlights_bundle ok"
npx esbuild src/lib/pace.ts          --bundle --format=esm --outfile=pace_bundle.mjs >/dev/null 2>&1 && echo "  pace_bundle ok"
npx esbuild worker/_intel_entry.ts   --bundle --format=esm --outfile=intel_bundle.mjs >/dev/null 2>&1 && echo "  intel_bundle ok"
npx esbuild src/lib/tournament.ts    --bundle --format=esm --outfile=tourcore_bundle.mjs >/dev/null 2>&1 && echo "  tourcore_bundle ok"
npx esbuild worker/tournament.ts     --bundle --format=esm --outfile=tourengine_bundle.mjs >/dev/null 2>&1 && echo "  tourengine_bundle ok"
npx esbuild worker/_t5_entry.ts      --bundle --format=esm --outfile=t5formats_bundle.mjs >/dev/null 2>&1 && echo "  t5formats_bundle ok"   # WS-T5
npx esbuild worker/_pstats_entry.ts  --bundle --format=esm --outfile=pstats_bundle.mjs >/dev/null 2>&1 && echo "  pstats_bundle ok"
npx esbuild worker/_cupstats_entry.ts --bundle --format=esm --outfile=cupstats_bundle.mjs >/dev/null 2>&1 && echo "  cupstats_bundle ok"  # WS-CUPSTATS
npx esbuild src/lib/tourFormats.ts   --bundle --format=esm --outfile=tourformats_bundle.mjs >/dev/null 2>&1 && echo "  tourformats_bundle ok"
npx esbuild src/lib/roundDelta.ts    --bundle --format=esm --outfile=rounddelta_bundle.mjs >/dev/null 2>&1 && echo "  rounddelta_bundle ok"   # WS-DELTA
npx esbuild worker/roundStore.ts     --bundle --format=esm --outfile=roundstore_bundle.mjs >/dev/null 2>&1 && echo "  roundstore_bundle ok"   # STORE

TOTAL_PASS=0; TOTAL_FAIL=0; SUITES_OK=0; SUITES_BAD=0
run() { # name runner file [env]
  local name="$1" runner="$2" file="$3" envv="$4"
  local out; out=$(eval "$envv $runner $file" 2>&1 | F)
  local res; res=$(echo "$out" | grep -iE '[0-9]+ passed, [0-9]+ failed' | tail -1)
  local p f
  p=$(echo "$res" | grep -oE '[0-9]+ passed' | grep -oE '[0-9]+'); f=$(echo "$res" | grep -oE '[0-9]+ failed' | grep -oE '[0-9]+')
  if [ -z "$res" ]; then
    # some suites print "All N tests passed" or just OK; fall back to exit detection
    if echo "$out" | grep -qiE 'all .*pass|✓|OK$|passed!'; then res="(passed, format varies)"; p=0; f=0; else res="NO RESULT LINE"; f=1; fi
  fi
  p=${p:-0}; f=${f:-0}
  TOTAL_PASS=$((TOTAL_PASS+p)); TOTAL_FAIL=$((TOTAL_FAIL+f))
  if [ "$f" = "0" ] && [ "$res" != "NO RESULT LINE" ]; then SUITES_OK=$((SUITES_OK+1)); printf "  OK   %-34s %s\n" "$name" "$res";
  else SUITES_BAD=$((SUITES_BAD+1)); printf "  FAIL %-34s %s\n" "$name" "$res"; echo "$out" | grep -iE 'FAIL|Error|not result' | head -3; fi
}

echo "== running suites =="
run "merge-marker guard (first)"    "bash" scripts/check_merge_markers.sh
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
run "WS-CUPSTATS cup history export" "node" worker/ws_cupstats_test.mjs
run "T3 tournament formats (pure)" "node" worker/t3_tourformats_core_test.mjs
run "T3 tournaments admin (worker)" "node" worker/t3_tournament_admin_test.mjs
run "T3 large field 144 (perf)"     "node" worker/t3_tournament_largefield_test.mjs
run "Integrity3 tournament gate"   "node" worker/integrity3_tour_gate_test.mjs
run "Integrity3 league journeys"   "node" worker/integrity3_league_test.mjs
run "T5 tournament formats (pure)" "node" worker/t5_tourformats_core_test.mjs          # WS-T5
run "T5 formats + sharing (worker)" "node" worker/t5_tournament_formats_test.mjs     # WS-T5
run "WS-LG league card readiness"  "node" worker/wslg_league_readiness_test.mjs
run "P0-TOUR distributed integrity" "node" worker/p0_tour_integrity_test.mjs
# WS-DELTA — versioned delta broadcasts (pure, mixed legacy/delta clients on the real DO, 144-golfer bench)
run "WS-DELTA delta core (pure)"    "node" worker/delta_unit_test.mjs
run "WS-DELTA mixed clients (DO)"   "node" worker/delta_broadcast_test.mjs
run "WS-DELTA large-field bench"    "node" worker/delta_largefield_bench.mjs
run "STORE layer (pure, crash points)" "node" worker/store_unit_test.mjs
run "STORE real DO restarts + old-format round trip" "node" worker/store_round_test.mjs

echo ""
echo "== TOTAL: $TOTAL_PASS passed, $TOTAL_FAIL failed across suites ($SUITES_OK suites green, $SUITES_BAD suites with issues) =="
