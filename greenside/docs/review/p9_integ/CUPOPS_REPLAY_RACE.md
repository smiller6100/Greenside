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
