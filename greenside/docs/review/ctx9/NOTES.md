# CTX9: competition ownership, administrative authority and golfer participation (memo §5 P0, §15A)

Status: committed in worktree ba1a014 (code + evidence; this status line follows in the next commit); not merged/deployed. No production deploy, no production flag change.

## The owner's defect
A league created in Course Management (CM) appeared in **My leagues** for the owner, who was not playing in it.

### Root cause (confirmed in code)
The cause was one storage design, with siblings in every competition type.

- **Leagues.** `src/lib/facilityComp.ts` `keepLeague()` saved the staff member's per-event grant into `gs:leagues`. Both `createClubLeague` and `openClubConsole` did this.
  - `gs:leagues` is the golfer's personal list, and `Leagues.tsx` renders "My leagues" from it.
  - Merely creating or opening a club league from CM therefore listed it personally.
  - `Home` (`getLeagues().length > 0` makes `inLeague` true, which offers "Submit to league" on resume) and `Round.tsx` (the Submit to league button and sheet) read the same list, so the staff-only league also leaked into round and home flows.
- **Ryder Cups.**
  - `keepCup()` wrote the grant into `gs:cup:<C>:token`, the private-Cup commissioner slot. It also wrote an **untagged** entry into `gs:cups`.
  - Untagged means "guest participation" in the B-01/CUP3 model. Such an entry survives sign-out and shows for **every** account on the device.
  - The untagged token was likewise treated as a device binding by `cupSeatBinding`, so it was never stashed on an account switch.
  - Separately, `CupBoard` added **every** Cup it opened to `gs:cups` and mirrored it to the account's cloud list (`addAccountCup`). A club Cup opened from CM therefore followed the staff member to every device.
- **Tournaments.** Three paths called `rememberTournament` for club events: `NewScreen`, `EventScreen` (on every open) and the "Run it again" duplicates (`TourManage`, `TourExtras`). All of these went into `gs:tournaments`, which is "My tournaments".
  - The golfer Tournaments hub also listed each club's events, and fetched every one of them.
- **Account switching: client side.** On the client, the Leagues screen and League requests presented whatever grant `gs:leagues` held, whoever was signed in. That list was not account-scoped.
- **Account switching: server side.** Server-side, `League.role()` evaluated a presented grant first (`useGrant`). The grant was verified for **its** account (`gr.acct`), not the presenter's.
  - The grant was effectively a bearer token. Another signed-in account, or a signed-out device, presenting a stored grant acted as the grant's owner for up to 24 h.
  - The Cup socket had the same property: grants arrive in socket messages with no account at all.
- **Outings.** Not affected:
  - Club outings already never return a coordinator credential (FACSEC8).
  - An organizer's own outing round is personal by design.

## What changed

### New: `src/lib/compContext.ts` (the single model, dependency-free)
- **Personal lists** keep their unchanged keys: `gs:leagues`, `gs:cups` and `gs:tournaments`. They now hold only golfer participation and events the golfer organizes personally.
- **Staff authority** lives in a separate, account-scoped key, `gs:staff9:<accountId>` (new):
  - `{league|cup: {CODE: {grant, name, orgId, at}}}`;
  - read only for the signed-in account;
  - removed on logout (`clearAccount`); CM re-issues grants after a live role check.
- **Management context** is explicit and per tab: `sessionStorage gs:ctx9:mgmt:<kind>:<CODE> = <accountId>`.
  - Opening an event from CM enters it.
  - Opening it from a personal list leaves it.
  - A grant is presented **only** inside the context, and only for the account that entered it.
- **The authorization and navigation matrix** is the pure functions `listedPersonally`, `listedInCm` and `adminIn`, unit-tested in `worker/ctx9_test.mjs`.

### Leagues (`src/lib/leagues.ts`, `src/screens/Leagues.tsx`)
- `getLeagues()` / `saveLeagues()`:
  - entries carry `acct` when made signed in;
  - each account sees its own entries plus the device's signed-out ones;
  - other accounts' entries are preserved untouched;
  - a grant (`fsg_…`) is never returned or written back.
