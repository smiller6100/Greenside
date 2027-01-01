# R-SHARED-1 — Shared Personal Hole Experience (design)

Goal (owner P2): ONE shared personal hole experience across everyday golf, Ryder Cup, outings, leagues and
future tournaments — shared map lifecycle, GPS, target distances, My Bag, club recommendations, shot
tracking, hole navigation, scoring surface, statistics and settings. Formats differ only in **rules and
permissions**, never in the personal experience. Preserve all competition-integrity requirements.

## Current state (as built)
- Two screens render a hole experience: `src/screens/Round.tsx` (everyday golf; outings/leagues submit
  through the round flow) and `src/screens/Cup.tsx` (Ryder Cup).
- `src/components/HoleMapGL.tsx` is shared but forks internally on a `cupLayout` prop (a compact one-row
  panel for Cup vs the full §2 panel for everyday).
- Round state is format-specific and legitimately so: `src/lib/useRound.ts` (stroke play) vs `src/lib/cup.ts`
  (match play / strokes). Shared personal services already exist as libs: `gpsPolicy.ts`, `holeNav.ts`,
  `clubrec.ts`, `bag.ts`, `prefs.ts`.

### The divergences to remove (why Cup's experience is lesser today)
| Personal capability | Round (everyday) | Cup | Gap |
|---|---|---|---|
| Satellite map + lifecycle | HoleMapGL | HoleMapGL (`cupLayout`) | layout fork only |
| GPS policy (watch/adopt/accuracy/mode) | ✓ via gpsPolicy | partial (`gpsCtl`, no distance-mode UI) | unify |
| My Bag + **club recommendation** | ✓ (`bag` prop passed) | ✗ **not passed** → no club rec | **add** |
| Dragged-target distance + remaining | ✓ | compact only | unify layout |
| Shot tracking | ✓ | ✗ | **add** |
| Hole navigation (advance/geometry checks) | ✓ via holeNav | own `setH` only | unify |
| Stat capture (putts/fairway) | ✓ | ✓ (duplicated) | de-dupe |
| Distance-unit display (R-PREF-1) | ✓ (now) | inherits via HoleMapGL | ✓ already shared |
| Settings (appearance/unit) | global (prefs) | global | ✓ already shared |

Format-specific (stays in an adapter, NOT shared): scoring model (stroke vs match/strokes-given), the score
surface's meaning (score pad + games vs cup chips + "you get N strokes here"), standings/result computation,
and permission gates (who can edit/score).

## Target architecture
- **`HoleFormatAdapter`** (interface) — the ONLY thing a format supplies:
  - `strokesFor(holeSi, playerId)` → strokes given on this hole (0 for scratch stroke play).
  - `scoreSurface` → which scoring UI to show (`"pad"` for stroke play, `"chips"` for match play) + its
    handlers (`onScore`, `onAdjust`, `onScorePar`).
  - `holeChrome?(hole)` → optional format line (e.g. Cup's "You get N strokes here"; everyday's game state).
  - `canEditScore(playerId)` → permission gate.
  - `result()` / `standings()` → format result model (unchanged `golf.ts` / `cup.ts` logic).
- **`<HoleExperience>`** (new shared component) — owns everything personal and identical for all formats:
  the map (HoleMapGL, ONE layout), GPS policy + distance-mode control, My Bag + club rec, dragged-target
  distance, shot tracking, hole navigation, stat capture (putts/fairway), and the scoring surface *slot*
  that renders the adapter's `scoreSurface`. It takes `hole`, `players`, `gps`, and a `HoleFormatAdapter`.
- **`useHoleExperience()`** (new shared hook) — the personal state/wiring extracted from Round/Cup: GPS
  watch/accuracy/distance-mode, bag load, stat-capture state, hole index + advance logic. Both screens use
  it; neither keeps a private copy.
- Round.tsx and Cup.tsx shrink to: own their format state (`useRound`/`cup`), build a `HoleFormatAdapter`,
  and render `<HoleExperience adapter={…} />`. HoleMapGL's `cupLayout` fork is removed; the one layout shows
  the adapter's `holeChrome` where the compact strokes line used to be.

## Sequenced, independently verifiable slices (not one big-bang)
1. **S1 — close Cup's personal gaps (low risk, immediate golfer value):** pass `bag` (club rec), shot
   tracking and the shared hole-nav/distance-mode into Cup's existing HoleMapGL call. No extraction yet.
   Verify: Cup now shows club rec + shot tracking; cup scoring/strokes unchanged. New `ux/` cup-hole test.
2. **S2 — extract `useHoleExperience()`:** move the GPS/bag/stat/hole-nav wiring out of Round into the hook;
   Round consumes it (byte-identical behavior). Then Cup consumes it. Verify: existing b-tests + cup tests
   unchanged.
3. **S3 — `HoleFormatAdapter` + `<HoleExperience>`:** introduce the adapter interface; build the shared
   component; migrate Round (stroke adapter) first, then Cup (match adapter). Verify per migration.
