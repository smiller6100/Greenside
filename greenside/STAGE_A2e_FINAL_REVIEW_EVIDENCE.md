# Stage A.2e — Final-Review Evidence Pack

**Prepared for:** ChatGPT independent final source & deployment review
**Date:** 2026-12-11
**Branch:** `stage-a2-registration`  **Full commit SHA:** `0247439b07c7d0b12d1ca8d386fad782f4a27303`
**Status:** Evidence/analysis only. **No push performed** (awaiting explicit owner authorization). No implementation of the perf optimization, no sandbox-reset remediation, no new cycle.

Responds point-by-point to the final-review memo. New verification suites added this round (all green):
`stage_a2e_formats_test.mjs` (8), `stage_a2e_reset_verify_test.mjs` (15), `stage_a2e_pilot_security_test.mjs` (6).
Full regression now **864 passed / 3 pre-existing failures** across 22 suites.

---

## 0. Deployment-safety re-verification + full SHA

| Check | Result |
|---|---|
| Full 40-char commit SHA | **`0247439b07c7d0b12d1ca8d386fad782f4a27303`** (HEAD = branch tip) |
| Clean working tree | Tracked tree **CLEAN** (`git status --porcelain --untracked-files=no` empty). Untracked items are evidence artifacts only (reports, `a2e_shots/`, scratch scripts) — not in the commit, not pushed. |
| Exact remote SHA | `origin/stage-a2-registration` = `1ac0114c8f543d0b5d10856bd7aaf76c8ef0e6f6`; local ahead by exactly `39c9532` + `0247439`. |
| Workflow triggers | only `deploy.yml`, `on: push: branches:[stage-a-live-course]` + `workflow_dispatch`. Pushing the review branch triggers nothing. |
| Production branches | `stage-a-live-course` = `bebe2a61f1c57eb50a1c8de46a0bac4e2631e928`; `main` = `09dc27f14cf5b96ec612ec563201bbd0f4b4abfc` — **unchanged**. |
| Deploy run for review branch | **none** (`gh run list --branch stage-a2-registration` empty). |
| Preview deployment | **none** — there is no preview mechanism; the only workflow is the one deploy job. |

The exact commit `0247439…7303` is preserved for independent review.

---

## 1. Source hardening

Section 1 corrections, registration→scoring integration, authorization boundaries, credential lifecycle,
group limits and state persistence are exercised by the committed suites (`stage_a2d_scoring` 100,
`stage_a2d_recovery` 21, `stage_a2e_e2e` 45, `stage_a_gps` 65, `stage_a_worker_auth` 49, `phase1_org`
authz). The specific new-review ask:

**The net/gross scoring-format default is safe — evidence: `worker/stage_a2e_formats_test.mjs` (8/8).**
- The default is applied **only at round init** (`GolfRound.ts`, inside `if (!existing)`), so a pre-existing
  legacy round is never silently rewritten.
- It triggers **only** when `formats` is absent/empty/all-false:
  `formats = (rest.formats && …Object.values(rest.formats).some(Boolean)) ? rest.formats : { net:true, gross:true }`.
- An **explicitly selected format is preserved verbatim** — verified: a stableford-only outing keeps
  `{stableford:true}` with **no** net/gross injected; a gross-only outing keeps net **off**.
- The defaulted standings are **valid, not invalid**: net/gross are finite (no NaN), gross equals the real
  stroke sum, and an **unset handicap stays provisional** (`hcpSet:false`) rather than a fabricated value.
- The client guard `Object.keys(state.formats || {})` (`Round.tsx`) makes the live scorecard robust to any
  legacy format-less round that may already exist in storage (it would otherwise crash — the bug this fixed).

No format-less legacy event can produce invalid net standings, and no explicit selection is overridden.

---

## 2. Sandbox reset failures — full evidence

**Exact failing assertions (phase1_org_test.mts), verbatim output:**
```
FAIL: reset allowed on the test org
FAIL: sandbox reset succeeds
FAIL: reset clears the test org's event index (references only) (got 1, want 0)
Phase 1 org: 68 passed, 3 failed
```
Assertions: line 144 `…/reset …).ok` ("reset allowed on the test org"); line 290 `…/reset …).ok`
("sandbox reset succeeds"); line 292 `eq(g.events?.length, 0, …)` ("clears the event index").

