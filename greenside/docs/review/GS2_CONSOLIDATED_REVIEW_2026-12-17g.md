# GS2 — Consolidated Review 7 (responds to "Consolidated Review Package 6 / Package 7 Development Directive")

Also answers the owner's premium directive: *"With the QA/QI I also want it to entail all visual and flow aspects …
This needs the feeling of a premium app. Not just something that works. If there are unneeded redundancies let's note
them and put them for review. If a page is slow to render put it for review. Front to back EVERYTHING."*

**DEPLOYED 2026-12-17** on the owner's words "Deploy and I'll send to chat for review": production `921e9b8` = dev
`d9a13b8` (tree identical), Actions run 50160853690 success (full-suite gate, build, deploy). `STORE_JOURNAL` unset.
Rollback target `0866fa9`.

## 1. Exact SHAs (memo §12)
| | SHA | Notes |
|---|---|---|
| **Production** (`stage-a-live-course`) | `921e9b8` | = dev `d9a13b8` (this package; tree identical); deploy run 50160853690 success |
| Rollback target for production | `0866fa9` (then `0c42f26`) | security-aware rollback notes in §11 |
| Package 6 tip (start of this package) | `801dc3d` | baseline suite 5164 passed / 0 failed, 126 suites |
| **Development code tip (this package)** | `cf73318` (code = `887f3e4`; one gate file differs) | `claude/cool-gates-flb7v7`; a docs-only commit follows on top |
| Non-deploy CI on the code tip | run 50143934058 on `887f3e4`: **success** | `.github/workflows/regression.yml` (new) |

### Merge order on dev (first parent)
| Merge | Workstream | Requirements |
|---|---|---|
| `fc230ff` | COURSE-COMP: private vs course-managed competitions; Course Management Events (Outings, Tournaments, Leagues, Ryder Cup) | O5-06..O5-11 |
| `38c9d2f` | STORE2: rollback-safe storage, journal off by default, verifiable drain | §3 P0 |
| `2ae5bce` | TOUR7: tournament live-socket privacy; WHS Appendix C allowances and calculation order; foursomes | §4 P0, §5 |
| `a9846b4` | PREMIUM: front-to-back premium audit harness, register, gate and polish fixes | owner directive |
| `1541aaa` | STATS-CI: fairway miss-direction stats; pinned toolchain; non-deploy CI; RUNNER_LOG exact logs; a11y extended | O5-23..O5-27, §7 |
| `1020be0` | COMMISH: multiple commissioners for Ryder Cup and leagues | O5-02..O5-04 |
| `e265780` | INTEL-NAV: unified course intelligence; golfer navigation cleanup | O5-12..O5-22 |
| `bcced00` | TOUR7b: tournament premium follow-up | premium |
| `9744409` | SPECT: spectator polling replaced by hibernatable sockets; cost benchmark | §6 |
| `ada6778` | OWNER5-HOLE: Cup banner without overlap; tee-to-green playing camera | O5-01, O5-05 |
| `adedfde` | STATS-CI fix: tests aligned with the O5-04 commissioner rule; premium gate in CI | §7 |
| `851f705` | OWNER5B: resume on the next hole; tournament entry sheet; 44 px round targets | premium #10, #11, #38 |
| `e128b2b` | a11y: dark ink on the brass "You"/"Lead" name tags (GitHub CI caught 1.8–3.3:1 on the hole view) | premium |
| `aee419a` | Flow: a complete card reopens on the Leaderboard (results, "Submit to league"); course-admin gates follow INTEL-NAV | premium #10 |
| `887f3e4` | Gates follow O5-04 and TOUR7 privacy (test setup only, no assertion changed) | §7 |
| `cf73318` | OWNER5B gate asserts the complete-card landing | premium #10 |

