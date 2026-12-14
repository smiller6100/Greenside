# Stage A.2d — Review Corrections (F1–F8) — Completion Package

**Branch:** `stage-a2-registration`
**Corrected commit (full SHA):** `6e293832f896a2e15e6a672dd2de49360afd2306`
**Prior A.2d commit:** `163a24a9176091f9769ebb2616501efbdb884bec`
**Status:** local only — **not pushed, not merged, not deployed.** No new DO classes, no Wrangler migrations, no new expenses, no payments. A.3 / Stage B / C / Issue #3 untouched.

All eight findings are addressed, with new workerd + browser tests proving each. Full sweep: **523 engine/worker assertions + 22 browser assertions, 0 failing.**

---

## F1 — Single-use claim security (BLOCKER) → client-bound redemption

The previous "recovery-safe" contract returned the same `sk` for any presentation of the claim secret — you were right that this is **bearer-secret replay**. Replaced with **client-bound redemption recovery**:

- The claiming **device generates a 256-bit recovery secret**, persists it (`localStorage gs:claimrec:…`) **before** the first redemption, and sends it (raw, over TLS) with the claim secret.
- The **first** successful redemption **binds** `sha256(recovery)` into the claim row (`bound_hash`). Thereafter: the **same device** (same recovery secret) recovers the **same** pid/sk — safe for reload, lost response, and interrupted sk issuance; **any other device** presenting a copied/photographed QR is refused **`already_claimed`**, and **no unrelated sk is ever disclosed**.
- **Atomic / recoverable:** the bind runs inside `transactionSync`, so of N devices racing the first redemption **exactly one** binds and the rest get `already_claimed`; the `sk` is minted **once** (keyed on existence), covering both first-bind and interrupted-issuance recovery.
- **Reissue** (staff) clears the binding and bumps the generation (new secret; old card dead), so a fresh device can re-bind.

Tested (A.2a engine + A.2d worker): wrong secret; missing recovery; **two independent devices redeeming concurrently** (one binds, one refused); **copied-QR replay** on another device refused; **reload / lost-response** recovery by the bound device; **reissue** then fresh-device rebind; conflicting recovery credentials. The earlier recovery-safe assertions were **rewritten** to distinguish legitimate recovery from unauthorized replay.

## F2 — Credential revocation & reissue invalidate live access

Root cause found and fixed: clearing the socket's cached `verified` flag from another request **does not reliably propagate** to a hibernatable socket's next message (demonstrated). Now **every scoring/GPS mutation re-validates the credential against the live stored `sk`** (`identLive`) rather than trusting the cached flag. Consequences:

- Deleting/rotating `sk` stops the very **next** scoring and GPS message on an already-authenticated socket (proven with a live WebSocket in the test).
- **Reissue** rotates `sk`, invalidates the old device's live socket (`credentialRevoked`), and **preserves scores** (keyed by pid). The old card no longer redeems; the old `sk` no longer verifies.
- Distinct paths: **reprint unclaimed** (same secret, still claimable) vs **rotate/reissue** (new secret, binding cleared, sk rotated) vs **recover claimed** (same device) vs **staff-authorized lost-device recovery** (reissue). A reprinted card **cannot** expose an already-claimed credential to another device (tested).
- HMAC review: explicit **domain tags** (`signup:` vs `claim:`), fixed-charset inputs so `:` is an unambiguous separator, ADMIN_KEY never leaves the server, reissue = key/generation rotation. No paid infrastructure.

## F3 — Assignment / storage atomicity

- **Deterministic pid** derived from the stable `golferId` (`gp_` + HMAC-free sha256 slice). Concurrent assigns of one golfer therefore **converge on the same pid** — no duplicate players, no orphaned slots (tested with 3 concurrent assigns → exactly one player).
- The SQL claim is issued first; the KV player upsert is **find-or-insert**; so the SQL+KV sequence is **recoverable by simply re-running assign**. Unassign is **idempotent** (a second call is a no-op). Re-assign after unassign re-attaches the same pid with scores intact.

## F4 — Handicaps (no silent verified zero)

- Assigned golfers are **`hcpSet:false`** — never a silent "verified 0". Net scoring treats an unset handicap as provisional; gross is unaffected.
- Staff **set/correct handicaps** individually or in **bulk** (`set-hcp`, 0–54, fractional allowed); the panel flags **"N need handicap."** A real scratch (0, `hcpSet:true`) is distinct from unset.
- **No change to the scoring engine** (`golf.ts`): a dedicated math test proves gross ignores handicap and **net = gross − strokesOn(hcp, SI)** exactly as in legacy, and that the `hcpSet` flag is metadata only (legacy parity). Nothing fabricates an index; staff enter outing handicaps. Score ownership and team semantics unchanged.

## F5 — Registration-managed enforcement (complete audit)

Sticky **`state.regManaged`** (set when signup opens OR staff assign; never unset) gates **both** self-join **and scoring authorization**:

