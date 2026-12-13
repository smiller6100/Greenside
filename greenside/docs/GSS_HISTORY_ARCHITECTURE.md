# GSS History & Attribution Architecture — shared Package A ↔ outing Phase B contract

**Status:** Design contract under the Product Quality Charter. This documents the reconciled requirements that must be settled BEFORE Package A implementation (per the independent review). It authorizes no implementation, deployment or expense.
**Relationship:** Package A (everyday unified history/stats) and outing Phase B (attribution) share this one architecture. No parallel account/history system, no new DO class, no new recurring service.
**Baseline dependency:** builds on the Phase A identity candidate (`stage-a3-identity`, SHA a25861c) which establishes account↔slot ownership and the stable identifiers. Package A work will branch distinctly (e.g. `package-a-history`) off a verified baseline and declare this dependency; it will not fork an incompatible parallel branch.
**Last updated:** 2026-12-13.

---

## 0. Roles (authoritative vs projection)

- **Authoritative scoring records:** `GolfRound` (casual + outing rounds) and `CupEvent` (Ryder Cup) remain the source of truth for actual scores and competition results. Managed/competition results are generated or verified **server-side**; a client never asserts a managed result.
- **Projection:** `UserProfile` (one DO per account) is the **unified per-account history & statistics projection** — a derived read-model, not the authority for competition outcomes. Stats and handicap derive from it.
- **Invariant:** the client snapshot upload/merge path (today's casual-round sync) must never overwrite an authoritative managed result or fabricate competition participation. Casual self-scored rounds and manual scorecards remain supported, tagged with explicit provenance so they are distinguishable from managed results.

## 1. Canonical record identity & keys

Every personal-history record carries a canonical key so the same round never double-counts across everyday/outing/league/Ryder Cup:

```
recordId = `${source}:${env}:${eventId}:${roundId}:${participantId}`
  source        = casual | outing | league | cup   (provenance)
  env           = prod | test                        (sandbox isolation)
  eventId       = outing/league/cup id, or "-" for casual
  roundId       = round code
  participantId = golferId (managed) | player slot id (casual)
```

- A league/outing round represented in multiple places still resolves to ONE recordId → no duplicate in personal stats.
- **Competition participation** (that the account played) and **individual scoring eligibility** (whether an individual gross exists) are separate fields on the record — participation never implies an individual gross.

## 2. Revision & correction semantics

- Each record carries a **monotonic authoritative revision** (server-assigned for managed records; `savedAt`/version for casual). The projection applies a record only if its revision ≥ the stored one — an older device snapshot can never overwrite a newer corrected result.
- **Wrong-account correction:** invalidate/remove the attribution on the wrong account and write/raise the revision on the correct account, without deleting the authoritative competition score (Phase A reopen already preserves scores).
- **Cross-DO projection (GolfRound/CupEvent → UserProfile) is idempotent, retryable and recoverable from partial failure:** keyed by recordId + revision; re-applying the same revision is a no-op; a failed projection can be replayed.
- **Lifecycle states:** provisional (scoring in progress) · finalized (authoritative) · reopened (back to provisional, attribution preserved) · cancelled · corrected (new revision). History shows finalized by default; provisional is labeled.
- **Hide/delete distinction:** a golfer may hide/delete a record from THEIR personal history (projection-level tombstone) without deleting the authoritative competition record; deleting an authoritative record is a staff/owner action, not a personal-history action.

## 3. Guest migration & account switching

- Audit finding: `syncDown` already seeds/merges/pushes device rounds on create/login. The contract tightens this, it does not merely bolt on a late confirmation:
  - Associate eligible guest rounds with an account only with **appropriate ownership evidence + explicit confirmation**, evaluated BEFORE association (not after an automatic upload).
  - **Managed guest participation requires the established guest-ownership proof** (the device guest token from Phase A) — possession of a cached scorecard alone is insufficient.
  - Prevent **shared-device contamination, previous-account history leakage, duplicate imports, and cross-account tombstone leakage** (scope every merge/tombstone by account + recordId).
  - If migration is declined or interrupted, **preserve the local guest rounds** intact.

## 4. History & statistics synchronization

- A **shared, account-aware sync + projection mechanism** (not per-screen patches): any entry point — Home, Profile, **direct navigation to History or Stats** — triggers and reflects the same projection.
- Handles: loading, cached data, stale data, errors, offline, logout, account switching, concurrent sync.
- **Never show a misleading empty history while a sync is pending** — show a loading/cached state, not "no rounds."
- Stats, history and handicap derive from the **same consistent set of eligible records**.

## 5. Format eligibility (what each format contributes)

- **Individual gross:** contributes eligible individual statistics (scoring, FIR, GIR, putts) and a handicap differential.
- **Scramble / team-ball:** appears in history as **participation + team result only** — never fabricate an individual gross, FIR, GIR, putts or a handicap differential.
- **Best-ball:** contributes **actual individual-ball** statistics when eligible.
- Preserve **unknown vs zero** (a blank hole is unknown, not 0) and **partial vs complete** rounds (a partial round is labeled and excluded from handicap where rules require).
- **No automatic league submission** without the correct authorized league/session relationship.

## 6. Handicap (per owner decision, 2026-12-13)

- The golfer **enters their current GHIN / handicap index as a seed**; GSS **tracks forward** from that point using eligible records. In-app and **honestly labeled "unofficial"** (not a GHIN-posted index). No paid GHIN integration.
- Derived only from eligible records (§5): individual gross and eligible best-ball; never from scramble/team-ball.
- Method + its stated accuracy documented; unknown-vs-zero and partial-round rules preserved.

## 7. Sandbox isolation

- Verified across **reads, writes, merges, guest migration, tombstones, projections, stats and handicap** — test (`test` env / `troom:`) records never mix into real history, stats or handicap, and vice-versa. The `troom:` prefix is a mechanism, not the proof; isolation is tested end-to-end on every path.

## 8. Unified experience (charter)

- One golfer's **single history across GSS**, filterable by round/competition type — not a separate dashboard per event type.
- Clear, pleasant, responsive; consistent navigation, filters, empty/loading states and account behavior; visual quality is part of this package, not a later cosmetic phase.

## Package B dependency (define now, implement separately)

Define the **score acknowledgment, revision and completion contracts now** so Package A history can never treat **incomplete or unacknowledged scoring as a finalized result**:
- A score is `acknowledged` only after the authoritative DO confirms the write (not on optimistic client entry).
- A round becomes `finalized` only via the completion contract (staff finalize and/or all-holes-complete), carrying a revision.
- History projects a record as finalized only when the authoritative lifecycle says so; provisional/unacknowledged scoring is labeled, never counted as final.
- Full offline-durability implementation is Package B (separately gated); this contract is the boundary Package A relies on.

## Consolidated review package (to accompany Package A implementation, when authorized)

Exact remote SHA · this shared architecture + data contracts · complete journeys · mobile + desktop screenshots · regression/integration/security/concurrency tests · **two-account and two-device sync evidence** · guest-migration / account-switching / corrections / deletion / sandbox tests · competitive benchmark evidence · remaining limitations + physical-device acceptance requirements.
