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

---

## B3 consolidated completion addendum (2026-12-14)

Closes ChatGPT's "complete B3" follow-up items on top of ba0e7f2.

| Item | Status | Evidence |
|---|---|---|
| 1 Rating/slope surfacing + correct nine-hole handicap inputs | **Done** | Rating/slope carried through `pickCourse` + surfaced in the course card; a front/back-9 round is labeled "18-hole rating (playing 9)" and carries **null** rating/slope (never a fabricated 9-hole rating). Nine-hole handicap differential normalizes by holes played (`18/hp`) — `worker/b3_handicap_test` 6/6 (front-9, back-9 holes 10–18, +4-over-9 → 8). Real hole numbers / SI / geometry / identity preserved. `ux/b3_selection_test` 8/8 |
| 2 Invitations during round setup (friends/guests/QR/code) | **Done** | "Start & invite" at setup opens the invite sheet (QR + code + link) on the new round; integrates with friends/guests added at setup + the tested QR/code join. `ux/b3_entry_test` 9/9 |
| 3 Migration consent, isolation, pref sync, favorite removal, concurrent changes | **Done** | Guest→account course migration is now **explicit consent** (no silent cross-pollination on a shared device) via a one-tap prompt; concurrent cross-device favorite changes **merge by union**. `ux/b3_account_sync_test` 8/8 (no-auto-migrate, consent prompt, on-consent migrate, isolation, concurrent merge); `worker/b3_prefs_test` 10/10 (favorite removal, validation, isolation) |
| 4 Measured returning-group + incomplete-mapping journeys | **Done** | `ux/b3_journeys_measure` 6/6 — first-time solo 3/4.0s, returning solo 3/3.9s, resume 3/3.8s, guest-via-QR 3/4.6s, **returning group 4 taps/3.9s**, **incomplete-mapping 4 taps/12.7s** (deterministic catalog fixture; map off, scorecard present — reaches first score) |
| QA/QC basic scorecard integrity (B3-applicable) | **Done** | `parReport` surfaces implausible par (e.g. a par-3 as a par-5) + unusual total in course selection, alongside `siReport`; no auto-correct/fabrication. Comprehensive QA/QC documented as committed B4/Package C (`docs/GSS_COURSE_DATA_QA.md`) |

### Item 5 — B2 reliability obligations: specific evidence (not just regression passes)
- **Authoritative cross-device History + Stats** → `worker/b2_account_history_test` (real account DOs; exact cross-device scores, duplicate-safe) + `ux/b2_history_journey_test` 15/15 (exact server scores/revisions, one account record, exact derived stats).
- **Conflict / rejection protection** → `worker/b1_dclosure_test` C3 block (stale op conflicts, value preserved) + `ux/b2_offline_conflict_test` 6/6 (competing edit during offline completion conflicts, not overwritten; surfaced; unsettled round held out of stats).
- **Definitive outbox-loaded confirmation** → `PendingReconciler` declares a worker drained only after it has observed its un-sent ops OR been connected past a dwell (`seenPending` + 2.5s), never on an empty first render; asserted via the empty-outbox check in `ux/b2_history_journey_test`.
- **Identity/env/session-safe reconciliation** → `PendingReconciler` binds workers to `authId + identityKey()` (account + session gen), tears down stale workers on identity change, re-scans on storage/visibility/online, caps concurrency (3); exercised in `ux/b2_offline_conflict_test` + `ux/b2_history_journey_test`.
- **Operation-specific undo acknowledgment** → `useRound.cellAckedRev` captures each cell's authoritative rev from its ack; ScorePad adopts it over the rev+1 prediction — `worker/b1_dclosure_test` C3.
- **Strict expected-revision protection** → undo sends via `sendUndo` with the originating op's **explicit** acked rev as basis; a stale undo conflicts (never overwrites a newer authoritative edit) — `worker/b1_dclosure_test` C3 (incl. the contrast case).

### Updated verification (2026-12-14)
Worker suite **1389 passed / 0 failed (52 suites)**; a11y **0 material** (7/7); `b3_entry` 9/9, `b3_selection`
8/8, `b3_account_sync` 8/8, `b3_qr_join` 7/7, `b3_journeys_measure` 6/6, `b3_prefs` 10/10, `b3_handicap` 6/6;
B2 regression `b2_history_journey` 15/15, `b2_offline_conflict` 6/6, `b2_desktop_keyboard` 16/16.

### New committed capabilities recorded (design/roadmap only — not implemented)
Owner directives 2026-12-14: `docs/GSS_COURSE_DATA_QA.md`, `docs/GSS_COURSE_INTELLIGENCE.md`,
`docs/GSS_ROUND_IMPORT.md`; pointers in charter, journeys, gaps, benchmarks. No implementation phase authorized.

### Retained B3 corrections resolved (2026-12-14)
| # | Correction | Resolution | Evidence |
|---|---|---|---|
| 1A | Favorite merge used logical OR — a stale device could resurrect a favorite removed on a newer device | Favorites are now **versioned** (`favAt` timestamp): on merge the more-recently-changed side wins; a removal with a newer `favAt` is never OR-resurrected. Writes are identity-bound (account-scoped `gs:courses:<acctId>` bucket + debounced durable push); `favAt` is preserved through the `/prefs` round-trip | `ux/b3_account_sync` 9/9 incl. "a stale device does NOT resurrect a removed favorite" |
| 1A | Shared `gs:profile` could leak preferences / recent players across accounts on one device | Profile is now account-scoped (`gs:profile:<acctId>`) in both `Home.tsx` read/write and `account.ts` syncDown | `ux/b3_account_sync` no-leak assertions green |
| 1B | Don't call the par-normalized estimate an official differential | Verified Stats already labels the computed figure **"GSS estimate · unofficial"** and the entered index **"official"** — no mislabeling. Layout rating/slope provenance preserved (null, never fabricated, for 9-hole). **Full rating/slope-based WHS handicap tracked for Package D** (par-normalized estimate is the interim, clearly-labeled figure) | `src/screens/Stats.tsx` labels; `b3_handicap` 6/6 |
| §3 | `parReport` only flagged out-of-range par / unusual total — missed the owner's defect (a par-3 shown as a par-5) | New `courseIntegrityReport` (`src/lib/golf.ts`) adds **par-vs-yardage discrepancy** detection using the selected tee's yardage: a short "par 5" (e.g. 145 yds), a long "par 3", etc. are flagged for the golfer to verify. **Never auto-changes par from distance** — report-only. Geometry/cross-source QA/QC remains B4/Package C | `worker/b3_integrity` 10/10 (145-yd par-5 flagged; valid 540-yd par-5 not flagged; valid 150-yd par-3 not flagged; 480-yd par-3 flagged; out-of-range par; missing-yardage = unknown not conflicting; unusual total; report never mutates par) |
