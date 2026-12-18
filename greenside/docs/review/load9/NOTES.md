# LOAD9 — real and perceived loading performance + the branded GS2 loader (Package 9 §4, §13 Performance)

Status: committed in worktree (SHA in the hand-off report / `git log`); not merged, not pushed, not deployed.

Numbers: `BENCH.md` (written report), `BENCH_TABLES.md` (every cell), `bench_before.json` / `bench_after.json` (raw).
Screenshots: `shots/` (390 and 1280, Signature / Daylight / Battery Saver).

## 1. What was slow, and why (root causes, measured before changing anything)

Baseline probe on the base build (`0c6ecd5`, = production Package 8 + PERF8), mobile profile (4x CPU + slow 4G):
round content on screen at ~2.5 s, but the hole map USABLE only at ~6.9 s; 20 satellite tiles in two waves;
Leaderboard -> Play rebuilt the map every time (2.4-2.6 s).

1. **The hole was set up on MapLibre's `load` event, which waits for every satellite tile in view.** Geometry,
   framing and the end of the loading cover all waited for the third-party imagery CDN. (`isStyleLoaded()` has the
   same trap: MapLibre's `Style.loaded()` also checks every source cache.)
2. **A throw-away tile wave.** The map was built at zoom 15.5 on the green, then jumped to the playing camera, so a
   cold open fetched a whole set of tiles nobody saw before the ones actually shown (20 tiles instead of ~13).
3. **The 12 s watchdog used `isStyleLoaded()`**, so ONE stalled tile covered a working hole view with
   "Couldn't load the satellite map".
4. **Serial existence check on every round open.** `useRound` did `GET /api/round/:code` and only then opened the
   socket, because the DO answered a missing round's upgrade with HTTP 404, which the browser reports only as close
   1006 (indistinguishable from a network drop). One full round trip (~150-300 ms on a phone) before the socket.
5. **Redundant account push on open.** Every open PUT the unchanged snapshot to `/api/account/round`.
6. **Leaderboard unmounted Play.** PERF8 kept the map alive across Hole <-> Scorecard only.
7. **Round-open layout shift (CLS ~0.08).** While the hole map was on its way the satellite view rendered the
   diagram header + below-map player cards, then removed them; plus the LIVE pill changed width.
8. **Course Management: 4 serial steps** (`/api/account/me` -> org -> board, board started only after the org
   answered), and the "you're not in a club" forms flashed before membership was known.
9. **Route chunks loaded only after the entry ran** (entry -> router -> lazy import), one extra serial hop on every
   deep link (Cup, Leagues, Tournament, Round, CM...).
10. **Ad-hoc loading UI**: a skeleton in RouteFallback, "Connecting to CODE…" in Round, spinners and "Loading…" text
    in CM, Cup, Leagues, Tournament and the hole view; each looked different, none had a timeout/retry or offline state.

## 2. What changed

Map / hole view (`src/components/HoleMapGL.tsx`, `hole/HoleExperience.tsx`, `hole/useHoleGeometry.ts`):
- Hole set-up on `style.load` (style parsed), not `load`; tiles stream in under an already usable hole.
  `performance.mark("gs:map-ready")` for field measurement.
- Map constructed directly at the solved playing camera when the box is laid out (falls back to the old start).
- A background layer from an existing token (`--gsl-map-bg: var(--card-2)`) under the imagery, so geometry is drawn on
  the appearance's surface, not black, while tiles arrive or if they fail.
- Watchdog now tests "style parsed", not "all tiles"; imagery health is separate: a small chip above the dock says
  "Satellite view loading…" (after 8 s) / "Satellite view unavailable" + Retry (re-requests the tiles) /
  "Offline · course outline only". Scoring, distances and geometry stay usable.
- Course geometry: stale-while-revalidate from the existing identity-checked localStorage cache (shown at once on a
  re-open, refreshed from the network behind it).
- The map frame shows the branded "Loading hole" state while geometry/code arrive.

Round (`src/screens/Round.tsx`, `src/lib/useRound.ts`, `worker/GolfRound.ts`, `src/lib/pushDurable.ts`, `src/lib/mapWarm.ts`):
- Socket opens at once. The DO now accepts a missing round's upgrade and closes it with **4404** (the code the client
  already handled). Safety net: if the first socket never opened and closed without 4404 (an older server), the old
  existence GET runs once, so a missing round still ends on "Round not found".
