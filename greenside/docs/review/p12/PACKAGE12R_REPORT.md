# GS2 Package 12 — release hardening report (review round 2)

Date 2026-12-23. Branch `claude/cool-gates-flb7v7`. Production is unchanged: Package 11, `20f054f`. **Nothing here is deployed.**
This report answers the independent review of checkpoint `26b06c3` / code `637b5fd`. It extends `PACKAGE12_REPORT.md`; it does not replace it.

Words used: **observed** = seen in the running system or real data; **verified** = a test that sends the real request passes; **inferred** = reasoned, not measured; **unverified** = not checked.

## 1. Review findings: root cause and fix

| # | Finding | Root cause (observed in code) | Fix | Proof |
|---|---|---|---|---|
| 1 | Round creation could bank a map from client course / tee data (`worker/index.ts` ~1023) | `holeMapPersist` was given `cardFromRecord(cfg.course, cfg.tees)`, the round's own card, and the round's own coordinate | The shared map is warmed only for a production round on a catalog course, fetched at the catalog's coordinate and judged by the catalog's card. The round's card never reaches it. | `p12r_integrity_test` A: a round that claims Greywalls' id but sends Heritage's card and a point inside Heritage still banks Greywalls' holes |
| 2 | POST hole-map could number holes from a client card and bank the result (~3675) | `numberHolesFromCard(map, card)` used the request's card, then `savemap` | Numbering for everyone uses the catalog card only. A client card numbers a private copy of that one response. | `p12r_integrity_test` C |
| 3 | `mapIdentFor` needed stronger identity validation | It echoed the client's id; did not follow merges; accepted a 27-hole facility with no layout; fetched at the client's coordinate | Identity is the catalog's answer: canonical id through merges, the catalog's coordinate, layout required when a course has more than two nines, and an **authoritative** flag | `p12r_integrity_test` F |
| 4 | An overall "review" / "unknown" did not stop a wrong individual hole | Guidance was all-or-nothing on overall "mismatch" | Hole-by-hole: a hole that fails its card row, or whose number is mapped twice, is held on its own. A verified map keeps guidance and carries the conflict for review. | `p12r_integrity_test` E; app shows "The map for hole N is being checked" |
| 5 | Found while testing #1 (not in the review) | A golfer-started round creates a catalog record from the golfer's own card (provenance "round"). That record then counted as "the catalog's card". | Only a provider, admin or verified scorecard is authoritative. Other records validate nothing and bank nothing. | `p12r_integrity_test` B |
| 6 | Found while fixing (not in the review) | Golfer tee / green pins (`/api/savehole`) wrote straight into the shared map | Pins stay on the golfer's device and queue as suggestions. An administrator accepts (reason, audited) or dismisses. | `p12r_integrity_test` D; admin Review tab "Golfer pins to review" |
| 7 | OSM candidate chosen by array position | `{ pick: c.i }` | Chosen by OpenStreetMap boundary id plus a signature of the previewed geometry. Changed or missing data is refused (409). | `p12_admin_test`, `p12r_integrity_test` G |
| 8 | An ordinary golfer could open the test course or start a round on it by id | Only search was gated | Server checks eligibility for: search, card by id, hole map, round creation, and every read or socket of a test-course round (expiring per-round pass). Look-alikes fail closed. | `p12_sandbox_test` D (52 checks), `p12_sandbox_app_test` |
| 9 | Rollback to Package 11 would expose the test course | Package 11 does not know the `sandbox` / `archived` columns | Hidden records also carry a marker in `merged_into`, which every release since merges already filters. | `p12r_rollback_test`: the real Package 11 build run on data written by this build |
| 10 | Restore could be replayed by a stale device; window could be stretched | Restore was a bare flag; a repeat delete reset the clock | Server deletion generations. A restore names the deletion it undoes. A repeat delete changes nothing. | `p12r_history_test` |

Also from the real-course corpus (section 3): duplicate hole numbers inside the chosen ground (three nines each numbered 1-9; two 18s in one boundary) used to return a silent blend. Such a build is now flagged `ambiguous`, withheld unless a person verified it, and never banked.

## 2. What "authoritative" now means
- A **shared map** exists only under `cid:<catalog id>[/layout]`, for a record whose scorecard came from a provider, an administrator, or was verified.
- A typed course name, a custom card, a golfer-created record, or a test round gets a live map for that request. Nothing is kept for anyone else.
- Map states reported to the app and the admin: **verified**, **plausible**, **incomplete**, **conflicting**, **unavailable**, plus **unchecked** (no authoritative card to compare).
- Par is never inferred from distance or OSM tags. An OSM par tag that disagrees is shown to the admin and never fails a hole alone.
- Not used as evidence yet: routing continuity (green-to-next-tee distance) and course-boundary containment per hole. Listed as outstanding.

## 3. Real-course validation corpus
Source for official cards: `www.thelegendclubs.com` scorecard PDFs (2026; Bergamont 2025). Hashes match `worker/fixtures/corpus/src/SHA256SUMS.txt`. Geometry: OpenStreetMap, fetched 2026-12-23.

