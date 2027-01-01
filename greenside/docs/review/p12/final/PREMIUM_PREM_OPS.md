# Premium experience audit: operations surfaces

Area: Course Management (every tab, Live Course, pace, settings, staff, sandbox), the Clubhouse board and TV mode,
shared display links, Course Data Admin, Mapping Center and the mapping workspace.

Nothing here was pushed or deployed. Nothing here is physical-device acceptance: every screen was driven in
Chromium with the iPhone notch and home indicator emulated, not on an iPhone.

## How it was examined

`ux/prem_ops_app_test.mjs` boots the real worker (miniflare) and the built app, seeds a realistic club and drives
62 screens and states. Production is blocked on every browser context (`ux/p12_netguard.mjs`).

Seeded data: a club named "Riverside Country Club & Championship Golf Links", an owner with a 41-character name,
five staff with long names, an outing named "The 47th Annual Riverside Member-Guest Invitational Championship" with
12 groups (three-digit tracking numbers, nine sharing location, three not), a second outing, a tournament, an empty
second club, the GS2 Test Golf Club with a simulation, and a catalog of 20 courses including one unmapped, one with
no location, one with a hole missing and one with a very long name.

Viewports and appearances (13 combinations):

| Viewport | Appearances |
|---|---|
| 390x844 phone, safe areas 47 top / 34 bottom | Coastal, Apex, Low power, Match system (dark) |
| 844x390 phone on its side, safe areas 47 left and right / 21 bottom | Coastal, Apex |
| 820x1180 tablet, safe areas 24 top / 20 bottom | Coastal, Apex |
| 1280x800 desktop | Coastal, Apex |
| 1920x1080 | Coastal, Apex |
| 3840x2160 (display states only) | Coastal |

Full matrix: 741 cells. The registered gate runs 324 of them (390 Coastal and Apex, landscape, tablet, desktop,
plus 1920 and 4K for the display states).

Programmatic checks per cell: horizontal overflow, clipped text, ellipsis hiding a number, overlapping text and
overlapping controls, touch targets under 44px, contrast, controls under the notch or home indicator (including the
last control of every scroller), popups without a Close, popups whose scrim does not cover the screen or that are
not centred, dead ends, raw internal ids in visible text, duplicate controls, layout shift, console errors, native
dialogs and production contact. Journey expectations assert rendered output (named below).

### Screens and states driven (62)

Course Management: overview, overview of an empty club, no club, signed out, menu, outings, outings empty, outing
builder, outing page, tournaments, leagues, Ryder Cup, Live Course, Live Course full-screen map, Live Course with no
groups, Clubhouse, Clubhouse empty, display layout dialog, course-on-display dialog, TV mode, reports, reports
empty, staff (owner), staff (viewer), remove-staff confirmation, remove-staff after using the menu, settings,
sandbox settings, sandbox simulation running, sandbox reset confirmation, loading, club unreachable, membership
unreachable, offline, pace share page.

Display links: map only, leaderboard left, leaderboard right, leaderboard only, options, no groups on an unmapped
course, test club, wrong key, server unreachable.

Course Data Admin: sign-in, dashboard, courses, filtered to nothing, course scorecard, long course name, course
history, mapping workspace, mapping workspace with no location, Mapping Center, stored-maps check, not in the
catalog, review, duplicates, imports, activity, loading, error.

### What I actually looked at

Every cell was screenshotted. I viewed contact sheets (all 13 combinations side by side) for these screens.

Before: overview, staff, Live Course, Clubhouse, settings, display layout dialog, TV mode, display link (right),
admin dashboard, mapping workspace, Mapping Center, sandbox, reports, outings, club unreachable.

After: overview, Live Course, staff, Clubhouse, display link (right), course scorecard, plus full-size screenshots
of signed out, tournaments, menu, club unreachable, landscape overview, full-screen map, settings (phone and 1920),
outings, outing page, sandbox, remove confirmation, reports, admin dashboard, Mapping Center (phone and desktop),
mapping workspace (phone and landscape), leaderboard-only display at 1920, layout dialog (1920 Apex and landscape).

