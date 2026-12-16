# WS-SV — Shared score and statistics integrity (every path)

Status: **committed in worktree 1cf6a65 (code + evidence; this NOTES.md is the following docs commit); not merged/deployed.** Base `effa842`.
No push, no deploy, no new DO class, no migration. The only new stored data is `state.statBy` in GolfRound's existing
`state`, which records who entered each statistic.

## The defect
The server accepted a strokes edit below the hole's recorded putts, and the regression suite asserted that it
should (`a1_score_ops_test` §4: "lowering strokes below putts keeps BOTH values"). An independent run reproduced a
card with 3 strokes and 4 putts. The shared stats code then counted that impossible hole as valid. For example,
3 − 4 = −1 ≤ par − 2 scored as a GIR, and the 4 putts were added to the putting totals.

## Design: one rule, applied the same way everywhere
`src/lib/statValidity.ts` holds the rule, and both the server and the client import it. A hole's putts can never
exceed its strokes. Unknown (null or absent) is never treated as 0, and 0 putts is a real recorded value. When
strokes are unknown, putts are not constrained, so putts may be recorded first.

**The server rejects the edit with a structured reason.** It never accepts an invalid combination, and it never
erases a value to make an edit fit.
- Putts edit above the recorded strokes → `putts-exceed`, sent with `{strokes, putts}`.
- Strokes edit below the recorded putts → `strokes-below-putts`, sent with `{strokes, putts}`.
- Clearing strokes always succeeds and leaves the putts in place.

**Data that is already invalid is an explicit unresolved state.** This covers data written by earlier builds and
local drafts in historical entry. These holes are never rewritten. Instead:
- the Scorecard cell gets a dashed red outline and a dot;
- its accessible name ends with "putts exceed strokes — fix";
- a legend line appears whenever a card has such a hole;
- the editor offers the fix;
- every stat calculation leaves the hole out until it is fixed. The strokes still count toward the score.

## Server paths (all validate both score and stat edits)
| Path | Where | Behaviour |
|---|---|---|
| GolfRound op (everyday / outing / league-linked / tournament) | `worker/GolfRound.ts` `applyOp` → `worker/scoreRules.ts` | `strokes-below-putts` / `putts-exceed` with detail; nothing recorded in the op ledger, so a replay is re-evaluated |
| GolfRound legacy `score` / `stat` messages | same | the same rule (`writeLegacyCell` mutators may now return `false` = refuse) |
| GolfRound creation payload | `/init` | `stats`/`statBy` in a create payload are ignored (they were stored verbatim before) |
| CupEvent `score` (players + commissioner corrections) | `worker/CupEvent.ts` (validation only, ledger untouched) | `strokes-below-putts` with detail; existing `putts-exceed` now carries detail |
| League filing | `worker/League.ts` submit-round → `worker/svRecord.ts` | a filed golfer's card with unresolved putts > strokes → 409 `stats_unresolved`, `cells[]` and a message naming the golfer, hole and values |
| Tournament corrections (round 1 and later-round children) | `worker/tournament.ts` (`correct`) | 409 `strokes-below-putts` with values, nothing written. A correction may now carry `putts` (number = set, `null` = clear) applied atomically and audited (`puttsFrom`/`puttsTo`); `putts` added to the admin field allow-list |
| Historical / imported records | `worker/index.ts` `/api/account/round` → `UserProfile` (`x-sv-validate`) | when no live round exists behind the code (client-authored), putts > strokes → 422 `stats-invalid` with `cells[]`. A cell identical in the stored copy is grandfathered. A live-round mirror is not re-validated (the round DO is the authority) |

## Score permission is separate from stat permission (GolfRound; the Cup already had this)
`worker/scoreRules.ts` assigns a role to each writer:
- **own**: the golfer. On a managed outing they need their verified credential; on a casual round the identity
  they declare is enough, because that is the casual-round trust model.
- **admin**: the round coordinator, using the admin token.
- **another scorer**: anyone else.

