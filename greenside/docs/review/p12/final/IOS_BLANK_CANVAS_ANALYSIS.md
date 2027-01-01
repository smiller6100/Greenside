# Mapping workspace: blank map on iPhone — analysis without a WebKit engine

Status: **cause not confirmed.** No WebKit / iOS Safari engine is available in this environment; everything below was
established by reading the code that is live (commit `19749e4`, `src/components/admin12/MapWorkspace.tsx` and the
`.mw-*` rules of `src/styles.css`) and by running the current code in Chromium. Nothing here is a physical-device
result. The last section says what the phone has to report, and how.

## 1. What is proven

Proven by reading the live code (`19749e4`):

1. The base map was drawn as SVG `<image>` elements inside one group carrying
   `translate(w/2 h/2) rotate(rot) scale(k) translate(-cx -cy)`. `k` is the Web-Mercator scale: about 130,000 at
   zoom 17 and 1,000,000 at zoom 20. Each tile was therefore an image about 0.002 user units wide, placed at
   coordinates near 60-90 with seven or more significant decimals, and enlarged by five to six orders of magnitude.
2. Those `<image>` elements had no `onLoad` / `onError`. A tile that failed, or that loaded and was not painted, left
   the dark canvas colour with nothing on screen saying so.
3. A course with no stored location was opened on a default world camera, with tile requests for the whole world.
4. `new ResizeObserver(...)` was called with no check that it exists, and the map was drawn at a fixed 600 x 420
   until its first callback arrived.
5. The map height was `min(62vh, 620px)` (phones) and `calc(100vh - 330px)` (desktop).
6. Up to 120 tile images were requested per view.
7. Not present in the live code: `foreignObject`, a `crossOrigin` attribute on tiles, canvas or WebGL in the
   workspace. The service worker (`public/sw.js`) returns early for every request that is not same-origin GET, so
   tile requests never passed through it and no opaque response was cached or replayed.

Proven in Chromium on the current code (`ux/gap1_mapdiag_app_test.mjs`, `ux/p12f_workspace_journey_app_test.mjs`):

- tiles are ordinary `<img>` elements; every tile reports loaded or failed; a marker painted into the imagery at the
  course's coordinates is under the map centre north-up and after rotating;
- with every tile failing (HTTP error, or the connection refused) the editor says so and offers the plain grid;
- with `ResizeObserver` removed from the browser the workspace opens and measures itself;
- the diagnostics report states the true container size, pixel ratio, tile counts, centre, zoom, location source,
  geometry counts and user agent, and Copy puts exactly that text on the clipboard.

Not proven: which of the constructs below produced the blank map on the owner's iPhone. Item 1 is the leading
suspect because it is the only one that removes the imagery while leaving the rest of the editor working, and it is
gone from the current code; that is an inference from the code, not an observation.

## 2. Construct by construct

"Risk" is the known iOS Safari / installed-PWA failure mode. "Live" is `19749e4`. "Now" is this branch.

