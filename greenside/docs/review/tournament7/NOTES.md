# TOUR7 — tournament live-round privacy (P0), WHS allowances, foursomes, integrity journeys

Status: TOUR7 d322a16 (merged into dev as part of a9846b4). TOUR7b follow-up: see the TOUR7b section; committed in worktree (branch tour7b) TOUR7B_SHA; not merged/deployed.
Tournaments remain test-environment gated. No new Durable Object classes, no migrations, no new storage keys renamed.

## TOUR7b — premium-bar follow-up (on dev a9846b4)
1. **P0 PREMIUM_AUDIT #6 fixed: event tabs overflow at 320 and 1.3x text.** The strip is a size container; tabs
   shrink (`min-width: 0`), and when the strip is narrower than 330 px they stack the icon over a 12.5 px label (48 px
   tall). Verified: `premium_audit --only=tour_event` (all 10 combos incl. 320 and 390 x1.3) 50/0, and new
   `tour7_shots` checks "tab strip fits" at 320, 375, landscape, large text, 390 x1.3 and 320 as organizer (three
   tabs). The `tour_event` entry is removed from `KNOWN_P0` in `ux/premium_audit.mjs`, so the gate now protects it.
2. **Visitors get no chat button** on a tournament round (the server never sends them chat). Golfers in the field
   and the round admin keep it. `Round.tsx`, one labelled line.
3. **Unstarted golfers sort last.** `computeStandings` (shared leaderboard, everyday and tournament rounds) lists
   golfers on Thru 0 after everyone who has started; before, a 0 to par before the first hole sat above +1.
4. **Compact "You're in" card while the golfer can play**: one summary line (position when there is one, group,
   starting hole, round, handicap), the match line, the Resume/Start button, then "Details" (44 px, `aria-expanded`)
   revealing the fact tiles, partners, name consent and Withdraw (the team line stays visible). Pre-start, waitlist, official and
   withdrawn states are unchanged (full card). At 390 the bracket now starts above the fold (asserted).
