# STORE — bounded-write storage for GolfRound

> **STORE2 (later):** the journal is now OFF by default (`STORE_JOURNAL="on"` enables it), replay is bound to the
> checkpoint it applies to, the legacy `appliedOps` ledger is kept, and downgrade has a verified drain. The "Kill
> switch" paragraph and the rollback limitation below are superseded; see `docs/review/storage2/NOTES.md`.

Status: **committed in worktree 227e7d0 (on aff8c17; this status line in the follow-up commit); not merged/deployed.** No new Durable Object classes, no
migrations, no new services, no UI change (so no screenshots). Plain storage keys in the existing GolfRound object.

## The finding
In a whole-field burst, each scoring op rewrote the whole round `state` (~85 KB at 144 golfers) and the whole
applied-op ledger `appliedOps` (~136 KB, up to 1,000 entries) in one put. The new counters measure what that cost:
**183.6 KB written and 612 KB read per op** across the bench (sustained + burst), and up to 207.6 KB written per op
late in the round. It also deserialized the 85 KB state two to four times per op.

## Design (worker/roundStore.ts, new)
A storage layer between GolfRound and `ctx.storage`. GolfRound, `tournament.ts`, `tourGate.ts` and the rest keep
calling `ctx.storage.get/put/delete/list` as before: `this.ctx` is wrapped so that `.storage` is the layer's facade,
and every other member (`sql`, alarms, sockets, `blockConcurrencyWhile`) is the real object. Only two keys change
layout:

| Key(s) | Before | After |
|---|---|---|
| `state` | full state rewritten on every write | **checkpoint**, the old layout exactly (an old build reads it as before) |
| `sjc` (new) | — | journal sequence the checkpoint covers (absent in old rounds = 0) |
| `sj:000`…`sj:127` (new) | — | **journal ring**: one record `{s, o}` per state write = the exact changes since the previous state (~100–300 B per score) |
| `appliedOps` | monolithic map of the last 1,000 ops, rewritten per op | read and lazily migrated, then deleted |
| `ao:<opId>` (new) | — | **one ledger record per op**, bounded to the newest 1,000 (same bound as before) |
| `cmv:<n>`, `sconf`, everything else | unchanged | unchanged (passed through) |

**Write path.** `put({state, ...})` diffs the new state against the authoritative in-memory copy. The diff is
faithful: values, `undefined` values, and own-key order (the `cellMeta` revision mirror is evicted by insertion
order, so order is preserved too). It then puts one journal record **in the same put call** as the op's other keys.
So score, revision shard, ledger record and `sconf` commit in **one atomic put per op**, as before. A large change
(over 24 KB, e.g. a roster rewrite) or a full journal (128 records or 96 KB) writes a checkpoint instead:
`put({state, sjc})`, also one atomic put. The ring never deletes keys: a slot is reused only when its record is
already covered by a checkpoint, which the 128-record bound guarantees. That matters because deletes are billed as
rows written.

**Read path.** `get("state")` returns a private deep copy of the materialized state (checkpoint plus journal). A
faster plain-data copy, about twice as fast as `structuredClone`, keeps the semantics of the runtime's own `get()`
returning a fresh copy. Two read-only call sites use `peekState()` (no copy): the retired check at the top of
`webSocketMessage`, and the pre-gate read inside `applyOp`. The op path's pre-lock read gets a shallow copy, since it
only reads.

**Load and replay.** `state` + `sjc` + the ring (at most 128 small rows). Records with `s <= sjc` are stale and
ignored. The others are applied in sequence order, contiguous only.

**Compaction.** By the bounds above, and by the object's **alarm**: a non-empty journal arms the alarm for at most
30 s later. The alarm is shared with the position sweep and tournament retries, earlier wake-up wins, and it is
never postponed. `alarm()` calls `rstore.onAlarm()` first. Unlike a `setTimeout`, an alarm does not keep the object
from hibernating, so it adds no billed duration. A round at rest is back in the plain old layout within about 30 s.
(An earlier draft used a 3 s timer; that would have kept the object out of hibernation and rewritten 85 KB after
almost every op in normal play, so it was replaced.)

**Ledger.** A lookup is one small key (`ao:<opId>`). A write adds one key and evicts the oldest, in the same
synchronous turn. The age order is loaded lazily, once per instance, on the first ledger write (one list of at most
1,000 rows). An old `appliedOps` map is copied in chunks of 100 keys and deleted last. Until then, lookups fall back
to it. A crash mid-migration just repeats the idempotent copy.

