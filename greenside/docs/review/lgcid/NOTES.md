# LGCID: league readiness semantics, and the admin claimmap interface (with consent-withdrawal tests)

Base: `claude/cool-gates-flb7v7` @ `aff8c17`.
Status: committed in worktree 12ef8fd (code + evidence; this status line is in the follow-up docs commit); not merged/deployed, not pushed
No new DO classes. No migrations: one plain storage key is extended (GolfRound `devSync`) and one in-DO table is added
(CourseCatalog `mapaudit`, `CREATE TABLE IF NOT EXISTS`). No paid services, no emojis. Nothing here is owner accepted.

## Part 1. League readiness: confirmed vs known unsynced vs unknown

### The finding
WS-LG refused a golfer when another phone **reported** unsynced scores. The gap: a phone that never reported (an older
app, or offline since it scored) and a phone whose report had expired (12 h; the entry was then **deleted**) both
looked exactly like a phone with an empty outbox. The server called the card ready because nothing said otherwise.

### Model (`src/lib/leagueReadiness.ts`, pure; `worker/roundSync.ts`)
Readiness now has three sync states, plus the two card states that come first:

| State | Meaning | Filing |
|---|---|---|
| `conflict` | two phones disagree on a score | refused; never overridable |
| `incomplete` | a hole has no score on the server card | refused; admin override `incomplete` (reason, audited) |
| `unsynced` | a phone **reported** scores the round hasn't accepted | refused; admin override `unsynced` (reason, audited) |
| `unknown` | cards complete on the server, but an expected phone hasn't checked in recently | refused until acknowledged: `unverified` (any filer; admin needs a reason), audited as `readiness.unverified` |
| `confirmed` | cards complete, no conflict, every expected phone checked in clean | filed |

The filed card records `sync: "confirmed" | "unverified" | "override"`. The week history shows
"Filed while a phone hadn't checked in" for `readiness.unverified`.

**Device identity.** The device id is `localStorage gs:deviceId`:
- It is a random UUID made on first use, one per install. It is not personal data.
- It is sent with `identify`, which ties it to the seat (player id or host).
- It is also sent as the `scorer` tag on every op, and with every `syncReport`.
- A socket is bound to the first id it presents. A report naming another id is ignored.
- Device ids never leave GolfRound. `/league-verify`, the League DO and the app see only labels such as
  "Ben Ross's phone", "the host's phone" or "a phone".

**Expected devices.** A device is expected if it:
- identified as a player or the host ("joined"), or
- had a score op accepted ("scored").

A spectator socket that never identifies and never scores is not expected. A device that ever scored and hasn't
reported recently is **unknown**, never clean.

**Which golfers a device can affect:**
- Casual round: every golfer, because anyone may score anyone.
- The host: every golfer.
- Outing: its own group, plus anyone it actually scored or reported.

**Report freshness (TTL):** `DEVICE_REPORT_FRESH_MS` = 10 minutes. A device is:
- **clean** if its last report was empty, is no more than 10 minutes old, and is newer than its last accepted score;
- **pending** if its last report lists scores. That stays known unsynced however old it is, so age never turns a
  pending report into clean (the 12 h deletion is gone). Records are retained 30 days, at most 64 devices;
- **unknown** otherwise, with a reason:
  - `never`: no report at all;
  - `stale`: the report is older than 10 minutes;
  - `after_score`: a score was accepted after the last report.

**Reconnect behaviour:**
- The app re-reports on every `identified` (reconnect).
- It reports whenever its outbox changes. An empty outbox sends `{}`, which is recorded as a clean check-in, not
  deleted.
- It sends a heartbeat every 4 minutes while connected, so an open phone never goes stale.
- A syncReport is accepted from an identified player or host socket, or from a device that has had a score accepted
  (so a casual-round scorer that never claimed a seat can still clear itself).

**The submitting phone is excluded.** Its own outbox is checked in the app first.

**API.**
- `POST /api/league/<code>/readiness` (member or admin) is a preview that files nothing. It returns
  `{ state, summary, cardsComplete, phones: {expected, clean, pending, unknown, lastSeen}, unknownPhones, golfers }`.
- `submit` returns the same `readiness` object on 200 and on 409. `canOverride` includes `unverified` for members
  only when every refused golfer is `device_unknown`.

