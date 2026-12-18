# CUP9 — Ryder Cup completion, clubhouse efficiency, course-intelligence coverage

Status: committed in worktree 1b077b9 (content; this status line in the follow-up commit); not merged/deployed.
Base: origin/claude/cool-gates-flb7v7 0c6ecd5 (production 921e9b8 = Package 7; Package 8 not deployed).
No new Durable Object classes, no migrations (plain new state fields / storage-free routes only), no storage keys
renamed, no new services or recurring cost. CUP_HISTORY and STORE_JOURNAL untouched (off). No emojis.
Forward-safe: every stored Cup, match and tournament reads as before; SPAs released before CUP9 keep working (details
per item under "Compatibility").

## 1. Ryder Cup privacy (PRIV8-style allowlist)

Root cause: the Cup object sent its whole stored state to everyone: `GET /api/cup/:code`, the first socket frame and
every `state` broadcast. A field added to a Cup, roster entry or match reached visitors by default (PRIV8 had not
covered Cups: docs/review/priv8/NOTES.md "Ryder Cup not yet allowlisted").

Now: `CUP_PUBLIC` in `worker/publicSchemas.ts` (same DSL as PRIV8: `o/a/m/v`, `shape`, `conforms`) rebuilds every
non-staff Cup payload. Call sites (each labelled CUP9 in `worker/CupEvent.ts`): GET, socket connect frame, every
`state` broadcast (per socket), and the re-send when a socket's authority changes. A socket that proves commissioner
or club-staff authority on a message is marked `cupStaff` in its hibernation attachment and receives the unshaped
state; losing that authority (role revoked) drops it back to the public shape on its next message. Players' own
seats are not staff: they receive the public shape (their private token never was in state).
Dropped from the public: any unlisted key at any depth, `commissioners[].by` and `roleAudit[].by` (who granted a
role), any wrong-typed value.

Evidence (worker/cup9_test.mjs V1-V8, raw wire): a TEST_MODE seam plants `secretTop`, `roster[0].email`,
`roster[0].acctSecret`, `matches[0].privNote` in the stored Cup; GET, a visitor's first socket frame, a later
broadcast to a visitor and a player's seat socket carry none of them and conform to CUP_PUBLIC; the commissioner's
socket does receive them (proving the plant worked).

## 2. Ryder Cup handicaps: WHS, versioned per match

Root cause: `src/lib/cup.ts` computed with whole-number handicaps and `Math.round` at each step (foursomes rounded
each half, the four-ball 90% after rounding, a scheduled 9-hole match used the full 18-hole strokes), and the lock at
the first score froze rounded roster handicaps, with no record of which rule a match used.

Now (`src/lib/cupWhs.ts`, `entityStrokes` in `src/lib/cup.ts`, lock in `worker/CupEvent.ts` and `worker/cup9.ts`):
- The exact index (one decimal) is kept beside the whole-number `hcp` (`roster[].hx`; join, account join, roster add
  and edit). The join field accepts a decimal.
- Course Handicap per WHS 6.1 from the session's course and tee (`courseHandicapU`, unrounded); unrated 18 holes =
  index; a scheduled 9-hole match uses half the index (9-hole handicap), a rated 9-hole tee its 9-hole formula.
- Appendix C allowances with ONE rounding, the same convention WHS8 documented in `src/lib/whs.ts` for
  tournaments: singles 100% (difference of rounded PHs), four-ball 90% off the lowest, foursomes 50% of each side's
  combined CH (side difference rounded once), scramble 35/15. Gross: none.
- Versioning: the first score of a match stores `mt.calc` ("whs-2024.2"), `mt.lockedCh` (unrounded CHs) and
  `mt.lockedHcps` (the once-rounded values, for SPAs released before CUP9). The session stores `sess.calc` so all its
  matches use one rule. A match locked before CUP9 has no `calc`: it keeps the legacy arithmetic exactly, and a
  session that already has such a match stays legacy (never mixes two rules). Nothing recomputes a locked match:
  strokes never move after play starts (handicap or course edits apply to matches not yet started).
