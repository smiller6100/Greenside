# Customer-experience walkthrough

The unit/API suites (`run_all_tests.sh`) prove the *plumbing* is correct. They do
**not** prove the product is usable. This walkthrough drives the actual screens a
golfer and a course employee use, in a phone viewport, and fails if any screen
throws a page error (the class of crash that blanks a page but that API tests miss).

## Run (local only — needs a Chromium via Playwright)
```
npx vite build
npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
node ux/walkthrough.mjs
```
Screenshots of every step land in `ux/shots/` for eyeballing. Exit code is non-zero
if any screen crashed.

## What it covers today
- Golfer: open signup link → register as a group → confirmation.
- Employee: org dashboard → Outings → outing detail (At a glance, Groups).

This is a starting point. Add the flows that matter as the product grows — the
point is to keep *experiencing* the app, not just asserting JSON.

## R-SHARED-1 running-app gate (software-WebGL)
`node ux/rshared_hole_experience_test.mjs` drives the REAL everyday-golf hole view with
the GL satellite map actually mounted (not the nomap diagram), and asserts the shared
hole experience end-to-end in the browser: the GL map mounts, the shared personal
club-recommendation overlay renders for a configured bag, and the shared eligibility
rule hides it when club tips are off or the bag is empty. Needs `dist/` + `worker_bundle.mjs`
(build both first, as above). This retires the old "HoleMapGL can't be tested headless"
assumption — a software WebGL context (llvmpipe) is available and MapLibre initializes.
Satellite TILES and the in-app GPS sensor readout still need a device (checklist Journey D);
the GPS *policy* is covered by the gpsPolicy unit tests, `worker/gps_lifecycle_test.mjs`
(the useGps fix-adoption lifecycle) and `worker/format_parity_test.mjs`.

## Scorecard visual gate (permanent; DOM, fully headless)
`node ux/scorecard_visual_test.mjs` mounts the shared `<Scorecard>` with populated data (long names, multiple
golfers, a complete and an incomplete round) across **Signature / Daylight / Battery**, and VERIFIES — not
just screenshots — that: text/background contrast meets AA (names + score values ≥4.5, hole labels ≥3.0, with
semi-transparent tints composited), player names never overflow into the scores (ellipsis guard applied), and
no nine table is horizontally clipped (all 9 holes + the nine total fit a phone width). Screenshots land in
`ux/scard_shots/` (gitignored) for eyeballing. This is the owner directive that "passing functional tests
does not establish visual quality" — it's a computed-contrast + overflow gate, not just a picture.

### Implemented vs planned coverage (R-SHARED-1)
- **Implemented (browser):** everyday-golf GL hole view — map mounts, shared club-recommendation overlay
  renders, eligibility gating (pref off / empty bag). Above.
- **Implemented (logic/structural):** everyday vs Ryder Cup overlay parity — both render through the SAME
  `HoleMapGL` with the SAME props, the SAME `recommendClub`, the SAME `clubRecEligible` rule and the SAME
  `useGps` policy. `worker/format_parity_test.mjs` asserts identical recommendations + eligibility and that
  Cup passes `bag`/`clubRecEligible`/`distReliable`.
- **Planned (next package):** a browser drive of the actual Ryder Cup *route* to a MatchView hole view. This
  requires driving the commissioner WebSocket flow (the cup DO's `/init` seeds only teams + roster, not
  sessions/matches), so it is a dedicated harness task, not yet automated. Cup score ownership + hole
  transitions are covered today by the worker cup suites; their in-hole-view assertions join that drive.

## R-SHARED-1 hole-experience parity gate (permanent)
`node ux/hole_parity_test.mjs` renders the everyday hole view and the Ryder Cup singles / four-ball / foursomes
(and spectator, no-map) hole views through the ONE shared `<HoleExperience>` and asserts the same components,
positions and features (map, hole nav, F/C/B, target, club rec, GPS, shot tracking, score dock + ownership,
attribution visible and unobstructed), plus the Hole 8 yardage-semantics note. Side-by-side screenshots land in
`docs/review/hole/`. Needs `dist/` + `worker_bundle.mjs`.
