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
