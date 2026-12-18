# GSS User Journeys — Everyday Golf (expanded experience assessment)

**Status:** Living document, established under the Product Quality Charter (§5, §15).
**Scope:** EVERYDAY GOLF (owner-approved audit slice, expanded per the independent review). This is a quality assessment — intuitive, polished, efficient, reliable, competitively excellent — not a presence checklist.
**Method:** running-app mobile walkthrough of the built SPA + source review. Live WebSocket scoring cannot be exercised in the local harness; those journeys carry explicit **pending acceptance scenarios** to run on the deployed pilot (GATE 8) — a pass is never inferred from source presence.
**Evidence:** screenshots in `ux/shots/ev_*.png` (home entry, quick, join, player, stats, sign-in) captured 2026-12-13.
**Last updated:** 2026-12-13.

Each journey below records: Current (with evidence) · Friction / missing transitions · Desired high-quality experience · Competitor strengths · Measurable acceptance · Dependencies / open decisions.

---

## J1 — Home & navigation
- **Current (ev_01):** Branded home with a Start / Quick / Join segmented control; hamburger menu for account, stats, rounds, leagues, Ryder Cup, outing dashboard, clubhouse, course management, admin (gated items show a lock when signed out). Clear primary action.
- **Friction:** signed-out menu items are visible-but-locked (discoverable, but a tap bounces to sign-in); no persistent bottom nav for the everyday golfer (everything routes through the menu); no "resume round" shown unless one exists.
- **Desired:** instant clarity on the one thing most golfers want (start/continue a round); account state obvious; gated features invite rather than block.
- **Competitor:** 18Birdies/Golfshot use a persistent tab bar + prominent "Start round"/GPS. TheGrint foregrounds the scorecard + handicap.
- **Acceptance:** a first-time golfer reaches "start a round" within 1 tap; a returning signed-in golfer sees resume + recent at a glance; no dead taps.
- **Dependencies:** none blocking; nav model is a design decision (tab bar vs menu).

## J2 — Course discovery (nearby / recent / favorite, layouts, tees)
- **Current (ev_01; B3):** Course search box + geolocated **Near you** list + **Scan a scorecard** (OCR, 9/18/27, saved for everyone) + "leave blank for the demo Par 72." **B3 added:** a device-local courses store (`src/lib/courses.ts`), so the picker now surfaces **Favorites** (starred) and **Recent** (recently picked/played) sections at the point of selection, each row with a one-tap star toggle; a course is recorded when picked and bumped as most-recent when a round actually starts. Tee/layout selection + scorecard edit + S.I. validation exist in the loaded-course card.
- **Friction (remaining):** courses store is device-local (not yet account-synced cross-device); an unmapped course is labeled but mapping depends on Package C; 9-of-18 play selection for a standard 18-hole course is designed but deferred within B3.
- **Desired:** open → see nearby courses instantly (one tap to the home course), recent + favorites one tap away, scan as the graceful fallback, never a fake course presented as real.
- **Competitor:** Golfshot/18Birdies lead with accurate nearby course + tee/layout selection and large verified course databases.
- **Acceptance:** for a common local course a golfer starts a correctly-identified, correctly-mapped round in <1 min, or scans one; an unmapped course is clearly labeled "unmapped — scores only / help us map it," never dressed as mapped.
- **Dependencies:** course catalog + OSM coverage; mapping pipeline (Package C). **Open decision:** nearby/favorites UX scope.

## J3 — Round creation (defaults, friends, invitations, formats)
- **Current (ev_01, ev_04; B3):** Players ("You" + Add player, handicap) with **Recent-players** one-tap chips, scoring (Net/Gross + Advanced progressive disclosure), optional Games, handicap mode, "Create round" → short code. **B3 changed:** the default scoring is now unambiguous — **Net on, Gross a one-tap add** (was Net+Gross both pre-selected); a returning golfer's saved formats still override. Invitations: a **join QR** (plus code + native share) is on the round's share sheet so partners scan to join and score on the same card, no sign-in needed.
- **Friction (remaining):** partner adds use device-recent chips; account-stored friends (UserProfile) as distinct one-tap adds, and invite-at-setup (vs post-create share), are deferred within B3.
- **Desired:** sensible single default format; one-tap add from friends/recents; invite partners at creation (they join by code/link) — progressive disclosure for advanced games/handicap.
- **Competitor:** GameBook/18Birdies make inviting friends and picking a format fast and social.
- **Acceptance:** a group round is set up in <60s with friends added from the account; defaults are unambiguous; advanced options are discoverable but never required.
- **Dependencies:** friends list (exists in UserProfile) → surface at setup. Low architectural risk.

## J4 — Solo & group play
- **Current:** One round, multiple players; everyone scores live via per-device credentials; group chat on the card.
- **Friction:** solo vs group entry is the same flow (fine); the "who am I in this round" association (snap.me) matters for stats and is implicit.
- **Desired:** solo is frictionless; in a group, "which player am I" is explicit and remembered, so stats attribute correctly.
- **Acceptance:** stats attribute to the correct player in group rounds 100% of the time; a solo round needs no player-picking step.
- **Dependencies:** ties to J10 (attribution). 