- **Context header.** Every league request declares `x-gs-ctx: golfer|mgmt`.
  - In the golfer context the server skips the club staff lane, so staff who also play see the golfer view in My leagues.
  - A private league's commissioner keeps admin in their personal context, because personal organizing stays personal.
- **Resolving `#/leagues/CODE`.** Inside the management context it resolves to the personal entry plus the account's grant. Otherwise it resolves to the personal entry only.
  - The screen re-resolves on an account switch, in this tab or another (`useAccountKey`).
- **Management context bar.** The management view shows a small "Course Management" chip.
  - **I'm playing too** is an explicit join: a server join, linked to the account.
  - Afterwards the bar shows "You also play: it's in My leagues".
- **Refused grant card.** On a refused grant, the card now offers **Close** in the management context (drops the grant, leaves the context) instead of "Remove this league from my list".

### Ryder Cup (`src/screens/Cup.tsx`, `src/lib/cupOpsCore.ts`, `src/lib/facilityComp.ts`)
- **Creating a club Cup**: the grant goes to the staff store. It is not written to the commissioner slot, and the Cup is not added to My cups unless the creator is also playing.
- **The board** adds a club Cup to My cups only when this account or device holds a seat. A private Cup keeps the old behaviour.
- **Presented credential**:
  - the management-context grant; otherwise
  - the private commissioner token. A stray `fsg_` in the slot is never presented.
- The durable op queue uses the same rule.
- **Account proof on the socket**:
  - the socket sends `staffHello {acctId, acctSecret}` on connect, and again on every account change;
  - a refused grant is dropped from the staff store only.

### Tournaments (`src/lib/tournamentApi.ts`, `src/screens/Tournament.tsx`, `TourManage.tsx`, `TourExtras.tsx`)
- **Staff-only views stay out of My tournaments.** A staff-only view of a club tournament (staff role, no entry, not golfer-owned) is never remembered. A previously remembered one is forgotten when the hub refreshes.
  - Private tournaments, entries and code/link views by golfers stay personal.
  - "Run it again" copies of club events are no longer remembered personally.
- **Hub club section.** It now shows **New tournament** plus one row, "Club tournaments · N in Course Management", which opens CM on the Tournaments section.
  - The section no longer lists club events.
  - This removes N per-event fetches from the golfer hub.

### Server (forward-compatible: the live Package 8 SPA keeps working)
- **Actor binding** (`worker/facsec8.ts`):
  - `useGrant(..., presenter)` refuses a grant presented by anyone but its own account. The refusal is `staff-account`.
  - The grant itself is kept, because it is still valid for its owner.
  - `presenterMatches`:
    - a known presenter must equal `gr.acct`;
    - signed out (`""`) never matches;
    - an unknown presenter (an unproven legacy socket) is accepted only for a **legacy** grant.
- **Bind flag.** Grants issued to a client that declares `x-gs-ctx: 9` on console/create (the CTX9 SPA) are marked `bind: 1`. They need the account proof on every use.
  - **Compatibility.** An older SPA's grant has no flag. It keeps working on its own unproven Cup socket until it expires (24 h). It is never honoured for a different proven account.
- **League** (`worker/League.ts`): the presenter is the Worker-verified `x-league-acct` (`""` when signed out). This is strict for all grants.
  - Safe for the live SPA: it always sends account headers when signed in, and a grant only exists for a signed-in staff member.
  - The `x-gs-ctx: golfer` header skips the staff lane.
  - The wire error stays `staff-reauth`, which the older SPA knows, plus `why: "staff-account"`.
- **Cup** (`worker/CupEvent.ts`):
  - `staffHello` with `acctId` / `acctSecret` is verified at the account's UserProfile, the same check as `accountAuth`, before the state read.
  - The verified account is kept on the socket attachment (`acctV`) and used as the presenter.
  - `/acct` (seat claim/join) uses the Worker-verified account as the presenter.
- **Plumbing.** `worker/facilityRoutes.ts` passes the bind flag. `worker/index.ts` forwards `x-gs-ctx` to the League DO (one line).
- **No storage or data-model changes:**
  - no new DO classes, no migrations;
  - a `bind` field inside the existing `staffGrants` value;
  - the existing socket attachment.