**Copy.** The summaries never say "synced" and never claim every phone is synced:
- "Cards complete on the server · Ben Ross's phone hasn't checked in since 10:03 am"
- "Cards complete on the server · 1 phone hasn't checked in since 2:14 pm"
- "Cards complete on the server · the other phone has checked in with nothing unsent (latest 10:02 am)"
- "Cards complete on the server · 2 scores on another phone haven't reached the round"
- "Cards not complete on the server · 1 golfer has holes with no score"
- "Two phones disagree on a score · resolve it on the scorecard before filing"
- With no expected phone: "no other phone has scored in this round".

Times use the league's time zone on the server.

**UI.**
- Shared `src/components/LeagueReadiness.tsx`, one line per state with a lucide icon (`aria-live` polite).
- Commissioner's **File a round** sheet: a preview as soon as a round code is typed, refreshed after each attempt.
  After a refusal it is compact, with no duplicate list. "File anyway — a phone hasn't checked in" asks for a reason.
- Player's **Submit to league** sheet (Round.tsx, LGCID-labelled lines): a preview, then a one-line refusal, then
  "File anyway: a phone hasn't checked in (noted in the week's history)".

### Files changed
- `worker/roundSync.ts`: the device registry.
- `worker/GolfRound.ts`, edits labelled `LGCID`:
  - `identify` registers the device and keeps its binding;
  - `syncReport` binding;
  - the op write batch records the scoring device;
  - `/league-verify` returns `devices`;
  - the `identLive` attachment rebuild keeps `dev`;
  - TEST_MODE seam `__test_age_dev`.
- `worker/League.ts`: readiness and overrides in submit-round; the `/readiness` preview.
- `worker/index.ts`: readiness route; `devices` forwarded.
- `src/lib/leagueReadiness.ts`, `src/lib/leagueCore.ts` (`sync` field), `src/lib/leagues.ts` (`fetchReadiness`,
  `ack`, `refusalMessage`), `src/lib/useRound.ts` (dev on identify, 4 min heartbeat).
- `src/screens/Leagues.tsx`, `src/screens/Round.tsx`, `src/components/LeagueReadiness.tsx`, `src/styles.css` (one
  `/* LGCID */` block).

### Assertion corrected (it validated the defect)
`worker/integrity2_league_test.mjs`, "'Keep mine' resolves it":
- **Before:** after `dev2` had a score accepted (Keep mine) and never reported its outbox, the test filed the card as
  if that phone were synced.
- **Now:** the refusal is `device_unknown` (no longer `score_conflict`, so the conflict itself is resolved). Once
  `dev2` checks in with `{}`, the card files.
- The suite now reports 56/0, up from 55, because one assertion was added.

## Part 2. Admin claimmap interface
WS-CID had the route only. Course QA (Home → Admin → course → QA) now has **Earlier maps for this course**
(`src/components/MapClaimPanel.tsx`), backed by:

**`GET /api/admin/courses/mapcandidates?id=&layout=`** (admin key) returns:
- the target id key;
- the layout's existing id map, if any (verified, version, source, holes, date);
- every non-id saved map within 1.5 km, each with:
  - where it was stored: a coordinate key, or a name key (with the name and coordinate), and its distance;
  - provenance: source, and who (the hand-mapped name or the OSM boundary name), date, hole count, version, verified;
  - the course id it is stamped for, and any id key it is already assigned to;
  - **why the automatic copy refused it**, from the same `idAdoptable` rule. A row the automatic copy never even
    considers says so: "stored under another name", "stored at another coordinate (N m away)";
- the facility's other courses;
- the layouts: whole course, plus every ordered nine pair at a 27/36-hole course;
- the confirmation sentence;
- the assignment history.

**`POST /api/admin/courses/claimmap`** checks, in order:
1. The layout must be one of the course's.
2. The source must be within 1.5 km and not an id key.
3. **Verified-map protection:** an existing id map is never overwritten. A verified one is refused as
   `verified-exists` ("… already has a verified map (v1). A verified map is never replaced; nothing was copied."),
   any other as `exists`. This is checked *before* confirmation.
4. **Explicit identity confirmation:** the admin must send the exact sentence `This map is <Course> (<layout>)`, for
   example "This map is Three Lakes (Red + White nines)". The UI shows it and the admin types it. Typing another
   course's name keeps the button disabled, and the server refuses `confirm-required`.
