# GSS Controlled-Deployment Manifest (Phase 0/1)

For the first controlled deployment that lets the owner use the GSS Test Golf Club. **Nothing here is applied yet.** Branch `phase0-security-foundations` (local, not pushed).

## Build identifiers
- Frontend `VERSION` currently `v168`; Worker `BUILD` currently `v133`. Bump both on the deploy commit (e.g. `v169` / `v134`) so the live build is pinned. (Not bumped on the branch — no deploy.)

## Required bindings (reconciled with the bundle: 8 Durable Objects)
`GOLF_ROUND` (GolfRound), `COURSE_CATALOG` (CourseCatalog), `USER_PROFILE` (UserProfile), `LEAGUE` (League), `CUP_EVENT` (CupEvent), `ACCOUNT_CRED` (AccountCred), `RATE_LIMIT` (RateLimit — NEW), `ORG` (Organization — NEW); plus `AI` and `ASSETS` (not DOs). *(Earlier reports said "9 DO bindings" — the correct count is 8.)*

## Vars / secrets
- `ADMIN_KEY` — existing platform-admin secret (internal only; no longer customer-facing).
- `COURSE_MGMT` — NEW. Set `off` (or leave unset) for the first deploy so course management ships dark. Set `pilot` to open the owner test club without opening customer org creation. `ga` is a later, separately-authorized release.
- `PLATFORM_OWNERS` — NEW. Comma-separated account id(s) allowed to provision the test club (set to your GSS account id).

## Migrations (additive; apply at deploy)
`v7` → `new_sqlite_classes: ["RateLimit"]`; `v8` → `new_sqlite_classes: ["Organization"]`. Both additive; no renames/deletes. **Apply order:** deploy the Worker with both migrations together so `RATE_LIMIT` and `ORG` are bound as the new code goes live.

## Authentication availability during deployment
Required auth routes (login/signup/recovery/device-claim) **fail closed (503)** when `RATE_LIMIT` is unavailable. Therefore `RATE_LIMIT` must be bound (migration `v7`) in the same deploy as the new Worker — do not ship the new Worker without it, or logins will 503. Password hashing stays at legacy 100k (no credential-state change).

## Compatibility
- **Old client / new server:** compatible. The new server keeps `/api/admin/check`, `/api/clubhouse` (ADMIN_KEY, internal), `/api/round`, and all account routes with unchanged response shapes. A cached pre-deploy client keeps working.
- **New client / old server:** degrades gracefully. `/api/org/*` return 404 on an old server; Course management shows errors but the core golf app is unaffected (`/api/account/me` without `orgs` → empty list). This window exists only mid-deploy.
- **No customer-facing shared ADMIN_KEY** is reintroduced; existing public join links (`#/r/CODE`), live scoring, and independent `/api/round` outings are unchanged.

## Test-club initialization (owner-facing, no ADMIN_KEY in URLs)
1. Deploy with `RATE_LIMIT`+`ORG` bound; set `PLATFORM_OWNERS=<your account id>`; set `COURSE_MGMT=pilot`.
2. In the app: menu → Course management → **Set up / open the test club** (account-authenticated; server checks the allowlist). Idempotent; re-running never replaces the owner.

## Smoke tests (post-deploy, pilot)
Login/signup succeed; a wrong-password burst returns 429; recovery code generate + redeem works and the old password stops working; set up the test club; invite + accept staff on a second device; revoke → next action denied; create a test outing; QR check-in from a phone browser (no app); Clubhouse shows only the test club's outings; a real walk-on round elsewhere never appears on the test board; test reset clears only sandbox data; a real round elsewhere is untouched.

## Rollback limitations
Additive schema → the previous Worker is a safe **data** rollback (new DOs go unused). It is NOT a safe **security** rollback (loses rate limiting, rotation/recovery, login self-heal, unbiased RNG). A partial-rotation + rollback could leave a stale password-login secret until re-synced. Credentials stay at 100k, so an older build still verifies every password.

## Forward-fix if credential state has changed
This deploy changes no credential hashing (CURRENT stays 100k), so no forward-fix is needed. If a later work-factor bump is deployed and must be rolled back after any hash upgraded, the safe target is the versioning-aware build (not the pre-Phase-0 build); forward-fix = redeploy the versioning-aware Worker.

## Not in this deploy
No production migration yet (await authorization), no remote benchmark, no DNS, no paid services, no Phase 2/3. `COURSE_MGMT` stays `off` until you choose to pilot.
