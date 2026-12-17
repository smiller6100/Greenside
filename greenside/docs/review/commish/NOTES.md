# COMMISH — multiple commissioners for Ryder Cups and leagues (O5-02, O5-03, O5-04)

Status: committed in worktree `470337f` (merge of dev 38c9d2f into COMMISH; this line in the follow-up commit); not merged into dev, not deployed.

## What changed

### Model (server-authoritative, bound to accounts)
- **`worker/commissioners.ts`** (new, pure): the one permission helper both event types use.
  - `isCommissioner(event, account)`, `roleOf`, `can(event, account, capability)`.
  - Roles and capabilities:
    - `lead`: settings, appoint, remove, transfer.
    - `co`: settings, appoint, stepDown.
  - Operations: `appoint`, `remove`, `leave`, `transferLead`, `recoverLead`, `seedLead`.
  - Helpers: `tokenOwner` (constant-time compare; a credential counts only while its account is still listed), a single-use co-commissioner invite (72 h), `publicList`, `pushAudit`.
  - **COURSE-COMP layering:** add `ROLE_CAPS.facility_staff = [...]` and register `addRoleResolver((ev, acct) => …)`. `isCommissioner` and `can` then honour it without any change to the account rules. The unit test covers this.
- **Exactly one lead, always.**
  - Nobody can remove the lead, and the lead can't step down.
  - The lead role moves only by an explicit hand-over (`transfer`) or the documented recovery.
  - The last commissioner can never be removed.
- **What a role does not grant (O5-04).** Being a commissioner is not golfer, captain, group-scorer or course-staff authority.
  - **Cup statistics:** during play a commissioner is held to the golfer rules: their own stats only, or in group mode a participant's unrecorded entries. Another golfer's stats can be changed only as an **audited, reason-required correction of a finalized Cup**, which is the existing committee path.
  - **Scores are unchanged.** A commissioner may still correct a score; any change to a score someone else entered is audited.
  - Appointing someone never gives them a roster seat, a captaincy or a seat credential.

### Ryder Cup (`worker/CupEvent.ts` small labelled edits + `worker/cupCommish.ts` new)
- **Public state:** `state.commissioners` (cid, acct, name, role, since) and `state.roleAudit`.
- **Private storage:** per-account credentials in `commishTok`, the co-commissioner invite in `commishInv`. Both are new keys; nothing was renamed.
- **`commishAuth` runs on every socket message and every internal request** (score, settings, `/acct`, pace-attach):
  - Once accounts govern, only a live per-account credential counts.
  - Removing someone deletes their credential in the same atomic put as the list, so an already-open socket, a queued op or a new connection is refused from the next message.
  - The legacy admin token counts only while no commissioner account exists.
- **New create:** a signed-in creator is verified by the Worker and becomes the lead. The returned `adminToken` is that account's own credential, so the existing client storage key, CUP3 account stash and op fingerprint all keep working. A forged `commish` field in the body is ignored (trusted fields go last).
- **Route `POST /api/cup/<code>/commish`** (account-authenticated; the verified id is forwarded, never a client id). Actions:
  - `claim`: get my credential on any device, or migrate a legacy Cup with its token.
  - `appoint`: an account seat from the roster. A guest seat is refused with a pointer to the link.
  - `remove`, `leave`, `transfer`.
  - `invite` / `inviteGet` / `inviteRevoke`.
  - `accept`: requires sign-in. The link is single use and dies if its creator loses the role.
- **Finalized Cup:**
  - Commissioners can't be changed (409).
  - `claim` and recovery still work.
  - Existing locks are unchanged: a commissioner still can't edit locked data; the only paths are audited corrections and reopen.

### Leagues (`worker/League.ts` small labelled edits + `worker/leagueCommish.ts` new)
- **Every league request from a signed-in client** carries its account. The Worker verifies it and forwards `x-league-acct`; a client-sent `x-league-acct` is never forwarded.
- **`role()` re-reads the commissioner list on every request**, so revocation applies to the very next request. POSTs already run through the league mutex.
- **New storage key:** `commish` = { commissioners, audit, invite }.
- **The state view:**
  - Shows commissioners as cid, name, role, member link and `you`. Account ids are never returned.
  - The role audit is commissioner-only.
  - Each change is also written to the existing league history.
- **Route `POST /api/league/<code>/commish`:** same actions as the Cup. `appoint` takes a member linked to an account.
- **League create (signed in):** the creator is the lead account.

