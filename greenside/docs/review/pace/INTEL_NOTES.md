# Workstream F: Course intelligence (pace measurement, GPS correctness, clubhouse privacy, reporting)

> **Deployment status (reconciled 2026-12-16 against git + GitHub Actions; see `docs/GS2_DEPLOY_ROLLBACK.md`):** merged into `claude/cool-gates-flb7v7` and **deployed to production as `02dd0e4`** (dev `82ddc77`, Actions run 49799894376, success). It remains in production through every later promotion (current production `0c42f26`). Deployment is not independent review or physical acceptance: unless a row below says otherwise, those states are still open.

Status vocabulary (7 states): Not started / Designed / In progress / Implemented / Verified (tests) /
Verified (running app) / Owner accepted. Nothing here is Owner accepted. (When written nothing had been pushed or deployed; it has since been deployed, see above.)

## Requirements

| ID | Requirement | Status | Evidence |
|---|---|---|---|
| F-A1 | Server records per-group progression from score submissions: first score (`s`) and hole completion (`c`, when every current member has a score) per hole number, server receipt time. Legacy `score` and durable `op` paths, team scores | Verified (tests) | `p5_intel_routes_test` (legacy, op, two-player completion, correction does not rewrite time) |
| F-A2 | Server records consented GPS arrival per hole (`gf`/`gl`) only for accurate (50 m or better), in-layout, current fixes | Verified (tests) | routes test: accurate stamps, 180 m not recorded, hole outside layout not recorded |
| F-A3 | Derived timeline: scheduled tee, actual start (GPS on first tee in the tee window), hole arrival, completion, finish, per-hole duration. Batch-entered scores (completions within 90 s) are not timing | Verified (tests) | `p5_intel_test` measured-pace block |
| F-A4 | Measured pace when the last completed hole has a real stamp; estimate otherwise; late start anchors pace and is reported separately; unknown stays unknown | Verified (tests), Verified (running app) | unit tests; ranger row shows the basis ("Estimated (mid-hole assumption)") |
| F-A5 | Playing vs waiting time | Implemented (reports only, conservative) | see limitations |
| F-B1 | GPS evidence rules: fix time, freshness (45 s), accuracy, future-dated, hole in layout; device-reported fix age refused server-side when older than 60 s | Verified (tests) | unit `gpsHoleOf`; routes test stale-age fix refused |
| F-B2 | A stale or inconsistent GPS hole is never the current position (behind the scorecard, more than 4 holes ahead, off route). Clubhouse staff board used a 15-minute window; now 45 s and the shared computation | Verified (tests) | unit tests; `Clubhouse.tsx` now uses `computeField` |
| F-B3 | Real hole identity: scores/GPS keyed by hole number, pace walks positions, back-nine rounds (10..18), 27-hole combos by physical id (`<nine>:<n>`), split tees, shotgun and double shotgun, start labels resolved against hole numbers | Verified (tests) | unit identity + cross-layout spacing block; routes test runs a back-nine round |
| F-B4 | Stable course/layout identity (`facilityKey` from coordinates, `layout.key` from nines / numbers) | Implemented | unit tests check keys |
| F-C1 | Queue attribution: held-up links, front-of-queue (root), propagation order upstream to downstream; only the front group can be the cause; front on pace = congestion with no cause; closed shotgun loop = no cause | Verified (tests) | unit attribution block |
| F-C2 | Confidence: confirmed (measured + observed) / suspected (estimated) / none; staff wording reflects it; held-up slow groups are labelled "Held up by ... not the cause" and listed after free-running slow groups | Verified (running app) | ux test asserts "Likely cause ... confirm on course", never "Confirmed" without evidence, Group 3 held-up label |
| F-D1 | Tracking numbers assigned server-side (Organization DO `tvreg`), on first appearance, random from the free 101..998 pool (no tee-order leak), never reused while live (36 h after last seen), 4 digits if exhausted | Verified (tests), Verified (running app) | unit registry block; routes + ux: numbers unchanged when a group joins |
| F-D2 | Public TV endpoint `GET /api/org/:org/tv` returns only {club, updatedAt, targetMin18, onPace, behind, rows[{no, hole, thru, status, pace}], notes}; built at the server boundary | Verified (tests), Verified (running app) | adversarial checks in routes test (staff and display key) and ux test (payload the page fetched) |
| F-D3 | Clubhouse board renders that payload only; staff views keep real groups + "TV #" | Verified (running app) | ux test |
| F-D4 | Display link for a clubhouse TV without staff sign-in: key minted by the Worker, shown once, only SHA-256 stored, rotate revokes, turn off revokes, other club's key refused, rate-limited (30/min/IP) | Verified (tests), Verified (running app) | routes test lifecycle; ux test opens `#/tv/<org>/<key>` in a clean browser |
| F-E1 | Staff Reports view (Course management, Reports): coverage/confidence banner, median round, playing/waiting, group spacing, ranger contacts, hole-by-hole, recurring bottlenecks, round-time and waiting distributions, outings list | Verified (running app) | `desktop_1280_reports.png`; contrast checked in all three appearances |
| F-E2 | Ranger intervention effectiveness (pace lost per hole, 3 holes before vs after a contact) | Verified (tests) | unit report block |
| F-E3 | Leagues / tournaments feed reports | Designed | same `FieldRound` input; not wired |

