# P0-CUP — Ryder Cup operation recovery (review notes)

Status: **committed in worktree 74eb2a0 (code + evidence; this status line in the follow-up commit); not merged/deployed.** No push, no deploy, no new DO class, no migration.

Scope: `src/lib/cupOps.ts`, `src/lib/outbox.ts`, `worker/CupEvent.ts` (score/stat op handling only), `src/screens/Cup.tsx`
(wiring), plus new modules `src/lib/cupOpsCore.ts` and `src/components/cup/CupOpsIndicator.tsx`. No new DO class, no
migration: the per-cell revision store is plain DO storage keys (`crev:<matchId>`) and a `rev` field on each match.

## Defects reproduced by the review — fixed

1. **Retry discarded the original refusal when the replacement's storage AND its send both failed.** `retry` called
   `submit` (which swallowed the storage error) and then always deleted the original. Now `outbox.replaceOp` writes the
   replacement and deletes the original in ONE IndexedDB transaction, so the original goes only if the replacement is
   durable. If storage fails, the replacement is sent live (if the identity and socket allow). The original is removed
   only after that send gets an authoritative `ok` ack. Otherwise it is kept, and the outcome says why.
2. **An op queued under one account could be sent after the active account changed.** Transmission used the Cup
   screen's current token/ptoken refs. The old check was `account:seat` at replay time only. Nothing was re-checked
   after the `await enqueueOp(...)`, so an account switch during the IndexedDB transaction sent Alex's credentials with
   Sam's op. Now every op records its full context at enqueue time. The transport re-reads the identity from storage
   and re-verifies it, synchronously, right before every send.

## What changed

### Authorization context (`src/lib/cupOpsCore.ts`)
- Each op stores `ctx = { acct, seat, cred, adm, cup }`. `cred`/`adm` are FNV-1a fingerprints of the seat credential
  and commissioner token, never the secrets themselves (the running-app test checks the outbox holds no secret).
- `transmit()` runs before EVERY send: first send, replay, retry and the background flush. It re-reads the identity
  and puts on the wire only the credentials it has just read, and only if they match the op's own context.
  `submit`/`retry` re-verify again after the storage await. Replay re-verifies each op after its async outbox read.
- Hold reasons:
  - `other-identity`: another account or seat made the op. It waits for that sign-in. It is counted on Home but never
    detailed or sent.
  - `credential-changed`: same account and seat, but the seat was rotated or re-linked. The op is listed with Try again
    (an explicit re-send as the golfer now) and Discard.
  - `account-seat`: this device holds an account seat that belongs to a different signed-in account.
  - `no-credential`: the seat isn't bound yet. The op sends once it is, because it was made before any credential
    existed.
- Ops queued before P0-CUP (no `ctx`) keep the previous `account:seat` rule.

### Explicit outcomes (`submit` / `retry` return `CupOpOutcome`; also emitted as a `gs-cupop` window event)
| Outcome | When |
|---|---|
| `sent` | Stored durably and transmitted (server ack pending). |
| `durable` | Stored durably. Not sent yet (offline); it sends on reconnect. |
| `held` | Stored durably, but the identity changed while it was being stored. Held for its own identity. |
| `acked` | (retry) The live replacement was acknowledged `ok`, so the original refusal is resolved. |
| `rejected` | (retry) The live replacement was refused. The original refusal is kept. |
| `failed-storage` | Not stored on this device. Sent live only, so not durable. |
| `failed-send` | Not stored and not sent. Nothing new is kept. A retried original refusal is kept. |
- A refused non-durable (live-only) change used to vanish. It now stays listed for the session.
- When IndexedDB can't be opened, `outbox.durable()` now reports `false`, so the offline copy says this device can't
  store scores offline. Before, it promised "kept on this device".

### Server: durable revision / sequence protection (`worker/CupEvent.ts`)
- `mt.rev` is a per-match revision counter in state and in the broadcast. It is bumped on every accepted score/stat
  write.
- `crev:<matchId>` maps each cell to `{ r, a, q }`: the match revision of its last accepted write, that write's author
  (verified actor + device tag) and that author's per-cell `seq`. It is never pruned; its size is bounded by the
  match's cells.
