# GSS — Requirements Traceability Register

Authoritative status of owner directives, ChatGPT review findings and approved designs. Companion to
`docs/GSS_QUALITY_GAPS.md` (do not create conflicting sources of truth). A requirement is complete only when
every applicable state of the seven-state register (below) is met and the whole experience is verified on the running app — not because a related component changed,
a commit message says so, or tests pass. Items are reconciled against the original request; a previously
"closed" item that does not satisfy the request is reopened here.

### Milestone tracking — the seven-state register (authoritative; same states as `docs/GS2_PROGRESS_REGISTER.md`)
Every requirement is tracked across seven states, always in this order — `✓` met, `—` not yet, `◐` partly met
(see the note), `✗` failed / reopened, `n/a` not applicable:
**Des** designed · **Imp** implemented · **FV** functionally verified (automated tests, including running-app
screenshots and visual checks) · **IV** integration verified (real endpoints / end-to-end journey) · **IR**
independently reviewed (ChatGPT) · **Dep** deployed to production (`stage-a-live-course`, with the production SHA)
· **PA** physically accepted by the owner on his own device.
**PA is separate from automated testing:** no automated gate (Playwright, miniflare, axe, screenshots) ever sets
PA; only the owner's on-device acceptance (`docs/GS2_OWNER_ACCEPTANCE_CHECKLIST.md`) does. A requirement is not
"complete" while any applicable state is `—`, `◐` or `✗`; "Done" is not used.
(Reconciled 2026-12-16 by WS-LG. Earlier revisions of this file used `IMP / FT / VV / IV / PA / IR / DEP`; those map
to Imp / FV (FT and VV together) / IV / PA / IR / Dep, and Des was implied. Production is `0c42f26`; see
`docs/GS2_DEPLOY_ROLLBACK.md`.)

"Authorized — in progress" means the requirement is owner-authorized and being delivered in sequenced slices
(NOT postponed as if it needed new authorization). "Next slice" names work scheduled immediately after the
current correctness-blocking fixes. Evidence paths are under `docs/ux-evidence/`.

---

### R-SAT-1 — Persistent satellite map (fast hole switching)
- Request: hole switching was slow; map rebuilt per hole.
- Expected: one persistent MapLibre instance; hole change only updates data + camera; no world flash.
- Modules: everyday hole view, Ryder Cup (shared `HoleMapGL`).
- Status: Des ✓ · Imp ✓ · FV ✓ · IV — · IR ✓ · Dep ✓ · PA — (device check of raw hole-switch speed; WebGL is not headless-renderable).
- Source: `src/components/HoleMapGL.tsx`, `src/screens/Round.tsx`.
- Tests: worker suite (nomap paths); on-device owner check (PA). In production (`0c42f26`).

### R-SAT-2 — Satellite correctness (init/validation/failure/holeSig)
- Expected: finite/range coord validation; no world-scale fallback; localized loading + failure/retry;
  hazard-type + structural content hash so same-vertex-count edits re-frame.
- Status: Des ✓ · Imp ✓ · FV ✓ · IV — · IR ✓ · Dep ✓ · PA —. Source: `src/components/HoleMapGL.tsx`. In production (`0c42f26`).

### R-SAT-3 — Hole-view yardage (single readout; target distance independent of My Bag)
- Request: duplicate yardage; make suggested yardage big/above; don't lose dragged-target distance.
- Expected: big target yardage + remaining-to-green shown whenever a target is dragged, independent of club
  advice; Suggested label + club when available; no duplicated or repeated center-green distance.
- Status: Des ✓ · Imp ✓ · FV — · IV — · IR — · Dep ✓ · PA — (device check of the layout). Source: `src/components/HoleMapGL.tsx`, `src/styles.css`.
- Known limitation: Ryder Cup's compact cup chip is a separate layout; full shared hole-experience unification
  is R-SHARED-1 (since deployed, `6031c64`). First deployed in `f0327a1`; in production (`0c42f26`).

