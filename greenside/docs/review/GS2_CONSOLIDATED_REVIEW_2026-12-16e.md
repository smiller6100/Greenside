# GS2 — Consolidated Review 5: eight Package-4 workstreams (P0-CUP, P0-TOUR, SV, DELTA, T5, CUPSTATS, CID, LG)

Responds to "GS2 — Consolidated Review Package 4" (ChatGPT). **Nothing in this package is deployed.**
Production promotion was not approved and has not happened.

## 1. Reconciliation
| | SHA | Notes |
|---|---|---|
| Production (`stage-a-live-course`) | `0c42f26` | promotes dev `8a51f87` (OWNER-4 quick fixes); Actions run 49841288988 success. Unchanged since package 4. |
| Rollback target for production | `6031c64` | run 49828648937 success |
| Rollback baseline if this candidate is ever promoted | `0c42f26` | per memo §12 |
| Development (release candidate) | `claude/cool-gates-flb7v7`, code tip **`f0fb8d3`**; the docs commit adding this file sits on top (docs only) | all eight workstreams merged and tested together |

Merge commits on dev, in order (first-parent from `effa842`):
`acfc2f3` WS-SV · `2df90cf` WS-T5 · `22f1c7d` WS-CID · `8231892` WS-LG · `608516e` P0-TOUR · `80627cc` WS-CUPSTATS ·
`5ac7371` P0-CUP · `f0fb8d3` WS-DELTA.

Documentation reconciliation (memo §11; WS-LG):
- The register no longer names `fcf7044` as production.
- Every capability is restated in the seven states; PA is set only by the owner.
- `GSS_REQUIREMENTS_REGISTER.md` was moved to the seven states.
- The review NOTES status lines were checked against git ancestry (tournament2 now records merge `b2de694`).
- The owner checklist's stale "LIVE: fcf7044" header was corrected.

