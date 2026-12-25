# Premium experience audit: Everyday Golf (golfer)

Area: Everyday Golf home, course search and picker, round setup, GPS hole views (mapped, held, unmapped,
imagery unavailable), scorecards and score entry, live scorecard, round summary.

Base commit: `0cf0ea0`. Everything here was examined in the running app (the real SPA build and the real worker
in miniflare, driven by Playwright Chromium). **Nothing here is physical-device acceptance.** No iPhone, no
Safari/WebKit and no sunlight were involved; see "Not examined".

## How it was examined

`ux/prem_golfer_app_test.mjs` (new, registered in `ux/run_app_gates.sh`) seeds realistic data, opens every state
below in every viewport and appearance, asserts one exact rendered fact per state, runs the shared in-page audit
and takes a screenshot. Seeds: a live round with four golfers (two long hyphenated names), a round with eight
golfers where every total is three digits and the course name is 57 characters, a finished round, a round on a
course with no hole map, and a canned course catalogue. Every browser context calls `blockProduction(ctx)`.

Rules that fail the gate in this area: horizontal overflow, off-screen control, covered control, emoji, native
dialog, popup without a visible control named "Close", dead end (a screen with no control at all), number hidden
by clipping or an ellipsis, control or text inside an iPhone safe-area band that cannot be scrolled clear, large
number below 4.5:1 (outdoor readability), text below WCAG AA, touch target under 44 px, clipped text, overlapping
text, layout shift after settle above 0.05, and the state's own expectation. Safe areas are emulated with the
real insets through the browser's inset override (portrait: bottom 34; landscape: left 47, right 47, bottom 21;
top is 0 because the app ships a non-translucent status bar).

Reported but not failing: `truncated` (a name ending in an ellipsis), `nested-action`, `duplicate-control`.

Two exemptions are written into the harness and are deliberate:
- Scorecard grid cells (`button.scard-tap`, tee-table inputs) must be 44 px **tall**; their width is the column
  width (about 27 px for nine holes at 390). Making nine columns 44 px wide would force sideways scrolling of the
  card on a phone. The whole row opens the same editor, and the editor's controls are all 44 px or more.
- The full-bleed map canvas is excluded from the safe-area rule (it is meant to run edge to edge); every control
  drawn on it is checked.

The same new rules were added to the app-wide audit (`ux/premium_audit.mjs`, via `ux/premium_checks.mjs`) as
reported P1 findings, so other areas see them without their gate changing.

## Matrix examined

38 states x 15 viewport/appearance combinations = 570 cells, each one opened, asserted, audited and captured.

Combinations: 390x844 Coastal, Apex, Low power, Match system (dark); 844x390 Coastal, Apex, Low power;
820x1180 Coastal, Apex, Low power; 1280x800 Coastal, Apex, Low power; 1920x1080 Coastal, Apex.
(The maintained gate runs 7 of the 15; `--full` runs all 15.)

| Group | States |
|---|---|
| Home | signed out; signed in with a round to resume; first visit (no history); Quick with location refused; Join; Join with a wrong code; offline |
| Course search and picker | suggestions near you; results; no match; search failed; offline |
| Round setup | course chosen; 57-character course name; tee and scorecard table open; eight golfers; Add golfers sheet |
| Hole view | mapped; imagery unavailable; no WebGL (outline fallback); whole course held; course unmapped; one hole unmapped; map slow or failed with Retry; no location; eight golfers; score being entered on the map |
| Scorecards and entry | scorecard with four golfers; scorecard with eight golfers and three-digit totals; score editor; score editor at 11 strokes |
| Live scorecard | leaderboard four golfers; leaderboard eight golfers with long names |
| Round end | finished-round summary; Leave sheet |
| Loading and errors | unknown round code; round still opening (socket never answers); round opened offline |

What "looked at" means: contact sheets of all 570 cells were generated; I read the sheets for the first pass and
then read individual full-size captures for every state at 390 Coastal and for the hole view, scorecard,
leaderboard and setup states at 844x390, 1280 and Apex/Low power. I did not read all 570 at full size; the
programmatic rules ran on all of them.

Result before any fix (same build as base, 37 states, 15 combinations): **8525 passed, 910 failed**
(touch target 6276 findings, contrast 404, outdoor number 318, overlapping text 75, safe area 16, dead end 15,
journey step 18). Result after: **9690 passed, 0 failed** (full), 4522 passed, 0 failed (gate set).
The before run used an earlier revision of the same harness (one state fewer and a stricter top inset later
corrected), so the two totals are not the same assertion count.

## Defects found and fixed

Screenshots are in `docs/review/p12/final/premium/`. Names are
`golfer_before_<state>__<viewport>-<appearance>.png` and `golfer_after_<state>__<viewport>-<appearance>.png`.
After shots exist for every state at 390 Coastal and 390 Apex, plus the other viewports named below.

