# Stage A.2f — Completion Report (F1–F6)

**Branch:** `stage-a2-registration`  **Local commit (not yet pushed):** `8ffe26bf050abce7df2284ebaaee81e1f1884045`
**Production baselines (unchanged):** `stage-a-live-course` = `bebe2a6…`, `main` = `09dc27f…`
**Guardrails honored:** no deployment, no live-branch merge, no main merge, no new Durable Object classes, no Wrangler migrations, no expenses, no payments, no A.3/Stage B/C/Issue #3.

> The push needs explicit owner authorization. This report is delivered first; nothing has been pushed.

## 1. Full SHA
Local: **`8ffe26bf050abce7df2284ebaaee81e1f1884045`** (one commit on top of the reviewed A.2e `0247439`). This becomes the remote SHA on an authorized push of `stage-a2-registration` only.

## 2. Corrections completed

**F1 — Secure sandbox reset (DO-boundary retirement).** Reset now performs a complete, idempotent retirement enforced at the GolfRound boundary: a sticky `retired` flag (set first) gates every live/reconnecting scoring, self-join, coordinator-claim, GPS and public-redeem path; it revokes all `sk:` credentials, clears `pos:`/`share:` (precise GPS + consent), purges registration contact, drops the coordinator token, and terminates live sockets. Historical scores are retained but inaccessible via the retired link. Event references are removed **only after** containment; an Organization reset-lock + re-scan prevent concurrent event creation from escaping; a foreign/stale index ref is dropped without being touched, so production events/personal histories are never affected. Idempotent retry supported. *(stage_a2f_reset_test.mjs 17/17; stage_a2e_reset_verify_test.mjs 15/15.)*

**F2 — Claim-lifecycle concurrency hardening.** `reissueClaim` now requires a currently-**assigned** golfer (claim `revoked=0`, `pid` set) and re-checks it at the write boundary, so a concurrent unassignment wins and a revoked assignment is never un-revoked/resurrected; reassignment remains the explicit new-generation path; old passes/revoked devices stay invalid. `MAX_PLAYERS` is now enforced on the **assign** path, not only autofill. *(stage_a2f_claim_test.mjs 13/13.)*

**F3 — Emergency containment (safe recovery).** `CONTAINMENT=1` disables new registration intake (public signup + opening/rotating a registration link) while **every** DO scoring-authorization guard stays enforced (managed self-join block, credential gating, retired-event denial, revoked-device exclusion, GPS auth); persisted data + acknowledged scores are preserved; personal golf, independent outings and Ryder Cup are unaffected. This registration-aware build is the safe recovery in place of the pre-registration baseline. *(stage_a2f_containment_test.mjs 14/14.)*

**F4 — Regression harness.** The `phase1_org` mock storage is now backed by **real node:sqlite**, so the reset's SQLite purge executes for real. All original behavioral assertions are preserved; the three prior failures are resolved. *(phase1_org 71/71.)*

**F5 — Deployment configuration.** `keep_vars: true` added to `wrangler.jsonc` so `wrangler deploy` preserves dashboard-managed vars/secrets; `TEST_MODE` intentionally undeclared (must stay absent). Pilot registration verified closed on a **pre-existing** prod org and its already-minted public links. *(stage_a2f_pilot_security_test.mjs 6/6.)*

**F6 — Final acceptance.** 144/36 end-to-end re-run (45/45) with all invariants; sandbox reset + containment verified; **automated accessibility audit (axe-core, WCAG 2.0/2.1 A+AA)** of the new registration + scoring-pass interfaces is now **clean — 0 violations** (fixed: an ARIA toggle role, four text-contrast issues, a zoom-blocking viewport). Benchmark updated. *(a2f_a11y.mjs 6/6.)*

## 3. Test results
**Full non-browser regression: 918 passed, 0 failed (27 suites). Browser: 48 passed, 0 failed (5 suites). No unexplained failures.** New/updated A.2f suites: F1 reset 17, F2 claim 13, F3 containment 14, F5 pilot 6, a11y 6; phase1_org 71 (real SQLite). e2e 144/36 confirmed stable (45/45 across repeated runs). Responsive sweep: 13 screenshots, 0 horizontal overflow at 320/375/390/430/tablet/desktop.

