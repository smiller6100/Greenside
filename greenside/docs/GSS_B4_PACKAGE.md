# GSS Package B — B-4: Premium GPS & Hole Experience

Owner-authorized 2026-12-14 (Sam, in person — not on ChatGPT's memo). Build phase on review branch
`package-b-everyday`. **No deploy / live promotion / main merge** — consolidated package for independent
review only. Governed by `docs/GSS_PRODUCT_QUALITY_CHARTER.md` (8 gates, §11 completion format).

## North star
Match 18Birdies' on-course GPS experience (minus coaching), as **one coherent premium journey**, reusing the
existing engine — `HoleMapGL` (satellite), `CourseMapGL`, `/api/holemap`, and the `CourseCatalog` holemap
store (provenance/confidence/verified). **No parallel system.** The large pieces already shipped in prior
phases: satellite hole view with fairway/green/hazard polygons, draggable aim target with live yardage,
front/center/back green distances (from GPS or tee), two-point crowd/assisted mapping with GPS+tap, warn-only
yardage sanity, weather "plays-like", geocode self-heal, abort/timeout on map fetch. B-4 **completes** the
experience by closing the genuine gaps below.

## Design — the complete journey (all owner priorities)

| # | Priority | Already present | B-4 gap being closed | Where |
|---|---|---|---|---|
| 1 | Premium GPS + satellite hole view | Satellite tiles, polygons, aim line, live yardage | Accuracy/weak-signal surfacing; keep-last-known on dropout | `HoleMapGL`, `Round.tsx`, `gpsPolicy.ts` |
| 2 | Course & hole data accuracy | Provenance/confidence/verified store; endpoint-aware merge | Geometry-vs-scorecard consistency surfaced to the golfer | `holeNav.ts`, `golf.ts`, `CourseCatalog` |
| 3 | Par/yardage/SI/geometry QA/QC | `courseIntegrityReport` (par vs yardage) | Add **geometry consistency** (mapped tee→green vs card yds) + **SI distribution** checks; verified/consistent/unknown/conflicting states | `holeNav.ts`, `golf.ts` |
| 4 | Front/center/back green distances | Computed from GPS or tee; real spread for detailed greens | Keep correct under weak signal (origin falls back to tee, never a stale jump) | `HoleMapGL` |
| 5 | Intelligent hole progression + manual override | **Manual only** (prev/next + keyboard) | **GPS-aware "you're on Hole N" suggestion** with hysteresis; manual override always present and wins | `holeNav.ts`, `Round.tsx` |
| 6 | Battery efficiency + weak-signal reliability | Single always-high-accuracy `watchPosition` | **Adaptive watch** (measuring vs ambient), pause when backgrounded, coalesce; graceful weak-signal states | `gpsPolicy.ts`, `Round.tsx` |
| 7 | Scoring integration (personal + group) | Score chips on the map; active hole feeds GPS share | Hole progression keeps the **scored** hole in sync; group share unaffected | `Round.tsx` |
| 8 | Unmapped / partially mapped courses | Capture + Skip (never blocks scoring); partial (tee-or-green) holes | Offline cache of a loaded map; clearer unknown-vs-conflicting messaging | `Round.tsx`, `holeNav.ts` |
| 9 | Course Intelligence GPS/timing foundations | holemap store, `active_rounds`, provenance | **Hole-transition seam** (local, privacy-safe) so future Intelligence can consume timing — **no dashboard** | `holeNav.ts`, `Round.tsx` |
| 10 | Competitive parity | Satellite + distances ≈ parity | Progression + battery close the remaining gaps vs 18Birdies/Golfshot/Arccos/TheGrint | `COMPETITIVE_BENCHMARKS.md` |
| 11 | Handicap labeling correction (carried from B3) | Estimate labeled "GSS estimate / unofficial" | Entered index now labeled **"golfer-reported"** unless independently verified | `Stats.tsx` |

### Key design decisions
- **Pure, testable logic in `src/lib/holeNav.ts` and `src/lib/gpsPolicy.ts`.** On-course GPS accuracy itself
  can only be validated on a physical device on a real course — an explicit, retained **acceptance gate**.
  Everything else (nearest-hole choice, advance hysteresis, geometry QA/QC, watch-option policy, accuracy
  buckets) is deterministic and unit-tested headless.
- **Manual override is sovereign.** GPS may *suggest* a hole; the golfer's explicit prev/next (or a dismissed
  suggestion) always wins and suppresses re-suggesting the same hole. Scoring is never driven by GPS alone.
- **Never auto-change course data.** Geometry QA/QC only *flags* (verified / consistent / unknown /
  conflicting). Par is never rewritten from distance or geometry.
- **Battery:** high-accuracy only while actively measuring (map tab visible and GPS on); ambient/low-power or
  paused otherwise; a single watch, cadence-limited shares (existing 4s) preserved.
- **Privacy/security unchanged:** no new DO classes, no migrations, no Firebase, no new expense; Test Golf Club
  isolation and env-gating preserved; hole-transition seam is device-local and carries no PII.

## QA / acceptance (charter Gate 8)
Deterministic unit suites for `holeNav` + `gpsPolicy`; full worker regression + a11y; real-screen walkthrough
(golfer + course employee) on mobile and desktop via the `nomap` testable layer, with satellite/GPS paths
documented as physical-device gates. Completion report (SHA, journeys, screenshots, tests, security, a11y,
benchmarks, limitations, outstanding physical-device gates, release recommendation) appended on completion.

## Completion report (charter §11) — 2026-12-14

