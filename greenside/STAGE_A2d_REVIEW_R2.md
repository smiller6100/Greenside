# Stage A.2d — Source-Audit Corrections (R2-F1–F8) — Completion Package

**Branch:** `stage-a2-registration`
**Corrected commit (full SHA):** `1ac0114c8f543d0b5d10856bd7aaf76c8ef0e6f6`
**Status:** committed locally; **not pushed, not merged, not deployed.** No new DO classes, no Wrangler migrations, no new expenses/payments. A.3 / Stage B / C / Issue #3 untouched.

All eight findings from the independent source audit are addressed, each with targeted source changes and tests (including real failure injection and actual QR decoding). Full sweep: **561 engine/worker assertions + 42 browser assertions, 0 failing.**

---

## R2-F1 — Trusted actor context (BLOCKER)

The staff forwarders built internal DO bodies as `{ orgId, code, actorId: a.id, ...clientBody }` — the spread let a client override `actorId`/`orgId`/`code`. **Fixed** across every registration + scoring forwarding path: a new `staffForward(body, ALLOWLIST, trusted)` helper copies only **allowlisted mutation fields** from the client, then spreads the authenticated `{orgId, code, actorId}` **last** (non-overridable). `env` was already server-derived (from the Org DO), never the body. Allowlists: `REG_MUTATE_FIELDS`, `SCORING_FIELDS`, `IMPORT_FIELDS`. Audited all remaining `...spread` sites (outing/round creation force trusted fields last too).

**Tests:** a viewer injecting `actorId=manager`/`orgId`/`code` is refused (no escalation); a real manager's op with garbage injected `actorId/orgId/code/env` still succeeds using the authentic context (forged fields ignored); a revoked manager can't borrow a valid `actorId`.

## R2-F2 — Assignment / auto-fill crash recovery (BLOCKER)

- **"Assigned" now requires a claim AND a persisted scoring player** (`fullyAssignedGolferIds`). A claim whose player was never written (interrupted run) is **re-placed** on retry, never counted as complete.
- Roster mutations (`assign`/`unassign`/`autofill`/`set-hcp`/`set-group-size`) run inside a **serialized** `mutateState` (`blockConcurrencyWhile`), so a stale snapshot can't clobber a concurrent score and two roster ops can't interleave.
- `claim-redeem` checks the player is on-roster **before** binding the device, so an interrupted assignment never consumes the one-time binding and strands a golfer.
- **Real failure injection:** a config-gated (`TEST_MODE`, inert in production) one-shot "lost KV write after SQL commit" fault. New `stage_a2d_recovery_test.mjs` (13 assertions) proves: interrupted auto-fill leaves claims-without-players that are **not** treated as assigned and **cannot** mint a credential; **retry heals** all golfers exactly once (no duplicates/orphans); interrupted individual assign heals to the same pid; concurrent assign+cancel yields no orphaned live claim; concurrent auto-fill+manual change stays consistent (6 players, no duplicates).

## R2-F3 — GPS recipient revocation (BLOCKER)

Precise-position delivery (`relayScoped` for outings, `relayVerified` for casual rounds) now **re-validates each recipient's credential against live storage at send time** (`liveVerifiedRecipient`), instead of trusting the cached `verified` flag. A revoked or rotated **passive** socket that stays connected and sends nothing further receives **no** subsequent precise positions. The only socket delivery path is the pos relay (connect sends state only; `/positions` is admin-gated), and both relays are fixed. Consent/withdrawal behavior preserved.

**Test (gps suite):** a valid same-group member receives GPS; after its `sk` is rotated it receives **none** while passive; other valid members keep receiving.

## R2-F4 — Staff scoring-pass privacy

`ScoringAssignment` now scrubs cards/assignments/roster/privileged controls/editors on **authorization denial, account change, org/event change, and permission downgrade** (`clearPrivileged`). Every load and mutation response is bound to a `(account, event, generation)` key and discarded if it changed in flight — so a **delayed claim-card response can't restore secrets** after the context changed. Both parallel fetches' auth failures are handled. The open print view **self-revalidates (~8s)** and closes on lost access or account change.

**Browser tests:** the open claim-card view closes after the account changes (verified in `a2d_r2_browser_test.mjs`).

## R2-F5 — Claim generation / recovery

- `issueClaim`/`reissueClaim` now **revalidate the generation at the write boundary** (optimistic check + bounded retry): if a concurrent reissue changed the generation, the op retries with the fresh one instead of writing a stale hash — so a re-assign can **never undo a newer reissue** (tested).
- Reissuing a **claimed** (active-device) pass **requires `confirm:true`** (revokes a live device); an unclaimed pass reissues freely; the response reports `wasClaimed`.
- The device recovery secret is **256-bit** and the client **verifies it persisted** before redeeming (private-mode storage block → the golfer is told, rather than silently consuming the pass).
- Distinct domains for signup (`signup:…`) vs claim (`claim:…`) secrets. **ADMIN_KEY rotation documented** in source (all derived cards/links invalidate; minted `sk`s keep working; rotate in a maintenance window then reissue outstanding passes).

