# GSS Tournament Design (AUDIT & DESIGN ONLY)

**Status:** AUDIT & DESIGN ONLY. No implementation is authorized by this document. Tournaments are a
committed first-class GSS capability (owner directive); building them requires separate explicit owner
authorization. This document is the capability audit, architecture, lifecycle, UX, user journeys, phased
plan, acceptance matrix and cost assessment, integrated into the existing roadmap without restarting
current work (Package A, Package B).

Governed by `GSS_PRODUCT_QUALITY_CHARTER.md`. Tournaments must meet all eight gates and reach competitive
parity-or-better on every committed core capability (not an averaged score). They must operate as ONE
coherent ecosystem with everyday golf, leagues, outings, Ryder Cups and course management — reusing the
shared scoring engine, ScorePad, satellite hole view, course data, account identity, registration, history,
stats, leaderboard and clubhouse components. **A tournament is not a renamed outing and not an isolated
app**; it is a lifecycle layer over the existing managed-competition architecture.

---

## 0. Design principles
- **Reuse, don't fork.** Tournaments coordinate existing `GolfRound` rounds under an `Organization`, register
  players through `RegStore`, score through the unified ScorePad + authoritative DO scoring, compute through
  `golf.ts`, and land in `UserProfile` history — exactly as outings do, extended with multi-round lifecycle,
  flights/divisions, and official finalization.
- **Separate competition rules from shared golf.** Format math, handicap allowances, tie-breaks, cuts and
  advancement live in a competition-rules layer; scoring, GPS, scorecards and ScorePad stay shared and
  format-agnostic.
- **No new DO class by default; no duplicated systems.** Evaluate extending `Organization` (event registry)
  + `GolfRound` (per-round scoring) + `RegStore` (registration) + the `CupEvent`/`League` patterns. A new DO
  class is proposed ONLY if a concrete need (e.g. a tournament-wide aggregate projection) cannot be met by
  extending these — and even then it reuses the in-DO `addColumnIfMissing` DDL discipline (no migrations).
- **Integrity after scoring starts.** Effective scoring rules and handicap inputs freeze when a round's
  scoring begins; integrity-affecting changes require an authorized, audited correction.
- **Preserve isolation.** Authoritative participant identity, score ownership, durable scoring (Package B),
  env isolation (test/prod) and the GSS Test Golf Club are preserved end-to-end.

---

## 1. Capability audit matrix
Legend — Applies: direct / extend / new. Status of the reusable component today.

| Capability | Current implementation (location) | Tournament applicability | Reusable component | Required extension | Acceptance |
|---|---|---|---|---|---|
| Durable live scoring | `GolfRound` DO (SQLite), op protocol, outbox (Package B) | direct | the whole scoring spine | per-round binding to a tournament event id | exact-once, offline-safe, 144-field (already met) |
| Unified ScorePad | `src/components/ScorePad.tsx` | direct | personal/group/team/Full-Card | none (satellite expansion pending manual accept) | all states, a11y, tap budget |
| Satellite hole view + GPS/yardage | `HoleMapGL`, `HoleMap`, course catalog | direct | primary live experience | none | on-course manual accept |
| Shot tracking | Round.tsx device-local shots | direct | personal | none | preserved |
| Individual formats (net/gross/stableford/chicago/skins) | `golf.ts` FORMAT_DEFS, computeStandings | direct | stroke-play competitions | per-flight/division scoping | parity vs Golf Genius/Squabbit |
| Team formats (best ball/best 2/scramble) | `golf.ts` computeTeams, teamMode | direct | team competitions | fourball/foursomes/Chapman as presets | best-ball keeps individual scores (met) |
| Match play | `cup.ts` (Ryder match engine) | extend | bracket/match tournaments | generalize beyond Ryder to brackets | match standings + advancement |
| Side games / contests | skins (computeFieldSkins), CTP/long-drive contests | direct | parallel competitions | prize ledger (display-only) | parallel results shown, never hidden |
| Handicaps | `strokesOn`, handicapMode per-hole/course/off | extend | allowances & restrictions | %-allowance, max-HI, course/slope rating input | documented method + honest labeling |
| Registration (capacity/waitlist/public-private/import/roles) | `RegStore`, Organization staff roles | direct | tournament registration | eligibility rules, divisions at signup | capacity/waitlist/dup-safe (met) |
| Check-in + QR + walk-ups | A.3 check-in, QR, walk-up modes | direct | golfer check-in → assigned round | starting-hole/wave assignment | check-in → correct round |
| Pairings / groups | grouping foundations (A.3), group check-in | extend | pairings vs competition teams | pairing generator, tee-time/shotgun/wave | distinct groups/teams/divisions/flights |
| Flights / divisions | (missing — new) | new | core tournament structure | division model + per-division leaderboards | correct per-division standings |
| Tie-break / cut / qualification / playoff / advancement | (missing — new) | new | multi-round tournaments | configurable rules engine | deterministic, auditable |
| Multi-round / multi-day / multi-course | (partial — single round today) | extend | tournament structure | event → rounds schedule, aggregate standings | overall + round-specific results |
| Live standings / leaderboards | `golf.ts` computeStandings, UX standings | direct | live + flight/division boards | division/overall aggregation | accurate, provisional labeled |
| Clubhouse TV displays | (partial — clubhouse route) | extend | spectator displays | tournament board layouts | legible live boards |
| Completion / provisional / finalization | Package A lifecycle (provisional→finalized), D-1 labeling | extend | staff review + official finalize | official results, reopen-with-audit, publish/export | provisional vs official, audited |
| History / Stats / handicap | `UserProfile` DO, Stats.tsx, history.ts | direct | eligible personal records | tournament eligibility flags | no fabricated team-ball individual stats (met) |
| Staff permissions / audit | Organization roles (proshop/manager), A.2f security | extend | tournament staff + audit trail | audit log for integrity changes | every integrity change audited |
| Templates / duplication | (missing — new) | new | returning-club efficiency | event templates + duplicate | one-tap duplicate prior tournament |
| Env isolation / Test Golf Club | env-gating (test/prod) | direct | safe staging | none | pilot exposes test-env only |

