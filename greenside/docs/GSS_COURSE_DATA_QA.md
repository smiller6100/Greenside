# GSS — Course Data QA/QC architecture (committed requirement)

**Status: committed product requirement — DESIGN / ROADMAP ONLY. Not implemented. No implementation phase
authorized by this document.** Owner directive 2026-12-14 (par-3 shown as par-5 reliability defect).
Basic scorecard integrity lands in B3 where it applies to course selection; comprehensive QA/QC is a
mandatory **B4 / Package C** deliverable and a **permanent acceptance gate** for every mapping provider and
the AutoMapper.

## Why
Course data drives scoring, handicaps, GPS and analytics. A single wrong field (a par-3 scanned/sourced as a
par-5, a duplicated stroke index, a mis-numbered hole) corrupts scores, differentials and course stats. GSS
must detect, surface and safely correct such errors at scale without the owner inspecting every course, and
without ever fabricating or silently overwriting data.

## Scope (fields under QA/QC)
Course identity & layout; hole numbering & sequence; par per hole + total; yardage per hole/tee/layout;
stroke index & handicap allocation; tee locations; green locations + front/center/back geometry; hole
direction & features; course rating & slope by tee/layout; 9 / 18 / multi-nine configurations.

## Principles (non-negotiable)
- **Never fabricate** a missing value. Missing stays missing (labeled), never invented.
- **Never silently overwrite** verified information. Verified fields change only via authorized correction.
- **Never auto-correct from estimated yardage alone.** Estimated distance is candidate evidence, not truth.
- **Distinguish** scorecard yardage vs mapped distance vs live GPS distance — three separate provenances.
- **Protect history & locked competitions:** a played round / locked event keeps the course-data version it
  used; QA/QC changes never rewrite the past (reuse the Package A/B "preserve the version played" principle).

## Architecture (reuse-first — no new services)
- **Per-field provenance record:** `{ value, source, confidence, verifiedStatus, version, observedAt }` for
  every field, stored with the course in the existing `CourseCatalog` DO. Reuse the existing mapping
  confidence / provenance / save-guard scheme (`do/getmap`/`do/savemap`, coverage checks).
- **Cross-source validation:** when ≥2 legally-permitted sources (catalog, GolfCore, GolfCourseAPI, scanned
  printed cards, OSM geometry) disagree on a field, raise a **discrepancy** record rather than picking one.
- **Structural & logical validation (candidate for B3-basic):** par in 3–6; total par plausible for hole
  count; stroke index a complete 1..N set per nine (existing `siReport`); hole numbers contiguous; yardages
  monotonic-ish and within sane bounds; tee set consistent across holes.
- **Geometry-to-scorecard consistency:** mapped hole distance vs scorecard yardage within tolerance; a large
  gap flags the hole (never auto-rewrites par/yardage from geometry).
- **Anomaly detection + discrepancy reporting:** a scalable queue of flagged fields with severity, source
  disagreement, and suggested (not applied) resolution.
- **Golfer reporting:** a safe "this looks wrong" report from the round/course view → a discrepancy record
  (never a direct write to verified data).
- **Authorized course-manager verification/correction:** scoped to the org that owns the course (reuse
  `Organization` DO permissions); every change is **auditable with rollback** and bumps the field version.
- **Automated revalidation** when a source changes; **version** every field so historical rounds pin theirs.

## B3-basic (this phase) vs B4/Package C (committed, not now)
- **B3 now:** `siReport` (stroke index) + new `parReport` (implausible par + unusual total) surfaced in the
  course-selection card for the golfer to verify/fix before starting — no auto-correct, no fabrication.
- **B4 / Package C:** the full cross-source, provenance, confidence, discrepancy-queue, geometry-consistency,
  course-manager-correction, audit/rollback, automated-revalidation system above.

## Privacy, cost, scale
Reuse Cloudflare Workers + the catalog DO; **no Firebase, no paid analytics/validation service, no new
recurring expense** without explicit owner approval. Bounded storage (per-field metadata is small);
incremental revalidation only when a source changes; a discrepancy **queue** instead of owner-by-owner manual
inspection. Legally-permitted sources only.