## 2. Final-tip regression (memo §7) — exact logs
**Full suite on `887f3e4`: 5,997 passed, 0 failed, 140 suites, `RESULT: PASS`** (690 s, run serially).
Exact log: `docs/review/p7_final/full_suite_887f3e4.log` (SHA, branch, every suite's counts, totals). The
"uncommitted" note in its header refers to regenerated screenshots and these documents only; no code differed.
The final commit `cf73318` changes one test file only (the OWNER5B gate, below).

Growth over the package: 5,164 / 126 suites at `801dc3d` → 5,997 / 140 suites.

The memo is right that `runner/full_suite_run.txt` (4634/117) was an older artifact. The runner now writes an exact
log when `RUNNER_LOG=<path>` is set: SHA, branch, every suite's own counts and the totals. The final-tip log is
committed as `docs/review/p7_final/full_suite_887f3e4.log`; the screen-gate results as `docs/review/p7_final/gates_887f3e4.txt`.

### Screen (running-app) gates on the final tip
All 57 screen gates on the final build: **0 failed**, 8,912 checks passed in total, including
`premium_audit --gate` (1,775/0; 355 states; P0 0 · P1 20 · P2 76 grouped findings) and `a2f_a11y` (111/0, zero
serious or critical violations in Signature, Daylight and Battery). Raw: `docs/review/p7_final/gates_887f3e4.txt`.

On the first pass at `e128b2b`, seven older gates failed. None was a product regression except the complete-card
landing (§9). The others had not caught up with this package's intended rules: O5-04, TOUR7 privacy, INTEL-NAV
staff-only admin, and the PA-13 date sort. Each was corrected without loosening any assertion. The OWNER5B gate then
failed 2 checks that asserted the old hole-18 landing; it was updated in `cf73318` and passes 79/0.

<details><summary>Every gate (final run)</summary>

| Gate | Result |
|---|---|
| b1_completion_test | 8 passed, 0 failed |
| b1_journey_test | 10 passed, 0 failed |
| b2_desktop_keyboard_test | 16 passed, 0 failed |
| b2_history_journey_test | 15 passed, 0 failed |
| b2_offline_conflict_test | 6 passed, 0 failed |
| b3_account_sync_test | 9 passed, 0 failed |
| b3_entry_test | 9 passed, 0 failed |
| b3_qr_join_test | 7 passed, 0 failed |
| b3_selection_test | 8 passed, 0 failed |
| b4_hole_experience_test | 9 passed, 0 failed |
| b5_import_test | 11 passed, 0 failed |
| b5_mybag_test | 10 passed, 0 failed |
| b6_players_test | 30 passed, 0 failed |
| b7_history_nav_test | 20 passed, 0 failed |
| b8_import_course_test | 28 passed, 0 failed |
| b9_account_friends_test | 26 passed, 0 failed |
| commish_app_test | 92 passed, 0 failed |
| coursecomp_app_test | 174 passed, 0 failed |
| cup_commish_test | 155 passed, 0 failed |
| cup_hub_test | 101 passed, 0 failed |
| cupops_recovery_test | 125 passed, 0 failed |
| cupstats2_app_test | 59 passed, 0 failed |
| cupstats_app_test | 151 passed, 0 failed |
| gs2_drawer_overlay_test | 72 passed, 0 failed |
| gs2_row_visibility_test | 6 passed, 0 failed |
| hist_entry_app_test | 77 passed, 0 failed |
| hole_parity_test | 2099 passed, 0 failed |
| intelnav_app_test | 77 passed, 0 failed |
| lgcid_claimmap_app_test | 13 passed, 0 failed |
| lgcid_readiness_app_test | 20 passed, 0 failed |
| live_scorecard_app_test | 107 passed, 0 failed |
| mybag_dnd_edit_test | 107 passed, 0 failed |
| owner5_hole_app_test | 1578 passed, 0 failed |
| owner5b_round_app_test | 79 passed, 0 failed |
| p3_course_test | 43 passed, 0 failed |
| p3b_course_geometry_test | 39 passed, 0 failed |
| p4_leagues_test | 179 passed, 0 failed |
| p5_pace_test | 105 passed, 0 failed |
| rshared2_addgolfers_test | 125 passed, 0 failed |
| rshared2_invite_test | 72 passed, 0 failed |
| rshared3_coursepicker_test | 86 passed, 0 failed |
| rshared_hole_experience_test | 4 passed, 0 failed |
| score_ops_integrity_test | 70 passed, 0 failed |
| score_validity_app_test | 42 passed, 0 failed |
| scorecard_visual_test | 84 passed, 0 failed |
| spect_app_test | 67 passed, 0 failed |
| stats_fairway_test | 57 passed, 0 failed |
| sv2_correction_app_test | 46 passed, 0 failed |
| tournament_t5_test | 120 passed, 0 failed |
| tournament_t6_test | 169 passed, 0 failed |
| tournament_test | 186 passed, 0 failed |
| wslg_sync_report_test | 10 passed, 0 failed |
| p0_tour_shots | 39 passed, 0 failed |
| tour7_shots | 152 passed, 0 failed |
| integrity3_gate_shots | 17 passed, 0 failed |
| premium_audit --gate | 1775 passed, 0 failed |
| a2f_a11y | 111 passed, 0 failed |

</details>

### Independent non-deploy CI (memo §7)
- `.github/workflows/regression.yml` runs on every push to `claude/**` and on manual dispatch. It never deploys and
  has no secrets. Steps: `npm ci` (pinned `tsx`, `esbuild`, `playwright`, `qrcode`, `jsqr`, `pngjs`), merge-marker
  check, full suite with `RUNNER_LOG`, Chromium install, SPA build, a11y, premium gate. Logs are uploaded as the
  `ci-logs` artifact. A dispatch-only job runs the runner's self-test (expected-red cases).
- A newer push no longer cancels a run in progress (`cancel-in-progress: false`), so every tip gets a result.
- Results on GitHub's machines:

| Run | Dev SHA | Result |
|---|---|---|
| 50096517862 | `1020be0` | cancelled by the next push (had shown only the fairway test failing; install, build, Chromium all worked) |
| 50106465563 | `ada6778` | **failure**: the fairway test broken by the O5-04 rule (fixed next) |
| 50110425020 | `adedfde` | **success** — first fully green non-deploy CI |
| 50126335028 | `851f705` | **failure**: full suite PASS; axe found the brass "You" tag at 1.8–3.3:1 (fixed in `e128b2b`) |
| 50132421292 | `e128b2b` | **success** |
| 50143934058 | `887f3e4` | **success** (full suite, build, a11y, premium gate) |

## 3. OWNER-5 requirements, one by one (memo §2)
Seven states: Des · Imp · FV · IV · IR · Dep · PA. `IV ◐` = verified end to end on the real worker under miniflare
and in the running app (Playwright), not yet on the owner's device. Deployed in `921e9b8` (Dep ✓); PA is `—` until the owner's on-device acceptance.
The full rows are in `docs/GS2_PROGRESS_REGISTER.md` ("OWNER-5 requirements").

| ID | Requirement | Status | Evidence |
|---|---|---|---|
| O5-01 | Cup scoring banner: no overlap in any format, long names, 2 and 4 players, all appearances, 320 px, landscape, safe areas, larger text | Built, verified | `ux/owner5_hole_app_test` 1578/0; screenshots `docs/review/owner5hole/` |
| O5-02 | Cup creator is the initial (lead) commissioner and can appoint more | Built, verified | `worker/commish_test` 130/0; `ux/commish_app_test` 92/0 |
| O5-03 | Leagues support multiple commissioners; only they edit settings | Built, verified | same suites; league settings refused for non-commissioners |
| O5-04 | Roles kept apart: account-bound, server-checked, immediate revocation, last commissioner protected, audited; organizing does not grant stat editing | Built, verified | same; a commissioner cannot record a golfer's stats during play (only an audited correction after finalize) |
| O5-05 | Every hole opens tee at bottom, green at top, doglegs framed, full height | Built, verified | new `playingCamera.ts`; `worker/owner5_holemap_orient_test` 7/0; owner5_hole gate |
| O5-06 | Golfer-organized vs course-organized events are distinct | Built, verified | owner marker `{kind:'golfer'|'facility'}`; `worker/coursecomp_test` 105/0 |
| O5-07 | A private event never becomes course-managed by choosing a course | Built, verified | same |
| O5-08 | Course Management sections: Outings, Tournaments, Leagues, Ryder Cup (no placeholder, tournaments not under Outings) | Built, verified | `ux/coursecomp_app_test` 174/0 |
| O5-09 | Staff create and manage their own Ryder Cups | Built, verified | same |
| O5-10 | Course-managed events use the same engines (no duplicates) | Built, verified | facility lane in `facilityRoutes.ts` calls the existing engines |
| O5-11 | Server-authorized facility ownership and staff roles; private ownership preserved | Built, verified | `organizerAuthorized`; club events refuse legacy-token claims (409 `club-event`) |
| O5-12 | Course intelligence from every format, whoever organizes | Built, verified | `worker/intelUnify.ts`; intelnav suites; `ux/intelnav_app_test` 77/0 |
| O5-13 | Competition administration separate from intelligence participation | Built, verified | staff see pace and progress only, not private rosters |
| O5-14 | Consistent consent, privacy and provenance; nothing personal beyond purpose | Built, verified | staff responses use a per-club alias, never round codes (security fix) |
| O5-15 | Multi-course, split starts, nine-hole layouts, course changes | Built, partly verified | child rounds past R8 not loaded (limitation) |
| O5-16 | No double counting through overlapping projections; anonymous TV numbers kept | Built, verified | `src/lib/intelDedup.ts`; Overview "Groups out" equals Live summary |
| O5-17 | Outing Dashboard removed from the golfer menu | Built, verified | `#/outing` redirects to `#/org/new-outing` |
| O5-18 | Clubhouse Dashboard removed from the golfer menu | Built, verified | `Clubhouse.tsx` deleted; `#/clubhouse` → `#/org/live` |
| O5-19 | Golfer menu: Everyday golf, Ryder Cup, Tournaments, Leagues, History, Stats, My Bag, Settings | Built, verified | exact-order assertion in the intelnav gate |
| O5-20 | Facility dashboards consolidated in Course Management | Built, verified | Course Management groups: Events, On the course, Club |
| O5-21 | Server-side authorization, not hidden menu items | Built, verified | `src/lib/navRoutes.ts` + worker checks |
| O5-22 | Golfer participation, invites, QR, spectator and display links, deep links kept | Built, verified | redirects for old links; display link unchanged |
| O5-23 | Fairway stats: hit, missed left, right, direction unknown | Built, verified | existing `FairwaySection` refined in place; `worker/statsci_fairway_test` |
| O5-24 | Counts, percentages, most common miss (with enough data), sample sizes | Built, verified | same |
| O5-25 | Date, course and format filters | Built, verified | same |
| O5-26 | Consistent denominators; par 3, unknown, team-ball and invalid records excluded; recorded-unknown distinct from unrecorded | Built, verified | same |
| O5-27 | Verified on completed rounds, corrections, imports, leagues and competition history | Built, verified | same; Cup miss sides also in Cup hub and final (Cup stats stay behind `CUP_HISTORY`, off) |

## 4. P0 — storage rollback safety (memo §3) — `docs/review/storage2/`
- **The reviewer's 5-step scenario** now ends at score 6 / revision 3 (the old build's later write wins), never 5.
  The stale journal record is set aside in a quarantine key (`sjq`), not replayed.
