# GS2 — Consolidated review package (2026-12-16)

**Branch:** `claude/cool-gates-flb7v7` (pushed; no deploy is triggered by this branch).
**Base:** `cc007619` (last verified `gs2-design`). **Nothing deployed.** Physical acceptance (PA) and independent
review (IR) are outstanding for every item below.

## 1. Owner UX requirements (iPhone testing)
### A. Live scorecard — DONE (pending IR/PA)
- Live Full Card, scramble team card, Ryder Cup match card, history round detail (RoundSnapshot; Home's
  duplicate grid removed) and historical entry all render the ONE shared `src/components/Scorecard.tsx`.
- Kept: course/tee caption, hole numbers, Yds, Par, S.I., handicap-stroke dots, gross, **Net**, live **±Par**
  over played holes (only when every played hole has par), **Thru/F**, per-nine totals, Ryder Cup "Match" row,
  four-ball counting-ball underline, team colour bar, sync-pending/conflict cell outlines, per-cell permissions
  (managed round: own card only), tap-to-edit opening the EXISTING correction sheet.
- Removed white zebra columns; evergreen surfaces, ivory numerals, hairline dividers, rings/boxes + written key.
- Share / chat / settings icons now token-driven (were near-black on forest).
- Running totals: italic + a sentence of explanation (no unexplained dot, no hover tooltip).
- Full name: tap a name → unclipped bar above the card (replaces the clipped CSS tooltip).
- Evidence: `ux/live_scorecard_app_test.mjs` **107/0** (real Round route + real GolfRound DO);
  `docs/review/scorecard/`.

### B. Historical score entry — DONE (pending IR/PA)
- Real keyboard input tested in the running app: numeric keypad attributes, auto-advance, multi-digit (10–19),
  replace, clear (blank = unknown), Enter/Done, final-cell keyboard dismissal, per-nine/gross/±par totals,
  course/tee/layout/date, OCR uncertainty + correction, duplicate detection + "update that import",
  ownership (acct), account sync PUT, handicap eligibility via the real `history.ts` rule.
- **Bugs found + fixed:** typing "2" then the next hole's "4" produced 20 (now only "1" waits);
  imported rounds were never "finalized" (source `import` treated as managed) so they never fed stats/handicap.
- Entry card now shows the tee's yardage + S.I.; low-contrast gate message fixed.
- Evidence: `ux/hist_entry_app_test.mjs` **77/0**; legacy `b5_import` 11/0, `b8_import_course` 28/0;
  `docs/review/historical/`.

### C. My Bag — DONE (pending IR/PA)
- Grip handle drag (pointer: touch/mouse/pen; handle-only so scrolling never reorders), lifted row + drop
  placeholder, edge auto-scroll, persisted order, keyboard alternative with live announcements.
- Edit button per club → the same form as Add, all fields (name, type, manufacturer, model, loft, carry, total),
  same club id, delete inside edit with confirmation, immediate club-tip + shot-selector updates, past shots
  keep their name snapshot.
- New `orderAt` merge field so a stale reorder on another device can't resurrect a removed club.
- Evidence: `ux/mybag_dnd_edit_test.mjs` **107/0**, `b5_mybag` 10/0; `docs/review/mybag/`.

## 2. Roadmap progress
| Area | Delivered this package | Evidence |
|---|---|---|
| P1 historical entry / import | see B; shared CoursePicker also composes 27-hole courses in import | above |
| P2 R-SHARED-3 CoursePicker | Home + import share one picker; Home rounds now store courseId/layout/nines | `rshared3_coursepicker_test` 86/0 |
| P2 R-SHARED-2 AddGolfers | Ryder Cup commissioner + outing walk-in/group add use the shared picker | `rshared2_addgolfers_test` 125/0 |
| P4 Leagues phase 1 | seasons, events, roster, flights, subs, weekly + season standings, permissions; fixed submit-to-league overwrite bug | `p4_leagues_test` 105/0, DO 62/0, core 53/0 |
| P5 Course management | pace vs target, gap to group ahead, bottleneck callout, ranger "needs attention" + contacted log, pace settings, clubhouse pace board/TV | `p5_pace_test` 53/0, unit 57/0, routes 22/0 |
| Infra | GolfRound: missing players array no longer breaks org-outing self-join | full suite |
Not advanced this package: HoleFormatAdapter/shared HoleExperience/unified map; scanner auto course-ID (R-IMPORT-2/3);
catalog contribution (R-CATALOG-1); tournaments (not authorized).

## 3. Regression (final tip)
`bash run_all_tests.sh`: **1914 passed, 0 failed, 68/68 suites.** Running-app gates: live scorecard 107, entry 77,
My Bag 107+10, import 11+28, scorecard visual 84, CoursePicker 86, AddGolfers 125, players 30, pace 53, leagues 105,
hole experience 4, drawer parity 150 — all 0 failures. Contrast is computed from rendered colours (≥4.5:1 small text),
geometry from real layout, in Signature/Daylight/Battery at phone/tablet/desktop widths (Chromium only).

## 4. Known limitations
- Chromium only; iOS Safari, real touch and VoiceOver are PA items. Touch drag uses emulation.
- Narrowest phones (320px): score cells are ~23px wide (all 9 holes + total still fit).
- Catalog search in import/CoursePicker tests is canned; scan OCR is mocked.
- Pace uses estimated times (no per-hole timestamps); needs a scheduled start.
- Leagues: no match play; flights/handicaps not frozen per event; rounds matched to members by name.
- `ux/b3_entry_test.mjs` / `b3_selection_test.mjs` are stale (target a `.pname` field removed by an earlier
  approved change) and are not in the suite.

## 5. Owner decisions requested
1. Authorize a preview/deploy of this branch so PA can start (checklist Journey G).
2. Pace defaults (4h15/18, behind 10 / well behind 20 min, 10-min tee interval, bottleneck = 2 groups) and
   whether the clubhouse TV should name the slow group (currently it does not).
3. Leagues: add match play later? lock flights/handicaps at each event? restrict who may submit a round?
   staff entry point in course management?
4. Ryder Cup `rosterAdd` (commissioner-only server message) — security review sign-off.
