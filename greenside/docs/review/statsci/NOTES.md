# STATS-CI (Package 7): personal fairway stats (O5-23..O5-27), CI regression workflow, accessibility coverage

**Status: committed in worktree `4903838` (code; this NOTES/log commit is on top); not merged/deployed.**
Base: `origin/claude/cool-gates-flb7v7` @ `801dc3d` (code `3c3fbb2`). No new DO classes, no migrations, no renamed keys,
no paid services, no emojis. `CUP_HISTORY` stays off by default.

## 1. Personal fairway stats (Stats > Off the tee), refined, not duplicated
The existing WS-H `FairwaySection` (`src/screens/Stats.tsx`) and `src/lib/personalStats.ts` were refined in place.

**The rule (one rule, `personalStats.fairwayTally`):**
- **Denominator, stated on screen:** scored par 4/5 holes with a valid recorded fairway result (`opps`).
  Hit, missed left, missed right and missed with side unknown are all shares of that same number:
  "every percentage above is a share of these 22".
- **Missed, side unknown** (`fir:false`, no `fwMiss`) is a recorded miss. It gets its own row and is never mixed up with
  **not recorded** (no `fir` at all, or the wire "clear" `fir:null`). Not-recorded holes are named ("6 not recorded (not
  counted)") and never enter a denominator.
- **Excluded:**
  - par 3s, even with a stray `fir`;
  - unknown par;
  - **invalid entries**, which are new and named on screen ("N invalid entries left out"):
    - a fairway result on a hole with no recorded score;
    - an unrecognised stored value;
    - a hole whose stats are unresolved (putts > strokes, `statValidity`).
- **Ineligible records:** shared-ball rounds (scramble, foursomes, Cup foursomes/scramble), provisional, test-env and
  hidden rounds never reach Stats (`history.eligibleForIndividualStats`, unchanged). One record per played round still
  applies (`dedupeRecords`).

**Most common miss (`personalStats.fairwaySummary`):**
- Its denominator is misses **with a recorded side** (left + right). Misses with no side are reported next to it.
- It names a side only from **`MISS_SIDE_MIN` = 5** such misses. Below that, the screen states the threshold:
  "Most common miss appears once 5 misses have a side recorded (2 so far)".
- A tie reads "No single miss side — 4 left and 4 right".
- The old rule (3 misses and a 1.5x lean) is replaced.

**Sample size:**
- "n=22 par 4/5 holes with a fairway result · 4 rounds".
- A small-sample note below 20 results (`SMALL_SAMPLE`).
- The page-level "n=4 rounds · 36 holes" line is unchanged.
- No fabricated 0% when nothing is recorded.

**Filters:** the existing Dates / Format / Course filters are unchanged. The fairway section follows them. The Ryder Cup
format appears only when Cup records exist.

**Phone layout:**
- Spatial **Missed left · Hit · Missed right** cards, with each colour as a top bar. The Hit card is emphasised.
- A slim "Missed, side unknown" row below the cards.
- The strip is in the same left-to-right order.
- Checked at 320, 375, 390 and 1280 with no overflow, in all three appearances. See the `stats_fairway_*` screenshots.

**Verified against actual history sources** (`worker/statsci_fairway_test.mjs`, 49/0):
- a completed everyday round;
- a **score correction**: the corrected copy (same id, higher revision) replaces the original's fairways;
- an **import built by the real `buildImportedRound`**, with its own L/R/hit (its par-3 "R" is excluded);
- the **same round league-linked**, counted once (Format=League shows it, Casual does not);
- a tournament round;
- scramble, foursomes, provisional and test-env copies, all excluded;
- date, format and course filters.

### Cup: fairway miss direction (CUP_HISTORY path, still off by default)
- **Cup's own stats.**
  - `golfStats.StatTally` gains `fwL / fwR / fwU`. Hit + L + R + U = attempts.
  - It counts a fairway only on a hole with a recorded gross, the same rule as personal Stats.
  - The Cup hub **You** panel shows "Fairways 2 of 5 (40%) · Missed left 1 · right 1 · side unknown 1 · own ball, par
    4s & 5s". The FW% that used to sit inside the Putts tile moved here, so it isn't shown twice.
  - The match-complete sheet shows the same miss-side line under its Fairways figure.
  - Foursomes and scramble (team ball) are never tallied.
