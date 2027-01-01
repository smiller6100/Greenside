# Premium experience audit — competition surfaces (PREM-COMPETE)

Area: Leagues, Ryder Cups, Tournaments and Outings, registration and QR pages, spectator pages, public boards.
Base commit `0cf0ea0`. Everything here was observed in the running app (built `dist/` + the real worker in
miniflare, Chromium), not read from source. No physical device was used and none is claimed.

The standing gate is `ux/prem_compete_app_test.mjs` (registered in `ux/run_app_gates.sh`). It seeds one realistic
club and drives 63 screen states at 8 viewport/appearance combinations (plus the two public boards at 1920x1080),
508 cells, and makes one exact-zero assertion per cell per rule.

| | Before the fixes (baseline build) | After |
|---|---|---|
| Gate result | 6212 passed, **397 failed** | **6609 passed, 0 failed** |
| By rule | tap-target 261, dead-end 50, truncated-number 48, safe-area 15, flow 12, overlap 7, low-contrast 4 | none |

Of the 397 baseline failures, 19 were faults of the audit itself and were fixed in the audit, not the app:
12 "flow" (the gate looked for a Schedule tab that a wide screen folds into Season) and 7 "overlap" (list rows
scrolled under a sheet's fixed footer were measured unclipped). 16 of the 50 dead-end failures were the live
spectator board, which is read-only by design and is now the one stated exemption (its revoked form is not exempt).
The rest were defects in the app.

## Seed (realistic data)

Course "Kestrel Ridge Golf & Country Club"; 24 golfers with long and hyphenated names (for example "Wolfgang
Schwarzenegger-Braun", "Christopher Vandenberghe-Okonkwo"); a commissioner, a member and a brand-new account.
League with 24 members, 7 weeks, 3 played with 12 confirmed cards each including three-digit gross scores, plus a
second league with no season. A live Cup (16 golfers, four-ball and singles, 9 matches) and a finalized Cup. A
started 40-golfer tournament with groups drawn and 10 cards in, an open tournament with 3 entered, an empty
tournament. An outing with a registration link, a public signup page, a spectator share link and a clubhouse
display key, plus invalid/revoked forms of each link.

## Matrix examined

Combinations: 390x844 Coastal, 390x844 Apex, 390x844 Low power, 844x390 Coastal (landscape), 820x1180 Coastal,
820x1180 Apex, 1280x800 Coastal, 1280x800 Apex; public boards also 1920x1080 Coastal and Apex. Phone and landscape
cells run with real iPhone safe-area insets (CDP `Emulation.setSafeAreaInsetsOverride`: bottom 34, or left/right 47
and bottom 21 in landscape), so `env(safe-area-inset-*)` resolves as on a notched phone.

States (every one at every combination above):

- Leagues (19): list signed out, list for a new account, list, overview as commissioner, overview as member,
  standings, schedule, roster, week played (commissioner tools), week today (member start), week future, edit
  season sheet, add event sheet, file a round sheet, invite sheet, edit member sheet, league with no season, new
  season sheet, bad join code.
- Ryder Cups (17): home signed out, home, create signed out, create, create rules open, hub as commissioner, hub as
  player, teams, you, setup checklist, invite and share sheet, chat, match scoring (no map), final, invite link
  signed out, invite link signed in, cup not found.
- Tournaments (15): list signed out, list for a new account, list, new tournament, new tournament options
  (shotgun, check-in, skins), golfer live, leaderboard, tee times and groups, manage live, manage open (field and
  pairings), add golfer sheet, enter, empty field, signed-out entry, not found.
- Spectator and boards (4): share-link leaderboard, revoked share link, clubhouse display, revoked display link.
- Registration and outings (8): join outing, join signed in, public signup, group signup, invalid signup link, bad
  round code, inactive check-in link, new outing (course management).

Rules asserted at zero in every cell: the journey reached the state (flow), no console or page errors, no
horizontal overflow, no overlapping controls, no overlapping text, no clipped text, no ellipsis hiding a number,
no touch target under 44px, no small text under 4.5:1, no emoji, every popup has a visible 44px control named
exactly "Close", no dead end (a screen with nothing to tap), nothing pinned under a safe-area inset; and the run
as a whole never attempted to reach production.

Looked at by eye (contact sheets of the final run, all in `premium/pc_sheet_<combo>_NN.jpg`): all nine 390 Coastal
sheets; landscape sheets 01, 03, 05; 1280 Coastal 00 and 09; 820 Coastal 01; 390 Apex 01; 390 Low power 05;
1920 Apex. The other sheets were produced and gated by the rules but not individually studied (listed under
"Not examined").

## Defects found and fixed

Screenshots are `premium/pc_<state>__<combo>__before.jpg` and `…__after.jpg`.

1. **Cup score pad without a map was broken** (cup match, every viewport and appearance). An unscored cell carried
   the class `empty` and inherited the app-wide empty-state layout, rendering a 62x122 blank column with an
   8px "tap" label; the hole arrows were unstyled 24x27 browser buttons; the steppers were 44x42. Now a 60x52
   score cell, legible cue, 48px arrows. `pc_cup_match__390-coastal`.
2. **Touch targets under 44px across the shared controls** (261 cells). League tabs 40px, Cup hub tabs 40px,
   tournament tabs and Groups/One field/By handicap 42px, compact tournament buttons 38px, Withdraw/View card
   36px, league week tools 40px (More 40 wide), event editor segments 40px, team colour swatches 20x20, "Correct
   a result" 19px, "Reset link" 32px, signup Just me/A group 37px, "+ Add another golfer" 41px, tournament
   option checkboxes 20px, pairings select 38px, foursomes stepper 38 wide, celebration dismiss 43px. Fixed once
   in the shared rules (`.seg-btn`, `.tn-btn.sm`, `.tn-link`, `.lgx-btn.sm`, `.lgx-seg`, `.stepper`, …). The
   everyday hole view keeps its own compact strip over the map (explicitly exempted; owned by the hole
   experience). `pc_cup_create__390-coastal`, `pc_tn_manage_open__390-coastal`, `pc_tn_new_options__390-coastal`,
   `pc_lg_week_played__390-coastal`, `pc_reg_signup_team__390-coastal`, `pc_org_outing__390-coastal`.
3. **Team colour swatches were not controls** (cup create). 20px clickable `div`s with no name or state; now
   buttons with `aria-pressed` and a colour name, 44px targets around a 26px swatch.
4. **Dead ends on public links** (34 cells). A revoked spectator link, a revoked display link, an invalid signup
   link (both forms) and an inactive check-in link showed a sentence and nothing to tap. Each now offers one way
   on ("Open GS2", shared `HomeLink`). `pc_watch_bad__390-coastal`, `pc_clubtv_bad__1280-apex`,
   `pc_reg_signup_bad__390-coastal`, `pc_reg_checkin__390-coastal`.
5. **Ellipsis hiding numbers** (48 cells). My Cups row hid the score ("Montg… 2 – 0 Rodri…" could lose the score
   at narrow widths); Cup setup statuses ("16 players · all on teams", "2 sessions · 9 matches") were cut;
   league coming-up rows cut "18 holes"; tee sheet rows cut "12:11 PM · Hole 1". These now wrap.
   `pc_cup_home__390-coastal`, `pc_cup_setup__390-coastal`, `pc_lg_overview_member__390-coastal`,
   `pc_tn_teetimes__390-coastal`.
6. **Long names cut without warning.** Cup scoreboard team names ("MONTGOME…") now wrap to two lines; Cup team
   lists clipped long names against the handicap with no ellipsis at 390 — the two teams now stack on a phone and
   names wrap; a tied standings position ("T17") collided with the name; a Cup's own name in its header was cut
   to one line. `pc_cup_teams__390-coastal`, `pc_cup_hub_commish__390-coastal`, `pc_lg_standings__390-apex`.
7. **Safe areas** (15 cells). In landscape the Cup's Back button sat under the notch; Course management's tab bar
   sat under the home indicator and its side rail ran under the notch/indicator; shared sheets could extend under
   the bottom inset. Fixed at the shared wrapper (`.gs`; the hole view keeps its full-bleed map), `.cm-botnav`, `.cm-side`, `.gs-sheet`.
   `pc_cup_hub_commish__land-coastal`, `pc_org_outing__390-coastal`, `pc_org_outing__land-coastal`,
   `pc_lg_file_round__land-coastal`.
8. **Contrast.** The empty Cup chat line was 2.77:1 in Coastal; now the shared muted ink. `pc_cup_chat__390-coastal`.
9. **Copy that misled.** A member who had not played saw "No weeks played yet this season" although three weeks
   had been played by others; now "You haven't played a week yet this season". The event editor's cryptic
   "Thu only." is now "Played on Thu, Dec 24 only." `pc_lg_overview_member__390-coastal`, `pc_lg_add_week__390-coastal`.
10. **Unclear primary action** (tournament manage, open field). Start, Close registration, Edit and Draw groups
    were four equal ghost buttons; Draw groups is the primary when a field exists without groups.
    `pc_tn_manage_open__390-coastal`.
11. **Inconsistent sheet actions.** Tournament sheets stacked "Back" above a full-width primary; they now share a
    row like every other sheet. `pc_tn_add_golfer__390-coastal`.
12. **Unlabelled steppers.** The outing foursomes −/+ had no accessible names; now "Fewer foursomes" / "More
    foursomes". Tournament tab icons no longer squeeze when three tabs share a phone's width. `pc_tn_list__390-coastal`.

## Audit rules added (catch a return)

`ux/premium_checks.mjs` (shared by the whole-app audit `ux/premium_audit.mjs`, which now reports them as P1):
`popup-no-close` (a dialog without a visible 44px control named exactly "Close"), `dead-end`, `safe-area`,
`truncated-number`; overlap detection now measures the visible, clipped rectangle. `ux/premium_audit.mjs` now
calls `blockProduction(ctx)` on its contexts (it did not). `ux/wsf_harness.mjs` forwards application close codes
(3000–4999) so "Round not found" (4404) reaches the browser as it does in production. No existing assertion was
loosened.

## Checks run on the final build

- `ux/prem_compete_app_test.mjs`: 6609 passed, 0 failed (508 cells).
- `ux/premium_audit.mjs --gate` (whole app, 426 states): 2130 passed, 0 failed; P0 0, P1 5, P2 61. The five P1
  groups come from the new shared rules: the spectator board and the bad-round-code page as dead ends (the first
  is the read-only exemption above; the second is that script's own socket proxy dropping the "not found" close
  code — with the corrected harness the page shows "Round not found" and "Back to start"), and three outside this
  area: the navigation drawer has no control named "Close" (`menu_in`, `menu_out`), and a 5-combination small
  text button on `profile_privacy`. Not fixed here.
- `worker/premium_audit_checks_test.mjs`: 55 passed, 0 failed. Typecheck: 113 errors, unchanged.
- Existing running-app gates, all green: cup_hub 101, cup9_app 113, wsf_cup_final 56, wsf_league_season 61,
  wsf_shotgun 56, lgdash9 51, lgsched9 60, p4_leagues 188, tournament_t5 120, tournament_t6 169, spect 67,
  display_course 130, display_gap3 243, cupstats 149, cupstats2 60, modal9 102, owner5_hole audit section 18.
- `ux/hole_parity_test.mjs`: 2093 passed, 7 failed — the same seven "attribution credits Esri imagery" failures
  as an untouched copy of the base commit run side by side (imagery does not load in this sandbox). A first
  version of the safe-area and tab-height fixes added four more failures here (map pushed down 14px in a Cup
  match, map no longer full-bleed in landscape); both were corrected and the count returned to the baseline's.
- `ux/owner5_hole_app_test.mjs` (whole): stops with the same 12 failures and the same crash ("map camera
  readable" from hole 10, then a missing map canvas) on this build and on the untouched base copy. Not caused by
  this change; not fixed. `ux/cup_commish_test.mjs` (registered in no runner) fails at its first server-state
  assertion ("course & tees set") before any screen is opened; not investigated further.

## Seen and not fixed

- Cup hub: the "Match won" / "… win the Cup" celebration toast covers the header title for a few seconds and, on
  a finalized Cup, repeats the banner directly beneath it. Dismissible; left as is.
- A Cup's name still ends in an ellipsis in the phone header when it runs past two lines beside three header
  buttons ("Kestrel Ridge Members'…"). The full name is on the My Cups row.
- Landscape and tablet frame widths differ between screens (a 372px column for lists, 640px for a Cup or
  tournament). Consistent within each product, not across them.
- Weekly leaderboard at 390: a 30-character hyphenated name takes three lines beside Net/Gross/Pts.
- Low power, public group signup: the Register button is ivory where every other primary is blue.
- Tournament and spectator "Live" pill read "Reconnecting" in several captures. In this harness the spectator
  socket drops and reconnects; I did not establish whether that is the harness or the app. `ux/spect_app_test.mjs`
  covers the live socket and its result is listed in the commit report.
- Tournament not found: one sentence and a Back arrow; no explanation of what to do next.

## Not examined

- Offline and loading states of these screens (only the Cup "map could not load" state was driven); layout shift
  was not measured; the duplicate-controls and "unnecessary instruction text" checks were by eye only, on the
  sheets listed above.
- By eye: the remaining contact sheets (landscape 00, 02, 04, 06, 07; 820 Coastal other than 01; all 820 Apex;
  1280 Coastal 01–08, 10; all 1280 Apex; 390 Apex other than 01; 390 Low power other than 05; 1920 Coastal).
  They passed the rules; nobody looked at each one.
- Widths 320 and 430, 130% text size, the "Match system" appearance, WebKit/Safari, any physical phone.
- QR scanning itself; the PNG/SVG downloads; share-sheet hand-off.
- Tournaments: finalized/official results, playoff, bracket and team boards, flights, two-wave and two-tee
  sheets, withdraw/disqualify sheets, edit details, suspend play, the scorecard a golfer opens from a tournament.
- Cups: foursomes and scramble sessions, draft, seat and device manager, concede, correct-a-result flow,
  captain view, Nassau scoring screens, the map hole view in a Cup match (the map service is blocked in tests).
- Leagues: substitutes, finalize week, make-up and window weeks in progress, flights, points editor, season
  regenerate, history.
- Outings and registration: registration manager, outing detail, scoring assignment, pairings and shotgun
  boards inside course management, the checked-in happy path of the group check-in link, payment-free claim flow
  past the first screen.
- Clubhouse display with a mapped course, its options sheet, and the tournament board mode on the display.
