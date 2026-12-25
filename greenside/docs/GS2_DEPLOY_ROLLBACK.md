# GS2 — Deployment State, History & Rollback

## Current state (reconciled 2026-12-16 against GitHub Actions + git; re-checked by WS-LG against git ancestry)
| | SHA | Notes |
|---|---|---|
| **Production (`stage-a-live-course`)** | `921e9b8` | merge promoting dev `d9a13b8` (review packages 6-7; owner: "Deploy and I'll send to chat for review"); run 50160853690 **success** (full-suite gate, build, deploy) |
| Previous production / rollback target | `0866fa9` | merge promoting dev `ec5c581`; run 49916491288 success |
| Earlier | `0c42f26` | merge promoting dev `8a51f87`; run 49841288988 success |
| Earlier | `6031c64` | merge promoting dev `8edf83d`; run 49828648937 success |
| Earlier | `02dd0e4` | merge promoting dev `82ddc77`; run 49799894376 success |
| Earlier | `66f18bb166a32768e93b406bd0c1a9127ff026ae` | merge promoting dev `ddb5e3a`; run 49760227036 success |
| Earlier | `94b20ede8de0a5b649cc0bf74ea1ac211af85ed9` | merge promoting dev `fc8a07c`; run 49752988517 success |
| Pre-GS2-review production | `fcf704436ec10361ce99cad3f96dfc1de182be3b` | run 49653829166 success |
| **Development (`claude/cool-gates-flb7v7`)** | `ec5c581` (code `f0fb8d3`) | review packages 3–5 merged; **all deployed** in `0866fa9` (tree byte-identical to dev `ec5c581`) |

**Rollback target for the current production (`0866fa9`):** `0c42f26` (then `6031c64`, `02dd0e4`, `66f18bb`, `94b20ed`, `fcf7044`). `0866fa9` adds new plain storage keys only (no DO classes, no migrations: `crev:*`, `tourCorr*`, `devSync`, `cid:` map keys, withdrawal markers); rolling back leaves them unread and harmless, but re-opens the P0 Cup/tournament defects — prefer a forward fix. Ryder Cup personal stats stay OFF (`CUP_HISTORY` not set); tournaments stay test-env gated.
**Previous rollback note (`0c42f26`):** `6031c64`. `0c42f26` is front-end only (OWNER-4 hole-view quick fixes: Cup scores in the top-right totals card, dock tap records par, full-height hole view, no clipped rims); rolling back to `6031c64` restores the TAP TO SCORE rail and dock-opens-editor behaviour. No backend or data change.
**Previous rollback note (`02dd0e4`):** `66f18bb`.
**Security note on rollback:** reverting `02dd0e4` re-opens the Cup roster holes and league name-attribution paths that
build closed; prefer a forward fix. Reverting past `66f18bb` also re-opens code-only Cup joins. Both promotion merges were verified
byte-identical (tree) to the tested dev tip before pushing. The memo statement that the second deployment was
"not independently established" is superseded: the clubhouse TV tracking numbers, the league per-week lock,
the league "Handicaps & flights" options, golfer-or-admin submission and Ryder Cup commissioner-only invites
ARE in production as of `66f18bb` (owner: "Fix and deploy").

## Deployment history
| Date (UTC) | Production SHA | Dev SHA promoted | Run | Owner authorization |
|---|---|---|---|---|
| 2026-12-17 | `921e9b8` | `d9a13b8` | 50160853690 success | "Deploy and I'll send to chat for review" |
| 2026-12-16 | `0866fa9` | `ec5c581` | 49916491288 success | "deploy it so I can test on my phone" (3rd) |
| 2026-12-16 | `0c42f26` | `8a51f87` | 49841288988 success | "After these quick changes are deployed I'll send a prompt to chat for a review" |
| 2026-12-16 | `6031c64` | `8edf83d` | 49828648937 success | "deploy it so I can test on my phone" (2nd) |
| 2026-12-16 | `02dd0e4` | `82ddc77` | 49799894376 success | "deploy it so I can test on my phone" |
| 2026-12-16 09:06 | `66f18bb` | `ddb5e3a` | 49760227036 success | "Fix and deploy" |
| 2026-12-16 08:24 | `94b20ed` | `fc8a07c` | 49752988517 success | "Deploy so I can play" |
| 2026-12-15 21:38 | `fcf7044` | (drawer/theme preview) | 49653829166 success | earlier owner authorization |
| 2026-12-15 20:26 | `2ed4e12` | (drawer/theme preview) | 49639521802 success | earlier owner authorization |

