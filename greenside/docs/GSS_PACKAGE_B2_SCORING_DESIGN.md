# GSS Package B — B-slice 2: Scoring Interface Design (DESIGN ONLY)

**Status:** B2 IMPLEMENTATION IN PROGRESS on review branch `package-b-everyday` (owner-authorized build;
NOT deployed, no live promotion). This document is the design baseline; the implementation status of each
part is tracked in §10. The 4 retained B1 obligations are closed (see `GSS_QUALITY_GAPS.md`).
Expands journeys **J6 (score entry / correction / stats)** and **J7 (scorecard & standings)** from
`GSS_PACKAGE_B_DESIGN.md`.

Governed by `GSS_PRODUCT_QUALITY_CHARTER.md`. Binding on this design: the five **§0.1 Permanent UX
requirements** of the Package B baseline — preserve the satellite hole view, simplify by progressive
disclosure (never feature removal), preserve all scoring formats/GPS/stats/shot-tracking/group
scoring, keep everyday/leagues/outings connected through shared components, and never impose manual
sync chores. B2 reuses `Round`/`useRound`/`golf.ts`/`RoundSnapshot` and the **B1 durable scoring
outbox** (already implemented, §4 of the baseline); it introduces **no new DO class, no migration, no
new recurring cost**, and it does not touch the outing Phase B managed projection.

**Design inputs:** current-screen evidence captured from the running build (`ux/shots/b1_*.png`),
`GSS_USER_JOURNEYS.md` (J6/J7), `GSS_QUALITY_GAPS.md` (EG-series), and `COMPETITIVE_BENCHMARKS.md`
(ratings are self-assessed and, where a competitor is marked [UNVERIFIED], must be validated before
being treated as fact).

---

## 1. Current-state evidence (grounded in the running app)

Captured from the real built SPA (single-player casual round, mobile 390×844), not from memory:

- **Entry surface (personal).** A segmented control **`Hole` | `Full Card`**. The Hole tab shows a
  hole header (`Hole N · Par · yds · SI`) with **prev/next chevrons**, a progress bar, and a
  per-player **score row**: name + "You" chip + to-par delta, a **−  [big number +delta]  +** stepper,
  and a secondary row **FW ✓/✗ · PUTTS − n +**. Helper line: "Tap the number to log par · everyone
  sees it immediately." (`b1_online_scored.png`, `b1_offline_saved.png`.)
- **Group/multi-player entry.** Rendered through the satellite/diagram hole view (`HoleMapGL`) with
  per-player score chips; this is the familiar GPS-anchored personal/group surface the §0.1(1)
  requirement protects.
- **Sync feedback.** A single top-right indicator: **green `LIVE`** when caught up
  (`b1_reconnected.png`), **amber `Saved · N offline`** when unsynced (`b1_offline_saved.png`), plus
  the baseline's "Saving N", "Review N" (conflict) and "Save error" states (§4.7). This is the only
  sync affordance a golfer sees — no manual "sync now".
- **Standings / card.** `Full Card` renders the scorecard grid + standings with a net/gross format
  toggle; conflict-recovery bar ("Keep mine / Use theirs") appears inline when a cell needs a decision.
- **Known gaps (why B2 exists).** Score entry is **not yet a single reused component** — the stepper
  logic, the map-chip entry, and the card grid are separate; corrections and clears are not uniform
  across surfaces; optional stats are present but their disclosure is inconsistent; team/side-game
  entry is not unified with personal entry. B2 is the design that makes score entry **one coherent
  system** across all three surfaces without removing any capability.

---

## 2. Design goals & measurable targets