## One-time migration of existing phones (safe, idempotent)
- **`migrateStaffLeagues()`** runs on every `getLeagues()` / `saveLeagues()`, synchronously, and is a no-op once clean.
  - A grant found in `gs:leagues` moves to the signed-in account's staff store.
  - The entry **stays** in My leagues if it carries a roster position (`memberId` / `memberToken`): participation, history and scores are kept.
  - Otherwise it was a staff-only record and leaves the personal list. CM lists it from the server.
  - Untouched: other accounts' entries, a private league's own admin secret, and commissioner-account entries.
  - Signed out, the stray grant copy is removed, because it is unusable without its account. CM re-issues it.
- **`migrateLegacyClubLeagues()`** handles Package 7 shared club secrets (retired by FACSEC8; they grant nothing).
  - Applies to an entry with only an admin secret and no roster spot.
  - It is checked once against the public owner marker (`/info`). If it is a club league, it leaves My leagues.
  - If offline, it is kept and retried.
- **Cups.** On Ryder Cup home, a listed club Cup where this account or device holds no seat is handled as follows:
  - it leaves My cups for this account's or the device's entry only, and the account's cloud list via `removeAccountCup`;
  - its `fsg_` commissioner-slot token moves to the staff store;
  - a seat always keeps the Cup listed.
- **Tournaments.** A remembered staff-only club tournament is forgotten on the next hub refresh.
- **Credentials are never destroyed.** No migration step deletes a credential that is the user's only access. A grant is never the only access: the account plus CM re-issue it.

## Authorization and navigation matrix
Tested in `worker/ctx9_test.mjs` (M = pure, A–G = real backend).

| Who / event | My list (personal) | Course Management | Admin, personal context | Admin, CM context |
|---|---|---|---|---|
| Staff, club event, not playing | no | yes | no | yes (own grant, own account) |
| Staff, club event, playing | yes (golfer view) | yes | no | yes |
| Participant, club event | yes | (staff only) | no | no (even holding a copy of a grant) |
| Golfer organizer, private event | yes | no | yes | no |
| Course staff, golfer's private event | no | no | no | no |
| Another account / signed out holding a stored grant | no | n/a | no | no (server: `staff-account`) |
| Demoted or revoked staff | (golfer spot kept) | per role | no | no (old grant dead; renewed role needs a new grant) |

Applies to leagues and Ryder Cups (grants), and tournaments (lists only; their staff authority was already account-verified per request). Outings needed no change.

## Tests and failure-injection evidence
- **`worker/ctx9_test.mjs` (new; registered, with `ctx9_bundle.mjs`): 73/0.**
  - Pure matrix: 8 roles × 4 checks.
  - League, real backend: grant from its own account; signed out; another account; pro-shop; a participant holding a copy; refused requests write nothing; the grant survives for its owner.
  - Golfer context: no staff lane. Private commissioner unaffected. Staff join as golfers (both contexts). Ordinary participant in all three context headers.
  - Demotion, then renewal: the old grant stays dead and a new grant works and is bound.
  - Cup socket:
    - unproven CTX9 grant refused; wrong secret; owner proof works;
    - account switch on the same socket; logout on the same socket;
    - **two tabs** (two sockets, two accounts);
    - a legacy grant still works unproven, but not for another proven account;
    - a revoked member with a valid proof is refused.
  - `/acct`: another account cannot use the manager's grant to take a seat.
  - **Mutation check.** With binding disabled (`presenterMatches` forced true), 15 of the assertions fail. The suite detects the defect.
