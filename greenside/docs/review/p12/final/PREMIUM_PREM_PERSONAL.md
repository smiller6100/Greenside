# Premium experience audit — personal area

Area: History (list, review, edit, delete, restore), Statistics, My Bag, handicap, Account and Settings, Friends,
sign-in / sign-up / device linking, Add a past round.

Base commit `0cf0ea0`. Everything below was measured in the running app (worker in miniflare, built SPA, Chromium,
production blocked in every browser context). Nothing here is a physical-device result: see "Not examined".

## How it was examined

- `ux/prem_personal_states.mjs` seeds one realistic golfer and declares **69 states** of these screens:
  a 40-character account name, 33 rounds (two three-digit scores, 118 and 122/128; league, outing and tournament
  rounds; a finished 8-of-18 round; an unfinished round; 20 older rounds behind "Show more"), a 14-club bag with a long
  club name, tracked shots, an entered index, an incoming friend request with a long name, a friend who shares rounds
  and statistics, an outgoing request, a playing partner and a blocked golfer. States cover populated, empty,
  signed-out, loading (held requests), offline (requests aborted), server error (500), validation errors and every
  popup.
- `ux/premium_audit.mjs --area=personal` drives every state in every cell and audits it **strictly**
  (`STRICT_KINDS` in `ux/premium_checks.mjs`). The page is audited at the top and then re-audited at each scroll
  step to the bottom (popups scroll their own body), so content below the fold is measured too.
- `ux/prem_personal_app_test.mjs` is the gate (registered in `ux/run_app_gates.sh`).
- I looked at the screenshots themselves (contact sheets of every screen at 390 light and dark, then landscape,
  tablet, desktop and 1920) before and after. The defects in the table marked "seen" were found by eye and are not
  things the rules found; where a rule could hold the fix, one was added.

### Matrix (69 states in each cell; final run 828 states, 14,076 checks, 0 failing)

| Viewport | Coastal (light) | Apex (dark) | Low power | Match system | Text 1.3x |
|---|---|---|---|---|---|
| 320 x 568 | audited | - | - | - | - |
| 390 x 844 (insets b 34) | audited + viewed | audited + viewed | audited, 1 screen viewed | audited (resolves to Apex), 1 screen viewed | audited, 2 screens viewed |
| 844 x 390 (insets l/r 47, b 21) | audited + viewed | - | - | - | - |
| 820 x 1180 | audited + viewed | audited | - | - | - |
| 1280 x 800 | audited + viewed | audited + viewed (popups) | - | - | - |
| 1920 x 1080 | audited, Statistics viewed | - | - | - | - |

"-" = not run. "viewed" = I read the screenshots; "audited" alone = rules only.

### Rules that now fail the gate on these screens

P0 rules as before (interactive overlap, horizontal overflow, console / page errors, emoji) plus, for this area:
control under 44 x 44; clipped or overlapping text; text under WCAG AA (4.5:1 small, 3:1 large) and **numbers held
to 4.5:1 at any size** (the outdoor-readability rule); popup with no visible "Close"; popup whose scrim does not
cover the screen; control inside an iPhone safe-area inset; a number hidden by an ellipsis or wider than its input;
a screen with no way out; layout shift above 0.1 while loading; a state the scripted journey did not reach.

New rules written for this audit: `dialog-no-close`, `dialog-scrim`, `safe-area`, `truncated-number` (ellipsis and
input value), `low-contrast-number`, `dead-end`, `layout-shift`, large-text contrast, `duplicate-control` (reported,
not gate-failing), clipping of controls scrolled out of a list box (removed a false overlap).

Before any fix, the same strict run over 65 states x 9 cells gave **392 failing checks** (8,968 passing).

## Defects found and fixed

Screenshots are in `docs/review/p12/final/premium/` as `personal_before__<state>__<cell>.jpg` and
`personal_after__<state>__<cell>.jpg`.

