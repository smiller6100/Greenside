#!/usr/bin/env bash
# Maintained running-app regression gate (P11): every established core customer journey, run against the real SPA
# build + worker in miniflare through Playwright. Run from greenside/ after `npx vite build` and the worker bundle:
#   bash ux/run_app_gates.sh            (JOBS=n to run n at a time; default 1. Every gate takes a free port from
#                                        ux/free_port.mjs, so gates no longer clash on a port; n is limited by CPU, since
#                                        each gate drives its own Chromium and worker. GATES_ONLY="ux/a.mjs ..." = a subset.)
#   SHARD=<i>/<n> runs only shard i of n (CI: .github/workflows/gate.yml). The split is deterministic and balanced by
#     measured duration (node tools/ci_plan.mjs gplan <n>); SHARD and GATES_ONLY cannot be combined.
#   GATE_MANIFEST=<path> writes one row per gate (status, file, passed, failed, seconds, name), a "# shard" and a
#     "# commit" header and a final "# exit <code>" line: the input of `node tools/ci_plan.mjs gverify`, which proves
#     that the shards together ran every registered gate exactly once, each green with at least one check.
# Screenshots are skipped (SHOTS=0). Logs: $GATE_LOG_DIR (default /tmp/gs2_app_gates). Exit 1 if any gate fails.
# Add a journey's test here when it becomes established; never drop one because behaviour changed: update its setup.
# Every browser test is in this list or, with a reason, in ux/gate_exceptions.json: ux/registry_static_test.mjs (a suite of
# run_all_tests.sh) fails otherwise.
GATES="
ux/round8_round_home_test.mjs
ux/live_scorecard_app_test.mjs
ux/hole_parity_test.mjs
ux/score_ops_integrity_test.mjs
ux/score_validity_app_test.mjs
ux/final_sync_report_count_test.mjs
ux/final_staff_poll_hidden_test.mjs
ux/wslg_sync_report_test.mjs
ux/owner5b_round_app_test.mjs
ux/rshared3_coursepicker_test.mjs
ux/p3_course_test.mjs
ux/p11_tee_flow_test.mjs
ux/p11_osm_journey_app_test.mjs
ux/p12_greywalls_app_test.mjs
ux/p12_admin_app_test.mjs
ux/p12_history_app_test.mjs
ux/hist_entry_app_test.mjs
ux/p12e_integrity_app_test.mjs
ux/final2_teecat_app_test.mjs
ux/p12_sandbox_app_test.mjs
ux/p13_sandbox_app_test.mjs
ux/p15_live_app_test.mjs
ux/p15_refresh_app_test.mjs
ux/p12r3_conflict_app_test.mjs
ux/p12r3_adminauth_app_test.mjs
ux/p12r3_workspace_app_test.mjs
ux/p12r3_mapcenter_app_test.mjs
ux/p12f_mapaudit_app_test.mjs
ux/p12r3_pins_app_test.mjs
ux/p13_scorecard_app_test.mjs
ux/card_rows_app_test.mjs
ux/course_package_app_test.mjs
ux/p14_score_app_test.mjs
ux/p13_caddie_app_test.mjs
ux/p13_compete_app_test.mjs
ux/lgcid_claimmap_app_test.mjs
ux/p3b_course_geometry_test.mjs
ux/p12r3_mapadmin_app_test.mjs
ux/p12f_workspace_journey_app_test.mjs
ux/display_course_app_test.mjs
ux/display_gap3_app_test.mjs
ux/coursecomp_app_test.mjs
ux/stats_fairway_test.mjs
ux/stats9_app_test.mjs
ux/p4_leagues_test.mjs
ux/lgsched9_app_test.mjs
ux/cup9_app_test.mjs
ux/cup_hub_test.mjs
ux/cupstats_app_test.mjs
ux/cupstats2_app_test.mjs
ux/rshared2_invite_test.mjs
ux/rshared2_addgolfers_test.mjs
ux/par9_app_test.mjs
ux/tournament_t5_test.mjs
ux/tournament_t6_test.mjs
ux/wsf_shotgun_app_test.mjs
ux/wsf_league_season_app_test.mjs
ux/wsf_cup_final_app_test.mjs
ux/spect_app_test.mjs
ux/p11_reconcile_app_test.mjs
ux/p11_mapper_app_test.mjs
ux/wsg_brand_app_test.mjs
ux/wsg_friends_app_test.mjs
ux/sim_app_test.mjs
ux/sim_live_app_test.mjs
ux/p13_play_app_test.mjs
ux/p14_friends_app_test.mjs
ux/p14_golfers_app_test.mjs
ux/p15_golf_app_test.mjs
ux/privx_signup_app_test.mjs
ux/gap1_holeview_app_test.mjs
ux/gap1_mapdiag_app_test.mjs

