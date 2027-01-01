# Aerial photographs and heights: two offline pilots (Wisconsin, 2026-12-31)

Nothing was published, imported or sent; the app and its distances are unchanged. Tools: `tools/courses/aerial.py`, `tools/courses/elevation.py`, each with an offline test.

| | Answer |
|---|---|
| Mapping from free aerial photographs | First method (below): not good enough. **Second method (a small image network, phase 3): greens are found, holes are not numbered reliably.** Used only as proposals in Build Course, never called sure |
| Heights from the USGS 1-metre model | **Good enough.** Two flights seven years apart agree within one yard on all 36 holes compared. Worth building, shown to an administrator first |

## Phase 3: an image network, and the scorecard to number the holes

`tools/courses/aerial_net.py` (a small network of our own, trained here from nothing: 51 Wisconsin courses drawn whole, 54 minutes, no graphics card, no cost), then `courseSolver.ts` with the scorecard. The photographs are NAIP (public domain); the shapes it learned from are OpenStreetMap's.

| Courses it had not seen, drawn for certain (12 courses, 216 holes) | |
|---|---|
| Greens found | **96.0%** (first method: 12%), about 2 candidates for each true one, centre off by 1.7 yd in the middle, 4 yd at 90% |
| Tee boxes found | **86.4%** (first method: 19%), but some ten candidates for each true one |
| Holes on their own green, with a made-up card | 176 of 216, **81.5%** |
| Called sure | 49, all right |

**Then the real case:** 22 Wisconsin courses OpenStreetMap has (almost) nothing of, with the clubs' own cards. Where a few greens are drawn, 102 of 106 were found. Seven courses were looked at by eye: New Berlin Hills about 14 of 18 holes believable, Hawthorne Hills about 11, Cole Acres about 4 of 9, West Bend Lakes, Pine Crest and Northwood fewer than half.
Only 9 of 360 holes reached the lead that counts as sure. A lower lead was tried and refused: with it one hole in ten would be wrong.

**Decision.** The greens and tees are offered in Build Course where the map has fewer greens than the card has holes (`aerial_ground.py`, `src/courses/ground/wi.json`, 20 courses, no pictures). Every hole made of them says "Its green is from the aerial photograph of 2022" and waits for a person, on the server too.
**Building a course from the photograph and the card alone is not good enough and is not pursued further.** What would help is a second source for the order of the holes: a club's own course map, looked at by the administrator, or one round with GPS.

## Pilot 1. Proposals from NAIP photographs

NAIP 2022 (June to August), 0.6 m, red, green, blue, infrared. Boosted trees on each pixel's colour, plant index and roughness, then objects, then pairs of tee and green. Learned from six courses drawn whole in OpenStreetMap, measured on four others: drawn by
lot before training, all more than 8 km apart. The first training run stopped on an error; it was repeated smaller and with lower limits on offer, before any test course was looked at. A later run was ended by the machine for lack of memory and went on from what it had kept. Nothing was changed after the test courses were looked at.

**Four courses the model had not seen, 72 holes.** Right = overlap (IoU) of at least 0.3 with the drawn shape, one to one.

| | Drawn | Proposed | Right | Found | False per course | Missed per course | Centre off, median / 90% | Pixel IoU | By "centre inside": right / found |
|---|---|---|---|---|---|---|---|---|---|
| Fairways | 75 | 56 | 91% | 68% | 1.3 | 6.0 | 20 / 42 yd (length differs) | 0.54 | 91 / 68% |
| Bunkers | 176 | 95 | 81% | 44% | 4.5 | 24.8 | 1.7 / 3.9 yd | 0.32 | 87 / 47% |
| Water | 22 | 16 | 88% | 64% | 0.5 | 2.0 | 2.1 / 3.7 yd | 0.50 | 81 / 59% |
| Tee boxes | 192 | 157 | **24%** | **19%** | 30.0 | 38.8 | 1.7 / 7.9 yd | 0.08 | 25 / 21% |
| Greens | 78 | 61 | **15%** | **12%** | 13.0 | 17.3 | 2.0 / 8.7 yd | 0.06 | 16 / 13% |
| **Holes paired** | 72 | 46 | **1 hole** | **1 hole** | 11.3 | 17.8 | | | |

