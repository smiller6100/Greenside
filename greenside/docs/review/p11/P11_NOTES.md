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

## Follow-up review of cab3fde (sections 2-6)
- **Official Brandybrook card** (2026, owner photo of the same card ChatGPT located on thelegendclubs.com): transcribed
  by hand into `worker/fixtures/corpus/legend_brandybrook_2026.json`. Every row is checked against the card's printed
  OUT/IN/TOT, and both handicap rows are checked as permutations (`worker/p11_corpus_test.mjs`, 46/0). The card has
  three par rows: Black (par 71, hole 9 par 3), Blue/White/Gold (par 72), and ladies (par 72, hole 8 par 5). It also
  has two handicap rows, men's and ladies'. They are NOT flattened: each tee keeps its own row.
  Printed rating/slope is kept per tee. Ambiguities are listed in the fixture, not guessed: the rating box says
  "Junior" but the tee row says "Teal", so Teal's rating is unknown; and the card does not say which par/SI row a
  player of the other gender uses on a tee.
- **Production record vs official.** Pars differ on 9 holes against the men's row: 2, 3, 6, 7, 8, 13, 14, 15, 16. The
  review listed 8; hole 8 also differs (scan 5, men's 4, which is the ladies' value). The scan's stroke indexes equal
  the men's row. Its "Elders"/"Junior" yardages match no 2026 tee.
- **Correction path.** The admin correction route now accepts a full card replacement, with a reason and evidence
  required. The replacement must pass the sanitizer with no structural issue, and every tee needs par and SI on every
  hole. The complete previous card is kept in the correction log. Rounds keep their own snapshot, so no recorded score
  or finalized result changes. The ready payload is `docs/review/p11/brandybrook_correction.json`; applying it to
  production needs an authorized deploy and the admin key (owner).
- **Tee/layout data flow (UI).** In CoursePicker, each tee now carries its own holes (numbers, par, SI). The layout,
  tee facts, the competition block and the confirm step all use the SELECTED tee's holes, and a 9-hole layout tee
  gives 9 holes. Home already used the selected tee's holes. Its par/SI editor now changes the selected tee plus the
  tees that shared the old value, so a tee with its own par keeps it. `ux/p11_tee_flow_test.mjs` (running app, real
  worker, official card): 22/0. Everyday Home Red/Black, import Red/Black, a 9-hole layout, and the editor case.
  Every check was confirmed to fail on the previous code (7 picker checks plus the editor check).
  Downstream consumers (league EventEditor/SeasonSetup, TourSetup, import) take holeNums/pars/si/yards/rating/slope
  from the pick, so they receive the selected tee's values.
- **Identity evidence** (`CourseCatalog /upsert`):
  1. A stable provider mapping (`ext_ids`, e.g. `{"gca": id, "golfcore": slug}`) is authoritative.
  2. The exact name+town key is only a candidate. It is refused on conflicting coordinates (> 3 km), a different id
     from the same provider, or a provider listing with a different hole count (another layout). A refused match
     becomes its own record under a disambiguated key.
  3. An alias spelling associates only with the same known town and coordinates within 3 km, where BOTH coordinates
     come from an independent source (provider/admin/geometry), no provider id conflicts, and it is the only
     candidate. A blank town never associates; the documentation now matches the code.
  Search still shows alias-matched saved listings as one entry (display only, the other kept as an alias), so the
  owner does not see duplicates while the records stay separate and recoverable.
- **Coordinate provenance** (`coord_src`, persisted): admin > geometry > provider > user > geocode > estimate;
  legacy NULL ranks with geocode. A location is written only over a missing or lower-ranked one. A verified course's
  location changes only by admin. Null never erases. Name geocodes are recorded as `geocode` on every path: round
  creation, provider ingestion, catalog self-heal, and the admin bulk map. They stay `geocode` across saves and
  reloads and are never identity evidence.
- **Provider validation.** GolfCore now gets the same checks as GolfCourseAPI: invalid JSON, a missing or empty
  layouts list, tees without holes, or duplicate hole positions is a 502, not cached. Stroke-index rows use the same
  permutation rule. Printed totals are kept as `printedTotal`, with `knownTotal`, `yardsComplete` and
  `totalMismatch` reconciling them, never concealing a discrepancy. `worker/p11_identity_test.mjs`: 29/0.
- **Competition use.** The competition picker refuses a card flagged needsReview, or one with no stroke index on
  file, in addition to the existing par/SI/data-check/par-integrity blocks. Server side, Cup/league/tournament
  snapshots already pass `snapshotInputProblems` (par/SI/hole identity).
  **Gap:** the catalog's needsReview flag is not yet enforced server side for competition snapshots.

