# Owner-reported defects: confirmation in the running app

Builds compared, both run locally (built SPA + the real Worker in miniflare, Playwright Chromium):

- **Production build** `19749e4`, built from git history (`git archive`), never the live site.
- **Current build**: `92690e7` plus this commit.

One script drives the same steps on both: `ux/owner_defects_app_test.mjs` (registered in `ux/run_app_gates.sh`).
On the production build it runs as `OWNER_BUILD=<old checkout> OWNER_PHASE=before`; "reproduced" means a check that
states the owner's expected behaviour failed there. On the current build it is the gate: 292 checks, 0 failing.
Production was never contacted (`blockProduction` on every context).

**Chromium is not an iPhone.** Phone runs used a 390 x 844 touch viewport (defect 1 also used an iPhone user agent
and pixel ratio 3). No WebKit engine is installed here. Nothing below is an iPhone verification.

Evidence: `owner_<n>_before_<viewport>.png` (production build) and `owner_<n>_after_<viewport>.png` (current build)
in this folder.

| # | Defect | Reproduced on production build | Root cause | Fix commit | Gate | Still unverified on a physical iPhone |
|---|---|---|---|---|---|---|
| 1 | Blank admin map: dark-green canvas, controls, scale, attribution, no imagery or geometry | **Yes, the exact picture**, whenever no tile is painted (host refused, non-image answer, undecodable tile, 503, no answer) on a course with nothing mapped. Also: with no `ResizeObserver` the workspace did not open at all. Not reproduced with tiles reachable: Chromium painted the old SVG tiles. | The editor drew tiles as SVG `<image>` with no load / error handling, so any tile failure left the background colour and said nothing. Which failure the phone had is **not known** (see below). | `c286e47`, `63b0b01` (earlier; none needed here) | `owner_defects_app_test` section 1; `gap1_mapdiag_app_test`; `p12f_workspace_journey_app_test` | Everything. Whether imagery paints in iOS Safari and in the Home Screen app. Needs the owner's "Map diagnostics" text from the phone. |
| 2 | Clubhouse and TV mode show only "No groups on the course right now" | **Yes**: TV mode at 1920, 1280 and 390, and staff Clubhouse at 390 and 1280, had no map of any kind. | The display was a pace list only; the course was drawn only through a live round. | `385d480`, `aed8cc2` (earlier) | section 2; `display_course_app_test`; `display_gap3_app_test` | Layout on the phone's Safari; a real TV browser. |
| 3 | History edit allowed only the date | **Yes**: the sheet had the date and one link; "Edit scores, putts and fairways" landed on the Start screen for a round ended on that phone; no tee or course control; the server had no card-correction route (404). | The round was still marked "ended on this device", so its link bounced to Home; course / tee correction did not exist. | `85f50c5`, `61d4ddb`, `c9f44c0` (earlier) | section 3; `p12e_integrity_app_test`; `rv1_golfer_app_test`; `p12_history_app_test` | Touch behaviour of the sheet and the date control in iOS Safari. |
| 4 | Nonfunctional History buttons | **Yes**: "Open live view" landed on the Start screen (so Share could not be reached); delete had no Undo. Open, Edit sheet, delete confirm, Recently deleted, filters, Resume and "Enter a past round" worked. | Same "ended on this device" block as 3; no Undo on the deletion notice. | `c9f44c0`, `c59746d` (earlier) | section 4 (every button clicked at 390 and 1280) | The native iOS share sheet (the gate records the call; Chromium has no share sheet). |
| 5 | Clipped Recent Rounds chart values | **Yes**: the latest round's value was cut off the top of the chart at 320, 390, 430, 1280 and with larger text, whenever the latest round was the highest. | Fixed chart margins; the label was drawn above the top point with no room. | `85f50c5` (earlier). **This commit**: Scoring-by-par tiles ran off the screen at 320 px with larger text. | section 5 (320 / 390 / 430, each also with larger text, and 1280; three data sets) | Real iOS Dynamic Type / Safari text zoom (the gate scales font sizes by 1.3). |
| 6 | Recently searched asks for a scorecard scan | **Yes**: pick a catalog course, start a round, come back: tapping it under Recently searched said "No scorecard on file ... Scan it once". **Also reproduced on `92690e7`: it was not fixed.** | Starting a round remembered the course a second time without its catalog id; that newer id-less entry hid the first, and an id-less entry cannot load a scorecard. | **This commit** | section 6 (signed-in phone, guest desktop, and a phone holding the old id-less entry) | Nothing engine-specific; the owner's phone holds old entries, which are now looked up by name on tap. |

