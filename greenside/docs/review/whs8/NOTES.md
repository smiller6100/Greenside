# WHS8 — tournament scoring and WHS correctness (Package 8, memo §3)

Status: committed in worktree 4a41812 (content; this NOTES status completed in the follow-up commit on the same branch); not merged/deployed.
Base: origin/claude/cool-gates-flb7v7 75da8c4 (code cf73318). Tournaments stay test-environment gated. No new Durable
Object classes, no migrations, no storage keys renamed (new plain keys inside the existing "tour" record: `fsRes`,
`frozen.calcRev`). No production deploy, no flag change.

## WHS8 x PRIV8 integration (after dev 4ffcb05)
PRIV8 rebuilds every non-staff event view from `worker/publicSchemas.ts EVENT_PUBLIC`, so WHS8's new fields were
dropped for entrants (whs8_formats B4/C2 failed on dev). Added, for the right audience only:
- `match.me.live.calcV` (the exact calc version; harmless, `calc` was already public).
- `match.me.live.conflicts` (hole + the two partners' values): `me.live` exists only for an entrant in that match and
  the Worker fills it with the viewer's OWN side's conflicts only.
- `match.me.live.fsRes`: the Worker now sends only the viewer's own pair's resolutions, as value + the card values they
  bind to (`ownFsRes` in worker/tourMatch.ts); the schema has no slot for who resolved it, when, or the reason.
  Consequence: an older-or-current SPA's live header treats the OPPONENT's committee-resolved hole as unscored until the
  next event view (the bracket and officialization are server-side and exact). Accepted to keep conflict data with the pair.
- Bracket-cell `conflicts` stay staff-only (not in `CELL`); `TEAM_ROW` unchanged (no WHS8 field); the delta path is
  unaffected (EVENT_PUBLIC applies to the event spectator socket snapshots and deltas alike).
- New checks in whs8_formats (B12a–d): the pair's view carries only its own resolution (keys `v`, `cards`), no reason and
  no organizer account id; the opponents get an empty `fsRes`; a code holder gets no `fsRes`/`conflicts` at all.
The tour7_whs failures reported on dev did not reproduce on the merged tree (45/0 after rebuilding `tour7_bundle.mjs`);
they match a stale bundle from before WHS8.
Results on the merged tree with these edits: whs8_formats 36/0, whs8_fixtures 57/0, tour7_whs 45/0, tour7_formats 37/0,
priv8_test 93/0, t0 126/0, t5 formats 113/0, t6 96/0; gates whs8_shots 261/0, tour7_shots 152/0, tournament_t6 169/0,
spect_app 67/0; full suite 6385 passed, 0 failed, 148 suites (run_all_tests.sh). Regenerated screenshots reverted.
Integration status: committed in worktree (see the commit after bc28cdd); not merged/deployed.

## Source check
The official Appendix C page (`www.usga.org/handicapping/roh/Content/rules/Appendix C Handicap Allowances.htm`) was
requested once from this environment and **refused by the network proxy (CONNECT 403, host not allowed)**. The
allowance values therefore rest on the reviewer's confirmed list (memo §3), which matches the table already in
`src/lib/whs.ts`: individual net stroke 95%, singles match 100%, four-ball stroke 85%, four-ball match 90%, foursomes
50% of the combined team handicap, 2-player scramble 35/15, 4-player scramble 25/20/15/10 from the lowest upward.

## What changed (by brief item)

1. **Allowance table** kept unchanged (`src/lib/whs.ts WHS_ALLOWANCES`); two-person aggregate stays flagged as a GS2
   committee default (not in Appendix C).
2. **Defaults.** A NEW organized individual net stroke-play tournament now starts at **95%**
   (`DEFAULT_CONFIG.allowance = ORGANIZED_STROKE_DEFAULT`; the Club medal, Club championship and Order of merit
   templates moved 100 -> 95; Shotgun member day was already 95). Everyday rounds and casual outings never used the
   tournament config and stay at 100% (`CASUAL_DEFAULT`). The committee may change it in More options until play
   starts; after the start the server refuses it (`rules-frozen`, existing INTEGRITY list) and nothing changes it
   automatically. Existing events keep the allowance stored with them (`normalize` re-cleans with the stored config
   as the base, so a stored 100 stays 100 — fixture F2). Switching the setup's format from match/team back to stroke
   play (a user action before the start) restores 95% instead of keeping the match record's 100%.
   SPAs released before WHS8 still send their own `DEFAULT_CONFIG` (100%) when creating; such an event shows 100% in
   their setup sheet before it is created, so nothing is hidden from the organizer.
3. **Singles** keeps the difference of rounded individual Playing Handicaps; four-ball and foursomes keep the
   unrounded sequence (verified by F8/F8b, F9, F10/F10b with discriminating cards).
4. **Team rounding (the reviewer's finding).** `teamStrokes` (src/lib/tourTeams.ts) now takes the event's version:
   under **whs-2024.2** every team value is rounded ONCE from the unrounded Course Handicaps with `roundWHS` (.5 away
   from zero): CH 5 and 11.4 at 35/15 -> 3.46 -> **3** (was 3.5 -> 4); four-ball stroke play and aggregate per-player
   strokes use `roundWHS` too, so a plus -4.5 gives +5 (Math.round gave +4). Events locked earlier (legacy and
   whs-2024.1) and any caller that gives no version keep the original arithmetic exactly, so their live boards,
   round snapshots and official results do not move (fixtures F4, F5; worker D2/D3).
   **Versioning:** a new event's freeze stores `calc: "whs-2024.1", calcRev: 2` (= whs-2024.2, `CALC_STAMP`) rather
   than a new `calc` string. Reason (rollback safety): the Package 7 build reads any calc other than "whs-2024.1" as
   legacy, so storing "whs-2024.2" would make a rollback silently recompute every new event's Playing Handicaps and
   matches with the old rounded-first arithmetic. With the stamp, a rollback only loses the two WHS8 refinements
   (team rounding and foursomes conflicts) and keeps PH/match arithmetic correct (fixture F13).
   For the same reason the event view's `match.me.live.calc` stays "whs-2024.1" for every unrounded event (older SPAs
   compare against that string); the exact version travels as `calcV`.
5. **Foursomes team ball** (`src/lib/teamBall.ts`, new, pure). Per hole: nobody recorded -> no score; one partner ->
   that value; partners agree -> that value; a committee resolution made for exactly the current card values -> the
   committee's value; otherwise **conflict**. Under whs-2024.2 a conflicting hole has NO team score (it counts as not
   yet played in the match) until the pair corrects a card or the committee resolves it; events locked earlier keep
   the lower score (their stored arithmetic) but the conflict is still reported.
   - Committee: bracket cells carry `conflicts` (staff views only) -> "Cards differ: Reed / Cole hole 2" with a 44 px
     **Resolve** button -> sheet with both cards, choose one of the recorded values or Other (reason required for a
     value neither card holds), optional reason otherwise. Action `resolveTeamBall` (staff route only; `side`, `value`
     added to the admin field allowlist), audited `teamball-resolved` with the actor, hole, score, both partners'
     values and the reason. A resolution is bound to the card values it was made for: a later edit to either card
     re-opens the hole (fail closed); the pair correcting a card so both agree clears it without the committee.
   - Pair: their own match line on the event page says "Your cards differ on hole 2 (Ava 5, Ben 6). The hole doesn't
     count until one of you corrects the card or the committee decides." The Round screen's existing top-right totals
     card (OWNER-4, no new chrome) shows "Cards differ · hole 2" as its detail line, computed live from the round's
     own cards.
   - Opponents, code holders and the spectator link get no conflict data (spectator bracket is an explicit field
     allowlist in tourShare.ts; `fsRes` sent to a pair is narrowed to the two sides of their own match).
   - Officialization: closing a bracket round and finalizing are refused with `teamball-conflicts` (and the matches +
     holes) while any match without a recorded decision has an unresolved conflict. A match settled by a recorded
     decision (concession, ruling) no longer depends on its cards and does not block.
