# Stage A.2e — Section 1 (Final Targeted Hardening) — Results

**Branch:** `stage-a2-registration`  **Local commit:** `39c9532` (NOT pushed)
**Production untouched:** `stage-a-live-course` = `bebe2a6`, `main` = `09dc27f`
**Scope guardrails honored:** no deploy, no merge, no new Durable Object classes, no Wrangler migrations, no new expenses.

These are the residual corrections from the A.2d closure memo, implemented as the first section of A.2e.

---

## A2e-1 — Playing-group capacity + validation

- `MAX_PLAYERS = 200`, `MAX_GROUPS = 200` constants added.
- Group identifiers validated on `assign`: must match `/^\d{1,3}$/` and resolve to `1..MAX_GROUPS`; non-numeric or out-of-range → `400`.
- **Capacity is now enforced on MOVES**, not only on first placement: moving an already-placed golfer into a *different* full group is refused `409 group-full` (self is excluded from the count so a no-op re-assign to the same group never trips it).
- `override` is strict-boolean (`=== true`): a truthy string like `"yes"` does **not** bypass the cap.
- `set-group-size` refuses a reduction below the largest current group occupancy → `409 below-occupancy` (carries `maxOccupancy`); succeeds with explicit `override:true`. Group-size exceptions are kept separate from registration capacity.
- `autofill-groups` bounded by `MAX_GROUPS`/`MAX_PLAYERS`, returning a `capped` flag.

## A2e-2 — Claim lifecycle

- `reissueClaim` final transaction rechecks `status === 'registered'` — a reissue cannot resurrect a golfer cancelled concurrently.
- New `revokeClaimRotate(golferId)`: `revoked=1, gen=gen+1, bound_hash=NULL, used=0, used_at=NULL`. `unassign` now uses it, so a **printed/old pass cannot revalidate through a plain reassignment** — the re-assign issues a new-generation secret and the old card returns `bad_secret`.
- Reissuing a cancelled golfer's pass returns `not_eligible` (eligibility revalidated).

## A2e-3 — State consistency

- `mutateState` returns `{ state, result, persisted }`. Every roster-mutating op (`assign`, `unassign`, `autofill`, `set-hcp`, `set-group-size`) returns `500 write-failed` when the roster write did not persist — **a non-persisted change is never reported complete**.
- `unassign` rewritten to be recoverable: it computes a done-state before short-circuiting, so an interrupted unassign (claim revoked, scoring player not yet purged) **heals on retry** — as reliable as assignment recovery.
- A real score logged over the WebSocket *during* a concurrent auto-fill is not lost (serialization boundary holds).

## A2e-4 — Production test isolation + GPS

- **TEST_MODE isolation verified against a no-TEST_MODE worker instance:** the `/api/__test/fault/:code` route returns `404` and the DO fault op is inert; assignments persist normally. The fault machinery is unreachable in production.
- Staff-privacy downgrade clearing (editors + card data, not just the sheet) remains in place from R2-F4; printed passes are subject to server-side revocation (A2e-2).
- **GPS credential-read overhead at full field** (144 golfers / 36 groups, all actively sharing): a 36-relay sweep with per-recipient live-credential re-reads completed in **~4 ms (≈0.1 ms/relay)**. The R2-F3 per-recipient revalidation adds no meaningful cost at full field.

---

## Test results (all green)

| Suite | Result |
|---|---|
| A.2d scoring integration (full worker) | **100** passed (+11 A2e-1/2) |
| A.2d recovery / fault-injection | **21** passed (+8 A2e-3/4) |
| A.2d handicap math | **10** passed |
| A.2a registration engine | **103** passed |
| Stage A GPS identity/consent/freshness | **65** passed (+3 A2e-4) |
| Browser — a2d / a2d-R2 / a2c / a2b / a1 | **11 / 12 / 8 / 11 / 6** passed |
| `vite build` + worker esbuild bundle | clean |

Engine/worker total: **299**. Browser total: **48**.

---

## Still pending (awaiting your paste)

Your A.2e memo was **cut off mid-Section 4** (at "Verify: - No horizontal"). Sections 2–4 are not yet started:
- **Section 2** — full end-to-end 144-golfer / 36-group acceptance (real scoring workflow, not a roster simulation).
- **Section 3** — performance measurements.
- **Section 4** — responsive/usability sweep at 320 / 375 / 390 / 430 / tablet / desktop.

Please paste the rest of the message and I'll proceed. Section 1 is committed locally only — I'll wait for your explicit go-ahead before any push.