## 4. Remaining limitations
- **Mobile usability stays 3/5** (below the 4/5 target): the a11y requirement is now met, but **physical-device validation remains an open pilot acceptance requirement** before 4.
- **No production/real-device validation** — all results are sandbox/simulated (miniflare). Real-device QR scanning, GPS accuracy, battery, and on-course connectivity-loss recovery are unvalidated.
- **Delta/coalesced score broadcast deferred** (commercial-readiness item): a simultaneous 144-score burst still serializes (~2–3.8 s local) via full-state broadcast; single scores ~1 ms, none dropped. Not implemented per scope.
- **Not built (out of scope):** shotgun starts, tee sheets, flights/divisions, payments (deferred, kept separate), GHIN/handicap-provider import, email/SMS pass delivery. Full commercial outings remain incomplete until these meet their targets.
- A retired outing shows no bespoke "event ended" client screen yet (the server denies all access; the client simply receives `retired` and serves nothing) — a UX polish item, not a security gap.

## 5. Exact safe rollback target / containment procedure
**The pre-registration baseline `bebe2a6` is NOT a safe rollback target** — it does not enforce managed-outing scoring restrictions, so rolling back to it would re-enable self-join on managed outings, weaken scoring authorization, and let revoked devices score. **Prefer forward-fix.** The enforceable emergency recovery is **containment, not rollback**:
1. Set `CONTAINMENT=1` (dashboard var) on the **current registration-aware build** and redeploy that same commit (no code rollback). This stops all new registration intake while every scoring-authorization guard stays enforced and all persisted data/scores are preserved.
2. If a sandbox/pilot event must be retired, run the sandbox reset (test-env only) — a full DO-boundary retirement (F1).
3. Clear `CONTAINMENT` and redeploy to lift containment. No destructive automatic cleanup occurs at any step.
Rolling back Worker code never reverses persisted Durable Object data; treat any data remediation as a separate, explicitly authorized step.

## 6. Deployment configuration checklist (no secret values)
**Preflight (before any deploy):**
- Proposed release commit = `8ffe26b…` on `stage-a2-registration`; production baseline = `stage-a-live-course` `bebe2a6…`.
- `wrangler.jsonc`: `keep_vars: true` present; 8 DO bindings + `ASSETS` + `AI` + `observability`; migrations v1–v8 only (no new migration); `TEST_MODE` not declared.
- Dashboard: confirm `COURSE_MGMT` = `pilot`; `PLATFORM_OWNERS`, `ADMIN_KEY`, `GOLF_API_KEY`, `GOLFCORE_KEY` present; `TEST_MODE` absent; `CONTAINMENT` unset for normal operation.
- Confirm no production dashboard changes are being made as part of A.2f (none are).

**Post-deploy smoke (in the test org, env=test):**
- `COURSE_MGMT` still `pilot`; `TEST_MODE` absent — `/api/__test/fault/<code>` returns 404.
- All 8 DO bindings resolve; `ASSETS`/`AI` present.
- Flow: create test-club outing → open registration → public signup (individual + team) → staff roster → CSV import preview flags a duplicate → assign/auto-fill → print pass → scan its QR → redeem on a real phone → score a hole → leaderboard updates → GPS opt-in then withdraw → reissue a pass (old dead, new works).
- Sandbox reset: run it → confirm a previously-redeemed device can no longer score, GPS is cleared, contact is purged, the event index is cleared, and the test club remains usable.
- Containment drill (optional, reversible): set `CONTAINMENT=1`, confirm new signup refused while existing scoring still works, then clear it.
- Confirm an existing **prod** outing/round and personal histories are unaffected (env isolation).
- Pilot scope: production registration restricted to the approved test org/test-env only.

## 7. Accessible evidence references
All at `stage-a2-registration` @ `8ffe26bf050abce7df2284ebaaee81e1f1884045` (once pushed):
| Item | Path |
|---|---|
| F1 secure reset | `worker/stage_a2f_reset_test.mjs`, `worker/stage_a2e_reset_verify_test.mjs` |
| F2 claim lifecycle | `worker/stage_a2f_claim_test.mjs` |
| F3 containment | `worker/stage_a2f_containment_test.mjs` |
| F4 real-SQLite mock | `worker/phase1_org_test.mjs` → `phase1_org_test.mts` |
| F5 pilot (pre-existing prod org) | `worker/stage_a2f_pilot_security_test.mjs` |
| F6 a11y audit | `a2f_a11y.mjs` |
| Regression runner | `run_all_tests.sh` (918 non-browser; browser suites separate) |
| Source changes | `worker/GolfRound.ts`, `worker/Organization.ts`, `worker/registration.ts`, `worker/index.ts`, `wrangler.jsonc`, `src/screens/PublicSignup.tsx`, `src/styles.css`, `index.html` |
| Benchmark | `docs/COMPETITIVE_BENCHMARKS.md` |
| Responsive screenshots | regenerate via `a2e_shots.mjs` → `a2e_shots/` (0 overflow) |

## Next step
**Paused for final release approval.** On explicit owner authorization I will repeat the deployment-safety verification and push **only** `stage-a2-registration` (`8ffe26b…`) — no merge, no deploy.
