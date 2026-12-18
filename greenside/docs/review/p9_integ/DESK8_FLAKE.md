# DESK8 running-app gate: intermittent failure, root cause (Package 9 §1 / §14)

Package 8 final-tip batch: `desk8_app_test` 233/1 once, then 234/0 twice standalone. The batch did not record the check.

## Reproduction (same build, machine under load from parallel workstreams)
Six consecutive runs: 4 passed, 2 failed (runs 1 and 4). Both failures were the same single check:
`FAIL: 1440 History: focus moves to the review heading`. Raw outputs kept: `desk8_flake_run1_fail.txt`, `desk8_flake_run4_fail.txt`.

## Root cause
`src/screens/History.tsx` (WS-H focus restoration) moves focus to the review heading `.rd-title` inside `setTimeout(0)` in a
`useEffect` after the review renders. The test waited for `.hist-aside .rd-title` to exist and then read
`document.activeElement` immediately. Under CPU load the read could run before the deferred focus. The app behaviour is correct
(focus does arrive); the assertion raced it. Not an app defect.

## Fix
The check now waits up to 2 s for focus to reach the heading (`waitForFunction`). It still fails if focus never moves.
After the fix: six consecutive runs under the same load, all 234 passed / 0 failed.
