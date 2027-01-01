# STORE2: rollback-safe round storage (journal off by default, base-bound replay, legacy ledger, verifiable drain)

Status: **committed in worktree 7c9ad76 (this status line in the follow-up commit); not merged/deployed.** No new Durable Object classes, no migrations,
no new services, no UI change (so no screenshots). It uses plain storage keys in the existing GolfRound and
CourseCatalog objects.

Read with `docs/review/storage/NOTES.md` (STORE). STORE2 replaces STORE's "Kill switch" paragraph and its
"Rollback to a pre-STORE build" limitation.

## The finding (independent review, P0)
The reviewer reproduced this against `worker/roundStore.ts` and GolfRound:
1. the pre-STORE checkpoint holds score 4;
2. the new build accepts 5 into the journal;
3. a premature rollback to the old build reads the old checkpoint (4);
4. the old build writes 6 at revision 3;
5. re-promotion replays the outstanding journal and restores **5 at revision 2** while the revision shard says 3.

Two more points:
- `STORE_JOURNAL=off` folded the journal only when an object loaded. It was not a global barrier.
- STORE deleted the legacy `appliedOps` ledger after migration, and the old build does not read `ao:` keys, so a
  downgrade lost dedup.

I reproduced the 5-step scenario myself before changing anything. It is now test A of
`worker/store_rollback_test.mjs`, run against the real 0866fa9 build.

