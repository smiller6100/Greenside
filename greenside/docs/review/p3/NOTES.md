# P3 — Course & scorecard intelligence, Ryder Cup course/tee selection, Hole 8 — review notes

> **Deployment status (reconciled 2026-12-16 against git + GitHub Actions; see `docs/GS2_DEPLOY_ROLLBACK.md`):** merged into `claude/cool-gates-flb7v7` and **deployed to production as `6031c64`** (dev `8edf83d`, Actions run 49828648937, success). It remains in production through every later promotion (current production `0c42f26`). Deployment is not independent review or physical acceptance: unless a row below says otherwise, those states are still open.

Branch base: `claude/cool-gates-flb7v7` @ b9c336f. Written as a review-branch commit; since merged and deployed as `6031c64` (see above).
Sandbox note: this environment's network blocks OSM/Overpass/Nominatim/provider hosts. **No real course data
was fetched.** Everything below was built and verified from code, the stored-catalog model, in-repo data and
synthetic fixtures (clearly labelled). Nothing fabricates course data, tee coordinates or yardages.

## 1. Ryder Cup — explicit per-session course, layout and tee (commissioner)

- The Cup-only `CourseSearchBox` (which silently took the catalog's default card) is replaced by the ONE shared
  `CoursePicker` (sheet variant, new `purpose="competition"`), used for the Cup default and for each session
  override. Commissioner setup only; MatchView / personal view untouched.
- Confirm step shows, per tee, **total yards for the chosen layout · par · rating/slope** (rating/slope only when
  the tee is rated for that layout — never an 18-hole rating on a carved-out nine; totals only when every hole's
  yardage is known). Layout: Full 18 / Front 9 / Back 9, or nines in play order on a multi-nine course.
- Validation in the sheet: structural card QA (hole identity, par, SI permutation, yardage, rating/slope); the
  card cannot be used for match play when any hole lacks par or SI or the card has an error ("Use this course"
  disabled with the reason). For courses with a location, the **card-vs-map check** runs against the same hole
  map the hole view uses (saved map first): per-hole deltas with likely causes, multi-course boundary findings
  (par mismatches, far holes, extra holes, several boundaries). No "unmatched course" fallback in competition.
- Snapshot (`worker/competition.ts`, additive fields): catalog id + version, name/where/lat/lng, hole ids
  (original numbers, e.g. 10–18 for a back nine), par, SI, yardages, tee name, layout, nines, rating, slope, tee
  total, and the QA result at pick time. Snapshots are immutable; a different tee/layout/rating is a new
  snapshot; identical selection is reused.
- Server gate (`snapshotInputProblems`, one guard line in `CupEvent addCourse`): a card with error-severity QA
  issues is rejected by the DO. Locked (scored) sessions are never re-pointed (existing rule, now tested), the UI
  offers "Change course & tees" only for sessions not started, and existing snapshots are never rewritten.
- Setup lines show the selection: "Blue tees · 6,355 yds · Par 72 · 71.4/131 · 18 holes".

## 2. Hole 8 investigation (The Legends at Merrill Hills: card 343 vs map ~409)

Stored record / geometry paths traced:
1. **Catalog card** (`CourseCatalog.courses`): `holes` (top-level) + `tees[]` + `default_tee`. Before P3 every new
   everyday round called `/upsert` with `holes = that golfer's selected tee` **and `defaultTee = that golfer's
   tee`**. So the previous Hole 8 fix (`cardFromCatalog`: prefer `defaultTee`) still inherited the most recent
   golfer's tee — the root cause was not escaped. **Fixed at the source:** a round (`source:"round"`) no longer
   rewrites an existing card that has yardage; a differing card is stored as a provenance-tagged *candidate*.
   Provider banking still refreshes unverified cards; **verified cards are write-protected** from every path.
2. **Map**: hole line = OSM `golf=hole` way; tee point = its first vertex (conventionally the back tee);
   `teeToGreenYds` = straight line from that point to the green centroid; per-hole `tees` = mapped tee-box
   polygons; saved maps in `holemaps` keyed by course lat/lng (4 dp). Course coordinate for Merrill Hills comes
   from a hard-coded geocode entry (`42.9838,-88.2923`).
3. **What the in-repo data says** (no network): the legacy root app's `worker/seed.ts` stores Merrill Hills par,
   SI and the **Black (longest) per-hole yardages**: hole 8 Black = **410**, hole 6 = 375, hole 1 = 448.
   Owner-observed map values: hole 8 ≈409, hole 6 383, hole 1 413; White card 343 / 301 / 374.
   - Hole 8: map 409 vs Black 410 (−1 yd) → the mapped line starts at the **back (Black) tee**; 343 is the White
     card. Hole 6: map 383 vs Black 375 → same pattern. Hole 1: map 413 sits between White 374 and Black 448 —
     consistent with a dogleg or a middle tee, **not concluded** (QA reports "unexplained", it does not guess).
   - The QA check reproduces this exactly (unit fixture + running app): "Back-tee mapping: the mapped line starts
     near the Black tee (410 yds); the card shows the White tee (343 yds)", plus the systematic finding "map lines
     consistently start near the Black tee".
   - Side finding: that legacy seed **fabricated** every shorter tee by scaling Black to the published total
     (White hole 8 would be 361, not 343). It is not imported by `greenside/`; the live 343 therefore did not come
     from it. Course QA now flags exactly-proportional tee rows ("tee-scaled").
4. **Can't be concluded without network/on-site**: which OSM way/boundary the live map actually used; whether the
   facility's other boundary pulled holes in via the 550 m chaining in `parseHoleMap`; the real White per-hole
   yardages (only three are known); where the White tee box physically sits. The QA tooling answers these from the
   live saved map once run by an admin on the deployed catalog ("live OSM if no saved map" option).

Course QA tooling (admin course management only, never the golfer's playing UI): Home → Admin → Manage courses →
**QA** per course → provenance/verified/version, structural checks, per-tee card-vs-map table with Δ and likely
cause, facility findings, pending contributions, "Mark card verified". Route: `GET /api/admin/courses/qa`.

## 3. Course & scorecard intelligence

- **Automatic identification** (`src/lib/courseIdentify.ts`, `POST /api/courses/identify`): the existing
  scorecard-scan vision call now also returns *printed* metadata (course, town, par, SI, tee rows with
  rating/slope) — same request, no new AI call. Signature → candidate retrieval from the SAVED catalog only (name
  and town tokens; no provider API) → confidence from name / town / par / yardage / rating-slope (unknown
  evidence excluded, a name alone capped) → `confident` (≥0.8 and ≥0.15 margin) / `ambiguous` (golfer chooses)
  / `none`. Import shows the suggestion with confidence and evidence; tapping opens the shared picker on that
  course with layout/tee preselected; **nothing is attached until the golfer confirms**.
- **Tee / layout recognition** from yardage columns: a tee is recognised only when exactly one printed row
  matches a catalog tee (a full card lists every tee, so it identifies the course, not the golfer's tee). 9-hole
  cards are aligned to the front or back nine of an 18; an 18-hole rating is never applied to a nine.
- **Later association**: History → imported round without a course → "Attach the course" → same review in
  attach mode → the SAME round id is updated, scores keep their hole numbers.
- **Automated QA/QC** (`src/lib/courseQA.ts`): par range/sums, SI permutation (18, per-nine, 9-hole odd/even,
  multi-nine), 9/18/27/36 composition + numbering, yardage per par, monotonic-by-tee, identical/scaled tee rows,
  rating/slope ranges; card-vs-map with dogleg-aware tolerance (map may be ≤15% shorter, ≤5%/15 yds longer).
- **Safe contribution** (`POST /api/courses/contribute` → DO `/contribute`): explicit `confirmed:true`, structural
  QA must pass, rate-limited, test-env refused; a new course is saved unverified with provenance `scan-user`; an
  existing course is never overwritten (bounded candidate list, shown in course QA).
- Catalog provenance columns via in-DO `ALTER TABLE` (no migration): `provenance`, `verified`, `version`,
  `candidates`.
- Mapping research: `docs/review/p3/MAPPING_RESEARCH.md` (free/licensed options, no new costs; unverified
  offline).

## Requirements (7-state status)

| ID | Requirement | Status |
|---|---|---|
| P3-1 | Cup explicit course/layout/tee via shared CoursePicker sheet, per-tee yards/par/rating-slope | Integration verified |
| P3-2 | Snapshot records course id/version, layout, tee, hole ids, par, SI, yardages, rating/slope, QA | Integration verified |
| P3-3 | Validation: hole identity, par, SI, yardage, rating/slope (client + DO gate), card-vs-map, facility boundary | Integration verified (map part on synthetic saved map) |
| P3-4 | Locked snapshots never rewritten; re-pick only for sessions not started | Integration verified |
| P3-5 | Hole 8 trace + root-cause fix in catalog upsert; QA flags card-vs-map with causes in course QA tooling | Functionally verified (fixture from in-repo data); real-course confirmation pending |
| P3-6 | Scorecard course identification (confidence, ambiguity, confirmation) | Integration verified (vision read canned) |
| P3-7 | Tee/layout recognition from yardage columns; rating/slope association | Functionally verified |
| P3-8 | Later catalog association for imported rounds | Integration verified |
| P3-9 | Automated course QA/QC (structural) | Functionally verified |
| P3-10 | Safe catalog contribution (confirmed, provenance, never overwriting verified) | Integration verified |
| P3-11 | Mapping-research doc | Implemented |

All are now **Deployed** (`6031c64`). None is Independently reviewed or Physically accepted.

## Tests
- `worker/p3_course_intel_test.mjs` (new, in `run_all_tests.sh`): 65 pure-rule checks (QA, geometry, Hole 8
  fixture, identification, contribution payload, snapshots, DO gate).
- `worker/p3_catalog_routes_test.mjs` (new, in `run_all_tests.sh`): 29 checks against the real worker + DOs
  (upsert root-cause fix, candidates, verify, identify, contribute, admin QA with a saved map, Cup snapshot gate
  and lock).
- `ux/p3_course_test.mjs` (new, running app): 43 passed — import identification, contribution, later
  association, Cup commissioner sheet at 390 and 1280 incl. Hole 8 map check, admin course QA.
- `bash run_all_tests.sh`: 2699 passed, 0 failed, 80 suites green. Running app: `b5_import_test` 11/0,
  `b8_import_course_test` 28/0, `rshared3_coursepicker_test` 86/0, `cup_hub_test` 101/0, `hole_parity_test`
  150/0 (1 skipped; run on an alternate port because 8931 was held by another process).

Screenshots (`docs/review/p3/`): `import_identified_390.png`, `cup_course_sheet_white_390.png`,
`cup_course_sheet_blue_1280.png`, `course_qa_admin_1280.png`.

## Known limitations
- No real course data could be fetched here; the vision model's printed-text read is untested on real cards
  (the scan reply is canned in the running-app test). Printed-metadata accuracy is a real-photo acceptance gate.
- Identification searches the saved catalog only (no provider calls, by design for cost); a course that exists
  only at a provider must be found by search.
- Map check needs a course location; multi-nine (27-hole) courses skip the map check (nine-labelled holes have no
  map numbering convention yet).
- The hole view still measures from the hole line's first vertex; using the matching mapped tee box is listed as
  a follow-up (MAPPING_RESEARCH.md §1).
- Later association works for imported rounds stored on this device (`gs:rounds`).
- `CupEvent.ts` received a one-line guard (`snapshotInputProblems`) in `addCourse` — coordinate with the
  integrity workstream. Legacy `course` / create paths are unchanged.
- Candidates are reviewed in course QA but there is no one-tap "apply candidate" (deliberate: verification by a
  person; apply = edit + verify, future work).

## Owner acceptance items (on device)
1. Ryder Cup setup: Course & tees → choose the real course; confirm each tee shows yards · par · rating/slope;
   pick the tee you will play; check the map-check note for Hole 8.
2. Add a session override on a different tee; enter a score; confirm the session shows "locked · scores in" and
   no change button.
3. Admin → Manage courses → QA on The Legends at Merrill Hills: run with your tee; note which holes flag and the
   causes (expect Hole 8 "back-tee mapping" if the live map matches the stored Black yardage).
4. Scan a real printed scorecard in "Add a past round": check the suggested course and confidence, confirm, save.
5. Scan a card for a course not on file: use "Add … to GS2 from this card"; confirm it appears in search.
