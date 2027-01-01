# GS2 — Consolidated Review 6 (responds to "Consolidated Review Package 5")

**Production is unchanged since Package 5:** `0866fa9`, owner-authorized. **Nothing in this package is deployed.**

## 1. Exact SHAs and deployment reconciliation (memo §2)
| | SHA | Evidence |
|---|---|---|
| Production `stage-a-live-course` | **`0866fa9d53fdc6b1a93933f8b45d1f7851932076`** | Actions run **49916491288** success; Cloudflare **Version ID `074a9e36-8b83-42b2-bf1d-e7126ad07cd5`** (job log) |
| Production contains | dev `ec5c581` (code `f0fb8d3`, the Package 5 candidate); tree byte-identical | checked before push |
| Owner authorization | "deploy it so I can test on my phone", given in chat after Package 5 was delivered | merge message; `docs/GS2_DEPLOY_ROLLBACK.md` |
| Rollback baseline | **`0c42f26`** (run 49841288988), then `6031c64` | |
| Development `claude/cool-gates-flb7v7` | code tip **`3c3fbb2`**; the docs commit adding this file is on top | |

The reviewer was right that `0c42f26` was no longer production: it is 56 commits behind. Production moved because the owner authorized the deploy *after* Package 5 was written. No code was promoted without authorization.

Full write-up: `docs/review/GS2_PRODUCTION_RECONCILIATION_2026-12-16.md`. It also states what this sandbox cannot verify: the served HTML can't be fetched from here because the proxy blocks the host. The owner can confirm the active version in the Cloudflare dashboard.

Merge commits on dev since Package 5 (first-parent):

| SHA | Workstream |
|---|---|
| `cd60122` | RUNNER |
| `7f54d39` | CUPSTATS2 |
| `ca016e3` | TOUR4 |
| `1406d2d` | LGCID |
| `9045d95` | SV2 |
| `4ec0586` | STORE |
| `56e6c04` | TOUR4b |
| `6918274` | T6 |
| `c667e48` | CUP3 |

Integration fixes: `e3cc54d` and `3c3fbb2`.

## 2. Corrected regression runner (memo §5) — `docs/review/runner/`
- **Merge-marker guard:** runs first; any failure stops the runner before anything is built.
- **Bundles:** a `bundle` helper deletes the old bundle, builds it, and exits 1 on any esbuild error or empty output, so a stale bundle can't be used. All 25 build lines were converted, and leftover old-style lines also fail fast.
- **Pass rule:** a suite passes only if it exits 0, doesn't time out (`RUN_TIMEOUT`, 900 s), prints an "N passed, M failed" line, and has M = 0 and N > 0. "OK" or a checkmark in the output never counts as a pass. Exit 0 with failures reported is flagged as a harness defect. A missing test file fails.
- **Runner exit:** nonzero if any suite fails or no suite ran, and every bad suite is listed with its reason.
- **Self-test** `worker/runner_selftest.mjs` (181/0) runs a sandboxed copy of the runner through these cases:
  - compile failure with a stale bundle present
  - failing suite
  - crash before the summary
  - "0 failed" but exit 1
  - only OK output
  - failures with exit 0
  - malformed summary
  - zero assertions
  - missing file
  - hang
  - merge markers

  Mutation check: each of the 7 runner guarantees was broken in turn, and the self-test went red every time.
- **Deploy gate:** `.github/workflows/deploy.yml` now runs the full suite **before Build**, and a failure stops Build and Deploy.
  - It has not yet run on Actions; its first run is the next owner-authorized promotion.
  - `tsx`, which four `.mts` suites use, is unpinned (not in package.json).
- **Evidence the runner works:** on the combined tip it reported **two real integration failures** that the old output parsing would also have shown. It reported them with exit status, and they were fixed (§4).

