# Workstream C: Tournaments T2 + integrity. Review notes

> **Deployment status (reconciled 2026-12-16 against git + GitHub Actions; see `docs/GS2_DEPLOY_ROLLBACK.md`):** merged into `claude/cool-gates-flb7v7` and **deployed to production as `6031c64`** (dev `8edf83d`, Actions run 49828648937, success). It remains in production through every later promotion (current production `0c42f26`). Deployment is not independent review or physical acceptance: unless a row below says otherwise, those states are still open.

Builds on `NOTES.md` (T0 + T1). Architecture and the reconciled phase definitions with requirement IDs:
`docs/GSS_TOURNAMENT_DESIGN.md` §12 and §13. Since deployed as `6031c64` (see above); nothing here is owner accepted. Everything stays
test-env gated, the same as T0 (the pilot exposes test-env events only).

Status vocabulary (7 states): **Not started**, **Designed**, **In progress**, **Implemented**, **Verified**
(automated worker tests pass), **Verified in app** (the running-app gate drove it and screenshots exist),
**Owner accepted**.

## Architecture decision (summary)
- **Parent** = the existing `GolfRound` keyed by the tournament code (the object T0/T1 used). It holds
  identity, registration and eligibility, flights, frozen rules, the round plan, cut results, playoffs,
  official versions plus `officialLog`, and the audit. **Round 1** lives in that same object, so every existing
  single-round event is a parent with one child. `normalize()` migrates old records on read with no data
  migration.
- **Rounds 2 to 4** = `GolfRound` `CODE + "R" + n`, each with its own cards and a gate projection (`tourChild`).
- **Serialization**: every record mutation runs under `withWriteLock`, which is the same lock the scoring
  path holds while it re-checks the gate. This applies to all write paths (socket op, legacy cells, HTTP
  correction). Organizer auth runs before the lock. Audit rows and the record are written in one implicit
  transaction.
- **Coordination**: the parent pushes projections to children with a monotonic seq. Children apply only newer
  seqs. Unacknowledged projections are re-pushed on every later organizer action and on `sync`. A child
  without a projection fails closed. Closing a round returns its final cards in the same locked section.
- No new DO class, no Wrangler migration, no paid service, no Firebase.

## Requirements and status

### Parent identity and migration
| ID | Requirement | Status | Evidence |
|---|---|---|---|
| R-TOUR-ID | Stable parent (code), child round objects, T0/T1 events migrate transparently | Verified in app | t2 "migration: old record normalizes", "single-round parent + one child"; T0 suite 117/0 unchanged; UX event 1 (single round) still 185/0 |
| R-TOUR-ID | Child code opens the parent (links, history, Round screen "Tournament leaderboard") | Verified | t2 "child code resolves to the parent"; `Tournament.tsx` replaces a child code with the parent |

### Integrity
| ID | Requirement | Status | Evidence |
|---|---|---|---|
| R-TOUR-INT-1 | Plus handicaps: negative index and course handicap, strokes given back on the easiest holes, "+2" display and "+2.4" entry | Verified | t1 plus-handicap tests (strokesOn, WHS unclamped, playing cap −15); t2 plus-handicap entrant on the board |
| R-TOUR-INT-2 | Handicap provenance labelled: GS2 / self-reported / committee | Verified in app | t2 hcpSource; `t2_manage_390_cut_made.png` "Index 4.2 (self-reported)" |
| R-TOUR-INT-3 | Check-in policy off / remind / require; require holds scores on the phone (transient) until checked in; resets per round; Manage hides check-in when off | Verified in app | t2 check-in transient + per-round reset; `t2_setup_390_rounds_cut.png`, `t2_manage_390_cut_made.png` |
| R-TOUR-INT-4 | Gate and write serialized on every path against suspend, finalize, cancel, WD, DQ, correction, complete-round; side mutations blocked | Verified | t2 suspend burst race, WD race, finalize race inside a child (holes 7–18 racing), socket side mutations refused; T0 gates unchanged |
| R-TOUR-INT-5 | Offline replay ordering: transient refusals keep the score queued; replay after resume lands once (opId dedupe) | Verified | t2 "offline replay of the same opId after resume" |
| R-TOUR-INT-6 | Official versions, audit and `officialLog` consistent (v1 finalize, v2 playoff, v3 correction) | Verified | t2 "audit versions == officialLog" |
| R-TOUR-INT-7 | Shortened events: count first N holes of a round, or finalize over completed rounds; rule printed on the result | Verified | t2 shortenRound 9 holes, finalize shorten |
| R-TOUR-INT-8 | History shows the tournament name, one record per played round, no duplicate from the device copy | Verified in app | t2 history 2 records / 1 for missed cut / device PUT dedupe; UX "History lists each played round once"; `t2_history_390.png` |
| R-TOUR-INT-9 | Idempotent projection retries; lost projection recovered by `sync` | Verified | t2 failure injection + sync recovery |
| R-TOUR-INT-10 | No late entry after round 1 of a multi-round event (UI hides Add golfer) | Verified | t2 "no late entry once round 1 … complete" |

