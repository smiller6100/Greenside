# Tournaments T3 / T4 / T5 — WS-T5 notes

Status: **committed in worktree 3bc5f46 (status line updated in the follow-up commit); not merged/deployed.** Tournaments remain test-environment gated
(the event page, spectator link and clubhouse display all use the existing env gate). No new Durable Object
classes, no Wrangler migrations (plain storage keys in the existing GolfRound / Organization objects), no paid
services, no emojis (lucide icons only). Storage keys, identifiers and the `gss-` SW cache are unchanged.

## What changed (shape)
New logic lives in new modules; hotspot edits are small and labelled `WS-T5`.

| Layer | New | Touched (minimal, labelled) |
|---|---|---|
| Pure rules | `src/lib/tourMatch.ts` (seeding, bracket from cards, decisions, labels, progress), `src/lib/tourTeams.ts` (teams from groups + seats, WHS allowances, better ball / aggregate / scramble boards) | `src/lib/tournament.ts` (config gains `match` / `team`, cleaned + mutually exclusive), `src/lib/holeNav.ts` (`playStep` / `playPos`) |
| Worker | `worker/tourMatch.ts` (adminT4 actions + viewT4), `worker/tourShare.ts` (privacy, spectator key, public payload, consent, series pass), `worker/tourShareRoutes.ts` (share / watch / tv-tour / consent routes) | `worker/tournament.ts` (2 hooks: bracket groups on round start, `x/` sub-routes), `worker/tourPairings.ts` (lock-aware draw, hook chain, series rows carry flight + guest key), `worker/tourSeries.ts` (flight standings), `worker/tournamentRoutes.ts` (route hook + admin fields), `worker/Organization.ts` (one delimited block: `/tour-spec-set`, `/tour-spec-get`) |
| UI | `PairingBoard.tsx`, `Bracket.tsx` (bracket, my match, seeding, result sheet), `TeamBoard.tsx`, `PublicBoard.tsx`, `ShareCard.tsx`, `OrgTournaments.tsx`, `src/screens/TourWatch.tsx` | `Tournament.tsx` (board tab per format, my match / team / consent / guest series link, group labels), `TourManage.tsx` (match-play steps, panels, audit labels), `TourSetup.tsx` (format choice), `TourExtras.tsx` (series flights), `ClubTv.tsx` (rotation), `CourseMgmt.tsx` (one line), `App.tsx` (`#/watch/` route), `Round.tsx` + `useHoleNav.ts` (shotgun play order), `styles.css` (one `/* WS-T5 */ … /* WS-T5 end */` block) |

Scoring is unchanged: every format reads the golfers' own tournament cards (GolfRound parent/child rounds, the
shared hole experience and Scorecard). Match status comes from `tourFormats.matchFromCards` → `cup.ts`
`computeMatch` → `matchStatus.ts`; seeding/bracket shape reuses `tourFormats.seedBracket` / `nextBracketRound`.
The GolfRound broadcast code was not touched (the round socket is consumed through the existing client API).
The gate atomicity files (`tournament.ts` admin core / `tourGate.ts`) only gained the two additive hooks above.

## Phase status

### T3
| Item | Status |
|---|---|
| Manual pairing: tap a golfer then another to **swap**, "Move here", "New group", HTML5 drag-and-drop on desktop | done |
| **Lock** a group (a redraw keeps locked groups exactly as they are; locked golfers cannot be moved or swapped) | done |
| All pairing changes audited (`swapped`, `moved`, `group-locked` / `group-unlocked`) with refusals for locked groups, same group, golfers with scores once live, viewers | done |
| **Shotgun wrap**: Round hole nav follows the group's play order (start hole … 18, 1 … start-1); Next after 18 is 1, Previous from the start hole is disabled, Next disabled on the hole before the start; progress bar uses play position; keyboard `[ ]` follow the same order | done (running-app check) |
| "Thru" / leaderboard for non-first starts | already done in T3 (WS-C); unchanged |

### T4
| Item | Status |
|---|---|
| Match play knockout as an event format (Setup: Stroke play / Match play knockout / Team) | done |
| Seeding: by handicap, entry order, random (seed recorded), manual order (up/down list) | done |
| Bracket generation with byes to top seeds (up to 16 golfers, 4 rounds); stale-bracket detection when the field changes; start refused until re-seeded | done |
| Matches decided hole by hole from the two cards (net with allowance of the difference, full, or gross), closed early ("5&4") without a no-card | done |
| Concessions, extra holes ("Won at the 20th", only for a halved match), committee rulings (reason required); clearing a result needs a reason; all audited | done |
| Advancing: completing a round needs every match decided; losers are marked out, winners play the next round (child round) with bracket pairings | done |
| Bracket view for organizer (record result from the bracket) and golfer (my match card, own line marked); mobile shows one round with a round picker, desktop shows all rounds | done |
| Team formats: better ball (four-ball, 2), aggregate (2 or 4), scramble (2 or 4) with configurable WHS-recommended allowances (85%, 95%, 35/15, 25/20/15/10), "Use recommended" | done |
| Teams from the draw (seats), re-formed by swaps; team board gross / net, ties shared, NR for an incomplete team; scramble card conflicts flagged to staff | done |
| Team rule frozen after start | done |
| Flight-specific series standings (Overall / per-flight picker) | done |
| Guest totals across a series where identity is proven: device series pass (random 64-hex, only a salted hash stored) linked automatically for guest entries in series events | done |

