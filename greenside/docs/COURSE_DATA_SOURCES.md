# Course data: sources, rights and what is still open

The one register of where course data comes from and what goes with it. It states facts and questions; it is not legal advice, and it does not call GS2's
database proprietary or open. **Statewide production imports stay on hold until the owner has decided the questions at the end.** Checked 2026-12-31.

## Kept apart

| | Source | Where GS2 keeps it | Mark on each record | Credit shown | May GS2 pass it on? |
|---|---|---|---|---|---|
| **A. Map shapes from OpenStreetMap** | OpenStreetMap contributors | `holemaps` in the course catalog; the state lists (`src/courses/osm/*.json`), which the server gives to administrators only | Map source `osm`, the OSM course id, date taken | "© OpenStreetMap contributors" on every map, in search and in the lists | Yes, under the ODbL, with the credit. Share-alike applies to a derived database (below) |
| **B. Scorecard facts** (par, handicap, yards, tee names, printed ratings) | The club's own card or page | `courses` and `card_draft`; prepared in `src/courses/*.json` (until Package 17) and in batch files outside this public repository (since); the server gives them to administrators only | Address of the document, its fingerprint, date read, page and place of each value | Club named as the source for administrators | The numbers are facts; the card's picture, text and logo are the club's and are never published, stored in the app or put in the repository |
| **C. Data a club enters itself** | A verified, claimed club | Same tables, with the person's role and the club | `by` club, who and when | None needed | Only as far as the club agreed. GS2's club terms do not say this yet |
| **D. Drawn or corrected by GS2** | An administrator in the map workspace | `holemaps` | `tiedBy: admin`, history of changes | As A when it started from an OSM map | A correction of an OSM map follows A. A map drawn without OSM is GS2's own, if it was not traced from a picture whose terms forbid it |
| **E. Golfers' own data** (rounds, shots, positions, photos of cards) | The golfer | The golfer's account and rounds | Account | None | No. Never part of the course catalog, a published map or a list, and never used to correct one without the golfer's own report |

What the software already keeps apart: shapes are never in the card tables and card values never come from a map without the mark `osm`; the reader's work (`by: reader`) is a draft and cannot be published by itself;
personal cards stay in the golfer's round.

## Which source gave what, course by course

