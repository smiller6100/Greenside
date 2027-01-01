# WS-DELTA — GolfRound delta broadcasts + large-field re-benchmark

Status: **committed in worktree 1cac3d6 (on effa842); not merged/deployed.** No new Durable Object classes, no migrations, no new
storage keys (versions and the diff base are in memory only), no paid services, no UI change (no screenshots).

## What changed
| File | Change |
|---|---|
| `src/lib/roundDelta.ts` (new, pure, shared) | `diffState` / `applyDelta` (immutable: only changed paths get new objects) / `deepEqual`, and `DeltaTracker` (client version tracking, gap detection, snapshot request with resend after 3 s). |
| `worker/roundDelta.ts` (new) | `RoundBroadcaster`: capability negotiation, versioning, coalescing, snapshot/resync, hello + snapshot messages. |
| `worker/GolfRound.ts` (5 small edits, tagged `WS-DELTA`) | import + field; `broadcast()` hands `{type:"state"}` to the broadcaster; connect resyncs existing delta clients, accepts the socket with the capability tag and sends the initial frame through the broadcaster; `webSocketMessage` routes `hello` / `snapshot` (after the retired gate). No scoring, validation, gate or ack code was touched. |
| `src/lib/useRound.ts` | connects with `?caps=delta`; one `DeltaTracker` per socket; `delta` frames are applied to the last **authoritative** base (`serverBaseRef`, never the optimistic overlay) and then go through the unchanged `reconcile` (base + pending outbox overlay); a gap sends `{type:"snapshot"}`. |
| `run_all_tests.sh` | `rounddelta_bundle` build line; 3 new suites. |

Other round-socket consumers: `useRound` is the only client of the round socket (`Round.tsx`, `PendingReconciler`).
Tournament leaderboard / spectator boards (`Tournament.tsx`, `TourLeaderboard`, `TourExtras`) read the HTTP view
(`/api/tournament/<code>`, polled every 15 s while live) and Cup uses its own DO, so neither needed a change.

### Protocol
- Client opts in with `?caps=delta` on the connect URL (stored as a hibernation tag, so it survives hibernation) or
  with `{type:"hello",caps:["delta"]}` (in-memory; after hibernation such a socket falls back to full state, which
  the client handles).
- Delta client frames: `{type:"state", state, v, snap:true}` (connect, reconnect, request, and the first flush after an
  instance restart) and `{type:"delta", from, v, ops}`. `ops` entries are `[path]` (delete) or `[path, value]`;
  arrays are replaced whole; objects are walked to depth 4 (`scores[pid][hole]` is a single op).
- **Versions**: start at `Date.now()` per object instance and go up by exactly one per delta frame; deltas are
  contiguous (`v = from + 1`). Since flushes are coalesced, a restarted instance always starts above the old one;
  with no diff base, its first frame is a snapshot.
- **Gaps**: `from != held version` → the client ignores deltas and sends `{type:"snapshot"}`; the server brings the
  other delta clients to the stored state first, then sends a versioned snapshot, so later deltas line up exactly.
- **Legacy clients** (no capability: old app builds, every existing worker test) get **exactly** the old frame
  `{type:"state", state}` immediately on every broadcast, uncoalesced, with no extra fields. Their behaviour,
  including "a state never trails its op's ack", is unchanged.
- **Coalescing** (delta sockets): the first change after a quiet period is sent at once; changes within 15 ms of the
  last flush merge into one trailing flush. Acks (`opAck`, `opConflict`, `identified` …) are sent directly by
  GolfRound as before and never wait on a flush. A retired round drops any pending flush.
- Unchanged: optimistic state + outbox replay (replay still gated on `identified`), conflict detection (basis /
  ifRev, `opConflict` with the authoritative value), dup acks, hole parity (all UI reads the same reconstructed state).

### Design decision worth reviewing: legacy is not coalesced
A first version coalesced legacy sockets too. That broke two `b1_scoring_sync` assertions (7, 10b) that read the
state immediately after an op's ack: coalescing means a state can arrive a few ms after its ack. That is a real
change of an observable ordering, not a defect in those tests, so legacy sockets now keep the old immediate
behaviour and only opted-in clients are coalesced. Consequence: a round where every socket is an OLD client gets
no speed-up (see the legacy-only row below); after rollout every app client is a delta client.

## Leaderboard
The tournament board is not recomputed per op: `boardsOf` runs only inside the HTTP view (`TourEngine.view`) per
request, reading the stored round state. Its own cost is ~10–25 ms at full field (board p50 when idle). The
2.6 s / 4.5 s live-board numbers came from the view request queueing behind ops in the single-threaded round
object while each op stringified and sent 85 KB to every socket. With deltas the queue drains, so no board cache
was added (a versioned cache would only help many anonymous HTTP pollers between ops; noted as a follow-up).