### T5
| Item | Status |
|---|---|
| Spectator leaderboard: public, read-only, **revocable** link `#/watch/<org>/<key>`; the key is minted in the Worker, returned once, only `sha256("tspec:"+key)` is stored (tour record + Organization pointer); the URL carries no event code; create / new link (old one stops) / turn off, all audited | done |
| Privacy: names `consent` (default — initials unless the golfer opts in on their entry), `initials`, `full`; payload minimal (no codes, ids, accounts, handicaps, groups, tee times) | done |
| Wrong keys rate limited per IP (10 / 10 min) plus 30 / min reads; drafts never shown | done |
| Clubhouse display: reuses the pace TV display key + registry (`/api/org/:org/tv-tour`), organizer opts each event in ("Show on display"); the screen rotates pace board → tournaments every 20 s; disabling the club display link revokes it; staff can preview signed in | done |
| Course management: Outings section lists the club's tournaments (status, field, spectator / display flags), "New tournament" for event managers; rows open the event (Manage for staff, server re-checks role) | done |

## Tests
- `worker/t5_tourformats_core_test.mjs` (pure): **45 passed, 0 failed** — play order wrap, seeding, bracket
  shape/byes/labels/decisions/progress, allowances, team boards (better ball, aggregate, scramble), config cleaning.
- `worker/t5_tournament_formats_test.mjs` (full worker, miniflare): **113 passed, 0 failed** — manual pairing
  (swap/move/lock, refusals, viewer 403, audit), 6-golfer knockout (byes, stale bracket, 5&4 without no-card,
  concession + clear with reason, halved → extra holes at the 20th, child-round semis, final, champion/runner-up,
  won/lost per golfer), better ball (85%, seats → teams, swap re-forms, frozen rules, gross/net board),
  spectator (minimal payload, consent/initials/full, to-par strings, rotate/revoke, bad-key 429, bracket, draft
  never shown), clubhouse display (tv key, opt-in, wrong key, disable revokes, staff preview), series flights and
  guest series pass accumulation.
- `ux/tournament_t5_test.mjs` (running app, Playwright): **120 passed, 0 failed** — organizer taps to swap,
  Move here, locks a group; creates a spectator link; seeds the bracket from Manage; records a concession
  from the bracket; Course management lists events with flags; golfer on a shotgun group resumes on hole 1
  after playing start–18, Previous wraps to 18, the round ends on the hole before the start; golfer sees their
  bye / match; team board with own team + Individuals switch; name consent; spectator sees consenting name
  only; clubhouse TV rotates to the tournament; organizer turns the link off and the spectator page says so.
  No horizontal scroll, no page errors, small text ≥ 4.5:1 on every new surface in Signature and Daylight.
  (The test's contrast helper parses Chromium's `color(srgb …)` output of `color-mix()`, which the older
  helper copied from `tournament_t3_shots.mjs` read as black.)
- Registered in `run_all_tests.sh` (two worker suites + `t5formats_bundle.mjs` build line).
- Full suite `bash run_all_tests.sh`: **3913 passed, 0 failed, 103 suites green** (baseline 3755 / 101 + the two
  new suites: 45 + 113).
- Gates (running app): `ux/tournament_test.mjs` **185 passed, 0 failed**; `ux/tournament_t3_shots.mjs` **43 passed,
  0 failed**; `ux/hole_parity_test.mjs` **2099 passed, 0 failed**; `ux/p5_pace_test.mjs` **105 passed, 0 failed**.
  (One earlier hole-parity run, made while the T5 Playwright test ran in parallel, showed two "cup singles row is a
  44x44 hit target" misses; the same suite run alone passed in full. The Cup screen is untouched by this work.)
- No existing assertion was changed. Screenshots other suites regenerated were reverted before committing.

## Screenshots (this folder)
390x844 and 1280, Signature and Daylight: `t5_pairing_*`, `t5_share_*`, `t5_bracket_organizer_*`,
`t5_decide_sheet_*`, `t5_bracket_golfer_*`, `t5_team_board_*`, `t5_coursemgmt_*`, `t5_watch_*`,
`t5_watch_revoked_*`; clubhouse display at 1280: `t5_clubtv_1280_*`.

## Failure paths exercised
Locked-group move/swap (409 group-locked), swap within a group, swap of a golfer with scores once live,
viewer role (403); start with no/stale bracket; draw on a match event (use-bracket); entries after start;
round close with an undecided match (409 matches-undecided, lists matches); extra holes on a non-halved
match or before the 19th; concession overturning a match won on the cards; clearing without a reason;
shorten/cancel a match round (not-for-match-play); team rule change after start (rules-frozen); bad
spectator key (403 → 429 after 10); rotated/revoked key (403 at once; the page says the link is no longer
active); display key wrong/disabled (403); draft event never shown; guest series link for account entries
is a no-op.

## Limitations / deferred (honest)
- Privacy applies to the public surfaces (spectator link, clubhouse display). The event page itself and the
  round (`/api/round/CODE`) still show names to anyone holding the event code, as before.
- Live match status is not shown in the Round screen header (the golfer sees it on the event page and bracket).
- Golfers cannot concede from their phone; the committee records concessions (audited).
- No team match play (four-ball match play bracket); brackets are singles only, max 16 golfers (4 rounds).
- Team events are single-round; the team board is computed live from cards (no separate official team
  snapshot — the individual official result is snapshotted as before).
- The spectator page does not show series standings.
- Series pass is per device: a guest who changes phones starts a new identity (by design — nothing personal
  is stored).
- Battery appearance not screenshotted (same tokens as Signature; the shared contrast tokens are used).
- Shotgun play order is applied in the Round screen for tournament groups only; the Cup / league screens keep
  their linear order (they pass no start hole).
