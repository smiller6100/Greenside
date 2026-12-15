# GS2-B Owner Preview — Deployment & Rollback Plan

For the GS2 owner beta preview. **Deployment is owner-gated:** this plan does not authorize a deploy; the
owner must give an explicit, per-action "deploy" when the reviewed candidate is ready. A ChatGPT memo that
conditions on owner authorization is not itself the authorization.

## Candidate
- **Branch:** `gs2-design`
- **Candidate SHA:** `68b2aee737bdd625ec19fee409ada89f7fd13eac` (+ this doc/SW-bump commit — the exact SHA to
  deploy is the reviewed tip at go time; cite it in the deploy request).
- **Current live baseline (rollback target):** `stage-a-live-course` @ `f0327a1291e723e4f4aa294b4d04aaaf9182b705`.

## What the candidate changes (scope of risk)
- **Presentation only.** CSS tokens + 3 appearance modes, shared-component styling, user-facing GS2 wording,
  a new Account→Appearance setting, and the hole-view overlay tokens. No worker, API, Durable Object, schema,
  scoring, GPS, or course-geometry changes. No new dependencies, no recurring costs.
- **New stored key:** `gs:appearance` (local preference, default Signature). Additive; absence = Signature.
- **Service worker:** cache version bumped `gss-b1-v2` → `gss-gs2-v1` (gss- scope preserved) so installed PWAs
  fetch the new assets on update. Install identity / scope / start_url unchanged — no second PWA, existing
  round + QR links unaffected.
- **Branding:** user-facing only (GREENSIDE→GS2, title/theme-color/boot). Internal identifiers, storage keys,
  domain, repo, endpoints unchanged.

## Deploy steps (only on explicit owner "deploy")
1. Confirm the reviewed candidate SHA and that `gs2-design` is green (tsc 189, worker 1536/0).
2. Promote the reviewed candidate onto `stage-a-live-course` (fast-forward/merge the exact SHA — no history
   rewrite), which triggers the existing GitHub Actions `Deploy Greenside` (vite build + wrangler deploy).
3. Watch the run: `gh run watch --repo smiller6100/Greenside --branch stage-a-live-course`.
4. Verify HTTP 200 at https://greensidestrokes.com and capture the deployed build id / commit.

## Post-deploy verification (owner preview acceptance)
- App loads at greensidestrokes.com; boot splash → Signature by default.
- Appearance switch (Account → Appearance) flips Signature/Daylight/Battery and persists across reloads.
- Existing account sign-in works; existing rounds, History, My Stats, scorecards intact.
- Score entry adds/edits/saves; GPS + satellite hole view render; target yardage + club rec intact.
- Navigation, Ryder Cup, Friends, My Bag all reachable and themed.
- **PWA update:** an already-installed home-screen app updates to the new look without a second install and
  without stranding on stale cached assets (new SW `gss-gs2-v1` activates; old `gss-` caches cleaned).
- Offline: previously cached shell still loads; offline round recovery unaffected.
- No material performance regression vs baseline (load, score-entry responsiveness, satellite init, GPS).

## Rollback
- **Trigger:** any critical regression — sign-in/data loss, scoring/GPS defect, broken PWA update, or a
  severely broken appearance mode.
- **Action:** re-point `stage-a-live-course` to the baseline `f0327a1291e723e4f4aa294b4d04aaaf9182b705`
  (revert the promotion commit or reset-and-push the baseline), which redeploys the prior live build. Because
  the candidate is presentation-only with an additive local pref, rollback restores the prior UI with no data
  migration. After rollback, bump the SW version again on the baseline if needed so clients leave `gss-gs2-v1`.
- **Data:** nothing to undo server-side (no schema/data changes). `gs:appearance` can remain harmlessly.

## Known limitations carried into the preview (disclose at review)
- Competition screens (Ryder Cup, Clubhouse, live leaderboards) share the themed building blocks but lack
  data-seeded screenshot evidence yet; the WebGL satellite hole view needs an on-device look (not headless).
- GS2 **logo asset** still outstanding — screens show the prior mark until the approved asset is supplied.
- Retained integrity corrections (§5 handicap readiness/account-switch isolation, §6 EG-9 unit-through-GPS)
  continue in parallel on `package-b-everyday`; none are regressed by this presentation-only candidate, and
  none may be deployed unresolved if they land here later.
