# P3 — Course data & mapping sources: free / already-licensed options (no new costs)

Status: research note, 2026-12-16. Written from the codebase and general knowledge **without network access**
(this sandbox blocks OSM / Overpass / provider hosts). Licence terms and quotas below must be re-checked against
each provider's current terms before any change in how GS2 uses them — nothing here is a verified quote.
Hard constraint: no new paid API, no new recurring service, no unauthorised imagery or map extraction.

## What GS2 already uses (no change proposed)

| Source | What it gives | How GS2 uses it today | Cost / licence notes |
|---|---|---|---|
| OpenStreetMap (Overpass mirrors, then api.openstreetmap.org fallback) | `golf=hole` lines (tee→green), `golf=green/tee/fairway/bunker`, `leisure=golf_course` boundaries | `parseHoleMap` → hole map, banked in `CourseCatalog.holemaps` | Free. ODbL: attribution ("© OpenStreetMap contributors") + share-alike for a derived *database*. Already attributed in the map band. Public Overpass mirrors are volunteer-run: keep the existing politeness (bounded bulk import, caching). |
| GolfCore (`GOLFCORE_KEY`) | Course search, scorecards (per-tee yardage, SI) | Search + detail, banked into the catalog | Existing key; free tier (~500 calls/month per in-code comment). Banking each card once keeps usage low. Check its terms on storing/redistributing cards. |
| GolfCourseAPI (`GOLF_API_KEY`) | Course search + scorecards incl. rating/slope | Search + detail, banked | Existing key; daily quota. Same storage-terms check. |
| Cloudflare Workers AI (vision) | Reads printed + handwritten scorecards | `/api/courses/scan`, `/api/scorecard/scan` (P3 adds printed metadata to the SAME call) | Existing Workers usage; P3 adds no extra AI call. |
| Crowd placement (golfers tap / GPS) | Tee + green points per hole | `/api/savehole` → `mergeHole` (confidence, corroboration, verified never downgraded) | Free; consent and accuracy gates already exist. |
| Nominatim | Course geocoding | `geocodeCourse` | Free with strict usage policy (≤1 req/s, identifying UA, cache). Already cached. |

## Free options worth evaluating next (no cost, no new service)

1. **OSM tee-box polygons (`golf=tee`)** — already parsed per hole (`holeTees`). P3's QA uses them to tell "the
   card tee is mapped, the line just starts at another box". Next step (no new source): let the hole view measure
   from the tee box that matches the selected tee's card yardage when one exists, instead of always the line's
   first vertex. Pure client change; needs on-device acceptance.
2. **`golf=pin` / hole `dist` tags in OSM** — some mappers tag hole length or pin; can be used as a second
   corroborating number in QA (never as the card).
3. **Printed scorecards** (golfer-uploaded, user-confirmed) — the strongest free source for par / SI / per-tee
   yardage / rating-slope. P3 ships the contribution path (unverified + provenance + candidates, never
   overwriting). Rights: a golfer photographing a public scorecard for their own round is fine; GS2 should store
   only the factual numbers, not the image (already the case — images are not retained).
4. **Contributing corrections back to OSM** — when course QA proves a hole line wrong, the fix belongs upstream
   (ODbL, free). Requires an OSM account and human edits; never automated from GS2 data.
5. **Club-published scorecards (PDF/website)** — free to *read* for verification by a course manager; do not
   scrape or redistribute wholesale. Fits the existing admin "Mark card verified" step.

## Licensed / paid options (listed for completeness — NOT proposed; would need owner approval)

- Commercial course-data providers (scorecards, ratings, GPS geometry) and the USGA/GHIN course rating database:
  authoritative ratings/slopes, but paid and/or partner-only. GHIN rating data is not freely redistributable.
- Commercial satellite imagery for hand-mapping beyond what the current basemap licence allows: not to be
  scraped; any tracing over imagery must respect that imagery's licence (Esri / Mapbox / etc. restrict derived
  data use differently from OSM's own imagery whitelist).

## Recommendation (no new cost)
Keep OSM + existing provider keys + crowd + scanned cards; rely on P3's provenance/candidate model and course
QA so disagreements are surfaced rather than silently resolved. Re-verify the two provider keys' storage terms
before expanding banking. Revisit paid sources only if the owner wants authoritative rating/slope coverage at
scale.