- **Real builds, not simulations:** `worker/store_rollback_test.mjs` (42/0) runs the real pre-STORE production build
  (`0866fa9`, bundled from `worker/fixtures/prestore_0866fa9/`) against the new build: upgrade → downgrade →
  re-upgrade with active rounds, dropped acks, retries, unresolved conflicts, killed checkpoints, delayed alarms.
- **Forward fix, journal off by default.** The new build writes the exact pre-STORE layout unless `STORE_JOURNAL="on"`.
  Production should be released with that variable absent. Enabling it later is a separate owner decision.
- **Recovery is established before STORE is enabled:** admin `store-status`, `store-drain`, `store-round`; the drain
  folds every journaled round back to the legacy layout and reports `safeToRollback: true` only when it is safe.
- **144-golfer benchmark** (2,160-op whole-field burst):

| Build | Burst time | Written per op |
|---|---|---|
| Journal on | 7.2–9.0 s | 5.2 KB |
| Legacy default (how it would ship) | 10.0–10.6 s | 207.6 KB (the pre-STORE pattern) |
| Real pre-STORE production build | 24.5–26.3 s | — |

## 5. P0 — tournament live-socket privacy (memo §4) — `docs/review/tournament7/`
- New `worker/tourLive.ts`: a socket gets no state until it identifies, then an audience projection: staff,
  entrant or visitor. Visitors see initials and scores, never rosters, contact or private notes.
