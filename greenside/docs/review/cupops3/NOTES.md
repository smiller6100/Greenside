# CUP3 — Ryder Cup op recovery: review corrections (review notes)

Status: **committed in worktree c461856 (code + evidence; this status line in the follow-up commit); not merged/deployed.** No push, no deploy, no new DO class, no migration
(new plain localStorage keys and one new server refusal reason only; no key renamed).

Builds on P0-CUP (`docs/review/cupops2/NOTES.md`): atomic replacement, explicit outcomes and identity-bound transport
are unchanged. The eight corrections below each have failure-injection coverage in the worker test and/or the
running-app test `ux/cupops_recovery_test.mjs` (sections J–N are new; D/E/H assertions updated for the new copy).

## What changed

| # | Correction | Where |
|---|---|---|
| 1 | Everything the Cup screen displays is filtered at render by the identity held now: durable pending/refused/held lists, the in-memory optimistic echoes (each echo records the account+seat it was made under), live-only (`:nd:`) sends and their refusals, and refusals held only in memory. On an identity change only the new identity's live-only echoes are rebuilt. | `src/lib/cupOps.ts` |
| 2 | `retry` and `discard` no longer trust the caller's entry. They re-read the op from IndexedDB (`outbox.getOp`). If storage can't be read, they use the in-memory record. They re-read the identity after that await and act only if the stored op `isMine` the current identity. Otherwise the outcome is `identity-mismatch` (new; also announced for `discard`) and nothing is touched or sent. The replacement is built from the stored op, not from the closure's copy. | `src/lib/cupOps.ts`, `src/lib/cupOpsCore.ts` |
| 3 | Account switch rebinds the Cup screen at once (see the section after this table). | `src/lib/cupSeatBinding.ts` (new), `src/lib/account.ts`, `src/screens/Cup.tsx` |
| 4 | Commissioner **Correct a result** now calls `ops.submit` (the durable queue). See the section after this table. | `src/components/cup/CupLifecycle.tsx` |
| 5 | A settlement (ack or refusal) that can't be written to storage is kept in memory for the session, with the op's snapshot, and retried to storage every 4 s until it lands. The refusal is listed with its actions and counted on Home. The op is not re-sent while its refusal is only in memory. Discard or Keep mine while storage is down leaves an in-memory deletion intent, which is retried the same way. | `src/lib/cupOpsCore.ts` (`settleAck`, `effective`, `forgetOp`, `retryUnsettled`) |
| 6 | A live-only op awaiting its ack has a new cell state, `unsaved`. It shows as pending ("Saving…" online, "Not stored offline" offline), never as confirmed or "Saved". It is re-sent on reconnect for the session. The "saved on this device" copy is not used while any live-only op is pending. | `src/lib/cupOps.ts`, `src/screens/Cup.tsx` (`opOf`, `cellStatus`, editor `status`) |
| 7 | Superseded refusals show both values: "You entered 5 · Saved on another phone: 4", with **Keep mine** (retry with a fresh basis) and **Use saved** (discard). This appears in the match banner, the score editor issue and the correction panel. | `src/components/cup/CupOpRows.tsx` (new) |
| 8 | Protocol upgrade: once a cell has a protected revision, a write without `basis` is refused `upgrade-required`. See the section after this table. | `worker/CupEvent.ts`, `src/lib/cupOpsCore.ts`, `src/lib/outbox.ts` (`requeueOp`, `getOp`, `deleteOp`) |

### 3. Account switch rebind
- Each Cup binding is tagged with its owner, using the new keys `gs:cup:<C>:seatacct` and `gs:cup:<C>:tokacct`. A binding is the seat (`:me`), the credential (`:ptoken`), the nonce and the commissioner token (`:token`).
- If an account-owned binding belongs to another account, it moves to a per-account stash, `gs:cupseat:<owner>:<C>`. The signed-in account's own stashed binding is restored.
- This runs synchronously before every identity read (`cupIdentity`) and on every Cup screen render.
- The screen re-renders on an account change. Three triggers cover this: the new `gs-account` event from `setAccount`/`clearAccount`, the `storage` event (other tabs), and a 1 s check (anything else that writes `gs:account`).
- On a switch the screen:
  - clears the seat manager, rotation result, invite, denials, "already bound" flag, last ack and the storage warning;
  - returns to the board;
  - remounts the match view, so no editor stays open;
  - re-claims the new account's seat and replays only that account's ops.