- An op with `basis` (the match revision its client saw) is accepted when `basis >= r` (it saw the cell's last write)
  or when it is the same author's strictly newer edit (`seq > q`). Otherwise it is stale:
  - Equal value: acknowledged `{ok, same}` with no write.
  - Different value: refused `superseded` with the stored value `cur`.
  So a late, out-of-order or post-eviction replay can never overwrite a newer accepted write.
- Backward compatible: ops without `basis` (older clients, and pre-outbox clients without opId/seq) keep
  last-write-wins and still advance `rev`.
- The 2,500-entry ledger is kept for fast duplicate acks. It is no longer the only protection.
- Clearer refusals for queued ops:
  - `seat-retired`: the seat is gone from the roster.
  - `credential-revoked`: the credential was rotated out.
  - Finalized: `finalized` / `reason-required`, unchanged.
  - The op's `seat` field only selects which message is shown. Authorization is unchanged.

### Global visibility + send from anywhere
- `CupOpsIndicator` on Home and on the Ryder Cup home lists every unresolved Cup op on this device, across all Cups.
  - Grouped by Cup and match, e.g. "Recovery Cup · Sam v Bo — 1 change waiting to send / not accepted / held".
  - One tap opens `#/cup/<CODE>?match=<id>` straight on that match's Scorecard.
  - Ops of another sign-in are only counted.
- `CupOpsFlusher` is mounted at app level. It sends a Cup's queued ops over a short background socket whenever the op's
  identity is the one held now and that Cup isn't open.
  - It runs on start, on `online`, on visibility, every 20 s, and on outbox changes.
  - Per-Cup backoff of 8 s; one Web Lock per Cup across tabs.
  - Acks are settled into the outbox the same way the Cup screen does it, so a refusal found in the background shows
    on Home.
- Tab and flusher refresh: a `gs-cupops` event plus a BroadcastChannel.

### Cup.tsx (labelled P0-CUP, localized)
- Ops use a verbatim `sendRaw`; the core adds the credentials.
- `useCupOps` gets the match `rev` (basis) and labels.
- `?match=` deep link.
- The indicator on the Cup home.
- New refusal texts: superseded, seat-retired, credential-revoked, no-match, held.

## Tests

| Suite | Result | Notes |
|---|---|---|
| `worker/p0cup_ops_test.mjs` (new, in run_all_tests) | 34 / 0 | See the worker coverage list below. |
| `ux/cupops_recovery_test.mjs` (new, running app, `CR_PORT`, default 8963) | 71 / 0 | See the running-app coverage list below. |
| `ux/score_ops_integrity_test.mjs` | 60 / 0 | Unchanged. |
| `ux/cup_hub_test.mjs` | 101 / 0 | |
| `ux/cup_commish_test.mjs` | 155 / 0 | |
| `ux/hole_parity_test.mjs` | 2099 / 0 (HP_PORT=8987). Two earlier runs under host load avg ~12 on 4 CPUs failed in non-Cup journeys or in one landscape hit-test; that case passes 4/4 in isolation and the clean full run is green. | |
| `bash run_all_tests.sh` | 3789 / 0, 102 suites (baseline 3755 / 101 + the new 34-assertion suite) | |

**Worker suite coverage** (real CupEvent):
- Basis gate and `mt.rev` in state.
- Legacy ops without basis, and pre-outbox ops without opId.
- Out-of-order delivery from one device: two tabs share the device tag and seq.
- In-order queued ops from one device.
- Ledger eviction: 2,520 later ops, then a stale replay is `superseded` and does not overwrite. A replay of the latest
  op is `same`.
- Two devices on the same cell; keep mine with a fresh basis; equal value; a partner's stale edit.
- Putts and fairway use the gate.
- Retired seat → `seat-retired`. Rotated credential → `credential-revoked`. Finalized → `finalized` and
  `reason-required`; a correction with a reason applies.

**Running-app coverage** (real backend; frame-logging proxy; IndexedDB shim that holds commit notifications, throws
`QuotaExceededError` on put, or makes IndexedDB unavailable):
- Account switch while the op's transaction is open: `held`, never on the wire under Alex (even after a reload), kept
  with Sam's context, sent when Sam returns.
- Storage unavailable: `failed-storage` online, `failed-send` offline, with honest copy.
- Quota failure: same outcomes; no partial write.
- `superseded` listed with the stored value; contrast at least 4.5:1.
- Failed retry with storage AND send failing: `failed-send`; the original is still listed and still in IndexedDB, and
  survives a refresh. Retry with storage failing but the socket up: `acked`, and the original is removed only after
  the ack.
- Revoked seat: refused `credential-revoked`, kept; Try again after re-sign-in saves it.
- Credential changed before send: held, not on the wire; Try again sends it.
- Home indicator: names the Cup and match. Contrast at least 4.5:1 in Signature, Daylight and Battery Saver. Rows are
  44 px touch targets. No overflow.
- Reconnect sends from Home over a background socket and the indicator clears. A background refusal shows on Home;
  tapping it opens the match Scorecard with Try again / Discard. 1280 shot.
- Multiple tabs: distinct seqs; the later edit wins; no false refusal.

**Assertion corrected:** `worker/cup_commish_security_test.mjs`, "the lost phone is cut off IMMEDIATELY", expected
`reason === "not-authorized"`. A rotated-out credential is now refused with the specific `credential-revoked`, so the
golfer's queued op can explain itself and be recovered. The security outcome (refused, nothing stored) is identical.

## Screenshots (this folder; 390x844 unless named 1280; `_signature` + `_daylight`)
- `home_indicator_390`: pending.
- `home_indicator_attn_390`: refused, found by the background send.
- `home_indicator_1280`.
- `superseded_390`: match banner.
- `held_390`: credential changed.

## Limitations / deferred
- **Opening a Cup offline.** If the Cup's state was never loaded on this page load, it still can't render offline:
  there is no cached Cup state, which is pre-existing. The indicator works offline. Its tap opens the match once
  connected.
- **Cross-device conflicts.** These are now detected (`superseded`) rather than silently last-write-wins. The
  resolution is the existing Try again (keep mine, sent with a fresh basis) or Discard (keep theirs). There is no
  side-by-side merge UI.
- **Older clients.** Ops without `basis` remain last-write-wins (deliberate backward compatibility). Every op from the
  current client carries `basis`.
- **Account seat held by another signed-in account.** A device can hold another account's seat credential after an
  account switch. Ops are held (`account-seat` / `other-identity`), but the Cup screen itself still shows that seat;
  binding the Cup seat to the signed-in account is outside this slice.
- **Background flusher scope.** It sends only identity-matching, never-refused ops. Refused and held ops always need
  the golfer.
- **Pre-P0-CUP queued ops.** These (no `ctx`) are checked by account and seat only; their credential can't be verified
  client-side. The server still verifies it.
- **Commissioner "Correct a result" form** (setup) still sends directly, not through the outbox. This is unchanged
  and noted in A1.
- **`crev:<matchId>` cleanup.** A removed match (allowed only when unscored) leaves its usually-empty `crev:` key
  behind.