## 2. Workstreams (memo section → evidence → what changed)
| WS | Memo | Evidence | Summary |
|---|---|---|---|
| **P0-CUP** Cup op recovery | §2 | `docs/review/cupops2/` (10 shots) | **Defect 1 fixed:** retry now stores the replacement and deletes the original in one IndexedDB transaction (`outbox.replaceOp`). If storage fails, the original is removed only after an `ok` ack. If both storage and send fail, the result is `failed-send` and the original survives refresh. **Defect 2 fixed:** each op records its context (account, seat, credential fingerprint, commissioner-token fingerprint, Cup). The current identity is re-read before every send (first send, replay, retry, background flush) and after the IndexedDB await. An op queued under another account or seat is held and never sent. **Outcomes:** `sent / durable / held / acked / rejected / failed-storage / failed-send`. **Permanent idempotence:** a per-match `rev` plus a never-evicted `crev:<match>` per-cell record (revision, author, seq). An op with `basis` that missed a newer write is refused `superseded` with the stored value; an equal value is acked `same`. Old clients without `basis` keep last-write-wins. New refusals: `seat-retired`, `credential-revoked`. **Global visibility:** an unresolved-ops indicator on Home and on the Cup home, listed by Cup and match, opens that match's scorecard. A background sender with a per-Cup lock across tabs. |
| **P0-TOUR** Tournament distributed state | §3 | `docs/review/integrity4/` (4 shots, failure-injection matrix) | **Projection apply:** projection plus state now go in one `put`, with an applied-version marker. A lagging state is rebuilt from the stored payload before any ack, and `persisted:false` is never acked. **Scoring path:** `applyOp` and the legacy writes run the gate first, then reload the state and re-check player, `canEditWho` and live identity against it. **Leases:** a lease starts at the earlier of request time and the parent's issue time; a late permissive answer can't grant an expired lease. Restrictive-wins and pending visibility are unchanged. **Completion:** an orphaned completion is rolled back by the alarm alone. **Corrections:** commissioner corrections use an id: intent, then card plus marker in one put, then record plus audit plus `corrIds` in one save. A retry resumes and keeps the original "from"; a replay creates no new version. They appear in the staff view as "Correction not finished … Finish now". The test-only crash points cover every durable write. |
| **WS-SV** Score/stat integrity | §4 | `docs/review/scorevalid/` (20 shots) | **Shared rule** (`src/lib/statValidity.ts`, used by client and server): putts ≤ strokes; unknown is not 0; 0 putts is real. **Server refusals:** `putts-exceed` and `strokes-below-putts`, each carrying both values, in GolfRound (everyday, outing, league, tournament, op and legacy messages), CupEvent, league filing (`stats_unresolved`), tournament corrections (round 1 and later rounds, with optional `putts`) and historical/imported records (`stats-invalid`). **Existing bad data** is flagged "unresolved" (dashed red cell plus fix prompt), never rewritten, and left out of every derived stat (GIR, putting, 1- and 3-putts, scrambling, fairways). Strokes still count to the score. **Editor:** offers "Set putts to N / Clear putts / Keep strokes". **Permission split outside the Cup:** GolfRound `statBy`; a group scorer can't change a stat the golfer or an organizer entered (`stat-owner`). **Tests:** the defect-encoding assertions in `a1_score_ops` and `score_ops_integrity` were corrected (3 strokes with 4 putts is now refused). **Fixed along the way:** historical hole-by-hole entry was dropping putts and fairways. |
| **WS-DELTA** GolfRound broadcasts | §7 | `docs/review/delta/` (NOTES and bench JSON) | **Deltas:** versioned frames (+1 each; base `Date.now()` per instance) carrying only changed fields. **Recovery:** the client detects a gap and asks for a `snapshot`; reconnect always gets a snapshot. **Old clients:** opt-in via `?caps=delta` or `hello`; clients that don't opt in get the unchanged full `state` frame, uncoalesced. **Coalescing:** at most one flush per 15 ms; acks are never delayed. Snapshot requests are rate-limited to 1 per second per socket. **Benchmark:** see §5. |
| **WS-T5** Tournaments T3–T5 | §7 | `docs/review/tournament3/` (39 shots) | **Pairings:** manual board (swap, move, new group, drag on desktop, lock; redraw respects locks; audited; refuses scored golfers). **Shotgun:** Next/Previous wrap past 18 in play order. **Match play knockout** as a real Setup format: seeding (handicap, entry, random, manual), byes, stale-bracket guard. Decided from the golfers' own cards, with early close (5&4), concessions, extra holes and committee rulings. Winners advance through child rounds. **Teams:** better ball, aggregate and scramble with WHS allowances. **Series:** flight-specific standings; guest series pass stored as a salted hash only. **Spectators:** revocable link `#/watch/<org>/<key>` (hash stored, no event code in the URL); names as initials unless the golfer consents. **Clubhouse TV:** per-event opt-in, reusing the pace TV key. **Course management:** a Tournaments panel. |
| **WS-CUPSTATS** Cup personal stats | §6 | `docs/review/cupstats/` (17 shots) | **Export:** server endpoint `POST /api/cup/<code>/history` returns only the caller's own records (seat credential or account). It is **off unless `CUP_HISTORY=on`** (or `TEST_MODE`), so owner acceptance comes before release. **What counts:** singles and four-ball give individual stats from the golfer's own ball; foursomes and scramble are History participation only. Only played holes count (4&3 means 15 holes). Each record has a canonical id `CUP-<cup>-<match>` and is deduped by revision. **Handicap:** Cup rounds never count toward handicap or personal bests. **Screens:** match-complete sheet, Cup final summary, and commissioner pairing rows with handicaps and status. |
| **WS-CID** Course/layout identity plus consent | §9, §10 | `docs/review/courseid/` | **Map key:** `cid:<catalogId>` (plus `/n:<nine>+<nine>` for composed nines), stable across renames and long names. The server validates every claimed id (exists, within 5 km, nines exist). **Legacy maps:** migration copies one earlier map only when unambiguous, otherwise the map is hidden. The admin route `claimmap` assigns it explicitly and never overwrites. **Consent:** a withdrawal counter is bumped atomically with the share removal. Every stamp is re-checked under the lock (score, GPS and Cup). An interrupted purge stays pending and completes on retry or read. Club withdrawal markers refuse late contacts and sightings (410), and TV number assignment drops withdrawn rounds. Board, TV and reports drop rounds withdrawn mid-read. A stale op can't recreate withdrawn data. Aerial, AutoMapper, ML, LiDAR and bulk OSM were **not started** (deferred). |
| **WS-LG** Leagues plus docs | §8, §11 | `docs/review/leagues3/` (2 shots) | **Server-side readiness check** per golfer before filing: every hole recorded on the round's authoritative card; no unresolved conflict; no other phone reporting unsynced scores (new per-device `syncReport` → `devSync`, 12 h expiry). A golfer who isn't ready isn't filed, and each one is listed with a reason (409 `card_not_ready`). An admin can "file anyway" for an unfinished card or one still on another phone, with an audited reason. Conflicts can never be overridden. **Docs:** see §1. |

