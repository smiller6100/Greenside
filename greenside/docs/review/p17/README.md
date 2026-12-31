# Package 17: automated course data engine and course authority (2026-12-31)

On the development branch only. **Not live, and nothing was imported:** no course, map or scorecard was written to production. Deployment and the first import are two separate decisions of the owner.
How to run the tools, licences, times and sizes: `tools/courses/README.md`. The first import, card by card: `docs/review/p16/wisconsin/README.md`. Sources and rights: `docs/COURSE_DATA_SOURCES.md`. Phase 1 stands below as it was reported; where a number differs, phase 2 is today's.

# Phase 3: courses built by GS2, and the database for four states

On the development branch only. **Not live, nothing imported.** Every number says what it rests on: *real* = clubs' own documents and real map ground; *simulated* = made-up scorecards on real ground; *automated* = tests in Chromium on this machine. No iPhone was used, and
**no scorecard has been verified by a person yet.** "Read twice" means two separate AI readings of the club's own document, the second without seeing the first.

## Where each state stands (real; nothing is published)

| | Wisconsin | Michigan | Illinois | Minnesota |
|---|---|---|---|---|
| Courses discovered | 489 | 841 | 620 | 469 |
| Map: every hole drawn / some / none | 163 / 134 / 192 | 319 / 188 / 329 | 232 / 165 / 220 | 157 / 189 / 122 |
| **Clubs' documents collected, courses** | **159** | **234** | **162** | **123** |
| Opened, no scorecard published there | 139 | 248 | 194 | 130 |
| Site did not answer / refuses automatic reading | 67 / 50 | 93 / 107 | 83 / 68 | 76 / 66 |
| No website known / not certain that it is the club's | 50 / 24 | 108 / 50 | 77 / 35 | 53 / 20 |
| **Scorecards prepared by hand, facilities** | **157** | **21** | **22** | **21** |
| ... read twice and equal | 144 | 19 | 20 | 19 |
| ... opened in the running app: every hole with distances / scoring only (courses and layouts) | 83 / 57 | 20 / 1 | 19 / 1 | 16 / 0 |
| **Can be published together: with distances** | **72** | 14 | 15 | 15 |
| **Can be published together: scoring, no distances yet** | **47** | 0 | 0 | 0 |
| A person has to decide something | 38 | 7 | 7 | 6 |
| Prepared by software alone, a person compares every value | 0 | 21 | 17 | 17 |
| Verified by a person / published | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |

A few courses (4 in Michigan, 3 in Illinois, 1 in Minnesota) have several layouts drawn and are in none of the three map counts. "Did not answer" and "refuses" are kept apart from "no scorecard".

