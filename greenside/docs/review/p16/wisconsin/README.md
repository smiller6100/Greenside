# Wisconsin: survey, first import, scorecard evidence (2026-12-30)

Nothing here is in the live GS2. No course, map or scorecard was written to production. Everything ran against a private copy on the development machine.
Map data (c) OpenStreetMap contributors, ODbL. Scorecard facts are from each club's own published card, with its link in `scorecards_batch_1.md` to `_3.md`.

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
| Scorecards prepared from the clubs' own cards | 53 facilities, 58 courses |
| Still need a scorecard, before counting what GS2 already has | 437 |
| Unnamed outlines | 36 |
| Possible duplicates (same name within a kilometre) | 4 outlines |
| With a shape a person must look at | 3 |

**Already in GS2: not counted here.** That needs the live catalog, which this work does not read in bulk. The survey counts it by itself, course by course,
the first time an administrator opens Statewide Imports on the live site after a release.

Interrupted surveys go on where they stopped; one course is asked for at a time; a course nobody answered for is asked three times, then listed, never dropped.

### In the four words GS2 uses
Discovered 490. Mapped 169 (every hole drawn on OpenStreetMap). Playable, prepared and not imported: 50 whole scorecards. Verified by a person: 0.
Map and scorecard are counted apart: a whole scorecard can be scored without a map, and a whole map without a scorecard is not playable.

### Mapping left for people
190 courses have only an outline: 9 or 18 holes to draw. 131 are drawn in part: 60 have 18 or more holes with something missing or contradictory, 56 have 9 to 17, 15 have fewer.
In 46 of the 131 nine holes are whole and only the scorecard is missing. Statewide Imports puts played courses first, then what is nearest to done.

## 2. The first import: prepared, not run
In the app: Course Data Admin, Statewide Imports, Prepared scorecards. Each row says what adding it would do now; the server decides again when it writes, and only what was on the screen can be approved.

**Proposed for the first production import** (its own decision of the owner, after the release):

| | Course | Scorecard | On the course |
|---|---|---|---|
| 1 | Odana Hills | whole | Hole View with distances on 18 holes, 16 yards from the card on average |
| 2 | Two Oaks North | whole | 18 holes, 25 yards |
| 3 | Monona | whole, nine holes | 9 holes, 12 yards |
| 4 | Mee-Kwon Park | whole, no ratings | 18 holes, 6 yards |
| 5 | The Glen | hole 5 is 4/5 for Sumac and Pine: the golfer picks | 9 holes, 45 yards: the map starts at the back tee |
| 6 | Washington County | whole | 18 holes, 26 yards |
| 7 | Mascoutin | whole, three nines | Scoring. No distances until a person links the nines |
| 8 | Majestic Oaks | whole | Scoring. No distances until a person corrects the map's numbers |

These eight cards were read twice by software from the clubs' own documents, the second time without seeing the first: no difference. Hayward (18: par 4 or 5) and Brown County (2: par 5 or 4) wait for one answer each and are not in the import.
A difference between card and map is mostly the tee: the map measures from one tee, the card from another.

**Why Mascoutin and Majestic Oaks have no distances.** Mascoutin: 27 holes are drawn with numbers 1 to 9 three times and no nine named. By the ground, Red 1 and White 1 start and Red 9 and White 9 end at the clubhouse, and Blue lies on both sides of County A; that is a likely answer, not a proof.
Majestic Oaks: by length the map's 1 to 5 are the card's 10 to 14 and the other way round, but 9 and 18 fit neither way. A person settles both in the workspace, once. GS2 does not guess.

**All 58 prepared courses**, added on a private copy, found by a golfer, a round started, and every hole opened in the real app (909 holes, Chromium, map data only, no phone):

