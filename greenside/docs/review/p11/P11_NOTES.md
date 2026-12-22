# Package 11 — root causes found (owner-reported course defects)

Investigated against production (greensidestrokes.com, prod `2442a6d`) on 2026-12-22.

## "The Legend(s) at Brandybrook": can't find course, zero-yard holes, duplicates
Search "brandybrook" on prod returned two listings:
- `c_d2f4a679` "The Legends of Brandybrook", Wales WI: saved catalog card, provenance `round` (photo scan),
  **no coordinates**, tees `Elders, Junior, Handicap, Par`, default tee **`Handicap`** (all yardages 0).
- `skd3626a` "The Legend At Brandybrook", Wales, WI: scorecard-provider listing with coordinates.

Findings:
1. **Every provider course 404s on prod.** `/api/courses/<id>` accepted numeric ids only; GolfCourseAPI ids are
   now alphanumeric (`skd3626a`, `t5qtw9te`, `3j4b4ar8`, `h09qjfv6` all 404). Any course not already banked in
   GS2's catalog showed "no scorecard". Fixed (route accepts `[A-Za-z0-9]{1,32}`).
2. **Scanned row labels became tees.** The scan stored the Par and Handicap rows as tees and made "Handicap" the
   default tee, so every hole had 0 yards. New `worker/cardSanitize.ts`, applied on catalog save and read:
   row-label tees and rows whose values are all <= 20 are dropped; default tee must be a real tee; hole yards are
   refilled only from a real tee; a remaining 0 means unknown (`yardsMissing`). Pars and SI are never altered.
3. **The scan itself is misread** (par 3 at 330 yd, par 4 at 136 yd, pars that do not match the OSM course).
   The existing trust check scores it 0.05 ("review"). It is not auto-corrected; search now prefers the
   better-quality listing, and the provider card replaces it through the existing precedence rules when banked.
4. **Duplicates.** `src/lib/courseAlias.ts` alias key ("legend brandybrook" for both). Search keeps one listing
   (verified > saved confidence > provider). Catalog save resolves exactly one alias match (same town or blank)
   to the existing record, so history keeps its id; ambiguous matches create a separate record.
5. **No coordinates.** Geocoding "The Legends of Brandybrook" timed out on prod (>30 s: rate-limited Nominatim +
   Overpass chain, failures not cached). The self-heal now borrows coordinates from a catalog alias first and
   also tries the alias name with the provider.