- **Card**: `src` on the saved scorecard version (the address of the club's document), shown under History and sources in the Course Workspace; `url`, `kind`, `dated` and `read` in the prepared file; `second` when a second reader compared it.
- **Map**: `src` of the hole map (`osm` with the OSM id, or drawn), `tiedBy` (who said it is this course's), and `built` on every hole whose number GS2 worked out from the scorecard and the ground, and a person accepted.
- **Position and name**: the ids under "Known to" in the same place.

So for any published course it can be listed what came from OpenStreetMap, what from the club and what from an administrator.

## Leads and measurements, not stored as course data

| | Used for | Terms |
|---|---|---|
| Overture Maps places | Which website belongs to a course (`discover.py`) | CDLA-Permissive-2.0, parts Apache-2.0 and CC0: use and passing on allowed, keep the licence text with a copy. GS2 stores only the address of the site |
| NAIP aerial pictures (USDA), through the USGS service | Greens and tees of courses the map does not have, as proposals an administrator accepts one by one (`src/courses/ground/*.json`, positions only, no pictures). The network that finds them learned from OpenStreetMap shapes: question 7 | United States government work, public domain; credit "USDA NAIP" |
| 3DEP heights (USGS) | Climb between tee and green, asked for one hole at a time in the administrator's map workspace and shown for comparison only; not stored, and no golfer sees it | Public domain; credit "U.S. Geological Survey" asked for |
| Course diagrams, hole drawings, hole photographs and hole descriptions on a club's site | Looked at by a person, beside the map, to settle which hole is which. Not copied, not traced, not stored | The club's (or its designer's) copyright. What a picture *shows* (hole 4 plays north, past the pond) is a fact; the drawing is not. Tracing one into a map needs the club's written agreement |
| A club's own documents while they are being read | Kept only on the machine that reads them; the repository and the public build logs get none of them. `crawl.py --save` writes down addresses, dates and fingerprints, not documents | Copyright of the club |
| Esri World Imagery | The picture behind Hole View | Shown live under Esri's terms. Not stored, not downloaded ahead, not traced. See `docs/review/p12/final/IMAGERY_LICENSING.md` |
| GolfCourseAPI, GolfCore, OpenGolfAPI | Single courses a golfer looks for | Their own terms; never used to fill a state. OpenGolfAPI is ODbL as well |
| USGA course rating database | Not used | Its terms forbid automatic collection |

## OpenStreetMap: what the licence asks

1. **Credit**, wherever the map or a list from it is shown. Done.
2. **Share-alike.** When a *derivative database* is used publicly, whoever receives a map made from it can ask for that database, or for the means to make it, under the same licence
   ([OSMF licence FAQ](https://osmfoundation.org/wiki/Licence_and_Legal_FAQ), [Produced Work guideline](https://osmfoundation.org/wiki/Community_Guidelines/Produced_Work_-_Guideline)). A picture on a golfer's phone is most likely a "produced work"; a list or map meant for taking the data out again is a database.
3. **Beside other data.** OSMF's reading: OSM and other data stay independent, and share-alike does not reach the other data, when a given type of thing is all OSM or all not OSM in a region and the two do not refer to one another
   ([Collective Database guideline](https://osmfoundation.org/wiki/Community_Guidelines/Collective_Database_Guideline_Guideline)). It is a guideline, not a ruling.

**Where GS2 does not clearly fit that guideline**
- A catalog course carries the OSM id of its map, so the two *do* refer to one another.
- In one state some hole maps are OSM, some drawn by GS2, and some a mixture of both.
- For courses found through OpenStreetMap, the name and position in the catalog come from it as well.

So it cannot be said today that share-alike stops at the shapes. The careful plan, which costs nothing now: treat every map that started from OSM, and the names and positions taken from it, as data to be offered on request under the ODbL
(`osm_read.mjs --maps` already writes exactly that file); keep B, C and E out of it; and have counsel confirm the line before the first statewide import.

## Scorecard facts

In the United States facts are not protected by copyright; a selection or arrangement can be ([Feist v. Rural, 499 U.S. 340](https://www.law.cornell.edu/supremecourt/text/499/340)). GS2 takes numbers, not the design. Two things remain apart from copyright:
the **terms of the website** (read first by `crawl.py`; a site that forbids robots is left alone) and **other countries**, where databases can have a right of their own (European Union, United Kingdom). The crawler is for the United States until that is answered.

Course and slope ratings are printed on the clubs' cards and are read from there only. They are issued by the golf associations; GS2 shows them as the club prints them and does not present itself as their issuer.

**Partnerships worth an application, none started:** the USGA's [approved vendor programme](https://www.usga.org/content/usga/home-page/handicapping/world-handicap-system/GPA-Program-Overview.html) (its interfaces include ratings), and state associations (Wisconsin State Golf Association, Golf Association of Michigan, Chicago District Golf Association, Minnesota Golf Association), which rate the courses.
Each needs the owner's signature and possibly a fee.

## Decisions for the owner, with counsel

1. Is the plan above (offer the OSM-derived part on request, keep the rest apart) the position GS2 wants? *Holds statewide imports.*
2. Does the catalog's reference to OSM ids carry share-alike into scorecard facts? *Holds statewide imports.*
3. Club terms: what may GS2 do with what a club enters, also after the club leaves?
4. Is a first batch of single, chosen courses acceptable before 1 and 2 are answered? They raise the same question at a smaller scale; golfers already open OpenStreetMap courses in the live app today.
5. Outside the United States: rights in databases, before any crawling there.
6. Whether to apply for the USGA programme or write to the state associations.
7. GS2 trained a small image network on Wisconsin shapes from OpenStreetMap. Does what it finds on public photographs carry the ODbL? Until that is answered, treat a map made from it as OpenStreetMap-derived (class A).
