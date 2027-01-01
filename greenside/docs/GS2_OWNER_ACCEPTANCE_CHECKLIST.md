# GS2 — Owner On-Device Acceptance Checklist

One consolidated physical-acceptance (PA) pass for the owner, grouped by journey. Do these on the **actual
iPhone** (Safari and the installed PWA). Physical acceptance is required for final completion but is not an
app-wide development blocker — new work continues in parallel.

- **Build under test (LIVE):** production `0c42f26` (Actions run 49841288988; rollback target `6031c64`; see
  `docs/GS2_DEPLOY_ROLLBACK.md`). Confirm before testing: open the app, hard-refresh (pull down) once so the latest
  build loads. (Reconciled 2026-12-16 by WS-LG: this line previously named `fcf7044`, the build Journeys A–F were
  first written for.)
- **Scope:** Journeys A–L are all in production `0c42f26` (A–F since `fcf7044` / `94b20ed`, which also added the
  handicap starting-index integrity work; G since `66f18bb`; H–L since `02dd0e4` / `6031c64`; OWNER-4 fixes in
  `0c42f26`). Journey M is on dev only and is **not deployed**.
- **How to record:** mark **P** (pass) or **F** (fail) in the Result column; add a note on any F.

---

## Journey A — First open, branding & appearance (R-PROC-1, GS2-B/C)
| # | Screen / path | Action | Expected | Req | Result |
|---|---------------|--------|----------|-----|--------|
| A1 | Home `#/` | Open the app | GS2 logo shows in the top bar; forest/ivory theme; no broken images | GS2-C | ☐ |
| A2 | Home `#/` | Read the setup form | Ivory raised buttons (Scan, Add golfers), lime for active/Start; text legible | GS2-C | ☐ |
| A3 | Menu → appearance (Account → Golf preferences, or appearance control) | Switch Signature → Daylight → Battery Saver | Each mode is legible; Battery is flat matte with no decorative gradients/glow | GS2-C | ☐ |
| A4 | Any screen, Battery Saver | Scroll / interact | No heavy animation; smooth; battery-friendly | GS2-C | ☐ |

## Journey B — Everyday golf navigation drawer (R-NAV-1, shared NavDrawer)
| # | Screen / path | Action | Expected | Req | Result |
|---|---------------|--------|----------|-----|--------|
| B1 | Home `#/` | Tap the top-bar menu button | Drawer slides in as an OVERLAY; the page behind does NOT move down | R-NAV-1 | ☐ |
| B2 | Drawer open | Try to scroll the page behind | Background does NOT scroll; only the drawer list scrolls if long | R-NAV-1 | ☐ |
| B3 | Drawer open | Tap outside the drawer (the dimmed area) | Drawer closes; you return to exactly where you were | R-NAV-1 | ☐ |
| B4 | Drawer open, scrolled page | Open while scrolled down, then close | On close, the page is at the same scroll position (no jump) | R-NAV-1 | ☐ |
| B5 | Drawer | Check grouping | MY GOLF / COMPETITIONS / MANAGEMENT sections; Friends is its own item | R-NAV-1 | ☐ |
| B6 | Installed PWA | Repeat B1–B3 | Same behavior; drawer respects the notch / home-indicator safe areas | R-NAV-1 | ☐ |

## Journey C — Course management drawer parity (shared NavDrawer, R-SHARED components)
| # | Screen / path | Action | Expected | Req | Result |
|---|---------------|--------|----------|-----|--------|
| C1 | Menu → Course management `#/org` | Open on the phone | A hamburger opens the same drawer style as the golf menu (forest, same rows/icons) | shared | ☐ |
| C2 | Course mgmt drawer | Open/close, tap outside | Overlays, locks background scroll, closes on outside tap — identical feel to golf | shared | ☐ |
| C3 | Course mgmt | Check labels | Says "GS2 Golf" / "Back to GS2 Golf" (no "GSS Golf") | branding | ☐ |
| C4 | Course mgmt on desktop/tablet (if available) | Widen the window | The menu becomes a persistent left sidebar (no hamburger) | shared | ☐ |

