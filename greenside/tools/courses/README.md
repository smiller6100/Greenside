# The course data engine

Offline tools that prepare courses for GS2: which courses a region has and their ground (OpenStreetMap), and what their own scorecards say (the clubs' websites).
They run on a development machine, never in the production Worker, and write nothing to GS2. What they make is a list and a package that an administrator looks at,
adds and publishes in Course Data Admin, Statewide Imports. No state, club or course has code of its own.

## Order of work

| | Tool | Reads | Writes |
|---|---|---|---|
| 1 | `osm_extract.py` | a region's OpenStreetMap file (`.osm.pbf`) | every course of the area with its whole ground, and what changed since the last run |
| 2 | `osm_read.mjs` | 1 | each course through GS2's own map builder: complete, partial, several layouts, nothing drawn, shapes held for a person |
| 3 | `places.py`, `discover.py` | 1 and open directories (OpenStreetMap, Overture Maps, Wikidata) | the official website of each course, or why it is not known; two sites that both fit are never decided by software |
| 4 | `crawl.py` | 3 and the clubs' websites | the scorecard documents, and for every club why there is none |
| 5 | `card_read.py`, `card_grid.py` | 4, checked against 2 | each value with its place on the page, how sure it is, and what a person must look at |
| 6 | `assemble.ts` | 5 and 2 | `src/courses/auto/<state>.json`: packages made by software alone. GS2 takes them only as unfinished drafts |
| 7 | `src/courses/<state>.json` | written by hand from the documents, compared with 5 | the package an administrator adds from. In this repository only what was here before Package 18; a new batch stays out of it (14) |
| 8 | `state_list.py` | 2, 3, 4, 5, 6 | `src/courses/osm/<state>.json`, the state's list, with each course's step, whether every nine is whole, and the holes its map still lacks. The server gives 6, 7 and 8 to administrators only |
| 9 | `sheet.ts` | 7 | `docs/review/p16/wisconsin/scorecards_batch_*.md`, to read beside the real card |
| 10 | `prove.mjs` | 1 and 6 or 7 | every hole of every prepared course opened in the real app on this machine |
| 11 | `solve.ts`, `compare.py` | 1 and 7 | which hole of the map is which hole of the card, how often that is right, and `fits` in 7 (`--mark`); every value of 5 beside 7 |
| 12 | `order.py` | 10 and 7 | `go` in 7: what can be published together, and in which order |
| 13 | `aerial.py`, `aerial_net.py`, `aerial_ground.py` | public aerial photographs, 1 | greens and tees of courses the map does not have, as places to look at in Build Course (`src/courses/ground/`) |
| 14 | `pack.py` | 6, 7, 8, 13 | one file with what the server does not have yet, for Statewide Imports, Add a course file. No release needed |
| 15 | `layouts.ts`, `coverage.py` | 2, 7, 8 | is every hole of every course on the card its own hole on the map (`--layouts`); then how many courses are complete, by state, and what each of the others lacks |
| 16 | `finish_time.mjs` | 1, 6 or 7 | what an administrator does to finish one course in the real app: taps, questions, and seconds of waiting. Looking at the ground is not in it |
| | `card_identity.py` | part of 5 | whose card a document is: its own signs, or yardages that follow the holes mapped there, against every neighbour |
| | `card_accuracy.py` | 5 and checked cards | how often the reader is right: precision, completeness and false certainty, by field |
| | `elevation.py` | public heights | an offline experiment, `docs/review/p17/aerial_and_elevation.md` |

    python3 -m venv env && env/bin/pip install -r tools/courses/requirements.txt      # and Tesseract 5 from the system
    env/bin/python tools/courses/osm_extract.py region.osm.pbf work --area US-WI --source <address of the file>
    node tools/courses/osm_read.mjs work/us-wi
    env/bin/python tools/courses/places.py work/us-wi places.ndjson
    env/bin/python tools/courses/discover.py work/us-wi places.ndjson --out sites.json
    env/bin/python tools/courses/crawl.py work/us-wi crawl --sites sites.json --hosts allowed.txt
    OMP_THREAD_LIMIT=1 env/bin/python tools/courses/card_read.py --crawl crawl --maps work/us-wi/maps.ndjson.gz --out cards
    node --experimental-strip-types tools/courses/assemble.ts work/us-wi cards src/courses/auto/wi.json --checked src/courses/wi.json --places sites.json
    env/bin/python tools/courses/state_list.py work/us-wi src/courses/osm/wi.json --crawl crawl --sites sites.json --cards cards --auto src/courses/auto/wi.json
    npm run build && node tools/courses/prove.mjs work/us-wi src/courses/wi.json --out proof
    python3 -I tools/courses/order.py src/courses/wi.json proof/proof.ndjson

Another state, province or country: the same lines with its ISO 3166-2 code (`--area CA-ON`), or `--whole NAME` for a country's own file. To offer it in the app it also needs its line in
`STATES` in `worker/stateSurvey.ts`. Each step goes on where it stopped and does again only what changed. Tests: `PY=env/bin/python bash tools/courses/run_tests.sh`, the same as the "Data engine" check on GitHub, which runs when something under `tools/courses` changes and takes no part in a release of the app.

## OpenStreetMap: source and licence

- Map data (c) OpenStreetMap contributors, [Open Database License 1.0](https://www.openstreetmap.org/copyright). The credit is in every file the tools write and on every map in the app. What the licence asks and what is still open: `docs/COURSE_DATA_SOURCES.md`.
- Used here: `us-midwest.osm.pbf` from download.openstreetmap.fr, 2.85 GB, data until 2026-12-29 01:25 UTC. Geofabrik has the same data by state; its downloads broke off from this machine.
- Take a region larger than the state. A file cut at the state line loses the pieces of shapes that lie beyond it; the area is cut here by the state's own boundary, and courses that cross it are kept whole.
- Never overwritten: a map a person verified, drew or corrected in GS2. A changed course is marked "Map changed since" for a person.

## Which software reads the scorecards

| | Decision | Why |
|---|---|---|
| Python's own `urllib` with SQLite | used | A few requests to each of some hundred small sites, slowly. Scrapy is made for the opposite; its queue, cache and retry add a framework for nothing |
| Beautiful Soup | used | Finds the links and reads tables on the page |
| Playwright | only with `--render` | For a page that is empty without its scripts. It obeys the same rules as a plain request: every address it wants to open passes the same check first |
| pdfplumber, pypdfium2 (MIT, Apache/BSD) | used | The words of a PDF with their places, and its picture. PyMuPDF does the same but is AGPL or a paid licence |
| Tesseract with OpenCV | used | Free and on this machine. A photographed or drawn card is levelled first and each box read again by itself |
| RapidOCR (Apache 2.0) | used | A second, different kind of reader, also free and on this machine. A value counts as certain only when two readers agree or the printed total decides |

No paid service, no AI service, no subscription.

## Sites and permission

`robots.txt` first, for everybody and for AI readers by name. One request at a time to a site, two seconds apart, at most eight pages and six documents. A refusal, a login or a CAPTCHA ends the visit and is written down
as `needs-permission`; nobody works around it. Listings and card databases are not the club and are never read. The USGA's terms forbid automatic reading of its services, so ratings are never collected from there.

## Time and size (measured 2026-12-31, four cores)

| | |
|---|---|
| Four states out of the 2.85 GB file, first time | 6 minutes. 3.5 seconds to read Wisconsin again after 200 changed courses |
| Requests to map servers | 0 |
| Work files for four states | reduced region 0.24 GB, the rest under 0.1 GB. Not in the repository |
| In the app | 0.6 MB for four state lists, about 100 KB compressed, loaded only when an administrator opens that state |
| Clubs' sites, four states | 2,107 known sites, 678 courses with documents. The crawl goes on where it stopped, on any machine: `crawl.py --load tools/courses/state/crawl_memory.json.gz` (addresses, dates, fingerprints; no documents) |
| Cost | none |

The photograph network needs PyTorch and rasterio besides `requirements.txt`; it is not part of the tests on GitHub (what is made of its answer is: `test_aerial_ground.py`).