**Failure handling.** A failed underlying write drops the in-memory copy, and the next access reloads from storage.
In workerd a failed write also breaks the object's output gate, so nothing after it is acknowledged.

**Kill switch.** Env `STORE_JOURNAL=off`: every state write becomes a full checkpoint (the old write pattern), and an
object's existing journal is folded into `state` when it loads.

**Instrumentation (TEST_MODE only).** The layer counts every underlying call and key (and, with `STORE_STATS=1`,
approximate bytes as JSON length). It also has crash points (`crashAfter`: every later write throws, as a process
death would) and a raw `/__store` test route on the `do` host: seed or dump raw keys, force a checkpoint, read
stats. `STORE_PASSTHROUGH=1` disables the layout change, counting only.

### GolfRound hunks (all tagged `STORE`, surgical)
Import + field; constructor (create the layer, wrap `ctx`, `init()` inside the existing `blockConcurrencyWhile`);
`/__store` test route; retired-check peek; op-path shallow read; `conflictAck` ledger lookup; `alarm()` hook;
`applyOp`: peek before the gate, ledger lookup by key, and the conflict/applied writes put `ao:<opId>` instead of
the whole map. Scoring rules, revision gating, tournament gate/reload/re-authorization (P0-TOUR) and WS-SV checks
are untouched. `pruneApplied` / `commitApplied` are left in place, now unused.

## Requirements → evidence
| Requirement | How | Evidence |
|---|---|---|
| Permanent stale-op protection | Revisions stay in `cmv:<n>` shards, never evicted, untouched by this layer | store_round_test A ("a stale op on an old cell conflicts", also on the old legacy-written cell), B (after restart); b1_dclosure (stale replay after ledger eviction) |
| Atomic score + revision | One put per op: journal record + `cmv` shard + `ao:` + `sconf` | code path (`putNow` → one `rPut`); unit test 3 (crash at every step: never half an op) |
| Replay and recovery after restart | Checkpoint + ring replay; stale slots ignored; contiguous only | unit 2, 3; store_round_test B (16 acked ops survive a real restart with the journal un-checkpointed) |
| No loss of acknowledged ops | A crash before the put means no ack and nothing persisted; a crash after the put means persisted (dup ack on retry) | unit 3: a crash after each of the 298 write steps of a scripted round restarts to exactly the last acknowledged state (or the in-flight write if its atomic put landed), with the recent ledger intact; store_round_test C |
| Safe compaction, crash-tested at each step | Checkpoint is one atomic put; no delete step; ledger migration copies before deleting | unit 3 (every step), unit 4 (crash mid-migration), store_round_test C (crash during a checkpoint on the real DO) |
| Compatible with stored rounds; lazy migration; round trip from an old snapshot | `state` is the old layout; old ledger read, then migrated | `worker/fixtures/store_old_round_snapshot.json`, captured from a real aff8c17 build (29 ops incl. a conflict with `sconf`, a stat, a legacy write); store_round_test A seeds it raw, restarts, and verifies reads, dup replays (applied and conflict), stale conflicts, revision continuation, migration, and "Use theirs" on an old conflict |
| Never break a live round mid-event | No migration step blocks; the old layout stays readable at all times; the kill switch reverts the write pattern without a code rollback | above, and the alarm-driven fold |
| Reconnect snapshots / sequence-gap recovery (WS-DELTA) | Broadcaster unchanged; it reads the same materialized state | delta_broadcast_test 34/0; bench gap phase passes; store_round_test B (delta snapshot after restart equals server state) |
| P0-TOUR gate/reload/re-authorization; WS-SV | Code paths unchanged (the gate still runs before the authoritative reload) | p0_tour_integrity 76/0, ws_sv_integrity 43/0, ws_sv_stats, wslg 36/0 |

## Benchmark (144 golfers / 36 groups; `worker/delta_largefield_bench.mjs`, same scenarios as WS-DELTA)
**Before** = aff8c17 built with `roundStore.ts` in passthrough mode (counting only, same layout and write pattern).
**After** = this commit. Runs are paired back to back on the same machine. Other agents were running suites the
whole time (load average 6–13 on 4 cores), so absolute numbers are noisy. Compare within a pair, and see the
quiet-machine row. End to end = op sent → value visible in a spectator's reconstructed state. The acks and board
are also reported. Raw JSON: `docs/review/storage/bench/`.

