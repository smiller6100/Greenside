# Stage A.2e — Consolidated Completion Package

**Prepared for:** ChatGPT independent final source & deployment review
**Date:** 2026-12-11
**Branch:** `stage-a2-registration`   **Final commit SHA:** `0247439`
**Status:** A.2e Sections 1–6 complete in the isolated test environment. **Not deployed, not merged.** No push performed — awaiting explicit owner authorization.

> Guardrails honored throughout: no production deployment, no live-branch merge, no main merge, no new Durable Object classes, no Wrangler migrations, no additional expenses, no payments, no A.3/Stage B/C/Issue #3 work.

---

## 1. Full final commit SHA

- **`0247439`** — "A.2e Sections 2-5: full-field acceptance, perf/reliability, responsive, regression" (on `stage-a2-registration`).
- A.2e is two commits: `39c9532` (Section 1 hardening) and `0247439` (Sections 2–5 + the live-scoring fix).

**Production baselines (unchanged, verified):**
- `stage-a-live-course` = `bebe2a6` (the auto-deploy branch)
- `main` = `09dc27f`

---

## 2. Source changes

Commits on `stage-a2-registration` for A.2e (newest first):

| SHA | Summary |
|---|---|
| `0247439` | Sections 2–5: 144-golfer e2e, perf/reliability, responsive screenshots, regression; live-scoring `formats` crash fix |
| `39c9532` | Section 1: group-capacity on moves, claim-lifecycle generation rotation, persisted-write guards, TEST_MODE isolation |

Files changed across A.2e (`39c9532^..0247439`): **13 files, +1265 / −38.**

Production-code changes (the rest are tests/docs/harnesses):
- `worker/GolfRound.ts` — A2e-1/2/3 hardening (group caps on moves, id validation, strict override, below-occupancy guard, `revokeClaimRotate` generation bump, `persisted` flag → `500 write-failed`, recoverable `unassign`) **and** the init `formats` default (every round now carries ≥1 scoring format).
- `worker/registration.ts` — `reissueClaim` status recheck; `revokeClaimRotate`.
- `src/screens/Round.tsx` — guard `Object.keys(state.formats || {})` so the live scorecard never crashes on a format-less round.

**No change to `wrangler.jsonc`** (verified `git diff bebe2a6..0247439 -- greenside/wrangler.jsonc` is empty): no new Durable Object classes, no new migrations.

---

## 3. Section 1 — targeted hardening results

All folded in and tested (detail in `STAGE_A2e_SECTION1_RESULTS.md`):
- **A2e-1** capacity enforced on moves + group-id validation + strict `override` + below-occupancy guard + MAX caps.
- **A2e-2** `reissueClaim` rechecks `status==='registered'`; `unassign` rotates claim generation so a printed/old pass can't resurrect via reassignment.
- **A2e-3** every roster op returns `500 write-failed` when the write didn't persist; `unassign` heals on retry.
- **A2e-4** TEST_MODE inert in a prod-shaped worker (fault route 404); full-field GPS credential-read overhead ~0.1 ms/relay.

---

## 4. Complete regression results

Runner: `run_all_tests.sh` (builds every bundle, runs all maintained non-browser suites) + the browser suites.

**Non-browser: 835 passed, 3 failed.** Browser: **48 passed, 0 failed.**

| Suite | Result |
|---|---|
| phase0 (org core) | 85 ✓ |
| phase0 integration | 40 ✓ |
| phase1 org | 68 ✓ / **3 pre-existing failures** (see below) |
| stage_a GPS identity/consent/freshness | 65 ✓ |
| stage_a runtime | 33 ✓ |
| stage_a worker auth | 49 ✓ |
| stage_a consent client | 13 ✓ |
| stage_a1 tz | 16 ✓ |
| stage_a2a registration engine | 103 ✓ |
| stage_a2b public registration | 43 ✓ |
| stage_a2c staff management | 45 ✓ |
| stage_a2d scoring integration | 100 ✓ |
| stage_a2d recovery / fault-injection | 21 ✓ |
| stage_a2d handicap math | 10 ✓ |
| stage_a2e e2e (144/36) | 45 ✓ |
| stage_a2e perf/reliability | 12 ✓ |
| cup multicourse / ownership / stats (Ryder Cup) | 31 / 23 / 13 ✓ |
| hole merge | 20 ✓ |
| Browser: a2d / a2d-R2 / a2c / a2b / a1 | 11 / 12 / 8 / 11 / 6 ✓ |

