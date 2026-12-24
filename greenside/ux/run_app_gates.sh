#!/usr/bin/env bash
# Maintained running-app regression gate (P11): every established core customer journey, run against the real SPA
# build + worker in miniflare through Playwright. Run from greenside/ after `npx vite build` and the worker bundle:
#   bash ux/run_app_gates.sh            (JOBS=n to run n at a time; default 1, which avoids fixed-port clashes)
# Screenshots are skipped (SHOTS=0). Logs: $GATE_LOG_DIR (default /tmp/gs2_app_gates). Exit 1 if any gate fails.
# Add a journey's test here when it becomes established; never drop one because behaviour changed: update its setup.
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
ux/p12r3_conflict_app_test.mjs
ux/p12r3_adminauth_app_test.mjs
ux/p12r3_workspace_app_test.mjs
ux/p12r3_mapcenter_app_test.mjs
ux/p12f_mapaudit_app_test.mjs
ux/p12r3_pins_app_test.mjs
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
ux/privx_signup_app_test.mjs
ux/gap1_holeview_app_test.mjs
ux/gap1_mapdiag_app_test.mjs

ux/gap4_sandbox_app_test.mjs
ux/gap4_account_app_test.mjs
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
ux/acc_course_app_test.mjs
"
LOGS="${GATE_LOG_DIR:-/tmp/gs2_app_gates}"; mkdir -p "$LOGS"; JOBS="${JOBS:-1}"
echo "$GATES" | grep -v '^$' | xargs -P "$JOBS" -I{} sh -c 'f={}; b=$(basename $f .mjs); SHOTS=0 timeout 1800 node $f > '"$LOGS"'/$b.log 2>&1; r=$?; s=$(grep -E "passed, [0-9]+ failed" '"$LOGS"'/$b.log | tail -1); [ $r -eq 0 ] && echo "  OK   $b  $s" || echo "  FAIL $b  ${s:-exit $r}"' | tee "$LOGS/summary.txt"
P=$(grep -oE "[0-9]+ passed" "$LOGS/summary.txt" | awk '{s+=$1} END {print s+0}'); F=$(grep -c "^  FAIL" "$LOGS/summary.txt")
echo "== running-app gates: $(grep -c '^  OK' "$LOGS/summary.txt") green, $F failing, $P checks passed =="
[ "$F" -eq 0 ]
