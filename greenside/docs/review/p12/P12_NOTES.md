# Package 12 notes (root causes, evidence, decisions)

Scope: the owner / ChatGPT memo "GS2 Package 12 — Course Intelligence, Administration, Product Experience, and Business Readiness" (production 20f054f, dev baseline 1e16b47). Priority order: P0 geometry association, security, full-screen admin; P1 sandbox course, history editing, course architecture; P2 the rest.

## §2 Greywalls — root cause (observed, with evidence)
- **Owner report:** Marquette Golf Club — Greywalls. The card looked right, but hole 7 (par 4, 347, SI 5) showed about 129 yds and hole 13 (par 5, 514, SI 4) about 316 yds.
- **Evidence:** OSM data fetched 2026-12-23 from api.openstreetmap.org and kept as `worker/fixtures/osm/marquette_gc.json`.
  - The facility has TWO mapped 18-hole courses, with boundaries named "Marquette Golf Club" (the northern 18, Heritage) and "Marquette Golf Club Greywalls" (the southern 18).
  - Northern hole 7 is a 132-yd par 3 and hole 13 a 318-yd par 4. These are the owner's two numbers.
  - Southern hole 7 is tagged par 4 / handicap 5 and hole 13 par 5 / handicap 4. These are the owner's card rows.
- **So:** the scorecard was right. The MAP was the other course's.
- **Why:**
  1. The catalog coordinate for "Marquette Gc — Greywalls" is the shared clubhouse (46.5337, -87.4239). It lies inside the Heritage boundary, about 1 km from Greywalls' first tee.
  2. `parseHoleMap` only considered courses containing the point or within 400 m, so Greywalls was not a candidate at all.
  3. The name match was a yes/no test. "Marquette Golf Club" is a token SUBSET of "Marquette Gc — Greywalls", so the Heritage boundary also "matched" and nothing preferred the exact name.
  4. Nothing compared the chosen geometry with the scorecard, so the wrong 18 was saved and reused, and cached on the phone.
- **Not the cause:** scorecard ingestion, hole indexing, orientation, the tee/green choice within a hole, or OSM ref tags. Both courses carry correct refs 1-18.

## §2 Fix
- **`src/lib/holeAssoc.ts`:** a pure engine shared by the worker and the client.
  - `measureHole`: geodesic tee->green, centerline (dogleg-aware) distance, every mapped tee box, bearing.
  - `holeFit`: one mapped hole against one card hole. It uses the card's whole tee range, a wider band when the card has one yardage, and par plausibility. An OSM par tag is weak evidence only.
  - `assocReport`: the whole course, one-to-one. It reports duplicates and missing holes, compares the stored numbering with the best assignment (Hungarian), and classifies the result as shift, reverse, swap or permutation. Status is ok / review / mismatch / unknown.
- **Course choice:** a graded name match (exact beats subset). With a card, a candidate whose holes can be that card beats one that cannot. A course is a candidate by name or card fit even when far from the catalog point.
- **A map that cannot be this card is never banked.** A saved automatic map that fails is not reused; it is re-derived with the card and replaced. A verified or hand-drawn map is never replaced.
- **When no reliable geometry exists,** the response carries `guidance: "withheld"`. The app keeps scoring and hides distances. The phone re-validates its own cached copy before showing it.
- **Edge cache key** bumped (v17) and includes the card signature.
- **Not validated yet:** layouts made of nines (27-hole selections). They report no verdict rather than "ok".

## §2 Evidence and its limits
- `worker/p12_assoc_test.mjs` 38/0; `ux/p12_greywalls_app_test.mjs` 13/0 (running app; screenshots `greywalls_hole7_after_390.png`, `greywalls_withheld_390.png`).
- Before/after on the engine:

  | Hole | Card | Before (Heritage geometry) | After (Greywalls geometry) |
  |---|---|---|---|
  | 7 | par 4, 347 (owner's tee) | 132 yds: fails | 489 yds centerline |
  | 13 | par 5, 514 | 318 yds: fails | 550 yds |

- **Brandybrook:** the OFFICIAL card (all tees) against its OSM map is ok, with 0 failing holes.
- **Greywalls card is not official.** The Greywalls card in the tests is the owner's two rows plus par. The club's site is not reachable from this environment. The tests prove course CHOICE, not a verified Greywalls scorecard.
- **Production:** the wrong saved map for Greywalls is replaced automatically the first time a golfer opens the course after this is deployed. No manual production correction is needed for the map.

## Found on the way
- The casual hole header showed "0 yds" when the card has no yardage for the hole. Fixed: the yardage is omitted.