### Documented recovery mechanism
- **Route:** `POST /api/admin/commish-recover` with `{ kind: "cup" | "league", code, acct, name, reason }`, gated by the site operator's `ADMIN_KEY`. A reason is required.
- **Effect:** names `acct` as the lead. The previous lead becomes a co-commissioner; nobody else is removed. The change is recorded as `commish.recover` with the reason.
- **When to use it:** only when the lead's account is lost and nobody can hand the role over.

### Migration (existing events, no data loss)
- **Legacy Cups and leagues keep working exactly as before.** The device's admin token or secret is the admin until its holder signs in and taps **Use my account** (Cup setup › Commissioners, or the league's Commissioners card).
- **What migration does:**
  - That account becomes the sole lead. The app swaps the device's token for the account credential.
  - The old shared token or secret then grants nothing.
  - No other data is touched. This is asserted byte-for-byte in both the worker test and the app test.
- **Why the claim is explicit rather than automatic:**
  - An automatic claim on open silently retired the token. That broke `cupops_recovery` N, which sends with the creator's token.
  - It would break any other client or test that still holds the token.
  - Making the claim a deliberate one-tap step keeps "the token works only as the migration path" true and avoids surprising anyone.

### Client
- **`src/lib/commish.ts`:** API helpers plus `useCupCommishSync`, which keeps the device credential in step with the server for the signed-in account:
  - listed: fetch my credential;
  - not listed: drop it at once;
  - legacy: leave it alone.
- **`src/components/CommishPanel.tsx`:** one panel shared by Cup setup and the league roster tab.
  - The list always shows (Lead / Commissioner badges, You).
  - Behind progressive disclosure:
    - **Add a commissioner:** the event's account golfers or members, or a **commissioner link** using the same Text / Email / Copy / Share actions and styles as the golfer invite.
    - **Per-row options** (lead only): Make lead / Remove.
    - **Step down** (co only).
    - **Changes:** the audit history.
- **Cup** (`src/screens/Cup.tsx`, labelled edits):
  - Setup has a new "Commissioners" step.
  - An Accept card for `#/cup/<code>?cinv=…`.
  - `isAdmin` comes from the server list.
  - Commissioner stat controls appear only on a finalized Cup (O5-04).
  - Create sends the account.
- **Cup hub Teams tab** (`CupHub.tsx`): "Run by Dana Price (lead), Alex Reed", plus a badge on commissioner golfers. Spectators, guests and players see it too.
- **Leagues** (`Leagues.tsx`, `leagues.ts`):
  - A Commissioners card under the roster, plus roster badges.
  - An Accept view at `#/leagues/commish/<code>/<token>`; the accepting account doesn't need a roster spot.
  - Account headers on league requests.
  - Create sends the account.
- **CSS:** one `/* COMMISH */` block at the end of `styles.css`.

## Integration with COURSE-COMP + STORE2 (merge of dev 38c9d2f)
Conflicts in run_all_tests.sh and styles.css: both sides' lines and blocks kept. Cup.tsx create: a club Cup goes through
COURSE-COMP's club route; a private Cup still sends the account headers and creator name. CupEvent / League / index.ts:
both the owner marker and the commissioner seed are written at init (trusted fields last: `commish`, `owner: null`,
`env: "prod"` on the public route).

**Rules for club-owned (facility) events.** A club Cup or league carries the facility owner marker, which only the
Worker's facility route writes.
- **Staff organize through COURSE-COMP's hook, not a legacy token.** Authority is
  `organizerAuthorized(commissioner, facility)`:
  - The Cup's `commishAuth` and the League's `role()` accept the facility credential (storage `adminToken` /
    `meta.adminSecret`) only when the event is facility-owned.
  - That credential is a separate lane from the commissioner list, so nothing on the commissioner side can retire it.
  - The console issues it only to a live `manageEvents` role.
- **Club events never move onto commissioner accounts.**
  - `claim` (Cup and league) returns 409 `club-event`, and so does operator recovery.
  - A `commish` field forged into the club create cfg is ignored at init.
  - With no listed commissioners there is nobody to appoint from, so invite and appoint are refused (`not-commissioner`).
  - A claim can therefore never kill the staff credential.
- **A golfer's private event grants staff nothing.**
  - The facility lane exists only under the facility marker, and the public create routes force `owner: null`.
  - A Cup or league that a club manager creates as a golfer is account-governed. The club console refuses it with
    `private-event`.
- **Revocation and demotion cut access at once.**
  - COURSE-COMP rotates the credential on role loss.
  - `commishAuth` re-reads it from storage on every message, so the revoked manager's *open* socket is refused on its
    next message.
  - The League checks the secret on every request.