## 3. Final-tip regression (dev `3c3fbb2`)
- `bash run_all_tests.sh`: **5164 passed, 0 failed, 126 suites, RESULT: PASS (exit 0)**. Package 5 was 4453/116.
- Running-app gates, run one at a time on the final build: **37 gates, all 0 failed**, plus a11y 47/0 (0 serious or critical).

  | Gate | Passed | Gate | Passed |
  |---|---|---|---|
  | hole_parity | 2099 | tournament_test | 186 |
  | cupops_recovery (CUP3 injection) | 125 | tournament_t6 | 169 |
  | score_ops_integrity | 70 | tournament_t5 | 120 |
  | cupstats_app | 137 | tournament_t3_shots | 43 |
  | cupstats2_app | 59 | p0_tour_shots | 39 |
  | score_validity_app | 42 | integrity3_gate_shots | 17 |
  | sv2_correction_app | 46 | p4_leagues | 179 |
  | cup_hub | 101 | wslg_sync_report | 10 |
  | cup_commish | 155 | lgcid_readiness_app | 20 |
  | rshared2_invite | 72 | lgcid_claimmap_app | 13 |
  | live_scorecard | 107 | p5_pace | 105 |
  | hist_entry | 77 | p3_course / p3b | 43 / 39 |
  | stats_fairway | 41 | rshared3_coursepicker | 86 |
  | scorecard_visual | 84 | b8 / b5 import | 28 / 11 |
  | mybag_dnd_edit | 107 | gs2_drawer parity / overlay | 150 / 72 |
  | b6_players / b3_entry | 30 / 9 | b4 / rshared hole experience | 9 / 4 |

## 4. Integration findings (caught when combining)
1. **TOUR4 × P0-TOUR test race (real, test-only).**
   - **Symptom:** under load, P0-TOUR's D2 assertion ("crash after the card write → pending") failed in 3 of 9 parallel runs.
   - **Cause:** TOUR4's alarm now finishes card-written corrections, and with `TOUR_RETRY_MS=250` it sometimes won the race.
   - **Fix:** a TEST_MODE-only hold (`__tourHoldCorrAlarm`) around D2. None of the 76 assertions were edited.
   - **Result:** 9 parallel runs at 76/0; tour4 101/0.
2. **CUP3 × SV2/CUPSTATS2 (test wire).** CUP3 refuses a rewrite without `basis` to a protected Cup cell (`upgrade-required`). Four test helpers (two worker suites, one running-app test) still used the old last-write-wins wire. They now send the fresh match revision, as every current client does. No assertion changed.
3. **LGCID × WS-SV league journey (test).** The scripted scoring socket scored a round and left without checking in, so LGCID correctly held filing as "a phone hasn't checked in". The script now sends its empty sync report, as the real app does.
4. **STORE × LGCID (GolfRound applyOp).** Kept STORE's single atomic put (state, `ao:<opId>` ledger key, shard) and added LGCID's `devSync` to the same put.
5. **T6 × LGCID (Round.tsx), SV2 × TOUR4 (TourManage):** import unions. The correction history line shows both the putts change and "finished automatically".