ux/gap4_sandbox_app_test.mjs
ux/gap4_account_app_test.mjs
ux/test_site_app_test.mjs
ux/test_site_own_app_test.mjs
ux/prem_golfer_app_test.mjs
ux/prem_compete_app_test.mjs
ux/prem_ops_app_test.mjs
ux/prem_personal_app_test.mjs
ux/rv1_golfer_app_test.mjs
ux/wca_wrongcourse_app_test.mjs
ux/netguard_static_test.mjs
ux/evidence_static_test.mjs
ux/premium_rules_behaviour_test.mjs
ux/rv2_golfer_app_test.mjs
ux/rv2_club_app_test.mjs
ux/owner_defects_app_test.mjs
ux/xg_golfer_offline_app_test.mjs
ux/pickq_identity_app_test.mjs
ux/held_scores_app_test.mjs
ux/perf8_pwa_test.mjs
ux/acc_course_app_test.mjs
ux/p13_nav_app_test.mjs
ux/desk8_app_test.mjs
ux/clean8_app_test.mjs
ux/modal9_app_test.mjs
ux/commish_app_test.mjs
ux/p13_cmdash_app_test.mjs
ux/p18_starter_app_test.mjs
ux/p18_today_app_test.mjs
ux/p18_report_app_test.mjs
ux/p18_events_app_test.mjs
ux/p18_league_join_app_test.mjs
ux/p18_survey_app_test.mjs
ux/p15_delete_app_test.mjs
ux/p15_archive_app_test.mjs
ux/p16_report_app_test.mjs
ux/p16_intel_app_test.mjs
ux/p16_issues_app_test.mjs
ux/p16_shots_app_test.mjs
ux/p16c_course_app_test.mjs
ux/p16d_hole_app_test.mjs
ux/course_search_app_test.mjs
ux/course_access_app_test.mjs
ux/club_ops_app_test.mjs
ux/map_shapes_app_test.mjs
ux/hole_apart_app_test.mjs
ux/course_builder_app_test.mjs
ux/build_course_app_test.mjs
ux/ctx9_app_test.mjs
ux/b1_completion_test.mjs
ux/b1_journey_test.mjs
ux/b2_desktop_keyboard_test.mjs
ux/b2_history_journey_test.mjs
ux/b2_offline_conflict_test.mjs
ux/b3_account_sync_test.mjs
ux/b3_entry_test.mjs
ux/b3_qr_join_test.mjs
ux/b3_selection_test.mjs
ux/b4_hole_experience_test.mjs
ux/b5_import_test.mjs
ux/b5_mybag_test.mjs
ux/b6_players_test.mjs
ux/b7_history_nav_test.mjs
ux/b8_import_course_test.mjs
ux/b9_account_friends_test.mjs
ux/cup_commish_test.mjs
ux/cupops_recovery_test.mjs
ux/design9_appearance_test.mjs
ux/games9_app_test.mjs
ux/gs2_drawer_overlay_test.mjs
ux/gs2_row_visibility_test.mjs
ux/intel8_app_test.mjs
ux/intelnav_app_test.mjs
ux/lgcid_readiness_app_test.mjs
ux/lgdash9_app_test.mjs
ux/load9_app_test.mjs
ux/mybag_dnd_edit_test.mjs
ux/owner5_hole_app_test.mjs
ux/p10a_account_gate_test.mjs
ux/p5_pace_test.mjs
ux/rshared_hole_experience_test.mjs
ux/scorecard_visual_test.mjs
ux/sv2_correction_app_test.mjs
ux/tournament_test.mjs
ux/b2_group_shots.mjs
ux/b3_journeys_measure.mjs
ux/gs2_drawer_parity.mjs
ux/gs2_leaderboard_smoke.mjs
ux/gs2_rendered_contrast.mjs
ux/integrity3_gate_shots.mjs
ux/load9_shots.mjs
ux/p0_tour_shots.mjs
ux/perf8_shots.mjs
ux/tour7_shots.mjs
ux/tournament_t3_shots.mjs
ux/walkthrough.mjs
ux/whs8_shots.mjs
ux/a1_browser_test.mjs
ux/a2b_browser_test.mjs
ux/a2c_browser_test.mjs
ux/a2d_browser_test.mjs
ux/a2d_r2_browser_test.mjs
ux/a2e_outing_screens.mjs
"
LOGS="${GATE_LOG_DIR:-/tmp/gs2_app_gates}"; mkdir -p "$LOGS"; JOBS="${JOBS:-1}"
LIST=$(echo "$GATES" | grep -v '^$')
# GATES_ONLY="ux/a.mjs ux/b.mjs" runs a subset (run_changed_tests.sh). A name that is not registered above is an error.
if [ -n "${GATES_ONLY:-}" ]; then
  for g in $GATES_ONLY; do echo "$LIST" | grep -qxF "$g" || { echo "== running-app gates: FAIL - not a registered gate: $g =="; exit 1; }; done
  LIST=$(echo "$LIST" | grep -xF -f <(printf '%s\n' $GATES_ONLY))
