# Stage A.2d — Scoring Integration — Completion Package

**Branch:** `stage-a2-registration`
**Commit (full SHA):** `163a24a9176091f9769ebb2616501efbdb884bec`
**Status:** local only — **not pushed, not merged to the live branch, not merged to main, not deployed.** No new Durable Object classes, no Wrangler migrations, no new expenses, no payments. A.3 / Stage B / Stage C / Issue #3 untouched.

Stage A.2d connects the registration roster to live scoring: registered golfers are assigned to playing groups and each receives a secure, printable scoring pass that hands them exactly one scoring/GPS credential. All twelve required points are implemented, with the Stage A scoring/GPS security model preserved.

---

## 1. How it works (the model)

The registration roster (SQLite) and the live scoring roster (`state.players` + `sk:*` keys) live in the **same GolfRound object**, so assignment is a local, consistent operation — no cross-object handshake.

- **Assignment** (staff) binds a registered golfer to a stable scoring `pid` (one-to-one) and a playing group, and issues a **claim**. It does **not** mint a scoring credential.
- **A scoring pass** is a derived claim secret printed as a QR card. The golfer opens it once; that is the **only** way a registered golfer obtains a credential on a managed outing.
- **Redemption** mints the GPS/scoring session key (`sk`) — **once** — and launches the scorecard.

### Claim secrets are derived, not stored
`claimSecret = base64url(HMAC-SHA256(ADMIN_KEY, "claim:" + code + ":" + golferId + ":" + generation))`

Only the **hash + generation** are stored. Staff can therefore regenerate a card for printing and reissue a lost card (bump the generation; the old card stops working) without any secret living at rest — the same deterministic-derivation approach approved for the signup link in F6.

---

## 2. Required points → implementation

| # | Requirement | Implementation |
|---|---|---|
| 1 | Stable one-to-one golfer→pid | `assign` reuses the golfer's existing pid; unique `claim.pid` index enforces one golfer per slot. |
| 2 | Playing groups independent of registration/competition teams | Group is a `state.players[].group` attribute set at assignment; never derived from the registration team. |
| 3 | Assignment without retyping | `assign` reads the golfer's name from the registration row (`getGolfer`). Staff pick a group only. |
| 4 | Individual + bulk/team check-in | Check-in stays on the A.2c staff path (runBoard); unchanged and still grants no credential. |
| 5 | Walk-in registration + assignment | Walk-in via A.2c `create`; then `assign` like any registered golfer. |
| 6 | Secure individual scoring claims | Per-golfer derived secret; redemption validates scope + not-revoked + current eligibility + secret hash. |
| 7 | Atomic / recoverable credential issuance | `redeemClaim` is recovery-safe; `sk` minted once and never overwritten; a lost response is safe to retry. |
| 8 | No existing `sk` overwrite | `claim-redeem` mints `sk` only if absent (mint-once); re-redeem returns the same `sk`. |
| 9 | Lost-response recovery / safe reissue | Re-presenting a valid secret returns the same pid→same sk. Reissue bumps the generation for a new card. |
| 10 | Printable individual/group/bulk claim cards | `claim-cards` returns a re-derivable secret per assigned golfer; staff print sheet groups cards for cut-apart distribution (144/36 verified). |
| 11 | Prevent self-join bypass | On a registration-managed **org** outing, an ordinary (non-coordinator) WS `addPlayer` is refused — no slot, no sk. Coordinator path + casual rounds unchanged. |
| 12 | Preserve Stage A scoring/GPS security | GPS identity/consent/freshness paths untouched; credential-at-redemption, verified-identity-only pos, roster+generation checks all intact (gps suite green). |

**Check-in grants nothing.** Check-in only toggles the A.2c attendance flag; it never creates a scoring slot or credential (asserted).

### Lifecycle rules (defined, never silently destructive)
- **Unassign (unscored):** slot removed, sk purged, GPS cleared, claim revoked.
- **Unassign (scored):** player **and scores preserved** on the roster; only the credential is revoked (sk purged). A later re-assign of the same golfer re-attaches the **same pid** — an unchanged valid assignment is never detached, history never lost.
- **Cancellation / deletion (staff or public — same rules):** revoke the claim; a scored slot's recorded scores are **never silently deleted** (the scoring player is preserved; staff remove it only via an explicit, score-aware unassign).

---

## 3. Source changes

- **`worker/registration.ts`** — `claim` table gains `gen` + `used_at`; `deriveClaimSecret`; `issueClaim` (derived/random secret, generation, reissue); `redeemClaim` **recovery-safe** (no reject-on-used; records first use); `claimInfo`, `assignedClaims`, `getGolfer`.
- **`worker/GolfRound.ts`** — `/reg/` ops: `assign`, `unassign`, `autofill-groups`, `claim-cards`, `assignments`, public `claim-redeem` (mint-once sk). Self-join guard in the `addPlayer` WS handler.
- **`worker/index.ts`** — public `POST /api/reg/claim` (opaque `{orgId, pub}` → code, rate-limited, returns code only on a valid claim); staff `/api/org/:id/outing/:code/scoring[/assign|unassign|autofill-groups|claim-cards]` with live role re-check; `pub` attached to claim-cards for link building.
- **`worker/_reg_rt_entry.ts`** — test ops for the new engine surface.
- **`src/screens/PublicSignup.tsx`** — `#/claim/<orgId>/<pub>/<golferId>~<secret>` scoring-pass page (redeem → store credential → launch scorecard; secret stripped from the URL).
- **`src/screens/ScoringAssignment.tsx`** *(new)* — staff Groups & scoring passes panel: assign, auto-fill (confirmed), unassign (score-aware labels), printable QR pass sheet.
- **`src/screens/OutingDetailView.tsx`** — new panel + in-page nav (Overview / Registration / Groups & passes / Live) + real At-a-glance counts (registered / checked-in / not-arrived / waitlisted), replacing the "Planned" placeholders.
- **`src/App.tsx`, `src/styles.css`** — `#/claim` routing; `.sa-*` + print styles (professional inline SVG/lucide icons only, no emoji).