6. **Verified** (fixtures, hand-derived): plus handicaps (F4: +3.6 -> CH +3, PH95 +3, strokes given back on SI 16-18;
   .5 cases), nine-hole allocation (F6: 9-hole CH 8.1558 -> PH95 8 on the nine, stored 16, singles strokes on the six
   lowest SIs of the nine), mixed tees (F7: CR - par in the Course Handicap; white 9 v red 8 -> one stroke on SI 1,
   no further adjustment per the 2024 Rule 6.1b), shortened stroke play (F12: strokes only on holes played whose
   SI <= PH). See limitations for shortened MATCHES.
7. **Independent fixtures** `worker/whs8_fixtures_test.mjs` (57 checks): every expected value is derived by hand in
   the fixture comments from Rules 6.1b/6.1c/6.2a and Appendix C; the test calls only public entry points
   (playingHandicap, matchFromSides, teamStrokes, computeTeamBoard, teamBallCard, cleanConfig) and never the
   implementation's own rounding/allocation helpers. Two of my own first-draft hand derivations were wrong (I missed
   an earlier close-out in F8 and F10); the implementation was right. I corrected the derivations and added
   discriminating cards (F8b, F10b) whose outcome changes if the stroke count is off by one.
8. **UI.** Setup labels every allowance: "WHS recommended" (shield icon), "Custom allowance · WHS N%" when the
   committee changed it, "GS2 custom format · not in WHS Appendix C" (two-person aggregate). Individual net stroke play
   shows "Net stroke play at 95% of course handicap" + label + one line "The WHS allowance for organized net stroke
   play; everyday rounds stay at 100%." The previous duplicate wording in the help lines ("is the WHS
   recommendation", "Recommended allowances follow WHS Appendix C", the aggregate sentence) was removed so the label
   is said once. After the start the event hero reads "Net stroke play · 95% handicap, locked" (one labelled line in
   Tournament.tsx). Checked at 390, 320 and 1280 in Signature, Daylight and Battery Saver.