- `worker/tour7_live_privacy_test` 68/0. Spectator sockets (SPECT) reuse the same projections.

## 6. WHS allowances (memo §5)
- New `src/lib/whs.ts`: Appendix C table; the allowance is applied to the **unrounded** Course Handicap and the
  Playing Handicap is rounded once. `matchFromSides` replaces `pairMatchFromCards`. Calculations carry a version
  (`whs-2024.1`), so finalized events are never recalculated. `worker/tour7_whs_test` 44/0.
- Caveat: usga.org could not be reached from this environment; the table was written from the published Appendix C
  and needs the owner's (or ChatGPT's) confirmation before "WHS recommended" labels go live.
- Owner decisions: (a) singles match uses the rounded difference, four-ball and foursomes unrounded — confirm;
  (b) individual stroke play stays at 100% by default (WHS recommends 95%) — choose.

## 7. Spectator polling eliminated (memo §6) — `docs/review/spectator/`
- Hibernatable spectator sockets with deltas; ETag/304 for old clients; revoking a link disconnects it.
- Measured: one event-page poll on the old build cost about 4.1 Durable Object requests, so a 4.5 h round with 40
  event viewers and 10 link viewers cost about 189,000 DO requests. With sockets: about 4,000–5,600.
- Benchmark with 40 and 200 viewers on the 144-golfer field: 0 DO requests during play; at 200 viewers under a
  compressed load the ack tail rises (p95 99 ms, p99 185 ms); real-paced ack within about 15 ms of before.