## 5. Failure-injection results (all green on the final tip)
| Area | Suite | Highlights |
|---|---|---|
| Cup identity (§3) | `p0cup_ops` 48/0; `ux/cupops_recovery` 125/0 | account switch while an IndexedDB transaction is open; stale button closures clicked mid-switch (`identity-mismatch`, nothing sent); dropped acks; quota and storage failures (refusals kept and retried); simulated old client with `basis` stripped (`upgrade-required`; can't overwrite a newer protected score; first-time writes still work) |
| Tournament (§4) | `tour4_integrity` 101/0; `p0_tour_integrity` 76/0 (unchanged) | real DO eviction (`ctx.abort`); hung, throwing and slow children; parent unavailable; duplicate and out-of-order acks; expired leases; concurrent DQ, withdrawal, suspension and corrections; exact audit-row counts and official versions. Each of the 4 fixes, reverted, turns the suite red. |
| Score/stat both ways (§6) | `ws_sv2_corrections` 84/0; `ux/sv2_correction_app` 46/0 | lower strokes, raise putts, both together, clear putts — everyday, outing, league, tournament R1/R2 and Cup; offline replay plus refusal on replay; group scorer vs golfer; finalized Cup, tournament and league corrections; Save & next with the server's answer held back |
| Storage (§7) | `store_unit` 38/0; `store_round` 26/0 | a crash after each of 298 write steps; crash mid-migration; real DO restarts; old-format round trip from a captured aff8c17 snapshot; acked ops survive restart; kill switch |
| Cup stats (§9) | `ws_cupstats2` 51/0; `ux/cupstats2_app` 59/0 | correction on two devices (same id, higher revision); deleted match withdrawn; abbreviated 5&4; pickups; changed assignment; seat rotation; guest vs account |
| League / consent (§10, §11) | `lgcid_readiness` 50/0; `lgcid_consent_routes` 28/0 | unknown vs stale vs clean phones; acknowledgement and audit; conflicts never overridable; interrupted purge then immediate re-consent (**real defect found and fixed**: the club kept the earlier period's marks); stale device after re-consent |

## 6. Storage optimization benchmark (memo §7) — `docs/review/storage/`
**Setup:** 144 golfers / 36 groups, 36 scoring sockets plus 40 spectators. Each "before" and "after" was run as a pair on a quiet host (load 2.3–4.1).

| | Before (aff8c17) | After (STORE) |
|---|---|---|
| Whole-field burst completion | 21.3–22.0 s (98–101 ops/s) | **6.9–7.3 s (298–313 ops/s)** |
| Burst end-to-end p50 / p95 / p99 | 1.6 / 2.3–2.7 / 2.4–3.5 s | **0.46–0.48 / 0.66–0.70 / 0.68–0.73 s** |
| Sustained end-to-end p95 | 21–23 ms | 18–22 ms |
| Sustained throughput | 22 ops/s (offered ≈24) | 22 ops/s |
| Bytes written per op | 183.6 KB | **4.5 KB** |
| Storage get calls per op | 13.65 | 8.07 |
| Rows written per op | 3.5 | 4.12 (ledger evictions plus an alarm set every ~30 s) |
| Network per op | 140 B in, ~13 KB out to 76 sockets | unchanged |

**Design.**
- `state` is a checkpoint in the old layout, plus a 128-slot journal ring. Each op appends one small diff, in the **same single put** as its revision shard, ledger key and `sconf`, so score and revision persist atomically.
- The ledger is one `ao:<opId>` key per op, still capped at 1,000. The old `appliedOps` map is migrated lazily, and old stored rounds are read as-is.
- Checkpoints happen by size, by count, or on the shared alarm within 30 s.
- Kill switch: `STORE_JOURNAL=off`.

**Estimated Cloudflare usage per 144-golfer round** (an estimate, against published allowances):
- About 44k DO requests, about 98% of them spectator board polls every 15 s. On the Free plan that is the binding limit, at roughly 2 such rounds a day.
- Rows written: about 9.1k before, 11.2k after. Rows read: about 35k before, 21k after.
- Scoring duration: about 3.3 GB-s before, 1.1 GB-s after.
- Bytes written: about 476 MB before, 11.6 MB after.
- Storage cost is roughly neutral, because SQLite bills rows, not bytes. The gains are in latency and CPU.

**Why 4.5 s and 84 ms differ.**
- The 4.5 s p95 (WS-C) scored all 2,592 holes closed-loop: every group sent its next score the instant it got an ack. Each op broadcast the full state, up to 85 KB, to 36 legacy sockets, and it ran on a loaded host.
- The 84 ms (WS-DELTA "before", sustained) was paced at 1 score per group per 1.5 s, over 3 holes, on a quiet host.
- The comparable saturation case is the bench's burst phase, above.
- WS-C's own test is still about 20 ops/s with a board p95 of about 3.5–3.9 s, because it uses legacy full-state sockets and its limit is the broadcast.
- Both benchmarks remain runnable for future reviews.

**Rollback note.** Up to 30 s of play can sit only in the journal. Set `STORE_JOURNAL=off`, or wait 30 s, before any rollback to a pre-STORE build.

## 7. Completed vs outstanding (by memo section)
**§3 P0-CUP (CUP3)**
- Done:
  - all 10 items;
  - display filtered by the current identity;
  - retry/discard re-validated;
  - account switch rebinds the seat, credential, optimistic state and permissions (`cupSeatBinding.ts`);
  - commissioner corrections go through the durable queue;
  - refusals that can't be stored are kept and retried;
  - an `unsaved` state that never shows as confirmed;
  - superseded scores show both values with Keep mine / Use saved;
  - protocol upgrade (`upgrade-required`, "Update the app to send these scores", queued scores replayed with a basis after reload).
- Outstanding:
  - installed builds older than P0-CUP show their own generic refusal (their op is kept);
  - `identity-mismatch` shows no toast.

**§4 P0-TOUR (TOUR4)**
- Done:
  - three real defects fixed: an unaudited correction could leak into a new official version; calls between parent and child could hang forever (now `TOUR_CALL_MS` 8 s); corrections needed the organizer to come back (the alarm now finishes card-written ones);
  - Discard for unwritten corrections, with a late-write guard.
- Outstanding:
  - eviction is injected at named points, not at random;
  - an intent-only correction stays for the organizer by design.

**§5 Runner:** done (§2). Outstanding:
- first Actions run;
- pin `tsx`.

**§6 Score/stat (SV2)**
- Done:
  - Save & next waits for the round's answer;
  - dock putts capped at strokes, with inline explanations;
  - committee correction putts field;
  - correction id includes putts.
- Outstanding:
  - desktop keyboard shortcuts aren't pre-checked (the server still refuses);
  - the committee form doesn't prefill.

**§7 Storage (STORE):** done (§6). Outstanding:
- re-sharding the `cmv:` revision shards (about 3.9 KB/op late in a round);
- one extra in-memory copy of state per round object.

**§8 Tournaments (T6)**
- Done:
  - name privacy on the event page, round API and series;
  - golfer concessions (own match, 10-minute withdraw, audited, committee override);
  - better-ball pairs brackets, capped at 32;
  - multi-round team events with official per-round snapshots;
  - live match line in the totals card;
  - spectator series;
  - course-management next steps;
  - WHS allowance table.
- Outstanding:
  - the live round socket still sends the full roster to anyone holding the code;
  - no foursomes match play;
  - the WHS values come from the agent's own knowledge — the **owner should confirm them before they're shown as "WHS recommended" in live events**.

**§9 Cup stats (CUPSTATS2)**
- Done:
  - deciding-hole cut;
  - conceded/picked-up holes contribute no stats;
  - no record without an own ball;
  - content-derived revisions;
  - withdrawal on definitive refusal;
  - seat/account/guest separation;
  - per-match Top points.
- Outstanding:
  - the Cup has no concession marker, so a pickup and a concession look the same in four-ball;
  - still behind `CUP_HISTORY` (off).

**§10 Leagues (LGCID)**
- Done:
  - readiness states confirmed / unsynced / unknown (stale) / incomplete / conflict;
  - stable per-install device id;
  - 10-minute freshness;
  - re-report on reconnect plus a 4-minute heartbeat;
  - acknowledgement audited as `readiness.unverified`;
  - conflicts never overridable;
  - honest copy.
- Outstanding:
  - the freshness window is a heuristic;
  - old-style messages carry no device id.

**§11 Catalog/consent (LGCID)**
- Done:
  - admin claimmap UI: provenance, typed identity confirmation, refuses verified or existing maps, `mapaudit` table;
  - consent epoch fix.
- Outstanding:
  - **Legends hole 8 unconfirmed;**
  - real-photo scorecard validation;
  - the admin's name is self-declared (shared admin key).
- Deferred: aerial, AutoMapper, ML, LiDAR, bulk OSM.

**§12 Physical acceptance:** `docs/GS2_IPHONE_ACCEPTANCE_PACKAGE.md` combines OWNER-4 H0a–H0e, Journey M and Journey N in one sitting, with everyday golf as the reference. No new broad redesign.

## 8. Remaining release blockers (for promoting this candidate)
1. Owner authorization. None given for this candidate.
2. The new deploy gate's first run on GitHub Actions. If it fails on the runner (time or tsx), it must be fixed before promotion.
3. Owner iPhone acceptance of the build already in production (PA is outstanding for H0a–H0e, M and N).
4. Owner confirmation of the WHS allowance table before tournament allowances are labelled "recommended". Tournaments remain test-env gated.
5. Owner decision on enabling `CUP_HISTORY`.
6. Rollback precaution for STORE (§6 rollback note), documented in `docs/GS2_DEPLOY_ROLLBACK.md` when promoted.
