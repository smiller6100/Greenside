# Ryder Cup queued-score replay race (found in Package 9 final-tip verification)

## Symptom
`ux/cupops_recovery_test.mjs` section M ("after the reload the queued score is replayed with a basis"; "the golfer
chooses: both values shown") failed intermittently on the merged Package 9 tip: 2 of 3 full runs, even with the machine
idle. A diagnostic copy that polled for 20 s showed the queued score was NEVER sent in the failing runs (not slow).

## Bisect (section M only, 6 runs each)
| Tip | Failed |
|---|---|
| 43a56db (PAR9 merge) | 0 / 6 |
| 0e3d992 (LOAD9 merge) | 5 / 6 |
| 27f32c6 (DESIGN9 merge) | 2 / 6 |
| final tip with LOAD9's route preload disabled | 1 / 6 |

## Root cause (pre-existing race, exposed by LOAD9)
A score refused as `upgrade-required` by an old client must be replayed WITH a basis once the updated app loads.
Two places can requeue it (`requeueUpgrades`, `src/lib/cupOpsCore.ts`): the app-level `CupOpsFlusher` and the open
Cup screen's queue hook (`src/lib/cupOps.ts`). The flusher skips an open Cup (the screen owns its queue), and
`requeuedThisLoad` stops a second requeue. When the flusher requeued AFTER the screen's mount-time replay had already
run, nobody replayed: the score sat unsent until an unrelated reconnect. LOAD9's route preload mounts the Cup screen
sooner, so the losing order became common. It was possible before (timing only).

## Fix (forward, client-only)
`requeueUpgrades` now raises a same-page `gs-cupops-requeued` event whenever it requeued something, and the open Cup
screen replays on it (`onCupRequeued`). Replays are idempotent (server ledger by opId).

## Evidence
Section M after the fix: 8 / 8 passed. Full `cupops_recovery` 125/0 twice; cup_hub 101/0; cup9_app 113/0.

# CI-only failure: stage_a runtime (GitHub run 50363491381 on c137b85; also run 50163438580 in Package 7)
Four checks failed only on GitHub's runner: "fix stored before withdrawal", "withdrawal is acknowledged (clearAck)",
"(casual) a real verified player receives the position", "fix stored (alarm scheduled)". Each read the result after a
FIXED 40–90 ms sleep (shareStart -> shareAck -> pos -> stored fix). On a slower runner the acknowledgement or the stored
fix arrives later. Not reproduced locally even with 6 parallel copies (old file 18/18 pass), so the cause is inferred
from the code: these four are exactly the fixed-sleep reads. Fix: wait for the condition (shareAck / stored fix /
clearAck / delivered pos) for up to 3 s; the checks still fail if it never happens. New file: 5 serial + 18 parallel
runs, all 33/0.