- No new recurring cost. The clubhouse display stays on HTTP with ETag.

## 8. Premium QA — front to back (owner directive) — `docs/review/premium/PREMIUM_AUDIT.md`
- A new audit drives **71 routes × 10 combinations** (320/390/tablet/1280/landscape; Signature, Daylight, Battery;
  1.3× text) for golfer and staff, signed in and out, empty and populated, offline and error states. It checks
  contrast, overflow, overlap, tap targets, layout shift, console errors and render time, and writes contact sheets.
- `node ux/premium_audit.mjs --gate` fails the build on any P0-class finding; it runs in CI.
- **Fixed in this package:** all 9 P0 findings (unreadable History row, Import titles, device-round names, Join
  overflow, Cup code spinner, tournament tab overflow, leader card contrast, Home art overlap, landscape CM overlap)
  and P1 #10, #12–#22, #25, #26, #30, #31, #38, plus round tap targets at 44 px.
- Two real defects were found only by walking the running app: scores stuck as "pending" after joining a round
  mid-session (fixed in the shared `useRound.ts`), and the "Place the Green" map covering the scoring cards.
- **Still open, owner decision:** P1 #11 (naming), #23, #24 (desktop layout), #27 (Home resume), #28, #29, #32
  (PWA manifest / install / update prompt).