fi
if [ -n "${SHARD:-}" ]; then
  [ -n "${GATES_ONLY:-}" ] && { echo "== running-app gates: FAIL - SHARD and GATES_ONLY cannot be combined =="; exit 1; }
  case "$SHARD" in [1-9]*/[1-9]*) ;; *) echo "== running-app gates: FAIL - SHARD must be <i>/<n> (got '$SHARD') =="; exit 1;; esac
  SEL=$(node tools/ci_plan.mjs gshard "${SHARD%/*}" "${SHARD#*/}") || { echo "== running-app gates: FAIL - no shard plan for SHARD=$SHARD =="; exit 1; }
  LIST=$(echo "$LIST" | grep -xF -f <(printf '%s\n' "$SEL"))
  echo "== running-app gates: shard $SHARD, $(echo "$LIST" | grep -c .) of $(echo "$GATES" | grep -c '^ux/') registered gates =="
fi
WANT=$(echo "$LIST" | grep -c .)
MAN="${GATE_MANIFEST:-}"
if [ -n "$MAN" ]; then
  mkdir -p "$(dirname "$MAN")"
  { echo "# shard ${SHARD:-1/1}"; echo "# commit ${GITHUB_SHA:-$(git rev-parse HEAD 2>/dev/null || echo unknown)}"; } > "$MAN"