4. **S4 — unify the HoleMapGL layout:** remove `cupLayout`; render `holeChrome` from the adapter. Verify the
   drawer/parity-style visual checks + both formats' hole view.
5. **S5 — extend to outings & leagues:** route their hole flow through `<HoleExperience>` with their
   adapters; wire shared AddGolfers + CoursePicker (R-SHARED-2/3) where setup overlaps.

## Guardrails & test strategy
- Preserve competition rules, strokes, standings and permissions exactly (adapters wrap the existing
  `cup.ts` / `golf.ts` logic — no re-derivation). Preserve scoring-integrity + GPS/consent requirements.
- Each slice ships behind the existing suite + its own targeted `ux/`/worker test, reviewed before the next.
- No new Durable Objects / migrations / recurring cost. Visual direction + layouts preserved (one hole-view
  layout that both formats already approximate).
- Risk: HoleMapGL is WebGL (not headless-renderable) → personal-experience logic is unit/integration tested;
  the visual hole view is covered by on-device acceptance (checklist Journey D) per slice.

## Status
- **S1 — DONE** (27cb0b0, gs2-design): Cup golfers now get the shared personal club recommendation via the
  one `recommendClub`. New permanent format-parity gate (`worker/format_parity_test.mjs`).
- **S2 — DONE** (ffd7a7b, gs2-design): `useHoleExperience()` is the single authoritative source of the
  viewer's bag + club-rec preference; Round and Cup both consume it, neither re-derives it. Parity gate
  extended with a structural single-source guard. Suite 1634/0.
- **S3–S5 — authorized, in progress, built alongside the existing paths.** The adapter, the shared
  `<HoleExperience>` component and the unified map are developed in parallel with the current cup/everyday
  views behind a reversible fallback; nothing is retired on authority of automated tests alone. The gate is
  on RETIREMENT and FINAL acceptance only: the old presentation paths are removed, and the feature accepted,
  after replacement parity is demonstrated AND physical on-device acceptance passes (checklist Journey D).
  Implementation itself is authorized and does not wait on physical acceptance. Running-app parity is
  asserted by the browser integration harness (below); competition results, score ownership and locked
  rules must remain unchanged throughout, verified by the harness and the existing scoring suites.

## WebGL test-coverage finding (R-SHARED-1 QA)
Probed this environment's headless Chromium (Playwright): a software WebGL context IS available (ANGLE/Mesa
llvmpipe), and MapLibre GL reaches its `load` state even when satellite tiles are network-blocked. So the
long-standing "HoleMapGL is not headless-testable" assumption is only partly true:
- **Feasible headlessly now:** mounting the hole view in a real browser and asserting its DOM overlays — the
  club-tip chip, the distance figures, the `≈` (approximate) marker driven by `distReliable`, hole-nav — and
  the distance math behind them. This is genuine running-app coverage, distinct from the pure-helper tests.
- **Still device-only:** the actual satellite imagery (Esri tiles need network the sandbox blocks) and true
  pixel rendering/interaction feel. On-device acceptance (Journey D) remains mandatory before retiring the
  old presentation paths.
- **Permanent regression gate:** a `ux/` harness serves the app, mocks geolocation, drives the everyday and
  Ryder Cup hole views, and asserts the overlay parity (same geometry → same club chip, same distances, same
  reliability marker), hole transitions, bag changes, unit preference, GPS staleness expiry, and cup score
  ownership. This is the "actual running-app parity" coverage, retained as a regression gate.

Tracked as R-SHARED-1 (register area 9 / Shared components); S5 also advances R-SHARED-2 (AddGolfers reuse)
and R-SHARED-3 (shared CoursePicker).

## Recorded outstanding integrity items (to incorporate in continued development)
Done: watch-generation guard (success + error callbacks); future/out-of-order/missing-timestamp handling;
backward-clock guard (negative age → last-known); stale-fix guards on shot tracking, auto hole progression
and GPS course mapping (Round + Cup); sign-out bag notify; account+content snapshot key; lifecycle tests.
Still outstanding (recorded here so they are not lost):
- Freshness AT POINT OF USE for location sharing: only broadcast a CURRENT-quality fix to playing partners
  (onFix currently broadcasts every adopted fix, including a last-known one).
- Captured-pin provenance: each GPS-captured mapping pin should carry its OWN fix timestamp + provenance, and
  savehole should validate the PIN's capture freshness — a newer unrelated live fix must not validate an older
  captured pin, nor a stale live fix reject a pin that was captured fresh. (Needs HoleMapGL to stamp the pin.)
- Mounted GPS lifecycle tests in a React renderer: delayed callbacks and permission revocation against the
  real hook (today: pure adoptDecision lifecycle + running-app harness + code review).
- Actual Ryder Cup browser integration (drive the commissioner WebSocket flow to a MatchView hole view).
