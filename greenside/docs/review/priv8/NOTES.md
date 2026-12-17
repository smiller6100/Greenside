# PRIV8 — public and visitor privacy by explicit allowlist

Status: committed in worktree (PRIV8 content commit; SHA in the follow-up status commit / workstream report); not merged/deployed.
Base: origin/claude/cool-gates-flb7v7 75da8c4 (code cf73318; production 921e9b8 = Package 7).
No new Durable Object classes, no migrations, no storage keys renamed, no new services or recurring cost. No UI change.

## What changed
Before: the public projections removed the fields known to be private. `tourLive.projectState` copied the whole
round state (`{ ...st }`) and deleted `gid`, others' statistics and chat; the event view passed `cfg`, `official`,
`suspended`, `rounds[].gate`, `locks` and anything a later change added straight through to visitors. A new field
on a stored record reached the public by default.

Now every payload a visitor or public spectator can receive is REBUILT from an explicit allowlist schema in one new
module, `worker/publicSchemas.ts` (pure, no imports). A key that is not listed is not sent at any depth (players,
groups, cards, stats, matches, boards, team rows), and a value of the wrong type (an object where a scalar is
listed) is not sent either. Delta messages are narrowed against the SAME schema as the snapshot (`shapeOps`), so a
delta can never carry a field the snapshot forbids.