## Journey D — GPS & satellite hole view (R-SAT-1/2/3)
| # | Screen / path | Action | Expected | Req | Result |
|---|---------------|--------|----------|-----|--------|
| D1 | Start a round → hole view | Switch between holes | Map updates fast (no full-world flash / rebuild) | R-SAT-1 | ☐ |
| D2 | Hole view | Observe the map load | Loads centered on the hole; on failure shows a localized retry (not a world view) | R-SAT-2 | ☐ |
| D3 | Hole view | Drag the target marker | One big target yardage + remaining-to-green; no duplicated center-green number | R-SAT-3 | ☐ |
| D4 | Hole view | Compare target distance vs club advice | The dragged-target distance stays shown independent of My Bag club advice | R-SAT-3 | ☐ |

## Journey E — Account, History, Stats & handicap display (R-ACCT-1, R-HIST-1/2, R-HCP-1, R-IDENT-1)
| # | Screen / path | Action | Expected | Req | Result |
|---|---------------|--------|----------|-----|--------|
| E1 | Menu → Account `#/profile` | Open | Compact landing: display name + @username header; focused destinations; no endless form | R-ACCT-1 | ☐ |
| E2 | Account → Handicap | Open | Estimated index from your rounds + optional starting index; a real number (never NaN/0) | R-HCP-1 | ☐ |
| E3 | Account → Handicap, and Stats screen | Compare the handicap shown in both | The SAME value in Account and Stats | R-HCP-1 | ☐ |
| E4 | Menu → History `#/history` | Open | Each round on one consistent card; to-par only when par is reliable; correct played date | R-HIST-1/2 | ☐ |
| E5 | Menu → Friends `#/friends` | Open | Friends is its own screen (add by code, recent rounds, share code) | R-NAV-1 | ☐ |
| E6 | Account → Personal information | Change the display name, save | Name updates on golfer-facing screens; login/username unchanged | R-IDENT-1 | ☐ |

## Journey F — My Bag (R-NAV-1, R-PREF-1)
| # | Screen / path | Action | Expected | Req | Result |
|---|---------------|--------|----------|-----|--------|
| F1 | Menu → My Bag `#/bag` | Open | My Bag is its own screen; clubs/distances readable | R-NAV-1 | ☐ |
| F2 | My Bag / Account → Golf preferences | Change distance unit (yd ↔ m) | My Bag distances switch units consistently | R-PREF-1 | ☐ |
| F3 | On-course GPS/club-rec (known gap) | Note the unit on-course | KNOWN GAP: on-course GPS/club-rec still shows yards — not yet unit-aware (expected to fail; tracked R-PREF-1) | R-PREF-1 | ☐ |

---

## Known limitations to expect (not failures of this build)
- On-course GPS/club-rec displays are yards-only (F3) — tracked under R-PREF-1.
- Handicap starting-index add/remove integrity is **not in this build** (in review).
- Historical scorecard entry + course association and the full account subpage split are **not in this
  build** (in review, not deployed).