- **`ux/ctx9_app_test.mjs` (new running-app gate): 55/0.** It covers the owner's sequence plus failure injection:
  1. Sign in as staff and create a league in CM (4 taps). It opens with organizer controls and a "Course Management" chip, and the grant lands in the staff store, not `gs:leagues`.
  2. **My leagues does NOT show it.**
     - A new tab on the league link carries no organizer power.
     - CM still lists it.
  3. Tap **I'm playing too**.
     - The league now appears in My leagues with no Admin tag.
     - Opened from My leagues it is the golfer view: no organizer controls, and the staff member is on the roster.
     - CM is still admin.
  4. Account switch without logout clean-up (stale storage):
     - no organizer power, and the other account's My leagues is clean;
     - a **copied grant plus a forged management context** gets "belongs to a different account" from the server;
     - guest mode gets no power, and the server refuses the stale grant.
  5. **Two tabs on a club Cup.**
     - Tab B switches account, and tab A drops Setup within about 1 s.
     - Switching back restores it.
     - The club Cup is not in My cups.
  6. Demotion with the league open: the stored grant is refused and the screen points to CM. The golfer membership stays in My leagues.
  7. **Migration of a Package 7/8 phone** (seeded legacy storage):
     - the staff-only club league and Cup leave the personal lists;
     - the private league keeps its Admin role and secret;
     - a club league with a roster spot stays;
     - grants move to the staff store; the second pass is idempotent;
     - the staff member still runs the league from CM.
  8. An ordinary participant sees the club league in My leagues without organizer controls.
  9. Tournaments hub: one CM link, no club list.
  10. 320 signature, 390 daylight, 1280 signature and daylight: no horizontal scroll, context bar contrast at least 4.5:1, no page errors.
- **Corrected existing assertions.** These validated the defective bearer-grant behaviour, so they were corrected rather than deleted:
  - `worker/facsec8_test.mjs`: the league helpers now present a grant from its own account (map grant to issuing account), as the SPA always does. Still 76/0.
  - `worker/coursecomp_test.mjs`: C/E league calls pass the grant's own account (MGR/ADM). Still 107/0.
  - `worker/commish_test.mjs`: two club-league reads now carry the grant's account. Still 131/0.
  - `ux/coursecomp_app_test.mjs` asserted the defect in three places. It asserted that the club league's grant is in `gs:leagues` (which put it in My leagues), and that the club Cup grant is in `gs:cup:<C>:token`.
    - It now asserts the opposite plus the staff store.
    - Its raw socket sends the account proof.
    - Its API calls carry the manager's account.
    - Its FACSEC8 §8 reads and drop checks use the staff store.
    - Result: 196/0.
  - `ux/commish_app_test.mjs` §11 asserted the club Cup grant in `gs:cup:<C>:token`, and seeded the club league's grant into the personal `gs:leagues`. Both validated the defect.
    - It now asserts the staff store, and seeds the staff store plus the management context the way Course Management does.
    - Its first run after the CTX9 change failed exactly these 2 checks: "11 club: the staff credential stays on the device" and "11 club league: the Commissioners card says the club's staff run it". These were real consequences of the storage change, not flakes. After the correction: 92/0.

Full-suite and gate results for the final tip are in "Final tip" below.

