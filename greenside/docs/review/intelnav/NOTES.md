# INTEL-NAV: unified course intelligence (O5-12..O5-16) and navigation cleanup (O5-17..O5-22)

Status: committed in worktree eae331e (implementation; this NOTES status line follows in the next commit); not merged/deployed.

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
