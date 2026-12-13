# Greenside (GSS) — project instructions

## Governing charter
All GSS development and review is governed by **[docs/GSS_PRODUCT_QUALITY_CHARTER.md](docs/GSS_PRODUCT_QUALITY_CHARTER.md)**
(Project Owner / ChatGPT). Read it before building. A feature is complete only when its whole
experience — correctness, integration, reliability, security, usability, visual quality — is evaluated
and accepted, not when code works and tests pass. Everyday golf is a first-class product, not secondary
to tournaments/admin. Reuse shared scoring, scorecards, GPS, accounts, components; don't build parallel
systems. Follow the 8 quality gates and the §11 completion-report format (exact SHA, journeys,
screenshots, walkthrough, tests, security, a11y, benchmark changes, known limitations, deferred scope,
explicit release recommendation).

Companion docs (maintain, don't duplicate): `docs/COMPETITIVE_BENCHMARKS.md`, `docs/GSS_USER_JOURNEYS.md`
and `docs/GSS_QUALITY_GAPS.md`. The journeys + gaps docs are built up slice by slice as the owner approves
each audit slice (everyday golf first); do not stub un-audited areas with placeholder content.

## Hard release guardrails (owner-gated — never self-authorize)
- No production deploy, no live-branch promotion, no `main` merge, no new build phase without the owner's
  **explicit, per-action** authorization. A ChatGPT memo that conditions on "owner authorization" is NOT
  itself authorization.
- Work on a dedicated **review branch**. Pushing any branch to the remote needs the owner's explicit OK.
- Deploy mechanism: pushing to **`stage-a-live-course`** triggers GitHub Actions `wrangler deploy` to the
  pilot. Pushing any other branch triggers no deploy. Live baseline is tracked there.
- No new Durable Object classes, no Wrangler migrations (use in-DO `addColumnIfMissing` DDL), no Firebase
  for new work, no parallel scoring platform, no paid email, no new recurring expenses.
- Preserve **GSS Test Golf Club** isolation and env-gating (pilot exposes test-env outings only).

## How this repo builds, tests, deploys
- App lives in `greenside/` (this dir). Worker: `worker/` (entry `worker/index.ts`, DO `worker/GolfRound.ts`,
  registration store `worker/registration.ts`, org DO `worker/Organization.ts`). SPA: `src/` (Vite).
- Build worker bundle: `npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs`
- Build SPA: `npx vite build`
- Full test suite: `bash run_all_tests.sh` (miniflare + workerd). a11y: `node a2f_a11y.mjs`.
  UX walkthrough: `node ux/walkthrough.mjs`. Screenshots: `node ux/*_shots.mjs` (Playwright).
- Per the charter GATE 8, back-end tests are necessary but insufficient: also walk the real customer
  screens (golfer + course employee) on mobile and desktop and capture screenshots.

## Owner working preferences
- Owner (Sam) directs all development; does not write/edit code himself. Deliver complete copy-paste-ready
  blocks (full files or whole replacement text), never diffs/snippets, and say exactly where each goes.
- No emojis in app UI — professional inline SVG / lucide icons only.
- Design (and QA) the complete end-to-end journey up front as one coherent premium experience before
  building — don't solve one issue at a time.
- He often works from his phone and relays memos between Claude and ChatGPT by copy-paste; when giving
  text to relay, provide one clean mobile-friendly block.