- UI: one line under Handicaps in Event settings states the allowances and that strokes lock at the first score.

Evidence: cup9_test W1-W16 (pure fixtures incl. the double-rounding case 4.5+0 foursomes: 2 strokes now, legacy 3;
worker: lock contents, edit after first score does not move strokes, legacy match/session stay legacy).

## 3. Points, concessions, pickups, stopped matches

Personal contribution: `playerRecords` (Cup final "Top points") now credits each golfer on a side the side's full
match points (a won pairs match = 1 for each partner, halved = ½ each). The team standing is computed from the
matches (`cupStanding`), never from this list, so nothing is double counted. Label: "Top points · a pairs result
counts for both partners". This also changes the personal list of Cups finalized earlier (display only; team totals
and results unchanged) — the owner's rule applied consistently.

Concessions (Rules of Golf 3.2a): new socket messages `concedeHole` / `concedeMatch` (`worker/cup9.ts`). A golfer
may concede only for their own side (seat credential), the commissioner for either side. A conceded hole counts as
played and won by the other side whatever was entered; a conceded match is final (the other side wins the point;
label "X wins · conceded", status "by concession"). Everything is in the Cup's public audit trail.
Deliberate app deviation, stated in the UI: under the Rules a concession cannot be withdrawn; GS2 lets the golfer
take back a mistaken tap (hole: until the match is decided; match: 10 minutes), after that only the commissioner.
After the Cup is finalized only the commissioner, with a reason.
Pickups: unchanged — a golfer with no score on a hole is "no score" (the partner's ball decides in four-ball; never
an invented score, never a loss by itself). A side that picked up entirely can concede the hole explicitly.
Abandoned holes: a hole with no result is simply not played (counts in neither thru nor holes up).

Stopped (interrupted) matches vs scheduled short matches:
- A scheduled 9-hole match (session on a 9-hole course) is a complete match: it ends after 9 holes as a normal result,
  with 9-hole strokes.
- A scheduled 18-hole match that is still under way when the Cup is finalized is "stopped". Finalize now asks the
  commissioner (only when such a match exists): "Halve them / ½ point each" or "Leader wins / All square is halved".
  The choice is stored on the Cup (`unfinished`), shown on the final card, and results read "Halved · stopped" or
  "X N UP · stopped". Strokes are not re-allocated for the shorter distance (they were locked for the scheduled
  match). Reopen clears the choice; it is asked again at the next finalize.
- Policy source: the Rules of Golf do not decide an unfinished match; Committee Procedures Section 5A (Terms of
  Competition) leave it to the Committee, and team-match terms commonly halve an unfinished match or award it to the
  side ahead. GS2 makes the Committee's (commissioner's) choice explicit and recorded instead of silently scoring 0.
  Sources cited from the R&A/USGA Rules of Golf (2023) and Committee Procedures; not re-fetched in this session (no
  outbound check was made) — owner/ChatGPT to confirm wording.
- A Cup finalized before CUP9 (no `unfinished`) keeps its stored outcome (stopped matches scored nothing). An SPA
  released before CUP9 sends no choice: same legacy outcome.

Evidence: cup9_test K1-K12, P1-P2, S1-S8; ux/cup9_app_test G1-G3 (real SPA).

## 4. Clubhouse display: sockets instead of polling

Before (measured with `worker/priv8_display_meas.mjs`, 2 displayed tournaments, per read):
tv-tour 6 DO requests (ORG tv-key-check 2, RATE_LIMIT hit+peek 2, GOLF_ROUND x/display 2);
pace `/tv` 11 (GOLF_ROUND `/`, `/positions`, `/progress` x 2 rounds = 6, ORG tv-key-check, RL hit, RL peek,
ORG pace-wd-since, ORG tv-assign). ClubTv read both every 30 s: 17 per 30 s = 2,040/h = 48,960/day per screen.