## 3. Integration findings (caught when combining)
1. **WS-SV × P0-TOUR, commissioner corrections.**
   - **Overlap:** SV added an optional `putts` to corrections; P0-TOUR rebuilt corrections as intent → card + marker → record.
   - **Resolution:** the intent and card marker now carry `putts`; the audit records `puttsFrom/puttsTo`; the child `correct` path passes putts. Round 1 refuses a strokes-below-putts correction before any intent is stored. A later-round refusal drops the intent, since nothing was written, so it never shows as "not finished".
   - **Other files:** `writeLegacyCellLocked` keeps SV's "mutate may return false" contract and adds P0-TOUR's `extra` and `authz`. The legacy score and stat messages carry both SV's validity check and P0-TOUR's re-check after the gate. The route field list is the union, including `putts`, `correctionId` and T5's match fields.
2. **WS-SV × P0-CUP (CupEvent score path):** a stale (superseded) op is answered first, then the strokes-below-putts check runs.
3. **WS-SV × WS-LG (league filing):** both checks run. The SV unresolved-stats refusal comes first, then readiness per golfer.
4. **WS-DELTA × all GolfRound edits** (SV, P0-TOUR, LG, CID): import union only. All delta hooks are in `broadcast()`, connect, and `hello`/`snapshot` routing.
5. **Recurring flake (noted by four agents, not reproduced on the final tip):** `hole_parity` "WS-A2 fill … 844x390", `Invalid LngLat (NaN…)`, under load average ~12 on 4 cores. The untouched baseline `effa842` failed the same way under the same load. It did not occur on the final tip (2099/0, run alone). It stays listed as an open item rather than dismissed.

## 4. Final-tip results (dev `f0fb8d3`)
- `bash run_all_tests.sh` (merge-marker check first): **4453 passed, 0 failed, 116 suites** (package 4: 3755 / 101).
- Running-app gates (real backend), run one at a time: all 32 gates 0 failed, plus a11y 47/0 (0 serious or critical violations).

  | Gate | Passed |
  |---|---|
  | hole_parity | 2099 |
  | score_ops_integrity (failure injection) | 70 |
  | cupops_recovery (P0-CUP failure injection) | 71 |
  | cupstats_app | 137 |
  | score_validity_app | 42 |
  | cup_hub | 101 |
  | cup_commish | 155 |
  | rshared2_invite | 72 |
  | live_scorecard | 107 |
  | tournament | 185 |
  | tournament_t5 | 120 |
  | tournament_t3_shots | 43 |
  | integrity3_gate_shots | 17 |
  | p0_tour_shots | 22 |
  | p4_leagues | 179 |
  | wslg_sync_report | 10 |
  | p5_pace | 105 |
  | p3_course | 43 |
  | p3b_course_geometry | 39 |
  | rshared3_coursepicker | 86 |
  | b8_import_course | 28 |
  | b5_import | 11 |
  | hist_entry | 77 |
  | stats_fairway | 41 |
  | scorecard_visual | 84 |
  | mybag_dnd_edit | 107 |
  | gs2_drawer_parity | 150 |
  | gs2_drawer_overlay | 72 |
  | b6_players | 30 |
  | b4_hole_experience | 9 |
  | rshared_hole_experience | 4 |
  | b3_entry | 9 |

  The recurring `hole_parity` 844x390 map flake did not occur on the final tip (2099/0, run alone).


## 5. Failure-injection evidence (memo §2, §3, §9)
| Area | Suite | What is injected |
|---|---|---|
| Cup ops | `worker/p0cup_ops_test.mjs` 34/0 | stale replay after more than 2,500 later ops evict the ledger; out-of-order delivery; two devices or tabs on one cell; retired seat; rotated credential; finalized Cup; old client without basis |
| Cup ops (running app) | `ux/cupops_recovery_test.mjs` 71/0 | account switch while the IndexedDB transaction is held open (checked on a logged wire); IndexedDB unavailable; quota error; superseded edit; retry with storage and send both failing; refresh; revoked seat; credential changed before send; reconnect sending from Home; multiple tabs |
| Tournaments | `worker/p0_tour_integrity_test.mjs` 76/0 | crash between every durable write in projection apply, lifecycle fan-out, ack, round-1 mirror, completion (healed by the alarm alone) and corrections (intent, card, record); late lease answers; lost acks; stale write over a refresh; group move that revokes a partner; 12 concurrent scores during a refresh; retry, replay, id reuse. **With the old GolfRound.ts, 8 checks fail.** |
| Score/stat validity | `worker/ws_sv_integrity_test.mjs` 43/0, `ux/score_validity_app_test.mjs` 42/0 | 3 strokes with 4 putts on every server path; existing invalid data; stat-owner refusals; refusal → fix flow |
| Consent | `worker/cid_consent_routes_test.mjs` 70/0 | crash mid-purge (round, Cup, club); concurrent sightings, contacts, scores and board/TV reads with a withdrawal in the middle; stale score, GPS and Cup stamps from before a withdrawal (including after re-sharing); withdrawal landing mid-read. **With the guards disabled, 9 fail.** |
| League readiness | `worker/wslg_league_readiness_test.mjs` 36/0 | second-phone reports; spectator sockets; stale reports; conflicts on two golfers; idempotent part-filed retry; filing while finalizing; two commissioners at one revision |
| Deltas | `worker/delta_broadcast_test.mjs` 34/0 | mixed legacy and delta clients on the real DO; gaps; reconnect; instance restart |