5. The admin's name (`by`) is required.

The copy is made only after all five pass. The source row is never changed.

**Audit:** the CourseCatalog `mapaudit` table records every attempt: applied (`claim`, with the confirmation
sentence, holes, verified, and an optional note) or refused (`claim.refused`, with the error), plus who and when. The
panel lists the course's history.

The existing `/api/admin/courses/claimmap` callers in `cid_map_identity_routes_test` now send the confirmation. An
added assertion checks that a claim without it is refused, and the verified case now asserts `verified-exists` and its
message.

### Consent-withdrawal tests, continued, and a defect they found
`worker/lgcid_consent_routes_test.mjs` (28/0) covers three areas.

1. **Interrupted purge, then re-consent before anything reads the round.** This found a real defect. The round's
   purge crashed, and the club side was never reached (WS-CID relied on a later board read to self-heal). The host
   re-shared at once. Because the round was shared again, the self-heal never fired, and the club kept the earlier
   period's **mark, sighting and tracking number** in the new consent period.
   - **Fix:** the round and Cup `pace-attach` reply now carries the round's withdrawal epoch. The Worker passes it to
     `pace-link-add`. The club records `epoch` on the link. A share in a different epoch while the club still links
     the earlier one first runs the club-side withdrawal (`withdrawCode`).
   - **Before the fix:** 2 assertions failed (the earlier mark and sighting were present; the withdrawn number was
     reused).
   - **After the fix:** 28/0, run 4 times. `cid_consent_routes` is still 70/0.
2. **Concurrent requests:**
   - Five parallel withdrawals: all succeed and nothing is left behind.
   - Three races of withdraw, re-share, withdraw, re-share, each with scores, sightings and board reads in between.
     Afterwards: no pending purge; the round's attachment agrees with the club's board; when the round ends
     withdrawn there are no stamps, marks, sightings or numbers; a final withdrawal leaves nothing behind.
3. **A stale device posting after re-consent with an old generation:**
   - A replayed scoring op from the earlier period is answered as a duplicate and recreates no stamp.
   - A real `pos` fix under a withdrawn GPS sharing generation, sent after re-sharing, is neither stamped nor stored.
     A fix under the current generation is stamped.

**Legends hole 8 is still unconfirmed.** Nothing here touches it. The claimmap screenshots use synthetic "Maple
Creek" and "Verified Pines" courses.

## Tests

### New worker suites (registered in run_all_tests.sh)

| Suite | Result | Covers |
|---|---|---|
| `worker/lgcid_readiness_test.mjs` | 50/0, run 3 times | Pure: classify, affects scope (casual, outing, host), summaries, override semantics. Worker: confirmed; unknown (never reported) with member acknowledgement (audited, `sync:unverified`); the admin's acknowledgement needs a reason; a member can't use admin overrides; stale (aged past 10 min), then reconnect, then clean; scored after its last report, then clean on report; a 13 h old pending report is still known unsynced; spectator, spoofed device id, and exclusion of the submitting phone; the preview needs league auth; conflicts can't be overridden even with every override. |
| `worker/lgcid_claimmap_test.mjs` | 29/0 | Candidate provenance and refusal reasons; facility-scoped list; confirmation required, wrong course, `by` required; foreign source; id-key source; bad layout; copy-only; assignment stamped; same map can't go to the sibling; `exists`; `verified-exists`; nine pairs (7 layouts; the sentence names the pair; Red+Blue unaffected); audit of applied and refused attempts. |
| `worker/lgcid_consent_routes_test.mjs` | 28/0 | See above. |

### New running-app gates (real browser and real DOs)

| Gate | Result | Covers |
|---|---|---|
| `ux/lgcid_readiness_app_test.mjs` (port `LGCID_PORT`) | 20/0 | The phone identifies with its UUID device id tied to seat b1 and checks in clean. The commissioner sheet shows "Ready to file". The phone closes and ages, and the sheet shows "Phone not checked in · … Ben Ross's phone hasn't checked in since …". The phone reopens (reconnect re-report) and the sheet is back to "Ready to file". Unsynced and incomplete are shown as such. The commissioner's refusal, "File anyway", the reason prompt, filed and noted, and the audit. The player's Submit to league sheet: unknown, then acknowledge, then filed. |
| `ux/lgcid_claimmap_app_test.mjs` (port `LGCID_CM_PORT`) | 13/0 | Provenance and refusal reason rendered; Assign disabled until the map, the exact sentence and the name are given; assigned; layout's own map shown; history; QA map line says saved; sibling course sees "Already assigned"; verified layout shown and never replaceable. |