- **Last-commissioner protection.**
  - It applies unchanged to private, account-governed events.
  - A club event has no commissioner list at all, so there is nothing to protect. It can't be left without an
    organizer because the club's staff, under the org's own role management, are always its organizers.
  - COURSE-COMP rotates the credential rather than deleting it, so remaining staff reopen from Course Management.
- **UI.**
  - Cup setup › Commissioners shows "Club staff" with a short note: "Your club runs this Cup. Staff with an events role
    manage it from Course management…".
  - There is no "Use my account" or "Add a commissioner" on a club event, and the league roster card shows the same
    note.
  - The client's commissioner sync never drops the staff credential, because a club Cup is never account-governed.
  - The league "Remove from my leagues" confirm says the event can be reopened from Course Management.
- **Tests.**
  - `commish_test` adds 17 club checks (now 130 / 0). Two mutations were checked:
    - dropping the claim refusal: 3 failures;
    - dropping the facility lane: 4 failures.
  - `commish_app_test` adds section 11 (now 92 / 0):
    - the club create screen;
    - the Commissioners step in club mode, with contrast in all three appearances, 390 and 1280, and no overflow;
    - the club league card.
  - Screenshots: `cup_club_create_390_*`, `cup_club_commish_{390,1280}_*` and `league_club_commish_390_signature`.
- **Test wiring change (no assertion changed):** `worker/coursecomp_test.mjs` §B/§E. The golfer's private league is
  created signed in, so it is account-governed and its device secret alone is no longer admin. The two calls that act
  as that golfer now also send the golfer's account headers (an optional `a` argument on `leagueAdmin` and
  `leagueState`). It is the same change as in p4_leagues, and the suite is 105 / 0.
- **Gates after the merge:**

  | Gate | Result |
  | --- | --- |
  | cup_commish | 155 / 0 |
  | cup_hub | 101 / 0 |
  | cupops_recovery | 125 / 0 |
  | p4_leagues | 179 / 0 |
  | commish_app | 92 / 0 |
  | coursecomp_app | 174 / 0 |
  | tournament_t6 | 169 / 0 |
  | lgcid_readiness_app | 20 / 0 |

  `cup_commish_security_test` passed 72 / 0 on three reruns in a row.

## Tests and failure injection
- **`worker/commish_test.mjs` (new, registered): 113 / 0.** Covers:
  - Pure unit checks, including the facility-role layering.
  - Legacy migration: the forged body account is ignored; state is unchanged byte-for-byte; the legacy token is dead afterwards.
  - Guest participation before and after migration.
  - Appointment, and a golfer refused.
  - Concurrent appointments both land; a concurrent duplicate is refused.
  - **Revocation on an open socket:** the same socket is refused on its next message, and so is a new connection.
  - **Offline-queued op** (built before revocation, replayed after): refused with `not-authorized`; nothing written.
  - **In-flight burst** racing a removal: nothing applies after the commit.
  - Account switching on one socket.
  - Bypass attempts: no auth, another account's secret, wrong or legacy token, forged `acctId` / `x-league-acct`.
  - Lead and last-commissioner protection; hand-over; step down.
  - Invite link: single use, sign-in required, dies with its creator's role.
  - Recovery: key and reason required.
  - Audit: every op recorded, with who, what and when.
  - Finalized protection, plus the audited stat correction that remains.
  - Account-created Cup and league.
  - Leagues: the same matrix, plus member view and no account-id leak.
- **Mutation check:**
  - Making the legacy token survive migration (Cup): 2 failures.
  - Making the league secret survive: 2 failures.
  - Restoring commissioner stat edits during play: 3 failures.
  - Not deleting the revoked credential: 0 failures, because `tokenOwner` also requires the account to still be listed. That is a second, independent layer, and both are in place.
- **`ux/commish_app_test.mjs` (new running-app gate; `COMMISH_PORT`, default 8991): 79 / 0.** Covers:
  - Legacy migration in the app.
  - Guest and spectator see "Run by".
  - Appointment from the roster; guests not offered.
  - Commissioner link with the share actions; Accept on another phone gives tools.
  - Concurrent appointments shown live on the open screen.
  - **Offline-queued correction from a since-revoked commissioner:** removed while offline. On reconnect, tools disappear and the credential is dropped (about 0.9–1.1 s, no reload). The correction is never applied, never audited and never shown as saved. A raw socket with the revoked credential is refused.
  - Account switching on one phone: Dana's tools, then Sam none with Dana's credential stashed, then Alex still revoked.
  - Raw `fetch` bypasses from the page.
  - Last-commissioner refusal; the audit history in the UI.
  - Leagues: card, appoint, badge, server admin, member view.
  - Presentation: 320 / 390 / 1280 with no overflow; 44 px tap targets; contrast ≥ 4.5:1 in Signature / Daylight / Battery.
  - No page errors.
