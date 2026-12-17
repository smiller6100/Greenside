# PREMIUM (Package 7): front-to-back premium audit: notes

**Status: committed in worktree {{SHA}}; not merged/deployed.** Nothing was pushed. stage-a-live-course was not touched.

The full register is in [PREMIUM_AUDIT.md](PREMIUM_AUDIT.md). It covers:
- the P0/P1/P2 findings, with owners;
- redundancies;
- slow renders;
- the flow critique per journey;
- the cross-app consistency review.

## What changed

### 1. New audit harness and permanent gate
- `ux/premium_audit.mjs` boots the real stack: the miniflare worker, the built `dist/` and a WS proxy. It then seeds realistic data through the public APIs in TEST_MODE: accounts, a friend, a club, an outing with registration, a TV link, live and finished rounds, a Ryder Cup, a league and a test-env tournament with a spectator link.
- It visits **71 routes and journey steps × 10 combinations = 710 states**.
  - The combinations are 390×844 in Signature, Daylight and Battery; 390 at 1.3× text; 320; 430; 844×390; 768; 1280 in Signature and Daylight.
  - The routes cover golfer and staff, signed out, signed in, a new account, every error, empty and offline state, and act steps (drawer, hole view, dock par tap, Full Card, cell editor, leave sheet, history detail).
- Automated checks per state:
  - interactive overlap (hit-tested, layer-aware);
  - clipped and truncated text;
  - horizontal overflow, with the culprit element;
  - tap targets under 44 px;
  - small-text contrast under 4.5:1, composited through translucent and gradient backgrounds, with unknown backgrounds never assumed white;
  - font-size and radius token tallies;
  - emoji in text and attributes;
  - console and page errors, and 5xx responses.
- Per-route timing at 390 Signature, with CPU throttled 4×, median of 3: time to meaningful content, FCP, long tasks, CLS, JS/CSS transferred and API calls.
- Bundle report: chunk sizes and gzip, whether routes are code-split, and the largest modules and packages (from an esbuild metafile).
- PWA checks and contact sheets: `sheets/<route>.jpg`, all ten combinations per route.
- The rules live in `ux/premium_checks.mjs`, which is pure and shared with the unit tests.
- **Gate:** `node ux/premium_audit.mjs --gate` covers 390 in all three appearances, plus 320 and 1280 Signature, for all 71 routes.
  - It fails only on P0-class checks: interactive overlap, horizontal overflow, console or page errors, and emoji.
  - Two P0s on screens this package may not restyle are tracked in `KNOWN_P0` and printed as `KNOWN (owner, register #)`: TOUR7 #6 and COURSE-COMP #9. Only their exact signature is tolerated.
- `worker/premium_audit_checks_test.mjs` unit-tests the rules. It is registered in `run_all_tests.sh` as `run "PREMIUM audit rules" "node" worker/premium_audit_checks_test.mjs`.
  - The browser gate is not added to `run_all_tests.sh`. It boots its own stack and takes about 2 minutes, like the other Playwright gates (drawer parity, scorecard_visual and so on), which are also run separately.

### 2. Fixes: clearly-right, low-risk global polish
All CSS is in one block at the end of `src/styles.css`, from `/* PREMIUM — Package 7 … */` to `/* PREMIUM end */`. Ids match the register.

