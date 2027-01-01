# DESK8: desktop layout, Course Management, outings, spectator status, contrast

Status: committed in worktree (see the commit SHA reported for DESK8); not merged/deployed. No push, no deploy. Production flags are unchanged (STORE_JOURNAL and CUP_HISTORY stay off).

Memo items: §7 #23, #24, #28, #29, plus the §4/§8 Course Management clean-up.

## What changed

### #24 Desktop shell (golfer screens, 1024 px and wider)
- **New shell:** `src/components/desk8/DesktopShell.tsx` and the pure `src/lib/deskNav.ts`.
  - At 1024 px and wider, golfer screens get a persistent 248 px left rail with the brand and the same `GolferNavItems` the drawer uses. `aria-current` marks the current screen. There is no second navigation system, and the hamburger is hidden at this width.
  - Below 1024 px the wrapper is `display: contents`. The mobile layout is byte-for-byte the same DOM, with no remount on resize.
- **Screens without the rail:** the round/hole view (approved layout), Course Management (it has its own shell), and the watch, TV, pace-share, join, GCI and signup screens.
- **History:** at desktop width, the round review opens beside the list in a sticky panel.
  - The selected card is marked, focus moves to the heading, and Close returns the empty prompt.
  - Below 1024 px, the full-screen review is unchanged.
- **Width per screen:**
  - Stats: up to 1180 px, in a two-column section grid with 4 tiles per row.
  - Home: 660 px, with its topbar band hidden; the rail replaces it.
  - Tournament hub: 860 px.
  - Other golfer frames: 780 px.
  - Event frames (tournament, league, Cup) keep their own widths.
- **Rail admin link:** "Course data admin" in the rail opens the Home admin sheet. It uses an event plus a sessionStorage flag, with a one-line hook in Home.tsx.
- **File:** `src/components/intelnav/GolferNav.tsx` gains an optional `current` prop.

### Course Management
- **One exit:**
  - Desktop keeps the sidebar "GS2 Golf" exit only.
  - Mobile keeps one top-bar exit (`.cm-exit`).
  - The redundant Settings "Back to GS2 Golf" section was removed.
  - No new navigation layer.
- **Overview:** the summary stats are buttons that open their detail views: Groups out and Live on GPS open Live Course; Outings opens Outings.
- **One event-row component**, `src/components/desk8/EventRow.tsx`, is used by:
  - Outings rows;
  - Tournament rows (OrgTournaments);
  - League and Cup rows (ClubCompetitions).
- **Event-row layout:** on phones the status chip sits under the name, so names are no longer squeezed.
- **Compete switch:** uses container queries, so it fits at 320 px and at 1.3x text.
- **Pluralization:** "1 golfer", "1 group", "1 tournament", and so on.
- **Outing dashboards consolidated:**
  - Creating an outing from CM Outings now lands on the CM Outings detail (`#/org/outing/ORG/CODE`), not a second dashboard.
  - The old `#/outing` link still lands in the builder.
- **Club Cup:**
  - Non-playing staff are no longer asked to "Join this Cup - Playing too?" on the board of a club Cup.
  - Setup keeps an explicit "I'm playing too" action, which opens the join form.
- **CourseMgmt.tsx changes** are UI-only and labelled `[DESK8]`. No admin API calls were touched, which leaves room for FACSEC8.

### #28 Outings
- **Organizer default:** a golfer who runs a club (owner, admin or manager) now defaults to that club as organizer, not "Just me".
- **No club:** the builder opens as a private outing ("Private outing: you run it yourself and no club can see it."), and the outing stays private.
  - This also replaces stale copy that pointed at a Home "Outing" choice that no longer exists.
- **Disabled "Create outing":** it is now clearly a disabled control (full opacity, tint, dashed border). It carries a one-line reason ("Pick a course to create the outing."), linked with `aria-describedby`.

### #23 One status everywhere
- **Shared status:** `src/lib/spectStatus.ts` defines one spectator status, used by:
  - the TourWatch public board pill and footer;
  - the tournament event page chip;
  - the CM tournament rows;
  - the Cup scoreboard.