| Schema | Surface | Call site (one labelled line each, tag PRIV8) |
|---|---|---|
| `ROUND_PUBLIC` | tournament round state for entrants and visitors: round socket snapshot, legacy full frames, every delta, reconnect; `GET /api/round/:code` | `worker/tourLive.ts` `projectState` (end) and `projectOps` (end; null = send a snapshot) |
| `EVENT_PUBLIC` | event view for anyone who is not staff or the private organizer (entrant with own `me`, code holder, anonymous, other facilities' staff); the event spectator socket (snapshots and deltas derive from it) | `worker/tournament.ts` end of `TourEngine.view`; `worker/tournamentRoutes.ts` GET (after the route adds role/owner/ticket); `worker/spectHub.ts` `projectClass` |
| `WATCH_PUBLIC` | spectator link board (HTTP + socket), each clubhouse display board, series board on the link | `worker/tourShare.ts` `publicPayload`; `worker/tourShareRoutes.ts` watch route; `worker/spectHub.ts` |
| `TV_TOUR_PUBLIC` | clubhouse display tournament response | `worker/tourShareRoutes.ts` tv-tour |
| `SERIES_PUBLIC` | series standings for non-staff | `worker/tournamentRoutes.ts` series |

Staff and private-organizer views are not shaped (they are authorized separately and need the full record).

### How the schemas were derived (and checked)
1. Probe: a temporary logger recorded the key-path set of every public payload while 15 worker suites ran
   (t0/t2/t3/t5/t6, P0-TOUR, TOUR4, COURSE-COMP, TOUR7 privacy/formats, SPECT, Integrity3, WS-SV). The schemas were
   written from the types (`src/lib/tournamentApi.ts` `TourView`, `src/lib/golf.ts` `RoundState`, the board/agg/team
   row types) and checked against that set: the only paths not allowed were the intended drops below.
2. Drop log: a second temporary logger printed every key the schemas dropped while the running-app gates
   (tournament, T5, T6, TOUR7 shots, SPECT app, COURSE-COMP app) and five worker suites ran. That caught one real
   omission (team total rows' per-round breakdown `rounds`, used by the T6 board's Total view: `tournament_t6_test`
   failed 6 checks until it was added). After the fix the only dropped keys were the intended ones:
   `rounds[].gate` (276), `locks` (193), `officialLog[].by` (25), `official.by` (23), `playoffs[].by` (1).
Both loggers were removed before commit.

### Fields that no longer reach visitors/entrants (intended)
- `suspended.by`, `rounds[].suspended.by`, `official.by`, `officialLog[].by`, `playoffs[].by`, `cancelled.by`:
  **the organizer's account id**. Before PRIV8 a suspended event sent the suspending organizer's account id to every
  anonymous reader of `GET /api/tournament/:code` (reproduced: `priv8_test` A13 fails on the base build).
- Round state `owner.accountId` (COURSE-COMP private organizer's account id on a private tournament round; the
  client never reads it): only `owner.kind` is public.
- `rounds[].gate` (projection delivery internals: seq, ack, tries, lastErr): read only by the staff Manage tab;
  `rounds[].pending` stays.
- `locks` (organizer's pairing locks): read only by the staff pairing board.
- Series `rows[].show` (already deleted by `maskSeries`).
Added proactively to `ROUND_PUBLIC` although tournament rounds do not carry them today: `courseId`, `courseLayout`,
`nines` (public course-map identity the hole map reads), so a future change that adds them is not silently dropped.

## Tests (worker/priv8_test.mjs, registered; 93 checks)
Real worker in workerd, raw HTTP bodies and raw socket frames:
- **S (pure)**: unknown keys dropped at every depth; type mismatches dropped; `shapeOps` drops forbidden paths and
  narrows values; **parity fuzz**: for 300 random record pairs with random extra/private fields,
  `apply(shape(prev), shapeOps(diff(prev, next))) == shape(next)` for BOTH delta formats (round `diffState`/`applyDelta`
  and spectator `diffJson`/`applyJson` incl. keyed rows): 300/300 each.
- **A audiences**: anonymous, signed-in stranger, entrant, guest pass, manager of ANOTHER facility, staff. Every
  non-staff event view and round GET conforms exactly to its schema; no account ids, session keys, registration ids,
  audit, roster, gate internals, actor ids; `me` only the viewer's own entry; handicap index only the entrant's own;
  names masked per policy; statistics only for the entrant's group; staff still get roster/audit/ids. A12/A13: a
  suspended event shows the reason but never who suspended it.
- **B snapshot vs delta parity**: every round delta op and every spectator delta op conforms to the snapshot schema;
  every snapshot and legacy full frame conforms; after deltas, a reconnect snapshot equals the client's
  delta-maintained copy (visitor and entrant round sockets, anonymous spectator socket); a visitor round socket only
  receives allowed message types (`state`, `delta`, `identified`, `posClear`, `retired`, `pong`).
- **C legacy clients**: the polled anonymous view (ETag, 304 on no change) has exactly the socket's allowlisted
  shape; a polling `GET /api/round` equals the visitor socket's state.
- **D newly added record fields**: through the existing TEST_MODE store seam, fields are injected into the stored
  tournament record (`cfg.internalNotes`, `cfg.course.contactPhone`, `frozen.course.greenkeeperNote`, entries'
  `phone`/`notes`, a new top-level object) and round state (`adminNotes`, players' `email`/`phone`, a new stat key,
  `owner.accountId`). Staff see them (proving they are live); none appears on the anonymous/entrant event view, round
  GET, visitor/entrant/legacy round sockets (incl. reconnect), the event spectator sockets, the watch socket and HTTP,
  or the clubhouse display.
- **E privacy change mid-event**: names full -> initials after the start re-projects the CONNECTED round visitor
  socket and event spectator socket at once; the entrant keeps their group in full.
- **F**: watch socket/HTTP conform to `WATCH_PUBLIC` and match each other; link key refused at another facility's
  path; revoke closes the open socket (`revoked`), HTTP 403, no reconnect; clubhouse display conforms, display key
  refused at another facility, other facility's manager refused; series standings conform.
- **G account switching on one device**: identify as Ava, then another golfer, then signed out, then Ava's pid with
  another golfer's key: circle, statistics and chat follow the verified identity each time; event view and live
  ticket follow the presented account.
- **H cross-facility**: another facility's manager cannot act, mint a link or change privacy through either path;
  the event is unchanged.
- **I**: a code holder's Cup state carries no seat tokens or admin credentials (read-only check).

**Against the base build (75da8c4) the same test fails 25 checks** (A1/A2 x5 audiences: `gate`/`locks` in the
public view; A13 organizer account id; B7/B9/C2; D2 x10: every injected field leaked on every public surface;
E3), and passes 93/93 on this build. Run: `PRIV8_BUNDLE=<bundle> node worker/priv8_test.mjs`.

### Gates (this build)
| Suite | Result |
|---|---|
| `worker/priv8_test.mjs` (new) | 93 / 0 (3 runs incl. the full suite) |
| tour7_live_privacy 68/0, spect_test 78/0, spect_unit 31/0, t0 126/0, t2 86/0, t3 68/0, t5 113/0, t6 96/0, tour4 101/0, coursecomp 105/0, tour7_formats 37/0, integrity3 gate 83/0, ws_sv 43/0, delta_broadcast 34/0, p0_tour 76/0 (one timing failure E3 under load in a 16-way parallel run; 76/0 alone, and it passed in the probe run) | 0 failed |
| ux/spect_app_test 67/0, ux/tournament_t6_test 169/0, ux/tour7_shots 152/0, ux/tournament_test 186/0, ux/tournament_t5_test 120/0, ux/tournament_t3_shots 43/0, ux/p0_tour_shots 39/0, ux/coursecomp_app_test 174/0, ux/integrity3_gate_shots 17/0 | 0 failed |
| Full suite `bash run_all_tests.sh` | **6091 passed, 0 failed, 141 suites** (baseline 5997 / 140; + PRIV8 93) |
| `node ux/premium_audit.mjs --gate` (PA_PORT=8977) | 1775 / 0 (P0 0) |
| `node a2f_a11y.mjs` | 111 / 0, material violations 0 |
Regenerated gate screenshots were reverted; `after_*.png` here are copies from these runs (visitor/entrant round,
watch board, event page; 390 and 1280, signature and daylight; revoked link).

No existing assertion was changed.

## Spectator cost (memo §10) — before/after, measured locally (miniflare/workerd)
`worker/spect_bench.mjs`, 144 golfers / 36 groups, **200 event viewers + 10 link viewers**, same host, sequential
runs (load average 8.7–15). Before = base build 75da8c4, after = this build. JSON in `bench/`.

| live sockets (200 + 10) | before | after |
|---|---|---|
| ack sustained p50 / p95 / p99 | 11 / 83 / 173 ms | 9 / 102 / 196 ms |
| ack burst p50 / p95 / p99 | 579 / 882 / 990 ms | 553 / 871 / 1032 ms |
| ack paced p50 / p95 | 27 / 36 ms | 20 / 30 ms |
| freshness sustained p50 / p95 | 1.14 / 1.98 s | 1.13 / 1.99 s |
| freshness burst p50 / p95 | 5.9 / 9.8 s | 5.7 / 9.7 s |
| freshness paced p50 / p95 | 28 / 834 ms | 40 / 1134 ms |
| DO requests join / sustained / burst / paced / idle / storm / wake | 1255 / 0 / 0 / 0 / 0 / 400 / 4 | 1255 / 0 / 0 / 0 / 0 / 400 / 4 |
| projection CPU in the object (hub projMs, sustained) | 183 ms | 184 ms |
| bytes sent at join (210 snapshots) | 20,970,950 | 20,954,550 (-0.1%: gate/locks gone) |

| legacy polling clients (200 + 10) | before | after |
|---|---|---|
| DO requests sustained / burst / paced / idle | 2098 / 1747 / 2321 / 1106 | 2039 / 1577 / 2310 / 1094 |
| event-view polls in the same phases | 503 / 420 / 561 / 266 | 494 / 380 / 560 / 262 |
| ack sustained p50 / p95 | 17 / 78 ms | 13 / 60 ms |
Reading: request counts, projection CPU and bytes are unchanged (the allowlist pass costs well under 1 ms per
projection); latency differences are within this host's run-to-run noise in both directions (the paced-phase
freshness tail depends on whether the burst's trailing flush lands in the paced window). Request savings come from
SPECT's sockets, unchanged here. No regression attributable to PRIV8.

### Legacy polling and clubhouse display request rates (measured locally, `worker/priv8_display_meas.mjs`)
Per read, 10 reads each, DO requests from the meter (identical before and after PRIV8):
| Read | DO requests / read | bytes / read |
|---|---|---|
| clubhouse display `tv-tour` (2 live events on the display) | 6 | 4,339 |
| clubhouse display pace board `/api/org/:org/tv` | 11 | 2,248 |
| legacy event-page poll, anonymous | 3 | 20,457 (base 20,539) |
| legacy event-page poll, staff | 5 | 45,350 |
| legacy spectator-link poll | 6 | 2,152 |
| legacy event poll answered 304 | 3 | 0 |
The display (`ClubTv.tsx`) reads both endpoints every 30 s while visible: **17 DO requests per 30 s = ~2,040 per
hour per open display, ~49,000 per day if left on around the clock** (about half the Free plan's 100,000/day), plus
1 more per additional live event on the display. Not changed here (outside this slice); recommended follow-up:
move the display's tournament boards onto the SPECT watch socket (0 DO requests per update), and look at the
pace board's 11 requests per read. A legacy link poll costs 6 (the SPECT front checks the key, then the original
route checks it again): could be 4.

## Ryder Cup ("public Cup board")
The Cup has no public board separate from its participants: anyone holding the Cup code receives the Cup state on
the socket and `GET /api/cup/:code` (the code is the private group's key). Credentials live in separate storage keys
(`playerTokens`, `adminToken`) and are not in the state (asserted, I1). Converting the Cup state to an allowlist
projection was NOT done: `worker/CupEvent.ts` is a hotspot under FACSEC8's facility-authorization changes this round,
and the Cup client consumes the whole state. Recommended as a follow-up once FACSEC8 lands (same module, one more
schema).

## Rollback / release notes
- Forward-compatible: no stored data changes; old SPAs read the same field names (only internal staff-only fields
  disappear from non-staff payloads, which the old SPA only reads on staff screens).
- Reverting PRIV8 alone reopens: organizer account ids on suspended events for visitors, and default leakage of any
  future field. Prefer a forward fix (add the field to the schema) over a revert.
- **For other workstreams (WHS8, FACSEC8, anyone adding a public field):** a new field on the event view, round
  state or boards is now invisible to non-staff until it is added to `worker/publicSchemas.ts`. If a golfer/visitor
  screen needs it, add it there (and to `priv8_test.mjs` if it is sensitive). The drop list above is the way to see
  what is being cut.

## Limitations
- Everyday (non-tournament) rounds are unchanged by design (TOUR7): anyone with an everyday round code sees the
  card; their projection is not allowlisted.
- Within the allowlist, values are trusted to be public (e.g. `cfg.course.where`, round codes of later rounds for
  code holders, series `events[].code` for other events in the series); the schema limits which fields, not what a
  permitted free-text field contains (e.g. a suspension `reason` typed by the committee is public by design).
- Chat (`chatMsg`) and GPS (`pos`) frames are not projected by the schema: chat goes to entrants and staff only and
  GPS to verified group members only (existing TOUR7/F1 rules, re-asserted by B11 for visitors).
- The derivation relied on the exercised paths plus the client types; a rarely used public field that no test or
  type covers would now be dropped (fail closed) rather than leaked. The T6 total-row case shows the gates catch it.

## For review (premium bar)
(a) Redundancies seen: the code-holder "Join the outing"/"I'm playing in this event" sheet still opens over the
tournament round leaderboard for visitors (`after_t7_round_visitor_390_signature.png`; pre-existing, TOUR7 noted it).
The clubhouse display issues two requests per refresh (pace + tournaments) that could be one.
(b) Render timings (this build, from the gate runs; navigation to first meaningful content, local, host load ~9-15):
`tour7_shots`: event Manage 254-430 ms (1280 daylight 430, **over 300**), bracket 136-325 ms, spectator link
129-317 ms; `spect_app_test`: watch 390 223 ms, watch 1280 262 ms, event 390 237 ms. The >300 ms samples are the
organizer/desktop event page on a loaded host (pre-existing; TOUR7b analysed it as main-bundle parse). No PRIV8 UI change.
