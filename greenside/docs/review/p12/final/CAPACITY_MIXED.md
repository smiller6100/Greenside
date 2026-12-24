# Capacity, reliability and cost: the mixed scenario (FINAL, workstream J)

**These are LOCAL SIMULATIONS, not production measurements.** Everything below was run on the real Worker and the real Durable Objects inside miniflare (workerd), as one process on one development machine, with the test-only bindings `TEST_MODE` and `DO_METER` set. Nothing was run on Cloudflare's network, no production system was contacted, and no live provider was called (every outbound request is intercepted and counted). The correctness results carry over to production because the code is the same. The latency, throughput and cost figures do not: they describe this machine. The section "What only production can show" lists what is still unknown.

- Bench: `worker/capacity_mixed_bench.mjs` (about 50 seconds at full size). Raw result: `capacity_mixed.json` in this folder.
- In the suite: the same file at 3 courses / 60 golfers (`run_all_tests.sh`, "FINAL capacity: mixed scenario"), 39 checks.
- Earlier single-purpose benches are unchanged and still pass: `worker/capacity20_bench.mjs`, `worker/capacity400_bench.mjs`.

## What was simulated

20 courses, each a separate club tenant, all playing at the same time. Per course:

| Activity | Size | How golfers connect |
|---|---|---|
| Everyday Golf round | 4 golfers | one socket each |
| Club outing | 4 golfers | one socket each |
| League night (league, season, weekly schedule, round) | 4 members | one socket each; every card filed to the league |
| Tournament | 4 registered accounts | one socket each; 2 spectators on the event socket |
| Ryder Cup | 4 seated golfers, 2 singles matches | one socket each |
| Course Management staff | the club owner | staff board read every 1.5 s (the app: every 20 s) |
| Clubhouse TV | 1 display | board list, one live socket per board, pace board every 1.5 s (the app: every 60 s) |

Totals: **400 golfers on 400 sockets**, 100 scoring objects (80 rounds and 20 Cups), 20 leagues, 40 spectator sockets, 20 display sockets, 20 staff consoles, **7,200 score operations**.

Each simulated phone behaves like the app's outbox: an operation keeps its id, is resent after every reconnect until it is acknowledged, and the phone reports its outbox to the round the way the app does.

## Faults injected, in order

| Phase | Holes | Fault |
|---|---|---|
| A | 1-3 | all 400 golfers score at once |
| B | 4-5 | every operation is sent twice back to back |
| C | 6-7 | every socket is cut right after the send: the write is in flight and the acknowledgement is lost; the operation is resent on a new socket |
| D | 8 | reconnection storm: all golfers, spectators and displays drop and return together |
| E | 9-11 | **one scoring object in five is killed mid-burst, three times** (everyday, outing, league, tournament and Cup objects alike), while the others keep running |
| F | 12-13 | every external provider refuses, then fails at the network level, while golfers score and others search for courses, read the weather and open saved courses |
| G | 14 | the whole runtime is stopped and restarted from its saved storage |
| H | 15-18 | finish; every league card is filed twice (duplicate submission); cross-tenant attempts |

Phase E is new. The earlier benches could only stop the whole runtime. Killing one object needs a test seam, so `GolfRound` and `CupEvent` now answer an internal `/__abort` request by calling `DurableObjectState.abort()`. It exists only when `TEST_MODE` is bound, which production never does.

## Results: integrity (39 of 39 checks pass at full size)

The expected card of every golfer is computed in the bench from a formula the server never sees. The final state of every object must equal it.

| Check | Result |
|---|---|
| Everyday, outing and league rounds | all 4,320 cells equal the expected card; no extra score, player or hole |
| Tournaments | all 1,440 cells equal; every public gross board shows four finished golfers with the expected totals |
| Ryder Cups | all 1,440 cells equal; every match's revision counter is exactly 36 (one per cell written) |
| Exactly-once, scoring objects | 5,760 operations were sent 7,198 times. None was applied twice, none was refused. All 6,400 acknowledgements carry the cell's first revision. 640 first-application acknowledgements were lost on purpose and recovered by the resend. |
| Exactly-once, Cups | 1,440 operations were sent 1,808 times. None was applied twice, none was refused. |
| Operations that gave up | 0 |
| Object failures | 20 objects were aborted 3 times each. Their 80 golfers reconnected (222 reconnects) and resent. The 320 golfers on other objects were never disconnected. |
| Runtime outage | about 1 s down; all 400 golfers reconnected and identified in 0.8 s; every earlier score was kept |
| Synchronisation | all 40 spectator sockets and 20 display sockets ended on the same board as a fresh read |
| Leagues | 80 cards filed once; 80 duplicate submissions answered as replays; each event holds exactly its four cards with the expected gross totals |
| Provider outage | 40 saved-course reads, 40 searches and 40 weather reads all answered (HTTP 200) with providers down; scoring continued; slowest request 1.1 s |

