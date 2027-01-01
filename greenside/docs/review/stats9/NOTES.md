# STATS9 — Fairway direction integrity, honest round figures, Stats redesign

Status: committed in worktree e7c1ac0 (evidence commit; code 1f23287, merge 1ea5e4c); not merged/deployed. No push, no production change,
no flag change (STORE_JOURNAL / CUP_HISTORY untouched).

## 1. Owner defect (reopened)

Owner recorded one missed-left and one missed-right. My Stats showed Missed left 0, Missed right 0, Fairways hit 3,
"Missed, side unknown" 3.

### Reproduction (ordinary UI, real backend)

A probe through the running app traced `fwMiss` through every layer: hole-view dock, ScoreEditor, wire (`fir` op
`"L"`/`"R"`), optimistic state, outbox, GolfRound cells, snapshots and deltas, reconnect, History, account sync, PRIV8
public shape (`STAT_CELL` keeps `fwMiss`), competition history copies and `personalStats`. When the direction was
entered on the map dock, every one of those layers kept it.

The directions were lost **at the point of entry**, in a second control.

### Root cause 1: the card strip could not record a direction

While the hole map is still loading (the owner has reported that it loads slowly), when a course has no map, and in
the diagram view, the hole view shows the older card strip (`.statstrip` in `Round.tsx`). That strip offered only
check (hit) and cross (miss). The cross sent `fir:false` with no side. The server stored `{"fir":false}`, and Stats
counted it under "Missed, side unknown". The probe confirmed it: the visible controls were
`['fairway hit','fairway miss']`, and the server cell held `{"fir":false}`. This matches the owner's count exactly. Two
real misses plus one more cross-tap gives 3 "side unknown", 0 left and 0 right.

Fix: a shared `FairwayPick` (Left · Hit · Right, 44 px targets, `aria-pressed`, and a second tap clears) replaces
the check/cross pair. It sends the same wire values as the dock, so the server, outbox and old clients need no change.
A legacy `fir:false` with no side still shows as "missed, direction not tracked".

### Root cause 2: a finished round could be "un-finished" by a second device

End round only set `endedAt` locally. A second device viewing the live round then uploaded a snapshot with a newer
`savedAt` and `endedAt` 0. That snapshot won the client-tier merge on both server and client. The round stopped
counting as finalized, and the Stats empty state wrongly blamed "team or scramble play". The running-app gate
reproduced this path with a real 20 s throttled upload from device B.

Fix (forward-compatible):
- `history.ts`: `carryEnded` keeps `endedAt` through `mergeRecords` and `dedupeRecords`, client tier only. It never
  overrides an authoritative (rev) record.
- `worker/UserProfile.ts`: the account store keeps an existing `endedAt` when a newer client-tier snapshot lacks one.
- End round bumps `savedAt` and pushes at once (`pushRoundNow`, keepalive).
- Stats empty state now says rounds are in progress ("End a round when you finish") instead of the scramble text.

### Recovery assessment

Directions entered with the old cross never reached any store: not the outbox, not GolfRound, not History, not the
account. They cannot be recovered, and nothing was invented. A direction that exists server-side is restored
naturally, because opening a round re-snapshots from authoritative GolfRound state. I had no access to production data
in this workstream, so I did not inspect the owner's own records.

## 2. Wording and states

- "Missed, side unknown" is replaced by **"Miss direction not tracked"** (a recorded miss with no side). Holes with no
  result read **"Not tracked: N"**.
- Internal states are unchanged: hit, missed left, missed right, recorded miss without direction, no recorded result,
  and invalid/unresolved (counted out, named in the left-out list).
- Par 3s are excluded. The denominator is stated ("Based on N tee shots on par 4s and 5s with a result").
- ScoreEditor and `golfStats.missSideLine` use the same wording.

## 3. Honest round figures

Before: the "+2 BEST ROUND" tile was an 8-hole round at +1, scaled by 18/8. "35 PUTTS / ROUND" was also scaled, and
the 9-hole rounds were silently "scaled to 18".

After (`personalStats.scoringSummary`):
- Average to par comes from **complete 18-hole rounds** (else 9-hole rounds, else per hole).
- **Best 18 / Best 9** come only from real complete rounds. With none, the tile shows "–" and "finish 9 or 18 holes".
- Putts per 18 is the actual figure from complete 18s with every hole putted. Otherwise it shows putts per hole plus
  "≈ N per 18 (estimate)".
