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

## Standing product principle (owner directive, 2026-12-28; every package)
"GS2 is not competing to have the largest number of features. GS2 is competing to deliver the best overall golf experience."
Not the application with the most features: the most useful, reliable, professional and enjoyable one. Quality over quantity.
Every feature is purposeful, clear without instructions, clean and consistent, accurate, fast, respectful of privacy, part of
the whole, and scales without unnecessary cost, in Everyday Golf, Ryder Cup, Leagues, Tournaments, Outings, Course Management
and Platform Administration alike. If it adds clutter without meaningful value, simplify it.
- **Purpose first.** Before building: what problem, for whom, does it simplify, does GS2 already do it, is there a cleaner way?
  If the value is not clear, simplify it or recommend deferring it.
- **Golf first.** Nothing new between choosing a course, starting, scoring and finishing. Insights never interrupt play. Course
  Management takes work away from golf professionals; it never adds any.
- **Most important first,** the rest on request. One place for each fact, one control for each choice. No figure only because
  it exists, no conclusion the data cannot carry.
- **Judge it in the running app, inside the whole journey,** for function, speed, battery, data, scoring, privacy, offline,
  navigation and accessibility. If an addition makes GS2 more complicated than it needs to be, refine it before calling it done.

## Design standards — every screen (owner directive, Package 15, 2026-12-27)
GS2 must feel like a premium native golf app, not a website, an administrative form or an instruction manual.
A screenshot the owner sends is an example of a problem, not its boundary: fix the pattern everywhere it occurs.
- **No page descriptions.** A title says what a screen is; do not add a sentence that explains it, a subtitle under a
  header, or a note about how something works. Text that stays: a concise error, an empty state (what is empty; how to
  start only if no button says it), a warning before something that cannot be undone, required consent, and a material
  privacy fact. Keep each to one short line where it can be.
- **Compact headers.** One title bar (`.dash-head`, `Head`, or the Course Management top bar), at least 44 px targets, no
  second title below it, no badge that repeats the title. Content starts right under it.
- **One card, one button set, one segmented control.** Reuse the shared ones; never restyle a control for one screen.
  One primary action per view. A card that opens something opens when tapped anywhere: no extra "View" button.
- **Nothing cut off, nothing that scrolls sideways,** at 320, 390, 768 and 1280 px, landscape, Coastal and Apex.
- **Refresh:** a screen that shows data registers its reader with `useRefresh` (`src/lib/refresh.ts`). A reader only READS:
  it never clears the screen first, never touches a form, a filter or queued scores, and returns `false` when it failed.
  No "Refresh" button ("Try again" after an error is fine). Never in Hole View or a round being scored; a map, a field
  and an open dialog own their own drag (`src/lib/pullGesture.ts`).
- **Hole View belongs to the map, and the map is the whole screen,** in every format (owner directive, Package 16). `OnCourseHead` and `OnCourseNav`
  (`src/components/hole/OnCourse.tsx`) are the only header and navigation of a round or a match: Leave, Scorecard, Hole. Controls float on the dark
  translucent panels; nothing is laid out above, below or beside the map. Standings go in the one line of the hole selector (`HoleStandingLine`); what a game asks goes
  in the tray above the score bar; everything else opens on request, and opening it never changes a score, a shot, the target or the hole. No LIVE label: the header
  speaks only when something needs the golfer. The tee, the line and the flag stay clear of every control (`playingCamera.ts`). The Scorecard's sections are only those the format has
  (`src/lib/roundSections.ts`). `ux/p16c_course_app_test.mjs` holds all of this.
- **A hazard or a spread is shown only from what is mapped or recorded.** Say "approximate" unless GPS measured it. An aim is a target the golfer set at the ball, never the flag
  by default. A distance to clear is not a club's carry. Both follow the event's one advice switch (`src/lib/adviceRule.ts`).
  A suggestion weighs every hazard, never the first one found. A point shown as a hazard's edge lies on its mapped outline. No share of shots ("8 of 10") is claimed. Distance arcs are optional, off by default, and give way to every control.
- **A mapped shape is drawn only if a golf hole can have it** (`src/lib/holeShapes.ts`, one rule for every map, stored, new or on the phone). A lake is built whole,
  with its islands. Never judge by size, never name a course; what is held back goes to a person, and a verified map is never edited by it.
- **A map is judged hole by hole** (`assocReport`, `src/lib/holeAssoc.ts`). Holes that conflict with the scorecard are kept back and go to Needs Review by number; the others are shown when they prove the map by themselves, on the measured
  yardages. Nobody has to verify a map that proves itself, and a draft never changes what golfers get. Another course's card still shows nothing: a change to the rule is measured against real wrong cards first (`worker/hole_apart_test.mjs`, `qa4_parorder_test.mjs`).
