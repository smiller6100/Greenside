# GS2 — Consolidated Review: Competition Experience, Tournaments, Integrity (2026-12-16, second package)

Branch `claude/cool-gates-flb7v7` (exact tip: see the commit that adds this file; `git log -1`).
Production is unchanged by this package: `stage-a-live-course` @ `66f18bb` (run 49760227036 success).
**Nothing in this package is deployed. A new production deploy needs the owner's explicit authorization.**

## 1. Deployment reconciliation
| | SHA | State |
|---|---|---|
| Production | `66f18bb` | promoted dev `ddb5e3a` (owner: "Fix and deploy"); Build + Deploy success |
| Previous production / rollback target | `94b20ed` | promoted dev `fc8a07c` (owner: "Deploy so I can play") |
| Earlier | `fcf7044` | drawer/theme preview |
The memo's claim that the second deployment was "not independently established" is superseded: `66f18bb`
contains the clubhouse TV tracking numbers, the league per-week lock, league "Handicaps & flights" options,
golfer-or-admin submission and Ryder Cup commissioner-only invites. `docs/GS2_DEPLOY_ROLLBACK.md` now has the
current state, full history, the backend scope actually in production, and the current rollback procedure.

## 2. What was built (five parallel workstreams, merged and integrated)
| Workstream | Result | Evidence |
|---|---|---|
| A — Universal HoleExperience | One shared hole view + `HoleFormatAdapter` for everyday, outings, leagues, tournaments, Ryder Cup. Cup-only hole view and CSS removed after parity. Attribution in a reserved, unobstructed band. | `ux/hole_parity_test` 150/0; `worker/hole_adapter_test` 33/0; side-by-side shots `docs/review/hole/` |
| A — Hole 8 (card 343 vs map ~409) | Real bug: the Cup course picker took the catalog's top-level holes, which reflect whichever tee the last everyday round used. Fixed: explicit default/longest tee, tee name recorded. Map number = straight line from the mapped (usually back) tee; UI now says so and shows a card-vs-map note. Existing locked Cup snapshots not rewritten. | `docs/review/hole/NOTES.md` |
| B — Ryder Cup hub & journey | Scoreboard (confirmed vs projected, points to win/retain), one next-action card (Resume/Start), sessions, matches/teams/you, celebrations (none in Battery / reduced motion), commissioner 5-step setup, start/monitor, audited corrections, finalize/reopen. | `ux/cup_hub_test` 101/0; `worker/cup_matchstatus_test` 59/0; shots `docs/review/cup/` |
| B — Roster security | 12 issues fixed (unauthenticated account seat claims, account-id impersonation, guest seat takeover, partial/duplicate batches, post-finalize writes, unaudited admin edits…). | `worker/cup_roster_security_test` 59/0 adversarial; `cup_invite_test` 32/0 |
| C — Tournaments T0 + T1 | Setup in three decisions; registration (account + guest device pass, capacity, waitlist); check-in; group draw; rules/handicap freeze at start (rating/slope); WD/DQ/NC/penalties; versioned official results + audited corrections; history exactly once; one-tap play in the everyday round screen; live leaderboard with ties; flights, card-off, gross+net. T2–T5 not started. | `worker/t0_tournament_test` 117/0; `t1_tournament_core_test` 39/0; `ux/tournament_test` 139/0; shots `docs/review/tournament/` |
| D — League integrity A–I | Verified roster ownership (admin invites, account links), participation via round credentials, no name-only attribution (confirmations), one lifecycle policy + audit, eligibility checks, soft removal + frozen final weeks, revisions + idempotency, rating/slope + Est./Prov. tags, league match play. | `p4_league_integrity_test` 101/0; integrity core 60/0; DO 104/0; `ux/p4_leagues_test` 170/0 |
| F — Course intelligence | Server progression timestamps, GPS validity (fresh/accurate/on-route), real hole identities (back nine, 27-hole, shotgun), attribution confidence (confirmed/suspected/none, "held up"), persisted random TV numbers, minimal public TV payload + revocable display link, Reports view. | `p5_intel_test` 73/0; `p5_intel_routes_test` 39/0 (payload leak checks); `ux/p5_pace_test` 79/0 |
| H — Regression | Stale b3 browser tests restored. | `b3_entry` 9/0, `b3_selection` 8/0 |