## 6. Large-field performance (144 golfers / 36 groups, 36 scoring sockets, 40 spectators, HTTP board poller; quiet host)
| | Before (full-state broadcast) | After (deltas) |
|---|---|---|
| Normal scoring: board p50 / p95 / p99 | 17 / 84 / 160 ms | **9 / 15 / 20 ms** |
| Spectator update p95 | 73 ms | **12 ms** |
| Whole-field burst throughput | 13 ops/s | **127 ops/s** |
| Burst: board p50 | 15.4 s | 1.7 s |
| Burst: spectator update p50 / p95 | 8.0 / 13.7 s | 1.3 / 1.9 s |
| Reconnect storm: correction ack p50 | 1.5 s | 0.24 s |
| Bytes per op per viewer | 67.9 KB | 171 B |

Normal-scoring updates are now well under one second. A whole-field burst (every group scoring at once) still takes 1.3–1.9 s, limited by the scoring write path: each op rewrites the 85 KB state and the 136 KB applied-op ledger. Next step: shard or append the ledger. Old app builds get no speed-up, because they are deliberately uncoalesced to preserve the "state before ack" order. Raw data: `docs/review/delta/bench/`.

## 7. Completed vs outstanding (by memo section)
- **§2 P0 Cup:** both defects fixed; outcomes; identity context; permanent per-cell revisions; global indicator; full injection set. *Outstanding:*
  - the commissioner "Correct a result" form still sends directly rather than through the queue
  - after an account switch, the Cup screen shows the previous seat (its ops are held)
  - no side-by-side merge screen
- **§3 P0 Tournament:** atomic apply; reload and re-check; late leases; injection at every durable write; recoverable corrections. *Outstanding:*
  - corrections can only be finished, not discarded
  - field contests in later rounds use the lock-free pre-check
- **§4 Score/stat:** done across GolfRound, Cup, league, tournament, import and history. *Outstanding:*
  - the hole-view putts control isn't capped; the refusal is fixed from the Scorecard
  - the committee correction form doesn't expose the `putts` field (the API does)
  - no Cup test for pre-existing invalid data
- **§5 Hole view:** A2 unchanged; **Journey M awaits iPhone acceptance.**
- **§6 Cup stats:** built as specified, behind `CUP_HISTORY` (off by default) pending owner acceptance. *Outstanding:*
  - Home "My rounds" doesn't list Cup matches
  - records refresh on screen open; there is no push
- **§7 Tournaments:** T3/T4/T5 built. *Outstanding:*
  - privacy applies only to public surfaces (event page names unchanged)
  - no live match status in the Round header
  - concessions only by the organizer
  - no team match-play bracket; maximum 16 in a bracket
  - teams single-round only
  - the spectator page doesn't show the series
- **§7 Deltas:** done. *Outstanding:* the write-path limit under a burst (above).
- **§8 Leagues:** done. *Outstanding:*
  - an offline phone can't report
  - conflict refusal is round-wide
  - the override reason uses a native prompt
- **§9 Consent:** done. *Outstanding:* a one-DO-round-trip window after a read's final check.
- **§10 Catalog:** stable ids plus migration done. *Outstanding:*
  - no admin UI button for `claimmap` (API only)
  - OSM geometry can't tell layouts apart
  - old app builds don't see id-keyed maps
  - **Legends hole 8 still unconfirmed** (needs an admin on the real map)
  - real scorecard photos still needed
- **§11 Docs:** reconciled (see §1).
- **§12 Release:** no promotion.

## 8. Physical acceptance (owner, on iPhone): updated checklist
See `docs/GS2_OWNER_ACCEPTANCE_CHECKLIST.md`. Outstanding:
- OWNER-4 H0a–H0e and Journey M (hole view)
- new Journey N (Cup recovery, putts/strokes fix, league filing refusal, tournament correction recovery, spectator link)

Automated tests never set PA.

## 9. Release reconciliation
- **Production:** `0c42f26` (unchanged). **Rollback:** `6031c64`.
- **Candidate:** dev `f0fb8d3` (plus the docs-only commit).
- If the owner authorizes promotion, the candidate's rollback baseline is `0c42f26`. Promotion stays owner-gated; no ChatGPT memo authorizes it.
