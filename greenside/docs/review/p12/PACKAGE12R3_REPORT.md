# Package 12 — Hardening Round 3 and Owner Testing Readiness

Status: built on the development branch only. **Not deployed.** Production remains Package 11 (`20f054f`).
Final revision checked: `cb7434f`.

Named courses in this report are reference cases. No fix is specific to a course; every defect found through a
reference course was fixed in the general engine and tested on other courses.

## 1. What was wrong, and what changed

### 1.1 Authoritative course mapping (memo section 1)

Root cause: several request paths still let the caller's own name, coordinate, hole count or layout steer the build
of a shared map, and a map could be stored when the scorecard lookup returned nothing.

- One server path (`worker/sharedMap.ts`) resolves name, coordinate, hole count, layout, scorecard and revision
  from the catalog. Client values are used only for a one-off answer that is stored nowhere.
- The catalog's save route is the single banking gate. A shared map is stored only when its association with an
  authoritative scorecard is positively "ok" and the build is not ambiguous. Unknown is never treated as passed.
- A read never migrates an earlier name-keyed or coordinate-keyed map. Those are returned as "earlier, unassigned"
  until validated or assigned by an administrator, and automatic adoption does not carry a "verified" flag.
- Validation is bound to the exact scorecard revision and geometry signature. Either changing voids the stamp.
- A round can no longer re-spell, re-card or re-source an authoritative catalog record (found by review).
- The live-build cache key includes the full course name and identity, so two courses on one coordinate, including
  names in non-Latin scripts, cannot be served each other's holes (found by review).
- A map is not "ok" when more than one mapped hole could not be judged against the card (found by review).

### 1.2 Verified-map conflicts (memo section 2)

- Verified geometry and its audit history are preserved.
- A hole the official card contradicts is held: no distances on that hole; other holes keep working.
- Resolution needs an administrator, a reason and evidence, and is bound to the card revision and geometry.
- Par and stroke index are never changed automatically.
- The server strips geometry from held holes unless the app declares it enforces holds, so an older copy of the app
  cannot show them. A kept (cached or offline) copy is checked against the round's own card until the server answers.

### 1.3 Universal OpenStreetMap engine (owner directive; memo section 3)

- Hole numbers and nines are read from many tagging and naming conventions and several languages; the number is
  the one the hole word marks ("Hole 7 Par 3" is hole 7).
- 9, 18, 27 and 36-hole facilities: loops are identified, selected by the catalog layout, and renumbered.
- Split boundaries (multipolygons) are stitched; routing continuity and boundary containment are measured.
- Metres and yards: the unit is recorded per course by an administrator; inference is conservative.
- An administrator can assign a nine to an OpenStreetMap loop where labels alone cannot decide; the assignment is
  audited and honoured only while the loop is still where it was.
- Structural holds on unverified maps: a hole measured 100 m or more outside the boundary, or reversed with no
  green of its own, is withheld.

### 1.4 Mapping workspace (memo section 3)

Full-course and hole views, hole strip and keyboard navigation, two-point and multi-point (dogleg) measuring,
tee-to-green and per-tee-set distances, editable tees, greens, centrelines and marks, scorecard comparison in the
card's own unit, warnings, draft, preview, publish, undo/redo, revision history and restore, conflict resolution,
earlier-map assignment, nine-to-loop assignment, and mapping a course that has no OpenStreetMap data. Desktop and
iPhone widths.

### 1.5 Course Data Admin Mapping Center (owner directive)

Inside the existing Course Data Admin (`#/admin/mapping`); no new top-level navigation.

- **Automatic tasks.** The server files a review task when a golfer's map load, round creation, an admin check or a
  correction shows: no course map, a missing hole, missing tee or green, a hole that does not fit the card, a map
  that does not match the card, an incomplete card, an ambiguous build, an unassigned loop, a verified-map conflict,
  a structural suspicion, a waiting golfer pin, or a catalog course with no location.
- **No duplicates.** One task per course, layout, hole and problem; repeats raise a count and update first-seen,
  last-seen and a per-day demand figure. No golfer identity is stored.
- **Dashboard.** Courses affected, holes affected, outstanding, completed; grouped by course, layout and hole;
  ordered by severity and then golfer demand over the whole queue.
- **Click-through.** A task opens the exact course and hole in the full-screen editor with the problem highlighted,
  showing the OpenStreetMap build golfers are served (even when nothing is stored yet), the official card row and
  the estimated measurement.
