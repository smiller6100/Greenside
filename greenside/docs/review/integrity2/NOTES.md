# Integrity 2 — competition integrity + league completion

> **Deployment status (reconciled 2026-12-16 against git + GitHub Actions; see `docs/GS2_DEPLOY_ROLLBACK.md`):** merged into `claude/cool-gates-flb7v7` and **deployed to production as `6031c64`** (dev `8edf83d`, Actions run 49828648937, success). It remains in production through every later promotion (current production `0c42f26`). Deployment is not independent review or physical acceptance: unless a row below says otherwise, those states are still open.

Branch base: `claude/cool-gates-flb7v7` @ `b9c336f`. Scope: six follow-up items from the independent review of
`docs/review/leagues/INTEGRITY_NOTES.md` and `docs/review/cup/NOTES.md` (league identity, score conflicts,
eligibility and revision enforcement, admin filing by round code, a single match engine, Ryder Cup seat security).

Constraints held: no new Durable Object classes, no Wrangler migrations, no paid services. Every new stored field
is additive inside an existing DO key (League `events[].results[].elig`, season `matchFormat`/`matchAllowance`,
GolfRound `sconf` key in the same DO storage). Old clients keep working (see item 3). No emojis in the UI.

Seven states: **Des** designed · **Imp** implemented · **FV** functionally verified (automated, running app) ·
**IV** integration verified (real Worker + League + GolfRound / CupEvent DOs) · **IR** independently reviewed ·
**Dep** deployed · **PA** physically accepted on the owner's iPhone. `◐` = partially met (see note).

| Item | Des | Imp | FV | IV | IR | Dep | PA | Evidence |
|---|---|---|---|---|---|---|---|---|
| 1 League identity: a name never makes a card official | ✓ | ✓ | ✓ | ✓ | — | — | — | `worker/integrity2_league_test.mjs` §identity, `integrity2_league_core_test.mjs`, UX §11 (file by code → "Matched by name only") |
| 2 Unresolved score conflicts block eligibility | ✓ | ✓ | ✓ | ✓ | — | — | — | `integrity2_league_test.mjs` §conflicts (real GolfRound op protocol) |
| 3 Eligibility, finalized, mandatory `ifRev` on every path | ✓ | ✓ | ✓ | ✓ | — | — | — | `integrity2_league_test.mjs` §eligibility/§revisions/§concurrency |
| 4 Admin "File a round" by code | ✓ | ✓ | ✓ | ✓ | — | — | — | UX §11 + screenshots below; DO §file-by-code |
| 5 One match engine; allowances; two-man better ball | ✓ | ✓ | ✓ | ◐ | — | — | — | `integrity2_league_core_test.mjs` §match; UX §11 season sheet. ◐: better ball verified at engine + DO level; no running-app pairing of a better-ball week with real cards |
| 6 Ryder Cup invitation / seat security | ✓ | ✓ | ✓ | ✓ | — | — | — | `worker/cup_seat_security2_test.mjs` (36), plus existing `cup_roster_security_test` (59), `cup_invite_test` (32) |

When written, nothing in this workstream was deployed or pushed. It has since been merged and deployed
(`6031c64`, see the status line at the top), so every **Dep** cell above is now met; it is still not independently reviewed.

---

## 1. League identity — name matching never establishes official attribution

**Defect.** `associate()` in `src/lib/leagueCore.ts` set `official: proven || sameName`, so any card whose scorecard
name matched a member became official for that member, and a member could "confirm" another golfer's card by
pressing "It's mine".

**Fix.**
- `associate()` now sets `official: proven` only. A same-name card without proof is held pending with reason
  `unverified` ("Not verified on this round — the league admin confirms"); a different name stays `name_differs`.