| Course | OSM holes | Official card | Result | Notes |
|---|---|---|---|---|
| Legend at Merrill Hills | 18 | yes, 7 tees | ok, 0 failing, 0 loose | mapped total 6,893 vs 6,981 tips |
| Legend at Brandybrook | 18 | yes, 7 tees | ok, 0 / 0 | OSM par tags wrong on 8 and 13; the card stays the authority |
| Legend at Bristlecone | 18 | yes, 7 tees | ok, 0 / 0 | |
| Legend at Bergamont | 18 | yes, 6 tees | ok, 0 / 0 | hole 7 maps 262 yds vs card max 241: passes on tolerance, worth a human look |
| Marquette: Greywalls, Heritage | 18 + 18 | **unavailable** (club site not reachable) | geometry only | named course chosen correctly both ways |
| Wanaki | 18 | **unavailable** | geometry only | |
| Timber Ridge (Minocqua, WI) | 18 | **unavailable** | geometry only | **which Timber Ridge is an owner question** |
| Moor Downs, Lincoln Park (9 holes) | 9, 9 | **unavailable** | geometry only | asking for 18 returns 9, invents none |
| Ironwood (27) | 27 mapped | **unavailable** | flagged ambiguous, withheld | three nines numbered 1-9 in one boundary |
| Evergreen (27) | 26 mapped | **unavailable** | flagged ambiguous, withheld | refs "1N / 1E / 1S"; hole 6S missing in OSM |
| Grand Geneva (2 x 18, one boundary) | 36 mapped | **unavailable** | flagged ambiguous, withheld | OSM does not say which hole is which course |

- Wrong-association controls: each Legend card on each other Legend course's geometry: all 12 pairs "mismatch"; all 4 own pairs "ok".
- **Honest limits.** Only the four Legend courses are checked against official cards. Every other row is OSM geometry with no card and is never called verified. The weakest wrong-course pair (Bergamont card on Bristlecone ground) fails only 2 of 18 holes, exactly the threshold: the all-tee yardage range is wide. Tightening it needs per-tee association (outstanding).
- Not built: selecting one nine at a 27-hole facility from OSM (needs suffix-aware refs), stitching a boundary split over several ways.

## 4. Sandbox: what an authorized tester can do, and what nobody else can
Verified in the running app (`p12_sandbox_app_test`): the owner searches "GS2 Test" in Everyday Golf, starts a round, the server makes it a test round, the hole map and simulated position work, the round is not in History, and the test club's Course Management Settings shows it under **Test activity** with the account's test-round totals.

| Request by a non-tester | Result |
|---|---|
| Search, Nearby | not listed |
| Course card by id | 404 |
| Hole map by id (GET and POST) | not available |
| Start a round by id, or by name / location without the id | 403 |
| Read a test round, open its socket, with or without an account | 403 |
| Ask for a pass | 403 |
| Staff member after revocation | 403 / 404 on all of the above |
| Client sends its own "sandbox" flag on a real round | ignored |

Unverified: competitions *inside* the test club on the test course beyond the existing org-outing tests; behaviour during a real network failure on a phone.

