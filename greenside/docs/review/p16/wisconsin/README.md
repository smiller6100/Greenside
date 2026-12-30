# Wisconsin: survey, first ten courses, scorecard evidence (2026-12-30)

Nothing here is in the live GS2. No course, map or scorecard was written to production. Everything ran against a private copy on the development machine.
Map data (c) OpenStreetMap contributors, ODbL. Scorecard facts are from each club's own published card, with its link in `scorecards_batch_1.md`.

## 1. The survey
The survey engine that an administrator starts with "Read Wisconsin" (`worker/stateSurvey.ts`), run over the whole state. To spare the volunteer map servers the
ground was recorded first, in larger areas where they allowed it, then the engine read every course from that recording. The full list: `survey.csv`.

| | Courses |
|---|---|
| Golf courses found (outlines inside the state's own boundary) | 490 |
| Read | 490 |
| Not read (the public map servers were often busy; asked again until each one answered) | 0 |
| Every hole drawn (tee, green, number 1 to 9 or 1 to 18) | 169 |
| Part of the holes, or something contradictory | 131 |
| - of which nine holes fully drawn, but nothing says the course has nine: its scorecard settles it | 46 |
| Only the outline | 190 |
| Need mapping by a person (part + only the outline) | 321 |
| Complete scorecard on OpenStreetMap | 0: it never has yardages. 8 have par and stroke index for every hole |
| Scorecards prepared from the clubs' own cards | 19 |
| Still need a scorecard, before counting what GS2 already has | 471 |
| Unnamed outlines | 36 |
| Possible duplicates (same name within a kilometre) | 4 outlines |
| With a shape a person must look at | 3 |

**Already in GS2: not counted here.** That needs the live catalog, which this work does not read in bulk. The survey counts it by itself, course by course,
the first time an administrator opens Statewide Imports on the live site after a release.

Interrupted surveys go on where they stopped; one course is asked for at a time; a course nobody answered for is asked three times, then listed, never dropped.

## 2. The first ten courses
Each one was taken through the real app: found on OpenStreetMap, started, scorecard saved, map checked, published, found by a golfer, round started, Hole View opened.
"Lengths" compares the line drawn on the map with the printed yards of the tee it fits best.

| Course | Holes | Scorecard | Lengths: median difference, within 5%, within 10% | Playable |
|---|---|---|---|---|
| Monona Golf Course | 9 | 4 tees, ratings none that fit nine or 18 holes as printed | White: 3.2%, 7 of 9, 7 of 9 | yes |
| The Glen Golf Park | 9 | 4 tees, ratings saved | Sumac: 1.6%, 7 of 9, 9 of 9 | yes |
| Hayward Golf Club | 18 | 7 tees, ratings saved | Black: 0.8%, 17 of 18, 17 of 18 | yes |
| Washington County Golf Course | 18 | 5 tees, ratings saved | Black: 2.0%, 14 of 18, 17 of 18 | yes |
| Majestic Oaks at Lake Lawn Resort | 18 | 3 tees, ratings saved | Blue: 1.4%, 15 of 18, 16 of 18 | yes |
| Two Oaks North Golf Club | 18 | 4 tees, ratings saved | Black: 1.2%, 15 of 18, 17 of 18 | yes |
| Odana Hills Golf Course | 18 | 4 tees, ratings saved | Blue: 2.3%, 14 of 18, 17 of 18 | yes |
| Brown County Golf Course | 18 | 4 tees, ratings saved | White: 1.3%, 16 of 18, 18 of 18 | yes |
| Mee-Kwon Park Golf Course | 18 | 4 tees, ratings saved | White: 0.3%, 17 of 18, 18 of 18 | yes |
| Mascoutin Golf Club | 27 | 5 tees, ratings printed for pairs of nines only | Blue: 2.6%, 12 of 18, 17 of 18 | yes |

**In reserve, equally proven:**

| Course | Holes | Scorecard | Lengths | Playable |
|---|---|---|---|---|
| The Oaks Golf Course | 18 | 5 tees, ratings none printed | Scarlet: 1.0%, 17 of 18, 18 of 18 | yes |
| Bridges Golf Course | 18 | 5 tees, ratings saved | Blue: 3.2%, 10 of 18, 16 of 18 | yes |
| Peninsula State Park Golf Course | 18 | 4 tees, ratings saved | Blue: 3.0%, 11 of 18, 15 of 18 | yes |
| Reid Municipal Golf Course | 18 | 3 tees, ratings none printed | White: 1.5%, 15 of 18, 17 of 18 | yes |

**Rolling Meadows (27 holes) was one of the ten and is not ready.** Its red nine prints men's stroke index 2 on holes 1 and 8 and has no 7. GS2 refuses the card and nothing was guessed: the club must say which.
**Brighton Dale Links (45 holes)** has a complete card and map, but one GS2 course holds at most 36 holes. It goes in as its separate courses, which is the club's own way of printing it.

### What a person should look at

- **Monona Golf Course.** The card prints ratings for two loops (18 holes), not for nine; GS2 holds none rather than half of one. Holes 4 (215 drawn, 192 printed; it is the Blue tee's 215); 9 (154 drawn, 137 printed; it is the Blue tee's 158).
- **Hayward Golf Club.** The map says par 4 on hole 5, the card par 5. The card is used. Hole 8 (158 drawn, 186 printed; NOT explained).
- **Washington County Golf Course.** Hole 11 (355 drawn, 395 printed; NOT explained).
- **Majestic Oaks at Lake Lawn Resort.** OpenStreetMap still has the old numbering: its 1 to 5 are the card's 10 to 14 and the reverse. Renumbered by hand in the workspace, as a person would; then the lengths fit, except on 9 and 18. Hole 18: the map says par 4, the card par 5 (403 yards drawn, 463 printed): look at it. Holes 9 (353 drawn, 291 printed; NOT explained); 18 (403 drawn, 463 printed; it is the Red tee's 395).
- **Two Oaks North Golf Club.** Hole 18 (458 drawn, 514 printed; it is the Gold tee's 451).
- **Odana Hills Golf Course.** Hole 3 (370 drawn, 435 printed; it is the White tee's 373).
- **Mascoutin Golf Club.** Three nines, six ways to combine them. Each nine was linked to its loop on the map by hand, once. The map has 2 bunkers and one or two tee boxes a hole: Auto-generate has nothing more to bring, the rest is drawing. Red And White: 4 (158 drawn, 140 printed; it is the Gold tee's 154). White And Blue: 15 (136 drawn, 166 printed; it is the Green tee's 141); 16 (308 drawn, 348 printed; it is the Red tee's 315). Blue And Red: 4 (138 drawn, 197 printed; it is the Blue tee's 144); 6 (136 drawn, 176 printed; it is the Green tee's 141); 7 (308 drawn, 446 printed; it is the Red tee's 315); 11 (489 drawn, 557 printed; it is the Blue tee's 500); 16 (381 drawn, 426 printed; it is the White tee's 377); 18 (348 drawn, 415 printed; it is the Green tee's 345).
- **Bridges Golf Course.** Holes 1 (311 drawn, 354 printed; NOT explained); 16 (129 drawn, 176 printed; it is the White tee's 134).
- **Peninsula State Park Golf Course.** Holes 1 (429 drawn, 384 printed; NOT explained); 5 (390 drawn, 437 printed; it is the White tee's 390); 15 (106 drawn, 130 printed; it is the Gold tee's 105).
- **Reid Municipal Golf Course.** Hole 9 (294 drawn, 384 printed; it is the Red tee's 293).

23 holes differ by more than 10%. On 18 the drawn line is simply another tee's length; the other 5 need a look at the satellite picture before anyone verifies the map. No yardage was changed to fit a map or the reverse.

## 3. OpenGolfAPI against 19 independently checked cards

| | Result |
|---|---|
| Identity | 19 of 19 found by OpenStreetMap number and name |
| Number of holes | 0 of 15 right, 4 empty |
| Par, hole by hole | 119 right, 54 wrong, 151 empty |
| Stroke index | 58 right, 107 wrong, 141 empty |
| Yardages, tees | none for these courses; 1 of 488 Wisconsin rows has any |
| Licence | ODbL 1.0: free to use with credit, share-alike on a published database |

**Not a source of scorecards.** Useful as a lead: which course it is, its website and telephone. ([schema](https://github.com/opengolfapi/schema), [OpenStreetMap wiki](https://wiki.openstreetmap.org/wiki/User:Opengolfapi))

## 4. Scorecard batch 1
`scorecards_batch_1.md`: 19 facilities, 25 layouts, every hole and tee, for an independent second reading. A full batch is 25 courses: the other 6 need club sites this work environment may not open yet, or publish no readable card.
Sums were checked against every printed total. Two misprints, left as printed: Yahara Hills, Oak tees, back nine adds to 3,447 and prints 3,444; Rolling Meadows, red nine, as above.

## 5. The next states
The same button does Michigan, Illinois and Minnesota: the engine takes a state's ISO code, no course has code of its own. A further state is one line in `STATES`.