## Data model changes (all additive; no new DO class, no migration, no renamed key)

- GolfRound storage `prog:<group>` = `{ h: { "<holeNum>": { s?, c?, gf?, gl? } }, first?, upd? }`. Written on its own
  small promise chain after the scoring write lock is released. Recorded for outings only. Cleared on sandbox
  retirement (added to the `reset-outing` prefix list). Read by the Worker via the internal `/progress` path
  (not forwarded by the public round route; asserted 404).
- GolfRound `pos` message accepts optional `age` (ms, device clock); `useRound.sendPos` gains an optional
  `fixTs` argument. **Round.tsx does not pass it yet** (owned by another workstream): one-line follow-up
  `sendPos(me, c.lat, c.lng, c.acc, holeNumRef.current, c.ts)`.
- GolfRound TEST_MODE-only seam `__test_prog` (seed historical hole times for report tests; inert in production).
- Organization storage: `tvreg` (tracking registry), `tvkey` ({hash, at, by}). New DO paths: `/tv-assign`,
  `/tv-key-check` (Worker-internal), `/tv-key` (runBoard), `/ranger-audit` (view). `/get` adds `tvDisplay`.
- Worker routes: `GET /api/org/:org/tv`, `POST /api/org/:org/tv-key`, `GET /api/org/:org/reports?days=`.
  Board response adds `tv` (key `<code>:<group>` to number), `tvDisplay`, per-round `progress`.
- Client key format for board groups changed from `<code><group>` to `<code>:<group>` (internal only).

## Files

- `src/lib/pace.ts` (rewritten, backward compatible), `src/lib/paceField.ts` (new), `src/lib/paceReport.ts` (new)
- `worker/GolfRound.ts`, `worker/Organization.ts`, `worker/index.ts`
- `src/screens/CourseMgmt.tsx`, `src/screens/Clubhouse.tsx`, `src/screens/ClubTv.tsx` (new), `src/App.tsx` (one route)
- `src/components/PaceTvBoard.tsx`, `src/components/PaceReports.tsx` (new), `src/lib/org.ts`, `src/lib/useRound.ts`
- `src/styles.css` (appended block at end)
- Tests: `worker/p5_intel_test.mjs`, `worker/p5_intel_routes_test.mjs`, `worker/_intel_entry.ts` (new);
  `ux/p5_pace_test.mjs` (extended); `run_all_tests.sh` (two suites + bundle)

## Limitations (honest)

1. The GPS hole is the hole the golfer has open in the app, not a geofenced hole. It is validated (fresh,
   accurate, on route, not behind the scorecard, not far ahead) but it is still device-reported. Geofencing
   against hole geometry was not done (would need the stored hole map per layout; no new map extraction).
2. Hole completion is the time the last member's score reached the server. Groups that score at the next tee
   shift every time by roughly one walk; groups that batch-enter produce no timing at all (reported as such).
3. Waiting time is conservative: only time over the hole allowance while a group finished within 3 minutes
   of the group in front. Tee-box waits on a hole played under allowance are not counted. Same-event only.
4. Actual start needs a GPS report on the starting hole inside the tee window; without one, pace anchors on
   the scheduled tee.
5. Reports fan out to at most 40 outings per request and the ranger audit trail is capped at 500 entries.
6. Tracking registry is per organization; two clubs' TVs can show the same number (they are different boards).
7. The public TV payload includes the club's display name (needed for the header); nothing about golfers.
8. Leagues and Cup rounds do not record progression yet (outings only).
9. `Round.tsx` does not yet send the fix age; server accepts fixes without it (as before) and the board still
   applies its own 45 s freshness rule.