5. **Event page performance** (profiled with the Chrome CPU profiler at 4x CPU, the audit's mobile profile):
   - The page makes one API call (13–29 ms). The tournament screens' own render is small; the largest single
     JS function on first render was `fmtWhen` (44 ms self at 4x), which built a new Intl formatter on every call:
     now one cached formatter each (same text). The remaining cost of that function is the one-time Intl
     initialisation.
   - The organizer tools (`TourManage` + `TourSetup` with the pairing/share/bracket-setup sheets) are now a lazy
     chunk: golfers, code holders and every other page no longer download or parse them. Main bundle
     1,255,822 -> 1,181,792 bytes (-74 KB); JS loaded on a golfer's event page 1226 -> 1154 kB. Staff prefetch the
     chunk when the event identifies them as staff (offline caveat below).
   - Numbers, same machine, 7 runs each, median time to content at 4x CPU (golfer bracket / entrant home /
     organizer Manage): run A before 392 / 380 / 472 ms, after 417 / 477 / 578 ms; run B (order reversed) after
     462 / 481 / 610 ms, before 481 / 530 / 642 ms. The machine's load average was ~8 throughout, so the
     differences are within noise in both directions; I do not claim a measured time saving. `premium_audit`
     timing for `tour_event` (organizer, 3 pairs): before 581 / 457 / 364 ms, after 568 / 560 / 426 ms; long tasks
     before 3/2/1 (max 144/82/72 ms), after 1/1/1 (max 111/100/59 ms).
   - The earlier 590–820 ms figure (TOUR7 NOTES) included a fixed 400 ms settle inside my harness's measured
     span; `tour7_shots` now stops the clock at first meaningful content (cold load, unthrottled): event page
     262–357 ms, bracket 216–316 ms, round 126–264 ms.
   - What remains is app-wide: parsing/compiling the 1.18 MB main bundle ("(program)" time dominates the profile).
     Further route-level code splitting is outside the tournament screens.
6. "Join the outing" sheet for code holders on a tournament round: left for OWNER5-HOLE as instructed.

TOUR7b tests: full suite 5534 passed / 0 failed, 132 suites. (The first full run had one failure in
`b1_scoring_sync_test` "the score is in broadcast state", an everyday round whose ack raced the broadcast frame; it
passed 5/5 alone and in the full re-run. TOUR7b changed no worker code.) Gates: tournament_test 186/0,
tournament_t5 120/0, tournament_t6 169/0, tournament_t3_shots 43/0, p0_tour_shots 39/0, tour7_shots 152/0,
coursecomp_app 174/0, `premium_audit --gate` 1775/0 (with #6 no longer in KNOWN_P0); `premium_audit
--only=tour_event` (full matrix incl. 1.3x) 50/0.

Corrected test: `ux/tournament_t5_test.mjs` set the name consent straight from the live entry card; on a live
event it now sits behind "Details", so the test opens it first (one labelled line).

Limitations: a staff member who has never opened an event while online has no cached Manage chunk offline (the
service worker caches assets at runtime); golfers' paths are unaffected.

## What changed (by brief item)

### 1. P0 — tournament live privacy (raw wire)
Before: a tournament round's `GolfRound` sent the full round state (every golfer's full name, registration id,
putts/statistics, chat) to any socket the moment it connected, before any golfer identified; `RoundBroadcaster`
then sent one shared full frame / delta to everyone. Anyone holding the event code could read everything.

Now (tournament rounds only — `state.tournament`, round 1 and every later child round):
- **Nothing before identify.** A socket that has not identified receives no state frame, no snapshot (snapshot
  requests and `hello` are answered with nothing), on legacy and delta connections alike.
- **Per-audience projection** (`worker/tourLive.ts`, new): every frame is built for the socket's audience:
  - *staff* (coordinator socket, admin token): the raw state;
  - *entrant* (verified pid + current session key, active entry, not withdrawn/removed): full names for their circle
    (own group, pair partner, team), others per the organizer's name policy (consent / initials / full); statistics
    only for their own group; chat only for entrants;
  - *visitor* (code holder, guest, failed or no credentials): names per policy, no registration ids (`gid`), no
    statistics, no chat; scores stay (the event page already shows them).
- **Deltas** are computed once and narrowed per audience (`roundDelta.ts` `flushProjected`); a socket whose
  audience changes (identify, account switch, sign-out, key rotation/revocation, withdrawal, consent or name-policy
  change) gets a fresh projected snapshot (`rebind` / `reproject`), never a stale wider one.
- **Policy changes re-project open sockets**: the tournament record's `priv` (mode, consent list, circle links,
  `off` list) is recomputed on every `TourEngine.save` and carried to child rounds in the parent projection.
- **HTTP** `GET /api/round/:code` for a tournament round applies the same projection (staff raw; entrant/visitor
  projected; statistics only for the caller's group mates).
- Revoked/rotated session keys downgrade the socket to visitor at once (`invalidateCred`, `identLive`).
- Roster selection and group scoring are unchanged (asserted: authorized group scoring works; another group's card
  is refused).
- `worker/tourLive.ts` keeps its own copy of `initialsOf` (same rule as `src/lib/tourT6.ts`) so GolfRound's import graph
  stays free of client modules that use extensionless imports (the `stage_a_gps` suite loads GolfRound under
  `node --experimental-strip-types`).
- Spectator links (`tourShare.ts`): already name-policy aware; fixed a pre-existing bug where pair sides in a pairs
  bracket rendered as "—" (side ids were not resolved through `sideName`).
- **Everyday rounds are unchanged** and still send the full state on connect (by design: everyday rounds are shared
  by link among the people playing; there is no name policy). Equally "leaky" in the sense that anyone with the
  round code sees the card — noted for the owner, not changed (brief scoped to tournaments).

### 2. WHS allowances and calculation order
- New `src/lib/whs.ts`: the allowance table, `roundWHS` (.5 away from zero, plus handicaps included), unrounded Course
  Handicap (`courseHandicapU`, 18-hole and 9-hole tees), `playingFrom`, `strokesOffLowest`, `teamHandicapU`.
- Table (USGA Rules of Handicapping, Appendix C). **The usga.org pages could not be fetched from this environment
  (blocked by the network policy, HTTP 403)**; values are the brief's verified list:

  | Format | Allowance | In Appendix C |
  |---|---|---|
  | Individual stroke play | 95% | yes |
  | Singles match play | 100% (difference) | yes |
  | Four-ball stroke play | 85% | yes |
  | Four-ball match play | 90%, strokes off the lowest | yes |
  | Foursomes | 50% of combined team Course Handicap | yes |
  | Scramble, 2 players | 35% low / 15% high | yes |
  | Scramble, 4 players | 25 / 20 / 15 / 10% | yes |
  | All four scores count | 100% | yes |
  | Two-person aggregate | 95% | **no** — labelled in setup as a configurable GS2 committee default |

- Calculation order (version `whs-2024.1`): allowance applies to the **unrounded** Course Handicap; Playing
  Handicap rounded once (Rule 6.2a). Four-ball match: 90% of each unrounded value, strokes off the lowest, rounded
  once at the end (`pairMatchFromCards` replaced by `matchFromSides` for current events). Foursomes: 50% x (CHu_a +
  CHu_b) per side, the higher side receives the rounded difference.
- **Versioning / locked events**: the freeze stores `frozen.calc = "whs-2024.1"` and each player's unrounded `chu`.
  An event frozen before TOUR7 has no `calc` and reads as `legacy`: every later Playing Handicap (late entry, later
  rounds, `setHcp`) and every match computation for it keeps the old arithmetic exactly. Finalized/locked events are
  never silently recalculated (asserted in `tour7_formats_test.mjs`, legacy fixture).
- Worked-example fixtures (`worker/tour7_whs_test.mjs`, pure, 44): plus handicaps (+2.5 -> +3), nine-hole tees,
  four-ball stroke and match, foursomes, different tees in one match, extra holes, custom allowances, full vs
  shortened rounds, the legacy path unchanged.

### 3. Foursomes, concessions/corrections, multi-round, spectator/clubhouse
- **Foursomes match-play knockout** (alternate shot): setup option ("Foursomes — alternate shot", 50% of combined),
  pairs formed and seeded as units, bracket and spectator pairs bracket, live match status in the golfer's header.
  The side's ball is the lowest score recorded on either partner's card for a hole.
- Explainer above the bracket now names each pairs format's own rule (it said "Holes are won on each golfer's own
  card" for every format, wrong for better ball and foursomes).
- Integrity journeys (`worker/tour7_formats_test.mjs`, 37): two-round foursomes knockout to a champion; concession,
  withdrawal of a concession, committee override and clearing a decision with a reason; corrections after the event
  is official (new official version, audit, idempotent replay, putts/strokes guard); late handicap change on a
  locked event (legacy event keeps legacy arithmetic); spectator pairs link create/revoke.

## Tests and evidence
| Suite | Result |
|---|---|
| `worker/tour7_live_privacy_test.mjs` (new, raw socket frames + raw HTTP bodies; A–K) | 68 / 0 (3 consecutive runs) |
| `worker/tour7_whs_test.mjs` (new, pure worked examples) | 44 / 0 |
| `worker/tour7_formats_test.mjs` (new) | 37 / 0 |
| `ux/tour7_shots.mjs` (new; screenshots + timings; not in run_all, like the other ux scripts) | 119 / 0 |
| Gates: tournament_test 186/0, tournament_t5_test 120/0, tournament_t6_test 169/0, tournament_t3_shots 43/0, p0_tour_shots 39/0, integrity3_gate_shots 17/0 | all 0 failed |
| Full suite `bash run_all_tests.sh` (incl. P0-TOUR 76/0, T6 worker 96/0, TOUR4 suites, SV2 84/0, delta bench 14/0) | 5316 passed / 0 failed, 129 suites (baseline 5164 / 126) |

Failure injection covered by the privacy suite: forged session key, golfer id with no key, rotated key (re-play from another device),
withdrawn golfer, golfer removed by the organizer (credential revoked), account switch on one socket, sign-out to visitor,
consent on/off and policy change while sockets are open, a lost delta (bench gap repair), reconnect storm.

### Corrected test assertions (they validated the defective behaviour)
- `worker/t0_tournament_test.mjs` (two reads): read other golfers' statistics through an anonymous
  `GET /api/round/CODE`; code holders no longer receive them. Now read as the organizer (staff).
- `worker/ws_sv2_corrections_test.mjs` (tournament section): read putts through an anonymous round GET; same reason.
  The tournament section now reads as the organizer; everyday/outing/league sections unchanged.
- `worker/delta_largefield_bench.mjs`: spectator sockets never identified (they relied on the full state being sent on
  connect) and compared every socket with the raw state. Spectators now identify as visitors (`pid: ""`) and
  re-identify after the reconnect storm; equality is asserted on players (ids, order), scores and score revisions —
  the projection itself is asserted in the privacy suite. Bench 14 / 0. Storm snapshot latency now includes the
  identify round trip: p50 335 / p95 491 / max 501 ms for 76 sockets (previous runs 151–339 / 226–521).
  Sustained spectator update p50 21 / p95 307 ms; burst p50 751 / p95 1217 ms (within the bench thresholds;
  earlier runs on this machine ranged widely, see docs/review/delta/NOTES.md).

### Screenshots (this folder)
- `t7_setup_foursomes_{390,1280}_{signature,daylight,battery}.png` — setup sheet, Foursomes selected, "50% of combined".
- `t7_bracket_foursomes_{390,1280}_{signature,daylight,battery}.png`, `_320`, `_375`, `_landscape`,
  `_390_largetext` — golfer's event page with the foursomes bracket.
- `t7_spectator_pairs_*` — spectator link: pairs by initials (consent default), no code.
- `t7_round_entrant_{390,1280}_{signature,daylight}.png` — entrant's Round screen: own group by name.
- `t7_round_visitor_{390,1280}_{signature,daylight}.png` — code holder on the round: initials only.
All checks: no horizontal scroll, small text >= 4.5:1, no page errors.

## Known limitations / for the owner
- Singles match uses each golfer's rounded Playing Handicap and their difference (Appendix C singles wording);
  four-ball and foursomes use unrounded differences as the brief specified. Confirm this split is wanted.
- Nine-hole tees: the 9-hole Playing Handicap is computed from the 9-hole Course Handicap and stored doubled as an
  18-hole equivalent (existing storage shape); display of a "9-hole PH" is unchanged.
- Team stroke formats (`teamStrokes`, untouched pre-existing code) now receive unrounded Course Handicaps for current
  events, but still round with `Math.round` (a negative .5 rounds toward zero, not away) and scrambles round to one
  decimal before the final rounding. Changing it would alter legacy events, so it is left and flagged.
- Individual stroke-play default allowance stays 100% (existing default, with "WHS recommends 95%" guidance); not
  changed silently for existing configurations.
- A coordinator (staff) socket is only reachable with the round's admin token; organizers watching live use the
  event page (HTTP), which is staff-aware.
- A session key deleted directly in storage (not through `invalidateCred`) is noticed on that socket's next message,
  not instantly.
- Foursomes: if both partners record different scores for a hole, the lower counts; the UI does not yet flag the
  disagreement to the pair (team scrambles have `conflicts`; foursomes reuse would be the natural next step).
- Everyday rounds unchanged (see above).
- Not built: course-managed tournament ownership (COURSE-COMP workstream).

## For review (premium bar)
(a) Redundancies / rough edges seen while walking the app:
- A code holder opening a tournament round (`#/r/CODE`) is shown the everyday "Join the outing" sheet (name +
  handicap + "Join Group 1") over the leaderboard. Tournament entry is by registration; that sheet should not be
  offered on a tournament round (pre-existing; `Round.tsx` hotspot, not changed here).
- The visitor's round view still shows the chat button although chat is never sent to visitors.
- The visitor leaderboard lists golfers with no scores ("Thru 0", "—") above golfers at +1.
- Event page (golfer) at 390: the "You're in" card is long (tee time, group, round, handicap, match line, concede,
  playing-with, resume, consent, withdraw) before the leaderboard — the bracket starts below the fold.
- Final column of a two-round bracket shows bare "—" placeholders before semis finish.
(b) Render timings (navigation to first meaningful content, Playwright, local miniflare, ms):
- Event page + Manage tab (organizer): 591–769 — **slow (> 300 ms)**.
- Event page + Leaderboard bracket (golfer): 624–821 — **slow (> 300 ms)**.
- Event home (entrant): 594–679 — **slow (> 300 ms)**.
- Spectator link: 122–332 (one sample over 300).
- Round screen, entrant: 194–307; visitor: 163–412 (two samples over 300, includes identify round trip).
The event page cost is the event view fetch plus several tab data fetches on first paint (pre-existing).
