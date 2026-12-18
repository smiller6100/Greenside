# PERF8 (Package 8): performance and PWA: notes

**Status: committed in worktree 92048b1 (code, evidence and NOTES; this status line was filled in by the following NOTES-only commit); not merged/deployed.** Nothing was pushed. stage-a-live-course was not touched. No production flag was changed.

Scope: reviewer memo §9 (performance) and §7 #32 (PWA install and update), and premium audit §3 (slow renders) and §4.17 (PWA).

## Headline

- **The reported ~1.3 s score editor and ~1.2 s Full Card were scripted test time.** The premium audit's "ready" for those rows included navigation plus Playwright's scripted taps and waits. Measured in the page, the real tap-to-feedback on the unchanged base was:
  - score cell tap to editor visible: 17 ms; 78 ms at 4x CPU;
  - editor Done to cell updated: 13 ms; 46 ms at 4x CPU.
  - After the Round fixes below these are 14 ms (46 ms at 4x) and 14 ms (22 ms at 4x).
- **The real everyday-scoring problem was the hole map.** Every switch from the Full Card back to the Hole view tore down the satellite map and rebuilt it:
  - 111 ms (198 ms at 4x CPU) to the first map frame on the fair base run; 264 / 370 ms on an earlier run on a busier machine;
  - the golfer's pan was lost every time (map rebuilt 5/5).
  - After the fix: 14 ms (25 ms at 4x CPU), and the same map instance is kept, so a pan survives 5/5 runs (map rebuilt 0/5).