| Construct | Risk on iOS Safari / standalone PWA | Live (`19749e4`) | Now |
|---|---|---|---|
| SVG `<image>` under a very large transform | WebKit rasterises SVG images through a different path from HTML images; sub-unit image sizes under scales of 10^5-10^6 lose precision and have been seen to paint nothing or to be culled | Yes: every tile | **Removed.** Tiles are HTML `<img>` positioned in CSS pixels; the SVG holds vectors only, drawn in screen coordinates (no scale transform) |
| `foreignObject` | Mis-positioned or unpainted inside transformed SVG | No | No (asserted by the gate) |
| `100vh` | On iPhone `100vh` is the height with the toolbars hidden, so a `100vh`-based box is taller than what is visible; in an installed PWA it has also been reported as 0 for a frame after launch or rotation | Yes (`62vh`, `calc(100vh - 330px)`) | Phone and desktop rules use `100dvh`, with `100vh` only as the fallback for engines without `dvh`. One older desktop rule that still names `100vh` is overridden by the later rules |
| `ResizeObserver` timing | First callback can arrive after first paint; absent on old engines (the constructor throws) | Unguarded; 600 x 420 until the first callback | **Changed.** Measured synchronously at mount and on the next frame; observer used when present; window `resize`, `orientationchange` and `visualViewport` `resize` also re-measure. Gate: workspace opens with `ResizeObserver` deleted |
| `position: fixed` inside a transformed ancestor | A transformed (or animating) ancestor becomes the containing block: the "fixed" layer is sized to that ancestor, possibly 0 high | `.cda` (the admin shell) is `position: fixed`. The only transform animation near it, `html.gsl-reveal #root .frame`, applies to elements of class `frame`; the admin shell is rendered as the route's root element and does not carry that class, and no ancestor in `App.tsx` adds one | Same structure; by reading, no transformed ancestor. **Not verified on a device.** The report gives the container's measured rectangle, which shows this failure directly if it happens (zero or off-screen size). The full-screen editor is a fixed layer inside the fixed shell, which is allowed |
| `-webkit-overflow-scrolling: touch` on the scroller that holds the map | Legacy property; on older iOS it makes the scroller a separate compositing layer in which fixed descendants (the full-screen editor) mis-render | Yes, on `.cda-main` | **Removed** from `.cda-main` (it does nothing on iOS 13 and later, where momentum scrolling is the default) |
| Zero-size box with overflowing children under a transform | Compositing-layer culling: a 0 x 0 transformed element can be treated as empty and its overflow not painted | Not applicable (SVG) | Was present in the intermediate build (`.mw-tilebox` 0 x 0 at the centre, always transformed). **Removed:** the tile layer is a full-size box, transformed only while the map is rotated |
| Pointer events on SVG | `setPointerCapture` on an SVG element and `touch-action` on SVG are less reliable than on HTML elements; affects dragging, not painting | Yes | Still present (the vector layer takes the gestures). Does not explain a blank map; left as is. A gesture failure would show as a map that paints and cannot be moved |
| Image decode limits | iOS limits decoded image memory per page; images past the budget stay blank with no error event | Up to 120 tiles, each a 256 px JPEG, plus `decoding` default | Capped at 64 tiles per level. `decoding="async"` **removed** (an async-decoded image that is evicted paints blank without an error). The report counts image elements that actually hold pixels, separately from tiles that reported "loaded" |
| Memory limits on many large tiles | Tab is killed or layers are dropped | 120 x 256 px: about 31 MB decoded at most | 64 per level, two levels during a zoom change: under 35 MB decoded at most. Not a likely cause on its own |
| `crossOrigin` attribute | With `crossOrigin` set, a tile host that sends no CORS header fails the image | Not set | Not set (asserted by the gate) |
| Service-worker opaque responses | A worker that caches opaque cross-origin responses can replay a failed one indefinitely | Worker ignores cross-origin requests | Unchanged |
| Tile host blocked on the device | Content blockers, iCloud Private Relay or a managed network can refuse the imagery host | Silent | The report probes one tile as an image and as a network request and states which failed |
| Default world camera for a course with no location | Not iOS-specific: world tiles at zoom 1-2 under the same transform | Yes | Removed earlier: the editor asks for a location and requests no tile |

## 3. What was changed in this pass

- `src/components/admin12/MapWorkspace.tsx`: tile layer full-size and transformed only when rotated; tiles positioned
  from the box's top-left; `decoding="async"` dropped; size measured immediately and on window / viewport changes,
  `ResizeObserver` optional; a tile log (loaded, failed, last error and when); "Map diagnostics" entry below the editing tools (not in the full-screen editor, where it would take map height).
- `src/components/admin12/MapDiagnostics.tsx` (new): the report, in the shared dialog (visible X named "Close"),
  with Run again and Copy. Read-only; it sends nothing to GS2.
- `src/styles.css`: `.mw-tilebox`, desktop canvas height in `dvh`, `-webkit-overflow-scrolling` removed from
  `.cda-main`, styles for the report.
- `worker/index.ts`: the map view answers with the stored coordinate source (`coordSrc`) so the report can state it.
- Gate: `ux/gap1_mapdiag_app_test.mjs` (registered in `ux/run_app_gates.sh`).

## 4. What awaits the phone

Open Course Data Admin on the iPhone, open the course's Map, tap **Map diagnostics** (below the editing tools under the map; leave full-screen mode first), wait for
"Testing a tile…" to finish, tap **Copy**, and send the text. Do it once in Safari and once from the Home Screen app
if both are used. How to read it:

| The report says | Meaning |
|---|---|
| `Map container: 0 x 0` or a size far from the screen; or "editor is using 600 x 420" | Layout: the map box was not sized (viewport units, fixed-in-transformed ancestor, or no size measurement). The "resize observer fired N times" figure says whether the observer ran |
| `Tiles in this view: N wanted: 0 loaded, N failed`, probe "as a network request: failed: …" | The imagery host cannot be reached from that device; the message is the browser's own |
| Tiles failed, network probe "answered", image probe "failed" | The host answered with something that is not a picture (error page, blocked response) |
| `N loaded` but "0 of N image elements hold pixels" | Tiles arrived and were dropped: decode or memory limit |
| `N loaded`, all hold pixels, first tile element has a sensible size and position, map still blank | A painting fault in the engine with the present markup. The "topmost map element at the map centre" line says what covers the tiles |
| `Course location: none stored` | Not a rendering fault: the course has no location and the editor is asking for one |

Until that report exists, the blank map on iPhone is **not** claimed as fixed.