- **Personal Stats from Cup (eligible singles/four-ball):**
  - `cupRecords` already carried `fir` + `fwMiss`. This is now proven end-to-end on the **real worker**: export →
    `eligibleForIndividualStats` → `roundMetrics`.
  - The personal tally equals the Cup's own tally.
  - A partner's or opponent's miss is never attributed to the golfer, and foursomes contributes nothing.
  - **No duplicate contribution:** a re-export, plus an account export of the same seat, dedupes to one record per
    match, and History shows each match once.
  - Cup matches still never feed the handicap.
  - The route still answers `404 disabled` without `CUP_HISTORY`, and `wrangler.jsonc` doesn't bind it.

### Premium audit follow-up (PREMIUM_AUDIT.md items for STATS-CI)
- **Tap targets.** "Enter your index" was 18 px tall. It is now 44 px, and so are the index input, Save and Cancel, the
  three filter selects (were 40 px) and "Show all rounds". `ux/stats_fairway_test` section 4 measures every visible
  Stats button, select and input on a signed-in device, at 390 and 320, with the editor closed and then open, and
  requires each to be at least 44 px.
- **#31 "n=4 rounds" notation.** Replaced with plain language: "4 rounds · 36 holes", and "Based on 22 tee shots on par
  4s and 5s with a fairway result, across 4 rounds". The `n=` assertions in `stats_fairway_test` and
  `cupstats_app_test` were corrected to the new copy: they validated the wording the audit flags.
- **#31 mint handicap card.** `.st-hcp` now uses the standard card style (`--card`, `--line`, ink text, no heavy shadow)
  in every appearance.
- **§4.5 hint without a pointer.** It now reads "During a round, tap **Track fairways & putts** on the Scorecard tab (or
  add putts in the score editor)", naming the actual control.
- Screenshot: `stats_signed_in_editor_390_signature.png`.
- `ux/premium_audit.mjs --gate` is not on dev yet. Once it lands, add it to `regression.yml` beside `a2f_a11y`, as a
  browser gate.

## 2. CI: pinned toolchain, regression workflow, exact run log
- **Pinned in `package.json` + `package-lock.json` (exact, devDependencies):**
  - `tsx@4.23.16`, used by four `.mts` suites via `npx tsx`;
  - `esbuild@0.21.5`, the version vite already resolved (now explicit);
  - `qrcode@1.5.4`, `jsqr@1.4.0`, `pngjs@7.0.0`;
  - `playwright@1.63.0`.

  The lockfile change is purely additive: 0 existing package versions changed.
- **Hard-coded sandbox paths removed from registered suites.** Six suites imported esbuild from
  `/opt/npm-tools/node_modules/...`, and `stage_a2e_e2e_test` loaded qrcode/jsqr/pngjs from `/tmp/qrtools`. Neither path
  exists on GitHub Actions, so those suites would have failed there. They now resolve the pinned packages; the qr loader
  keeps `/tmp/qrtools` as a fallback for sandboxes whose `node_modules` predates the pin. `a2f_a11y.mjs` resolves
  `playwright`/`ws` from packages, with the `/opt/npm-tools` fallback.
- **`.github/workflows/regression.yml`** (new). It runs on push to `claude/**` and on `workflow_dispatch`.
  - **It never deploys:** `permissions: contents: read`, no secrets, no wrangler step.
  - Steps: `npm ci` → merge-marker guard → full suite with `RUNNER_LOG` → Chromium → vite + worker build → `a2f_a11y`.
  - The a11y step runs even if the suite fails (`!cancelled()`), so one run reports both.
  - It **uploads `ci-logs/`** (full-suite log plus a11y log) as the artifact `regression-logs-<sha>` (`if: always()`).
- **Dispatch-only `runner-selftest` job.**
  - It runs `worker/runner_selftest.mjs`.
  - It then runs an **expected-red** sandbox: a 5-second `RUN_TIMEOUT` with a hanging suite and a failing suite. The job
    passes only if the runner exits 1 and the log records `TIMEOUT after 5s`, `1 failed` and `runner exit code: 1`.
  - That step was executed locally from the YAML: the runner exited 1, both reasons were logged, and the step exited 0.