### Not done in this milestone
The full facility/course/layout/tee data model (separate tables), a reconciliation admin tool, Merrill Hills /
Bristlecone / Bergamont corpus cards (official PDFs are not reachable from this container; the owner photo covered
Brandybrook only), server-side needsReview gating, and live provider acceptance.

## Review of 43c3761 (identity, scorecard integrity, provenance, server gate)
- **Identity.** A name+town key match now needs POSITIVE evidence: both locations within 3 km, or the identical card
  (holes, par, known SI). A missing location is not evidence; neither is the absence of a conflict. A round started
  from a picked catalog course names that record (`courseId`).
  Provider mappings now live in a table `course_ext` with a primary key (provider, external id), so one provider
  listing maps to exactly one record. The JSON `ext_ids` column is only a display copy, and no LIKE lookup remains.
  A mapping already held by another record is never remapped; it is returned as a conflict instead.
  A record keeps its own name unless matched on its exact key; other spellings are kept as historical `aliases` and
  found by search. Concurrent imports of one listing make one record (DO serialization plus the primary key).
- **Defects found and fixed this round.**
  1. Automatic alias association ignored hole count: a 9-hole "Wanaki" listing would merge into the 18-hole record.
     It now requires the same hole count.
  2. Association and mapping matches renamed the record to the incoming spelling.
  3. The tournament routes (org and private) fabricated par 4 / SI 18 for unknown values. Unknown now stays unknown
     and is refused by the gate.
  4. The QA panel's correction history was always empty (the QA route did not return it).
  5. Rename wiped provider and admin locations.
- **Reconciliation tool** (admin API; a UI panel is outstanding):
  - `GET /api/admin/courses/duplicates`: alias-key pairs with evidence and a verdict: likely-same, ambiguous or
    distinct. Distinct means a different id from the same provider, another hole count, or > 3 km apart.
  - `POST /api/admin/courses/merge`: preview, then merge. A reason is required; an ambiguous pair also needs a typed
    confirmation and evidence; a distinct pair is refused. The operation is idempotent (`opId`). The absorbed record
    is never deleted: `merged_into` points at the survivor, so old references resolve. Provider mappings move to the
    survivor. Plays are counted once. The absorbed card is kept as a candidate.
  - `POST /api/admin/courses/unmerge` reverses a merge.
  - `GET /api/admin/courses/merges` gives the merge history.
  - Merged records leave search and nearby listings and the alias queues.
  - `worker/p11_reconcile_test.mjs`: 25/0.
- **Scorecard integrity.** New `worker/cardValidate.ts` checks: exact physical holes per tee, unique hole numbers,
  integer par 3..6, per-tee SI permutation (per nine on 27/36 holes), yards 50..800 or null (0 rejected), printed
  totals, rating/slope pairs, optional per-category ratings {M,F}, and that the card row mirrors the default tee.
  The correction route now requires `baseVersion` (409 on a stale version) and supports `opId` idempotency,
  `preview`, and `revertTo` (restore from the log, as an unverified new version).
  A partial edit without a tee changes only the tees that shared the old value; a tee-targeted edit changes only that
  tee. Every edited SI row must remain a permutation (swaps are sent together). `verify` is refused unless the
  resulting card passes full validation, and a partial edit keeps an earlier verification only while the card stays
  valid. The last 12 log entries keep the complete previous card. Corpus test: 68/0.
- **Coordinates.** `POST /api/admin/courses/location` is the audited admin path. It requires a reason, evidence and
  the location being replaced (409 if it changed), supports `opId` and `preview`, and logs the previous location and
  its source (restorable). It is the only path that may replace an admin or verified location; automated sources stay
  rank-protected. Rename keeps provider, admin, geometry and GPS locations and wipes only name geocodes.
  Identity test: 51/0.
- **Server-side gate** (`competitionCourseGate` in the worker, `courseFlagged` in CupEvent) covers: public
  `/api/round` when it declares outing/league/tournament, org outings, org and private tournaments, league starts,
  and Cup create/course/addCourse. It refuses with 422:
  - a missing par;
  - a missing or repeated SI when net strokes can apply (a gross-only event needs none);
  - a card that is not the named tee's card;
  - a catalog card flagged for review. The record is found by catalog id, or by name+town, so omitting the id is no
    bypass; an event that brings its own complete card is judged on that card.
  Casual rounds are not gated. `worker/p11_gate_test.mjs`: 21/0.
- **Production correction prepared:** `docs/review/p11/PROD_CORRECTION_BRANDYBROOK.md` (target confirmation,
  preview, versioned apply, verification, recovery). Not applied.

### Still outstanding (honest list)
- Separate facility / course / layout / tee tables with scorecard and geometry revisions. Today: course records +
  provider mapping table + aliases + merge links; layouts are hole sets within a record; tees live in the card JSON.
