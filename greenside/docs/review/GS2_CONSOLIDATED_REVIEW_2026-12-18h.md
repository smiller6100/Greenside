# GS2 — Consolidated Review 8 (GS2 Review Package 8)

Responds to "Consolidated Review 7 / Package 8 Development Directive" (independent reviewer, relayed by the owner).
That directive authorizes development only. **It does not authorize a production deploy or a production flag change,
and none was made.**

**Status: NOT DEPLOYED.** Production is still `stage-a-live-course` `921e9b8` (= Package 7 dev `d9a13b8`).
Package 8 is merged on the development branch only. `STORE_JOURNAL` and `CUP_HISTORY` stay off in production.

Seven-state register used throughout: **Des** designed · **Imp** implemented · **FV** functionally verified
(automated, including running-app gates and screenshots) · **IV** integration verified (real worker under miniflare
plus the running app; `◐` = not yet on the owner's device) · **IR** independently reviewed (ChatGPT) · **Dep**
deployed to production · **PA** physically accepted by the owner on his own device. `✓` met, `—` not yet, `◐`
partly met, `✗` failed or reopened, `n/a` not applicable. No automated gate ever sets PA.

---

## 1. Exact SHAs and production reconciliation (memo §1, §13)

| | SHA | Notes |
|---|---|---|
| **Production** (`stage-a-live-course`) | `921e9b8` | = Package 7 dev `d9a13b8` (tree identical); deployed by Actions run 50160853690 (success). Unchanged by this package. |
| Package 7 dev tip (start of this package) | `75da8c4` | Package 7 docs commit on code `cf73318`; baseline suite 5,997 passed / 0 failed, 140 suites |
| **Development tip (this package)** | `9c5c931` (local) | branch `claude/cool-gates-flb7v7`; a docs-only commit (this file) follows on top |
| **Exact remote SHA** | `627093b` (pushed with owner OK, "Push and chat will review"; code tip `780515f` + its suite log). GitHub "Regression (no deploy)" run 50204895485 on 627093b: **success**. This document and the gate log are a docs-only commit on top |
| Production rollback target | `921e9b8` (then `0866fa9`) | see §15; both reopen security fixes |

**Production configuration.** `wrangler.jsonc` declares no `vars` (`keep_vars: true`); runtime variables live in the
Cloudflare dashboard and cannot be read from this environment. No workflow sets `STORE_JOURNAL` or `CUP_HISTORY`, and
this project never set either. `GET /api/admin/store-status` needs the admin key, which the owner will supply later.
**Outstanding owner verification step:** open `/api/admin/store-status` with the admin key on production and confirm
`{"mode":"legacy", ..., "safeToRollback":true}`; confirm in the dashboard that `STORE_JOURNAL` and `CUP_HISTORY` are
absent.

### Merge order on dev after `75da8c4` (first parent)
| SHA | Workstream | Memo items |
|---|---|---|
| `ab625fb` | INTEL8: evidence-based group matching (uncertain marking), split-start / multi-course attribution, all tournament child rounds, protected per-club staff aliases | §5 |
| `fc3ff67` | CLEAN8: golfer-side redundancies (Stats, Cup hub / share / devices, league membership, version, Account, drawer) | §8, §11 |
| `dcb5db7` | DESK8: desktop rail and wider golfer screens, Course Management single exit and shared event rows, outing defaults, one spectator status model | §7 #23 #24 #28 #29, §4, §8 |
| `3c35736` | PRIV8: explicit allowlists for every public / visitor payload (snapshots, deltas, legacy polls); fixes organizer account ids reaching visitors | §6 |
| `a3406da` | ROUND8: Play tab (Hole \| Scorecard), Leave path, Home Resume round, scan vs import naming, tournament event link | §7 #11 #27, §8 |
| `4ffcb05` | WHS8: 95% default for organized net stroke play, single rounding for team allowances (versioned), foursomes conflict handling, Appendix C fixtures, setup labels | §3 |
| `b4739cb` | FACSEC8 (P0): per-person staff grants with live role checks, immediate revocation, durable clean-up, retired shared secrets, actor audit | §2 |
| `63db22b` | P8 integration fixes: public board status pill wraps at 320; coursecomp / clean8 gates follow CLEAN8 board copy and DESK8 desktop rail | integration |
| `d71de4c` | Merge of `59129f2` WHS8 x PRIV8: allowlist WHS8 live fields for the entrant's own pair only | integration |
| `1d98148` | PERF8: route-level code splitting, parked hole view, PWA manifest / icons / safe update prompt, before/after benchmarks | §9, §7 #32 |
| `9c5c931` | P8 integration: LGCID readiness test uses the league's own date (America/Toronto), not UTC | integration (test only) |

All work: no new Durable Object classes, no Wrangler migrations, no renamed storage keys, no paid services, no new
recurring cost. Tournaments stay test-environment gated (GSS Test Golf Club).

---

## 2. Final-tip regression (memo §13) — exact logs

**Full suite on the final tip:** **6,528 passed, 0 failed, 150 suites green** on `780515f` (the code tip)
(exact log: `docs/review/p8_final/full_suite_780515f.log`, written with `RUNNER_LOG`: SHA, branch, every suite's counts,
totals).

**Running-app gates on the final tip:** **64 running-app gates on `780515f`: 10,076 checks, 0 failed after one rerun** — `premium_audit --gate` 1,775 passed / 0 failed (355 states; grouped findings P0 0 · P1 19 · P2 88); `a2f_a11y` 111 passed / 0 failed, 0 material violations; `desk8_app_test` had 1 failure in the batch run (under load; the batch output did not record which check) and passed 234/0 on two standalone reruns of the same build, so it is listed as a timing flake
(raw: `docs/review/p8_final/gates_780515f.txt`; includes `premium_audit --gate` and `a2f_a11y`).

Growth: 5,997 passed / 140 suites at `75da8c4`. The merged WHS8 x PRIV8 tree measured 6,385 passed / 0 failed / 148
suites before PERF8 and the LGCID test fix.

New suites registered in `run_all_tests.sh` this package:

| Suite | Checks | Workstream |
|---|---|---|
| `worker/facsec8_test.mjs` (real worker, failure injection) | 76 | FACSEC8 |
| `worker/whs8_fixtures_test.mjs` (hand-derived Appendix C fixtures F1–F13) | 57 | WHS8 |
| `worker/whs8_formats_test.mjs` (real worker) | 36 (32 + B12a–d after PRIV8 integration) | WHS8 |
| `worker/intel8_test.mjs` | 55 | INTEL8 |
| `worker/intel8_routes_test.mjs` (full worker) | 23 | INTEL8 |
| `worker/priv8_test.mjs` (raw HTTP bodies and socket frames) | 93 | PRIV8 |
| `worker/clean8_test.mjs` | 18 | CLEAN8 |
| `worker/desk8_status_test.mjs` | 62 | DESK8 |
| `worker/round8_resume_test.mjs` | 31 | ROUND8 |
| `worker/perf8_unit_test.mjs` | 62 | PERF8 |

New running-app gates (Playwright on the real worker and built SPA): `ux/clean8_app_test` 378/0, `ux/desk8_app_test`
234/0, `ux/round8_round_home_test` 167/0, `ux/intel8_app_test` 51/0, `ux/whs8_shots` 261/0, `ux/perf8_pwa_test` 33/0,
`ux/perf8_shots` 24/0; `ux/coursecomp_app_test` grew to 194 checks with the FACSEC8 revocation journey. Counts are
from each workstream's own final build; the final-tip numbers above supersede them.

Not in the suite and failing identically on the unchanged base `75da8c4` (pre-existing, reported by PERF8):
`ux/b2_group_shots.mjs` (expects the pre-OWNER-3 inline score pad) and `ux/b3_journeys_measure.mjs` (waits for the
pre-GS2 `.pname` input). Both are screenshot/measure scripts.

---

## 3. Independent findings and fixes (found while integrating)

These were not in any workstream's notes; they were caught when the branches were combined.

1. **320 px horizontal overflow on the public tournament board.** DESK8's longer status labels ("Registration open",
   "Round n complete") made the status pill (`span.t5-pub-st`) push the page sideways at 320. Caught by the premium
   gate in GitHub CI (run 50179500162 on 3c35736). Fixed with a CSS wrap rule (`63db22b`, `src/styles.css`).