- New `proofEstablishes(proof, player, member, others)` decides whether a Worker-built proof attaches a round player
  to a member: a verified **account** association always does; a **player-key** (the per-player round key held by that
  golfer's device) does when the card name matches or does not belong to another active member or this week's
  substitute; a **round-host** token only for the same name (a scorekeeper holding the host token can't re-point a
  playing partner's card to himself).
- Proofs are built **only by the Worker**: `worker/index.ts verifyRound()` calls GolfRound's internal
  `/league-verify` with the player key, host token and (for managed outings) the authenticated account id
  (`RegStore.accountSlot` → `resumeEligibility`). Client-supplied `proof`/`accountId` bodies are discarded.
- Account proofs are accepted by the League DO only when the proof's account equals the member's linked `accountId`.
- `/confirm` ("It's mine") now requires a Worker proof for that round player (key from the member's device, or the
  account route). Without one it returns `403 verify_required` and the admin confirms instead. "It's mine" is shown
  only for reasons where the member could hold a key (not for `unverified`/`name_differs`).
- Corrections (`isCorrection`) match a previous card by `playerId` when known, never just by name.
- Admin assignment and admin "Confirm" remain the authenticated association path for golfers without keys.

**Adversarial evidence** (`worker/integrity2_league_test.mjs`, 55 tests, real Worker + League + GolfRound DOs):
same-name unrelated round files nothing official; declaring `gs:me` without its key proves nothing; another player's
key, a guessed key, and the right player id from a *different* round are all refused; forged account proofs /
`accountId` in the body are ignored; a verified account does not prove a casual (unmanaged) round; account proof naming
another member's account or a member with no linked account is not official; a scorekeeper holding Bo's key can't file
Bo's card as his own; a member's proof for someone else's player can't confirm her own card; conflicting identities
(player verified for Cy can't be claimed by Bo even with the key; admin assignment never silently re-points a verified
association); substitutes (member with a sub can't file her own card; sub's card keeps its identity; the replaced
member can't confirm the sub's card); legacy recovery (no key on the device → `verify_required`, admin confirms; with
her key Mallory confirms her own card).

## 2. Unresolved authoritative score conflicts are exposed and refused

**Fix.** GolfRound records an unresolved conflict when a *losing* score/clear op carries a different value than the
stored cell (`sconf[cellKey] = { rev, pid, hole, at }`, written in the same storage put as `appliedOps`). A later
winning edit on the cell ("Keep mine"), a legacy cell write, or a `conflictAck { opId }` socket message ("Use theirs",
sent by `useRound.useServer`, validated under the write lock against the op's recorded conflict and `canEditWho`)
clears it. `/league-verify` returns `conflicts: [{ playerId, hole }]` (read-only, internal — no public route reaches it).
The Worker passes them as `roundState.conflicts`; `checkEligibility` refuses the card with a message naming the player
and hole.

**Evidence:** stale edit from a second device conflicts → card refused; client can't clear it by sending its own round
state; same-value losing edit is not a conflict; unknown op ack clears nothing; after "Use theirs" the card is
eligible; a new conflict blocks the correction re-submission; "Keep mine" resolves it.

## 3. Eligibility + finalized restrictions on every path; mandatory `ifRev` for current clients

**Fix.**
- Week edits that hold cards: date/season change refused; course change refused; holes/pars/tee re-checked against
  stored cards with `storedCardEligible` (`has_results`). Renaming is still allowed. Cards filed with an admin override
  carry `elig: ["date"|"tee"]` so a later re-check honours the recorded override, never re-opens it silently.
- Finalized weeks: submit, file-by-code, confirm and redefinition are refused.
- `ifRev`: the current SPA sends `x-league-client: 2` (forwarded by the Worker). For such clients every admin
  official mutation (event.save, sub.set/clear, results confirm/reject, file-by-code into a week) **requires** `ifRev`
  (`409 rev_required` otherwise). Old clients without the header keep the previous optional behaviour.
- Concurrency: League DO POSTs are serialized with an in-object mutex (`serial()`); previously two admin mutations with
  the same `ifRev` could both apply because body reads yield the input gate.

**Evidence:** moving/re-defining a week under cards refused (date, 9 vs 18 holes, mismatched pars); missing `ifRev`
refused for event.save/sub.clear/file-by-code; two admins pressing "Confirm all" at once → one applies, the other is
told it is stale; final-week refusals; members can't override eligibility.

## 4. Admin "File a round" by code

**UI.** Week page (admin, non-final week) → **File a round** → sheet with Round code + League week (non-final weeks).
Results come back in the sheet; date / tee mismatches offer "File anyway — played on another date / different tees
(kept in the week's history)". Stale revisions reload the week. 9 vs 18 holes is never overridable.

**Server.** Same `/submit` path as everyone else: Worker verification (proof + conflicts), `checkEligibility`, audit,
idempotency, `ifRev` required. The admin's chosen week is authoritative; the name match is only a suggestion — cards
without proof land pending for the admin to confirm (which is the authenticated association).

Screenshots (390, Signature): `file_round_390_signature.png` (sheet after filing: "Cal Diaz, Dot Ward need to confirm"),
`match_after_confirm_390_signature.png` (after the commissioner confirms, the second match resolves: Halved · 10–10).

## 5. One match engine; handicap allowance; two-man better ball

**Fix.** `src/lib/leagueMatch.ts` no longer has its own hole-by-hole logic: it computes per-hole nets with
`strokesOn` (shared), feeds them to `cup.ts computeMatch` and formats with `matchStatus.ts` (same "3&2", "1 UP",
"Halved", "thru N · Dormie" text as the Ryder Cup hub). League points stay in league code
(`playSides`/`matchBoard`). New season settings: **Matches** (Singles / Better ball) and **Handicap allowance**
(100/95/90/85/80; defaults 100% singles, 90% better ball, strokes given off the lowest handicap in the match). Settings
are frozen into a finalized week's rules so later season edits can't re-score history. Pairings sheet shows four
selects per match in better ball; auto-pairing pairs 1+4 v 2+3 by standings. Season rules note now describes the
chosen format and allowance.

Screenshot: `season_match_format_390_signature.png`.

## 6. Ryder Cup invitation / seat security

Verified (`worker/cup_seat_security2_test.mjs`, 36 tests): invite reset kills the old invite while existing guests keep
scoring with their credentials; the shared invite never takes over an existing seat (no credential, no profile change,
no scoring); four devices redeeming one recovery code concurrently → exactly one wins, credential rotated, old device
can't score; three devices joining the same new guest id concurrently → one seat, one credential; captains / players /
wrong tokens can't mint recovery codes; removed golfer's credential stops; account seats recover by sign-in on a second
device; another account can't recover them (body `acctId` ignored); finalized Cup accepts no new seats (invite or
account route) and no score changes, but a guest can still recover a seat to view the record.

**Fixed (found during verification):**
- **Recovery-code expiry.** Seat codes had no lifetime. Now 72 h (`SEAT_CODE_TTL`); an expired code is deleted and
  refused with "This recovery link has expired. Ask the commissioner for a new one." Codes remain single use.
  `CUP_SEAT_TTL_MS` is a test seam that can only *shorten* the lifetime; it is not set in production.
- **Retired seat re-creation.** A removed golfer's id still referenced by a match or as a captain could be re-created
  through the shared invite, inheriting that match slot. Now refused (`seat-retired`); the commissioner can restore it
  deliberately.
- **Account-seat credential rotation.** New commissioner-only `seatRotate` for account seats (lost phone): rotates the
  token without ever sending it to the commissioner; the golfer signs in on the new phone and receives the new
  credential; the lost phone's credential stops acting. Guest seats keep using recovery codes.

---

## Known limitations

- "Use theirs" while offline leaves the conflict recorded until the next edit or reconnect; the card stays ineligible
  until then (fails safe).
- On casual (unmanaged) rounds any connected socket may edit, so any socket may also `conflictAck`; it can only clear a
  conflict by accepting the stored value.
- Account proofs exist only for managed outings (registration with account slots); casual rounds rely on the
  per-player key or admin confirmation. Account proof is integration-tested at the DO contract level (internal
  `/league-verify` with an account id), not through a full registration journey in the running app.
- A device that created a round holds the host token; host-token proof only attaches same-name cards. Golfers who
  never opened the round on their own phone need the admin to confirm.
- `seatRotate` has no UI yet (`src/screens/Cup.tsx` belongs to the UX workstream); the server operation is ready.
- The Round screen's date-based league submit keeps `ifRev` optional (it targets "this week" rather than a chosen week);
  the week-chosen paths (file-by-code, confirm, week edits) require it.
- Better ball is verified at engine and DO level; no running-app walkthrough of a better-ball week with real cards yet.
- `src/styles.css` contains a pre-existing stray `=======` line (present at base) that produces a Vite CSS warning; left
  untouched (not in this workstream's files).
- `ux/cup_hub_test.mjs` crashed once at start-up when run immediately after another Playwright suite; four subsequent
  runs passed 101/0. Looks environmental (port/teardown timing), not related to these changes.

## Owner acceptance items (iPhone)

1. League week → File a round: enter a round code, see cards held for confirmation, confirm them, match result updates.
2. A golfer opens their own league card from the phone they scored on → "It's mine" confirms; a different phone can't.
3. Two phones edit the same hole; "Use theirs" on one → the card becomes fileable; filing before resolving is refused
   with the player and hole named.
4. Season settings → Match play → Better ball: allowance moves to 90%; pairings sheet shows two golfers per side.
5. Ryder Cup: commissioner issues a recovery link, golfer uses it on a new phone; the old phone can no longer score; an
   old link after 72 h is refused with the expiry message.
