# GSS Competitive Benchmarks

**Status:** Living document — the permanent competitive-quality standard for Green Side Strokes.
**Owner directive:** Every committed GSS product area must meet or exceed its relevant established competitors. A working feature is not sufficient; see the completion standard below.
**Last updated:** 2026-12-13 (Phase A golfer-identity: account linking, recovery, unified entry, walk-ups — review branch `stage-a3-identity`, pending independent review + pilot/physical-device acceptance).

**2026-12-13 — Package B2 scoring interface (review branch `package-b-everyday`).** GSS self-assessed
scoring-UX after the unified ScorePad: one-tap par/quick-pick/adjust/clear (measured in a real browser),
per-cell empty/pending/confirmed/conflict/rejected states, durable undo bound to the cell, consistent entry
across personal/group/team/Full-Card, durable offline scoring with exact-once reconnect. Self-rating **3
(meets)** on entry ergonomics and **4 (exceeds)** on offline durability, pending independent validation.
Competitor scoring-UI parity targets (18Birdies, TheGrint, Golf GameBook, VPAR; Squabbit's parallel-format
single card is **Verified 2026-12-05**) remain **[UNVERIFIED]** for the per-interaction comparison — they
require dated hands-on capture that the build environment cannot perform, and must be gathered before any
measured-parity claim. Do not treat GSS self-ratings as competitive parity until validated.

This file is maintained under version control and updated as capabilities ship and as competitor
capabilities are validated. It does **not** authorize any deployment, development phase, paid service,
competitor subscription, or expenditure. It records the standard and the current gap to it.

---

## How to read this document

**Verification discipline.** Competitor capabilities are recorded only from current documentation,
store listings, or hands-on observation, each with a source and an observation date. Anything not yet
validated is marked **[UNVERIFIED]** and must not be treated as fact. GSS ratings below are
**self-assessed** from the current codebase and are pending independent/competitive validation unless
a test-evidence row says otherwise.

**Rating scale (per individual capability, never aggregated to hide a weak one):**
`0` missing · `1` below competitive standard · `2` approaching · `3` meets · `4` exceeds · `5` demonstrably market-leading.

**Completion standard.** A capability is complete only with evidence of functional correctness,
appropriate security, usability, and the relevant competitive acceptance criteria — not merely that
code compiles, unit tests pass, a screen exists, or the basic workflow runs. Every committed core
capability must independently reach **≥ 3** before its product area is declared commercially complete;
target **≥ 4** for intended differentiators.

**Benchmark dimensions** evaluated where relevant: feature completeness, UX, visual quality, mobile &
desktop usability, accessibility, GPS/mapping accuracy, scoring accuracy, handicap accuracy,
performance, battery, reliability, connectivity-loss recovery, concurrent usage, data persistence,
security, privacy, registration, onboarding, administrative workload, reporting/exports,
customization/branding, infrastructure efficiency, pricing/value.

---

## Reference products

| Product | Primary area | Verification status |
|---|---|---|
| 18Birdies | GSS Golf (GPS, hole views, scoring, stats) | [UNVERIFIED] — validate via current app/docs |
| Arccos | GSS Golf (advanced stats, shot tracking) | [UNVERIFIED] |
| Golfshot | GSS Golf (GPS, yardages, visualization) | [UNVERIFIED] |
| TheGrint | GSS Golf (scoring, handicaps, stats, social) | [UNVERIFIED] |
| Squabbit | Course Management + casual outings/leagues/Ryder Cup | **Verified** 2026-12-05 (store + review aggregators) |
| Golf Genius | Course Management (professional tournament/league ops) | **Verified** 2026-12-05 (vendor docs) |
| Golf GameBook | Social golf, live scoring | [UNVERIFIED] |
| VPAR | Organized events, live leaderboard presentation | [UNVERIFIED] |
| Golf League Tracker | Recurring league administration | [UNVERIFIED] |
| Tagmarshal | Live GPS monitoring + pace-of-play / course operations | **Verified** 2026-12-06 (industry press + vendor) |
| Commercial golf mapping providers | AutoMapper (geometry, coverage, licensing, API) | [UNVERIFIED] |

### Verified competitor notes (2026-12-05)

**Squabbit** — free golf tournament & league app; core features free with no player/team caps (listings
cite up to ~1,000 players / 500 teams per event) and an optional "Host Pro" subscription for advanced
organizer features. 30+ formats incl. Stroke, Match, Stableford, Scramble, Best Ball, Four Ball,
Foursomes, Skins, Wolf, Nassau, Ryder Cup, with parallel formats on one scorecard and a different
format per round. Recurring leagues with one-tap duplication and season-long standings (FedEx-Cup /
sum / elimination). "Clubs" to group events with a member directory. GPS course maps, WHS handicap
calc, online registration with Stripe payments, printable scorecards/tee sheets/cart signs, live
leaderboards, and a **browser version so players can join without installing an app**.
Sources: apps.apple.com/app/id1556538444; getapp.com/all-software/a/squabbit; golfbreaks.com; capterra.com/p/10045332 (obs. 2026-12-05).