2. **WHS8 fields silently stripped by PRIV8.** PRIV8 rebuilds every non-staff event view from an allowlist, so
   WHS8's new entrant fields (`calcV`, foursomes `conflicts`, committee resolutions) were dropped; `whs8_formats` B4/C2
   failed on dev. Fixed in `59129f2` (merged `d71de4c`): the fields were added to `EVENT_PUBLIC` under
   `match.me.live` only. The Worker fills conflicts with the viewer's own pair's data only, sends resolutions as value
   plus the card values they bind to, and never sends who resolved it, when, or the reason. New checks B12a–d.
   **Trade-off:** in the golfer's live match header, the opponents' committee-resolved hole shows as unscored until the
   next event view. The bracket and official result are computed on the server and are exact.
3. **Two gates had not caught up with intended changes:** `coursecomp_app_test` and `clean8_app_test` were updated for
   CLEAN8's board copy and DESK8's desktop rail (`63db22b`). No assertion was loosened.
4. **Desktop rail disappearing during lazy loads.** `src/App.tsx`: PERF8's `RouteBoundary` (Suspense fallback) was
   placed inside DESK8's `DesktopShell`, so the rail stays on screen while a lazy chunk loads (merge `1d98148`).
5. **Evening-only clock failure in `worker/lgcid_readiness_test.mjs`.** The test computed "today" in UTC while the
   league runs on America/Toronto, so it failed between 8 pm and midnight Eastern (PERF8 saw 12 failures and reproduced
   them on the base). Fixed to use the league's zone (`9c5c931`). Test-only; the app's behaviour was already correct.

**Entry bundle after all merges:** 130 kB gzip. PERF8 alone measured 123 kB; DESK8, CLEAN8 and ROUND8 add about 7 kB to
the entry. Base was 351 kB.

Other findings each workstream reproduced and fixed (detail in §4–§9):
- FACSEC8: the reviewer's revocation failure reproduced; plus a lost-update race when the cross-DO role check ran
  after reading Cup state (fixed by checking before the read).
- WHS8: the scramble double-rounding (CH 5 and 11.4 at 35/15 gave 4; now 3) and plus-handicap rounding (Math.round gave
  +4 for -4.5; now +5).
- INTEL8: the reviewer's dedup case reproduced, plus two further legitimate groups the old rule folded; a defect in its
  own first start-hole rule caught by `p5_intel_test`.
- PRIV8: suspending organizer's account id reached every anonymous reader of `GET /api/tournament/:code`; the base
  build fails 25 of the 93 PRIV8 checks.
- PERF8: the "1.3 s score editor / 1.2 s Full Card / 1.06 s Cup History" were scripted test time; the real defect was
  the hole map being torn down and rebuilt on every Hole/Scorecard switch.

---

## 4. P0 — facility competition authorization (memo §2) — FACSEC8, `docs/review/facsec8/`

**Defect (live in `921e9b8`).** Staff ran club Leagues and Ryder Cups with each event's shared organizer credential.
On revoke or demotion, `rotateFacilityKeys` rotated events inside one `try`; an exception on the first child stopped
every later event, and the revoke still answered `{ok:true}`.

**New authority model (`worker/facsec8.ts`):**
- **Individual grants.** Opening or creating a club event from Course Management re-verifies the account's live role
  and issues a per-staff, per-event grant (`fsg_` + 32 random chars; only its SHA-256 is stored, bound to account,
  role, revocation generation, 24 h expiry). The shared credential is never returned again; `rotateFacilityKeys` is
  removed.
- **Server-authoritative on every use.** Every League request and every Cup socket message re-reads the role at the
  Organization DO.