**Cross-tenant attempts, all refused with the expected status:**

| Attempt | Status |
|---|---|
| Club A's owner reads club B's staff board | 403 |
| Club A's owner creates an outing in club B | 403 |
| Club A's owner administers club B's tournament | 403 |
| Club A's owner mints club B's display key | 403 |
| Club A's display key on club B's display | 403 |
| Club A's display key on club B's live board socket | 403 |
| Club B's board id asked through club A's display | 404 |
| Signed-out read of club B's staff board | 401 |
| Club A's league commissioner administers club B's league | 403 |
| Club A's league member files a card in club B's league | 403 |
| A golfer of club A, with their own session key, scores for a golfer in club B's tournament | refused "forbidden", nothing written |
| A Cup token from club A sent to club B's Cup | refused, nothing written |

No club's staff board contained another club's event code or name.

One thing this bench does not test, by design of the product: an everyday round or an outing without managed registration accepts scores from anyone who holds its code. The code is the credential there. That is existing behaviour, not something found or changed here.

## Results: local latency (this machine only)

| Measure | p50 | p95 | p99 | max |
|---|---|---|---|---|
| Registration (join to identified, 400) | 405 ms | 471 ms | 475 ms | 475 ms |
| Score acknowledgement, faults and retries included (7,344) | 461 ms | 2,061 ms | 2,481 ms | 2,550 ms |
| Reconnection storm, time back to identified (400) | 1,047 ms | 1,167 ms | 1,173 ms | 1,173 ms |
| Staff board read (260) | 437 ms | 870 ms | 960 ms | 961 ms |
| Display pace board read (259) | 345 ms | 968 ms | 974 ms | 975 ms |

Throughput was 247 score operations a second, sustained over the round. Real play for 400 golfers is about 0.5 a second. Most of the latency above is one local process being saturated on purpose.

## Infrastructure usage

### One golfer-round, no faults (measured)

A four-ball, 18 holes, each golfer scoring their own ball on their own phone:

| Per golfer-round | Now | Before this workstream |
|---|---|---|
| Worker requests (the socket connect) | 1 | 1 |
| Worker-to-object requests | 1 | 1 |
| Socket messages to the round object | 39 | 57 |
| Storage write calls in the round object | 40 | 58 |
| Storage keys written | 94 | 112 |
| Storage keys read | 114 | 150 |
| Socket messages from the round object | about 34 (9 KB) | about 33 (9 KB) |

Everything after the connect travels on the socket, so a round costs one HTTP request per golfer plus whatever the app's screens fetch (course, map, weather). Those screen fetches are not in this table: the bench does not run the app's screens.

### One display, one staff console (measured per call, then multiplied by the app's own timers)

| Call | Worker-to-object requests |
|---|---|
| Display: board list read | 2 |
| Display: pace board read | 5, plus 1 per event on the board |
| Display: live socket connect | 2 |
| Display: an open socket with nothing happening | 0 |
| Staff: board read | 4, plus 1 per event on the board |

With two events on the board:

| Per hour | Worker requests | Worker-to-object requests |
|---|---|---|
| Display while there is play (list every 5 min, pace every 60 s) | 73 | 446 |
| Display with no play (both every 5 min) | 25 | 110 |
| Staff console, visible (board every 20 s) | 180 | 1,080 |
| Staff console, hidden: now | 0 | 0 |
| Staff console, hidden: before this workstream | 180 | 1,080 |

### The whole stress scenario (faults included)

9,972 Worker-to-object requests, 17,694 socket messages to objects, 29,734 from them, 15,356 storage write calls in round objects during play, 380 outbound provider requests (all intercepted). The per-phase breakdown is in the JSON. Staff and display polling were compressed to every 1.5 s, so these totals overstate polling and should not be read as a day's cost.

## Waste found and removed (each with a before and after count)

**1. Two sync reports per score.** A phone tells the round which scores it still holds, so a league never files a card while another phone has unsent scores. The app sent one report when a score was queued and another a moment later when it was acknowledged. The first told the round nothing it did not learn from the score arriving on the same socket, and cost a socket message, two storage reads and a storage write in the round object.
- Now a held-score report is sent only if the score is still held after 1.5 s. The report on every reconnect and the clean check-in after the acknowledgement are unchanged.
- Running app, six holes scored online: **12 reports before, 6 after** (`ux/final_sync_report_count_test.mjs`). The round still ends knowing the phone is clean, and a score held offline is still reported at once on reconnect.
- Round object, per four-ball: socket messages **228 to 156**, storage writes **232 to 160**, storage reads **601 to 457** (the bench measures both modes).