- "Centre off" counts only proposals whose centre hits: how well a found shape lies, not how often one is found. A hole is right when its green lies within 20 yards of the drawn end and its tee within 20 yards of the first third of the line.
- Only 8 of 72 holes have a proposed green at their end, so pairing fails for want of greens. The pairing alone, on correct greens and tees, was not measured.
- Courses differ widely: 20 of 23 proposed tee boxes were right on The Meadows of Six Mile Creek, 5 of 70 on Crystal Springs.
- **False ones, by eye** (four overlays at half size, not every shape): most are truly false, in woods, on rough, beside paths, or a green taken for a tee. A few are real and not drawn: the largest false fairway is a driving range (Greenwood Hills). They would not
  change the result. Most missed greens are plain to a person in the same photograph: the method fails, not the picture.
- **Likely reason:** the colour of a green against its fairway changes from course to course (paler on SentryWorld and Brown Deer, greener on Fox Lake, the same on Kenosha and Glen Erin), and six courses are few to learn from. With each training course left out in
  turn greens were weak too (60% right, 23% found), so it is not bad luck with the four.
- Drawn shapes and photographs lie on each other within about two yards.

**Courses half drawn or not drawn.** One draft file each. Nothing drawn exists to measure against; "by eye" is a look at one picture.

| Course | On the map today | Proposed: fairways, bunkers, water, greens, tees, holes | By eye |
|---|---|---|---|
| Oshkosh Country Club | 18 hole lines, no shapes | 9, 15, 0, 12, 7, - | Fairways and sand good, half of the fairways missing; most greens wrong. 7 greens fell at the end of a line |
| Grant Park | 18 hole lines, 6 holes drawn | 6, 9, 0, 10, 21, - | Weak; fairways run over greens. 3 greens fell at the end of a line |
| Clintonville Riverside | Outline | 15, 44, 3, 6, 3, 3 | Sand and fairways nearly complete, the 6 greens look right; 12 or so missing; no hole right |
| West Bend Country Club | Outline | 15, 14, 2, 13, 34, 13 | Fairways fair; many greens lie on fairways; holes not usable |

**Where a draft would go.** `POST /api/admin/courses/mapdraft` (`op: "save"`, `baseVersion`, `holes`): the private working copy of the map workspace, which golfers never read (`worker/index.ts`; `cleanDraftHoles` and table `mapdraft` in `worker/CourseCatalog.ts`).
The field `mapdraft` of each file is that body, and all four pass the real `cleanDraftHoles` and `buildFromDraft` on this machine (not over HTTP, not in the app). Missing before use: the course `id`, `layout` and right `baseVersion`; and a mark for machine-made shapes. The
format drops source and score, and publishing marks every hole as changed by a person, which protects it from later corrections. Hole numbers cannot be seen from the air. The files set `noRef`, so a publish asks what the map was checked against.

**Time, size, cost.** A photograph is 6 to 17 MB (14 courses: 131 MB) and took 12 to 89 seconds. Reading a course took 90 to 245 seconds and the training about 35 minutes, on two cores of a busy machine: upper limits. Money: none.

**Recommendation then** (for this first method; see phase 3 above). Do not offer it to administrators. If mapping help is wanted, decide between (a) fairways, sand and water only, accepted one by one, on courses that have hole lines, and (b) an image network trained on the 163 whole Wisconsin maps, which needs
a machine with a graphics card. Neither was tested.

## Pilot 2. Heights from the USGS 1-metre model

GS2 uses no height today: `playsLike` (`src/lib/caddie.ts`) accepts `upFt`, one yard for three feet of climb, but `Caddie.tsx` never fills it. The rule was applied here, not changed. Six whole courses, 108 holes; tee = mean of the box the hole starts from, green = mean of the drawn green.

