# INTEL-NAV: unified course intelligence (O5-12..O5-16) and navigation cleanup (O5-17..O5-22)

Status: committed in worktree 801cc12 (merge of INTEL-NAV eae331e with dev tip 38c9d2f; this status line follows in the next commit); not merged/deployed.

## What changed

### Slice 1: unified course intelligence

**Every format feeds one picture.** `loadOrgRounds` (worker/index.ts) builds a single field from five sources:
- events the club owns: outings and tournaments, including tournament rounds 2..N (`<code>R<n>`, capped at 8);
- shared Ryder Cup sessions;
- shared everyday rounds;
- private outings (new). An organizer can now share one through PaceShare, the same way as an everyday round.

League rounds flow in through the same shared-round path (src `league`).

**Competition administration stays separate.** Sharing pace gives staff nothing on the event itself: no admin rights, no roster, no scores. Club-owned events are still refused at pace-attach, because they already feed the club.

**One rule set for every source.** Consent, privacy and provenance work the same way for every format:
- Consent is re-verified on every read, as before (consent epoch, revocation, `healLink`).
- Shared rounds pass on only the s/c progress stamps recorded at or after the share time. Stamps from before sharing, and GPS (gf/gl) stamps, are never passed on.
- Owned rounds keep their measured evidence.

**Round codes are not shown to staff** (new, fixes a leak). A shared round's code is a credential: GET /api/round/CODE returns names and scores.
- Every staff-facing response now shows a per-club alias instead: `S` + 10 hex characters of sha256(`pace-alias:<org>:<CODE>`).
- This covers board, reports, org get, pace-links and ranger.
- Inbound aliases are resolved back to codes for ranger actions and for withdraw/remove.
- The code in the Org DO's internal keys is unchanged.

**No double counting** (new; `src/lib/intelDedup.ts`, pure). Two rules, applied in order:
- *Same object rule.* One underlying round reached twice (same `_ref`) counts once. The owned projection beats the shared one.
- *Same group rule.* Two projections of one physical group are folded into one when all of these hold:
  - same facility;
  - activity windows overlap (30-minute slack);
  - the identity tokens they share number at least one, and at least half the smaller group.

  Identity tokens come from Cup `acct_` seats, claimed outing slots, tournament entries and a verified sharer's account. The higher-ranked format is kept (tournament > outing > league > cup > everyday) and records what it absorbed (`also`). Example: a Ryder Cup match that is also kept as an everyday round counts once.

**Same operational insights in every format** (`intelSummary`). The board now returns `intel`, containing:
- counts of groups, golfers and events, overall and by format;
- de-duplication info;
- an evidence histogram;
- per-group hole, thru, status, pace and gap, each with its evidence class.

Every format gets the same treatment: active groups, current hole and progression, spacing and bottlenecks, ranger, historical reports (with `dedup`), the anonymous clubhouse tracking numbers (unchanged), and eligible aggregate stats.

**Measured vs estimated vs score-entry timing is explicit.** The API returns an evidence class per value: `measured`, `reported`, `score-entry`, `scheduled`, `estimate` or `none`. The Live Course summary shows each class as its own chip with a tooltip and a distinct border:
- solid for measured and app-reported;
- dotted for score-entry;
- dashed for estimated.

**Multi-course events, split starts, nine-hole layouts and course changes:**
- Facility resolution is per round (`resolveFacilities`).
- Groups are keyed by start hole.
- Back-nine holes map correctly (hole 13 on a nine-hole loop).
- The tracking key survives a course change.

**Staff limits.** Staff never receive private rosters, individual scores or GPS fixes for shared rounds. Golfer names appear only where the club owns the event. The TV board shows tracking numbers only.

### Slice 2: navigation

**Golfer menu is exactly eight items**, built from one list (`src/lib/navRoutes.ts`: `GOLFER_NAV`) and rendered by `src/components/intelnav/GolferNav.tsx`:
- **Play:** Everyday golf, Ryder Cup, Tournaments, Leagues.
- **My golf:** History, Stats, My Bag, Settings.

**Removed from the golfer menu:**
- Outing dashboard and Clubhouse dashboard.
- The account row, which duplicated Settings.
- Friends, which moved into Settings.

Import is still in History.

**Course Management is still reachable for authorized users.** Club members see a "Club" group in the menu with "Course management" and "Course data admin". Membership comes from `/api/account/me`, is cached for display only, and every endpoint re-checks it.