| Measure | Before p3 | After p3 | Before p4 | After p4 | Before p1 | After p1 | Before p2 | After p2 |
|---|---|---|---|---|---|---|---|---|
| Load average at start | 2.52 | **2.29** | 2.56 | **4.13** | 6.32 | 12.51 | 11.27 | 11.72 |
| Sustained throughput (ops/s, offered ≈24) | 22 | **22** | 22 | **22** | 22 | 22 | 22 | 22 |
| Sustained end to end p50 / p95 / p99 (ms) | 9 / 21 / 30 | **8 / 18 / 25** | 11 / 23 / 31 | **10 / 22 / 28** | 11 / 23 / 33 | 13 / 34 / 139 | 17 / 69 / 190 | 14 / 52 / 84 |
| Sustained ack p50 / p95 / p99 (ms) | 7 / 14 / 22 | **6 / 13 / 22** | 9 / 19 / 24 | **8 / 16 / 22** | 8 / 18 / 25 | 9 / 28 / 139 | 14 / 73 / 214 | 10 / 50 / 93 |
| Sustained board p95 (ms) | 29 | **28** | 30 | **30** | 29 | 40 | 52 | 46 |
| **Whole-field burst completion (2,160 ops)** | 21.3 s | **7.3 s** | 22.0 s | **6.9 s** | 66.0 s | 10.4 s | 37.5 s | 10.1 s |
| Burst throughput (ops/s) | 101 | **298** | 98 | **313** | 33 | 208 | 58 | 213 |
| Burst end to end p50 / p95 / p99 (ms) | 1588 / 2322 / 2368 | **481 / 698 / 727** | 1556 / 2702 / 3530 | **464 / 662 / 681** | 3831 / 6988 / 9238 | 707 / 1053 / 1174 | 2250 / 5198 / 6451 | 691 / 1157 / 1261 |
| Burst ack p50 / p95 / p99 (ms) | 1202 / 2032 / 2169 | **399 / 591 / 646** | 1164 / 2717 / 3365 | **387 / 570 / 606** | 3885 / 8009 / 9338 | 602 / 909 / 1027 | 1928 / 5237 / 6535 | 576 / 1001 / 1135 |
| Burst board p50 / p95 (ms) | 2074 / 2211 | **501 / 569** | 1373 / 3384 | **498 / 553** | 67 / 1636 | 719 / 993 | 983 / 4420 | 745 / 1014 |
| Storm: snapshot to 76 sockets p50 / p95 (ms) | 164 / 243 | **176 / 261** | 195 / 279 | **159 / 251** | 369 / 453 | 224 / 333 | 312 / 505 | 199 / 308 |
| Storm: correction ack p50 / p95 (ms) | 278 / 434 | **146 / 188** | 275 / 422 | **224 / 247** | 1249 / 1498 | 157 / 204 | 1204 / 2037 | 189 / 252 |
| Storage get calls per op (burst) | 13.03 | **8.01** | 13.03 | **8.01** | 13.31 | 8.01 | 13.04 | 8.01 |

Pairs 3 and 4 ran on a quieter machine (load 2.3–4.1); pairs 1 and 2 ran at load 6–13, with other agents' suites
running, so their absolute numbers are inflated. The before/after ratio holds in every pair. Every run passed the
bench's correctness checks (12/12: every score applied exactly once, every socket equal to the server state, gap
repaired, every viewer saw every final value).

**Summary (quiet pairs):** the whole-field burst completes in **6.9–7.3 s instead of 21.3–22.0 s** (98–101 →
298–313 ops/s). End-to-end p95 in the burst falls from 2.3–2.7 s to **0.66–0.70 s**, and ack p99 from 2.2–3.4 s to
0.61–0.65 s. Sustained (normal) scoring was already fast and stays so: end-to-end p95 18–22 ms, ack p95 13–16 ms.
Under load (pairs 1–2) the burst completes in 10.1–10.4 s instead of 37.5–66.0 s. Compared with the WS-DELTA NOTES
(burst updates 1.3–1.9 s on a quiet machine), whole-field burst updates are now under one second.