### 8.1 For review — redundancies (noted, not changed)
1. Three "scan a scorecard" entry points with two meanings (Home reads a course; Drawer and History import a round).
2. Round: bottom tab "Scorecard" opens the hole view, "Full Card" is the scorecard (#11). Options: rename the tab to
   "Play"/"Score", or the segment to "Hole | Scorecard". Leaving a round is under the "Home" tab.
3. Stats shows the round count three times.
4. Cup hub after the matches: the same record and points three times.
5. Course Management at 1280: "GS2 Golf" in the top bar and "Back to GS2 Golf" in the side nav.
6. League "Remove from my leagues" under every tab.
7. Cup header Invite icon duplicates Setup › Players & teams; Cup "share" copies only the code while Invite is a full sheet.
8. Cup hub "Lost or new phone?" hint repeats the device buttons above it.
9. Staff running a club Cup still see "Join this Cup — Playing too?".
10. Two version strings (drawer and Account pages).
11. Account shows "device rounds to add" twice (alert and badge).
12. The drawer History badge counts rounds (a badge normally means "needs attention").
13. Dead or placeholder content: unused `FullLogo`; "demo Par 72" hint shown to every signed-in golfer.
14. Club tournament rows and league/Cup rows use two lookalike row components.
15. Outing dashboard "watch" cockpit vs Course Management Outings detail.
16. CM Overview on-course counts repeat the Live Course summary.
17. Tournament round: three ways back to the event page.
18. Stats footer says "Saved on this device" when signed in.
19. Ryder Cup session card plus the Matches list show the same 0-0 session twice on a phone.
20. Copy: "1 tournaments".

### 8.2 For review — slow renders (over ~300 ms)
Local build, mid-range phone CPU profile; good for ranking, not absolute field numbers.

| Screen | Time | Main cause |
|---|---|---|
| Round score editor (open + tap) | ~1.3 s | includes scripted taps; entry chunk parse |
| Full Card | ~1.2 s | same |
| Cup history detail | ~1.06 s | |
| Hole view (all formats), net of scripted waits | 0.4–0.8 s | MapLibre style load and first frame |
| Live Course (staff) | 0.4–0.78 s | first `/board` round trip + Course Management chunk |
| Tournament event page (organizer, golfer) | 0.26–0.36 s after TOUR7b (was mis-measured at 0.59–0.82 s) | event view + tab fetches |
| Cup hub / league view | up to ~0.5 s | socket connect before first state |
| History | layout shift 0.101 (just over "good") | sync banner arrives after first paint |

Cross-cutting: the app ships as one main chunk of about 1.18 MB (≈352–360 KB gzipped). Splitting routes with
`React.lazy` would cut first-load time on every screen. **For review** (TOUR7b already split organizer tools, −74 KB).

## 9. Integration findings (caught when combining)
- COMMISH × COURSE-COMP: the legacy-token claim would have removed staff access to club events → facility lane plus
  a refused claim on club events.
- INTEL-NAV × COURSE-COMP: duplicate counts in Course Management → one Overview definition.
- SPECT × TOUR7: spectator sockets now use TOUR7/T6 privacy projections.
- COMMISH O5-04 broke older tests that recorded a golfer's stats through the commissioner (fairway stats, Cup stats
  screen, score-ops, SV2 corrections). They now use the golfer's own seat credential: the rule was right, the tests
  were wrong. No assertion was loosened.
- TOUR7 privacy: older tests read tournament round state anonymously (score validity, SV2 corrections, hole parity);
  they now read as the organizer.