| # | Screen / state | Cell | What was wrong | Fix | Held by | Evidence (state__cell) |
|---|---|---|---|---|---|---|
| 1 | Every confirmation Dialog in the app | 844x390, 820, 1280, 1920, both themes | The scrim was 400 px wide: the dialog sat at the left edge, the rest of the page stayed bright and tappable. `Dialog` puts `m9-dialog` on the backdrop as well as the panel, so `max-width: 400px` capped both. Shared component, so this was app-wide, not only my screens | `.m9-backdrop.m9-dialog { max-width: none }` | new `dialog-scrim` rule (proved: 6 failures on 3 popups with the line removed) | `history_delete_ask__land-coastal`, `history_delete_ask__1280-apex` |
| 2 | History, after deleting a round | 390 | The "moved to Recently deleted" line appeared below the whole list (20 cards down) with no undo beside it | Note moved above the list, names the round, carries an Undo button | state `pp_history_deleted_note`, `pp_history_restored` now restores through Undo | `history_deleted__390-coastal` -> `history_deleted_note__390-coastal` |
| 3 | History list | all | Pencil / trash 40 px, filter chips 34 px, "Show more" 37 px, Restore 33 px, Add-a-past-round 40 px at wide | 44 px minimum on each | tap-target | `history__390-coastal` |
| 4 | History list, finished round with 8 holes | all (seen) | Card read "33 +1" beside "18 holes": a partial round looked like a 33 for 18 | Shows "8 of 18 holes" | visible in state `pp_history` | `history__390-coastal` |
| 5 | History, no rounds | 390 (seen) | A lone "All 0" chip and a footer hint about device rounds on an empty screen | Filters only when there are rounds of more than one kind; hint only when there are rounds | state `pp_history_empty` (viewed) | `history_empty__390-coastal` |
| 6 | History review | 390 (seen) | Three actions shared one row and each label wrapped onto two lines | One full-width 48 px button per row on a phone; side by side on the wide pane | tap-target, clipped-text | `history_review__390-coastal` |
| 7 | History edit sheet | 390 (seen) | "Edit scores, putts and fairways" was plain text that did not look tappable | Shared `.pf-link` row with icon and chevron | viewed | `history_edit__390-apex` |
| 8 | Handicap | both themes (seen) | Remove / Cancel / Keep were the browser's unstyled grey buttons; the estimated index was 14 px text in a greyed field | Secondary button style for `.pf-codebtn`; the estimate is a 40 px figure | viewed; tap-target | `account_handicap__390-coastal`, `handicap_edit__390-apex` |
| 9 | Handicap, invalid index | Apex | Error text hard-coded `#b00020`: 2.47:1 on the dark panel | Uses the theme's error token | low-contrast | `handicap_edit__390-apex` |
| 10 | Sign in, wrong link code | both | "That code didn't work" appeared above the Sign in button, two fields away from the code | Shown under the code field | state `pp_link_code` (viewed) | `link_code__390-apex` |
| 11 | Account and Settings sub-screens, Friends | all (seen) | Captions were centred under left-aligned fields | Left-aligned inside these panels | viewed | `account_personal__390-coastal`, `friends__390-coastal` |
| 12 | Privacy & data | all | The only route to friend privacy was the word "Friends" inside a sentence: 43 x 17 px | A full row "Friend code and what friends see" | tap-target | `account_privacy__390-coastal` |
| 13 | Privacy & data, device rounds | 390 (seen) | 30 rounds in a 220 px box | Box grows to 46% of the screen | viewed | `account_privacy__390-coastal` |
| 14 | Account, bottom of screen | 390 | Version line and last controls sat under the home indicator | Frame honours the bottom inset | safe-area | `account__390-lowpower` |
| 15 | Friends, request | 390 | Name and handle cut to about nine letters ("Bartholo...", "@bartholomew_wolfe_19" ellipsised) beside three buttons | Request row stacks: who, then Accept / Decline / Block full width; names wrap everywhere | truncated-number, clipped-text | `friends__390-coastal`, `friends__390-apex` |
| 16 | Friends, offline or server error | all | Showed "No friends yet" when the list had simply not loaded | "You're offline, so your friends could not be loaded" + Try again; privacy switches are hidden until the real values are known | states `pp_friends_offline`, `pp_friends_err500` must reach `fr-load-failed` | `friends_offline__390-coastal` |
| 17 | Friends, loading | all | Layout shift 0.154: sections appeared one by one | One "Loading" section, then the whole screen | layout-shift | - |
| 18 | Friends, privacy | all (seen) | Native tick boxes for on / off settings | Switch styling on the same native checkbox (`role="switch"`) | viewed | `friends__390-coastal` |
| 19 | Friend's rounds | 390 (seen) | Course, score and date in three columns that wrapped | Course with date under it, score at the right | viewed; `wsg_friends_app_test` updated (see below) | `friends_view__390-coastal` |
| 20 | Friends, playing partner | all | Remove X was 27 x 30 | 44 x 44 | tap-target | `friends__390-coastal` |
| 21 | My Bag | all (seen) | A permanent paragraph of instructions above a full bag, and "or add clubs one at a time below" | Intro only while the bag is empty | viewed | `bag__390-coastal` |
| 22 | My Bag, empty | 390 | Two 33 px buttons | "Add a standard set" is a full-width primary button; "Add a club" under it | tap-target | `bag_empty__390-coastal` |
| 23 | My Bag, edit sheet | 390 | Title cut: "Edit Gap wedge (the ol..." | Title wraps | clipped-text | `bag_edit__390-apex` |
| 24 | My Bag, edit sheet | 390 x1.3, 320 | Sheet grew taller than the screen at larger text: Remove could not be reached (the scripted tap timed out). Loft / carry / total values cut to "5(", "1(" | Sheet is as tall as the space inside the scrim and scrolls; number fields give the unit less room | safe-area, flow-step-failed, new input `truncated-number` rule (reproduced before the fix) | `bag_edit__390-coastal-x1.3` |
| 25 | My Bag, edit sheet | 390, landscape | Last buttons inside the home-indicator inset | Scrim padding honours all four insets | safe-area | `bag_edit__land-coastal` |
| 26 | My Bag units, Account segmented controls | all | 34 px and 40 px | 44 px | tap-target | `bag__390-coastal` |
| 27 | Statistics tiles | 390 (seen) | "PUTTS - 18 HOLES" wrapped, so the three captions did not line up | Labels share a height | viewed | `stats__390-coastal` |
| 28 | Statistics tiles | 1280, 1920 (seen) | Three tiles in a four-column grid left an empty column | Three columns | viewed | `stats__1280-coastal` |
| 29 | Statistics, club distances | all (seen) | Bars were violet, the only off-palette colour in the app | Brand colour | viewed | `stats__1280-coastal` |
| 30 | Statistics, empty | 390 (seen) | "Sign-in keeps them on every device" shown to a signed-in golfer | "They follow your account to every device" | viewed | - |
| 31 | Add a past round | 390 | Hole-count buttons 40 px; "Start over" 15 px tall | 44 px | tap-target | `import_manual__390-coastal` |
| 32 | Popups in landscape | 844x390 | Popup edges inside the left / right insets (the scrim used raw `env()`, which also made it untestable) | Scrim reads the app's `--sa-*` properties | safe-area | `history_delete_ask__land-coastal` |