## Benchmark: 144 golfers / 36 groups, one tournament round (miniflare, this container)
`worker/delta_largefield_bench.mjs`: 36 identified scoring sockets (one per group) + 40 spectator sockets + an HTTP
board poller (every 100 ms). Phases: **sustained** (3 holes, each group posts a score every 1.5 s ≈ 24 ops/s offered,
432 ops), **burst** (15 holes, each group fires a hole's 4 scores at once, no pacing — 2,160 ops, a deliberate
overload far above a real field's ≈0.2 ops/s), **reconnect storm** (all 76 sockets drop and reconnect at once,
then 36 corrections), **forced gap** (one delta spectator loses a frame). "Update" = op sent → value visible in a
spectator's reconstructed state. Before = the unchanged worker (`effa842`) with the same harness (spectators are
necessarily full-state clients). Same harness, same machine, runs paired back to back.

Pair 3 ran on a quiet container (load average 0.3–0.8). Pairs 1 and 2 ran while other agents' suites were using
the machine (load average 9–14 on 4 cores): absolute numbers there are noisy, but each pair ran back to back, so the
before/after comparison within a pair is fair. The node harness parses every frame for all 76 sockets in one
process, so full-state runs also pay the client-side parse cost (as real phones would, one each).

| Measure | Before, pair 3 (quiet) | **After, pair 3 (quiet)** | Before, pair 1 | After, pair 1 | Before, pair 2 | After, pair 2 |
|---|---|---|---|---|---|---|
| Load average at start | 0.8 | 0.3 | 9.5 | 8.7 | 13.1 | 13.9 |
| Sustained: board p50 / p95 / p99 (ms) | 17 / 84 / 160 | **9 / 15 / 20** | 24 / 2385 / 3968 | 22 / 51 / 61 | 95 / 4831 / 5557 | 31 / 102 / 140 |
| Sustained: spectator update p50 / p95 / p99 (ms) | 13 / 73 / 94 | **6 / 12 / 15** | 505 / 2469 / 2755 | 15 / 60 / 176 | 2071 / 4481 / 4655 | 27 / 704 / 779 |
| Sustained: ack p50 / p95 / p99 (ms) | 6 / 62 / 86 | **4 / 9 / 12** | 498 / 2504 / 2778 | 12 / 78 / 199 | 2049 / 4496 / 4674 | 22 / 763 / 864 |
| Burst throughput (ops/s) | 13 | **127** | 8 | 95 | 7 | 30 |
| Burst: ack p50 / p95 / p99 (ms) | 9215 / 15754 / 16091 | **964 / 1667 / 1738** | 12931 / 27612 / 30003 | 1272 / 2158 / 2428 | 16801 / 30002 / 30012 | 4244 / 8163 / 8784 |
| Burst: board p50 / p95 (ms) | 15356 / 16350 | **1703 / 1740** | 18976 / 34181 | 2043 / 2417 | 21890 / 48233 | 71 / 676 |
| Burst: spectator update p50 / p95 / p99 (ms) | 8005 / 13695 / 14779 | **1300 / 1866 / 1886** | 11966 / 24651 / 28683 | 1624 / 2530 / 2616 | 14977 / 30438 / 39109 | 3682 / 7262 / 8136 |
| Storm: snapshot to all 76 sockets p50 / p95 / max (ms) | 97 / 161 / 164 | **151 / 226 / 229** | 339 / 521 / 522 | 165 / 266 / 278 | 231 / 359 / 361 | 215 / 332 / 333 |
| Storm: correction ack p50 / p95 (ms) | 1479 / 2672 | **241 / 361** | 5174 / 7877 | 760 / 1139 | 3447 / 5788 | 647 / 714 |
| Bytes per op, all 76 sockets | 5.16 MB | **13.0 KB** | 5.16 MB | 13.1 KB | 5.16 MB | 14.9 KB |
| Bytes per op per viewer | 67.9 KB | **171 B** | 67.9 KB | 172 B | 67.9 KB | 195 B |
| Bytes per viewer, whole round | 178.5 MB | **448 KB** | 178.5 MB | 452 KB | 178.5 MB | 514 KB |
| Frames per viewer, whole round | 2630 | **507** (coalesced) | 2630 | 563 | 2630 | 1541 |
| Storage: round state / applied-op ledger | 84.8 KB / 136 KB | 84.7 KB / 136 KB | 84.7 KB / 136 KB | same | same | same |
| Correctness (every score once, every socket = server state, gap repaired) | 12/12 | 12/12 | 1 failed (burst acks hit the harness's 30 s timeout) | 12/12 | 1 failed (same) | 12/12 |

Throughput no longer depends on viewers: an earlier quiet run gave 114 ops/s with 40 spectators and 114 ops/s with
none. The remaining burst ceiling is the scoring write path. The reconnect-storm snapshot is ~50 ms slower per
socket than before, because each connect first brings existing delta clients up to the stored state (a diff).

**Target:** normal (sustained) leaderboard updates are sub-second in every run after the change: board p95
15–102 ms and spectator update p95 12–704 ms, against up to 4.8 s / 4.5 s before when the machine was loaded.
(On the quiet machine the old code also kept up with the sustained phase — 84 ms board p95 — because the state is
still small during the first three holes and 24 ops/s is under its capacity; it fell over as soon as load or state
size grew.) Under the deliberate whole-field burst, updates take 1.3–1.9 s on a quiet machine (8–15 s before). That is queueing
behind the scoring write path, not the broadcast.

### Mixed and legacy-only (transition period)
| Run | Throughput | Board during play p50 / p95 | Notes |
|---|---|---|---|
| `t3_tournament_largefield_test` (36 legacy sockets), before | 19 ops/s | 2583 / 3522 ms | baseline bundle, this container |
| same, after | 18 ops/s | 2539 / 3479 ms | unchanged by design: old clients get the old behaviour |
| Bench, 20 delta + 20 legacy spectators, after | burst 23 ops/s | sustained p95 76 ms; burst p50 6.2 s | legacy sockets still cost 68 KB per op each |

## Tests
- `worker/delta_unit_test.mjs` (pure): 31 passed — round trips (incl. 300 random state pairs and JSON transport),
  immutability and structural sharing, deletes, whole-array replacement, undefined-as-absent, depth cut-off,
  tracker in-order / duplicate / gap / outstanding-request / resend / restart / pre-snapshot / old-server cases.
- `worker/delta_broadcast_test.mjs` (real DO, mixed clients: legacy, `?caps=delta`, hello): 34 passed — initial
  frames per capability, legacy frames byte-identical in shape and never deltas, versions contiguous and monotonic,
  a 30-op burst coalesced for delta clients and uncoalesced for legacy, every client equal to the server state,
  acks prompt and never after the state carrying them, opConflict with the authoritative value and dup acks
  unchanged, a dropped delta detected and repaired by a snapshot request, reconnect snapshot, roster change,
  clear-as-delete, snapshot requests rate-limited to one per socket per second.
- `worker/delta_largefield_bench.mjs` (above): correctness assertions plus, by default, sustained board p95 < 1 s and
  sustained spectator update p95 < 1 s.
- Raw numbers: `docs/review/delta/bench/*.json` (three before/after pairs and the mixed run).

### Results on the final code
- `bash run_all_tests.sh`: **3834 passed, 0 failed, 104 suites** (baseline 3755 / 101 + the 3 new suites: 31 + 34 + 14).
- Running-app gates (the SPA now connects with `?caps=delta`, and the gates' dev proxies forward the query, so these
  exercise the delta path end to end with real optimistic state, outbox replay and conflicts):

  | Gate | Result |
  |---|---|
  | live_scorecard_app | 107 passed, 0 failed |
  | hole_parity | 2099 passed, 0 failed (see note) |
  | tournament | 185 passed, 0 failed |
  | p4_leagues | 177 passed, 0 failed |
  | p5_pace | 105 passed, 0 failed |
  | score_ops_integrity | 60 passed, 0 failed |

  Note: the first hole_parity run, at load average ~13, failed 6 checks, all "WS-A2 fill outing/tournament 844x390"
  (the map threw `Invalid LngLat (NaN, ~0)` on first render, so the attribution checks after it failed too). Those
  checks open a fresh page, whose state comes from the connect snapshot (not from deltas). A reduced copy of the
  test that ran that viewport for everyday/outing/tournament three times passed 218/0, and the full gate re-run on a
  quieter machine passed 2099/0. I read it as a load-dependent map-render flake, not a delta defect, but it is worth
  watching.
- No assertion in an existing test was changed. (A first version that also coalesced legacy sockets failed
  b1_scoring_sync 7 and 10b; the design was changed instead of the tests, see above.)

## Limitations / follow-ups
- Old (pre-update) app clients get no speed-up; a round with many of them is as slow as before. A slower separate
  coalescing window for legacy sockets would help but changes their timing (see design decision).
- The burst ceiling is now the scoring write path: every op rewrites the round state (85 KB) and the applied-op
  ledger (136 KB). Recommendation for the scoring owner: shard or append the ledger instead of rewriting it.
- A snapshot request serves the same state a connect does (no new exposure) and is limited to one per socket per
  second.
- `hello`-negotiated sockets lose the capability on hibernation (full state again — handled, just bigger).
- Key order inside objects can differ between a client's reconstructed state and the server's (new keys append); no
  code depends on it (equality checks in the tests ignore order).
- The client still caches the full reconstructed state in localStorage on every update (as before for full state).
- No versioned cache for the HTTP board (not needed for the measured latency; see Leaderboard).