- **`RUNNER_LOG=<path>`** (`run_all_tests.sh`). It re-execs the runner through `tee` and writes:
  - a header with the **exact commit SHA**, plus "(+N uncommitted tracked changes)" if the tree is dirty, `GITHUB_SHA`
    on Actions, the branch, the node version, `RUN_TIMEOUT` and the start time;
  - every per-suite OK/FAIL line with its counts;
  - TOTAL and RESULT;
  - `# runner exit code: N`.

  The runner's exit status passes through unchanged (pipefail + `PIPESTATUS`). The child runs with `RUNNER_LOG` empty, so
  the self-test's nested sandbox runs never append to the log.
- **Kept:** the merge-marker guard runs first; failure injection; mutation tests.
  - **Self-test scenario F** is new: for green, failing and hanging runs, it checks the exit status, SHA, per-suite line,
    TOTAL, exit code and verdict in the log, and that the log holds exactly one run.
  - The self-test count went from 181 to **208**.
  - Mutations are in `runner_log_mutations.txt`. 4 of 5 went red. The fifth (`$?` vs `PIPESTATUS`) is an equivalent
    mutant under `pipefail`.
- `docs/review/runner/full_suite_run.txt` (4634/117) is kept. A README line in `docs/review/runner/README.md` labels it as
  an earlier workstream artifact.
- **Clean-install proof:** a fresh copy of the tree with `npm ci` (no symlinked `node_modules`) ran the full suite with
  `RUNNER_LOG`: **5182 passed, 0 failed, 126 suites, RESULT: PASS, exit 0**. That run predates the new STATS-CI suite.
  Its log header carried the copy's commit SHA.

## 3. Accessibility (`a2f_a11y.mjs`)
**Coverage added.** The original screens are kept. Added, each in Signature, Daylight and Battery Saver:
- Stats, filtered (tournament: the "need more data" state) and the no-match state;
- Cup hub **You** tab and the Cup **match view**;
- Leagues list;
- Tournaments list;
- Course Management overview (390), plus Outings, Reports and Staff (1280);
- History **round review**;
- 1280 spot checks for the leagues list, tournament hub and Course Management.

Each scripted screen now has to **prove it was reached** (an `expect` selector) before it is scanned, so a failed click
can't silently audit the wrong page.

**Result:** **before** (first run of the extended runner, after naming the CM hamburger and club select): 94 passed, 17 failed, 20 material violations. **After:** **111 passed, 0 failed, 0 material,
0 minor.**

**Fixed:**
- **Mine:**
  - Stats Hit card: label/percent contrast 4.21 → ink.
  - History round review: own-row name 1.01:1, hard-coded `#eef6ee` row → token tint plus ink; score `em` `#8aa18c` →
    `--mut`/ink.
- **In Course Management** (labelled `STATS-CI a11y`):
  - The hamburger had no name.
  - The club select, staff role selects and invite role select had no names.
  - The Live Course filter selects' labels weren't associated (`aria-label` added).
  - Empty-state `.s` contrast 3.33.
  - Daylight role tag 2.51 → ink.
