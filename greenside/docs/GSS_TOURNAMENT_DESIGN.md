# GSS Tournament Design

**Status update (2026-12-16):** T0, T1 and T2 are implemented on the review branch (not deployed, not owner
accepted). §12 is the as-built architecture (parent/child) and §13 the reconciled phase definitions with
requirement IDs; they supersede §7 and the "record in Organization" line of §11.5 where they differ. Status
per requirement: `docs/review/tournament/NOTES.md` (T0/T1) and `NOTES2.md` (T2 + integrity).

**Original status:** AUDIT & DESIGN ONLY. No implementation is authorized by this document. Tournaments are a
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
  **Integrity is part of the Foundation, not a later phase (refinement 4):** authoritative scoring identity +
  score ownership (reuse GolfRound/Package A), staff-permissioned result actions, an append-only audit trail
  of every official action (score override, DQ, penalty, finalize, reopen), and immutable competition rules
  captured at start (format, allowances, tie-breaks) so results can't be silently re-based. No tournament
  capability ships without its integrity controls.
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

---

## 11. Owner-accepted refinements (baseline accepted 2026-12-13 — design only, not implementation)
These refine the accepted design baseline. They change the DESIGN; no tournament code is authorized.

**11.1 Mixed formats per round and per division (refinement 1).** A tournament is not one format. The
competition model is a set of *scored competitions*, each with its own format, field (whole field, a
division/flight, or a named subset), scope (a single round, a subset of rounds, or the aggregate), and
tie-break rules. One round can therefore run net stroke play for the field, gross for the championship
flight, and Stableford for a senior division at the same time, each producing its own leaderboard from the
same hole-by-hole scores. The derivation is read-only over the authoritative scores (reuse `lib/golf.ts`
format math) — never a second score entry.

**11.2 Parallel competitions without duplicate entry or duplicate history (refinement 2).** Every parallel
competition (overall, flight, division, side game, team event) reads the SAME authoritative scorecard. A
golfer enters a score once; they appear on every competition they are eligible for. History stores ONE round
record per golfer per round; competition standings are projections keyed to that record, never copies of it.
A golfer's History shows the round once, annotated with the competitions it counted toward — never the same
round repeated per competition.

