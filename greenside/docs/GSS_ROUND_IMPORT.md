# GSS — Completed scorecard import (unified round entry) — committed requirement

**Status: committed everyday-golf capability — DESIGN / ROADMAP ONLY. Not implemented. Target B5.** Owner
directive 2026-12-14. Golfers can record completed rounds by photographing/uploading paper scorecards even
when they did not use GSS live. Integrates into the **same** authoritative History / Stats / handicap system —
no separate history or stats pipeline.

## 1. Unified round entry (three methods, one system)
Live scoring · completed-scorecard scan · manual historical entry — all land in the one unified round
architecture (Package A/B identities + UserProfile history + the eligibility/handicap rules).

## 2. Scorecard capture
Phone camera + existing photo upload; front/back + multiple images; crop/rotate + image-quality checks;
printed **and** handwritten recognition; retry + manual correction; **preserve entered corrections if
recognition fails**. **Reuse the existing GSS scorecard OCR** (`/api/courses/scan`) + Cloudflare before any
new service; test handwriting accuracy before relying on it (§10).

## 3. Course identification (two paths)
(A) golfer picks the course before scanning; (B) scan → GSS auto-identifies. **Confidence-based matching** on
name/location/layout/hole-numbers/tees/par/yardages/SI/rating-slope; if ambiguous, present likely courses to
confirm; if unmapped, permit an **honest scorecard-only round** (no fabricated GPS/geometry) — reuse the
existing unmapped-course handling + the Course-Data QA/QC provenance (GSS_COURSE_DATA_QA.md).

## 4. Completed-round extraction
Extract where present: date, player names, per-hole scores, front/back + overall totals, course/layout, tees,
par, yardages, SI, rating/slope, putts, FIR, GIR, other recorded stats. **Recalculate totals independently.**
Support 9 / 18 / partial / multi-nine. **Never fabricate** missing scores or stats (unknown ≠ zero).

## 5. Review & confirmation
Clean, fast, editable digital scorecard; highlight uncertain OCR values + discrepancies; let the golfer pick
**their** player row when multiple golfers appear; easy correction (no full re-entry); **confirmation required
before save**; preserve original extracted values AND corrected values with provenance.

## 6. Multiplayer import
Import one card with multiple golfers; evaluate account-friend matching + invitations so others **claim**
their own scores. **Never auto-associate** scores to another account from a handwritten name alone — require
acceptance + ownership verification (reuse B3 QR/code join + duplicate-prevention + claim flow). **Prevent
duplicates** when several golfers scan the same card, or a scanned round was already recorded live.

## 7. History, stats, handicap
Stable round + participant identities; imported-source provenance; cross-device account sync (reuse B2/B3
account sync); **idempotent** import + retry; duplicate detection + resolution; editable corrections; correct
individual-vs-team-ball eligibility; unknown ≠ zero; correct 9- and 18-hole handicap eligibility (reuse the
`roundDiffs` holes-played normalization — see worker/b3_handicap_test); **distinguish GSS estimated handicap
from an official index**; no double counting. Imported scores **must not** alter official league/outing/
tournament/Ryder-Cup results without the managed-event authorization + correction workflow.

## 8. Course-data QA/QC integration
Separate printed course metadata from handwritten personal scores. Where legally permitted, use scanned
**printed** cards as **candidate evidence** for course-data validation (par/yardages/SI/hole-numbering/layout/
rating-slope); cross-check vs existing course data; preserve provenance/confidence/versioning; **never
overwrite verified course info automatically**; flag discrepancies for revalidation / authorized review;
protect history + locked competitions.

## 9. Course Intelligence integration
Eligible imported scores may feed aggregate course/hole performance stats; **do not infer pace** from a
scorecard (no reliable timing); dedupe vs live rounds + managed competitions; respect course identity, format
eligibility, privacy, org permissions.

## 10. Cost & privacy
Reuse existing OCR + infra where feasible; evaluate recognition accuracy, image-processing cost, request
volume, storage, retention; **do not assume handwriting recognition is reliable without testing**; minimize
retention of original images + other golfers' personal info; **no recurring paid service without owner
approval**.

## 11. Acceptance (representative paper cards, dated evidence)
Test clear + poor handwriting; multiple golfers; different layouts; 9- + 18-hole; incorrect handwritten
totals; crossed-out scores; missing values; ambiguous + unknown course names; duplicate scans; existing live
rounds; account switching; failed recognition + manual recovery. Measure recognition accuracy, correction
burden, completion time, cost per scan, and **complete user journeys**. Benchmark vs golf scorecard-scanning +
historical-entry products (18Birdies/TheGrint scorecard scan, GHIN manual entry) under the Product Quality
Charter — minimum parity, target above-market, dated evidence.

## 12. Roadmap
**B5:** golfer-facing completed-round import. **Package C:** expand course-metadata extraction + QA/QC.
**Package D / Course Intelligence:** integrate eligible stats. Implementation is **not authorized** by this
document.