- **An automatic map never takes a person's place.** Every automatic save names the version it was built from (`expect`); `/savemap` checks version, author and
  completeness in the same step as the write. An answer the map service sent only in part is `partial`: shown for now, never stored, never a task.
- **GPS counts only at the course** (`src/lib/courseRange.ts`): more than a mile from every mapped point of the round's holes, a hole measures from the mapped tee and says so. Never decide it from
  the fairway or the hole on screen. Track Shot (`src/components/hole/TrackShot.tsx`) is the only shot control on the map: one club, one button. `ux/p16d_hole_app_test.mjs` holds both.
- **Routine deletion asks once and never for a reason:** `deleteComp` (`src/components/ui/DeleteComp.tsx`) or `askConfirm`, with the item's name, what goes,
  Delete and Cancel. Who, what and when are recorded automatically. Typed reasons are only for security, money and
  corrections to official results.
- **Course Management runs events; it never plays in them.** No "I'm playing too", membership or personal lists there, and
  the server refuses it. A golfer joins from their own screens.
- **A toggle belongs where it changes something.** Ordinary golf never asks about simulators or competition at Start.
- **A club sees only what was shared with it.** Choosing a course for a private round gives the club nothing. Do not add
  names, scores or positions to a club screen without the existing two-sided consent.
  Either side ends it: the golfer or host stops sharing, or the club stops accepting, and it leaves every view at once.
- **Final results are archived, never deleted** (`worker/compDelete.ts`), in every format (`src/lib/outingFinal.ts`), and once final always:
  reopening, correcting or clearing scores changes nothing about that. Unused or cancelled competitions are deleted. Every
  request, repeats included, is authorized before it says or does anything; a preview changes nothing; and the app never
  says "nothing was deleted" when it does not know.
- **A course is its record, or its name together with its place; never its name alone.** A layout is the nines that were played
  (`src/lib/playedLayout.ts`): White 3 is not Red 3. What cannot be told apart is kept apart, each round
  by itself (sharing a name or an event proves nothing), never guessed, for every course. A complete round is whole nines of the card (`wholeHoles`).
- **A figure needs its evidence:** five different rounds (and for a club three golfers) that recorded that very thing. Holes are the
  denominator, never the rounds. Below that nothing is shown as a figure, and unknown is never 0.
- **A tracked shot belongs to the golfer who was signed in when it was marked,** and to nobody else on that phone. One calculation
  (`src/lib/shotRules.ts`) serves My Bag, the caddie and Stats. Unknown owner or unknown start: it counts for no one. A tracked distance is
  where the ball finished, never a carry, and it never changes a club without the golfer's tap. Only a round or Cup that says itself it is a real one counts; "cannot tell" is not
  real. A deletion is written down before it is done, an older answer never undoes a newer one, what came before a "Delete all" is decided by the account's own number and never by a clock, and what cannot be stored is said, not dropped.
- **Consent and staff access are read last,** after every other wait and right before the answer. A screen that is refused, or whose
  account or club changes, forgets what it showed (`src/lib/staffReport.ts`); only a passing fault keeps the last reading.
- **A doubt about course data goes to a person** (a Mapping Center task), on any course. Never guess or auto-correct a value.
  A service that did not answer is never "no such course". Nine or eighteen valid mapped holes are not proof of a nine- or eighteen-hole course: a card off
  OpenStreetMap is saved only when the map also states the hole count or total par and it agrees (`worker/osmCourse.ts`). Otherwise the course still opens with its maps and becomes one
  Course Data Admin task; the golfer can score what is known, and nothing is asked of them. Par from the map never serves an event, never enters a handicap, never replaces a card. A scan gives what is printed or nothing, each value under its own hole (`worker/scanCard.ts`, `src/lib/cardRows.ts`). A facility is not a course: a card that names another course, or has other holes, is never saved to the one that was picked (`cardFor`). Contradicting map tags prove nothing.
- **Only two kinds of people change a course's shared scorecard:** a GS2 administrator, and the owner or an administrator of a club that GS2 gave access to that one course after its claim was approved
  (`worker/courseAccess.ts`, read again inside the write). Never a golfer, a round, a scan or an import; ending a role or the access ends it at once. A finished personal card is still scanned or typed in History and
  stays in the golfer's round (`source: "round"` never enters the catalog). A missing par or handicap is never filled in: it is left out and said. New ways to write a course go through the same gate.
- **A scorecard row belongs to the tees or the category its label names** (`src/lib/cardScope.ts`), never to women because it is the second or the lowest one. Two values in one box ("4/5") are both kept until a person
  or the golfer picks. A rating printed for eighteen is never given to nine. A printed total that is not the sum of its holes: both are kept. Prepared cards (`src/courses/<state>.json`) go in only through the previewed, reversible package. A card read by software (`src/courses/auto`, `by: "reader"`) only ever starts an unfinished scorecard: a person compares and saves it, however certain the software was. Its accuracy is measured on cards it has not seen, whole address and all (`tools/courses/reference/`).