### Re-running (both builds, same harness)
```
# after (this build)
npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
npx esbuild src/lib/roundDelta.ts --bundle --format=esm --outfile=rounddelta_bundle.mjs
BENCH_ASSERT=0 BENCH_JSON=after.json node worker/delta_largefield_bench.mjs
BENCH_STORE_BYTES=1 BENCH_ASSERT=0 BENCH_JSON=after_bytes.json node worker/delta_largefield_bench.mjs
# before: export aff8c17's worker/src (git archive), copy worker/roundStore.ts into it, and in its GolfRound wrap ctx
# with `new RoundStore(ctx.storage, { passthrough: true, bytes: env.STORE_STATS === "1", test: true })` plus the
# `/__store` route (3 lines); bundle it as greenside/before_store_bundle.mjs (gitignored), then
BENCH_BUNDLE=before_store_bundle.mjs BENCH_ASSERT=0 BENCH_JSON=before.json node worker/delta_largefield_bench.mjs
```
Without the counting layer an old bundle still runs the bench; only the storage counters are then null.

### Storage operations and bytes (counted at the storage API by the instrumented wrapper; sustained + burst, 2,592 ops)
| Per op | Before | After |
|---|---|---|
| Storage get calls (keys) | 13.65 | **8.07** |
| Put calls / keys written | 1.5 / 3.5 | 1.5 / 3.51 |
| Delete keys | 0 | 0.61 (ledger eviction once past 1,000 ops; the journal deletes nothing) |
| Rows written (put keys + deleted keys) | 3.50 | 4.12 |
| Bytes written (approx., JSON length) | **183.6 KB** (sustained 63.9 KB, burst 207.6 KB) | **4.5 KB** (sustained 1.2 KB, burst 5.1 KB) |
| Bytes read through the storage API | 612 KB | 123 KB |
| Checkpoints / alarm sets per round | — | 20 / 1 |
| Written by key kind, burst | state 161 MB, appliedOps 278 MB, cmv 8.4 MB | cmv 8.5 MB, state (checkpoints) 1.3 MB, sj 0.39 MB, ao 0.30 MB |
| Stored at end of round | state 85 KB + appliedOps 136 KB + cmv 206 KB + tour 58 KB + prog 29 KB | state 85 KB + ao 119 KB + sj ring 24 KB + cmv 206 KB + tour 58 KB + prog 29 KB |

What remains per op is mostly the existing `cmv:<n>` revision shard (~3.9 KB per op late in the round: 32 shards
over ~2,600+ cells). Re-sharding would change the key mapping of live rounds, so it was left as a follow-up (see
Limitations).