**Branch:** `package-b-everyday` (review only). **Exact remote SHA:** reported to the owner on delivery
(this is the branch tip after the B-4 commit; no deploy, no promotion, no `main` merge).

### What shipped (reusing the existing engine — no parallel system)
- **Battery + weak-signal GPS** (`src/lib/gpsPolicy.ts`, wired in `Round.tsx`): a single `watchPosition`
  now runs in an adaptive mode — **measuring** (high accuracy) only while the map tab is visible and
  foregrounded with GPS on; **ambient** (low power, longer tolerance) while only sharing to the group board;
  **paused** when backgrounded and not sharing. A weak-signal guard rejects low-accuracy "teleport" fixes so
  distances don't jump under tree cover, and an accuracy readout ("GPS ready / fair / weak · ±Nm") surfaces
  signal quality. Permission-denied cleanly stops the watch.
- **Intelligent hole progression + manual override** (`src/lib/holeNav.ts`): from the GPS fix and the loaded
  hole map, a confident nearest-hole read surfaces a dismissible "Looks like you're on Hole N" chip with a
  "Go there" action. Hysteresis (margin + on-hole radius) prevents flip-flopping between adjacent tees;
  manual prev/next always work and a dismissed hole is never re-suggested that round. GPS never auto-switches
  the scored hole.
- **Course/hole QA/QC — geometry** (`geometryIntegrity`, `siDistributionIssues` in `holeNav.ts`; par-vs-yardage
  from B-3's `courseIntegrityReport`): mapped tee→green distance is compared to the card yardage per hole and
  classified verified / consistent / unknown / conflicting (dogleg-tolerant); SI distribution is checked for
  duplicates/gaps. **Never rewrites par or yardage** — flags only.
- **Offline map cache** (`Round.tsx`): a loaded hole map is cached by course coords; a signal drop or reload
  mid-round shows the saved course (marked "Offline") instead of a blank map. GPS distances keep working.
- **Course Intelligence seam** (`Round.tsx`): a device-local, capped hole-transition log (hole number +
  timestamp only — no position, no identity) so future Intelligence can learn pace/timing with **no new
  backend and no data collection now**. No dashboard (explicitly out of scope).
- **Handicap label correction** (carried from B-3, per owner directive): an entered index is labeled
  **"golfer-reported"** (was "official") unless independently verified; the computed figure remains
  "GSS estimate / unofficial".

### Journeys walked (real screens)
`ux/b4_hole_experience_test.mjs` (browser, mobile 390×844) drives the built app with a mocked geolocation and
hole map on the deterministic `nomap` layer: scorecard opens on hole 1 → turn on distances → standing on
hole 2 surfaces the suggestion → "Go there" moves the scorecard and the chip clears → manual prev returns to
hole 1, the suggestion returns, **dismiss** removes it and it does not re-nag. **9/9**, screenshots in
`ux/b4_shots/` (`01_suggestion_hole2.png`, `02_after_go_there.png`, `03_dismissed.png`). This real-screen pass
caught a React hooks-order crash (an effect placed after an early return) that the unit tests could not — now
fixed.

### Tests
- Full non-browser regression: **1433 passed / 0 failed across 55 suites** (`bash run_all_tests.sh`), including
  new `b3_integrity` (10/10 — now registered), `b4_holenav` (**18/18**), `b4_gpspolicy` (**16/16**).
- Browser: `b4_hole_experience` 9/9; **no regression** in B-2/B-3 browser suites (`b2_history_journey` 15/15,
  `b2_offline_conflict` 6/6, `b2_desktop_keyboard` 16/16, `b3_entry` 9/9, `b3_selection` 8/8,
  `b3_account_sync` 9/9, `b3_qr_join` 7/7, `b3_journeys_measure` 6/6).
- a11y: **7/7, 0 material** (`node a2f_a11y.mjs`). Type check adds **0 net-new** errors (repo baseline 189;
  the repo builds via esbuild and does not gate on strict `tsc`).

### Security / cost / isolation
No new Durable Object classes, no Wrangler migrations, no Firebase, no paid services, no new recurring expense.
GSS Test Golf Club isolation and env-gating untouched. The Course Intelligence seam stores only hole number +
timestamp locally (no PII, no position). No new external dependency (MapLibre/Turf/Esri imagery already in use).

### Competitive parity (see `docs/COMPETITIVE_BENCHMARKS.md`, dated)
The satellite hole view + front/center/back distances were already at rough parity with 18Birdies/Golfshot.
B-4 closes the two remaining everyday gaps those apps have and GSS lacked: **GPS-aware hole progression** and
**battery-conscious tracking**. Arccos-style automatic shot tracking remains manual (shot-mark) by design.
Figures predate the author's Jan 2026 knowledge cutoff and should be re-verified before any marketing use.

### Known limitations / outstanding acceptance gates (retained — NOT represented as resolved)
- **Physical-device GPS accuracy, satellite-tile rendering, and battery drain can only be validated on a real
  phone on a real course.** All GPS/geometry *logic* is deterministic and unit-tested headless; the on-course
  behaviour itself is an open acceptance gate. **Owner field test required** before any production decision.
- Geometry QA/QC depends on OSM-derived maps; coverage varies by course (unknown ≠ conflicting).
- All retained **B-2 reliability obligations and release gates remain open**; this package does not close them.
- Full automated OSM-less course mapping and the Course Intelligence dashboard remain deferred (seam only).

### Release recommendation
**Ready for independent source review** (ChatGPT) at the reported remote SHA. **Not** recommended for
deployment/promotion: the physical-device GPS field test and the outstanding B-2 and pilot gates must clear
first, and any deploy requires the owner's explicit per-action authorization.
