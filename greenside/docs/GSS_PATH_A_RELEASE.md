# GSS Path A — Consolidated Live-Release-Readiness Package

Prepared 2026-12-14. **This is a readiness review, not a deployment.** Actual promotion needs Sam's explicit
per-action authorization. Path A (owner-chosen): use `greensidestrokes.com` as the live dev pilot via the
existing `stage-a-live-course` deploy workflow; no separate beta, no new expense.

## SHAs & rollback
- **Release candidate:** branch `package-b-everyday` tip — `860d9a8` (push the 2 pending local commits first;
  the pushed remote is `7c245f8` + `8752641` build-id + `860d9a8` scan-limits).
- **Current live:** `stage-a-live-course` = **`f692b373`**.
- **Promotion:** candidate **descends from live as a clean fast-forward** (56 commits ahead, no divergence) —
  promote by advancing `stage-a-live-course` to the candidate SHA; GitHub Actions runs `vite build` +
  `wrangler deploy`. No merge, no overwrite of newer live functionality.
- **Rollback:** reset `stage-a-live-course` back to `f692b373` and push → Actions redeploys the prior build.
  Code rollback does NOT reverse data written in the interim (acceptable per the owner's stated risk
  tolerance; no intentional data deletion is performed).

## Build identifier
Visible at the bottom of Profile as `date·shortSHA` (stamped by Vite at build time). Testers report issues
against this string.

## Regression & quality
- Worker suite **1519 passed / 0 failed across 58 suites** (`bash run_all_tests.sh`).
- a11y **7/7, 0 material** (`node a2f_a11y.mjs`). 0 net-new type errors (repo baseline 189; builds via esbuild).
- Browser journeys: `b4_hole_experience` 9, `b5_mybag` 8, `b5_import` 11, `b2_history_journey` 15,
  `b2_offline_conflict` 6, `b2_desktop_keyboard` 16, `b3_*` (entry/selection/account_sync/qr/journeys) all green.

## Existing-feature preservation (P0)
- **Outings** (grouping, QR check-in, identity/ownership, join, walk-up, field scale, reliability, recovery):
  `stage_a3_*` suites green. **Ryder Cup**: `cup_multicourse/ownership/stats` green. **Org / course
  management / pilot security**: `phase0/1`, `stage_a2f_pilot_security` green.
- **Simulator leagues** (what friends are testing): the `League` DO and `src/lib/leagues.ts` were **not
  modified** in B4/B5; no code path touched. Dedicated league regression is lighter than outings/cup, so the
  simulator-league workflow is on the **P2 owner field-acceptance** list to confirm on the deployed site.
- The `history.ts` eligibility change (gross vs par-dependent) affects only personal Stats/handicap display,
  not league/outing/cup standings (those use their own authoritative scoring). Package A history 33/33.

## Security & AI-cost protection (P0)
- Scanner endpoints (`/api/scorecard/scan`, `/api/courses/scan`) now carry a per-IP rate limit (40 / 10 min)
  + a global cap (600 / 10 min) + an 8 MB upload cap, and the vision fallback is bounded to 3 models/request —
  so Workers AI spend on the public site is bounded. Internal provider errors are not exposed.
- No new auth surface; GSS Test Golf Club / course-management isolation unchanged; no payments/financial data.

## Completed scope (this release)
Premium GPS hole experience + battery/weak-signal handling; intelligent hole progression (confirmed + manual
override); geometry/par/SI QA/QC (flag-only); My Bag + on-course club suggestions; scorecard scanner + manual
entry (no fabricated par, explicit identity, safe duplicate handling, honest save); personal bests; History
pagination; shot-tracking ↔ My Bag; golfer-reported handicap label; build identifier; scanner cost protection.

## Outstanding scope (disclosed limitations — NOT gated off; safe to ship for testing)
- **Scanner handwriting accuracy** is unproven until real-photo testing (P2 field test). Safe: rate-limited,
  review-gated, never fabricates — a bad read is the golfer's to correct before saving.
- **Scan → real course match** not yet built: a scanned round is **gross-only** and correctly excluded from
  to-par/handicap until a course with par is attached. Disclosed in the import UI.
- **Save-state model** (saved-on-device / pending / synced / failed) is partial: the on-device save is honest;
  cloud sync is background best-effort (same as existing rounds). Date validation + input-clamp removal pending.
- Round-completion summaries, deeper cross-device convergence re-evidence, plays-like UI selection, and
  server-authoritative favorite/My Bag reconciliation remain open. None block safe testing.

No temporary feature gates are required — every implemented feature is safe to enable for owner testing.

## Owner testing checklist
Everyday golf: start/score a casual round; GPS distances + hole view; "you're on Hole N" suggestion + manual
override; My Bag setup + club tips (incl. weak-GPS "approximate"); finish → History; personal bests in Stats;
scan a paper card + manual entry; duplicate handling; cross-device sync (2nd device). Existing: **simulator
league** workflow (friends), an outing (create → QR check-in → live leaderboard), a Ryder Cup, course
management/pilot. Devices: mobile, tablet, desktop.

## Recommendation: **GO (conditional)** for Path A deployment to the owner pilot
P0 live-deploy safety is met (security/isolation intact, scoring/sync reliability green, data-integrity defects
fixed, AI cost bounded, clean fast-forward promotion, rollback defined, existing outings/cup/org regression
green). The open items are P1/P2 and ship as disclosed limitations, not safety risks. Recommend promoting the
candidate to `stage-a-live-course` **on Sam's explicit go**, then run the P2 field checklist — especially the
simulator-league workflow, since its dedicated automated coverage is lighter.