6. **OSM is fine.** `/api/holemap?lat=43.0066&lng=-88.3545&holes=18&course=The Legend At Brandybrook` on prod
   returns 18 holes (tees, greens, pars 4-5-4-4-4-3-4-5-4 / 4-4-3-4-4-5-3-4-4, osmName "The Legend at
   Brandybrook"). The "can't find course automatically" came from the missing coordinates, not from OSM.

Not verifiable from this environment: provider responses for the new id shape (no provider key/host here) and
the deployed geocode path. Both need a post-deploy check.

## Other owner reports
- Minus on an unrecorded hole: the Ryder Cup scorer returned early (`if (d < 0 && b == null) return`). Removed.
  Everyday/league/outing/tournament scoring already recorded par-1.
- Fairway left/right shown as unknown: fixed in Package 9 (STATS9, live since 2026-12-18). Older rounds have no
  side stored, and Stats reports that honestly.
- Shotgun: groups filled holes front-first and were all labelled "A". Now the owner rule (see tourFormats
  `shotgunSlots`), shared by tournaments and outings.

## Corrections after ChatGPT's review of 3f1084a (findings A-E)
Items 4 and 5 above were revised: a name match no longer associates records or supplies coordinates.
- **A. Provider conversion** (`worker/providerCards.ts`, pure and unit-tested). GolfCourseAPI: men's AND women's
  tees kept (a women's tee sharing a men's name is "<name> (W)"), each with its own par, stroke index, course
  rating and slope. A missing or implausible par is 0 (unknown), never 4. A stroke-index row that is not a
  permutation of 1..N is unknown for that tee, never estimated and never copied from another tee. Yards 0 =
  unknown. Holes are numbered in the provider's order (its schema has no hole numbers). GolfCore: every layout
  kept, each tee labelled "<layout> · <tee>" with that layout's par/SI. An invalid body, a changed schema or a
  course without holes is a 502, not a year-cached empty card. Provider caches bumped (course v5, gc v3).
  Photo scan: an unreadable par is 0, not 4. A round whose stroke index was estimated (shown as "estimated" to
  the golfer) banks it as unknown in the shared catalog. Round setup names any hole with no par and opens the
  card. 27-hole catalog banking no longer defaults par to 4.
  Downstream: `hasUsablePar` already excludes rounds with unknown par from to-par stats and handicap.
- **B. Search** (`poolListings`). An exact duplicate means the same name in the same town with no conflicting
  coordinates. Alias spellings collapse only with evidence (same known town without conflicting coordinates, or
  coordinates within 3 km). Two listings from the same source with different ids never collapse. Covered: same
  name in a different town, state or country; same facility, different layouts; alternate names; missing town;
  conflicting coordinates; different provider ids.
- **C. Identity evidence** (`src/lib/courseAlias.ts`). `aliasCandidates` (name and compatible town) only
  produces candidates. The catalog associates a save with an existing record only when `corroborated` holds:
  both records have coordinates within 3 km, and it is the only candidate. Blank town and no coordinates never
  associate; the save becomes a separate, recoverable record.
- **C (CI finding).** On CI, which can reach the real geocoder, a name-only listing got a location looked up from
  its own name, and that location then "corroborated" the alias, which is circular evidence. A round's catalog
  save now marks coordinates geocoded from the name (`coordsFromName`), and those never associate records. The
  test stubs the geocoder to reproduce this, and blocks all other outbound calls so it gives the same result on
  every runner.
- **D. Coordinates.** Name-based coordinate borrowing removed; only a geocoder result is stored. A save with
  null coordinates never erases a stored location (COALESCE). `setcoords` refuses invalid or null values.
  Renaming a verified course keeps its location.
- **E. Sanitizer.** Refill is per hole, by hole number (and nine), with no positional guess unless an unnumbered
  tee has exactly as many holes as the card. Implausible yards (<50, >800, negative) are blanked and reported.
  A row is a tee only if most of its values are plausible lengths. Bad par and invalid stroke indexes are
  reported, never changed. Structural defects found at save time are kept in `scan_issues` (in-DO column add, no
  migration). A card with such defects is returned as `needsReview` and is never `verified` until an admin
  verifies or corrects it.
- **Tests.** `worker/p11_course_data_test.mjs` has 94 checks. Expected values are written from the fixture
  scorecards, not from the converter. Provider replies are stubbed through the real route: complete card, 429
  with retries, a 429 then success, outage, invalid body, schema change, no holes, a real miss, and errors not
  cached. Fixtures: `worker/fixtures/p11_gca_course.json` and `p11_golfcore_course.json` are synthetic values in
  each provider's published response format, not an authoritative card.

### Still outstanding (cannot be done from this environment)
- **Live provider smoke test.** This container has no provider key or provider network access, so provider
  behaviour has been verified against format-faithful fixtures only. This is a release acceptance item: after
  an authorized deploy, open 3 provider courses (including t5qtw9te) and compare them with their published cards.
- **Brandybrook authoritative comparison.** The official scorecard is not reachable from here. The production
  record still holds the scanned pars and stroke indexes, which are now flagged needs-review. Needed: a photo or
  link of the official card (owner), then a hole-by-hole comparison and an admin correction through the existing
  correction path, which keeps history and never recalculates finalized competitions.
- **Fairway.** Reproduced through ordinary UI on fresh rounds: `ux/stats9_app_test.mjs` covers missed left and
  right on the strip and the map dock, reload, a second device, History, and Stats on two devices. 64/0.