**Root cause — a mock-harness limitation, not a product bug.** `phase1_org` runs the **real** DO classes
on an in-memory double: `class FakeStorage` implements only KV (`get/put/delete/deleteAll/list`) and
`FakeState` has no `transactionSync`/`blockConcurrencyWhile`. It has **no `.sql` (SQLite)**. The reset's
`reg/reset-outing` step purges the **SQLite-backed** registration store (`store.purgeAll()` →
`DELETE FROM golfer/registration/claim/idem`), which cannot run on `FakeStorage`. The step throws →
`/api/org/:id/reset` catches it (`failures.push({error:"unreachable"})`) → returns `{ok:false, error:"partial"}`
(409) and **does not clear the index** → all three assertions fail.

**Evidence of behaviour on the deployed baseline (`bebe2a6`):**
- At `bebe2a6`, `registration.ts` is **absent** and `GolfRound.ts` has **no `reg/reset-outing`** (registration
  doesn't exist on the deployed Live-Course branch). The reset there has no SQLite purge step.
- Running phase1 at `bebe2a6`: **`Phase 1 org: 71 passed, 0 failed`.** The reset test passes there.
- At the pre-A.2e review tip `1ac0114`: **68 passed, 3 failed** (identical). So the three failures were
  introduced when the SQLite registration purge was added to the reset path (A.2a–A.2c) and the KV-only
  mock could no longer run it — **not** by A.2e, and they are absent on the deployed baseline.

**Mock vs production reset implementations:**
- Mock: `FakeStorage` (KV only, no `.sql`) — `worker/phase1_org_test.mts` lines 13–37.
- Production: `/api/org/:id/reset` (`worker/index.ts` ~2097) → per-outing `GolfRound /reg/reset-outing`
  (`worker/GolfRound.ts` ~180) → `RegStore.purgeAll()` SQLite transaction (`worker/registration.ts`) →
  org `/reset` + `/reg-link-clear` to clear the event index. Real SQLite-backed DOs (`useSQLite:true`).

**Real-worker reset verification — `worker/stage_a2e_reset_verify_test.mjs` (15/15), the path the mock can't run:**
- **Event-index cleanup** ✓ — after reset, the test org's event index is empty.
- **Contact purge** ✓ — `reset.ok` is returned only when each outing's `reset-outing` reports `c.total===0`
  (golfer/registration/claim/idem rows, incl. email/phone, deleted); corroborated: the old signup link no
  longer opens registration (signup disabled + generation bumped).
- **Claim-path credential revocation** ✓ — a registration claim can no longer be redeemed after reset
  (claim table purged, signup disabled).
- **Retry after reset is safe (idempotent)** ✓ — a second reset still returns `ok:true` and the index stays
  empty. (The code also returns `409 "event index NOT cleared — safe to retry"` on a partial failure and
  only clears the index when every outing purged, so a transient partial never leaves a half-cleared state;
  `purgeAll` is idempotent, so a retry completes.)
- **Prod isolation** ✓ — a separate prod round is untouched; reset is refused on a prod org (403, `env!=test`).

**DESIGNED LIMITATION (flagged for review, not remediated):** `reg/reset-outing` is documented to
**"Never touch scoring state or `sk:*`."** It purges registration SQLite + the claim (redemption) path but
does **not** revoke an already-minted `sk` scoring credential or clear scoring KV state (`state.players`/
`state.scores`). Verified: a device that redeemed **before** reset can still score that outing's GolfRound
afterwards. **Recommendation:** if a full sandbox reset for reuse should also invalidate issued scoring
credentials and wipe scoring state, that is a scoped follow-up (clear `sk:*` + scoring state in
`reset-outing`). Not done here — awaiting review direction.

**Sandbox isolation ≠ sandbox reset (kept distinct):** *Isolation* (env separation — test outings never
touch prod rounds or personal histories) is verified in `stage_a2e_e2e` part O and by the prod-untouched
checks above. *Reset* (wiping test-org data for reuse) is a separate requirement, verified above with the
noted credential/scoring-state limitation.

---

## 3. Performance — delta/coalesced broadcast design (NOT implemented)

Measured local baseline (`stage_a2e_perf_test.mjs`, miniflare, 2-core sandbox — not production):
single score→observer p50 ~1 ms; GPS relay p50 ~1 ms; **simultaneous 144-score burst p50 ~2.0 s / p95 ~3.6 s /
max ~3.8 s**, 0 dropped. Cause: each score broadcasts the **full** round state to **every** socket — O(n)
payload × O(n) recipients per burst ⇒ O(n²).

**Proposed future optimization (design only):**
- **Score deltas:** on a score, broadcast `{type:"scoreDelta", pid, hole, strokes, rev}` instead of the full
  state; clients apply it to local state. Full state is still sent on connect/reconnect (today `GolfRound.ts`
  line 631).
- **Coalescing:** batch scores within a short window (~50–100 ms) into one broadcast, so a 144-score burst
  becomes ~1 broadcast instead of 144.

Design must satisfy (per the memo):
- **Preservation of acknowledged scores:** the authoritative per-score `storage.put("state", …)` is
  unchanged, so the delta is purely a notification; no score depends on the broadcast. Add a per-write `rev`
  and an optional `{type:"ack", rev}` to the sender; unacked writes replay on reconnect.
- **Reconnect synchronization:** on (re)connect the server sends the full state (as today), reconciling any
  deltas missed while disconnected; a `since-rev` request can fetch only missed deltas, and a detected `rev`
  gap triggers a full resync.
- **Correct leaderboard ordering:** leaderboard is computed client-side from the full local state; deltas are
  applied in `rev` order and the full-state reconcile on connect guarantees convergence, so ordering/ties stay
  correct (same `computeStandings` input).
- **GPS privacy:** unchanged — GPS (`pos`) relay is already per-recipient scoped (R2-F3 `liveVerifiedRecipient`)
  and separate from score broadcasts. A score delta carries only `(pid, hole, strokes, rev)` — never `sk`,
  position, or contact.
- **Legacy client compatibility:** negotiate per-socket capability at `identify`/connect (store on
  `serializeAttachment`); send deltas to delta-capable clients and a coalesced **full-state** at a throttled
  interval to legacy clients, so old clients still converge. No forced client upgrade.
- **Worker CPU / storage / network:** CPU drops (O(1) delta serialization + far fewer broadcasts vs O(n)
  full-state × n sockets); network egress drops from O(n²) to ~O(n) bytes per burst; storage write cadence is
  unchanged (keep the durable per-score put; batching puts is a separate, riskier step not proposed here).
- **No DO class change, no migration** — additive, capability-gated.

**Measured resource consumption available:** only the local latency baseline above (miniflare). Real
Worker CPU-ms, DO duration, and egress require production/wrangler-tail measurement, not available in the
sandbox. **Not implemented** — pending a review decision that it is necessary for the restricted pilot
(it is not required at pilot scale: single/sequential scoring is ~1 ms and nothing is dropped).

---

## 4. Competitive benchmarks (provisional)

Ratings remain **provisional pending independent review** (benchmark doc, changelog 2026-12-11). Acknowledged:
- **Mobile usability is 3/5 — below the agreed 4/5 target.** Physical-device validation and an accessibility
  (a11y) audit are retained as **explicit acceptance requirements** to reach 4.
- Full commercial outings are **not** classified complete while **shotgun starts, tee sheets, flights and
  divisions** remain outstanding (all 0–1/5 today).
- **Deferred payments are kept separate** from committed product capabilities and counted toward no rating.

---

## 5. Pilot security + deployment config

**Pilot registration is enforced server-side — evidence: `worker/stage_a2e_pilot_security_test.mjs` (6/6):**
- **Layer 1 — no org creation at pilot:** `/api/org/create` returns 403 ("limited pilot — creating new
  organizations isn't open yet") when `COURSE_MGMT !== "ga"` (`index.ts` ~2128). So **no prod orgs can exist**
  at pilot; only the owner-provisioned `gss-test-club` (env=test) does.
- **Allowed:** the `gss-test-club` (env=test) outing opens registration and a public signup succeeds; the
  resolved event is `env=test`.
- **Layer 2 — prod registration refused:** opening registration on an `env!=test` org is refused
  `403 "prod-registration-not-open"` unless `COURSE_MGMT==="ga"` (`index.ts` ~1981).
- **Layer 3 — public links cannot bypass:** `resolve`, `signup` and `claim` all gate on event env via
  `publicEnvAllowed(evEnv) = evEnv==="test" || COURSE_MGMT==="ga"` (`index.ts` ~1798/1818/1858/1916) →
  `404 not-open` for a non-test event at pilot.

**Deployment configuration (the actual deployed config is `greenside/wrangler.jsonc`; the deploy job runs
`wrangler deploy` with `working-directory: greenside`):**
- **⚠ CORRECTION — `keep_vars` / dashboard variables (my earlier "no `vars` block → vars survive" claim was WRONG).**
  Installed Wrangler is **4.95.0** (declared `^4.20.0`); `wrangler.jsonc` has **no `vars` block and no
  `keep_vars`**. Per Cloudflare's documented behavior, the Wrangler config is the **source of truth** and
  `wrangler deploy` will **delete plaintext dashboard variables** that are not in the config unless
  `keep_vars: true` is set. **Encrypted secrets** (set via `wrangler secret put` or the dashboard "Encrypt"
  option) are **not** affected by a deploy. Therefore:
  - If `COURSE_MGMT=pilot`, `PLATFORM_OWNERS`, `ADMIN_KEY`, `GOLF_API_KEY`, `GOLFCORE_KEY` are stored as
    **plaintext vars**, a CI `wrangler deploy` **would wipe them** (disabling course management, breaking
    auth/mapping). This is a **deploy risk, not a push risk** (no deploy occurs on a branch push).
  - **Remediation options (do NOT implement before source review — recommend):** (a) store these as
    **encrypted secrets** (`wrangler secret put` / dashboard Encrypt) so they survive deploy; and/or
    (b) add **`keep_vars: true`** to `wrangler.jsonc`. Either way, **confirm in the dashboard** whether each
    is currently a secret (safe) or a plaintext var (at risk) **before any deploy**, and re-confirm each
    value post-deploy. Note the deployed baseline has survived prior CI deploys, which suggests they may
    already be secrets — but this must be verified against the live config, not assumed.
- **`TEST_MODE` absent:** not in `wrangler.jsonc` and must never be set in the dashboard. Verified in-code
  that without it the `/api/__test/fault` route 404s and the DO fault op is inert (`stage_a2d_recovery` A2e-4).
- **Bindings preserved:** 8 Durable Objects (`GOLF_ROUND, COURSE_CATALOG, USER_PROFILE, LEAGUE, CUP_EVENT,
  ACCOUNT_CRED, RATE_LIMIT, ORG`), `ASSETS`, `AI`, `observability` — unchanged by A.2e
  (`git diff bebe2a6..0247439 -- greenside/wrangler.jsonc` is empty). Bindings are declared in the config,
  so they are preserved on deploy.
- **No destructive migrations:** migrations are `v1`–`v8`, all `new_sqlite_classes` (additive); no
  `renamed_classes`/`deleted_classes`. A.2e adds **no new class and no new migration**.
- **Existing personal golf, Ryder Cup and independent outings unaffected:** full regression green —
  `stage_a runtime` 33, `stage_a2d hcp math` 10, `cup_*` 31/23/13, independent/legacy outings via
  `stage_a2d`/`stage_a2c`, `stage_a GPS` 65 — all pass with the A.2e worker.

---

## 6. Rollback safety

**The proposed rollback target (`bebe2a6`) predates registration** — it has no `registration.ts` and no
`reg/reset-outing`; the registration→scoring **security enforcement lives in the code being rolled back**,
while the data persists in Durable Object storage. Consequences:

| Risk | Assessment |
|---|---|
| Re-enable self-join on registration-managed outings | **YES, real.** The sticky `regManaged` self-join guard is in A.2 `GolfRound.ts`. `bebe2a6` has no such guard, so after rollback the old code runs against existing DO state (`regManaged=true`) **without honoring it** → self-join becomes possible on former pilot outings. |
| Weaken scoring authorization | **YES.** A.2 credential-gated scoring (`canEditWho` requires a verified credential on managed outings) is in the rolled-back code. The old model authorizes scoring by group membership, not credential. |
| Leave existing credentials usable under older rules | **YES.** `sk:*` persist; GPS identity (F1/F2/F3, present at `bebe2a6`) still verifies them, but **scoring** reverts to the old ungated model on these outings. |
| Restore access to revoked devices | **Partial, real.** A revoked device's `sk` was rotated, so it still can't do GPS; but because old-code scoring isn't credential-gated on these outings, a previously-revoked device could **score** again by identifying the pid. |
| Expose retained registration or GPS data | **Retention, not active exposure.** Registration SQLite (golfer contact, claims) and scoring state remain in DO storage after rollback but are **unreachable via API** (the old code has no registration routes). Data is retained (not purged), not served. |
| Strand active registrations or scoring assignments | **YES.** Un-redeemed golfers cannot redeem (no claim route); assigned slots lose their registration linkage. A pilot event in flight would break for anyone who hasn't already redeemed. |

**Safe containment procedure (define before any rollback; no automatic destructive cleanup):**
1. **Prefer forward-fix over rollback.** Because the security enforcement is in the new code, patch forward on
   `stage-a2-registration` rather than rolling back to a pre-registration baseline.
2. If rollback is unavoidable, **do not roll back with active pilot events in progress.** First: disable
   registration on all pilot outings (`disable`), **end** those outings so no new self-joins/redemptions are
   expected, and export any needed results.
3. **Treat every managed pilot outing as insecure under the old code** (no self-join guard, no scoring
   credential gating). Close/retire them rather than leaving them live after rollback.
4. **Rollback does not purge data.** Registration PII, claims, and scoring state remain in DO storage. If the
   pilot is being retired, run the sandbox reset (test-env) to purge registration **before** rollback — and
   note the designed limitation that reset does **not** clear `sk:*`/scoring state, so full cleanup of issued
   credentials is a separate explicit step (not currently a feature).
5. **No automatic destructive data cleanup** is triggered by rollback; any deletion is a separate, explicitly
   authorized action.

---

## 7. Review evidence — accessible references

All paths relative to `greenside/` on branch `stage-a2-registration` @ `0247439b07c7d0b12d1ca8d386fad782f4a27303`.

| Artifact | Reference |
|---|---|
| Responsive screenshots (13) | `a2e_shots/*.png` (delivered); overflow report `a2e_shots/_overflow_report.json` |
| Screenshot + WS-bridge harness | `a2e_shots.mjs` |
| Full-field 144/36 acceptance harness | `worker/stage_a2e_e2e_test.mjs` (45) |
| Performance/reliability harness | `worker/stage_a2e_perf_test.mjs` (12); raw numbers `docs/_a2e_perf_raw.txt` |
| Formats-default safety (source hardening) | `worker/stage_a2e_formats_test.mjs` (8) |
| Real-worker sandbox-reset verification | `worker/stage_a2e_reset_verify_test.mjs` (15) |
| Pilot-security verification | `worker/stage_a2e_pilot_security_test.mjs` (6) |
| Regression runner + output | `run_all_tests.sh` → 864 passed / 3 pre-existing failed, 22 suites |
| Competitive benchmark document | `docs/COMPETITIVE_BENCHMARKS.md` (changelog 2026-12-11) |
| Deployment + rollback proposal | `STAGE_A2e_COMPLETION_PACKAGE.md` §10 + this doc §5–6 |
| Section 1 hardening results | `STAGE_A2e_SECTION1_RESULTS.md` |
| Production code changed by A.2e | `worker/GolfRound.ts`, `worker/registration.ts`, `src/screens/Round.tsx` |

---

## Next step

**Paused after assembling this evidence pack. No review-branch push performed.** The push is gated on the
owner's explicit authorization; on that authorization I will repeat the deployment-safety verification
immediately before pushing and push **only** `stage-a2-registration` @ `0247439b07c7d0b12d1ca8d386fad782f4a27303`.
No production deployment, no live-branch merge, no main merge, no new DO classes, no migrations, no
expenses, no payments, no A.3/Stage B/C/Issue #3.
