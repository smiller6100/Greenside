# Wisconsin: survey, first import, scorecard evidence (2026-12-30)

Nothing here is in the live GS2. No course, map or scorecard was written to production. Everything ran against a private copy on the development machine.
Map data (c) OpenStreetMap contributors, ODbL. Scorecard facts are from each club's own published card, with its link in `scorecards_batch_1.md` and `scorecards_batch_2.md`.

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
| Scorecards prepared from the clubs' own cards | 34 facilities, 37 courses |
| Still need a scorecard, before counting what GS2 already has | 456 |
| Unnamed outlines | 36 |
| Possible duplicates (same name within a kilometre) | 4 outlines |
| With a shape a person must look at | 3 |

**Already in GS2: not counted here.** That needs the live catalog, which this work does not read in bulk. The survey counts it by itself, course by course,
the first time an administrator opens Statewide Imports on the live site after a release.

Interrupted surveys go on where they stopped; one course is asked for at a time; a course nobody answered for is asked three times, then listed, never dropped.

### In the four words GS2 uses
Discovered 490. Mapped 169 (every hole drawn on OpenStreetMap). Playable, prepared and not imported: 32 whole scorecards. Verified by a person: 0.
Map and scorecard are counted apart: a whole scorecard can be scored without a map, and a whole map without a scorecard is not playable.

### Mapping left for people
190 courses have only an outline: 9 or 18 holes to draw. 131 are drawn in part: 60 have 18 or more holes with something missing or contradictory, 56 have 9 to 17, 15 have fewer.
In 46 of the 131 nine holes are whole and only the scorecard is missing. Statewide Imports puts played courses first, then what is nearest to done.

## 2. The first import: prepared, not run
In the app: Course Data Admin, Statewide Imports, Prepared scorecards. Each row says what adding it would do now; the server decides again when it writes.
Taken through the real app on a private copy with recorded OpenStreetMap ground: added, found by a golfer, round started, Hole View opened.

| | Course | Scorecard | Map | What happens |
|---|---|---|---|---|
| 1 | Odana Hills | whole | whole | Ready |
| 2 | Two Oaks North | whole | whole | Ready |
| 3 | Monona | whole, nine holes | whole | Ready |
| 4 | Mee-Kwon Park | whole, no ratings | whole | Ready |
| 5 | The Glen | hole 5 is 4/5 for Sumac and Pine: the golfer picks | whole | Ready |
| 6 | Hayward | hole 18 is 4/5 on every tee | whole | A draft until somebody says 4 or 5 |
| 7 | Washington County | whole | whole | Ready |
| 8 | Brown County | hole 2 is 5/4 on every tee | whole | A draft until somebody says 5 or 4 |
| 9 | Mascoutin | whole, three nines | whole, its nines not linked | Ready to score. No distances until a person links the three nines, once |
| 10 | Majestic Oaks | whole | whole, old numbers | Ready to score. No distances until a person corrects the numbers (map 1 to 5 are the card's 10 to 14 and the reverse) |

Eight can be published at once, two after one answer, none is held.

**Against the live catalog** (19 ordinary searches, read only): none of the first 19 facilities is a GS2 course yet. For most a card service lists something of the same name; its number is stored
with the course, so golfers see one listing. Drafts and archived courses cannot be seen from outside: the preview checks them when it is opened. The 15 facilities of batch 2 have not been compared yet.

**Safety.** Adding twice changes nothing. A verified scorecard is kept even when asked otherwise. A different one is shown value by value and replaced only when chosen. Saved maps are not touched.
Undo takes back what this added, as long as nobody changed it since; a course is archived, never deleted, and rounds keep the scorecard they were played on.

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
| The Rock | Red and Gold: own handicap rows. White 3 prints 168 and 139 | As printed | Nothing |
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
Batch 1: 19 facilities, 21 courses. Batch 2: 15 of 25 facilities, 16 courses (`scorecards_batch_1.md`, `scorecards_batch_2.md`), for an independent second reading.
Every sum was compared with the printed total. 32 of 37 are whole. Older cards, worth a newer one: Edgewood (2006), Reid (2015), Wild Rock (2015), Bridges (2016), Ledgeview (2019).
Not finished in batch 2: Songbird Hills prints no handicap row. SentryWorld, Lake Arrowhead, Naga-Waukee and Wanaki keep their cards on addresses this work environment may not open.
No readable card was found on the sites of Lake Park, Wild Ridge, Mill Run, The Bull and Door Creek.

## 6. The next states
Michigan, Illinois and Minnesota are in the same list as Wisconsin and use the same engine; no state or course has code of its own. None of the three has been read. That starts with a tap, after the Wisconsin import is proven.

## 7. How sure each result is
Automated: the import, the maps against the cards, the screens (Chromium). Read from the clubs' cards by the developer: 37 courses. Read a second time by somebody else: none yet. Checked at the course: none.
