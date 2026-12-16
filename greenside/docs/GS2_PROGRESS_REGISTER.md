# GS2 — Consolidated Progress Report (outstanding requirements register)

Owner/ChatGPT status snapshot across the whole app. Companion to `docs/GSS_REQUIREMENTS_REGISTER.md`
(requirement detail + milestone grid) and `docs/GSS_QUALITY_GAPS.md`. Status legend:

- **Complete** — delivered, verified on the running app, and **live** in production.
- **In review** — delivered + tested, pushed for independent review, **not yet deployed**.
- **In progress** — owner-authorized, being delivered in slices.
- **Blocked** — needs an owner decision, an asset, or on-device acceptance.
- **Unstarted** — authorized in principle but not begun.

A requirement is never "Complete" while a mandatory milestone (esp. **PA** = physical on-device acceptance)
is outstanding; those are flagged. Live production baseline at this report: `fcf7044` (GS2 nav + theme).

---

## 1. Everyday golf
- **Complete (live):** implicit signed-in golfer + single Add Golfers control; "Playing partners" setup;
  solo start; self handicap under Advanced (R-PLAYERS-1). Grouped main menu + My Bag destination (R-NAV-1).
- **In progress:** shared personal hole experience across every format (R-SHARED-1) — everyday is the
  reference; Ryder Cup still on an adapter.
- **Blocked:** on-device acceptance of the full setup→round→scorecard journey (PA).

## 2. GPS & satellite hole views
- **Complete (live):** one persistent MapLibre instance, hole change updates data+camera only, no world
  flash (R-SAT-1); coord validation + localized loading/failure/retry + structural hole-signature reframe
  (R-SAT-2); single big target yardage independent of My Bag, no duplicated center-green readout (R-SAT-3).
- **Blocked:** on-device verification of raw hole-switch speed + yardage layout (PA; WebGL isn't
  headless-renderable, so this can only be signed off on a phone).
- **In review (this session):** distance-unit preference now flows to on-course GPS/club-rec displays
  (R-PREF-1 gap closed — HoleMapGL + Round hole view convert through the shared store; `worker/
  unit_display_test.mjs` 10/0). The published scorecard table + closest-to-pin (feet) remain as-is.

## 3. Course discovery & mapping quality
- **In review (not deployed):** manual/scanned import now uses real course-catalog association (search,
  favorites/recents, Full 18 / Front 9 / Back 9, tee selection, auto-populated par/SI + stable courseId,
  unmatched fallback), with the data-integrity + picker-reliability corrections from two review passes
  (R-IMPORT-1; `ux/b8_import_course_test.mjs`).
- **Implemented (not deployed):** one shared CoursePicker used by everyday Home AND import (R-SHARED-3;
  `ux/rshared3_coursepicker_test.mjs`).
- **Unstarted/deferred:** contributing an imported card back to the catalog (R-CATALOG-1 — sensitive
  shared-data write, needs an authorized anti-abuse design).
- Course-data QA architecture exists (`docs/GSS_COURSE_DATA_QA.md`); reuse for import validation is open.

## 4. Historical scorecard entry & scanning
- **In review (not deployed):** historical self-entry UX (no name field / "You?" for signed-in self; local
  played date; scanned multi-player keeps golfer-row selection; dup detection/validation/ownership preserved)
  and the no-horizontal-scroll vertical hole-by-hole entry + desktop 2-col (R-HIST-ENTRY-1/2, R-IMP-ENTRY).
- **Unstarted/deferred:** scanner **automatic** course identification (R-IMPORT-2); associating an
  already-saved unmatched round to a course later without duplication (R-IMPORT-3); rating/slope capture
  into the unofficial handicap.

## 5. My Bag & club recommendations
- **Complete (live):** My Bag is its own destination/screen (R-NAV-1); shared distance-unit store
  (`src/lib/prefs.ts`) consumed by My Bag + Account (R-PREF-1).
- **In progress:** club recommendation is part of the shared hole experience (R-SHARED-1); the unit pref
  reaching club-rec/GPS displays is the open R-PREF-1 gap.

