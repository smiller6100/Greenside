# Workstream A — Universal personal HoleExperience (R-SHARED-1 S3/S4) — review notes

> **Deployment status (reconciled 2026-12-16 against git + GitHub Actions; see `docs/GS2_DEPLOY_ROLLBACK.md`):** merged into `claude/cool-gates-flb7v7` and **deployed to production as `02dd0e4`** (dev `82ddc77`, Actions run 49799894376, success). It remains in production through every later promotion (current production `0c42f26`). Deployment is not independent review or physical acceptance: unless a row below says otherwise, those states are still open.

Owner requirement: *"The Ryder Cup doesn't have the same hole view that we have on our everyday rounds."*
Design implemented: `docs/GS2_SHARED_HOLE_EXPERIENCE_DESIGN.md` (S3 adapter + shared component, S4 one map layout).

## What changed (architecture)

One personal hole experience now serves every format:

| Piece | File | Role |
|---|---|---|
| `<HoleExperience>` | `src/components/hole/HoleExperience.tsx` | THE hole view: map + framing (HoleMapGL), two-point mapping, hole nav + GPS hole suggestion, GPS control, F/C/B, dragged target, club rec (My Bag, shared eligibility rule), shot tracking sheet, score/putts/fairway dock, gear menu, offline/yardage notes, attribution, diagram (nomap) view |
| `HoleFormatAdapter` | `src/components/hole/types.ts` | The ONLY thing a format supplies (rules + permissions) |
| `useHoleGeometry` | `src/components/hole/useHoleGeometry.ts` | holemap fetch (timeout + abort), offline cache (same `gs:holemap:*` keys/LRU as before), save-hole, skip |
| `useHoleNav` | `src/components/hole/useHoleNav.ts` | prev/next + confirmed GPS hole suggestion (two current fixes, layout-restricted, dismissible) |
| `useHoleGps` | `src/components/hole/useHoleGps.ts` | thin layer over the one `useGps` lifecycle + control state |
| `useTargetDistance` | `src/components/hole/useTargetDistance.ts` | the one dragged-target model (used inside HoleMapGL) |
| `useHoleShots` | `src/components/hole/useHoleShots.ts` | `useShotTracking` + My Bag club list/selection (storage keys unchanged) |
| Cup rules | `src/components/hole/cupAdapter.tsx` | `cupMatchStatus`, `cupHolePops`, `<CupMatchStatus>` header |
| Tee resolution | `src/components/hole/teeCard.ts` | Hole 8 fix (below) |