## J5 — Hole view, GPS, yardage, map interaction, hole navigation
- **Current (source):** Rich hole view with GPS watch, hole maps (satellite), yardage, per-club shot tracking, and progressive assisted green capture (tap/GPS, banked for everyone). Prev/next hole navigation.
- **Friction / unknown:** map-load time, green-center accuracy, and battery impact are **unverified**; OSM-less courses depend on in-progress assisted mapping; outdoor legibility/touch-target sizing on a bright phone not yet measured.
- **Desired:** fast, accurate, battery-aware GPS with clean yardages (front/middle/back), smooth one-handed hole navigation, legible in sunlight.
- **Competitor:** Golfshot/18Birdies/Arccos set a high bar on GPS accuracy, yardage presentation and battery.
- **Pending acceptance (pilot):** map-load <3s on a representative course; green-center within target accuracy; battery drain over 18 holes measured; one-handed reachability of hole nav; sunlight-legible contrast.
- **Dependencies:** mapping pipeline (Package C).

## J6 — Score entry, correction, group scoring, optional statistics
- **Current (source):** Tap score entry, live to the group; shot tracking + undo; optional FIR/putts; scores broadcast over WebSocket.
- **Friction / unknown:** correction ergonomics (misfat tap recovery), optional-stat entry friction, and the live-update latency are **unverified in-harness**; unknown-vs-zero must be preserved (a blank hole is not a 0).
- **Desired:** one-thumb score entry, instant correction, optional stats that never get in the way (progressive disclosure), never fabricating a 0 for an unplayed hole.
- **Competitor:** TheGrint/18Birdies have fast, forgiving score entry; Arccos automates stats.
- **Pending acceptance (pilot):** enter + correct a score in <2 taps; live update visible to the group <2s; unknown holes never render or post as 0; optional stats are skippable with no penalty.
- **Dependencies:** none blocking; ergonomics are design + pilot verification.

## J7 — Scorecards & live standings
- **Current (source):** Full scorecard grid (nines-aware), live leaderboard across formats, side games, "No scores yet" empty state, share.
- **Friction:** many format tabs could overwhelm a casual golfer; net/gross handicap caveats surface inline.
- **Desired:** a clean default card + standings; advanced formats behind progressive disclosure; obvious "where I stand."
- **Acceptance:** the default card/standings are readable at a glance on a phone; switching formats is discoverable, not required.
- **Dependencies:** none blocking.

## J8 — Resume, offline behavior, recovery
- **Current (source):** Home remembers the last round and offers resume; a signed-in golfer syncs rounds on Home/Profile mount; device-ended rounds don't auto-reopen.
- **Friction / unknown (CRITICAL until verified):** **offline / weak-connectivity score entry and reconnect reconciliation are unverified** — the single biggest commercial risk for on-course use (dead zones). Multi-round resume for guests is device-scoped.
- **Desired:** scores entered with no signal are never lost; they reconcile on reconnect with no duplication; resume is obvious across devices for signed-in golfers.
- **Competitor:** mature apps handle offline scoring gracefully; this is table stakes on-course.
- **Pending acceptance (pilot, CRITICAL):** enter scores offline for several holes → reconnect → all scores reconcile exactly once, no loss, no duplicate; airplane-mode and flaky-network scenarios pass on a real device.
- **Dependencies:** WebSocket/offline queue design (Package B). **This gate blocks commercial completion.**

## J9 — Round completion, review, sharing, next actions
- **Current (source):** End-round path; final card; share.
- **Friction / unknown:** the finish → review → "what's next" flow needs end-to-end confirmation on a real round; is there a satisfying summary (vs par, highlights) and an obvious next action?
- **Desired:** a rewarding completion (round summary, personal bests, trend), easy share, and a clear next action (save to history / start another / post).
- **Competitor:** 18Birdies/TheGrint give a satisfying post-round summary + share.
- **Pending acceptance (pilot):** completing a round yields a clear final card, a meaningful summary, a save-to-history confirmation, and an obvious next action.
- **Dependencies:** ties to J10 (history write).

