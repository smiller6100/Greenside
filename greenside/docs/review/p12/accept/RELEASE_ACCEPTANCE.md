# GS2 Package 12 — Release acceptance checkpoint

Development revision: see the register. Production: `41550ee` (dev `92690e7`), deployed on the owner's "Deploy to
live". Nothing in this checkpoint is deployed. Every running-app result is Chromium; none is iPhone verification.

## 1. What was fixed or improved
- Privacy: every account and friends route refuses non-friends with one fixed answer; anonymous username sweeping is
  limited; a patched rollback build (`rollback-19749e4-privacy`, local) keeps the exposure closed on rollback.
- Mapping: hole distances are shown only for maps positively validated against the scorecard or verified by an
  administrator. "Review" no longer shows distances.
- Quick entry: "Add a past round" score boxes are at least 44 x 44 at every width; the audit exception is removed.
- Owner defect 6 (Recently searched asked for a scan): fixed here. It is NOT in the live build.
- Offline: side-game picks and presses are kept until the round confirms them; lost acknowledgements re-send;
  first-visit offline no longer gives a blank page.
- Course Management: one-tap co-owner removed; removed staff land on a clear page; outing auto-fill confirmation
  on screen; registration outings link to the right page; sponsor and banner for club outings.
- CI: four parallel shards with a completeness check; targeted test runner; flaky tests fixed at cause.

## 2. What the golfer or course representative will notice
- A course whose map is not confirmed shows "Hole map awaiting verification. Scoring is unaffected."
- Larger score boxes when adding a past round; picking a recent course loads its scorecard directly.
- Side-game picks made with no signal are still there after reconnecting; "Saving" clears by itself.
- Staff: "Owner" is no longer in the role list; ownership moves only through the two-step transfer.
- An "Update available" prompt after the next deploy (the offline worker changed).

## 3. Underlying problems eliminated across the platform
- One validation rule decides distances on every hole view (everyday, Cup, tournament, league, outing).
- One keep-until-confirmed queue for scores, side-game picks and presses.
- The course picker fix is in the shared picker used by every format.
- Gates take free ports; the gate runner no longer counts a gate with zero checks as passed.

## 4. What was actually tested (one revision, `7ce8480` plus one test-text correction)
| Check | Result |
|---|---|
| Full regression, CPU-saturated | 12,507 passed, 1 failed; the failure was a source-text check in `load9_unit_test` that no longer matched reworded code (behaviour intact, covered by the new course-access gate); corrected, 57 / 0 |
| Running-app gates | 72 green, 30,377 checks |
| Accessibility | 145 / 0 |
| Premium audit | 16,808 / 0, no quick-entry exception |
| Capacity 400 and mixed (local simulations) | 10 / 0 and 39 / 0 |
| Real imagery | 12 / 0 |
| Privacy probe (independent) | 22,736 requests: 0 leaks on current build and on the patched rollback; 54 on bare `19749e4` |
| Mapping corpus | wrong pairings shown with distances: 194 of 11,716 before, 0 after |
| Owner defects 1-6 | each reproduced on `19749e4`, re-driven on current; `ux/owner_defects_app_test.mjs` 292 / 0 |

## 5. What remains unverified
- Anything on a physical iPhone or in WebKit. The cause of the blank admin map on the owner's phone is not known.
- The new CI workflows have never run on GitHub before this push.
- Tournament, league, Cup, spectator, display and websocket payloads were checked for account data by source
  inventory, not by probing.
- Exploratory passes did not reach: joining competitions as a participant, scramble and better ball, league weekly
  play and make-ups, Ryder Cup pairings to finalisation, tournament scoring to finalisation, real large text.

## 6. Outstanding defects and severity
- P1: Edit round, add player, contests and chat are not queued offline (sent straight down the socket).
- P2: a wrong course whose par order matches the map's par tags would be shown (about 1 in 900 nine-hole pairs).
- P2: 13 legitimate one-tee pairings and 2 far-forward nines withheld until an administrator verifies.
- P2: live scoring card cells about 28 px wide on portrait phones; tee-card number boxes likewise.
- P2: the "Recorded" confirmation in the conflict panel can vanish on reload.
- P3: club displays draw an unvalidated map (no distances); hole-number markers overlap where tees adjoin;
  course memory merges same-name same-town entries without ids; map workspace publishes a draft with no green.
- Test quality: 12 files with pass-on-skip branches, 75 conditional assertions, 708 fixed waits in gates.

## 7. Development and testing time (measured)
- Seven work streams, merge and independent verification: 2 h 1 min wall clock, 9 agents.
- Full verification run: about 90 min (suite 27 min, gates 51 min, audits and benches the rest).
- CI before: 33.7 min per run. After: estimated about 8 min; unproven until it runs.

## 8. Readiness
- Owner testing: ready to deploy for owner testing once CI is green and the owner authorises it.
- Commercial use: not ready. Open: physical acceptance, ownership verification, account deletion, billing
  (inactive by instruction), imagery permissions, competition displays, the P1 above.
- Recovery: roll forward first; if rollback is needed use the patched build, never bare `19749e4`. See
  `RECOVERY_SECURITY.md`.