| Id | What | Where |
|---|---|---|
| PA-01 | History detail: the golfer's own row was 1.02:1 (hard-coded light row under ivory text). Now tokenised: primary tint plus accent edge. | CSS |
| PA-02 | Import "Add a past round": option titles 1.38:1 (legacy ink on the forest card). Tokenised: card, ink, selected-holes lime, message colours. | CSS |
| PA-03 | Account > Privacy & data: device-round names were 1.03:1. Tokenised; each row is at least 44 px. | CSS |
| PA-04 | Account alert and link badge: legacy colours replaced with tokens outside Daylight. | CSS |
| PA-05 | Sign-in "or link a device" divider had no CSS. It is now a proper divider with rules. | CSS |
| PA-06 | Daylight uppercase field labels were gold on ivory (1.96:1). Now `#7a5606` (≥4.5:1). | CSS (global) |
| PA-07 | Join an outing: "Find" was pushed off-screen (horizontal scroll at 320/390/1.3×). The input can now shrink, and Find is at least 44 px. | CSS |
| PA-08 | History "hide" button 44×44, with card padding so it never covers the title. | CSS |
| PA-09 | TourWatch cards use the 16 px radius of every other card. | CSS |
| PA-10 | My Bag stand-alone page was a narrow centred column inside the app frame. It now uses the shared `.gs .frame.home` shell (same width, margins and background as other screens). | `MyBag.tsx`, CSS |
| PA-11 | Shared `.pa-state` empty/error card. PaceShare "closed" is now a real state (icon, title, reassurance, Back) instead of bare text. | `PaceShare.tsx`, CSS |
| PA-12 | Logo ring and flagpole follow appearance tokens. The boot splash follows the saved appearance (no dark flash before Daylight). | `Logo.tsx`, `index.html`, CSS |
| PA-13 | History list sorted unfinished first, then newest *play* date (it was sync revision, so Dec 16 showed above Dec 17). | `History.tsx` |
| PA-14 | History detail title = the same course title as its list row (was the internal "Finished Round"); the sub-line no longer repeats the course. | `History.tsx` |
| PA-15 | The leading back chevron in screen headers had a 20×20 hit area. It is now 44×44 with a negative margin, so the icon does not move. It is scoped to the header's first button, so grouped icon buttons (Cup header) are unchanged. | CSS |
| PA-16 | Import option sub-lines (4.40:1) and the History Ryder Cup badge (4.24:1) now pass AA. | CSS |
| PA-17 | Account: "Sign out", "Link with a code" and "Not now" were 19-20 px tall. They now have a 44 px minimum. | `Profile.tsx`, CSS |
| PA-18 | History detail showed "77 (−6)" next to a card saying ±Par +5. The net figure is now labelled "77 (net −6)". | `RoundSnapshot.tsx` |

**Not restyled, by brief:** Cup, Round, CourseMgmt, Home navigation, Leagues, Tournament and Stats. Their findings are filed under OWNER5-HOLE, COMMISH, COURSE-COMP, INTEL-NAV, TOUR7, SPECT and STATS-CI in the register.

No storage keys, identifiers or the `gss-` SW cache were renamed. There are no worker, DO or migration changes. No emoji were added (lucide `TimerOff` only).

## Test and failure-injection evidence

**Full premium audit run** (final build, all fixes): 710 states.
- `Premium audit (full): 3550 passed, 0 failed`. The 3 remaining P0-class findings are the KNOWN TOUR7 and COURSE-COMP items.
- Grouped findings: P0 3, P1 52, P2 103.