**11.3 Operational flexibility (refinement 3).** The design carries first-class states for real-world event
operations, all staff-permissioned and audit-logged: weather/delay **suspend** and **resume** (clock + field
state preserved); **shorten** a round to N holes (standings recompute to holes actually played, labeled);
**cancel** a round or the event (results void, history annotated, nothing silently deleted); per-golfer
**DQ**, **WD** (withdraw), and **NC** (no-card/incomplete) that remove a golfer from standings without
deleting their scores; **penalty strokes** applied as an auditable adjustment distinct from stroke entry; and
**substitutions** (a sub inherits the slot, not the prior golfer's scores). Incomplete rounds never block the
rest of the field's standings.

**11.4 Finalization depends on an authoritative managed projection (refinement 6).** T0 "finalize → history"
must read a single authoritative managed projection of the field's results at finalize time — NOT each
device's provisional Package A client state, which is per-device and not field-authoritative. Finalization:
(a) confirms the authoritative scores for every counted golfer are durably settled (reuse the B1 durable
outbox/ack basis), (b) computes each competition's standings from those settled scores, (c) writes the
official result, and (d) only then stamps each golfer's history record as official. If any counted score is
still unsettled, finalize surfaces exactly which and blocks until resolved or explicitly overridden (audited).

**11.5 Shared managed-event dependency & reuse matrix (refinement 5).** Tournaments, outings, leagues, and
cups are facets of ONE managed-competition architecture; tournaments add no parallel system.

| Shared capability | Owner | Outing | League | Cup (Ryder) | Tournament (designed) |
|---|---|---|---|---|---|
| Authoritative scoring | `GolfRound` DO | reuse | reuse | reuse | reuse |
| Durable offline scoring (B1) | `GolfRound` outbox | reuse | reuse | reuse | reuse |
| Identity / account ↔ slot (Pkg A) | `RegStore` + account | reuse | reuse | reuse | reuse |
| Registration / check-in / QR | `RegStore` | reuse | reuse | reuse | reuse |
| Format math | `lib/golf.ts` | reuse | reuse | reuse | reuse (+ per-competition) |
| Match/bracket engine | `cup.ts` | — | — | owner | reuse (generalize) for match-play brackets |
| Managed-event container | `Organization` DO | reuse | `League` DO | `CupEvent` DO | Tournament record in `Organization` (no new DO unless 11.6 proves need) |
| Official result → history | `UserProfile` | reuse | reuse | reuse | reuse (official-stamped) |

Rule: a tournament capability that duplicates any row above is a design defect — reuse the owner.

**11.6 Architecture evaluation (refinement 7).** Explicit limits to respect before any build:
- **Per-value storage (~128KB/DO key):** a tournament record stores configuration + light projections, never
  every golfer's hole-by-hole scores (those stay in per-round `GolfRound` DOs). Aggregate leaderboards are
  computed from round DOs on read / incremental update, not stored as one growing blob. Shard any list that
  can exceed the cap (reuse the B1 `cmv:0..31` sharding pattern) rather than a single key.
- **Concurrent events:** each round is its own `GolfRound` DO (independent concurrency domain); a 144-golfer
  field is 36 group DOs, already exercised by the A.3 144/36 scale test. Multiple simultaneous tournaments are
  independent Organization sub-records.
- **Aggregate leaderboard load:** computing a field/aggregate board must not fan out unboundedly on every
  update. Design: round DOs push settled-score deltas; the tournament projection updates incrementally and is
  rate-limited/coalesced for display (reuse the live-board <2s target). Measure before claiming parity.
- **Cross-DO consistency:** standings are a projection with a known basis (settled-score revision), not a
  distributed transaction. A finalize reads a consistent settled snapshot (11.4). Provisional live boards are
  labeled provisional until finalize.
- **New DO class:** avoided unless a concrete aggregate-projection or fan-in need is proven; even then it adds
  no new paid service and uses in-DO `addColumnIfMissing` (no Wrangler migration), per the guardrails.

**11.7 Side-games inventory + applicability matrix (refinement 8).** Side games reuse the everyday engine
(`lib/golf.ts`) and run as parallel competitions (11.2). Applicability within a tournament:

| Side game | Basis | Field-wide | Per group/pairing | Per division/flight | Team event |
|---|---|---|---|---|---|
| Skins | per-hole, carry/validation | yes (field skins) | yes | yes | n/a |
| Wolf | rotating partners, 4-player group | no | yes | n/a | n/a |
| Vegas | 2v2 team pairing | no | yes | n/a | yes |
| Nassau | front/back/total match | no | yes (match) | within flight | yes |
| Sixes (6-6-6) | rotating 3 segments, 4-player | no | yes | n/a | yes |
| Nines (9-pt) | 3-player per-hole points | no | yes | n/a | n/a |
| BBB (bingo-bango-bongo) | per-hole 3 points | yes (sum) | yes | yes | n/a |
| Best-ball / scramble | team ball | n/a | yes | yes | yes (team event) |

Group-scoped games (Wolf, Nines, Sixes) attach to a pairing, not the whole field; field-wide games (skins,
BBB totals) project across the field. Each is opt-in per tournament and never a second score entry.

**11.8 Proposed layouts (mobile + desktop).** Reuse the everyday scoring surfaces; tournaments add selection
+ presentation, not a new scoring UI.
- **Golfer, mobile:** the existing one-hole ScorePad (unchanged); a tournament banner (event name, my
  flight, my competitions); a competition switcher to view "which board am I on"; standings read-only.
- **Golfer, desktop:** the B2 two-column Hole view (map left, scoring right) unchanged; a right-rail
  competition switcher + live position.
- **Staff, desktop:** event dashboard (field status, groups in/through, suspend/resume + ops controls from
  11.3), a competitions panel (add/configure parallel competitions + flights), and a live aggregate board
  (clubhouse/TV mode) — all reusing the Course-Management responsive shell, not a new shell.
- **Staff, mobile:** the same, condensed to field status + per-group detail + the critical ops actions
  (suspend, DQ/WD, finalize), usable on-course.

All layouts are design proposals to validate in GSS_USER_JOURNEYS.md when/if a tournament phase is authorized.


---

## 12. As-built architecture: parent tournament, child rounds (T2)

### 12.1 Decision
A tournament is a **stable parent** with **one child per round**. No new Durable Object class, no Wrangler
migration, no new paid service.

| Object | Hosts | Storage (all additive) |
|---|---|---|
| **Parent** — `GolfRound` `idFromName(CODE)` (the object T0/T1 already used) | Tournament identity (the code never changes), config, tournament-wide registration and eligibility (`RegStore`), entries, flights, frozen rules, per-round plan (`rounds[]`), cut results, playoffs, aggregate standings (computed on read), official versions + `officialLog`, audit | KV `tour` (record), SQL `tour_audit` (append-only), existing `RegStore` tables |
| **Round 1** | Hosted in the parent object itself | the existing round state (`state`, cells) |
| **Rounds 2..4** — `GolfRound` `idFromName(CODE + "R" + n)` | That round's authoritative cards and a gate projection | KV `tourChild` `{seq, parent, n, status, holes, checkin, entries{pid:{ok,why,gid}}, owners}` + the normal round state |
| `Organization` | Only indexes the event (unchanged) and answers staff-role checks | — |

**Why this shape (and not the alternatives).**
- *Record in `Organization`* (the original §11.5 line): rejected in T0 because the scoring gate must be atomic
  with the score write; Organization is a different object from the round, and its per-value cap is shared by
  every event of the club.
- *All rounds in one GolfRound*: rejected — a round is the everyday round (`Round.tsx`, offline outbox, GPS,
  scorecards); one GolfRound holds one course/tee and one set of cells, and growing one object with N rounds
  of hole-by-hole cells hits the per-value cap (§11.6).
- *New "Tournament" DO class*: forbidden by the guardrails and unnecessary.
- *Parent = round-1 object*: every existing T0/T1 event becomes "a parent with one child" with **no data
  migration** — `normalize()` (worker/tournament.ts) upgrades an old record in memory on read (rounds[] built
  from the legacy status, laterRounds/cut/checkin defaults) and is idempotent; the first write persists it.

### 12.2 Serialization (the real guarantee)
- Every mutation of the parent record (organizer actions, registration, self check-in/withdraw, play) runs
  under `GolfRound.withWriteLock` — the same promise mutex the scoring write path holds.
- The scoring path re-checks the tournament gate **inside** that lock after reading fresh state, for every
  write path: socket `op` (`applyOp`), legacy socket cells (`writeLegacyCellLocked`), and HTTP corrections.
  An early pre-lock check only exists to answer fast; the in-lock check is authoritative. So a score can never
  land after Suspend/Finalize/Cancel/Complete-round or for a WD/DQ/missed-cut golfer, whatever the arrival
  order.
- Socket side-mutations that would change a tournament round's shape (`contest`, `wolfPick`, `bbbPick`,
  `press`, `teamScore`, `setTeamMode`, `setRules`, `deleteGroup`, `removePlayer`, `setMode`) are refused on
  tournament rounds.
