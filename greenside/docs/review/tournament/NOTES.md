# Workstream C: Tournaments (T0 + T1). Review notes

> **Deployment status (reconciled 2026-12-16 against git + GitHub Actions; see `docs/GS2_DEPLOY_ROLLBACK.md`):** merged into `claude/cool-gates-flb7v7` and **deployed to production as `02dd0e4`** (dev `82ddc77`, Actions run 49799894376, success). It remains in production through every later promotion (current production `0c42f26`). Deployment is not independent review or physical acceptance: unless a row below says otherwise, those states are still open. Tournaments stay test-env gated in production (the pilot exposes test-env events only).

Foundation: `docs/GSS_TOURNAMENT_DESIGN.md`. This slice covers **T0** (single-round individual gross/net
tournament, end to end) and **T1** (flights, configurable card-off tie-break, parallel gross + net with
allowances). T2 to T5 have not started.

Status vocabulary (7 states): **Not started**, **Designed**, **In progress**, **Implemented**, **Verified**
(automated tests pass), **Verified in app** (the running-app gate drove it and screenshots exist),
**Owner accepted**. Nothing here is Owner accepted yet.

## Storage design: which Durable Object hosts the tournament, and why

- **No new DO classes and no Wrangler migrations.** The tournament record lives in the **existing `GolfRound`
  DO instance of the tournament's own round** (`idFromName(code)`):
  - KV key `tour` holds the record: config, lifecycle status, entries, frozen rules, official versions,
    suspension and cancellation data. A `rev` counter goes up on every write.
  - SQL table `tour_audit` (`CREATE TABLE IF NOT EXISTS`, created inside the DO, additive) is the append-only
    event history.
  - Registration **reuses `RegStore`** (`worker/registration.ts`), which already lives in GolfRound. It gives
    capacity and FIFO waitlist with promotion, idempotent walk-up registration (hashed op keys),
    account-to-slot ownership (one account, one slot), hashed guest tokens and check-in.
  - The `Organization` DO only indexes the event (`EventRef` type gains `"tournament"`, an additive union
    member). Staff roles are re-checked live against the Organization on every organizer action.