- **Workflow.** Assign, start, pause, resolve, dismiss, reopen; reasons required; full history and named audit.
- **Automatic resolution.** After publish, restore, edit, pin accept, card correction, conflict resolution, loop
  assignment or course-mapper upload the course is re-checked; fixed problems close and re-open if they return.
- **Outages.** A provider outage is recorded separately from missing geometry, retried with doubling backoff up to a
  fixed budget, and never issues provider requests of its own beyond a manual "Check again now".
- **Bounded.** Caps on open tasks (5,000), per course (80), new per hour (400) and retained completed work.
- **Golfer side.** Scoring is never interrupted. Where distances are unavailable the hole shows one line
  ("Distances aren't available for hole N yet. Scoring works as normal.") with an optional private-pin link. No
  fabricated distance is shown. A published correction is served to the next golfer with nobody reporting again.

### 1.6 Sandbox and account security (memo section 5)

- A test pass is bound to the account, lasts 10 minutes, and sockets open with a single-use 60-second ticket.
- Removing a staff member ends existing passes and closes open connections; every write re-checks the account.
- The test course cannot be reached by production league, tournament, outing, Cup or history-upload routes, by id,
  name or location (several of these were found by review).
- Test-club events on the test course need an authorised tester on every read and join route.
- Personal pins are stored per account on a shared device.
- If the catalog cannot confirm a course's identity, round creation with a course id is refused rather than guessed.

### 1.7 Course Data Admin accounts (memo section 6) — built, switched off

Individual administrator accounts with owner / data-admin roles, short-lived sessions, server-side authorisation,
named audit entries, immediate revocation and account-wide sign-out. Inert until `ADMIN_ACCOUNTS=on` is set; the
existing key remains as recovery (`ADMIN_KEY_MODE`). See `P12R3_ADMIN_ACCOUNTS.md`.

### 1.8 Golfer pin suggestions (memo section 7)

Administrative approval remains the policy; nothing is accepted automatically. Added: geographic plausibility
checks, binding to course, layout, card revision and hole geometry (stale suggestions need re-review), rate limits
and caps, a visual review screen, and an evidence requirement on verified maps.

## 2. Corpus (memo section 4)

- Timber Ridge is now Timber Ridge Golf Club, East Lansing, Michigan. The Minocqua, Wisconsin course is kept only as
  a same-name different-course case.
- Official scorecards are held for the Legend courses only. Greywalls, Heritage, Wanaki and Timber Ridge
  (East Lansing) remain **unverified**: no permitted official scorecard source was obtained.
- More than ten previously unseen courses from several countries were added. They are **geometry-only** cases:
  their test cards are synthetic and prove parsing, selection and identity rules, not scorecard correctness.

## 3. Checks on the final revision

All run on code revision `cb7434f` (later commits are documentation only).

| Check | Result |
|---|---|
| Full regression suite, CPU-saturated | 10,132 passed, 0 failed, 197 suites |
| Running-app gates (37; the 31 earlier gates plus 6 new) | 37 green, 4,933 checks passed |
| Accessibility audit | 145 passed, 0 failed, 0 material violations |
| Premium (visual) audit | 3,905 passed, 0 failed |
| Capacity, 400 concurrent connections | 10 passed, 0 failed; 1,200 duplicate sends gave 400 first applications; 400 lost-ack resends all at first-write revision |
| Rollback tests | Executed, not skipped: P12R rollback (real Package 11 build on current data) 37/0; STORE2 rollback 42/0; upgrade paths 19/0. A skipped part now fails the test. |
| Typecheck | 117 errors, the same set as before round 3 |

The first full run on round-3 code failed (10,008 passed / 6 failed; 36 of 37 gates). The four causes were fixed at
source, including a real defect where a round link opened on a fresh page could land on Home, and everything was
re-run from the start on the fixed revision.

Every running-app test now blocks the production host itself. During development, proxy-refused connection attempts
toward production were seen from older tests without that guard (five in total); none reached production.

## 4. Independent review

Two review rounds (six reviewers, then three) reported 58 findings. All confirmed defects were fixed with tests that
fail on the earlier build; one (test-club events) is fixed in a narrower form by default (section 6), and a handful
made no defect claim or were test gaps only. Residual limits from those fixes are listed in section 6.

## 5. Not verified