- Partial rounds are listed as "Partial round — N holes ±x · date — counted per hole only, never as a best round".
- Left-out entries (putts > strokes, fairway on an unscored hole, unreadable fairway) are named with hole and reason
  in an accessible disclosure. **Open round** deep-links to `#/history/<code>`, which opens that round in History for
  correction. Played data is never rewritten.

## 4. Stats redesign

The screen uses existing tokens only, so DESIGN9 Coastal/Apex applies. CSS is in a single `/* STATS9 */` block.

- Header info button ("How these stats are counted") opens a methodology sheet. The sheet has a visible 44×44 X
  labelled Close, closes on Escape and backdrop, returns focus to the info button, and performs no action on close.
- Off the tee: headline percentage, stacked L/Hit/R bar, spatial cards, "Miss direction not tracked" row and
  most-common-miss tendency.
- Greens and putting meters: GIR, one-putt, three-putt, scrambling.
- Scoring by par, plus a score distribution stacked bar with legend.
- Recent rounds trend: actual 18-hole to-par, or per-hole average when there are fewer than two 18s. Each point has a
  tooltip, and an sr-only table backs the chart.
- Personal bests and club distances are kept. Filters (Dates / Format / Course) are unchanged.
- Nothing implies shot trajectories or GPS tracking.

## 5. Tests

- `worker/stats9_test.mjs` (real backend, registered in `run_all_tests.sh`): **47/0**.
  - Section A: ops, putts edits, score edits, duplicate op, conflict, clear, legacy `stat` frames.
  - Section B: delta reassembly, reconnect snapshot.
  - Section C: PRIV8 public shape keeps `fwMiss`.
  - Section D: account sync, with `endedAt` monotonic on server and in client merge.
  - Section E: owner sequence gives left 1 / right 1 / hit 3; wording; round kinds; best 18 never partial; per-hole
    estimate; exclusions.
- `ux/stats9_app_test.mjs` (running app, real Worker and DOs): **64/0**.
  - Holes 1–3 on the card strip (map unavailable): hit, LEFT, par 3 with no control.
  - Holes 4–8 on the map dock: RIGHT on hole 5.
  - Reload, then Scorecard editor score and putts edits on holes 2 and 5.
  - Offline putts, then reconnect.
  - Second device of the same account, with its real throttled upload.
  - End round.
  - My Stats on the playing device and on a fresh device of the same account: **Missed left 1, Missed right 1, Hit 4,
    Miss direction not tracked 0**. The 8-hole round is labelled partial and is never a best round, with no per-round
    extrapolation.
  - Seeded history: left-out entry named, Open round opens History, sheet X / Escape / focus.
  - 44 px targets, no overflow at 320/390/1280 in signature/daylight/battery, and no page errors.
  - Taps for 8 holes with fairways (strip + dock): 21. Recording a direction on the strip is 1 tap; before, it was
    impossible.

### Full suite and gates

