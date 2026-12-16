# Workstream B — Ryder Cup experience + roster security (review notes)

> **Deployment status (reconciled 2026-12-16 against git + GitHub Actions; see `docs/GS2_DEPLOY_ROLLBACK.md`):** merged into `claude/cool-gates-flb7v7` and **deployed to production as `02dd0e4`** (dev `82ddc77`, Actions run 49799894376, success). It remains in production through every later promotion (current production `0c42f26`). Deployment is not independent review or physical acceptance: unless a row below says otherwise, those states are still open.

Branch base: `origin/claude/cool-gates-flb7v7` (written as a worktree commit; since merged and deployed, see above). Screenshots in this folder
(JPEG, deviceScaleFactor 1, 390 / 820 / 1280, Signature / Daylight / Battery; ~1 MB total).

Owner feedback addressed: "clunky and outdated … should feel fun and energized … the flow seems off",
weak team-scoreboard contrast, disconnected navigation, insufficient match-status prominence.

## 1. What changed (journey first)

**Hub (one landing screen for everyone)** — `src/components/cup/CupHub.tsx`
1. Headline board (`CupScoreboard.tsx`): team panels in their own colours (auto-contrast ink; a team
   colour that disappears into the forest canvas is nudged lighter), **confirmed** points big, the live
   **projection** on its own labelled line, a track with solid = confirmed / hatched = projected and
   the winning line(s) marked, then "Eagles need 2½ to win · Hawks need 4½ to win · 6 left". Optional
   **holders** (retain on a tie) change the targets and the wording ("Hawks retain the Cup").
2. **One personal next action**: "Resume your match vs Cal — 2 UP thru 7" (one tap opens the existing
   live match view), "Tee off vs Dee", "You're in — waiting for a team", "Pairings coming soon",
   "Your matches are done — You went 3–0–0 · 3 points for Eagles". Commissioner variants: "Commissioner ·
   0 of 5 ready — Course & tees" → setup opens on that step; while live: "2 matches in play — Manage the
   Cup"; when all final: "Finalize the Cup".
3. Session strip: every session with phase (Final / Live pulse / Upcoming / Closed), its A–B result and
   a progress bar; tap to switch. The live session is selected by default.
4. Tabs **Matches · Teams · You**. Matches: session head (format + rule, course, holes, final/live
   count, Nassau note) and side-vs-side match cards with a big status block in the leader's colour
   ("2&1 · Eagles win", "2 UP · Hawks · thru 12", "Halved · ½ each", "vs · Not started"); your match is
   ringed and listed first. Teams: both squads, captain crown, "you", and (commissioner) a one-time
   recovery link per guest. You: W–L–H, points for your team, putts/FW when tracked, your matches.
5. Desktop ≥1080: board + action + sessions left (sticky), matches right — no long scroll. Tablet: one
   column, two-up match grid.
6. Energy: live pulse pills, session progress, won-match and Cup-won states, and a one-shot
   **celebration** (`Celebration.tsx`) — shown once per device per event, auto-dismisses, tap to close;
   reduced motion = still banner, Battery Saver = no particles/animation.

**Player journey**: invite link → join (unchanged R-SHARED-2 flow) → hub shows team + next action →
one tap into the match (existing personal hole view, untouched for workstream A) → back → hub shows the
updated status / next match → "Your matches are done" with the personal record.

**Commissioner journey** (Setup checklist, progressive disclosure, never re-asks): readiness header
("3 of 5 ready · Next: …"), then Event settings (scoring, **holders**, handicaps, stats) · Course & tees
(per-session course + immutable snapshots unchanged) · Players & teams (invite sheet, captains, draft) ·
Schedule & pairings · **Start & monitor** (start/announce a session; live counts per session) ·
**Finalize the Cup** (finalize; early finalize requires a reason; reopen; **audited result
corrections**; public audit trail).

## 2. Requirements and status (7-state)

States: Designed / Implemented / Functionally verified / Integration verified / Independently reviewed /
Deployed / Physically accepted. When written, nothing here was beyond **Integration verified**. Since then every
row below is **Deployed** (`02dd0e4`); none is independently reviewed or physically accepted yet.

