# Process efficiency review: where test and CI minutes go

Date: 2026-12-24. Base commit: 92690e7. Scope: `greenside/run_all_tests.sh` (229 registered suites plus the
merge-marker guard, which the runner reports as 230), `greenside/ux/run_app_gates.sh` (66 running-app gates) and the
GitHub Actions workflows. Figures are measured from real logs; where a figure is an estimate it says so.

Standards are not lowered anywhere in this change: no test was deleted, skipped or weakened, no assertion was relaxed
and no audit exception was added. Three checks became stricter (section 6). No app source was changed.

## 1. Summary

| | Before | After (this change) |
|---|---|---|
| CI regression on a review branch, wall clock | 33.7 min (one job, steps in line) | about 8 min, estimated: suite shards about 6 min and the premium audit job about 8 min, in parallel |
| Deploy: push to the live branch until `wrangler deploy` starts | about 22 min (full suite in line) | about 7 min, estimated (same suites, four shards) |
| A push that supersedes a running review-branch run | the old run kept going (up to 33 min of runner time) | the old run is cancelled |
| A deploy run that has started | cancelled by a newer push, even during `wrangler deploy` | never cancelled; a newer push waits |
| Local check of a test-only or screen-only change | full suite (27 min), often all gates (51 min) | `bash run_changed_tests.sh`: only the covering suites and gates |
| Gates in parallel locally | not possible: 59 gate files had a fixed or guessed default port | possible (`JOBS=n`): every gate takes a free port |
| Checking CI from a session | polling by hand | `bash greenside/tools/ci_wait.sh <sha>`: one call, one line |

The CI figures on the right are estimates from measured durations. Actions cannot be run from this environment, so
they are to be confirmed on the first real run (section 8).

## 2. Where the minutes go

### 2.1 CI regression job (run of 2026-12-24 20:04 UTC, one runner)

| Step | Seconds | Share |
|---|---|---|
| Runner start, checkout, Node set-up | 17 | 0.8% |
| `npm ci` (cached) | 10 | 0.5% |
| Bundle build (57 esbuild bundles) | 16 | 0.8% |
| Suites (229) | 1,275 | 63% |
| `playwright install --with-deps chromium` | 170 | 8% |
| SPA build + worker bundle | 9 | 0.4% |
| Accessibility audit (145 checks) | 240 | 12% |
| Premium audit gate (840 states, 9,156 checks) | 282 | 14% |
| Total | 2,020 (33.7 min) | |

Set-up and build are 2% of the job. The time is the suites, run one after another, and then two browser audits on the
same runner. Of the 170 s Chromium install, about 160 s is `apt` (package index and fonts from a slow mirror); the
browser download itself is 8 s.

### 2.2 Suites: 229 suites, 1279 s, 12,274 checks (CI timings)

The 25 slowest suites take 667 s, 52% of the suite time. One suite, the 144-golfer tournament
benchmark, is 14% on its own. At the other end, 117 suites finish in 2 s or less: together 96 s and
5,610 checks (46% of all checks in 8% of the time).

