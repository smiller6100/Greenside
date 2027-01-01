# Leagues — identity & result integrity (workstream D)

> **Deployment status (reconciled 2026-12-16 against git + GitHub Actions; see `docs/GS2_DEPLOY_ROLLBACK.md`):** merged into `claude/cool-gates-flb7v7` and **deployed to production as `02dd0e4`** (dev `82ddc77`, Actions run 49799894376, success). It remains in production through every later promotion (current production `0c42f26`). Deployment is not independent review or physical acceptance: unless a row below says otherwise, those states are still open. The **Dep** column below was written before deployment and is now met for every implemented row.

Branch base: `claude/cool-gates-flb7v7` @ `ddb5e3a`. Scope: the nine gaps (A–I) from the independent league audit.
All enforcement is server-side in the League Durable Object (`worker/League.ts`) through pure policy functions in
`src/lib/leagueCore.ts` (+ `src/lib/leagueMatch.ts`). No new DO classes, no Wrangler migrations: every new field is
additive inside existing DO storage keys (plus two new keys, `audit` and `idem`, in the same League DO).

Seven states: **Des** designed · **Imp** implemented · **FV** functionally verified (automated, running app) ·
**IV** integration verified (real Worker + League + GolfRound DOs) · **IR** independently reviewed · **Dep** deployed ·
**PA** physically accepted on the owner's iPhone. `◐` = partially met (see note).

| Gap | Des | Imp | FV | IV | IR | Dep | PA | Evidence |
|---|---|---|---|---|---|---|---|---|
| A Roster ownership | ✓ | ✓ | ✓ | ✓ | — | — | — | integrity DO §A, UX §9 (invite QR decoded, claim page, account association) |
| B Round participation | ✓ | ✓ | ✓ | ✓ | — | — | — | integrity DO §B, pure `associate` tests |
| C Result attribution | ✓ | ✓ | ✓ | ✓ | — | — | — | integrity DO §C, UX §6 + §9b (pending list, "It's mine") |
| D Finalization lifecycle | ✓ | ✓ | ✓ | ✓ | — | — | — | integrity DO §D (12 refused paths + reopen/audit), pure `lifecycleCheck` |
| E Eligibility | ✓ | ✓ | ✓ | ◐ | — | — | — | integrity DO §E, pure `checkEligibility` tests. IV ◐: score-conflict / bad-score paths are unit-only (GolfRound never stores them in state today) |
| F Historical standings | ✓ | ✓ | ✓ | ✓ | — | — | — | integrity DO §F, pure frozen-rules + former-member tests |
| G Concurrency | ✓ | ✓ | ✓ | ✓ | — | — | — | integrity DO §G (parallel submits, parallel claim redemption, idempotency, stale rev, replace, correction) |
| H Handicaps | ✓ | ✓ | ✓ | ✓ | — | — | — | integrity DO §H, pure WHS 18/9 tests, UX caption + Est./Prov. tags |
| I Match play | ✓ | ✓ | ✓ | ✓ | — | — | — | integrity DO §I, pure match tests, UX §11 (3 appearances) |

## Tests (all green)
| Suite | File | Result |
|---|---|---|
| League core (pure, existing) | `worker/p4_league_core_test.mjs` | 83 / 0 |
| League integrity (pure, new) | `worker/p4_league_integrity_core_test.mjs` | 60 / 0 |
| League DO endpoints (existing, updated to the new policy) | `worker/p4_league_do_test.mjs` | 104 / 0 |
| League integrity, adversarial (new) | `worker/p4_league_integrity_test.mjs` | 101 / 0 |
| Running app (Playwright) | `ux/p4_leagues_test.mjs` | 170 / 0 |
| Full suite | `bash run_all_tests.sh` | 0 failed (the two new suites are registered there) |

## A. Roster ownership
**Fix.** A roster position is owned only through (1) an **admin-issued claim credential** — link, QR and 12-character
code, single use, 14-day expiry, stored as a SHA-256 hash, re-issuing invalidates the previous one, redeeming it
rotates the device credential (so a lost phone is signed out); (2) a **verified GS2 account** already associated with
it (the Worker passes `accountId` only after the account secret verifies); or (3) joining with the league code, which
always creates a **new** position. `code + matching name` now returns `claim_required` (unlinked spot) or
`name_taken` (linked) and never binds. A member can associate their own spot with their verified account
(`/link`, done silently when a signed-in member opens the league). Admin can sign a device out (`member.unlink`).
**Disclosure.** `/info` returns league name + member count only (no names). Legacy `/standings` now needs a member or
admin credential. `/claim-info` reveals only the league name and the one position the code opens, and shares the join
rate limit. Open-invite status is admin-only.
**Adversarial evidence.** name takeover refused; guessed code refused; old code dead after re-issue; three devices
redeeming one code concurrently → exactly one succeeds; unverified `accountId` in the body ignored; account already on
another spot can't be linked; a linked spot can't be re-pointed to another account; removed member's device and
account refused.
**Guest convenience.** A guest (no account) scans the QR / opens the link → one tap "Join as Bo Lee".