- Account push skipped ONLY when durability is established: the content signature (everything but `savedAt`) is
  recorded per account + round only after `pushRoundConfirmed` (2xx, ok, same account/session). Any change pushes.
- Leaderboard <-> Play: once Play has been opened, its hole view stays mounted (parked, hidden, `aria-hidden`) under
  the Leaderboard. Same map instance, pan and selected golfer kept.
- Round-open CLS: the map frame is reserved instead of drawing the transient header/cards; if the hole map is still
  missing after 2.5 s (dead course network), the fallback header + scoring cards appear exactly as before. LIVE pill
  has a fixed min width.
- Map code: open on Play -> warm (import) the map at once + preconnect the imagery origin; open on Leaderboard ->
  only DOWNLOAD the map chunks at idle, low priority (see §4: evaluating them there slowed the leaderboard).
- "Connecting to CODE…" -> the branded loader (only when nothing is cached for this round).

Navigation (`scripts/routePreload.ts`, `vite.config.ts`, `src/main.tsx`):
- Build plugin injects a tiny inline script that, for a deep link, adds `modulepreload` for that route's chunks
  (excluding what the entry already loads) so they download in parallel with the entry. A round deep link opening on
  Play also preloads the hole map's chunks at low priority. Home preloads nothing. File list exposed as
  `window.__gsPreload` for `preloadHoleMap`.

Course Management (`src/screens/CourseMgmt.tsx`):
- The deep-linked or last-opened club (new key `gs:cm:lastOrg:<accountId>`) is opened at once, in parallel with
  `/api/account/me`; org and board are read in parallel. The membership answer still decides: a club the account no
  longer belongs to is dropped (sensitive state cleared, key removed) before anything else. The server re-checks
  every read (FACSEC8), so a speculative open can never show more than it allows.
- The branded loader until the club is known; never the "no club" forms before membership is known.

Branded loader (`src/components/GsLoading.tsx`, CSS in the `/* LOAD9 */` block of `styles.css`):
- The real GS2 G-mark (`LogoMark`) with a soft halo; label ("Opening round", "Opening Ryder Cup", …).
- Invisible for the first 150 ms (no flash on a fast load), no artificial minimum, a 320 ms fade-in of the arriving
  screen only if the loader was actually seen.
- After 12 s: "This is taking longer than usual" + Retry (+ Home on route-level waits). Offline: "You're offline …
  Anything you've scored stays on this device." with one automatic retry when the connection returns.
- `role="status"` + `aria-live`; `prefers-reduced-motion`: static mark, no fade. Existing tokens only (DESIGN9 re-skins).
- Used ONLY for committed navigations awaiting essential content: RouteFallback (every lazy route), Round open,
  CM open, Cup / League / Tournament open, hole map frame, CM course-map code. Never for background work.

## 3. Licensing basis for caching (documented, not re-verified online in this session)

- **Esri World Imagery tiles** (`server.arcgisonline.com`): NOT stored by the service worker or IndexedDB and NOT
  prefetched for later holes. My understanding of the ArcGIS basemap terms is that normal browser caching is allowed
  but storing or bulk-prefetching imagery for offline use outside Esri's own offline tools is not. Only the browser's
  HTTP cache (the CDN's own headers) caches them. The terms were not re-read online during this session (no network
  access for that); owner/legal should confirm before any tile caching is ever added.
- **Course geometry** (GS2 catalog + OpenStreetMap, ODbL): cached in localStorage (existing cache, identity-checked),
  now shown stale-while-revalidate. ODbL permits this; attribution unchanged.
- **Next-hole prefetch**: the whole course's geometry already arrives in one `/api/holemap` payload, so the next hole
  needs no geometry fetch; no next-hole TILE prefetch was added (licensing, above). Next hole on mobile: 93 -> 31 ms.
- The `gss-` SW cache is untouched.

## 4. Evidence

