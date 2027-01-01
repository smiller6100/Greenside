# T6 — tournaments: privacy, golfer concessions, pairs knockouts, multi-round teams, live match header, series, Course management

Status: committed in worktree 0c54d92 (content commit; this status line amended in the follow-up commit); not merged/deployed. Base: origin/claude/cool-gates-flb7v7 (aff8c17).
Tournaments stay test-environment gated. No new Durable Object classes, no Wrangler migrations (plain keys in the
existing "tour" record only), no new services or costs. No emojis: lucide icons only.

## What changed (by brief item)

1. **Name privacy on the event page and the round API.** The organizer's name setting (Names on public boards:
   With consent (default) / Initials only / Full names) now applies to the signed-in event page and the round API too,
   not just the spectator link and clubhouse display. Policy, applied by the Worker (`worker/tourT6.ts` `redactView`,
   `worker/tourT6Routes.ts` `tourRoundGet`), failing closed to initials:
   - Organizers and club staff (event role, or a club role that can view): full names always.
   - Entered golfers: full names for themselves and their circle (own group, own match opponent / partner, own team);
     everyone else by the organizer's setting.
   - Code holders (signed in or not, not entered): by the organizer's setting only.
   - With consent: a golfer who ticks "Show my full name to everyone following the event" shows in full, the rest by
     initials. Series standings use each golfer's setting in their most recent event in the series.
   - Removed from non-staff payloads: other golfers' handicap index on the waitlist, other golfers' penalty reasons.
   - `GET /api/round/:code` for a tournament round asks the parent event who the caller is and masks player names
     the same way (Worker-internal `tour/x/round-names`).
2. **Golfer concessions from the phone.** Only a golfer in the match can concede, and only for their own side (in
   four-ball, either partner concedes for the pair). Explicit confirmation sheet ("Concede your match?" / Keep playing /
   Concede), recorded as a decision with `how: concession`, audited `golfer-conceded`; a 10-minute window to withdraw
   ("Withdraw concession", audited `concession-withdrawn`); after that only the committee can change it. The committee
   can override at any time from the bracket (audited `concession-overridden`) and can turn golfer concessions off
   (Manage: "Golfers can concede their own match from their phone", audited `golfer-concessions`). Refusals:
   not-entered, not-your-match, not-match-play, concede-off, round-closed, already-decided, confirm-required,
   undo-window-closed.
3. **Better-ball pairs knockouts; cap 16 to 32.** Match format Singles / Better-ball pairs. Pairs card on Manage: form
   pairs (by entry order, balanced by handicap, random, or set by the committee), tap two golfers to swap, save; the
   bracket seeds pairs as units. Holes are won on the pair's better net ball (shared `cup.ts` four-ball computation,
   strokes off the lowest of the four). Bracket limit is 32 golfers or 32 pairs.
4. **Multi-round team events with official snapshots.** Team events can now run up to 4 rounds (no cut). Teams are
   fixed after round 1 (roster snapshot); later rounds draw teams together, leaders last. Closing a round stores an
   official team snapshot for that round (audited `team-round-official`); the board shows Total / R1 / R2, with the
   per-round breakdown on the total, and "Round 1: official team result · time" on a closed round.
5. **Live match status in the Round header.** The existing top-right totals card (OWNER-4) gains a compact Match block:
   "1 UP · thru 7", "1 DOWN", "AS", "Dormie", "Won 3&2". Nothing else on the hole screen moved; dock, editor and map
   rules unchanged (hole_parity 2099/0, which includes OWNER-4 checks).
6. **Spectator page shows series standings** (top 20, names masked per golfer setting).
7. **Spectator revocation and clubhouse display privacy verified end to end** (UI says "no longer active", API refuses,
   no names leak; display/watch payloads go through the same masking).
8. **Course management journey.** Tournaments panel shows each event's next step ("Next: form the pairs", "Next: seed the
   bracket", "Next: draw the groups", "Live · round 2 of 2", "Official"...); opening or creating an event from there makes Back return to Course
   management on the Outings section.

## WHS Appendix C — recommended allowances vs what GS2 does