Display-name fields now stop at 40 characters, which is what the server stores (a 41-character name was silently cut).

## Existing assertions changed

- `ux/wsg_friends_app_test.mjs`, step 2: pinned the friend-round row as "course, score, date". That order was
  defect 19, so it now pins "course, date, score". No other existing assertion was changed.
- `ux/mybag_dnd_edit_test.mjs`: its browser context did not call `blockProduction`; the app's socket fallback tried
  the production host three times while I ran it (the session's network refused all three). The guard is now in.
- `worker/premium_audit_checks_test.mjs`: 6 added assertions for the strict set (59 pass).

## Known exceptions

None. `KNOWN_STRICT` in `ux/premium_audit.mjs` is empty.

- K1 (closed). The scorecard player-name button is 44 px tall everywhere the shared scorecard is drawn.
- K2 (closed, P12 acceptance). "Add a past round" and editing a past round no longer squeeze nine score boxes across
  a phone. The shared scorecard lays an editable nine out in bands sized to the card: nine across where each column
  can be 46 px (desktop, wide tablet), otherwise holes 1-5 and then 6-9 with the nine total. Every score box, hole
  button and name button is at least 44 x 44 at 320, 390 (also with 1.3x text), 430, landscape, 768 and 1280; no hole
  or total is clipped or scrolled. A tap puts the cursor in the box (numeric keypad, auto-advance): 18 scores are 18
  keystrokes. Each hole number is a 44 px button into that hole's strokes / putts / fairway editor. Held by
  `ux/hist_entry_app_test.mjs` section 6 (now a registered gate) and this audit with no exception.
  Before / after: `docs/review/p12/accept/`.

Still open, in other gates (not this area): `ux/prem_golfer_app_test.mjs` `GRID_CELL` lets a live-scorecard cell
(`button.scard-tap`) and a tee-card number box be narrower than 44 px provided it is 44 px tall. On a portrait phone a
live cell is about 28 px wide. That is a real undersized target, not something outside the app's control; it was
left because the only fixes are a taller card (bands, as above, doubles a foursome's card) or a different way to pick
a hole, which is an owner design decision.

Reported and not gate-failing: History pencil / trash sit inside the card's tap area (nested action, P2); "Sign in"
appears as both the tab and the submit button (duplicate-control).

## Not examined, and not done

- **No real iPhone, no Safari / WebKit.** Chromium only. Safe areas were tested by injecting inset values through
  the app's `--sa-*` properties, not on a notched device. Keyboard overlap of the sheets was not tested.
- **Tablet and phone-landscape layout.** These screens are a 440 px phone column centred at 820 x 1180 and
  844 x 390. That is true of Home and the rest of the app; widening only my screens would make them inconsistent,
  so it is left as an owner decision.
- **Password recovery does not exist.** A golfer who forgets the password can only link from a device that is still
  signed in. Nothing was built.
- Course and tee correction on a past round with a real catalogue course (the edit sheet's "cannot be changed here"
  branch was seen; the picker branch was not). Scorecard photo import (camera / OCR). The course picker opened from
  Add a past round.
- 430 and 768 widths; Apex / Low power at landscape, 1920 and 320; text scale other than 1.3x; "Match system" on a
  light device; reduced motion; screen reader announcement order; print.
- Statistics charts were checked by rule and by eye at 390, 1280 and 1920 for one data set; I did not verify the
  numbers themselves (covered by `stats9_app_test` and `stats_fairway_test`, both passing).
- "Sign out of this device" appears on both Account and Security & devices, and yards / metres can be set in both
  Golf preferences and My Bag. Several existing gates pin both; left for an owner decision.
- Thirteen older gates that I ran for this area still open browser contexts without `blockProduction`
  (`stats9`, `stats_fairway`, `cupstats`, `b5_mybag`, `hist_entry`, `b9_account_friends`, `b2_history_journey`,
  `b7_history_nav`, `desk8`, `design9_appearance`, `b3_account_sync`, `p10a_account_gate`, `clean8`). Only the
  My Bag drag / edit gate was fixed; no production attempt was reported while the others ran.
- Whole `run_all_tests.sh` and whole `ux/run_app_gates.sh` were not run (by instruction).

## Verification run

- `ux/prem_personal_app_test.mjs`, 12 cells: 828 states, 14,076 passed, 0 failed. Default 6 cells: 7,038 passed, 0 failed.
- `ux/premium_audit.mjs --gate` (all areas, default cells, final harness): 9,168 passed, 0 failed.
- Existing gates, each green: `p12_history_app_test` 43, `wsg_friends_app_test` 46, `stats9_app_test` 64,
  `stats_fairway_test` 57, `round8_round_home_test` 167, `gap4_account_app_test` 54, `p12e_integrity_app_test` 93,
  `cupstats_app_test` 149, `mybag_dnd_edit_test` 107, `b5_mybag_test` 10, `hist_entry_app_test` 77,
  `b9_account_friends_test` 26, `b2_history_journey_test` 15, `b7_history_nav_test` 20, `modal9_app_test` 102,
  `desk8_app_test` 234, `design9_appearance_test` 87, `b3_account_sync_test` 9, `p10a_account_gate_test` 29,
  `clean8_app_test` 378. The first twelve and the last six were run before the final two style fixes (bag sheet
  height, number-field padding); `mybag_dnd`, `b5_mybag`, `modal9`, `p12_history`, `wsg_friends` and `gap4_account`
  were rerun after them.
- `worker/premium_audit_checks_test.mjs` 59 passed. Typecheck unchanged at 113 errors.