The remaining sheets are in `premium/ops_sheets/` and were checked by the programmatic rules only. See "Not
examined".

## Results

| Run | Cells | Checks passed | Checks failed |
|---|---|---|---|
| Before any fix (57 states) | 689 | 8,596 | 363 |
| After (62 states) | 741 | 11,117 | 0 |
| Registered gate | 324 | 4,862 | 0 |

Before, grouped by state and element: safe-area 159, tap-target 91, duplicate control 30, horizontal overflow 27,
truncated 21, low contrast 13, overlapping controls 3, and one each of raw id, console error, failed step and text
overlap. After: duplicate control 24 (reported, not failing), tap-target 4, low contrast 1 to 4 (see "Left as is").

## Defects found and fixed

Screenshot paths are under `docs/review/p12/final/premium/`. "before" and "after" share a file name apart from the
prefix `ops_before_` / `ops_after_`.

1. **Every confirmation dialog sat on the left with half the screen undimmed on tablet and desktop.** The shared
   Sheet puts the variant class on the backdrop, so `.m9-dialog { max-width: 400px }` capped the scrim. This is
   app-wide, not only operations. Fixed in the shared style. Rule: `popup-scrim`.
   `cm_clubhouse_layout_dialog__1280-coastal.png`
2. **Course Management ignored iPhone safe areas.** Menu button under the notch, tab bar under the home indicator,
   both edges under the side insets in landscape, TV mode and the full-screen map likewise. Fixed in the shell.
   Rule: `safe-area`. `cm_overview__390-coastal.png`, `cm_clubhouse_tv_mode__land-coastal.png`,
   after only: `cm_live_map_full_screen__390-apex.png`
3. **With more than one club, the phone top bar ran off the screen.** The club switcher (351px) squeezed the title
   to one letter and pushed the exit off-screen; the page scrolled sideways to 544px. On a phone the switcher is now
   in the menu; on desktop it shrinks. Expectations: title not cut, exit on screen, switcher in the menu.
   `cm_overview__390-coastal.png`, after only: `cm_menu__390-coastal.png`
4. **An unreachable club was shown as a working dashboard.** Title was the raw club id, every figure zero, "Open
   your club: Done". An unreachable membership read was shown as "you are not in a club". Both now say the club
   could not be loaded and offer Try again. Rules: `raw-id` plus two expectations.
   `cm_error__390-coastal.png`, after only: `cm_error_membership__390-coastal.png`
5. **The staff roster showed account ids ("a_TK2X5YAK...") and controls ran off a phone.** The server now sends the
   members' display names to the owner and administrators only; rows wrap. Worker test
   `worker/prem_ops_staffnames_test.mjs`. `cm_staff__390-coastal.png`, `cm_staff__1280-coastal.png`
6. **One tap on Remove removed a staff member immediately.** It is now confirmed first.
   After only: `cm_staff_remove_confirm__390-coastal.png`
7. **Live Course said "12 groups out" above a map saying "no groups out".** The map opened on whichever course the
   server listed first. It now opens on the course with golfers on it. Expectation on the marker count and the
   sharing line. `cm_live__1280-coastal.png`
8. **A phone on its side got the desktop side menu, which could not show its own rows.** It now keeps the phone
   layout. `cm_overview__land-coastal.png`
9. **Controls under 44px throughout.** Selects 34, small buttons 31, map tools 34, admin buttons 32, admin fields
   36. All raised. Rule: `tap-target`.
10. **Live Course map tool was a blank white square in the dark appearances.** `cm_live__390-apex.png`
11. **Sandbox ribbon was dark brown on navy in Apex (about 2:1).** `cm_sandbox__390-apex.png`
12. **Outing page on a phone: the event name was squeezed to one word a line and ran under the QR code.**
    Expectation added and shown failing before the fix. `cm_outing_detail__390-apex.png`