| # | Goal | Target (acceptance) |
|---|------|---------------------|
| G1 | One-thumb entry | Enter a hole score in **1 tap** (tap-the-number = par; +/- adjust); reachable in the thumb zone on a 390-wide screen. |
| G2 | Instant, uniform correction | Correct or clear any score in **1 tap** on **every** surface (Hole, map chips, Full Card), with undo. |
| G3 | Stats never gate play | Optional FIR/GIR/putts add **0** required taps to advance a hole. |
| G4 | Progressive disclosure | Advanced formats, side games, and shot tracking are opt-in and never appear on the fast path. |
| G5 | Group & team parity | Group personal entry and team-ball entry use the same component and the same correction/clear model; never fabricate an individual score for a team ball. |
| G6 | Durable + honest feedback | All entry flows through the B1 outbox; the four sync states are the only sync UI; offline entry is first-class. |
| G7 | Mobile & desktop | Identical model; desktop widens to multi-column (card + hole side-by-side) without new interactions. |
| G8 | Accessible | Every control labeled (current a11y audit: 0 material violations); targets ≥ 44px; contrast AA; keyboard operable on desktop. |

---

## 3. The unified `ScorePad` (the one reusable component)

A single component drives **all** personal score entry; the three surfaces differ only in chrome.

**Anatomy (per player row):**
- **Identity**: name, "You" chip for self, live to-par delta (color-coded, already present).
- **Primary control**: `−  [ STROKES (+delta) ]  +`. The **number is a button**: tapping it when
  empty logs **par** (1 tap to a score); +/- adjust by one; long-press the number opens a quick
  numeric pad (3–9 common values) for a fast jump without repeated taps.
- **Undo**: a transient inline "Undo" chip for ~4s after any change (1-tap revert to the prior value),
  distinct from a deliberate conflict decision.
- **Secondary (disclosed) stats row**: `FW ✓/✗ · PUTTS − n +` (and GIR where configured), collapsed
  by default behind a small "stats" affordance when the golfer has not opted into stats; expanded
  inline when they have. Never blocks advancing.

**Tap-count budget (MEASURED in a real browser — `ux/b2_scorepad_shots.mjs`):** log par = **1 tap**
(tap the number); a non-par score via the visible quick-pick = **1 tap**; adjust by one = **1 tap**;
clear = **1 tap**; advance a hole = **1 tap** (next chevron). Stats add **0** required taps. (The earlier
"~20 taps for 18 holes" figure was an estimate and is withdrawn; whole-round totals will be re-measured
against the real end-to-end journey before any such claim is made.)

**Correction & clear (uniform):**
- Correct: adjust with +/-, or long-press → pick (1 tap). 
- Clear: a single "clear hole" action in the row's overflow (1 tap) that sends a `clear` op through the
  outbox (durable, revision-gated like a score). 
- Every correction/clear is an **op** with a fresh basis, so it is durable, idempotent, and conflict-gated
  identically to a first entry (reuses B1 exactly — no new path).

---

## 4. Surface-by-surface layout

### 4.1 Hole tab (personal / primary) — mobile
Hole header + chevrons + progress (as today) → `ScorePad` for self (and group members when present) →
disclosed stats. Fast path lives entirely above the fold in the thumb zone. The satellite/GPS hole view
is preserved and remains the default personal experience (§0.1(1)); `ScorePad` is the entry layer on it.

### 4.2 Group entry — mobile
The same `ScorePad` repeated per player on the hole view / map chips. One scorer can enter for the group;
authorship is per-device (B1 D04), so two devices entering for the same group **conflict rather than
silently overwrite**, surfacing the "Review N" state and the Keep-mine/Use-theirs bar.

### 4.3 Team scoring — mobile
A **team row** (e.g. scramble/best-ball ball) uses `ScorePad` bound to the team cell via a `teamScore`
op (already in B1), visually distinct from personal rows, and **never** fabricates an individual score
for a team ball (honored today; preserved). Team and personal entry share correction/clear and sync
feedback.

### 4.4 Full Card (scorecard + standings)
Grid of holes × players (reuses `RoundSnapshot`), tap-a-cell → inline `ScorePad` popover (same component),
standings card above with a **format switcher shown only when > 1 format is active** (progressive
disclosure). Side games (skins/wolf/nassau) are a disclosed tab, never on the default card. Standings
reflect the latest **acked** scores; provisional/managed rows are labeled.

