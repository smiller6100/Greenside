# P3b (workstream G) — tee geometry, map keys, scorecard corpus, later association, discovery

Status: **merged into dev at `5f2f78f`; not deployed.** (Workstream branch `agent-abddf4aca8c6150bc`, base 914a02f; this
file was added in `f593cbc`. Reconciled by WS-LG against git ancestry; production remains `0c42f26`.)

## 1. Tee-specific geometry association

New `src/lib/teeAssoc.ts` (shared by worker and SPA).

- `teeBoxes(hole)` lists the mapped tee-box polygons of a hole (centroid, distance to green, position
  along / lateral to the first leg, on-hole test) plus the mapped line start as a pseudo-box.
- `associateTee(cardHole, mapHole, { tee, allTees, layoutOk })` returns `verified | probable | uncertain | none`
  with a confidence and plain-language reasons. Evidence used: hole identity/par, the box lying on this
  hole's corridor behind the green, distance fit to the card yardage (unique fit within max(12 yds, 4%)),
  separation from the next-best box, agreement of the box rank order with the card's tee order, layout
  identity (a boundary/par error forces `uncertain`). Probable needs confidence >= 0.8; capped at 0.95.
- **Tee coordinates are never inferred by scaling yardages.** The only origins used are the mapped line start
  or a mapped tee-box centroid; `verified` only comes from an admin confirmation stored per hole as
  `hole.teeSets[tee] = { c, box, verified: true, src: "admin", at }`.
- Golfer UI: verified -> "From White tee" and distances from that box; everything else keeps the concise
  "≈ mapped tee" and the mapped line start. The golfer client only knows its selected tee, so it never
  promotes a `probable` on its own; probable is an admin-QA proposal.
