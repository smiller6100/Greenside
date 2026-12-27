# GS2 Package 13: consolidated review package (for ChatGPT and the owner)

**Released on 26 December 2026 as `6aa6d73`** (the content of `9c35dfa`), on the owner's word. The rest was written before the release, when production was `b9729a6`. Every screen result is Chromium at
phone or desktop size; none is a physical iPhone. One script also ran in Linux WebKit (section 17).

## 1. Revisions
| | |
|---|---|
| Candidate | branch `claude/cool-gates-flb7v7`; the exact revision is in the progress register |
| Production | `b9729a67344b7780b4a414a8039c4c68d24ce306` |
| Rollback if released | `b9729a6` with `tools/rollback/b9729a6-privacy.patch`, never bare (section 14) |

## 2 and 3. Owner-reported defects: cause, and why QA missed them
| Defect | Root cause | Why it was missed | Regression test |
|---|---|---|---|
| A friend was added without accepting | asking back someone who had already asked you counted as acceptance | a test expected exactly that | `worker/wsg_friends_test.mjs`, `ux/wsg_friends_app_test.mjs` |
| Correct course maps not shown | records with no recorded source counted as "no scorecard", so maps were withheld and never saved | tests stored every card as official | `worker/p13_realcatalog_test.mjs` (the real records) |
| Administrator map edits did not stick | an edit was treated as an automatic map and replaced | tests used only the verified path | `ux/p12f_workspace_journey_test.mjs`, `ux/p12r3_mapadmin_app_test.mjs` |
| Merrill Hills pars 8, 9, 16 (and 17 could not be corrected) | an old event's card had become the record; the editor opened only holes the check doubted | tests started from a correct card | `ux/p13_scorecard_app_test.mjs` |
| Personal Tournaments opened Course Management | the page drew club controls from the account's role; the earlier fix covered leagues and cups only | the gate that covered it asserted the wrong behaviour, and was never registered to run | `ux/p13_nav_app_test.mjs` (10 failures on the old code) |
| Privacy switches looked off when on | a style conflict | tests read the value, not the colour | `ux/wsg_friends_app_test.mjs` |

**Found by this package's own final checks, and fixed**
| Defect | Why it was missed | Now covered by |
|---|---|---|
| A screen reader read the caddie block, map markers and event rows wrongly | neither audit opened a Package 13 screen, or a mapped hole | both audits now open planned rounds, invitations, simulator entry and the caddie (14 states and 8 screens added) |
| An invited golfer was asked to join an outing without its name or course | the path had not been walked to the end | `ux/p13_play_app_test.mjs` section 10 |
| "Request sent" appeared before the list showed it | only visible on a busy machine | `ux/wsg_friends_app_test.mjs`, under load |
| On a phone turned sideways the caddie disappeared (a short map hid it) | the caddie was checked upright only | `ux/p13_caddie_app_test.mjs` section A2, the personal-screens gate sideways |
| Sign-up fields were 43 px, one caddie button 37 px at 320 px wide | same | the same two gates |

**QA changes from this (Workstream F).** Tests now include the real course records, not only tidy ones. Seven gates that existed
but never ran are registered. Every registered gate is kept away from the live site by a checked guard. The deploy safeguard now
checks the friendship rule in each route, not once per file.

## 4. Reused, not rebuilt
Shared hole view, distances and GPS policy; My Bag; History and the account store; course catalog and picker; Add golfers;
the scorecard photo reader; join codes and links; the club board, pace and competition reads; the existing Durable Objects.
No new object class, migration, package or paid service.

