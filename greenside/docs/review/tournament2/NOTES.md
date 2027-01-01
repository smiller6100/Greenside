# Tournaments — Workstream C (T3 onward): notes

Status: **merged into dev at `b2de694`; not deployed.** (Workstream commit `3cf35e0`. Reconciled by WS-LG against git ancestry; production remains `0c42f26`.) Tournaments remain test-environment gated
(GSS Test Golf Club isolation unchanged). No new Durable Object classes, no migrations, no paid services.

## Architecture (unchanged shape, additive modules)
- Rules engine stays pure and shared: `src/lib/tournament.ts` (boards, cuts, playoffs) plus a new pure
  module `src/lib/tourFormats.ts` (starts, pairings, eligibility, templates/duplication, skins, order of
  merit, match play and brackets on top of `cup.ts` `computeMatch` + `matchStatus.ts`).
- Worker: new modules `worker/tourPairings.ts` (draws, start plans, re-timing, waitlist admission,
  eligibility override, substitutions, per-flight cut, T3 view fields) and `worker/tourSeries.ts`
  (duplication source check, series standings). `worker/tournament.ts` only gained small hooks
  (one `adminT3` call, start/holes passed into the shared boards, playoff position). Organization got an
  internal `/tour-index` for the series fan-out. Scoring still flows through the GolfRound parent/child rounds
  and the shared hole experience; boards use the same leaderboard and Scorecard components.
- UI: setup templates, starts, eligibility, side games (`TourSetup.tsx`); Manage pairing draw, waitlist
  admission, substitution, duplicate, playoffs for any prize place (`TourManage.tsx`); board switch,
  skins, order of merit, read-only group cards, past-event start (`TourExtras.tsx`); thru marker for
  non-first starts (`TourLeaderboard.tsx`). Styles in one delimited `/* WS-C T3/T4 */` block.

## Phase status
### T3
| Item | Status |
|---|---|
| Templates (club medal, championship, shotgun member day, order of merit) | done |
| Duplication ("Run it again", "Duplicate for another date", "A past event") — same club only, dates shifted, audited with source | done |
| Pairings: entry order, by handicap (balanced), random (seed recorded in history), by flight (never mixes flights) | done |
| Manual pairing | partial — via the existing per-golfer "Move to another group" |
| Tee-time waves (morning / afternoon, configurable gap) | done |
| Two-tee (1 and 10) starts | done |
| Shotgun with per-group starting holes (A/B doubles on the longest holes, capacity check) | done |
| Scoring, thru, leaderboard, unsettled check, card-off from non-1 starts | done (thru marked "*") |
| Round screen opens on the group's starting hole | done (first open with no scores) |
| Waitlist position shown to golfer; committee admission over the limit with a reason (audited) | done |
| Eligibility (min/max index, index required); golfer refused, desk override with reason (audited) | done |
| Audited substitutions (pre-start; live until the golfer has a score) | done |
| Shortened events for split/shotgun starts (each golfer counts their own first N holes of play) | done |
### T2 carry-overs
| Item | Status |
|---|---|
| Per-flight cuts | done |
| Playoffs beyond first place (any prize place, configurable 1-10) | done |
| Multi-course summaries (hero lists courses per round) | done |
| Read-only other-group access (shared Scorecard, all players) | done |
| Organizer workflow polish (progressive disclosure, footer actions, history labels) | done |
### T4
| Item | Status |
|---|---|
| Skins (gross/net, no carry-over, settles when everyone has played a hole) | done |
| Series / order of merit (points by position, ties share, GS2 accounts accumulate, hashed keys) | done |
| Handicap allowances | done for stroke play (existing %); match allowance in the pure engine |
| Match play + brackets | partial — pure engine and tests (`matchFromCards`, seeding, byes, round names); not yet an event format in the worker/UI |
| Team formats (better ball, scramble, team aggregate) | not started |
### T5
Not started.

## Tests
- `worker/t3_tourformats_core_test.mjs` (pure): 52 passed, 0 failed.
- `worker/t3_tournament_admin_test.mjs` (full worker): 67 passed, 0 failed.
- `worker/t3_tournament_largefield_test.mjs` (144 golfers / 36 groups): 12 passed, 0 failed.
- All three are registered in `run_all_tests.sh` (plus the `tourformats_bundle.mjs` build line).
- Running-app: `ux/tournament_test.mjs` 185 passed, 0 failed; `ux/hole_parity_test.mjs` 820 passed, 0 failed;
  new `ux/tournament_t3_shots.mjs` 43 passed, 0 failed (no horizontal scroll, no page errors, small text
  >= 4.5:1 on setup, skins and series).
- Full suite `bash run_all_tests.sh`: 3195 passed, 0 failed (89 suites; baseline 3064 plus the new checks).

## Large field (144 golfers, 36 groups of 4, one socket per group, miniflare on this container)
| Measure | Result |
|---|---|
| 144 registrations | 1229 ms |
| Draw / start | 5 ms / 7 ms |
| Scoring 2,592 ops over 36 sockets | 154.6 s (**17 ops/s**) |
| Board (public view) during play | p50 2591 ms, p95 4495 ms (61 samples) |
| Board (public view) after play | p50 29 ms, p95 49 ms |
| Staff view | p50 21 ms, p95 68 ms |
| Finalize | 124 ms |
| Public / staff / official view size | 105.3 / 173.8 / 177.3 KB |
| Round state | 84.8 KB |

Finding: the throughput limit and the slow board during play both come from GolfRound broadcasting the
full round state (~85 KB here) to every connected socket on every op (cost grows with state size times
sockets). The tournament code adds little on top. Recommendation for the GolfRound owner: relay the op
(or a delta) instead of the whole state, and coalesce broadcasts. Not changed here because that file is
owned by another workstream.

## Screenshots (390x844 and 1280, Signature)
`t3_setup_templates_*`, `t3_setup_more_*`, `t3_setup_pastevent_*`, `t3_manage_prestart_*` (pairing choice,
waitlist with Admit), `t3_manage_substitute_*`, `t3_groups_shotgun_*`, `t3_board_live_*` (thru "*"),
`t3_board_skins_*`, `t3_group_card_*`, `t3_board_series_*`, `t3_manage_official_*`. Regenerate with
`node ux/tournament_t3_shots.mjs`.

## Known limitations
- Full-state broadcast throughput (above).
- The Round screen opens on the starting hole but does not wrap navigation past 18 back to 1 for shotgun
  golfers (the hole list still runs 1..18; they navigate back manually).
- With flights, the series uses a field-wide order by score to par (net unless the event is gross).
- Guests and desk entries do not accumulate across series events (no stable identity); only GS2 accounts do.
- Substitutes are desk entries; their groupmates keep and score the card.
- Manual pairing is per-golfer moves only (no drag-and-drop board).
- Match play/brackets and team formats are not yet event formats (see T4).