- `bash run_all_tests.sh`: 151 suites (150 + STATS9), **6575 passed, 1 failed** on the first run.
  - The failure was the perf bench `WS-DELTA large-field bench` ("sustained: spectator update p95 under 1 s
    (1985 ms)"). The run shared the machine with nine other workstreams (load average 10-15 on 4 CPUs). Rerun alone:
    **14 passed, 0 failed**. This is a timing flake, not a STATS9 path.
- Running-app gates, all 0 failed:
  - `stats9_app_test` 64
  - `stats_fairway_test` 57
  - `cupstats_app_test` 148
  - `cupstats2_app_test` 59
  - `clean8_app_test` 378
  - `score_ops_integrity_test` 70
  - `owner5b_round_app_test` 79
  - `owner5_hole_app_test` 1578
  - `b2_history_journey_test` 15
  - `hist_entry_app_test` 77
  - `live_scorecard_app_test` 107
  - `desk8_app_test` 234
  - `hole_parity_test` 2099
- `owner5b_round_app_test`, `owner5_hole_app_test` and `hole_parity_test` first exited with EADDRINUSE on their fixed
  ports (8963 / 8957 / 8931), which other workstreams' gates were holding. They were rerun once each port was free.
  `hole_parity_test` also hit my 900 s wrapper timeout under load and was rerun with a longer one.
  - Flake record: one rerun failed 4 checks, "WS-A2 fill cup fourball 667x375: row N is a >=44x44 hit target with its
    own zone (49x44, misses 36/36…)". Every elementFromPoint sample landed on a transient overlay. The next rerun passed
    **2099/0**. The STATS9 CSS block is scoped to `.s9-*` only and does not touch the map totals card.
- `node ux/premium_audit.mjs --gate`: 1775/0. `node a2f_a11y.mjs`: 111/0, 0 material violations.
- Screenshots regenerated by other gates (desk8, historical, owner5b, scorecard, scoreops, premium json) were
  reverted before the commit. Evidence for this slice is in this folder only.

### Merged tree (origin/claude/cool-gates-flb7v7 @ 43a56db: CTX9, LGSCHED9, CUP9, PAR9)

- The only conflict was `styles.css`, where each workstream had appended its own block. All blocks were kept.
- CUP9's new `CUP_PUBLIC` allowlist keeps `fwMiss` on Cup match stats (`CUP_STAT = putts, fir, fwMiss`).
  `worker/stats9_test.mjs` now proves it on a shaped Cup view and on a public delta op: **49/0**.
- PAR9's corrected par (courseRecon `applyCorrections` in cupState) feeds the existing par-3 exclusion unchanged.
- Results on the merged tree:
  - `bash run_all_tests.sh`: **6993 passed, 0 failed, 160 suites**.
  - `stats9_app_test` 64/0. Its methodology-sheet check first failed once while the full suite was loading the
    machine; it used a fixed 250 ms sleep. The check now waits for the sheet, and it passed on the rerun.
  - The same gate list as below was rerun, all 0 failed.

### Corrected existing assertions (each validated the defective wording or behaviour)

- `ux/cupstats_app_test.mjs`: "31 putts / round" now reads "1.73 putts per hole" plus "≈ 31 per 18 (estimate)".
  The old figure was a 15-hole partial extrapolated and shown as a round result.
- `ux/stats_fairway_test.mjs`:
  - "6 not recorded (not counted)" now reads "Not tracked: 6".
  - The denominator assertion now checks the stated "Based on N tee shots…" line, because the long sentence moved to
    the methodology sheet.
  - The tendency threshold reads "have a direction".
  - The empty state reads "not tracked on N par 4/5 holes".
- `ux/score_ops_integrity_test.mjs`, `ux/cupstats_app_test.mjs` (two lines), `worker/statsci_fairway_test.mjs`:
  "side unknown" now reads "direction not tracked" (owner wording).

## 6. Before / after evidence (this folder)

- `before_stats_{390,1280}_{signature,daylight,battery}.png`, `before_stats_320_signature.png`: best round +2 (an
  8-hole round scaled), "35 PUTTS / ROUND", "Missed, side unknown", typo "misss".
- `after_stats_*` (same set), `after_owner_round_stats_390_signature.png` (the owner sequence: left 1, right 1),
  `after_excluded_entry_390_signature.png`, `after_excluded_entry_history_390_signature.png`,
  `after_method_sheet_390_signature.png`.
- `before_hole_strip_loading_390_signature.png` (check/cross only) and `after_hole_strip_390_signature.png`
  (FW ← ✓ →).

## 7. Limitations

- I did not inspect the owner's production records. Directions entered with the old cross are irrecoverable by
  design: no store ever received them.
- Stats charts use the existing fairway hues (blue left, amber right) and token colours, and inherit DESIGN9's palette when
  it lands. DESIGN9 should run a CVD check on its final palette.
- `tsc` reports only pre-existing errors (`account.ts`, `Round.tsx` stats typing, `history.ts` lifecycle comparison).

## For review

- `Round.tsx` (hotspot): the strip now uses `FairwayPick`. End round now calls `pushRoundNow`. Both edits are marked
  `STATS9`.
- `UserProfile.ts`: `endedAt` is kept for client-tier writes only. Old SPA clients are unaffected: they still win on
  newer `savedAt` for everything else.
- `history.ts` `carryEnded`: client tier only. Authoritative rev records are unchanged.
- `Stats.tsx` is fully rewritten. It keeps every class and aria hook used by existing gates.