- **Why GolfRound and not Organization** (this deviates from the design doc's "record in Organization"):
  1. Lifecycle gating has to be **atomic with scoring**. The scoring gate (`worker/tourGate.ts`) reads the
     status and entry from the same object that accepts the score, so a score can never land after
     Suspend, Finalize or Cancel, or for a WD/DQ golfer, and no cross-object race is possible.
  2. Freezing (course, handicaps, rules) and finalization read the **authoritative scores directly** from the
     round they belong to.
  3. Organization already holds every event for a club, and it has a per-value size cap. A field of
     entries plus audit plus official versions would crowd it.
  4. Each tournament round is the everyday round. Golfers play it in the unchanged `Round.tsx` (offline
     queue, reconciliation, GPS, scorecards all reused).
- Round flags: `outing:true, tournament:true, regManaged:true, teamMode:null` plus `tourStatus`, frozen
  `players[].hcp` and `groupTimes` (mirrored for the Round screen). The `outing` flag gives group-scoped
  scoring through the existing `canEditWho`: a verified group member can mark groupmates.

## Requirements and status

### T0: single-round individual tournament
| Requirement | Status | Evidence |
|---|---|---|
| Organizer setup in 3 decisions (name, date/first tee, course + tee via shared CoursePicker); format defaults to Net; everything else under **More options** | Verified in app | `setup_390_signature_essentials.png`, `setup_390_signature_more_options.png`, `setup_1280_signature.png` |
| Publish validation (course, par/SI, start time) with problems listed | Verified | t0 "publish refused until the course is chosen" |
| Lifecycle Draft, Published, Registration, In progress, Suspended, Resumed, Cancelled, Finalized, Corrected, with an explicit transition table; every change is audited | Verified | t1 transitions; t0 suspend/resume/cancel/finalize/correct + audit list |
| Registration: account (identity from the account; index prefilled from the GS2 handicap) and guest (device pass = random 32-byte token, stored hashed). **No name matching** (same-name golfers stay distinct) | Verified in app | t0 same-name, idempotency, guest-token tests; `registration_390_signature_golfer.png`, `registration_390_signature_guest.png` |
| Capacity, FIFO waitlist, promotion on withdrawal or a raised limit | Verified in app | t0 waitlist/promotion; UX: 8th golfer waitlisted at capacity 7 |
| Check-in (pro shop/staff toggle; golfer self check-in within 12 h of start) | Verified in app | t0 check-in perms; UX toggles; `manage_390_signature_groups_drawn.png` |
| Groups + tee times (balanced draw by registration or handicap, interval from first tee, move, manual tee time); unplaced golfers seated at start | Verified in app | t0 groups; `groups_390_signature.png`, `dashboard_390_signature_prestart_golfer.png` |
| Player journey: join, then group/tee time/partners, then **one-tap Start/Resume**, which opens the everyday Round screen straight onto MY scorecard | Verified in app | UX "one tap stored MY scoring credential"; `dashboard_390_signature_live_start.png`, `round_390_signature_from_tournament.png` |
| Authoritative scoring: only active, non-waitlisted entrants, only while In progress/Resumed, only valid holes, only own group; team/shared-ball ops refused; duplicate op replay safe; concurrent burst consistent | Verified | t0 scoring authz, forged sk, bad hole, dup op, burst, suspend gate |
| WD / DQ / NC with reasons; penalties (strokes, optional hole, reason; removable with reason) | Verified | t0 DQ/WD/penalty/NC |
| Freeze at start: course + tee + par/SI + rating/slope, WHS course handicap (index × slope/113 + rating − par) × allowance, capped; rules locked (`rules-frozen`) | Verified | t0 start freeze/WHS, rules-frozen |
| Finalization from the authoritative projection; refused while cards are open unless recorded as NC; official board versioned and immutable | Verified in app | t0 finalize unsettled/NC/immutability; UX finalize; `results_390_signature_official.png` |
| Correction after official: reason required, new official version, audit entry, history updated | Verified | t0 correction audit v2, corrected history card |
| Personal history exactly once, managed source `"tournament"`; record id `env:code:pid` dedupes with the Round screen's local copy; authoritative rev beats client copy | Verified in app | t0 "history exactly once"; UX History shows 1 Tournament round; `history_390_signature.png` |
| Shared-ball / team scores never feed individual stats (team ops refused; individual tournament only) | Verified | t0 teamScore refused |
| Dashboard: identity, status chip, live leaderboard (gross/net, to par, thru, ties "T3"), my position, provisional vs official labelling, final results | Verified in app | `leaderboard_390_signature_live.png`, `results_*` |
| Organizer Manage: next-step card, roster, golfer sheet (handicap, move, penalty, status, correct, remove), add desk entry, draw, invite link, event history, cancel | Verified in app (main paths); sheets partly | UX drives draw/check-in/start/finalize, golfer sheet contrast; t0 covers each admin action server-side |
| Env gating: pilot exposes test-env events only; staff see their own event in any env; containment blocks registration; GSS Test Golf Club isolation preserved; club reset retires tournaments | Verified | t0 pilot env gating (persisted temp dir), test-club public, reset |
| Cross-org / trusted-context: a client body cannot set orgId/actorId; other clubs' staff are refused | Verified | t0 cross-org, trusted context |

### T1: flights, tie-breaks, gross + net
| Requirement | Status | Evidence |
|---|---|---|
| Flights by playing-handicap bands (1 to 5 bands, last is "everyone else"), assigned at freeze | Verified in app | t1 flightFor; UX flight picker opens on my flight |
| Tie-break configurable: card-off (last 9/6/3/1, net uses the matching handicap fraction) or shared; card-off only between COMPLETE cards; incomplete cards rank after complete cards | Verified | t1 card-off, transitivity, incomplete ordering |
| Parallel Gross + Net boards from one scorecard, allowance 75 to 100 %, max handicap | Verified in app | t1 computeBoards; UX Net/Gross switch; `results_*` |
| Standard competition ranking with "T" labels; "won on last 9" shown on official boards | Verified | t1 ranking |

### T2 to T5: not started
Multi-round events and cuts (T2), team formats (T3), side games and skins inside tournaments (T4), and
series / order of merit (T5) are **Not started**. The storage design leaves room for multi-round (one record
per round linked by a series id in Organization), but none of it is built.

## Tests
- `worker/t1_tournament_core_test.mjs`: **39 checks**, pure rules layer (`src/lib/tournament.ts` via
  `tourcore_bundle.mjs`).
- `worker/t0_tournament_test.mjs`: **117 checks**, full worker in workerd/miniflare: lifecycle,
  registration, groups, scoring authorization, freeze, finalize, correction, history, env gating, adversarial
  cases (non-registered submit, organizer-only actions, finalized immutability, duplicate retries,
  concurrent submissions, cross-org/env access).
- Both suites are added to `run_all_tests.sh`.
- `ux/tournament_test.mjs`: **139 checks**, the running-app gate (real screens in Chromium, real worker).
  It covers the organizer journey, golfer and guest registration, draw, check-in, start, one-tap play into
  Round, live scoring over the socket protocol, leaderboard and card, finalize, History, and small-text
  contrast ≥ 4.5:1 in Signature, Daylight and Battery at 390, 820 and 1280. It also checks that pages don't
  scroll sideways, that leaderboard rows aren't clipped, and that there are no page errors. Run from
  `greenside/`: `npx vite build && npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node ux/tournament_test.mjs`.
  Screenshots are written at deviceScaleFactor 1 and then palette-quantized (PIL, 256 colours) so the folder
  stays small.

## Integrity evidence (summary)
- Scores are accepted only by the object that also holds the status and entry (`tourScoreGate` sits in
  `applyOp` and in the legacy score/clear/stat/contest paths after authorization).
- Frozen inputs are audited at start ("Started, rules frozen: N golfers, course (tee), WHS course handicaps
  at X %").
- An official board is never recomputed on read. Official versions are stored, and a correction writes a new
  version with an audit entry.
- History is written from the official projection by the worker (internal secret path), once per golfer;
  replays and corrections replace the record instead of duplicating it.

## Known limitations
- Plus handicaps are not modelled: the minimum playing handicap is 0, so a plus-index golfer plays off scratch.
- The handicap index is self-reported at registration (prefilled from the GS2 estimate or entered index);
  committee adjustment is audited. No external handicap-authority lookup.
- Check-in is informational. It does not gate scoring.
- Tournaments do not yet appear on the club's live board, pace, or clubhouse TV (those are workstream F
  files).
- Cancelled events write no history records.
- The Round screen shows the existing group switcher. A golfer can view another group's hole, but the server
  refuses scores there ("forbidden"); a clearer read-only state for other groups is a follow-up for the
  HoleExperience extraction (workstream A).
- The History card shows the course name, not the tournament name (shared History card layout).
- The Manage golfer sheet (penalty/status/correction) is verified server-side and for contrast. The running-app
  gate does not click through every reasoned action.
- Single round only (T2 and later are pending).

## Round.tsx touch points (kept tiny, for workstream A)
1. History snapshot source: `tournament` when `state.tournament`.
2. Leaving sheet: a "Tournament leaderboard" button, linking `#/t/CODE`.
3. One-shot `sessionStorage gs:openScore:CODE` flag opens the Scorecard tab (set by one-tap play).
4. The outing-only leaderboard tabs (Teams, Skins, Contests, Flights, Results) and the default Teams view are
   hidden when `state.tournament`. The tournament board lives at `#/t/CODE`.

## Unification candidates (workstream B `src/components/competition/`)
Local primitives in `src/components/tournament/TourPrimitives.tsx` should merge into the shared competition
primitives once they land:
- `StatusChip` → LiveStatus / CompetitionHeader status
- `Seg` → shared segmented control
- `TnSheet` / `ReasonSheet` → shared sheet + reasoned-action sheet
- the leaderboard rows in `TourLeaderboard.tsx` → shared leaderboard row
- the hero block in `Tournament.tsx` → CompetitionHeader

CSS for these is one labelled block, "C, TOURNAMENTS (tn-*)", at the end of `src/styles.css`.

## Owner acceptance items
1. Walk the organizer journey on a phone: Tournaments, New tournament, 3 decisions, Publish. Check that the
   defaults (Net, 100 %, card-off, foursomes 10 minutes apart) are right for your clubs.
2. Register as a golfer and as a guest. Confirm the guest wording and that guests are wanted by default.
3. Draw groups, check golfers in, start. Confirm that the freeze is the moment rules and handicaps lock.
4. One-tap start: confirm that landing on the Scorecard (not the leaderboard) is the desired first screen.
5. Finalize with an open card: confirm "Record No card and finalize" is the right committee choice.
6. Accept the storage deviation (record in the round's GolfRound, indexed in Organization).
7. Accept the limitations above, or schedule them, before pilot exposure (test env only until then).