| Course | Result |
|---|---|
| Odana Hills Golf Course | Distances on all 18 holes, 16 yards from the card on average, 65 at most |
| Two Oaks North Golf Club | Distances on all 18 holes, 25 yards from the card on average, 67 at most |
| Monona Golf Course | Distances on all 9 holes, 12 yards from the card on average, 30 at most |
| Mee-Kwon Park Golf Course | Distances on all 18 holes, 6 yards from the card on average, 27 at most |
| The Glen Golf Park | Distances on all 9 holes, 45 yards from the card on average, 90 at most |
| Hayward Golf Club | Not published: the par of one hole must be chosen |
| Washington County Golf Course | Distances on all 18 holes, 26 yards from the card on average, 48 at most |
| Brown County Golf Course | Not published: the par of one hole must be chosen |
| Mascoutin Golf Club | Scoring on 18 holes; distances withheld, the map does not fit or is not finished |
| Majestic Oaks at Lake Lawn Resort | Scoring on 18 holes; distances withheld, the map does not fit or is not finished |
| Bridges Golf Course | Distances on all 18 holes, 33 yards from the card on average, 75 at most |
| Brighton Dale Links — White Birch | Distances on all 18 holes, 12 yards from the card on average, 42 at most |
| Brighton Dale Links — Blue Spruce | Distances on all 18 holes, 20 yards from the card on average, 70 at most |
| Brighton Dale Links — Red Pine | Scoring on 9 holes; distances withheld, the map does not fit or is not finished |
| Hawthorne Hills Golf Course | Scoring on 18 holes; distances withheld, the map does not fit or is not finished |
| Peninsula State Park Golf Course | Distances on all 18 holes, 22 yards from the card on average, 67 at most |
| Reid Municipal Golf Course | Distances on all 18 holes, 23 yards from the card on average, 78 at most |
| Rolling Meadows Golf Course | Not added: the handicap row prints 2 twice and no 7 |
| The Oaks Golf Course | Distances on all 18 holes, 30 yards from the card on average, 80 at most |
| The Rock Golf Club | Scoring on 18 holes; distances withheld, the map does not fit or is not finished |
| Yahara Hills Golf Course | Distances on all 18 holes, 26 yards from the card on average, 100 at most |
| Erin Hills | Distances on all 18 holes, 56 yards from the card on average, 110 at most |
| University Ridge Golf Course | Distances on all 18 holes, 38 yards from the card on average, 105 at most |
| Turtleback Golf Course | Distances on all 18 holes, 33 yards from the card on average, 104 at most |
| Brown Deer Park Golf Course | Distances on all 18 holes, 15 yards from the card on average, 75 at most |
| Dretzka Park Golf Course | Distances on all 18 holes, 38 yards from the card on average, 93 at most |
| Oakwood Park Golf Course | Distances on all 18 holes, 29 yards from the card on average, 58 at most |
| Hansen Park Golf Course | Distances on all 18 holes, 6 yards from the card on average, 19 at most |
| Whitnall Park Golf Course | Distances on all 18 holes, 15 yards from the card on average, 104 at most |
| Glen Erin Golf Club | Distances on all 18 holes, 20 yards from the card on average, 36 at most |
| Ledgeview Golf Course | Distances on all 18 holes, 6 yards from the card on average, 22 at most |
| Petrifying Springs Golf Course | Distances on all 18 holes, 10 yards from the card on average, 31 at most |
| The Meadows of Six Mile Creek Golf Course | Distances on all 18 holes, 33 yards from the card on average, 78 at most |
| Wild Rock Golf Club at The Wilderness | Distances on all 18 holes, 25 yards from the card on average, 46 at most |
| The Bog | Distances on all 18 holes, 29 yards from the card on average, 68 at most |
| Edgewood Golf Course — Oaks | Distances on all 18 holes, 13 yards from the card on average, 34 at most |
| Edgewood Golf Course — Pines | Scoring on 18 holes; distances withheld, the map does not fit or is not finished |
| Pewaukee Golf Club | Scoring on 18 holes; distances withheld, the map does not fit or is not finished |
| Brookfield Hills Golf Course | Distances on all 18 holes, 21 yards from the card on average, 85 at most |
| Broadlands Golf Club | Distances on all 18 holes, 40 yards from the card on average, 97 at most |
| Deertrak Golf Club | Distances on all 18 holes, 20 yards from the card on average, 95 at most |
| Hartford Golf Club | Distances on all 18 holes, 24 yards from the card on average, 91 at most |
| Johnson Park Golf Course | Distances on all 18 holes, 21 yards from the card on average, 69 at most |
| Eagle Springs Golf Resort | Distances on all 9 holes, 10 yards from the card on average, 41 at most |
| Bristol Oaks Golf Club | Scoring on 18 holes; distances withheld, the map does not fit or is not finished |
| Trappers Turn Golf Club | Scoring on 18 holes; distances withheld, the map does not fit or is not finished |
| Kestrel Ridge Golf Club | Distances on all 18 holes, 10 yards from the card on average, 66 at most |
| Horicon Hills Golf Club | Distances on all 18 holes, 16 yards from the card on average, 70 at most |
| New Berlin Hills Golf Course | Scoring on 18 holes; distances withheld, the map does not fit or is not finished |
| Western Lakes Golf Course | Distances on all 18 holes, 11 yards from the card on average, 52 at most |
| Fire Ridge Golf Club | Distances on all 18 holes, 22 yards from the card on average, 45 at most |
| Muskego Lakes Country Club | Scoring on 18 holes; distances withheld, the map does not fit or is not finished |
| Kettle Hills Golf Course — Ponds/Woods | Distances on all 18 holes, 21 yards from the card on average, 49 at most |
| Kettle Hills Golf Course — Valley | Distances on all 18 holes, 19 yards from the card on average, 112 at most |
| Kettle Hills Golf Course — Rolling | Distances on all 9 holes, 13 yards from the card on average, 51 at most |
| Warnimont Park Golf Course | Scoring on 18 holes; distances withheld, the map does not fit or is not finished |
| Songbird Hills Golf Club | Not added: the club prints no handicap row |
| Mid Vallee Golf Course | Not added: the club prints no handicap row |

41 play with distances, 12 can be scored and say that distances are withheld, 5 are not added until somebody answers.

**Safety.** Adding twice changes nothing. A verified scorecard is kept even when asked otherwise. A different one is shown value by value and replaced only when chosen; what changed after the preview must be looked at again. Saved maps are not touched.
Undo takes back what this added, as long as nobody changed it since; a course is archived, never deleted, and rounds keep the scorecard they were played on.
**Against the live catalog** (19 ordinary searches on 2026-12-30, read only): none of the first 19 facilities was a GS2 course. The others have not been compared; the preview does it.

