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
the GPS *policy* is covered by the gpsPolicy unit tests and `worker/format_parity_test.mjs`.
