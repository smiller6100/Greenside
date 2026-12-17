# CUPSTATS2: Cup History / Stats integrity verification and fixes

**Status:** committed in worktree SHA_PLACEHOLDER; not merged/deployed.
**Base:** `origin/claude/cool-gates-flb7v7` @ `aff8c17`. Builds on WS-CUPSTATS (`docs/review/cupstats/NOTES.md`).
**Still behind `CUP_HISTORY`** (off by default; route answers `404 disabled` and the client clears its Cup records).
**Accepted direction unchanged:**
- singles and four-ball give individual stats;
- foursomes and scramble give History only;
- only holes actually played and recorded, with no invented scores;
- no duplicate attribution;
- no handicap contribution.

**CupEvent.ts and Cup.tsx: not edited** (CUP3 owns the op path).

## What each check found, and what changed

| Check | Before | Now |
|---|---|---|
| **Abbreviated match** (5&4) | `course` = every hole with **any** ball entered, so bye holes entered after the close-out (15-18) were counted, with their scores and stats | `cupRecords.decidingHoleIndex` replays the board's own engine hole by hole and cuts the record at the deciding hole. A 5&4 lists 14 holes even if 15-18 were entered. The match-complete sheet uses the same cut. |
| **Which holes are match holes** | A hole with one ball only (e.g. one side not entered) counted | A hole is in the record only if the match **decided** it: both sides had a ball (`holeResults != null`), exactly as on the board. |
| **Conceded holes / pickups** | The picked-up hole was silently absent from the golfer's scores | Decision: see "Conceded holes" below. |
| **Changed assignments / never played** | A golfer on a four-ball pairing whose partner played every hole got a record with **empty scores** (a record for someone who didn't play) | An own-ball record requires at least one own recorded score on a decided hole. Attribution is per ball slot, so a partner's or opponent's ball is never attributed. A golfer who leaves after 3 holes gets those 3 holes, and the rest are "no score of yours". |
| **Deleted matches** | Already replaced per export, but a seat whose credential stopped working kept its copies forever | A successful export **replaces** what its route owns for that Cup. A definitive refusal **withdraws** them: `403 not-a-player`, `404 not-on-roster` or `404 not-found`. A network or server error keeps them. |
| **Finalized corrections** | The export stamped `Date.now()` as `rev`, so every refresh rewrote every record | `rev` is **content-derived**: `mt.rev × 1e6 + FNV(record)`. `mt.rev` is the match's monotonic server write counter, bumped by every score/stat write, including audited corrections. A correction exports the **same id with a strictly higher revision**, on every device that refreshes. An unchanged match re-exports byte-identical records, so `refreshCupRecords` returns false and writes nothing. A legacy clock-revision copy (~1.7e12) is replaced by the export, not kept beside it. |
| **Seat rotation / recovery link** | A device that a recovery link moved to another seat kept the old seat's guest records as "mine" alongside the new seat's | A device holds one seat credential per Cup, so a seat export owns **all guest records of that Cup** on the device. A rotated-away old phone gets `403`, and its copies are withdrawn. The new phone gets the same record ids (the seat id is unchanged). |
| **Account linking** | Seat + account exports for an account seat dedupe by id (kept) | Covered by tests: guest seat + signed-in account on one device give 2 guest + 2 account records, with no duplicates. |
| **Signed-in vs guest** | A signed-out refresh re-stored the account seat's records (hidden, but kept on the device) | A signed-out device never stores account-seat records. Another account on the same phone sees none. Signing back in restores them, one copy each. |
| **Top points** | A pairs win credited the full point to **both** partners, so the list summed to more than the board | Points are credited **per match**: a side's points are shared between its golfers (a four-ball win is ½ each). The list now adds up to the banked board total. The label reads "Top points · partners share a pairs match's point". W–L–H still counts matches played. |
| **Review scorecard note** | A finished four-ball with no-score holes said "the round is still in progress" | `Scorecard` gets an optional `partialNote` (default text unchanged), passed through `RoundSnapshot`. A final Cup record reads: "Totals cover only the holes you scored — no score on holes picked up or conceded. The match is final." |

### Conceded holes (decision)
- **No concession marker.** The Cup stores a hole as a stroke count or nothing. A golfer who picks up, or whose putt or hole is conceded, leaves their ball empty. There's no separate concession marker, and adding one would mean changing the scoring engine and op path, which CUP3 owns.
- **Four-ball.** A hole the match decided without the golfer's own ball is listed in `cup.noScore`.
  - History shows "Holes 3, 7: picked up or conceded — no score of yours, not counted in Stats".
  - It contributes **no** score, putt, fairway or GIR. A putt recorded on that hole is dropped.
  - Nothing is invented. Stats `hp` counts only the golfer's own scored holes.
- **Singles.** A hole is only a match hole when both balls are entered. A conceded singles hole that golfers record with a nominal score can't be told apart from a played one. This is a limitation, listed below.

## Files
- `src/lib/cupRecords.ts`:
  - `decidingHoleIndex`;
  - `contentRev`;
  - decided-holes-only;
  - `noScore`;
  - the no-own-ball skip;
  - `cupRecordsFor(state, rosterId)` (the clock `rev` parameter removed).
- `worker/cupExport.ts`: no clock revision.
- `src/lib/cupHistory.ts`:
  - route ownership (`ownedBy`);
  - withdrawal on definitive refusals;
  - the seat export owns the Cup's guest records;
  - no account records kept while signed out.
- `src/components/cup/CupFinal.tsx`:
  - per-match Top points;
  - the match-complete sheet cut at the deciding hole (scores and stats on no-score holes dropped).
- `src/components/cup/CupRecordDetail.tsx`: the no-score line and the final-record scorecard note.
- `src/components/Scorecard.tsx`, `RoundSnapshot.tsx`: an optional `partialNote` prop (additive; other callers are unchanged).
- `src/styles.css`: one `/* CUPSTATS2 */` block.
- Tests:
  - `worker/ws_cupstats2_test.mjs` (new; registered in `run_all_tests.sh`);
  - `worker/_cupstats_entry.ts` (exports the client refresh, `playerRecords`, `matchResultFor`);
  - `ux/cupstats2_app_test.mjs` (new running-app gate);
  - `worker/ws_cupstats_test.mjs` (corrected assertions, below).

### Corrected assertions (`ws_cupstats_test`)
- **"a later export carries a higher server revision".** It required every fetch to raise the revision. That is the reported defect: unchanged records were rewritten on every refresh.
  - Replaced by: "an unchanged match re-exports the identical record".
- **"dedupe … the newest export wins".** It compared every record against the first record's clock revision.
  - Now: each deduped record matches its counterpart's id and revision.
- **Added:** the correction keeps the same id and has a strictly higher revision.

## Test evidence

| Suite | Result |
|---|---|
| `worker/ws_cupstats2_test.mjs` (new): real worker plus the real client refresh on simulated devices (phone, tablet, new phone, signed-in/out) | **51 / 0** |
| `worker/ws_cupstats_test.mjs` | **60 / 0** (was 59; 2 assertions corrected, 1 added) |
| `ux/cupstats2_app_test.mjs` (new): running app, Ann's phone; `SHOTS=1` writes this folder | **59 / 0** |
| Gates: `cupstats_app` 137/0 · `stats_fairway` 41/0 · `hist_entry_app` 77/0 · `cup_hub` 101/0 · `cup_commish` 155/0 | all green |
| `bash run_all_tests.sh` | **4505 passed / 0 failed**, 117 suites (baseline 4453 / 116; +51 new suite, +1 in ws_cupstats) |

**Failure injection.** Each fix was reverted on its own and `ws_cupstats2_test` was re-run. Every reversion was caught.

| Fix reverted | Assertions failing |
|---|---|
| No deciding-hole cut | 4 |
| Record for a golfer who never played | 1 |
| Clock revision | 3 |
| No withdrawal on a definitive refusal | 2 |
| Seat export replaces only its own `me` | 3 |
| Top points per golfer | 3 |
| None (restored) | 0 |

**Screenshots** (`docs/review/cupstats2/`):
- `history_list_{390_signature,390_daylight,1280_signature}`: two cards after the deletion; "Won 5&4 · 14 holes".
- `history_fourball_noscore_{390_signature,390_daylight,1280_signature}`: the no-score line and the final-record note.
- `cup_final_toppoints_{390_signature,1280_daylight}`: Ann 1½, Ida ½, with the sharing note.
- Contrast ≥ 4.5:1 was asserted on the new text. No horizontal overflow and no page errors.

## Limitations
- **No concession marker in the Cup data model.**
  - Four-ball pickups and concessions are indistinguishable, and both are shown as "picked up or conceded".
  - A conceded singles hole recorded with a nominal score counts as played.
  - Adding a marker needs a scoring-engine and op-path change, which belongs to CUP3.
- **No substitution in the Cup.** A scored pairing can't be edited (`matchRemove` refuses scored matches). A "swap" is therefore modelled as the departed golfer's ball simply stopping. Their later holes show as "no score of yours" rather than "substituted".
- **Revision ordering for metadata-only changes.** Only score/stat changes are guaranteed a strictly higher revision; this includes corrections, through `mt.rev`. Metadata-only changes (finalize/reopen, renames) get a *different* revision, not necessarily a higher one. This is harmless because each export replaces what its route owns. If old matches have no `mt.rev`, the revision is the hash alone until their first new write.
- **Withdrawal on a rotated credential.**
  - **Guest seat:** a device whose guest seat credential was rotated away loses that Cup's records on its next refresh (by design: the seat moved).
  - **Account seat:** the records stay while the account is signed in.
- **Earlier limitations still apply** (see `../cupstats/NOTES.md`):
  - refresh happens on screen open, not by push;
  - Home "My rounds" doesn't list Cup matches;
  - hiding a record is per device.