## 3. What the clubs' cards say, and what is open

| Course | On the card | In GS2 | Still open |
|---|---|---|---|
| Hayward | Hole 4 is par 5 and hole 5 par 4 (an earlier version of this report had hole 5 wrong: my reading error, not the card's). Second handicap row belongs to White/Gold, Gold, Red, Red/Green | As printed | 18: par 4 or 5. Hole 8: White is 147 and Blue 174; 157 is White on hole 3. The drawn 158 lies between the two tees, so the line starts between boxes |
| Mee-Kwon | Gold and Red have their own handicap row | Both rows; no rating | The page (Blue 70.8/122) and the 2025 coaches' guide (71.4/124) differ: ask the club |
| The Glen | Hole 5 is 4/5 for Sumac and Pine (32/33); Lake and Oak 32 | Each tee its own par | Nothing: the golfer picks |
| Brown County | Hole 2 is 5/4 (72/71). The second row is labelled Ladies' | As printed; Red's rating is left out | Hole 2; whose rating 70.2/121 is |
| Majestic Oaks | Blue 3 prints 502 and 613; 18 is par 5 | Both yardages | Map numbers; 9 (353 drawn, 291 printed) and 18 (403 drawn, 463 printed) on the satellite picture |
| Monona | Ratings are for the nine played twice | Kept as that, never given to nine | Nothing |
| Mascoutin | Ratings for each pair of nines | Every printed pair | Blue and Red for the Red tee is cut off in the file |
| Rolling Meadows | Red nine: index 2 on two holes, no 7 | Held | The club has to say |
| The Oaks | Green has its own par (70) and handicap row | As printed | Nothing |
| Peninsula | Red and Gold: own handicap row, 5/4 on 2, 6, 16 and 18 (72/68) | As printed | Nothing: the golfer picks |
| Yahara Hills | Oak prints 6,886; its holes add to 6,889 | Both | Which hole is misprinted |
| Brighton Dale | Three courses at one place | Three courses | Nothing |
| The Rock | The club has a card of 2020 beside the one of 2017: the nines are the other way round, new ratings | The one of 2020. The Member tee has no rating and no handicap row: left out | Whether 2020 is still played |
| New Berlin Hills | Holes 1 and 18 print two pars | Both | Which par |
| Kettle Hills | Three courses. The Valley's Green tee prints Out 2851, its holes add to 2765; two more tees are off by 5 and 6 | Both numbers | Which is misprinted |
| Songbird Hills, Mid Vallee | No handicap row. Mid Vallee prints no ratings | Held | The clubs have to say |
| Warnimont Park | Men and women differ on 3, 5 and 6 | As printed | The map's 19 holes have no numbers |
| Bridges | Readable card, dated 2016 | Entered; one rating the card does not assign left out | A newer card |
| Reid | Readable card, dated 2015, women's par row, no ratings | Entered | A newer card, ratings |
| Brown Deer | Hole 13 is "4/5" in a row labelled Men/Women | Men 4, women 5 | Nothing |
| Oakwood, Turtleback, Petrifying Springs | Four totals that are not the sum of their holes | Both numbers | Which hole or total is misprinted |

## 4. OpenGolfAPI against 19 independently checked cards

| | Result |
|---|---|
| Identity | 19 of 19 found by OpenStreetMap number and name |
| Number of holes | 0 of 15 right, 4 empty |
| Par, hole by hole | 119 right, 54 wrong, 151 empty |
| Stroke index | 58 right, 107 wrong, 141 empty |
| Yardages, tees | none for these courses; 1 of 488 Wisconsin rows has any |
| Licence | ODbL 1.0: free to use with credit, share-alike on a published database |

**Not a source of scorecards.** Useful as a lead: which course it is, its website and telephone. ([schema](https://github.com/opengolfapi/schema), [OpenStreetMap wiki](https://wiki.openstreetmap.org/wiki/User:Opengolfapi))

## 5. Scorecards read so far
Batch 1: 19 facilities. Batch 2: 15. Batch 3: 19 (`scorecards_batch_1.md` to `_3.md`). Every sum was compared with the printed total. 50 of 58 courses are whole.
Older cards, worth a newer one: Edgewood (2006), Reid (2015), Wild Rock (2015), Bridges (2016), Ledgeview (2019).

| How it was checked | Facilities |
|---|---|
| Read twice by software, the second time blind | 25 (the first ten and fifteen of batch 3): no difference left |
| Read once, then box by box against the crawler's own reading | 28: what the crawler could read agrees; what it could not read has been read once |
| Compared by a person with the card in hand | **0** |

## 6. The next states
Michigan, Illinois and Minnesota: listed from the same file by the same engine (`docs/review/p17/README.md`). No scorecard was collected there.

## 7. How sure each result is
Automated: the import, the maps against the cards, the screens (Chromium). Read by software: every card. Verified by a person: none. Checked at the course or on a phone: none.