- Reconciliation UI panel (API only today).
- History / Stats grouping by canonical id. A round references its catalog id, and merged ids resolve, but profile
  statistics still group by course name.
- Per-category (men/ladies) par/SI rows inside one tee. The validator accepts per-category ratings, but scoring uses
  each tee's own rows.
- Wanaki and Timber Ridge official cards (they are not Legend Clubs courses and not on thelegendclubs.com; no
  official source reached yet). Nine-hole and 27-hole real facilities likewise need an official card source.
- Live provider acceptance; physical owner acceptance; OSM/mapper end-to-end; the other MEMO11 workstreams.

## Official card corpus (thelegendclubs.com allowed by the owner for this environment)
- Downloaded the four official PDFs listed on thelegendclubs.com/golf-671.html: Brandybrook 2026, Merrill Hills 2026,
  Bristlecone 2026, and Bergamont 2025 (the newest card published for Bergamont). The sha256 of each is in
  `worker/fixtures/corpus/src/SHA256SUMS.txt`. Their text layers (`pdftotext -layout`) are kept in `src/*.txt`.
- `worker/fixtures/corpus/officialText.mjs` parses that text without any GS2 code. It keeps every printed row and
  assigns rows to tees by printed position: the upper block holds the men's rows, the lower block the ladies' rows,
  and the nearest Par row above a tee applies to it. Ratings are matched by tee name.
- **Two independent sources agree.** The Brandybrook card hand-transcribed from the owner's photo equals the PDF text
  on every tee's par, handicap and yardage rows, and on every printed rating.
- Generated fixtures (`build_corpus.mjs`): `legend_merrillhills_2026.json`, `legend_bristlecone_2026.json`,
  `legend_bergamont_2025.json`. Ambiguities are recorded, never guessed:
  - The "Junior" or unlabelled rating lines have no matching tee row, so Teal's rating is unknown.
  - Bergamont's Green tee has no rating; Black and Blue have a men's rating only.
  - Bergamont's Gold tee is printed in the ladies' block, yet has a men's rating.
- **Error on an official card found.** Bergamont 2025, Green tee: the front-nine hole yardages add to 1512, but the
  card prints OUT 1215 and TOT 2839. This was confirmed on the rendered PDF image, so it is not an extraction slip.
  GS2 keeps the printed hole values, treats Green's total as unknown, and the validator refuses a card carrying the
  printed total. The course should confirm which value is right.
- `worker/p11_corpus_test.mjs` 166/0: integrity, both sources, fixtures vs PDF text, all four cards through the real
  correction route with full validation, and every tee's rows surviving a save and reload.
  `ux/p11_tee_flow_test.mjs` 62/0 (running app): every tee of all four cards in Home round creation (par, SI,
  yards, rating/slope).

## Review of fd34c3b (ChatGPT "Package 11 Consolidated Development Continuation")
Defects found in my own earlier work while addressing it:
- Corrections never read a record's saved review findings, so ANY correction silently cleared them. Fixed: findings
  stay until a verified correction with evidence, and the log records which it cleared.
- Tournament state course fabricated par 4 / SI 18 for unknown values (a second copy of the defect fixed in the
  routes). Fixed: unknown stays 0 and the activation gate refuses it.
- Merges added catalog lookup counters together (not a round de-duplication). Removed; Stats group by identity.

Done (dev, not deployed):
- Identity: proximity counts only with independent locations on BOTH records; "identical card" means every par and
  SI known and equal, same tees; a picked id must share the record's physical holes; all incoming provider mappings
  inspected first (disagreement associates nothing); conflicts recorded durably (course_conflicts) incl. legacy
  duplicate mappings; admin list/resolve.
- One fail-closed competition gate (worker/compGate.ts) for outings, org outings, club and private tournaments
  (creation and EVERY round start), league starts and Ryder Cup: the catalog record and its named tee's server card
  are the authority; a flagged course refuses any card; explicit custom-card path; unknown tee / hole refused;
  catalog outage or nonsense refuses (503). Drafts may have no course; activation requires one.
- Corrections: explicit tee (and category) targeting; per-category par/SI rows on one tee; verification needs
  evidence; edits without evidence drop verification; printed totals kept as printed (printedNotes).
- Reconciliation: atomic merge/undo; preview token bound to both records' state (stale refused); audit identity
  from the admin key presented; chains any length, cycles refused; undo after later merges; aliases kept; survivor
  location never moved by a merge. Admin "Course identity" panel (duplicates, history with undo, conflicts).