## 3. Final-tip test results (all run on the integrated branch after every merge)
- `bash run_all_tests.sh`: **2605 passed, 0 failed, 78 suites** (was 2013/69 before this package).
- Running-app gates (Playwright, real app): hole_parity 150/0 (1 skip) · cup_hub 101/0 · tournament 139/0 ·
  p4_leagues 170/0 · p5_pace 79/0 · rshared2_invite 72/0 · rshared2_addgolfers 125/0 · live_scorecard 107/0 ·
  hist_entry 77/0 · mybag_dnd_edit 107/0 · b5_mybag 10/0 · b6_players 30/0 · b3_entry 9/0 · b3_selection 8/0 ·
  scorecard_visual 84/0 · b5_import 11/0 · b8_import_course 28/0 · rshared3_coursepicker 86/0 ·
  gs2_drawer_parity 150/0 · rshared_hole_experience 4/0 · b4_hole_experience 9/0 · b2_offline_conflict 6/0.
- Integration fixes made while merging: tournament rounds now select the tournament hole adapter
  (`state.tournament`); two tests updated to the new Cup hub / shared hole-view selectors; live play now sends
  GPS fix age so the server freshness check applies.

## 4. Registers updated
`docs/GS2_PROGRESS_REGISTER.md` (rows + Dep column for what is live at `66f18bb`; new priority list),
`docs/GSS_REQUIREMENTS_REGISTER.md` (new section with seven-state status), `docs/GS2_OWNER_ACCEPTANCE_CHECKLIST.md`
(Journeys H–L for on-phone acceptance).

## 5. Remaining limitations (full lists in each NOTES file)
- Physical iPhone/PWA acceptance outstanding for everything (satellite, GPS, touch, VoiceOver, sunlight).
- Tournaments: T2–T5 not built; plus handicaps play off scratch; index self-reported; check-in informational;
  tournament events not yet on the live board/TV; tournament record lives in the round's GolfRound object
  (deviation from the design doc — owner acceptance item).
- Ryder Cup: one shared invite link per Cup; guest recovery needs the commissioner's link; audit has no export;
  projected points assume live matches finish as they stand; commissioner has no tee picker yet (default/longest).
- Leagues: teammates must confirm cards filed for them (intended); match play 100% allowance, individuals only;
  `leagueMatch.ts` still to be unified with `matchStatus.ts`; GolfRound does not expose score conflicts yet.
- Course intelligence: GPS hole is device-reported; completion time = last score received; waiting time is a
  conservative lower bound; league/Cup/tournament rounds don't record progress yet.
- P3 (scorecard course identification, tee/layout recognition, rating/slope, course QA/QC) not started in this package.
- Larger editing controls for 23 px score cells not yet done (live cells open the larger edit sheet; the
  editable historical card still uses compact inputs).

## 6. Release candidate and rollback
Candidate: the tip of `claude/cool-gates-flb7v7`. If the owner authorizes a deploy it is promoted by a merge
commit onto `stage-a-live-course` (tree verified identical to the tested tip), exactly as the last two deploys.
Rollback: `git revert -m 1 <promotion merge>` → back to `66f18bb`. All new stored fields are additive; an older
build ignores them. Rolling back would restore the old Cup hole view and old Cup board, and re-open the
league/Cup paths this package closed.

## 7. Recommendation
Functionally and integration-verified on the branch; not yet physically accepted. Recommend the owner walk
Journeys H–L on a phone against a deployed build (or deploy to production if comfortable, since tournaments are
test-env gated) before the next live event.