### Gates (this worktree, final build)
| Gate | Result |
|---|---|
| Full suite `bash run_all_tests.sh` | **4562 passed, 0 failed, 119 suites** (baseline 4453/0, 116 suites; the 3 new suites add 107) |
| `worker/wslg_league_readiness` | 36/0 |
| `worker/p4_league_do` | 106/0 |
| `worker/p4_league_integrity` (pure / DO) | 60/0, 103/0 |
| `worker/integrity2_league` (pure / DO) | 44/0, 56/0 (one assertion corrected, see above) |
| `worker/integrity3_league` | 39/0 |
| `worker/cid_map_identity` (pure / routes) | 44/0, 53/0 (routes: confirm + verified-exists assertions updated) |
| `worker/cid_consent` (pure / routes) | 8/0, 70/0 |
| `worker/stage_a_gps_test.mts` | 65/0 |
| `worker/p3_catalog_routes` | 29/0 |
| ux `p4_leagues` | 179/0 |
| ux `wslg_sync_report` | 10/0 |
| ux `p3_course` | 43/0 |
| ux `p3b_course_geometry` | 39/0 |
| ux `p5_pace` | 105/0 |
| ux `lgcid_readiness_app` | 20/0 |
| ux `lgcid_claimmap_app` | 13/0 |

The first full run showed two failures, both fixed or explained before the final run:
(1) `stage_a_gps_test.mts`, which runs under `node --experimental-strip-types`, could not resolve the extensionless import
`../src/lib/leagueReadiness` in `worker/roundSync.ts`. The import now uses the `.ts` extension.
(2) A single `b1_dclosure` OBL1 assertion failed while other test processes were running alongside the suite. It
then passed 5 times out of 5 in isolation and in the final full run, so it was load-timing noise. No code was changed for it.

## Screenshots (docs/review/lgcid/)

**Readiness:**
- `readiness_confirmed_390_{signature,daylight}`
- `readiness_unknown_390_{signature,daylight}`
- `readiness_unsynced_390_{signature,daylight}`, plus `readiness_unsynced_1280_signature`
- `readiness_incomplete_390_signature`
- `readiness_unknown_refused_390_{signature,daylight}`
- `readiness_unknown_filed_390_signature`
- `submit_sheet_unknown_390_{signature,daylight}` (the player's sheet)

**Claimmap:**
- `claimmap_candidates_390_{signature,daylight}` (wrong sentence typed, Assign disabled)
- `claimmap_assigned_390_{signature,daylight}`
- `claimmap_verified_390_{signature,daylight}`
- `claimmap_course_qa_1280_signature`

## Limitations
1. **The TTL is a heuristic.** A phone that checked in clean less than 10 minutes ago and then went offline and
   changed a score is still treated as clean for those minutes. The window is bounded by the TTL, and the late score
   arrives later as an ordinary correction.
2. **Legacy score messages carry no device id**, so a pre-Package-B client that scores through the old `score`
   message is not tracked as an expected device. The current app always uses ops. The worker tests' host-socket
   helpers use the legacy path, which is why their rounds read "no other phone has scored".
3. **A phone that identifies with someone's seat** (unverified, casual round) becomes an expected device. This can
   only make readiness "unknown" (blocking, never admitting), and any filer can acknowledge it with an audit row.
4. **Device ids are per install.** Clearing site data creates a new id; the old one stays "unknown" until its 30-day
   retention ends, and filers can acknowledge it. The fallback id when storage is unavailable (`dev-ephemeral`) is
   shared by such devices.
5. **The heartbeat (4 min) was not exercised in real time.** The aging seam stands in for it. Reconnect re-reporting
   was exercised in the browser.
6. **Claimmap candidates are limited to saved maps within 1.5 km** of the course coordinate. A map saved under a badly
   wrong coordinate can't be picked. The admin's name is self-declared, because the admin key is shared; there is no
   per-admin identity.
7. **The reason prompt uses the native prompt**, as the other league recovery actions do.
8. **No real-device test.** Chromium (Playwright) only.