- Organizer authorization (an `Organization` fetch) happens **before** taking the lock; inside the lock nothing
  awaits a non-storage call before the record write, so there is no lost update.
- Audit rows are buffered during an action and written in the same synchronous block as the record put (one
  implicit SQLite transaction): an official version and its audit entry cannot disagree.
- Gate refusals carry a `transient` flag: *suspended*, *not-ready* (child has no projection yet) and
  *not-checked-in* (check-in required) are transient → the client outbox keeps the score and retries; final
  states (finalized, cancelled, WD, DQ, missed cut, bad hole) are permanent rejections. Offline replay after
  Resume therefore lands in order, once (opId dedupe).

### 12.3 Cross-object coordination (recoverable, idempotent, retryable)
- Parent → child: `project` with a monotonic `seq = max(seq+1, now)`. The child applies only a newer seq
  (under its own write lock) and returns the ack. The parent stores the acknowledged seq per round.
- Any unacknowledged projection is re-pushed at the start of every later organizer action and by the explicit
  `sync` action (Manage shows "Retry now" while a projection is pending). A child without a projection fails
  closed (`not-ready`, transient).
- Child → parent: scores are **pulled** on read/finalize (bounded fan-out: at most 3 children).
- Closing a round: the parent sends a closing projection; the child applies it and returns its final cards in
  the same locked section, so no score can land between "read for the result" and "closed". If a card is
  still open, the round is not completed (Manage lists the open cards; the committee records NC/WD or waits).