### 4.5 Desktop
Two-column: Full Card (left) + hole/`ScorePad` (right), same model and components, no new interactions;
keyboard: number keys enter strokes, arrows move holes/players, `u` = undo.

---

## 5. Sync & conflict feedback (reuse, don't add)

The four baseline states are the entire sync surface, driven by `syncInfo` from `useRound`:
**LIVE** (caught up) · **Saving N** (in flight) · **Saved · N offline** (durable, unsynced) ·
**Review N** (conflict — Keep mine/Use theirs) · **Save error** (storage failure surfaced, never shown
as saved). No "sync now" button, no manual reconciliation. Conflict recovery is durable (B1 D01): "Keep
mine" persists the replacement before dropping the recovery record. This section adds **no** new sync UI.

---

## 6. Progressive disclosure map

| Fast path (always visible) | Disclosed (opt-in, one affordance away) |
|---|---|
| Hole header + nav, `ScorePad` (number/±), to-par | Numeric quick-pick (long-press) |
| Net or Gross standings (single format) | Additional formats (Stableford, Skins, Match, …) via switcher when active |
| — | FIR/GIR/putts stats row |
| — | Side games (Wolf, Nassau, Skins) tab |
| — | Shot tracking / advanced stats |
| — | Clear hole / overflow actions |

Nothing in the "disclosed" column is ever removed; it is tucked, per §0.1(2)/(3).

---

## 7. Competitive benchmark evidence (scoring interface)

Ratings self-assessed vs. `COMPETITIVE_BENCHMARKS.md`; competitors marked [UNVERIFIED] there must be
validated before being treated as fact. Scale: 0 missing · 3 meets · 4 exceeds · 5 market-leading.

| Capability | Benchmark (competitor) | This B2 design targets | Notes |
|---|---|---|---|
| One-tap score entry | 18Birdies, TheGrint [UNVERIFIED] | **≥3** (1-tap number=par; ± adjust) | Fast path must not regress the current stepper. |
| Offline durability of entry | Most casual apps weak here | **≥4** (B1 outbox, measured flush) | Differentiator; evidence already captured (journey test, shots). |
| Correction/clear uniformity | Varies | **≥3** (1 tap, every surface, undo) | Current gap: non-uniform; B2 unifies via `ScorePad`. |
| Optional stats w/o gating | 18Birdies/Arccos [UNVERIFIED] | **≥3** (0 required taps) | Disclosed row. |
| Formats & side games on one card | **Squabbit (Verified 2026-12-05)** — 30+ formats, parallel formats on one scorecard | **≥3** (format switcher only when >1 active; side games disclosed) | Must reach parity on breadth without cluttering the default card. |
| Team/scramble entry parity | Squabbit (Verified) | **≥3** (shared component, no fabricated individual ball) | Preserves current correct behavior. |
| Live standings freshness | VPAR/GameBook [UNVERIFIED] | **≥3** (reflects acked scores; provisional labeled) | Honesty over optimism. |

**Open validation items (must be done before B2 is called complete):** hands-on verification of the
[UNVERIFIED] competitors' scoring UIs with source + date; confirm Squabbit's parallel-format card
behavior against our format switcher design.

---

## 8. Acceptance criteria (for the eventual B2 build — not now)

1. Single `ScorePad` component used by Hole, group/map, team, and Full Card surfaces (no forked entry).
2. 1-tap entry, 1-tap correction, 1-tap clear on every surface; undo within ~4s; verified by a real
   browser journey (extend `ux/b1_journey_test.mjs`) and screenshots on mobile **and** desktop.
3. Stats add 0 required taps to advance; disclosure state persists per golfer preference.
4. All entry/correction/clear flow through the B1 outbox; the four sync states are the only sync UI;
   offline entry + reconnect flush proven end-to-end (already demonstrated for B1).
