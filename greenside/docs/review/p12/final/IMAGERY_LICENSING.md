# Base-map imagery in the mapping workspace: licensing and permitted use

Scope: the two reference layers the Course Data Admin mapping workspace can show under course geometry, and what an
administrator does with them (looks at them, and traces tees, greens, centrelines, fairways, bunkers and water).

## How this document was checked

- **Checked in this session, by running it:** both tile hosts answer an unauthenticated browser request with an
  image. `server.arcgisonline.com` (Esri World Imagery) returned `200 image/jpeg` with
  `Access-Control-Allow-Origin: *`; `tile.openstreetmap.org` returned `200 image/png`. The workspace painted real
  tiles from both in the running app (`ux/p12f_imagery_live_check.mjs`, screenshots `live_esri_*` and `live_osm_*`
  in this folder).
- **Not checked in this session:** the licence texts themselves. The pages that hold them (esri.com, arcgis.com,
  osmfoundation.org, openstreetmap.org) are not reachable from the development environment. The summary below is
  written from the publishers' terms as generally published. **The owner should read the current terms at the links
  given before relying on any statement here.** Nothing in this document is legal advice.

## What the application does with the tiles

| | Behaviour |
|---|---|
| Fetched by | The administrator's (or golfer's) browser, directly from the publisher. The GS2 worker never proxies, stores or re-serves a tile. |
| Stored | No. The service worker handles same-origin requests only; tiles are not cached by GS2 and not bundled with the app. |
| Bulk download | None. Only the tiles for the view on screen are requested (at most 64 per view). No prefetch, no offline packs. |
| Attribution | Always on the map, in the footer next to the scale bar, and never covered by it: "Imagery © Esri, Maxar, Earthstar Geographics" for satellite, "Base map © OpenStreetMap contributors" for the street map, and "Map data © OpenStreetMap contributors" for course geometry. An imagery credit is shown only while that layer is actually on screen. |
| Request headers | The browser's own (referrer and user agent). Nothing is stripped; no cache-busting parameters are added. |
| Volume | Administrator use only in this workspace: a handful of people, a few hundred tiles per mapping session. (Golfers' hole view also uses Esri World Imagery; that predates this work and is the larger share of requests.) |

## Esri World Imagery (satellite layer)

Publisher terms to read: Esri Master Agreement and the "World Imagery" item terms of use on ArcGIS Online; Esri's
attribution requirements for basemaps.

- **Displaying it:** Esri's basemaps are licensed services. The endpoint the app uses
  (`server.arcgisonline.com/.../World_Imagery/MapServer/tile`) answers without a key, but answering without a key is
  not the same as being licensed for use in a third-party product. Esri's current route for use in a non-Esri
  application is an ArcGIS Location Platform (or ArcGIS Online) account with an API key, which has a free tier and
  then usage-based pricing.
- **Attribution:** required, and shown.
- **Tracing (deriving geometry from the imagery):** Esri has publicly permitted tracing of World Imagery for
  OpenStreetMap editing. Whether tracing it into GS2's own course database is permitted depends on the licence GS2
  holds; under the unauthenticated endpoint GS2 holds none that says so.
- **Storing / redistributing tiles:** not permitted without specific terms; GS2 does neither.

**Owner decisions (Esri):**
1. Whether to open an ArcGIS Location Platform account and move the tile requests to the keyed endpoint. This is the
   step that puts display on a documented licence. It may create a recurring cost above the free tier, so it has
   **not** been done or configured here.
2. Whether to rely on Esri imagery for tracing into the GS2 course database, after reading the item's terms or
   asking Esri. Until that is settled, the lower-risk practice is to treat satellite imagery as a visual check of
   geometry that comes from OpenStreetMap or from the course itself, and to record on publish what a position was
   checked against (the workspace already asks for a reason on every publish).

## OpenStreetMap standard tiles (street-map layer)

Publisher terms to read: OpenStreetMap Foundation "Tile Usage Policy"; openstreetmap.org/copyright (ODbL).

- **Displaying it:** the tile servers are run on donated resources. The policy allows use by applications subject to
  conditions: visible attribution ("© OpenStreetMap contributors"), a valid referrer / user agent, no bulk
  downloading or prefetching, respect for cache headers, and no "heavy use". There is no service guarantee and access
  can be withdrawn. Light administrator use fits the policy as generally published; putting the street layer in front
  of every golfer would not, and is not done.
- **Attribution:** required, and shown.
- **Tracing:** the map data is under the Open Database Licence. Geometry traced from the OpenStreetMap map is a
  derived work of that data: it must be attributed and, if GS2 distributes a database derived from it, the
  share-alike terms apply to that database. GS2 already builds course maps from OpenStreetMap golf geometry and
  attributes it, so this is the same position the product is already in, not a new one.

**Owner decisions (OpenStreetMap):**
3. Confirm that the existing treatment of OpenStreetMap-derived course geometry (attribution in the hole view and the
   workspace) is the position the business wants under the ODbL, including the share-alike consequence for the
   derived course-geometry database.
4. If street-map use ever grows beyond administrators, move to a tile provider with a commercial plan. Not needed now.

## What was built so that missing or unlicensed imagery cannot cause wrong geography

- The editor always says which layer is on screen and whether it is painted: satellite, street map, plain grid,
  loading, or unavailable (with retry, switch layer, or continue on the grid).
- Either layer can be switched off by the administrator; the editor works on the plain grid with a scale.
- A position placed or moved while no imagery or street map was painted is flagged on the draft. Publishing such a
  draft is refused by the server until the administrator states what the positions were checked against; the
  statement is stored on the revision and in the audit trail.
- If the owner decides a layer must not be used, it can be removed by deleting its entry from `LAYERS` in
  `src/components/admin12/MapWorkspace.tsx`; nothing else depends on it.