**Carry-forward rule:** every "direct"/"extend" capability above must be present and selectable when a
tournament is created — introducing tournaments must not silently drop any existing scoring option, format,
side game, handicap mode, GPS/shot-tracking or stat.

---

## 2. Architecture (reuse-first)
```
Organization DO  ── event registry: tournaments, templates, staff roles, audit log
   └─ Tournament (record within Organization, NOT a new DO class)
        ├─ structure: rounds[] (each → a GolfRound), courses/tees, days, 9/18
        ├─ competition: formats, gross/net, stroke/match, flights/divisions,
        │               handicap allowance, tie-breaks, cuts, advancement, side games
        ├─ registration → RegStore (capacity, waitlist, public/private, import, eligibility)
        ├─ pairings/teams/divisions/flights (distinct dimensions)
        └─ schedule: tee times / shotgun / waves / starting holes
   GolfRound DO (per round)  ── authoritative durable scoring (Package B), env-gated
        └─ bound to {tournamentId, roundNo, division/flight, participant slot}
   RegStore  ── registration + check-in + roles (reused)
   golf.ts / cup.ts  ── stroke + match computation (extended with flights/allowances/tie-breaks)
   UserProfile DO  ── eligible personal history/stats/handicap (reused)
   Clubhouse  ── TV boards (extended layouts)
```
- **Competition-rules layer** (new, pure functions alongside `golf.ts`/`cup.ts`): flights/divisions,
  handicap allowances, tie-break ladders, cuts/qualification, playoff/advancement. No DO; deterministic and
  unit-testable.
- **Aggregate standings**: computed from the tournament's `GolfRound` states (per round) + the rules layer;
  cached for boards. Decide during design whether a thin `Tournament` aggregate needs its own persistence or
  can be derived on read (prefer derive-on-read; add persistence only if board load demands it).
- **Integrity freeze**: when a round's scoring begins, its effective format/handicap inputs are frozen in the
  round's `GolfRound` state; later integrity changes go through an authorized `correction` op recorded in the
  Organization audit log.

---

## 3. Tournament lifecycle
Draft → Published (registration open) → Registration closed → Pairings/schedule set → Live (round N scoring,
rules frozen) → Round complete (provisional) → Staff review → Official (finalized, published) →
(optional) Reopen-with-audit → Archived/Template. Multi-round: repeat Live→Official per round; overall
standings + cuts/advancement between rounds; final overall official at the end.

---

## 4. Setup wizard (progressive disclosure)
1. **Details** — name, type (club championship / member-guest / member-member / invitational / open /
   custom), dates, course(s)/tees, 9/18, single/multi-round, single/multi-day.
2. **Competition** — format(s), gross/net, stroke/match, flights/divisions, handicap allowance, parallel
   competitions, side games, tie-breaks, cuts/advancement.
3. **Registration** — public/private, capacity, waitlist, deadline, eligibility, roster import, fields.
4. **Pairings & schedule** — pairing method, teams/divisions, tee times / shotgun / waves, starting holes.
5. **Additional options** — contests/prizes, clubhouse boards, templates, notifications.
6. **Review & publish.**

