# Integrity 4 — P0-TOUR: tournament distributed-state integrity

Workstream P0-TOUR. Base: `claude/cool-gates-flb7v7` @ effa842. Builds on `docs/review/integrity3/NOTES.md`
(the gate revocation protocol) and `docs/review/tournament2/NOTES.md` (T3/T4). Tournaments stay test-environment
gated; no new Durable Object classes, no migrations: everything is plain keys in the existing GolfRound storage.

Status: committed in worktree 286c6f4; not merged/deployed. (This status line is recorded in a follow-up docs-only commit.)

## 1. Findings and fixes

### 1.1 The projection and the round state were persisted separately (worker/tournament.ts)
`applyChildProjectionLocked` wrote `tourChild` (the projection the gate reads) and then, in a second write through
`mutateState`, the round `state` it mirrors (players, groups, handicaps, round status). An interruption between the
two left the projection at version N and the state at N-1. A same-version redelivery then took the "already have
N, renew the lease" branch and **acknowledged without ever healing the state**. `mutateState` can also return
`persisted:false` (its TEST_MODE seam), which the old code ignored.

Fix:
- **One atomic put.** The projection and the mirrored state are written in one `storage.put({ tourChild, state })`
  inside `blockConcurrencyWhile` (same serialization as `mutateState`). There is no point where one is durable
  without the other. The reply (ack) is sent only after the put resolves; an exception propagates as a failure.
- **Applied-version marker.** `state.tourProjSeq` records which projection version the state mirrors, and
  `tourChild` now stores its full payload (`p`). So a child whose state lags (a record written by the old two-step
  apply) is detectable and healable:
  - a same-version redelivery whose state lags **re-applies** the payload before echoing (`healed: true`);
  - an older delivery, or any verification, rebuilds a lagging state from the stored payload;
  - the scoring gate treats a lagging state like a stale lease: it verifies (which heals) before any score is
    written on top of it.
- Pre-fix records (no marker, no payload) are healed by their next same-version delivery.

### 1.2 Scoring loaded state before the gate refresh (worker/GolfRound.ts, minimal labelled edits)
In `applyOp` and `writeLegacyCellLocked` the state was read, then `tourGateLocked` ran. A stale lease makes the
gate refresh from the parent, which can apply a newer projection to `state` (players, groups, round status). The
score write then persisted the **pre-refresh snapshot**, silently reverting the projection's state change while
`tourChild` said it was applied. Authorization (group membership via `canEditWho`) had also been checked against
the old state.

Fix: the gate runs first; the state is re-read after it; for tournament rounds the player's presence and
`canEditWho` (with a live `identLive` re-check) are re-validated on the reloaded state. Entry status, check-in,
eligibility, round status and holes come from the (refreshed) projection in the gate itself. The legacy message
paths (`score` / `clear` / `stat`) pass the same re-authorization (`tourAuthz`) into `writeLegacyCell`.
Edits in GolfRound are four small blocks labelled P0-TOUR; nothing in the delta-broadcast or stroke/putts
validation areas was touched.