**Registration re-verification (obs. 2026-12-11).** Current listings confirm Squabbit's registration
feature set: **self-registration, waitlists, player caps, registration windows, and group registrations
with Stripe payments** (incl. mulligans/raffle add-ons), plus offline score sync and export. GSS matches
self-registration, waitlists, caps, team/group sign-up, and duplicate handling in the sandbox; GSS defers
payments by owner decision. Squabbit's browser-join uses a shared event code; GSS issues a **per-golfer
client-bound credential with live revocation** — a security distinction, not a feature Squabbit claims.
Golf Genius (Advanced tier, paid) confirms **Online Registration & Payments, portal/link self sign-up,
waitlist shuffle, spreadsheet/GHIN/master-roster CSV import, divisions/flights, tee sheets, custom fields,
and check-in/participant verification**. GSS does not yet have tee-sheets, flights, custom fields, GHIN
import, or payments. Sources: getapp.com/all-software/a/squabbit (updated 2026-10); getapp.co.uk/software/2098309/squabbit;
golfgenius.com/tm; intercom.help/tournament-management (2024–2025 release notes); marketing.golfgenius.com/tms-evaluation-chart (obs. 2026-12-11).

**Golf Genius (Tournament Management)** — professional-grade platform used by 11,000+ facilities in
60+ countries. Online registration + payment processing, open tee times/tee-sheet management, large
library of formats (single/multi-round, bracket, Ryder Cup, round robin), divisions/flights,
season-long competitions, custom event websites, live mobile scoring (players use the Golf Genius
app), TV leaderboards, custom sponsor content, text messaging, club-system integration, cloud-based;
"TM Club" tier lists a $200 one-time onboarding fee; MFA listed as "available soon."
Its management landing is an **Event/League Dashboard** — overview tiles plus a left-nav panel,
built to "manage tasks sequentially with fewer clicks"; **Event Dashboard+** (Oct 2024) consolidates
setup into one place, and **Quick Event Setup** streamlines single-round creation (obs. 2026-12-06).
Sources: golfgenius.com/tm; marketing.golfgenius.com/tms-evaluation-chart; intercom.help/tournament-management (Event/League Dashboard, Quick Event Setup); cpg.golf; golfbusinessnews.com (obs. 2026-12-05/06).

**Tagmarshal** — market leader in on-course optimization and pace-of-play management via GPS tracking.
Small GPS tags are clipped to golfers' bags or installed in carts (or given to caddies) and track **all
groups, including walkers** — not just carted groups. Data flows to a cloud dashboard / Analytics Hub
giving operators real-time oversight, bottleneck and geofence-breach detection, player-movement
insights, ranger dispatch ("on-course assistance sent as and when needed"), historical reporting, and
role-based dashboards. The model is hardware-based and effectively mandatory per group — the deliberate
contrast with GSS's **voluntary, phone-based, consent-driven** sharing (privacy-friendly, but coverage
depends on golfers opting in).
Sources: golfwrx.com/132437; ngcoa.org/info-centers/tech/tagmarshal; fitgap.com/products/tagmarshal; thegolfwire.com (GPS accuracy enhancements); golf.com/travel/tagmarshal (obs. 2026-12-06).

---

## GSS Golf — benchmark

Mature area of the product (live multi-player scoring, GPS/maps, Ryder Cup, side games). GSS ratings
self-assessed from the codebase; competitor cells [UNVERIFIED] pending validation. Target ≥ 3 for all
committed capabilities; ≥ 4 for differentiators.

| Capability | GSS now (self) | Target | Gap / acceptance criteria | Competitors |
|---|---|---|---|---|
| Casual live scoring | 3 | 4 | Multi-device live scoring via GolfRound DO; need measured <2s update + connectivity-loss recovery evidence | 18Birdies, TheGrint, GameBook [UNVERIFIED] |
| GPS & hole views | 2 | 3 | HoleMapGL satellite + tap-to-map + caddie view; need map-load <3s + green-center accuracy evidence | Golfshot, 18Birdies, Arccos [UNVERIFIED] |
| Personal scoring | 3 | 3 | Works; validate format edge cases | TheGrint, 18Birdies [UNVERIFIED] |
| Personal statistics | 2 | 3 | FIR/putts capture + stats screen; Arccos sets a high shot-intelligence bar | Arccos, 18Birdies [UNVERIFIED] |
| Handicaps | 1 | 3 | Per-hole handicap modes; no full WHS-grade engine; define accuracy criteria | TheGrint (WHS), Squabbit (WHS calc) [partially verified] |
| Friends & social | 2 | 3 | Friend cards + saved cups; validate vs social-first apps | TheGrint, GameBook [UNVERIFIED] |
| Side games | 3 | 4 | Strong: sixes/wolf/vegas/nassau/nines/bbb/bestball + team modes (intended differentiator) | Squabbit (many games) [verified], others [UNVERIFIED] |
| Ryder Cup | 4 | 4 | Full hardened competition engine (ownership, TOFU tokens, live scoring, corrections); differentiator | Squabbit (Ryder Cup) [verified] |
| Scorecard history | 2 | 3 | Cross-device saved rounds via UserProfile; validate retention/export | TheGrint, 18Birdies [UNVERIFIED] |
| Mobile usability | 2 | 3 | Mobile web; needs UX/visual benchmarking + accessibility pass | All [UNVERIFIED] |

---

## GSS Course Management — benchmark (committed commercial launch)