## Screenshots (this folder)
- **League, management view:** `league_mgmt_{320_signature,390_signature,390_daylight,1280_signature,1280_daylight}.png`, `league_mgmt_playing_390_signature.png`.
- **Personal lists:** `my_leagues_not_listed_390_signature.png` (the owner's repro, fixed), `my_leagues_playing_390_signature.png`, `league_golfer_view_390_signature.png`.
- **Refusals:** `league_other_account_390_signature.png`, `league_revoked_390_signature.png`.
- **Cups:** `my_cups_not_listed_390_signature.png`, `cup_after_switch_390_signature.png`.
- **Tournaments:** `tournaments_hub_staff_390_signature.png`.

**Before.** The defect is the owner's own report. The pre-CTX9 `coursecomp_app_test` asserted the grant in `gs:leagues`, which is what produced the listing.

**Tap counts:**
- Creating a club league in CM: 4 taps (unchanged).
- Staff joining their own club league as a golfer:
  - **before:** leave to Leagues, type the code, join (about 5 taps plus typing a 5-character code);
  - **after:** 1 tap (**I'm playing too**).

## Limitations (honest)
- **Legacy grant window.**
  - A grant issued to the **live Package 8 SPA** (no `x-gs-ctx: 9`) is still honoured on an unproven Cup socket until it expires, at most 24 h after issue.
  - It is refused for any *different proven* account, and for every League request from another account or signed out.
  - Once clients update, every newly issued grant is bound.
- **The management context is per tab.** A league link opened in a new tab is the golfer view, and staff reopen it from CM (one tap from the CM list).
  - Reloading the same tab keeps the context.
- **Legacy untagged personal league entries** made before CTX9 stay device-visible to every account on that device, as before.
  - This only matters for private-league entries, which carry their own secrets.
  - Tagging them retroactively could hide a guest's league after sign-out, so it was not done.
  - Club grants are no longer exposed by this path.
- **League membership is not synced to the account** (pre-existing). A staff member who joins as a golfer on one device sees it in My leagues on that device. CM lists it everywhere.
- **Account secret on the socket.** The Cup account proof sends the account secret in a socket message (over TLS, same origin), not a header, because browsers cannot set WebSocket headers. It is verified at the UserProfile and never stored or echoed.
- **Not checked on a physical device.** No physical iPhone/PWA check of the new states has been done. The screens shown are emulated.

## For review
- **Hub section shape.** The Tournaments hub club section now holds only "New tournament" and the CM link. A product decision is whether the staff shortcut belongs in the golfer hub at all, or only in CM.
- **Golfer view of a club league.** The Leagues golfer view for staff who play has no "Manage" link back to CM. Staff use CM.
  - A one-tap "Manage" for staff could be added. It was not, to keep the golfer view clean.
- **Out of scope.** The Leagues screen lacks a "Start my round" journey (memo §6). It is owned by another workstream and not addressed here.

## Files
- **New:** `src/lib/compContext.ts`, `worker/ctx9_test.mjs`, `ux/ctx9_app_test.mjs`, `docs/review/ctx9/*`.
- **Changed, client:** `src/lib/leagues.ts`, `src/lib/facilityComp.ts`, `src/lib/account.ts` (logout), `src/lib/cupOpsCore.ts`, `src/lib/tournamentApi.ts`, `src/screens/Leagues.tsx`, `src/screens/Cup.tsx`, `src/screens/Tournament.tsx`, `src/components/tournament/TourManage.tsx`, `src/components/tournament/TourExtras.tsx`, `src/styles.css` (one `/* CTX9 */` block).
- **Changed, server:** `worker/facsec8.ts`, `worker/League.ts`, `worker/CupEvent.ts`, `worker/facilityRoutes.ts`, `worker/index.ts` (one line).
- **Changed, runner:** `run_all_tests.sh` (one bundle line, one suite line).
- **Corrected tests:** `worker/facsec8_test.mjs`, `worker/coursecomp_test.mjs`, `worker/commish_test.mjs`, `ux/coursecomp_app_test.mjs`.

## Final tip
Worktree run on the final code. Bundles are rebuilt by the runner.

**Full suite.** `bash run_all_tests.sh`: **6602 passed, 0 failed, 151 suites green**. The baseline was 6528/150; the new suite is CTX9 73/0.

**Running-app gates** (each passed on its run; no flake was observed):
- Leagues: p4_leagues 179/0, clean8_app 378/0, commish_app 92/0 (after the correction above), lgcid_readiness_app 20/0, lgcid_claimmap_app 13/0, wslg_sync_report 10/0.
- Ryder Cup: cup_hub 101/0, cup_commish 155/0, cupops_recovery 125/0, cupstats_app 148/0, cupstats2_app 59/0, rshared2_invite 72/0, rshared2_addgolfers 125/0.
- Tournaments: tournament 186/0, tournament_t3_shots 43/0, tournament_t5 120/0, tournament_t6 169/0, tour7_shots 152/0, p0_tour_shots 39/0, whs8_shots 261/0, spect_app 67/0.
- Navigation, round and account: intelnav_app 77/0, desk8_app 234/0, round8_round_home 167/0, owner5b_round_app 79/0, b3_account_sync 9/0, b9_account_friends 26/0.
- This workstream: coursecomp_app 196/0, **ctx9_app 55/0**.

**Audits.** `node ux/premium_audit.mjs --gate` 1775/0. `node a2f_a11y.mjs` 111/0, material violations 0.

**Screenshots.** Gates regenerate other folders' screenshots; those were reverted. Only `docs/review/ctx9/` is committed.

**Network note.** A few gates in the batch tried to reach the production workers.dev host. The sandbox proxy refused those connections. This is pre-existing test behaviour and not from CTX9 code, and every gate still passed.