### R-PLAYERS-1 — Everyday setup: implicit golfer + single Add Golfers control
- Expected: no signed-in self card/chip/name/handicap on setup; "Playing partners" heading; one Add Golfers
  control; solo start with no entry; self handicap under Advanced (own estimate/seed only, never partners').
- Status: Des ✓ · Imp ✓ · FV ✓ · IV — · IR ✓ · Dep ✓ · PA —. Source: `src/screens/Home.tsx`. Tests: `ux/b6_players_test.mjs`. Evidence:
  `home-signedin-mobile.png`. In production (`0c42f26`).

### R-PLAYERS-2 — Shared AddGolfers picker
- Expected: search, friends-first, recent, add-by-exact-username (privacy-safe, rate-limited, minimal identity
  lookup), guests, multi-select, dedup by account id, remove, dialog a11y, 44px targets. Reusable across modes.
- Status (everyday): Des ✓ · Imp ✓ · FV ✓ · IV ✓ · IR ✓ · Dep ✓ · PA —. Reuse in Cup setup + outing registration
  is R-SHARED-2 (Dep ✓ `66f18bb`); league roster reuse not built.
- Source: `src/components/AddGolfers.tsx`, `worker/index.ts` (`/api/account/find`), `worker/UserProfile.ts`
  (`do/ident`). Tests: `ux/b6_players_test.mjs`. Evidence: `add-golfers-mobile.png`. In production (`0c42f26`).

### R-IDENT-1 — Username (login) vs golf display name
- Expected: username stays the login; display name editable in Personal information; used on golfer-facing
  screens; safe legacy fallback; changing it never touches login/history/handicap/friends; cross-device sync.
- Status: Des ✓ · Imp ✓ · FV ✓ · IV ✓ · IR ✓ · Dep ✓ · PA — (editing now lives in the Personal-information subpage,
  R-ACCT-1). Source: `src/screens/Profile.tsx`, `src/lib/account.ts`. Tests: `ux/b6_players_test.mjs`
  (edit→save→server persist). Evidence: `account-mobile.png`. In production (`0c42f26`).

### R-HIST-1 — History data correctness
- Expected: to-par only when par reliable for every played hole (gross-only imports show gross, no fabricated
  to-par); validate scores (ignore invalid, never coerce to 0); authoritative played date (never the sync
  revision); no rewrite of stored historical data.
- Status: Des ✓ · Imp ✓ · FV ✓ · IV — · IR ✓ · Dep ✓ · PA —. Source: `src/screens/History.tsx` (`rowResult`, `playedAt`), `src/lib/history.ts`.
  Tests: `ux/b7_history_nav_test.mjs`. In production (`0c42f26`).

### R-HIST-2 — History unified card
- Expected: one consistent card; top = name (2-line) + date/format/hole-count + fixed in-card hide; bottom =
  score (+to-par when valid) and/or compact status badge; in-progress shows holes played; team never faked.
- Status: Des ✓ · Imp ✓ · FV ✓ · IV — · IR ✓ · Dep ✓ · PA —. Source: `src/screens/History.tsx`, `src/styles.css`. Tests: `ux/b7_history_nav_test.mjs`.
  Evidence: `history-mobile.png`, `history-desktop.png`. In production (`0c42f26`).

### R-IMPORT-1 — Manual/scanned import: catalog course association
- Request (owner + B5): course-catalog association instead of a plain text input.
- Expected: reuse course discovery (search by name, favorites/recents, registered selection); multiple layouts
  (Full 18 / Front 9 / Back 9); tee selection; actual played date; auto-populate stable course/layout id,
  hole numbers, par, SI (rating/slope where available) without fabricating; unmatched fallback.
- Status: Des ✓ · Imp ✓ · FV ✓ · IV — · IR — · Dep ✓ (since `94b20ed`) · PA —. Manual import has a real course search/pick (reusing `/api/courses/search`
  + `/api/courses/{id}` + favorites/recents), Full 18 / Front 9 / Back 9 + tee selection, auto-populated
  pars + SI + stable `courseId`, local played date, unmatched fallback — the round now counts in par stats.
- Related: scanner automatic course identification (R-IMPORT-2) and later association (R-IMPORT-3) were built
  in P3 (Dep ✓ `6031c64`); rating/slope capture into the handicap is not built.
- Source: `src/components/CoursePicker.tsx`, `src/screens/ImportRound.tsx`, `src/lib/scorecardImport.ts`.
  Tests: `ux/b8_import_course_test.mjs`. Evidence: `import-course-confirm-mobile.png`, `import-scores-mobile.png`.
  In production since `94b20ed` (the "not yet deployed" note here was stale).

### R-IMPORT-2 — Scanner auto course identification
- Expected: scanned cards attempt automatic catalog resolution; confirm when ambiguous; manual fallback.
- Status: Des ✓ · Imp ✓ · FV ✓ · IV ◐ (vision read canned) · IR — · Dep ✓ (`6031c64`) · PA — (needs the owner's real
  scorecard photos). Built in P3: `src/lib/courseIdentify.ts`, `POST /api/courses/identify`; nothing is attached
  until the golfer confirms. Evidence: `docs/review/p3/NOTES.md` (P3-6), corpus in `docs/review/p3b/NOTES.md`.

### R-IMPORT-3 — Associate an unmatched historical round later (no duplication)
- Expected: a saved unmatched round can be linked to the correct course version later without duplicating it;
  preserve original scorecard + appropriate historical course version.
- Status: Des ✓ · Imp ✓ · FV ✓ · IV ✓ · IR — · Dep ✓ (`6031c64`) · PA —. History → "Attach the course" updates the
  SAME round id (P3-8). WS-G's identity-preservation fix (no duplicates in History / Stats / handicap) is merged
  into dev at `5f2f78f` and **not deployed**.

### R-HIST-ENTRY-1 — Historical score-entry UX
- Expected: reuse established scorecard interaction patterns in a historical-entry mode; signed-in self-entry
  has no name field / no "You?" / no repeated account info; scanned multi-player keeps explicit golfer-row
  selection; intuitive numeric entry, next-hole nav, progress, editable, final review; optional stats
  progressively disclosed; NO horizontal scrolling on mobile; desktop full-card; local date; preserve dup
  detection, validation, offline recovery, ownership, History/Stats/handicap eligibility.
- Status: Des ✓ · Imp ✓ · FV ✓ · IV ◐ · IR — · Dep ✓ (since `94b20ed`) · PA —. Signed-in self-entry drops the name field + "You?" checkbox; date now uses the local
  calendar date; scanned multi-player keeps golfer-row selection; dup detection/validation/ownership preserved.
- Later delivered: the no-horizontal-scroll entry (R-HIST-ENTRY-2 / R-IMP-ENTRY) and full-scorecard entry
  (R-HIST-ENTRY-3, Dep ✓ `66f18bb`).
- Source: `src/screens/ImportRound.tsx`. Tests: `ux/b8_import_course_test.mjs`. Evidence:
  `import-selfentry-mobile.png`. In production since `94b20ed` (the "not yet" note here was stale).

### R-HIST-ENTRY-2 — No-horizontal-scroll scorecard-style entry (mobile) + desktop full-card
- Status: Des ✓ · Imp ✓ · FV ✓ · IV — · IR — · Dep ✓ (since `94b20ed`) · PA —. Delivered as R-IMP-ENTRY (below), then
  superseded by R-HIST-ENTRY-3 (historical entry on the shared scorecard, Dep ✓ `66f18bb`).

### R-ACCT-1 — Account information architecture
- Request: redundant Account content; redundant nav cards; wants a proper account landing with subpages.
- Expected: compact display-name + username header; subpages — Personal information (display-name editing),
  Handicap, Golf preferences, Security & devices (device-linking), Privacy & data (where supported), Sign out;
  guest-round association moved to an account data/recovery destination with a compact "action needed" notice;
  no long scroll; no placeholders; preserve auth/sync/privacy/permissions/preferences.
- Status: Des ✓ · Imp ✓ · FV ✓ · IV — · IR — · Dep ✓ (since `94b20ed`) · PA —. Redundant nav cards removed; the compact
  landing + real subpages (Personal info / Handicap / Golf prefs / Security & devices / Privacy & data) were
  delivered later (see "Account IA + Friends" below).
- Source: `src/screens/Profile.tsx`. In production (`0c42f26`).

### R-NAV-1 — My Bag dedicated destination + grouped main menu
- Expected: My Bag its own screen; main menu grouped (My golf / Competitions / Management); Friends its own
  dedicated main-menu destination.
- Status: Des ✓ · Imp ✓ · FV ✓ · IV — · IR ✓ · Dep ✓ · PA —. My Bag is its own route/screen; menu grouped My golf /
  Competitions / Management; Friends became its own destination (R-ACCT-1 slice, Dep ✓ since `94b20ed`). Source: `src/screens/Home.tsx`, `src/App.tsx`, `src/components/MyBag.tsx`.
  Tests: `ux/b7_history_nav_test.mjs`. In production (`0c42f26`).

### R-SHARED-1 — Shared personal hole experience across all golf formats (incl. Ryder Cup)
- Expected: Ryder Cup and other formats share the map lifecycle, GPS, distance, bag, club rec, shot tracking,
  hole nav, scoring, stats, settings, responsive layout — format adapters for rules only.
- Status: Des ✓ · Imp ✓ · FV ✓ · IV ✓ · IR — · Dep ✓ (`6031c64`; OWNER-4 fixes `0c42f26`) · PA ✗ (reopened after the owner's
  iPhone test; awaiting re-test of `0c42f26`). One HoleExperience + HoleFormatAdapter for everyday, outing, league,
  tournament and Ryder Cup (`ux/hole_parity_test.mjs`). The WS-A2 physical-readiness pass is merged into dev at
  `e2b6396`, not deployed.

### R-SHARED-2 — AddGolfers picker reuse in leagues/outings/Cup
- Expected: one shared picker wherever golfers are added; formats differ in rules (handicap, side, contact,
  max count), not in feeling like separate apps.
- Status: Des ✓ · Imp ✓ · FV ✓ · IV ✓ · IR — · Dep ✓ (`66f18bb`) · PA — for Ryder Cup commissioner setup (Players & teams: friends,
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
- Status: Des ✓ · Imp ✓ · FV ✓ · IV ◐ (catalog endpoints canned) · IR — · Dep ✓ (`66f18bb`) · PA —. `src/components/CoursePicker.tsx` is the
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
- Status: Des ✓ · Imp ✓ · FV ✓ · IV ✓ · IR — · Dep ✓ (`6031c64`) · PA —. Built in P3 as safe contribution
  (`POST /api/courses/contribute`): explicit confirmation, structural QA must pass, rate-limited, test-env refused,
  saved unverified with provenance `scan-user`, an existing course is never overwritten (`docs/review/p3/NOTES.md`,
  P3-10).

### R-PROC-1 — Flow & UX directive integrated into permanent docs
- Status: Des ✓ · Imp ✓ · FV n/a · IV n/a · IR ✓ · Dep ✓ · PA n/a (process requirement). Source: `CLAUDE.md`, `docs/GSS_QUALITY_GAPS.md`, `GSS_PRODUCT_QUALITY_CHARTER.md`,
  `GSS_USER_JOURNEYS.md`, `COMPETITIVE_BENCHMARKS.md`.

---

## Reconciliation notes
- Items that are not built (Des / Imp `—`) are intentionally NOT represented as complete. They are the outstanding register the
  owner should see in each review package (new / previously-outstanding / closed / remaining).
- The earlier "Deployed: not yet" items (R-IMPORT-1, R-HIST-ENTRY-1) have been in production since `94b20ed`
  (reconciled 2026-12-16 by WS-LG against git ancestry).

---

## Milestone status grid (first correction package; seven states, reconciled 2026-12-16)

FV here covers the old "functionally tested" and "visually verified" columns together. Production is `0c42f26`.

| Req | Des | Imp | FV | IV | IR | Dep | PA | Notes |
|-----|-----|-----|----|----|----|-----|----|-------|
| R-SAT-1 persistent map | ✓ | ✓ | ✓ | — | ✓ | ✓ | — | device speed is a PA item |
| R-SAT-2 sat correctness | ✓ | ✓ | ✓ | — | ✓ | ✓ | — | |
| R-SAT-3 yardage (target indep.) | ✓ | ✓ | — | — | — | ✓ | — | layout check on device (PA) |
| R-PLAYERS-1 implicit golfer | ✓ | ✓ | ✓ | — | ✓ | ✓ | — | |
| R-PLAYERS-2 AddGolfers | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | — | Cup + outing reuse = R-SHARED-2 (Dep ✓ `66f18bb`) |
| R-IDENT-1 username/display | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | — | editing in the Personal-information subpage (R-ACCT-1) |
| R-HIST-1 history data | ✓ | ✓ | ✓ | — | ✓ | ✓ | — | |
| R-HIST-2 history card | ✓ | ✓ | ✓ | — | ✓ | ✓ | — | |
| R-IMPORT-1 course association | ✓ | ✓ | ✓ | — | — | ✓ `94b20ed` | — | FV on a canned catalog; IV needs real `/api/courses` + History/Stats/handicap end to end |
| R-HIST-ENTRY-1 self-entry UX | ✓ | ✓ | ✓ | — | — | ✓ `94b20ed` | — | superseded by R-HIST-ENTRY-3 (Dep ✓ `66f18bb`) |
| R-ACCT-1 account IA | ✓ | ✓ | ✓ | — | — | ✓ `94b20ed` | — | landing + subpages + Friends destination |
| R-NAV-1 My Bag + grouped menu | ✓ | ✓ | ✓ | — | ✓ | ✓ | — | Friends destination delivered with R-ACCT-1 |
| R-PROC-1 directive in docs | ✓ | ✓ | n/a | n/a | ✓ | ✓ | n/a | process requirement |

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

Reconciled 2026-12-16 (WS-LG): of the items once listed as open here, scanner automatic course identification
(R-IMPORT-2) and later association (R-IMPORT-3) are Dep ✓ `6031c64`; the shared CoursePicker on Home (R-SHARED-3)
is Dep ✓ `66f18bb`; the no-horizontal-scroll entry is Dep ✓ `94b20ed`. Still not built: rating/slope into the
unofficial handicap.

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
  landing; friend-code/identifiers). Des ✓ Imp ✓ FV ✓ (`ux/b9_account_friends_test.mjs` 21/0, evidence
  `account-landing-mobile.png`, `account-personal-mobile.png`) · IV — (real sync/cross-device) · IR — · Dep ✓ (since `94b20ed`) · PA —.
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
  OCR-uncertain values stay visibly flagged, original hole numbering preserved. Des ✓ Imp ✓ FV ✓
  (`ux/b8_import_course_test.mjs` 28/0, incl. a no-horizontal-scroll assertion; evidence
  `import-entry-mobile.png`) · IV — · IR — · Dep ✓ (since `94b20ed`) · PA —.

## P0/P1 correction pass (review of 917441a — authoritative shared services)
- **R-HCP-1 One authoritative handicap service** (P0, fixed) — `src/lib/handicap.ts` is now THE estimated-
  handicap source: `estimatedHandicap(rounds, unsettled, env)` = settled-gate → `eligibleForHandicapInput` →
  `roundDiffs` → `estimateHandicap`, plus a `useHandicap()` hook (sync-on-mount + unsettled poll + raw-rounds
  load) and shared seed validate/save (`parseSeedInput`/`saveSeedInput`). **Account** (Profile) and **Stats**
  both consume it, so the same golfer + eligible history gives an IDENTICAL value; Profile no longer recomputes
  from raw `loadRounds()` (which produced NaN) and no longer writes `gs:hcpSeed` directly. Seed: plus handicaps,
  decimals, WHS range, empty/malformed rejected (never a silent 0), honest "saved but not yet synced" status.
  Des ✓ Imp ✓ FV ✓ (`worker/xscreen_consistency_test.mjs` 17/0 incl. a NaN-regression guard; `b9` 23/0) · IV —
  (real cross-device agreement) · IR ✓ · Dep ✓ (first in `fcf7044`; starting-index integrity since `94b20ed`) · PA —.
- **R-PREF-1 Shared distance-unit store** (P1, fixed) — `src/lib/prefs.ts` (`getDistUnit`/`setDistUnit`/
  `fromYards`) is the single store; My Bag and Account both use it (no parallel inline copies). Stored club/GPS
  distances stay in yards; the pref changes DISPLAY only. KNOWN GAP (tracked below): on-course GPS/club-rec
  displays don't yet honor the unit — they're hard-coded yards — so the Account copy now says "My Bag" only.
  (Reconciled 2026-12-16: the gap was closed afterwards — HoleMapGL and the Round hole view convert through the
  shared store, `worker/unit_display_test.mjs`; Dep ✓ since `94b20ed`.)
- **R-DATE-1 Shared played-date presentation** (P1, fixed) — `playedAtOf`/`fmtPlayedDate` in `history.ts` is the
  one played-date source; History, Friends, the migration list and the round detail all use it (no ad-hoc
  `new Date(endedAt||savedAt)` formatting), so a round reads the same date everywhere.
- **R-NAV-2 Friend-code single home** (P1, fixed) — the friend code now lives ONLY on the Friends page; the
  Account → Privacy & data duplicate is replaced by a pointer, removing the redundant identifier destination.

## GS2 rebrand & UI/UX overhaul (phases GS2-A … GS2-E)
Owner-authorized comprehensive rebrand (GSS → user-facing **GS2**; business name stays Green Side Strokes) +
application-wide design system. Runs as Workstream 2 ALONGSIDE Workstream 1 (retained corrections) and
Workstream 3 (Package C) — it does not restart or replace the roadmap. Each phase is tracked in the seven
states (Des / Imp / FV / IV / IR / Dep / PA); nothing is complete while PA (owner on device) is outstanding.
- **GS2-A Audit & design plan** (delivered for review) — `docs/GS2_REBRAND_PLAN.md` + draft
  `docs/GS2_DESIGN_SYSTEM.md`. Full screen/route (16)/component inventory, styling finding (2,646-line
  `styles.css`, only ~8 tokens vs **233 hardcoded colors**, no appearance system today), battery/branding/PWA
  inventories, token + component + 3-appearance-mode architecture, migration sequence by journey, perf/a11y
  criteria, branch strategy (`gs2-design` branch for Workstream 2; corrections stay on `package-b-everyday`),
  package dependencies, and owner decisions (approved logo asset, manifest, font, imagery, default mode).
  No product code changed. Des ✓ · IR ✓ (reviewed; GS2-B+ then authorized).
- **GS2-B … GS2-D** — token/component/appearance foundation, app-wide nav + theme, QA/QC: Des ✓ · Imp ✓ · FV ✓ ·
  IV ✓ · IR ✓ · Dep ✓ (first in `fcf7044`; in production `0c42f26`) · PA — (Journeys A–C of the owner checklist).
- **GS2-E** — deployment: done per action on the owner's authorization (`docs/GS2_DEPLOY_ROLLBACK.md`); physical
  acceptance (PA) is outstanding.
  (Reconciled 2026-12-16 by WS-LG; the earlier "not started (gated)" line predates the GS2 deploys.)

## PERMANENT QA/QC — cross-screen consistency gate (owner directive)
Whenever the same information appears in multiple destinations (handicap, scores, played dates, display names,
course metadata, club yardages, preferences, competition results) those destinations MUST consume the same
authoritative data + business logic — never an independent per-screen recompute or store. New consistency
tests live in `worker/xscreen_consistency_test.mjs` and are part of the standing suite.

Reconciled 2026-12-16 (WS-LG): the shared CoursePicker on Home (Dep ✓ `66f18bb`), scanner identification + later
association (Dep ✓ `6031c64`), the Ryder Cup shared personal hole experience (Dep ✓ `6031c64`, PA ✗ re-test), course
QA/QC reuse for import validation (P3, Dep ✓ `6031c64`) and the unit preference on GPS/club-rec displays (Dep ✓
since `94b20ed`) are delivered. Still outstanding: real-endpoint/downstream IV for import + account, and PA
everywhere.

---

## Owner UX requirements from physical iPhone testing — consolidated delivery (2026-12-16, `claude/cool-gates-flb7v7`)
Seven states: **Des** designed · **Imp** implemented · **FV** functionally verified (automated, running app) ·
**IV** integration verified (real endpoints/journey) · **IR** independently reviewed · **Dep** deployed · **PA**
physically accepted on the owner's iPhone (never set by automated tests). `◐` = partially met (see note).
Reconciled 2026-12-16 (WS-LG): every row below was deployed in `66f18bb` and is in production (`0c42f26`).

| Requirement | Des | Imp | FV | IV | IR | Dep | PA | Evidence / note |
|---|---|---|---|---|---|---|---|---|
| R-SCARD-LIVE — live scorecard on the shared `<Scorecard>` (everyday, managed/outing, scramble, Ryder Cup match card, history detail) | ✓ | ✓ | ✓ | ✓ | — | ✓ `66f18bb` | — | `ux/live_scorecard_app_test.mjs` 107/0 on the real Round route + GolfRound DO; `docs/review/scorecard/` |
| R-SCARD-LIVE-a — preserves course/tee/yards/par/S.I./hole numbers/stroke dots/gross/net/±par/Thru | ✓ | ✓ | ✓ | ✓ | — | ✓ `66f18bb` | — | totals asserted numerically per nine and overall |
| R-SCARD-LIVE-b — ownership/permissions + existing correction sheet | ✓ | ✓ | ✓ | ✓ | — | ✓ `66f18bb` | — | managed round: own cells tappable, others read-only; correction round-trips via DO |
| R-SCARD-LIVE-c — no white columns; evergreen surfaces; AA text; share/chat/settings icons visible | ✓ | ✓ | ✓ | ✓ | — | ✓ `66f18bb` | — | contrast ≥4.5 all small text, icons ≥3:1, 3 appearances × 4 widths |
| R-SCARD-LIVE-d — unclipped full-name disclosure; running totals explained in words; live ±par over played holes | ✓ | ✓ | ✓ | ✓ | — | ✓ `66f18bb` | — | replaces CSS tooltip + unexplained dot |
| R-HIST-ENTRY-3 — historical entry on the same scorecard, real input tested | ✓ | ✓ | ✓ | ◐ | — | ✓ `66f18bb` | — | `ux/hist_entry_app_test.mjs` 77/0; IV ◐: real worker for account + sync PUT, catalog served canned |
| R-HIST-ENTRY-3a — numeric keyboard, auto-advance, multi-digit, replace, clear, final-cell dismissal | ✓ | ✓ | ✓ | n/a | — | ✓ `66f18bb` | — | fixed: "2" no longer waits for a 2nd digit (was producing 20) |
| R-HIST-ENTRY-3b — OCR uncertainty, duplicates, ownership, sync, blanks unknown, date | ✓ | ✓ | ✓ | ◐ | — | ✓ `66f18bb` | — | persisted record asserted |
| R-HIST-ENTRY-3c — imported rounds count toward stats/handicap when complete with full par | ✓ | ✓ | ✓ | ◐ | — | ✓ `66f18bb` | — | BUG FIXED: `isFinalized` treated `source:"import"` as managed, so imports never counted |
| R-BAG-2 — My Bag drag handle reorder (touch, auto-scroll, persistence, keyboard alternative) | ✓ | ✓ | ✓ | ◐ | — | ✓ `66f18bb` | — | `ux/mybag_dnd_edit_test.mjs` 107/0; touch = Chromium emulation; new `orderAt` merge field |
| R-BAG-3 — per-club Edit (all properties, stable id, delete-in-edit with confirmation, immediate rec/shot updates) | ✓ | ✓ | ✓ | ◐ | — | ✓ `66f18bb` | — | reactivity harness mounts real MyBag + useHoleExperience + ShotTracker; `docs/review/mybag/` |
| R-VQA-2 — visual regression on actual app routes (live card, entry, My Bag; 3 appearances; mobile/tablet/desktop) | ✓ | ✓ | ✓ | ✓ | — | ✓ `66f18bb` | — | computed contrast + rendered geometry + interaction; screenshots committed under `docs/review/` |

Physical acceptance (PA) and independent review (IR) remain outstanding for every row. All rows are deployed
(`66f18bb`, still in production at `0c42f26`); the "nothing here is deployed" wording of the original package was
true when written and is superseded.

## Competition & platform build-out (memo 2026-12-16, `claude/cool-gates-flb7v7`)
Seven states (Des / Imp / FV / IV / IR / Dep / PA). Reconciled 2026-12-16 (WS-LG) against git ancestry and
`docs/GS2_DEPLOY_ROLLBACK.md`: these items were deployed in `02dd0e4` / `6031c64` and are in production (`0c42f26`);
the original "none deployed; production is `66f18bb`" wording is superseded. Detail and evidence:
`docs/review/{hole,cup,tournament}/NOTES.md`, `docs/review/leagues/INTEGRITY_NOTES.md`, `docs/review/pace/INTEL_NOTES.md`.

| ID | Requirement | Des | Imp | FV | IV | IR | Dep | PA |
|---|---|---|---|---|---|---|---|---|
| R-SHARED-1 | One personal HoleExperience + HoleFormatAdapter for everyday, outings, leagues, tournaments, Ryder Cup; duplicate Cup hole view removed after parity | ✓ | ✓ | ✓ | ✓ | — | ✓ `6031c64` (fixes `0c42f26`) | ✗ re-test |
| R-CUP-HUB | Cup dashboard: score, points to win/retain, sessions, live/upcoming/completed, confirmed vs projected, personal next action | ✓ | ✓ | ✓ | ✓ | — | ✓ `02dd0e4` | ◐ |
| R-CUP-MATCH | Match status AS/UP/DOWN/dormie/won/lost/halved/Nassau for singles, four-ball, foursomes | ✓ | ✓ | ✓ | ✓ | — | ✓ `02dd0e4` | — |
| R-CUP-COMM | Commissioner lifecycle: setup progress, sessions start/monitor, audited corrections, finalize/reopen | ✓ | ✓ | ✓ | ✓ | — | ✓ `02dd0e4` | — |
| R-CUP-SEC | Roster security: authenticated account seats, guest seat codes, partial/duplicate batch handling, finalize lock | ✓ | ✓ | ✓ | ✓ | — | ✓ `02dd0e4` | — |
| R-CUP-HOLE8 | Cup course card uses an explicit tee (default/longest) and records tee name; map distance semantics stated | ✓ | ✓ | ✓ | ✓ | — | ✓ `6031c64` (P3) | — |
| R-TOUR-T0 | Single-round gross/net tournament with registration, check-in, lifecycle, authoritative scoring, finalize/correct, history once | ✓ | ✓ | ✓ | ✓ | — | ✓ `02dd0e4` (test env) | — |
| R-TOUR-T1 | Flights/divisions, tie-breaks, parallel gross+net with allowances | ✓ | ✓ | ✓ | ◐ | — | ✓ `02dd0e4` (test env) | — |
| R-TOUR-T2..T5 | Multi-round/day/course, cuts, playoffs; pairings/waves/waitlists/templates; match play/brackets; spectator/clubhouse | ✓ | ◐ | ◐ | ◐ | — | ◐ T2 `6031c64` (test env); T3/T4 in dev only | — |
| R-LG-INT-A..H | League roster ownership, participation, attribution, lifecycle, eligibility, history, concurrency, handicaps | ✓ | ✓ | ✓ | ✓ | — | ✓ `02dd0e4`; proof-only attribution `6031c64` | — |
| R-LG-MATCH | League match play | ✓ | ✓ | ✓ | ◐ | — | ✓ `02dd0e4` | — |
| R-INTEL-1..5 | Pace measurement, GPS correctness, attribution confidence, clubhouse privacy (persisted numbers, minimal TV payload), reports | ✓ | ✓ | ✓ | ✓ | — | ✓ `02dd0e4` | — |
| R-TEST-B3 | Stale b3 browser tests restored | ✓ | ✓ | ✓ | ✓ | — | ✓ `02dd0e4` | n/a |

## Review package 4 and later (dev `claude/cool-gates-flb7v7`, not deployed)
Dev tip `effa842` (code `b4fcb21`). Workstream rows A1, A2, B, C, D, F, G, H are in `docs/GS2_PROGRESS_REGISTER.md`
(seven states; Dep — for all). Added since:

| ID | Requirement | Des | Imp | FV | IV | IR | Dep | PA |
|---|---|---|---|---|---|---|---|---|
| R-LG-READY | League filing verifies server-side, per golfer, that the round's authoritative card is complete (every hole), free of unresolved cross-device conflicts, and that no other phone reports unsynced scores for that golfer; otherwise refused with a per-golfer reason; only an admin may file anyway (incomplete / unsynced), with an audited reason; conflicts never overridable | ✓ | ✓ | ✓ | ◐ | — | — | — |

R-LG-READY evidence: `worker/wslg_league_readiness_test.mjs`, `ux/wslg_sync_report_test.mjs`, `ux/p4_leagues_test.mjs`;
`docs/review/leagues3/NOTES.md` (WS-LG; committed in worktree, not merged).