Intelligent defaults + reusable presets: a simple 18-hole net stroke-play event is a few taps (defaults fill
the rest); complex events expose every setting without burdening ordinary ones. Staff may adjust permitted
settings throughout the lifecycle; integrity-affecting settings lock once scoring begins and require an
audited correction.

---

## 5. Complete user journeys (to document fully in GSS_USER_JOURNEYS.md)
- Club admin creates a tournament (wizard, defaults, presets).
- Staff manage registration, waitlist, eligibility, pairings, tee times/waves.
- Golfer registers / accepts an invitation (public/private).
- Golfer checks in → enters their assigned round (correct course/tee/start hole/wave).
- Personal + group scoring (satellite ScorePad, authorized subjects, team where appropriate).
- Spectator / clubhouse viewing (live boards, flight/division leaderboards).
- Staff handle corrections, withdrawals, substitutions, disputes (audited).
- Multi-round progression (cuts, advancement, overall standings).
- Official results + personal History/Stats/handicap integration (no fabricated team-ball individual stats).
- Returning club duplicates a previous tournament (template).

Each journey evaluated against all eight charter gates (correctness, integration, reliability, security,
usability, visual quality, performance, acceptance).

---

## 6. Competitive benchmarks (to validate in COMPETITIVE_BENCHMARKS.md)
Benchmark each capability INDEPENDENTLY (parity-or-better per capability, not averaged), with dated official
docs or hands-on evidence; mark hands-on-only items [UNVERIFIED]:
- **Golf Genius** (Verified 2026-12-05, vendor docs) — professional tournament/league ops: formats,
  flights/divisions, pairings, tee sheets, live scoring, results/exports. The primary tournament bar.
- **Squabbit** (Verified 2026-12-05) — free tournaments/leagues, 30+ formats, parallel formats on one card,
  recurring leagues, duplication. Parity bar for breadth + ease.
- **Golf GameBook / VPAR** [UNVERIFIED] — social live scoring, event leaderboards, clubhouse presentation.
- Everyday scoring competitors (18Birdies, TheGrint) [UNVERIFIED] — the live golfer experience.

Commercial acceptance requires parity-or-better on every committed core tournament capability.

---

## 7. Phased implementation proposal (when/if authorized — NOT now)
- **T0 Foundation** — Tournament record in Organization; single-round, single-course, net/gross stroke play;
  registration + check-in reuse; live standings; official finalize → history. (Highest reuse, lowest risk.)
- **T1 Structure** — flights/divisions; per-division leaderboards; tie-breaks; parallel competitions/side
  games; handicap allowances.
- **T2 Multi-round** — multi-round/multi-day/multi-course; aggregate standings; cuts/qualification/
  advancement/playoffs.
- **T3 Administration** — pairings generator; tee times/shotgun/waves/starting holes; waitlist/eligibility;
  substitutions/withdrawals; audit trail; templates/duplication.
- **T4 Match play & brackets** — generalize `cup.ts` match engine to brackets/advancement.
- **T5 Spectator/clubhouse** — TV board layouts, live course monitoring.
Each phase: charter Gate-8 acceptance + competitive validation of its capabilities before the next.

---

## 8. Acceptance matrix (per capability)
Every committed tournament capability requires: functional correctness; integration with the shared
ecosystem (no parallel system); reliability (durable, offline-safe, concurrent-safe); security (authoritative
identity, score ownership, staff permissions, audit); usability (wizard simplicity + advanced flexibility);
visual quality; performance; and **competitive parity-or-better** vs the relevant benchmark — validated by
automated tests where possible, and explicit **physical-device / on-course / pilot** acceptance where
rendering or real-field behavior cannot be automated (satellite, GPS, large live fields, clubhouse boards).

---

## 9. Cost assessment
- **Infrastructure:** reuse existing DOs (Organization, GolfRound, RegStore, UserProfile, CupEvent, League)
  — no new recurring cost; stays on the Cloudflare Workers Paid plan. A new DO class is avoided unless a
  concrete aggregate-projection need is proven; even then it adds no new paid service.
- **No new paid infrastructure, no Firebase for new work, no paid email, no new recurring expense** is
  proposed or authorized.
- Engineering cost is the phased build (T0–T5) above, each gated by owner authorization.

---

## 10. Roadmap integration
Tournaments extend the managed-competition architecture that Package A (identity/history) and Package B
(everyday scoring experience) already established. Current B2 work continues unchanged; tournament design
does not restart or abandon it. Implementation of any tournament phase is owner-gated and separate from B2
acceptance.
