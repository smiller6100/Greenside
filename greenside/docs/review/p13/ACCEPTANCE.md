# GS2 Package 13: consolidated review package (for ChatGPT and the owner)

Development only. **Production is unchanged at `b9729a6`.** Nothing here was deployed. Every screen result is Chromium at
phone or desktop size; none is a physical iPhone or WebKit (WebKit is not available in this environment).

## 1. Revisions
| | |
|---|---|
| Candidate | branch `claude/cool-gates-flb7v7`; the exact revision is in the progress register |
| Production | `b9729a67344b7780b4a414a8039c4c68d24ce306` |
| Rollback target if released | `b9729a6` |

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
Run on 26 December 2026. The application is the one in `d1023c3`; later commits on the branch change only one test and these documents.

| Gate | Result | Revision |
|---|---|---|
| Every browser gate (90) | 33,557 passed, 0 failed | `d1023c3` |
| Full server regression, all processors busy | 13,699 passed, 1 failed across 248 runs. The failure was the test's own (section 9, `display_gap3`); corrected and rerun, 96 passed | `7571781` |
| Accessibility audit, now with Package 13 screens | 193 passed, 0 failed | `cddaef8` |
| Premium visual audit, now with Package 13 screens | 10,596 passed, 0 failed | `cddaef8` |
| Upgrade from live, rollback, forward again | 24 passed, 0 failed | in the regression |
| Friends and privacy by direct address | 109 passed, 0 failed | in the regression |
| Deploy privacy guard | passes | `7571781` |
| Types | no new errors (baseline 106 client, 19 server, unchanged) | `d1023c3` |

The server code is the same from `7571781` on; after it only screens, styles and tests changed. GitHub's own checks run the whole set again on
the pushed revision; their result is in the hand-off message, not claimed here. On `cddaef8` they passed except one check: `coursecomp` measured
a tournament row before its date and status had arrived. That was reproduced with a slowed answer (3 failures), then fixed by waiting for the row (0).

**Screens looked at by eye:** the caddie (light, dark, sideways, small phone), friends, privacy, planned rounds, invitations, club dashboard (phone and
desktop), personal and club tournament pages, outing join. Pictures of the caddie are in this folder.

## 9. Test expectations changed, and why
| Test | Change |
|---|---|
| `ux/premium_checks.mjs` (iPhone notch rule) | the map picture itself may run edge to edge, as it is meant to. Every control on it is still checked |
| `ux/ctx9_app_test.mjs` section 9 | inverted: it required the Course Management link the owner reported |
| Friends suites | asking back is no longer acceptance; six switches |
| `worker/p11_corpus_test.mjs` | replacing a card no longer demands written evidence. Correcting single values on a verified card keeps it verified; swapping the whole card without evidence still drops it. **Please review this rule** |
| Administrator gates | typed reasons removed where the action is routine; every action is still logged |
| `worker/b5_bag_test.mjs`, `worker/format_parity_test.mjs`, `ux/hole_parity_test.mjs` | the caddie replaced "nearest number": it compares where a shot finishes, keeps the driver on the tee, and is off in tournaments |
| `ux/p12r3_conflict_app_test.mjs` | one doubtful hole is held and the course is saved, instead of the whole course not being saved |
| `worker/display_gap3_test.mjs` | its "no code in the answer" check searched map coordinates too, so an all-digit code could match by chance. It now reads every name, value and key, and proves it finds a code |
| `worker/p12f_commercial_test.mjs` | a new round now looks up its map, so the null rate is measured on a fresh server |
| Tournament, dashboard and sandbox gates | staff pages use the club address; new overview wording |

## 10. Security and privacy
- Friendship is checked in each route; strangers, former friends and signed-out callers get one fixed refusal.
- Every account-card route was tested directly by address, not only through screens. New sharing switches start off after an upgrade.
- A plan link shows first names and answers to whoever holds it. Cancelling a link stops new openings, not people already in.
- Simulator cards are stored without the other golfers on the photo. The photo is not kept.

## 11. Cost and scale (assumptions stated; not a production measurement)
- **Weather:** one shared answer per course area every five minutes. 20 courses for 12 hours is about 2,900 answers a day however many golfers play.
  The National Weather Service charges nothing. The fallback allows 10,000 free calls a day, for **non-commercial** use only (owner decision 1).
- **Caddie calculations** run on the phone: no server cost.
- **Friends, invitations, plans, simulator rounds:** small rows in objects GS2 already uses; no polling was added.
- **Simulator photos:** the photo reader GS2 already uses; same limit of 40 scans in ten minutes. Its cost per scan was not measured.
- 20 courses and 400 golfers, and the mixed scenario, are **local simulations**.

## 12. Remaining risks
- No physical iPhone or WebKit check. Text, share sheet and calendar hand-offs depend on the phone.
- An ordinary round filed to a league afterwards was played with the caddie available. Only rounds started from the league are restricted.
- If released and rolled back: private things stay private and rounds are safe. The older version does not show the "estimate" mark on clubs, planned rounds
  or invitations, and ignores "don't let people find me".
- On the very smallest screens (320 px wide, first iPhone SE size) the caddie gives way to the distances when a satellite notice takes the space; at
  130% zoom the score bar is crowded there, as it is on the live version.
- Score and stat entry work offline; Edit round, players, contests and chat still do not queue offline.

## 13. iPhone checklist
`docs/review/p13/IPHONE_CHECKLIST.md` (11 steps, for after a release).

## 14. Rollback readiness
`worker/p13_upgrade_test.mjs` builds the exact live version and runs live, new, live, new on one set of data. A deployment needs the owner's explicit yes.

## 15. Owner decisions
1. **Weather fallback:** keep the free estimate service while GS2 is free, then pay for it (about $29 a month, to be confirmed) or switch it off (`WEATHER_MODEL=off`) before charging or showing adverts.
2. **Caddie in outings and Ryder Cups:** on, as casual golf. Say so if it should be off.
3. **Merrill Hills hole 17:** the club's 2026 card says par 5, GS2 says 4. Correct it from the scorecard page after release.
4. **Being found by exact username** starts on. It only lets someone send a request.

## 16. Production
Unchanged. No deployment, live-branch push, paid service, test site or disabled feature was activated.