### Adapter API (`HoleFormatAdapter`)
```
kind: "everyday" | "outing" | "league" | "tournament" | "cup"      label
ballMode: "individual" | "team"          players: HolePlayer[] (id, name, isMe, val, toParTxt, toParCls, color?)
canScore                                 selectableScoreTarget (group scoring: rail chips pick the dock target)
onAdjust(id, d) / onScorePar(id) / onOpenPad(id)
pops: Record<entityId, strokes on this hole>     track?: viewer putts/fairway
adviceRestricted (club advice off; distances stay)
statusSlot (match-status header)  menuExtras (gear items, e.g. Share my spot)  diagramExtras
noMapScoring (format score surface when there is no map)  readOnlyNote  shotsNote
```
- **Everyday / outing / league / tournament** (Round.tsx): individual ball, viewer scores via the dock, pops = course-handicap strokes (shown alongside stat tracking, as before), `noClubAssist` → `adviceRestricted`, Share-my-spot in the gear menu. Tournaments play through Round.tsx, so they get the same adapter (`kind` = `tournament` when the round carries a `tournamentId`).
- **Ryder Cup** (Cup.tsx `MatchView`): singles / four-ball → individual balls; foursomes (and scramble) → one team ball per side keyed `A`/`B`; `selectableScoreTarget` (one phone can score the match; dock defaults to the viewer's own ball, or their team ball); `canScore` = match participant or commissioner (spectators get no dock + a read-only note); pops = exactly cup.ts's allocation (low-man/full/gross; foursomes 50% team allowance); putts/fairway for singles/four-ball only when the Cup tracks stats; status header via `statusSlot`.

### Cup hole view: before → after
- Separate compact map layout (`cupLayout` fork in HoleMapGL: one-row distance panel, in-map GPS icon, stats sheet, chip steppers, floating club chip that sat on the map attribution) → **removed**; Cup renders the same panel/dock/rail/gear layout as everyday golf.
- Weak team-score contrast (team colours used as small text on dark cards) → match-status header with colour **swatches** and ink text; headline viewer-relative: `AS`, `n UP`, `n DOWN`, `Won 3&2`, `Lost 2 UP`, `Halved`; detail `thru 7 · 11 to play` / `Dormie · 3 to play` / `Match complete`; spectators see `USA 2 UP`; Cup score pill; session · course · tee; hole result.
- Disconnected Map / Matches / Scorecard pills → the same `.seg` segmented control everyday golf uses (Hole · Matches · Scorecard), status header atop every tab.
- Club rec overlapping attribution → attribution is a dedicated reserved band at the bottom of the map; every overlay (dock, shots sheet, rail) is laid out above it — in every format.
- Cup gains (from the shared implementation): offline hole-map cache, 60 s fetch timeout + retry, GPS hole suggestion, full F/C/B + target + remaining-to-green, gear menu (recenter, GPS, club tips, shots), shot-tracking sheet, pops in the dock caption and rail, yardage-semantics note, no-map fallback stepper with hole nav.

### Duplicate code removed
- Round.tsx: private holemap fetch/cache/LRU, save-hole, skip state, GPS hole-suggestion effect, shot-club list + selection effect, shot mark/undo wrappers, the whole hole-map IIFE (~190 lines) → `<HoleExperience>` + everyday adapter.
- Cup.tsx MatchView: private holemap fetch, save-hole, skip, capture/hm synthesis, GPS control state, shot tracking + club list/selection, the `HoleMapGL` call and shot UI (~150 lines) → `<HoleExperience>` + Cup adapter.
- HoleMapGL.tsx: the `cupLayout` fork (compact panel, stats sheet, cup chips, floating club chip, strokes line, `gps` prop) and the `@turf` distance code (moved to `useTargetDistance`).
- styles.css: ~75 lines of retired Cup-only map CSS (`gpc-*`, `gst-*`, `glmap-stats`, `gm-chip`, `gmc-*`, `gl-club*`, `mv-head2`, `mv-pane`, …). Retirement done only after the parity gate passed.

## Hole 8 investigation (card 343 yds vs map ~409 yds)

Traced end to end; neither number was assumed correct.

1. **Tee selection — real bug (fixed).** The Cup course picker (`CourseSearchBox`) built the Cup scorecard from the catalog course's top-level `holes`. That field is *not a chosen tee set*: `CourseCatalog /upsert` overwrites it with the hole list of **whichever everyday round was most recently created at that course**, i.e. that golfer's selected tee (Home passes the selected tee's `course`). The Cup never chose a tee and never recorded one. So a Cup card can carry forward-tee yardage (e.g. 343) with no way to tell. Fix: `cardFromCatalog()` resolves an explicit tee set — the catalog's default tee, else the longest tee — keeps hole identity/par/SI, and records `teeName`; `worker/competition.ts` snapshots now carry an optional `teeName` (additive; signature/dedupe unchanged). The hole view says which tee the card belongs to.
2. **Map tee marker / geometry source.** The map's tee is the **first vertex of the OSM `golf=hole` way** (`parseHoleMap`: `tee = line[0]`), conventionally the back tee; `teeToGreenYds` is the straight line from that point to the green centroid. It is not tee-set aware. Same source for everyday and Cup (same `/api/holemap` POST, same `ref === hole.num` lookup).
3. **Hole identity / index offset — none found.** Both views look up the mapped hole by `ref === hole.num` from the card; the Cup indexes holes by array position `h` and reads `hole.num` from the same snapshot. Numbering of unlabeled OSM holes comes from the same card for both. (Residual: a nine-based catalog repeats hole numbers 1–9; `cardFromCatalog` leaves those untouched and the pre-existing behaviour stands — logged below.)
4. **Coordinate resolution.** Both key the map by course lat/lng (`toFixed(4)`). The Cup uses the catalog course's coordinates (or a name lookup for old Cups); a round uses its own. At a multi-course facility, different coordinates can select a different course boundary in `parseHoleMap` (nearest/containing). Not reproducible without the owner's course data (sandbox has no OSM access) — recorded as an on-device check.
5. **Units.** All computation is in yards; display converts via `dispDist`. 409/343 = 1.19, not the 1.094 yd/m ratio — no unit bug.
6. **Distance semantics.** A dogleg makes the playing line *longer* than the straight line, so a dogleg can never make the straight-line map figure exceed the card. 409 > 343 therefore indicates a longer tee on the map (back tee) or wrong geometry — consistent with finding 1/2.
7. **UI now states what each number means.** Hole nav: `Par 4 · 343 yds` = card yardage of the selected tee set. Panel caption: `From you` (GPS) or `From mapped tee` (was "Tee approx."). When card and map disagree materially (shared `geometryIntegrity` rule), a note under the map in every format: *"Card 343 yds (White tees) vs map ≈409 yds straight-line from the mapped tee, which is usually the back tee. On-map distances are measured live from you, or from that tee before GPS is on."* Never auto-corrects either number.

Existing Cup snapshots are immutable (locked scorecards) and are not rewritten; they show "(scorecard tee set)" until the commissioner re-picks the course for an unlocked session.

## Requirements (7-state status)

| ID | Requirement | Status |
|---|---|---|
| A1 | Shared `HoleExperience` + `HoleFormatAdapter`; hooks useHoleGps/useHoleNav/useTargetDistance/useHoleGeometry/useHoleShots | Integration verified |
| A2 | Round.tsx (everyday/outings/leagues; tournaments via Round) on the shared component, zero regression | Integration verified |
| A3 | Cup personal hole view on the shared component with a Cup adapter (status AS/UP/DOWN/dormie/won/lost/halved + holes remaining, team colours, four-ball individual ball, foursomes team ball, singles) | Integration verified |
| A4 | Attribution never covered by club rec / overlays, every format | Integration verified |
| A5 | Obsolete Cup hole-view code removed after parity proven | Implemented (removed after the parity gate passed) |
| A6 | Hole 8 investigation; tee-set fix; UI semantics | Functionally verified (unit + running app); real-course confirmation pending |
| A7 | Permanent parity gate `ux/hole_parity_test.mjs` + side-by-side screenshots | Integration verified |
| A8 | Connected Cup navigation + contrast-safe team score | Functionally verified (screenshots, 3 appearances) |

None are Independently reviewed / Deployed / Physically accepted yet.

## Tests
- `ux/hole_parity_test.mjs` (new, permanent): everyday + Cup singles / four-ball / foursomes + spectator + no-map; asserts map, hole nav, F/C/B, distance-origin caption, club rec, target + remaining, GPS → "From you", gear tools, shot tracking with My Bag clubs, score dock + ownership (viewer's own ball / team ball, rail retargeting, hole index), team-ball vs individual entities, pops/swatches, status header above the map, segmented nav, attribution visible + unobstructed (box intersection + elementFromPoint), identical overlay positions across formats, Hole 8 yardage note, no-map fallback scoring. Tournament probe skips gracefully (no route in this build). Writes the screenshots below.
- `worker/hole_adapter_test.mjs` (new, in `run_all_tests.sh`): match-status wording incl. dormie/won/lost/halved/1 UP on the last/Nassau; pops cross-checked against `computeMatch` nets for singles low/full, four-ball, foursomes, gross; target model; tee-set resolution.
- `worker/format_parity_test.mjs`: structural guards updated to the new architecture (both screens render `<HoleExperience>`, no private HoleMapGL, no layout fork).
- Existing running-app suites touching Round all green (see report counts).

## Screenshots (`docs/review/hole/`, deviceScaleFactor 1, everyday | Ryder Cup singles, both on Hole 8)
`parity_390_{signature,daylight,battery}.png`, `parity_820_{signature,daylight}.png`, `parity_1280_{signature,battery}.png`.
Satellite tiles are blocked headless — the map shows its base colour; overlays are real.

## Known limitations
- Cup browser coverage drives MatchView with an in-page Cup socket (seeded state, score writes applied + acked), not the CupEvent DO; server-side ownership remains covered by the worker cup suites.
- Satellite imagery and real GPS feel need a device (Journey D).
- Shot-tracking "open" state now lives in the hole view, so it closes when leaving the Hole tab (shots themselves persist).
- Everyday satellite view now also shows GPS errors, the offline note and the yardage note *below* the map (previously diagram-only) — small additions.
- Nine-based catalogs (repeated hole numbers) keep the previous card behaviour in the Cup picker.
- Old Cup snapshots have no tee name.
- `CourseSearchBox` (commissioner setup, workstream B's area) received a two-line change to call `cardFromCatalog`; there is still no commissioner tee *picker* (default/longest tee is used) — recommended for B.

## Owner acceptance items (on device)
1. Ryder Cup singles, four-ball and foursomes hole view look and behave like an everyday round (panel, dock, gear, shots, club tip).
2. Match status reads correctly from your side (UP/DOWN/AS/dormie) and the team score is legible in all three appearances.
3. Attribution text is readable at the bottom of the map and nothing sits on it.
4. At the real Cup course, Hole 8: re-pick the course for an unlocked session; confirm the card shows the intended tee's yardage and the tee name; check where the map's tee marker sits vs the tee you play; note whether the yardage note appears.
5. GPS on: distances switch to "From you"; hole suggestion appears walking to the next tee.