- Permissions (commissioner, captain, `canEdit`) come from the rebound keys.
- When the previous account signs back in, its SAME credential is restored, so its held ops fingerprint-match and send.
- Bindings made while signed out ("guest") belong to the device and are left in place, as before.
- Untagged pre-CUP3 bindings are attributed by inference: an `acct_<id>` seat belongs to that account; otherwise the account the Cup is listed under; otherwise the account signed in when the binding is first seen.

### 4. Correct a result through the durable queue
- **Before:** the form sent the correction directly over the socket. There was no queue, no retry and no identity context.
- **Now:** it calls `ops.submit({kind:"score", …, reason, expectedCourseId})`. The correction is:
  - stored first;
  - sent with the commissioner context re-verified;
  - sent with a `basis` and the reason.
- The status shows the explicit outcome ("Saved on this device — it sends when you're back online", "Sent, but this device couldn't store it…", and so on). It changes to "Saved and recorded in the audit trail." after the ack.
- Refused corrections are listed in the panel with Keep mine / Use saved or Try again / Discard.
- The direct-send path stays only as a fallback for callers that don't pass `ops`. None do.

### 8. Protocol upgrade
- **Server:** once a cell has a protected revision (any `crev` entry), a write without `basis` to that cell is refused `upgrade-required` (`detail.rev`). Nothing is written and no revision is used. A first-time write from an older client to an unscored cell still applies.
- **Old client:** its op is refused and kept. Existing A1/P0-CUP clients already keep refused ops.
- **This client:**
  - An `upgrade-required` refusal shows the **"Update the app to send these scores"** notice with **Reload to update**. It appears in the match view, the hub and the Home indicator ("N changes need the app update — reload to send").
  - The refused op is not re-sent by the page that was refused.
  - On the next page load (the updated app; the service worker serves the shell network-first), `upgrade-required` ops are put back in the queue once and replayed WITH their recorded basis through the revision gate:
    - if another device wrote since, the result is `superseded`, with both values and a choice;
    - the device's own later edit applies through the same-author seq rule.
- The WS-SV validity checks (`strokes-below-putts`, `putts-exceed`) and the P0-CUP stale-first ordering (superseded is answered before the validity checks) are unchanged and asserted.

## Tests

| Gate | Result |
|---|---|
| `worker/p0cup_ops_test.mjs` | 48 / 0 (was 34). New section 7: protocol upgrade with a simulated old client. |
| `worker/a1_score_ops_test.mjs` | 44 / 0 |
| `worker/cup_commish_security_test.mjs` | 72 / 0 |
| `worker/cup_roster_security_test.mjs` | 59 / 0 |
| `ux/cupops_recovery_test.mjs` (`CR_PORT`; `CR_ONLY=J,K` runs selected sections) | 125 / 0 (was 71) |
| `ux/score_ops_integrity_test.mjs` | 70 / 0 |
| `ux/cup_hub_test.mjs` (its correction flow now goes through the queue) | 101 / 0 |
| `ux/cup_commish_test.mjs` | 155 / 0 |
| `ux/cupstats_app_test.mjs` | 137 / 0 |
| `ux/hole_parity_test.mjs` (`HP_PORT=8989`) | 2099 / 0. An earlier run under host load (avg ~9) failed two everyday-round header checks: a map-framing overlay intercepted a click. That is not Cup code; the clean rerun is green. |
| `bash run_all_tests.sh` | 4467 / 0, 116 suites green (baseline 4453 / 116; +14 new assertions in the existing P0-CUP worker suite, so no new suite to register) |

**Worker section 7** (real CupEvent):
- An old client's first score and first stat apply.
- A newer protected score is then written by another device. The old client's delayed op (no basis) gets `upgrade-required`, with `detail.rev` = the current revision. The value is unchanged and no revision is used.
- An old client's basis-less stat edit is refused the same way.
- The updated client replays the same op with basis 0: `superseded`, `cur` 4, value kept. Keep mine with a fresh basis applies it.
- The old device's own second edit waits for the update, then applies when replayed with seq + basis.
- `strokes-below-putts` still applies, and a stale op is answered `superseded` first.