- INTEL-NAV made "Course data admin" club-staff-only; three course-data tests now use a club-staff account.
- **Final-tip verification caught two real defects**, both fixed:
  - GitHub CI (axe): the brass "You" tag on the hole view was 1.8–3.3:1; now 5.0–9.0:1 (`e128b2b`).
  - Flow: OWNER5B's resume sent a golfer with a complete card to hole 18, hiding "Submit to league"; a complete card
    now opens on the Leaderboard (`aee419a`).

## 10. Remaining requirements and limitations (memo §8–10)
- On-device: larger text (the app sizes type in px; iOS Dynamic Type does not scale it), safe areas and two-finger
  rotate need checking on the owner's iPhone.
- STORE2: emergency rollback without the drain can hide the last ≤30 s of journaled writes (kept in `sjq`).
- SPECT: no edge cache; ack tail at 200 viewers; clubhouse display stays on HTTP.
- COMMISH: legacy events stay on the shared token until the creator signs in and claims; recovery is an operator
  API call (no UI); week-level league audit says "admin" rather than which commissioner.
- TOUR7: foursomes partner disagreement not flagged; team stroke formats keep legacy rounding for old events.
- Cup: no concession marker; Ryder Cup personal stats still behind `CUP_HISTORY` (off).
- Mapping: Legends hole 8 tee boxes still need admin confirmation on the real map; real scorecard photos outstanding;
  stored hole maps keep their old orientation until refreshed.

## 11. Release (done: `921e9b8`) and rollback plan
1. Promote dev (docs tip) to `stage-a-live-course` with a `--no-ff` merge; verify the tree equals dev; the deploy
   workflow runs the full suite first.
2. **Leave `STORE_JOURNAL` unset.** The build then writes the exact pre-STORE layout. After deploy, `GET
   /api/admin/store-status` must read `{"mode":"legacy","registered":0,"safeToRollback":true}`.
3. Smoke: everyday round, Cup, league, tournament (test club), Course Management Events, spectator link, golfer menu.
4. **Rollback:** a forward fix is preferred. Rolling back to `0866fa9` is storage-safe while the journal has never been
   enabled (new keys are ignored by the old build), **but it re-opens security fixes**: tournament live-socket privacy
   (TOUR7), commissioner and facility authorization (COMMISH, COURSE-COMP), the per-club staff alias (INTEL-NAV) and
   spectator revocation (SPECT). Roll back only for an outage the forward fix cannot address quickly.
   - Deployed configuration (reconciled as far as the repo allows): `wrangler.jsonc` declares no `vars`
     (`keep_vars: true`; runtime vars are managed in the Cloudflare dashboard) and no workflow sets `STORE_JOURNAL`
     or `CUP_HISTORY`. Neither was ever set by this project, but dashboard values cannot be read from this
     environment, and `store-status` needs `ADMIN_KEY`. **Owner verification step:** open
     `/api/admin/store-status` with the admin key and confirm `"mode":"legacy","safeToRollback":true`.
5. **Enabling the journal later** is a separate owner decision: set `STORE_JOURNAL="on"`; to turn it off, remove the
   variable, run `store-drain` until `remaining` is 0, confirm `safeToRollback: true`, only then roll back code.

## 12. Decisions needed from the owner
1. ~~Deploy this package~~ — done: owner authorized "Deploy and I'll send to chat for review"; production `921e9b8`.
2. WHS: confirm the singles/four-ball rounding split, and 100% vs 95% default for individual stroke play.
3. Round naming (#11): keep, rename the tab ("Play"/"Score"), or rename the segment ("Hole | Scorecard")?
4. Which redundancies in §8.1 to remove (recommendation: 1, 2, 3, 4, 5, 9, 10, 11, 13, 20 now).
5. Route code-splitting for faster first load (recommended).
6. PWA install and "update available" prompt (#32), desktop layout for golfer screens (#24), Home "Resume" (#27).
7. Fresh round: open on Hole 1 instead of the Leaderboard?
8. Enable Ryder Cup personal stats (`CUP_HISTORY`)?
