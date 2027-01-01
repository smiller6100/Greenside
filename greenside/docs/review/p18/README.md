# Package 18: course database, Clubhouse Intelligence and Operations

What was built after `4724b6d`, what was measured, and what is not done. Live since 2027-01-01 as `1b2814c`, except M6; no course was imported.
"Measured" means real clubs' cards against real OpenStreetMap maps. "In the app" means the built app with its real server on this machine, in Chromium. No iPhone and nobody at a course.

## Milestones

| | State |
|---|---|
| M1 unpublished data, corrections, first batches, more cards | Done. New batches are files for the owner, not in this public repository |
| M2 better placing of holes, real unmapped courses | Built and measured. Not reached: 75 % of any state. Not built: reading a club's routing diagram by software |
| M3 one Course Management, navigation, roles | Done: six places, eight roles |
| M4 Live Course, starter, ranger, pace | Live Course, starter and ranger done. Pace history unchanged |
| M5 Course Setup, superintendent, reports | Done |
| M6 event engagement, shot analytics | Three steps built, after the release candidate and not part of it (below). Shot maps for clubs not started |

## Package 18A: corrections before release

| Found on `33c0f48` | Now | Test: before, after |
|---|---|---|
| A staff member removed while an answer was being put together still got it: board, pairings, displays, reports, files | The role is read last, right before every club answer, in one place (`worker/lastRole.ts`). Not confirmed means refused. A viewer gets no exact position and no ranger's note, a golfer who stopped sharing is gone from the same answer | `p18a_access_test`: 23 of 59 fail, 59 pass |
| Today's pin or temporary green was kept by hole number and position only: a pin stayed after its green was drawn anew 30 m away; two holes with one number could take each other's | Each change belongs to one physical hole of one course, nine and drawing of the map. A pin must lie on its green. Doubtful or out of date: not shown. The published map is never written | `p18a_today_test` 44, `p18_today_app_test` 35 |
| The starter's and ranger's taps were stored for groups and holes that do not exist, twice when tapped twice or on two phones | Only real groups of this club's event, once; taking back is its own act and both stay on record | `p18a_field_test`: 18 of 30 fail, 30 pass |
| The report left out leagues and Cups, counted an event on the day it was made, and a round twice | Every event the club runs, on the day it was played, each once | `p18a_report_test`: leagues and Cups missing, 14 pass |

- **Upgrade and rollback:** data written by the live release `87bffc1`, this version on it, `87bffc1` again, then this one: nothing lost, and the live release gives a role it does not know (starter, ranger, superintendent) nothing at all (`p18_rollback_test`, 19).
- **Unpublished course data:** only a signed-in GS2 administrator gets it (`prepared_data_test`), and a built app holds none of it.

**How courses are counted has changed (18A).** Before, a course counted when it had as many holes on the map as on a card. That let in nine facilities with cards for more holes than are drawn, eighteen whose map numbers its holes otherwise than the card, and it left out clubs
with several courses of which each fits. Now every hole of every course on the card has to be its own hole on the map (`tools/courses/layouts.ts`), the card read twice with the same result. Checked on 330 real courses with known answers: 449 called whole, none wrong; 6,850 holes called
sure, 3 wrong. Recounted with the same cards: **440 (18.4 %)** against 391 (16.3 %) by the old rule.
A hole that says another course's name on the map is not taken for this one. Since then the count has also asked GS2's own check of the card, and that is the count used below: a card with no handicap or no par for a hole, or with two pars for one, is not complete.
And the last word is the app's: a course counts only when the real app opened every hole of it and showed it rightly. It keeps 33 maps back until a person has confirmed which drawn hole is which (Whistling Straits, Harborside, Edinburgh USA).
By that rule the cards of the start of 18A make **358**, not 391 or 440.

## Course data

**Unpublished data.** In `4724b6d` the prepared scorecards and lists were files of the app that anybody could open by address. Never live: `87bffc1` has none. Now the server gives them to a signed-in GS2 administrator only, a new batch is added as a
file without a release (Course Data Admin, Statewide Imports), and publishing stays its own step. What `4724b6d` and earlier commits put in the public repository is still there: that needs an owner's decision (below).

**Where the four states stand (18A, 2027-01-01).** Completed: the club's card read twice with the same result, accepted by GS2's own check with nothing left to ask, every hole of every course on it its own hole on the map at the length the card prints, and every hole opened rightly in the real app.