## Competitive standard & acceptance (dated evidence required at build time)
Benchmark data-quality + correction workflows against mapping/scorecard providers (GolfCore, GolfCourseAPI,
USGA/GHIN course database, 18Birdies/Golfshot course DBs). Each capability must independently hit **minimum
parity, target above-market**, with **dated evidence** and measurable criteria (e.g. discrepancy
detection/precision on a representative course set; zero silent overwrites of verified fields; 100% of played
rounds pinned to their course-data version). No averaging away weak fields.

## Release gates (permanent)
Comprehensive QA/QC is a **mandatory acceptance gate** for any new mapping provider and the AutoMapper: a
provider is not accepted until its data passes structural + cross-source validation and carries provenance.

## Statewide course development, Wisconsin first (plan, 2026-12-30; nothing imported, nothing authorized)

**Goal:** a golfer in the state searches any course and gets its holes at once, and its scorecard as soon as one person has supplied it. One catalog, the
existing record per course, the existing Course Data Admin. No second site, database or paid service.

### Where Wisconsin stands on OpenStreetMap
The survey has been run over all 490 courses. Counts, the full list, the first ten courses and the first scorecards: `docs/review/p16/wisconsin/`.
Nothing of it is in the live GS2.

### The two card services
| | GolfCourseAPI | GolfCore |
|---|---|---|
| Live, 2026-12-30 01:05 UTC | **Works**: an unknown id answers 404, "Pinehurst" returns nine courses | **Not set up**: GS2 answers "Not configured", so the live site has no `GOLFCORE_KEY` |
| 2026-12-29 | New searches came back empty | The same |
| Cause | Not an outage or a refused key today. Most likely the free plan's 35 requests a day were used up; not proven, because the live version does not record why. The next release counts each refusal by its code (401 or 403 key, 429 quota, 5xx outage, 0 unreachable) | Configuration |
| Published limits | Free 35 a day; Pro 10,000 a day (its pages show two prices) | Free 100 a month, 10 a minute; $10 a month for 10,000 |
| Published terms that bind us | Storing what our own golfers' requests return is allowed; **requests made to build a full or substantial copy are not** | Credit on every screen; **not for a competing course database**; course coordinates and shapes deleted when the subscription ends |

Read through web search, because this work environment cannot open either site: the owner or counsel reads the originals before anything depends on them.
**Consequence: neither service may fill a state in bulk.** They stay what they are: asked when a golfer picks a course, saved once, never asked again.
GolfCourseAPI also matches words literally ("Pinehurst No. 2" finds nothing, "Pinehurst" finds it).

### Sources, in order
1. The catalog's own verified card. 2. A card service, only when a golfer asks. 3. The club's own published scorecard, entered in Course Data Admin with its
link and date. 4. A golfer's photo. OpenStreetMap gives holes, never yardages. Map data keeps "(c) OpenStreetMap contributors, ODbL"; how share-alike applies
to a published database built from it is a question for counsel before a nationwide release. OpenGolfAPI (ODbL) was compared with 19 clubs' own cards: a third of
its pars and two thirds of its stroke indexes that are there are wrong, and it has no yardages. A lead to a club's website, not a scorecard.

### One course, from nothing to playable (Course Data Admin)
Find a Course searches GS2 and OpenStreetMap at once, or starts a course by hand. Every result, task and statewide row opens the same Course Workspace:
Overview (what is done, what is missing, Publish), Scorecard (typed, photo or PDF, all tees) and Map (drawn, or Auto-generated from OpenStreetMap). In any order.
A course that is not published is a draft that only administrators see. Auto-generate adds what is missing and never moves what a person drew
(`worker/mapFill.ts`). Publishing refuses a course without a place or a whole scorecard, and one GS2 already has. A map that is not finished is said to be so.
A course holds 9, 18, 27 or 36 holes; a club with more goes in as its separate courses.

### Shapes that can be trusted (2026-12-30; one rule for every map: `src/lib/holeShapes.ts`)
- **Built whole.** A lake or river mapped in pieces is joined end to end and its islands are cut out. Of a very large one each hole keeps the part within
  600 m. Water belongs to a hole when its middle is within 55 m of the line of play or its shore within 32 m (the 35 yards the caddie looks at).