13. **Forms stretched across a wide monitor** ("Save branding" 1,400px wide). Settings and Staff keep a readable
    measure; buttons take their label's width. `cm_settings__1920-coastal.png`
14. **Live Course filters on a phone were five stacked selects**, pushing the map a screen down; a long event name
    widened the page. Two to a row, and the select gives way. `cm_live__390-apex.png`
15. **Every Course Management screen scrolled sideways on a phone** (27 screens, page 544px wide on a 390px
    screen). Same cause as defect 3; listed separately because the overflow rule reported it on each screen.
16. **The Tournaments / Leagues / Ryder Cup switch was duplicated** beside a side menu that already lists them. It
    is shown only where the menu is a drawer. `cm_tournaments__820-coastal.png`
17. **Signed-out Course Management and the pace share page put Back under the notch.**
    `cm_signed_out__390-coastal.png`
18. **Course Data Admin in landscape ran under the side insets**; dark-appearance back link and scorecard warnings
    were below 4.5:1. `admin_mapping__land-coastal.png`, `admin_course_scorecard__390-apex.png`
19. **Long names were cut with an ellipsis** (club name in the side menu, event names). They wrap to two lines.
20. **Three sign-in messages still said "Greenside account".** Now "GS2 account".

### Existing gates changed, and why

- `ux/coursecomp_app_test.mjs` found the staff row by the first ten characters of the account id. That pinned
  behaviour is defect 5, so it now finds the row by name and asserts no id is shown. It also had no production
  guard; `blockProduction` is added.
- `ux/display_course_app_test.mjs` opened the club switcher from the phone top bar. That placement is defect 3; it
  now opens the menu first.
- `ux/premium_checks.mjs`: overlapping-controls compares the visible part of each control, so a control scrolled out
  of its own scroller is no longer reported as overlapping a pinned footer.

## Left as is

- Duplicate controls (24 groups): the admin "Courses" tab plus the "Courses" back link, per-row "Open map" buttons,
  "Outings" back button plus the tab, the reset button behind its own confirmation. These are a tab and a back
  link, or one button per row. I judged them not defects.
- Tap targets (4 groups): 18px checkboxes in the admin scorecard comparison, and the outing builder stepper (38px
  wide).
- Low contrast: hole numbers drawn on the map canvas are measured against the page rather than the map, so the
  1.08 figure is a measurement artefact. The "Start TV mode" button was reported once at 2.77 mid-transition; its
  resting colours measure white on rgb(65,105,225).

## Seen but not fixed

- Staff rows on a phone put "Make owner..." on its own line under every member. It is a rare action taking a row
  per person.
- Admin scorecard on a phone: the reason and evidence fields are half width.
- Admin card-versus-map table keeps cream highlight rows in the dark appearances.
- Leaderboard-only display at 1920: the table uses the left two thirds and leaves the right empty.
- Landscape phone leaves about 190px of content between the top bar and the tab bar.
- The owner's name is stored cut at 40 characters ("...Wolstenholm"). That is the account name limit, not this area.

## Not examined

- A real iPhone, Safari or WebKit. Safe areas were emulated in Chromium.
- About 40 of the 62 after contact sheets were not viewed by eye (list above shows which were).
- 3840x2160 was run for the display states only, in Coastal only.
- Low power and Match system were run at 390 only.
- Inside Course Management: tournament, league and Ryder Cup detail screens, the registration manager, invite link
  output, the ownership transfer steps, saving settings, real error text from failed saves.
- Mapping workspace drawing: placing, dragging and publishing geometry, undo and redo, satellite imagery (blocked in
  tests, so the plain-grid fallback is what was seen).
- Course Data Admin with thousands of courses, and import and duplicate queues with real content (both were empty).
- Reduced motion, large text, keyboard-only use and screen readers.
- `node a2f_a11y.mjs` reported 140 passed, 5 failed: `svg-img-alt` on the tournament hub in five appearances. I
  changed no tournament hub markup and did not confirm whether it fails on the base commit. That script has no
  production guard; the session proxy refused its three connection attempts.