- **Tournament states:**

  | State | Label |
  |---|---|
  | Draft | Draft |
  | Published | Scheduled |
  | Registration | Registration open |
  | In progress | Live, or "Round n complete" between rounds |
  | Suspended | Suspended |
  | Last round complete | Play complete |
  | Finalized | Final, or "Final (corrected)" |
  | Cancelled | Cancelled |

  The public board footer sentence always matches the pill. It no longer says "Live, provisional scores" under "Not started".
- **Cup states:** Upcoming, Live, Play complete, Final.
- **Empty cells:** one glyph everywhere, the en dash "–", matching the server payload.

### #29 Contrast
- The earlier fixes for role tags, Live Course helper text, the clubhouse owner badge and `.cm-empty .s` hold.
- The DESK8 gate runs a contrast sweep (worst gradient stop, disabled controls exempt) in all three appearances at 390 and 1280. It covers:
  - CM overview, staff, Live Course, clubhouse, leagues and the outing builder;
  - at 1280, the desktop rail, History and Stats.
- Result: 0 small-text failures below 4.5:1. No new contrast CSS was needed.

### CSS
- One appended block in `src/styles.css`, between `/* DESK8 ... */` and `/* DESK8 end */`.
- `:where()` keeps selector specificity low.

## Tests and evidence

### New tests
- `worker/desk8_status_test.mjs`: unit test, 62/0. It covers the status mapping for every state, the Cup status, the dash normalization, plurals and the desktop-route mapping. It is registered in `run_all_tests.sh`.
- `ux/desk8_app_test.mjs`: running-app gate, **234 passed, 0 failed**. It checks:
  - **Shell at 1280/1440:** the rail is present, the content uses the width (frame ≥ 700, home ≥ 620), gutter ≤ 300, `aria-current` is correct, there is no hamburger and no overflow.
  - **History:** the split view opens, marks the selected card, moves focus and closes.
  - **Mobile widths (390/320/768):** no rail, the column is ≤ 440, and the History review is full screen.
  - **Screens without the rail:** the round view and CM.
  - **CM:** exactly one exit on desktop and on mobile; Overview stat links; plurals; every list uses the event row.
  - **Compete switch:** fits at 390 and 320 and at 1.3x zoom.
  - **Club Cup:** staff see no join card; the "I'm playing too" action is in setup.
  - **Outing builder:** disabled CTA readable with its reason; creating lands on CM detail; the no-club private outing path.
  - **Watch boards:** the pill and footer agree, empty cells use "–", and the event page chip says "Live".
  - **Contrast:** the three-appearance sweep described above.
  - **1.3x text:** no overflow.

### Gates run on the final build, all 0 failed

| Gate | Result |
|---|---|
| Full suite (`bash run_all_tests.sh`) | 6060 passed, 0 failed, 141 suites (final build) |
| desk8_app_test | 234/0 |
| coursecomp_app_test | 174/0 |
| intelnav_app_test | 77/0 |
| commish_app_test | 92/0 |
| cup_hub_test | 101/0 |
| cup_commish_test | 155/0 |
| p4_leagues_test | 179/0 |
| tournament_test | 186/0 |
| tournament_t5_test | 120/0 |
| tournament_t6_test | 169/0 |
| spect_app_test | 67/0 |
| p5_pace_test | 105/0 |
| gs2_drawer_overlay_test | 72/0 |
| gs2_drawer_parity | 150/0 |
| b2_desktop_keyboard_test | 16/0 |
| b7_history_nav_test | 20/0 |
| b2_history_journey_test | 15/0 |
| hist_entry_app_test | 77/0 |
| b9_account_friends_test | 26/0 |
| cupstats_app_test | 151/0 |
| cupstats2_app_test | 59/0 |
| stats_fairway_test | 57/0 |
| p3_course_test | 43/0 |
| p3b_course_geometry_test | 39/0 (run with `P3B_PORT=18977`; default port 8971 was in use by another agent) |
| lgcid_claimmap_app_test | 13/0 |
| premium_audit --gate | 1775/0 |
| a2f_a11y | 111/0, 0 material violations |