- **Roster creation:** WS `addPlayer` self-join refused on managed outings. Org outings **never expose the round coordinator token** (created but discarded at outing creation), so there is **no coordinator WS bypass** — a forged token is refused, and the coordinator-gated WS `claim` cannot mint a credential for an assigned pid.
- **Score mutation:** scoring now requires a **valid credential** on managed outings (not just group membership) — an unverified socket that merely identifies an assigned pid **cannot score** (tested). GPS already required it.
- **Capacity bypass:** assignment only assigns registered golfers; self-join refused; registration capacity enforced at submission.
- **Persistence:** managed status survives signup **close and rotate** (tested).
- **Preserved:** legacy org outings that never used registration, independent/casual rounds, personal golf, and Ryder Cup keep the Stage A behavior (a non-managed org outing still allows self-join — tested).

## F6 — Organizer workflow

- **Check-in** (A.2c) grants **no** scoring credential or GPS consent (re-tested here).
- **Walk-in** → register (A.2c) → **assign** (no retyping).
- **Groups:** auto-fill **previews** the number of new groups and **preserves** existing assignments; an **oversized-group warning** appears if a group exceeds 4; manual corrections via per-golfer assign/unassign; **playing groups** are kept distinct from **registration teams** and **competition teams** (panel copy + data model).
- **Scoring passes:** per-golfer / per-group / bulk printable QR cards expose **only name + group** (no email/phone); each shows a **pass status** (not opened / pass active) and a per-golfer **reissue** control.

## F7 — Prior A.2c corrections (evidence retained)

The A.2c suite (`worker/stage_a2c_reg_test.mjs`, **45 assertions, all passing**) continues to cover each finding: live staff authorization + revocation (re-proven here by a revoked manager being refused assignment); recoverable sandbox reset / purge-failure handling; strict FIFO with explicit logged override; staff-UI stale-response guards + contact-data gating; retry-safe CSV import with duplicate decisions + team grouping; stable signup-link redisplay without rotation.

## F8 — Scoring-history lifecycle

- **Unassign** (scored) preserves player + scores, revokes credential, **withdraws active GPS** (position cleared, live socket revoked) — tested.
- **Public cancellation = staff cancellation:** a registrant cancelling via the public manage link has their scoring claim revoked, same as staff (tested).
- **Scored-but-unassigned/cancelled:** the player stays on the scoring roster so the **leaderboard keeps the scores**, while **registration capacity is freed** (tested).
- **No duplicate identities:** the deterministic pid means a deleted/re-created assignment re-uses the same pid rather than spawning a second scoring identity.

---

## Verification

**workerd tests (real SQLite + crypto) — full sweep, all green**

| Suite | Result |
|---|---|
| phase0 | 85 |
| Stage A gps (identity/consent/freshness + managed/legacy self-join) | 59 |
| A.2a engine (F1 client-bound contract) | 101 |
| A.2b public registration | 43 |
| A.2c staff management (the 6 prior findings) | 45 |
| **A.2d scoring integration (F1–F8)** | **73** |
| **A.2d handicap scoring math (net/gross vs legacy)** | **6** |
| Stage A worker auth | 49 |
| Stage A runtime | 33 |
| Stage A consent client | 13 |
| Stage A.1 timezone | 16 |

**Browser tests (real worker + built SPA)** — A.2d **11**, A.2b regression **11**. (An A.2c browser suite was not built in A.2c; the A.2c staff behaviors are covered by its 45 workerd assertions, and the shared staff-panel UI is exercised by the A.2d browser run.)

**Screenshots** (attached to this message): staff **Groups & scoring passes** (desktop — now with handicap entry, "need handicap" count, and per-golfer pass status), the **printable claim-card sheet**, the **phone** layout, and the **public scoring-pass** page.

**Builds:** `vite build` clean; worker `tsc --noEmit` clean; the A.2d UI files add zero type errors (the repo's pre-existing `unknown`-typed `.json()` SPA lint is unchanged).

---

## Changed test contracts (called out)

- A.2a's claim-redemption assertions were **rewritten** from "recovery-safe = same sk on any re-presentation" to the **client-bound** contract (bind once; same device recovers; other device refused). This is the F1 fix, not a regression.
- The gps "self-join" case was split: a **casual** round keeps self-join (credential-at-creation GPS coverage retained); a **managed** outing refuses it; a **legacy** (non-managed) org outing still allows it.

## Remaining limitations

- Net standings use an unset handicap as provisional `0` **for display math only**; the data layer never records a fabricated handicap (`hcpSet:false`), and the panel flags missing handicaps so staff set them before results matter.
- GPS **relay** (who receives a position broadcast) still reads the cached `verified` flag for recipients; **authorization to send** GPS/scores is fully live-revalidated. A stale recipient stops receiving at their next message. Low-risk, documented.
- The claim card's QR carries the claim secret (like a boarding pass) — it is per-golfer, non-bearer after binding, and revocable/reissuable.
- `phase0_integration_test.mts` remains a pre-existing non-suite file (Node strip-only incompatible), unchanged.

## Push / deploy safety

The repo contains **no `.github/workflows` and no deploy triggers in `wrangler.toml`** — a branch push runs no CI and builds nothing. Deployment here is your manual copy-paste / Codespaces-Wrangler step, so pushing `stage-a2-registration` cannot deploy to production or preview. **I have not pushed, merged, or deployed anything** — say the word and I'll push only the `stage-a2-registration` review branch for ChatGPT to inspect.

**Paused for final A.2d review before A.2e.**