| | Courses | Whole map | Part of a map | Outline only | Card read twice | Card held | The memo's count | **Completed now** | Map to confirm | One answer on the card | A hole or nine to settle | Lacks only the card | Needed for 75 % |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Wisconsin | 486 | 171 | 125 | 190 | 185 | 16 | 97 | **93 (19.1 %)** | 3 | 19 | 16 | 116 | 365 |
| Michigan | 839 | 329 | 181 | 329 | 237 | 18 | 124 | **148 (17.6 %)** | 14 | 27 | 21 | 232 | 630 |
| Illinois | 608 | 244 | 150 | 214 | 174 | 32 | 99 | **117 (19.2 %)** | 8 | 16 | 22 | 175 | 456 |
| Minnesota | 462 | 173 | 168 | 121 | 156 | 16 | 71 | **87 (18.8 %)** | 8 | 27 | 17 | 134 | 347 |
| **All** | 2,395 | 917 | 624 | 854 | 752 | 82 | 391 | **445 (18.6 %)** | 33 | 89 | 76 | 657 | 1,798 |

"One answer on the card": 57 clubs print no handicaps, none for one of their tees, the same number twice, or do not say whose they are (each looked at again: nothing was missed by a reader), 32 print two pars for a hole, four no par somewhere. GS2 does not fill any of it in.

Approved by an administrator, published, checked on the ground: **0** in every state; nothing is imported without the owner. One course fewer than before: an Illinois outline is closed for good. Of 2,419 outlines 21 are a second drawing of a course and 3 are gone.

**Why the card is missing** on 374 courses whose every hole is drawn with no card at all (every one searched): 163 club sites refuse automatic reading (a person may open them), 96 show no card or only part of one, 35 are private or show it to members, 20 are gone or did not answer, 15 have no site of their
own, 45 another reason written beside the course. None of these is counted as "has no scorecard": that is for the club to say.

At `4724b6d` it was 347 (14.5 %), before Phase 3's cards 122 (5.1 %). Published: 0. Compared by an administrator: 0. Checked on the ground: 0. "Read twice" is software and is not a person's verification.
- **New batches:** 465 scorecards (Wisconsin 40, Michigan 173, Illinois 139, Minnesota 113), every one opened in the real app on this machine. **293 can be published together:** 219 with distances (17, 81, 71, 50) and 74 for scoring (3, 35, 18, 18); 172 wait for a person's answer.
  With the 163 of Package 17 that makes 456. They are four files the owner has, 464 courses: one card names no course and is left out. The server was asked to take all four, and did.
- **The way to 75 %: 1,353 more courses.** 33 wait for their map to be confirmed, 89 lack one answer on their card, 657 only the card, 76 a hole or a nine that a person settles, 35 one to three holes. With all of those it is 1,335; about 463 more need their holes placed in Build Course, or drawn on the map, and a card as well.
- **Measured throughput of the software's part:** 5.6 hours of reading (5.2 to find and read, 0.4 for the second, independent reading) gave 150 more cards and 87 more completed courses, 15 an hour. It is running dry: 150 cards came from every course that could be searched, and the last 41 courses gave six.
- **Measured administrator's part,** 16 real courses without hole lines, from Find course to ready to publish in the real app at 390 px (`tools/courses/finish_time.mjs`): ten got there with 12 to 27 taps, 1 to 16 questions and 4 to 9 seconds of waiting. Six did not: two have greens but no tees on the map,
  one has a hole that could not be placed, one card prints two pars for a hole, two cards give no handicap of its own to every hole. How long a person looks at each hole is NOT in it, nobody has done one yet, and none of the ten is counted as completed.
- 173 partly mapped courses now say which holes are left; 112 lack one.
- **18 courses number their holes otherwise than their card.** A person decides: River Falls; Lake Cora Hills, Garland Lodge, Indian Lake Hills, Rouge Park, Pine Knob, Pine Valley, Tanglewood; Salt Creek, Whisper Creek, Valley View, Willowhill, Lake Carroll,
  University Park; Perham Lakeside, Pine Beach West, Superior National at Lutsen, Vermillion Fairways.