**Dashboards consolidated in Course Management** (`src/components/intelnav/CmDashboards.tsx`):
- The former standalone outing dashboard runs embedded inside the CM shell at `#/org/new-outing` (`CmOutingBuilder`).
- When opened from a fresh deep link, it works out the club and role itself.
- Live Course gains the unified, de-duplicated summary strip (`CmIntelSummary`).
- The standalone `src/screens/Clubhouse.tsx` was deleted: it duplicated Live Course and the CM Clubhouse section.
- CourseMgmt.tsx changes are small, labelled `[INTEL-NAV]` hook-ins, so COURSE-COMP can add its sections around them.

**Legacy deep links redirect** (`legacyRedirect`, applied in App and in the CM deep-link hook):

| Old link | New destination |
|---|---|
| `#/clubhouse` | `#/org/live` |
| `#/clubhouse/tv` | `#/org/clubhouse` |
| `#/outing` | `#/org/new-outing` |

A golfer who follows an old link lands on the Course Management gate and sees no club data.

**Server-side authorization is unchanged in principle and now tested end to end:**
- board, reports, get, tv and outing detail all refuse golfers (403) and anonymous callers (401);
- revoked staff are refused;
- a rotated or disabled display link is refused;
- a display key cannot open the staff board.

**Golfer links that still work:** invitations, QR codes, registration, scorecards (`#/r/<code>`), public spectator links, `#/pace-share/<club>` and revocable display links (`#/tv/<org>/<key>`). The gate checks each of them.

**Contrast fixes:**
- The drawer section-label token `--drawer-sep-color` was 3.73:1 on the drawer green and is now 4.97:1. It is one token shared by the golf drawer and the CM side nav, so drawer parity holds.
- The embedded builder's field labels use pine in Daylight; gold measured below 4.5:1 there.

## Test evidence

| Suite | Result |
|---|---|
| worker/intelnav_unit_test.mjs (new, registered) | 42 passed, 0 failed |
| worker/intelnav_routes_test.mjs (new, registered; full worker) | 67 passed, 0 failed |
| ux/intelnav_app_test.mjs (new running-app gate) | 63 passed, 0 failed (run twice more, stable) |
| ux/p5_pace_test.mjs | 105 passed, 0 failed |
| ux/gs2_drawer_parity.mjs | 150 passed, 0 failed |
| ux/gs2_drawer_overlay_test.mjs | 72 passed, 0 failed |
| ux/b6_players_test.mjs | 30 passed, 0 failed |
| ux/rshared2_invite_test.mjs | 72 passed, 0 failed |
| ux/cup_hub_test.mjs | 101 passed, 0 failed |
| ux/p4_leagues_test.mjs | 179 passed, 0 failed |
| ux/b7_history_nav_test.mjs / ux/b9_account_friends_test.mjs | 20 passed, 0 failed / 26 passed, 0 failed |
| Full suite `bash run_all_tests.sh` | 5275 passed, 0 failed, 128 suites green (baseline 5164/0 over 126 suites, plus 2 new suites). An earlier run had 5274/1: `b1_scoring_sync` check 1 ("score is in broadcast state") raced its opAck under load. It passed in 4 of 4 isolated reruns and in the clean full rerun. This change does not touch it (no op/broadcast code changed). |

**What the unit suite covers:**
- the same group across six formats gives identical hole, thru and evidence;
- each of six formats is counted exactly once;
- the TV board carries no codes;
- de-dup cases a to h: exact object, owned vs shared, Cup+everyday, no overlap, different facility, disjoint windows, below-half overlap, rank and tie-break;
- the evidence vocabulary;
- a nine-hole back nine;
- a split start;
- multi-course Cup facilities;
- a course change.

**What the routes suite covers:**
- a seeded club outing, private outing, two-round tournament, Ryder Cup and an everyday round played by Cup players;
- aliases scrubbed on every staff response;
- each format contributes exactly once, and the Cup/everyday overlap is folded;
- private-outing stamps from before sharing are not passed on;
- golfer 403, anonymous 401, staff allowed, revoked staff 403;
- display-link rotate and disable both 403;
- withdraw and remove by alias.

**What the running-app gate covers:**
- the golfer menu in all three appearances: exactly eight items, two groups, 44 px rows, contrast of at least 4.5:1;
- signed-out at 320 px: locks shown, no overflow;
- the member menu;
- legacy links, and the builder and its back/refresh behaviour;
- preserved golfer links;
- the display link renders with no names or codes;
- a golfer's old link shows no club data;
- the Live summary in three appearances at 390 and 1280 px (contrast, overflow);
- clubhouse parity across formats: Outing 2, Tournament 2, Ryder Cup 1, Everyday 0 (folded into the Cup);
- 320 px with larger text;
- builder contrast in Daylight.

