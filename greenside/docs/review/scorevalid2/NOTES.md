# SV2 — Putts/strokes correction workflow, every format and both directions

Status: **committed in worktree (SHA in the commit that adds this file; see the final report); not merged/deployed.**
Base `aff8c17`. No push, no deploy, no new DO class, no migration, no worker change: the server rules from WS-SV
(`docs/review/scorevalid/`) are unchanged and are now verified across the whole correction matrix.

## What was verified, and where it failed

| Requirement | Everyday | Outing | League | Tournament | Cup | Result |
|---|---|---|---|---|---|---|
| Lower strokes below putts | server + app | server | server | server (R1, R2) + app | server + app (finalized) | refused with both values / staged in the editor |
| Raise putts above strokes | server + app (editor, dock) | server | server | server + app form | server + app | refused / capped with an inline reason |
| Correct both in one save | server + app | server | server | server + app form | server + app | putts-then-strokes when lowering, strokes-then-putts when raising |
| Clear putts, keep strokes | server + app | server | server | server + app form | server | strokes kept; putts become unknown (not 0) |
| Offline correction, reconnect | app (replay in order) + server | — | — | earlier WS-SV app test | earlier A1 app test | queue replays FIFO; nothing sent while offline |
| Refusal on replay | app (review bar + editor issue) + server (same op re-evaluated after the fix) | — | — | earlier WS-SV app test | server (finalized) | surfaced, never dropped, never a false dup |
| Group scoring, scorer vs golfer | server (replay refused `stat-owner`) | server (WS-SV) | — | — | dock lock note | the golfer's putts stand |
| Commissioner correction of final results | — | — | server: reopen, correct, re-file | server + **new form field** | server + app | audited, both values |

**Defects found and fixed**
1. **Save & next moved on before the round answered.** An online change that the round then refused (putts arrived
   from another device the page had not seen yet) left the editor on the next hole. The refusal was visible only in
   the review bar. The new behaviour: while a change in this cell is unanswered (connected, awaiting the ack, or
   sent less than 250 ms ago), Save & next shows "Saving…" and waits. It moves on once the change is saved or
   durably queued offline (the chip says so). On a refusal it stays on the hole, with the fix in the editor and
   Save & next disabled. Test: `ux/sv2_correction_app_test.mjs` N, which holds the round's frames back with
   `routeWebSocket`. Screenshots: `save_next_waiting_*` and `save_next_refused_*`.
2. **The hole-view putts control was not capped** (a known WS-SV limitation). The dock now uses the shared rule
   (`src/lib/dockGuard.ts` over `lib/statValidity`). OWNER-4 still holds: the dock never opens the editor.
   - **Putts +** stops at the strokes. A tap at the cap is not sent, and the dock caption reads "Putts can't be
     more than strokes (4). Raise the score first."
   - **Score − and the par tap** below the recorded putts are not sent. The caption reads "4 putts recorded — 3
     strokes would be fewer. Lower the putts first." When this device cannot change the putts, it reads "Correct
     it from the Scorecard" instead.
   - **Cup:** the putts lock (golfer/organizer-recorded) is shown in the dock instead of a server refusal.
   - **No-map steppers** (Round cards and the Cup stepper) follow the same rule, with inline notes.
   - **Each ball now carries its recorded putts** (`HolePlayer.putts`), so the dock knows them even when stats aren't
     tracked on this device.

   Screenshots: `dock_putts_cap_*` and `dock_strokes_block_*`.
3. **Editor putts + at the cap was a dead, disabled button.** It is now `aria-disabled`. A tap explains "Putts can't
   be more than strokes (N). Raise the strokes first." inline. Screenshot: `editor_putts_cap_*`.
