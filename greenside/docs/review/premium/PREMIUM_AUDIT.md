# GS2 premium audit: whole app, both sides (PREMIUM, Package 7)

Owner directive: *"With the QA/QI I also want it to entail all visual and flow aspects if it doesn't already. This needs the feeling of a premium app. Not just something that works. If there are unneeded redundancies let's note them and put them for review. If a page is slow to render put it for review. Front to back EVERYTHING."*

This register covers every route and journey state of the running app. That means golfer and course staff, signed out, signed in, and a brand-new account. Each state was rendered against a real backend: the miniflare worker, the built `dist/`, and TEST_MODE seeding. The seed has:
- 6 history rounds, one live round and one finished round
- a friend and a club the golfer owns
- an outing with registration and a clubhouse TV link
- a Ryder Cup with live matches and a league with a season
- a test-environment tournament with a spectator link

**How it was produced**
- `ux/premium_audit.mjs` visits **710 states**: 71 routes/journey steps × 10 viewport/appearance combinations.
  - The combinations are 390×844 in Signature, Daylight and Battery; 390 at 1.3× text; 320; 430; 844×390 landscape; 768; 1280 in Signature and Daylight.
- Every state is checked automatically. Every contact sheet was then reviewed by eye.
- Contact sheets: `sheets/<route>.jpg`, one per route showing all ten combinations.
- Raw results: `audit_results.json`.

Severity scale:
- **P0**: broken or ugly. Something is invisible, cut off, overlapping, unusable, or a dead end.
- **P1**: clearly not premium.
- **P2**: polish.

**Owner** is the workstream that owns the surface this round. Items marked **FIXED (PREMIUM)** were fixed in this package. Ids `PA-nn` match the comments in the `/* PREMIUM */` CSS block and the code.

---

## 1. Severity-ranked register

### P0: broken or ugly

| # | Finding | Where (sheet) | Owner | Status |
|---|---|---|---|---|
| 1 | **The golfer's own row in History round detail is invisible.** A hard-coded `#eef6ee` row background sat under ivory Signature text, so name and score measured 1.02:1. | `history_detail` | PREMIUM | **FIXED** PA-01 |
| 2 | **Import "Add a past round": the two option titles were unreadable** ("Scan a scorecard", "Enter it by hand"). They used legacy dark ink `#20321f` on the forest card (1.38:1). | `import_in`, `import_out` | PREMIUM | **FIXED** PA-02 |
| 3 | **Account > Privacy & data: the device-round names were invisible** (`#1d2b22` on forest, 1.03:1). The golfer cannot see which rounds they are adding to their account. | `profile_privacy` | PREMIUM | **FIXED** PA-03 |
| 4 | **Join an outing: "Find" was pushed off-screen.** The page scrolled sideways at 320, 390 and 1.3× text, because the input kept its intrinsic width. | `outing_join` (automated h-overflow) | unowned (Outings join) | **FIXED** PA-07 |
| 5 | **Unknown Ryder Cup code spins forever.** `#/cup/ZZZZZZ` shows "Loading the Cup…" indefinitely. There is no not-found state and no way back. | `err_cup` | OWNER5-HOLE | **FIXED** OWNER5-HOLE (not-found / unreachable card with "Back to Home" and "Try again") |
| 6 | **Tournament event tabs overflow the page at 320 and 1.3× text.** The "Leaderboard / Tee times / Manage" strip pushes "Manage" off-screen and the page scrolls sideways (automated h-overflow). | `tour_event` | TOUR7 | fixed (TOUR7b; removed from KNOWN_P0) |
| 7 | **Round leaderboard: the leader card's sub-line is unreadable.** "Hcp 18 · Thru 6" is ivory at 60% on the lime leader card (1.17:1). The "You" pill measures 1.8:1. | `round_board`, `round_resume`, `offline_round` | OWNER5-HOLE | **FIXED** OWNER5-HOLE (full `--lead-text`, >= 4.5:1 in all three appearances) |
| 8 | **The Home setup background illustration (flag) draws over the Handicaps "Off" segment.** | `home_in`, `landing` | INTEL-NAV | **FIXED** INTEL-NAV (801cc12) |
| 9 | **Course Management at landscape 844×390: the "Staff" tab and "Back to GS2 Golf" overlap.** Two buttons share 208×24 px (automated interactive overlap). | `org_staff` land | COURSE-COMP | **FIXED** INTEL-NAV (801cc12, landscape CM nav) |

### P1: clearly not premium