- Failure injection (`__fail`, TEST_MODE only) proves a lost projection is recovered by `sync`.

### 12.4 Rounds, cut, playoffs, shortened events
- `rounds` 1..4; round n>1 has its own date and optional course/tee (snapshot frozen when that round starts;
  per-round playing handicaps computed from that round's rating/slope/par).
- Round lifecycle: scheduled → live ⇄ suspended → complete | cancelled. `completeRound` settles the round,
  records positions after the round (movement), and applies the cut if configured for that round.
- Cut: after round N, *top N and ties* or *within X strokes of the lead*, on gross or net; missed-cut golfers
  keep their played rounds in History, cannot score later rounds, and are listed MC below the cut line.
- Round 2+ pairings go by the standings (leaders out last). Check-in resets each round.
- Playoffs for first: committee records the method and the
  winner among the tied leaders (methods: sudden-death, aggregate holes, card-off by the committee, committee decision); others in the playoff share 2nd. Recordable before finalize, or after it as a corrected
  official version.
- Shortened events: `shortenRound` counts the first N holes of a round (reason required, shown on the board);
  `finalize {shorten:true, reason}` cancels unplayed rounds and decides over completed rounds; the rule is
  printed on the official result (`shortRule`).

### 12.5 History
One history record per played round per golfer (`code` = round code, title "Event · Round n"), written from
the official projection; a device's own copy of the same round dedupes on the record id. A golfer who missed
the cut has exactly their played rounds. The child-round owner map lets the account resolver attribute a
round-2 device record to the same account without a second record.

---

## 13. Reconciled phase definitions (requirement IDs)
These replace §7. A phase is done only through charter Gate 8 (running-app evidence) and owner acceptance.

| ID | Phase / requirement | Scope |
|---|---|---|
| R-TOUR-T0 | Foundation | single-round gross/net, registration, check-in, lifecycle, authoritative scoring, finalize/correct, history once |
| R-TOUR-T1 | Structure | flights, card-off/shared ties, parallel gross + net, allowances |
| R-TOUR-ID | Parent identity | stable parent (code), child rounds, transparent T0/T1 migration (§12.1) |
| R-TOUR-INT-1 | Plus handicaps | negative index/course handicap; strokes given back on the easiest holes first (SI 18, 17, ...); "+2" display/entry |
| R-TOUR-INT-2 | Handicap provenance | GS2 / self-reported / committee labels on every handicap shown |
| R-TOUR-INT-3 | Check-in policy | off / remind / require (require holds scores on the phone until checked in) |
| R-TOUR-INT-4 | Serialized gate | gate + write under one lock on every path; lifecycle and entry changes under the same lock (§12.2) |
| R-TOUR-INT-5 | Offline replay | transient vs permanent refusals; replay after resume lands once, in order |
| R-TOUR-INT-6 | Official versions | version, audit entry and `officialLog` always consistent |
| R-TOUR-INT-7 | Shortened events | shortened round / shortened event with a printed rule |
| R-TOUR-INT-8 | History naming | tournament name on History, one record per played round, no duplicates |
| R-TOUR-T2-a | Multi-round aggregate | 2–4 rounds; aggregate gross/net, per flight |
| R-TOUR-T2-b | Multi-day / multi-course | per-round date, course + tee snapshot, per-round handicaps |
| R-TOUR-T2-c | Cut | after round N, top N + ties / within X; MC handling |
| R-TOUR-T2-d | Playoffs | record method + winner; official version |
| R-TOUR-T2-e | Dashboard | round selector, R1..Rn / Total, thru, movement, cut line (projected/actual), provisional vs official |
| R-TOUR-T2-f | Coordination | idempotent, retryable projections; fail-closed children; sync (§12.3) |
| R-TOUR-T3 | Administration | waves/shotgun/starting holes, substitutions, templates/duplication, eligibility rules (waitlist + balanced draw done in T0) |
| R-TOUR-T4 | Match play & brackets | generalize the cup match engine |
| R-TOUR-T5 | Spectator / clubhouse | TV boards, live course monitoring |