**What may be published together** (`tools/courses/order.py`, `go` in the prepared files, "Publish the first / next N" in Statewide Imports): read twice and equal, no question open, every hole opened in the app, and the map measures *every* hole as the card prints it; or, without
distances, the first three. Everything else is opened one by one. The first eight are group 1: Odana Hills, Two Oaks North, Monona, Mee-Kwon Park, The Glen, Washington County, Mascoutin and Majestic Oaks (Majestic Oaks is scored without distances; Mascoutin's loops are matched with one tap since package 18). **Recommended next: group 2**, twenty Wisconsin courses with distances.
With the owner's authorization Wisconsin would pass 100 published courses: 119 facilities stand ready.

## How right are the scorecards (real)

- Second blind reading, about 1,400 rows of nine holes: **one wrong value found** (Cinder Ridge 18, a misprint the first reader had silently put right; the club's 16 is stored now) and three boxes nobody can read. 1,698 ratings and slopes: none contradicted, 81 could not be confirmed.
- Software against the prepared cards, Wisconsin: 17,792 values, 14,407 read the same, 0 differ, the rest not read. That the comparison can fail was tested with 113 planted errors.
- **Software on cards it had never seen, third set: 1,067 of 1,070 certain values right, 99.7%** (goal 99%; first set 80.0%, second 95.1%). Hole by hole 963 of 963. Precision of everything it gave 88.1%, completeness 58.2%.
- **Whose card is it?** A document needs a sign of its own (name, street, phone) or yardages that follow the holes mapped there, and must not fit a neighbour better: 42 of 43 told right by the ground, the other left open. Several documents on clubs' own pages were another course's card and were refused
  (Currie Park's page holds Grant's card, Washington Park's holds Johnson Park's).

## Build Course: which hole is which

`src/lib/courseSolver.ts` places all holes of a scorecard at once on the greens and tees of the ground: length by tee, par, the walk to the next tee, no green twice, no holes across each other. Free, on the device, about 4 seconds. No course has code of its own.

| Level | Measured on | Right | Called sure | Of those right |
|---|---|---|---|---|
| **A.** Whole map and card | 150 prepared courses, real cards | on 140 the map measures every hole as the card prints it | | |
| **B.** About four of ten holes missing | 88 courses, 4 states, 632 holes, real cards | **97.9%** | 67.4% | **426 of 426** |
| **C.** Greens and tees drawn, no hole | 119 courses, 2,079 holes, real cards | **92.4%** | 41.0% | **853 of 853** |
| **C, half the fairways missing as well** | the same 119 | **73.4%** (53.0% before today's correction) | 1.7% | 36 of 36 |
| **D.** Aerial photograph and card only | 12 unseen courses, 216 holes, made-up cards | 81.5% | 22.7% | 49 of 49 |
| **D**, real unmapped courses, real cards | 22 courses in Wisconsin, 360 holes, seven looked at by eye | from about 14 of 18 holes to almost none | 9 holes | not measurable |

- A hole that is not sure waits for a person, with the reason and the next best place beside it. The server refuses to publish it before that. Anything placed from a photograph is never sure.
- Three courses gave answers that were "sure" and against the map: Majestic Oaks, Bristol Oaks and Muskego Lakes. There the *map* numbers the holes another way than the club's card. GS2 shows no distances for them until a person decides.
- **Found today: half-drawn fairways led the solver astray** (0 of 18 on one course). When a card fits badly with the fairways and much better without them they are left out, and nothing is called sure; and a hole is called sure only where the whole card fits closely. (Both limits were set on these same courses: the next states are the test of them.) Test D3 in `worker/course_build_test.mjs`.
- **Mascoutin:** the 27 yardages alone put all 27 holes on their own loop and number, and all three published pairs are combinations of these three nines. OpenStreetMap names the loops red, white and blue, so an administrator confirms all three with one tap ("Match all") and the course has distances. (Corrected in package 18: this line said the map does not name them.)
- **Courses finished without OpenStreetMap holes: 0.** The method proposes; no person has accepted such a course yet. Time saved against drawing by hand has not been measured with a person.

## For the administrator and the golfer (automated)

- **Search, open, Build Course, check the few that are marked, Publish**, all in the Course Workspace. Each hole shows why it was put there; "Other place" shows the alternative; one hole can be built again alone; what a person placed is never moved; Undo takes back a whole build. Sand, water and fairways come with the holes. Heights from tee to green are shown on request, for comparison, and change nothing a golfer sees.
- **A golfer finds a course by any of its words, in any order** ("mee kwon", "prairie glacier"). Until today a name of more than 50 characters broke the search, and in the club's staff list as well.
- Ladies' par or stroke indexes that stand alone on a card are no longer given to the men's tees, and tees whose card has no row for them are said to be without.
- The preview of a prepared state was cut at 80 facilities without saying so. It is whole now, and more than 1,000 is refused.

## Security (automated; each failed before its correction)

- **Removing a member of staff is confirmed by the course catalog** before the club says it is done. A slow, failed, interrupted or repeated removal ends without rights, never with them.
- **An approved claim belongs to the course record,** not to a name: a course that is merged, renamed or shares its name gives nobody rights to another one.
- Golfers cannot verify, publish or change shared course data.

## Reaching the clubs' websites

The network of this work environment was opened by the owner, and all four states were read from here: `robots.txt` first, one request at a time, two seconds apart, a refusal ends the visit. Each club's state is kept in `tools/courses/state/crawl_memory.json.gz` (addresses, dates and fingerprints, no documents), so another machine goes on
where this one stopped (`crawl.py --save / --load`). **GitHub Actions was not chosen:** the repository and its logs are public and the documents are the clubs'. Cost: none. About 700 collected documents, most of them in Michigan, Illinois and Minnesota, are not read yet; that work can be taken up at any time.

## Tests of this version (automated, Chromium)

287 server and logic suites, 167 running-app checks, accessibility 282, design 10,800, data engine 9 of 9, no new type error. Two of them failed in the first full run and were corrected, neither by weakening a check: a test's stand-in for the platform lacked a method the platform has, and in the course map a tap within 0.7 seconds of opening a hole
could let the ground move by 25 pixels on a desktop (a fault of this phase, fixed; the assertions are as they were).

## What is not proven

A person's comparison with the clubs' cards; Build Course used by an administrator on a real course, and the time it saves; anything on an iPhone; distances against a walked measurement; heights against a survey.

# Phase 2: expansion and reliability

## Readiness by state

Each step is counted for itself, the same counts Course Data Admin shows. "Prepared" is not in GS2 yet: everything under Published is 0 because nothing was imported.

| | Wisconsin | Michigan | Illinois | Minnesota |
|---|---|---|---|---|
| Discovered | 489 | 841 | 620 | 469 |
| Every hole drawn on the map (surveyed, not checked by GS2) | 163 | 323 | 235 | 158 |
| Website known, before / now | 312 / **439** | 632 / **747** | 277 / **537** | 125 / **392** |
| Website not discovered | 50 | 94 | 83 | 77 |
| May be another course's site: a person decides | 0 | 2 | 1 | 2 |
| Not allowed from this work environment | 353 | 734 | 533 | 382 |
| Did not answer | 9 | 0 | 0 | 1 |
| Automatic reading prohibited: ask the club | 5 | 0 | 0 | 0 |
| Opened, no scorecard published there | 13 | 6 | 1 | 4 |
| **Scorecard found** | **59** | 5 | 2 | 3 |
| Prepared by hand and compared with software | 53 facilities, 58 courses | 0 | 0 | 0 |
| **Prepared by software alone**, waiting for a person to compare | 4 | 3 | 2 | 0 |
| Published in GS2 / verified by a person | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |

- Websites come from OpenStreetMap and from Overture Maps' public place list (free), and count only when name and place fit one course and no neighbour (`discover.py`). Similar names and neighbouring layouts are left for a person.
- **What holds the rest back is this work environment's list of allowed addresses,** not the clubs: 2,002 of 2,115 known websites were not opened. That is "not looked at", never "no scorecard".

## Accuracy of the reader

A value has an address: facility, course, layout, hole, field, tee or golfers. The right number at the wrong address is wrong. `card_accuracy.py`.

**Certain values, on cards the reader had never seen.** Typed by eye and stored first, read once, reported as they came:

| | First set: 12 cards, Wisconsin | Second set: 14 entries, four states |
|---|---|---|
| Called certain / of them wrong | 554 / 111 | 792 / 39 |
| **Precision of certain values** | **80.0%** | **95.1%** |
| Par, handicap | 100%, 100% | 85.7%, 100% |
| Yards, totals, ratings | 76.2%, 69.2%, 66.7% | 96.1%, 96.0%, 100% |
| Completeness: right values, of the whole card | 74.9% | 66.3% |
| Certain, of the whole card | 36.6% | 45.2% |
| Precision of everything it gave, doubtful values too | 62.4% | 72.9% |

**The goal of 99% is not reached on unseen cards.** Every one of the 150 wrong values was the same kind of mistake: digits read correctly, from *another course's card* (a sister course on a shared website, or two cards on one photograph). No certain digit
was misread. After each set the rule that let it through was corrected, with a test that failed before. With today's version all three sets give 4,897 certain values and none wrong (known cards 3,688, first set 443, second 766), but those cards were used to correct it,
so this is **not** a measurement of unseen cards. A third unseen set needs more club websites than this environment may open.

Known cards (50, the set it was developed with), today:

| Field | Certain and right | Of the card, certain | Precision of all it gave | Completeness | Rows missing |
|---|---|---|---|---|---|
| Par | 549 of 549 | 45.5% | 96.8% | 79.2% | 17 |
| Handicap | 387 of 387 | 25.3% | 82.2% | 62.6% | 32 |
| Yards | 2,321 of 2,321 | 57.4% | 94.2% | 69.6% | 89 |
| Printed totals | 392 of 392 | 62.6% | 94.5% | 71.9% | 74 |
| Ratings and slopes | 39 of 39 | 15.4% | 86.5% | 58.3% | 55 |
| **All** | **3,688 of 3,688** | **48.2%** | **92.0%** | **69.5%** | 267 |

Beside these, over all its values: 91 wrong, 25 in the wrong place, 369 not on the card, 493 without an address, 207 given twice, 2,241 not read. All of them are marked doubtful and become questions; none is filled in.

**So nothing the reader makes is published by itself.** It can only become an unfinished scorecard that a person compares with the club's card and saves, however certain the reader was. The server holds this, not the screen.

## The pipeline

Discover, website, read, match the map, check, prepare: `tools/courses/README.md` has one command for each step, the same for every state. `assemble.ts` turns readings into packages with the existing card, identity, validation and import code.

- Of 73 courses with a document, nine new ones were assembled by software. Tried on all 63 Wisconsin readings as if nobody had prepared one, it assembles 36; the others say why not (whose card or which of its nines it is 14, no tee that can be named 8, nothing certain 3, nothing read 2).
- Against the hand-prepared cards the software's packages contradict **no** value.
- **Hole View, in the real app on this machine:** six of the nine open on every hole with distances (Whispering Springs, Mayville, Prairie Woods, Fox Creek, Buffalo Grove, Highlands of Elgin; 99 holes). For this proof a stand-in took the place of the person who saves the card. Three are refused until somebody
  completes them: no par row (Leslie Park), stroke indexes open (Idylwyld, Oconomowoc).
- New check: at Whispering Springs OpenStreetMap starts the holes at the front tees, 59 yards from the White tee on average. The package now says so for any course like it; the distance from where a golfer stands is not affected.
- In the app: "To compare" in Prepared scorecards, what is certain, what is open, the club's card one tap away. Pictures: `phase2/`.

## Wisconsin, first import

The eight, against the software's independent reading: no contradiction.

| Course | Values compared and equal | Of the card |
|---|---|---|
| Two Oaks North | 142 | 142 |
| Mee-Kwon Park | 138 | 138 |
| Monona | 62 | 62 |
| Washington County | 164 | 165 |
| Odana Hills | 108 | 146 |
| Majestic Oaks | 102 | 124 |
| The Glen | 37 | 73 |
| Mascoutin | 0 (the software cannot read this photograph) | 204 |

- **Mascoutin:** solved on the map's own evidence. OpenStreetMap now names the loops Red, White and Blue, and all 27 pars agree with the club's card. Its numbers rest on two readings by eye, not on software.
- **Majestic Oaks:** the map keeps an older numbering: the card's 1 to 5 are the map's 10 to 14 and the other way round, by par and length. No document of the club says so, so nothing is renumbered. It is imported for scoring; distances stay withheld until the map is settled.
- **Hayward and Brown County stay held.** No guessed corrections.

## Who may change a course

Finished: the person's role and the club's access are read again inside the write itself, so a removal that lands while a save is under way wins. `worker/course_access_test.mjs`.

## Aerial photographs and heights

`aerial_and_elevation.md`. **Photographs: not good enough.** On four unseen courses fairways are 91% right, water 88%, sand 81%; greens 15% and tee boxes 24%, and one hole in 72 came out right. Leave it out of the product.
**Heights: good enough.** Two flights seven years apart agree to one yard on all 36 holes compared. A state is under an hour and about 10 MB, free. Next step, on the owner's word: prepare it offline and show it to an administrator beside today's number on two or three courses before any golfer sees it.
The published accuracy could not be read, no height was compared with a survey on the ground, and GS2's rule itself (three feet, one yard) is untested. Plays-like and Smart Caddie are unchanged.

## Costs

None. Four states: about 2,000 requests to 96 websites; reading a card 5 to 30 seconds; no service, key, storage, migration or subscription. The engine has its own CI gate (`.github/workflows/data-engine.yml`), apart from the release gates.

## More websites: the choices

| | Cost | What it asks of the owner |
|---|---|---|
| This environment with open network access | none | one approval; it also replaces the list of addresses approved so far |
| Exact addresses, 20 a time | none | an approval for each 20 of 2,002 |
| GitHub's machines | none for a public repository | the addresses and logs of the crawl are public there; a change of infrastructure |

robots.txt, logins and refusals are kept in all three.

## Open

- Owner: this release; the first import; the six licence decisions in `docs/COURSE_DATA_SOURCES.md` (a statewide import stays on hold until then); Hayward 18, Brown County 2, New Berlin 1 and 18, Mee-Kwon's ratings, the handicap rows of Songbird Hills and Mid Vallee, Rolling Meadows' indexes.
- The reader does not read cards of six holes, most cards drawn as a map, and photographs taken at an angle.
- No person has verified a card, nobody was at a course, no iPhone was used.

# Phase 1, as reported

## Phase A. A whole state from one OpenStreetMap file

`tools/courses/osm_extract.py` and `osm_read.mjs`. Four states from one free file, without a single request to a map server; the same command takes any state, province or country.

| | Found | Every hole mapped | Part | Only the outline | Not read |
|---|---|---|---|---|---|
| Wisconsin | 489 | 163 | 134 | 192 | 0 |
| Michigan | 841 | 323 | 188 | 329 | 1 |
| Illinois | 620 | 235 | 165 | 220 | 0 |
| Minnesota | 469 | 158 | 189 | 122 | 0 |

- **Several areas in one run** gave the second one an error; found while making these lists, corrected, with a test that failed before.
- **Against the earlier Wisconsin survey** (490 courses, asked for one by one on 2026-12-30): 489. Sixteen differ, all because somebody edited OpenStreetMap in between.
- **Nothing is cut off.** Shapes are whole, with every member and island, also across a state line. A course on the line is kept whole; one outline that a state-sized file had cut open came out closed from the larger file.
- **What changed since last time.** Michigan of 11 December against 29 December: 2 gone (one of them was only a cut-open outline at the edge of the smaller file), none new, 83 changed, 758 the same, with the pieces that changed named for each. In the app such a course says "Map changed since". Nothing a person verified, drew or corrected is replaced.
- Same map builder, hole association and checks as the live app (`worker/osmCourse.ts`), so the result is what a golfer would get.

## Phase B. The clubs' own scorecards

`crawl.py` finds them, `card_read.py` reads them. Wisconsin, 489 courses:

| | Courses |
|---|---|
| Scorecard documents collected | 49 |
| Club's pages read, no scorecard on them | 8 |
| Closed to automatic reading (robots.txt, CAPTCHA): ask the club | 3 |
| The site does not say it is this course | 3 |
| OpenStreetMap names no website | 171 |
| Website known, but this work environment may not open it | 255 |

The last two rows are "not looked at", not "has no card". 53 sites, 639 requests, none paid. A second run downloads nothing it has.

**What stops a wrong card.** A document that names a sister course is set aside. New here: a document found for two courses, or whose pars do not fit the map, asks "is this the card of this course?". That caught a real one: the
card on Washington Park's website link is Johnson Park's. Several documents of one club are compared; that found The Rock's newer card (2020), whose nines are the other way round, and replaced the 2017 one here.

## Phase C. Who may change a course

- Only a GS2 administrator, and the owner or an administrator of a club that GS2 gave access to that one course after its claim was approved. Decided on the server at every read and again inside every save. A golfer cannot, by any route:
  not by a round, a photo, an import or an older installed app (such a request is answered, and the shared course is left as it was).
- Ending a person's role or the club's access ends it at once, also for a save already on its way. Every change says who and which club; only GS2 puts an earlier card back.
- Course Management has one new page, Course: the club's scorecard with photo, PDF or typing, and "Tell GS2 a hole has changed". A club without a course sees "Claim your course".
- Starting a round no longer asks anybody to photograph the course's card. Search, choose a tee, start. A course without a card says so in one line and becomes one task for GS2, however many golfers meet it. No par, handicap or
  distance is made up; Quick scoring stays. **History still reads and accepts a finished personal scorecard;** it stays in that golfer's round.
- **One effect to know about.** Where two courses share a place and their holes carry the same numbers, only a shared scorecard tells GS2 which one is played. A golfer's photo used to become that card; it no longer can. Until GS2 or the club
  adds it, such a course can be scored and its distances stay hidden. (Seen on TPC Sawgrass test data; that is the reason to import scorecards.)
- `ADMIN_ACCOUNTS` and billing are untouched and off.

Proof: `worker/course_access_test.mjs`, `ux/course_access_app_test.mjs`, `ux/course_search_app_test.mjs`, `worker/course_search_test.mjs`.

## Phase D. Wisconsin pilot

**Prepared, not imported:** 53 facilities, 58 courses, 50 whole scorecards. Accuracy of the reader against the prepared cards, box by box:

| | Known courses (14 readable) | 29 further courses |
|---|---|---|
| Par, read right | 29% | 67% |
| Handicap | 40% | 64% |
| Yardages | 59% | 83% |
| Printed totals | 81% | 81% |
| Ratings and slopes | 28% | 57% |
| **Wrong although it said it was sure** | **0 of 900** | **0 of 2,475** |

The rest was left empty or marked doubtful, never filled in; three cards could not be read at all (Mascoutin, Brighton Dale, Hawthorne Hills). So the reader is a second pair of eyes and a good typist for web pages and clean PDFs. It is
**not** good enough to fill the catalog alone: a photographed card still needs a person or a careful second reading. Kettle Hills' three PDFs: 315 of 315 boxes, once read one by one.

The further courses cover complete and partial maps, no map, nine holes, several courses at one place, two values in one box, contradictory totals, clubs without a card and closed websites. Contradictions stay as printed.

**What each prepared course does in the app** (every hole opened in the real app on this machine, Chromium, map data only): 41 play with distances on every hole, 12 can be scored and say that distances are withheld, 2 wait for a par to be chosen and 3 for a handicap row. 909 holes opened. The table is in `docs/review/p16/wisconsin/README.md`

**What "checked" means here.** 25 facilities were read twice by software from the club's own document, the second time without seeing the first; the other 28 once, then compared box by box with what the crawler read by itself. No person has verified one, nobody was at a course,
no phone was used. "Verified" in GS2 stays 0 until an administrator compares a card and says so.

## Statewide Imports in the app

Choose the state, load its list in one tap, and every course says what it still needs. Counted apart: found, every hole mapped, scorecards found, ready to score, ready for GPS, verified, published, to review, not read or closed.
A live reading of the map service can be stopped and goes on where it stopped. Each course opens its own workspace; each question opens the scorecard at its hole. Pictures: `shots/statewide_390.png`, `shots/statewide_1440.png`.

## Phase E. Michigan, Illinois, Minnesota

Listed in the app, read-only. No club website of theirs was visited and no scorecard prepared. The table under Phase A is their state today.

## Phase F. Next: mapping from public pictures and heights (research only)

| | What it is | Terms | Cost |
|---|---|---|---|
| NAIP aerial pictures | United States, summer, 0.6 m a pixel, with infrared, each state every two to three years | [Public domain, on Amazon's open data list](https://registry.opendata.aws/naip/); the buckets there bill the reader for traffic | Amazon bills the reader for the traffic: not measured. A free source has to be found first |
| USGS 3DEP heights | 1 m ground model and laser points; [Wisconsin is covered](https://www.usgs.gov/publications/3d-elevation-program-summary-wisconsin) | [Free, public domain, credit asked](https://www.usgs.gov/faqs/what-are-terms-uselicensing-map-services-and-data-national-map) | Free |
| Google, Apple, Esri pictures | What Hole View shows behind the map | Not for tracing | Not used |

- From the earlier research in this project: about nine of ten greens found on 0.6 m pictures; tees poorly, they are too small; numbering 13 to 16 of 18 holes in made-up tests. No free ready-made model with a clear licence was found, so ours would have to be
  trained on public pictures with the outlines OpenStreetMap already has. Fairways, sand and water before tees.
- Useful first step, small and offline: heights for the holes we have, for uphill and downhill yardage. Second: proposed greens, sand and water for the 192 Wisconsin outlines, shown to an administrator as drafts to accept or redraw. Never published by themselves.
- Not started. No picture, no model and no cost was added. The official pages could not be opened from this work environment; the terms above are as search results quote them and must be read in full before use.

## Ratings and slopes

The USGA's terms [forbid automatic collection](https://www.usga.org/content/usga/home-page/handicapping/ghin-terms-of-service.html) from its services. So GS2 does not read its rating database by machine. Two proper ways: the clubs' own cards and clubs entering their
own (both work now), and the USGA's [approved vendor programme](https://www.usga.org/content/usga/home-page/handicapping/world-handicap-system/GPA-Program-Overview.html), whose interfaces include ratings and slopes. It needs an application by the owner; its price is not published. **Decision for later.**

## Costs

None: no new service, key, storage, migration or subscription. The heavy work runs outside the Worker.

## Open

- Owner: release of this software; first import; Hayward 18 and Brown County 2 (which par), New Berlin 1 and 18; whether to apply to the USGA programme; a lawyer's word on the OpenStreetMap licence before a statewide import.
- 255 Wisconsin websites cannot be opened from here; 171 courses have no website on the map. Each needs a permitted address or the club itself.
- Temporary changes (a hole closed for a week, a temporary green) reach GS2 as a message from the club; there is no dated change of a hole yet.
- A real iPhone.