## Tests and evidence
| Suite | Result |
|---|---|
| `worker/whs8_fixtures_test.mjs` (new, pure, hand-derived fixtures F1–F13) | 57 / 0 |
| `worker/whs8_formats_test.mjs` (new, real worker: defaults/locking, foursomes conflicts, versioned team rounding) | 32 / 0 |
| `ux/whs8_shots.mjs` (new running-app gate, 390/320/1280 x signature/daylight/battery; not in run_all like the other ux scripts) | 261 / 0 |
| Full suite `bash run_all_tests.sh` at 4a41812 | **6089 passed / 0 failed, 142 suites** (baseline 5997 / 140) |
| tour7_whs 45/0, tour7_formats 37/0, t0 126/0, t5 formats 113/0, t6 worker 96/0 | all 0 failed |
| UX gates: tour7_shots 152/0, tournament_test 186/0, tournament_t5_test 120/0, tournament_t6_test 169/0, p0_tour_shots 39/0, integrity3_gate_shots 17/0, tournament_t3_shots 43/0, coursecomp_app 174/0, hole_parity 2099/0, owner5_hole_app 1578/0, owner5b_round_app 79/0, spect_app 67/0, sv2_correction_app 46/0, score_validity_app 42/0, intelnav_app 77/0, stats_fairway 57/0 | all 0 failed |
| `node ux/premium_audit.mjs --gate` | 1775 / 0 |
| `node a2f_a11y.mjs` | 111 / 0, material violations 0 |

Flakes seen and re-run (not touched by this slice): the first full run (before the T0 correction) had
`b1_scoring_sync` "the score is in broadcast state" (the known everyday ack/broadcast race noted in TOUR7b) and
`spect_test` E1 "a forged ticket is refused"; both passed alone and in the final full run. `sv2_correction_app_test`
E5 (everyday offline queue replay order) failed once in a long sequential gate run and passed 46/0 alone.

Failure injection covered (whs8_formats_test): disagreeing partner cards; a golfer calling the committee route;
resolution with a score neither card holds and no reason; "resolving" a hole without a conflict; a card edit AFTER a
resolution (stale resolution -> re-opened, round refused again); the pair correcting their own card; an event locked
under the previous version (lower-score rule kept, conflict still blocks); a stored event re-read under both
versions (no silent recalculation); opponents and a code holder probed for conflict/resolution data.

### Corrected test assertions (they validated behaviour this workstream changes on purpose)
- `worker/tour7_whs_test.mjs` Ex6b asserted that the LOWER of two disagreeing foursomes partner cards silently counts
  under the current version (the defect in brief item 5). Now: that holds for whs-2024.1 events (Ex6b) and under
  whs-2024.2 the holes are unscored (Ex6c). The version check (`HCP_CALC === "whs-2024.1"`) now expects whs-2024.2
  with whs-2024.1 still recognised.
- `worker/tour7_formats_test.mjs` A6/B1 asserted `frozen.calc === "whs-2024.1"` only; they now also require
  `calcRev === 2` (the WHS8 stamp). B2 strips `calcRev` with `calc` to simulate a pre-TOUR7 event.