4. **The tournament committee correction form had no putts field.** It now has a Putts field: Keep as recorded /
   Not recorded (clear) / 0–10, with values above the strokes disabled. A `strokes-below-putts` refusal shows both
   values ("3 putts is more than 2 strokes on that hole…") and offers "Set putts to N" / "Clear putts". The event
   history line shows "putts 3 → 2". The correction id now includes the putts, so changing the putts after a
   refusal is a new change, not `correction-id-reused`. Screenshots: `tournament_correct_refused_*` and
   `tournament_correct_form_*_1280`.

## Files
- New: `src/lib/dockGuard.ts`, `worker/ws_sv2_corrections_test.mjs` (registered in `run_all_tests.sh`),
  `ux/sv2_correction_app_test.mjs`.
- Changed:
  - `src/components/ScoreEditor.tsx`: deferred Save & next and the cap note.
  - `src/components/HoleMapGL.tsx`: dock guard.
  - `src/components/hole/types.ts`: `HolePlayer.putts` and `HoleStatTrack.puttsLocked`.
  - `src/screens/Round.tsx`: SV2-tagged lines that feed the putts to the dock and guard the no-map stepper.
  - `src/screens/Cup.tsx`: SV2-tagged lines for the same, plus the putts lock.
  - `src/components/tournament/TourManage.tsx`: the Putts field and the refusal fix.
  - `src/styles.css`: one `/* SV2 */` block.

## Tests (this worktree, final code)
- **New** `worker/ws_sv2_corrections_test.mjs`: **84/0**. It covers:
  - the full matrix on everyday, verified outing, league-linked, and tournament round 1 and round 2 cards;
  - offline replay ordering, a refusal on replay, and the same op re-evaluated after the fix;
  - a group scorer's queued putts refused (`stat-owner`);
  - tournament corrections: putts-only, raise both, putts above strokes refused, clear putts, a round-2 child
    correction with putts, audit, and replay;
  - a Cup finalized correction in both directions, with audit;
  - a league finalize → reopen → correct → re-file as `result.correct`, with the new gross.
- **New** `ux/sv2_correction_app_test.mjs` (running app): **46/0**. Sections: E editor, N Save & next, D dock,
  C Cup final, T tournament form. Text contrast is 4.5:1 or better in Signature and Daylight.
- Gates:
  - worker: ws_sv_integrity 43/0, ws_sv_stats (in the suite), a1_score_ops 44/0, t0_tournament 126/0;
  - running app: score_validity_app 42/0, score_ops_integrity 70/0, live_scorecard_app 107/0, hist_entry_app 77/0,
    tournament_test 185/0, stats_fairway 41/0, hole_parity (HP_PORT) **2099/0**.
- Full suite `bash run_all_tests.sh`: **4537 passed, 0 failed, 117 suites green** (baseline 4453/116; +1 suite). An earlier run showed a single `b1_dclosure` OBL1 failure while UX gates ran
  concurrently. It passed 34/0 twice when re-run alone. SV2 changes no worker code.
- No existing assertion was changed.

## Limitations
- **The 250 ms window.** Save & next treats a change made less than 250 ms ago as unanswered, because the outbox
  lists it asynchronously. A connected socket that never acks keeps "Saving…" until the connection drops (the
  change is then durably queued and Save & next proceeds) or the golfer closes the editor. It is never a dead end:
  Close/Done stays available.
- **Keyboard shortcuts.** The desktop keys (1–9, +/−) on the hole view are not pre-checked. A refusal from them
  surfaces through the existing review bar and editor issue, the same as before.
- **The dock checks only what it has seen.** It guards against the putts it knows about. Putts recorded on another
  device that this page has not received yet are still refused by the server, and that refusal reaches the review
  bar.
- **The committee form has no prefill.** The form doesn't show the card's current strokes or putts (the staff view
  doesn't carry them). The committee restates the strokes. "Keep as recorded" leaves the putts as they are.
- **League corrections are reopen-and-re-file.** League has no separate commissioner edit screen: a finalized week is
  reopened (with a reason), the round's card is corrected by the golfer or the round admin through the same editor,
  and the card is re-filed. This is verified on the server. The running-app league filing refusal was already in
  WS-SV.