5. Team-ball entry never fabricates an individual score; group multi-device entry conflict-gates (D04).
6. Format switcher appears only when > 1 format is active; side games are disclosed, never default.
7. a11y: 0 material violations; targets ≥ 44px; AA contrast; desktop keyboard operable.
8. Competitive validation items in §7 closed with sourced evidence.

## 10. Implementation status (review branch `package-b-everyday`)
**DONE — unified `ScorePad`** (`src/components/ScorePad.tsx`) across every testable surface, driven by one
component and `useRound.cellStatus`:
- **Personal hole view** — own score primary. **Group (multi-golfer)** — a ScorePad per golfer, the user's
  own card first and highlighted, others below without clutter. **Team-ball (scramble)** — one team ScorePad.
  **Editable Full-Card** — tap any cell → the SAME ScorePad in a popover (shared controls, not a divergent
  editor). Evidence: `ux/shots/b2_group_390.png`, `b2_group_tablet.png`, `b2_team_390.png`,
  `b2_fullcard_edit_390.png`, plus `b2_*_390/360.png` for the personal states.
- Per-cell state unmistakable (empty / confirmed / pending / conflict / rejected). Tap-the-number logs par
  on an EMPTY cell and **never** silently overwrites an entered score. Quick-pick is a **visible number row**
  (par-2…par+3), discoverable with no long-press. Explicit clear + durable undo **bound to the exact cell**
  (Fix A — hole nav / player switch / remote correction / account change can never misfire undo). Supported
  score range restored to 1..30 to match the server (Fix B). Keyboard/AT labeled; a11y 0 material.
- A production-safe `nomap` flag renders the **diagram entry layer** (the same ScorePad controls) for
  deterministic headless testing, WITHOUT replacing the production satellite experience.
- **Correctness guardrails** regression-locked (`b2_scoring_correctness_test.mjs`, 6): best ball derives
  from INDIVIDUAL scores (only scramble uses a team ball); unknown stats stay unknown; GIR derived.
- **Adjacent review fixes A–F** closed and tested (see `GSS_QUALITY_GAPS.md`).

**Satellite (HoleMapGL) expansion — DONE (code), manual-acceptance for the visual.** The satellite view
keeps its compact on-map +/- chips (unchanged — production experience preserved) AND now exposes a
**discoverable ScorePad expansion**: tapping a golfer's score number opens the SAME ScorePad popover (the
tested, accessible dialog). Chips stay for quick entry; the full pad (quick-pick / clear / undo / state) is
one tap away. Because headless Chromium cannot render maplibre, this interaction carries an explicit
**Gate-8 manual-acceptance** requirement (on-course, real device) — diagram screenshots are NOT accepted as
proof of satellite usability.

**Review fixes 2A–2F — DONE, tested** (see `GSS_QUALITY_GAPS.md`): team clear truly removes the cell; undo
invalidates on an intervening remote correction; editable Full-Card gated to authorized subjects with a
real accessible dialog; authorization-ready contract enforces verification for managed rounds with a
correlated identify nonce; automatic bounded retry/backoff on transient defer; and the FULL signed-in
scoring→History browser journey (device-2 sees exact scores + single record).

**Measured UX** (`ux/b2_measure.mjs`, real browser + DO): a whole 18-hole par round = **35 taps** (18
score taps at 1/hole + 17 hole-advance taps); acknowledgment latency p50 **3 ms** / p95 **4 ms** locally
(add network RTT in the field); per-op frame **≤ 292 bytes**.

**REMAINING:** desktop **two-column** (card + hole side-by-side) + full keyboard map; dated **hands-on
competitor** scoring-UI validation (the build environment cannot browse competitor apps — see §7); and the
standing **physical-device / pilot** acceptance, including the satellite manual-walk above.

## 9. Explicit boundaries / out of scope for B2
- No new DO class, no Wrangler migration, no Firebase, no parallel scoring platform, no paid service,
  no new recurring cost.
- No change to the B1 outbox protocol (B2 consumes it unchanged).
- No outing Phase B managed-projection work.
- **No implementation and no deployment** are authorized by this document.