| # | Seconds | Checks | Suite |
|---|---|---|---|
| 1 | 182 | 12 | `worker/t3_tournament_largefield_test.mjs` (T3 large field 144 (perf)) |
| 2 | 41 | 14 | `worker/delta_largefield_bench.mjs` (WS-DELTA large-field bench) |
| 3 | 34 | 46 | `worker/stage_a2e_e2e_test.mjs` (stage_a2e e2e (144/36)) |
| 4 | 31 | 111 | `worker/p12r3_sandbox_test.mjs` (P12R3 sandbox and account security) |
| 5 | 29 | 101 | `worker/tour4_integrity_test.mjs` (TOUR4 tournament integrity 2) |
| 6 | 28 | 47 | `worker/p13_identity_test.mjs` (P13 canonical course identity across entry points; no admin ) |
| 7 | 23 | 39 | `worker/p5_intel_routes_test.mjs` (F intel routes (TV/prog/rpt)) |
| 8 | 23 | 76 | `worker/p0_tour_integrity_test.mjs` (P0-TOUR distributed integrity) |
| 9 | 22 | 42 | `worker/store_rollback_test.mjs` (STORE2 rollback (real old build vs new)) |
| 10 | 22 | 12 | `worker/capacity20_bench.mjs` (P11 capacity: 20 courses / 400 golfers / outage recovery) |
| 11 | 22 | 95 | `worker/display_gap3_test.mjs` (GAP3 course display completion (several courses, composed ni) |
| 12 | 20 | 39 | `worker/capacity_mixed_bench.mjs` (FINAL capacity: mixed scenario, 3 courses / 60 golfers (loca) |
| 13 | 19 | 123 | `worker/p12r3_mapcenter_test.mjs` (P12R3 Mapping Center (automatic review tasks, dedup, caps, o) |
| 14 | 18 | 83 | `worker/integrity3_tour_gate_test.mjs` (Integrity3 tournament gate) |
| 15 | 18 | 24 | `worker/gap1_warm_outage_test.mjs` (GAP1 map warm-up during a provider outage (provider memo)) |
| 16 | 17 | 109 | `worker/p12f_integration_test.mjs` (P12F cross-stream integration (displays x sandbox, Mapping C) |
| 17 | 14 | 312 | `worker/runner_selftest.mjs` (RUNNER self-test (sandboxed)) |
| 18 | 14 | 13 | `worker/stage_a2e_perf_test.mjs` (stage_a2e perf/reliability) |
| 19 | 14 | 171 | `worker/p11_corpus_test.mjs` (P11 real-course corpus (official cards)) |
| 20 | 13 | 129 | `worker/t0_tournament_test.mjs` (T0 tournaments (full worker)) |
| 21 | 13 | 68 | `worker/tour7_live_privacy_test.mjs` (TOUR7 live privacy (raw frames)) |
| 22 | 13 | 97 | `worker/p11_course_data_test.mjs` (P11 course data (provider ids, scanned rows, aliases)) |
| 23 | 13 | 121 | `worker/p12f_commercial_test.mjs` (P12 final commercial readiness (entitlements, admin recovery) |
| 24 | 12 | 96 | `worker/t6_tournament_test.mjs` (T6 tournaments (worker)) |
| 25 | 12 | 78 | `worker/spect_test.mjs` (SPECT spectator sockets + legacy reads (DO)) |

### 2.3 Running-app gates: 66 gates, 3,068 s (51 min), 29,835 checks (local, one at a time; not in CI)

The 25 slowest gates take 2,362 s, 77% of the gate time. Durations come from the log times of one
sequential run; the first gate's figure includes the start of the run.

| # | Seconds | Checks | Gate |
|---|---|---|---|
| 1 | 414 | 2100 | `ux/hole_parity_test.mjs` |
| 2 | 175 | 4522 | `ux/prem_golfer_app_test.mjs` |
| 3 | 157 | 149 | `ux/cupstats_app_test.mjs` |
| 4 | 137 | 7026 | `ux/prem_personal_app_test.mjs` |
| 5 | 136 | 113 | `ux/cup9_app_test.mjs` |
| 6 | 113 | 6609 | `ux/prem_compete_app_test.mjs` |
| 7 | 112 | 85 | `ux/rshared3_coursepicker_test.mjs` |
| 8 | 112 | 120 | `ux/tournament_t5_test.mjs` |
| 9 | 104 | 70 | `ux/score_ops_integrity_test.mjs` |
| 10 | 96 | 5186 | `ux/prem_ops_app_test.mjs` |
| 11 | 82 | 28 | `ux/p12r3_adminauth_app_test.mjs` |
| 12 | 79 | 44 | `ux/score_validity_app_test.mjs` |
| 13 | 69 | 6 | `ux/p11_osm_journey_app_test.mjs` |
| 14 | 68 | 64 | `ux/stats9_app_test.mjs` |
| 15 | 63 | 125 | `ux/rshared2_addgolfers_test.mjs` |
| 16 | 52 | 135 | `ux/display_course_app_test.mjs` |
| 17 | 49 | 43 | `ux/p12_history_app_test.mjs` |
| 18 | 49 | 78 | `ux/gap1_mapdiag_app_test.mjs` |
| 19 | 48 | 243 | `ux/display_gap3_app_test.mjs` |
| 20 | 46 | 167 | `ux/round8_round_home_test.mjs` |
| 21 | 44 | 33 | `ux/rv2_club_app_test.mjs` |
| 22 | 42 | 62 | `ux/p11_tee_flow_test.mjs` |
| 23 | 40 | 197 | `ux/coursecomp_app_test.mjs` |
| 24 | 39 | 188 | `ux/p4_leagues_test.mjs` |
| 25 | 36 | 143 | `ux/p12f_workspace_journey_app_test.mjs` |

Local full suite: 1,624 s (27 min) on a 4-core machine that other sessions were also using, against 1,291 s in CI.

## 3. Overlap, redundancy and assertion-count padding

Check counts are not a measure of coverage. Evidence:

1. **Premium gates dominate the gate count.** `prem_golfer`, `prem_personal`, `prem_compete` and `prem_ops` report
   23,343 of the 29,835 gate checks (78%) in 521 s (17% of gate time). They apply one shared rule set
   (`ux/premium_checks.mjs`) to every cell of a state x viewport x appearance matrix and count every rule on every
   cell as a check. `prem_personal` is a wrapper that runs `ux/premium_audit.mjs --gate --area=personal`. CI
   separately runs `ux/premium_audit.mjs --gate` over all areas (840 states, 9,156 checks, 282 s). The same rules on
   the same screens are therefore asserted in up to three places: the per-area gate, the all-area audit, and
   `premium_rules_behaviour_test` (27 checks that prove the rules themselves fire). Many of these are the same cell
   re-checked in another appearance where only colours change, although the overflow, tap-target and overlap rules
   do not depend on colour.
2. **`hole_parity_test`: 2,100 checks, 414 s, the slowest gate (13% of gate time).** It repeats one
   surface across formats, four widths and three appearances, and holds 112 fixed waits of 200 ms or more.
3. **Static suites that count one check per file.** `modal9_static_test` 770 checks in 1 s,
   `p12f_tenant_matrix_test` 654 in 2 s, and `runner_selftest` one check per registered suite file (229 of its 334).
   They are cheap and useful, but they are about 13% of the suite total, so "12,275 checks" looks broader than it is.
4. **Large-field benchmarks repeat one scenario.** 144 golfers in 36 groups are driven end to end by
   `t3_tournament_largefield_test` (182 s, 12 checks), `stage_a2e_e2e_test` (34 s), `stage_a3_scale_test` (4 s) and
   `delta_largefield_bench` (41 s); `capacity20_bench` (22 s) and `capacity_mixed_bench` (20 s) are two sizes of one
   harness. Together 303 s, 24% of suite time, for 6 files. The benchmarks print timings that nothing asserts tightly.
5. **Generations of one feature kept side by side.** `stage_a2e_pilot_security` and `stage_a2f_pilot_security`;
   `p5_intel_routes`, `p5_intel2_routes`, `p5_intel3_routes`, `intelnav_routes`, `intel8_routes`; `ws_cupstats` and
   `ws_cupstats2` (and the gates `cupstats_app`, `cupstats2_app`); `p12r3_integration` and `p12r3_integration2`;
   `rshared2_invite` and `rshared2_addgolfers`. Each later file was added for a review round and re-creates the
   earlier set-up. They are merge candidates, not deletion candidates: each still holds assertions the others lack.
6. **Every miniflare suite boots its own worker.** About 150 suites each start workerd (1 to 3 s) and most re-create
   an account, a club and a round before their first assertion.

Nothing was deleted or merged in this change. Candidates for a later decision, with the evidence above:

| Candidate | Evidence | Possible saving | Risk |
|---|---|---|---|
| Run the colour-independent premium rules on one appearance per width; keep contrast in all three | item 1 | about 250 s of gates, about 100 s of the CI audit | medium: needs proof per rule that it does not depend on the appearance |
| Keep one complete premium run in CI (the all-area audit or the four per-area gates), not overlapping ones | item 1 | about 280 s of runner time | low if one of the two stays complete |
| Replace the fixed waits in `hole_parity_test` with waits on state | item 2, section 4 | 100 to 200 s | low |
| Move `t3_tournament_largefield_test` to a nightly job; keep `stage_a3_scale_test` and `stage_a2e_e2e_test` per push | item 4 | 182 s (14% of suite time) | medium: a large-field regression would be found a day later |
| Merge each generation pair into one file with one set-up | item 5 | 60 to 120 s, and less code to keep | low, but real editing work |
| Shared miniflare fixture for the suites of one area | item 6 | 150 to 300 s | medium: shared state between tests |

## 4. Flaky and race-prone tests

Fixed in this change, each at its cause:

| Test | Cause | Fix | Evidence |
|---|---|---|---|
| `ux/p12r3_mapadmin_app_test.mjs` ("Recorded") | The test waited for a confirmation line ("Recorded.", "held again"). The panel is keyed by the list of held holes, so the reload after a successful save remounts it, and the line is on screen only until that reload lands. Two more checks read the page in the instant a confirmation appeared, before the reload ("the notice is gone", "removing an assignment"). | Wait for the save's own HTTP answer and assert it is `ok`, then wait for the reloaded state (the "Resolved" chip, the checkbox coming back, the element leaving). Every assertion is kept; two gained a condition. | Old file: 2 of 3 runs failed (a timeout on "held again"; a failed check). New file: 8 of 8 green, 39 checks each. |
| Gates on shared default ports | 59 gate and harness files carried a fixed or random-guess default port. 8931 and 8971 were each the default of four gates; six more ports were shared. Two such gates cannot run together, and a port left open by an interrupted run fails the next gate. | `ux/free_port.mjs`: the operating system hands out a free port. The gate's own variable (for example `P12R3_PORT`) still pins one. `netguard_static_test` now fails if a registered gate carries a fixed default again (6 checks became 7). | Old files, `p12r3_mapcenter` and `p12r3_pins` together: `EADDRINUSE`. New: four gates with `JOBS=3`, all green. The static check flags 59 files on the old tree, 0 now. |
| `ux/gap4_account_app_test.mjs` (found while checking the port change) | Two measurements were taken in the instant an element appeared. The 44px Close button of a sheet measured 43.99999 mid-slide, and "Claim this course" had no box at all while its panel re-rendered (the test then threw and stopped at 15 checks). Both showed only on a busy machine. | `settledBox` in `ux/gap4_harness.mjs`: wait until the element is visible and its box has stopped changing, then measure. Used for all 11 measurements in the two gates on this harness. The 44px thresholds are unchanged. | Old: 7 of 12 runs failed with four copies running at once (2 on the 43.99999 height, 5 on the missing box). New: 12 of 12 green under the same load, 54 checks each. |
| `worker/lgdash9_start_test.mjs` (two phones at once) | Two assertions ran only when the race went one way, so the suite reported 85 or 87 checks (5 runs of each in the logs), and the retry assumed the first phone had finished setting up. | Both checks run on every run: one tap starts the round and the other resumes it or is told to wait and retry; the retry waits until set-up is over and must resume. | New: 87 checks on 6 of 6 runs. |

Product note, not fixed here (app source is outside this stream): the confirmation line itself is lost when
`ConflictResolve` remounts after a save, so an administrator on a fast connection may never see "Recorded.". The same
key-driven remount is worth checking in the other admin panels.

Still race-prone, not changed, listed for a later pass:

- **Fixed waits.** The gates hold 708 fixed waits of 200 ms or more in 51 files (377 s if each ran once; several are
  in loops). The suites hold 221 in 52 files. A fixed wait is slow when the app is fast and wrong when the runner is
  slow. Worst: `hole_parity_test` 112, `score_validity_app_test` 71, `score_ops_integrity_test` 64, `stats9_app_test` 32.
- **Measuring straight after opening.** The gates read `boundingBox()` 76 times in 27 files. Any of them
  taken while a sheet slides in, or while a panel re-renders, has the race fixed above in `gap4_account`. `settledBox`
  is the pattern to reuse.
- **Reading straight after a confirmation.** The pattern fixed in `p12r3_mapadmin` (wait for a message, then read
  state that only changes on a later reload) should be searched for in the other admin gates.
- **Suites that need git history.** `rv1_upgrade_test`, `p12r_rollback_test` and `p12r3_upgrade_test` build an old
  commit and fetch it when the checkout is shallow. The CI log analysed here is red for this reason (`rv1_upgrade`:
  "the live build could not be built here"), fixed at 92690e7. Each shard fetches for itself; a network failure at
  that moment fails the shard (correctly; it is never a silent pass).
- **Timing benchmarks** have a runner to themselves in CI, but locally they share the CPU with other sessions.

## 5. Tests that can pass without testing

- **The gate runner accepted exit 0 alone.** A gate that exited 0 with no summary line, or with 0 checks, was printed
  as OK. Fixed: a gate is OK only with exit 0 and a last summary line of N passed (N above 0), 0 failed, and the run
  fails when a selected gate is missing from the summary. The suite runner already had this rule.
- **Either-way branches.** 12 files contain `ok(true, ...)` in an `else` or skip path, for example
  `ux/live_scorecard_app_test.mjs:177` ("managed round seed not supported by public create (skipped)"),
  `worker/delta_broadcast_test.mjs:150` ("roster add not permitted on this round type; skipped"),
  `worker/priv8_test.mjs:381` and `worker/t5_tournament_formats_test.mjs:191` ("(halved path not exercised)"). The
  check counts as passed whichever branch ran, so a path that silently stops being exercised stays green.
- **Conditional assertions.** 75 assertions in 21 files sit behind an `if` (17 in `hole_parity_test`, 11 in
  `display_gap3_app_test`, 7 in `p3b_scorecard_corpus_test`). If the condition stops holding, the assertion does not
  run and nothing reports it. `lgdash9_start_test` was the visible case, because its count changed between runs.
- **Skips that are handled correctly.** The three upgrade suites print 0 passed when the old build is unavailable,
  and the runner fails a suite with 0 passed. That is the model to follow.
- **Zero-assertion suites.** None is registered. The runner refuses 0 passed, the self-test proves it, and the new
  shard check refuses a suite recorded OK with 0 passed and a run whose total is zero.

Recommendation: a static suite that fails on a new `ok(true` or on a new skip branch that does not fail (allow-list
the 12 existing files, then clear them one by one). It saves no time; it closes a way to lose coverage unseen.

## 6. What was implemented

| Item | What | Where |
|---|---|---|
| (a) Targeted runner | `bash run_changed_tests.sh` maps changed files (git diff against a base, plus uncommitted and untracked files, or a file list) to the suites and gates that cover them. Coverage is derived, not hand-kept: a suite covers its own file, its helpers, every source file esbuild puts into a bundle it loads (the real metafile), and every file or directory it names. It selects the full run when the runner, the toolchain or a file covered by more than half of the suites changes, and all gates when app source changes. `--gates=related` narrows to gates that name a test id or API path from the changed files; `--gates=none`; `--list`. | `run_changed_tests.sh`, `tools/changed_tests.mjs` |
| (b) CI shards | Four shards, each on its own runner, so ports and files cannot collide. The assignment is deterministic and balanced by measured duration (`tools/ci_durations.tsv`): 320, 320, 320 and 319 s estimated. A final job fails unless every shard is green and the manifests show that every registered suite ran exactly once, passed with at least one check, and the total is not zero. Deploy calls the same gate through one reusable workflow, so the deployed revision is still gated by all 229 suites. | `.github/workflows/gate.yml`, `regression.yml`, `deploy.yml`, `tools/ci_plan.mjs` |
| (b) Local full run | `bash run_all_tests.sh` with no variables still runs everything in one command. New: `SHARD=i/n`, `ONLY="file ..."`, `LIST=1` (dry run), `FAIL_FAST=1`, `RUNNER_MANIFEST=path`. | `run_all_tests.sh` |
| (c) Flaky tests | Section 4: four causes fixed. | `ux/*.mjs`, `ux/free_port.mjs`, `ux/gap4_harness.mjs`, `worker/lgdash9_start_test.mjs` |
| (d) Fast-fail order | The 117 suites measured at 2 s or less (the static and pure-unit ones) run first in every run and every shard, then the rest in registration order. `FAST_FIRST=0` restores registration order. | `run_all_tests.sh`, `node tools/ci_plan.mjs quick` |
| (e) Concurrency | Review branches: a newer push cancels the run in progress. Deploy: never cancelled once started; a newer push waits. Before, a newer push cancelled a deploy in progress. | `regression.yml`, `deploy.yml` |
| (f) CI wait | `bash greenside/tools/ci_wait.sh <sha>` blocks until every run for the commit has finished and prints one line (PASS, FAIL, NONE, TIMEOUT or UNKNOWN; exit 0, 1 or 2). Read-only. | `tools/ci_wait.sh` |
| Also | The two browser audits run as two parallel jobs beside the shards instead of after the suite. Gate runner: strict verdict, seconds per gate in the summary, `GATES_ONLY`. | `regression.yml`, `ux/run_app_gates.sh` |

Stricter than before: the gate runner's verdict (section 5), the port rule in `netguard_static_test`, and the
exactly-once shard check.

The runner self-test gained 22 checks (312 to 334). On sandboxed copies of the real runner, with the real
`tools/ci_plan.mjs`, they prove: selection by `ONLY` and `SHARD`, the order, `FAIL_FAST`, `LIST`, that a suite never
sees the selection variables (the self-test itself runs nested runners), the manifest format, and that the shard
check catches a missing shard, a suite run twice, a suite dropped from a manifest, a shard that did not finish, a
suite recorded OK with zero checks, an unregistered suite and a red shard. They caught one real defect while this
was written: the manifest header was malformed in a repository with no commit.

### Limits of the targeted runner

- The worker is one bundle. `worker/index.ts` imports almost every worker module and many `src/lib` files, so about
  160 of the 229 suites load them. A change to `worker/tournament.ts` or `src/lib/pace.ts` therefore selects the full
  run. That is what the coverage says; it is not a shortcut that was skipped. The runner saves time for test-only
  changes, screen and component changes, gate and harness changes, and documentation.
- Every gate runs the whole built app, so app source selects all gates unless `--gates=related` is given. `related`
  is a quick loop while working, not a gate.
- The targeted runner is for work in progress. The full regression in CI remains the gate for a branch and a deploy.

## 7. Check counts against owner-found defects

The suites report about 12,275 checks and the gates about 29,835, yet the owner keeps finding defects on the phone.
The classes of defect these tests could not have caught, and why:

| Class of owner defect | Why the suites and gates miss it |
|---|---|
| Wrong or misleading map and hole geometry on a real course | Map data is mocked. Every gate and suite answers Overpass, OpenStreetMap, ArcGIS and tile requests from fixtures, or returns "no network in test" (status 599). Real providers, real tiles, real rate limits and real data errors are never seen. The corpus is a fixed set of reference courses; a new course is new data. |
| The map looks wrong: labels overlap, a pin hides a number, tiles are blank | Headless Chromium with no real tiles. Assertions read the DOM and a few layout rules; nothing looks at the rendered map. |
| A button that does nothing, or leads to a dead end | Gates follow scripted journeys. They click the controls on the path that was written, not every control on every screen. A button off the scripted path is never pressed. The premium audit checks that a control is large enough and does not overlap; it does not press it. |
| Behaviour on the device: GPS drift and permission prompts, the keyboard covering a field, the safe area, backgrounding, the PWA install and update prompt, low power, poor signal on the course | No device. Chromium on Linux emulates a viewport and a safe-area inset only. WebKit behaves differently in exactly these areas. Chromium results are not iPhone verification. |
| Slow or stale under real conditions | The worker runs in miniflare on the same machine: no latency, no cold start, no eviction. Sockets never drop unless a test drops them. |
| A journey that is correct step by step but confusing | Tests assert what was specified. They cannot tell that a flow is awkward or that a label means something else to a golfer. |
| Upgrade problems with real data | Three upgrade suites replay fixtures from named old builds. Real accounts hold shapes no fixture has. |
| A regression on a screen with no test | Coverage follows the order features were built. `run_changed_tests.sh` reports a changed test file that is not registered; nothing yet reports a screen that no gate opens. |

What would close the gap, in order of value per hour:

1. **An every-control crawl** in the running app: for each screen state the premium audit already reaches, press
   every enabled button and link once, and fail on a console error, an unhandled rejection, a 5xx, or no change in
   DOM, URL or network within a short window. This turns "only the scripted path is clicked" into a measured list of
   controls never exercised. Expected cost: about 3 to 5 minutes of CI as its own parallel job.
2. **A WebKit run of the gates** (Playwright WebKit on the Linux runner). It is not an iPhone, but it is the same
   engine family and shows layout and API differences Chromium hides. It needs the owner's decision: the rule today
   is Chromium only, and no browser installs.
3. **A small live-data canary, outside the gate**: a scheduled job that asks the real map providers for a handful of
   reference courses and compares the answers with the fixtures, so data drift is seen before the owner sees it. It
   must never touch production Greenside and never gate a deploy.
4. **A short device checklist per release** for what only a phone shows (GPS, keyboard, install, update), against
   the exact build SHA, as the charter already asks.
5. **A screen coverage report**: record which routes and lazy chunks each gate loads, and list the routes no gate opens.

## 8. Further recommendations, with expected saving and risk

| Recommendation | Expected saving | Risk |
|---|---|---|
| Confirm the shard timings on the first real run, then record them: `node tools/ci_plan.mjs record <job log>` | keeps the shards balanced | none |
| Go from 4 to 6 shards if the first run shows the suite jobs are the slowest | about 1.8 min of wall clock (214 s a shard against 320 s) for 2 more runner starts | low: three numbers in `gate.yml`; the final job fails if they disagree |
| Cache Chromium's system packages, or use a prepared image, for the audit jobs | up to 160 s on each audit job | low to medium: font packages affect the visual rules, so the first cached run must be compared |
| Run the running-app gates in CI as sharded jobs (they are in no workflow today) | 51 minutes of local time per full check become about 10 minutes of CI wall clock in 6 shards | medium: reduce the fixed waits first, or slow runners will flake |
| Record per-suite coverage of the worker bundle (V8 coverage with source maps), so a change to one worker module selects only the suites that execute it | most worker changes would select tens of suites instead of all 229 | medium: the data must be refreshed, and stale data must select the full run |
| `JOBS=n` for the local suite run | 27 min towards 10 min on 4 free cores | medium: the timing benchmarks are sensitive to load and need a serial group |
| Replace fixed waits with waits on state, starting with the four worst gates | 3 to 5 min of gate time, and fewer flakes | low |
| Section 3 candidates | 5 to 10 min across suites and gates | see each row |

## 9. Validation done here

- `node tools/ci_plan.mjs plan 4`: 229 registered, 229 assigned, 229 distinct, 0 missing.
- `SHARD=i/4 LIST=1 bash run_all_tests.sh` for i = 1 to 4: 35 + 44 + 44 + 106 = 229 files, no duplicate, and the
  sorted union is identical to the registry.
- All four shards run for real, locally, one after another on a machine other sessions were loading: shard 1, 35
  suites, 329 s; shard 2, 44 suites, 335 s; shard 3, 44 suites, 341 s; shard 4, 106 suites, 350 s (estimated 320 s
  each from CI timings). All four exit 0. `node tools/ci_plan.mjs verify 4` on their four manifests: 229 suite runs
  for 229 registered suites, 12,296 assertions passed, every suite exactly once. With one manifest withheld the same
  command fails and names each suite that did not run.
- Gates run after the changes (Chromium, `SHOTS=0`): `p12r3_mapadmin` 8 of 8; `gap4_account` 12 of 12 under load;
  14 more gates covering every form of the port change, run three at a time, all green; `netguard_static` 7 of 7.
  The other gates changed only by the one-line port change were syntax-checked, not run.
- `node worker/runner_selftest.mjs`: 334 passed, 0 failed.
- The three workflow files load with Python `yaml.safe_load`. They could not be executed: Actions is not available
  here, so the first push is their first real run.
- `tools/ci_wait.sh` was exercised against a stand-in `gh` for the pass, fail, none and error outcomes. It was not
  run against GitHub.
- Gates were run in Chromium on Linux only. That is not iPhone verification.

## 10. Release gate extended (2026-12-25)

Before this change a deploy needed only the suite shards. The accessibility audit, the premium audit and the
running-app gates ran on review branches (the gates in no workflow at all), so the commit that went live had not
itself passed them. Now one reusable gate (`.github/workflows/gate.yml`) runs on the exact commit, for review
branches and for a deploy alike:

| Job | What | Runners |
|---|---|---|
| suites | every registered suite, exactly once | 4 |
| app-gates | every registered running-app gate, exactly once (`SHARD=i/8 bash ux/run_app_gates.sh`) | 8 |
| audits | accessibility audit, premium audit gate (`tools/ci_audit.sh`) | 2 |
| complete | all three results are "success"; the manifests prove exactly-once, at least one check each, exit 0, this commit; then the verdict `green:<commit>` | 1 |

The deploy job runs only when the gate ended in success and its verdict names the commit being deployed, so a job
that failed, was cancelled or was skipped cannot let a deploy through. Deploys still queue and are never cancelled.

Gate shards are balanced from one measured sequential run of all 72 gates (30,377 checks, 3,456 s): 429 to 435 s
per shard, so the gates should add little to the wall clock once Chromium is cached (the slowest gate alone is
422 s). Cost: about 8 more runners per push. `node tools/ci_plan.mjs gplan 8` shows the split;
`node tools/ci_plan.mjs record-gates <summary.txt>` refreshes the timings.
A 73rd gate (`ux/pickq_identity_app_test.mjs`, 107 s measured alone) was added at integration; the plan is now 442 to 449 s per shard.

Not yet known: how the gates behave on GitHub runners. They have never run there. They load Playwright and `ws` from
two fixed paths of the development machine, which `tools/ci_tool_paths.sh` points at the lockfile install on a
runner; and the 708 fixed waits (section 4 of this document) may flake on a slower machine. A flaky gate now blocks a deploy, which
is the intended direction, but it means the first runs should be on a review branch, not on the live branch.

## 11. The font the gates run in (2026-12-25)

The first run of the gate on GitHub (run 51732777391) failed 6 of 73 running-app gates that all pass on the
development machine. Five of the six were the font: the app is set in the system font, the development machine
resolves `system-ui` to Inter, a stock Ubuntu runner resolves it to DejaVu Sans, which is about 6% wider, and sizes
that followed the text moved (a `<select>` 43px tall, a scorecard column too narrow for "Out", a Cup header line
that wrapped, a sign-in card one line taller than a phone on its side, an admin page 3px wider than the screen).
The sixth, `prem_golfer_app_test` (9 checks), was not the font but a race in the app that a busy machine exposes:
the "open on the scorecard" flag was cleared inside a React state initializer, so a first render that React threw
away and ran again landed the golfer on the Leaderboard. It reproduced here on two cores shared with four busy
processes. All six were fixed in the app, not in the tests.

Decision: CI is not pinned to Inter, and no font is installed on the runner. The gate keeps running in the runner's
stock font, because a font the development machine does not favour is the cheapest check we have that a size does
not depend on a glyph; iPhones (San Francisco) and Android (Roboto) are different again. To make that usable:
`ux/run_app_gates.sh` prints what `system-ui` resolves to at the top of every run and, for each failing gate, the
failing check lines of its log, so a job log alone says what failed and in which font; and
`FONTCONFIG_FILE=$PWD/tools/ci_font.conf bash ux/run_app_gates.sh` runs the gates locally in the runner's font
(the machine's own font configuration with Inter removed; it reproduced the runner's pass and fail counts of five
gates exactly). A change that touches layout should be run once that way before it is pushed.

## 12. The browser setting that stalled the runner (2026-12-25)

`prem_golfer` failed on GitHub three times running with "Timeout 8000ms exceeded" and never on the development machine.
Eight files started Chromium with `--use-angle=swiftshader --ignore-gpu-blocklist`, which moves all drawing, not only
the map, onto software emulation. The browser on the development machine is started through a wrapper that drops that
switch, so it was never in force here; on a runner it was. A six-run probe on GitHub measured gaps of 10 to 86 seconds
between drawn frames, on five processor types, almost always with a sheet open over a page (its backdrop is blurred).
With the unwrapped browser it reproduced here: 4 failures, 91 s, a 30 s gap; without the switch 0 failures, 24 s, about 1 s.
The switch is gone, `--enable-unsafe-swiftshader` alone still gives the map its WebGL, and `ux/netguard_static_test.mjs`
refuses it in any gate. The assertions, the 8 s limit and four screens at a time are unchanged.
To run a browser here with the switches exactly as given: `CHROMIUM_KEEP_GL_SWITCHES=1`.