- `worker/t0_tournament_test.mjs` asserted that an event created WITHOUT an allowance froze at 100% (the old default);
  it now expects the new 95% default (its Playing Handicap assertion is unchanged: 12 at both 95% and 100%).

### Screenshots (this folder)
- `whs8_setup_stroke_{390,320,1280}_{signature,daylight,battery}.png` — new tournament, net stroke play at 95%, "WHS
  recommended" and the one-line explanation.
- `whs8_setup_custom_format_*` — two-person aggregate: "GS2 custom format · not in WHS Appendix C".
- `whs8_locked_{390,1280}_*` — a started event: "95% handicap, locked".
- `whs8_bracket_conflict_*` — committee bracket: "Cards differ: Reed / Cole hole 2" + Resolve.
- `whs8_resolve_sheet_*` — the resolve sheet (both cards, choice of score, reason).
- `whs8_pair_conflict_*` — the pair's own match line.
- `whs8_bracket_resolved_390_signature.png` — after resolving from the sheet.
All surfaces: no horizontal scroll, small text >= 4.5:1, no page errors, Resolve target >= 44 px (ux/whs8_shots.mjs).

## Known limitations / for the owner
- **Shortened match play** (a bracket round shortened to N holes): strokes are allocated over the holes in the match
  by their stroke-index order (the same rule as a 9-hole match), so 4 strokes over holes 1-12 fall on the four
  hardest of those twelve; on the 18-hole table only SI 1-4 holes inside 1-12 would count (2 strokes in fixture F12).
  Recorded as current behaviour in F12; which convention the committee wants is a policy decision, not changed here.
- A foursomes conflict created AFTER the event is official (a committee correction to one partner's card) is not
  re-blocked: corrections are already an audited committee act. The corrected version computes the hole per the
  event's version (whs-2024.2: unscored if the cards then disagree).
- Old SPAs (before their service worker updates) compute the golfer's live match header with the lower-score rule on a
  conflicting foursomes hole; the server, the bracket and officialization use the event's version. Display only.
- A finalize/close refusal lists conflicts on every hole of an undecided match, including holes after the match was
  mathematically closed out (the committee resolves them, or records the result). Deliberately fail-closed.
- Team scrambles keep their existing "cards differ — the lowest counts" committee hint; the team-ball conflict state
  is only wired for foursomes (the brief's scope). Applying it to scrambles would change their scoring rule.
- Ryder Cup (`src/lib/cup.ts foursomesTeamHcp / scrambleTeamHcp`) still uses Math.round; Cup events are a separate
  engine with stored results and were not in this slice.
- The usga.org source could not be fetched (above). docs/GS2_PROGRESS_REGISTER.md was not edited here to keep the
  merge mechanical; register entry suggested: "WHS8 tournament WHS correctness — implemented, test-verified, owner
  acceptance outstanding".

## Release and rollback notes
- Forward-compatible with stored data: existing events keep their version and allowance; nothing is recalculated.
- Rollback to Package 7 code: events locked by this build read as whs-2024.1 (correct PH/match arithmetic); they lose
  team rounding-once and foursomes conflict holding (old lower-score rule), and the stored `fsRes` resolutions are
  ignored. No privacy path is reopened: conflict data is only added to staff and own-pair views, and the spectator
  allowlist is untouched.

## For review (premium bar)
(a) Redundancies / rough edges seen:
- Setup, Team format: the Scoring help still says "Net stroke play at N% of course handicap" for a TEAM event, where
  the team allowances above govern the team boards (the N% applies only to the individual boards kept alongside). It
  reads like a second, conflicting allowance. Pre-existing; suggest "Individual boards: N%".
- Setup, Team allowance inputs at 320: the "Each player [95] %" field wraps the % sign onto its own line.
- Event hero "Round 1 of 2" + "Semis / Final" picker + "SEMI-FINALS NOW" repeat the same round information three
  times on a knockout (pre-existing).
- The bracket cell shows "Not started" while one side has recorded holes (label follows holes with both sides scored).
(b) Render timings (Playwright, local miniflare, warm build, navigation to meaningful content, 36 samples): new
tournament setup 104–203 ms; started event 113–242 ms; committee bracket with conflict 165–299 ms; pair event page
133–246 ms. Nothing over ~300 ms.
