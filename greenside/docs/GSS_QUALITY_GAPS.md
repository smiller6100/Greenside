# GSS Quality-Gap Register

**Status:** Living document, established under the Product Quality Charter (§12, §15).
**Scope of this revision:** EVERYDAY GOLF only (owner-approved Step 0, first slice). Other areas are added as their audit slices are approved.
**Nature:** this is an audit + design artifact and a prioritized remediation *proposal*. It authorizes no implementation, deployment or expense. Each remediation item proceeds only on explicit owner approval.
**Evidence discipline:** findings are from a running-app walkthrough (mobile) + source review. Ratings are self-assessed and cross-referenced to `COMPETITIVE_BENCHMARKS.md`. Items needing the deployed pilot are marked (pilot).
**Last updated:** 2026-12-13.

---

## Everyday-golf findings

| ID | Journey step | Observed gap | User impact | Severity | Root cause (where established) | Dependencies | Acceptance criteria | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| EG-1 | 13 History/handicap | Stats + history are DEVICE-scoped; a signed-in golfer's record doesn't follow them across devices | A golfer loses their history on a new phone; weakens the account value | High | Stats screen reads rounds saved on the device; account sync not wired for stats | Account identity (exists); UserProfile round sync | A signed-in golfer sees the same stats/history on a second device | Open |
| EG-2 | 13 Handicap | No WHS-grade handicap engine; no USGA/GHIN posting | Can't be a golfer's "official" handicap home | Med | Per-hole/course handicap only; WHS + GHIN deferred (product decision) | Slope/rating capture; GHIN partnership | Documented handicap method with stated accuracy; posting path or explicit "unofficial" labeling | Open (deferred) |
| EG-3 | 7 GPS/hole views | Map-load time and green-center accuracy unverified; OSM-less courses rely on in-progress assisted mapping | Core GPS value is unproven; inconsistent by course | High | Mapping engine + coverage still maturing | Mapping pipeline; assisted-capture tool | Measured map-load <3s and green-center accuracy target on representative courses | Open (pilot) |
| EG-4 | 2 Course select | Course not in the DB → demo Par 72 fallback; the find→tees→holes path is thin for unmapped courses | A real course may start as a generic card | Med | Course DB/OSM coverage; scan-the-scorecard mitigates | Course catalog; scan OCR | A golfer can start a correctly-mapped round for a common local course, or scan one in <1 min | Open |
| EG-5 | 8 Score entry | Weak-connectivity / offline score entry + reconnect recovery not verified end-to-end | On-course dead zones could drop or stall scores | Med | Live scoring is WebSocket-based; reconnect handling present but unproven under loss | — | Scores entered offline reconcile on reconnect with no loss or duplication (pilot) | Open (pilot) |
| EG-6 | 9/13 Stats depth | Personal statistics are FIR/putts only; below the shot-intelligence bar (Arccos) | Serious golfers out-grow it | Low–Med | Stats scope intentionally lean | Stats model | A defined stats set (GIR, scrambling, up/down, trends) with clear value vs effort | Open |
| EG-7 | 11/13 Resume/history nav | "My rounds" + stats are account-gated while casual play is device-based — inconsistent model for a guest who later signs in | A guest's early rounds may not migrate to their account | Med | Guest-to-account round migration not defined | Account identity | On sign-in, device rounds are offered for association with the account | Open |
| EG-8 | 13 Stats gate consistency | Menu shows "My stats/rounds" as locked when signed out, but direct navigation renders an empty state | Minor inconsistency / confusion | Low | Two independent gate checks | — | One consistent signed-out treatment (gate or friendly empty state) everywhere | Open |
| EG-9 | 12 Completion/review | The finish → review → "what's next" flow needs end-to-end confirmation on a real round (harness can't drive live scoring) | Possible abrupt ending or unclear review | Low–Med | WebSocket-dependent; not exercisable in harness | — (pilot) | A clear finish, a reviewable final card, and an obvious next action, verified on pilot | Open (pilot) |

## Proposed remediation packages (everyday golf — prioritized; each needs owner approval)

- **Package A — Account-unified history & stats (EG-1, EG-7, EG-8).** Make a signed-in golfer's stats/history follow their account across devices, offer guest rounds for association on sign-in, and make the signed-out treatment consistent. Highest everyday value, builds on the account identity already shipped; no new infra. **Recommended first.**
- **Package B — On-course reliability (EG-5, EG-9).** Verify and harden offline/weak-connectivity score entry, reconnect reconciliation, and the finish→review flow — on the pilot. Correctness-critical for real play.
- **Package C — Course & mapping confidence (EG-3, EG-4).** Measure and improve map-load/accuracy and course-selection coverage (ties into the existing mapping budget and assisted-capture tool). Larger, sequenced after A/B.
- **Package D — Handicap & stats depth (EG-2, EG-6).** WHS method + honest labeling, richer stats. Largest; product decisions required (GHIN partnership, scope).

Sequencing follows the charter: everyday golf first, integration over isolated features, cost discipline throughout (existing Cloudflare stack; any cost-vs-quality tradeoff — e.g. GHIN, mapping compute — comes to the owner with alternatives). No package is implemented without explicit owner approval.

## Other areas
_Added as their audit slices are approved (cross-experience integration, outings staff journey, leagues, Ryder Cup, GPS/mapping, course management)._