## Owner acceptance items

- Accept the TV payload contents (club name + tracking no. / hole / thru / pace / delay-hole notes).
- Accept random (not sequential) tracking numbers and the 36-hour reservation window.
- Accept the display-link model (unsigned link with a revocable key) for clubhouse TVs.
- Accept staff wording: "Confirmed" (measured), "Likely cause ... confirm on course" (estimated), "Congestion ...
  no single group is the cause", "Held up by ... not the cause".
- Accept conservative waiting-time definition and batch-entry exclusion in reports.
- Confirm the Round.tsx follow-up (send fix age) with the hole-view workstream.

## Screenshots (docs/review/pace/)

`desktop_1280_ranger.png` (attribution + basis), `desktop_1280_live_callout.png`, `desktop_1280_clubhouse.png`
(board from the public payload + display link panel), `tv_1920_display_link.png` (standalone TV, not signed
in), `desktop_1280_reports.png`, `mobile_390_signature_ranger.png`.

Also fixed while verifying (systemic, inside this area): the golfer-app global `.primary` and `.num` styles
leaked into course-management ranger buttons and stat tiles (button stretched across the row and squeezed
group details into a one-word column; stat numbers boxed and wrapped). Scoped overrides appended in styles.css.

---

# Phase 2 (F2): progression beyond outings, provenance, layout identity, TV robustness, reports

All storage changes are additive. There are no new DO classes, no migrations and no paid services. GSS Test
Golf Club sandbox isolation is preserved: a round's env must equal the org's env, and Ryder Cups (prod-only)
are refused for sandbox orgs. Small edits in files owned by other workstreams are labelled for merging:
`[F2 pace-attach]` in `worker/GolfRound.ts` and `[F2 cup-pace]` in `worker/CupEvent.ts` (progression
recording only).

## Status (7-state)

| Item | State |
|---|---|
| Progression: outings (unchanged) and tournaments (org-owned `tournament` events) | Implemented and tested (backend + running app) |
| Progression: managed everyday groups (two-sided consent share) | Implemented and tested (backend); golfer entry point is the share link only |
| Progression: leagues (labelled League after a verified league submission) | Implemented and tested (backend) |
| Progression: Ryder Cup matches (commissioner share; per-match stamps) | Implemented and tested (backend) |
| Source labels on Live Course, Clubhouse/TV and Reports, with source filters | Implemented and tested |
| Provenance (measured GPS / app hole / score time / est. position / est. wait); missing GPS ts never fresh | Implemented and tested; all board consumers audited (CourseMgmt, Clubhouse, server field) |
| Stable layout identity (physical hole ids, 27-hole combos, facility clustering) | Implemented and tested (unit) |
| TV: active groups keep their number; 36 h only after inactivity; 900-key exhaustion; rotation; concurrency | Implemented and tested |
| Display-key protection (no key in logs/URLs, constant-time compare, rate limit) | Implemented and tested |
| Reports: playing/waiting/spacing/bottlenecks/ranger/distributions/coverage + scoring by hole | Implemented and tested (running app screenshot) |
| Round.tsx / Cup.tsx in-round "Share with the club" button | Deferred (owned by the UX workstream) |

## Consent model (shared rounds)

Two sides must agree, and both are re-verified on every board, TV and report read:
1. The club opts in. Settings has an "Accept shared rounds" checkbox (`paceOpen`), which is off by default.
2. The host (round admin token) or the Cup commissioner (admin token) shares from `#/pace-share/<orgId>`.
   The consent record lives in the round's or Cup's own DO (`paceAttach {orgId, src, ref, at}`). The org
   keeps only a code list (`paceLinks`, cap 300).

Withdrawing consent deletes every progression stamp. So does moving the share to another club. Staff can
remove a shared round. Outings and retired rounds are refused. Shared rounds give the club score
submission times only: no names, ids, scores or GPS positions (`paceOnlyState`). The GPS hole stamps stay
outing-only.

## Data model changes (additive)

- GolfRound storage:
  - `paceAttach`;
  - `prog:<group>` is now also written for attached casual and league rounds (ungrouped players use group "—").
- CupEvent storage:
  - `paceAttach`;
  - `cprog:<matchId>` = `{h:{<position+1>:{s,c}}}`. c is set when every slot has scored (team-ball: A/B slots).
- Organization storage:
  - `paceLinks [{code, kind:"round"|"cup", at}]` and `paceOpen`;
  - TV registry entries gain `act` (last activity), merged before pruning;
  - `/tv-key-check` compares in constant time and returns tournaments plus links.