### T2: multi-round
| ID | Requirement | Status | Evidence |
|---|---|---|---|
| R-TOUR-T2-a | 2–4 rounds; aggregate gross/net per flight; card-off on the last counted round | Verified in app | t1 aggregate tests; t2 live aggregate board; UX official order Ava −3, Eve +3, Ben +6 |
| R-TOUR-T2-b | Multi-day / multi-course: per-round date, course + tee snapshot, per-round playing handicaps | Verified in app | t2 per-round course + handicap; UX round 2 on Cedar Ridge (hero); `t2_leaderboard_390_round2_live.png` |
| R-TOUR-T2-c | Cut after round N: top N + ties / within X, gross or net; MC golfers keep played rounds, cannot score later rounds | Verified in app | t1 applyCut; t2 cut audited, missed-cut refused; UX "3 golfers made the cut", MC rows; `t2_leaderboard_390_cut_line.png` |
| R-TOUR-T2-d | Playoffs: method + winner among tied leaders, recorded as an official version | Verified | t2 playoff A/B v2; Manage PlayoffSheet (not driven in the UX gate) |
| R-TOUR-T2-e | Dashboard: Total / Round n selector, R1..Rn + Total + Thru, movement, projected/actual cut line, provisional vs official | Verified in app | UX R1/R2/Total columns, thru 9, movement arrows, cut line live and official; `t2_results_{390,820,1280}_official.png` |
| R-TOUR-T2-f | Organizer step cards: Complete round n, Start round n+1 (pairings by standings), finalize shortened, count fewer holes, cancel round, pending-projection retry | Verified in app (complete/start/finalize); Verified (others) | UX drives Complete round 1 / Start round 2 / Finalize; `t2_manage_390_round1_done.png`, `t2_manage_390_cut_made.png` |

### Later phases
| ID | Status |
|---|---|
| R-TOUR-T3 Administration: templates/duplication, waves/shotgun, substitutions | Not started (waitlist + balanced draw already in T0) |
| R-TOUR-T4 Match play and brackets | Designed |
| R-TOUR-T5 Spectator / clubhouse | Designed |

## Tests (this commit)
- `bash run_all_tests.sh`: **2713 passed, 0 failed** (79 suites). T0 117/0, T1 62/0, T2 86/0 (+1 late-entry
  check after the full run; the T2 suite was re-run standalone: 86/0).
- `node ux/tournament_test.mjs` (running-app gate, Playwright): **185 passed, 0 failed**. It now includes a
  two-round event with a cut, set up through the real setup screen (2 rounds, round 2 on a second course, cut
  top 3, check-in not used), round 1 scored over the real socket protocol, Complete round 1 → cut, Start round
  2 → child-round credentials, live aggregate board, Finalize, official board, 820/1280 contrast and layout,
  and History.
- The P4 league DO suite failed 4 checks in one earlier full run and passed in every later run, both here and
  in a clean baseline worktree. It looks like a load-dependent flake that predates this work. It was green in
  the final run.
- `node a2f_a11y.mjs` could not run in this container (axe-core is missing at `/tmp/qrtools`). Contrast is
  checked by the UX gate instead (small text ≥ 4.5:1 in 3 appearances × 3 widths, plus the new 820/1280
  two-round results).

## New screenshots (docs/review/tournament/)
`t2_setup_390_rounds_cut`, `t2_manage_390_round1_done`, `t2_manage_390_cut_made`,
`t2_leaderboard_390_cut_line`, `t2_leaderboard_390_round2_live`, `t2_results_390_official`,
`t2_results_820_official`, `t2_results_1280_official`, `t2_history_390`. The T0 screenshots were not
re-committed. The hero now uses the shared `CompetitionHeader`, so they show the older header.

## Known limitations
- The cut is field-wide (one competition, gross or net), not per flight.
- A shortened round counts the first N holes **in play order**. A shotgun or split-tee shortened round would
  need per-group hole sets (T3 starting holes).
- Check-in resets every round. There is no carry-over option.
- Projection delivery is eventual. If a child misses a projection, its golfers are held (fail closed,
  transient) until the next organizer action or "Retry now". Scores are never lost because they stay in the
  phone outbox.
- Handicap indexes are self-reported or GS2. There is no external handicap-service lookup.
- Aggregate boards are computed on read with a fan-out of at most 3 children. This has not been load-measured
  beyond test fields. The 144-golfer target from §11.6 is not yet measured for multi-round.
- Playoffs are recorded for first place only.
- When the event is final, the hero shows the last round's course. A multi-course summary in the hero is
  deferred.
- History cards in the Signature appearance render their title text at low contrast. This is pre-existing,
  outside this workstream (`History.tsx` row styling), and also visible in the committed T0
  `history_390_signature.png`. It is flagged for the History owner.
- The Round screen was not touched (another workstream owns it). The round-2 card opens through the existing
  "Start/Resume round" path with the child code.

## Owner acceptance items
1. Create a 2-round event with a second course and a cut on a phone; confirm the setup reads clearly.
2. Play round 1 with a small test field; Complete round 1; confirm the cut line and MC rows.
3. Start round 2; confirm pairings by standings, per-round course on the hero and Round screen, and that a
   missed-cut golfer cannot score.
4. Suspend mid-round with a phone offline; resume; confirm the queued scores land once.
5. Finalize; record a playoff for a tie (separate test); confirm official versions and event history.
6. Confirm History shows "Event · Round 1" and "Event · Round 2" once each.
7. Confirm plus-handicap display/entry ("+2.4") and the self-reported label.