Now:
- Each displayed tournament board is a hibernatable socket on the tournament's own GolfRound object (SPECT hub, new
  class "tv"; no new DO class): `GET /api/org/:org/tv-live` with subprotocols `gs2-spect.1`, `k.<display key>`,
  `s.<sid>`. `sid` = sha256("tvsid:<org>:<code>")[0..20]: opaque, per club, never the event code. Snapshot then
  deltas only when the public board changes; idle = 0 requests. The key is checked at the club on every connect;
  sockets expire after 30 minutes and reconnect through the Worker (re-check).
- Revocation: rotating or disabling the display key pushes `/spect/tv-revoke` to each of the club's tournaments:
  every open screen on another key is closed at once ("revoked"); the old key is refused at connect. Taking an event
  off the display closes its sockets ("off").
- tv-tour (the list of boards) re-read every 5 minutes; now coalesced through the SPECT front (`cachedPublic`) and
  in-isolate limits: 3 DO requests per read (was 6).
- Pace board: one internal GolfRound route `/pace-read` returns state + positions + progress in ONE request (was 3
  per round); used for owned rounds, tournament child rounds and shared rounds. `/tv` = 7 per read (was 11). Read
  every 60 s while groups are on the course, every 5 minutes when quiet (was 30 s).
- Display privacy unchanged: anonymous tracking numbers on the pace board; tournament boards are the WATCH_PUBLIC
  payload (initials per the event's name setting).

Measured after (same harness, `MEAS_PATHS=1`): tv-tour 3, `/tv` 7 (GOLF_ROUND `/pace-read` 2), socket connect
2 boards = 4, idle 3 s = 0, score update to the screen = 0 DO requests.
DO requests per screen per day (24 h shown, 2 boards):
| | before | after (CUP9 SPA) |
|---|---:|---:|
| groups on the course all day | 48,960 | 11,424 (-77%) |
| quiet course all day | 48,960 | 3,360 (-93%) |
| 12 h active + 12 h quiet | 48,960 | 7,392 (-85%) |
| an SPA released before CUP9 (still 30 s polling) | 48,960 | 28,800 (-41%, cheaper reads) |
(after = /tv 7 x reads + tv-tour 3 x 288 + per board per 30 min reconnect: 2 connect + 3 refresh.)

Evidence: worker/cup9_tv_test.mjs T1-T5 (snapshot equals HTTP board, idle 0 DO requests, deltas, wrong key/sid/
protocol refused, drop + reconnect fresh snapshot, display off, rotate revokes two screens at once, old key refused,
new key works, disable revokes, stranger cannot rotate, no codes/ids/roster on the wire, /tv uses one GolfRound
request per round); ux/cup9_app_test G4 (real SPA: socket upgrade 101, no tv-tour or /tv reads while live for 2.5 s,
a score appears without reload, rotating the key revokes the open screen).

## 5. Course intelligence: private tournaments' child rounds

Before: INTEL8 read rounds 2..N of club-run tournaments only; a golfer-organized (private) multi-round tournament
shared with the club by its organizer contributed round 1 only.
Now (`worker/index.ts` loadOrgRounds shared branch, CUP9): after the parent passes the existing consent check (its
`paceAttach` names this club), its children `<code>R<n>` (n <= its own round count, hard cap TOUR_CHILD_MAX) are read
in one request each and adopted only if `tourParent` names the parent, no club owns them, same environment, players
present. They are pace-only, carry the parent's entry identities, and use score stamps from the PARENT's share time
on (`sharedProgress(.., attach.at)`), so nothing from before the consent is shown. The mid-flight consent re-check
drops children with the parent (`_parent`). Staff see `<alias>R<n>` (scrubCodes/unalias extended), never the code.
Withdrawal: the parent's attachment is removed, so its children are no longer read; their stamps are the organizer's
own event record (outings always record) and are never served without a live consent — re-sharing starts a new
window (earlier stamps not shown again).

Threshold validation (no owner tuning): worker/cup9_intel_eval_test.mjs simulates 200 days at one course (8
scenarios x 25, seeded, deterministic): tee times 8 and 10 minutes apart, shotgun, split tees, mostly-guest shares,
partial participation, a host's account on a round played by the group behind (the Package 8 reviewer case), and the
previous day; score-entry lag 0-6 min (7% at 9 min), 15% holes not entered, pace 12-16 min/hole. 1,125 labelled
candidate pairs. First result with the shipped INTEL8 rule: 7 wrong merges, all "hostAway" (one shared account,
groups bunched within the 8-minute tolerance) — precision 0.987. Fix (`src/lib/intelDedup.ts`, CUP9): a proof also
compares the paired group's timing with every other group of both objects; another group fitting clearly closer
(by > 1 min on average) makes it uncertain; resting on ONE shared account, the paired group must itself be the
closest by 1 min. Constants unchanged. After:

| scenario | pairs | same | merged correctly | wrong merges | missed (flagged uncertain) | precision | recall |
|---|---:|---:|---:|---:|---:|---:|---:|
| tee 8 min | 125 | 125 | 95 | 0 | 30 (30) | 1.000 | 0.760 |
| tee 10 min | 125 | 125 | 95 | 0 | 30 (30) | 1.000 | 0.760 |
| shotgun | 125 | 125 | 91 | 0 | 34 (34) | 1.000 | 0.728 |
| split tees | 125 | 125 | 95 | 0 | 30 (29) | 1.000 | 0.760 |
| mostly guests | 125 | 125 | 40 | 0 | 85 (84) | 1.000 | 0.320 |
| partial participation | 125 | 125 | 82 | 0 | 43 (42) | 1.000 | 0.656 |
| host on group behind | 250 | 125 | 0 | 0 | 125 (0) | 1.000 | 0.000 |
| previous day | 125 | 0 | 0 | 0 | 0 | 1.000 | - |
| all | 1,125 | 875 | 498 | 0 | 377 (249) | 1.000 | 0.569 |

Reading: precision 1.0 (no group hidden by a wrong merge). Missed pairs are kept as two groups and, where there is
any shared identity, flagged "uncertain" for staff; the "host on group behind" misses have no shared identity with
the real group (the host is elsewhere) and cannot be associated by design. Recall is limited by independent
score-entry lag between two apps (> 8 min on one hole breaks the proof) and by guest-only sharing. Existing INTEL8 /
INTEL-NAV / F suites still pass unchanged.

Evidence: worker/cup9_intel_test.mjs C1-C5 (real worker: nothing before share; child on board under alias+R2,
pace-only, only post-share stamps, no code/names/event name; child beyond round count or unshared parent never
adopted; mid-flight withdrawal and real withdrawal drop parent+child; re-share starts a new window; TV display shows
the group without codes or names).

## Compatibility (production is live with Package 8)
- Stored Cups: new optional fields only (`roster[].hx`, `mt.calc`, `mt.lockedCh`, `sess.calc`, `mt.conc`,
  `mt.concede`, `unfinished`). Old SPAs ignore them: they show legacy strokes from `lockedHcps` (rounded once) and
  do not show concessions/stopped labels until updated (display lag only; the server's results are the new SPA's).
- Old ClubTv SPA: keeps polling tv-tour + /tv every 30 s; both responses unchanged in shape (boards gain `sid`).
- Old Cup SPAs over the socket receive the public shape (same keys they use; `commissioners[].acct` kept).

## Tests (CUP9 additions; registered in run_all_tests.sh)
- worker/cup9_test.mjs — 47/0 (W pure + worker, K, P, S, V raw wire)
- worker/cup9_tv_test.mjs — 31/0 (failure injection: wrong key/sid/protocol, drop/reconnect, display off, rotate, disable)
- worker/cup9_intel_test.mjs — 20/0
- worker/cup9_intel_eval_test.mjs — 9/0 (1,125 labelled pairs)
- ux/cup9_app_test.mjs (running app, screenshots here) — 113/0 (not in run_all; Playwright)
Corrected existing assertions (validated the rejected behaviour): worker/ws_cupstats2_test.mjs "Top points"
(required ½ per partner for a pairs win and the list to sum to the team total) and ux/cupstats2_app_test.mjs
section 5 (Ann 1½ / Ida ½ and the old label) — now the full pairs result per partner and team total from matches.

## Results (final, this commit's code)
- Full suite `bash run_all_tests.sh`: **6,640 passed, 0 failed, 154 suites** (baseline 6,528 / 150).
- `node ux/premium_audit.mjs --gate`: 1,775 passed, 0 failed. `node a2f_a11y.mjs`: 111 passed, 0 failed, 0 material
  violations. (Both ran before the last CSS line below; that line only sizes the concession sheet's X.)
- Running-app gates touching changed screens/paths: cup9_app 113/0, cup_hub 101/0, cupops_recovery 125/0,
  cupstats2_app 59/0, cupstats_app 148/0, cup_commish 155/0, spect_app 67/0, coursecomp_app 194/0, intel8_app 51/0,
  intelnav_app 77/0, tournament_t5 (ClubTv) 120/0, clean8_app 378/0, desk8_app 234/0.
- Defects found by the gates and fixed (not flakes):
  - first full run: 3 suites failed — `stage_a GPS` (spectHub imported src/lib/tournament.ts, which does not load
    under node strip-types; now a local one-line helper), `cup commissioner security` static check (a reqId
    Math.random site must be `const reqId =`; rewritten), `P3 catalog routes` (CUP_COURSE lacked teeTotal,
    catalogVersion, qa; added). Re-run: all green.
  - cupstats2_app 2 checks: my corrected regex for Ida's row did not allow the record digits before the points.
  - cup9_app at 320 px: the X measured 44 x 43.99998 (sub-pixel); the X now has fixed 44 x 44.
  - the first concession-sheet attempt used the tournament sheet (TnSheet) which renders without its surface inside the Cup
    screen (transparent over the scorecard; caught in the screenshot review) — replaced with the Cup's own sheet.
- Fail-once / environment (not product): `tournament_t5` was killed by the 1,500 s timeout in the first sequential
  batch with only its header printed (heavy machine load from other worktrees); alone it passed 120/0.
  `cup_commish` (fixed port 8973) and `desk8_app` (random port collision 38352) hit EADDRINUSE from processes
  outside this worktree; re-run on other ports: 155/0 and 234/0.


## Screenshots (docs/review/cup9/)
390x844 signature/daylight/battery, 320x700 and 1280x860 signature:
`cup9_scorecard_concede_link_*` (golfer scorecard with the quiet concede link), `cup9_concede_sheet_*` (sheet, X),
`cup9_concession_listed_390_signature` (listed with Withdraw; hole 4 shows Hawks), `cup9_whs_line_*`,
`cup9_finalize_policy_*` (Halve / Leader wins), `cup9_finalized_policy_390_signature`, `cup9_final_toppoints_390_*`,
`cup9_clubtv_1280_{signature,daylight,battery}`, `cup9_clubtv_390_signature`, `cup9_clubtv_revoked_1280_signature`.
Before/after for the display is the request table above (the screen looks the same; it now says "Live").

## Limitations / deferred
- Cup roster ids of account-bound seats are `acct_<accountId>` and `commissioners[].acct` stays public: both are
  structural (old SPAs delete their commissioner token when `acct` is missing). Moving them to opaque ids needs an
  id migration and an SPA release first — deferred, not done here.
- The concession UI is on the match Scorecard tab only (not the hole view dock — OWNER-3/4 keep the dock to par).
- Stopped matches are decided only at finalize; there is no "resume tomorrow" state for a single match (the
  commissioner reopens the Cup instead).
- The pace board (`/tv`) still polls (60 s / 5 min); its rate-limit hit+peek (2 DO requests) is kept as the
  security budget for keyed reads.
- Rules-of-Golf references were not re-verified online in this session (no network fetch).
- Recall of group association (0.57 overall) is deliberately conservative; raising it would need a second
  identity signal (e.g. shared GPS), not looser timing.

## For review
1. Owner rule check: a won pairs match credits each partner 1 in Top points (sum of the list exceeds the team total).
2. Is "Leader wins / Halve" the right pair of stopped-match policies (vs. a per-match decision)?
3. Concession undo window (10 min for a match concession) vs the Rules' "cannot be withdrawn".
4. The timing-ambiguity rule now added to INTEL8 association (precision 1.0 on the evidence set).