- Satellite imagery in the workspace: tiles are blocked in the test browser, and imagery licence terms are an owner
  decision.
- Any physical device. All running-app checks used a desktop browser at phone and desktop widths.
- Scorecard correctness for every course without an official card (section 2).
- Production data: nothing was read from or written to production beyond earlier read-only checks.

## 6. Known limits

- A facility with several unlabelled nines side by side stays withheld until an administrator assigns the loops.
- Holes with no number at all in OpenStreetMap are not numbered automatically.
- A device that is fully offline cannot learn of a conflict created after its copy was saved, unless the round's
  own card shows it.
- The shortest forward tees on two reference courses still fail their own course's check, so those holes are held
  for golfers on that tee.
- Test-club events on ordinary ground are still readable by code (about 20 pilot tests use that guest flow);
  `SANDBOX_EVENTS_GATE=all` closes it.
- League starts still skip the full Package 11 course gate (an earlier defect found in this round); turning it on
  would refuse leagues on uncatalogued courses. The test course is blocked regardless.
- Outage re-checks advance only when an administrator opens the Mapping Center or a golfer asks for that course.
- A fix made in OpenStreetMap reaches golfers after the build cache expires.
- Administrator geometry more than 5 km from the course is refused unless an audited override reason is given;
  a course with no stored location cannot be judged.
- A recorded card unit that is wrong is trusted.

## 7. Recovery path

Rolling back to Package 11 is safe for the data round 3 writes: the rollback test builds the real Package 11 code
and reads data written by this build, including conflict resolutions, queued pins, loop assignments, Mapping
Center tasks and administrator accounts. On roll-forward, anything Package 11 wrote to a verified map in the window
fails closed (the hole is held again). Rolling back does reopen the Package 11 mapping weaknesses, so the safer
recovery for a mapping-only problem is to leave this build in place and withdraw the affected map in the workspace.

## 8. Outstanding product work (memo section 8) — not started in this round

1. Facility / course / layout / tee revision architecture (partly advanced by revision binding)
2. Course Management association and statistics
3. History course and tee corrections with safe recalculation
4. Automatic league scheduling and league dashboard
5. Ryder Cup and tournament setup usability
6. QR registration, event branding, hole sponsorships
7. Full-screen live course and optional leaderboard
8. Friends and privacy-controlled statistics
9. Course ownership verification, onboarding, subscriptions
10. Extended mixed-format capacity and failure testing

Nassau three-point scoring was not touched.

## 9. Owner decisions

1. Deploy Package 12 to production, and when.
2. Turn on administrator accounts (`ADMIN_ACCOUNTS=on`) and choose the key mode (primary, recovery or off).
3. Earlier verified name-keyed maps now show as unverified until claimed: claim one by one, or approve a one-off
   audited sweep.
4. Gate every test-club event (`SANDBOX_EVENTS_GATE=all`) and update the pilot tests that rely on guest access.
5. Turn the full course gate on for league starts (refuses leagues on uncatalogued courses).
6. Satellite imagery provider and terms.
7. Official scorecards for Greywalls, Heritage, Wanaki and Timber Ridge (East Lansing).
8. Thresholds: pin limits and distances, Mapping Center caps, structural-hold distances, pass and ticket lifetimes.
9. Whether uncatalogued typed courses should raise Mapping Center tasks.
10. The prepared Brandybrook production correction (still not applied).

## 10. Owner acceptance steps (after a deployment you authorise)

1. Start an ordinary round at a mapped course: distances appear; scoring works.
2. Start a round at a course with no map: one quiet line says distances are unavailable; scoring works; no prompt.
3. Open Course Data Admin, then Mapping Center: the course from step 2 is listed with a count of 1.
4. Repeat step 2: the count rises; no second task appears.
5. Tap the task: the editor opens on that course and hole with the problem highlighted and the card beside it.
6. Place tee and green, Preview, Publish with a reason. The task closes itself.
7. Start a new round there on another phone or account: distances appear without reporting anything.
8. Sign in as a tester, play the GS2 Test Golf Club, then check that your normal history, statistics and handicap
   are unchanged and that the round appears under Test activity.
9. Remove a tester in staff settings: their open test round closes at once.

## 11. Screenshots

In `docs/review/p12/`: `mapcenter_*`, `pins_*`, `conflict_*`, `earlier_map_*`, `loop_assign_*`, `card_unit_*`,
workspace and administrator-account shots at 390 and 1280 widths.