| Format | WHS recommended allowance | What GS2 implements |
|---|---|---|
| Singles match play | 100% of the difference in course handicaps | Default 100% (singles knockout) |
| Four-ball match play (better-ball pairs) | 90%, strokes off the lowest handicap of the four | Default 90%, off the lowest of the four (new) |
| Foursomes match play | 50% of the combined difference | Not offered |
| Individual stroke play | 95% | Default 100% (organizer choice); setup shows "WHS recommends 95%" |
| Four-ball stroke play (better ball) | 85% | Default 85% |
| Scramble, 2-person | 35% low / 15% high | Default 35/15 |
| Scramble, 4-person | 25 / 20 / 15 / 10% | Default 25/20/15/10 |
| Team aggregate, best 1 of 4 | 75% | Default 75% |
| Team aggregate, best 2 of 4 | 85% | Default 85% |
| Team aggregate, best 3 of 4 / all 4 | 100% | Default 100% for 4-person aggregate (changed from 95) |
| Team aggregate, 2-person (both count) | Not a listed WHS format | Default 95% by analogy with individual stroke play — flagged as uncertain |

Uncertainty: the values are from my knowledge of WHS Appendix C (2024 rules), not checked against the printed
document in this session. Moderate confidence on the team best-N-of-4 rows. The owner/committee should confirm
before these are presented as "WHS recommended" in a live event.

**Configurable event rules (organizer choices, not recommendations):** handicap allowance percentage (any format),
gross / net / both, singles or better-ball pairs, how pairs are formed (entry, balanced, random, set by committee),
seeding method, number of rounds, cut (individual events only), golfer concessions on/off, the name setting
(consent / initials / full), spectator link and clubhouse display on/off, series membership.

## Tests and evidence

- New `worker/t6_tournament_test.mjs`: 96 passed, 0 failed (registered in run_all_tests.sh).
- New `ux/tournament_t6_test.mjs` (running app, Playwright, 390x844 and 1280, Signature / Daylight / Battery Saver):
  169 passed, 0 failed. Checks no horizontal scroll, small text >= 4.5:1, no page errors on every surface.
- Gates: t5 core 45/0, t5 worker 113/0, p0_tour_integrity 76/0, integrity3_tour_gate 83/0, t3 large field 12/0,
  ux tournament_test 186/0, tournament_t5_test 120/0, tournament_t3_shots 43/0, p0_tour_shots 22/0,
  hole_parity 2099/0. Full suite (`bash run_all_tests.sh`): 4550 passed, 0 failed, 117 suites green (baseline 4453 / 116).
- Screenshots (this folder): `t6_event_mymatch_*`, `t6_round_match_*` (totals card), `t6_team_r1_*`,
  `t6_watch_series_*` — each at 390 and 1280 in all three appearances; `t6_concede_sheet_390`,
  `t6_conceded_withdraw_390`, `t6_pairs_manage_390`, `t6_pairs_seeded_390`, `t6_privacy_codeholder_390`,
  `t6_cm_panel_390/1280`, `t6_watch_revoked_390`.

### Corrected test assertions (they validated behaviour this brief changes)
- `worker/t5_tourformats_core_test.mjs`: four-person scramble asserted the one-round team cap; the brief lifts it.
  Now asserts rounds 3 kept, 2 later rounds, cut null.
- `worker/t5_tournament_formats_test.mjs`: better-ball asserted rounds clamped to 1; now asserts 2 kept, then sets
  rounds back to 1 for the rest of that scenario. Series standings are read as the manager (non-staff now see
  initials by design).
- `ux/tournament_test.mjs`: assumed golfers see everyone's full name; with the consent default they see initials. The
  test now has the organizer choose "Full names" for that event (one API call, commented T6).

- `worker/t3_tournament_admin_test.mjs`: read the series standings as a golfer and looked rows up by full name;
  non-staff now see others by initials. The arithmetic checks read as the manager; a new assertion checks the
  golfer view (own name in full, others by initials).
- `worker/delta_largefield_bench.mjs`: compared every socket's state with an anonymous `GET /api/round/CODE`;
  that read is now masked by design, so the authoritative state is read as the organizer (who sees what the
  sockets hold). Socket/state equality is still asserted for all 144 golfers.

### UX fix found while walking the app
The conceded banner's "Withdraw" sat next to the entry card's "Withdraw" (leave the event): renamed to
"Withdraw concession".

## Known limitations / deferred
- The live round websocket (`/api/round/CODE/connect`) still delivers the round's roster to anyone holding the round
  code. Gating it needs a credential on the socket (GolfRound hotspot; P0 suites connect without one). Deferred.
- The Match block is in the satellite hole view's totals card; the non-map fallback hole view has no totals card.
- A golfer's concession counts immediately; if the committee closes the round inside the 10-minute window, the
  withdraw option ends with it.
- Series name masking uses the golfer's setting in their most recent event of the series.
- Foursomes match play not offered.
