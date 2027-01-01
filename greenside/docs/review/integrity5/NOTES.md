# Integrity 5 — TOUR4: tournament integrity under eviction, unavailable objects, late acks and interleaved corrections

Workstream TOUR4. Base: `claude/cool-gates-flb7v7` @ aff8c17. Builds on `docs/review/integrity4/NOTES.md` (P0-TOUR:
atomic projection apply, applied-version marker, gate re-authorization, recoverable corrections, all accepted) and
`docs/review/integrity3/NOTES.md` (the gate revocation protocol). Tournaments stay test-environment gated. No new
Durable Object classes, no migrations, no storage keys renamed: new keys are plain additive ones in the existing
GolfRound storage. GolfRound.ts is **not** edited.

Status: committed in worktree 2b9db40; not merged/deployed. (This status line is recorded in a follow-up docs-only commit.)

## 1. Defects found and fixed (all labelled TOUR4)

### 1.1 Another official version could be published on top of an unfinished correction (worker/tournament.ts)
An unfinished correction whose card was already written (interrupted between the card write and the record) left the
card holding the corrected value with no version and no audit row. Any other official change made meanwhile — a DQ
or withdrawal (status), a penalty, a playoff, or a second correction — re-read every card in `officialize` and
published a version that **already contained the unaudited change**. Finishing the first correction later then
published yet another version and the audit trail no longer said which version introduced which change (a partially
finalized result). Shown by the suite: with this fix disabled, K1's DQ publishes v2 on top of the half-done
correction (5 checks fail).

Fix: **one unfinished correction at a time.**
- `correct` with a different id while one is unfinished → `409 correction-pending` (with that correction's id), before
  any intent or card is written.
- Defence in depth: `TourEngine.officialize` refuses (`CorrectionPending` → 409, nothing saved) while any unfinished
  correction exists that this action is not itself finishing (`eng.finishing`: the same id for `correct`, all of them
  for Finish now). Every path that publishes a version goes through `officialize`, so status/penalty/playoff
  corrections, and anything added later, are covered.
- Manage shows the existing "Correction not finished" row; the error text says "Finish or discard it first".

### 1.2 Cross-object calls had no time bound while holding a write lock (worker/tournament.ts)
`childCall` (fan-out, card reads, corrections, play) and the child's lease verification (`refreshChildFromParent`)
awaited the other object with no limit. A hung child held the parent's write lock (every organizer action and the
retry alarm queued behind it); a hung parent held the child's write lock (every score in that round queued behind it).

Fix: both are bounded by `TOUR_CALL_MS` (8 s in production; TEST_MODE may only shorten it). A timeout counts as
unreachable — exactly the path a network failure already took (delivery pending + retried; verification → transient
refusal, the score stays queued on the phone; correction → 503 with the intent pending). A request that still lands
later is harmless because every receiver is idempotent and monotonic (shown by R5, R6, K4, K6). No protection is
relaxed: a timed-out verification never grants. With this fix disabled, 14 checks fail (R5, R6, R8, E1–E4, K4, K6, K10).

### 1.3 Unfinished corrections needed the organizer to come back (worker/tournament.ts)
The retry alarm healed undelivered projections and orphaned closes, but not corrections. Now the alarm (armed when the
correction intent is stored) also finishes a correction **when its card was already written** (marker present, read
through a new child segment `corrmark`): the card and the official result disagree, the organizer's request (who,
what, reason) is fully recorded, so publishing it exactly once is the only consistent outcome. The audit row keeps the
requesting organizer as actor and adds `completedBy: "system"`; the history shows "finished automatically after an
interruption". A round that cannot be read is retried with backoff (bounded by the same 120 tries as deliveries,
`alarmTries` on the intent). With this disabled, 31 checks fail.

### 1.4 New: Discard an unfinished correction (worker/tournament.ts, TourManage.tsx)
`discardCorrection {correctionId}` drops an unfinished correction **only if its card was never written**, under the
write lock of the object that holds the card (parent for round 1, child via new segment `corrdiscard`):
- card already written → `409 correction-written` (finish it; undo with a further correction);
- otherwise a **tombstone** marker is written in the card's object, so a card request for that id that is still in
  flight (timed out, delayed) can never write the card afterwards (`correction-discarded`);
- the id is recorded as discarded (`corrIds[id].discarded`: resubmitting it → 409, a repeated Discard is a replay);
- audited once as `correction-discarded` (who asked, what, the original reason). No version is published.
Manage's "Correction not finished" row now has **Finish now** and **Discard**. With the tombstone disabled, the late
write lands after the Discard (K2, K6 fail).

## 2. Alarm-only recovery (no organizer opens the event)

