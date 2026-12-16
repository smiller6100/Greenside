# WS-B — Ryder Cup commissioner workflow + seat recovery / security (review notes)

Status: **merged into dev at `e27f9cc`; not deployed.** (Workstream commit `2b54250`; reconciled by WS-LG against git ancestry of `claude/cool-gates-flb7v7`. Production remains `0c42f26`.) Base `origin/claude/cool-gates-flb7v7`
(914a02f). Screenshots in this folder: JPEG, deviceScaleFactor 1, 390x844 and 1280x860, Signature and Daylight
(Battery Saver is contrast-tested in the running-app test; not screenshotted).

Out of scope here on purpose (another workstream): the Cup score save / offline path (`Cup.tsx` MatchView,
`ScoreEditor.tsx`) and the score/stat permission code in `CupEvent` (`score`, `stat` cases) — untouched.

## 1. Commissioner journey (what changed)

| Step | Before | Now |
|---|---|---|
| Create | Name, teams, 3 rule groups, "runs on a demo course", duplicate "join with a code" field; commissioner then had to add themselves on the hub | One screen: name, teams, **Course & tees** (shared picker, optional), **I'm playing too** (signed in: seated at once as an account golfer, name + handicap index from the account — nothing re-asked), **Rules** collapsed to one summary row ("Match play · Net off low · putts & fairways — Change"). Duplicate join field removed (Cup home has it). |
| Join card | Name prefilled; handicap typed | Handicap prefilled from the account's handicap index too |
| Players & teams | Invite, assign one by one | Invite + **Seats & devices** side by side; **Balance by handicap** places every waiting golfer (equal counts, then the weaker side gets the better player) |
| Schedule | A session needed a typed name; pairing selects offered everyone | Add-session form is open when there are none; name optional and automatic ("Four-Ball", "Four-Ball 2"); pairing selects offer only golfers **not already paired in that session**; Add match disabled until both sides are complete; **Pair the rest by handicap (n)**; remove buttons hidden on scored matches/sessions (server already refused) |
| Per-session course + tee | Existing (P3 shared picker per session, locked once scored) | Unchanged; visible on every session card |
| Start & monitor | Start session; counts | Started sessions list their matches with live status; **one tap opens the match** (resume / check / correct) |
| Finalize | Finalize (reason when early), reopen, corrections, audit | Unchanged UI, plus: a finalized Cup opens setup on Finalize with a "locked" note; every other step is disabled; seats are locked |
| Denials | Shown only inside the invite sheet | Any commissioner refusal shows as a dismissible alert in setup |
| Checklist model | Setup duplicated the readiness rules | Setup uses `lib/cupState.setupSteps` (the same model the hub's next-action card uses) |

## 2. Seat recovery: "Seats & devices" (`src/components/cup/SeatManager.tsx`)

Reached from setup (Players & teams) or the hub Teams tab (phone icon next to each golfer, or "manage all seats").
Each row shows server state (never a secret): *On a device / Signed in on a device / Not linked yet / Not signed in
yet / Link sent · expires …*.

- **Guest, never linked** (e.g. added from the app): **Send seat link**.
- **Guest, linked** (lost / new phone): **New device** → confirm → server `seatRotate`: mints a new one-time code
  (72 h, single use) that **replaces** any earlier code (old link dead at once) and **rotates the credential now**
  (the lost phone is cut off immediately, not at redemption).
- The link is shown **once**: QR, Text (`sms:`), Email (`mailto:`), Copy, native Share; "Done"/close forgets it.
  `seatList` reports only "pending + expiry", never the code. No paid SMS/email.
- **Account golfer**: **Sign out device** → confirm → credential rotated; the golfer signs in on the new phone (the
  authenticated `/account` bind gives the new credential). No link exists for account seats.
- The commissioner never receives a scoring credential. List refreshes live (`seatsChanged` nudge, no payload).

## 3. Server changes (`worker/CupEvent.ts`; additive, no new DO class, no migration, no renamed keys)

1. `seatRotate` completed for guest seats (above); account behaviour unchanged. Legacy `seatCode` kept for old clients.
2. New `seatList` (commissioner only): `{linked, account, codeExpiresAt}` per roster id.
3. **Finalized lockdown**: once `finalizedAt` is set, every mutating message is refused (`meta`, course messages, roster,
   captains, draft, sessions, matches, `inviteReset`, `seatCode`, `seatRotate`, `join`, `claim`) and `/acct` (account
   claim/join) returns 409 `finalized`. Still allowed: the commissioner's audited corrections (`score`, reason
   required — existing logic), `cupFinalize` reopen (audited), read-only `inviteGet`/`seatList`, chat.
   (Changed one earlier assertion that allowed a guest claim after finalize, per the owner rule "no claims".)