- Admin course QA (`CourseQAPanel`): new "Tee boxes · {tee} tee" section — per hole: card yards, status
  (confirmed / probable N% / uncertain / no match), the on-hole boxes ("≈N yds", "line start"), Confirm /
  Assign / Clear, and the reason. Backed by `POST /api/admin/courses/teeassoc` (admin-gated; coordinate is
  taken from the saved map's box centroid only) and CourseCatalog `/setteeassoc`. Existing verified data is
  kept; map re-saves carry `teeSets` over.
- **Legends hole 8 is NOT resolved.** Black card 410, map ≈409, White 343: on the real map the White box is
  either not mapped or not confirmed. Until an admin confirms a White box in course QA, the golfer sees
  "≈ mapped tee" with distances from the mapped line start. The fixture in the screenshots is synthetic
  ("Fixture Legends") and only demonstrates the workflow.

Screenshots: `hole8_before_390.png` ("≈ mapped tee", center ≈411 from line start),
`admin_tee_assoc_before_1280.png` (hole 8 White probable 95%, ≈345 box proposed; other holes uncertain),
`admin_tee_assoc_confirmed_1280.png`, `admin_tee_assoc_390.png`, `hole8_confirmed_390.png` /
`hole8_confirmed_1280.png` ("From White tee", center ≈345).

## 2. Rounded-coordinate map-key collision audit

Finding: saved hole maps were keyed by `lat4,lng4` only (≈11 m). Facilities sharing a clubhouse geocode
(North/South courses, 27-hole nines, same-site executive course) collided: one course's saved map, crowd
taps, admin coursemap and the client offline cache served the other course. `wantHoles` was only in the
edge-cache key, not the stored key.

Fix (backward compatible, no migration framework, in-DO `ALTER TABLE holemaps ADD COLUMN legacy_of`):
- New scoped key `lat4,lng4|<scope>` (scope = normalized course name; null for generic/unnamed -> legacy key).
- Read scoped first; if missing, read the legacy row and **copy** it to the scoped key only when it is safely
  the same course (`legacyAdoptable`: not claimed by another scope, map scope stamp matches, the OSM boundary
  name it was parsed from is the same course by `sameCourseName`, hole count compatible). The legacy row is
  never modified or deleted; admin QA reads with `adopt=0` (read-only).
- Writers (holeMap persist, savehole, admin coursemap) write the scoped key; coursemap also writes the legacy
  key only if absent. Old clients (no course field) get exactly the old behaviour.
- Client offline cache key `gs:holemap:lat,lng:n:scope`; it falls back to the legacy cache entry only if
  that entry is unstamped or the same scope.
- Locked played-course snapshots (round/cup course snapshots) are untouched — they don't reference map keys.
- Intentionally facility-level (unchanged): clubhouse board field registry and outing `courseKey`.
- OSM parsing now prefers the boundary whose name matches the course (`parseHoleMap` name hint).
- Residual: very old unstamped OSM legacy maps can be adopted by the first claimant at that coordinate (no
  worse than before; admin can re-map).

Tests: `worker/p3b_map_keys_routes_test.mjs` (40/0 — shared clubhouse North/South, adoption rules, legacy
untouched, old-client compatibility), `worker/p3b_tee_geometry_test.mjs` (56/0).

## 3. Scorecard recognition corpus

`ux/fixtures/scorecards/` — fictional catalog (Fox Hollow Golf Club, Fox Hollow Pines, Brookside Links 27-hole,
Willow Run Nine) and 14 synthetic cards rendered by `ux/scorecard_corpus_gen.mjs` (stroke "handwriting",
perspective, rotation, dim light, glare, noise, blur, crops, multiple tee rows, multi-course name collisions,
9- and 27-hole, deliberately wrong OCR, unknown course, namesake). `ux/scorecard_corpus_ocr.mjs` produced the
committed Tesseract 5 reads (dev-only, free, local; not used in production). Both read sets run through the
real post-read pipeline (`visionReplyToScan` -> `normalizeScan` -> `readyToImport` -> `/api/courses/identify`)
in `worker/p3b_scorecard_corpus_test.mjs` (72/0).

| Read set | Score cells | Correct | Flagged for review | Wrong, undetected | Unreadable cards | Course right on top | Confident-but-wrong course | Tee wrong |
|---|---|---|---|---|---|---|---|---|
| Simulated vision read (seeded error model) | 486 | 421 (86.6%) | 28 (5.8%) | 37 (7.6%) | 0 | 10/10 | 0 | 0 |
| Tesseract 5 on the degraded images | 486 | 15 (3.1%) | 341 (70.2%) | 58 (11.9%) | 2 | 7/10 | 0 | 1 |

Fixes the corpus drove: a 27-hole facility was "confident" from name+town alone -> multi-nine cards capped at
75% with "choose the nines you played"; a tee was recognized when the reader dropped yardage rows -> a tee
is only recognized when exactly one yardage row is printed (new `rows` field in the vision prompt). Ambiguous
names (b01, e02) and the 27-hole card always require the golfer to choose; nothing is attached before that
(`import_confirm_ambiguous_*`, `import_confirm_27hole_*` screenshots).

Interpretation: undetected-wrong cells are "plausible" digits (e.g. 4 read as 5); the review screen is the
control. Tesseract is far weaker than the production vision model on handwriting — it is a pessimistic
lower bound, not a production measure. Remaining Tesseract tee error (d01): the reader dropped the White
row and only one yardage row was detected, so the single-row rule could not see it.

**Real-photo acceptance is outstanding.** All images are synthetic. The owner needs to supply real scorecard
photos (several courses, lighting, handwriting) and run them through the production scan endpoint before this
can be called accepted.

## 4. Later course association

`attachCourseToRound(orig, rebuilt)` (`src/lib/scorecardImport.ts`) is used when a previously imported round
is later attached to a catalog course: keeps round code, player ids, "me", played/ended dates, account/env,
source and stats; merges reviewed scores over the original (a blank never erases); takes course/tee/par/SI
from the catalog; records `importedCourseName` and `courseAttachedAt`. Same record replaced, so History /
Stats / handicap recompute from one round with no duplicate. Test: `worker/p3b_later_assoc_test.mjs` (27/0).

## 5. Automated course discovery / mapping — research

- Already lawful and free in the app: admin OSM bulk import (`/api/admin/osm-import`, `IMPORT_REGIONS`) —
  Overpass bbox queries for `leisure=golf_course` + `golf=*`, with User-Agent and backoff. OSM data is ODbL:
  attribution ("© OpenStreetMap contributors", already shown) and share-alike on derived databases.
- Overpass public instances: fair use (no heavy/parallel bulk; ~10k queries/day guidance). Nominatim: max
  1 req/s, no bulk geocoding — not suitable for discovery.
- Best free offline route (not implemented): Geofabrik regional `.osm.pbf` extracts + `osmium tags-filter`
  for `golf=*`/`leisure=golf_course`, preprocessed offline into catalog seeds. Not implemented here because
  the sandbox has no network access to Geofabrik and no osmium; it would also need an owner decision on
  storing ODbL-derived data.
- Aerial geometry extraction (`automapper/`) is a separate research track from scorecard identification:
  NAIP imagery (public domain, free via Planetary Computer) is usable; third-party model weights without a
  license grant are not; tracing Esri/Google imagery is not lawful under their terms.
- Decision: no new discovery implementation in this workstream.

## Limitations / deferred

- Real-photo scorecard acceptance outstanding (owner photos needed).
- Legends hole 8 remains unverified until an admin confirms the White tee box on the real map.
- Golfer client never shows "probable"; only admin-confirmed boxes change the origin.
- Unstamped legacy OSM maps: first-claimant adoption (pre-existing behaviour).
- OSM offline extract pipeline researched, not built.