## 6. Account, History, Stats & handicap integration
- **Complete (live):** username vs golf display name (R-IDENT-1); History data correctness + unified card
  (R-HIST-1/2); one authoritative handicap service consumed by Account + Stats, identical value, no NaN,
  honest seed validation (R-HCP-1); shared played-date presentation (R-DATE-1).
- **In review (not deployed):** Account information architecture — compact landing + focused subpages
  (Personal info / Handicap / Golf prefs / Security & devices / Privacy & data) holding real functionality;
  Friends as its own destination (R-ACCT-1, R-NAV-1 Friends; `ux/b9_account_friends_test.mjs`).
- **In review (this session):** **handicap starting-index integrity** — server-validated durable revision
  basis, legacy-safe compare-and-delete, unique-op durable deletion intent, account-generation revalidation,
  explicit syncDown reconciliation, and the migration/stale-snapshot/superseded/unparseable corrections.
  9 required regression scenarios + follow-ups green (client 90/0, acceptance 37/0, suite 1595/0).
- **Blocked:** cross-device integration verification (IV) + on-device acceptance (PA) for account + handicap.

## 7. Outings
- **Complete (live):** outing dashboard + live course flows run in the course-management module (now on the
  shared GS2 drawer). Scoring/registration engines are in the backend suite (stage_a2* green).
- **Unstarted/deferred:** AddGolfers picker reuse in outing setup (R-SHARED-2).

## 8. Leagues
- **Built — P4 phase 1 (review branch, not deployed):** golfer-facing league system on the existing `League` DO
  (KV storage only; no new DO class, no migration). Seasons (dates, net / gross / Stableford), weekly events
  (date, course + tee/layout via the shared CoursePicker, 9/18), roster with handicap index (GS2 index at join or
  league-entered), flights (none / handicap bands / manual), per-event substitutes (count for member or not),
  weekly leaderboards per flight, season standings (configurable points table, ties split, drop-worst-N).
  Results are computed server-side from the round's authoritative GolfRound state via golf.ts
  (`src/lib/leagueCore.ts`); admin secret vs member token enforced in the DO. Member cards use the shared
  read-only Scorecard; roster adds use AddGolfers. Tests: `worker/p4_league_core_test.mjs`,
  `worker/p4_league_do_test.mjs`, `ux/p4_leagues_test.mjs`; screenshots `docs/review/leagues/`.
