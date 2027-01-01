# GSS Quality-Gap Register — Everyday Golf (expanded)

**Status:** Living document under the Product Quality Charter (§12, §15). Audit + design proposal — authorizes no implementation, deployment or expense. Each remediation proceeds only on explicit owner approval.
**Scope:** everyday golf (owner-approved slice), expanded per the independent review. Severities revised; packages revised to A–E; a reconciled account/history architecture for Package A ↔ outing Phase B is included so the work is not duplicated.
**Evidence discipline:** findings from a running-app mobile walkthrough + source review; ratings self-assessed vs `COMPETITIVE_BENCHMARKS.md`; items needing the deployed pilot marked (pilot) with explicit pending acceptance scenarios (never a pass inferred from source).
**Last updated:** 2026-12-13.

---

## Revised findings (severities updated; evidence preserved)

| ID | Journey | Gap | Impact | Severity | Classification / root cause | Acceptance criteria | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| EG-1 | J10 History/stats | Stats screen depends on a prior syncDown (doesn't trigger one itself); a cold open to Stats on a new device can show stale/empty | Signed-in golfer may not see their history immediately on a new device | High | **Retrieval/projection + trigger** — NOT architectural; UserProfile store + bidirectional merge exist | Signed-in golfer sees identical history/stats on any device immediately, incl. cold open to Stats | Open |
| EG-5 | J8 Offline scoring | Offline / weak-connectivity score entry + reconnect reconciliation unverified | On-course dead zones could drop/stall scores | **Critical until verified** (unverified behavior, not yet a confirmed defect) | WebSocket live scoring; offline queue/reconcile unproven | Offline scores reconcile exactly once on reconnect, no loss/duplicate, on a real device | Open (pilot) — blocks commercial completion |
| EG-9 | J9 Completion/review | Finish → review → next-action flow unconfirmed on a real round | Possible abrupt/unclear ending | High (acceptance) | WebSocket-dependent; not exercisable in harness | Clear final card, meaningful summary, save-to-history confirmation, obvious next action (pilot) | Open (pilot) |
| EG-3 | J5 GPS/hole views | Map-load time, green accuracy, battery unverified; OSM-less coverage maturing | Core GPS value unproven, inconsistent by course | High | Mapping engine/coverage maturing | Map-load <3s, green-center accuracy target, measured battery, on representative courses (pilot) | Open (pilot) |
| EG-4 | J2 Course select | Unmapped course silently becomes generic/demo; find→tees→holes thin for unmapped | A real course can start misrepresented | **High** (raised) | Course DB/OSM coverage; honest-state labeling missing | Correct mapped round for a common course or scan in <1 min; unmapped clearly labeled, never faked | Open |
| EG-7 | J10 Guest migration | No explicit, user-visible guest→account migration confirmation (plumbing exists via syncDown merge-and-push) | A guest's early rounds may silently not associate / duplicate | **High** (raised) | Partial: merge-and-push exists; explicit confirmation + duplicate-safety missing | On sign-in, "add N device rounds to your account?" with duplicate-safe reconciliation | Open |
| EG-6 | J10 Stats depth | FIR/putts only; below the shot-intelligence bar | Serious golfers out-grow it | **Med–High** (raised) | Stats scope intentionally lean | A meaningful derived stat set with minimal entry; derived vs entered distinguished; unknown-vs-zero preserved | Open |
| EG-2 | J10 Handicap | No WHS-grade engine; no posting | Can't be an "official" handicap home | Med | WHS + posting deferred (product/cost decision) | Documented method + honest labeling, or a posting path; accuracy stated | Open (owner decision) |
| EG-8 | J1/J10 Gate consistency | Menu shows locked items vs direct-nav empty state | Minor inconsistency | Low | Two independent gate checks | One consistent signed-out treatment everywhere | Open |
| EG-9 | J5/J10 Unit consistency | Distance-unit pref (yd/m) applies to My Bag only; on-course GPS + club-rec are hard-coded yards | Metric golfers still see yards on course | Med | Unit pref not threaded through HoleMapGL/clubrec; shared store now exists (`src/lib/prefs.ts`) | Unit flows to every distance display via the shared store | Open |

New observations from the expanded walkthrough (design-judgment items, not individually delegated to the owner): J1 lacks a persistent everyday nav / foregrounded resume; J2 lacks nearby/favorites at selection; J3 doesn't offer one-tap friends or invite-at-setup though the account stores friends; J3 shows an ambiguous Net+Gross default. These are folded into the packages below and resolved by design.

## Reconciled architecture — Package A ↔ outing Phase B (one authoritative history/attribution store)

**Finding from auditing existing sync (answering the review's question): GSS already has the right foundation — do NOT build a parallel system.**

- **Authoritative store:** `UserProfile` (one DO per account) is THE per-account history/attribution store. It already holds round snapshots (`round:` keys), isolates test rounds (`troom:` prefix — sandbox isolation already present), and exposes merge/list/delete.
- **Everyday rounds:** already write snapshots via `pushRound` / `syncDown` (merge down, push up). Keep this.
- **Outing Phase B:** on outing-round finalization, attribution writes a round snapshot into EACH linked account's `UserProfile`, keyed by account, carrying provenance — **eventId (outing), roundId (code), participantId (golferId)** — the stable identifiers already defined in the Phase A identity spec. Phase A's account↔slot link tells us which account receives the result. Everyday + outing + league history then live in one store, derived into stats/handicap uniformly.
- **Authoritative results & correction:** the finalized snapshot is the record; a correction updates the same (participantId, roundId) snapshot; a reopen/wrong-account correction re-points attribution without deleting scores (Phase A reopen already preserves scores).
- **Guest migration:** `syncDown` merge-and-push already migrates device rounds on account creation/sign-in; add an explicit confirmation and duplicate-safety keyed on roundId.
- **Account switching / deletion:** account is id+secret keyed (exists); deletes use tombstones (exist).
- **Offline reconciliation:** the live-scoring offline queue (Package B) feeds the snapshot on completion; snapshot sync is eventually-consistent and duplicate-safe by roundId.
- **Sandbox isolation:** preserved via the `troom:`/env split; test rounds never mix into real history.

Net: Package A is **integration + projection work on an existing, sound store**, explicitly shared with Phase B attribution — not a new architecture and not a parallel implementation.

## Revised remediation packages (prioritized; visual quality mandatory within each; each owner-gated)

- **A — Unified account, history & statistics foundation.** Make history/stats reliably reflect the account store on every device (EG-1, EG-8); explicit duplicate-safe guest migration (EG-7); the reconciled store shared with Phase B above. Highest everyday value; builds on shipped identity + existing UserProfile; no new infra. **Recommended first, co-designed with Phase B.**
- **B — Everyday scoring experience & reliability.** Round setup ergonomics + one-tap friends + invite-at-setup (J3); score entry/correction ergonomics + optional stats (J6); offline/reconnect (EG-5, Critical); resume; completion & review (EG-9). Correctness- and acceptance-critical.
- **C — GPS, course discovery & mapping confidence.** Nearby/recent/favorites + honest unmapped labeling (EG-4); golfer-facing GPS usability, accuracy, coverage, load time, battery, missing geometry, scorecard fallback (EG-3). No fictional course substitution.
- **D — Statistics, insights & handicap depth.** Meaningful stats with minimal entry — scoring distributions, FIR/GIR, putting, par-specific, course performance, personal bests, trends; optional advanced (scrambling, up/downs, sand saves, penalties, miss direction, club distances). Derived vs entered distinguished; unknown-vs-zero and format eligibility preserved (EG-6, EG-2).
- **E — Cross-platform integration & acceptance.** Validate everyday / outings / leagues / Ryder Cup share a familiar experience, coherent accounts, scoring components, GPS, history and appropriate statistics.

## Owner decisions (resolved 2026-12-13)
1. **Handicap (Package D):** DECIDED — the golfer enters their current GHIN/handicap index as a seed; GSS tracks forward from there in-app, honestly labeled "unofficial." No paid GHIN integration. (See `GSS_HISTORY_ARCHITECTURE.md` §6.)
2. **Mapping (Package C):** DECIDED — prefer $0 solutions with minimal manual work at the target quality; retain the ~$1,000 one-time ceiling with per-expenditure approval; no new recurring mapping service. Ongoing effort; does not block Package A. A concrete low/zero-cost mapping approach is to be worked up as part of Package C.
3. **Sequencing:** A first (co-designed with outing Phase B), then B, C, D, E — matches ChatGPT's recommendation; pending the owner's explicit go to implement Package A.

Everything else (nav model, nearby/favorites UX, default-format disambiguation, stats presentation, completion summary design, visual/ergonomics passes) is resolved through design and professional judgment within the packages, not delegated individually.

## Package A — retained outstanding obligations (conditional milestone acceptance)
Package A was conditionally accepted as a development milestone (NOT commercially complete, NOT
deployment-approved). The following obligations remain open and are tracked here:
1. **Authoritative managed projection** remains outing **Phase B** (not built). Managed personal
   copies stay provisional; ownership is verified and unverified attachment refused.
2. **Provisional managed scorecard detail must not imply verified individual scores** — provisional
   rounds are excluded from verified stats/handicap (D-1) and labeled "Pending / official"; any
   future detailed view of a provisional managed round must preserve that non-verified framing.
3. **Lifetime History accessibility beyond the 2000-record client cache requires pagination** —
   assigned to **Package B integration** (the 2000 figure is a display cache; full history is
   server-side; no realistic golfer reaches it, but browsing beyond it needs server paging).
4. **Pending/unsynchronized history must never be silently trimmed** — verified in tests; remains a
   standing invariant for all future work.
5. **Physical-device and deployed-pilot acceptance remain outstanding** (GATE 8 — never inferred
   from source; see the pilot scenarios below).

## Package B B-1 (durable scoring outbox) — status & automation boundary (branch `package-b-everyday`)
B-1 provides durable offline score entry with exact-once reconnect reconciliation. Independently
reviewed (C01–C10 accepted); targeted closure **D01–D06 applied** and re-tested:
- **D01** durable "Keep mine" conflict recovery (replacement persisted before the recovery record is
  dropped) — proven by `worker/b1_outbox_test.mjs` (failure + success paths).
- **D02** bounded legacy-revision protection (every legacy write advances the cell revision; cellMeta
  bounded so a 144-player field never bloats past the DO value limit) — `worker/b1_dclosure_test.mjs`
  + 144/36 e2e still green.
- **D03** authenticated-ready reconciliation boundary (replay gated on the server `identified` ack, not
  the pre-auth state; replay revalidates identity + session generation after awaits) — server tested;
  client path proven by the real-browser journey.
- **D04** per-device authorship, authorize-before-dedup, round/env binding, terminal-conflict
  preservation, replay-after-eviction safety — `worker/b1_dclosure_test.mjs` (test seam `TEST_MODE`).
- **D05** offline-shell update safety (refresh cached HTML on nav success; cache cleanup scoped to
  `gss-*`).
- **D06** full offline round journey — **real browser, real IndexedDB, real service worker, real DO**:
  `ux/b1_journey_test.mjs` (online → offline → offline reload (SW shell) → reconnect flush, exact-once,
  no duplicate/missing, measured ack latency, second device, concurrent tabs). Evidence screenshots in
  `ux/shots/b1_*.png` (amber "Saved · N offline" → green "LIVE" after flush).

## Package B B-1 — retained obligations D-closure (Obligations 1–4) + B2 scoring (branch `package-b-everyday`)
Closed during the B2 build, re-tested:
- **Obligation 1 — revision retention (no eviction that forgets correctness-critical history).** The
  authoritative per-cell revision now lives in **partitioned durable storage** (32 sharded keys, never
  evicted); the in-`state` map is a bounded NON-authoritative client hint only. So a stale basis-0 op on a
  cell whose hint was evicted still **conflicts** (the win decision reads the durable shard). Tested past
  1200 cells with real mirror eviction (`worker/b1_dclosure_test.mjs` OBL1); 144/36 full-field e2e green.
  Concurrency: scoring writes are **serialized by a single-DO write mutex** so a 144-golfer burst can never
  lose updates; shards are pre-warmed at DO construction so the write path stays synchronous.
- **Obligation 2 — session isolation.** "Authorized-ready" is bound to the exact socket + identity +
  session generation; `sendOp`/replay/`keepMine`/`useServer` re-check it; conflict recovery requires
  `entry.authId` to match the active identity; dedup outcomes are bound to the original op's target + author
  (`opid-mismatch` on reuse). Tested (`b1_dclosure_test.mjs` OBL2).
- **Obligation 3 — recovery, no false LIVE.** Terminal rejections (forbidden / bad-strokes / opid-mismatch
  / wrong-round-or-env) are kept, stop replaying, and surface a **Fix N** recovery bar with Discard; the
  indicator never shows LIVE while a conflict, rejection or storage error is outstanding
  (`worker/b1_outbox_test.mjs` #10).
- **Obligation 4 — full offline completion → confirmed completion → second device.** Demonstrated at the
  scoring layer by a real-browser test (`ux/b1_completion_test.mjs`, 7/7): 18 holes finished offline →
  terminate/reopen offline → reconnect → every hole flushes exactly once (no dup/clobber) → finalized local
  history (endedAt, 18 holes) → second device sees the complete confirmed scorecard. The signed-in
  cross-device **History + derived stats** portion is account/pilot-gated (EG-1/EG-9) and remains a Gate-8
  manual/physical-device item.

## B2 review — adjacent fixes A–F (closed, tested)
- **A Undo safety** — undo is bound to an immutable `cellId` (round:golfer-or-team:hole:kind); hole
  navigation, player switch, remote correction or account change discards a pending undo, so it can never
  modify the wrong cell. Undo applies through the durable outbox at the cell's current basis, so it
  conflict-gates against a newer remote edit rather than clobbering it.
- **B Score range** — ScorePad restored to the server-supported 1..30 range (was capped at 15); no
  accidental feature restriction.
- **C Revision reliability** — the shard pre-warm FAILS SAFE: a read failure leaves a shard UNRESOLVED
  (not an empty authoritative map), and the write path DEFERS the op (transient, keeps it queued to retry)
  rather than treating absent revision history as "never written". Tested with a forced-failure seam
  (`b1_dclosure_test` FIXC); atomic persistence of state+rev+dedup verified; writes serialized.
- **D Authorized readiness** — the client binds the server's `identified` response to the identity +
  session that INITIATED the identify request; a delayed/mismatched response, logout/relogin, account
  switch or credential change can never be mistaken for readiness of the new identity.
- **E Recovery display** — discarding a rejected edit rebuilds from the authoritative server base +
  remaining pending overlay, so the cell reverts to the server's value (the discarded optimistic value is
  removed, not left on screen).
- **F Completion** — the offline-completion test now asserts EXACT scores AND revisions (each hole rev = 1,
  no duplicate apply). Signed-in cross-device History + convergence is exercised in the local DO env
  against the REAL account DOs (`b2_account_history_test.mjs`, 9): device-2 sign-in sees the exact scores,
  the round is finalized/stats-eligible, and a duplicate push reconciles to a single record. Full account
  History UI on a second physical device remains a Gate-8 item.

## B2 source-review fixes 2A–2F (closed, tested)
- **2A Team clear** — the team ScorePad clear now sends a durable `teamScore` op with value null; the server
  REMOVES the cell (never records par). Tested (`b1_dclosure` 2A).
- **2B Undo vs remote correction** — undo also invalidates the moment the cell's value diverges from what
  this device's own change left (a remote correction to the same cell, which does not change cellId), so a
  stale undo can never overwrite an intervening authoritative correction.
- **2C Editable scorecard** — editing is exposed ONLY for an authorized scoring subject (casual: anyone;
  managed: own cell or coordinator); other golfers' scores are read-only. The editor is a real accessible
  dialog (role=dialog, aria-modal, Escape, focus management) reached by click OR keyboard (Enter/Space on
  the cell). Best-ball individual scores are preserved (the card edits individual scores).
- **2D Authorization-ready contract** — `isReady` requires server-VERIFIED identity for a MANAGED round
  (casual guests unaffected); a failed managed verification is not treated as ready (ops queue). The
  `identified` response carries a correlation nonce (rid) so an overlapping/stale identify is rejected.
  Tested (`b1_dclosure` 2D).
- **2E Retry/recovery** — a transient server defer now triggers automatic bounded exponential-backoff
  replay while connected+authorized (no manual reconnect); reconcile/sync-info reads are guarded against
  stale async results after an identity/session change; failed writes retain recoverable entered values.
- **2F Full History journey** — the signed-in scoring→History journey is exercised in a real browser
  (`ux/b2_history_journey_test.mjs`, 6): device 1 signs in, scores + finishes through the real ScorePad,
  the round syncs via the app's own push; device 2 (separate context) signs in and its **History screen**
  shows the round, with EXACT scores and a SINGLE record verified against the account. (Not a constructed
  snapshot upload.) Full account-History UI on a second PHYSICAL device remains a Gate-8 item.

## B2 continuation (owner section 8) — closed/tested this round
- **Undo ↔ revision** — undo now also invalidates when the cell enters a conflict/rejected state (an
  authoritative revision divergence was observed), in addition to the value-divergence guard; and the undo
  op is basis/revision-gated at the server, so it conflicts rather than silently overwriting an intervening
  authoritative correction.
- **Dialog keyboard a11y** — the Full-Card edit dialog now has real focus containment (Tab cycles within the
  dialog) and focus restoration (focus returns to the triggering cell on close), plus Escape + initial focus.
- **Combined offline-finish → History/Stats journey** — `ux/b2_history_journey_test` now scores the back nine
  OFFLINE, finishes offline, reconnects (exact-once flush), then device 2 signs in and its History screen
  shows the round with exact scores + single record AND its Stats screen derives from the finalized round
  (9/9). This closes the "current History test is online" gap.

**Still open (B2):** desktop two-column + full keyboard map across the app; actual satellite ScorePad +
group/team-control manual verification (on-course); team-SCORECARD (scramble card) inline editing; dated
hands-on competitor validation; physical-device/pilot acceptance.

## Tournaments (owner directive) — AUDIT & DESIGN ONLY
Tournaments are a committed first-class capability. The audit matrix, architecture (reuse-first: Organization
+ GolfRound + RegStore + golf.ts/cup.ts + UserProfile; no new DO class by default), lifecycle, setup wizard,
user journeys, phased plan (T0–T5), acceptance matrix and cost assessment are in **`GSS_TOURNAMENT_DESIGN.md`**.
Design only — implementation is separately owner-gated. Every existing scoring option/format/side-game/
handicap/GPS/stat must carry forward when tournaments are built (no silent omissions).

**Satellite expansion** — the HoleMapGL score-number tap opens the shared ScorePad popover (progressive
disclosure; compact chips preserved). Headless Chromium can't render maplibre, so this carries an explicit
Gate-8 manual-acceptance (on-course, real device); diagram screenshots are not accepted as satellite proof.

**Automation boundary (honest):** the automated browser journey drives the **single-player** per-hole
stepper surface, which renders deterministically headless. The **multi-player map/GPS entry surface**
(`HoleMapGL`) needs a live tile renderer and is **not** reliably automatable headless; its group/team
entry remains a **GATE 8 manual-walk** item (golfer + course employee, mobile + desktop, on a real
device). B-1 is **pending re-review of the D-closure and pilot/physical-device acceptance** — not
finally accepted, not deployed.

## Pending pilot acceptance scenarios (GATE 8 — never inferred from source)
- Offline scoring for N holes → reconnect → exact-once reconciliation, no loss/duplicate (EG-5, Critical).
- Live score update visible to the group <2s (J6).
- Map-load <3s + green accuracy + 18-hole battery on a representative course (EG-3).
- Completion → summary → history write → next action (EG-9).
- Same history/stats on a second real device immediately after sign-in (EG-1).

## B2 conditional acceptance (2026-12-13) — targeted corrections closed + retained release gates

ChatGPT conditionally accepted B2 as a development milestone and required four targeted safety corrections
before B3. All three code corrections are closed and tested; the fourth is this explicit gate-tracking.

**Closed, tested this round (branch `package-b-everyday`):**
1. **Offline-completion convergence (Correction 1).** Pending outbox ops now AUTO-reconcile to the
   authoritative GolfRound after the golfer leaves/finishes a round — no manual reopen — via an app-level
   reconciler (`PendingReconciler`) that reuses the proven `useRound` connect→identify→replay flow for each
   round with un-sent ops. An unresolved (un-synced) finished round is NOT promoted to eligible statistics or
   the handicap input (`Stats` settled-only gate) until its ops settle. Tests: `ux/b2_history_journey_test.mjs`
   asserts exact server scores, positive server revisions, EMPTY durable outbox, one account record, exact
   derived stats; `ux/b2_offline_conflict_test.mjs` asserts a competing authoritative edit during offline
   completion makes the stale op CONFLICT (surfaced, not silently applied) while uncontested holes reconcile.
2. **Keyboard scoring safety (Correction 2).** The numeric buffer binds to the hole/subject captured at the
   FIRST keystroke, so a delayed commit never lands on a hole navigated to mid-entry; hole-nav flushes to the
   captured hole first; activation keys (Enter/Space) reach a focused control instead of being hijacked; keys
   do nothing off the scoring Hole view (Leaderboard tab, dialogs, fields); range stays 1–30.
   `ux/b2_desktop_keyboard_test.mjs` (16/16).
3. **Undo (Correction 3).** Undo binds to the originating op's ACKNOWLEDGED revision (from its ack), not a
   rev+1 prediction, and the undo mutation carries that explicit expected revision so the server conflict-gates
   it — a stale undo can never overwrite a newer authoritative edit, even a same-value correction.
   `worker/b1_dclosure_test.mjs` C3 block (server contract) + client invalidation in `ux/b2_group_shots.mjs`.

**Retained release gates (Correction 4 — explicitly OPEN until verified; NOT waived by conditional B2
acceptance):**
- **Team-scorecard (scramble card) inline editing** — not yet implemented/verified. Open.
- **Production satellite usability** — the real `HoleMapGL` satellite ScorePad surface needs on-course,
  real-device acceptance (headless cannot render maplibre). Open (pilot).
- **Group/team authorization** — multi-golfer/scramble authorization on real devices. Open (pilot).
- **Physical-device acceptance** — all surfaces on real phones, golfer + course employee. Open (pilot).
- **Competitive parity** — dated hands-on competitor validation (Golf Genius/Squabbit/VPAR). Open.
- **Deployed-pilot acceptance** — the live-course pilot. Open (pilot).
These remain GATE-8 items, never inferred from source or harness, and carry forward into B3 and beyond.

## Committed future capabilities (owner directives 2026-12-14 — design/roadmap, not implemented)
Recorded in dedicated design docs; implementation NOT authorized (documentation/audit/design only beyond B3).
- **Course-data QA/QC** (`docs/GSS_COURSE_DATA_QA.md`) — triggered by a real defect (a par-3 displayed as a
  par-5). Per-field provenance/confidence/verification/versioning, cross-source validation, anomaly +
  discrepancy reporting, geometry-to-scorecard consistency, golfer reporting, authorized course-manager
  correction with audit/rollback, automated revalidation. Never fabricate / never silently overwrite / never
  auto-correct from estimated yardage. **B3-basic now:** `siReport` + new `parReport` surfaced in
  course-selection. **Mandatory B4 / Package C** deliverable + permanent gate for mapping providers/AutoMapper.
- **Course Intelligence** (`docs/GSS_COURSE_INTELLIGENCE.md`) — live pace-of-play ops, historical pace
  analytics, hole/course performance, course-management dashboards. Derived from the shared ecosystem (no
  separate stats system); dedupe across competitions; unknown ≠ zero; correct denominators (FIR excludes
  par-3s); consent + org isolation; phone-GPS (no hardware tags). Benchmark vs Tagmarshal/Golf Genius.
- **Completed scorecard import** (`docs/GSS_ROUND_IMPORT.md`) — photograph/upload a paper card for a round not
  played on GSS; unified with live + manual entry into one authoritative History/Stats/handicap; reuse OCR;
  confidence course match; multiplayer claim + duplicate prevention; never fabricate; **target B5**.

## Owner hands-on UX corrections (2026-12-14, from live mobile testing) — active in B5
These are owner-directed, from Sam's hands-on testing of the deployed build. Overarching: ONE cohesive app,
minimal friction, no unnecessary scrolling or duplicated info. Shared components across everyday/group/
leagues/outings/Ryder Cup; no parallel scoring implementation or second theme; future Tournaments inherit.
- **DONE (this pass):** §2 signed-in golfer auto-included as player 1 from the account (no typing own name);
  §5 from-tee distances labeled as an **approximate mapped-tee reference** (OSM tee ≠ selected tee color) and
  the geometry-conflict note reframed as a possible tee-reference difference (never force geometry to match
  the card). Example to investigate with real data: Legends at Merrill Hills White tees — hole 1 card 374 vs
  mapped 413, hole 6 card 301 vs mapped 383 (likely tee-reference/geometry, preserve separate provenance).
- **OPEN — next major UX work:**
  - §1 **Unified navigation + design tokens**: one reusable drawer built on the dark-green course-management
    look; shared width/colors/type/icons/spacing/selected-states/account-footer/backdrop/safe-area/a11y;
    context-appropriate items + role gating; direct access to My Bag + scorecard import; never show
    unauthorized items as active.
  - §2 (remainder) **Compact home/round setup**: smaller header, compact course/tee/hole controls,
    single-line player rows, one full-width "Add players" row opening a unified picker (search → friends →
    recents → discoverable golfers → guest → QR), multi-select without reopening, no duplicate self,
    privacy-respecting search; non-playing scorekeeper an explicit choice.
  - §3 **Single-screen personal hole view (no page scrolling)**: ONE authoritative scoring component in the
    satellite viewport (remove the duplicated score/fairway/putt controls below the map); all primary info +
    controls as compact dark translucent overlays; primary score controls anchored bottom for one-handed use;
    full card / group / settings open as sheets.
  - §4 **Overlay-aware camera fit**: fit real tee+green geometry + corridors, account for overlay dims +
    safe-area + header + scoring dock so tees/greens aren't clipped; dynamic viewport height (no fixed map +
    scroll); recenter/fit action; don't override intentional pan/zoom; recompute on hole/resize/orientation.
  - §6 shared across everyday/group/leagues/outings/Ryder Cup; §7 acceptance = real screenshots + measured
    scroll-height-vs-viewport + managed-event regression.

## Everyday round setup — players (owner UX, locked requirements)

These are permanent product requirements for the everyday (non-outing) round setup screen:

- **No signed-in self card.** The signed-in golfer participates IMPLICITLY. The setup screen must NOT
  render a self card, chip, row, label, avatar or name confirmation for them. The section is headed
  "Playing partners" and contains one full-width "Add golfers" control plus the selected additional
  golfers only. (Guests — anonymous, no account — still enter their own name, since they have no identity.)
- **Self handicap** is optional and lives under Advanced. It comes ONLY from the golfer's own
  account/history estimate or their explicitly entered seed — never from recent partners. Unknown stays
  blank and is distinct from an explicitly entered 0; a missing handicap is never treated as a verified
  scratch index.
- **One shared player picker** (`AddGolfers`) is reused across everyday/leagues/outings/Ryder Cup/future
  tournaments: search, friends-first, recent partners, add-by-exact-username (privacy-safe, no directory),
  guests, multi-select, dedup by stable account id (else normalized name), remove, 44px+ targets, dialog
  semantics (Escape, focus containment + restoration).

### Identity decision (§3 registered golfers) — current, deliberate

Selecting a "registered golfer" in the picker adds them to the setup by **display name** (with their
account id retained client-side only, for dedup). The round roster is created name-based; it does NOT
attach account IDs to authoritative participant/ownership state. This is intentional: a round creator must
never be able to claim another account's history, identity or scoring permissions simply by supplying an
account ID. True account-linked participation stays with the existing server-validated claim/invite flow
(QR / code), which distinguishes invited golfer vs verified participant vs authorized scorer. A fuller
"invite this registered golfer directly from setup" association is tracked as a Package-C / shared-identity
item, to be built on top of the existing claim pathway rather than by trusting a client-supplied id.

## Flow & UX directive (permanent — owner, mandatory for all current & future work)

"This didn't flow, it just worked." Working functionality is not feature completion. Every feature,
correction and enhancement is evaluated for its COMPLETE experience — flow, simplicity, organization,
uniformity, visual quality, efficiency, performance, ecosystem integration — as part of QA/QC.

- **Product standard:** GSS must feel like one professionally designed product. Everyday golf, group rounds,
  leagues, outings, Ryder Cup, tournaments, course management, clubhouse, History, Stats, My Bag and account
  share a common design language and interaction philosophy. Different competition rules must NOT feel like
  separate apps. A shared improvement benefits every applicable surface.
- **Pre-implementation review:** what is the user trying to do; where do they enter; what does GSS already
  know; what truly needs display/input; the natural next action; what steps can be eliminated; what to
  reuse; cross-surface impact; back/cancel/resume/error paths; how it compares to competitors. Design the
  whole journey before building isolated functionality.
- **Screen-space quality — avoid:** duplicate info, redundant controls, unnecessary labels, repeated account
  info, oversized panels, excess empty space, awkward truncation, clipped actions, inconsistent cards,
  unnecessary scrolling, repeated configuration, excessive confirmations, long explanatory text during a
  primary task, and multiple nav destinations leading to indistinguishable screens. Use progressive
  disclosure; don't hide essential functionality just to look clean.
- **Flow is an acceptance gate:** intuitive, predictable, efficient, visually coherent, easy to navigate and
  recover from mistakes, appropriate to device/environment. On-course: one-handed, outdoor-readable, large
  targets, minimal interactions, responsive GPS, uninterrupted scoring. Management: efficient desktop
  workflows, clear hierarchy, role-specific. Uniformity = consistent design/behavior, not identical layouts.
- **Shared architecture first:** before a new component/screen/hook/service, check if it already exists;
  prefer shared nav, tokens, cards, player selection, personal hole experience, satellite, GPS, scoring,
  scorecards, stats capture, My Bag, settings, status/loading/error states, account identity, sync/recovery.
  Format-specific adapters where needed; preserve authoritative scoring, permissions, ownership, integrity.
- **Post-implementation self-review (required):** inspect and use the ACTUAL running app — rendered screens,
  full journeys, navigation, hierarchy, spacing/alignment, touch targets, text overflow, scrolling, duplicate
  info, loading/error recovery, responsiveness, cross-module integration. Correct related defects in scope
  before presenting; don't wait for the owner to find obvious problems. A passing automated suite does not
  establish completion; tests must validate the intended owner experience (e.g. require ZERO signed-in
  self-card — never require one to exist).
- **Learn from each defect:** audit its systemic siblings (duplicate yardage → all hole experiences; card
  overflow → all shared cards/status/actions; wrong date → date provenance everywhere; two items → one
  screen → navigation clarity). Fix the underlying design problem, not just the reported symptom.
- **Definition of done:** not "compiles / tests pass / renders / primary action works / deployed." Done =
  applicable quality gates satisfied and the experience is cohesive, intuitive, efficient, accurate, polished.
  Distinguish: functionally implemented → UX refined → integration validated → real-world accepted → release
  ready. Don't present an earlier stage as full completion.

## Account / menu IA — status and deferred scope

Done (this slice): My Bag is its own route/screen; the account page links OUT to My Bag / History / Stats
(no embedded bag); the main drawer is grouped into **My golf / Competitions / Management** (shared nav);
the account landing shows the golf display name + @username header.

Deferred (substantial scope — needs explicit owner authorization before building, per the directive's
"document rather than silently expand" rule): a full account-landing split into focused SUBPAGES — personal
information, handicap, golf preferences, security & devices, privacy/data — plus a dedicated **Friends**
destination. These must move EXISTING functionality into real subpages/sheets (no nonfunctional
placeholders), reuse the shared navigation design system, and preserve auth, sync, privacy, permissions and
saved preferences. To verify on build: My Bag back-navigation from an ACTIVE round restores the correct
round and hole. Not started to avoid empty placeholder screens; proposed for a dedicated slice.

## Visual acceptance evidence
Representative running-app screenshots are committed under `docs/ux-evidence/` (mobile + desktop) so they
are available in the tree for independent review, in addition to the generated `ux/*_shots/` (gitignored).