**2. The staff console polled while nobody could see it.** The Course Management console re-read the board every 20 s, and the clubhouse preview every 20 s, for as long as the tab existed.
- Now both run only while the page is visible, and re-read at once when it is shown again.
- Running app, page hidden for 10 minutes: **30 board reads before, 0 after**; the same for the preview. On return there is exactly one read and the screen shows the current board (`ux/final_staff_poll_hidden_test.mjs`).

**3. A course GS2 cannot locate was looked up again every time.** A failed name lookup was never remembered. Every round start at such a course, and every phone opening such a round, repeated the whole lookup. Round creation waited on it.
- Now a miss is remembered briefly: one hour when the providers answered and found nothing, five minutes when a provider failed. A found location is cached as before. The admin diagnostic still always asks.
- Five phones opening the same round: **10 provider requests before, 2 after**. Three more round starts at that course: **6 before, 0 after**, and each takes milliseconds instead of more than a second (`worker/final_geocode_miss_test.mjs`).

## Estimated operating cost

**Assumptions, all to be checked before anyone relies on them:**
- Prices are the published Workers Paid rates as I recall them; I did not fetch the current price list. Requests $0.30 per million. Durable Object requests $0.15 per million, with incoming socket messages counted 20 to 1. Object duration $12.50 per million GB-seconds at 128 MB. SQLite storage $1.00 per million rows written and $0.001 per million rows read.
- Monthly included amounts (10 million requests, 1 million object requests, 400,000 GB-seconds, 50 million rows written) are ignored, so these are upper figures for marginal cost. The existing $5 plan is not counted. No new service is added.
- One storage key written is one row written.
- Joining, accounts and history add about 10 rows written per golfer-round. This is a guess.
- Each app screen outside scoring adds about 25 Worker requests and 50 object requests per golfer-round. This is a guess; the bench does not measure it.
- An object stays in memory for about 10 seconds after each event. This is the largest unknown.

**Per 1,000 golfer-rounds:**

| Item | Quantity | Cost |
|---|---|---|
| Worker requests | 26,000 | $0.01 |
| Object requests (connects, socket messages at 20 to 1, screen fetches) | 53,000 | $0.01 |
| Rows written | 104,000 | $0.10 |
| Object duration, low: awake only around each score | 22,500 GB-s | $0.28 |
| Object duration, high: awake for the whole round (for example continuous GPS sharing) | 506,000 GB-s | $6.33 |
| **Total** | | **about $0.40 to $6.50** |

**Per course-month** (3,000 golfer-rounds, one display on 12 hours a day, one staff console visible 8 hours a day, two events on the board):

| Item | Cost |
|---|---|
| Rounds | $1.20 to $19.40 |
| Display requests | $0.03 |
| Display pace reads keeping event objects awake | about $0.60 |
| Staff console requests | $0.05 |
| Staff console reads keeping event objects awake | $1.35 to $2.70 |
| **Total** | **about $3 to $23** |

Object duration dominates every line, and it is the one quantity a local run cannot measure. The included 400,000 GB-seconds a month cover roughly 800 to 17,000 golfer-rounds before any duration charge, depending on which end of the range is true.

Before fix 2, a staff console left open around the clock would have cost three times its line above (about $4 to $8 a course-month) in duration alone.

## What only production can show

- **Object duration.** How long objects really stay in memory between events, with hibernation, real GPS sharing and real polling. This decides whether cost is at the low or the high end.
- **Real latency.** Edge routing, cellular networks, phones waking from sleep, cold starts of objects.
- **Real provider behaviour.** Rate limits, slow answers and partial failures of the course, map and weather providers. Here they only refuse or fail outright.
- **Platform failure modes.** How Cloudflare actually resets, migrates or evicts an object, and what a deploy does to open sockets. `abort()` is the closest local stand-in.
- **Platform limits.** Per-object request rate, socket count per object, storage size per object and per account at real volumes.
- **Billing.** The invoice lines for requests, duration and storage rows, against the estimate above.
- **Screen traffic.** The requests the app's screens make per round, which the bench does not run.
- **Many events at one club.** Each board read costs one request per event. A club with twenty events on its board was not simulated.

## Not changed, noted for later

- Warming a course map asks five provider endpoints per round start while the providers are down (off the golfer's request path). It is bounded but not remembered between round starts.
- A league card submission authenticates the account twice and reads the round object twice. Small; left alone.
- The pace board and staff board cost one object request per event on every read. A cached summary in the club object would flatten that, at the cost of freshness. A product decision, not made here.
