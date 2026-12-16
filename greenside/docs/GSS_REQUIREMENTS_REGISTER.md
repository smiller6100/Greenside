# GSS — Requirements Traceability Register

Authoritative status of owner directives, ChatGPT review findings and approved designs. Companion to
`docs/GSS_QUALITY_GAPS.md` (do not create conflicting sources of truth). A requirement is **Done** only when
the whole experience is satisfied and verified on the running app — not because a related component changed,
a commit message says so, or tests pass. Items are reconciled against the original request; a previously
"closed" item that does not satisfy the request is reopened here.

### Milestone tracking (a requirement is "complete" only when ALL applicable milestones are met)
Each requirement is tracked across these milestones — `✓` met, `—` not yet, `n/a`:
`IMP` Implemented · `FT` Functionally tested · `VV` Visually verified (running-app screenshot) · `IV` Integration
verified (real endpoints/journey) · `PA` Physical acceptance (owner on device) · `IR` Independently reviewed
(ChatGPT) · `DEP` Deployed. "Done" is NOT used while any applicable milestone is outstanding.

"Authorized — in progress" means the requirement is owner-authorized and being delivered in sequenced slices
(NOT postponed as if it needed new authorization). "Next slice" names work scheduled immediately after the
current correctness-blocking fixes. Evidence paths are under `docs/ux-evidence/`.

---

### R-SAT-1 — Persistent satellite map (fast hole switching)
- Request: hole switching was slow; map rebuilt per hole.
- Expected: one persistent MapLibre instance; hole change only updates data + camera; no world flash.
- Modules: everyday hole view, Ryder Cup (shared `HoleMapGL`).
- Status: **Done** (device-verify of raw speed pending — WebGL not headless-renderable).
- Source: `src/components/HoleMapGL.tsx`, `src/screens/Round.tsx`.
- Tests: worker suite (nomap paths); on-device owner check. Deployed: live.

### R-SAT-2 — Satellite correctness (init/validation/failure/holeSig)
- Expected: finite/range coord validation; no world-scale fallback; localized loading + failure/retry;
  hazard-type + structural content hash so same-vertex-count edits re-frame.
- Status: **Done**. Source: `src/components/HoleMapGL.tsx`. Deployed: live.

### R-SAT-3 — Hole-view yardage (single readout; target distance independent of My Bag)
- Request: duplicate yardage; make suggested yardage big/above; don't lose dragged-target distance.
- Expected: big target yardage + remaining-to-green shown whenever a target is dragged, independent of club
  advice; Suggested label + club when available; no duplicated or repeated center-green distance.
- Status: **Done** (device-verify of layout pending). Source: `src/components/HoleMapGL.tsx`, `src/styles.css`.
- Known limitation: Ryder Cup's compact cup chip is a separate layout; full shared hole-experience unification
  is R-SHARED-1. Deployed: live (as of f0327a1).