## Backend scope now in production (supersedes the presentation-only assumptions below)
The GS2-B "presentation + client-only" description below is HISTORICAL. Production now includes additive
server-side behaviour, all inside existing Durable Object classes (no new DO classes, no Wrangler migrations):
- **League DO** (`worker/League.ts`): seasons, events, roster, flights, subs, standings; per-week lock snapshot
  (index + flight), Finalize/Reopen/Re-lock; season fields `hcpBasis`, `flightBasis`, `flightOf`; submission
  restricted to a golfer in the round or a league admin (server-verified against the round's own state).
- **Organization DO**: pace settings, ranger "contacted" marks (audit trail).
- **CupEvent DO**: commissioner-only `rosterAdd`; one reusable invite token per Cup (stored outside the shared
  Cup state) with reset; joins without a valid invite refused (403); public `POST /api/cup/init` closed.
- **UserProfile DO**: My Bag `orderAt` / tombstone merge.
- **GolfRound DO**: websocket state normalization (players/scores defaults).
- **History**: imported rounds finalize and count toward handicap once.

## Rollback (current)
1. On `stage-a-live-course`, `git revert -m 1 0c42f26` (restores the `6031c64` tree; to go further back, revert each
   later promotion merge in turn: `6031c64`, `02dd0e4`, `66f18bb`); push. (Reconciled 2026-12-16 by WS-H — this step
   previously named `66f18bb`, which was the production tip when it was written.)
   Never force-push or rewrite history. The push redeploys via `Deploy Greenside`.
2. Data compatibility: all new stored fields are additive and ignored by older builds. Consequences of rolling
   back to `94b20ed`: Cup joins by code alone become possible again (invite rule lost); league seasons keep
   their stored options but the older build ignores `hcpBasis`/`flightBasis`; locked weeks remain locked.
   Rolling back to `fcf7044` additionally hides leagues/pace UI; stored league/pace data stays in the DOs.
3. Service worker: `gss-` scope unchanged across these builds; clients pick up the rolled-back assets on update.
4. Offline outbox untouched by any rollback.

---

## Review package 7 — DEPLOYED 2026-12-17 as `921e9b8` (dev `d9a13b8`), `STORE_JOURNAL` unset
- **Storage:** release with `STORE_JOURNAL` **absent**. The build then writes the exact pre-STORE layout. After deploy,
  `GET /api/admin/store-status` must read `{"mode":"legacy","registered":0,"safeToRollback":true}`.
- **Rollback:** `0866fa9` (then `0c42f26`). Safe while the journal has never been enabled; new plain keys
  (commissioner lists, facility owner markers, spectator tickets, `sjq`) are ignored by the old build. Rolling back
  re-opens the tournament socket privacy and spectator-cost findings; prefer a forward fix.
- **Enabling the journal** is a separate owner decision. To disable: remove the variable → `store-drain` until
  `remaining` is 0 → `safeToRollback: true` → only then roll back code. Runbook: `docs/review/storage2/NOTES.md`.
- No new DO classes, no Wrangler migrations, no new recurring cost.

# Historical: GS2-B Owner Preview — Deployment & Rollback Plan (superseded)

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
The entries below cover the first two 2026-12-16 promotions. The later promotions (`02dd0e4`, `6031c64`, `0c42f26`)
are recorded in the deployment history table above, which is authoritative; their notes are in
`docs/review/GS2_CONSOLIDATED_REVIEW_2026-12-16c.md` / `-16d.md` and `docs/review/owner4/NOTES.md`.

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