Benchmarks: see `BENCH.md`. Headline (mobile, median): hole usable 7.1 s -> 3.7 s cold, 6.4 s -> 3.6 s warm;
Leaderboard -> Play 2.4 s -> 33 ms (map kept, pan kept 5/5); round open on Leaderboard −22% cold / −21% warm;
round CLS 0.08-0.09 -> 0-0.015; tiles 20 -> 13; CM warm −12%; Cup −13%; Leagues −12/−15%.

Regression found and fixed during this work: the first full bench showed round open (Leaderboard-first) 90-122% slower
on `none`/`cpu4` warm. Cause: my first version warmed (imported and evaluated) the 800 kB maplibre chunk at idle even
when the round opened on the Leaderboard, and the boot preload fetched the map chunks for every round deep link.
Fix: Leaderboard-first opens only download the code at idle (low priority, no evaluation); the boot preload adds the
map only for a Play-first open. Rerun (7 runs, interleaved): −8% / +3% (noise) / −35% / −7% / −22% / −21%.

Real backend + failure injection (`ux/load9_app_test.mjs`, 67 checks, real worker + built dist + a WebSocket proxy
that can refuse sockets and pass close codes, simulated tiles that can be slow / fail / abort / stall):
1. initial launch (no loader flash on a fast load; reduced motion static), 2. route splitting (deep links preload
their chunk from `<head>`; Home preloads nothing; a slow chunk shows the branded loader; Leaderboard-first round open:
no map preload at boot, low-priority download at idle, no map built), 3. course map load with slow tiles (usable
before tiles; built at the playing zoom; background layer; <=16 tiles; no header flash; CLS < 0.03), 4. unavailable
tiles (fail / abort / stall: hole stays usable, chip + Retry, no blanking cover), 5. Leaderboard <-> Play (same map
instance, pan kept), 6. missing round (4404 -> "Round not found" with no existence GET; pre-4404 server -> one-time
fallback check), 7. intermittent network / reconnect (no signal: branded loader then the honest slow state with
Retry; signal back -> round opens; a queued score reaches the server after a drop), 8. installed / standalone launch
offline (Home and a round reopen from the device), 9. account switch (CM's speculative last club is account-scoped
and re-verified; push skip per account), 10. durable push skip (no PUT on an unchanged re-open; a new score pushes).

`worker/load9_unit_test.mjs` (44 checks, in `run_all_tests.sh`): 4404 close on a missing round over a real miniflare
socket, an existing round still opens, `roundSig` ignores only `savedAt`, loader / CSS contracts.

`ux/load9_shots.mjs` (38 checks) produced `shots/`: route loader, round opening, slow (12 s) state, offline state,
hole loading frame, hole usable while tiles arrive, imagery unavailable chip, CM opening — at 390 and 1280 in
Signature, Daylight and Battery Saver. Reviewed visually.

## 5. Tests run (final)

- Merged with origin/claude/cool-gates-flb7v7 (43a56db: CTX9, LGSCHED9, CUP9, PAR9); conflicts in styles.css and
  run_all_tests.sh resolved keeping both sides. On the MERGED tree (all bundles rebuilt, dist rebuilt):
  full suite `bash run_all_tests.sh` 6988 passed, 0 failed, 160 suites green; load9_app 67/0, load9_shots 38/0,
  perf8_pwa 33/0, perf8_shots 24/0, hole_parity 2099/0, owner5_hole_app 1578/0, owner5b_round_app 79/0,
  round8_round_home 167/0, coursecomp_app 196/0, desk8_app 234/0, premium_audit --gate 1775/0, a2f_a11y 111/0.