| # | Finding | Where | Owner | Status |
|---|---|---|---|---|
| 10 | **Reopening a live round lands on the Leaderboard tab and then Hole 1.** It should land on the next hole to play: GS2 knows holes 1-6 are scored. The everyday reference experience starts one or two taps away from scoring. | `round_resume` → `round_hole` | OWNER5-HOLE | **FIXED** OWNER5B (reopening lands on the Scorecard tab at the golfer's next unscored hole in play order; a complete card, spectators and fresh rounds keep the Leaderboard (P7 aee419a: results and Submit to league live there)) |
| 11 | **Naming confusion in the round.** The bottom tab "Scorecard" opens the *hole view*, and inside it a "Hole \| Full Card" segment opens the actual scorecard. Two controls, three names, one destination. | `round_hole`, `round_scorecard` | OWNER5-HOLE | **FIXED** ROUND8 (owner decision #11: the bottom tab reads "Play" in every Round.tsx format; inside it "Hole \| Scorecard"; the editor still opens from a Scorecard cell; dock unchanged. See docs/review/round8/NOTES.md) |
| 12 | **The History list was out of date order.** Rows show the PLAY date but were sorted by sync revision, so "Dec 16" appeared above "Dec 17". | `history_in` | PREMIUM | **FIXED** PA-13 (unfinished rounds first, then newest play date) |
| 13 | **The History detail title was the round's internal name** ("Finished Round") while its list row said "Pinecrest Golf Club". The course was then repeated in the sub-line. | `history_detail` | PREMIUM | **FIXED** PA-14 |
| 14 | **History detail showed "77 (−6)" beside a card that says ±Par +5.** The board shows a gross total with a NET to-par, without a label. | `history_detail` | PREMIUM | **FIXED** PA-18 (labelled "net −6") |
| 15 | **Sign-in: the "or link a device" divider had no CSS at all.** It rendered as stray 26 px body text jammed under the Sign in button. | `signin` | PREMIUM | **FIXED** PA-05 |
| 16 | **Daylight: every uppercase field label was gold `#d9a81f` on ivory (1.96:1).** This covers Home setup, Account, Friends, Outing dashboard and Handicap. | all Daylight sheets | global | **FIXED** PA-06 |
| 17 | **Account landing alert ("4 device rounds to add…") was brown on forest (1.81:1).** Its "4" badge was 3.7:1. | `profile_in` | PREMIUM | **FIXED** PA-04 |
| 18 | **My Bag opened from the menu had no app frame.** The page was black `#121212` instead of forest, with different gutters (back chevron 16 px further in) from every other screen. | `bag_in`, `bag_out` | unowned | **FIXED** PA-10 |
| 19 | **Back chevrons in every screen header were 20×20 tap targets.** That is the most-used control in the app. | all `.dash-head` screens | global | **FIXED** PA-15 (44×44 hit box, icon unmoved) |
| 20 | **The brand G-mark ring was drawn in `#0e3b28` on the deep-forest canvas.** It was invisible in the round top bar, the "Round not found" screen and the boot splash. The boot splash was also always dark, flashing before a Daylight app. | `round_*`, `err_round`, boot | global / landing | **FIXED** PA-12 + `index.html` |
| 21 | **Spectator-link error card rendered square** (`--tn-r` only exists inside Tournament) and had no next action. | `err_watch` | PREMIUM | **FIXED** PA-09 (radius) |
| 22 | **PaceShare closed state was one grey sentence on an empty page.** | `pace_share` | PREMIUM | **FIXED** PA-11 (icon, title, explanation, "Back to GS2") |
| 23 | **The public TourWatch board says "Live, provisional scores" while the badge says "Not started".** Pre-start dashes also mix a thick em-dash (to par) and an en-dash (thru). | `tour_watch` | SPECT (PublicBoard) | **FIXED** DESK8 (dev: one shared status - Scheduled / Registration open / Live / Round n complete / Suspended / Play complete / Final - on TourWatch, event page, CM rows and Cup board; empty cells use one en dash) |
| 24 | **Desktop 1280 renders every golfer screen as a 440 px phone column** on a green gradient: no desktop layout, no use of width. Course Management is the only screen with a real desktop shell. | all `1280` sheets | INTEL-NAV (shell) | **FIXED** DESK8 (dev: >=1024 px persistent rail shell, History list+detail split, wider Stats/hub frames; round view and CM unchanged) |
| 25 | **The drawer section headers ("MY GOLF", 10.5 px) and the version line are 3.73:1.** Locked items in the signed-out drawer are 3.38:1. The drawer close "×" is an 18×18 target. | `menu_in`, `menu_out` | INTEL-NAV | **FIXED** INTEL-NAV (801cc12: 44 px close, 4.5:1 labels and locked rows) |
| 26 | **Cup header actions (settings / chat / invite) are three bare 22 px icons with no spacing.** They are under target size and crowd the title. | `cup_live` | OWNER5-HOLE | **FIXED** OWNER5-HOLE (44x44 header actions) |
| 27 | **Signed-in Home does not offer "Resume" for the round in progress.** History knows about it; Home only uses `gs:lastRound`. | `home_in` | INTEL-NAV | **FIXED** ROUND8 (Resume round from local AND synced history; chooser when several; resumes the existing code on the next / start hole; an unfiled complete league card offers Submit to league; finished rounds never offered) |
| 28 | **Outing dashboard defaults "Organizer: Just me (one-off outing)" for a golfer who owns a club.** GS2 already knows the club. The disabled "Create outing" is a muddy olive block that reads as a broken button. | `outing_dash` | COURSE-COMP | **FIXED** DESK8 (dev: organizer defaults to the club you run; private outing stays private for golfers without a club; disabled CTA readable with a one-line reason) |
| 29 | **Clubhouse "owner" badge: white on gold (1.8:1).** Course Management role tag "Owner" in Daylight: 2.5:1. Live Course helper text `p.s`: 3.3:1. | `clubhouse_in`, `org_staff` | SPECT / COURSE-COMP | **VERIFIED** DESK8 (dev: earlier fixes hold; DESK8 contrast sweep 3 appearances x 390/1280, 0 small-text failures below 4.5:1) |
| 30 | **Text actions ("Sign out of this device", "Link with a code instead", "Not now") were 19-20 px tall.** | `profile_*`, `signin` | PREMIUM | **FIXED** PA-17 (44 px) |
| 31 | **Stats: "n=4 rounds" is statistician notation in a consumer screen.** The handicap "GS2 estimate 4.0" sits on a pale mint card that matches no other card style. | `stats_in` | STATS-CI | **FIXED** STATS-CI (4903838: plain-language sample counts, standard handicap card) |
| 32 | **PWA: there is no web app manifest.** No `<link rel=manifest>`, no apple-touch-icon, no `apple-mobile-web-app-capable`, and no in-app "update available" prompt. A new service worker activates silently on the next navigation. The app cannot be installed as a proper app on Android and gets a screenshot-style icon on iOS. | `index.html`, `main.tsx` | owner decision (GS2_DESIGN_SYSTEM §7) | **fixed (PERF8, Package 8)**: branded manifest (GS2, standalone, #062e24), 192/512 any + maskable icons, 180 px apple-touch icon, Apple meta tags; the service worker waits for the golfer, and a calm "Update available" prompt never appears during scoring, offline, with in-flight writes or queued round/Cup ops. Gate `ux/perf8_pwa_test.mjs`. iPhone standalone install/update is emulated only: physical acceptance outstanding |

### P2: polish (selected; the full automated list is in `audit_results.json`)

| # | Finding | Where | Owner |
|---|---|---|---|
| 33 | Tap targets below 44 px, measured on every screen at 390. The worst groups are listed below. | see §1.1 | various |
| 34 | 31 distinct font sizes are in use at 390 Signature, 15 of them off the de-facto scale, including half-pixel sizes (10.5, 11.5, 12.5, 13.5, 14.5, 15.5, 16.5). There are 17 corner radii and 6 font weights. GS2_DESIGN_SYSTEM.md defines colour and elevation tokens but **no type, radius or spacing scale**. | §5 | design system |
| 35 | Sign-in inputs use placeholders that repeat their labels ("username" under USERNAME). The selected segment on sign-in is pale mint, while Home and Outing segments use lime: two "selected" languages. | `signin` | PREMIUM / global |
| 36 | The History "Ryder Cup" badge was 4.24:1. | `history_in` | **FIXED** PA-16 |
| 37 | Import option sub-lines were 4.40:1. | `import_in` | **FIXED** PA-16 |
| 38 | Round hole view: "Tracking fairways & putts" floats right-aligned with no control. "scratch here" appears under a player with a handicap. | `round_hole` | OWNER5-HOLE · **FIXED** OWNER5B (a left-aligned switch with a constant label; "scratch" only for a 0 handicap, otherwise "no stroke here") |
| 39 | `FullLogo` ("Green Side / Strokes / Live Golf Scorecard") is imported by Home but never rendered: dead legacy brand code. | `Home.tsx` | INTEL-NAV · **FIXED** ROUND8 (deleted) |
| 40 | History detail of a record with no `players` array renders an empty card with a TOTALS header and no rows (not seen with real synced rounds). | `RoundSnapshot` | PREMIUM (noted) |
| 41 | The automated check lists Account > Privacy & data's "Friends" link (43×17) as a small target. It is an inline link inside a sentence, which WCAG 2.5.8 exempts; the checker only exempts `<a>` inline links. Kept as is. | `profile_privacy` | PREMIUM (noted) |

#### 1.1 Automated check totals (final run)

| Severity | Check | Distinct findings | Route×combo hits | Routes affected |
|---|---|---|---|---|
| P0 | h-overflow | 2 | 2 | 1 |
| P0 | overlap-interactive | 1 | 1 | 1 |
| P1 | low-contrast | 42 | 431 | 16 |
| P1 | tap-target | 10 | 107 | 8 |
| P2 | nested-action | 2 | 97 | 2 |
| P2 | tap-target | 96 | 2401 | 39 |
| P2 | truncated | 5 | 184 | 5 |

P0-class automated findings in the final run (each is in the register above):

- `org_staff` overlap-interactive `button|button.cm-backgolf` in 1 combos (land-signature); owner COURSE-COMP
- `tour_event` h-overflow `button right=439` in 1 combos (390-signature-x1.3); owner TOUR7
- `tour_event` h-overflow `button right=338` in 1 combos (320-signature); owner TOUR7

Most widespread small tap targets (<44 px), for the owning tags:

| Route | Element | Size | Combos | Owner |
|---|---|---|---|---|
| `round_scorecard` | `button.scard-tap` | 29x34 | 10 | OWNER5-HOLE · kept (OWNER5B: dense 18-hole grid; 44 px cells would scroll the card sideways at 390, see NOTES) |
| `round_dock_par` | `button.sp-q` | 32x30 | 10 | OWNER5-HOLE · **FIXED** OWNER5B (44x44) |
| `round_hole` | `button.sp-q` | 32x30 | 9 | OWNER5-HOLE · **FIXED** OWNER5B (44x44) |
| `round_scorecard` | `button.scard-nm` | 70x34 | 9 | OWNER5-HOLE · kept (OWNER5B: 34 px tall row of the same grid) |
| `history_detail_cup` | `button.scard-nm` | 70x34 | 8 | PREMIUM |
| `round_dock_par` | `button.fwb` | 30x30 | 10 | OWNER5-HOLE · **FIXED** OWNER5B (44x44) |
| `round_dock_par` | `button.pbtn` | 28x28 | 10 | OWNER5-HOLE · **FIXED** OWNER5B (44x44) |
| `org_staff` | `button.cm-btn.ghost` | 98x31 | 10 | COURSE-COMP |
| `round_hole` | `button.fwb` | 30x30 | 9 | OWNER5-HOLE · **FIXED** OWNER5B (44x44) |
| `round_hole` | `button.pbtn` | 28x28 | 9 | OWNER5-HOLE · **FIXED** OWNER5B (44x44) |

---

## 2. For review: redundancies

These are noted for the owner's decision and not changed, except where marked.

1. **Three "scan a scorecard" doors with two different meanings.**
   - Home setup "Scan a scorecard" reads a *course* from a card.
   - Drawer "Import a scorecard" and History "Add a past round — scan a scorecard or enter it" both import a *past round*.
   - Same label, different outcome. Recommend: rename Home's to "Scan course from scorecard", and keep one import entry point (History), dropping the drawer item.
2. **[RESOLVED by INTEL-NAV 801cc12: duplicate header actions removed]** **Course Management Overview repeats its two actions three times.** "Invite staff" and "View Live Course" are header buttons, then large cards, and "Open Live Course →" appears again in the Live activity card (`org_staff`). Recommend: cards only.
3. **Three management destinations in the drawer: "Outing dashboard", "Clubhouse board", "Course management".**
   - Course management already has an Outings tab and a Live tab.
   - The standalone Outing dashboard creates outings with a different form ("Organizer: Just me…").
   - Recommend: one staff entry (Course management) and a golfer-side "Run a one-off outing" inside it or on Home.
4. **Two version strings.** The drawer says "GS2 · Green Side Strokes v168". Account pages say "Build 2026-12-17·801dc3d" on every subpage. Recommend: one "About GS2" line in Account, with the build only in a details row.
5. **Account landing shows "4 device rounds to add to your account" twice**: an alert row plus a "4" badge on Privacy & data. Recommend: keep the alert only.
6. **Round header and tabs.** Bottom tabs (Home / Leaderboard / Scorecard) plus a top segment (Hole / Full Card) plus a settings gear. Leaving the round is under the "Home" *tab*, which opens a leave/end sheet rather than going home. Recommend: tabs Hole / Card / Board, with Leave in the gear sheet.
7. **The History count badge in the drawer ("6") counts rounds.** A badge normally means something needs attention. Recommend: no badge, or only for rounds awaiting account association.
8. **Personal information repeats the @username** shown in the landing header. This is intentional (login vs display name), but the identity card could link straight to it.
9. **Ryder Cup "Sunday Singles" session card plus the "Matches" list under it** show the same 0-0 session twice on a phone. The half-width card leaves an empty column.
10. **Dead or placeholder content.**
    - `FullLogo` (unused).
    - "Active leagues — Season play (planned)" is a dashed placeholder tile on the Course Management Overview.
    - The "demo Par 72" hint on Home setup appears to every signed-in golfer.
11. **Sign-in tells the golfer to choose an Appearance**, and so does Account > Appearance. This is fine for guests; once signed in, Appearance appears in both the landing and Golf preferences scope. Low priority.

---

## 3. For review: slow renders

**Method**
- 390×844 Signature, CPU throttled 4× (a mid-range phone, the Lighthouse mobile profile), warm local build, 3 runs, median.
- "Ready" means navigation start until the screen's meaningful content is on screen: the route's ready selector, otherwise no boot splash, more than 20 characters of text, and no visible "Loading/Connecting".
- For journey steps (opening the drawer, tapping a card, editing a score), "ready" includes the scripted taps.
- Offline rows include a deliberate 0.9 s wait after the network drops, so they are not render times.

| Route | Group | Ready ms | FCP ms | Long tasks (max ms) | CLS | JS kB | CSS kB | API calls (slowest ms) | Review? |
|---|---|---|---|---|---|---|---|---|---|
| `offline_round` | Offline | 1568 | 240 | 1 (103) | 0 | 1209 | 369 | 4 (29) | includes 0.9 s offline wait |
| `offline_home` | Offline | 1532 | 188 | 2 (102) | 0 | 1209 | 369 | 1 (29) | includes 0.9 s offline wait |
| `round_editor` | Everyday round | 1308 | 208 | 5 (123) | 0 | 1209 | 369 | 3 (41) | watch (>1000) |
| `offline_history` | Offline | 1269 | 112 | 2 (82) | 0 | 1209 | 369 | 3 (15) | includes 0.9 s offline wait |
| `round_scorecard` | Everyday round | 1202 | 144 | 3 (191) | 0 | 1209 | 369 | 3 (36) | watch (>1000) |
| `history_detail_cup` | History | 1056 | 248 | 3 (221) | 0.101 | 1209 | 369 | 2 (30) | watch (>1000) |
| `profile_privacy` | Profile & settings | 884 | 216 | 2 (156) | 0.042 | 1209 | 369 | 3 (41) |  |
| `round_leave` | Everyday round | 868 | 140 | 3 (116) | 0 | 1209 | 369 | 3 (30) |  |
| `round_dock_par` | Everyday round | 786 | 124 | 1 (96) | 0 | 1209 | 369 | 3 (23) |  |
| `round_board` | Everyday round | 768 | 184 | 3 (124) | 0 | 1209 | 369 | 3 (28) |  |
| `profile_prefs` | Profile & settings | 765 | 160 | 2 (97) | 0.042 | 1209 | 369 | 3 (61) |  |
| `history_detail` | History | 744 | 212 | 3 (107) | 0.101 | 1209 | 369 | 2 (24) |  |
| `menu_in` | Home & menu | 717 | 152 | 0 (0) | 0 | 1209 | 369 | 1 (9) |  |
| `profile_personal` | Profile & settings | 666 | 184 | 1 (78) | 0.042 | 1209 | 369 | 3 (29) |  |
| `history_in` | History | 653 | 160 | 2 (175) | 0.101 | 1209 | 369 | 2 (56) |  |
| `tour_event` | Tournaments | 650 | 160 | 3 (128) | 0 | 1209 | 369 | 1 (31) |  |
| `err_league` | Error states | 625 | 272 | 1 (92) | 0.01 | 1209 | 369 | 2 (51) |  |
| `round_finished` | Everyday round | 616 | 196 | 3 (87) | 0 | 1209 | 369 | 3 (57) |  |
| `stats_empty` | Empty states | 615 | 240 | 1 (72) | 0.006 | 1209 | 369 | 1 (28) |  |
| `landing_quick` | Landing & sign-in | 612 | 140 | 1 (117) | 0 | 1209 | 369 | 0 (0) |  |
| `home_new` | Empty states | 612 | 216 | 3 (69) | 0 | 1209 | 369 | 1 (31) |  |
| `profile_security` | Profile & settings | 601 | 164 | 1 (81) | 0.042 | 1209 | 369 | 3 (54) |  |
| `outing_dash` | Outings | 596 | 184 | 1 (132) | 0 | 1209 | 369 | 1 (18) |  |
| `profile_handicap` | Profile & settings | 594 | 156 | 2 (64) | 0.042 | 1209 | 369 | 3 (41) |  |
| `err_signup` | Error states | 574 | 296 | 2 (75) | 0 | 1209 | 369 | 1 (42) |  |
| `err_round` | Error states | 573 | 156 | 1 (99) | 0.001 | 1209 | 369 | 2 (37) |  |
| `stats_in` | Stats | 568 | 164 | 2 (133) | 0.001 | 1209 | 369 | 2 (32) |  |
| `round_hole` | Everyday round | 557 | 100 | 3 (91) | 0 | 1209 | 369 | 3 (32) |  |
| `tour_watch` | TourWatch | 557 | 184 | 2 (135) | 0 | 1209 | 369 | 1 (35) |  |
| `err_tv` | Error states | 546 | 248 | 2 (81) | 0.001 | 1209 | 369 | 2 (69) |  |
| `clubtv` | Clubhouse | 535 | 240 | 1 (73) | 0.011 | 1209 | 369 | 2 (41) |  |
| `clubhouse_in` | Clubhouse | 530 | 256 | 2 (81) | 0 | 1209 | 369 | 1 (20) |  |
| `cup_live` | Ryder Cup | 527 | 248 | 2 (122) | 0 | 1209 | 369 | 2 (21) |  |
| `menu_out` | Home & menu | 518 | 104 | 1 (75) | 0 | 1209 | 369 | 0 (0) |  |
| `profile_in` | Profile & settings | 518 | 172 | 2 (88) | 0.042 | 1209 | 369 | 3 (55) |  |
| `league_detail` | Leagues | 502 | 180 | 1 (77) | 0.087 | 1209 | 369 | 3 (35) |  |
| `outing_gci` | Outings | 491 | 200 | 1 (78) | 0 | 1209 | 369 | 1 (30) |  |
| `friends_in` | Friends | 483 | 236 | 1 (86) | 0 | 1209 | 369 | 1 (12) |  |
| `landing_join` | Landing & sign-in | 471 | 144 | 1 (73) | 0 | 1209 | 369 | 0 (0) |  |
| `setup_course` | Everyday round | 470 | 108 | 1 (62) | 0 | 1209 | 369 | 1 (16) |  |
| `history_empty` | Empty states | 456 | 120 | 1 (69) | 0.016 | 1209 | 369 | 1 (18) |  |
| `err_tour` | Error states | 455 | 184 | 2 (84) | 0 | 1209 | 369 | 1 (26) |  |
| `pace_share` | PaceShare | 447 | 160 | 1 (69) | 0 | 1209 | 369 | 3 (33) |  |
| `org_staff` | Course Management | 442 | 160 | 2 (85) | 0 | 1209 | 369 | 4 (14) |  |
| `outing_join` | Outings | 421 | 220 | 1 (85) | 0 | 1209 | 369 | 1 (29) |  |
| `leagues_in` | Leagues | 406 | 196 | 0 (56) | 0.01 | 1209 | 369 | 2 (32) |  |
| `outing_signup` | Outings | 401 | 140 | 0 (50) | 0 | 1209 | 369 | 1 (21) |  |
| `err_watch` | Error states | 397 | 192 | 0 (0) | 0 | 1209 | 369 | 1 (43) |  |
| `signin` | Landing & sign-in | 389 | 168 | 1 (75) | 0 | 1209 | 369 | 0 (0) |  |
| `friends_empty` | Empty states | 381 | 176 | 1 (114) | 0 | 1209 | 369 | 1 (16) |  |
| `cup_home_in` | Ryder Cup | 367 | 176 | 0 (50) | 0 | 1209 | 369 | 2 (19) |  |
| `round_resume` | Everyday round | 361 | 104 | 1 (73) | 0 | 1209 | 369 | 3 (31) |  |
| `landing` | Landing & sign-in | 350 | 124 | 1 (67) | 0 | 1209 | 369 | 0 (0) |  |
| `cup_invite_bad` | Ryder Cup | 347 | 120 | 1 (74) | 0.046 | 1209 | 369 | 1 (29) |  |
| `bag_in` | My Bag | 342 | 136 | 1 (55) | 0 | 1209 | 369 | 0 (0) |  |
| `stats_out` | Stats | 337 | 184 | 1 (68) | 0 | 1209 | 369 | 0 (0) |  |
| `err_join` | Error states | 336 | 144 | 2 (73) | 0.001 | 1209 | 369 | 3 (34) |  |
| `leagues_out` | Leagues | 330 | 96 | 0 (53) | 0 | 1209 | 369 | 0 (0) |  |
| `import_in` | Import | 315 | 120 | 0 (0) | 0 | 1209 | 369 | 0 (0) |  |
| `import_out` | Import | 303 | 144 | 0 (0) | 0 | 1209 | 369 | 0 (0) |  |
| `home_in` | Home & menu | 301 | 96 | 0 (57) | 0 | 1209 | 369 | 1 (14) |  |
| `tour_list` | Tournaments | 286 | 160 | 1 (77) | 0 | 1209 | 369 | 3 (33) |  |
| `tour_out` | Tournaments | 259 | 128 | 1 (75) | 0 | 1209 | 369 | 0 (0) |  |
| `org_out` | Course Management | 256 | 112 | 0 (0) | 0 | 1209 | 369 | 0 (0) |  |
| `leagues_empty` | Empty states | 240 | 100 | 0 (69) | 0 | 1209 | 369 | 1 (24) |  |
| `cup_home_out` | Ryder Cup | 209 | 76 | 0 (0) | 0 | 1209 | 369 | 0 (0) |  |
| `clubhouse_out` | Clubhouse | 201 | 116 | 0 (0) | 0 | 1209 | 369 | 0 (0) |  |
| `friends_out` | Friends | 200 | 108 | 0 (0) | 0 | 1209 | 369 | 0 (0) |  |
| `bag_out` | My Bag | 191 | 76 | 0 (0) | 0 | 1209 | 369 | 0 (0) |  |
| `history_out` | History | 186 | 68 | 0 (0) | 0 | 1209 | 369 | 0 (0) |  |
| `err_cup` | Error states | never | 208 | 1 (62) | 0 | 1209 | 369 | 0 (0) | **never reaches content (P0 #5)** |

**What the numbers say**

1. **No route code-splitting: every screen downloads and parses the whole app.**
   - The entry chunk `index-*.js` is 1208 kB (360 kB gzip) for *every* route, including the public spectator board, the TV display and the not-found pages.
   - Largest modules in it: react-dom, Round, Cup, Leagues, CourseMgmt, Home, TourManage, ScoringAssignment, Tournament, RegistrationManager, TourSetup and CoursePicker.
   - maplibre (~780 kB) *is* already lazy, loaded only with the GL hole map.
   - Likely gain: TourWatch/ClubTv/PaceShare/Join/Signup could ship about 150-200 kB instead of 1.2 MB. Golfer screens would stop paying for Course Management, Tournaments and League admin.
   - Mechanism: `React.lazy` per screen in `App.tsx` plus a Suspense skeleton. This is a router-level change, so it is **for review** rather than done here: App.tsx is the integration point all nine workstreams touch.
2. **CSS is one 368 kB file (64 kB gzip)** that every screen parses. It includes every workstream's appended block and many dead pre-GS2 rules that later blocks override (e.g. the `.hist-*`, `.imp-*` and `.join-*` legacy colours fixed here).
3. **Routes that wait on the network before painting their content:**
   - Clubhouse, Course Management, Tournament and Cup each fetch first, then render.
   - On a phone network, their "Loading…" text line is the first meaningful paint.
   - None of them uses a skeleton. Cup uses a centred spinner and text, and the others use bare "Loading…" text.
4. **Long tasks:** see the table. The entry chunk's parse and execute is the only recurring long task. Layout shift is small everywhere except History: `history_in`, `history_detail` and `history_detail_cup` measure CLS 0.101, just over the 0.1 "good" line, and Account pages 0.042. The likely source (not isolated) is the sync/association banner and the account fetch arriving after first paint. **For review** (History is in this package's scope, but reserving the banner's space needs a decision on whether the banner should exist on every visit; see §2.5).

---

## 4. Flow critique per journey

For each journey: steps, friction, what GS2 already knows but asks again, missing next action, dead ends, and back/cancel.

### 4.1 Landing and sign-in (signed out)
- **Steps:** Home (Start/Quick/Join) → avatar → Sign in → (Create account).
- **Friction:** The sign-in page also shows Appearance and device linking, which makes it long. A signed-out "Start" asks "Your name" and then shows "Add golfers"; both are needed, which is fine.
- **Missing next action:** After creating an account, the golfer lands on the Account landing, not back where they came from (e.g. History, which prompted the sign-in).
- **Back/cancel:** Consistent: the header chevron goes to Home. The boot splash ignored appearance; FIXED.

### 4.2 Home and the menu
- **Asks again:** Signed in with a round in progress, Home shows the full setup form and no Resume (P1 #27). The "demo Par 72" hint shows to everyone.
- **Menu:** "My golf" (5 items), "Competitions" (3) and "Management" (4, including Admin) with no grouping by who the user is. Signed out, locked items show a lock and open sign-in, which is good. Management items show to every golfer who belongs to a club.
- **Redundancy:** See §2.1, §2.3 and §2.7.

### 4.3 Everyday round (the reference experience)
- **Setup:** Course → partners → scoring → games → handicaps is one long scroll. Advanced and Games are correctly collapsed. The primary "Start round" button is below the fold at 390.
- **Hole view:**
  - Resume lands on the Leaderboard (P1 #10).
  - The dock tap logs par. The editor opens only from Full Card cells (OWNER-3/4 verified by the existing gates).
  - Totals card top-right: verified by hole_parity.
- **Scorecard and editor:** The editor sheet is clear. Its close is "Done"; Cancel restores. There is no "next hole" in the editor, so correcting several holes means close and reopen each time.
- **Finish:**
  - "Home" tab → sheet "Leave — keep it / End round". Ending returns to Home with no summary screen.
  - The finished-round summary lives only in History.
  - Missing next action: "See your round" or "Share" after End round.
- **Dead ends:** An unknown round code has a proper "Round not found" with "Back to start". This is the pattern to copy.

### 4.4 History
- **Fixed in this package:** date order, detail title, the invisible own-row, net label, 44 px hide action.
- **Remaining:** The detail of a finished round offers "Open live view", which opens the round screen (Leaderboard). For a finished round, "Share" or "Copy scorecard" would be the natural next action.

### 4.5 Stats
- Clear empty state.
- With data, the handicap estimate card has its own palette.
- "Turn on fairways & putts…" instructions sit at the bottom, with no link to where that switch lives (round settings).

### 4.6 My Bag
- The standalone frame is now fixed. Empty state: "Add a standard set" (primary) or "Add a club".
- The yds/m unit toggle duplicates Golf preferences > Distance units. It is the same preference, so that is consistent, but it is in two places.

### 4.7 Profile and settings
- **Good:** The landing plus focused subpages are good. The Privacy page lets you choose device rounds.
- **Fixed:** contrast of names, alert, divider, tap targets.
- **Remaining:** The build string on every subpage (§2.4).

### 4.8 Friends
- **Steps:** Paste code → add. Your code: copy.
- **Missing:** No share sheet or QR for "your friend code". Golfers will text it, so a Share button (Web Share API) would be the natural action. Remove "×" sits outside the card with no confirmation styling.

### 4.9 Import
- **Steps:** Holes 18/9 → Scan or Enter → review → save.
- **Asks again:** "Holes" is asked before the golfer has chosen a method or a course. The course decides 9/18, and the scan reads it. Recommend: ask only when entering by hand without a course.

### 4.10 Ryder Cup (create, roster, invite, live, hub, commissioner)
- **Live hub:** The scoreboard → "Resume your match" → sessions → matches hierarchy is strong. The header icon cluster is cramped (P1 #26).
- **Dead end:** An unknown cup code spins forever (P0 #5).
- **Invite with a bad token:** Loads the cup read-only with no explanation that the invite was invalid.

### 4.11 Leagues
- **Standings before any week:** The table shows four "–" ranks plus 0/0 columns under "No weeks scored yet". The empty table is redundant with the sentence.
- **"Remove from my leagues":** A destructive action styled as body text at the bottom, which is acceptable.

### 4.12 Tournaments
- **Event page:** "You're in" card with tee time "To be published" and group "—". It is clear.
- **Tab strip overflow:** At 320 and 1.3× text (P0 #6).
- **TourWatch pre-start copy:** Contradictory (P1 #23).

### 4.13 Outings (join, check-in, scoring assignment, public signup)
- **Join:** The overflow is now fixed. "Not signed in — your scores save to this device" is good honesty. The footnote "Entering the code identifies you only…" is dense for a golfer standing on the first tee.
- **Public signup:** Clean.
- **GCI without a valid seat:** Explains and offers no way forward other than asking staff, which is correct.

### 4.14 Course Management
- See §2.2 and §2.3. The landscape overlap is P0 #9.
- The bottom tab bar (Overview / Outings / Live / Staff / Settings) is the best navigation in the app. The golfer side could adopt it.

### 4.15 Clubhouse, ClubTv, PaceShare
- ClubTv at 1920 is legible and privacy-safe (no names).
- Clubhouse "owner" badge contrast (P1 #29).
- PaceShare closed state: FIXED. The open state, with no rounds today, still reads as one paragraph: acceptable.

### 4.16 Error, offline, empty, loading states

| State | Pattern used | Next action? |
|---|---|---|
| Round not found | `.empty`: mark, title, body, primary | yes |
| Cup not found | infinite spinner | **no** (P0) |
| Tournament not found | card text | partial |
| Spectator link revoked | card text (now rounded) | no: should say "Open GS2" |
| TV key invalid | full-screen text | no (acceptable on a TV) |
| PaceShare off | `.pa-state` (new) | yes |
| League not found | inline text | back |
| Offline Home / History | works from device data; no offline banner | n/a |

- **Recommend:** One shared `StateCard` (icon, title, body, one action) used by every not-found, revoked or closed state. The `.pa-state` class added here is a starting point.
- **Loading:** Bare "Loading…" text on most screens. Recommend a skeleton for the network-first screens.

### 4.17 PWA install and update
See P1 #32. The service worker works (offline shell verified by the offline states), but:
- there is no manifest, so there is no install prompt on Android;
- there is no update toast.

---

## 5. Cross-app consistency review

**Cards.** Four card languages coexist:
1. fairway gradient card (`--card-grad`): History, Cup, Tournament;
2. ivory raised "paper" rows: Account landing, Home setup buttons;
3. flat `--card` with hairline: Friends rows, Leagues table;
4. one-offs: the Stats mint handicap card, the Course Management coloured action cards, the dashed placeholder tile.

Recommend: two only. Informational is flat fairway; interactive is raised, either ivory or fairway, as the design system §2 already says.

**Headers.**
- Golfer screens use `.dash-head` (chevron + title).
- The round uses its own top bar (mark + icons + LIVE).
- Course Management uses a hamburger + title/subtitle + "GS2 Golf" pill.
- TourWatch/ClubTv use a "GS2 LIVE LEADERBOARD" brand strip.

Three back-navigation idioms: chevron, the "GS2 Golf" pill, and the round's "Home" tab.

**Buttons.**
- Primary lime is consistent.
- **Disabled primary** is a muddy olive gradient that reads as a different, broken button. Recommend a lime at 40% opacity with the label kept.
- Secondary styles: ivory raised, outlined, ghost text, and dashed "add" (History, My Bag). The dashed style is used for two different meanings: add, and "planned".

**Segmented controls.** Lime selected (Home, Cup, Leagues, Outing dashboard) vs pale-mint selected (sign-in, My Bag yds/m, History filter chips) vs green-filled (Import before this fix).

**Iconography.** lucide throughout, with no emoji anywhere in any state (automated check across 710 states). The flag icon means "Ryder Cup", "Outing dashboard", "Casual round" and "Overview club" in different places.

**Type, radius and spacing.** There are no type, radius or spacing tokens; the data below shows the drift.
- 33 distinct font sizes, including 7 half-pixel sizes.
- 16 distinct corner radii (4, 5, 6, 8, 9, 10, 11, 12, 13, 14, 15, 16, 18, 20, 22, pill).
- 6 weights (400-900).

Recommend adding to GS2_DESIGN_SYSTEM.md:
- type scale 12/13/14/15/17/20/24/28/40;
- radii 8/12/16/pill;
- spacing 4/8/12/16/20/24.

Then migrate per screen, owner by owner.

**Empty, loading and error states.** See §4.16. There are three different empty-state compositions plus bare text.

**Motion.**
- Drawer slide plus fade at 0.2 s; press scale on buttons.
- Battery and reduced-motion disable animation (verified by the existing a11y gate).
- Screen-to-screen navigation has no transition (hash swap). That is acceptable, but premium apps usually cross-fade.
- The boot splash pulses for the whole time the 1.2 MB bundle loads, which is the main "waiting" feeling on a cold start.

---

## 6. The gate

`node ux/premium_audit.mjs --gate`: 390 in all three appearances, plus 320 and 1280 Signature, for every route. It **fails only on P0-class automated checks**:
- interactive elements overlapping each other in the same layer (corner actions nested inside a card are reported as P2, not P0);
- page-level horizontal overflow;
- console errors or page errors (blocked third-party hosts and expected 4xx on not-found states excluded);
- emoji in visible text or attributes.

It prints `N passed, M failed`. The rules are unit-tested by `worker/premium_audit_checks_test.mjs` (in `run_all_tests.sh`).

Two known P0 items sit on screens this package may not restyle: the tournament tabs overflow (#6, TOUR7) and the Course Management landscape overlap (#9, COURSE-COMP). They are listed in `KNOWN_P0` in the harness, each with its exact route, check and element signature.
- They print as `KNOWN (<owner>, PREMIUM_AUDIT #n)` on every run and are never silently dropped.
- Only that exact signature is tolerated. Any other P0 on the same screen still fails the gate.
- When the owner fixes one, the full run prints `RESOLVED?` so the entry can be deleted.

The final-run numbers are in NOTES.md.