## B. Round participation
**Fix.** The Worker builds a **round proof** for the submitter's declared player (`gs:me` on their device): the
round's per-player key (`sk`, minted once when the player was created) or the round's host token, checked by a new
internal, boolean-only `GolfRound /league-verify` endpoint (not reachable from any public route). The League DO never
accepts a client-supplied proof or round state. `leagueCore.associate` decides: a player already associated with a
member for this round/week is never re-associated by name (`player_taken`); two players with my name → `ambiguous_self`;
a host token alone does not make a differently-named player mine. The old `accountId` check on round players was
removed — round player objects are client-written at round creation, so they were never a verified identity.
**Adversarial evidence.** Mallory declares Cy's key-verified player → 409; wrong key → no proof, card waits for the
admin; forged `proof` object in the body ignored; non-player member → 403.

## C. Result attribution
**Fix.** `matchPlayers` (name-only) is no longer used for attribution (kept as a documented legacy helper). Official
cards: the submitter's own card (league credential, upgraded to `player-key` / `round-host` method when proven) and the
admin's **explicit** assignment (`assign: { playerId: "m:<member>" | "s:<member>" }`). Every other card — teammates
(name suggestion), substitutes, a self-card whose name differs without a key — is stored in `ev.pending` and never
counts until **that member** confirms it (`/confirm`, "It's mine" / "Not mine") or the admin confirms/rejects it.
Substitute cards are admin-confirmed only. Each result records `assoc {method, by, at, playerId}`.
**Substitutes.** `EventSub.id` is the substitute's own golfer identity; a sub card stores `subId` + `playedBy` (the
sub) separately from `memberId` (the member receiving points). A sub can't be added for a member who already has
their own card this week.

## D. Finalization lifecycle
**Fix.** One policy, `leagueCore.lifecycleCheck`, used by every week-mutating path: submit (members **and** admins),
member confirm/reject, sub.set/clear, result.remove/confirm/reject, event.relock/delete, material event.save (date,
holes, course), pairings, and season.delete (refused while it holds a final week). A final week changes only via
`event.reopen` with a **required reason**. Finalize is refused while cards await confirmation. Every change bumps
`ev.rev` and appends to `ev.audit` (`at, by, op, memberId, roundCode, reason, detail, rev`, newest 200; admin-only);
removed / replaced cards are summarised in the audit. Renaming a final week is allowed (not part of the result).
UI: Substitutes / Pairings / Delete / Remove-result are hidden on a final week; Reopen asks for the reason.

## E. Eligibility
`leagueCore.checkEligibility`: environment (test vs prod), individual ball (scramble / team scores refused), hole
count, hole identities (front vs back nine), course pars and catalog course id, tee, played date **in the league's
time zone** (`meta.tz`, set at creation from the creator's device; existing leagues get the admin device's zone the
first time the admin opens them; until then the instant must fall on the event date in some zone UTC−12…UTC+14),
score sanity (integers 1–30) and unresolved score conflicts. Event identity: an explicit `eventId` must exist in a
season; a date alone must name exactly one week (`choose_event` otherwise). Only the admin may knowingly override the
**date** or **tee** check, which is written to the audit (`eligibility.override`). Round lifecycle: GolfRound has no
explicit "finished" state, so an unfinished card is stored but never ranked (unchanged), and finalizing keeps it
unranked.

## F. Historical standings
Removing a member is a **soft removal** (`removedAt`; device credential and open invite revoked): their results stay
on each week and in season standings (marked "Former member"); a former member who never played drops off. Members
hard-deleted before this change are reconstructed as former members from the week's lock / card. Admin can restore.
Finalizing stores `ev.final.rules` (format, points, participation, substitutes rule, flights, match points); a final
week is always scored by its frozen rules + lock, so later season edits, flight changes or handicap changes never alter
it (asserted board-for-board). Weeks finalized before this change are back-filled once with the season's rules as they
stand at upgrade time.

## G. Concurrency
Optional `ifRev` (If-Match) on every week change and on member confirmation → `409 stale` with the current revision
(the UI sends the revision it displayed and reloads on stale). Idempotency keys on submit and confirm (24 h replay;
refusals are not cached, so a retry re-evaluates). The Round screen's submit retries once on a dropped connection
with the same key. An official card is **never** silently replaced by a different round: members get `kept`; the admin
must pass `replace` (per member), and the replaced card is kept in the audit. Re-submitting the same round is a
correction (`result.correct`, audited); an identical re-submission changes nothing (no revision bump). DO handlers
keep storage reads and writes free of non-storage awaits so concurrent requests serialise (claim hashing happens
before the roster read). Evidence: 5 parallel submissions for one member → exactly one official card, 4 kept, one
revision bump.