## Journey G — Owner UX requirements from iPhone testing (DEPLOYED since `66f18bb`; in production `0c42f26`)
These need a preview/deploy authorization before they can be tested on the phone. Mark P/F when available.
| # | Screen / path | Action | Expected | Req | Result |
|---|---------------|--------|----------|-----|--------|
| G1 | Round → Scorecard → Full Card | Open during a round with 3 golfers | Evergreen card, no white columns; Hole/Yds/Par/S.I. rows; handicap dots; rings = under par, boxes = over par; a written key under the card | R-SCARD-LIVE | ☐ |
| G2 | Same | Read the Totals table | Out / In / Gross / Net / ±Par / Thru; unfinished totals in italics with a sentence explaining them; finished golfer shows F | R-SCARD-LIVE-d | ☐ |
| G3 | Same | Tap a shortened name (e.g. "Alexan…") | The full name appears in a bar above the card; Done hides it | R-SCARD-LIVE-d | ☐ |
| G4 | Same | Tap one of your own empty cells (shows +) | The usual score sheet opens; set a score; Done; the card updates | R-SCARD-LIVE-b | ☐ |
| G5 | Outing round | Try to tap another golfer's cell | Not editable (read-only) | R-SCARD-LIVE-b | ☐ |
| G6 | Round top bar | Look at share / chat / settings | All three icons clearly visible in Signature, Daylight, Battery | R-SCARD-LIVE-c | ☐ |
| G7 | Ryder Cup → Scorecard | Open a match | Same card style; team colour bar beside each name; Match row (who won each hole) | R-SCARD-LIVE | ☐ |
| G8 | History → a round | Open details | Same card style as live play | R-SCARD-LIVE | ☐ |
| G9 | History → Add a past round → Enter by hand | Pick course, Full 18, a tee, a date | Card shows that tee's yardages + S.I.; caption shows course · tee · date | R-HIST-ENTRY-3 | ☐ |
| G10 | Same | Tap hole 1, type 4 5 3 1 0 2 4 … | Number keypad; each score jumps to the next hole; "10" is a two-digit score; "2" then "4" are two holes (not 24) | R-HIST-ENTRY-3a | ☐ |
| G11 | Same | Tap a filled hole and type a new number; tap another and Backspace | Replaces the score; Backspace leaves it blank (not 0/par) | R-HIST-ENTRY-3a | ☐ |
| G12 | Same | Type the 18th hole | Keyboard closes by itself; Out/In/Gross/±Par correct | R-HIST-ENTRY-3a | ☐ |
| G13 | Same | Save; then add the same round again | Saved to History; second time warns about a duplicate and asks Update/Save separate | R-HIST-ENTRY-3b | ☐ |
| G14 | Account → Handicap | After saving a complete 18 with par | The imported round now counts toward the estimate | R-HIST-ENTRY-3c | ☐ |
| G15 | Scan a card with an unclear digit | Review | Unclear box outlined yellow + explained; fixing it clears the outline | R-HIST-ENTRY-3b | ☐ |
| G16 | Menu → My Bag | Drag a club by its grip handle (left dots) | Row lifts, others make room; order kept after closing the app; scrolling the list never reorders | R-BAG-2 | ☐ |
| G17 | My Bag | Long bag: drag near the bottom edge | Page scrolls while dragging | R-BAG-2 | ☐ |
| G18 | My Bag → Edit on a club | Change name, loft, carry; Save | Same club updated (no delete/re-add); club tips + shot club list show the new name/carry right away; past shots keep their record | R-BAG-3 | ☐ |
| G19 | Edit → Remove from bag | Confirm prompt | "Keep club" cancels; "Remove" removes | R-BAG-3 | ☐ |
| G20 | All of the above | Switch Signature / Daylight / Battery | Everything legible in each | R-VQA-2 | ☐ |

## Journey H — One personal hole view everywhere (R-SHARED-1) — DEPLOYED 02dd0e4, **NOT ACCEPTED** (owner iPhone test 2026-12-16)
Owner observations: content "junk" below the Cup map (card-vs-map disclaimer, STATS FOR panel, second putts control,
fairway "n/a" on a par 3); bulky, unorganized top (Singles heading, big Nassau card, repeated 2–0, unlabelled Cup score,
separate Nassau row); hole info not prominent; Cup Scorecard tab not editable; wants putts + fairway when scoring from
any scorecard. **Corrected and deployed in `6031c64` — please re-test:**
- [ ] H0a Ryder Cup hole view looks like an everyday round: nothing below the map, no disclaimer.
- [ ] H0b Cup top: one compact header — your status, opponents, holes left, labelled Cup score; tap status for Nassau/teams/course.
- [ ] H0c Hole number, par, yardage, SI and your stroke dots are easy to read outdoors.
- [ ] H0d Cup Scorecard tab: tap a cell → editor opens; enter strokes, putts, fairway; it shows on the hole view and card.
- [ ] H0e Every scorecard (everyday Full Card, outing, tournament, past-round entry): tap a cell → same editor with putts + fairway (no fairway on par 3); Save & next works.
- [ ] H1 Ryder Cup singles, four-ball and foursomes hole view look and behave like an everyday round (panel, score dock, gear menu, shot tracking, club tip).
- [ ] H2 Match status reads correctly from your side (AS / n UP / n DOWN / Dormie / Won 3&2) and team scores are legible in all three appearances.
- [ ] H3 The map credits at the bottom are readable and nothing covers them (club tip, dock, overlays).
- [ ] H4 At the real Cup course, Hole 8: re-pick the course for an unlocked session; the card shows the intended tee's yardage and tee name; note where the map's tee marker sits and whether the "Card vs map" note appears.
- [ ] H5 With GPS on, distances switch to "From you" and the next-hole suggestion appears walking to the next tee.