- **Closed or not a shape.** A ring ends in the very point it began with. What the map service sent only in part is unfinished, not wrong: shown for now, never
  stored, no task. Hand-drawn shapes may leave out their last side.
- **The course outline does not throw away** water or sand beside a hole: what the line crosses, a shore within 32 m, and sand whose middle is within 35 m.
- **Held back** (not drawn, not used by the caddie, displays or diagrams): an outline that does not close; water or sand over tee, green and nine tenths of
  the way between them; an outline that crosses itself for more than 15% of its area. The same shape mapped twice is drawn once. **Never for size alone.**
- **For a person.** One `shape-doubt` task per course and hole in the Mapping Center; it closes when the shape is right. The read-only audit of saved maps
  (Course Data Admin, Mapping Center, dry run) finds the same in every stored map, verified ones too.
- **Stored maps are not edited by this.** An automatic, unverified map from older rules is built again once after a golfer opens it, saved only if it fits
  the course as surely as the old one did, and the old one stays restorable. A verified, edited or pinned map is never touched, also when somebody works on it
  during those seconds: the storage checks again as it writes.
- **Before any course is imported at scale:** the dry run must report `shapes` (courses with something held back) and every one is looked at; such a course is
  never "complete"; a map with a lake the service sent only in part is not saved; water is asked for per course.

### How a state is done, with what exists
| Step | Reused | Missing today |
|---|---|---|
| Find every course | `/api/admin/osm-import`, Course Data Admin, Imports: a **survey** that only reads (`worker/stateSurvey.ts`). The list comes from the state's own boundary, with no limit per area | Nothing. Read once, live: 490 courses, as counted before |
| Read each one | The survey asks for one course at a time, whole, with its lakes and rivers, by the rules a golfer's request is read by. No answer or part of one: asked again, after three times named under "Not read", never dropped; it can be stopped and continued | Nothing |
| The same, away from the app | `tools/courses/` reads a whole state from one OpenStreetMap file, collects the clubs' published scorecards and makes the list Statewide Imports loads (`tools/courses/README.md`) | Nothing. Four states listed (2026-12-31) |
| Open each one | `osmCourse()`: outline, neighbours, contradictions, one record per map id | Built, not run: prepared scorecards are added one by one, previewed first (`worker/coursePackage.ts`). The survey itself still never writes |
| Holes | `parseHoleMap`, `savemap` with `ifAbsent` | Nothing: a map that is there is never replaced |
| Water and shapes | `holeShapes.ts`; the survey counts the courses with a shape to check and names them | Nothing |
| Identity, duplicates | `/upsert` evidence rules, `course_ext`, reconciliation list | Nothing |
| Card against holes | `scorecardTrust`, the hole association engine | Nothing |
| Gaps | `mc_missing`, Mapping Center | A course without holes found by an import, not by a golfer, goes in with no demand, so real demand stays on top |
| Progress | The survey's counts (found, nine or more holes, scorecard, confirmed, shapes to check, not read) and one filter for what is left | Nothing |

Safeguards: one state at a time, one course at a time, about one request a second to the volunteer map servers, everything cached; a stop button; every write
additive, tagged with its import, and removable by that tag; no verified card or map touched; no card service called.

### Stages, each needing the owner's own go-ahead
1. **Dry run of Wisconsin.** Done. An administrator repeats it on the live site with "Read Wisconsin"; that run also says which courses GS2 already has.
2. **Ten courses, written.** Prepared and proven on a private copy (`docs/review/p16/wisconsin/`). Written only on the owner's word; a person compares each with satellite.
3. **The rest of the state, holes only.**
4. **Scorecards.** ChatGPT and Claude prepare batches of 25 from clubs' own published cards: value, link, date. Two independent readings must agree;
   whatever does not goes to a person. Golfers' scans fill the rest.
5. **The next state** only when Wisconsin's confirmed count and error rate are known.

### Owner actions
1. GolfCourseAPI: sign in, look at the plan and the requests used on December 29.
2. GolfCore: decide whether to use it. If yes, put its key in Cloudflare (Workers, greenside, Settings, Variables and Secrets, `GOLFCORE_KEY`, as a Secret).
   If its subscription ended, ask what must be removed: GS2 keeps cards, with coordinates, that it gave earlier.
3. Read both services' terms, or have them read, before stage 1.