## 1. Blank map: what was tried and what it showed

Each condition was run on both builds on the phone profile; the first two refused-host rows also on desktop.

| Condition | Production build | Current build |
|---|---|---|
| Tile host reachable | Imagery painted | Imagery painted |
| Service worker installed and controlling the page, standalone display mode | Imagery painted | Imagery painted; tile requests reach the network; no cross-origin response in the cache |
| Reduced data (Save-Data header, `prefers-reduced-data`) | Imagery painted | Imagery painted |
| No `ResizeObserver` | **Workspace does not open** (page error) | Imagery painted |
| Map box 0 px tall at first layout | Imagery painted | Imagery painted |
| Tile host refused | **Silent blank canvas** | "Satellite could not be loaded", plain measured grid, Retry |
| Tile host refused, course with nothing mapped | **Silent blank canvas: the reported picture** (`owner_1_before_phone.png`) | Explained, grid (`owner_1_after_phone.png`) |
| Host answers with a non-image page | **Silent blank canvas** | Explained, grid |
| Tiles arrive, cannot be decoded | **Silent blank canvas** | Explained, grid |
| Host answers 503 | **Silent blank canvas** | Explained, grid |
| Host never answers | **Silent blank canvas** | "Satellite is taking a long time to load" |
| Course with no stored location | World map | "No location", asks for one, requests no tile |

Configuration checked (asserted by the gate): no Content-Security-Policy meta tag in `index.html`; no `_headers`
file; `wrangler.jsonc` adds no headers; the Worker's `/api` answers carry no CSP, Cross-Origin-* or
Permissions-Policy header; `sw.js` returns before `respondWith` for every cross-origin request. Nothing the app
ships blocks `server.arcgisonline.com` or `tile.openstreetmap.org`.

What this does and does not establish:

- The reported picture is what the production build shows whenever tiles are not painted, for any reason.
- It is **not established which reason applied on the owner's iPhone**: a tile host blocked on the device, or
  WebKit not painting the old SVG tiles (the leading suspect in `../final/IOS_BLANK_CANVAS_ANALYSIS.md`). That
  second case cannot be produced in Chromium.
- One case stays silent in the current build: tiles that report "loaded" and are then not painted by the engine.
  A page cannot detect that. The "Map diagnostics" report is how the phone would show it.

## Same defect in other areas

- Defect 6: the fix is in the shared course picker and course memory, so the sheet picker used by Ryder Cup,
  leagues, tournaments, outings, round import and History "Change course" gets it too. Only the everyday Home
  picker is driven by the gate.
- Defects 3 / 4: the ended-round block also affected join links; already fixed and gated in `rv2_golfer_app_test`.
- Defect 5: the Recent rounds chart is the app's only data chart drawn as SVG with value labels; the rest of the
  Stats page is checked by the same clipping probe.
- Defect 2: Live Course, the spectator page and tournament displays are covered by `display_gap3_app_test`.

## Not done

- No WebKit or device run of anything.
- The sheet variant of the course picker has no separate recents check in the gate.
- The full gate list and full worker suite were not run (targeted runs only, as directed): this gate,
  `rshared3_coursepicker_test`, `p11_tee_flow_test`, `p3_course_test`, `stats9_app_test`,
  `p12e_integrity_app_test`, `netguard_static_test`, `evidence_static_test`. Typecheck: 113 errors (baseline 113).