- Before the merge: full suite 6573/0 (151 suites) and the wider gate batch below.
- Pre-merge gates touching changed screens/worker paths, all 0 failed: load9_app 67/0, load9_shots 38/0, owner5_hole_app
  1578/0, owner5b_round_app 79/0, live_scorecard_app 107/0, scorecard_visual 84/0, round8_round_home 167/0,
  score_ops_integrity 70/0, cupops_recovery 125/0, perf8_pwa 33/0, perf8_shots 24/0, coursecomp_app 194/0,
  intelnav_app 77/0, desk8_app 234/0 (see below), cup_hub 101/0, cup_commish 155/0, p4_leagues 179/0, tournament
  186/0, tournament_t5 120/0, tournament_t6 169/0, b1/b2/b3 journeys (9 gates, 88/0), b4_hole_experience 9/0, rshared_hole_experience 4/0,
  spect_app 67/0, intel8_app 51/0, clean8_app 378/0, lgcid_readiness_app 20/0, commish_app 92/0, sv2_correction_app 46/0,
  score_validity_app 42/0, stats_fairway 57/0, p3b_course_geometry 39/0, hole_parity 2099/0, premium_audit
  --gate 1775/0, a2f_a11y 111/0.
- `ux/perf8_shots.mjs` assertion updated: RouteFallback's skeleton is now the branded loader (`.gsl.on`).

**Once-failing check (recorded as required):** `ux/desk8_app_test.mjs` failed ONCE in the gate batch, then passed
twice on rerun (234/0, 234/0):
`FAIL: exception page.waitForSelector: Timeout 12000ms exceeded. waiting for locator('.inav-builder') to be visible`
at `desk8_app_test.mjs:272` (`#/outing` -> Course Management outing builder). The exception aborted the test (169
checks counted). The builder path is excluded from LOAD9's CM loader condition (`!detail && !builder && …`), so the
loader cannot hide it; the run coincided with several other sessions' Playwright gates on the machine (load 10-15)
and the 12 s wait includes the lazy CourseMgmt chunk + `/api/account/me`. I believe it was a load timeout, but I did
not reproduce it, so this is not a proven root cause. It may be related to the coordinator's "unidentified desk8_app
failure" — worth a look with a trace on a quiet machine.

`ux/hole_parity_test.mjs` did not start in the batch (EADDRINUSE 8931, another session's run); rerun with `HP_PORT`.

## 6. Limitations

- No physical device. CPU/network are emulated (CDP); tiles are simulated with a link model, not the real CDN.
- Machine shared with other sessions (load 10-15): fast-network cells are noisy (±25%); compare medians across
  columns, not absolute values. Warm runs use CDP's cache in the same context (revalidation semantics may differ from
  a real phone's HTTP cache / SW).
- Imagery is never cached offline (licensing). Offline, a hole shows the course outline on a plain background.
- A route never opened before is not in the SW cache, so offline it shows the chunk-error card (unchanged behaviour).
- Durable push skip: if the server copy is deleted elsewhere after a confirmed push (e.g. removed from History on
  another device), this device does not re-push the unchanged round until its content changes. That respects the
  deletion, but it is a behaviour change worth knowing.
- The 4404 close needs the new worker; until it deploys, a new client against an old worker uses the one-time
  existence-check safety net (one extra round trip, only on a socket that never opened).
- CM fast-network cold (+29%, 193 -> 249 ms) and Home fast-network cold (+26%, 141 -> 178 ms) medians came out higher
  with overlapping p95; not reproduced as a pattern (see `BENCH.md` §4).
- `round_hole` "content ready" in `BENCH_TABLES.md` is a metric-meaning change, not a regression (see `BENCH.md` §1).

## 7. Compatibility (production is live with Package 8)

- Worker change is a forward fix: old SPAs still do the existence GET before connecting, so they never see 4404 on
  open; a reconnect to a vanished round now ends on "Round not found" instead of endless retries (old clients
  already handled 4404).
- New storage keys only (`gs:cm:lastOrg:<acct>`, `gs:pushsig:<acct>:<code>`); nothing renamed; no DO class, no
  migration, no flag change, `gss-` SW cache untouched.

## For review

1. Satellite tile licensing (§3): confirm the Esri basemap terms before anyone adds SW/IndexedDB tile caching.
2. The 2.5 s threshold before the fallback hole header + scoring cards show while the hole map is missing.
3. The loader's 12 s "taking longer than usual" threshold and its copy.
4. The parked Play view under the Leaderboard keeps a live map in memory for the rest of the round (by design; the
   trade is memory for a 2.4 s rebuild on every switch).
5. desk8 once-failure above: not root-caused.
6. Running the bench on a real mid-range phone over a real course network.