- RateLimit DO: read-only `/peek` path (`rateOver`).
- Routes:
  - `POST /api/(round|cup)/:code/pace-share`, rate-limited 20/10 min/IP;
  - `GET /api/org/:org/pace-share-info`, 30/min;
  - `POST /api/org/:org/pace-links` (staff remove);
  - `GET /api/org/:org/pace-report?src=`;
  - the TV route rate-limits wrong keys at 10/10 min/IP (429) and ignores keys passed in a query string.
- Payloads:
  - TvRow gains `kind` and `est`;
  - board rounds gain `src`, `facility` and `paceOnly`, plus `paceOpen` and `paceLinks`;
  - the report gains `sources`, `coverage.bySource`, `provenance`, `facilities`, facility-keyed holes and
    bottlenecks, event `src`/`srcLabel`, and a `scoring` block.
- Pace engine:
  - with no tee time, the anchor is the first-hole completion minus the hole-1 allowance (`first-hole`);
  - with neither, the status is unknown;
  - estimates are prefixed "~" on staff and TV surfaces and never called measured.

## Scoring stats (reports)

Average score versus par by hole, per facility and layout. Eligible cards only:
- individual gross scores;
- cards with at least half the holes.

Excluded:
- scramble, team-score groups and Cup team-ball formats;
- holes with fewer than 3 cards, which are withheld ("Fewer than 3 cards").

## Tests

| Suite | Result |
|---|---|
| `worker/p5_intel_test.mjs` (unit: provenance, freshness, TV lifetime, facilities, Cup adapter, privacy, reports, scoring) | 117 passed, 0 failed |
| `worker/p5_intel_routes_test.mjs` | 39 passed, 0 failed |
| `worker/p5_intel2_routes_test.mjs` (new, full worker: consent both sides, sanitising, withdrawal, staff remove, org move, league label, Cup share/record/unshare, tournament, sandbox refusal, parallel polls, rotation, no key echo, rate limit) | 51 passed, 0 failed |
| `worker/p5_pace_test.mjs` | 57 passed, 0 failed |
| `ux/p5_pace_test.mjs` (running app, 3 appearance modes; now also contrast-checks the source filter and provenance note) | 79 passed, 0 failed |
| `bash run_all_tests.sh` | 2743 passed, 0 failed, 81 suites green (baseline before F2: 2605 / 78) |

## Limitations (phase 2)

1. The GPS hole is still device-reported, not geofenced (limitation 1 above stands).
2. Shared everyday, league and Cup rounds contribute score submission times only. They have no GPS
   arrivals, so the starting time on hole 1 is less precise.
3. A shared round without a tee time gets hole times but no round time. Its pace anchors on the hole-1
   completion minus the hole-1 allowance. If hole 1 was batch-entered, pace is unknown.
4. A group suspended (no activity) for more than 36 h loses its tracking number and gets a new one on return.
5. The host consents for the whole group. Individual golfers in a shared round are not asked separately;
   no names, scores or positions reach the club.
6. There is no in-round share button in Round.tsx or Cup.tsx (owned by other workstreams). Golfers reach
   the share screen from the club's link (`#/pace-share/<orgId>`, shown in course Settings).
7. A round is labelled League only after a verified league submission. Before that it shows as an
   everyday group.
8. Facility clustering (800 m or the same normalised course name) can merge two distinct courses that sit
   very close together and share a name.
9. Phase-1 limitation 8 (leagues and Cups do not record progression) is resolved.

## Owner acceptance items (phase 2)

- Accept the two-sided consent model (the club opts in, then the host or commissioner shares), with
  host-level consent for the group.
- Accept that shared rounds expose only score timing (no names, scores or GPS) to the club.
- Accept the source labels: Outing, Tournament, League, Ryder Cup, Everyday group.
- Accept the "~" estimate marker and the provenance wording on staff and TV surfaces.
- Accept the scoring-stats eligibility rules and the 3-card suppression threshold.
- Agree with the UX workstream where the in-round share entry point goes in Round.tsx and Cup.tsx.

Screenshot: `desktop_1280_reports.png` (source filters, provenance note, events by source, scoring by hole),
regenerated by `ux/p5_pace_test.mjs`.
Fixed during the screenshot review: the active source-filter chip had light text on a light chip in
Signature mode. It now uses the shared active-selection tokens (`--primary` / `--on-primary`) and is
contrast-checked in all three appearance modes.
