# Workstream F: Course intelligence (pace measurement, GPS correctness, clubhouse privacy, reporting)

Status vocabulary (7 states): Not started / Designed / In progress / Implemented / Verified (tests) /
Verified (running app) / Owner accepted. Nothing here is Owner accepted. Nothing has been pushed or deployed.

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