## Design decisions (and why)
| Decision | Why |
|---|---|
| **Journal OFF by default.** Only `STORE_JOURNAL="on"` (exact, case-insensitive) enables it. Anything else, including unset, runs the **legacy layout**. | Production must not run the new storage mode until the rollback path is established and the owner enables it. In legacy mode the new build writes exactly the pre-STORE layout: `state` rewritten whole on every write, and `appliedOps` rewritten and pruned with the old `pruneApplied` rule. GolfRound's per-op ledger calls (`ao:<id>`) are translated to that map inside the storage layer. |
| **Base-bound journal records.** Each record is `{s, c, h, o, …}`. `c` is the checkpoint sequence it was written on top of. `h` is a content hash (2×53-bit cyrb53 plus JSON length) of that checkpoint `state`. Replay applies a record only when `s` is the next sequence, `c === sjc`, and `h` equals the hash of the `state` actually stored. | A pre-STORE build rewrites `state` but never touches `sjc` or the journal. It may even keep unknown fields, so a marker inside `state` would survive and prove nothing. A content hash of the checkpoint cannot match after any foreign rewrite, so a stale journal can never overwrite a newer write. Equal content means the replay is still correct. Records without `c`/`h` (STORE's format, never deployed) are refused. |
| **Refusal is safe and loud.** Refused records go to `sjq` (forensics only, never replayed). In the same atomic put, a checkpoint moves `sjc` past every stored record. | A refused slot can then never become "next" again, even by sequence number. The newer write (the old build's 6) stands. |
| **Legacy ledger kept.** The `appliedOps` map is never deleted in journal mode. It is rewritten as a bounded mirror (same cap and pruning rule) at every idle checkpoint, not per op. | An old build taking over still deduplicates. The cost is one ≤136 KB write per idle checkpoint (at most one per 30 s of play) instead of per op. |
| **Idle checkpoint is guaranteed by the object's own alarm.** Any journal or ledger write arms the alarm for ≤30 s ahead, set in the same synchronous turn as the put. The facade's `setAlarm`/`deleteAlarm` (GolfRound position sweep, tournament retries) cannot move it later while the journal is dirty. A failed idle checkpoint re-arms it 5 s later. | A dormant, hibernated or evicted object folds itself back to a complete legacy image (`state` + `appliedOps`) without any request. The checkpoint itself is one atomic put. |
| **Release registry + drain = the global barrier.** Before its first journal-layout write, a round registers its code in the course catalog (`storereg:<code>`) and persists `sreg`. Until both succeed it keeps writing the legacy layout. The admin drain (legacy deployments only) folds each registered round, **verifies the raw keys**, and only then deregisters it. | Durable Objects cannot be enumerated. The registry is a superset of every round that may hold non-legacy data. "Registry empty on a legacy deployment" is a verifiable safe-to-roll-back condition. The drain refuses (409) while the deployment is in journal mode, and each round's fold refuses in journal mode, so "journal writes disabled" is checked twice. |
| **Legacy fold is crash-safe at every step.** (1) One atomic put: materialized `state`, merged ledger map, quarantine, and an `sjc` cover. (2) Delete `sj:`/`ao:` keys. (3) Delete `sjc`/`sreg` last. | A crash anywhere repeats an idempotent fold. Tested by killing after every write step, in pure tests and on the real DO. |

Per-op cost in journal mode is unchanged from STORE apart from one fewer storage read per op: ledger lookups are
now served from memory, loaded once per wake. The hash costs one `JSON.stringify` of the state per checkpoint period
(at most one per 128 ops) and on load.

### Keys (GolfRound storage)
| Key | Legacy mode (default) | Journal mode |
|---|---|---|
| `state` | whole state, every write (pre-STORE) | checkpoint (same layout) |
| `appliedOps` | ledger map, every ledger write, pruned like `pruneApplied` | legacy mirror, rewritten at idle checkpoints |
| `ao:<opId>` | never written (folded into `appliedOps` and deleted on load) | one record per op, newest 1,000 |
| `sj:000..127`, `sjc` | never written (folded and deleted on load) | journal ring, base-bound; checkpoint sequence |
| `sreg` | deleted on load | round is in the release registry |
| `sjq` | written only if a stale journal was refused | same |
| `cmv:<n>`, `sconf`, everything else | unchanged | unchanged |

Catalog storage gains `storereg:<CODE>` keys (key-value API of the existing CourseCatalog object).

## Safe release and rollback plan
Generated values in commands: `$HOST` is the Worker's host, and `$ADMIN_KEY` is the dashboard secret already used by
`/api/admin/*`. `STORE_JOURNAL` is a dashboard-managed variable (`keep_vars: true` in `wrangler.jsonc`).
Changing it creates a new deployment, and every Durable Object restarts on the new environment. Make mode changes at
100% of traffic, not as a percentage-based gradual deployment, so that no round alternates between modes.

### 0. Release this build (journal OFF). Owner-authorized deploy only.
1. Deploy with `STORE_JOURNAL` **absent**. Production then writes the exact pre-STORE layout.
2. Verify: `curl -s -H "x-admin-key: $ADMIN_KEY" https://$HOST/api/admin/store-status` →
   `{"mode":"legacy","registered":0,"safeToRollback":true}`.
3. Rolling back from here to 0866fa9 needs no preparation: the layout is the old one (tests B3, D3).

### 1. Enable the journal. A separate, explicit owner decision; recommended on the dev/test environment first.
1. Confirm step 0 is live and green.
2. Dashboard → Worker → Settings → Variables: add `STORE_JOURNAL` = `on`. This deploys a new version.
3. Verify: `store-status` → `"mode":"journal"`. After a round has scored, run
   `curl -s -H "x-admin-key: $ADMIN_KEY" "https://$HOST/api/admin/store-round?code=<CODE>"`. Expect
   `status.mode = "journal"` and `sreg: true`, and expect `registered` in `store-status` to grow.

### 2. Disable the journal (kill switch). Keeps this code and returns every round to the legacy layout.
1. Dashboard: delete `STORE_JOURNAL` (or set any value other than `on`). Every object restarts in legacy mode and
   folds itself when it next loads. An object with a pending journal is woken by its own alarm within about 30 s
   and folds.
2. **Drain (the barrier):**
   `curl -s -X POST -H "x-admin-key: $ADMIN_KEY" -H "content-type: application/json" -d '{"limit":500}' https://$HOST/api/admin/store-drain`.
   Repeat until the response has `"remaining":0` and `"failures":[]`. Each visited round is folded, its raw keys are
   checked for no `sj:`/`ao:`/`sjc`/`sreg`, and only then is it removed from the registry.
   - A 409 `journal-enabled` response means the legacy deployment is not live yet. Wait, then retry.
   - A failure entry names the round and its layout. Rerun the drain; folds are idempotent.
3. **Verify:** `store-status` → `{"mode":"legacy","registered":0,"safeToRollback":true}`.

### 3. Roll back to a pre-STORE build (e.g. 0866fa9)
1. **Only after step 2 shows `safeToRollback: true`.** Never roll back while it says `false`.
2. Roll back the code. The old build reads `state` and `appliedOps` exactly as before. Every acknowledged score is
   there with matching revision metadata, retries of earlier ops are dup acks, and unresolved conflicts replay and
   resolve (tests B3, C2, D3). The only leftover key is `sjq`, if a refusal ever happened; every build ignores it.
3. To return later: deploy this build with `STORE_JOURNAL` **absent** first (step 0; nothing to migrate). Enable
   again (step 1) only after verifying that.

### Emergency rollback without the drain (runbook violated)
- **What stays safe:**
  - Any round idle for more than about 30 s before the rollback has already been folded by its alarm (test C: the
    old build sees everything and still dedups).
  - Re-promotion never resurrects stale data. If the old build rewrote a round's `state`, the outstanding journal is
    refused and quarantined (test A: ends at 6 / rev 3, never 5).
- **What is lost:** for rounds written in the last ≤30 s, the old build does not see those journaled writes. If the
  old build then writes that round, they stay out of the live state and survive only in `sjq` for manual recovery.
  The revision shards still carry their revisions, so a later edit by a client holding the newer revision still wins
  correctly (test A4). This is why step 2 is mandatory.

## Requirements → evidence
| Requirement | Evidence |
|---|---|
| The exact 5-step scenario ends at 6/rev3 or refuses safely, never 5 | rollback test **A**, against the real 0866fa9 build: 6/rev 3 in state, mirror and shard; the stale record is in `sjq`; scoring continues at rev 4 and survives a restart. Also unit §6 with the old write rule. |
| Journal default OFF | `journalEnabled()` (`STORE_JOURNAL === "on"` only). The whole existing suite and every UX gate now run the legacy layout. Unit §6: legacy writes equal the pre-STORE write rule key for key (state, `appliedOps` incl. key order, other keys) over 120 writes, with no `sj:`/`ao:`/marker keys. |
| Legacy-readable ledger / old build still dedups | Mirror at idle checkpoint (unit §4, §6). Rollback test B3: a dropped-ack retry from the journal era is a dup ack on the old build; journal-era and old conflicts replay as conflicts; "Use theirs" works on the old build and stays resolved after re-upgrade (B4). C2: dedup on a dormant round without a drain. |
| Checkpoint-on-alarm/hibernate guarantee; dormant rounds; delayed alarms | Unit §6: ledger-only writes arm the alarm, later `setAlarm` is clamped, `deleteAlarm` keeps the deadline, a failed checkpoint re-arms. Rollback test C: a runtime goes away with 10 journal records and the mirror behind; a fresh runtime never touches the round, and its alarm folds it. Delayed or missed alarms: the drain does not depend on alarms (B2), and the base check (A) makes a late fold harmless. |
| Interrupted checkpoints / kill after each write | Unit §3 (crash after each of the scripted round's write steps, now with base-bound records), unit §6 (legacy fold: crash after each of its write steps → always the complete legacy image), rollback test D1 (idle checkpoint put fails on the real DO; journal intact) and D2 (load-time legacy fold killed after 0, 1, 2 writes on successive deployments; ends clean, every acked score present, old build verifies D3). |
| Disabling journal writes is a real, verifiable step | `store-status` reports the deployment mode. The drain refuses (409) in journal mode, each round's fold refuses in journal mode and returns its raw layout, and deregistration happens only after a raw-key check (B2). |
| Continued scoring across upgrade → downgrade → re-upgrade; active rounds; dropped acks and retries; unresolved conflicts | Rollback test B. Phases: old build (12 scores and a conflict) → journal on (18 scores, 3 corrections, a dropped ack, a second conflict, 22 outstanding records) → legacy deployment and drain → **real old build** (all 31 acked scores verified, plus 19 more scores, a correction and a dropped ack) → journal on (all 50 verified, retries are dup acks, conflict states kept, 4 more) → restart (all 54 verified). "Verified" means the score value, the state's revision mirror and the authoritative `cmv` shard revision (a non-mutating probe) all equal what the client was acknowledged. |
| Every acknowledged score survives with matching revision metadata | `verifyAll` in every phase of B, C and D (0 misses). |

## Tests
- `worker/store_rollback_test.mjs` (**new**, 42 passed / 0 failed). It runs the real pre-STORE build (bundled from
  `worker/fixtures/prestore_0866fa9/`, the 51 source files of 0866fa9's worker bundle, byte-identical to git
  history, so no new git objects) and the current build against one miniflare persistence directory. Scenarios
  A–D are described above.
- `worker/store_unit_test.mjs`: 57 passed / 0 failed (was 38). The new §6 covers base-bound replay and the
  reviewer's scenario, legacy-layout equivalence, the fold under crash at every step, the alarm guarantee, and
  registration gating.
- `worker/store_round_test.mjs`: 26 / 0. It now binds `STORE_JOURNAL=on`, since the default is legacy.
- **Assertions corrected** (they validated the defective behaviour):
  1. store_round_test, "the old ledger was migrated lazily to per-op keys (old map deleted after the copy)". Deleting
     `appliedOps` is exactly what broke old-build dedup. It now asserts the map is kept, new ops have their own keys,
     and the round is registered.
  2. store_unit_test §4: the three migration assertions (copy in chunks, crash mid-migration, "old map deleted
     last"). They are replaced by "old map kept as-is; mirror refreshed at the idle checkpoint; cap evicts oldest by
     ts".
  3. store_unit_test §5, the kill-switch assertion. It accepted a fold that left journal keys and an `sjc` marker
     behind. Legacy mode now removes them, giving the exact old layout.
- `worker/delta_largefield_bench.mjs`: new knob `BENCH_STORE_JOURNAL=on`. Scenarios and assertions are unchanged.
  The suite's bench run now exercises the legacy default.
- Runner: one bundle line (`prestore_bundle.mjs`) and one `run` line.

### Gates (final code)
| Gate | Result |
|---|---|
| `bash run_all_tests.sh` | **5226 passed, 0 failed, 127 suites** (baseline 5164 / 126, plus the new suite at 42 and +19 in store_unit) |
| store_unit / store_round / **store_rollback** | 57/0, 26/0, **42/0** |
| WS-DELTA bench (in the suite, legacy default, with its latency assertions) | passed |
| ux hole_parity (HP_PORT=9157) | **2099 passed, 0 failed** |
| ux score_ops_integrity | **70 passed, 0 failed** (legacy default); 70 passed, 0 failed again with `STORE_JOURNAL=on` (temporary copy, not committed) |
| ux cupops_recovery (CR_PORT=8977) | **125 passed, 0 failed** |
| ux live_scorecard_app | **107 passed, 0 failed** (legacy default); 107 passed, 0 failed again with `STORE_JOURNAL=on` (temporary copy) |

The UX gates run the default (legacy) mode, which is what production will run. The extra journal-mode runs of
score_ops_integrity and live_scorecard show the enable path also keeps the running app correct. Screenshots
regenerated by the UX gates were reverted (no UI change).

## Benchmark (144 golfers / 36 groups, `worker/delta_largefield_bench.mjs`, same scenarios as STORE and WS-DELTA)
These are three builds on the same harness, run back to back in two interleaved pairs. Load average was 5.5–5.6 at
the start of each pair (other agents' suites were running), so absolute numbers are noisy: compare within a pair.
"Pre-STORE" is the real 0866fa9 bundle (no storage counters). Raw JSON and logs are in
`docs/review/storage2/bench/`. Every run passed the bench's correctness checks (12/12).

| Measure | Journal on p1 | Legacy default p1 | Pre-STORE p1 | Journal on p2 | Legacy default p2 | Pre-STORE p2 |
|---|---|---|---|---|---|---|
| **Whole-field burst completion (2,160 ops)** | **7.2 s** | 10.6 s | 26.3 s | **9.0 s** | 10.0 s | 24.5 s |
| Burst throughput (ops/s) | **299** | 204 | 82 | **240** | 216 | 88 |
| Burst end to end p50 / p95 / p99 (ms) | 476 / 697 / 738 | 716 / 1099 / 1260 | 1745 / 3076 / 3423 | 612 / 1000 / 1121 | 682 / 1043 / 1176 | 1774 / 2697 / 3180 |
| Burst ack p50 / p95 / p99 (ms) | 402 / 592 / 645 | 621 / 965 / 1088 | 1468 / 2708 / 3280 | 497 / 896 / 995 | 571 / 880 / 1007 | 1414 / 2497 / 2925 |
| Sustained end to end p50 / p95 / p99 (ms) | 8 / 19 / 123 | 9 / 51 / 153 | 14 / 83 / 190 | 12 / 28 / 43 | 9 / 35 / 60 | 11 / 23 / 31 |
| Storm: snapshot to 76 sockets p50 / p95 (ms) | 164 / 257 | 194 / 282 | 176 / 262 | 181 / 239 | 260 / 326 | 268 / 399 |
| Storage get calls per op (burst) | 7.01 | 7.01 | n/a | 7.01 | 7.01 | n/a |

Storage writes, counted at the storage API (byte runs, `BENCH_STORE_BYTES=1`):

| Per op | Journal on | Legacy default | STORE (journal, previous NOTES) |
|---|---|---|---|
| Bytes written, sustained / burst | **1.25 KB / 5.2 KB** | 63.9 KB / 207.6 KB | 1.2 KB / 5.1 KB |
| Written by kind, burst | cmv 8.5 MB, state checkpoints 1.36 MB, sj 0.48 MB, ao 0.30 MB, **appliedOps mirror 0.14 MB** | state 161 MB, appliedOps 278 MB, cmv 8.5 MB | cmv 8.5 MB, state 1.3 MB, sj 0.39 MB, ao 0.30 MB |
| Put keys / delete keys (burst) | 3.51 / 0.74 | 3.50 / 0 | 3.51 / 0.61 |
| Get calls (burst) | 7.01 | 7.01 | 8.01 |

Reading it:
- **Journal on keeps STORE's performance.** Burst in 7.2–9.0 s (STORE measured 6.9–7.3 s on a quieter machine,
  10.1–10.4 s at load 6–13), and 5.2 KB written per op. The legacy mirror adds about 0.14 MB per round; ledger
  lookups from memory save one read per op.
- **Legacy default writes exactly the pre-STORE pattern**: the same keys, the same bytes, 207.6 KB per op in the
  burst, which is STORE's "before" figure. It is faster than the real pre-STORE build (204–216 vs 82–88 ops/s)
  because it serves `state` and the ledger from memory instead of reading and deserializing ~220 KB per op. The
  write pattern, which is what a rollback depends on, is the baseline. CPU is better than the baseline, never worse.
- The pre-STORE build is slower here than in STORE's quiet pairs (24.5–26.3 s vs 21.3–22.0 s), consistent with the
  higher load.

Re-run:
```
npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
npx esbuild src/lib/roundDelta.ts --bundle --format=esm --outfile=rounddelta_bundle.mjs
npx esbuild worker/fixtures/prestore_0866fa9/worker/index.ts --bundle --format=esm --outfile=prestore_bundle.mjs
BENCH_STORE_JOURNAL=on BENCH_ASSERT=0 BENCH_JSON=on.json node worker/delta_largefield_bench.mjs
BENCH_ASSERT=0 BENCH_JSON=legacy.json node worker/delta_largefield_bench.mjs
BENCH_BUNDLE=prestore_bundle.mjs BENCH_ASSERT=0 BENCH_JSON=prestore.json node worker/delta_largefield_bench.mjs
# add BENCH_STORE_BYTES=1 for the byte counters
```
Regenerating the fixture: for each non-node_modules input in the metafile of a 0866fa9 worker bundle, run
`git show 0866fa9:greenside/<path> > worker/fixtures/prestore_0866fa9/<path>`.

## Files changed
- `worker/roundStore.ts`: the storage layer rewritten around two modes. The pure helpers (diff, apply, copy) are
  unchanged.
- `worker/storeRelease.ts` (**new**): registry client, catalog routes, and the admin status/drain/round routes.
- `worker/GolfRound.ts`, tagged STORE2: an import, the constructor options (`journal` from `STORE_JOURNAL === "on"`,
  `register`, test-only `STORE_IDLE_MS` / `STORE_CRASH_AFTER`), and a worker-internal `/__store-release` route on
  the `do` host. It is never forwarded publicly, because the public round forward only passes the bare path and
  `/connect`.
- `worker/CourseCatalog.ts`: an import and one dispatch line, tagged STORE2.
- `worker/index.ts`: an import and one line inside the existing `/api/admin/` gate, after the admin-key check.
- `worker/store_rollback_test.mjs` (new), `worker/store_unit_test.mjs`, `worker/store_round_test.mjs`,
  `worker/delta_largefield_bench.mjs`, `run_all_tests.sh`.
- `worker/fixtures/prestore_0866fa9/**` (new; 0866fa9 source plus a README).
- `docs/review/storage2/NOTES.md`, `docs/review/storage2/bench/*`.

## Limitations
- **Emergency rollback without the drain** can hide the last ≤30 s of journaled writes from the old build, and they
  are refused, not merged, if the old build then rewrites that round (see the plan). Cell-level salvage of refused
  records (using the revision shards) is possible but not implemented. The records are kept in `sjq` for manual
  recovery.
- **Alarm atomicity:** the idle alarm is set in the same synchronous turn as the put. That relies on the runtime
  committing them together (workerd's write coalescing). If a process died between the two, the round would rely on
  its next wake or on the drain, which does not depend on alarms. Nothing could be resurrected, because of the base
  check.
- **Registry** lives in the single global CourseCatalog object: one write per round, once (in journal mode only). If
  the catalog is unreachable, rounds stay in the legacy layout, which is safe but slower. A drain pass visits at most
  500 rounds per call.
- **Hash:** a non-cryptographic 2×53-bit hash plus length. Hash equality is the intended notion (equal content means
  a valid replay). An accidental collision with a different old-build rewrite is negligible but not impossible.
- **Legacy mode is not byte-for-byte CPU-identical** to 0866fa9. It reads from memory, and the written data is
  identical. The ledger (≤1,000 records) is held in memory in both modes.
- `sjq` persists after a refusal (ignored by every build; at most one ring's worth of records).
- The fixture adds 1.46 MB of source text to the tree (git objects already exist in history).
- Benchmarks ran at load 4–6 on a shared machine; no quiet pair this time.

## For review (premium bar)
No UI surface is touched by this workstream (storage, admin endpoints, tests), so there are no screens to inspect,
no render times to measure and no screenshots. Back-end observations:
- (a) Redundancy: GolfRound still carries `pruneApplied` / `commitApplied` (unused since STORE; the storage layer
  now owns the ledger rule). They are left in place to keep the hotspot diff minimal, but are candidates for
  removal.
- (b) Slow paths: none new. In the legacy default, a whole-field burst runs at about 200 ops/s (≈1 s end to end
  p95). That is better than the deployed build (~85 ops/s, ≈2.7–3.1 s) but slower than journal mode (≈0.7–1.0 s).
  Enabling the journal is the lever, once the owner authorizes it per the plan.