- Mascoutin: the map calls its loops red, white and blue, as the club does; "Match all" assigns the three nines with one tap. Majestic Oaks: still no authority for its numbering (a reviewer's text only), so it stays scoring only.
- `pack.py` makes a batch file, `coverage.py` the table above, and the crawler reads a card whose file has any name and one told in words.

## Build Course

Tried on real clubs' cards and real maps whose holes were hidden from it: 123 courses used while building it, and 237 it had never seen (acceptance). "Certain" is what the software marks as sure; everything else waits for a person.

| Acceptance, 237 unseen courses, 4,014 holes | Right green | Right tee | Right way | Certain, and right | Whole course right | Seconds, median / longest |
|---|---|---|---|---|---|---|
| Greens and tees drawn, no hole lines: `4724b6d` | 89.0 % | 82.2 % | 76.5 % | 1,452 of 1,481 | 148 | 5.4 / 18.7 |
| now | 90.7 % | 83.8 % | 77.7 % | 1,481 of 1,515 | 156 | 7.3 / 26.9 |
| The same, and half of the fairways not drawn (harder): `4724b6d` | 68.3 % | 63.2 % | 49.8 % | 152 of 152 | 64 | 9.0 / 20.4 |
| now | 75.9 % | 70.0 % | 55.6 % | 115 of 118 | 92 | 21.5 / 41.8 |
| About six of ten hole lines drawn: `4724b6d` | 95.6 % | 87.3 % | 81.7 % | 1,006 of 1,008 | 203 | 4.6 / 7.9 |
| now | 96.1 % | 88.3 % | 81.7 % | 1,030 of 1,032 | 209 | 6.4 / 14.8 |

- The first acceptance run of the harder case called 17 wrong holes certain on four courses: a limit on what a hole far from any drawn fairway can cost also hid how badly the card fitted. It no longer counts towards being certain; placements are the same. The "certain" figures above are the second run on that set (17 wrong became 3); the times are the first, the second shared the machine with other tests.
- With hidden lines, 32 of the 34 holes that were certain and "wrong" are on five courses whose map numbers its holes otherwise than the card. There the software may be right and the map wrong.
- Each change by itself, on the 123 courses (greens right, whole courses right, without lines / harder case): as it was 89.7 %, 82 / 72.3 %, 39. More places per green and more rounds kept, ways with two bends, and that limit: 93.1 %, 94 / 80.0 %, 57.
  Without the limit 93.3 %, 92 / 76.8 %, 44. Fewer places and rounds 92.9 %, 93 / 78.9 %, 55. Other weights: no better. An exact optimiser (OR-Tools CP-SAT) was worse after two minutes than the search after four seconds, and is not used.
- **What it is unsure of is said apart:** its number, its tee, or its way. A tee with a clear lead is right 97 to 99 %, without one about 88 %; a way 95 to 99 % and 71 to 85 %.
- **The most telling question first.** On the 123 courses an administrator answers 6.3 questions a course instead of 10.2 before no hole is open. A first version needed 4.7 but called wrong holes certain on five courses, so it was made stricter: two now, one when every hole is looked at.
  These are answers given by software that knows the map, not a timed person.

**54 real courses whose map is not whole, with their clubs' own cards.** No truth is known for them, so nothing here is an accuracy.

| | Courses | All holes placed |
|---|---|---|
| Greens and tees, not one hole line | 13 | 12 |
| Lines without numbers | 7 | 4 |
| Some holes numbered | 34 | 9 |

- 25 courses came out whole: 396 holes, 230 of them certain, the typical course 3 questions (18 of 25 need four or fewer, seven need 5 to 17, three none), measured on average within 2 to 8 yards a hole of the card on 23 and 13 yards on two. 20 were placed in part, 9 have too few greens.
- Six were looked at as drawings: short walks from green to tee, few crossings, nines that end near the start. They are proposals. **None is counted as completed**: an administrator has to look at each against the picture, and nobody has.
- 36 more courses have a card and only an outline, 5 too little ground.

**Marked by standing there.** On a phone the map workspace offers "Mark here" for a tee, a green or one set's tee. It takes the best of several GPS readings, refuses one coarser than 9 yards or taken elsewhere, and keeps how good it was with the point until somebody moves
it. A few marked greens settle their holes for Build Course. GS2 administrators only; a club's own staff would need the map workspace first, which today they do not have. Never tried on a real course.

**Not done.** Reading a routing diagram by software: diagrams stay evidence a person looks at (copyright, `docs/COURSE_DATA_SOURCES.md`). Fewer false finds on the aerial photograph: about two places per green and ten per tee still come back, so a course with nothing on the map is
still only a set of proposals. Heights are shown for comparison only.

## Course Management

- **Six places:** Overview, Live Course, Events, Course Setup, Intelligence, Management. The Clubhouse board, the outings, tournaments, leagues and Cups lists, reports, staff and settings went into them; old links still open. On a phone four are in the bar and the rest in the menu.
- **Roles:** owner, administrator, manager, pro shop, starter, ranger, superintendent, viewer. Every right is checked on the server, and ends with the role. Three new staff roles see only what their work needs.
- **Live Course:** the starter's sheet in order, one tap sends a group off, a shotgun at once, one tap takes it back; the ranger notes, contacts and finishes a group without a phone. Nobody is said to be late before anything is known.
- **Course Setup, Today:** pins, temporary greens and tees, closed holes, carts, frost, a notice and tasks, each ending by itself. The published map and scorecard are never touched. Golfers see it on Hole View: distance to today's pin when it is set, and that it is.
- **Report:** a day, a week or a month; print or a spreadsheet file. A figure needs five timed rounds; what is missing is said; no golfer is named; golfers who did not use GS2 are said not to be in it.
- **Privacy corrected:** the reading role received exact GPS positions; it does not any more. Golfers past 200 were left out of the club's list; an ownership transfer could not be finished. Both work.
- Removed: a second course screen nobody could reach, a second live board, three lists of "groups out".

### M6, step by step

In the places that were there; no new screen in the menu, no new cost.

1. **Outings repeated and waiting lists:** Repeat on an outing makes it again, every week, two weeks or month, with its own settings and without its golfers. An outing's waiting list can fill an opening by itself, in order, and tells the golfer once.
2. **The report beside the days before:** the week beside the week before (a day beside the same weekday, a month beside the month), up to the same time while it is not over. How many golfers with an account came back, as a number and only from five up. The busiest day and hour. A repeated outing says how many more or fewer than last time. Totals only: nobody is named, and no golfer's rounds are shown.
3. **Who may join a league by its code:** open, ask first, or closed; a number of places; a waiting list that moves up by itself. In the league's Invite sheet and above its roster. A league that never used it is as before.

**Left of M4 to M6:** pace history against the evidence rule; shot maps, common landing areas and missed fairways for clubs. These need a golfer's own permission, asked for that purpose, off until given, and enough golfers that no one can be recognized; they stay unavailable until that is built and reviewed.

## What it costs to run

No new service, key, table migration or subscription. The server's file grew from 0.62 to 0.94 MB compressed because it holds the prepared data; golfers do not download any of it.

## Checks

Once each on the candidate: 290 server suites, 172 checks of the running app, accessibility (294 passed, no serious fault), premium design (10,800 passed), data engine (10 of 10), types. Six app checks and one server check failed at first. Three were real faults and are corrected:
the button for marking by GPS covered the map where a person taps; with wide letters the course today was cut and pushed the page past 320 px; a button in Live Course was 2 px too narrow. One was older: the Stats page jumped 26 px when the saved index was refreshed with a shorter date, which 1 January brought out; its row now keeps its height. The others
were checks that still expected the old menu or did not know the new route, and now do. The accessibility check opened three Course Management places and now opens five; the first look at Live Course found a button whose spoken name did not match, corrected. Everything that failed was run again alone and passed. The first run on GitHub (`0147d99`) then failed on that Stats row, whose cause was first taken for another, on a check that needed a file only the server suites make, and on a test that looked for the menu while the page was changing; all three are corrected.

**18A, release version `1b2814c`:** 18,134 server checks in 295 suites with every processor core busy, 172 app checks, both audits, data engine 10 of 10, GitHub green. Its first run on GitHub (`0779d45`) failed on two checks that depended on how fast the machine is; they and four
others like them were corrected in the checks alone: the app's code is that of `0779d45`. **M6 is not in it:** it stands after it on the branch, 174 app checks and both audits green.

## The owner decides

1. **Deployment: done** (`1b2814c`). M6 is a release of its own. `4724b6d` must not be deployed: it would make the prepared data public.
2. **The first import** of eight Wisconsin courses, on its own.
3. **The prepared data already in the public repository:** leave it (facts and links, no documents), keep new data in a private repository, or make this one private (GitHub then counts build minutes).
4. The seven licence questions in `docs/COURSE_DATA_SOURCES.md`, before any statewide import.
5. The 18 courses above, and the pars and handicaps still held.