## J10 — Account history, statistics, handicap, guest migration
- **Current (source — important):** The account architecture is **already substantially built and reusable**. `UserProfile` (one DO per account) stores round snapshots "so history/stats/handicap follow them across devices." `syncDown()` pulls cloud rounds, **merges** them into the device, and **pushes** up any the cloud lacks; tombstones handle deletes; **guest→account migration already happens** (createAccount/signup/login seed/merge the device's local rounds into the account). Home and Profile trigger `syncDown` on mount. The Stats screen computes from the merged local round set (ev_07 empty state).
- **Friction / defect classification:**
  - **EG-1 is a retrieval/projection + trigger refinement, NOT a deep architectural defect.** The authoritative store and bidirectional sync exist; the Stats screen depends on a prior `syncDown` (it doesn't itself trigger one), so a cold open directly to Stats on a new device can show stale/empty until Home syncs. Fix is to have history/stats reflect the synced store reliably (trigger + read), not a rebuild.
  - **EG-7 (guest migration) is partially solved** by `syncDown`'s merge-and-push on account creation/sign-in; the gap is an explicit, user-visible "we found N rounds on this device — add them to your account?" confirmation and duplicate-safe reconciliation, not missing plumbing.
  - **EG-2 (handicap):** no WHS-grade computation or posting over the stored history.
- **Desired:** one authoritative per-account history that everyday, outing, league and Ryder Cup results all write to; stats/handicap derived from it; explicit, duplicate-safe guest migration; account switching and deletion handled.
- **Competitor:** TheGrint (handicap + history), 18Birdies (history/stats across devices).
- **Acceptance:** a signed-in golfer sees identical history/stats on any device immediately; guest rounds migrate on sign-in with a clear confirmation and no duplicates; unknown-vs-zero and format eligibility preserved.
- **Dependencies:** **reconcile with outing Phase B** — Phase B attribution must write outing results into the SAME `UserProfile` round store (see the architecture note in `GSS_QUALITY_GAPS.md`). No parallel system.

## J11 — Visual consistency, mobile ergonomics, accessibility, responsiveness
- **Current (ev_01, ev_06, ev_07):** Coherent GSS design language — pine/cream palette, professional inline icons (no emoji), generous touch targets, clean empty states. a11y audit 7/7 (0 material) on the audited screens.
- **Friction / unknown:** systematic outdoor-legibility (contrast in sunlight), one-handed reachability, and a desktop/tablet responsiveness pass across the everyday screens are not yet formalized.
- **Desired:** every everyday screen legible one-handed in bright light, consistent hierarchy/spacing, responsive from phone to desktop.
- **Acceptance:** a documented visual/ergonomics pass per everyday screen; contrast meets AA in an outdoor-sim; primary actions within thumb reach on a phone.
- **Dependencies:** none blocking; folded into each package (visual quality is mandatory within every package, not a final phase).

---

## Target-experience storyboard (everyday golfer)
A proposed end-to-end flow, anchored to current screenshots, improvements noted:
1. **Open (ev_01)** → nearby/home course + "Resume"/"Start" up top (improvement: surface nearby + resume).
2. **Pick course** → nearby/recent/favorite one-tap; scan fallback; honest "unmapped" labeling (improvement: nearby + honest state).
3. **Set up (ev_04)** → one-tap friends from the account; one clear default format; invite partners at setup (improvement: friends + invite-at-setup).
4. **Play (J5/J6)** → fast GPS + one-thumb scoring; optional stats tucked behind progressive disclosure.
5. **Standings (J7)** → clean default card; advanced formats optional.
6. **Offline-safe (J8)** → scores never lost; reconcile on reconnect (critical).
7. **Finish (J9)** → rewarding summary (vs par, bests, trend), share, clear next action.
8. **History (J10, ev_07)** → same stats/history on any device; guest rounds migrated with a clear prompt; handicap derived from the unified store.
9. **Account (ev_06)** → sign-in framed as "your golf follows you" (already well done).

The objective: feature-rich but exceptionally simple — intelligent defaults, progressive disclosure, automation; advanced features never mandatory; the everyday golfer is a first-class customer.

---

## Tournaments (committed capability — journeys design-only)
Tournaments are a committed first-class GSS capability. Their full user journeys (club admin creates a
tournament; staff manage registration/pairings; golfer registers/checks in/enters their assigned round;
personal/group scoring; spectator/clubhouse viewing; corrections/withdrawals/disputes; multi-round
progression; official results → personal History/Stats/handicap; returning-club duplication) are specified
in **`GSS_TOURNAMENT_DESIGN.md` §5** and are built up here as each tournament phase (T0–T5) is authorized.
Design only at this stage — implementation is separately owner-gated.

## Committed future journeys (owner directives 2026-12-14 — design/roadmap only, not built)
- **Record a completed paper round** (`docs/GSS_ROUND_IMPORT.md`, target B5): photograph/upload a card for a
  round not played on GSS → confidence course match → review/correct the editable scorecard → claim your row
  (multiplayer) → saved into the same History/Stats/handicap. Never fabricates scores; duplicate-safe.
- **Report incorrect course data** (`docs/GSS_COURSE_DATA_QA.md`): a golfer safely flags a wrong par/SI/
  yardage from the round/course view → discrepancy record → authorized course-manager verification/correction
  with audit + rollback. B3-basic: par/SI anomalies surfaced in course selection.
- **Course operations + analytics** (`docs/GSS_COURSE_INTELLIGENCE.md`): ranger live pace/bottleneck view;
  clubhouse/TV monitoring; course-manager historical pace + hole/course performance dashboards.


## Flow & UX directive (permanent, mandatory)
The owner's permanent Flow & UX / QA-QC directive applies to all work in scope here: flow, simplicity,
organization, uniformity, visual quality, screen-space efficiency, performance and ecosystem consistency are
mandatory acceptance criteria — working code is not completion. Full text in `docs/GSS_QUALITY_GAPS.md`
(Flow & UX directive); summary in `CLAUDE.md`. Evaluate every feature against it (pre-implementation journey
design, shared architecture, real running-app self-review, systemic audit of each reported defect).