- **In the Cup match view:**
  - `label-content-name-mismatch` on the per-hole score buttons (`Cup.tsx`, one line: the visible score is now part of
    the name, plus a visually hidden "Name — open score editor").
  - The match-status toggle (`cupAdapter.tsx`: the visible text plus a hidden "Show/Hide match details" replaces an
    `aria-label` that didn't contain the visible text).
  - The map-unavailable note: `.holemap-empty` at 4.47, `.hm-maplink` at 3.29.
- **Corrected assertion:**
  - `ux/hole_parity_test.mjs` (cup): "the match-details disclosure keeps focus on its toggle" read the toggle's
    `aria-label`, which was the defect axe flags.
  - It now reads the focused element's text, which still contains "match details". The focus assertion itself is
    unchanged.

**Not scanned:** map overlays and the Live Course map, because tile hosts are blocked in the sandbox, as before.

## 4. Tests
| Suite | Result |
|---|---|
| `worker/statsci_fairway_test.mjs` (new; registered, bundle `statsci_bundle.mjs`) | **49 / 0** |
| `worker/runner_selftest.mjs` (scenario F added) | **208 / 0** (was 181) |
| `ux/stats_fairway_test` (gate; +17 STATS-CI assertions: layout, denominator, threshold, 44 px targets; widths 320/375/390/1280) | **57 / 0** |
| `ux/cupstats_app_test` (gate; +14: sheet miss line, You panel ×3 contexts, contrast, overflow) | **151 / 0** |
| `ux/hist_entry_app_test` · `ux/cupstats2_app_test` · `ux/p4_leagues_test` (gates) | 77/0 · 59/0 · 179/0 |
| `ux/cup_hub_test` · `ux/hole_parity_test` · `ux/cup_commish_test` (touched areas) | 101/0 · **2099/0** · 155/0 (hole_parity's first run crashed under load: a Playwright click on `.glmap-dock .gdk-num` was intercepted by the `.glmap-framing` status overlay, outside this slice; the rerun was 2099/0) |
| `node a2f_a11y.mjs` | **111 / 0**, 0 material, 0 minor |
| `bash run_all_tests.sh` (code tip `4903838`, `RUNNER_LOG` → `full_suite_run.txt`) | **5232 passed, 0 failed, 127 suites, RESULT: PASS, exit 0** (baseline 5164/126; one new suite). An earlier run on `9817820` had one flake: P0-TOUR E3 (tournament crash-timing race, load average about 7). Five isolated reruns were 76/0. It's outside this slice. |

**Failure injection** (`failure_injection.txt`). Each fix was reverted on its own, and `statsci_fairway_test` went red
every time:
- fairway on an unscored hole counted: 3 failed;
- unknown value treated as not recorded: 2;
- threshold lowered to 3: 2;
- a tie names a side: 1;
- Cup tally loses direction: 3;
- Cup tally counts unscored holes: 1;
- Cup export drops `fwMiss`: 3;
- no de-duplication: 15.

## 5. Screenshots (this folder)
- `stats_fairway_{390,320}_{signature,daylight,battery}.png`: the section.
- `stats_{390,1280}_*.png` and `history_{390,1280}_*.png`: full pages.
- `cup_you_{390_signature,390_daylight,1280_daylight}.png`: the Cup You panel line.
- `cup_match_complete_390_signature.png`: the sheet's miss line.

**Render time** (warm local build, in-app navigation to meaningful content, 3 runs each, 390 / 1280):

| Screen | 390 | 1280 |
|---|---|---|
| Stats | 110/32/66 ms | 127/36/48 ms |
| History | 109/34/29 ms | 119/30/38 ms |
| Leagues | 70/32/26 ms | 99/59/30 ms |
| Tournaments | 92/29/23 ms | 46/20/55 ms |
| Home | 74/18/18 ms | — |

Long tasks: one of 61 ms (History at 390, first render). Nothing is over 300 ms.

## 6. For review
**(a) Redundancies seen.**
- Cup FW% was shown twice (Putts tile and fairway line). **Fixed** (it's on the fairway line only).
- Stats repeats the round count three times:
  - the `n=4 rounds · 36 holes` sample line;
  - the "4 rounds" tile directly below it;
  - the fairway sample line.

  The tile could become "holes" or be dropped.
- Cup hub, golfer view after the matches end: the same record and points appear three times:
  - "Your matches are done — You went 1–0–1 · 1½ points";
  - the You tab's "1–0–1 Won–Lost–Halved / 1½ Points";
  - the final summary's Top points row for the golfer.
- Course Management at 1280: "GS2 Golf" in the top bar and "Back to GS2 Golf" in the side nav are two controls for the
  same action.
- The Stats footer says "Saved on this device" even when signed in, where the account sync applies.

**(b) Slow pages:** none over about 300 ms on the touched screens (table above).

**(c) Accessibility outside this slice.** All violations found are fixed. Owners of `Cup.tsx`, `cupAdapter.tsx` and
`CourseMgmt.tsx` should review the one-line, labelled edits.

## 7. Limitations
- The Actions workflow hasn't run on GitHub yet: this sandbox can't push. The local proof is a clean `npm ci` copy
  running the full suite, plus the expected-red step executed from the YAML. The first real run happens on the next push
  to a `claude/**` branch.
- On GitHub the a11y step installs Chromium with `--with-deps`, which needs apt on the runner. That's standard on
  `ubuntu-latest`, but it hasn't been exercised there.
- The Cup You panel tally covers every hole the golfer scored in singles/four-ball, as before. It doesn't apply the
  History export's deciding-hole cut (match-complete sheet: it does). So after a close-out, bye holes entered later
  still show in the Cup's own panel, but never in personal Stats.
- The Cup still has no concession marker (CUPSTATS2 limitation), so a conceded four-ball hole with no ball has no fairway.
- During RUNNER_LOG mutation testing, one mutant re-executed the runner endlessly, and its sandbox processes had to be
  killed by name pattern (`gs_runner_selftest_`). A concurrent runner self-test from another agent at that moment could
  have been interrupted; rerunning it is enough.

## 8. Follow-up after COMMISH and the first GitHub run (branch `statsci-fix` on dev `e265780`)
- **`statsci_fairway_test` setup fixed for COMMISH O5-04.**
  - Under O5-04 a commissioner may no longer record a golfer's stats during play. The test sent every stat through the
    commissioner token, so on dev the Cup stats were refused and nothing was written. That is why the export had no
    stats and the test crashed at `recS.stats[SAM]`.
  - It now follows COMMISH's pattern:
    - Sam records his own stats with **his own seat credential**, the path the app uses;
    - the seatless partner's and opponent's misses go in through Sam in **group mode**, and the Cup then returns to
      personal mode.
  - **No assertion was weakened.** One was added: it confirms the partner's and opponent's misses really were recorded,
    so the "never attributed to Sam" checks are not vacuous.
  - The test now **fails cleanly**: an uncaught exception or rejection counts as a failure, prints the
    `N passed, M failed` summary and exits 1. This was checked with a deliberate crash: summary printed, exit 1.
- **First GitHub run, 50096517862 on `1020be0`: conclusion `cancelled`.**
  - `npm ci`, the merge-marker check, Chromium install and the build all succeeded on GitHub.
  - The full suite ran 134 suites: 5684 passed and 1 suite failed. The failure was this test (above), not the CI
    environment.
  - The a11y audit then passed every screen it reached. It was cancelled at 16:20:09, when the next push (`e265780`,
    run 50099409425) took the concurrency slot.
  - The logs artifact uploaded.
  - **No CI-environment defect was found.** The workflow now has `cancel-in-progress: false`, so a run in progress
    finishes and leaves a complete log; a newer push waits.
- **`ux/premium_audit.mjs --gate` added to `regression.yml`** after the a11y step, with `!cancelled()`, a 20-minute
  timeout and its log in `ci-logs/premium_gate.txt`. It takes about 2 minutes. Two CI-readiness fixes were needed in
  PREMIUM's files; both edits are labelled `STATS-CI`:
  - `premium_audit.mjs` imported playwright and ws from `/opt/npm-tools`, which doesn't exist on Actions. They now
    resolve the pinned packages, with that path as the fallback.
  - On dev the gate was **5 failed**: `clubhouse_in` in every combination showed "TypeError: Failed to fetch". That is
    MapLibre reporting the satellite tiles the audit itself aborts (the stack holds only the maplibre bundle, so the
    host-based noise filter missed it). `premium_checks.isConsoleNoise` now treats a MapLibre "Failed to fetch" as
    noise.
  - After both fixes: **1775 passed, 0 failed.**
- **`ux/cupstats_app_test` had the same O5-04 problem.** It recorded Ann's stats through the commissioner token during
  play. On dev it went 133/18: the sheet, the You panel and Stats were all empty of stats. Ann's stats now go in with her
  own seat credential. No assertion changed. Result: **151/0**.
- **Verification on `statsci-fix` `1ed2c05`** (dev `e265780` plus these fixes):

  | Suite | Result |
  |---|---|
  | `bash run_all_tests.sh` with `RUNNER_LOG` → `full_suite_run.txt` (header: commit `1ed2c05`, clean tree) | **5864 passed, 0 failed, 136 suites, RESULT: PASS, exit 0** |
  | stats_fairway | 57/0 |
  | cupstats_app | 151/0 |
  | cupstats2_app | 59/0 |
  | a11y | 111/0, 0 material |
  | premium_audit `--gate` | 1775/0 |
  | `statsci_fairway_test` | 50/0 |