### Failure injection

Each mutation was applied to source, the bundles were rebuilt, and the suites rerun. The source was restored afterwards.

| Mutation | Unit | Routes |
|---|---|---|
| M1 group fold disabled | 35/7 (fails) | 60/7 (fails) |
| M2 object de-dup disabled | 41/1 (fails) | 67/0: the Org DO already de-dupes event codes, so this rule is defence in depth and is not reachable through routes |
| M3 alias scrub disabled | n/a | 53/14 (fails) |
| M4 stamps from before sharing and GPS stamps passed on | n/a | 65/2 (fails) |

The running-app gate also caught three real defects during development, all fixed:
- the builder deep link raced the CM view load, and the redirect was missed when listeners ran in a different order;
- the drawer label contrast was 3.73:1;
- the builder labels in Daylight were gold on cream.

### Existing assertions corrected (they validated defective behaviour)

- **p5_intel2_routes, p5_intel3_routes, cid_consent_routes, lgcid_consent_routes.** These asserted that staff responses contain the shared round's raw code. That code is a credential exposing names and scores, so the assertions now expect the per-club alias. `clubHas` accepts either the code or the alias, for consent checks that only test presence.
- **ux/b7_history_nav_test.mjs.** It clicked "the first drawer item = account". The account row was removed because it duplicated Settings, so the test now clicks "Settings". Its intent (account route distinct from My Bag) is unchanged.
- **ux/b9_account_friends_test.mjs.** It required a Friends row in the main menu, which the owner's eight-item menu now excludes. Friends is reached from Settings and still opens `#/friends`. The port can now be overridden with B9_PORT.

Neither b7 nor b9 is in run_all_tests.sh. Both were run by hand.

## Premium bar

- **Widths:** checked at 320, 390 and 1280 px, plus 1920 for the TV. 375 px was not captured separately; it lies between the 320 and 390 checks, both of which have no overflow.
- **Larger text:** checked at 320 px with a 125% root font.
- **Appearances:** Signature, Daylight and Battery for the menu and the Live summary.
- **Tap targets:** every menu row and the builder back control are at least 44 px.
- **Contrast:** all menu and summary text is at least 4.5:1.
- **Icons:** no emojis; lucide icons only.

## Integration with dev tip 38c9d2f (COURSE-COMP + STORE2)

INTEL-NAV (eae331e) was merged with `origin/claude/cool-gates-flb7v7` at 38c9d2f. Before resolving, I read docs/review/coursecomp/NOTES.md.

### Conflicts, and how each was resolved

**worker/index.ts**
- Kept both import sets.
- In the org action route, both sides' logic runs:
  - COURSE-COMP: the `priorRole` capture and the credential rotation on revoke/demote.
  - INTEL-NAV: the ranger alias handling.

**src/screens/CourseMgmt.tsx**
- Kept COURSE-COMP's version: the `go()` that remembers the last competition section, the counts, and `lastComp`.
- Added INTEL-NAV's `closeBuilder()` to `go()`, and the "New outing" title while the builder is open.

**src/styles.css**
- Both delimited blocks are kept, COURSE-COMP first, then INTEL-NAV.

### One Course Management console

COURSE-COMP's groups stay as they are: **Events** (Outings, Tournaments, Leagues, Ryder Cup), **On the course** (Live Course, Clubhouse, Reports) and **Club** (Staff, Settings). The INTEL-NAV dashboards sit in those groups:
- The outing builder (`#/org/new-outing`) is under Events > Outings. The nav and the mobile bottom bar both highlight Outings while it is open.
- The unified intel summary is in On the course > Live Course.
- The clubhouse display is in On the course > Clubhouse.

Deep links:
- `#/org/<section>` now also covers `tournaments`, `leagues` and `cups`.
- The legacy redirects (`#/clubhouse`, `#/clubhouse/tv`, `#/outing`) and COURSE-COMP's routes (`#/cup-club/<org>`, the console returns) all still work.

### Counting once (summary vs overview vs competitions)

| Count | Source | Definition |
|---|---|---|
| Overview "Groups out" | `intel.counts.groups` (same number as the Live Course summary) | Every format, counted once. Falls back to the local board count before the first poll. |
| Overview "Outings" (was "Events") | Outings only | Previously it counted every indexed event, so club tournaments, leagues and Cups were also counted in COURSE-COMP's "Competitions" stat. Now Outings + Competitions partition the club's events. |
| Overview "Competitions" (COURSE-COMP) | Unchanged | Club tournaments + leagues + Cups. |
| Live Course summary (INTEL-NAV) | `intel.counts` | Groups / golfers / events on the course now, by format. |