### R-PLAYERS-1 — Everyday setup: implicit golfer + single Add Golfers control
- Expected: no signed-in self card/chip/name/handicap on setup; "Playing partners" heading; one Add Golfers
  control; solo start with no entry; self handicap under Advanced (own estimate/seed only, never partners').
- Status: **Done**. Source: `src/screens/Home.tsx`. Tests: `ux/b6_players_test.mjs`. Evidence:
  `home-signedin-mobile.png`. Deployed: live.

### R-PLAYERS-2 — Shared AddGolfers picker
- Expected: search, friends-first, recent, add-by-exact-username (privacy-safe, rate-limited, minimal identity
  lookup), guests, multi-select, dedup by account id, remove, dialog a11y, 44px targets. Reusable across modes.
- Status: **Done** for everyday. Reuse in Cup setup + outing registration done on review branch (R-SHARED-2);
  leagues still pending.
- Source: `src/components/AddGolfers.tsx`, `worker/index.ts` (`/api/account/find`), `worker/UserProfile.ts`
  (`do/ident`). Tests: `ux/b6_players_test.mjs`. Evidence: `add-golfers-mobile.png`. Deployed: live.

### R-IDENT-1 — Username (login) vs golf display name
- Expected: username stays the login; display name editable in Personal information; used on golfer-facing
  screens; safe legacy fallback; changing it never touches login/history/handicap/friends; cross-device sync.
- Status: **Done** (editing currently on the account page; moves into a Personal-information subpage under
  R-ACCT-1). Source: `src/screens/Profile.tsx`, `src/lib/account.ts`. Tests: `ux/b6_players_test.mjs`
  (edit→save→server persist). Evidence: `account-mobile.png`. Deployed: live.

### R-HIST-1 — History data correctness
- Expected: to-par only when par reliable for every played hole (gross-only imports show gross, no fabricated
  to-par); validate scores (ignore invalid, never coerce to 0); authoritative played date (never the sync
  revision); no rewrite of stored historical data.
- Status: **Done**. Source: `src/screens/History.tsx` (`rowResult`, `playedAt`), `src/lib/history.ts`.
  Tests: `ux/b7_history_nav_test.mjs`. Deployed: live.

### R-HIST-2 — History unified card
- Expected: one consistent card; top = name (2-line) + date/format/hole-count + fixed in-card hide; bottom =
  score (+to-par when valid) and/or compact status badge; in-progress shows holes played; team never faked.
- Status: **Done**. Source: `src/screens/History.tsx`, `src/styles.css`. Tests: `ux/b7_history_nav_test.mjs`.
  Evidence: `history-mobile.png`, `history-desktop.png`. Deployed: live.

### R-IMPORT-1 — Manual/scanned import: catalog course association
- Request (owner + B5): course-catalog association instead of a plain text input.
- Expected: reuse course discovery (search by name, favorites/recents, registered selection); multiple layouts
  (Full 18 / Front 9 / Back 9); tee selection; actual played date; auto-populate stable course/layout id,
  hole numbers, par, SI (rating/slope where available) without fabricating; unmatched fallback.
- Status: **Partial (core Done)**: manual import now has a real course search/pick (reusing `/api/courses/search`
  + `/api/courses/{id}` + favorites/recents), Full 18 / Front 9 / Back 9 + tee selection, auto-populated
  pars + SI + stable `courseId`, local played date, unmatched fallback — the round now counts in par stats.
- Deferred within this requirement: scanner AUTO course identification (R-IMPORT-2); associate an already-saved
  unmatched round to a course later without duplicating (R-IMPORT-3); rating/slope capture into handicap.
- Source: `src/components/CoursePicker.tsx`, `src/screens/ImportRound.tsx`, `src/lib/scorecardImport.ts`.
  Tests: `ux/b8_import_course_test.mjs`. Evidence: `import-course-confirm-mobile.png`, `import-scores-mobile.png`.
  Deployed: **not yet** (pending independent review per §207).

### R-IMPORT-2 — Scanner auto course identification
- Expected: scanned cards attempt automatic catalog resolution; confirm when ambiguous; manual fallback.
- Status: **Deferred** (next slice). Source: future. Tests: future.

### R-IMPORT-3 — Associate an unmatched historical round later (no duplication)
- Expected: a saved unmatched round can be linked to the correct course version later without duplicating it;
  preserve original scorecard + appropriate historical course version.
- Status: **Deferred** (next slice).

### R-HIST-ENTRY-1 — Historical score-entry UX
- Expected: reuse established scorecard interaction patterns in a historical-entry mode; signed-in self-entry
  has no name field / no "You?" / no repeated account info; scanned multi-player keeps explicit golfer-row
  selection; intuitive numeric entry, next-hole nav, progress, editable, final review; optional stats
  progressively disclosed; NO horizontal scrolling on mobile; desktop full-card; local date; preserve dup
  detection, validation, offline recovery, ownership, History/Stats/handicap eligibility.
- Status: **Partial**: signed-in self-entry drops the name field + "You?" checkbox; date now uses the local
  calendar date; scanned multi-player keeps golfer-row selection; dup detection/validation/ownership preserved.
- Deferred within this requirement: replace the wide grid with a reused GSS scorecard-style hole-by-hole entry
  so later holes need no horizontal scroll on mobile; progressive stats; desktop full-card layout (R-HIST-ENTRY-2).
- Source: `src/screens/ImportRound.tsx`. Tests: `ux/b8_import_course_test.mjs`. Evidence:
  `import-selfentry-mobile.png`. Deployed: **not yet** (pending review).

### R-HIST-ENTRY-2 — No-horizontal-scroll scorecard-style entry (mobile) + desktop full-card
- Status: **Deferred** (next slice; reuse shared scorecard components).

### R-ACCT-1 — Account information architecture
- Request: redundant Account content; redundant nav cards; wants a proper account landing with subpages.
- Expected: compact display-name + username header; subpages — Personal information (display-name editing),
  Handicap, Golf preferences, Security & devices (device-linking), Privacy & data (where supported), Sign out;
  guest-round association moved to an account data/recovery destination with a compact "action needed" notice;
  no long scroll; no placeholders; preserve auth/sync/privacy/permissions/preferences.
- Status: **Partial**: redundant My Bag/History/Stats nav cards REMOVED from Account; My Bag is its own screen
  (R-NAV-1); account header shows display name + @username.
- Deferred within this requirement: the full subpage split (Personal info / Handicap / Golf prefs / Security &
  devices / Privacy & data) and moving device-linking + guest-round association into them — substantial, and
  must move EXISTING functionality into real subpages with no placeholders. Needs an authorized slice.
- Source: `src/screens/Profile.tsx`. Deployed: live (removal) / rest **Deferred**.

### R-NAV-1 — My Bag dedicated destination + grouped main menu
- Expected: My Bag its own screen; main menu grouped (My golf / Competitions / Management); Friends its own
  dedicated main-menu destination.
- Status: **Partial**: My Bag is its own route/screen; menu grouped My golf / Competitions / Management.
- Deferred: a dedicated **Friends** main-menu destination (friend management currently lives in the account
  page) — part of the R-ACCT-1 slice. Source: `src/screens/Home.tsx`, `src/App.tsx`, `src/components/MyBag.tsx`.
  Tests: `ux/b7_history_nav_test.mjs`. Deployed: live.

### R-SHARED-1 — Shared personal hole experience across all golf formats (incl. Ryder Cup)
- Expected: Ryder Cup and other formats share the map lifecycle, GPS, distance, bag, club rec, shot tracking,
  hole nav, scoring, stats, settings, responsive layout — format adapters for rules only.
- Status: **Open/Deferred** (large; Ryder Cup still uses `cupLayout` adapter paths). Tracked for a dedicated slice.

### R-SHARED-2 — AddGolfers picker reuse in leagues/outings/Cup
- Expected: one shared picker wherever golfers are added; formats differ in rules (handicap, side, contact,
  max count), not in feeling like separate apps.
- Status: **Done (review branch, not deployed)** for Ryder Cup commissioner setup (Players & teams: friends,
  recent, @username, guests, handicap, Unassigned/Team A/Team B; new commissioner-only `rosterAdd` in
  `worker/CupEvent.ts`, account golfers keyed `acct_<id>`, no token issued) and outing registration (staff
  Walk-in + group "Add golfer": Individual/Group slot, email/phone per policy, group-size cap; names only —
  no lookup/friends, account linkage stays the golfer's own claim flow). Audited, no golfer-adding UI:
  `OutingDash.tsx` (players self-join by QR), `ScoringAssignment.tsx` (places already-registered golfers /
  approves walk-up requests). **Not converted:** Leagues (file owned elsewhere), `PublicSignup.tsx` (public
  no-login self-registration form), Round.tsx mid-round join (file owned elsewhere).
- Source: `src/components/AddGolfers.tsx`, `src/screens/Cup.tsx`, `src/screens/RegistrationManager.tsx`.
  Tests: `ux/rshared2_addgolfers_test.mjs`, `ux/b6_players_test.mjs`. Evidence: `docs/review/addgolfers/`.

### R-SHARED-3 — Extract a shared CoursePicker used by everyday Home too
- Status: **Implemented + FV (not deployed; pending independent review)**. `src/components/CoursePicker.tsx` is the
  ONE course picker: `variant="inline"` on everyday Home → Start (search, favorites with star toggle, recents,
  GPS "Near you", explicit guest→account course migration, no-scorecard message + "Scan the scorecard now",
  scanned/custom entry slot) and `variant="sheet"` for historical import (layout + tee confirm). Shared:
  sequence-guarded search, `fetchCourse` (retry once on 429/5xx), lib/courses memory, and the multi-nine helpers
  `ninesRawFromCatalog` / `composeNineTees` / `NineChips` (Home's course card and the import sheet use the same
  nine chooser). Home keeps its existing flow/layout (course card, Full 18 / Front 9 / Back 9, tee/scorecard
  editor). New data path: Home rounds now carry the stable `courseId` (+ `courseLayout`, `nines`) in the round
  snapshot. Import gained 27-hole nine composition (previously duplicate per-nine hole numbers were dropped).
- Tests: `ux/rshared3_coursepicker_test.mjs` (86/0 — Home round snapshot par/SI/yards/tee/rating/courseId/lat-lng
  for Full 18, Back 9, 27-hole nines, nearby 9-hole; no-scorecard fallback; import via the same picker; contrast
  ≥4.5:1 small text in Signature/Daylight/Battery; 390/820/1280). Evidence: `docs/review/coursepicker/`.

### R-CATALOG-1 — Contribute an imported card to the course catalog (anti-abuse limited)
- Request (owner): push a scanned/entered card to the course's data, with limits so false cards can't help or
  hinder a course.
- Status: **Deferred** — sensitive shared-data write; needs a validated design (provenance, confidence,
  rate-limits, verified-data protection) and explicit authorization; no unauthorized persistent data repair.

### R-PROC-1 — Flow & UX directive integrated into permanent docs
- Status: **Done**. Source: `CLAUDE.md`, `docs/GSS_QUALITY_GAPS.md`, `GSS_PRODUCT_QUALITY_CHARTER.md`,
  `GSS_USER_JOURNEYS.md`, `COMPETITIVE_BENCHMARKS.md`.

---

## Reconciliation notes
- Items marked Deferred are intentionally NOT represented as complete. They are the outstanding register the
  owner should see in each review package (new / previously-outstanding / closed / remaining).
- "Deployed: not yet" items (R-IMPORT-1, R-HIST-ENTRY-1) are pushed for independent review BEFORE deployment
  per the owner's delivery process.

---

## Milestone status grid (current correction package)

| Req | IMP | FT | VV | IV | PA | IR | DEP | Notes |
|-----|-----|----|----|----|----|----|-----|-------|
| R-SAT-1 persistent map | ✓ | ✓ | — | — | — | ✓ | ✓ | device speed PA pending |
| R-SAT-2 sat correctness | ✓ | ✓ | — | — | — | ✓ | ✓ | |
| R-SAT-3 yardage (target indep.) | ✓ | — | — | — | — | — | ✓ | device VV pending |
| R-PLAYERS-1 implicit golfer | ✓ | ✓ | ✓ | — | — | ✓ | ✓ | |
| R-PLAYERS-2 AddGolfers | ✓ | ✓ | ✓ | ✓ | — | ✓ | ✓ | reuse in Cup/leagues = R-SHARED-2 |
| R-IDENT-1 username/display | ✓ | ✓ | ✓ | ✓ | — | ✓ | ✓ | editing moves to subpage R-ACCT-1 |
| R-HIST-1 history data | ✓ | ✓ | ✓ | — | — | ✓ | ✓ | |
| R-HIST-2 history card | ✓ | ✓ | ✓ | — | — | ✓ | ✓ | |
| R-IMPORT-1 course association | ✓ | ✓ | ✓ | — | — | — | — | FT/VV on CANNED catalog + localStorage; IV needs REAL `/api/courses` search+detail + History/Stats/handicap end-to-end; **not deployed** |
| R-HIST-ENTRY-1 self-entry UX | ✓ | ✓ | ✓ | — | — | — | — | IV needs real downstream History/Stats; no-h-scroll entry = R-HIST-ENTRY-2; **not deployed** |
| R-ACCT-1 account IA | partial | ✓ | ✓ | — | — | — | — | **redundant-cards removal is in 7121c05 — NOT deployed**; subpages in progress |
| R-NAV-1 My Bag + grouped menu | ✓ | ✓ | ✓ | — | — | ✓ | ✓ | Friends destination pending (R-ACCT-1 slice) |
| R-PROC-1 directive in docs | ✓ | n/a | n/a | n/a | n/a | ✓ | ✓ | |

## Course-association data-integrity fixes (this package — correctness, deploy-blocking)
These corrected defects in the first course-association cut (R-IMPORT-1); all verified by
`ux/b8_import_course_test.mjs` (25/0, outcome assertions on stored data):
- **Original hole numbers preserved** — a back nine stores holes 10–18 (not renumbered 1–9) through the
  pick, review cells, and score storage; the grid shows the real numbers. (was: i+1 renumbering)
- **No silent score loss** — review cells are keyed by hole identity; a layout change that would drop entered
  scores requires explicit confirmation.
- **Unmatched fallback honors the chosen hole count** — a 9-hole unmatched round stays 9 holes (was: forced 18).
- **Complete-par eligibility** — `parKnown` is true only when every hole in the layout has a reliable par;
  partial coverage is not par-eligible and is never fabricated.
- **Native 9-hole + front/back/18 layouts** — a 9-hole course is not treated as layout "18".
- **Course metadata + snapshot** — selected tee name, per-hole yardages, rating/slope, and a course version
  are stored, plus the per-hole par/SI/yardage snapshot (a mutable course id alone does not identify the
  historical version).
- **Duplicate detection** — uses authoritative course id, layout, original hole numbers and the local played
  date, so a front nine never matches a back nine; same-day legitimate rounds are allowed.
- **Picker reliability** — stale search/detail responses are dropped on query change / short query / close /
  reselect; distinct no-result vs failure vs rate-limit messaging; Escape + focus containment/restoration;
  seeds from a scanned course name.

Still open under R-IMPORT / R-HIST-ENTRY (authorized, next slice — NOT postponed as needing authorization):
scanner automatic course identification; associate an already-saved unmatched round later without
duplication; a single shared CoursePicker also used by everyday Home (currently Home keeps its inline course
UI); the no-horizontal-scroll scorecard-style entry + desktop full-card; rating/slope into unofficial handicap.

## Course-association refinements (second integrity pass)
Follow-up corrections from independent review of 17c765c (all in `ux/b8_import_course_test.mjs`, 27/0):
- **Scanned columns vs confirmed identities** — the FIRST course association maps scan/manual columns
  positionally (column i → layout hole i), so a scanned nine-hole card associated with a back nine keeps its
  scores as holes 10–18 (not discarded); a SUBSEQUENT layout change maps by confirmed hole identity.
- **Course-identity change** — switching to a different course (even with matching hole numbers) requires
  confirmation, so scores are never silently reassociated with an unrelated course.
- **Duplicate detection** — uses the round's authoritative owner id (ownership), not just loose names/first
  player; a verified duplicate requires actual overlapping scores that agree (zero overlap is no longer
  treated as a duplicate); the update decision resets on course/layout/ownership/score changes.
- **Nine-hole rating/slope** — a front/back nine of an 18-hole course no longer claims the 18-hole
  rating/slope; only a full 18 or a natively-rated nine carries rating/slope.
- **Course validation** — pars/SI validated as finite integers in range; duplicate hole numbers rejected.
- **Played date** — stored as an explicit `playedAt` separate from sync timestamps; invalid/empty date blocks
  save; local-date handling consistent for storage and duplicate detection.

## Account IA + Friends (this package — authorized UX, delivered)
- **R-ACCT-1 Account landing + subpages** — the Account screen is now a COMPACT landing (identity header +
  focused destinations), no endless stacked form, no redundant My Bag/History/Stats. Focused subpages, each
  holding REAL existing functionality (no placeholders): **Personal information** (golf display-name editing +
  username), **Handicap** (estimated index from the golfer's own rounds + an optional starting index),
  **Golf preferences** (distance units), **Security & devices** (secure account / password, device-link code,
  sign out), **Privacy & data** (guest-round association moved here with a compact "action needed" badge on the
  landing; friend-code/identifiers). IMP/FT/VV ✓ (`ux/b9_account_friends_test.mjs` 21/0, evidence
  `account-landing-mobile.png`, `account-personal-mobile.png`); IV (real sync/cross-device) and PA pending.
- **R-NAV-1 Friends destination** — Friends is now its OWN main-menu destination + screen (`#/friends`,
  `src/screens/Friends.tsx`): add by code, friend's recent rounds, remove, share your code. Removed from the
  Account screen. Evidence `friends-mobile.png`.
- **§1A scanned columns** — a SCANNED card associated with a renumbering layout (e.g. back nine) now requires
  confirmation of the column→hole mapping (manual entry at a chosen count maps positionally without a prompt).

- **R-IMP-ENTRY No-horizontal-scroll historical entry** (delivered) — the wide 18-column grid is replaced by
  a mobile-first VERTICAL hole-by-hole list (hole + par + a [−]/score/[+] stepper per player), sticky progress
  + running total, self-entry hides name columns, scanned multi-player keeps golfer-row select + name editing,
  desktop widens to 2 columns. Stepper correctness: **minus on an empty cell records nothing** (disabled when
  empty), stepping below 1 clears (honest correction), blank is never 0, Enter advances to the next field,
  OCR-uncertain values stay visibly flagged, original hole numbering preserved. IMP/FT/VV ✓
  (`ux/b8_import_course_test.mjs` 28/0, incl. a no-horizontal-scroll assertion; evidence
  `import-entry-mobile.png`).

## P0/P1 correction pass (review of 917441a — authoritative shared services)
- **R-HCP-1 One authoritative handicap service** (P0, fixed) — `src/lib/handicap.ts` is now THE estimated-
  handicap source: `estimatedHandicap(rounds, unsettled, env)` = settled-gate → `eligibleForHandicapInput` →
  `roundDiffs` → `estimateHandicap`, plus a `useHandicap()` hook (sync-on-mount + unsettled poll + raw-rounds
  load) and shared seed validate/save (`parseSeedInput`/`saveSeedInput`). **Account** (Profile) and **Stats**
  both consume it, so the same golfer + eligible history gives an IDENTICAL value; Profile no longer recomputes
  from raw `loadRounds()` (which produced NaN) and no longer writes `gs:hcpSeed` directly. Seed: plus handicaps,
  decimals, WHS range, empty/malformed rejected (never a silent 0), honest "saved but not yet synced" status.
  IMP/FT/VV ✓ (`worker/xscreen_consistency_test.mjs` 17/0 incl. a NaN-regression guard; `b9` 23/0). IV
  (real cross-device agreement) pending the next integration pass.
- **R-PREF-1 Shared distance-unit store** (P1, fixed) — `src/lib/prefs.ts` (`getDistUnit`/`setDistUnit`/
  `fromYards`) is the single store; My Bag and Account both use it (no parallel inline copies). Stored club/GPS
  distances stay in yards; the pref changes DISPLAY only. KNOWN GAP (tracked below): on-course GPS/club-rec
  displays don't yet honor the unit — they're hard-coded yards — so the Account copy now says "My Bag" only.
- **R-DATE-1 Shared played-date presentation** (P1, fixed) — `playedAtOf`/`fmtPlayedDate` in `history.ts` is the
  one played-date source; History, Friends, the migration list and the round detail all use it (no ad-hoc
  `new Date(endedAt||savedAt)` formatting), so a round reads the same date everywhere.
- **R-NAV-2 Friend-code single home** (P1, fixed) — the friend code now lives ONLY on the Friends page; the
  Account → Privacy & data duplicate is replaced by a pointer, removing the redundant identifier destination.

## GS2 rebrand & UI/UX overhaul (phases GS2-A … GS2-E)
Owner-authorized comprehensive rebrand (GSS → user-facing **GS2**; business name stays Green Side Strokes) +
application-wide design system. Runs as Workstream 2 ALONGSIDE Workstream 1 (retained corrections) and
Workstream 3 (Package C) — it does not restart or replace the roadmap. Milestones tracked per phase:
Implemented / Functionally tested / Visually verified / Integration verified / Physical acceptance /
Independently reviewed / Deployed. No requirement marked Done while mandatory acceptance is outstanding; no
silent Deferred of authorized work.
- **GS2-A Audit & design plan** (delivered for review) — `docs/GS2_REBRAND_PLAN.md` + draft
  `docs/GS2_DESIGN_SYSTEM.md`. Full screen/route (16)/component inventory, styling finding (2,646-line
  `styles.css`, only ~8 tokens vs **233 hardcoded colors**, no appearance system today), battery/branding/PWA
  inventories, token + component + 3-appearance-mode architecture, migration sequence by journey, perf/a11y
  criteria, branch strategy (`gs2-design` branch for Workstream 2; corrections stay on `package-b-everyday`),
  package dependencies, and owner decisions (approved logo asset, manifest, font, imagery, default mode).
  No product code changed. **IR pending; implementation (GS2-B+) blocked until GS2-A is independently reviewed.**
- **GS2-B … GS2-E** — foundation / app-wide migration / consolidated QA/QC / deployment. Not started (gated).

## PERMANENT QA/QC — cross-screen consistency gate (owner directive)
Whenever the same information appears in multiple destinations (handicap, scores, played dates, display names,
course metadata, club yardages, preferences, competition results) those destinations MUST consume the same
authoritative data + business logic — never an independent per-screen recompute or store. New consistency
tests live in `worker/xscreen_consistency_test.mjs` and are part of the standing suite.

Still outstanding (authorized, continuing in this consolidated package): one shared CoursePicker used by
everyday Home too; scanner automatic course identification + later association; Ryder Cup shared personal hole
experience; reuse of the established course QA/QC architecture for import validation; real-endpoint/downstream
IV for import + account; **unit preference flowing to GPS/club-rec displays** (currently My Bag only).

---

## Owner UX requirements from physical iPhone testing — consolidated delivery (2026-12-16, `claude/cool-gates-flb7v7`)
Seven states: **Des** designed · **Imp** implemented · **FV** functionally verified (automated, running app) ·
**IV** integration verified (real endpoints/journey) · **IR** independently reviewed · **Dep** deployed · **PA**
physically accepted on the owner's iPhone. `◐` = partially met (see note).

| Requirement | Des | Imp | FV | IV | IR | Dep | PA | Evidence / note |
|---|---|---|---|---|---|---|---|---|
| R-SCARD-LIVE — live scorecard on the shared `<Scorecard>` (everyday, managed/outing, scramble, Ryder Cup match card, history detail) | ✓ | ✓ | ✓ | ✓ | — | — | — | `ux/live_scorecard_app_test.mjs` 107/0 on the real Round route + GolfRound DO; `docs/review/scorecard/` |
| R-SCARD-LIVE-a — preserves course/tee/yards/par/S.I./hole numbers/stroke dots/gross/net/±par/Thru | ✓ | ✓ | ✓ | ✓ | — | — | — | totals asserted numerically per nine and overall |
| R-SCARD-LIVE-b — ownership/permissions + existing correction sheet | ✓ | ✓ | ✓ | ✓ | — | — | — | managed round: own cells tappable, others read-only; correction round-trips via DO |
| R-SCARD-LIVE-c — no white columns; evergreen surfaces; AA text; share/chat/settings icons visible | ✓ | ✓ | ✓ | ✓ | — | — | — | contrast ≥4.5 all small text, icons ≥3:1, 3 appearances × 4 widths |
| R-SCARD-LIVE-d — unclipped full-name disclosure; running totals explained in words; live ±par over played holes | ✓ | ✓ | ✓ | ✓ | — | — | — | replaces CSS tooltip + unexplained dot |
| R-HIST-ENTRY-3 — historical entry on the same scorecard, real input tested | ✓ | ✓ | ✓ | ◐ | — | — | — | `ux/hist_entry_app_test.mjs` 77/0; IV ◐: real worker for account + sync PUT, catalog served canned |
| R-HIST-ENTRY-3a — numeric keyboard, auto-advance, multi-digit, replace, clear, final-cell dismissal | ✓ | ✓ | ✓ | n/a | — | — | — | fixed: "2" no longer waits for a 2nd digit (was producing 20) |
| R-HIST-ENTRY-3b — OCR uncertainty, duplicates, ownership, sync, blanks unknown, date | ✓ | ✓ | ✓ | ◐ | — | — | — | persisted record asserted |
| R-HIST-ENTRY-3c — imported rounds count toward stats/handicap when complete with full par | ✓ | ✓ | ✓ | ◐ | — | — | — | BUG FIXED: `isFinalized` treated `source:"import"` as managed, so imports never counted |
| R-BAG-2 — My Bag drag handle reorder (touch, auto-scroll, persistence, keyboard alternative) | ✓ | ✓ | ✓ | ◐ | — | — | — | `ux/mybag_dnd_edit_test.mjs` 107/0; touch = Chromium emulation; new `orderAt` merge field |
| R-BAG-3 — per-club Edit (all properties, stable id, delete-in-edit with confirmation, immediate rec/shot updates) | ✓ | ✓ | ✓ | ◐ | — | — | — | reactivity harness mounts real MyBag + useHoleExperience + ShotTracker; `docs/review/mybag/` |
| R-VQA-2 — visual regression on actual app routes (live card, entry, My Bag; 3 appearances; mobile/tablet/desktop) | ✓ | ✓ | ✓ | ✓ | — | — | — | computed contrast + rendered geometry + interaction; screenshots committed under `docs/review/` |

Physical acceptance (PA) and independent review (IR) remain outstanding for every row; nothing here is deployed.

## Competition & platform build-out (memo 2026-12-16, `claude/cool-gates-flb7v7`)
Status uses the seven states (Des / Imp / FV / IV / IR / Dep / PA). None of the items below is deployed yet;
production is `66f18bb`. Detail and evidence: `docs/review/{hole,cup,tournament}/NOTES.md`,
`docs/review/leagues/INTEGRITY_NOTES.md`, `docs/review/pace/INTEL_NOTES.md`.

| ID | Requirement | State |
|---|---|---|
| R-SHARED-1 | One personal HoleExperience + HoleFormatAdapter for everyday, outings, leagues, tournaments, Ryder Cup; duplicate Cup hole view removed after parity | Des Imp FV IV |
| R-CUP-HUB | Cup dashboard: score, points to win/retain, sessions, live/upcoming/completed, confirmed vs projected, personal next action | Des Imp FV IV |
| R-CUP-MATCH | Match status AS/UP/DOWN/dormie/won/lost/halved/Nassau for singles, four-ball, foursomes | Des Imp FV IV |
| R-CUP-COMM | Commissioner lifecycle: setup progress, sessions start/monitor, audited corrections, finalize/reopen | Des Imp FV IV |
| R-CUP-SEC | Roster security: authenticated account seats, guest seat codes, partial/duplicate batch handling, finalize lock | Des Imp FV IV |
| R-CUP-HOLE8 | Cup course card uses an explicit tee (default/longest) and records tee name; map distance semantics stated | Des Imp FV |
| R-TOUR-T0 | Single-round gross/net tournament with registration, check-in, lifecycle, authoritative scoring, finalize/correct, history once | Des Imp FV IV |
| R-TOUR-T1 | Flights/divisions, tie-breaks, parallel gross+net with allowances | Des Imp FV |
| R-TOUR-T2..T5 | Multi-round/day/course, cuts, playoffs; pairings/waves/waitlists/templates; match play/brackets; spectator/clubhouse | Des |
| R-LG-INT-A..H | League roster ownership, participation, attribution, lifecycle, eligibility, history, concurrency, handicaps | Des Imp FV IV |
| R-LG-MATCH | League match play | Des Imp FV |
| R-INTEL-1..5 | Pace measurement, GPS correctness, attribution confidence, clubhouse privacy (persisted numbers, minimal TV payload), reports | Des Imp FV IV |
| R-TEST-B3 | Stale b3 browser tests restored | Des Imp FV IV |