1. **Score dock on the map was too small to hit.** Hole view, mapped, all phones, all appearances. The minus,
   plus, fairway and putts buttons were 28 to 32 px and squeezed onto one line with 8.5 px labels. Now 44 px
   buttons in two rows on a phone (score and putts, then fairway and the one-line hint) and one row where the map
   is wide enough. Putts and fairway buttons share one style.
   Before `golfer_before_hole_mapped__390-coastal.png`, after `golfer_after_hole_mapped__390-coastal.png`,
   `golfer_after_hole_pad__390-coastal.png`.
2. **The unrecorded par number was nearly invisible.** Hole view and card stepper, all viewports. The "ghost"
   par figure was 2.1 to 2.9:1. It is now full contrast inside a dashed frame, which says "not recorded yet"
   without dimming the number. Same shots as 1, and `golfer_after_hole_unmapped__390-coastal.png`.
3. **Leader's score unreadable on the leaderboard.** Leaderboard, Apex and Low power. "+12" in the over-par
   colour on the highlighted leader row was 2.19:1. The leader row's figure now uses the row's own text colour.
   Before `golfer_before_board8__390-apex.png`, after `golfer_after_board8__390-apex.png`.
4. **Low power tab bar let rows show through it.** Leaderboard, Low power, phone. The bottom navigation was
   translucent on true black, so a half-covered row read through the labels. It is opaque in Low power.
   Before `golfer_before_board8__390-lowpower.png`, after `golfer_after_board8__390-lowpower.png`.
5. **Many controls under 44 px.** Hole | Scorecard and Start | Quick | Join switches (39 px), remove-golfer and
   clear buttons, invite, "Add my own pin", scan, code pill, scorecard rows (36 px), handicap inputs. All 44 px
   or more now. Before `golfer_before_scorecard8__390-coastal.png`, `golfer_before_home_join_bad__390-coastal.png`;
   after the same names with `after`.
6. **Phone on its side: the hole was a 55 pt strip.** 844x390, mapped. The brand row and the Hole | Scorecard
   switch each took a row. On a landscape phone the switch now sits in the brand row and the map gets the height.
   Before `golfer_before_hole_mapped__land-coastal.png`, after `golfer_after_hole_mapped__land-coastal.png`.
7. **No-WebGL notice covered the header in landscape and no outline was drawn.** 844x390, no WebGL. The notice
   now sits in the left column under the yardages and the outline has its space.
   Before `golfer_before_hole_no_webgl__land-coastal.png`, after `golfer_after_hole_no_webgl__land-coastal.png`.
   The outline is still small in that viewport (see "Seen and not changed").
8. **Desktop hole view left half the screen empty.** 1280 and 1920. With a map and no side cards the right half
   was blank; with no map the left half held one sentence beside the cards and a short name pulled the stepper
   up beside it, so sibling cards differed. The map now takes the frame, the keyboard legend moved into the
   brand row, and a course with no map is one centred scoring column with identical cards.
   Before `golfer_before_hole_mapped__1280-coastal.png`, `golfer_before_hole_course_held__1920-coastal.png`,
   `golfer_before_hole_unmapped__390-coastal.png`; after `golfer_after_hole_mapped__1280-coastal.png`,
   `golfer_after_hole_course_held__1920-coastal.png`, `golfer_after_hole_unmapped__1280-coastal.png`.
9. **Three scan controls for one action.** Course search with no match and a course with no scorecard: a
   message button, a standing button and a hint all offered "scan the scorecard". One control remains while the
   message is shown. Before `golfer_before_search_none__390-coastal.png`, after `golfer_after_search_none__390-coastal.png`.
10. **Long course name cut off.** Setup, 57-character course name, phone: the name sat in a one-line field and
    lost its end. It wraps now. Before `golfer_before_setup_longcourse__390-coastal.png`, after the same with `after`.
11. **Tee table under the home indicator.** Home with the tee and scorecard table open: the last rows could not
    be scrolled clear of the home indicator. The Home panel now reserves the inset.
    Before `golfer_before_setup_tees__390-coastal.png`, after `golfer_after_setup_tees__390-coastal.png`,
    `golfer_after_setup_tees__land-coastal.png`.
12. **Finished round still said it was live.** Summary of a finished round: the footer read "Updates the instant
    anyone logs a score". It reads "Final: every hole is scored" once every golfer has every hole.
    Before `golfer_before_summary_done__390-coastal.png`, after `golfer_after_summary_done__390-coastal.png`.
13. **"Opening round" had no way out.** When the live connection does not answer, the full-screen loader showed
    nothing to press for about 12 seconds. A Home button appears after 3 seconds.
    After `golfer_after_round_opening__390-coastal.png` (no before shot kept; the before state is a logo and a line of text).
14. **Small print.** Yardage labels of 8.5 to 9.5 px, the "HOLE" label touching its number, and the keyboard
    legend label below AA. Raised to 10 to 11 px, separated, and recoloured.

## Existing assertions changed, and why

Each of these pinned the behaviour that was the defect.