- Stats: rounds grouped by canonical course identity (catalog id through merges; name + town otherwise).
- §7 Brandybrook hole view — ROOT CAUSE FOUND on production (read-only search of greensidestrokes.com): the saved
  record c_d2f4a679 "The Legends of Brandybrook" has NO location, OSM name search finds nothing for that spelling,
  and the Overpass fallback is unreliable. OSM itself has the course fully drawn (relation 5338766: 18 numbered
  holes, greens, tees, pins). With real OSM data (fixtures captured from api.openstreetmap.org and Nominatim, ODbL):
  the worker generates all 18 holes (greens matched to OSM's hole lines), the round finds the location from the
  shortened name form, banks it on the record (as a name lookup, never identity evidence), saves the map, and the
  next round reuses it with no OSM call. Missing geometry ("no-geometry", 404) is now distinct from an OSM outage
  ("provider-unavailable", 503, Try again; a saved map is used if present). OSM tags holes 8 and 13 with pars that
  disagree with the official card: par comes only from the card. The production correction now includes setting
  the location (docs/review/p11/brandybrook_location.json).
- Tests: p11_identity 57/0, p11_gate 37/0, p11_corpus 171/0, p11_reconcile 36/0, p11_osm_brandybrook 16/0,
  ws_h_stats 36/0; running app: ux/p11_reconcile_app_test 16/0, ux/p11_osm_journey_app_test 6/0.

Outstanding:
- Universal mapper: public/mapper.html is a legacy Merrill-Hills-only page (pre-GS2 branding, unlinked). An
  any-course admin mapping entry point is not built; hole capture exists only in rounds ("Map this hole").
- Facility / layout / tee tables with revisions; per-category par/SI in the golfer's tee picker (catalog side done).
- Live-provider and physical acceptance; Wanaki, Timber Ridge, 9-hole and 27-hole official cards.
- MEMO11 workstreams (league scheduling and dashboards, Ryder Cup settings and privacy, Course Management
  separation and onboarding, QR and branding, friends and privacy, commercial capacity test of 20 courses and 400
  golfers).

## Review of 37f3544 (ChatGPT "Package 11 Development Continuation")
**Competition gate (worker/compGate.ts):**
- A competition is refused when it has no course name and no id, when the catalog doesn't know the course name, or when its catalog id is unknown. The only exception is an explicit customCard, and an unknown catalog id is refused even with one.
- Name lookup covers disambiguated keys and aliases kept by merges. A name shared by two records is ambiguous, so the organizer must pick the course by id. A provider id resolves through its mapping.
- The catalog's answer must have the expected status and shape, otherwise the gate fails closed.
- Physical holes: a duplicate hole or a skipped hole is refused.
- teeCategory selects that category's par/SI row.
- Custom cards never upsert the catalog. GS2 computes no handicap differentials, so a custom card can't reach official handicap data.

**9-hole and 27-hole review:**
- A nine printed with its own 1..9 indexes is now read as the odd 18-hole indexes (a 16 handicap got strokes on all 9 holes; now 8).
- A nine printed with the 18-hole card's indexes is valid card data.
- Full 18s, shortened competitions and the Ryder Cup are unchanged.
- An 18 made of two nines that each restart at 1 is not a valid stroke-index table, so the gate refuses net play on it. This is unresolved evidence, not something to guess.

**Universal mapper:** Course data admin -> Course mapper. Server test 42/0 covers all 18 Brandybrook holes against the official card; running app 23/0. See bb2e2cb.

**Capacity:** 20 courses / 400 golfers / outage recovery, measured locally. See CAPACITY20.md.

**Outstanding:**
- Leagues (A), Ryder Cup simplification and privacy (B), Course Management separation (C), QR and branding (D), friends (E) and the app-wide pass (F) were not reworked in this batch.
- Facility/layout/tee revision tables.
- Per-category par/SI in the golfer tee picker. The server gate supports teeCategory, but the app does not send it yet.
- Wanaki and Timber Ridge official cards.
- Live-provider OSM acceptance (needs the owner's OK to call the live services).

**Test hygiene and QA in this batch:**
- Every miniflare test now stubs outbound network (status 599), so no test reaches live OSM or other providers. This removed a timing flake: `cup9_tv` T2a measured a stray hole-map save from a real Overpass call during its idle window.
- Running-app tests that create events with made-up courses now declare them as the organizer's own card, matching the stricter competition gate.
- The full premium audit found that the round screen's top bar clipped by 5 px at 390 px with text at 130%. This was already the case before this batch; it is fixed (narrower control gaps on phones, 44 px touch targets kept). Full audit: 3905/0.

**Test debt:** five running-app tests fail the same way on 37f3544 and on this branch: cupstats_app, cupstats2_app, rshared2_invite, score_validity_app (league filing) and par9_app ("BEFORE" setup).
- The first four join a Cup or league as an unsigned guest, which the deliberate account-required rule (A2) now refuses ("Sign in to your GS2 account to join this Cup.").
- par9_app sets up a deliberately invalid card that the gate now refuses.
- These are outdated test setups, not product defects. They are not part of CI.
