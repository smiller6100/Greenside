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
