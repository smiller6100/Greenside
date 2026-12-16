# GS2-B Owner Preview — Deployment & Rollback Plan

For the GS2 owner beta preview. **Deployment is owner-gated:** this plan does not authorize a deploy; the
owner must give an explicit, per-action "deploy" when the reviewed candidate is ready. A ChatGPT memo that
conditions on owner authorization is not itself the authorization.

## Candidate
- **Branch:** `gs2-design`
- **Candidate SHA:** cite the reviewed tip of `gs2-design` at deploy time in the deploy request (latest work
  is committed there; this plan is updated alongside it).
- **Current live baseline (rollback target):** `stage-a-live-course` @ `f0327a1291e723e4f4aa294b4d04aaaf9182b705`.

## What the candidate changes (scope of risk)
- **Presentation (the bulk):** CSS tokens + 3 appearance modes, shared-component styling, user-facing GS2
  wording, a new Account→Appearance setting, hole-view overlay tokens, system-font architecture (removed the
  external Google Fonts dependency). Fixed a P0 (leaderboard rows visible without animation) and a WCAG AA
  contrast failure (leader row). No course-geometry or map-rendering change.
- **Client-side handicap integrity (no backend):** `src/lib/handicap.ts`, `Stats.tsx`, `Profile.tsx` — finite
  guard, readiness gating (never show a figure on not-yet-loaded/failed-scan data), account-identity safety,
  account-guarded seed saves, and Stats reconciled onto the shared service. **Pure client logic — no worker,
  API, Durable Object, schema, scoring-rule or GPS change.** No new dependencies, no recurring costs.
- **New stored key:** `gs:appearance` (local device preference, default Signature). Additive; absence =
  Signature. (Deferred, NOT in this candidate: validated+synced starting-index REMOVAL, which needs a server
  DELETE endpoint — kept off this candidate so it stays free of backend changes; it lands on the integrity
  branch.)
- **Service worker:** cache version bumped `gss-b1-v2` → `gss-gs2-v1` (gss- scope preserved) so installed PWAs
  fetch the new assets on update. Install identity / scope / start_url unchanged — no second PWA, existing
  round + QR links unaffected.
- **Branding:** user-facing only (GREENSIDE→GS2, title/theme-color/boot). Internal identifiers, storage keys,
  domain, repo, endpoints, and the `gss-` cache scope unchanged.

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

## Rollback (non-destructive — no force-push, no shared-history rewrite)
- **Trigger:** any critical regression — sign-in/data loss, scoring/GPS defect, broken PWA update, or a
  severely broken appearance mode.
- **Action:** add a NEW commit on `stage-a-live-course` that restores the baseline tree — `git revert` of the
  promotion merge, or a forward commit that resets the tree to `f0327a1291e723e4f4aa294b4d04aaaf9182b705` —
  then push. This redeploys the prior live build WITHOUT rewriting shared history or force-pushing. The
  candidate is presentation + client-side-only with an additive local pref, so rollback restores the prior UI
  with no data migration.
- **Service-worker rollback compatibility:** the rollback build carries the baseline SW (`gss-b1-v2`). Clients
  on `gss-gs2-v1` will see the older SW on next update and activate it; the SW cleanup keys on the `gss-`
  prefix (unchanged across both versions), so old caches are pruned and no client is stranded on incompatible
  assets. To force a clean re-fetch, bump the baseline SW version forward (e.g. `gss-b1-v3`) rather than
  reusing an old string.
- **Pending offline scores are preserved:** unsent scores live in the outbox (localStorage/IndexedDB), which
  is independent of the SW asset cache and of `gs:rounds`. Neither the SW version change nor the rollback
  touches the outbox, so queued offline scores survive the rollback and still flush/reconcile afterward.
- **Data:** nothing to undo server-side (no schema/data/scoring changes). `gs:appearance` can remain harmlessly.

## Known limitations carried into the preview (disclose at review)
- Competition screens (Ryder Cup, Clubhouse, live leaderboards) share the themed building blocks but lack
  data-seeded screenshot evidence yet; the WebGL satellite hole view needs an on-device look (not headless).
- GS2 **logo asset** still outstanding — screens show the prior mark until the approved asset is supplied.
- Retained integrity corrections (§5 handicap readiness/account-switch isolation, §6 EG-9 unit-through-GPS)
  continue in parallel on `package-b-everyday`; none are regressed by this presentation-only candidate, and
  none may be deployed unresolved if they land here later.

## Deployment log

### 2026-12-16 — GS2 review branch promoted (owner: "Deploy so I can play")
- **Promoted:** `claude/cool-gates-flb7v7` @ `fc8a07c` → `stage-a-live-course` merge commit `94b20ed`
  (merge tree byte-identical to the tested branch tree). Actions run "Deploy Greenside" 49752988517: success
  (build + wrangler deploy).
- **Rollback target:** `fcf704436ec10361ce99cad3f96dfc1de182be3b` (previous live tip). Roll back with
  `git revert -m 1 <promotion merge>` on `stage-a-live-course` and push — never force-push.
- **Server-side changes in this deploy (all additive):** League DO endpoints (seasons/events/roster/flights,
  per-event lock), Organization pace settings + ranger marks, CupEvent `rosterAdd` (commissioner-only),
  UserProfile bag `orderAt`. No new DO classes, no Wrangler migrations. A rollback leaves the extra stored
  fields in place; the older build ignores them. League data written after deploy is not readable by the
  older build (it has no league UI) but is not lost.

### 2026-12-16 — follow-up (owner: "Fix and deploy")
- **Contents:** clubhouse TV anonymous tracking numbers; league per-week lock, golfer-or-admin submission,
  "Handicaps & flights" season options (defaults: index on the day of play, flights fixed for the season);
  Ryder Cup roster by commissioner invite only (in app, text, email, QR; one reusable link per Cup with Reset).
- **Rollback target:** `94b20ed` (first 2026-12-16 promotion). Same non-destructive revert procedure.
- **Data notes:** all additive (season `hcpBasis`/`flightBasis`/`flightOf`, event lock snapshot, Cup invite
  token stored outside the shared Cup state). Rolling back re-opens code-only Cup joins in the older build.