### 1.3 A late verification answer could grant (worker/tourGate.ts, worker/tournament.ts)
The refreshed lease was dated from the request time, but the gate used whatever came back regardless of when it
arrived. Now:
- the parent's `/tour/gate` answer carries its own `issuedAt`; the lease starts at `min(request issued,
  parent issued)` — never at arrival;
- after a refresh, if that lease has already run out, a **permissive** verdict does not grant
  (`gate-unverified`, transient: the phone keeps the score queued and retries) and a **restrictive** one refuses
  only transiently (it may itself be out of date). Restrictive-wins is unchanged.

### 1.4 Interrupted completion could leave a child closed until the organizer's next action
An orphaned close intent (completion interrupted after the close was staged/delivered, before the record committed)
was only rolled back by the next organizer action. Now `reconcileOrphans` runs in the retry alarm as well as at the
start of every organizer action: the record's own projection is staged over the orphan (an audited
`round-close-rolled-back` by `system`) and delivered. The alarm is already armed by the close intent's own commit,
so the child is back in line with the record within one retry period (2 s in production) with no human action.

### 1.5 Commissioner corrections were not recoverable
A finalized-score correction wrote the card (child or round 1), then the record + audit. An interruption between
them left a corrected card with no version and no audit; a retry then recorded the *already corrected* value as
"from"; a retry after a lost response published a second version.

Fix (idempotent correction id, `worker/tournament.ts` "P0-TOUR: recoverable commissioner corrections"):
1. The organizer's device sends a `correctionId` and reuses it on every retry of the same change
   (`TourManage.tsx`, keyed by golfer/round/hole/strokes, and reusing the id of a matching unfinished correction the
   server lists, so closing the sheet or reloading doesn't create a second one).
2. **Intent:** `tourCorr:<id>` (who, what, reason) is stored before any card is touched.
3. **Card:** the cell and a marker `tourCorrCard:<id>` holding the value it replaced are written in **one put**
   (`writeLegacyCellLocked` gained an `extra` keys argument). A repeat finds the marker and returns the original
   before-value without writing again.
4. **Record:** the new official version, the audit row (same synchronous block = one SQLite transaction, as before)
   and `corrIds[id]` are committed by one `save()`. A repeat after this is a **replay** (same version, no new audit).
5. An unfinished intent is listed in the staff view (`pendingCorrections`) and shown on Manage as
   "Correction not finished — … It is published once, when finished." with **Finish now** (= sync, which rolls
   every pending correction forward exactly once). Reusing a pending id for a different change is refused (409
   `correction-id-reused`).

### Restrictive-wins and pending visibility
Unchanged and re-asserted: older projections are ignored, a closed round reopens only with an explicit audited
`reopen`, every restrictive change remains "pending" on Manage until an exact-version ack is recorded.

## 2. Failure-injection evidence

New suite `worker/p0_tour_integrity_test.mjs` (registered in `run_all_tests.sh`): **76 passed, 0 failed.**
TEST_MODE-only seams, consumed on use: `__tourCrashAt` (named crash points: `project-afterIntent`,
`project-afterDeliver`, `fanout-afterDeliver`, `fanout-beforeMirror`, `corr-afterIntent`, `corr-afterCard`), child
`__tourCrashApply` (`beforePut`, `legacyPartial` = the old two-write interruption), child `__tourGateDelay` (ms).
The existing `__tourCrash` (before/after the record commit), `__tourCrashSettle`, `__tourLoseAck` and
`__failChild` seams are reused.

| Area | Interruption / fault | Expected and observed |
|---|---|---|
| A1 projection apply | crash before the single put | nothing written (projection, marker, players unchanged); parent NOT acked, pending with error; redelivery applies both |
| A2 projection apply | old two-step interruption (projection durable, state not) | reported pending; same-version redelivery re-applies (`healed`) before echoing; a further duplicate is not re-applied |
| A3 projection apply via verification | interruption during a lease refresh | refused transiently (never granted); next verification heals the state, the score lands on the healed state |
| A4 lost ack | child applied, reply lost | pending until a verified echo; retry acked without re-applying |
| B1 stale state | refresh applies a handicap change inside the score's critical section | score stored AND the refreshed state survives (marker + handicap) |
| B2 owners/groups | partner moved to another group, push failing, lease stale | partner's score for the moved golfer refused `forbidden` on the reloaded state; nothing stored |
| B3 concurrency | 12 concurrent scores while a refresh applies a newer projection | all applied and all stored; stored state is the refreshed one |
| C1 late verification | answer delayed beyond the lease | permissive answer does not grant (transient, not stored); lease dated from the request; a timely answer grants |
| C2 late restrictive | DQ pending, late answer | refuses (transient); timely answer refuses for good |
| F1 lifecycle | crash after fan-out delivered, before ack persisted | record + audit durable, shown pending; child enforces; alarm confirms |
| F2 lifecycle | crash after ack persisted, before round-1 mirror | record + ack committed; scoring resumes; stale mirror rewritten by Retry now |
| F3 lifecycle | crash before / after the record commit | before: nothing happened; after: durable and pending, alarm completes |
| E1-E3 completion | crash after close intent / after child closed / after close acked, before record | the alarm alone rolls the orphaned close back (audited), child live, consistent, confirmed |
| E4 completion | none | completes normally; exactly one round-complete audit |
| D1 correction | crash after intent | nothing changed, shown pending; same-id retry completes once with the true before-value |
| D2 correction | crash after card + marker | card changed, no version/audit, pending; retry: one version, "from" = original value |
| D3 correction | crash after the record commit (lost response) | committed; retry is a replay (same version, no second audit) |
| D4/D5 idempotency | duplicate submit; id reuse | one correction; committed id = replay; pending id with different content = 409 |
| D6 Retry now | pending correction | finished exactly once; second Retry now changes nothing |
| D7 round 1 (parent-hosted) | crash after card | marker written in the same put; retry keeps the original value |
| D8/D9 | — | audit and official log agree version for version; 6 committed ids; official strokes equal the corrected card |

Regression proof: with this branch's tournament.ts / tourGate.ts but the **old GolfRound.ts**, the suite fails 8
checks (A3, B1, B2 x2, B3, D2, D7 x2) — the stale-snapshot write, the missing re-authorization and the non-atomic
correction marker are exactly what those checks catch.

Existing suites: `worker/integrity3_tour_gate_test.mjs` 83/0 unchanged (no assertion edited).

## 3. Running-app evidence
`ux/p0_tour_shots.mjs` (22 passed, 0 failed): a correction interrupted after the card write is shown on Manage as
"Correction not finished" with Finish now; finishing it publishes exactly one new version (v2) and the history keeps
the original before-value. Contrast >= 4.5:1 for every step-card text in Signature, Daylight and Battery; no
sideways scroll; no page errors.
- `correction_pending_390_signature.png`, `correction_pending_390_daylight.png`, `correction_pending_1280_signature.png`
- `correction_finished_390_signature.png`

## 4. Test runs
All on this worktree after `npx vite build` and the worker bundle (machine shared with other agents, load 6-12 on 4 cores):
- `bash run_all_tests.sh`: **3831 passed, 0 failed, 102 suites green** (baseline 3755 / 101; +76 P0-TOUR, registered).
- `worker/p0_tour_integrity_test.mjs`: 76/0. `worker/integrity3_tour_gate_test.mjs`: 83/0.
- `node ux/tournament_test.mjs`: 185 passed, 0 failed (re-run after the final UI change).
- `node ux/integrity3_gate_shots.mjs`: 17 passed, 0 failed.
- `node ux/tournament_t3_shots.mjs`: 43 passed, 0 failed.
- `node ux/hole_parity_test.mjs`: 2099 passed, 0 failed. Two earlier runs failed on unrelated map/league header
  checks: the first because I rebuilt `dist/` while it was running, the second while two other Playwright gates
  were running beside it under heavy load (a `glmap-framing` overlay intercepting a click). The pristine base
  (effa842) gave 2099/0 under the same load, and so did this branch when run on its own.
- `node ux/p0_tour_shots.mjs`: 22 passed, 0 failed.
Regenerated screenshots of other folders were reverted (not intended changes).

## 5. Limitations
- Crash injection throws at a named point inside the live object; it reproduces what is and isn't durable at that
  point, but not the loss of in-memory caches a real isolate restart also causes (those caches are re-read from
  storage, so this is believed not to matter, but it isn't exercised).
- A verification that heals a lagging state but whose answer is late still refuses transiently; the device retries.
- An unfinished correction is rolled forward (Finish now / same-id retry), never discarded; to undo it the committee
  publishes a further correction. The alarm does not finish corrections on its own (it needs the organizer).
- The device keeps a correction's id for the page session and also reuses the id of a matching unfinished
  correction the server lists, so a retry after closing the sheet or reloading reuses it. A change with different
  strokes is a different correction by design.
- Field contests (CTP / long drive) in a tournament child still use the lock-free pre-check only (out of slice; the
  tournament UI does not offer them).
- No real-device test; UI checked in Playwright at 390x844 and 1280x900.