| # | Requirement | Status | Evidence |
|---|---|---|---|
| B1 | Hub: prominent overall score, team names/colours, current session | Integration verified | cup_hub_test §1, §3; hub_player_*.jpg |
| B2 | Points won / remaining / needed to win or retain; holders | Integration verified | cup_matchstatus_test (standing), cup_hub_test §1 need sentence |
| B3 | Confirmed vs projected clearly distinguished | Integration verified | legend + hatched track; cup_hub_test "Projected 3½–1½" |
| B4 | Live match status, upcoming matches, completed session results | Integration verified | session strip + match cards; §1 four-ball/foursomes assertions |
| B5 | Course / tee info per session | Implemented (tee name shows only if the snapshot carries one) | session head; see Limitations |
| B6 | Personal next action, one tap start/resume | Integration verified | "Resume your match vs Cal" → `.mv-head2` → back to hub |
| B7 | Returning golfer sees team, active match, opponent, status | Integration verified | §1 (signed-in Jane, account seat bound) |
| B8 | matchStatus lib: AS, n UP/DOWN, thru, dormie, won n&m, won n UP, lost, halved, Nassau F/B/Overall; singles, four-ball, foursomes, scramble; never stroke totals | Functionally verified | cup_matchstatus_test 59/59 |
| B9 | Consolidated board logic (no duplication) | Implemented | `lib/cupState.ts` now owns course resolution, frozen inputs, results; Cup.tsx imports it |
| B10 | Energy: team accents, live indicator, session progress, won states, one-shot celebration (reduced-motion / battery safe) | Integration verified | §2 battery pulse none; §6 celebration once / quiet / none in battery |
| B11 | Commissioner workflow: checklist w/ completion states, start session, monitor, finalize, audited corrections | Integration verified | cup_hub_test §5, §5b, §6; roster_security finalize/audit |
| B12 | Roster security (see §4) | Functionally verified (miniflare, real worker) | cup_roster_security_test 59/59; cup_invite_test 32/32 |
| B13 | Shared competition primitives for tournaments | Implemented | `src/components/competition/` (API below) |
| B14 | Phone/tablet/desktop × 3 appearances, contrast ≥ 4.5:1 small text | Integration verified | §1/§2 rendered-contrast sampling (16 selectors × 3 appearances), no h-overflow |

## 3. Tests (all green at the commit)

| Suite | Count | What |
|---|---|---|
| `worker/cup_matchstatus_test.mjs` (new, in run_all_tests) | 59 | status language, all formats, Nassau, standing/holder/clinch/retain/tie, sessions, next action, setup steps, frozen handicaps, engine "1 UP" fix |
| `worker/cup_roster_security_test.mjs` (new, in run_all_tests) | 59 | adversarial roster security over HTTP + WebSocket with real accounts |
| `worker/cup_invite_test.mjs` (updated) | 32 | 3 assertions that encoded the old insecure behaviour now assert the secure behaviour (see §4) |
| `ux/cup_hub_test.mjs` (new, running app) | 101 | hub, one-tap resume, sessions, four-ball/foursomes, Teams/You, appearances, 820/1280, spectator, commissioner new/live, start session, clinch + celebration, finalize + audited correction |
| `ux/rshared2_invite_test.mjs` | 72 | unchanged, green |
| `ux/rshared2_addgolfers_test.mjs` | 125 | unchanged, green |
| `bash run_all_tests.sh` | see report | 0 failed |

## 4. Security evidence (server: `worker/CupEvent.ts`, route in `worker/index.ts`)

Findings fixed (each has an adversarial assertion in `cup_roster_security_test.mjs`):
1. **Predictable account ids proved ownership.** Anyone could `claim` (WS) the seat `acct_<id>` of a
   golfer the commissioner had added and receive the scoring credential (TOFU on a public id). Now an
   account seat binds ONLY via `POST /api/cup/<code>/account` — the Worker verifies `x-account-id` +
   `x-account-secret` (`accountAuth`) and forwards the **verified** id to the DO's internal `/acct`
   (hostname `do`; body `acctId`/`id` from the client are ignored). WS `claim`/`join` for `acct_…` ids
   are refused (`account-auth`), except a token-proven owner/commissioner profile edit.
2. **Squatting.** An invite holder could `join` under someone else's `acct_` id before they arrived.
   Refused.
