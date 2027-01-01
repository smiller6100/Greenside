# Capacity: 20 courses / 400 golfers (P11 review 4, §5G)

Bench: `worker/capacity20_bench.mjs` (in the full suite). Raw numbers: `capacity20.json`.

## What was run (measured)
- The REAL worker and Durable Objects in miniflare (workerd), one process in this development container.
- **This is not Cloudflare's network.** These are local numbers, not a production capacity guarantee.
- **Setup:** 20 catalog courses and 20 separate club tenants (each with its own organization and owner account). Each club runs one outing at its own course: 5 groups of 4, so 400 golfers on 100 live group sockets.
- **Golfers:** every golfer opens the course (course retrieval) and joins through their group's socket (registration). Each group then scores all 18 holes for its 4 golfers.
- **Live displays:** every club's live board polled about once a second throughout.
- **Outage:** after hole 9, the whole runtime was stopped and restarted from its saved storage. All sockets reconnected, and play finished.
- **Pace:** groups entered a hole's scores every 0.25–0.45 s. That is several hundred times faster than real play, to stress the system.

| Measure | p50 | p95 | p99 | max |
|---|---|---|---|---|
| Course retrieval (GET /api/courses/:id, 400) | 14 ms | 28–41 ms | 46 ms | 48 ms |
| Registration (join -> session, 400) | 11 ms | 17–31 ms | 25 ms | 27 ms |
| Score acknowledgement (7,200 scores) | 344 ms | 612–621 ms | 842 ms | 970 ms |
| Club live board (org board, ~225 polls) | 348 ms | 582–597 ms | 589 ms | 605 ms |

Ranges are from two runs.

**Other measurements:**
- **Throughput:** 506 scores/second sustained, all 100 groups at once.
- **Correctness:** all 7,200 scores (400 x 18) were applied exactly once, with 0 refused and 0 lost.
- **Isolation:** a club cannot read another club's board or create an event in it, and each board lists only its own club's event (also after the restart).
- **Recovery:** after the 1 s outage, all 100 sockets reconnected and identified within 0.4 s. Every score entered before the outage was kept.
- **Traffic for the whole 400-golfer day:** 749 HTTP requests, 7,800 socket messages to the server and 45,200 from it.
- **Storage on disk:** 94 MB. This is miniflare's SQLite files for about 160 objects, including fixed per-file overhead, so it is not the billed storage size.

## Estimates (not measured)
- **Real play:** 400 golfers x 18 holes over about 4.5 hours is roughly 0.5 scores per second. The bench sustained about 1,000 times that locally. Most of the measured latency is the single local process being saturated; production spreads each round's object across Cloudflare's machines.
- **Recurring cost:** no new services or recurring costs were added. The counts above can be compared with the plan's included requests, Durable Object requests and storage. I have not converted them into dollar figures.

## Not covered
- Production edge latency and real phones on cellular networks.
- An outage of one object while the others keep running. The test stopped the whole runtime instead.
- Billing entitlements. They are designed (outstanding) but not active.