---

## 4. Verification

### workerd tests (real SQLite + crypto), full sweep — all green
| Suite | Result |
|---|---|
| phase0 | 85 passed, 0 failed |
| Stage A gps (identity/consent/freshness) | 58 passed, 0 failed |
| A.2a engine (F1–F4) | 96 passed, 0 failed |
| A.2b public registration (F1–F4) | 43 passed, 0 failed |
| A.2c staff management (F1–F6) | 45 passed, 0 failed |
| **A.2d scoring integration (new)** | **41 passed, 0 failed** |
| Stage A worker auth | 49 passed, 0 failed |
| Stage A runtime | 33 passed, 0 failed |
| Stage A consent client | 13 passed, 0 failed |
| Stage A.1 timezone | 16 passed, 0 failed |

**A.2d suite (`worker/stage_a2d_scoring_test.mjs`)** covers, against the real worker: assignment + stability + distinct pids; viewer/proshop cannot assign; assignment snapshot; wrong-secret and cross-golfer redemption rejected; successful redemption → sk; **re-redeem returns the same sk** (lost-response recovery); **concurrent redemption yields one sk**; reprinted card redeems to the same sk; self-join (new id **and** onto an assigned pid) refused with the assigned slot intact; **check-in grants no credential**; score → **unassign keeps player+scores** → re-assign re-attaches the same pid; unscored unassign removes the slot; **cancellation revokes the claim but never deletes recorded scores**; **revoked manager cannot assign** (live authorization); and a full **144-golfer / 36-group** run (bulk import → confirmed auto-fill into 36 foursomes → 144 distinct printable passes → one redeems to its slot, another golfer's card cannot).

Two prior assertions were updated to the new contract (not regressions): A.2a's redemption test now asserts recovery-safe semantics; the gps "self-join" case was split — a casual round keeps self-join (credential-at-creation GPS coverage retained) and an org outing now refuses it (new bypass guard). Both suites green.

### Browser tests + responsive screenshots (`a2d_browser_test.mjs`) — 9 passed, 0 failed
Real worker + built SPA on one origin: in-page nav present; real At-a-glance counts (no placeholder); assign via UI creates a group; auto-fill confirms then places everyone; claim-card sheet renders one QR per golfer; public pass page greets by name, offers the scorecard, and stores the credential on the device.

Screenshots: `/tmp/a2d_desktop_groups.png`, `/tmp/a2d_phone_groups.png` (390px), `/tmp/a2d_claim_cards.png` (print sheet), `/tmp/a2d_public_pass.png`.

### Builds
`vite build` clean. Worker `tsc --noEmit` clean; the new UI files (`ScoringAssignment`, and the A.2d additions to `OutingDetailView`/`PublicSignup`) add **zero** type errors. (The repo's SPA carries ~170 pre-existing `unknown`-typed `.json()` lint findings in `account.ts`/`HoleMapGL`/the older `PublicSignup` code; vite is the build of record and is unaffected — unchanged by A.2d.)

---

## 5. Known limitations / notes for review

- **Round code after a valid claim.** `claim-redeem` returns the round `code` so the scorecard can open. The code is not a scoring credential (scoring is gated by the minted `sk` + roster membership + verified identity, and self-join is refused on managed outings), so returning it only to a golfer who has just proven a valid claim is safe; the public **pre-auth** surface still exposes only the opaque `pub`.
- **Pass secret lives in the printed QR.** Like a boarding pass, the card's QR carries the claim secret; it is handed to a specific golfer, is per-golfer (no shared-group QR), and is revocable/reissuable by generation. No shared group QR authorizes impersonation (asserted).
- **Handicap at assignment defaults to 0.** Registration (A.2 scope) collects name/email/phone, not handicap; assigned players start at 0 hcp and can be adjusted on the scorecard. Not a regression.
- **`autofill-groups` fills remaining unassigned golfers in roster order** into groups of the chosen size, continuing after any existing groups; already-assigned golfers keep their pid/group. Competition/registration teams are deliberately not used as the grouping key.
- **`phase0_integration_test.mts`** remains a pre-existing, non-suite file that cannot run under Node strip-only mode (a parameter-property import); it is unchanged by A.2d and not part of the maintained runnable suite (`phase0_test.mts` is).
- Competitive-readiness claims here rest on the behaviors exercised by the tests and shown in the screenshots, not on assertion counts.

**Paused after A.2d — not starting A.2e.** Awaiting ChatGPT review and your explicit authorization before any further work, and no production deployment is authorized.