## 5 and 6. Requirement crosswalk
| Stream | State | Where it stands |
|---|---|---|
| A Mapping reliability | Done, one gap | 12 of 17 recorded real courses show a map, was 1; 5 are withheld for a real reason. A map with up to three doubtful holes is shown with those holes held. **Gap:** maps edited on the live site during the editor fault (24 to 25 December) are listed for a person to check; which ones is not known until release |
| B Scorecards | Done | every hole and tee editable in one table; a corrected card is offered to rounds already played, strokes untouched |
| C Canonical course data | Done | one record serves every format; conflicts are listed, not silently chosen |
| D Administrator simplicity | Done | what is wrong, what to do, and whether it worked, in plain words |
| E Written reasons | Done | course tools are one tap with an automatic who, when, before and after. Kept for final results, penalties, deletions with cards and entitlement overrides |
| F QA effectiveness | Done, one gap | see above. **Gap:** about 35 older browser tests remain unregistered |
| G Personal and club golf | Done, one gap | the address decides. **Gap:** "My tournaments" is still a per-device list |
| H Invitations | Done, one limit | friends, text, email, link, share sheet, QR and typed code for every event. **Limit:** a phone link cannot open the Home Screen app, so the page shows the code to type |
| I Smart Caddie | Done, two gaps | see section 7. **Gaps:** no slope (no reliable elevation source is connected) and no air pressure (its effect is within the model's error) |
| J Friends and privacy | Done | six switches, everything that shows golf starts off, last 15 rounds, scorecards only where allowed |
| K Invite to Play | Done, one limit | plan, answer (guests too), suggest, start once, same group again. **Limit:** reminders come from the phone calendar |
| L Club dashboard | Done, one gap | "Get Started" is gone; equal cards; live figures show a dash when unknown. **Gap:** Ryder Cups have no date in GS2, so they are not in Coming up |
| M Simulator golf | Done | photo, screenshot, hole by hole or total; choose your row; correct before saving; never in a handicap, outdoor record or course record |

## 7. Smart Caddie: what it does, and its limits
- **Says:** the real distance, what it plays like, one club and why. Safer and bolder choices only when a hazard makes them real.
- **Uses:** the golfer's carries and rolls, loft and club type, lie, wind and gusts, temperature, green depth, mapped water and bunkers.
- **Will not:** suggest a club when nothing is safe, treat unmapped ground as rough, or offer an estimated club as the bold play over water.
- **Weather:** the nearest National Weather Service station first, with its name, distance and real age. Stations report about hourly and some more
  often, so asking every five minutes does not make the wind five minutes old. Older than 75 minutes is not used. Otherwise an area estimate, labelled as one.
- **Competitions:** tournament and league-started rounds keep front, center and back; the club, plays-like number and reasons are off (Rule 4.3a).
- **Accuracy:** the wind and temperature effects are common rules of thumb. They have **not** been validated against measured shots, and the
  weather service has not been called from here: its answers were simulated in tests from its published format.

## 8. Results
Run on 26 December 2026 on the application in `cb75ac1`. The commits after it change four tests and the documents, nothing in the application.

| Gate | Result |
|---|---|
| Full server regression | 13,841 passed, 0 failed (252 suites) |
| Every browser gate (145; there were 90 before section 18) | 37,683 passed, 1 failed on `cb75ac1`. The failure was the test's own (`display_gap3_app`, section 9); corrected and rerun, 243 passed, 0 failed |
| Accessibility audit | 193 passed, 0 failed |
| Premium visual audit | 10,596 passed, 0 failed |
| Linux WebKit, run by hand | 113 passed, 0 failed |
| Upgrade, prepared rollback, forward again (privacy) | 23 passed, 0 failed, in the regression |
| Deploy privacy guard | passes |
| Types | no new errors (baseline 106 client, 19 server, unchanged) |

GitHub's own checks run the whole set again on the pushed revision; their result is in the hand-off message, not claimed here.

**Screens looked at by eye:** the caddie (light, dark, sideways, small phone), friends, privacy, planned rounds, invitations, club dashboard (phone and
desktop), personal and club tournament pages, outing join. Pictures of the caddie are in this folder.

## 9. Test expectations changed, and why
| Test | Change |
|---|---|
| `ux/premium_checks.mjs` (iPhone notch rule) | the map picture itself may run edge to edge, as it is meant to. Every control on it is still checked |
| `ux/ctx9_app_test.mjs` section 9 | inverted: it required the Course Management link the owner reported |
| Friends suites | asking back is no longer acceptance; six switches |
| `worker/p11_corpus_test.mjs` | replacing a card no longer demands written evidence, and is never verified by itself. Correcting one hole of a verified card keeps the rest verified and lists that hole as not confirmed (section 17, item 1) |
| `worker/p11_gate_test.mjs`, `worker/p3_catalog_routes_test.mjs`, `worker/p11_identity_test.mjs`, `ux/p13_scorecard_app_test.mjs` | "Mark verified" now has to say what was compared; the older verify address too |
| `worker/p13_play_test.mjs`, `ux/p13_play_app_test.mjs` | "maybe" no longer opens the round; guests read first names |
| Eleven league suites and four league gates | their stand-in league round is now started as competitive, which is what a counting round has to be. What an ordinary round does instead is tested in `worker/p13_compete_test.mjs` |
| `worker/format_parity_test.mjs` (tournament line) | "allow suggestions" sent with a tournament round is now ignored; it used to win. No screen ever offered it |
| `worker/gap4_test.mjs`, planned-round suites | the weather stand-in has the National Weather Service's shapes |
| Administrator gates | typed reasons removed where the action is routine; every action is still logged |
| `worker/b5_bag_test.mjs`, `worker/format_parity_test.mjs`, `ux/hole_parity_test.mjs` | the caddie replaced "nearest number": it compares where a shot finishes, keeps the driver on the tee, and is off in tournaments |
| `ux/hole_parity_test.mjs` | a round started as a league round shows distances only |
| `ux/p12r3_conflict_app_test.mjs` | one doubtful hole is held and the course is saved, instead of the whole course not being saved |
| `worker/display_gap3_test.mjs` | its "no code in the answer" check searched map coordinates too, so an all-digit code could match by chance. It now reads every name, value and key, and proves it finds a code |
| `ux/display_gap3_app_test.mjs` | same checks, read once the TV map's drawing matches its area. Recorded frame by frame at 3840x2160: for one frame after the live groups arrive the drawing is 1784 px high in a 1657 px area, then it follows. Failed once in six runs; it could not be made to fail on demand |
| `ux/owner_defects_app_test.mjs` | same checks; waits for the club picker. It skipped the picker when the club list had not arrived and then judged the owner's other club. Failed on GitHub at `1df124c`; with a list slowed by 3 seconds the old test fails the same way and the new one passes |
| `worker/p12f_commercial_test.mjs` | a new round now looks up its map, so the null rate is measured on a fresh server |
| Tournament, dashboard and sandbox gates | staff pages use the club address; new overview wording |

## 10. Security and privacy
- Friendship is checked in each route; strangers, former friends and signed-out callers get one fixed refusal.
- Every account-card route was tested directly by address, not only through screens. New sharing switches start off after an upgrade.
- A plan link shows first names and answers to whoever holds it, and nothing once the plan is cancelled or its holder was taken off (section 17, item 2).
- Simulator cards are stored without the other golfers on the photo. The photo is not kept.

## 11. Cost and scale (assumptions stated; not a production measurement)
- **Weather:** one shared answer per course area every five minutes. 20 courses for 12 hours is about 2,900 answers a day however many golfers play.
  The National Weather Service charges nothing and is the only source. The Open-Meteo fallback is switched off.
- **Caddie calculations** run on the phone: no server cost.
- **Friends, invitations, plans, simulator rounds:** small rows in objects GS2 already uses; no polling was added.
- **Simulator photos:** the photo reader GS2 already uses; same limit of 40 scans in ten minutes. Its cost per scan was not measured.
- 20 courses and 400 golfers, and the mixed scenario, are **local simulations**.

## 12. Remaining risks
- No physical iPhone check. The WebKit run in section 17 is Linux WebKit, not Safari on a phone. Text, share sheet and calendar hand-offs depend on the phone.
- Photo reading has never been tried on a real photo here: the pictures are made up and the reader is a stand-in. The app calls it experimental.
- The caddie's numbers have not been compared with measured shots. Weather covers the United States only; elsewhere the golfer sets the wind by hand.
- "Competitive" switches GS2's own suggestions off. It cannot stop a golfer using another app or another phone.
- If released and rolled back **with the prepared patch**: every privacy choice holds. The older version does not show the "estimate" mark on clubs, planned
  rounds or invitations. Bare `b9729a6` must not be used: it would make golfers who switched "find me" off findable again.
- On the very smallest screens (320 px wide, first iPhone SE size) the caddie gives way to the distances when a satellite notice takes the space; at
  130% zoom the score bar is crowded there, as it is on the live version.
- Score and stat entry work offline; Edit round, players, contests and chat still do not queue offline.

## 13. iPhone checklist
`docs/review/p13/IPHONE_CHECKLIST.md` (11 steps, for after a release).

## 14. Rollback readiness
**The rollback is `b9729a6` plus `tools/rollback/b9729a6-privacy.patch`, never bare `b9729a6`.** The patch only reads the newer "find me" choice and keeps a waiting
league card with the commissioner. It is a file here, not a branch, so nothing can deploy it by accident.
1. `bash tools/rollback/build.sh <empty folder>` writes the patched source and runs the privacy guard on it.
2. In that folder run `run_all_tests.sh`; it includes the patch's own test.
3. Only with the owner's explicit yes: commit that tree with the live branch's tip as first parent and push it. Never force-push.
4. Forward again: promote the newer version the same way. No data step in either direction.

`worker/p13_rollback_test.mjs` does this on one set of data: live version, this version with every privacy choice changed, bare `b9729a6` (shows the leak), patched
rollback, this version again. `worker/p13_upgrade_test.mjs` covers rounds and events.

## 15. Owner decisions
1. **Merrill Hills hole 17:** the club's 2026 card says par 5, GS2 says 4. Correct it from the scorecard page after release.
2. **Being found by exact username** starts on. It only lets someone send a request.
3. **The caddie in casual outings and Ryder Cups** stays on. In leagues it is off until the commissioner allows it.

## 16. Production
Unchanged. No deployment, live-branch push, paid service, test site or disabled feature was activated.

## 17. Closeout after the review of `15644a1`
| Item | What changed | Proof |
|---|---|---|
| 1. Scorecard verification | "Verified" now means a person compared it. Mark verified asks one question, no typing. A corrected hole is listed as not confirmed and the rest stays verified. More than three such holes (counted over all saves), a new unit, a replaced card or a restored one ends it. The older verify address uses the same check | `worker/p13_corrected_test.mjs` C, `ux/p13_scorecard_app_test.mjs` D |
| 2. Invitations | Link holders read first names. A cancelled plan says only that. Scoring codes go to people who said "in" to the plan as it stands, never to a link opened after the start. Someone taken off cannot return by the link. On a shared phone nobody is taken for the last golfer | `worker/p13_play_test.mjs` P |
| 3. Competitive rounds | A golfer can start a round as competitive; it cannot be changed later. League rounds are distances only unless the commissioner allows suggestions. An ordinary round filed to such a league waits for the commissioner's yes, also when the commissioner files it, and stays marked. Playing ahead and makeup still work | `worker/p13_compete_test.mjs`, `ux/p13_compete_app_test.mjs` |
| 4. Weather | National Weather Service only. A reading must be under 45 minutes old and within 12 miles, otherwise its forecast for this hour is used and called an estimate. Old reports are shown as not used, with one tap to use them. Wind by hand always works | `worker/p13_caddie_test.mjs` F, and the live check below |
| 5. Photo reading | Called experimental on every screen that offers it; manual entry comes first for simulator rounds. No simulator brand is claimed as supported | `ux/sim_app_test.mjs` |
| 6. Rollback | Section 14 | `worker/p13_rollback_test.mjs` |
| 7. WebKit | The built app was driven through sign up, friend requests, a live round, the map, a planned round and its guest link, simulator entry, dark and light, a scorecard correction and a round without signal, in WebKitGTK 2.52.6 on Linux. No WebKit-only fault. It showed one layout fault that Chromium has too: at 375 px "Putts" was drawn over the score's + button, and on a par 3 "Score" was cut short. Fixed and now checked | `ux/webkit_smoke.mjs` (run by hand; needs `webkit2gtk-driver` and `xvfb`), `ux/gap1_holeview_app_test.mjs` 6 |

**What the WebKit run is not:** Safari, or an iPhone. It says nothing about touch, the iOS keyboard, the notch, Safari's moving toolbars, iOS date and list pickers, the camera, the share sheet,
Apple's fonts, storage being cleared by iOS, or distances from a live position. Those need the owner's phone.

**Live weather check, 26 December 2026** (read only, asked of the real National Weather Service with this code): 17 of 17 places in the United States answered, in 0.7 to 2.1 seconds.
7 were station readings within 12 miles; 10 were the forecast for the hour, shown as an estimate. All 17 had a forecast for a planned round. Scotland had none, as expected.
This shows the service answers and is read correctly. It says nothing about how close a report is to the wind on a hole.

## 18. Browser tests that were outside the release gates
All 35 were read, run, and registered. None was obsolete or a copy of another; overlap was judged from their check texts, and only `b5_mybag` and `mybag_dnd_edit` were compared
closely. A search by content found 19 more browser scripts (13 under other names, 6 in the app's root folder); they are registered too. No check was removed or loosened to get a pass.

**It found three real faults, all on the live site too, all fixed here:**
| Fault | Effect | Cause | Proof |
|---|---|---|---|
| Ryder Cup changes lost while a course is checked | golfers the commissioner was told were added, or a new name, disappeared | the Cup saved the copy it had read before waiting for the course catalog | `worker/p13_cuprace_test.mjs`: on the old code 23 of 24 Cups lost golfers when the course came first; now 0 of 48. The other places that wait for another service were read; they read the state after the wait |
| Handicap not saved, with no message | for a golfer given a seat before a scoring pass | looked the golfer up by the pass only | `ux/a2d_browser_test.mjs`; the screen now also says when nothing was saved |
| Score controls on top of each other | 320 px phones; phones held sideways in a Ryder Cup, where + lay under the fairway arrow | the row was narrower than its controls | `ux/owner5_hole_app_test.mjs`, now also at 667x375 and 740x360 |

| Tests | Decision |
|---|---|
| b1_completion, b1_journey, b2_desktop_keyboard, b2_history_journey, b2_offline_conflict, b3_account_sync, b3_entry, b3_qr_join, b3_selection, b5_import, b5_mybag, b6_players, b7_history_nav, b8_import_course, b9_account_friends, cupops_recovery, design9_appearance, games9_app, gs2_drawer_overlay, gs2_row_visibility, intel8_app, lgdash9_app, load9_app, mybag_dnd_edit, p10a_account_gate, p5_pace, scorecard_visual, sv2_correction_app | registered; checks unchanged |
| lgcid_readiness_app | registered; its league round is now started as competitive |
| b4_hole_experience, rshared_hole_experience | registered; the made-up greens now match the card, because a map that disagrees with its card is withheld |
| cup_commish | registered; the course is sent as a custom scorecard, and a fixed wait became a wait for the stored result |
| intelnav_app | registered; new menu label; "large text" is now 2x (nested sizes made it 3x); one check moved to 844x520, with new ones for the phone layout |
| owner5_hole_app | registered; the made-up map is marked as checked by a person |
| tournament | registered; courses are in the catalog, the Start and Finalize question is answered, organizer pages use the club's address |
| b2_group_shots, b3_journeys_measure, gs2_drawer_parity, gs2_leaderboard_smoke, gs2_rendered_contrast, integrity3_gate_shots, p0_tour_shots, load9_shots, perf8_shots, tour7_shots, tournament_t3_shots, whs8_shots, walkthrough | also found, registered, brought up to date where a screen or rule had changed |
| a1, a2b, a2c, a2d, a2d_r2 (`_browser_test`), a2e_outing_screens | also found in the root folder; moved to `ux/` and registered |
| `ux/p12f_imagery_live_check.mjs`, `ux/webkit_smoke.mjs` | listed as run by hand, with the reason: one needs real map servers, the other needs WebKit installed |

**So it cannot happen again:** `ux/registry_static_test.mjs`, in the server regression, fails when any file that drives a browser is neither registered nor listed in `ux/gate_exceptions.json` with a
status and a reason. It finds them by name and by content, also in `worker/`, `tools/`, `scripts/` and the root folder. GitHub's checks take their list from the same registry, and fail if a
registered gate did not run exactly once.

**Gaps that remain:** some older tests still wait a fixed time, which a slower machine may not honour; `ux/load9_bench.mjs` and `ux/perf8_bench.mjs` measure and give no verdict.
