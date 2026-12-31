# The course data engine

Offline tools that prepare courses for GS2: which courses a region has and their ground (OpenStreetMap), and what their own scorecards say (the clubs' websites).
They run on a development machine, never in the production Worker, and write nothing to GS2. What they make is a list and a package that an administrator looks at,
adds and publishes in Course Data Admin, Statewide Imports. No state, club or course has code of its own.

## Order of work

| | Tool | Reads | Writes |
|---|---|---|---|
| 1 | `osm_extract.py` | a region's OpenStreetMap file (`.osm.pbf`) | every course of the area with its whole ground, and what changed since the last run |
| 2 | `osm_read.mjs` | 1 | each course through GS2's own map builder: complete, partial, several layouts, nothing drawn, shapes held for a person |
| 3 | `crawl.py` | 1 and the clubs' websites | the scorecard documents, and for every club why there is none |
| 4 | `card_read.py` | 3, checked against 2 | each value with its place on the page, how sure it is, and what a person must look at |
| 5 | `state_list.py` | 2 and 3 | `src/courses/osm/<state>.json`, the list the app loads |
| 6 | `src/courses/<state>.json` | written by hand from the documents, compared with 4 | the package an administrator adds from |
| 7 | `sheet.ts` | 6 | `docs/review/p16/wisconsin/scorecards_batch_*.md`, to read beside the real card |
| 8 | `prove.mjs` | 1 and 6 | every hole of every prepared course opened in the real app on this machine |
| | `card_accuracy.py` | 4 and 6 | how often the reader is right, by field |

    python3 -m venv env && env/bin/pip install osmium shapely beautifulsoup4 pdfplumber pypdfium2 opencv-python-headless pillow      # and Tesseract 5 from the system
    env/bin/python tools/courses/osm_extract.py region.osm.pbf work --area US-WI --source <address of the file>
    node tools/courses/osm_read.mjs work/us-wi
    env/bin/python tools/courses/crawl.py work/us-wi crawl --hosts allowed.txt
    OMP_THREAD_LIMIT=1 env/bin/python tools/courses/card_read.py --crawl crawl --maps work/us-wi/maps.ndjson.gz --out cards
    env/bin/python tools/courses/state_list.py work/us-wi src/courses/osm/wi.json --crawl crawl
    npm run build && node tools/courses/prove.mjs work/us-wi src/courses/wi.json --out proof

Another state, province or country: the same lines with its ISO 3166-2 code (`--area CA-ON`), or `--whole NAME` for a country's own file. To offer it in the app it also needs its line in
`STATES` in `worker/stateSurvey.ts`. Each step goes on where it stopped and does again only what changed. Tests: `test_osm_extract.py`, `test_crawl.py`, `test_card_read.py` beside the tools (not in CI, which has none of these libraries).

## OpenStreetMap: source and licence

- Map data (c) OpenStreetMap contributors, [Open Database License 1.0](https://www.openstreetmap.org/copyright). The credit is in every file the tools write and on every map in the app.
  Values that come from OpenStreetMap keep that mark (`osm`), apart from scorecards, clubs' corrections and golfers' data, so that a published copy of the map part can be offered under the same licence. Whether
  GS2's own catalog is a "derivative database" that must be offered on request is a legal question: ask a lawyer before the first statewide import. Nothing is imported today.
- Used here: `us-midwest.osm.pbf` from download.openstreetmap.fr, 2.85 GB, data until 2026-12-29 01:25 UTC. Geofabrik has the same data by state; its downloads broke off from this machine.
- Take a region larger than the state. A file cut at the state line loses the pieces of shapes that lie beyond it; the area is cut here by the state's own boundary, and courses that cross it are kept whole.
- Never overwritten: a map a person verified, drew or corrected in GS2. A changed course is marked "Map changed since" for a person.

## Which software reads the scorecards

| | Decision | Why |
|---|---|---|
| Python's own `urllib` with SQLite | used | A few requests to each of some hundred small sites, slowly. Scrapy is made for the opposite; its queue, cache and retry add a framework for nothing |
| Beautiful Soup | used | Finds the links and reads tables on the page |
| Playwright | only with `--render` | For a page that is empty without its scripts. A browser costs a hundred times more than a request |
| pdfplumber, pypdfium2 (MIT, Apache/BSD) | used | The words of a PDF with their places, and its picture. PyMuPDF does the same but is AGPL or a paid licence |
| Tesseract with OpenCV | used | Free and on this machine. A photographed or drawn card is levelled first and each box read again by itself |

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
| Wisconsin clubs' sites | 53 sites, 639 requests |
| Cost | none |