Coverage of the Section 5 regression list: personal golf (stage_a runtime, a2d hcp math, golf lib via e2e), independent/legacy outings (a2d, a2c), Ryder Cup (cup_*), Stage A GPS identity/consent/freshness/privacy (stage_a GPS 65 + a2d_r2), A.1 outing detail (a1 browser), account auth (worker auth), org roles/permissions (phase1, a2c), sandbox isolation (e2e Section O + phase1), existing scoring formats (a2d hcp math + e2e standings), player histories/stats (e2e isolation check).

**Pre-existing failures (NOT introduced by A.2e):** 3 assertions in `phase1_org_test.mts` around the admin **sandbox-reset** of the permanent test club ("reset allowed on the test org", "sandbox reset succeeds", "reset clears the test org's event index"). Verified pre-existing — they fail identically with the A.2e worker change reverted. `phase1_org` uses in-memory mock DO doubles (`FakeStorage`), so this is in the mocked admin sandbox-reset path, not the pilot registration→scoring flow. Real-worker data isolation was separately verified (Section 2, part O). **Recommend a separate ticket** to investigate the sandbox-reset path (and whether it's a mock-harness limitation or a real `reset-outing`/index-clear bug) before relying on in-product sandbox reset; it does not block the registration→scoring pilot.

---

## 5. Full-field 144-golfer / 36-group acceptance results (Section 2)

`worker/stage_a2e_e2e_test.mjs` — **45/45**, a real full-scoring workflow against the live worker (not a roster simulation):

- Event setup; public **individual + team** registration; **duplicate-name** handling (allowed + flagged in import preview); **CSV import** preview→commit; **capacity + waitlist**; staff **FIFO waitlist promotion** (verified in `stage_a2a`); **walk-ins** to top the field to exactly 144; **individual + bulk/team check-in**; **handicap** bulk-set (140 set, 4 left provisional); **auto-fill** 36 foursomes + **capacity-aware manual move**; **144 printable passes**; **real QR encode→decode (jsQR)→parse→redeem**; **all 144 identities scored a full 18-hole round** over the live WebSocket; **concurrent same-group** scores; **GPS opt-in / withdrawal / revoked-device exclusion**; **cancellation after scoring** (scores preserved, claim revoked); **lost-device recovery** (old pass dead, new device redeems same slot); **sandbox data isolation** (no real account history touched, second outing independent).
- **Independent verification:** all **2,592** recorded score inputs round-trip exactly into authoritative server state (0 mismatches, no orphans/dupes). Gross **and** net standings re-derived with independent local arithmetic **and** the app's `computeStandings` fed the server's authoritative state — the two agree for all 144 golfers, and the gross leaderboard order matches an independent ranking. The 4 unset-handicap golfers are flagged **provisional-net**; the 140 set are not.

---

## 6. Performance measurements (LOCAL simulated — NOT production/real-device)

`worker/stage_a2e_perf_test.mjs` — **12/12**. All numbers are miniflare in-process on a 2-core sandbox: a relative baseline only, not a production performance claim and not physical-device observations.

| Metric | n | p50 | p95 | max |
|---|---|---|---|---|
| Registration response latency | 144 | 5.4–6.8 ms | 8.4–9.8 ms | ~24 ms |
| Staff roster load (full 144) | 30 | ~6 ms | ~8 ms | ~9 ms |
| Staff roster search | 30 | ~4 ms | ~6 ms | ~10 ms |
| Bulk auto-fill (144→36) | 6 | ~5–6 ms | ~7 ms | ~13 ms |
| Claim-card generation (144) | 20 | ~7 ms | ~10 ms | ~14 ms |
| Leaderboard propagation (score→observer) | 126 | ~1 ms | ~1.7 ms | ~24 ms |
| GPS relay (same-group, full field) | 36 | ~1 ms | ~2 ms | ~3 ms |
| **Concurrent score submit (144 at once)** | 144 | **~2.0 s** | **~3.6 s** | **~3.8 s** |

**Reliability invariants verified** (fault-injection + checks): interrupted assignment/unassign heal on retry and are never reported complete; **no operation restores a revoked credential**; **no acknowledged score is lost** across a cancellation; **no silent duplicate registration** on replay; reconnect re-identifies and resumes scoring.

**⚠ Scaling finding (not a blocker):** a *simultaneous* 144-score burst serializes to ~2–3.8 s because each score currently broadcasts the **full** round state to every connected socket (O(n²) fan-out under a thundering herd). A single score propagates in ~1 ms and **nothing is dropped**; realistic non-simultaneous scoring is unaffected. This is a correctness-safe performance characteristic. **Recommended future optimization:** delta/coalesced score broadcasts. No DO/schema change needed for current pilot scale; worth addressing before large simultaneous-shotgun fields.

---

## 7. Responsive & usability screenshots (Section 4)

`a2e_shots.mjs` — **26/26** (real worker + WS bridge + full 144 field seeded). **13 screenshots**, **0 horizontal overflow** at **320 / 375 / 390 / 430 / tablet (768) / desktop (1280)**, and an **actual rendered-QR decode** (jsQR) confirming printed-pass readability.

Captured (delivered alongside this package): outing overview (desktop/mobile), Live Course monitoring (desktop/mobile), outing detail — overview + leaderboard + registration roster + groups & passes (desktop/mobile), **printable passes sheet** (real per-golfer QRs, group-labeled, **no contact PII**), public signup (desktop/mobile), confirmation/self-management, public scoring-pass redemption, **live scoring** (mobile/desktop), plus overflow-sweep captures at 320 and tablet.

**Acceptance failure found & fixed:** the live-scoring (`Round`) view crashed (`Object.keys(state.formats)`) for org outings created without a scoring format — a pre-existing bug on the exact "live scoring" acceptance screen. Fixed with a client guard **and** a server default (net+gross) at round init; live scoring now renders a populated leaderboard. No broad redesign undertaken.

**Usability notes (first-time, non-technical organizer):** screens read in plain language (registration, check-in, groups & passes, leaderboard); no internal IDs/credentials exposed to the organizer; distinct signup / scoring-pass / leaderboard links; provisional-net clearly labeled; printable passes carry name + group only (no contact PII); professional iconography (no emojis). Remaining usability gaps are real-device feel, an accessibility (a11y) audit, and a guided setup wizard.

---

## 8. Updated competitive benchmark assessment

`docs/COMPETITIVE_BENCHMARKS.md` updated (changelog 2026-12-11) with an **A.2e registration→scoring assessment** rating each capability individually (0–5), from demonstrated sandbox functionality and **re-verified** competitor evidence (Squabbit, Golf Genius; obs. 2026-12-11). Headline: Registration **0→3**, QR check-in **2→3**.

Per-capability (sandbox-demonstrated; capped <5 until a real-course pilot): public registration 3, team registration 3, capacity 3, waitlist 3, CSV import/export 3, check-in 3, group assignment 3, **registration→scoring integration 4**, **scoring-pass distribution 4**, mobile usability 3 (target 4; gap = real-device + a11y), organizer efficiency 4, live scoring 3, GPS 3, reliability 3, **security & privacy 4**, **cost & value 4**. Committed registration capabilities meet the ≥3 bar; registration→scoring integration meets the ≥4 target; mobile usability is 3 with a defined path to 4 (real-device + a11y). Weak areas are not averaged away; demonstrated vs verified-competitor vs unverified are kept distinct.

Verified competitor deltas: Squabbit (free; self-registration, waitlists, caps, windows, Stripe payments) and Golf Genius (paid; registration+payments, portal sign-up, waitlist shuffle, spreadsheet/GHIN import, divisions/flights, tee sheets, custom fields). **GSS gaps:** payments (deferred by owner), WHS handicap engine, tee-sheets/shotgun, flights/divisions, custom fields, GHIN import. **GSS distinction:** per-golfer client-bound scoring credential with live revocation + browser-only (no app), vs a shared join code.

---

## 9. Remaining limitations & unresolved findings

1. **Pre-existing sandbox-reset failures** (phase1 mocks, 3 assertions) — separate investigation recommended; does not block the pilot.
2. **Simultaneous-burst scoring latency** (~2–3.8 s for 144 at once) — full-state broadcast fan-out; future delta-broadcast optimization; correctness-safe.
3. **No production or real-device validation** — all results are sandbox/simulated. Real-device mobile feel, on-course connectivity-loss recovery, GPS accuracy, battery, and QR scanning on physical phones are unvalidated.
4. **No accessibility (a11y) audit** — responsive layout verified (0 overflow); screen-reader/contrast/focus not yet audited.
5. **Not built (by design, out of A.2e scope):** payments, WHS handicaps, tee-sheets/shotgun, flights/divisions, custom fields, GHIN import, email/SMS pass delivery, results PDF/CSV export polish.
6. **Pilot restriction:** production registration must remain within the approved pilot scope (test org / env=test), never opened to the public at large.

---

## 10. Production deployment & rollback proposal

> This is a **proposal only**. A.2e authorization is **not** production deployment authorization. No push, merge, or deploy has been performed.

- **Current production baseline:** `stage-a-live-course` = `bebe2a6` (auto-deploy branch); `main` = `09dc27f`.
- **Exact proposed release commit:** `stage-a2-registration` = **`0247439`** (contains the full A.2a–A.2e registration→scoring product).
- **How deploy is triggered:** `.github/workflows/deploy.yml` deploys **only** on push to `stage-a-live-course` (plus manual `workflow_dispatch`); it runs `npx wrangler deploy` in `working-directory: greenside`. **Pushing the review branch `stage-a2-registration` triggers no deploy** (verified: `gh run list --branch stage-a2-registration` is empty; the workflow file is byte-identical across branches and keys only off `stage-a-live-course`). Releasing therefore requires a deliberate, separately authorized merge into `stage-a-live-course` (or a manual dispatch) — not a branch push.
- **Cloudflare configuration & bindings to preserve** (`greenside/wrangler.jsonc`, unchanged by A.2e): worker `greenside`; `main: worker/index.ts`; `compatibility_date 2026-05-21`; `ASSETS` (SPA, `run_worker_first: /api/*`); `AI`; `observability`; and **all 8 Durable Object bindings** — `GOLF_ROUND`, `COURSE_CATALOG`, `USER_PROFILE`, `LEAGUE`, `CUP_EVENT`, `ACCOUNT_CRED`, `RATE_LIMIT`, `ORG`. Dashboard-held secrets/vars to preserve: `CLOUDFLARE_API_TOKEN` (CI secret), `ADMIN_KEY`, `PLATFORM_OWNERS`, and **`COURSE_MGMT`**.
- **`COURSE_MGMT=pilot` preservation (CORRECTED):** `COURSE_MGMT` is held in the dashboard, not in the committed config. ⚠ Contrary to an earlier statement, a `wrangler deploy` does **not** automatically preserve a **plaintext** dashboard var: the Wrangler config is the source of truth and a deploy deletes plaintext vars absent from it unless `keep_vars: true` is set (Wrangler 4.95.0 here; no `vars`/`keep_vars` in config). **Encrypted secrets are not affected.** Before any deploy, confirm whether `COURSE_MGMT` (and `PLATFORM_OWNERS`, `ADMIN_KEY`, `GOLF_API_KEY`, `GOLFCORE_KEY`) are encrypted secrets (safe) or plaintext vars (would be wiped); if any is a plaintext var, convert it to a secret or add `keep_vars: true`. `COURSE_MGMT` must remain `pilot`; confirm before and after deploy.
- **TEST_MODE absent from production:** `TEST_MODE` is **not** in `wrangler.jsonc` and must never be set in the dashboard. Verified in-code that without it the fault route returns 404 and the DO fault op is inert (A2e-4). Confirm `TEST_MODE` is unset in the production environment as a smoke check.
- **Existing SQLite schema compatibility:** A.2e adds **no new DO classes and no new migrations** (migrations stay v1–v8, already applied in prod). Claim-table columns used by A.2e (`bound_hash`, `gen`, `used_at`) are added idempotently at DO startup via `addColumnIfMissing`; A2e code only reads/writes existing registration/scoring tables. Existing persisted registration, scoring, credential, and event data is compatible with the new code.
- **Rollback implications (critical):** rolling back the **Worker code** (redeploying an earlier commit) does **not** reverse persisted **data** changes. Registration records, scoring assignments, claim credentials (including `revokeClaimRotate` generation bumps and any `addColumnIfMissing` columns), GPS/consent state, and event-index entries live in Durable Object SQLite/KV and persist across code deploys. A rollback restores prior behavior but leaves data created under the new code in place; plan any data remediation separately. There is no destructive forward migration to reverse.
- **Post-deployment smoke tests (in the pilot/test org, env=test):** (1) `COURSE_MGMT` still `pilot`; (2) `TEST_MODE` unset — `/api/__test/fault/<code>` returns 404; (3) create outing → open registration → public sign-up (individual + team) → staff roster shows them; (4) CSV import preview flags a duplicate; (5) assign/auto-fill groups; (6) print a pass, scan its QR, redeem on a real phone, score a hole, see it on the leaderboard; (7) GPS opt-in then withdraw; (8) reissue a pass (old dead, new works); (9) confirm an existing **prod** (env=prod) outing/round is unaffected (env isolation); (10) confirm no personal-account round history was written by outing scoring.
- **Pilot acceptance criteria:** one real organizer runs one real outing end-to-end on real devices within the approved pilot scope — registration → check-in → groups → printed passes → QR redemption → live scoring → leaderboard — with: no data loss or duplicate registrations; no contact PII on printed passes; provisional-net correctly labeled; mobile usable on-course; and the organizer completing setup unaided. Production registration stays restricted to the pilot scope; payments remain deferred.

---

## Next step

**Pause for ChatGPT's independent final source & deployment review.** On explicit owner authorization, push **only** the `stage-a2-registration` review branch (commit `0247439`) after **repeating the deployment-safety verification** (production SHAs unchanged, workflow triggers only on `stage-a-live-course`, no deploy run spawned). A.2e authorization is **not** production deployment authorization.