## R2-F6 — Organizer workflow completion

- **Playing-group size is an explicit event setting** (`set-group-size`, default **foursome**), **server-enforced** on assign (a 5th into a foursome is refused `group-full` unless staff override) — not an arbitrary auto-fill parameter. UI selector + override confirm.
- **Bulk/team check-in** ("Check in all") checks in a whole team at once; grants no credential/GPS.
- **Walk-in + immediate assignment** (register → assign, no retyping).
- **Actual QR decoding + print layout:** a browser test screenshots a printed card's QR, **decodes it with jsQR**, confirms it is the golfer's opaque claim link (never the scoring code), **redeems the decoded link end-to-end**, checks the cards don't clip, and confirms **no email/phone** is exposed on the sheet.
- 144-golfer / 36-group simulation preserved.

## R2-F7 — Handicap & scoring history

- **Provisional-net labeling in the standings** (not just the assignment panel): a net-based view shows unset-handicap players as **"Hcp —"**, a **PROVISIONAL** tag, a `~` on the net value, and a footer note. `hcpSet` flows through `computeStandings`.
- **Tests:** a handicap change after scoring recomputes net on the same scores while gross is unchanged; an unset handicap surfaces as `hcpSet:false` while a real scratch is `hcpSet:true`; net/gross-vs-legacy parity re-verified.
- Cancellation/deletion/removal/reassignment-after-scoring and the capacity/oversized-group invariants are covered by the A.2d lifecycle + R2-F6 cap tests (promotion never auto-assigns; the group-size cap prevents oversized active groups; deterministic pids prevent duplicate scoring identities).

## R2-F8 — Prior A.2c verification

Added the **A.2c staff browser regression** (`a2c_browser_test.mjs`, 8 assertions): live counts, individual check-in, waitlist promotion (FIFO), cancel, signup-link redisplay, CSV import control, and contact-data visibility by role. The six A.2c findings remain covered at the source/engine level by the retained **`stage_a2c_reg_test.mjs` (45 assertions)**: live staff authorization + revocation, recoverable sandbox reset + purge-failure handling, strict FIFO with logged override, staff-UI stale-response + contact gating, retry-safe CSV import with duplicate/team grouping, and stable signup-link redisplay without rotation.

---

## Verification

**workerd tests (real SQLite + crypto), full sweep — all green**

| Suite | Result |
|---|---|
| phase0 | 85 |
| Stage A gps (+ R2-F3 recipient revocation) | 62 |
| A.2a engine (+ R2-F5 generation) | 103 |
| A.2b public registration | 43 |
| A.2c staff management | 45 |
| A.2d scoring integration (+ R2-F1/F6) | 89 |
| **A.2d recovery / failure injection (R2-F2, new)** | **13** |
| A.2d handicap math (+ R2-F7) | 10 |
| Stage A worker auth | 49 |
| Stage A runtime | 33 |
| Stage A consent client | 13 |
| Stage A.1 timezone | 16 |

**Browser tests:** A.2d **11**, **A.2d-R2 12** (QR decode, group-size cap, F4 privacy, bulk check-in), A.2b **11**, **A.2c 8** (new). Screenshots attached: staff Groups & passes (desktop — group-size selector, need-handicap, pass status, team check-in), claim-card sheet, public pass, A.2c staff regression.

**Builds:** `vite build` clean; worker `tsc --noEmit` clean; the A.2d UI files add zero type errors (the repo's pre-existing SPA `.json()`-unknown lint is unchanged).

---

## Changed test contracts

- A.2a redemption assertions use the client-bound contract (from the previous round); R2-F5 adds a "re-assign keeps the reissued generation" assertion.
- The gps self-join case remains split casual/managed/legacy; R2-F3 adds recipient-revocation assertions.
- The "checked-in but unassigned golfer has no credential" assertion now accepts 403 **or** 409 (the on-roster pre-check added for R2-F2 returns 409 for a golfer with no claim).

## Remaining limitations

- Net still falls back to 0 strokes for an unset handicap **in the arithmetic**, but every surface now labels those players PROVISIONAL and the data never records a fabricated handicap.
- The `TEST_MODE` fault injector and the `/api/__test/fault/:code` route return 404 unless `TEST_MODE=1` is bound (never in production); they exist solely for failure-injection tests.
- GPS **relay fan-out** now does one live `sk` read per in-group recipient per position (small groups; positions are throttled).
- The claim card's QR carries the claim secret (like a boarding pass): per-golfer, non-bearer after device binding, revocable/reissuable.

## Deployment safety (re-verified)

Git root `smiller6100/Greenside`. The only deploy mechanism is `.github/workflows/deploy.yml`, whose push trigger is **`stage-a-live-course` only** (byte-identical on every branch; also `workflow_dispatch`). Pushing `stage-a2-registration` triggers no workflow and cannot deploy; production source stays at `stage-a-live-course` `bebe2a6` and `main` `09dc27f`. The corrected commit `1ac0114` is local-only and modifies no workflow. **Nothing pushed, merged, or deployed** — awaiting owner authorization to push only the review branch.

**Paused for independent review before A.2e.**