## 5. Rollback
- Supported recovery path, tested: this build → Package 11 (`20f054f`) → this build, on one storage.
- Under Package 11: test course and archived course are in no search or Nearby list and cannot be opened by id; a deleted round cannot be uploaded again; a verified map is served unchanged.
- After rolling forward: test course back for testers only; archive intact and restorable; deleted round still restorable.
- **Residual risks of rolling back (inferred from Package 11's code, cannot be fixed in an old release):** it would again bank maps from client cards (the Greywalls class of fault) and write golfer pins into shared maps. Someone who already knows the test course's id could request its synthetic hole map or start an ordinary round naming it. **Recommendation: roll forward to fix, and treat a rollback to Package 11 as a short emergency measure only.**
- In CI the rollback test fetches the Package 11 commit itself. If that fetch is not possible it prints SKIPPED and asserts nothing.

## 6. History
- Verified: repeat delete is a no-op; restore needs the current generation; delayed restore after a newer deletion is refused; four delete/restore cycles stay consistent; expiry is enforced on the server clock; another account cannot act on this account's rounds.
- Official competition results: unchanged, still protected by the commissioner correction flows.
- Not built: course or tee correction for a casual round played live. Assessment: safe only as a new revision that keeps the recorded strokes and recomputes par-relative figures, with the original kept; it needs the §7 snapshot work first.

## 7. Security and business
- **Platform admin today:** one shared key. Proposal (not built; owner decision): accounts listed in `PLATFORM_OWNERS` (already used for the test club) get admin sessions through normal sign-in; each write is audited with the account id; the shared key is kept as break-glass only, then removed. No new service, no new cost.
- **Retired:** the legacy hard-delete endpoint now answers 410; Archive replaces it. The coverage endpoint is read-only and stays.
- Not done in this round: onboarding, ownership verification, entitlements, billing design. Nothing was activated.

## 8. Capacity and reliability
See section 11 for the numbers of this round. Local benchmark only; no live system was load tested; no cost figure is offered without the account's real usage.

## 9. Still outstanding (carried forward, not started unless stated)
1. §7 course architecture: facility / course / layout / tee revision tables; tee category sent by the app in every format; nine-hole and 27-hole selection; canonical ids audited across outings, tournaments, leagues, Ryder Cups; snapshot-based corrections.
2. §5 admin: on-map measuring tool; publish step separate from save; duplicate-record and missing-scorecard queues exist, a single QA dashboard view combining them is partial; satellite tiles **unverified** (blocked in the test browser).
3. §9: mixed-format load (tournament, league, Ryder Cup, spectators, clubhouse displays), per-object failure injection, cost model.
4. §10: league scheduling / makeups / playing ahead, league dashboard Start / Resume, Ryder Cup simplification, QR registration and branding, sponsors, full-screen live display, friends, subscriptions. Nassau three-point option untouched.
5. §11: app-wide visual pass beyond the automated audits.

## 10. Owner decisions
1. Deploy this hardened increment, or wait for more of Package 12?
2. Which Timber Ridge did you mean (Minocqua WI is the only one OpenStreetMap lists in Wisconsin)?
3. Golfer pins now need an administrator's accept. Keep that, or auto-accept pins that several golfers agree on?
4. Move admin sign-in from the shared key to your account (proposal in section 7)?
5. Brandybrook production correction: still not applied.
6. Esri World Imagery terms for commercial use.
7. Can you supply official scorecards (photo or PDF) for Greywalls, Heritage, Wanaki and Timber Ridge? They are not reachable from here.

## 11. Evidence of this round

| Check | Result |
|---|---|
| Full worker suite, every CPU core saturated, final code | **8,946 passed, 0 failed, 181 suites** |
| First run of the same suite (at `4529125`) | 8,706 passed, 4 failed. Causes: an older test restored a round without naming a deletion generation, which the new rule refuses by design (test updated); the new card files sat in a folder an older corpus test scans (moved to `fixtures/corpus_p12/`); one suite was edited while the run was in progress. |
| Running-app gates (31 scripts) | 30 passed; 1 failed (`p3_course_test`, 8 checks) because its setup seeded a map with a golfer pin. Setup changed to an administrator pin; 43/0 on re-run. |
| Accessibility (three appearances, incl. new screens) | 145 passed, 0 failed |
| Premium visual audit | 3,905 passed, 0 failed |
| New tests | `p12r_integrity` 23, `p12r_history` 15, `p12r_rollback` 20, `p12_realcourse` 109, `p12_sandbox` 52 (was 36), `p12_admin` 67, `p12_sandbox_app` 14 |

### Capacity (local benchmark; not a production measurement)
`worker/capacity400_bench.mjs`, results in `capacity400.json`. 400 sockets, 20 outings, one process.

| Measure | Result |
|---|---|
| Score acknowledgement, all 400 scoring together | p50 561 ms, p95 801 ms, p99 1,020 ms, max 1,255 ms |
| Reconnect storms (4), time to identified, worst p95 | 223 ms |
| Duplicates in flight: 1,200 sends of 400 operations | 400 first applications, 800 answered as duplicates, same revision |
| Socket cut while the write is in flight, then resent: 400 operations | 391 had already been applied (resend answered as a duplicate), 9 had not (applied on resend); every cell at its first-write revision |

- This proves exactly-once **logical** application through the server's per-cell revision, not only matching final values.
- **Not covered:** mixed tournament / league / Ryder Cup traffic, spectators and clubhouse displays, killing an individual Durable Object mid-write, cross-tenant attempts under load. The existing 20-club outage-and-recovery benchmark (Package 11) is unchanged and still in the suite.
- **Cost: not estimated.** A production figure needs the Cloudflare account's usage page; none is inferred here.

### Not verified in this round
- The golfer's own-pin overlay on the device is covered at the server (pin acknowledged, shared map unchanged) but has no running-app test of the pin appearing on that golfer's map.
- Satellite imagery rendering in the editor (tiles are blocked in the test browser).
- Anything on a physical phone.

## 12. Physical acceptance still required (after any deploy)
1. Greywalls holes 7 and 13: distances suit a par 4 and a par 5.
2. A course with one bad hole: that hole says its map is being checked; the other holes show distances.
3. Mark a green on an unmapped hole: your pin shows for you; a second phone on another account does not see it; it appears under Course Data Admin, Review, "Golfer pins to review".
4. Search "GS2 Test" as yourself: play two holes; open Course Management, GS2 Test Golf Club, Settings: the round is under Test activity.
5. Sign in as another golfer: "GS2 Test" finds nothing; opening the test round's link does not open the round.
6. Delete a round, restore it, delete it again on a second phone; the first phone must not be able to bring it back with an old Restore.
7. Course Data Admin, a course's Map tab: satellite imagery shows; "Use this course" on an OpenStreetMap candidate applies the one you previewed.