- `ux/rshared3_coursepicker_test.mjs` (state E) required the standing scan button to stay visible beside the
  message's own scan button. It now requires exactly one visible scan control (defect 9).
- `ux/b2_desktop_keyboard_test.mjs` required two columns on a round opened with `?nomap=1`, that is, with no map
  to put in the first column. It now requires one centred scoring column with the notice above it (defect 8).
- `ux/hole_parity_test.mjs` required the Hole | Scorecard switch to be its own row under the header at every
  size. On a landscape phone in a round it now requires the switch inside the brand row and the map directly
  under the header (defect 6). Its ring-clipping check also treated a fixed-position box as clipped by an
  overflow ancestor, which is not how fixed positioning works; that is corrected. Portrait, tablet, desktop and
  Ryder Cup expectations are unchanged.

`ux/premium_audit.mjs` did not call `blockProduction`; both of its browser contexts do now.

## Seen and not changed

These are judgement calls or larger than a shared-style fix; they need an owner decision or their own slice.

- The two-row score dock is about 40 px taller on a portrait phone than before. That is the cost of 44 px
  targets; the map loses that height.
- Scorecard with eight golfers at 390: names are cut with an ellipsis ("Alexan...", "Christ..."). Scores are
  never hidden and the editor shows the full name. Widening the name column would push the ninth hole off screen.
- At 1280 and 1920 the round sits in a centred frame about 690 px wide; the leaderboard and scorecard do not use
  the wider screen. At 820 the app uses the phone-width column.
- Landscape phone outside the map view (scorecard, leaderboard, Home) is a narrow scrolling column.
- The no-WebGL outline in landscape is still a thin sliver between header and dock.
- The Add golfers sheet has an empty band below its list on a tall phone.
- The landscape tab bar is tall once the home-indicator inset is added.

## Not examined

- A real iPhone, Safari or any WebKit engine; real notch and Dynamic Island behaviour; sunlight readability
  (contrast ratios are computed, not seen outdoors); rotation while a round is open; haptics; the installed PWA.
- 320 and 430 px widths and text enlarged to 130 percent in this harness (older gates cover some of it).
- Quick start with a location that resolves to a course; the scan-a-scorecard camera flow; QR invite join by a
  second device; side games and "More formats"; Nassau, skins and match views; outing, league, tournament and
  Ryder Cup rounds (the shared dock and switch styles changed here are used there; `hole_parity_test`,
  `cup9_app_test` and `cup_hub_test` were run and are listed below).
- A single hole held by the per-hole reliability check while its neighbours are shown (only whole-course held
  and one-hole-unmapped were seeded); the "loading map" cover as its own state; GPS with a live moving fix.
- Chat, settings, share and spectator screens inside a round; My Bag and club recommendation.
- Animation and transition quality, scroll physics and perceived speed on a device.

## Checks run (this commit)

- Golfer premium gate, full matrix: 9690 passed, 0 failed. Gate set: 4522 passed, 0 failed.
- App-wide premium audit (`node ux/premium_audit.mjs --gate`): 2130 passed, 0 failed; P0 0.
- `worker/premium_audit_checks_test.mjs`: 58 passed, 0 failed.
- Typecheck: 113 errors, unchanged from base.
- Existing running-app gates, each run on this build: round8_round_home 167/0, live_scorecard 107/0,
  score_ops_integrity 70/0, score_validity 44/0, owner5b_round 79/0, gap1_holeview 71/0,
  rshared3_coursepicker 85/0, final2_teecat 32/0, load9 67/0, p11_tee_flow 62/0, sv2_correction 46/0,
  modal9 102/0, b2_desktop_keyboard 16/0, design9_appearance 87/0, scorecard_visual 84/0, p12_sandbox 33/0,
  perf8_pwa 33/0, desk8 234/0, clean8 378/0, ctx9 55/0, cup9 113/0, cup_hub 101/0, b1_journey 10/0,
  b3_entry 9/0, par9 49/0, games9 75/0, p11_osm_journey 6/0, rshared2_addgolfers 125/0.
- Failing here and failing identically on the untouched base build (not caused by this work, not fixed):
  `hole_parity_test` 2093 passed, 7 failed (all seven are "attribution credits Esri imagery + OpenStreetMap");
  `rshared_hole_experience_test` 2 passed, 2 failed; `b4_hole_experience_test` 5 passed, 4 failed;
  `intelnav_app_test` 76 passed, 1 failed; `owner5_hole_app_test` did not finish within 15 minutes on either
  build (six "map camera readable" failures before the cut-off on both).
- Intermittent: `p12r3_pins_app_test` failed twice under load (it reads the device store the moment the server
  replies) and passed 36/0 on the next two runs on this build and on base. `par9_app_test` failed once while
  three gates ran at once and passed 49/0 alone.
- Not run: the whole `run_all_tests.sh`, the whole `ux/run_app_gates.sh`, `a2f_a11y.mjs`.
