# A1 — Shared ScoreEditor + Cup score-operation integrity

Status: **merged into dev at `b646a90`** (WS-A1 merge; it reached the dev first-parent line through `2d4d3bf`)**; not deployed.** Workstream commit `a4cb428`; production remains `0c42f26`. No push, no deploy, no new DO class,
no migration (Cup op ledger lives in the existing CupEvent DO's key/value storage).

## What changed

### Shared outbox (reused, not duplicated) — `src/lib/outbox.ts`
- The existing IndexedDB outbox now also carries Ryder Cup ops: code `cup:<code>`, `group` = match id,
  `player` = golfer id or team-ball side, plus an opaque `extra` (expectedCourseId, finalized-correction reason).
- Cell keys gain an `@<group>` suffix only when a group is given for score/stat (Cup); round keys are unchanged.
- `pendingRoundCodes()` skips `cup:` codes (the GolfRound background reconciler never touches Cup ops).

### Cup client — `src/lib/cupOps.ts` (new hook) + `src/screens/Cup.tsx`
- Every Cup score/clear/stat change: persist to the outbox first, echo optimistically, send with
  `opId` (= ack reqId), device `scorer`, `seq`. Ack ok/dup → dropped; refusal → kept as REJECTED (never replayed);
  no ack → stays PENDING and is replayed in order on every reconnect once the device holds its seat credential
  (or commissioner token), on identity change and after a reload.
- Replay is scoped to `<account|guest>:<seat>`: an account switch never replays another golfer's ops; they replay
  when the original identity returns.
- MatchView reads values through the queue (`scoreAt`, `statCellAt`), so rapid taps accumulate from the last
  intended value; the ack-less `optimistic/pend/lastAck` state and the "won't save until you reconnect" copy are
  gone. Offline copy now says changes are kept on this device and sent on reconnect (or, when IndexedDB is
  unavailable, that they are only in memory).
- Banners: hub one-liner for refused changes; match view lists every refused change with Try again / Discard,
  plus "N changes saved on this device · sent when you reconnect" / "Saving N…". Scorecard cells carry
  pending / needs-attention badges for strokes AND stats.
- Audit trail shows statistic corrections ("hole 8 putts: 2 → 1 — reason").

### Cup server — `worker/CupEvent.ts`
- `score` and `stat` share one handler with an applied-op ledger (`cupOps`, bounded 2,500): a replayed opId is
  acknowledged `dup` and never applied twice; an opId reused for another cell/author → `opid-mismatch`.
  Rejections are not recorded (a replay is re-evaluated, never silently accepted).
- **Stat permission is separate from score permission.** Personal mode (default): only the golfer or the
  commissioner. Group mode (commissioner opt-in): a participant may fill an UNRECORDED stat for a playing partner,
  but may not change or clear a value the golfer/commissioner recorded (`stat-owner`); provenance in `mt.statBy`.
- Putts may not exceed recorded strokes (`putts-exceed`); lowering strokes below recorded putts is accepted and
  both values are kept (the editor prompts the fix).
- Finalized Cup: commissioner corrections to scores **and stats** require a reason and are audited (stat entries
  carry `key: "putts" | "fir"`). Team-ball formats: no individual stats (`format-na`), side slots only.

### Round server — `worker/GolfRound.ts`
- Stat op with putts above the hole's recorded strokes → terminal `putts-exceed` (unknown strokes: no constraint).

### Round client — `src/lib/useRound.ts`, `src/screens/Round.tsx`
- `retryRejected` (re-enqueue as a NEW op, drop the refused record only after the new one is durable).
- On a terminal refusal the display reverts to the authoritative value (the attempt stays listed).
- Card badge covers stats as well as strokes; review bar gets "Try again"; clearer refusal reasons.

### Shared ScoreEditor — `src/components/ScoreEditor.tsx` (+ styles)
- Per-field op chips: Saved · Saving… · On this device · Not stored offline · Not saved.
- `issues`: every unresolved refusal/conflict for the cell with Try again / Discard / Keep mine / Use theirs.
  While any is open (or putts > strokes): Save & next disabled, Done becomes "Close — not everything is saved".
  Durably queued offline changes do not block advancing.
- Putts capped at strokes; lowering strokes below putts shows "Set putts to N / Clear putts" (both values kept).
- Fairway: Left · Hit · Right · **Missed** (side unknown) — same wire format (`fir:false` without `fwMiss`).
- Conflict-bar "Discard"/"Use theirs" button contrast fixed (was dark card colour on the light bar in Signature).

## Tests
- New worker suite `worker/a1_score_ops_test.mjs` (registered in `run_all_tests.sh`): 41 assertions against
  the real CupEvent + GolfRound DOs — idempotent replay, no reordering, opId binding, rapid-change coalescing,
  score≠stat permission (personal + group), putts ≤ strokes, null vs 0, missed/side-unknown, team-ball
  eligibility, finalize (queued player ops refused; commissioner score + stat corrections need a reason and are
  audited), round putts-exceed.
- New running-app gate `ux/score_ops_integrity_test.mjs` (Playwright + real worker via a failure-injecting proxy:
  dropped acks, WebSocket termination, refused upgrades, `context.setOffline`): 60 assertions — after submit
  before ack, real page reload while pending, reconnect + duplicate ack, disconnect before submit, switching holes
  / closing the editor while pending, rejected score + rejected statistic (finalize while offline + stats turned
  off) with Try again after reopen, putts > strokes fix, score-only edit keeps putts, account transition, round
  offline entry and a real round refusal; small-text contrast of the new states in Signature and Daylight.
- Results at the committed SHA: full suite 3105 passed / 0 failed, 87 suites (baseline 3064 / 86 + the new 41-assertion suite); hole_parity 820 / 0 (run on a spare port because another workstream held 8931); cup_hub 101 / 0;
  live_scorecard_app 107 / 0; score_ops_integrity 60 / 0.

## Screenshots (390×844, Signature + Daylight)
`cup_editor_offline_pending_*`, `cup_card_offline_pending_*`, `cup_editor_rejected_*`, `cup_card_rejected_*`,
`putts_exceed_fix_*`, `round_editor_offline_pending_*`, `round_editor_rejected_*`.

## Known limitations
- No background flush for Cup ops after the golfer leaves the Cup screen: queued Cup ops replay the next time
  that Cup is opened (the round `PendingReconciler` is GolfRound-only). The banner/badges keep them visible.
- Cup conflicts are last-write-wins across devices (no per-cell revision gate like GolfRound): two scorers editing
  the same cell offline → whichever replays last wins. Same-device ordering is guaranteed (FIFO replay +
  idempotent ledger).
- The commissioner's "Correct a result" form in Cup setup still sends directly over the socket (online-only, shows
  "not accepted" honestly) rather than through the outbox.
- Round stats keep the existing round permission model (any authorized scorer of a casual round); the
  score≠stat split is enforced for the Ryder Cup.
- A finalized Cup turns the player's editor read-only; their refused change is listed there and in the banner
  (Try again is meaningful only after the commissioner reopens; Discard always works).
- The ledger is bounded (2,500 ops/Cup); a replay older than that is re-evaluated as a fresh write.