## H. Handicaps
Course handicap uses the **event course's** rating/slope (picked by the admin from the catalog), never the round's.
`cleanCourse` keeps only plausible values (rating 25–85, slope 55–155). 18-hole rating → WHS; a 9-hole rating over a
nine → WHS 9-hole formula on the 18-hole allocation scale; an 18-hole rating is never applied to a nine. Each card
records `chMethod` and `hcpStatus`: `league` (admin-entered index), `estimated` (the golfer's own GS2 index at join,
or a substitute's index) and `provisional` (no index — round card handicap). The board shows "Est." / "Prov." next to
the handicap; the card caption names the index and rating/slope used; the roster labels GS2 indexes "GS2 est.".

## I. Match play
Season format **Match play** with `matchPoints { hole, match }` (defaults 1 per hole won, halves split, 2 for the
match, halved match split). Weekly pairings (admin sheet or "Pair automatically" by standings within flight: 1v2,
3v4). Net match: higher course handicap receives the full difference by stroke index (golf.ts `strokesOn`). Status
text "3 & 2", "1 UP", "AS", "2 UP thru 7"; a match counts only when both cards are complete on the same holes; on a
final week a missing opponent → win by forfeit (match points only). Weekly board ranks match points (W / L / H / W/O);
season standings total them (drop-worst applies). Pure logic is in `src/lib/leagueMatch.ts` — **`src/lib/matchStatus.ts`
did not exist in this tree**; the file header documents how to swap its hole-by-hole/status functions for the shared
Ryder Cup module once it lands, keeping only the league points layer.

## Migration / backward compatibility
- No storage keys renamed. New: `audit`, `idem`. New optional fields: member `claimHash/claimExp/removedAt`; event
  `rev/pending/audit/final/pairings`; sub `id`; result `playerId/assoc/hcpStatus/chMethod/subId`; season `matchPoints`;
  meta `tz`. Absent = old behaviour (rev 0, nothing pending, no frozen rules → back-filled on first load if final).
- Existing member tokens keep working; existing results without `playerId` still count and a re-submission of the same
  round is treated as a correction.
- Behaviour changes owners will notice: (1) a teammate's card filed by someone else now waits for confirmation;
  (2) admin-added golfers need an invite link instead of joining by name; (3) admins submitting a round get name
  *suggestions* to confirm (or pass explicit assignments); (4) a final week must be reopened with a reason;
  (5) dates are checked in the league's time zone, and the admin can override date/tee only knowingly.
- `/info` no longer lists member names; `/standings` needs a league credential (no in-app caller used either).

## Limitations / deferred
- Everyday rounds carry no verified account on round players, so a golfer whose device never received a per-player key
  (e.g. a player typed in by the host) is associated through their league credential + name, or the admin. When round
  players gain verified accounts, `associate` can accept them as a proof method.
- Score conflicts are enforced only if GolfRound exposes them in state (`conflicts`); today conflicts are resolved
  inside GolfRound's op log, so the check is defensive.
- No admin "file a round by code" form in Leagues yet: the admin submits from the Round screen (cards become
  suggestions → "Confirm all") or via the API with explicit assignments.
- Season-level rule changes (drop-worst) still apply to the whole season by design; only weekly scoring is frozen.
- Match play: no handicap allowance other than 100 %, no team (2-man) match play, no automatic rotation schedule.
- The audit is per week (and league-level for identity events) and capped; no export yet.

## Owner acceptance items (on iPhone)
1. As admin: Roster → a golfer → **Create invite link**; scan the QR with a second phone → "Join as …" → the golfer
   sees their row highlighted. Join with the code using the same name on a third phone → refused with the invite hint.
2. Score a foursome; one golfer taps **Submit to league** → their own card counts; the others see "confirm it's yours"
   on the league home → **It's mine** → card appears on the board.
3. As admin: open the week → **Awaiting confirmation** → Confirm / Reject / Confirm all; try **Finalize** while cards
   wait (refused), then finalize; confirm Substitutes / Delete are gone; **Reopen** asks for a reason.
4. After finalizing, change the season's points or a golfer's index → the final week's board is unchanged.
5. Remove a member who played → they stay in the standings as "Former member"; restore them.
6. Set a season to **Match play**, set or auto-pair the week, file two cards → match status ("2 & 1") and points.
7. Check "Est." / "Prov." handicap tags and the card caption (index + rating/slope) in all three appearances.

## Screenshots (new, `docs/review/leagues/`)
`event_pending_390_signature.png`, `member_invite_390_signature.png`, `claim_390_signature.png`,
`event_confirm_390_member.png`, `match_event_390_{signature,daylight,battery}.png`, `match_pairings_390_signature.png`.
Existing league screenshots were not re-committed (the same run regenerates them).