- **Built — P4 phase 1 owner decisions (review branch, not deployed):**
  - *Per-event lock of handicaps + flights.* Rule: an event locks automatically when its **first result is
    recorded** — every roster member's handicap index and flight are snapshotted onto the event (`ev.lock`); a
    member first recorded later (e.g. added between groups) joins the snapshot at that moment. That week's results,
    weekly leaderboard and contribution to the season standings are computed from the snapshot, so later roster
    edits (index changes, manual flight moves, members added/removed) never change a past week. Names follow the
    current roster; a removed member still shows on weeks they played. Season-rule edits (format, points, flight
    structure) still apply to every week. Events with no snapshot (legacy, or no results yet) use current roster
    values. Admin: **Re-lock from current roster** (re-snapshots and re-scores the week from each stored card;
    allowed only while not finalized), **Finalize week** (freezes the lock; members can no longer submit to it) and
    **Reopen week**. Date-based auto-finalize was not chosen: late groups and corrections after midnight would be
    blocked, and the DO has no reliable league time zone.
  - *Round submission restricted.* Only a golfer who is a PLAYER in the round (the member's roster name — or
    linked account — matches a player in the round's own authoritative state, checked in the League DO) or the
    league admin may submit it; others get 403 "Only a golfer in this round or a league admin can submit it."
  - *Handicaps & flights (owner: "do what most leagues do", options allowed, simple).* One "Handicaps & flights"
    group in season settings; additive season fields `hcpBasis` / `flightBasis` (absent = defaults, so existing
    seasons behave as the defaults). Handicap: **Index on the day of play** (default; the week's lock snapshot) |
    Locked at season start (each golfer plays off the index locked at their first week of the season; re-locking
    the first week refreshes it). Flights by handicap: **Fixed for the season** (default; until the first week
    locks they follow each index, then each member's flight is stored on the season (`flightOf`) and no longer
    drifts; later joiners flighted from their index; admin moves a golfer from the roster or "Re-flight everyone
    now", effective from the next unlocked week) | Re-flight each week (from the handicap used that week).
    Manual flights are always fixed (option hidden with an explanation). Locked weeks never change under any
    option. Event admin row simplified: Edit / Substitutes / Finalize-Reopen, with Re-lock and Delete under "More".
- **Authorized next (later phase — not built):** match play / match-points format for leagues (needs a pairing
  model; owner decision 2026-12-16).
- **Declined by owner:** a course-management (staff) "Leagues" entry point — leagues stay golfer-run; no staff
  destination will be built.
- **Deferred:** plus-handicap stroke giving, in-app confirm sheets (uses native confirm).

## 9. Ryder Cup
- **In progress / deferred:** functional via a `cupLayout` adapter; it does NOT yet share the everyday
  personal hole experience (map lifecycle, GPS, bag, club-rec, shot tracking, scoring, stats) — that
  unification is R-SHARED-1, tracked for a dedicated slice.

## 10. Course management & course intelligence
- **Complete (live):** course-management dashboard (overview, outings, live course, staff, settings),
  org/role/permissions, GSS Test Golf Club sandbox isolation; now on the **shared GS2 nav drawer** (desktop
  sidebar / mobile overlay) with GSS→GS2 branding.
- **In progress:** course-intelligence surfacing (`docs/GSS_COURSE_INTELLIGENCE.md`) — partial. **P5 live
  slice built on review branch (not deployed):** par-weighted pace vs an org target (default 4h15/18, set in
  Settings), minutes ahead/behind, projected finish, gap to the group ahead (holes + est. minutes), bottleneck
  callout naming the causing group, ranger "Needs attention" list with a persisted, role-checked "Mark
  contacted" (Org DO, audit trail), and a read-only Clubhouse pace board with TV mode (groups only). Pure
  module `src/lib/pace.ts`; tests `worker/p5_pace_test.mjs`, `worker/p5_ranger_test.mjs`,
  `ux/p5_pace_test.mjs`; screenshots `docs/review/pace/`. Reports remains "Planned"; historical pace
  analytics (§B) not started.

## 11. Shared application components
- **Complete (live, this session):** shared **NavDrawer** component + shared scroll-lock/keyboard-focus
  hooks + responsive `useMediaQuery`, used by both the golf and course-management drawers.
- **Complete (live):** shared handicap service (R-HCP-1), distance-unit store (R-PREF-1), played-date
  presentation (R-DATE-1); AddGolfers picker (everyday).
- **Unstarted/deferred:** AddGolfers reuse in leagues/outings/Cup (R-SHARED-2); shared personal hole experience
  (R-SHARED-1). Shared CoursePicker for Home (R-SHARED-3) is implemented, pending review.

## 12. Competitive benchmarking & outstanding QA/QC
- **Complete (standing):** cross-screen consistency gate — shared-data destinations must consume one
  authoritative source (`worker/xscreen_consistency_test.mjs`); permanent in the suite. Competitive
  benchmark + quality-gaps docs maintained (`docs/COMPETITIVE_BENCHMARKS.md`, `docs/GSS_QUALITY_GAPS.md`).
- **Complete (this session):** drawer parity + a11y regression (`ux/gs2_drawer_parity.mjs`, 150/0), drawer
  overlay regression (72/0), handicap integrity regression (90/0).
- **Blocked (standing):** on-device (iPhone/PWA) physical acceptance across journeys — the recurring PA gap.

---

## GS2 rebrand status (supersedes the register's "GS2-B…E not started")
- **GS2-A audit/plan** — done, reviewed.
- **GS2-B/C/D theme + components + app-wide nav** — **delivered and DEPLOYED live** (`fcf7044`): forest/ivory
  design tokens, 3 appearance modes (Signature/Daylight/Battery), real GS2 logo, warm-ivory raised surfaces,
  unified shared-component nav drawers, contrast fixes, GSS→GS2 branding.
- **Handicap integrity** — **in review** (`gs2-design` @ `5ac9123`), not deployed; kept OFF the visual
  previews on purpose.
- **GS2-E physical acceptance** — **blocked on owner**: on-device iPhone/PWA sign-off.

## Milestone distinction (per owner directive)
Each capability is tracked across seven states — `✓` met, `—` not yet, `n/a`:
**Des** Designed · **Imp** Implemented · **FV** Functionally verified (automated) · **IV** Integration
verified (real endpoints/journey) · **IR** Independently reviewed (ChatGPT) · **Dep** Deployed · **PA**
Physically accepted (owner on device). A capability is **not** "complete" while any applicable state is `—`.
On-device acceptance uses `docs/GS2_OWNER_ACCEPTANCE_CHECKLIST.md`.

| Capability | Des | Imp | FV | IV | IR | Dep | PA | Build | Blockers / next |
|---|---|---|---|---|---|---|---|---|---|
| GS2 theme + logo + appearance modes | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | — | fcf7044 | PA (Journey A) |
| Shared NavDrawer + responsive + a11y | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | — | fcf7044 | PA (Journeys B/C) |
| GSS→GS2 branding | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | — | fcf7044 | PA (C3) |
| GPS/satellite hole view (R-SAT-1/2/3) | ✓ | ✓ | ✓ | — | ✓ | ✓ | — | fcf7044 | IV+PA (Journey D; WebGL not headless) |
| Account/History/Stats/handicap display | ✓ | ✓ | ✓ | — | ✓ | ✓ | — | fcf7044 | IV+PA (Journey E) |
| Handicap starting-index integrity | ✓ | ✓ | ✓ | — | — | — | — | f7e9489 (gs2-design) | IR → Dep → IV → PA |
| Import + course association (R-IMPORT-1) | ✓ | ✓ | ✓ | — | — | — | — | (pre-GS2 branch) | IR → Dep → IV → PA |
| Account IA subpages + Friends (R-ACCT-1) | ✓ | ✓ | ✓ | — | — | — | — | (pre-GS2 branch) | IR → Dep → IV → PA |
| Historical scorecard entry (R-HIST-ENTRY) | ✓ | ✓ | ✓ | — | — | — | — | (pre-GS2 branch) | IR → Dep → IV → PA |
| R-SHARED-1: Cup club rec + shared eligibility rule | ✓ | ✓ | ✓ | ◐ | — | — | — | gs2-design | running-app gate asserts it (ux/rshared_hole_experience_test) |
| R-SHARED-1: shared useHoleExperience (reactive store) | ✓ | ✓ | ✓ | — | — | — | — | gs2-design | useSyncExternalStore; immediate same-doc + cross-tab sync |
| R-SHARED-1: shared GPS lifecycle (useGps) | ✓ | ✓ | ✓ | ◐ | — | — | — | gs2-design | Round+Cup centralized; fixes cached-fix-as-fresh; policy unit+logic tested; in-app readout = PA |
| R-SHARED-1: running-app hole-view gate (SW-WebGL) | ✓ | ✓ | ✓ | ✓ | — | — | — | gs2-design | ux/rshared_hole_experience_test — GL mounts + shared overlays |
| R-SHARED-1 P2: shared shot tracking (useShotTracking + ShotTracker) | ✓ | ✓ | ✓ | ◐ | — | — | — | gs2-design | Round + Cup share it; cup golfers gained it; shots never affect match score |
| R-SHARED-1 P2: shot integrity (identity scope + point-of-record validate + stable club id) | ✓ | ✓ | ✓ | ◐ | — | — | — | gs2-design | shots scoped per golfer; re-validated at record; clubId+name snapshot; sharing freshness at point of use |
| R-SHARED-3: one shared CoursePicker (Home + import) | ✓ | ✓ | ✓ | ◐ | — | — | — | gs2-design | running-app gate ux/rshared3_coursepicker_test (86/0); IR → Dep → PA |
| R-SHARED-1 remaining: hole-nav / stats / settings into shared units | ✓ | — | — | — | — | — | — | — | continuing P2 |

## Owner UX requirements — physical iPhone testing (authorized 2026-12-15)
From the owner's device testing; explicit per-interface changes, NOT a wholesale redesign. Seven-state tracked.
| Requirement | Des | Imp | FV | IV | IR | Dep | PA | Notes |
|---|---|---|---|---|---|---|---|---|
| One authoritative scorecard component (editable + read-only) | ✓ | ✓ | ✓ | ✓ | — | ✓ 66f18bb | — | Round (everyday + managed/outing + scramble), Ryder Cup match card, history detail (RoundSnapshot; Home's duplicate grid removed) and historical entry all render `<Scorecard>`; leagues have no scorecard surface yet (shell) |
| Scorecard visual redesign (GS2 forest/ivory; no white stripes; name overflow + contrast fixed; circle/square indicators + legend; Signature/Daylight/Battery) | ✓ | ✓ | ✓ | ✓ | — | ✓ 66f18bb | — | ux/live_scorecard_app_test 107/0 on the real route; share/chat/settings icons fixed (token-driven) |
| Historical score entry as a full scorecard (direct cell entry, numeric auto-advance, F9/B9/gross/±par, blanks stay unknown, preserve selections/numbering/ownership/dedup/sync/handicap) | ✓ | ✓ | ✓ | ◐ | — | ✓ 66f18bb | — | ux/hist_entry_app_test 77/0 (real keyboard input + persisted record); imports now finalize and count toward handicap (bug fixed) |
| My Bag: drag reorder (handle, touch, scroll, no accidental, persist, a11y alt) + per-club Edit (reuse add form, stable id, delete-in-edit w/ confirm, preserve data+shot history, reflect in rec+shot selectors) | ✓ | ✓ | ✓ | ◐ | — | ✓ 66f18bb | — | ux/mybag_dnd_edit_test 107/0; touch via emulation; orderAt merge so a stale reorder can't resurrect a removed club |
| Permanent visual QA/QC (contrast + overflow + screenshots; scorecards, history, My Bag, date/form controls, nav icons, name overflow, numeric alignment; 3 appearances; Safari/Android/tablet/desktop; populated data) | ✓ | ✓ | ✓ | ◐ | — | ✓ 66f18bb | — | real-route gates for live card, entry, My Bag (Chromium; Safari/Android = PA); screenshots in docs/review/ |
| R-SHARED-1 HoleFormatAdapter + shared HoleExperience — reopened after owner iPhone test, corrected | ✓ | ✓ | ✓ | ✓ | — | ✓ 6031c64 | ✗ (re-test) | full playing surface identical in everyday/Cup/outing/league/tournament; real-backend full-screen parity test 476/0 at 375/390/820/1280 × 3 appearances; awaiting owner re-test |
| R-SHARED-1 outings & leagues & tournaments integration | ✓ | ✓ | ✓ | ◐ | — | — | — | all play through Round.tsx → shared HoleExperience; tournament adapter kind keyed on `state.tournament`; league/Cup rounds don't yet record pace progress (F limitation) |
| Leagues full system — phase 1 (seasons, events, roster, flights, subs, weekly + season standings, admin/member permissions) | ✓ | ✓ | ✓ | ✓ | — | ✓ 66f18bb | — | ux/p4_leagues_test 142/0, DO 99/0, core 83/0; per-event lock + player-only submission + handicaps & flights options (defaults: index on the day, flights fixed for the season) built; match play = authorized next phase; staff entry point declined; tournaments NOT built |
| R-SHARED-2 AddGolfers in Ryder Cup + outing registration | ✓ | ✓ | ✓ | ✓ | — | ✓ 66f18bb | — | ux/rshared2_addgolfers_test 125/0; new commissioner-only Cup `rosterAdd` message — **owner-approved 2026-12-16** |
| R-SHARED-2b Ryder Cup invite-only roster (app / text / email / QR) | ✓ | ✓ | ✓ | ✓ | — | ✓ 66f18bb | — | Owner decision "Commissioner only by invite through the app, text, email, or scanning QR code". One reusable per-Cup invite token (DO storage key `invite`, never broadcast; commissioner `inviteGet`/`inviteReset` revokes old links); `join` of a NEW seat needs the invite or commissioner token else 403 `joindenied`; non-commissioner `rosterAdd`/invite → 403 `denied`; `GET /api/cup/:code/invite?i=` 200/403; public `/init` closed. Commissioner "Invite golfers" sheet: shared AddGolfers picker, sms:, mailto:, QR (existing qrcode.react), copy link, reset. Existing rosters unaffected (claim). worker/cup_invite_test 30/0; ux/rshared2_invite_test 72/0; rshared2 125/0; run_all_tests 1979/0 |
| R-SHARED-3 shared CoursePicker (Home + import) | ✓ | ✓ | ✓ | ◐ | — | ✓ 66f18bb | — | ux/rshared3_coursepicker_test 86/0 (catalog endpoints canned); Home rounds now carry courseId |
| P5 pace / group spacing / bottlenecks / ranger list / clubhouse pace board | ✓ | ✓ | ✓ | ✓ | — | ✓ 66f18bb | — | ux/p5_pace_test 57/0, unit 57/0, routes 22/0; default thresholds **owner-approved 2026-12-16**; clubhouse TV shows anonymous 3-digit tracking numbers only (no names, no group numbers), staff views show the matching "TV #" |
| WS-B Ryder Cup hub + player journey + match status + commissioner lifecycle | ✓ | ✓ | ✓ | ✓ | — | ✓ 02dd0e4 | ◐ | CupHub/CupScoreboard/CupLifecycle; `src/lib/matchStatus.ts` (AS/UP/DOWN/dormie/3&2/halved/Nassau) worker/cup_matchstatus_test 59/0; ux/cup_hub_test 101/0; shared `src/components/competition/` primitives; one-shot celebrations (none in Battery / reduced motion) |
| WS-B Ryder Cup roster security (account seat claims, guest seats, finalize lock, audit) | ✓ | ✓ | ✓ | ✓ | — | ✓ 02dd0e4 | — | 12 issues fixed; worker/cup_roster_security_test 59/0 adversarial; cup_invite_test 32/0 |
| WS-C Tournaments T0 (single-round gross/net, registration, check-in, lifecycle, authoritative scoring, finalize/correct, history once) | ✓ | ✓ | ✓ | ✓ | — | ✓ 02dd0e4 | — | worker/t0_tournament_test 117/0 (adversarial); ux/tournament_test 139/0; record in the round's GolfRound DO (deviation from design doc → owner acceptance item); test-env gated |
| WS-C Tournaments T1 (flights, card-off tie-break, parallel gross+net, allowance/max hcp) | ✓ | ✓ | ✓ | ◐ | — | ✓ 02dd0e4 | — | worker/t1_tournament_core_test 39/0 |
| Tournaments T2–T5 (multi-round/day/course, cuts, playoffs; pairings/waves/waitlists/templates; match play/brackets; spectator/clubhouse) | ✓ | ◐ | ◐ | — | — | ◐ T2 6031c64 (test-env) | — | T2 deployed test-env; T3 built (WS-C row); T4 partial; T5 not started |
| WS-D League integrity A–H (verified roster ownership, participation, attribution, one lifecycle policy + audit, eligibility, history snapshots, concurrency, rating/slope) | ✓ | ✓ | ✓ | ✓ | — | ✓ 02dd0e4 | — | worker/p4_league_integrity_test 101/0 + integrity core 60/0; DO 104/0; ux/p4_leagues_test 170/0 |
| WS-D League match play (I) | ✓ | ✓ | ✓ | ◐ | — | ✓ 02dd0e4 | — | `src/lib/leagueMatch.ts` (to unify with matchStatus.ts); 100% allowance, individual only |
| F2 Course intelligence phase 2 (consented progress for leagues/Cup/tournaments/everyday groups, provenance labels, facility identity, TV registry robustness + key protection, scoring-by-hole reports) | ✓ | ✓ | ✓ | ✓ | — | ✓ 6031c64 | — | p5_intel2_routes 51/0; intel unit 117/0 |
| WS-F Course intelligence: progression timestamps, GPS validity, attribution confidence, persisted TV numbers + minimal public TV payload + display link, Reports | ✓ | ✓ | ✓ | ✓ | — | ✓ 02dd0e4 | — | worker/p5_intel_test 73/0, p5_intel_routes_test 39/0 (TV payload leak checks); ux/p5_pace_test 79/0; outings only for progress |
| Stale b3 browser tests restored | ✓ | ✓ | ✓ | ✓ | — | ✓ 02dd0e4 | — | ux/b3_entry_test 9/0, ux/b3_selection_test 8/0 |
| OWNER-3 Cup scorecard tab direct editing ("I can only edit a card in Ryder cup on the hole view not the score card itself") | ✓ | ✓ | ✓ | ✓ | — | ✓ 6031c64 | — | shared ScoreEditor from Cup Scorecard tab; spectators/finalized read-only; commissioner finalized correction needs reason (server-audited); ux/hole_parity_test 476/0 real backend |
| OWNER-3 Site-wide score editor with putts + fairway | ✓ | ✓ | ✓ | ✓ | — | ✓ 6031c64 | — | `ScoreEditor` from every editable card (everyday, outing/tournament own row, Cup, historical); fairway Left/Hit/Right (`fir` + optional `fwMiss`, backward compatible), hidden on par 3; team ball no individual stats; blank = unknown; Save & next; worker/owner3_fairway_test 23/0 |
| OWNER-3 Remove yardage disclaimer + legacy stats panel below Cup map; compact Cup header; prominent hole header | ✓ | ✓ | ✓ | ✓ | — | ✓ 6031c64 | — | nothing below the map in any format; "Approx. · mapped tee" tag + gear → About these yardages; Cup header ≤80px two rows, labelled Cup score, Nassau in disclosure; 32px hole number + SI stroke dots |
| League attribution: remove `proven \|\| sameName` fallback; admin submit-by-code; unify leagueMatch with matchStatus | ✓ | ✓ | ✓ | ✓ | — | ✓ 6031c64 | — | official = proven only; conflicts exposed + refused; ifRev mandatory for current client; DO POSTs serialized; File a round; one match engine + better ball + allowances; integrity2 tests 44/55; Cup seat security 2 36/0 |
| Tournament parent/child architecture; plus handicaps; check-in enforcement; score-vs-lifecycle atomicity; T2 | ✓ | ✓ | ✓ | ✓ | — | ✓ 6031c64 (test-env) | — | parent in GolfRound(code), rounds 2–4 in GolfRound(code+Rn), seq-numbered idempotent projections; gate under withWriteLock; multi-round, cut, playoffs, shortened; t2 test 86/0; ux/tournament_test 185/0; T3 templates not started |
| P3 course & scorecard intelligence; Cup per-session tee picker; Legends Hole 8 geometry QA | ✓ | ✓ | ✓ | ✓ | — | ✓ 6031c64 | — | root cause: rounds overwrote the catalog's default tee → catalog no longer overwritten (candidates + verified lock); Hole 8 Black 410 ≈ map 409 → map line starts at back tee, card 343 = White; Cup course/layout/tee picker with checks; scorecard course-ID + attach later + course QA panel; p3 tests 65/29/43 |

| WS-A1 Score-op integrity: durable Cup outbox + idempotent op ids, per-field Saved/Saving/On this device/Not saved, retry/discard, putts ≤ strokes fix path, "missed, side unknown", Cup score-vs-stat permission split, audited finalized stat corrections | ✓ | ✓ | ✓ | ◐ | — | — | — | worker/a1_score_ops_test 41/0; ux/score_ops_integrity_test 60/0 (failure injection: lost ack, reload, offline, WS cut, rejected score/stat, account switch); docs/review/scoreops/ |
| WS-A2 Hole view physical readiness: 44px 2-col totals grid, pending-save selection guard, safe-area vars, landscape layout, keyboard/rotation guard, 320px attribution, league-linked parity journey, focus restoration | ✓ | ✓ | ✓ | ◐ | — | — | ✗ (iPhone) | ux/hole_parity_test 2099/0; docs/review/hole2/ |
| WS-B Cup seat rotation UI (show-once link/QR, old code dead, lost phone cut off), seatList, one-screen create, balance/pair by handicap, finalized lockdown (23 msg types), chat sender = seat credential, CSPRNG ids | ✓ | ✓ | ✓ | ◐ | — | — | — | worker/cup_commish_security_test 72/0; ux/cup_commish_test 155/0; docs/review/cup2/ |
| WS-C Tournaments T3 (templates/duplication, pairings, waves/two-tee/shotgun + start holes, waitlist, eligibility, audited substitutions, split-start shortening) + T2 carry-overs + T4 skins/series; 144-golfer test | ✓ | ◐ | ✓ | ◐ | — | — | — | T3 done except manual pairing editor; T4 match play/brackets engine only, team formats not started; T5 not started; t3 suites 52/67/12; docs/review/tournament2/ |
| WS-D Tournament gate revocation (durable versioned intents, exact-version acks, alarm retry, 20 s lease, restrictive-wins, strict reads, pending/confirmed UI) + audited league recovery + league flake root cause | ✓ | ✓ | ✓ | ◐ | — | — | — | worker/integrity3_tour_gate_test 83/0, integrity3_league_test 39/0; flake = test helper fixed sleeps (36/36 + 120/120 under load); docs/review/integrity3/ |
| WS-F Pace provenance (ranger "Seen here" sightings, tags + legend, nothing labelled measured unless it is), consent-withdrawal purge, TV number robustness, report sample counts + confidence | ✓ | ✓ | ✓ | ◐ | — | — | — | worker/p5_intel3 47/0 + routes 50/0; ux/p5_pace_test 105/0; docs/review/pace2/ |
| WS-G Tee-box association (admin-confirmed only), course-scoped map keys (collision fix, read-old/write-new), synthetic scorecard corpus, later association without duplication, discovery research | ✓ | ✓ | ✓ | ◐ | — | — | — | p3b suites 56/40/27/72; ux/p3b_course_geometry_test 39/0; Legends hole 8 NOT resolved (needs admin confirm on real map); real-photo acceptance outstanding; docs/review/p3b/ |
| WS-H Fairway Stats (hit/L/R/unknown, par-3 excluded, n counts, filters), dedupeRecords (History/Stats/handicap), History contrast, axe a11y runner restored (42→0 serious), focus restoration, merge-marker guard in tests + deploy workflow, notes reconciled | ✓ | ✓ | ✓ | ◐ | — | — | — | worker/ws_h_stats_test 31/0; ux/stats_fairway_test 41/0; a2f_a11y 47/0; docs/review/stats/ |
| OWNER-4 quick fixes (Cup totals top right, dock tap records par, editor only from Scorecard, full-height map, no clipped rims) | ✓ | ✓ | ✓ | ✓ | — | ✓ 0c42f26 | ✗ (re-test) | hole_parity 820/0 at deploy; docs/review/owner4/ |

## Top outstanding items (priority order) — updated 2026-12-16 (review package 4)
1. On-device iPhone/PWA acceptance: OWNER-4 build (H0a–H0e) and Journey M items once deployed.
2. Owner decision: deploy the review-package-4 release candidate.
3. Tournaments: T4 match play/brackets as an event format, team formats; T5 spectator/clubhouse/course-mgmt; GolfRound delta broadcasts (live board p95 4.5 s at 144 golfers).
4. Ryder Cup matches into personal Stats/History (needs a server-side design decision).
5. Real scorecard photos from the owner; admin confirmation of Legends tee boxes on the real map; owner decision on storing offline OpenStreetMap extracts.
6. Rounds: score-vs-stat permission split (Cup only today); Cup queued changes send only when that Cup is reopened.