fi
# a selection of zero gates is a failure, never a green run
if [ "$WANT" -eq 0 ]; then echo "== running-app gates: FAIL - no gate selected =="; [ -n "$MAN" ] && echo "# exit 1" >> "$MAN"; exit 1; fi
for g in $LIST; do rm -f "$LOGS/$(basename "$g" .mjs).row"; done
# One gate: OK only if it exits 0 AND its last summary line says N passed (N > 0), 0 failed. Exit 0 with no summary
# line, or with nothing asserted, is a failure (it used to count as green). The seconds are printed for the next plan.
one_gate() {
  f="$1"; b=$(basename "$f" .mjs); t0=$(date +%s)
  SHOTS=0 timeout 1800 node "$f" > "$LOGS/$b.log" 2>&1; r=$?
  s=$(grep -E "[0-9]+ passed, [0-9]+ failed" "$LOGS/$b.log" | tail -1); d=$(( $(date +%s) - t0 ))
  p=$(printf '%s' "$s" | grep -oE "[0-9]+ passed" | tail -1 | grep -oE "[0-9]+"); x=$(printf '%s' "$s" | grep -oE "[0-9]+ failed" | tail -1 | grep -oE "[0-9]+")
  if [ $r -eq 0 ] && [ "${p:-0}" -gt 0 ] && [ "${x:-1}" -eq 0 ]; then st=OK; echo "  OK   $b  $s (${d}s)"
  elif [ $r -eq 0 ]; then st=FAIL; echo "  FAIL $b  ${s:-no summary line} [exit 0 without a clean summary] (${d}s)"
  else st=FAIL; echo "  FAIL $b  ${s:-exit $r} (${d}s)"; fi
  printf '%s\t%s\t%s\t%s\t%s\t%s\n' "$st" "$f" "${p:-0}" "${x:-0}" "$d" "$b" > "$LOGS/$b.row"   # the manifest row of this gate
}
# What a failing gate failed on, for a job log that is the only thing a reader can open: the lines of its log that name
# a failed check or an error (at most 40), and the last 15 lines when the gate never printed its summary line.
gate_detail() {
  b="$1"; l="$LOGS/$b.log"
  echo "  ---- $b: failing checks (full log: $l) ----"
  [ -f "$l" ] || { echo "       (no log was written)"; return; }
  n=$(grep -cE "FAIL|[1-9][0-9]* failed|Error" "$l")
  grep -E "FAIL|[1-9][0-9]* failed|Error" "$l" | head -40 | cut -c1-600 | sed 's/^/       /'
  [ "$n" -gt 40 ] && echo "       ... $((n - 40)) more matching lines in the log"
  if [ "$n" -eq 0 ] || ! grep -qE "[0-9]+ passed, [0-9]+ failed" "$l"; then
    echo "       last 15 lines of the log:"; tail -15 "$l" | cut -c1-600 | sed 's/^/       | /'
  fi
}
export -f one_gate; export LOGS
# The font the browser lays text out in decides the size of every control that is sized by its label, so name it.
command -v fc-match >/dev/null 2>&1 && echo "== fonts: system-ui -> $(fc-match system-ui 2>/dev/null), sans-serif -> $(fc-match sans-serif 2>/dev/null) =="
echo "$LIST" | xargs -P "$JOBS" -I{} bash -c 'one_gate {}' | tee "$LOGS/summary.txt"
for g in $LIST; do b=$(basename "$g" .mjs); grep -q "^FAIL" "$LOGS/$b.row" 2>/dev/null && gate_detail "$b"; done
P=$(grep -oE "[0-9]+ passed" "$LOGS/summary.txt" | awk '{s+=$1} END {print s+0}'); F=$(grep -c "^  FAIL" "$LOGS/summary.txt"); G=$(grep -c '^  OK' "$LOGS/summary.txt")
echo "== running-app gates: $G green, $F failing, $P checks passed =="
# every selected gate must have reported, and green means green: no gate may be missing from the summary
RC=1; [ "$F" -eq 0 ] && [ "$G" -eq "$WANT" ] && [ "$G" -gt 0 ] && RC=0
if [ -n "$MAN" ]; then
  for g in $LIST; do cat "$LOGS/$(basename "$g" .mjs).row" 2>/dev/null; done >> "$MAN"   # a gate that never reported has no row
  echo "# exit $RC" >> "$MAN"
fi
exit $RC