**Gate:** `Premium audit (gate): 1775 passed, 0 failed` (exit 0; 355 states; prints `KNOWN (TOUR7, PREMIUM_AUDIT #6)` for tour_event at 320`.

**Failure injection:** appending `.imp-opt{min-width:600px}` to the built CSS and running `--gate --only=import_in` gives `21 passed, 4 failed` (exit 1).
- It catches `h-overflow: button.imp-opt right=618` at 390 in Signature, Daylight and Battery, and at 320.
- 1280 is correctly unaffected, because the frame is wider than 600.
- The CSS was then restored.

**Regressions this harness caught in my own work:**
- My first PA-15 rule (`.dash-head .backbtn`) made the Cup header's Setup / Group chat / share buttons overlap by 22 px in all 10 combinations (20 P0 failures).
- It was rescoped to `.dash-head > .backbtn:first-child`, and the next run was clean.

**Rule unit tests:** `PREMIUM audit rules` gives 49 passed, 0 failed. They cover:
- emoji, including U+1F3CC without VS16, keycaps and flags;
- contrast compositing;
- severity mapping;
- console-noise rules (5xx never noise);
- grouping and token scales.

**Named gates** (after fixes):

| Gate | Result |
|---|---|
| gs2_drawer_parity | 150 passed, 0 failed |
| gs2_drawer_overlay | 72 / 0 |
| scorecard_visual | 84 / 0 |
| mybag_dnd_edit | 107 / 0 |
| b5_mybag | 10 / 0 |
| hist_entry | 77 / 0 |
| b3_entry | 9 / 0 |
| b6_players | 30 / 0 |
| b7_history_nav | 20 / 0 |
| b9_account_friends | 26 / 0 |
| a2f_a11y | 47 / 0 |
| b2_history_journey_test (History sort/detail) | 15 / 0 |
| cupstats_app_test | 137 / 0 |
| cupstats2_app_test | 59 / 0 |
| live_scorecard_app_test (RoundSnapshot) | 107 / 0 |

gs2_drawer_parity (150/0) and gs2_drawer_overlay (72/0) were re-run after the PA-15 rescope, with the same results.

**Full suite:** `bash run_all_tests.sh`: **5214 passed, 0 failed, 127 suites green** (126 suites before this package; the new PREMIUM audit rules suite adds 49 tests).

## Screenshots (changed screens)

All screenshots are in `shots/<route>__<combo>.jpg`, at 390-signature, 390-daylight, 1280-signature and 1280-daylight:

| Screen | Route id |
|---|---|
| History list | `history_in` |
| History detail | `history_detail` |
| Import | `import_in` |
| Account | `profile_in` |
| Privacy & data | `profile_privacy` |
| Sign-in | `signin` |
| Join an outing | `outing_join` |
| PaceShare | `pace_share` |
| My Bag | `bag_in` |

Contact sheets for every route (all ten combinations) are in `sheets/`.

## For review

### Redundancies
The full list is in PREMIUM_AUDIT §2. In short:
1. **Three "scan a scorecard" doors with two meanings:**
   - Home's opens course setup.
   - The drawer and History open the past-round import.
2. **Course Management Overview** shows "Invite staff" and "View Live Course" three times.
3. **Three staff destinations in the drawer:** Outing dashboard, Clubhouse board and Course management. Course management already contains outings and live.
4. **Two version strings:** the drawer `v168` and the Account `Build …`.
5. **The Account "N device rounds" message appears twice** (an alert and a badge).
6. **Round navigation:** bottom tabs, a Hole/Full Card segment and a gear. "Home" in the round opens a Leave sheet. The "Scorecard" tab opens the hole view.
7. **The drawer History badge counts rounds** rather than signalling attention.
8. **Repeated identity** on Personal information.
9. **The Cup session card duplicates the Matches list.**
10. **Dead or placeholder content:** `FullLogo`, "Season play (planned)", and the "demo Par 72" hint.
11. **Appearance appears on sign-in and in Account.**

### Slow pages
Figures are 390 Signature, 4× CPU, local build, median of 3. The full table is in PREMIUM_AUDIT §3.
- **Every route downloads the same 1208 kB JS (360 kB gzip) plus 369 kB CSS (64 kB gzip).** There is no route code-splitting. Public screens (TourWatch, Club TV, PaceShare, Join, Signup) pay for Course Management, Tournaments and League admin. Recommend `React.lazy` per screen in App.tsx: a router change, for review.
- **Unknown Ryder Cup code** (`#/cup/ZZZZZZ`) **never reaches content.** It spins forever (P0 #5, OWNER5-HOLE).
- **Slowest real renders:**

| Route | Ready (ms) | Notes |
|---|---|---|
| Round cell editor (`round_editor`) | 1308 (FCP 208, 5 long tasks, max 123 ms) | includes opening Full Card and tapping a cell |
| Full Card (`round_scorecard`) | 1202 (FCP 144, 3 long tasks, max 191 ms) | |
| Cup history detail (`history_detail_cup`) | 1056 (FCP 248, 3 long tasks, max 221 ms) | |

  - Long tasks up to about 190-220 ms come from parsing and executing the single entry chunk.
- **CLS:** History list and detail are at 0.101, just over the 0.1 "good" line. Account pages are 0.042. The likely cause (not isolated) is late banners.
- **The offline rows** (about 1.3-1.6 s) include a deliberate 0.9 s wait after dropping the network, so they are not render times.

## Limitations (honest)
- **Timing** comes from a local build on localhost with CPU throttling and no network throttling, so it understates real cellular latency. It is good for ranking routes, not as absolute field numbers. Act routes include scripted taps.
- **Contrast** is measured only for small text where an opaque background can be resolved. Text over canvas, maps or photos is counted as "unknown" and not judged.
- **Larger text:** "1.3× text" is emulated with CSS zoom on `<html>`, not the OS font-size setting.
- **Map tiles and third-party hosts** (OSM, Overpass, Nominatim, the pilot host) are blocked in this sandbox, so map-bearing hole views show the "Finding course…" fallback. Those blocked requests are excluded as console noise; 5xx responses never are.
- **Coverage:** The contact sheets were reviewed by eye for the register. Automated checks cannot judge hierarchy, copy or flow; those are the human items in the register.
- **Not changed (for review):**
  - route code-splitting;
  - type, radius and spacing scales: 33 font sizes and 16 radii are in use;
  - any finding on owned screens.
- **RoundSnapshot:** A history record with no `players` array renders an empty snapshot card (P2 #40; seed data only, not seen with synced rounds).
- **One flagged item left as is:** The automated check flags Account > Privacy & data's inline "Friends" link (17 px tall). It is an inline-in-sentence link, which WCAG 2.5.8 exempts.
