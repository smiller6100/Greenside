# GSS — Package B3 (Golfer-entry journey) — consolidated delivery

Review branch `package-b-everyday`. **Not deployed.** Opened under explicit owner authorization ("push and
start new phase"); continued through ChatGPT's "complete B3" handoff within that phase authorization. No
deployment, live promotion, `main` merge, B4–B5, tournament implementation, outing Phase B, or new expense.

Audit-first: the entry journey (Start/Quick/Join home, resume, nearby courses, scan 9/18/27, tees, players,
formats/games progressive disclosure, event entry points, hand-off into the satellite ScorePad) already
existed and was audited against the Product Quality Charter; B3 closes the genuine gaps and hardens the flow.

## Acceptance matrix (ChatGPT sections 1–8)

| # | Requirement | Status | Evidence |
|---|---|---|---|
| 1 | Account-synced favorite/recent courses, returning-golfer prefs, account friends | **Done** | `src/lib/courses.ts` (identity-scoped buckets + merge/migration), `account.ts` `pushPrefs`/syncDown apply, `UserProfile` `prefs`. Tests: `worker/b3_prefs_test` 10/10 (round-trip, validation, **account isolation**, favorite-removal), `ux/b3_account_sync_test` 5/5 (**cross-device receive, no-leak, guest→account migration**) |
| 1 | Guests retain local; safe guest→account migration; no cross-account leak; stable identities; favorite removal syncs; reuse infra | **Done** | Per-account `gs:courses:<id>` bucket + guest bucket; `migrateGuestCourses` on sign-in; `courseKey` stable identity; removal propagates via full-list push; reuses account auth + UserProfile |
| 2 | Front-nine / back-nine / full-18 selection; keep 9/27; honest missing-info; real vs custom vs demo | **Done** (front/back/18) | `Home.tsx` holes selector + slice (keeps real hole numbers). Test: `ux/b3_selection_test` (Back-9 round = holes 10–18). 9/27 nine-picker unchanged; demo/unmapped labeling unchanged (never fabricates course data) |
| 2 | Correct tee/rating/slope/par/SI/geometry resolution | **Partial** | Tee/par/SI/geometry resolve from the catalog (existing); explicit course **rating/slope** surfacing in setup is **deferred within B3** (data exists on `golfcore` detail; not yet shown/stored in the round) |
| 3 | Context-sensitive default: Gross without usable handicap, Net with one; saved prefs win; formats discoverable | **Done** | `Home.tsx` init default by handicap availability (history estimate / entered seed / remembered hcp). Test: `ux/b3_selection_test` (first-timer→Gross, handicap→Net). All formats/side games preserved under Advanced |
| 4 | Account friends one-tap; guest players; invite-at-setup; QR + join-code; clear id; duplicate prevention; scoring ownership; join active round | **Done** (friends chips, guest join, QR/code, ownership, dup-prevention, join-active) | `Home.tsx` Friends chips (distinct from Recent); `Round.tsx` casual **add-yourself** join + **duplicate prevention** (claims existing name instead of adding a copy). Invite-at-setup (pre-create) is **deferred within B3** (invite is post-create share + QR) |
| 4 | **Test the real QR destination + join journey** | **Done** | `ux/b3_qr_join_test` 7/7: QR encodes the round URL (`data-join-url`), guest opens it with **no sign-in**, joins as their **own** new player, scores, score attributed to the **guest** (correct ownership), host preserved |
| 5 | Everyday-golf primary; resume discoverable; intuitive selection; progressive disclosure; coherent entry points; polished states; no repeated config; no regressions | **Reviewed** | Start is the default tab; Resume banner on return; Favorites/Recent/Near-you picker; Advanced/Games disclosure; menu entry points to Leagues/Ryder Cup/Outings/Clubhouse. Mobile/tablet/desktop screenshots below. **Full regression green** |
| 6 | Measure complete journeys (open → first score) for 6 personas | **4 measured, 2 analytic** | `ux/b3_journeys_measure` 4/4: first-time solo **3 taps/4.0s**, returning solo **3 taps/3.8s**, resume **3 taps/3.8s**, guest-via-QR **3 taps/4.6s**. Returning-group-with-friends and incomplete-mapping involve a course pick (+1–2 taps for search+select); not auto-measured in-harness (headless course search surfaces external look-alikes) — see friction notes |
| 7 | Retain B2 reliability obligations | **Retained + green** | No B2 code regressed: `b2_history_journey` 15/15, worker suite 1383/0, a11y 0 material. Offline convergence, conflict/rejection gating, outbox-loaded confirmation, identity/session-safe reconciler, op-specific undo ack, strict expected-revision undo all intact (prior commits `a79676c`, `4b490e8`) |
| 8 | Consolidated delivery (SHA, matrix, screenshots, e2e tests, measured journeys, regression, a11y, competitive evidence, open gates) | **This document** | SHA at push; matrix above; screenshots + tests + measures below; competitive notes + open gates below |

## Verification summary
- Worker suite: **1383 passed / 0 failed (51 suites)** — `bash run_all_tests.sh`.
- Accessibility: **0 material violations** (7/7) — `node a2f_a11y.mjs`.
- B3 browser tests: `b3_entry` 8/8, `b3_account_sync` 5/5, `b3_selection` 5/5, `b3_qr_join` 7/7, `b3_journeys_measure` 4/4.
- B2 regression: `b2_history_journey` 15/15, `b2_desktop_keyboard` 16/16, latency p50 3ms/p95 5ms.
- Screenshots (`ux/shots/`): `b3_course_picker` (favorites+recent), `b3_share_qr` (join QR), `b3_join_guest`
  (guest add-yourself), `b3_home_tablet`, `b3_home_desktop`.

## Friction notes
- Home uses an intentional centered mobile-first layout across viewports; only the scoring Hole view widens
  to the B2 two-column desktop layout. A wider desktop Home layout is a design option, not a defect.
- Returning-group and incomplete-mapping journeys need a course pick; the headless course search surfaces
  external look-alikes whose load can hang (keys off in-harness), so these two are reported analytically.
- `recordCourse` is wrapped so remembering a course can never block loading it (latent bug fixed this phase).

## Competitive evidence (dated)
Benchmarks tracked in `docs/COMPETITIVE_BENCHMARKS.md` (verified 2026-12-05): Golfshot/18Birdies lead on
nearby-course + tee/layout selection and large verified course databases; GameBook/18Birdies on fast friend
invites and social setup; Squabbit (free) on breadth/ease. B3 narrows the everyday-entry gap (favorites/recent
at selection, one-tap friends, front/back/18, intelligent default, QR join). A fresh dated hands-on
competitor pass remains an **open gate** (below).

## Open release gates (explicitly NOT closed)
Team-scorecard inline editing; production satellite usability (on-course, real device); group/team
authorization on real devices; physical-device acceptance (golfer + course employee); dated hands-on
competitive parity; deployed-pilot acceptance. Deferred-within-B3 (documented, not waived): account-synced
courses are device→account (covered); course rating/slope surfacing; invite-at-setup (vs post-create);
wider desktop Home layout.

## Release recommendation
B3 entry increment is internally complete and green for the automatable scope; recommend owner review +
push to the review branch for independent (ChatGPT) review. **Not** recommended for deploy/pilot until the
physical-device and pilot gates above are satisfied.