| Pending item | Healed by the alarm alone? |
|---|---|
| Undelivered / unacknowledged projection (lost push, lost ack, hung or throwing child, evicted parent or child) | Yes (Integrity 3), re-verified here on a freshly constructed instance after eviction |
| Orphaned close intent (completion / finalize interrupted after the child closed) | Yes (P0-TOUR), re-verified with the parent evicted at that point |
| Unfinished correction, card written | **Yes (new)**, exactly once, `completedBy: system` |
| Unfinished correction, card never written (intent only) | **No, by design.** Nothing is inconsistent (card and record agree); the organizer saw the action fail and may have abandoned it; publishing a new official result is a committee decision, not a recovery step. It stays visible with Finish now / Discard, and blocks other official changes (1.1) so it cannot be forgotten. |
| Unfinished correction whose round cannot be read | Not until the round is readable: retried with backoff; nothing published meanwhile (K9) |
| Unfinished correction whose card request lands late, after the alarm's last check | Not by the alarm (it has stopped checking); stays pending and visible, and blocks other official changes; Finish now publishes it with the true before-value. Discard tombstones it first if the organizer gets there before the late write (K6). |

## 3. Failure-injection evidence

New suite `worker/tour4_integrity_test.mjs` (registered in `run_all_tests.sh`): **101 passed, 0 failed**, three
consecutive runs. `worker/p0_tour_integrity_test.mjs` is unchanged (76/0) and `worker/integrity3_tour_gate_test.mjs`
unchanged (83/0).

New TEST_MODE-only seams (consumed on use, inert without `TEST_MODE=1`):
- **Real eviction**: `__tourCrashAt = "<point>!evict"` and `/tour/__test {evict:true}` flush storage and call
  `ctx.abort()`: workerd replaces the object; every in-memory field, cache (revision shards, sconf), the write-lock
  promise and any `TourEngine` state are gone; the next request or alarm constructs a fresh instance from storage.
  `/tour/__test` reports an instance id (`inst`) so the suite proves the instance really changed. Child
  `__tourCrashApply = "evictBeforePut"` evicts the child mid-apply.