### Network
| Per op | Before | After |
|---|---|---|
| Client → server | 140 B | 140 B |
| Server → all 76 sockets | 13–15.7 KB (171 B per delta viewer) | 13.0 KB (unchanged: WS-DELTA's work) |
| HTTP board view | 105 KB per poll | 105 KB per poll (unchanged; see the estimate) |

### WS-C large-field test (`t3_tournament_largefield_test.mjs`), same pair
| | Before | After |
|---|---|---|
| Throughput | 19 ops/s | 20 ops/s |
| Board during play p50 / p95 | 2511 / 3913 ms | 2399 / 3453 ms |
| Load average | 9.4 | 9.7 |

Unchanged by design, as explained below.

## Why 4.5 s (WS-C) and 84 ms (WS-DELTA baseline) measure different things
| | WS-C large-field test (4.5 s board p95) | WS-DELTA bench, "before" sustained (84 ms board p95) |
|---|---|---|
| Clients | 36 **legacy** sockets (no delta capability): every op sends the full ~85 KB state to all 36 | 36 scorers + 40 spectators; before WS-DELTA, all full-state too |
| Offered load | **Closed loop, no pacing**: every group sends its next score the moment the previous one is acked, so all 36 groups score at once, for all 2,592 scores. That is continuous saturation, roughly 17–20 ops/s, which is the object's capacity under full-state broadcast | **Paced**: one score per group every 1.5 s (≈24 ops/s offered), and only the first 3 holes (432 ops) |
| State size during the measurement | Grows to the full 85 KB over the run | Small: only 3 holes scored (the cost of stringify/send grows with state × sockets) |
| Board sampling | Every 50 ms through the whole saturated run, queueing behind ops in the single-threaded object | Every 100 ms during the paced phase |
| Host load | Shared container (other agents' suites) | "Pair 3" was a deliberately quiet run (load 0.3–0.8); the same harness at load 9–14 gave 2.4–4.8 s p95 |

So the 84 ms figure is "early in the round, paced, quiet host", and the 4.5 s figure is "whole round, saturated,
legacy clients, shared host". The bench's **burst** phase is the comparable saturation case. There, the WS-DELTA
before/after went 16.4 s → 1.7 s board p95 and the write path became the limit, which is what this workstream
removes. WS-C stays at about 20 ops/s after this change because its 36 sockets are legacy clients: its bottleneck
is still stringifying and sending 85 KB × 36 per op, not storage. Both benchmarks are kept runnable and comparable:
the bench's scenarios are unchanged (new counters only, and `BENCH_BUNDLE` to run any build), and WS-C is unchanged.

## Cloudflare usage per 144-golfer round — **ESTIMATE**, not a measurement
Unit allowances are from the published Workers/Durable Objects pricing pages (checked 2026-12-16). Workers Free:
100,000 DO requests/day, 13,000 GB-s/day, 5 M rows read/day, 100,000 rows written/day, 5 GB stored. Workers Paid:
1 M requests/month + $0.15/M; 400,000 GB-s/month + $12.50/M GB-s; 25 B rows read/month + $0.001/M; 50 M rows
written/month + $1.00/M; 5 GB-month + $0.20/GB-month. Incoming WebSocket messages are billed 20:1. Key-value
`get/put/delete/list` are billed as SQLite rows (deletes count as writes, each `setAlarm` is one row written).

**Assumptions** (round of about 4.5 h): 2,592 score ops (stats ops would add proportionally); 144 golfer devices
plus 40 spectator sockets, about 660 socket connects including reconnects; about 1,300 identify/hello messages; 40
board viewers polling the HTTP view every 15 s while live (`Tournament.tsx`) = 43,200 board requests. GPS position
messages are excluded (they depend on sharing settings); if 144 devices shared every 30 s, add ≈77,800 messages
(≈3,900 billed requests). Per-op storage figures are from the bench counters above. Active time per op is from
quiet-machine burst throughput, pairs 3–4 (before ≈10 ms/op at ≈100 ops/s; after ≈3.3 ms/op at ≈305 ops/s). Board view ≈15 ms
each. Duration billed only while handlers run (hibernation API; no timers are added by this change).

| Per round (estimate) | Before | After | Free tier per day | Paid included per month |
|---|---|---|---|---|
| DO requests | ≈44,000 (board polls 43,200 + connects 660 + WS msgs 3,900/20) | ≈44,600 (+ up to ≈540 alarm invocations, one per 30 s while scoring) | 100,000 → ≈2 rounds/day | 1 M → ≈22 rounds/month, then $0.15/M |
| Rows written (scoring) | ≈9,100 (3.5/op) | ≈11,200 (4.1/op + ≈540 alarm sets) | 100,000 → ≈9–11 rounds/day | 50 M → ~4,500+ rounds |
| Rows read (scoring + concurrent board reads in the bench) | ≈35,000 (13.7/op) | ≈21,000 (8.1/op) | 5 M | 25 B |
| Duration, scoring | ≈26 s ≈ 3.3 GB-s | ≈8.6 s ≈ 1.1 GB-s | 13,000 GB-s | 400,000 GB-s |
| Duration, board polls | ≈650 s ≈ 83 GB-s | same | | |
| Storage written (bytes) | ≈476 MB | ≈11.6 MB | not billed per byte on SQLite | |
| Stored at end | ≈515 KB | ≈520 KB | 5 GB | 5 GB-month |
| Board HTTP egress | ≈4.5 GB (43,200 × 105 KB) | same | Workers have no egress fee | |

Reading it: on the SQLite backend, rows (not bytes) are billed, so this change is roughly neutral on the storage
bill: rows written +20%, rows read −40%, both far inside the allowances. Its gains are in latency, CPU/duration
(−67% per op) and the 40× drop in bytes written. A full-size round fits comfortably in the Paid allowances. On the
Free plan, the **request** count is the binding limit, and it is driven by spectator HTTP polling (≈98% of
requests), not by scoring. A versioned board cache or pushing board updates over the existing socket would be the
lever there. That is outside this brief.

## Tests
- `worker/store_unit_test.mjs` (pure, in-memory storage with real clone semantics): 38 passed, 0 failed. Faithful diff/apply
  (600-write fuzz including key order and `undefined`); journal vs checkpoint; private copies; restart
  materialization; bounded ring with no deletes; oversized change → checkpoint; no-op write writes nothing; crash
  after **each of 298 write steps** of a scripted round; failed write inside a live instance; ledger bound; old
  layout; crash mid-migration and resumption; kill switch; alarm arming (once per period, never postponing an
  earlier alarm); alarm fold; passthrough; `delete(state)`.
- `worker/store_round_test.mjs` (real GolfRound DO, real restarts via on-disk persistence): 26 passed, 0 failed (sections
  A/B/C above).
- `worker/fixtures/store_old_round_snapshot.json`: old-layout fixture captured from an aff8c17 build.
- `worker/delta_largefield_bench.mjs`: extended (storage counters, bytes, inbound bytes, HTTP request counts,
  `BENCH_BUNDLE`, `BENCH_STORE_BYTES`); scenarios and assertions unchanged.
- `worker/stage_a_gps_test.mts`: its in-memory fake storage now also implements the multi-key forms of
  `get/put/delete` that the real API has. A checkpoint is a two-key atomic put (`state` + `sjc`), which the
  single-key-only fake could not store. No assertion changed.
- No assertion in any existing test was changed.

### Gates (final code)
| Gate | Result |
|---|---|
| `bash run_all_tests.sh` | **4517 passed, 0 failed, 118 suites** (baseline 4453 / 116 + the 2 new suites: 38 + 26) |
| b1_scoring_sync / b1_outbox / b1_dclosure | 21/0, in suite, 34/0 |
| p0_tour_integrity | 76/0 |
| delta_unit / delta_broadcast / delta_largefield_bench | in suite / 34/0 / 14/0 (with its latency assertions) |
| a1_score_ops | 44/0 |
| ws_sv_integrity / ws_sv_stats | 43/0 / in suite |
| wslg_league_readiness | 36/0 |
| t3_tournament_largefield (WS-C) | 12/0 |
| ux live_scorecard_app | 107 passed, 0 failed |
| ux hole_parity (HP_PORT=9137) | 2099 passed, 0 failed |
| ux tournament_test (TN_PORT=9141) | 185 passed, 0 failed |
| ux p4_leagues (P4_PORT=9139) | 179 passed, 0 failed |
| ux score_ops_integrity | 70 passed, 0 failed |

One isolated miss: in one standalone b1_scoring_sync run at load ≈8, check 1 ("the score is in broadcast state")
failed. That check reads the state frame the instant the ack arrives. Three immediate re-runs and the full suite
passed (21/0). The ack and the broadcast are still sent in the same turn after the same awaited put, as before, so I
read it as a load-timing flake of the harness. It is worth watching.
Screenshots regenerated by the UX gates were reverted (no UI change).

## Limitations / follow-ups
- **Revision shards** (`cmv:<n>`, 32 shards) are now the largest per-op write (~3.9 KB late in a full round).
  Re-sharding changes the key mapping of live rounds, so it needs a lazy two-generation read. Left for the scoring
  owner.
- **Rollback to a pre-STORE build**: `state` is always the old layout, but a round that has not been checkpointed
  since its last writes (at most 30 s after its last write, if its alarm ran) holds up to 127 recent writes only in
  the journal, which an old build would not see. Procedure: set `STORE_JOURNAL=off` and let rounds load (or wait
  ≥30 s after play), then roll back. The data is never lost: redeploying this build replays it. Per-op ledger keys
  are not read by an old build, so a replay of an op from the last ~1,000 would get "conflict" via the revision gate
  instead of a dup ack. That is safe, but a different message.
- The `appliedOps` ledger bound is unchanged (1,000). Idempotent dup acks for older replays still rely on the
  revision gate, as before.
- Rows written per op rise from 3.5 to ≈4.1 (ledger eviction deletes past 1,000 ops, plus ≈1 alarm set per 30 s of
  play). That is negligible against the allowances, but it is not zero.
- The `cmv` pre-warm in the constructor still reads raw storage (not counted by the wrapper, once per wake).
- The in-memory materialized state adds one copy of the state (~85 KB to a few hundred KB) to the object's memory.
- The byte counts are JSON lengths, an approximation of the V8-serialized size actually stored.
- Old (legacy) app clients still get no broadcast speed-up (WS-DELTA's design); WS-C demonstrates that.