The commercial focus. Most capabilities are **not yet built** (Phase 1–3). Direct benchmarks:
**Squabbit** (free, organizer-friendly, browser-join) and **Golf Genius** (professional, registration/
payments/tee-sheets/websites/TV, app-based scoring). GSS ratings reflect the current codebase.

**Acceptance log — 2026-12-06.** The first controlled Phase 0/1 deployment shipped the organization
dashboard (`OrgCourse`). On first owner use it **failed UX acceptance** — owner's words: *"This doesn't
look easy to use… no clue what's going on here."* Root cause: every administrative control (staff,
branding, ownership transfer, sandbox reset) was presented as a flat vertical stack inside the narrow
personal-golfer layout, with no dashboard, no task priority, no use of desktop width, and no first-use
guidance. **Infrastructure acceptance** (security, org isolation, migrations, sandbox) **passed**;
**UX acceptance did not.** A full UI/UX redesign — a dedicated responsive course-management app shell
with a dashboard-first Overview — is under review before further course-management feature work. This
log entry modifies no code from the frozen deployment commit.

**Acceptance log — 2026-12-06 (Stage A build).** On branch `stage-a-live-course` (off the deployed
commit, not deployed): a responsive Course Management shell + dashboard-first Overview, and an
operational Live Course (real satellite map, live GPS markers, filters, group detail) built on the
existing org board. GPS security hardened (F1 verified identity, F2 persistent sharing-generation
consent + server freshness + round-completion/disconnect cleanup, F3 org/environment isolation),
with 36 logic-level automated tests plus unchanged regression (phase0 85, phase0-integration 40,
phase1-org 71). Pace is shown only as "Planned"; no fabricated pace or sample golfers. Still pending:
Durable Object runtime tests, real-device/browser testing, and independent source review before any
deployment. No competitive parity is claimed until those pass.