Provenance is stored as `state.statBy[pid][hole][key]`. A scorer who is authorized to enter another golfer's strokes:
- can still enter and correct those strokes, so group scoring keeps working;
- can fill an unrecorded stat and change one they recorded themselves;
- cannot change or clear a stat the golfer or an admin recorded. Those edits are refused with `stat-owner`.

This matches the Cup's group-mode rule. A recorded value with no provenance (written before this change) is
protected in the same way.

## Client: the fix workflow (one shared editor, every format)
`src/components/ScoreEditor.tsx` and `src/lib/statFix.ts`:
- **Staged correction.** Lowering strokes below the recorded putts holds the new value on the device and sends
  nothing. The strokes chip reads "Not saved — fix putts" and Save & next is disabled. The prompt offers:
  - **Set putts to N**: sends the putts, then the strokes. The outbox is FIFO.
  - **Clear putts**: sends the clear, then the strokes.
  - **Correct the putts with the putts control**: the staged strokes are sent as soon as the putts fit.
  - **Keep M strokes**: drops only the staged value.

  Closing the editor also drops only the staged value. Nothing that was recorded is lost.
- **Server refusal of a queued change.** This happens, for example, when putts arrived from another device while
  this one was offline. The editor's issue list explains it with both values ("4 putts is more than 3 strokes") and
  offers the same choices as actions: Set putts to N / Clear putts / Discard. A `putts-exceed` refusal offers
  "Set putts to {strokes}".
- **Locked putts.** When the putts are not this scorer's to change, the prompt says who recorded them and offers
  only to correct the strokes or keep them.
  - Round screen: the lock is computed from `state.statBy`.
  - Cup: the lock is computed from `mt.statBy` and from whether the device has stat controls; `recordedPutts` is
    passed when it has none.
- Wired into:
  - Round: everyday, outing, league and tournament, via `Round.tsx`, with the card flag and refusal fix actions.
  - Cup: via `Cup.tsx` and the `cupRejectText` case.
  - Historical entry: in `ImportRound.tsx`, a value typed into the grid below the putts is flagged, and Save is
    blocked with the hole named until it is fixed.
  - History review: `RoundSnapshot` flags the cell.
  - League filing: the server message is shown in the submit sheet.

## Stats: impossible values never count
`validHoleStat` and `unresolvedCells` are used by the shared stats code and its inline copies:
- `golfStats.holeStats`: Cup match and My Cup stats. It gains an `excluded` count.
- `personalStats.roundMetrics` and `fairwayTally`: personal Stats. They gain `statExcluded`, and Stats shows
  "N holes with putts above strokes left out of the stats until fixed".
- `history.statIssuesOf` and `validStatsOf`.
- The Round Full Card summary and `RoundSnapshot`.

An unresolved hole adds nothing to GIR, putting, one-putt and three-putt counts, scrambling or fairways.

## Assertions corrected (they validated the defect)
- `worker/a1_score_ops_test.mjs` §4 asserted that lowering Cup strokes (3) below recorded putts (4) was **accepted**
  and both values stored. It now asserts the edit is refused (`strokes-below-putts`, detail 3/4) and storage is
  unchanged at 4/4. Header comment updated.
- `ux/score_ops_integrity_test.mjs` §4 never checked storage during the prompt. The old build had already **sent and
  stored** 2 strokes against 3 putts. The test now also asserts the staged value was **not sent** (storage 3/3) and
  the chip is `held`, then exercises Keep / Clear putts. The header is updated, and §4b (refusal → fix action) was added.
- `docs/review/scoreops/putts_exceed_fix_*.png` were regenerated to show the staged prompt.

## Related defect found and fixed
Historical entry ("Enter hole by hole — strokes, putts & fairway") never saved putts or fairway:
`ImportRound.doImport` did not pass the editor's stats to `buildImportedRound`. They are now saved, which the
`H:` assertions confirm.

## Tests
New:
- `worker/ws_sv_integrity_test.mjs` (43): everyday validity, null vs 0, legacy messages, the casual and verified-outing
  permission split (including an unverified self-claim), league filing refusal then filing after the fix, imported
  record 422 / 0 putts / live-mirror, and creation-payload injection.