- `__tourChildFault {seg, mode, ms, n}` on any child segment: `throw` (caller's fetch rejects), `before`, `after`
  (done, answer lost), `hang` (done, answer late), `delay` (request arrives late → an old message after newer ones).
- `__tourGateFault`: the parent throws, or answers late, for lease verification.
- `TOUR_CALL_MS` (shorten only). `/tour/__test {audit:true}` returns every audit row (the view keeps 200).

| Area | Scenario | Asserted |
|---|---|---|
| V1 | parent and child evicted | instances replaced; record and projection+state identical after rebuild; scoring works |
| R1 | DQ, parent evicted after delivery before the ack persisted | DQ durable, pending, one audit row, child enforces, alarm on the fresh instance confirms |
| R2 | WD committed, push failing, parent evicted | after the lease the child verifies with the rebuilt parent and refuses for good; alarm confirms |
| R3 | child evicted mid-apply | nothing half-applied, parent pending; alarm applies once; enforced |
| R4 | scores on a freshly rebuilt child, inside/after the lease | accepted; verified after the lease; state consistent |
| R5 | delivery hangs (applied, answer late) | parent stops at the call bound, pending; alarm acks without re-applying |
| R6 | old DQ request arrives after a newer suspension | newer kept, nothing re-applied, ack stays at the newest, one audit row each |
| R7 | same version delivered twice; older permissive version (even flagged reopen) | echoed twice, applied once; restrictive wins; Retry now twice changes nothing |
| R8 | lease expired, parent throws / hangs; stored DQ with parent unavailable | transient refusals, nothing stored, lock not held hostage; stored DQ refuses transiently, then for good |
| R9 | child throws on fan-out | pending, alarm completes |
| R10 | DQ + self-withdrawal + suspension + scores concurrently | all succeed serialized; exactly one audit row each; 3 versions; child holds all three; racing scores applied-and-stored or refused |
| E1 | completion, child's close answer hangs | 503, record live, no round-complete audit, rollback audited once, child live and confirmed |
| E2 | completion, parent evicted after the child closed | alarm alone (fresh instance) rolls back, audited once |
| E3 | completion | exactly one round-complete audit |
| E4/E5 | finalize with the close answer hanging; then finalize | nothing official, no finalized audit; then v1 with exactly one finalized audit |
| K1 | correction (card written) unfinished; DQ, penalty, second correction on the same golfer/round/hole | all 409 `correction-pending`, nothing recorded; alarm finishes it (v+1, one row, original value, `completedBy: system`); the DQ then publishes v+2 |
| K2 | intent only | alarm does not publish it; Discard: one audit row, no version, card unchanged; id can't be resubmitted; a late card write is refused by the tombstone; repeated Discard is a replay |
| K3 | Discard after the card write | 409 `correction-written`; alarm finishes it once |
| K4 | child hangs after writing the card | 503 `child-timeout`; alarm alone finishes it once; organizer's retry is a replay |
| K5 | child throws (nothing written) | 503; still pending after the alarm; Finish now publishes once |
| K6 | card request slow to arrive; Discard overtakes it | the late write lands and writes nothing |
| K7 | correction + its duplicate + status + penalty concurrently on the same golfer/round/hole | all succeed (one replay); exactly 3 versions and 3 audit rows; id, row and both answers agree on the version |
| K8 | parent evicted after the card write (round 3) / after the intent (round 1) | alarm on the fresh instance finishes the first; the second stays pending until the same-id retry, then once |
| K9 | alarm can't read a round | publishes nothing, retries (`alarmTries`), finishes once when readable |
| K10 | whole run | audit and official log agree version for version, no gaps or duplicates; no correction id audited twice; committed ids == audited ids; 2 discards == 2 rows; nothing pending; board == corrected cards |

### Regression proof (each fix disabled on its own, same suite)
| Disabled | Result |
|---|---|
| 1.1 one unfinished correction at a time | 96/5 (K1: the DQ publishes v2 on top of the unaudited card) |
| 1.2 call time bound | 87/14 (R5, R6, R8, E1–E4, K4, K6, K10) |
| 1.3 alarm finishes written corrections | 70/31 (K1, K3, K4, K8, K9 and the cascade) |
| 1.4 Discard tombstone | 99/2 (K2, K6: the late write lands after the Discard) |

## 4. Running-app evidence
`ux/p0_tour_shots.mjs` gained a TOUR4 block (its P0-TOUR checks are unchanged): while a correction is unfinished
another official change is refused; the row offers Finish now and Discard (contrast >= 4.5:1, no sideways scroll, no
page errors at 390 Daylight, 1280 Signature, 390 Signature); Discard removes the row, the history shows
"Unfinished correction discarded … nothing was changed", and the official version is unchanged.
- `discard_pending_390_signature.png`, `discard_pending_390_daylight.png`, `discard_pending_1280_signature.png`
- `discard_done_390_signature.png`

## 5. Test runs
All on this worktree after `npx vite build` and the worker bundle (machine shared with other agents):
- `bash run_all_tests.sh`: **4554 passed, 0 failed, 117 suites green** (baseline 4453 / 116; +101 TOUR4, registered).
  Inside it: T0 126/0, T2 86/0, T3 formats 52/0, T3 admin 67/0, T3 large field 12/0, Integrity3 tournament gate 83/0,
  T5 formats 45/0, T5 formats + sharing 113/0, P0-TOUR 76/0, TOUR4 101/0.
- `worker/tour4_integrity_test.mjs`: 101/0 on three consecutive standalone runs.
- `node ux/tournament_test.mjs`: 185 passed, 0 failed.
- `node ux/p0_tour_shots.mjs`: 39 passed, 0 failed (22 P0-TOUR checks unchanged + 17 TOUR4).
- `node ux/tournament_t5_test.mjs`: 120 passed, 0 failed.
- `node ux/integrity3_gate_shots.mjs`: 17 passed, 0 failed.
Regenerated screenshots of other folders were reverted (not intended changes).

## 6. Limitations
- Eviction is real (`ctx.abort()` in workerd), but it is triggered at named points; it is not a random kill at every
  instruction. The points chosen are between every pair of durable writes on each path.
- A card request that times out and lands after the alarm's last check is finished on the organizer's Finish now, not
  by the alarm (see §2). It is visible and blocks other official changes meanwhile.
- An intent-only correction is never finished by the system (by design, §2).
- One unfinished correction at a time: an organizer with an unreachable round cannot publish other official changes
  until it is finished or discarded (both need the round reachable; so would the other change, which reads every round).
- The alarm finishing a correction does not push the corrected result to golfers' personal history (the organizer
  route did that on its response); each entrant's history re-syncs when they open the official result, as before.
- `TOUR_CALL_MS` = 8 s is a judgement: long enough for a loaded object, short enough to keep a 20 s lease meaningful.
- No real-device test; UI checked in Playwright at 390x844 and 1280x900.

## 7. Follow-up TOUR4b: P0-TOUR D2 race with the alarm (deterministic test hold)
Under load, `worker/p0_tour_integrity_test.mjs` check "D2 crash after the card write … reported pending" failed in 3 of 9
parallel runs: that suite uses `TOUR_RETRY_MS=250`, and the retry alarm (fix 1.3) correctly finished the written
correction before the test read the interrupted state. The product behaviour is right; the inspection lost the race.
Fix: a TEST_MODE-only flag `__tourHoldCorrAlarm` (parent storage, not consumed, inert in production) makes
`finishCorrectionsByAlarm` skip healing while set. p0_tour_integrity sets it just before D2 and clears it after the D2
retry (two added setup lines; none of the 76 assertions edited). Projection deliveries and orphan rollback are not
held. Evidence: p0_tour_integrity 9 runs (3 rounds x 3 in parallel) all 76/0; tour4_integrity 3 in parallel all 101/0.
