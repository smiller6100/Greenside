# GSS Competitive Benchmarks

**Status:** Living document — the permanent competitive-quality standard for Green Side Strokes.
**Owner directive:** Every committed GSS product area must meet or exceed its relevant established competitors. A working feature is not sufficient; see the completion standard below.
**Last updated:** 2026-12-06.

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
| Registration | 0 | 3 | Not built; Phase 2. Criteria: online sign-up, no required golfer app download | Squabbit (online reg + Stripe), Golf Genius (reg + payments) |
| QR check-in | 2 | 4 | Join via QR → `#/r/CODE` exists; target guest QR-to-scoring <15s, browser-only (no app) | Squabbit (browser join) — GSS/Squabbit advantage vs Golf Genius app scoring |
| Competition formats | 1 | 4 | Engine strong in `lib/golf.ts` but not surfaced in outing/league setup; must verify each format end-to-end before exposing | Squabbit (30+), Golf Genius (large library) |
| Teams & flights | 1 | 3 | Team modes in scoring; flights not built; Phase 2 | Golf Genius (divisions/flights) |
| Shotgun & tee-time assignment | 0 | 3 | Not built; Phase 2 | Golf Genius (tee sheets), Squabbit (tee sheets) |
| Leagues & seasons | 1 | 4 | Thin League DO; no season identity/standings engine; Phase 3 | Squabbit (recurring, one-tap dup, season standings), Golf Genius (season-long) |
| Scheduling & matchups | 0 | 3 | Not built; Phase 3 | Golf Genius, Golf League Tracker [UNVERIFIED] |
| Substitutes | 0 | 3 | Not built; Phase 3 | Golf League Tracker [UNVERIFIED] |
| League handicaps | 0 | 3 | Not built; Phase 3; define accuracy criteria | Squabbit (WHS) [verified], Golf Genius [UNVERIFIED] |
| Season standings | 1 | 3 | Placing-points only; no FedEx/elimination/composite; Phase 3 | Squabbit (FedEx/sum/elimination) [verified] |
| Tournament management | 0 | 3 | Deferred (post-launch); multi-round/bracket | Golf Genius (multi-round, bracket) |
| Clubhouse displays | 2 | 4 | Live field board (Clubhouse.tsx + map); target TV leaderboard <2s updates | Golf Genius (TV leaderboards), VPAR [UNVERIFIED] |
| Live course GPS monitoring | 2 | 4 | **Operational:** voluntary opt-in live GPS sharing (lat/lng/accuracy/hole/timestamp) relayed over WebSocket, never stored beyond a throttled latest fix; positions are staff/admin-gated (not public); `posClear` when a golfer stops; map components exist (`CourseMap`, `HoleMapGL`); org board already returns per-outing positions. **Built (Stage A, branch `stage-a-live-course`, NOT deployed):** course-wide multi-event staff Live Course map reusing `CourseMapGL` (full-course framing, zoom/pan, numbered holes, center-on-group, full-screen) + event/group/sharing filters + measured/estimated/stale marker states + group detail (roster, sharing N/total, scoring hole, completed holes, server freshness + age, accuracy); plus GPS security hardening (verified identity F1, persistent sharing-generation consent F2, org/env isolation F3). **Future:** casual non-event golfers (explicit consent only — Stage B). Opt-in, phone-based, staff-only-precise model is a deliberate privacy advantage over mandatory hardware trackers. **Pending runtime + real-device validation and the owner pilot — no competitive parity claimed yet.** | Tagmarshal (hardware tags, tracks all groups incl. walkers) [verified 2026-12-06]; VPAR [UNVERIFIED] |
| Pace-of-play management | 1 | 4 | **Future development** — no pace engine today (only a basic board flag). Must be computed from real measured data and never fabricated; estimated positions stay labeled as estimates. Planned: groups-behind flags, bottlenecks, hole congestion, ranger-attention indicators, round-progress/field-flow. | Tagmarshal (proactive pace, bottleneck + geofence detection, ranger dispatch, Analytics Hub) [verified 2026-12-06] |
| Results & exports | 1 | 3 | Minimal; need standings/exports (PDF/CSV) | Squabbit (printable PDFs), Golf Genius (reports) |
| Branding | 0 | 3 | Not built; Phase 1/4 | Golf Genius (custom websites/sponsor content) |
| Customer administration | 1 | 3 | Single shared admin key today (platform-only after Phase 1); replace with org-scoped auth | Golf Genius (facility admin) |
| Pricing / value | — | 4 | TBD. Squabbit is free (organizer-friendly); Golf Genius charges (e.g. $200 onboarding on TM Club). GSS price point is a strategic decision | Squabbit (free) vs Golf Genius (paid) [verified] |

---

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