- `worker/ws_sv_stats_test.mjs` (26): the rule, plus exclusion from GIR, putting, one- and three-putts, scrambling,
  fairways, Cup tally and History, and the fact that a fixed hole counts again.
- `ux/score_validity_app_test.mjs` (42, running app): everyday (staged / refusal / legacy flag + card stats / scorer
  lock / 1280), league filing, tournament (staged + refusal), historical entry (staged + grid flag + save block),
  and fix-prompt contrast in Signature and Daylight.

Extended:
- `worker/t0_tournament_test.mjs`: tournament card refusal; a correction below putts is refused; strokes and putts
  corrected together and audited; bad putts rejected.
- `worker/a1_score_ops_test.mjs` §7: a Cup commissioner correction below putts is refused, then putts and strokes are
  corrected in order.
- `ux/score_ops_integrity_test.mjs` §4 / §4b: Cup staged fix and refusal-to-fix.

### Results (this worktree, final code)
- Full suite `bash run_all_tests.sh`: **3836 passed, 0 failed, 103 suites green** (baseline 3755/101; +2 WS-SV suites, +extended a1/t0 assertions, plus other content).
- New: ws_sv_integrity 43/0, ws_sv_stats 26/0, score_validity_app (UX) 42/0. Extended: a1_score_ops 44/0, t0_tournament 126/0.
- Gates: score_ops_integrity 70/0, live_scorecard_app 107/0, hist_entry_app 77/0, stats_fairway 41/0, cup_hub 101/0,
  tournament 185/0, p4_leagues 177/0.
- hole_parity: **2077 passed, 3 failed** (`WS-A2 fill <format> 844x390`: map + attribution / attribution visible /
  page error `Invalid LngLat (NaN, …)`). This is a pre-existing load flake, not WS-SV: the untouched baseline
  `effa842`, run the same way at the same time, fails the identical three checks (for the tournament format instead
  of outing). The format that fails changes from run to run, and so does a cup-singles totals-row hit-target miss
  seen in one run. WS-SV does not touch HoleMapGL or the map. The machine was at a load average of about 12 on 4
  cores, with several other agents' hole_parity runs going at once.

## Screenshots (this folder; 390x844 Signature + Daylight, 1280 where noted)
`everyday_staged_fix_*` (+ `_1280`), `everyday_refused_fix_*`, `everyday_card_flag_*`, `everyday_unresolved_editor_*`,
`everyday_scorer_locked_*`, `league_filing_refused_*`, `tournament_staged_fix_*`, `historical_staged_fix_*`,
`historical_draft_flag_*`. Cup: `docs/review/scoreops/putts_exceed_fix_*`, `docs/review/scoreops/ws_sv_cup_refused_fix_*`.

## Limitations
- **Casual-round identity is declared.** On a casual (non-outing) round anyone holding the code may score, and the
  "golfer" role follows the declared player identity. Stat ownership is therefore only as strong as that trust model.
  On managed outings and tournaments the golfer must hold their verified credential.
- **Old records have no provenance.** Stats recorded before this change carry no provenance, so only the golfer or
  an admin may change them. A group scorer who recorded them under the old build can no longer edit them.
- **The hole-view dock is not capped.** The dock's putts +/− is not capped at strokes. A refused putts tap from the
  dock surfaces as a review-bar refusal, because the dock never opens the editor (OWNER-4). It is fixed from the
  Scorecard cell.
- **Stuck legacy imports.** A legacy imported record that is already invalid and was never synced is refused by
  the account store (422) on first upload. It stays on the device, is flagged in History review and is excluded
  from stats. It syncs once fixed, but there is no in-app editor for a saved imported round other than re-import /
  attach.
- **Tournament correction form.** The committee "correct" UI does not yet expose the new optional `putts` field.
  The API supports it, and the refusal carries both values.
- **Cup op ledger.** Cup edits are limited to validation and permission checks, because the op ledger and recovery
  belong to another workstream. The Cup's "unresolved" flag uses the same rule, but there is no Cup-side legacy seed
  test, because CupEvent has no test seam and none was added.