- **Fail closed.** Org DO error or >4 s: `503 auth-unavailable`, nothing written.
- **Atomic revocation.** A revoke or demotion bumps the member's generation in the same storage put as the membership
  change; every grant they hold is dead from that commit, independent of per-event delivery.
- **Durable, honest clean-up.** Dropping dead grants and closing sockets (`denied`, close code 4403) is stored as an
  intent and retried by the Org DO alarm with backoff; each event independent; idempotent. The response reports
  `cleanup: "complete" | "pending"` with the outstanding events; Course Management > Staff shows a persistent "closing
  their open sessions in N events… retries automatically" line.
- **Queued ops** replayed later are re-verified and refused.
- **Actor audit:** `staff:s:<12 hex>` one-way per-account reference; no raw account id in audit or public state.
- **Package 7 shared credentials retired** on first touch of each club event; a client presenting one gets
  `staff-reauth` with "Reopen it from Course Management", never a silent success.
- Preserved: private-event commissioner paths, lead commissioner protection, O5-04 (staff cannot edit a golfer's
  stats during play), public board / TV reads, test-env gating.

**Failure-injection evidence (`worker/facsec8_test.mjs`, 76/0, real worker with TEST_MODE fault seams):**

| Requirement | Evidence |
|---|---|
| Individually authenticated staff | distinct `fsg_` grants per account; only hashes stored |
| Stale credentials | P7 shared League secret and Cup token recreated exactly as stored get `staff-reauth` on state, admin and socket |
| Fail closed | Org DO unavailable: 503 on league admin (nothing written), console, Cup socket `denied`; recovers without lock-out |
| Unavailable child | child down: revoked grant still refused there; status `pending` names it; alarm completes it later |
| Partial propagation | other events complete in the same pass although one child throws (the reviewer's repro) |
| Lost acknowledgement | child applies clean-up, ack lost: reported pending, idempotent redelivery, socket closed once |
| Restart and retry | clean-up held, runtime disposed and recreated on the same storage: grant still refused; intent completes from the durable alarm |
| Concurrent authorization changes | 6 admin ops racing a demotion: each completes or is refused cleanly; demote/re-promote keeps the old grant dead by generation; a late clean-up never kills a new grant |
| Sockets and queued ops | acting socket and idle hello-only socket both closed (4403); queued op replayed on reconnect refused |
| Cross-facility | another club's staff get nothing by console, account path or grant |
| Actor audit | per-account references; no account id in public state |
| Private events, O5-04 | golfer commissioners unaffected; lead preserved; staff cannot change a golfer's putts during play |

Corrected assertions (they validated the defect): `coursecomp_test` C/D/E and one `commish_test` socket reuse.
Running app: the revocation journey in `coursecomp_app_test` §8 (manager's Cup and League screens show the reauth state;
contrast and overflow checked at 390 and 1280).

Limitations: a check-then-act window of milliseconds for one in-flight op; revoked staff can still watch as an ordinary
code holder; grants expire after 24 h with no silent renewal; one Org DO round trip per staff action; staff roster still
shows truncated account ids and the Remove button overflows at 390 (pre-existing).

---

## 5. Tournament scoring and WHS (memo §3) — WHS8, `docs/review/whs8/`

- **Allowance table** unchanged and matches the memo (95 / 100 / 85 / 90 / 50 / 35-15 / 25-20-15-10). Two-person
  aggregate is labelled a GS2 custom format.
- **Defaults:** new organized individual net stroke-play tournaments start at 95%; everyday rounds and casual outings
  stay at 100%; configurable until play starts; after the start the server refuses changes (`rules-frozen`). Existing
  events keep their stored allowance.
- **Singles** keeps the rounded-PH difference; four-ball and foursomes the unrounded sequence.
- **Reviewer finding fixed:** team values are rounded once (`roundWHS`, .5 away from zero) under calc revision 2: CH 5
  and 11.4 at 35/15 → 3.46 → **3** (was 4). Plus -4.5 → +5.
- **Versioning and historical protection:** new events store `calc: "whs-2024.1", calcRev: 2` so that a rollback to
  Package 7 keeps PH and match arithmetic correct; events locked earlier keep their original arithmetic exactly.
- **Foursomes:** canonical team ball per hole (`src/lib/teamBall.ts`); disagreeing partner cards are a conflict, not
  the lower score; committee Resolve sheet (audited, bound to the card values); the pair sees "Your cards differ on
  hole N"; opponents and spectators get no conflict data; closing a round or finalizing is refused with
  `teamball-conflicts` while any undecided match has one.
- **Fixtures:** `worker/whs8_fixtures_test.mjs` 57/0, every expected value derived by hand from Rules 6.1b/6.1c/6.2a
  and Appendix C, calling only public entry points: plus handicaps, nine-hole allocation, mixed tees, shortened stroke
  play, discriminating match cards.
- **Labels:** "WHS recommended", "Custom allowance · WHS N%", "GS2 custom format · not in WHS Appendix C"; locked
  events read "95% handicap, locked". Screens at 390/320/1280 in all three appearances.
- **Source caveat:** usga.org was refused by this environment's network proxy; values rest on the reviewer's list.

Limitations: shortened match play allocates strokes by stroke-index order over the holes played (policy decision,
§14); scrambles keep "lowest counts"; Ryder Cup (`src/lib/cup.ts`) still uses `Math.round`; old SPAs compute the live
header with the lower-score rule on a conflicting hole until their service worker updates (display only).

---

## 6. Unified course intelligence (memo §5) — INTEL8, `docs/review/intel8/`

- **Reviewer finding reproduced** (`intel8_test` keeps the old rule as `OLD_RULE`): it folded the reviewer's case plus
  a league pairing 25 min behind and one golfer's morning Cup singles and afternoon round.
- **New association model** (`src/lib/intelDedup.ts`): proven only with the same physical course (facility and course
  identity / nines), no conflicting stable association (two projections of one event never merge), shared members at
  least half of BOTH groups, and consistent hole-by-hole timing (≥2 aligned holes, ≥3 when only one golfer is shared).
  Contradictions prove two groups. Anything in between is marked **uncertain**: both groups stay on the board and are
  counted; staff see "possible duplicate … could not be confirmed".
- **Kept side is time-stable**, so TV numbers survive uncertain→proven. TV payload carries no codes, aliases or ids.
- **Multi-course and split starts:** per-course keys when a facility has several catalog courses; start tee inferred
  from progression when there is no tee sheet, with provenance `tee-sheet` / `progression` / `default`.
- **Child rounds:** every child the tournament names is read in parallel (cap 12; was R8).
- **Protected aliases:** `S` + 10 hex of HMAC-SHA-256 with a 32-byte per-club key held in the existing Organization DO,
  never exposed by any route; fail closed (random key) if it cannot be read. **Staff-visible alias strings change once
  when this ships**; legacy aliases are accepted inbound only.
- **Provenance** (measured / score-entry / estimate) never blended on a fold.
- **Mutation testing:** 11 mutations (old participation rule, no timing, 30 min slack, no same-event rule, no course
  check, uncertain unmarked, no start inference, stamp-count ordering, public-hash aliases, no multi-course split,
  R8 cap): every one fails the suites.

Limitations: identity coverage is thin (two projections shared by different golfers are counted twice); uncertain
pairs suppress congestion signals between them; thresholds need owner review; shared golfer-organized tournaments
still contribute only their parent round.

---

## 7. Privacy and public competition access (memo §6) — PRIV8, `docs/review/priv8/`

- Every payload a visitor or public spectator can receive is rebuilt from an explicit allowlist in
  `worker/publicSchemas.ts`: `ROUND_PUBLIC`, `EVENT_PUBLIC`, `WATCH_PUBLIC`, `TV_TOUR_PUBLIC`, `SERIES_PUBLIC`. Unknown
  keys are dropped at every depth; wrong types are dropped; deltas are narrowed against the same schema as snapshots.
- **Leak fixed:** organizer account ids (`suspended.by`, `official.by`, `officialLog[].by`, `playoffs[].by`,
  `cancelled.by`) reached every anonymous reader of `GET /api/tournament/:code`; private organizer `owner.accountId`
  in round state; `rounds[].gate` and `locks` internals.
- **Tests (`priv8_test` 93/0; base build fails 25):** six audiences; snapshot/delta parity fuzz 300/300 on both delta
  formats; reconnect equals delta-maintained copy; legacy polling clients; injected new record fields never reach any
  public surface; privacy change mid-event re-projects connected sockets; revoked links closed; account switching on
  one device; cross-facility attempts refused.
- **Spectator benchmark** (144 golfers / 36 groups, 200 event viewers + 10 link viewers): DO requests, projection CPU and
  bytes unchanged; latency within run-to-run noise. No regression.
- **Measured:** an open clubhouse display (`ClubTv`) costs 17 DO requests per 30 s, about 49,000 per day if left on
  around the clock (about half the free plan's daily allowance). Not changed; owner decision §14.

Not done: the Ryder Cup state is not yet an allowlist projection (anyone with the Cup code receives the state;
credentials are in separate storage and asserted absent). Everyday rounds are unchanged by design.

---

## 8. Premium QA — P1 decisions and updated audit (memo §7)

| # | Item | Outcome | Workstream / evidence |
|---|---|---|---|
| 11 | "Play" naming | Primary round tab reads **Play** in every Round.tsx format; segment **Hole \| Scorecard**; Leave tab replaces "Home"; scorecard cell still opens the editor; dock unchanged | ROUND8; `round8_round_home_test` 167/0, hole_parity, owner5_hole |
| 23 | Spectator statuses | One status model (`src/lib/spectStatus.ts`): Scheduled / Registration open / Live / Round n complete / Suspended / Play complete / Final (corrected) / Cancelled; Cup Upcoming / Live / Play complete / Final; footer always matches the pill; one en dash for empty cells | DESK8; `desk8_status_test` 62/0, `desk8_app_test` |
| 24 | Desktop | ≥1024 px persistent rail (same nav items, no second nav system, no hamburger); History list + detail split; wider Stats / Home / hubs; CM one exit; mobile DOM unchanged below 1024 | DESK8; `desk8_app_test` 234/0 |
| 27 | Home resume | Prominent **Resume round** from local and synced history; chooser when several; opens the existing code (never POSTs a new round) on the next unscored or assigned start hole; complete unfiled league card offers **Submit to league** and opens the results | ROUND8; `round8_resume_test` 31/0 + gate |
| 28 | Outings | Organizer defaults to the club the golfer runs; private outing for golfers without a club; disabled Create outing readable with a one-line reason | DESK8 |
| 29 | Contrast | Sweep in all three appearances at 390 and 1280: 0 small-text failures below 4.5:1 | DESK8 |
| 32 | PWA | Branded manifest, any / maskable / Apple icons, Apple meta tags; new versions wait; calm "Update available" prompt only when safe (not during a round / Cup / tournament screen, offline, queued ops, in-flight writes); never reloads by itself; queued score survives an update (failure injection) | PERF8; `perf8_pwa_test` 33/0, `perf8_unit_test` 62/0 |

`docs/review/premium/PREMIUM_AUDIT.md` was updated by the workstreams for #11, #23, #24, #27, #28 and #29. Row #32
(PWA) was updated at integration to "fixed (PERF8)", with physical iPhone acceptance outstanding. Final premium-gate counts (P0 / P1 / P2 grouped findings) at the final tip: P0 0 · P1 19 · P2 88 (gate 1,775/0).

**Unresolved premium findings (collected from workstream "For review"):** see §14.2.

---

## 9. The 20 redundancies (memo §8)

| Memo item | Status | Where |
|---|---|---|
| "Scan Course Scorecard" vs "Import Completed Round" | Done: Home "Scan course scorecard" reads a course; History holds the only import ("Add a past round", "Scan your finished card") | ROUND8 |
| Duplicated scorecard-import entry points | Done: one import entry (History); drawer item already gone | ROUND8 |
| Round counts once | Done: Stats sample line only | CLEAN8 |
| Ryder Cup records / points repeated | Done: one board summary + one details card | CLEAN8 |
| One exit from Course Management | Done: desktop sidebar exit, mobile top-bar exit; Settings "Back" removed | DESK8 |
| "Remove from My Leagues" | Done: Roster tab "Your membership" with inline confirmation | CLEAN8 |
| Ryder Cup sharing and invitations | Done: one header Share; commissioner "Invite & share", golfers "Share this Cup" | CLEAN8 |
| Lost-device help | Done: one "Seats & devices" row; device buttons now 44 px | CLEAN8 |
| Non-playing staff asked to join | Done: no join card for staff on a club Cup; explicit "I'm playing too" in setup | DESK8 |
| Version info | Done: Settings / About only | CLEAN8 |
| Device-round import notices | Done: alert kept, badge removed | CLEAN8 |
| Non-actionable History badge | Done: removed | CLEAN8 |
| Demo / placeholder content | Done: "demo Par 72" hint and dead `FullLogo` removed | ROUND8 |
| Event list components | Done: one `EventRow` for outings, tournaments, leagues, Cups | DESK8 |
| Duplicated outing dashboards | Done: create lands on CM Outings detail | DESK8 |
| CM overview summaries | Done: stats are links to their detail views | DESK8 |
| One return path to a tournament event | Done: one "Event leaderboard" link on the round Leaderboard | ROUND8 |
| Local vs synchronized data | Done: four accurate Stats footer messages | CLEAN8 |
| Duplicate Ryder Cup session information | Done: one-session Cup has no strip; format not repeated | CLEAN8 |
| "1 tournaments" | Done in Course Management (DESK8) and on the tournament event hero (integration fix: the round-count chip pluralizes, never "1 rounds") | DESK8; P8-INTEG |

Course Management desktop: redundant top-bar / side-nav exit removed without adding navigation. Remaining clutter
noted by the workstreams is in §14.2.

---

## 10. Performance (memo §9) — PERF8, `docs/review/perf8/BENCH_COMPARE.md`

Harness `ux/perf8_bench.mjs`: real worker, gzip static server with immutable caching, 5 runs per cell, median and p95;
profiles `none`, `cpu4` (4x CPU) and `mobile` (4x CPU + slow 4G); cold and warm. **Interaction latency is measured in
the page from the tap's `pointerdown` to the first frame showing the result; scripted waits are excluded.**

**Finding:** the reported 1.3 s / 1.2 s / 1.06 s were scripted test time. Real tap-to-feedback on the base was 13–85 ms.
The real everyday-scoring defect was the hole map rebuilt on every switch (pan lost 5/5).

Cold load to meaningful content, median ms (before = base `75da8c4`, after = PERF8 build):

| Route | slow phone before | after | 4x CPU before | after |
|---|---|---|---|---|
| Home | 2499 | 1368 (−45%) | 193 | 187 (−3%) |
| Round open | 2895 | 2374 (−18%) | 288 | 306 (+6%) |
| Round, hole ready | 2933 | 2408 (−18%) | 306 | 332 (+8%) |
| History | 2528 | 1626 (−36%) | 231 | 261 (+13%) |
| Stats | 2553 | 1637 (−36%) | 254 | 284 (+12%) |
| Cup | 2747 | 2341 (−15%) | 260 | 278 (+7%) |
| Leagues | 2489 | 1894 (−24%) | 186 | 217 (+17%) |
| Course Management | 2497 | 2156 (−14%) | 196 | 248 (+27%) |
| Live Course (TourWatch) | 2495 | 1622 (−35%) | 194 | 193 (−1%) |
| Clubhouse display | 2503 | 1711 (−32%) | 227 | 214 (−6%) |

Real interaction, median (p95), 4x CPU:

| Interaction | before | after |
|---|---|---|
| Scorecard → Hole (map) | 198 (207) | 25 (27); map rebuilt 0/5, pan kept 5/5 |
| Cell → score editor | 78 (93) | 46 (54) |
| Editor score tap | 58 (74) | 32 (36) |
| Done → cell updated | 46 (48) | 22 (23) |
| Hole → Scorecard | 83 (86) | 66 (67) |
| Leaderboard → Play | 53 (54) | 44 (45) |
| History → Cup detail | 85 (90) | 80 (86) |
| Home → round | 150 (157) | 145 (164) |

Other: entry JS 351 → 123 kB gzip (PERF8 alone; **130 kB after all merges**); maplibre (212 kB) loaded only with the hole
map; admin code (Course Management, organizer tools, commissioner panels) in its own chunks; round-open API calls 5 → 4
(no sponsors request on everyday rounds); History cold CLS 0.101 → 0.009; round-open CLS unchanged about 0.08; the
only prefetch is the Round chunk at browser idle from Home (skipped on Save-Data and offline). No recurring cost.

**Regressions accepted, for review:** on a fast network with 4x CPU, several cold loads are 6–27% slower (extra chunk
request and evaluation); slow-network loads, warm loads and in-round interactions did not regress. A split screen never
opened online in the current version cannot open offline (calm offline card; Home, History and the round are covered).
Bench runs were on a shared machine; cells are noisy, the main effects are consistent across runs.

---

## 11. Fairway stats, Cup History and storage (memo §10, §11)

- **§11 retained:** hit / missed left / right / unknown, opportunities and samples, par-3 exclusion, filters, most
  common miss with enough data; unrecorded never becomes a miss; team ball never individual; Cup records never
  contribute to the handicap; concessions, pickups, shortened matches, corrections and deleted matches — asserted by
  `worker/clean8_test.mjs` (18/0) and the unchanged STATS-CI / CUPSTATS / CUPSTATS2 suites. `CUP_HISTORY` stays off.
- **Open owner decision:** Cup "Top points" splits a pairs match point between partners; the action card and You tab
  credit the full point (§14).
- **§10 storage:** `STORE_JOURNAL` stays off; no change to storage this package. The 144-golfer / 36-group benchmark
  and 200-viewer spectator test were kept and rerun by PRIV8 (§7). Deployed-configuration verification is the owner
  step in §1.

---

## 12. Screenshots (all appearances)

Each workstream committed before/after or current screenshots from its running-app gate, in Signature, Daylight and
Battery Saver where the surface has them, at 320 / 390 / 1280 (plus 768, 1440, landscape and 1.3x text where noted).

| Folder | Count | Surfaces |
|---|---|---|
| `docs/review/clean8/` (`before/`, `after/`) | 118 | Stats (guest / synced / offline), Cup final and share, one-session Cup, seats, league membership confirm, Account, drawer |
| `docs/review/desk8/` | 59 | golfer screens at 320/390/768/1280/1440, History split, CM overview / staff / outings / tournaments / Cups, outing builder, watch board, Cup board, `zoom130_*` |
| `docs/review/round8/` | 39 | Home resume single / multi / league / synced; round Play, Hole, Scorecard; Leave sheet; tournament event link (390, 320, landscape, 1280, 1.3x) |
| `docs/review/whs8/` | 52 | setup stroke / custom format, locked event, committee conflict bracket, resolve sheet, pair conflict |
| `docs/review/perf8/` (`shots/`) | 27 | route fallback, chunk-error card, Hole / Scorecard / Hole sequence, update prompt |
| `docs/review/intel8/` | 13 | Live Course uncertain / proven summaries, 320 large text |
| `docs/review/priv8/` | 13 | visitor / entrant round, watch board, event page, revoked link |
| `docs/review/facsec8/` | 6 | Staff revoked (390, 1280), Cup and League reauth states |

Committed screenshots in older review folders (owner5b, hole2, premium sheets) still show pre-ROUND8 tab labels; the
gates regenerate them on their next run.

---

## 13. Security and accessibility summary

**Security (this package):**
- Facility staff: individual grants, live role checks, fail closed, atomic revocation, durable clean-up, socket closure,
  actor audit; shared Package 7 credentials retired (FACSEC8).
- Public payloads: explicit allowlists at every depth including deltas and legacy polls; organizer account-id leak closed
  (PRIV8). WHS8 conflict data limited to staff and the pair concerned.
- Course intelligence: aliases no longer derivable from public codes (HMAC with a per-club key); TV payload anonymous
  (INTEL8).
- PWA: service worker never caches `/api`; cache scope stays `gss-`; update never forced.
- Not converted yet: Ryder Cup state allowlist; everyday rounds (by design).

**Accessibility:** `a2f_a11y` (axe, Signature / Daylight / Battery) at the final tip: 111 passed / 0 failed, 0 material violations; each workstream ran it at
111/0 with zero material violations. New controls are 44 px targets (Resume pills, Resolve, Cup device buttons,
update prompt); new text ≥4.5:1 in all three appearances; update prompt is `role=status` and reduced-motion aware; the
desktop rail marks `aria-current`; the History split moves focus to the detail heading; the lazy-route fallback has a
screen-reader status.

---

## 14. Decisions and items for the owner

### 14.1 Decisions needed
1. **Production deploy of Package 8:** not authorized by the review; needs the owner's explicit, per-action authorization.
2. **Admin key / `store-status` check** on production (§1), when the owner supplies the key.
3. **Ryder Cup pairs points:** split (½ each, as "Top points" does) or full point (as the action card and You tab do).
4. **Shortened match-play stroke allocation:** stroke-index order over the holes played (current) or only 18-hole SI
   ≤ PH holes within the shortened stretch.
5. **Ryder Cup handicaps (`src/lib/cup.ts`)** still use `Math.round` for foursomes / scramble team handicaps; convert to
   single WHS rounding? Ryder Cup state is also not yet an allowlist projection; schedule it?
6. **INTEL8 thresholds:** 8 min per hole, 20 min contradiction, 15 / 45 min start, 2 / 3 aligned holes, 10 min window
   slack.
7. **Clubhouse display cost:** about 49,000 DO requests per day per display left on; move its tournament boards to the
   spectator socket (0 requests per update) and trim the pace board's 11 requests per read.
8. **Round-open CLS about 0.08:** fixing it changes the approved hole view's loading look (reserve the header or hide it
   in satellite mode while loading).
9. **PERF8 proposals:** 4404 "missing" close code on the round socket (saves one serial round trip, ~150 ms on mobile);
   skip a redundant `pushRound` on open; per-screen CSS split (design-system task); serial Course Management API calls
   (4 before content); optionally warm Stats and My Bag (~14 kB) at idle for offline use; keep the map across
   Leaderboard ↔ Play.
10. **WHS confirmation:** Appendix C values could not be fetched from usga.org here; confirm before "WHS recommended"
    labels are relied on.

### 14.2 For review (collected from each workstream)
- **FACSEC8:** two stacked banners for about 1 s after revocation ("Offline — reconnecting" then access changed); Staff
  page restates "Revoking … instantly removes access"; staff roster shows truncated ids and Remove overflows at 390;
  Course Management overview at 390 about 300–430 ms; no silent grant renewal after 24 h.
- **WHS8:** team-event help still says "Net stroke play at N%" (suggest "Individual boards: N%"); "Each player [95] %"
  wraps at 320; knockout hero repeats round info three times; bracket cell says "Not started" while one side has scores.
- **INTEL8:** Live Course congestion banner and evidence chips both summarise field state; CM Overview on-course stats
  repeat the Live summary; Live Course 262–586 ms (CM chunk + first board poll); shared golfer-organized tournament
  children not included.
- **PRIV8:** "Join the outing" sheet opens over the visitor round leaderboard; clubhouse display makes two requests per
  refresh; organizer event Manage at 1280 up to 430 ms on a loaded host; legacy link poll costs 6 requests (could be 4).
- **CLEAN8:** Tournament "1 rounds" (fixed at integration); Cup points semantics (decision 3); session match cards repeat the format; Leagues
  share icon opens "Invite golfers" (could take the Cup's role-aware treatment); guest Stats has two sign-in mentions;
  @username repeated (intentional); dead CSS left in place.
- **DESK8:** CM "Create your first outing" shown when outings exist; top-level back arrows beside the desktop rail; bare
  `#/org` from the builder stays on Outings; unused `chooseType` path in Home.tsx; Cup join handicap placeholder clipped
  at 320; no list + detail split for leagues and tournaments yet.
- **ROUND8:** Leave sheet repeats code / share link / QR (recommend leave choices plus outing tools only); dead "My
  rounds" overlay in Home.tsx; low-value instructions under Create / Join; diagram-view "Tap the number…" foot;
  permanent "Updates the instant…" board foot; Scorecard grid cells 29x34 (OWNER5B dense-grid decision).
- **PERF8:** items in decision 9 and the fast-network cold-load regressions in §10.

---

## 15. Release and security-aware rollback plan

**Release (only on the owner's explicit authorization; not self-authorized):**
1. Push the review branch (owner OK), confirm the remote SHA and a green non-deploy CI run on it (done: 627093b, run 50204895485 success).
2. Promote to `stage-a-live-course` with a `--no-ff` merge; verify the tree equals dev; the deploy workflow runs the
   full suite first.
3. Leave `STORE_JOURNAL` and `CUP_HISTORY` unset. After deploy, `GET /api/admin/store-status` must read
   `{"mode":"legacy","registered":0,"safeToRollback":true}` (owner, with the admin key).
4. Smoke: everyday round (Play tab, Hole ↔ Scorecard, Resume), Cup, league card filing, test-club tournament,
   Course Management (staff open a club League and Cup, remove a staff member), spectator link, clubhouse display,
   golfer menu at phone and desktop width, update prompt.
5. Expect on ship: **INTEL8 staff-visible aliases change once** (tracking numbers, ranger marks carry over; legacy
   aliases accepted inbound). Club staff reopen club Leagues and Cups from Course Management (P7 shared credentials are
   retired on first touch). **PERF8 first deploy:** the production service worker (`gss-gs2-v1`) still skips waiting,
   so this first update swaps in immediately as before; from this version on, updates wait for the golfer's choice.
   Pages open across the deploy that request an old chunk get the calm "GS2 was updated" card with Reload.

**Rollback (prefer a forward fix):**
- **To `921e9b8` (Package 7, current production)** reopens:
  - the **shared facility credential model** (FACSEC8 P0): managers again receive each event's shared secret, and
    revocation again relies on the best-effort rotation that can stop after the first failing child while reporting
    success. Mitigation: events touched by Package 8 hold a retired, never-disclosed secret, so removed staff's old copies
    stay dead; untouched events keep their P7 secret. `fsg_` grants are not understood; staff reopen events.
  - the **PRIV8 leaks**: organizer account ids to anonymous readers of `GET /api/tournament/:code`, and default leakage
    of any new field on public payloads.
  - INTEL8: aliases revert to the public-input hash (derivable from codes); dedup reverts to the rule that merges
    legitimate groups.
  - WHS8: events locked by Package 8 read as `whs-2024.1` (PH and match arithmetic stay correct); team rounding-once
    and foursomes conflict holding are lost; stored resolutions ignored.
  - Storage-safe: all new keys are additive and ignored by the old build; the Org DO alarm is never called.
- **To `0866fa9` (Package 5)** additionally reopens TOUR7 tournament live-socket privacy, COMMISH / COURSE-COMP
  authorization, the INTEL-NAV staff alias and SPECT revocation. Club events created since Package 7 become ordinary
  golfer events: those FACSEC8 touched become unadministrable (fail closed, a club outage); untouched ones make any
  P7 staff copy a working admin credential again.
- Roll back only for an outage that a forward fix cannot address quickly, with the owner's authorization, and
  redeploy forward as soon as possible.

---

## 16. Outstanding physical acceptance (memo §12)

Emulation is not physical acceptance. Outstanding on the owner's iPhone (and a real laptop where noted), with
`docs/GS2_OWNER_ACCEPTANCE_CHECKLIST.md`:
- Ryder Cup scoring banner with 2 and 4 golfers.
- Satellite orientation tee → green; doglegs; two-finger rotation; safe areas; on-screen keyboard.
- Pending and rejected operations.
- Scorecard editing and golfer selection.
- Course Management navigation.
- Commissioner changes (including staff removal and the reauth screens).
- Private vs course-managed events.
- Fairway stats.
- **Standalone PWA install and update on iPhone** (manifest, icons, splash, the update prompt, never during scoring or
  offline, queued scores surviving an update).
- **Desktop rail on a real laptop** (1024 px and wider; History split).
- **Play tab and Home "Resume round"** (single, several, league card, synced from another device).

---

## 17. Register — Package 8 items (seven states)

`IV ◐` = verified on the real worker under miniflare and in the running app, not on the owner's device.
Dep `—` for every row: Package 8 is not deployed.

| Item | Des | Imp | FV | IV | IR | Dep | PA | Evidence / note |
|---|---|---|---|---|---|---|---|---|
| §2 P0 facility authorization (FACSEC8) | ✓ | ✓ | ✓ | ◐ | — | — | — | facsec8_test 76/0 with failure injection; coursecomp_app revocation journey |
| §3 WHS defaults 95% / 100% casual | ✓ | ✓ | ✓ | ◐ | — | — | — | whs8_formats, t0 |
| §3 Team allowance single rounding, versioned | ✓ | ✓ | ✓ | ◐ | — | — | — | whs8_fixtures 57/0; calcRev 2 |
| §3 Foursomes conflicts and officialization block | ✓ | ✓ | ✓ | ◐ | — | — | — | whs8_formats; whs8_shots 261/0 |
| §3 Appendix C fixtures, plus / nine-hole / mixed tees | ✓ | ✓ | ✓ | ◐ | — | — | — | fixtures F1–F13; source not fetchable here |
| §3 Shortened match-play allocation | ◐ | ◐ | ✓ | ◐ | — | — | — | current rule recorded; owner decision |
| §3 Ryder Cup handicap rounding | — | — | — | — | — | — | — | `cup.ts` Math.round; owner decision |
| §5 Evidence-based group association | ✓ | ✓ | ✓ | ◐ | — | — | — | intel8 55/0, routes 23/0, 11 mutations fail |
| §5 Multi-course, split starts | ✓ | ✓ | ✓ | ◐ | — | — | — | per-course keys; start inference |
| §5 Child rounds beyond R8 | ✓ | ◐ | ✓ | ◐ | — | — | — | club tournaments all children; shared golfer-organized children not yet |
| §5 Protected per-club aliases | ✓ | ✓ | ✓ | ◐ | — | — | — | HMAC per-club key; aliases change once on ship |
| §6 Public allowlists (tournament, watch, TV, series) | ✓ | ✓ | ✓ | ◐ | — | — | — | priv8_test 93/0 (base fails 25) |
| §6 Ryder Cup state allowlist | ◐ | — | — | — | — | — | — | follow-up after FACSEC8 |
| §7 #11 Play / Hole \| Scorecard | ✓ | ✓ | ✓ | ◐ | — | — | — | round8 gate 167/0 |
| §7 #23 Spectator statuses | ✓ | ✓ | ✓ | ◐ | — | — | — | desk8_status 62/0 |
| §7 #24 Desktop layout | ✓ | ◐ | ✓ | ◐ | — | — | — | rail + History split; no split panels for leagues / tournaments |
| §7 #27 Home Resume round | ✓ | ✓ | ✓ | ◐ | — | — | — | round8_resume 31/0 + gate |
| §7 #28 Outings defaults / disabled CTA | ✓ | ✓ | ✓ | ◐ | — | — | — | desk8_app |
| §7 #29 Contrast | ✓ | ✓ | ✓ | ◐ | — | — | — | sweep 3 appearances, 0 failures |
| §7 #32 PWA manifest / icons / safe update | ✓ | ✓ | ✓ | ◐ | — | — | — | perf8_pwa 33/0; audit row not yet updated |
| §8 20 redundancies | ✓ | ✓ | ✓ | ◐ | — | — | — | all 20 addressed; "1 rounds" on the tournament hero fixed at integration |
| §9 Code splitting and entry size | ✓ | ✓ | ✓ | ◐ | — | — | — | entry 351 → 130 kB gzip after merges |
| §9 Parked hole view (map kept) | ✓ | ✓ | ✓ | ◐ | — | — | — | card → hole 198 → 25 ms at 4x CPU; pan kept 5/5 |
| §9 Fewer requests, History CLS | ✓ | ✓ | ✓ | ◐ | — | — | — | round open 5 → 4; CLS 0.101 → 0.009 |
| §9 Round-open CLS 0.08 | ◐ | — | — | — | — | — | — | owner decision (changes approved loading look) |
| §10 STORE_JOURNAL off, deployed config | ✓ | ✓ | ✓ | ◐ | — | ✓ (`921e9b8`, unchanged) | n/a | owner `store-status` check outstanding |
| §11 Fairway stats / Cup History policy retained | ✓ | ✓ | ✓ | ◐ | — | ✓ (`921e9b8`, unchanged) | — | clean8_test 18/0; CUP_HISTORY off |
| Integration fixes (§3 of this report) | ✓ | ✓ | ✓ | ◐ | — | — | n/a | `63db22b`, `59129f2`, `1d98148`, `9c5c931` |

The coordinator will carry these rows into `docs/GS2_PROGRESS_REGISTER.md`.

---

## 18. Known limitations and deferred scope

- Everything in this package is verified in emulation only; physical acceptance is outstanding (§16).
- FACSEC8: check-then-act window; 24 h grant expiry without silent renewal; Org DO round trip per staff action.
- WHS8: Ryder Cup rounding unchanged; scrambles keep "lowest counts"; shortened-match convention undecided; old SPAs
  display the lower-score rule until updated; opponents' resolved hole shows unscored in the live header until the next
  event view.
- INTEL8: thin identity coverage; uncertain pairs counted twice and excluded from congestion; thresholds unreviewed;
  shared golfer-organized tournament children not included; multi-course split needs catalog course ids.
- PRIV8: Ryder Cup state not allowlisted; everyday rounds unchanged by design; permitted free-text fields (for example a
  suspension reason) are public by design.
- DESK8: desktop verified in emulated Chromium; no new list + detail panes beyond History; status strings changed
  ("In progress" → "Live") for new clients only.
- ROUND8: cross-device resume shows the "Join this round" picker when this device has no identity for the round;
  league "unfiled" state is per device.
- CLEAN8: Stats `syncOk` reflects the latest sync of that screen; device-only Cup seat records not counted in the
  "earlier rounds" note.
- PERF8: never-opened split screens cannot open offline; fast-network cold loads 6–27% slower on some routes; round open
  on slow mobile still about 2.4 s (maplibre is the largest cost); CSS is one 68 kB gzip file.
- Not started (memo §13): automated aerial mapping, ML, LiDAR, bulk OSM extraction.
- Mapping items carried from Package 7: Legends hole 8 tee boxes need admin confirmation; real scorecard photos
  outstanding; stored hole maps keep their old orientation until refreshed.

---

## 19. Release recommendation

**Package 8 is ready for the owner's physical acceptance on a deploy the owner authorizes.** It is not
self-authorized: the review directive explicitly does not authorize production promotion, and nothing was deployed or
flag-changed. Conditions before any promotion:
1. Final-tip suite and gates green (6,528/0 suite; 64 gates 0 failed after one flake rerun) on code tip 780515f, pushed as 627093b with CI green. Done.
2. The owner's explicit, per-action authorization to deploy.
3. `STORE_JOURNAL` and `CUP_HISTORY` left off; the owner's `store-status` check with the admin key.
4. Physical acceptance (§16) on the deployed pilot, with any defect fixed forward.

Because production `921e9b8` still carries the shared facility credential model (FACSEC8 P0) and the organizer
account-id leak (PRIV8), shipping Package 8 is the recommended path to close them once the owner authorizes it.