- **Corrected existing assertion:** `worker/a1_score_ops_test.mjs` §3, "the commissioner may correct a stat". It asserted that a commissioner could overwrite a golfer's putts during play, with no reason and no audit. That is the O5-04 defect. It now asserts the refusal, and the golfer's own value (2) stays. The finalized, audited correction in §7 is unchanged and still passes.
- **Test wiring change (no assertion changed):** `ux/p4_leagues_test.mjs`. Sam creates the league while signed in, so the league is now governed by commissioner accounts and the shared secret alone no longer grants admin. The test's admin headers (and one state call) now also send Sam's account headers. Labelled `[COMMISH]`.
- **Test wiring change (no assertion changed):** `worker/ws_cupstats_test.mjs` and `worker/ws_cupstats2_test.mjs`. Their setup recorded Ann's and Bob's putts and fairways through the commissioner token during play, which O5-04 now refuses (the full suite caught it: the export had no stats). The setup now sends each golfer's stats with that golfer's own seat credential, as the app does. Ida has no seat, so in `ws_cupstats` Ann records her partner's stat in group mode, then the Cup returns to personal mode. All export assertions are unchanged and pass (60 / 0, 51 / 0).

## Final run after the merge with dev 38c9d2f
- Full suite `bash run_all_tests.sh`: **5463 passed, 0 failed, 129 suites green**.

## Final run (pre-merge commit 05fcb4a)
- Full suite `bash run_all_tests.sh`: **5278 passed, 0 failed, 127 suites green** (baseline before this slice: 5164 / 126).
- Gates: commish_app 79 / 0 on the final build. The others ran on the build just before the last panel wording/layout tweaks (CommishPanel and CSS only): cup_commish 155 / 0, cup_hub 101 / 0, cupops_recovery 125 / 0, p4_leagues 179 / 0, lgcid_readiness_app 20 / 0, wslg_sync_report 10 / 0.

## Screenshots (docs/review/commish/)
| Screen | Shots |
|---|---|
| Legacy claim | `cup_commish_legacy_claim_390_{signature,daylight}` |
| Add (roster + link) | `cup_commish_add_390_*`, `cup_commish_add_1280_*` |
| Row actions | `cup_commish_row_actions_390_*` |
| History | `cup_commish_history_390_{signature,daylight,battery}` |
| Narrow | `cup_commish_320_signature` |
| Accept card | `cup_commish_accept_390_*` |
| Co-commissioner view | `cup_commish_co_view_390_*` |
| Hub "Run by" + badge | `cup_hub_runby_390_*` |
| League | `league_commish_390_*`, `league_commish_1280_*`, `league_member_view_390_signature` |

## Limitations (honest)
- **Legacy events stay on the shared token until the holder claims.** A creator who never signs in keeps the old single-device behaviour and can't add co-commissioners: the panel tells them to sign in.
- **Week-level league audit doesn't name the commissioner.** Week entries (`ev.audit`) still say `by: "admin"` rather than which commissioner. Permission changes do name the actor, in the role audit and the league history.
- **Display names are self-declared** (the account's name), as elsewhere in the app.
- **Recovery has no UI.** It is an operator API call (ADMIN_KEY).
- **A revoked commissioner's queued correction** is held or refused, never applied. The UI shows it in the existing ops indicator, not with a dedicated "you're no longer a commissioner" message.
- **Flake seen once:** `cup_commish_security_test` "finalized: inviteReset refused" failed once under load (70 ms fixed sleep). Three reruns passed. It is pre-existing timing, not this change.

## For review
**(a) Redundancies seen:**
- The Cup header shows both a Setup (gear) and an Invite icon. Invite is also inside Setup › Players & teams.
- The league "Remove from my leagues" link sits under every tab.
- The hub's "Lost or new phone?" hint repeats the per-golfer device buttons just above it.

**(b) Render time** (Playwright, warm local build, navigation to meaningful content):

| Screen | Time | Note |
|---|---|---|
| Cup hub | 182–502 ms | Over the ~300 ms flag. Most of it is the socket connect before the first state; this change adds no request before content. |
| League view | 143–518 ms | The 518 ms run was the last gate run, with the full build just finished; it is over the ~300 ms flag once in four runs. |
| Commissioners step (tap to panel) | about 0.1–0.3 s | The gate's 711–883 ms (766 ms last run) includes 600 ms of fixed waits. |
| Revocation to UI update after reconnect | 0.8–1.1 s | |

Every league request from a signed-in client now does one extra account verification (a UserProfile DO round trip).
