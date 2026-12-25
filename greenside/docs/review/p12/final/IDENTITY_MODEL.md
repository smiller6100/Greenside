# Course identity model — as implemented (Package 12 final, workstream C)

This describes what the code does today, where each key lives, and the gaps that remain. It is not a design
proposal. File references are to `greenside/`.

## 1. The identifiers

| Identifier | Form | Where it is made | What it means |
| --- | --- | --- | --- |
| Canonical course id | `c_<hex>` | `worker/CourseCatalog.ts` (`/upsert`), followed through `merged_into` by `resolveId` | One course record in the catalog. A merged record resolves to its survivor; an archived or test-course record is never served to golfers. |
| Provider mapping | `(provider, ext_id) -> course id` in table `course_ext` | provider imports, reconciliation | Positive evidence that two listings are one course. Name similarity alone never merges records. |
| Layout | `""` (the whole card) or `n:<nine>+<nine>` | `worker/sharedMap.ts` (`idMapKey`), `src/lib/holeAssoc.ts` (`groupHoles`) | Which nines of a multi-nine facility a map or task is about. |
| Tee | the tee's name on the course's card (`teeName`), optional scoring category (`teeCategory`, selects the tee's `byCat` par / stroke-index row) | scorecard | Which row of the card a round or event is scored against. |
| Card revision | `c<holes>-<hash>` from `cardRevOf(holes, tees)` | `src/lib/holeAssoc.ts` | A hash of every hole row of every tee (nine, number, par, stroke index, yardage, declared unit). Any change to any tee changes it. |
| Geometry signature | `g<holes>-<hash>` from `geoSigOf(mapHoles)` | `src/lib/holeAssoc.ts` | A hash of each hole's number, tee point, green centre, centreline and (new in this package) mapped tee boxes. |
| Engine revision | `ASSOC_ENGINE` (now 9) | `src/lib/holeAssoc.ts` | The rule set a verdict was reached under. |

## 2. What each stored thing is keyed by

| Stored thing | Key | Course id | Layout | Tee | Card revision | Geometry signature |
| --- | --- | --- | --- | --- | --- | --- |
| Shared map (`holemaps`) | `cid:<id>` or `cid:<id>/n:<layout>` | yes | yes | no, by design (see 3) | in its stamp | in its stamp |
| Map revisions and drafts (`maprev`, `mapdraft`) | the same map key + version | yes | yes | no | stamp stored with the revision | yes |
| Validation stamp (`holemaps.validation`) | stored on the map row | via the row | via the row | covers every tee (the card revision hashes all tees) | yes | yes, plus the engine revision |
| Mapping Center task (`mc_task`) | `UNIQUE (cid, layout, hole, code)` | yes | yes | no | `card_rev` (raised), `last_card_rev`, `resolved_card_rev`; every history entry (`mc_log`) too | `geo_sig`, `last_geo_sig`, `resolved_geo_sig`; every history entry too |
| Golfer pin suggestion (`mapsuggest`) | course id + layout + hole | yes | yes | no | `card_rev` when filed; `decided_card_rev` when accepted or dismissed | `geo_sig` and the hole's own `hole_sig` when filed; `decided_geo_sig` when decided |
| Demand for a catalogued course (`mc_demand`) | `(cid, day)` | yes | no | no | - | - |
| Demand for an uncatalogued course (`mc_missing`, new) | normalised name + ~5 km cell | only the golfer-entered record, when one exists | no | no | - | - |
| Round snapshot (round state) | round code | `courseId` | the hole rows the round plays | `teeName` | `courseRev` (the catalog record version the gate accepted) and `mapRef.cardRev` (the scorecard revision hash) | `mapRef.geoSig` (the map the catalog held when the round was created) |

Earlier maps stored under a coordinate or a name (`<lat>,<lng>|<name>`) are still readable as "earlier, unassigned"
maps. They are never served as a course's map until an administrator assigns them, and the stored-map check reports
them without adopting them.

## 3. Why a map is not keyed by tee

One course has one geometry: the holes, greens, centrelines and tee boxes are the same whatever tee a golfer plays.
The tee changes which tee box a distance is measured from and which row of the card the hole is checked against.
So the tee is applied when the map is used, not when it is stored:

- `src/lib/teeAssoc.ts` associates the selected tee's printed yardage with the mapped tee box that plays that
  distance. It now measures along the centreline (`teePlayYards`), so a tee on a dogleg is associated correctly.
  Where no box plays the printed distance, no tee position is shown for that tee. Nothing is computed from a yardage.
- `assocReport` judges a card that prints one tee (what a golfer's device sends) against the mapped tee positions
  (`selectedTeeFit`), and a card that prints several tees against all of them.
- The validation stamp is about the whole card: its card revision hashes every tee, so a correction to any tee makes
  the stamp stale and the map is judged again.

## 4. How a round gets its identity

`createRound` (`worker/index.ts`) runs the course gate (`worker/compGate.ts`) for every competition. The gate records
on the round's configuration what it accepted, and the round state keeps the configuration:

- `courseSource: "catalog"`, `courseId`, `courseRev`: the round plays the catalog's card for `teeName`. Par and
  stroke index were compared row by row with the catalog and a difference refuses the start.
- `courseSource: "custom"`: the round plays a card its organiser supplied. It is not validated, is not written to the
  catalog, and is reported as such (`courseCheck: "custom"`).

League starts now go through the same gate (`worker/leagueStart.ts`). Before this package no league start was
validated, because the gate was skipped whenever a round code had been reserved and a league start always reserves
one. A week whose course carries a catalog id is validated like any other competition; a week on the league's own
card starts as before and is marked custom.

## 5. Multi-course facilities

- Each course of a facility is its own catalog record; each selection of nines is a layout of that record.
- The wrong-course test (`assocReport`) rejects a map whose holes cannot be the card's holes. On the four-course
  corpus every one of the 81 one-tee wrong-course pairs is rejected (with tee boxes and with centrelines only), and all
  24 wrong nine-against-nine pairs are rejected when tee boxes are mapped. With centrelines only, 2 of the 24 nine pairs are still not rejected (see 7).
- Duplicate or ambiguous records are found with the reconciliation tool's evidence (`pairEvidence`). A pair it cannot
  call distinct is now filed as one `identity-duplicate` task, on the record with the lower id.

## 6. What the Mapping Center groups by

Tasks are grouped by course, then layout, then hole; one task per `(course, layout, hole, problem)`, repeats counted.
A task closes itself only when a later check positively finds the problem gone. New in this package: `card-conflict`,
`identity-duplicate`, `provider-failing`, the "Not in the catalog" list and the read-only stored-map check.

## 7. Gaps that remain

1. Closed in the gap wave. A production round at a course with an authoritative catalog record stores `mapRef`:
   `{ cid, layout, cardRev, geoSig, source, verified, at }`, written once by the round-creation warm-up (off the
   request path) and never rewritten. What it does not say: the map a golfer was actually shown on a later hole if an
   administrator republished the map mid-round (the round keeps the creation-time pair only), and nothing is stored
   for a golfer-typed course or the test course. Rounds created before this build have no `mapRef`.
2. Closed in the gap wave. A task stores the pair it was raised (or re-raised) against, the pair it was last seen
   against and the pair it was closed against; every history entry stores its pair. A golfer pin already stored what
   it was made against (`card_rev`, `geo_sig`, `hole_sig`, since round 3; the earlier text here was wrong about that)
   and now also stores what the scorecard and map were when the decision was taken. Tasks and history written by an
   earlier build read as "not recorded" (null), never as a guessed revision.
3. The scoring category (`teeCategory`) is honoured by the course gate, but no screen of the app sends it. Category
   rows (men / women / senior) reach a round only when the organiser's chosen tee already carries them as its own
   rows. See the workstream report.
4. Two wrong nine-against-nine pairs are not rejected when the map has no tee boxes.
5. Unlabelled adjacent nines and holes with no number in OpenStreetMap are still withheld and filed as tasks rather
   than resolved; no new evidence was added for them in this package.

## 8. Engine 10 (QA4): par order is not identity

Since `ASSOC_ENGINE` 10 a map is validated by the scorecard's yardages being the distances measured on it, never by
par order; par agreement is a necessary condition only. A card the yardages cannot prove is shown only on identity
evidence the server establishes itself (catalog name = the map boundary's name, catalog coordinate at that boundary
and not derived from the name, one whole course there, every par tag equal) or on a person's audited choice. The map
builder records that evidence on the map as `idev`, bound to the catalog identity by `identityKey(name, lat, lng)`;
the catalog returns the key (`idKey`) only for the base course and only for a coordinate whose provenance is admin,
geometry, provider or user. Measurements, costs and owner decisions: `docs/review/qa4/PAR_ORDER_IDENTITY.md`.