## Journey I — Ryder Cup hub, journey and commissioner (WS-B; DEPLOYED `02dd0e4`; in production `0c42f26`)
- [ ] I1 Open a Cup you play in: at a glance — your team, your match, opponent, status and one Resume/Start button. Tap it, play a hole, go back: the hub reflects it.
- [ ] I2 Board readability in sun (Daylight) and on a dark Signature screen: team panels clearly distinct; confirmed vs projected points obvious.
- [ ] I3 Win a match / clinch the Cup: the celebration appears once and feels fun, not noisy; Battery Saver shows none.
- [ ] I4 As commissioner from a blank Cup: follow the next-step card through setup without hunting; start a session; correct a score after finalize (reason required) and see it in the audit trail.
- [ ] I5 Security spot-check: on a second phone you can watch but cannot take an account golfer's seat; a guest who lost their phone gets back in only via your recovery link.

## Journey J — Tournaments T0/T1 (WS-C; DEPLOYED `02dd0e4`; test-env only)
- [ ] J1 Organizer on a phone: Tournaments → New tournament → three decisions → Publish. Check the defaults (Net, 100%, card-off, foursomes 10 min apart).
- [ ] J2 Register as an account golfer and as a guest; check the guest wording.
- [ ] J3 Draw groups, check golfers in, start. Confirm that start is the moment rules and handicaps lock.
- [ ] J4 One tap to Start/Resume lands on your scorecard in the everyday round screen; play a few holes.
- [ ] J5 Leaderboard: to par, thru, "T" ties, your row, gross/net and flights; provisional vs official is obvious.
- [ ] J6 Finalize with an open card ("Record No card and finalize"); the round appears once in History.
- [ ] J7 Accept the storage choice (tournament record in its round's GolfRound object, indexed in Organization).

## Journey K — League integrity and match play (WS-D; DEPLOYED `02dd0e4` / `6031c64`)
- [ ] K1 Admin: Roster → a golfer → Create invite link; scan the QR on a second phone → "Join as …". Joining with the league code and the same name on a third phone is refused.
- [ ] K2 Score a foursome; one golfer submits → their own card counts; the others confirm "It's mine" on the league home.
- [ ] K3 Admin: Awaiting confirmation → Confirm / Reject / Confirm all; Finalize is refused while cards wait; after finalize, Substitutes/Delete are gone; Reopen asks for a reason.
- [ ] K4 After finalizing, change season points or a golfer's index → the final week's board is unchanged.
- [ ] K5 Remove a member who played → they stay in standings as "Former member"; restore them.
- [ ] K6 Match play season: set or auto-pair a week, file two cards → match status ("2 & 1") and points.
- [ ] K7 "Est." / "Prov." handicap tags and the card caption (index + rating/slope) in all three appearances.

## Journey L — Course intelligence and clubhouse TV (WS-F; DEPLOYED `02dd0e4`)
- [ ] L1 Clubhouse TV via the display link on a real TV: only tracking number, hole, thru, pace and delay-hole notes; numbers stay the same as groups join and leave.
- [ ] L2 Staff wording: "Confirmed" (measured), "Likely cause … confirm on course" (estimated), "Congestion … no single group is the cause", "Held up by … not the cause".
- [ ] L3 Reports: coverage banner, median round, playing vs waiting, hole-by-hole, recurring bottlenecks, ranger effect — numbers make sense for a real outing.
- [ ] L4 Accept random tracking numbers (not tee order) and the 36-hour reservation window.

## Journey M — Review package 4 (DEPLOYED `0866fa9`)
- [ ] M1 Cup four-ball on the iPhone: the top-right card is a 2×2 grid; each name is easy to tap with a thumb; the dock label says whose score you are entering.
- [ ] M2 Put the phone in airplane mode mid-hole, enter a score and putts, close the editor, switch holes, reload the app, then reconnect: the score arrives once, and "On this device" turns to "Saved".
- [ ] M3 Enter putts higher than strokes, or lower strokes below putts: the editor offers "Set putts to N" or "Clear putts", and nothing is lost.
- [ ] M4 Fairway "Missed (side unknown)" is available; Stats → Off the tee shows hit / left / right / unknown with "n=… par 4/5 holes".
- [ ] M5 Rotate the phone, pull the Safari toolbar up and down, open the keyboard in chat or a contest sheet: no dead band, nothing clipped, and the home bar doesn't cover the dock.
- [ ] M6 Commissioner: Seats & devices → reset a guest's link → the new QR works on a second phone; the old phone is signed out; the old link is refused.
- [ ] M7 Commissioner: create a Cup on one screen with "I'm playing too"; Balance by handicap; Pair the rest; finalize → setup locks.
- [ ] M8 Tournament organizer (test env): template → shotgun start → each group opens on its own starting hole; waitlist; substitution asks for a reason.
- [ ] M9 Tournament organizer: withdraw a golfer in round 2 → "change pending" then "confirmed at …"; that golfer can't post a score.
- [ ] M10 League admin: deleting a week or replacing a card asks for a reason; Week history shows it.
- [ ] M11 Ranger list: "Seen here" on a group; tags and legend read clearly; Reports never call estimates "measured".
- [ ] M12 Course admin: Tee boxes → confirm the White tee on Legends hole 8 → the golfer view shows "From White tee".
- [ ] M13 History: tournament titles are readable in Signature; a league-linked everyday round appears once.

## Journey N — Review package 5 (DEPLOYED `0866fa9`)
- [ ] N1 Cup offline: airplane mode, enter three Cup scores, then reconnect from the Home screen without opening the Cup. A "changes not sent" line appears on Home and clears once the scores land.
- [ ] N2 Cup account switch: queue a Cup score while offline, sign out and sign in as someone else, then reconnect. The score is held (listed, not sent) and never appears under the other account.
- [ ] N3 Cup two phones: both phones edit the same hole at the same time. The later phone shows "changed on another device" with Try again / Discard. Nothing is silently overwritten.
- [ ] N4 Putts vs strokes: enter 4 putts, then try to set strokes to 3. The editor offers "Set putts to 3 / Clear putts / Keep strokes", and nothing invalid is saved. Check in an everyday round and in the Cup.
- [ ] N5 Stats: a hole flagged "unresolved" (dashed red cell) is left out of GIR/putting until fixed. Stats shows how many holes were left out.
- [ ] N6 League filing: submit a card with a hole missing. The refusal names the golfer and hole; a commissioner can "File anyway" only with a reason.
- [ ] N7 Tournament (test club): a commissioner correction interrupted (close the app mid-save) shows "Correction not finished … Finish now"; finishing makes one correction, not two.
- [ ] N8 Tournament (test club): manual pairing board (swap / move / lock), shotgun Next wraps 18 → 1, match play bracket records a 5&4 result.
- [ ] N9 Spectator link: open the spectator link on a second phone; names show as initials. Revoke the link; the page shows "no longer available".
- [ ] N10 Live board: with several phones scoring, the leaderboard and the other phones update within about a second.
- [ ] N11 Courses: two courses with the same name at one club show their own maps. Renaming a course keeps its map.
- [ ] N12 Ryder Cup in Stats (needs `CUP_HISTORY=on`, off by default): singles/four-ball holes appear in Stats; foursomes/scramble appear in History only; handicap is unchanged.

## Journey O — Review package 7 / OWNER-5 (DEPLOYED `921e9b8`, dev `d9a13b8`)
- [ ] **O1 (O5-01):** Ryder Cup scoring banner on your iPhone: no text, score or name overlaps, in singles and four-ball, with a long name, in all three appearances, in landscape, and with Settings › Accessibility › Larger Text turned up.
- [ ] **O2 (O5-05):** open any hole in an everyday round, a Cup, a league and a tournament: the tee is at the bottom, the green at the top, a dogleg is fully in view, and the hole uses the full screen height.
- [ ] **O3 (O5-02/03):** as Cup creator you are "Lead commissioner"; add a second commissioner from a friend's account; they can change setup. Same for a league.
- [ ] **O4 (O5-04):** remove that co-commissioner: their phone loses commissioner tools straight away. You cannot remove the last commissioner. A commissioner cannot change a golfer's putts or fairways during play.
- [ ] **O5 (O5-06..11):** Course Management shows Events › Outings, Tournaments, Leagues, Ryder Cup. Staff create a club Ryder Cup there. A Cup you create as a golfer at that course does NOT appear as a club event.
- [ ] **O6 (O5-12..16):** while a private Cup or league is playing at the club, Live Course shows its groups' pace and progress (no names, no scores); each group counts once.
- [ ] **O7 (O5-17..22):** the golfer menu is exactly Everyday golf, Ryder Cup, Tournaments, Leagues, History, Stats, My Bag, Settings. No Outing or Clubhouse dashboard. An old clubhouse link lands in Course Management (staff) or is refused (golfer).
- [ ] **O8 (O5-23..27):** Stats › Off the tee: fairways hit, missed left, missed right, missed (side unknown), with counts and percentages and the most common miss; filters by date, course and format; par 3s not counted.
- [ ] **O9 (premium):** reopen a round you are playing: it opens on your next hole, not the leaderboard; reopen a round whose card you finished: it opens on the results (with "Submit to league" for a league round). Every button in the round is easy to hit with a thumb.
- [ ] **O10 (premium):** open a tournament round link without being entered: you get "I'm playing in this event" or "Watch", not the everyday join sheet.
- [ ] **O11 (spectators):** a spectator link updates live without refreshing; revoking it closes the page's live view.
- [ ] **O12 (feel):** move through Home, a round, History, Stats, Cup and Course Management; note anything that feels slow, cluttered, repeated or unpolished (photo + one line each).

## Reporting
Return the P/F marks (a photo of the list is fine). Any **F** becomes a tracked defect against its Req ID
for the next correction package. Re-test only changes, not every commit.

## Journey P — Package 9 / OWNER-6 (dev only, NOT DEPLOYED; test after a deploy you authorize)
Real-world tasks on your own iPhone, in Safari and in the installed GS2 app (PWA). Report: `docs/review/GS2_CONSOLIDATED_REVIEW_2026-12-19i.md`.
Before you start: open the app once on Wi-Fi; when "Update available" appears, tap it (never mid-round). Mark P or F; for any F, add a photo and one line.

**Look and feel**
- [ ] P1 Normal (Coastal): Settings › Appearance › Normal. Walk Home, a round, History, Stats, Leagues, Ryder Cup, Course Management. Everything reads clearly, nothing still looks green-and-cream, nothing feels cluttered or loud.
- [ ] P2 Dark (Apex): choose Dark and repeat P1 indoors at night. Text is easy to read; the status bar at the top is readable in the installed app.
- [ ] P3 Match system: choose Match system, then switch the iPhone between Light and Dark in Control Centre. GS2 follows straight away without reopening.
- [ ] P4 Low power: choose Low power and play two holes. The screen is black and calm, GPS distances and scoring work exactly as usual.
- [ ] P5 Sunlight: on the course in bright sun, read the hole distances, the score dock and the leaderboard in Normal.

**Leagues**
- [ ] P6 Create a personal league with a season from a start date to an end date, schedule weekly, course and tees set. The schedule fills itself (one week per Monday–Sunday) and you see a preview before you confirm. The start and end date fields do not overlap; the iPhone date picker opens and closes normally.
- [ ] P7 Edit the finishing points with the points editor (no comma typing). Add a place, pick a preset, and see the example of how a week feeds the standings.
- [ ] P8 On the league's Overview, the current week shows course, tees, holes and format. Tap **Start My Round**: the round opens on hole 1 at the right course and tees with no further setup. Close the app and reopen the league: it says **Resume My Round** and takes you back to the same round.
- [ ] P9 Play (or enter) the round to the end, tap **Submit my card**, then Submit. The week shows Submitted and the standings include your result. The round is in History and Stats.
- [ ] P10 On a second phone signed into a playing partner's league spot, tap Start My Round for the same week: it joins your group round, not a new one.

**Course Management vs your own lists**
- [ ] P11 In Course Management, create a club league. Go to Leagues › My leagues: the club league is NOT there.
- [ ] P12 Back in Course Management, open that league and tap **I'm playing too**. Now it appears in My leagues, and opened from there it shows the golfer view without organizer controls. Course Management still lets you run it.
- [ ] P13 Sign out and sign in as a different account on the same phone: that account has no organizer power over the club league and does not see it in its lists.

**Popups and getting out**
- [ ] P14 Start a group round with **Start & invite**. On "Invite your group", close it with the X: you are on the round, nothing scored. Repeat and close it with a swipe Back. Repeat with the phone turned sideways: the X is still visible and works.
- [ ] P15 From "Invite your group", tap **Back to Home**: the round is kept and Home offers Resume. Start another and tap **Cancel round**: it asks first; "Keep the round" changes nothing.
- [ ] P16 Every popup you meet today (course picker, add golfers, edit round, game picker, league sheets, Cup sheets, Stats info, score editor) has an X in the top-right corner that is easy to hit, and closing never starts, joins, submits or deletes anything. With the keyboard up (Add golfers, a reason box), the X and the main button stay reachable. Note any popup without one.
- [ ] P17 Open Edit round, change the format, then swipe Back: you are asked before your change is discarded.

**Your Ryder Cup — hole 9 at The Legends (Merrill Hills)**
- [ ] P18 As commissioner, open your Ryder Cup › Setup › Course & tees. It says "Par in doubt on hole 9". Tap Review, choose Par 3, type a reason, Apply correction. The line now reads "Card corrected · hole 9".
- [ ] P19 On a golfer's phone in that Cup, hole 9 now reads Par 3 · 170 yds, the one-tap score suggests 3, and there is no fairway control on that hole. Check the scorecard and any scores entered on hole 9 that may have been a "par" tap of 5.

**Fairways and Stats**
- [ ] P20 In a round, record one fairway missed left and one missed right (try one of them while the hole map is still loading), and some hits. End the round. Stats › Off the tee shows exactly Missed left 1 and Missed right 1, with the right number of hits; "Not tracked" counts only holes you left blank.
- [ ] P21 Open the same Stats on another device signed into your account: same numbers. A short (for example 8-hole) round is shown as partial and never as your best round.

**Games**
- [ ] P22 Start an everyday round: the setup shows Net, Gross and More formats. Tap More formats, search "quota", pick Quota in one tap, read its rules, add a Skins side game. The leaderboard has a Quota tab and a Skins tab.

**Loading and the installed app**
- [ ] P23 On the course on mobile data, open a round on Play: you see the GS2 loading mark briefly, then a usable hole (distances and score dock) before the satellite picture has fully arrived. Switch Leaderboard ↔ Play: the map comes back instantly where you left it. Note anything that feels slow.
- [ ] P24 Installed app (Home Screen icon): the icon and splash are the new navy GS2. Open it with no signal: Home and your current round still open; a score entered offline reaches the leaderboard when signal returns.
- [ ] P25 Course Management and the league Overview open without a flash of the wrong screen first.