- **A hole GS2 placed is a proposal until a person accepts it** (`src/lib/courseSolver.ts`, `courseBuild.ts`): it says why it is there, is "sure" only with a clear lead, never when its green is from a photograph, and the server refuses to publish a doubtful one. What a person placed is never moved. A rule of the
  solver is changed only with its effect measured on real cards in every prepared state (`tools/courses/solve.ts`). Prepared scorecards are published together only when read twice and equal, seen to play, and measured the same by the map (`tools/courses/order.py`).
- **Prepared course data is not public.** The server gives `src/courses` to administrators only (`worker/preparedData.ts`); never import it into the app, and keep new batches out of this repository: `tools/courses/pack.py` makes a file an
  administrator adds. Loading a batch publishes nothing. A course counts as completed when its card was read twice and every hole of every layout on that card is drawn under its own number at the length the card prints (`layouts.ts`, `coverage.py --layouts`, column `done`);
  a proposal, a reader's draft or a card for more holes than are drawn does not. Read by software is never called verified.
- **Course Management has six places** (Overview, Live Course, Events, Course Setup, Intelligence, Management) and a new function goes into one of them. Eight roles in `src/lib/org.ts`, each right checked on the server: a starter sends groups off, a ranger keeps pace, a superintendent sets the course, and none
  of them sees more than that. The reading role never receives a position.
- **The course today** (`src/lib/courseToday.ts`): pins, temporary greens and tees, closures, carts and words end by themselves and never change the published map or the scorecard. Each belongs to
  one hole of one course, by layout, nine and number, and to the map it was set on; it is never matched by nearness. When the map of that hole changes, it waits for a person instead of moving. A pin lies on the published green; a temporary green is its own thing.
- **What staff record happened to a real group** of a real event on a hole it plays (`Organization.ts` `/ranger`; the event is loaded by the same loader as the board). The first start and finish stand, the same tap again changes nothing and leaves no audit, and taking back
  says which time it takes back. A staff role is read once more after everything else, for every club answer (`worker/lastRole.ts`): a new club route needs nothing of its own, and one that cannot confirm the role answers nothing.
- **A club's report counts what the club ran and what was shared with it,** by the day it was played in the club's own time zone (`src/lib/paceReport.ts`, `opsReport.ts`). Visits are not golfers, nine holes are not eighteen, seen by staff is not timed by scores, and an estimate says so.
  No figure on fewer than five leaves the server (`publishable`), in a screen, an event's line or a file. Nothing simulated is ever in it, what it lacks is said, and no golfer is named.
- **The handicap is a GS2 estimate, never called an official index.** It takes exactly nine or eighteen holes on the golfer's own
  tee card with every par known. Everything else stays in History and Stats. A card that looks right is not a verified card.

## Development efficiency protocol (permanent — owner/ChatGPT directive 2026-12-19)
Goal: the most verified, production-quality development per dollar. Savings come only from removing wasted
work. Never weaken functionality, design, security, reliability, scalability, tests, gates or deploy safeguards,
and never downgrade the model or reasoning for a task's real complexity.
- **Resume from the docs, not rediscovery.** Read this file, then `docs/GS2_PROGRESS_REGISTER.md`. The register
  is the checkpoint record: done, remaining, exact SHAs, deploys and open owner decisions. Then do targeted
  investigation. Update the register at every meaningful checkpoint (merge, push, deploy). Extend existing docs;
  don't create duplicate ones.
- **Reuse** existing components, utilities, test helpers and patterns. Batch related changes so each area is
  investigated once.
- **Agents:** spawn parallel agents only for genuinely independent workstreams, never for duplicate investigation.
- **Automate repetition:** `run_all_tests.sh` (`RUNNER_LOG=` keeps the full log), the bundle rebuild loop over
  `^bundle ` lines, and the scratch gate scripts. Report test results as totals; keep full logs and failure detail on disk.
- **Before any promotion,** run the full suite once with all CPU cores saturated. CI runners are slower, and
  fixed-sleep tests flake there: each failed deploy costs a full 15-minute CI cycle (see
  `docs/review/p9_integ/DEPLOY9_CI_FLAKES.md`). New socket tests wait for the actual reply (`until(...)`), never a fixed sleep.
- **Context compaction** must preserve: the owner's outstanding requests and decisions, acceptance criteria, guardrails,
  current SHAs and unresolved defects.
- **ChatGPT** remains the independent architecture/product/QA/release reviewer; owner approval of production is unchanged.
- **Credit reporting:** this session cannot read plan usage. Report per-package consumption only from figures the
  owner supplies (the app's Usage screen); never estimate or fabricate them.
- Continue autonomously within approved scope; interrupt the owner only for genuine owner decisions.