**Running app:**
- **J** (items 1, 3, 6)
  - Proxy failure injection: score frames are logged but never reach the server, so there is no ack. Quota failure makes one op live-only.
  - The live-only op is pending and its value is never presented as saved. The editor never says "Saved".
  - Switch to Alex:
    - Sam's credential is no longer active but is kept in the stash.
    - The screen is read-only for Alex ("Watching live").
    - There is no editable cell.
    - No pending cell or value of Sam's is shown, and no Saving/refusal bar.
    - Nothing is re-sent.
  - Switch back: the SAME credential is restored, and both the durable op and the live-only op are delivered with Sam's credential.
- **K** (item 2)
  - Alex is signed in and Sam's stale Keep mine / Use saved buttons are clicked before the re-render.
  - Both outcomes are `identity-mismatch`. The op is untouched (still Sam's, still superseded) and nothing is sent.
  - Back as Sam, Keep mine saves it.
- **L** (item 5)
  - Quota failure while the superseded ack arrives: the refusal is listed while storage still holds the op as un-sent.
  - The op is not re-sent.
  - Once storage recovers, the refusal is written (`superseded`, stored value 4). Use saved resolves it.
- **M** (item 8)
  - Simulated old client: the init script strips `basis` from score/stat frames.
  - The wire carries no basis, and the first-time write works.
  - The delayed op can't overwrite the newer protected 4.
  - The notice appears, with contrast of at least 4.5:1 in signature and daylight. The op is kept as `upgrade-required` and is not resent in a loop. Home lists it.
  - After the reload without the shim, the replay carries a basis. The result is still 4, then "You entered 6 · Saved on another phone: 4", then Keep mine gives 6.
- **N** (item 4)
  - An offline correction is `durable` and the status is honest.
  - It is queued with its reason and the commissioner token fingerprint.
  - On reconnect it is delivered with the token, a basis and the reason, then applied and audited. The status changes to saved.

**Assertions corrected (they validated the defective last-write-wins for basis-less writes, or the old copy):**
- `worker/p0cup_ops_test.mjs` §1 asserted that an older client's basis-less op (and a pre-outbox op) overwrote a protected cell and advanced the revision. That is the defect. It now asserts `upgrade-required`, no change and no revision, and that first writes still apply.
- §3's 2,520-op flood was sent without basis to cells it rewrote. It now sends what a current client sends: basis 0, one author, rising seq.
- `worker/a1_score_ops_test.mjs`: the `score`/`stat` helpers and the "rapid changes" loop sent basis-less repeat writes. They now send the fresh match revision (plus device seq for the rapid loop), as every current client does. All assertions are otherwise unchanged.
- `worker/cup_roster_security_test.mjs` and `worker/ws_cupstats_test.mjs`: the commissioner's post-final correction now carries a basis, as the app's correction form now sends one.
- `ux/cupops_recovery_test.mjs` D/E/H: the superseded copy changed from "tried 5 · Changed on another device" to "You entered 5 · Saved on another phone: 3" with Keep mine / Use saved. Screenshots moved to this folder.

## Screenshots (this folder; `_signature` + `_daylight`)
- `account_switch_rebind_390` / `_1280`: Alex, after the switch. The match is read-only; none of Sam's pending values or banners are shown.
- `superseded_choice_390` / `_1280`: both values, with Keep mine / Use saved.
- `upgrade_required_390` / `_1280`: the "Update the app to send these scores" notice with Reload to update.
- `upgrade_required_home_390`: the Home indicator.
- The P0-CUP shots, regenerated by the same test: `home_indicator_*`, `held_390`.

## Limitations
- **Truly old clients already in the field** (pre-P0-CUP, no basis) see their own generic refusal text, not the new notice; that code can't be changed retroactively. Their op is kept, and the updated app replays it. Production (0866fa9) already sends `basis`, so this affects only pre-P0-CUP installs.
- **Guest-made bindings.** A binding made while signed out stays with the device on sign-in (unchanged behaviour). Ops made under it are still held for the guest identity, because the op context includes the account.
- **Update detection.** The client can't know whether a newer build exists. "Reload to update" reloads; the network-first service worker serves the latest shell when online.
- **Re-sending live-only ops.** A live-only (unstored) op is re-sent only while the page lives. A reload loses it; this is unchanged, and the copy says so ("keep this screen open").
- **In-memory settlements** are lost on reload if storage never recovered. The op is then still stored as un-sent, is replayed, and the server answers the same refusal again (or `dup`/`same`), so nothing is silently lost.
- **`identity-mismatch`** is announced as an outcome, but no toast is shown: the stale button disappears on the re-render.