4. **Chat identity**: sender must hold a seat credential or the commissioner token; the name comes from the roster
   (`by` = seat id); the client marks "mine" by seat id, not by name. Spectators can't post.
5. **One match per golfer per session** enforced in `matchAdd`.
6. **Lost update fixed**: `rosterAdd` re-reads state after its account lookups (input gate open) — a concurrent change
   can no longer be overwritten.
7. **Ids from the CSPRNG**: server `rid()` uses `crypto.getRandomValues`; guest seat ids are 14 chars. Client guest id
   (`newGuestId`) uses `crypto.getRandomValues` (was `Math.random`).

## 4. "No name-based or predictable-id seat ownership" — proof

Identity is `resolveActor(playerTokens, data.ptoken)` (a 122-bit `crypto.randomUUID` credential); account seats bind
only via the Worker-verified account (`x-account-id` + secret). Grep at the commit:

```
$ grep -n "Math.random" worker/CupEvent.ts src/screens/Cup.tsx src/components/cup/*.tsx
src/screens/Cup.tsx: const reqId = Date.now().toString(36) + "-" + Math.random()...   (x2, MatchView score reqIds:
                     request correlation only, not identity; in the other workstream's area, left as is)
$ grep -nE "\.name ... [!=]==" worker/CupEvent.ts src/screens/Cup.tsx src/components/cup/*.tsx
worker/CupEvent.ts  if (name && name !== existing.name)  -> rename by the VERIFIED account owner (/acct)
worker/CupEvent.ts  dupName = ... r.name...toLowerCase() === name...  -> duplicate-add detection only
src/screens/Cup.tsx cur.name === "Demo Course"  -> placeholder course check
```
The chat `m.name === mePlayer.name` comparison was the last name-based identity check; it is gone. The same proof
runs as assertions in `worker/cup_commish_security_test.mjs` (static section).

## 5. Tests

| Suite | Result | What |
|---|---|---|
| `worker/cup_commish_security_test.mjs` (new, in run_all_tests) | 72/0 | seatList privacy; guest first link; single use; lost device cut off at rotation; old code dead at re-issue; **5 concurrent claims → exactly 1**; account rotate + sign-in recovery (other account / wrong secret refused); revocation; retired seat (rotate refused, pre-removal code dead, invite can't re-create); one match per session; chat identity; rosterAdd race; finalized lockdown (18 message types refused, state byte-identical, no claims / joins / account claims, players can't score, correction needs reason + audited, reopen); static proof |
| `worker/cup_seat_security2_test.mjs` (updated) | 37/0 | 2 assertions updated to the new rules (guest `seatRotate` returns a code; no claims after finalize) |
| `ux/cup_commish_test.mjs` (new, running app) | 155/0 | the whole commissioner journey above in the real SPA + worker, two real phones for the seat recovery, appearances, 390/1280, contrast >= 4.5:1 sampled on every new element, no horizontal overflow |
| `ux/cup_hub_test.mjs` | 101/0 | unchanged |
| `ux/rshared2_invite_test.mjs` | 72/0 | unchanged |
| `ux/hole_parity_test.mjs` | 820/0 | unchanged (run on a free port copy; 8931 was busy with another workstream) |
| `bash run_all_tests.sh` | 3137/0, 87 suites green | baseline 3064/0 + 72 new + 1 updated |

## 6. Limitations / deferred

- Commissioner `stat` edits after finalize are still allowed and not audited — that code is in the score/stat
  permission area owned by the other workstream; flagged for them.
- Seat rotation of a guest cuts the old device off at issue; if the commissioner rotates the wrong golfer, that golfer
  needs the new link (shown once; re-issue is one tap).
- "Pair the rest" pairs by handicap order (best v best); it does not optimise for prior opponents or partners.
- "Balance by handicap" is greedy; captains' draft remains the alternative.
- Seat link expiry is displayed in the commissioner's local time.
- Chat after finalize stays open (social, not event data); spectators can't post at all now (behaviour change).
- Screenshots of Battery Saver were not captured (contrast asserted in the test).

## 7. Screens (this folder)

create_390_daylight, create_1280 · setup_teams_390 · setup_schedule_390 / _390_daylight / _1280_signature /
_1280_daylight · seats_list_390 · seat_link_390 / _390_daylight / _1280_signature / _1280_daylight ·
seat_confirm_390 · seat_account_390 · setup_monitor_390 · setup_final_locked_390