COURSE-COMP's `worker/facilitySummary.ts` is a per-Cup status line (phase, points) for the Ryder Cup list. It does not count groups on the course, so nothing overlaps with the intel summary.

Remaining for review: the Live Course map and group list follow the selected course facility, while the summary strip and the Overview "Groups out" count the whole club. On a multi-course club the two can differ by design.

### Club-owned vs private competitions feed intelligence exactly once

**Club-owned Ryder Cup** (new).
- A Cup whose COURSE-COMP owner marker names this club, in the same env, is the club's own event, like a club outing. It feeds the board without a separate share.
- It uses the same Cup projection and the same privacy rules as a shared Cup: pace-only, "Match N", no names, scores or GPS.
- Its `_ref` equals the shared projection's. If a commissioner also attaches it, the two projections are counted once and the owned one is kept.
- This makes object-level de-dup reachable through the routes; it was not before (see M2 earlier).

**Club tournaments.** Unchanged: they were already owned events.

**Club leagues** feed exactly like private leagues: through a golfer's consented share of the league round (src `league`). The League engine does not learn a round's code until a card is filed, so there is no live projection to read on its own.

**Private (golfer-organized) tournaments** (new).
- They were previously refused by the share route.
- Their organizer has no host token on the device, so the signed-in organizer now consents with `organize: true`. The Worker checks the one-way organizer key, the same check as COURSE-COMP's `/organize`. The `organizer` flag is built only by the Worker; the DO's `/pace-attach` is not reachable from a public path.
- A registrant, club staff or another golfer is refused.
- Once shared it is pace-only, aliased and labelled "Private tournament · date". Withdrawal works as for every other format.

**Private Cups and private outings.** Unchanged: commissioner or organizer consent.

**Consent recheck** never drops a club-owned Cup, because it needs no share.

### Alias scrub now covers the facility routes

- The `/api/org/:org/(league|cup|competitions)` responses go through the same staff scrub as board, get, reports, pace-links and ranger.
- A code in the club's **own** event index is never aliased, even if it is also shared. The club holds it and its console needs it. This applies to the club Cup's console, the competitions list and the board alike.
- Golfer-shared codes leave as the alias everywhere.

### PREMIUM_AUDIT findings fixed here

| Finding | Fix |
|---|---|
| **#9 (P0)**: CM Staff row overlapped "Back to GS2 Golf" at landscape 844x390 | On viewports up to 620 px tall, the side nav no longer scrolls inside itself. The whole side column scrolls, with the foot after the last row. Gate: no nav row intersects "Back to GS2 Golf" at 844x390, and the button is the element under its own centre. |
| **#8**: Home landscape art drew over the Handicaps "Off" control | `.gs2home .seg` paints the same 22% shade over an opaque base, so it looks identical and the art stays behind it. Screenshot: mobile_390_signature_home_handicaps.png. |
| **#25**: drawer close was 18 px; drawer section labels and version line were 3.73:1; locked rows were 3.38:1 | The close button is 44x44. Labels and version line are 4.97:1 via the shared token. Locked rows are at least 4.5:1. All three are gated. |
| **#29 / CM contrast** | `.cm-empty .s` (#8a9a90, 3.34:1) now uses `--mut`. The Daylight role tag "Owner" was 2.51:1 and is fixed. The CM side labels (`.bm`, `.rl`) went from 4.13:1 to 4.97:1. The "Planned" chip colour is raised. All gated except "Planned", which no longer appears in the nav. |
| **Tap targets** | `.cm-hamb` (26 px), the CM top-bar ghost button (31 px), the bottom-nav tabs (39 px) and the panel link "Open Live Course →" (12 px) are now 44 px. Gated. |
| **Redundancy #2**: Overview repeated "Invite staff" / "View Live Course" three times | The header buttons are removed, so the action cards are the one place. The Live activity panel keeps its contextual "Open Live Course →" link, so Live Course is offered twice; this is left for review. |
| **Redundancy #3**: three staff destinations in the drawer | Already resolved by this slice. The golfer menu has no Outing dashboard and no Clubhouse board. Club members see one "Course management" entry plus "Course data admin", which is a separate platform data tool. |

### Tests after the merge (final build)