| Course | Flown | Tee to green, feet | Median climb or fall | Holes changing 3+ / 5+ yd | Most |
|---|---|---|---|---|---|
| Butte des Morts (flat) | 2018 | -22 to +20 | 3 ft | 6 / 6 | 7 yd |
| Washington County | 2015 | -42 to +24 | 13 ft | 13 / 8 | 14 yd |
| Erin Hills | 2015 | -34 to +18 | 15 ft | 13 / 10 | 11 yd |
| La Crosse | 2024 | -74 to +48 | 18 ft | 13 / 12 | 25 yd |
| University Ridge | 2024 | -55 to +72 | 32 ft | 17 / 15 | 24 yd |
| Viroqua Hills | 2020 | -126 to +78 | 43 ft | 15 / 15 | 42 yd |

As a golfer would meet it: a shot from 150 yards before the green changes by 3 yards or more on 60 of 105 holes, by 5 or more on 36 (most 14). On the 25 holes of 250 yards or less the tee shot changes by 3 or more on 14, by 5 or more on 10 (most 17).

| How far to trust it | |
|---|---|
| 2017 against 2024, two courses, 664 points | spread 6 to 7 cm, common shift 7 to 8 cm, most 0.9 m |
| The same, tee to green, 36 holes | rms 0.06 and 0.30 ft, most 1.2 ft; one hole changes, by one yard |
| Spread inside a tee box / a green, about its own plane | median 2 to 8 cm / 5 to 11 cm |
| 10 m model (1/3 arc-second) against 1 m | 95% within 0.24 m (flat) to 1.67 m (Erin Hills), most 3.1 m; 35 of 108 holes change, by at most 2 yards. It flattens raised tees, so holes seem to climb 0.2 to 2.2 ft more. A fallback only |
| Published vertical accuracy | **Not stated** in the six project descriptions opened; they refer to an "original product metadata file" that is not there |

- **The tee matters more than the model.** Boxes of one hole lie up to 3 to 30 ft apart in height (90th percentile per course), up to ten yards. The box played must be known.
- **So does the golfer's place.** Twenty yards beside the line the ground differs by 1.7 to 3.2 m (95%), two to three yards. Heights along the line alone are not enough.
- A project's name is not its flight year (`SEWRPC_2017` was flown in 2015), ground rebuilt since is wrong, and on three of the six courses a further project has a file over the course that is empty or mostly empty there.

| Stored per course | Compressed | Error when read back (95%) |
|---|---|---|
| Tee, green, every 25 yards of the line | 0.4 to 0.7 KB | none on the line |
| **Grid of 10 m, whole ground** | **6 to 26 KB** | **0.28 to 0.46 m, half a yard or less** |
| Grid of 5 m | 16 to 78 KB | 0.12 to 0.17 m |

Reading takes 1 to 6 seconds a course and the sums under 2. By file name all 489 Wisconsin courses are covered; whether each file is full there was checked on the six only. Cost: none.

**Recommendation.** While a course is prepared, offline, store a 10 m grid and the height of each tee box and green with the map, with project and flight year. Then fill `upFt` from the golfer's place to the target, only on whole maps; the caddie already has the line
"Slope", so no new setting. Show it to an administrator beside today's number first, and have two or three known courses walked. The rule itself is untested, above all for falls of 40 feet and more. Do not use it for reading greens.

## Licences, and where they were read

| | Read | Not opened |
|---|---|---|
| Photographs | The service's own description: "free downloads of public domain, 1-meter resolution orthoimagery"; copyright field "USGS, USDA, The National Map: Orthoimagery. March 12, 2025."; USDA named as agency of the photographs | USDA's and USGS' licence pages. The sentence is about the download client; that it covers pictures from this service is likely, to be confirmed |
| Heights | Each project's description: access "None" plus the USGS disclaimer, no warranty, "Acknowledgement of the originating agencies would be appreciated", changes must be described | The disclaimer page |
| Shapes, hole lines | OpenStreetMap, ODbL 1.0. A model trained on them, and drafts holding their lines, belong to the question already open for the owner | |

Refused by this environment and left alone: `www.usgs.gov`, `www.fsa.usda.gov`, `naip-usdaonline.hub.arcgis.com`, `catalog.data.gov`, `www.sciencebase.gov`, `earthexplorer.usgs.gov`, `apps.nationalmap.gov`.

## Not proven

Any state but Wisconsin; any photograph year but 2022; any height against a survey on the ground; that the climb rule is right for golfers; the drafts in the running app, and whether they would save an administrator time; other methods or more training courses.