| Capability | GSS now (self) | Target | Gap / acceptance criteria | Benchmark (verified 2026-12-05) |
|---|---|---|---|---|
| Course/organization accounts | 2 | 3 | Built + server-tested (Organization DO, create, membership, isolation); pending real-course pilot + UX validation to reach 3. Test evidence: `worker/phase1_org_test.mts` | Golf Genius (facility accounts); Squabbit (organizer/clubs) |
| Staff management | 2 | 3 | Built + server-tested (5 roles, invite/accept/revoke, two-step ownership transfer, last-owner + self-escalation guards, all enforced server-side); pending UX validation. Test evidence: `worker/phase1_org_test.mts` | Golf Genius (staff) [UNVERIFIED detail] |
| Management dashboard & app shell (UX) | 1 | 4 | **Failed owner UX acceptance 2026-12-06** (see acceptance log) — initial org screen read as an internal settings page. Redesign in review: dedicated responsive shell, dashboard-first Overview (club identity, active outings/leagues, golfers playing, upcoming, live activity, quick actions, first-use guidance), 8-section nav, prominent Create Outing, honest available-vs-planned labeling, unobtrusive sandbox identity. Acceptance: a first-time owner can find and start the top tasks unaided; desktop uses full width; mobile usable on-course. | Golf Genius Event Dashboard+ (overview tiles + left nav, "fewer clicks"); Squabbit (simple, browser-first) [verified 2026-12-06] |
| Outings | 1 | 4 | Thin layer over GolfRound (OutingDash); no guided setup/formats surfaced; Phase 2. Target: setup <5 min | Squabbit (free, fast), Golf Genius (rich) |
| Registration | 3 | 4 | **Built + demonstrated (A.2e, sandbox):** public individual + team online sign-up, no app/account; duplicate-name handling; capacity + waitlist (FIFO promotion + staff override); staff walk-ins; idempotent-replay (no duplicate record). See A.2e assessment below. Gap to 4: payments (deferred by owner), custom fields, real-course pilot. | Squabbit (online reg + Stripe + waitlists/caps/windows) [verified 2026-10]; Golf Genius (reg + payments + portal sign-up) [verified 2026] |
| QR check-in | 3 | 4 | **Demonstrated (A.2e):** per-golfer client-bound QR scoring pass → browser redeem → live scoring, no app; individual + bulk/team check-in (runBoard-gated). **Phase A (self, `stage-a3-identity`):** one-QR-per-group check-in is now presence-only (Contract E — check-in grants no scoring); account-aware (a signed-in golfer's own slot is recognized). Gap to 4: measured guest QR-to-scoring on real devices + pilot. | Squabbit (browser join) [verified 2026] — GSS per-golfer client-bound credential + live revocation is a security advantage vs a shared join code |
| Golfer identity & account linking | 2 | 4 | **Phase A (self, `stage-a3-identity`):** a signed-in golfer's existing GSS account links to their outing slot (own/pending/claimed/guest), separate from the scoring credential (ownership never grants scoring); one account ↔ one slot per outing (index-enforced); staff claim/reopen with scores preserved; no account-id leaked in public views. 1,129/0 suite; identity 30/30. Gap to 4: cross-outing account attribution/history (Phase B) + pilot/physical-device. | Squabbit / Golf Genius (portal accounts) [verified 2026] — most outing tools treat the field as a roster, not as linked player accounts; GSS's account↔slot identity with credential separation is a differentiator |
| Account-based recovery (lost/replaced device) | 2 | 4 | **Phase A (self):** a signed-in owner re-homes their scoring credential to a new device without staff; credential rotated, prior device invalidated (last-writer-wins); cannot bypass staff reopen/revoke; ownership alone never mints scoring. recovery 9/9. Gap to 4: self-serve account recovery UX breadth + real-device acceptance. | 18Birdies/TheGrint (account login restores history) [UNVERIFIED]; outing-specific credential recovery is uncommon in event tools |
| Unified entry / join | 2 | 4 | **Phase A (self):** every entry path converges on one account-aware flow — group QR, typed outing code (→ find-your-name identify → group check-in), and personal invitation (links the account on redeem); public code is discovery + candidate-identify only (no scoring, no roster dump, enumeration-resistant). join 10/10. Gap to 4: a golfer "my outings" home + QR-free resume (Phase B), pilot. | Squabbit (single browser join link) [verified] — GSS adds account recognition + candidate identification across paths |
| Walk-up registration | 1 | 3 | **Phase A (self):** staff-configurable arrival policy — staff-only (default), self-request pending approval, or open self-registration; capacity/waitlist/duplicate enforced; staff approval queue; no walk-up grants a credential. walk-up 12/12. Gap to 3: auto-placement into a group on approval, pilot. | Golf Genius / Squabbit (staff add + tee sheets) [verified 2026] — self-service pending-approval walk-up is a GSS convenience |
| Competition formats | 1 | 4 | Engine strong in `lib/golf.ts` but not surfaced in outing/league setup; must verify each format end-to-end before exposing | Squabbit (30+), Golf Genius (large library) |
| Teams & flights | 1 | 3 | Team modes in scoring; flights not built; Phase 2 | Golf Genius (divisions/flights) |
| Shotgun & tee-time assignment | 1 | 3 | **A.3 (self):** one-tap shotgun assignment sets per-group starting holes; per-group start-hole editing. No tee-sheet / tee-time scheduling yet (Phase 2). | Golf Genius (tee sheets), Squabbit (tee sheets) |
| Leagues & seasons | 1 | 4 | Thin League DO; no season identity/standings engine; Phase 3 | Squabbit (recurring, one-tap dup, season standings), Golf Genius (season-long) |
| Scheduling & matchups | 0 | 3 | Not built; Phase 3 | Golf Genius, Golf League Tracker [UNVERIFIED] |
| Substitutes | 0 | 3 | Not built; Phase 3 | Golf League Tracker [UNVERIFIED] |
| League handicaps | 0 | 3 | Not built; Phase 3; define accuracy criteria | Squabbit (WHS) [verified], Golf Genius [UNVERIFIED] |
| Season standings | 1 | 3 | Placing-points only; no FedEx/elimination/composite; Phase 3 | Squabbit (FedEx/sum/elimination) [verified] |
| Tournament management | 0 | 3 | **Design baseline only, not built** (`docs/GSS_TOURNAMENT_DESIGN.md`, audit & design only). Per-capability rows in the *GSS Tournaments* benchmark below. | Golf Genius (multi-round, bracket), VPAR |
| Clubhouse displays | 2 | 4 | Live field board (Clubhouse.tsx + map); target TV leaderboard <2s updates | Golf Genius (TV leaderboards), VPAR [UNVERIFIED] |
| Live course GPS monitoring | 2 | 4 | **Operational:** voluntary opt-in live GPS sharing (lat/lng/accuracy/hole/timestamp) relayed over WebSocket, never stored beyond a throttled latest fix; positions are staff/admin-gated (not public); `posClear` when a golfer stops; map components exist (`CourseMap`, `HoleMapGL`); org board already returns per-outing positions. **Built (Stage A, branch `stage-a-live-course`, NOT deployed):** course-wide multi-event staff Live Course map reusing `CourseMapGL` (full-course framing, zoom/pan, numbered holes, center-on-group, full-screen) + event/group/sharing filters + measured/estimated/stale marker states + group detail (roster, sharing N/total, scoring hole, completed holes, server freshness + age, accuracy); plus GPS security hardening (verified identity F1, persistent sharing-generation consent F2, org/env isolation F3). **Future:** casual non-event golfers (explicit consent only — Stage B). Opt-in, phone-based, staff-only-precise model is a deliberate privacy advantage over mandatory hardware trackers. **Pending runtime + real-device validation and the owner pilot — no competitive parity claimed yet.** | Tagmarshal (hardware tags, tracks all groups incl. walkers) [verified 2026-12-06]; VPAR [UNVERIFIED] |
| Pace-of-play management | 1 | 4 | **Future development** — no pace engine today (only a basic board flag). Must be computed from real measured data and never fabricated; estimated positions stay labeled as estimates. Planned: groups-behind flags, bottlenecks, hole congestion, ranger-attention indicators, round-progress/field-flow. | Tagmarshal (proactive pace, bottleneck + geofence detection, ranger dispatch, Analytics Hub) [verified 2026-12-06] |
| Results & exports | 1 | 3 | Minimal; need standings/exports (PDF/CSV) | Squabbit (printable PDFs), Golf Genius (reports) |
| Branding | 0 | 3 | Not built; Phase 1/4 | Golf Genius (custom websites/sponsor content) |
| Customer administration | 1 | 3 | Single shared admin key today (platform-only after Phase 1); replace with org-scoped auth | Golf Genius (facility admin) |
| Pricing / value | — | 4 | TBD. Squabbit is free (organizer-friendly); Golf Genius charges (e.g. $200 onboarding on TM Club). GSS price point is a strategic decision | Squabbit (free) vs Golf Genius (paid) [verified] |

---

## GSS Tournaments — benchmark (DESIGN BASELINE ONLY, not built)

Per-capability rows for the accepted tournament design baseline (`docs/GSS_TOURNAMENT_DESIGN.md` — audit &
design only; no tournament code is authorized or written). "GSS now" is **0 (design only)** for every row;
each is benchmarked independently (parity-or-better per capability, never averaged). The primary bar is
**Golf Genius** (professional tournament ops, verified 2026-12-05 vendor docs); **Squabbit** (verified
2026-12-05) sets the free breadth/ease bar; **VPAR / Golf GameBook** [UNVERIFIED] set the live-leaderboard /
spectator bar. No parity is claimed until a phase is authorized, built, and validated.

| Tournament capability | GSS now | Target | Design reference / acceptance criteria | Benchmark |
|---|---|---|---|---|
| Single-round stroke play (net/gross) + finalize→history | 0 (design) | 3 | T0 Foundation; authoritative finalize from a settled managed projection (design §11.4), reuse GolfRound/RegStore/UserProfile | Golf Genius, Squabbit [verified] |
| Flights / divisions + per-division boards | 0 (design) | 3 | T1; per-division leaderboards + tie-breaks (design §1, §11.1) | Golf Genius (divisions/flights) [verified] |
| Mixed formats per round/division | 0 (design) | 3 | Competitions-as-set, read-only over one scorecard (design §11.1), reuse `lib/golf.ts` | Squabbit (parallel formats on one card) [verified] |
| Parallel competitions, one entry / one history | 0 (design) | 3 | One scorecard → many projections; one history record annotated per competition (design §11.2) | Squabbit (parallel formats) [verified] |
| Side games across the field (Skins/Wolf/Vegas/Nassau/Sixes/Nines/BBB) | 0 (design) | 3 | Reuse everyday engine as parallel competitions; applicability matrix (design §11.7) | Squabbit (many games) [verified]; GSS everyday side-games already strong (self 3) |
| Multi-round / multi-day / multi-course aggregate | 0 (design) | 3 | T2; aggregate standings computed from round DOs incrementally, not stored blobs (design §11.6) | Golf Genius (season/multi-round) [verified] |
| Cuts / qualification / advancement / playoffs | 0 (design) | 3 | T2 | Golf Genius [verified] |
| Match play / brackets | 0 (design) | 3 | T4; generalize existing `cup.ts` match engine (no parallel system) | Golf Genius (bracket) [verified] |
| Pairings / tee times / shotgun / waves | 0 (design) | 3 | T3; reuse A.3 shotgun assignment; tee-sheet scheduling new | Golf Genius (tee sheets), Squabbit [verified] |
| Operational flexibility (suspend/resume, shorten, cancel, DQ/WD/NC, penalties, subs) | 0 (design) | 3 | Staff-permissioned, audit-logged first-class states (design §11.3) | Golf Genius (event ops) [verified] |
| Integrity & audit (identity, ownership, audit trail, immutable rules) | 0 (design) | 3 | Part of T0 Foundation, not a later phase (design §7, §11); reuse Package A identity + GolfRound ownership | Golf Genius (official scoring/audit) [UNVERIFIED detail] |
| Live aggregate leaderboard / clubhouse-TV | 0 (design) | 3 | T5; reuse Clubhouse board; measured <2s incremental updates (design §11.6) | Golf Genius (TV boards), VPAR [UNVERIFIED] |
| Results & exports (PDF/CSV) | 0 (design) | 3 | T0+; reuse registration CSV/export pattern | Squabbit (printable PDFs), Golf Genius (reports) [verified] |
| Templates / duplication | 0 (design) | 3 | T3; reuse cup/league duplication intent | Squabbit (one-tap duplication) [verified] |

Architecture limits governing these (storage per-value cap, concurrent events, aggregate board load, cross-DO
consistency, no new DO/Firebase/paid service) are enumerated in design §11.6 and must be measured before any
parity claim.

---

### A.2e Registration → Scoring acceptance assessment (2026-12-11)

Ratings below are **demonstrated in the isolated test environment** (real worker in miniflare + built
SPA; 835 non-browser + 48 browser assertions, a full 144-golfer/36-group end-to-end run, perf/reliability
measurement, and 13 responsive screenshots at 320/375/390/430/tablet/desktop). They are **not** production
or real-device results, and no pilot has run yet — so each is capped below "market-leading" until real-course
validation. Demonstrated GSS behaviour, verified competitor capability, and unverified assumptions are kept
distinct. Capabilities are rated individually; weak areas are not averaged away.

| Capability | GSS (demonstrated, sandbox) | Evidence | Competitor (verified) | Gap to next level |
|---|---|---|---|---|
| Public registration | 3 | Individual sign-up, no app/account; idempotent replay | Squabbit online reg + Stripe [2026-10]; Golf Genius portal sign-up [2026] | Payments (deferred), custom fields, pilot |
| Team registration | 3 | Team foursome sign-up; team structure preserved to check-in | Both support team/group registration [2026] | Flights/divisions; pilot |
| Registration capacity | 3 | Capacity enforced; overflow waitlisted; never oversells | Squabbit player caps/windows [2026-10] | Per-flight caps |
| Waitlist management | 3 | FIFO promotion + explicit staff override; waitlisted never consume capacity | Squabbit waitlists [2026-10]; Golf Genius "shuffle waitlist" [2024] | Auto-promote + notifications |
| CSV import / export | 3 | Import preview (duplicate-name flagged) → commit; per-group idempotency; CSV export route (PII-gated) | Golf Genius spreadsheet + GHIN import [2026] | GHIN/handicap-provider import |
| Check-in | 3 | Individual + bulk/team; runBoard-gated; viewer refused | Both support check-in [2026] | Kiosk/self-check-in |
| Playing-group assignment | 3 | Auto-fill 144→36 foursomes + capacity-aware manual moves; server-enforced caps + below-occupancy guard | Golf Genius pairings/tee-sheets (richer) [2026] | Tee-sheet/shotgun assignment |
| **Registration→scoring integration** | **4** | Per-golfer client-bound QR pass → browser redeem → live scoring, no app; real QR encode/decode; live revocation; lost-device reissue/recovery; cancellation score-safe | Squabbit browser-join [2026] (shared code, no per-golfer client binding); Golf Genius app scoring | Real-device + pilot to reach 5 |
| Scoring-pass distribution | 4 | Bulk printable per-golfer QR passes (144 in one sheet), no contact PII; each secret golfer-specific | Squabbit printable scorecards [2026] | Email/SMS delivery (payments-adjacent) |
| Mobile usability | 3 | 13 screens at 6 widths, 0 horizontal overflow; browser-only no-app flow; clean empty/ready states | All competitors [UNVERIFIED mobile detail] | Real-device + accessibility (a11y) audit + pilot → target 4 |
| Organizer efficiency | 4 | One-call bulk import (144), one-call auto-fill (36 groups), one-call 144 passes, bulk check-in, walk-ins; staff ops p50 5–7 ms (local) | Squabbit "so easy" reviews [2026]; Golf Genius rich but heavier | Guided setup wizard; pilot |
| Live scoring | 3 | All 144 identities scored full 18 holes; single-score propagation p50 ~1 ms (local); concurrent-safe; standings re-derived independently | Squabbit live + offline sync [2026] | Offline sync; real-device; see perf note¹ |
| GPS integration | 3 | Opt-in / withdrawal / revoked-device exclusion demonstrated; relay p50 ~1 ms, negligible credential-read overhead at full field; privacy-first opt-in | Tagmarshal hardware tags (all groups) [2026-12-06] | Pace engine; real-device |
| Reliability | 3 | Fault-injected interrupted assign/unassign heal on retry; no revoked-credential restore; no lost acknowledged score; no silent duplicate registration | — (infra claim; validate on real network) | Connectivity-loss recovery on real devices; production soak |
| Security & privacy | 4 | Client-bound passes (256-bit device secret); live credential revocation; trusted-context forcing (no client escalation); org/env isolation; no contact PII on prints; staff-privacy downgrade clearing; TEST_MODE inert in prod | — (GSS differentiator) | Independent security review; pilot |
| Cost & value | 4 | Cloudflare Workers Paid ($5/mo); no new expense; no payment processor | Squabbit free [2026]; Golf Genius paid (e.g. onboarding fees) [2026] | — |

¹ **Perf note (local, simulated):** a *simultaneous* 144-score burst serialized to ~2–3.7 s because each
score currently broadcasts the full round state to every connected socket (O(n²) fan-out under a thundering
herd). A single score propagates in ~1 ms and nothing is dropped; realistic (non-simultaneous) scoring is
unaffected. Recommended future optimization: delta/coalesced broadcasts. Not a correctness or data-integrity
issue; recorded as a scaling limitation.

## GSS AutoMapper — benchmark (research; bookmarked)

Research stage (see Issue #1). Commercial mapping-provider capabilities are **[UNVERIFIED]** and must be
validated before any parity claim. GSS ratings reflect the research harness, not shipped capability.

| Capability | GSS now (self) | Target | Gap / notes | Competitors |
|---|---|---|---|---|
| Course discovery | 1 | 3 | OSM/catalog-based; coverage unproven | Commercial providers [UNVERIFIED] |
| Geographic coverage | 1 | 3 | US-first assumption; not measured | [UNVERIFIED] |
| Green detection | 1 | 3 | Research ~90% recall at 0.6m NAIP (internal, offline); not validated/deployed | [UNVERIFIED] |
| Tee detection | 0 | 3 | Weak at 0.6m; needs 0.3m imagery | [UNVERIFIED] |
| Hole numbering | 1 | 3 | OR-Tools CP-SAT engine built; ~13–16/18 w/ connectivity in synthetic tests; self-flags most errors | [UNVERIFIED] |
| Yardage accuracy | 0 | 3 | Not established; target ≥95% green centers within 5 yd (validated) | [UNVERIFIED] |
| Hole visualization | 0 | 3 | Not built from auto data | Golfshot/18Birdies (manual) [UNVERIFIED] |
| Feature geometry | 0 | 3 | Not built | [UNVERIFIED] |
| Confidence calibration | 1 | 3 | Per-endpoint confidence in crowd-map merge; auto-map calibration unproven | [UNVERIFIED] |
| Automatic recovery | 1 | 3 | Numbering self-flags; no end-to-end recovery | [UNVERIFIED] |
| Course-level no-touch completion | 0 | 3 | Not achieved | [UNVERIFIED] |
| Mapping cost | — | 4 | $1,000 one-time research budget (separate; not for course-mgmt infra) | [UNVERIFIED] |
| Licensing compliance | 1 | 4 | OSM/ODbL + Ariad-weights licensing are open blockers for sellable output | [UNVERIFIED] |
| Commercial API readiness | 0 | 3 | Not a product | [UNVERIFIED] |

---

## Proposed engineering targets (require validation + defined measurement conditions)

These are proposed GSS targets, **not** measured competitor values. Measurement conditions to be
defined and recorded with each result; revise upward when evidence establishes a higher standard.

- Guest QR-to-scoring flow under **15 s** (typical).
- Live leaderboard updates under **2 s** (normal connectivity).
- At least **144 simultaneous golfers** per supported outing.
- Correct scoring across every supported format and tested edge case.
- GPS map load under **3 s** (defined representative conditions).
- At least **95%** of independently validated mapped green centers within **5 yards**.
- Under **20%** battery over a representative 18-hole round.
- Standard outing setup under **5 min**; standard league-season setup under **10 min**.
- **Zero** lost or duplicated acknowledged scores in tested failure scenarios.
- **Zero** unauthorized cross-organization access.
- **No required golfer app download** (browser join).

---

## Scope discipline

- **Committed launch:** GSS Golf (existing) + Course Management (outings + leagues, staged).
- **Competitive gaps to remediate:** the ≥3 shortfalls above in committed areas.
- **Future opportunities (not committed):** advanced multi-round tournaments, payments, pace-of-play depth, AutoMapper as a product.
- **Deliberately excluded for now:** anything requiring new recurring cost, paid competitor subscriptions, or a new phase without owner authorization.
- **Payments / financials — owner-deferred (2026-12-05).** No payment processing, billing, financial
  handling, or pricing enforcement is built or wired now. The architecture must stay **payment-ready**:
  keep a clean seam (e.g. an org-level entitlement/plan flag and event registration that could later
  carry a fee) so payments can be added without reworking accounts, outings, or leagues — but build no
  processor integration, no money movement, and no financial data storage until the owner decides to.
  Online registration ships as free sign-up; Stripe-style paid registration is a later, separate step.
- Do not auto-add every competitor feature; do not quietly downgrade a committed capability to declare a phase complete.

## Changelog

- 2026-12-05 — Initial version. Standard, rating scale, dimensions, and three product-area scorecards
  established. Squabbit and Golf Genius verified from current sources; all other competitors marked
  [UNVERIFIED] pending validation. GSS ratings self-assessed from the codebase.
- 2026-12-05 — Recorded owner decision: payments/financials deferred; architecture to remain
  payment-ready (clean seam) with no processor, money movement, or financial data for now.
- 2026-12-05 — Phase 1 (local): course/organization accounts and staff management built + server-
  tested (rating 0→2 each; pending pilot/UX validation). Org-scoped clubhouse rewiring still pending.
- 2026-12-11 — A.2e registration→scoring acceptance (sandbox). Registration rated 0→3, QR check-in 2→3,
  and a full per-capability A.2e assessment added (public/team registration, capacity, waitlist, CSV
  import/export, check-in, group assignment, registration→scoring integration [4], scoring-pass
  distribution [4], mobile usability [3], organizer efficiency [4], live scoring, GPS, reliability,
  security/privacy [4], cost/value [4]). Evidence: 835 non-browser + 48 browser assertions, a 144-golfer/
  36-group end-to-end run, perf/reliability measurement, 13 responsive screenshots. Competitor registration
  capabilities re-verified for Squabbit and Golf Genius (obs. 2026-12-11). All GSS ratings are sandbox-
  demonstrated, not production/real-device; capped below 5 pending a real-course pilot. A pre-existing
  live-scoring crash on org outings missing a scoring format was fixed (client guard + server default).
- 2026-12-11 — Independent-review acknowledgements (A.2e ratings remain PROVISIONAL until independent
  review): mobile usability stays **3/5, below the agreed 4/5 target** — physical-device validation and an
  accessibility (a11y) audit are retained as **explicit acceptance requirements** to reach 4. Full
  commercial outings are **not** classified complete while committed capabilities — shotgun starts, tee
  sheets, flights and divisions — remain outstanding (all currently 0–1/5). Deferred payments are kept
  **separate** from committed product capabilities and are not counted toward any rating.
- 2026-12-11 — A.2f release-safety corrections (demonstrated results): **Reliability** strengthened — the
  sandbox reset is now a secure DO-boundary **retirement** (revokes issued credentials, terminates/denies
  live and reconnecting scoring, stops+clears GPS, purges contact, concurrency-locked, idempotent-retry;
  F1 17/17), a registration-aware **emergency containment** mechanism replaces the unsafe pre-registration
  rollback target (F3 14/14), and claim-lifecycle concurrency is hardened (F2 13/13). An **automated
  accessibility audit (axe-core, WCAG 2.0/2.1 A+AA)** of the new registration + scoring-pass interfaces is
  now **clean (0 violations)** after correcting an ARIA toggle role, four text-contrast issues and a
  zoom-blocking viewport. **Mobile usability remains 3/5** against the 4/5 target: the a11y requirement is
  met, but **physical-device validation is still an open acceptance requirement** before 4. Full regression
  918 non-browser + 48 browser, 0 failures (the three prior phase1 mock reset failures are resolved via a
  real-SQLite-backed mock, assertions preserved). Shotgun/tee-sheets/flights/divisions remain outstanding;
  payments remain separate and deferred.
- 2026-12-11 — A.2h employee-workflow & UX refinement (demonstrated, sandbox/emulated). **Organizer
  workflow** reworked end-to-end: a confirmed GROUP registration now **auto-forms a named playing group
  with no staff action and no credential issued** (membership and scoring credentials are now separate
  layers — registered golfer / playing-group membership / scoring-pass issuance / redeemed identity);
  individuals pool; explicit, idempotent `place` / `issue-passes` / `revoke-pass` / `remove-member`
  operations with move-preserves-credential and revoke-distinct-from-removal. The outing page now has
  **one authoritative roster** (grouped + flat-list views, collapsible groups, search, unassigned pool,
  per-golfer check-in / pass status / handicap / move / remove, group rename and bulk issue/print/check-in)
  — the previously duplicated registration roster is behind progressive disclosure, duplicate stat tiles
  and nonfunctional PLANNED sections are removed, and auto-formation is immediately apparent without
  refresh or Auto-fill. Evidence: full regression **984 non-browser assertions, 0 failures** (incl. the
  144-golfer/36-group end-to-end run); new auto-formation + decoupling suite **A.2h 26/26**; **axe-core
  a11y of the staff outing views now clean (6/6, 0 material violations)** after labelling selects, naming
  QR SVGs and correcting tile/badge/button contrast; **mobile + desktop walkthrough screenshots** of the
  consolidated workflow captured against the real app via the committed `ux/walkthrough.mjs` harness.
  **No ratings increased.** Mobile usability **remains 3/5**: the consolidated workflow and a clean a11y
  audit are demonstrated, but **physical-device validation and a real-course pilot remain the open
  acceptance requirements** before 4/5, and all GSS ratings stay capped below 5 pending that pilot.
  Shotgun starts, tee sheets, flights and divisions remain outstanding; payments remain separate/deferred.

---

## Course Intelligence & completed-round import — benchmark (committed, DESIGN ONLY, not built)

Per-capability targets for the owner-committed capabilities (`docs/GSS_COURSE_INTELLIGENCE.md`,
`docs/GSS_ROUND_IMPORT.md`, `docs/GSS_COURSE_DATA_QA.md`). "GSS now" is **0 (design only)**; each benchmarked
independently (parity-or-better, no averaging). Not built; no parity claimed until a phase is authorized.

| Capability | GSS now | Target | Benchmark |
|---|---|---|---|
| Live pace-of-play / bottleneck ops | 0 (design) | 3 | **Tagmarshal** (GPS tags on bags/carts, real-time bottleneck alerts, 360° coverage, ranger + clubhouse/TV views — golf.com, thegolfwire, verified 2026-12-14) |
| Historical pace analytics (9 vs 18, per-hole, trends) | 0 (design) | 3 | Tagmarshal historical dashboards [verified 2026-12-14] |
| Hole/course performance (score dist, difficulty, FIR/GIR/putts) | 0 (design) | 3 | 18Birdies/TheGrint/Arccos-style analytics [UNVERIFIED detail] |
| Course-manager analytics dashboard (filters, drill-down, export) | 0 (design) | 3 | Golf Genius / Tagmarshal operator dashboards [verified 2026-12-14] |
| Course-data QA/QC (provenance, cross-source, discrepancy, audit) | 0 (design; B3 basic par/SI) | 3 | GHIN/USGA course DB, GolfCore/GolfCourseAPI data quality [UNVERIFIED detail] |
| Completed paper-scorecard import (OCR, multiplayer claim, dedupe) | 0 (design) | 3 | 18Birdies/TheGrint scorecard scan; GHIN manual entry [UNVERIFIED detail] |

GSS differentiator for Course Intelligence: **phone-GPS + existing scoring, no hardware tags** — lower cost,
consent-gated — vs Tagmarshal's tag/cart hardware model. Dated hands-on competitor validation is an open gate.


## Flow & UX directive (permanent, mandatory)
The owner's permanent Flow & UX / QA-QC directive applies to all work in scope here: flow, simplicity,
organization, uniformity, visual quality, screen-space efficiency, performance and ecosystem consistency are
mandatory acceptance criteria — working code is not completion. Full text in `docs/GSS_QUALITY_GAPS.md`
(Flow & UX directive); summary in `CLAUDE.md`. Evaluate every feature against it (pre-implementation journey
design, shared architecture, real running-app self-review, systemic audit of each reported defect).
