# Package 9 deploy attempt 1 — CI timing failures (root cause and fix)

**What happened.** Promotion commit `1d3551d` (dev `af83dd8`) was pushed to `stage-a-live-course`.
Deploy run 50375609112 ran the full suite on the GitHub runner first, and it failed 3 of 164 suites
(7,916 passed / 3 failed). Because the suite gates `wrangler deploy`, nothing was deployed and
production stayed on Package 8 (`2ae0589`).

| Suite | Failed check |
|---|---|
| stage_a2f F1 secure reset | "a passive group-mate receives precise GPS before reset" |
| cup seat security 2 (Ryder) | "commissioner rotates Vic's seat; the commissioner never sees the credential" |
| cup commissioner security (WS-B) | "rotating again mints a different code", then a cascade (no winner, so `winners[0]` was undefined, giving a TypeError) |

**Root cause: test timing, not product code.** Each check sent a WebSocket message, slept a fixed
30–150 ms, then read the *latest* message of a type. On the slower shared CI runner the reply
had not arrived yet, so the test read nothing, or read the *previous* reply. For example, the second
`seatRotated` was read before it arrived, so `code2 === code1`. All three passed locally at
`c137b85`/`af83dd8`. This is the same defect class fixed in `stage_a_runtime_test` (`98809f1`).

**Fix.** An `until(fn, 3000)` condition wait replaces the fixed sleeps on these round trips:
- wait for the `state` and `shareAck` replies, then for the relayed `pos` message;
- wait for `seatRotated` with the exact `reqId` (the server echoes it);
- wait for a reply to *this* claim (it counts only messages after the send, since the socket already
  holds an earlier `claimdenied`);
- wait until all five concurrent claimers have answered.

The assertions are unchanged; only the waits differ.

**Verification.** The three suites were run 5 to 6 times each under 8-core synthetic CPU load, all green:
- a2f: 17/0
- seat2: 37/0
- WS-B: 72/0

The full suite was then re-run before re-promotion.

## Deploy attempt 2 (`ef0f1b1`, run 50383339558): three further failures, fixed
The three fixed suites passed on CI. Three *other* suites failed (7,986 / 4):
- **stage_a runtime**: "creator can claim its seeded roster identity" and "creator can share GPS". Same
  fixed-sleep defect. The test now waits for `state`, then `session`, then `shareAck`, and finally for the stored fix.
- **stage_a2e e2e, K**: "same-group opted-in golfer's GPS reaches group-mates". It used sleeps of
  8–20 ms. It now waits for `state`, then `shareAck`, then the relayed `pos`.
- **SPECT E1**: "a forged ticket is refused". **Not timing; a test bug that fails about 1 run in 16.**
  The test forged a ticket by swapping the last base64url character A↔B. The signature is a
  32-byte HMAC, so its last character carries 2 unused bits. When that character is "A", "B" decodes to the
  *identical* signature, and the server correctly accepts the unchanged signature. That is not a
  security defect. The test now tampers the first signature character, all of whose bits are significant.

**Systemic check.** The full suite was run with every core saturated by busy-loop processes. The suite
took 1,116 s (local baseline about 830 s): **7,992 passed / 0 failed**.

## 2026-12-29, run 52445509678 (review branch, `e49de1c`)

- `ux/spect_app_test.mjs` S5.2 "holds no socket": the page closes its socket and then shows the words; the test's server hears of the closing over the
  network and was asked in the same instant. Reproduced by delaying only that notice by 80 ms. The check now waits up to 3 s for it; a socket that
  is never closed still fails it. No change to the app.
- Premium audit: GitHub's checkout (`git fetch`) hung until the job's 30 minutes were up. Nothing of ours had started.

Run 52449967931 (`fefecb6`): `ux/sim_live_app_test.mjs` waited for a resume card that was not there. Home behaved as designed (Package 15): when the account answers more
than 350 ms after the page is drawn, the round is offered in the bar at the foot and takes its place on the next visit, so nothing moves under the thumb. The
test knew only the fast way. Reproduced by answering 900 ms late; the test now accepts either way and still fails when the round is offered in neither. The same
assumption was in `ux/round8_round_home_test.mjs` (synced round) and is corrected with it; no other gate has it. No change to the app.

## Package 16 (2026-12-29): the cause is fixed for every suite, not one at a time
The same fault returned in two suites nobody had touched (`cid_consent_routes`, `cup_seat_security2`), on two runs of the same app code. 108 suites hold 598 fixed pauses of
20 to 600 ms, so repairing the line that failed last could never end it. Now:
- the CI suite shards run with `TEST_PACE=3`: `tools/ci_pace.mjs` gives every such pause of the test process three times as long. No assertion changed, nothing is skipped or run again;
- the two suites wait for the answers themselves (`until`), as every new test must.