| Run | Result |
|---|---|
| Full suite `bash run_all_tests.sh` | **5462 passed, 0 failed, 130 suites green** |
| intelnav_routes (now includes the club Cup, private tournament and facility-scrub checks) | 86/0 |
| intelnav_unit | 42/0 |
| intelnav_app (now includes the premium-fix checks) | 77/0 |
| coursecomp_app | 174/0 |
| p5_pace | 105/0 |
| gs2_drawer_parity | 150/0 |
| gs2_drawer_overlay | 72/0 |
| b6_players | 30/0 |
| b7_history_nav | 20/0 |
| b9_account_friends | 26/0 |
| rshared2_invite | 72/0 |
| cup_hub | 101/0 |
| p4_leagues | 179/0 |
| tournament_t5 | 120/0 |
| tournament_t6 | 169/0 |

**Flaky suite.** One earlier full run had 1 failure in `b1_dclosure`, a WebSocket revision test with about 50 timed waits. It passed in 3 of 3 isolated reruns and in the clean full run above. This slice changes no revision or replay code.

**Failure injection (new checks):**
- Disabling the club-Cup projection fails 3 route checks.
- Breaking the shared `_ref` between the owned and shared Cup projections fails 2.

**Render timings after the merge** (ms):

| Page | Time |
|---|---|
| Live Course at 390 | 201–239 |
| Live Course at 1280 | 188–223 |
| Legacy `#/clubhouse` to Live | 292 |
| Home | 99–117 |

Nothing exceeded 300 ms in this run.

**New screenshots:**
- landscape_844x390_signature_cm_staff.png
- mobile_390_daylight_cm_overview.png
- mobile_390_signature_home_handicaps.png

PREMIUM_AUDIT #24 (the desktop golfer shell), #27 (Resume on Home) and #39 (unused `FullLogo`) are tagged INTEL-NAV but were not in this request. They are left open.

## Limitations

- **Identity coverage.** An everyday round carries identity only for its verified sharer (account plus seat key). An everyday round that unsigned guests share with no Cup overlap is never folded. That is correct, but it means de-dup relies on signed-in identity.
- **Cup team-ball slots** have no per-golfer identity. They fold only through `acct_` seats.
- **Tournament child rounds** beyond R8 are not loaded. Child rounds are seeded in the tests by creating DOs directly, not through the tournament UI.
- **Course data admin** is now visible in the menu only to club members. The worker gate on its endpoints is unchanged.
- **TV tracking numbers** are still keyed by code internally (tvreg). They are never displayed and the numbers are unchanged.
- **Object-level de-dup** is defence in depth and cannot be reached through the routes today (see M2).
- **Score-entry timing** reflects when scores reached the server, not when shots were played. It is labelled that way, not corrected.

## For review

### (a) Redundancies seen

- **Standalone Clubhouse screen vs CM Live Course + Clubhouse.** Removed in this slice.
- **Drawer account row vs Settings.** Removed in this slice.
- **CM Overview "on course" stats overlap the Live Course summary.** Candidate: Overview could link into Live rather than repeat counts.
- **OutingDash watch mode (cockpit) vs CM Outings > detail.** Both show the live outing. The builder is now embedded, but the cockpit still exists after creation. Candidate for COURSE-COMP to fold into the Outings detail.

### (b) Slow pages (navigation to meaningful content, ms; render_timings.json)

From the final run:
- Live Course at 390 px: 569 (signature), 411 (daylight).
- Legacy `#/clubhouse` to Live: 425, which includes the redirect, the CM bundle and the first board poll.
- Home in battery mode: 363.
- Live Course at 1280 px battery: 358.

Earlier runs measured 553 to 779 ms for Live at 1280. All other pages measured under 300 ms. No long tasks were recorded on any page. Live Course is slow mainly because of the first `/board` round trip (it loads the field across all sources) and the lazy CM chunk.

## Screenshots (this folder)

**Golfer menu (390 px):**
- mobile_390_signature_golfer_menu.png
- mobile_390_daylight_golfer_menu.png
- mobile_390_battery_golfer_menu.png
- mobile_390_signature_member_menu.png

**Golfer following an old link:**
- mobile_390_signature_golfer_old_clubhouse_link.png

**Live Course (390 and 1280 px, plus summary crops):**
- mobile_390_signature_live.png
- mobile_390_daylight_live.png
- desktop_1280_signature_live.png
- desktop_1280_daylight_live.png
- desktop_1280_battery_live.png
- the matching `*_live_summary.png` crops
- mobile_320_signature_live_summary_largetext.png

**Clubhouse board:**
- desktop_1280_signature_clubhouse.png
- desktop_1280_daylight_clubhouse.png
- desktop_1280_battery_clubhouse.png

**Builder:**
- desktop_1280_signature_builder.png
- mobile_390_daylight_builder.png

**Display link:**
- tv_1920_signature_display_link.png