3. **Second device of the same account** now recovers by signing in (gets the seat's credential);
   another account or device cannot.
4. **Unbound guest seats claimable by id** (e.g. commissioner-added guests). Now refused
   (`seat-code-required`).
5. **Existing-seat join issued tokens without an invite** (TOFU via `join` on an unbound existing id).
   Removed.
6. **Guest recovery**: commissioner mints a one-time **seat code** (`seatCode`, admin socket only, never
   in public state; not for account seats) → link `#/cup/<CODE>?seat=<id>.<code>`; claiming it rotates
   the credential (lost device can no longer score) and is single-use.
7. **Lost "youare" / retries**: guest join carries a private random nonce; an identical retry (or claim
   with the nonce) re-delivers the same credential — idempotent, and useless to anyone else.
8. **Account references validated**: `rosterAdd` checks each `acctId` exists (`UserProfile /ident` now
   returns `exists`); per-row outcomes `added / duplicate / unknown-account / invalid-account / invalid /
   full / over-limit`.
9. **Ack after persistence**: `rosterAdded` and `youare` are sent only after the multi-key storage put
   (seat + credential + nonce together); previously `rosterAdded` preceded the save.
10. **Duplicate batches**: `rosterAdd` with a repeated `reqId` replays the stored outcome (last 40 kept),
    adding nobody twice; >24 rows are reported `over-limit`, not silently dropped.
11. **Locks preserved/added**: team moves refused while a draft is on the clock; a golfer with scores
    can't be removed or switch team; pairings must be real roster ids, no one on both sides; a
    finalized Cup refuses player scores (`finalized`), new joins, sessions and pairings; commissioner
    corrections after finalize need a reason; commissioner edits to others' entered scores and all
    post-final edits are written to a public `audit` trail.
12. Commissioner socket never receives a player credential; no credential/nonce/invite/seat code in
    public state (asserted).

All data changes are **additive in-DO fields** (`holder`, `finalizedAt`, `audit`, `sessions[].startedAt`,
storage keys `seatCodes`, `joinNonces`, `rosterReqs`). No new DO class, no migration, existing Cups load
unchanged. GSS Test Golf Club isolation untouched (Cup routes only).

Behaviour change to note: a *signed-out* device can no longer take over an account golfer's seat by
id; the account golfer signs in (the app does the authenticated bind automatically on open/join).

## 5. Shared competition primitives (for tournaments — workstream C)

`src/components/competition/index.tsx` (styles `.cx-*`, end of `styles.css`); colour helpers in
`teamColor.ts` (`inkOn`, `readableOn`, `panelFill`, `markColor`, `contrast`).

```tsx
<CompetitionHeader eyebrow="Ryder Cup" title="Fall Classic" meta="Pine Ridge · 18 holes" right={node} />
<TeamBadge name="Eagles" color="#15392a" size="sm|md" solid? />
<LiveStatus phase="live|upcoming|final" label?="Live" />
<StatusChip text="2 UP" tone="idle|up|down|even|won|lost|halved" />
<MatchCard sides={[{ name, color, players: string[] }, { … }]}
           status={{ text: "2 UP", detail: "thru 7", leader: 0|1|null, phase: "live|upcoming|final" }}
           format="Four-Ball" mine? onClick? testId? />
<TeamScoreboard a={{ name, color, score: "4½", sub? }} b={…} center={node} footer={node} winner="A|B|null" />
```
Status text comes from `src/lib/matchStatus.ts`: `matchStatus(result)`, `fromSide(status, "A"|"B")`,
`withTeam(status, nameOf)`, `formatPoints`, `formatInfo(format)`. Board model:
`src/lib/cupState.ts` (`cupStanding`, `sessionSummaries`, `nextAction`, `setupSteps`, `matchResultFor`, …).

## 6. Limitations / deferred

- **Tees**: Cup course snapshots don't store a tee name, so the session head shows course + holes and
  shows "<tee> tees" only when a snapshot carries `tee`/`teeName`. Tee selection belongs with course
  intelligence (workstream F).
- **Personal hole view** (Map / Matches / Scorecard inside a match) is deliberately untouched for
  workstream A; its header still uses the engine's `statusShort`. Recommend A render status with
  `matchStatus`/`fromSide` for identical wording. The engine's "A 1&0" label for a match won on the
  last hole is fixed in `lib/cup.ts` ("A 1 UP").
- "Start session" announces a session (live on boards); it does not gate scoring (offline scoring and
  early tee-offs keep working by design).
- Account seat bind needs connectivity at first open on a new device (the credential is then cached).
- Celebrations are per device (localStorage), not per account.
- Server-side, stats writes and `chat` are unchanged apart from the finalize lock on stats.

## 7. Owner acceptance items (physical test)

1. Open a Cup you play in on your phone: within one glance — your team, your match, opponent, status,
   and a single "Resume/Start match" button. Tap it, play a hole, back: the hub reflects it.
2. Board readability in sun (Daylight) and on a dark Signature screen: team panels clearly distinct,
   confirmed vs projected obvious.
3. Win a match / clinch: the celebration appears once, feels fun not noisy; Battery Saver shows none.
4. As commissioner from a blank Cup: follow the "next step" card through setup without hunting;
   start a session; correct a score after finalize (reason required) and see it in the audit trail.
5. Security spot-check: sign out on a second phone and open the Cup — you can watch, but cannot take
   an account golfer's seat; a guest who lost their phone gets back in only via your recovery link.