The gates from commish_app_test through b9_account_friends_test ran on the WIP build. The later changes did not touch those paths.

### Assertions corrected (they validated the rejected phone-column desktop)
- **`ux/gs2_drawer_parity.mjs`:** "1280: golf top-bar menu button present" now asserts the desktop rail (at least 8 items) and no visible hamburger.
- **`ux/tournament_test.mjs`:** the event page chip now expects "Live", not "In progress", so it matches the public board (#23).
- **`ux/cupstats_app_test.mjs` and `ux/cupstats2_app_test.mjs`:** "Back to history" also accepts the desktop split view's Close button. At 1280 the review opens beside the list.
- **`ux/p3_course_test.mjs`, `ux/p3b_course_geometry_test.mjs` and `ux/lgcid_claimmap_app_test.mjs`:** they open the golfer menu only when the hamburger is visible. At 1280, "Course data admin" is in the rail.

### Screenshots (this folder)
- **Golfer screens:**
  - Home, History, Stats and Cup at 320, 390 and 768 (History and Stats also at 1440);
  - every golfer screen at 1280;
  - Home at 1280 in all three appearances.
- **History split:** 1280 in all three appearances, plus 1440.
- **Course Management:**
  - CM overview and staff at 390 and 1280, in three appearances (overview) and daylight/battery (staff);
  - CM outings at 320/390/1280;
  - tournaments and cups at 1280;
  - the Compete switch at 320 and 390.
- **Outings:** the builder's disabled state, the created detail and the private outing, at 390.
- **Spectator and Cup:** the watch board (live and upcoming) at 390; the tournament event page and the Cup board (staff) and setup at 1280.
- **1.3x text:** `zoom130_*` at 390 and 1280.

### Render timings
From `render_timings.json`: time from navigation to meaningful content, in ms, on a warm build with local miniflare.

| Screen | ms |
|---|---|
| Home 1280 | 141 |
| History 1280 | 50 |
| Stats 1280 | 38 |
| Cup 1280 | 22 |
| Tournaments 1280 | 31 |
| Leagues 1280 | 17 |
| Settings 1280 | 37 |
| Bag 1280 | 21 |
| CM overview 1280 | 203 |
| CM overview 390 | 147 |
| CM overview 320 | 115 |

Earlier runs on a busier machine measured Home at 155–448 ms and CM overview at 120–507 ms. These figures vary with machine load.

## For review

### (a) Redundancies still present
1. The CM "Get started" card says "Create your first outing" even when outings already exist.
2. Top-level golfer screens keep their back arrow beside the desktop rail. It is harmless but redundant at desktop width; ROUND8 and CLEAN8 own those headers.
3. In CM, a bare `#/org` reached from the outing builder stays on Outings instead of going to Overview.
4. `Home.tsx` still has an unused `chooseType` path (there is no Outing choice). This is ROUND8's file, so I left it alone.
5. The Cup join form's handicap placeholder is clipped at 320 px.

### (b) Slow pages (over about 300 ms)
- None in the final run.
- In earlier runs under parallel load, Home at 1280 reached 448 ms and CM overview reached 489–507 ms. CM overview fans out several org API calls; PERF8 may want to look at this.

## Limitations
- The desktop shell is verified in emulated Chromium only. Physical iPhone/PWA acceptance is still outstanding.
- League and tournament "split panels" use the existing event layouts at a wider frame. No new list+detail panes were built for them beyond History. Cup, League and Tournament event frames keep their own widths.
- The status strings changed: "In progress" became "Live", and "Completed" became "Play complete" before finalization. Old SPA clients keep their old words. The server payload is unchanged, so this is a safe forward change.
- Register rows for #23, #24, #28 and #29 should be added by the coordinator. I did not edit `docs/GS2_PROGRESS_REGISTER.md` (hotspot). Suggested state for each: implemented in dev, awaiting owner acceptance.