- **Code splitting:** the entry JS went from 351 kB to 123 kB gzip. On the slow-phone profile (4x CPU plus slow 4G), cold load to meaningful content fell 14 to 45 % on every measured route: Home 2.50 s to 1.37 s, History 2.53 s to 1.63 s, the round 2.90 s to 2.37 s. On a fast network with 4x CPU, several routes are 6 to 27 % slower (see Limitations).
- **PWA (#32):** GS2 now has a branded manifest, icons (any, maskable and Apple) and the Apple meta tags. Updates are now safe:
  - a new version waits until the golfer chooses to apply it;
  - a calm "Update available" prompt appears only when updating is safe;
  - an update never reloads the app by itself;
  - it never interrupts scoring, offline play or queued operations;
  - a queued score survives an update (shown by failure injection in the running app).

## What changed

### A. Benchmark harness: `ux/perf8_bench.mjs`
- It reuses the premium audit stack: the miniflare worker, the built `dist/`, a WebSocket proxy and a realistic seed. The seed includes a mapped course, so the GL hole map really mounts.
- The static server serves gzip with immutable caching for hashed assets, like the CDN does.
- **Load** = navigation to the route's meaningful content. It is measured cold (fresh context) and warm (the same context reloaded), under three profiles:
  - `none`: desktop-class CPU;
  - `cpu4`: 4x CPU slowdown, a mid-range phone (Lighthouse mobile CPU);
  - `mobile`: 4x CPU plus a slow-4G network (150 ms RTT, 1.6 Mb/s).
  - It also records FCP, long tasks, CLS and its sources, compressed JS/CSS actually transferred, and the `/api` calls made.
- **Interaction** = real latency, measured in the page. The clock starts at the tap's `pointerdown` timestamp and stops at the first animation frame in which the expected UI is on screen. Scripted waits and actionability checks happen before the pointerdown, so they are excluded.
- It runs 5 runs per cell and reports median and p95. Results go to `bench_<label>.json`, and `--compare=before,after` writes `BENCH_COMPARE.md`.
- Elements are selected by stable classes (`.scard-tap[data-cell]`, `.glmap-dock`, `.maplibregl-map`, the tab and segment order), not by tab text, so ROUND8's renames don't break it.
- Usage: `node ux/perf8_bench.mjs --label=after`. Environment variables: `PB_RUNS`, `PB_PORT`, `PB_ONLY`, `PB_PROFILES`, `PB_DIST`, `PB_WORKER`.

### B. Improvements

#### Route-level code splitting (`src/App.tsx`, `src/lib/lazyScreen.ts`, `src/lib/roundChunk.ts`, `src/components/RouteFallback.tsx`)
- `React.lazy` covers Round, Stats, Profile/account, Leagues (including admin), Tournament (organiser tools), Cup (including commissioner), Course Management, Import/scan, My Bag, Friends, Join, Group check-in, Public signup, ClubTv, TourWatch and PaceShare.
- Two screens stay in the entry chunk:
  - **Home**, the launch screen;
  - **History**, the golfer's offline record. It has to open with no signal even on the first launch of a new version; the premium gate's `offline_history` state requires this, and splitting it broke that.
- **The everyday round never waits for an unrelated chunk.**
  - On a round deep link, or an iOS relaunch that restores `#/r/...`, `main.tsx` starts the Round chunk in parallel with React's first render. (An earlier version also started the hole-map chunk there. Evaluating maplibre before the first render delayed it by about 100 ms at 4x CPU, so the map chunk now loads from Round as before.)
  - From Home, the Round chunk is warmed once, at browser-idle time (`requestIdleCallback`, skipped on Save-Data and when offline). Nothing else is prefetched.
- **Fallback:**
  - It is the same shell and frame as every screen, so nothing shifts when the screen replaces it.
  - Its quiet skeleton fades in only after 150 ms, so it never flashes on a warm or fast load.
  - It has a screen-reader status.
- **Chunk errors:**
  - One quiet retry first.
  - If the chunk still fails (an old page after a deploy, or a never-opened screen while offline), a calm card explains it, with **Reload** and **Home** buttons. It never reloads by itself.
  - The text differs online ("GS2 was updated… your scores stay on this device") and offline.

#### Score editor and Full Card cost (`src/screens/Round.tsx`, performance-only and labelled `PERF8`)
- `FullCard`, `ScrambleCard`, `GamesPanel` and the outing leaderboard panels were components defined *inside* Round's render. React saw a new component type on every render, so every score, socket message or editor open **unmounted and rebuilt the whole scorecard**.
- They are now called as functions (the pattern WS-A2 already used for `ContestCard`). None of them uses hooks, so this is safe.

#### Hole and Full Card switching (`Round.tsx`, `components/hole/HoleExperience.tsx`, `components/HoleMapGL.tsx`)
- The hole view stays mounted while the Full Card or Games is showing. It is wrapped in `.perf8-holekeep`, which is `display: contents` when shown and `none` when parked.
- `HoleExperience` takes a `parked` prop. While parked, its root drops the `.hx` class, so the OWNER-4 full-height rules (`:has(.hx .glmap)`) don't turn the Full Card into the map's fixed frame.
- MapLibre, its camera (including the golfer's pan), the selected golfer and the dock state all survive the switch.
- `HoleMapGL.applyPlaying` now records "this hole's playing view is still owed" when the map has no size (parked). If the hole changes while the Full Card is showing, the map re-frames on the new hole as soon as it is back on screen.
- Verified by `ux/perf8_shots.mjs`: the same map instance after the round trip, the map filling the view, and no page scroll, at 390 and 1280.

#### Fewer backend requests
- An everyday round no longer requests `/api/round/:code/sponsors`. Sponsors can only be managed on outings, so the request now happens only when the round state says it is an outing. Round open went from 5 to 4 requests.
- Home makes 1 request (`/api/account/me`); it was already minimal.

#### Layout shift
- **History, CLS 0.101:** the source was the first fetch of the device's Ryder Cup records. The newest card arrived after first paint and pushed every round down.
  - Fix: only when the device knows a Cup but has no records cached yet, the list is laid out but invisible until the first answer, for at most 350 ms.
  - Nothing moves, so CLS goes from 0.101 to 0.009 on that cold first visit.
  - Later visits, and production where CUP_HISTORY is off (the server answers "disabled"), never wait.

### C. #32 PWA (`public/manifest.webmanifest`, `public/icons/*`, `index.html`, `public/sw.js`, `src/lib/swUpdate.ts`, `src/components/UpdatePrompt.tsx`)
- **Manifest:**
  - name "GS2 · Green Side Strokes", short_name "GS2";
  - `display: standalone`, `start_url` and `scope` `/`, `id` `/`;
  - theme and background `#062e24` (the GS2 shell and splash colour);
  - icons: 192 and 512 "any", 192 and 512 "maskable", plus the SVG.
- **Icons:** generated by `scripts/gen_pwa_icons.mjs` from the existing G-mark (the same paths as `favicon.svg` and the boot splash), on the GS2 forest gradient.
  - The maskable icons keep the mark inside the 80 % safe zone.
  - `apple-touch-icon.png` is 180 px and opaque.
- **index.html:** `rel=manifest`, `apple-touch-icon`, `apple-mobile-web-app-capable`, `mobile-web-app-capable`, status-bar style `black`, `apple-mobile-web-app-title` GS2 and `application-name`.
  - The status bar is deliberately **not** `black-translucent`: Round's top bar has no top safe-area padding, so translucent would put content under the notch.
- **Service worker:**
  - The cache name stays `gss-shell-…` (now `gss-gs2-v2`), and only `gss-` caches are cleaned.
  - Install no longer calls `skipWaiting()`. A new version **waits**, and activates only on the app's `SKIP_WAITING` message (or naturally once every tab is closed).
  - A first install still activates immediately.
  - The shell precache is `/`, `/index.html`, `favicon.svg` and the manifest. Each entry is added on its own, so one missing file can't leave the app without an offline shell. Icons are read only at install time, so they are not precached.
  - `/api` is still never cached.
- **Update rule (`swUpdate.updateSafety`):** the prompt is not offered while any of these is true:
  - a round, Ryder Cup or tournament screen is open (`#/r/`, `#/cup/<code>`, `#/t/`);
  - the device is offline;
  - an unsent round or Ryder Cup op is in the durable outbox;
  - the outbox is the non-durable in-memory fallback and holds anything at all;
  - a POST, PUT, PATCH or DELETE (league submission, account sync and so on) is in flight;
  - the outbox can't be read (fails safe).
  - It is re-evaluated on hash change, online/offline, Cup ops events, focus and every 4 s while a version is waiting.
- **Prompt:**
  - an ivory toast at the bottom (dark in Battery): "Update available · A new version of GS2 is ready", with an **Update** button and a close button labelled "Update later";
  - 44 px targets, `role=status`, reduced-motion aware;
  - "Later" hides it for the session;
  - **Update** re-checks safety, activates the waiting worker and reloads once.
- **Update check:** an installed PWA can stay open for days without a navigation, so the app also checks for a new worker when it returns to the foreground, at most every 30 min. That is one small `sw.js` request, at no recurring cost.
- The worker is registered by a small inline script in `index.html`, before the app bundle loads, and only when online (registering offline only logged a fetch error; the installed worker keeps serving). `swUpdate` reuses that registration (`window.__gsSwReg`). Registering early means the offline shell is installed as soon as possible on a first visit.

## Before and after

Full table: [BENCH_COMPARE.md](BENCH_COMPARE.md). Raw data: `bench_before.json` (base 75da8c4 dist) and `bench_after.json`.

Fair runs: same harness, same seed, same machine; the base is the 75da8c4 dist. Cold load, median of 5, in ms.

| Route | slow phone before | after | 4x CPU before | after |
|---|---|---|---|---|
| Home | 2499 | 1368 (−45 %) | 193 | 187 (−3 %) |
| Round open | 2895 | 2374 (−18 %) | 288 | 306 (+6 %) |
| Round, hole ready | 2933 | 2408 (−18 %) | 306 | 332 (+8 %) |
| History | 2528 | 1626 (−36 %) | 231 | 261 (+13 %) |
| Stats | 2553 | 1637 (−36 %) | 254 | 284 (+12 %) |
| Cup | 2747 | 2341 (−15 %) | 260 | 278 (+7 %) |
| Course Management | 2497 | 2156 (−14 %) | 196 | 248 (+27 %) |
| Live Course (TourWatch) | 2495 | 1622 (−35 %) | 194 | 193 (−1 %) |

Real interaction latency (tap to visible, median, 4x CPU): Full Card to Hole 198 to 25 ms (map no longer rebuilt, pan kept); cell to editor 78 to 46 ms; editor score 58 to 32 ms; Done to cell 46 to 22 ms; Hole to Full Card 83 to 66 ms.

Other: round open API calls 5 to 4; History cold CLS 0.101 to 0.009; round-open CLS unchanged at about 0.08.

**Bundle:** entry JS 351 → 123 kB gzip (1,193 → 385 kB raw); 59 JS. Largest split chunks: CourseMgmt 45 kB, Cup 43 kB, Round 25 kB, Tournament 21 kB, Leagues 19 kB. maplibre (217 kB) stays lazy, loaded with the hole map only. CSS is unchanged at 68 kB gzip; it is one file (see For review).

## Tests and evidence

- **New `worker/perf8_unit_test.mjs`** (registered in `run_all_tests.sh`), 62 checks:
  - the update-safety rule: scoring routes, offline, queued round ops, queued Cup ops, the non-durable outbox, recovery to safe;
  - chunk-error classification for Chromium, Safari and Firefox;
  - the static contract: which screens are lazy; Home and History eager; only the round warmed; `sw.js` keeps `gss-`, never skips waiting on install and never caches `/api`; manifest and icon files; the `index.html` meta tags and early worker registration; no inner panel mounted as `<Panel />`; the hole view parked, not unmounted.
- **New running-app gate `ux/perf8_pwa_test.mjs`**, 33 checks. It uses failure injection: the server publishes a "deploy" (bumped SW version) and can cut the round's socket.
  - manifest, icons and meta are served and correct;
  - the new version waits;
  - idle Home shows the prompt;
  - deferred while the round is open, while offline in the round, on Home while offline, and on Home online with an **unsent queued score**;
  - the page is never reloaded behind the golfer;
  - **the queued score survives the update**: same op content, a new worker, the old `gss-` cache removed. After reconnecting it **reaches the server**, and the outbox drains;
  - the prompt returns when safe; "Later" works; a relaunch offers it again; Update reloads once under the new worker;
  - no page errors.
- **New `ux/perf8_shots.mjs`**, 24 checks plus screenshots in `shots/`:
  - the fallback and the chunk-error card at 390 and 1280 in signature, daylight and battery;
  - the round hole, Full Card and hole-again sequence at 390 and 1280 in signature and daylight.
  - Update-prompt screenshots (390, all three appearances): `pwa_update_prompt_390_*.png`.
- **Full suite:** `bash run_all_tests.sh` gave **6048 passed, 12 failed across 141 suites (140 green)**. The 12 failures are all in `worker/lgcid_readiness_test.mjs`, which fails identically on the unchanged base (see below). The earlier full run in this workstream was 6059 passed, 0 failed, 141 suites.
- **Running-app gates on this build:**
  - hole_parity_test 2099/0;
  - live_scorecard_app_test 107/0;
  - scorecard_visual_test 84/0;
  - owner5_hole_app_test 1578/0;
  - owner5b_round_app_test 79/0;
  - cupops_recovery_test 125/0;
  - score_ops_integrity_test 70/0;
  - intelnav_app_test 77/0;
  - coursecomp_app_test 174/0;
  - b1_completion 8/0;
  - b1_journey 10/0;
  - b2_desktop_keyboard 16/0;
  - b2_history_journey 15/0;
  - b2_offline_conflict 6/0;
  - b3_account_sync 9/0;
  - b3_entry 9/0;
  - b3_qr_join 7/0;
  - b3_selection 8/0;
  - b7_history_nav 20/0;
  - perf8_pwa_test 33/0;
  - premium_audit --gate 1775/0;
  - a2f_a11y 111/0.
- **Two "b" scripts fail identically on the unchanged base (75da8c4 dist), so they are not regressions:**
  - `ux/b2_group_shots.mjs` (4 failed): its Full Card assertions expect the pre-OWNER-3 inline ScorePad popover (`.scard input` cells and a "Undo" pad). OWNER-3 replaced that with the shared score editor.
  - `ux/b3_journeys_measure.mjs`: it waits for the pre-GS2 `.pname` setup input.
  - Both are screenshot/measure scripts and are not in `run_all_tests.sh`. They are reported, not changed here; they belong to the round/setup owners.

- **One assertion method corrected in another workstream's file: `ux/premium_audit.mjs`** (one place, labelled `PERF8`). The offline states (`offline_history` and others) went offline immediately after the first load. If the service worker script was still being fetched at that moment, Chromium logged "An unknown error occurred when fetching the script", and the gate counted that console error as a failure. The gate was measuring a race in the test, not app behaviour: an offline state is only meaningful once the offline shell worker is installed, which is what the b1 offline gates already wait for. The audit now waits for `navigator.serviceWorker.ready` (at most 3 s) before going offline. No check was removed or loosened.
- **`worker/lgcid_readiness_test.mjs` (LGCID league readiness) failed 12 checks in the final full-suite run.** It fails identically on the unchanged base 75da8c4, built and run separately today. PERF8 changes no worker code (the only file under `worker/` in the diff is the new unit test). It passed in this workstream's earlier full run, so it appears to depend on the date (league-week windows); it belongs to the league owner. It is reported, not changed here.

## Limitations (honest)

- **Offline and never-opened screens.** A split screen that has never been opened online in the current app version cannot open offline. It shows the calm offline card instead. The previous single bundle had everything.
  - This applies to Stats, My Bag, Profile, Leagues, Cup and Course Management.
  - Covered: Home and History (entry), the round (warmed from Home at idle and started on deep links) and anything visited once.
  - A deliberate trade-off against "no aggressive prefetching". If the owner prefers, Stats and My Bag (about 14 kB gzip together) could join the Home idle warm-up.
- **The update experience is emulated, not physical.** iOS standalone PWA update and relaunch behaviour still needs the physical acceptance pass (memo §12, "standalone PWA behaviour and safe updates").
- **First deploy of this version.** The production worker (`gss-gs2-v1`) still skips waiting, so it swaps itself in as before. From this version on, updates wait for the golfer. Clients on the old SPA keep working: the old worker's network-first navigation fetches the new `index.html`.
- **Warm loads on the `mobile` profile:** under CDP network emulation Chromium revalidated the hashed assets on reload, so mobile "warm" is close to cold in both runs. The `none` and `cpu4` warm numbers are the cache-hit ones.
- The before and after runs were on a shared machine with other agents' tests running, so individual cells are noisy. The direction and size of the main effects (map rebuild, entry size) are consistent across runs.
- **Round open CLS stays about 0.08** (see For review).
- Cup History detail measured 23 ms tap-to-detail on the base (85 ms at 4x CPU). The reported ~1.06 s was also scripted time, and it is now 17 ms (80 ms at 4x CPU). Live Course (TourWatch) and ClubTv cold load on the slow-phone profile fell 35 % and 32 % from the smaller entry; no Live-Course-specific change was needed.
- **Fast network plus 4x CPU, cold: several routes are slower after the split.** Round open is 288 to 306 ms (+6 %), History +13 %, Stats +12 %, Leagues +17 %, Course Management +27 %. The cause is the extra chunk request and evaluation step, which a localhost network makes nearly free in the single-bundle base. On the slow-phone profile, where the network dominates, the same routes are 14 to 36 % faster. Warm loads and in-round interactions did not regress.

## For review

**(a) Redundancies seen:**
- `/api/round/:code` is fetched only to check the round exists before the socket opens. GolfRound's socket has no "missing" close code (4404 is only used by the spectator hub), so it can't simply be dropped. A server-side 4404 on the round socket would save one serial round trip (~150 ms on mobile) on every round open. That is a worker change, for the GolfRound owner.
- Round open pushes the unchanged round snapshot to `/api/account/round` (`pushRound`) immediately on every open, even when nothing changed since the last push. It is left in place because it also reconciles a snapshot that was saved offline.
- The Leaderboard tab and the Hole view are still separate mounts. Leaderboard to Play rebuilds the map (only the Hole and Full Card switch keeps it). Keeping the map across the bottom-tab switch is possible with the same `parked` mechanism. It is left out to stay out of ROUND8's tab rename.

**(b) Slow or janky (warm local build, 390, 4x CPU):**
- **Round open CLS 0.078-0.09.** Source: `hole-body` and `topbar-right`. The diagram hole header (`.holehead`, "Hole N · Par") shows while the hole map loads and is removed when the map arrives; the LIVE pill also changes width ("···" to "LIVE"). Reserving the header's space, or not showing it in satellite mode while loading, would fix it. It changes the loading presentation of the owner-approved hole view, so it is left for review.
- **Round open on slow mobile is still about 2.5 s**, dominated by the network: entry (123 kB) plus Round (25 kB) plus the hole map's maplibre (217 kB gzip). maplibre is the largest remaining cost of the everyday round. Options: a lighter static first frame before GL, or caching maplibre by the service worker after the first round (already happens once visited).
- **CSS is one 393 kB file (69 kB gzip)** that every route parses. Splitting it per screen needs every workstream's appended block re-homed. That is a design-system task, not done here.
- **Course Management on `mobile`** makes 4 API calls before content (`/api/org/:id/get`, `competitions`, `board`, `/api/tournaments/private`). The cold load is still 2.2 s on slow mobile.
