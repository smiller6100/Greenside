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

## GS2 rebrand (owner-authorized; phased, review-gated)
Green Side Strokes is rebranding to the user-facing short brand **GS2** (business name unchanged; GS2 is not a
version number). This is an application-wide design-system overhaul, not a logo swap. It runs as a THIRD
workstream alongside (1) retained integrity/UX corrections and (3) Package C — it does **not** restart or
replace the roadmap. Phases **GS2-A..E**: A = audit & plan (`docs/GS2_REBRAND_PLAN.md`,
`docs/GS2_DESIGN_SYSTEM.md`), B = token/component/appearance foundation, C = app-wide migration by journey,
D = consolidated QA/QC, E = deployment. **No redesign implementation (GS2-B+) until GS2-A is independently
reviewed and authorized.** Do NOT rename internal identifiers/storage keys/domains/repo/endpoints or the
`gss-` SW cache scope for branding; preserve all data, scoring, GPS and competition integrity. Appearances
(OWNER-6, Package 9 — owner released the green palette): **Coastal** (light, default) / **Apex** (dark) / Match system /
Low power (Apex on true black, appearance-only, never degrades GPS/scoring); see `docs/GS2_DESIGN_SYSTEM.md`. Generated bundles (`*_bundle.mjs`) are gitignored build artifacts — never commit.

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

## Flow & UX quality — MANDATORY acceptance gate (owner directive)
"This didn't flow, it just worked" is a defect. Working code is NOT completion. Every feature/fix is also
judged on flow, simplicity, organization, uniformity, visual quality, screen-space efficiency, performance
and ecosystem integration — these are QA/QC, not optional polish. Full directive in
`docs/GSS_QUALITY_GAPS.md` (Flow & UX directive). In short:
- **Pre-implementation:** design the whole journey first — where the user enters, what GSS already knows
  (never ask/display what it already has), what truly needs input, the natural next action, what to reuse,
  and back/cancel/resume/error paths.
- **Screen-space:** no duplicate info, redundant controls, repeated account info, oversized panels, awkward
  truncation, clipped actions, inconsistent cards, unnecessary scrolling, or two menu items leading to the
  same screen. Use progressive disclosure; primary action + essentials immediately accessible.
- **Shared architecture:** reuse nav, cards, player selection, hole experience, satellite, GPS, scoring,
  scorecards, stats capture, My Bag, settings, status/loading/error states, account identity. Formats differ
  in rules, not in feeling like separate apps. Fix a reported defect AND audit its systemic siblings.
- **Post-implementation (required):** inspect the ACTUAL running app (screenshots at mobile/tablet/desktop),
  not just source + passing tests. A passing suite doesn't establish completion; tests must assert the
  intended owner experience (e.g. require ZERO signed-in self-card, never require one to exist).
