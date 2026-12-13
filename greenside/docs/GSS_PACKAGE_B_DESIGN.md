# GSS Package B — Everyday Golf Experience (DESIGN ONLY)

Status: **design for review — no implementation authorized.** Governed by
`GSS_PRODUCT_QUALITY_CHARTER.md`. Builds on `GSS_USER_JOURNEYS.md` (J1–J11),
`GSS_QUALITY_GAPS.md` (EG-1..EG-9) and the completed Package A history/stats/identity work.

Package B is the **everyday golfer's end-to-end round**: discover → start/join → set up →
play → score → review → land in history. It is one coherent premium journey, designed and
QA'd up front (charter GATE 8), reusing the shared scoring, scorecard, GPS, account and
component systems. It does **not** touch the outing **Phase B authoritative managed
projection** (that is separate, unauthorized here).

---

## 0. Design principles (charter-aligned)

- **Minimal taps, reliable on a course.** Thumb-reachable controls, large targets, no
  dead-ends; every primary action ≤ 2 taps from where the golfer already is.
- **Scores are never lost.** Weak signal is the normal case on a course; durability is a
  first-class requirement, not an afterthought (this is the package's spine — §4).
- **Progressive disclosure.** Fast by default; advanced formats, stats and shot tracking
  are opt-in and never slow the common path.
- **One system.** Reuse Round/useRound/golf/history; extend, don't fork. No parallel
  scoring platform, no new DO classes, no new infra or recurring expense.
- **Honest results.** Never present an unverified or computed-as-official number; the GSS
  index stays an explicit estimate; managed/provisional content is labeled (Package A D-1).

---

## 1. Component reuse audit (audit BEFORE proposing replacements)

| Asset | Lines | Role today | Package B disposition |
|---|---|---|---|
| `screens/Round.tsx` | ~1569 | Live scoring UI (formats, handicap, GPS, shots, stats, snapshot save, resume) | **Extend** — add the durable score outbox UI states; refactor score entry into a reusable `ScorePad`. Do not rewrite. |
| `lib/useRound.ts` | ~260 | WebSocket client to GolfRound DO; reconnect, identify-on-reconnect, ack-tracked share/withdraw | **Extend** — this is where the offline outbox + per-score acks live (§4). Reconnect/identify pattern already exists and is the model. |
| `lib/golf.ts` | ~578 | Standings, formats, to-par, handicap math | **Reuse as-is.** |
| `lib/golfStats.ts` | ~37 | Per-round stat derivation | **Reuse** (already shared by Stats + RoundSnapshot). |
| `lib/history.ts` + `lib/account.ts` | Package A | Unified history/stats/handicap, sync, isolation | **Reuse — integration target** (§3, J10). Package B writes through the existing snapshot → `/api/account/round` path. |
| `components/RoundSnapshot.tsx` | new (Package A) | Offline scorecard renderer | **Reuse** for review (J9) and resume preview. |
| `components/HoleMap*.tsx` / `CourseMap*.tsx` | existing | GPS/yardage/map | **Reuse** for the hole view (J5). |
| `screens/Home.tsx` | ~1269 | Hub, resume offer, entry points | **Extend/trim** — navigation clarity (J1); it already stores `gs:lastRound` for resume. |
| `screens/History.tsx` / `Stats.tsx` / `Profile.tsx` | Package A | History, stats, migration | **Reuse** (completion lands here). |
| `screens/JoinOuting.tsx` / `GroupCheckin.tsx` | Phase A | Code/QR join (managed) | **Reuse the pattern** for casual friend-join; do not duplicate the managed flow. |

**Conclusion:** Package B is ~80% extension + integration of existing systems. The only
genuinely new subsystem is the **durable scoring outbox** (§4). No component is replaced.

---

## 2. Current-state evidence (grounded in the code)

- **Scoring transport is live WebSocket, fire-and-forget.** `useRound.sendScore` does
  `wsRef.current?.send(...)` plus an optimistic local `setState`. When the socket is closed
  or `CONNECTING` (weak signal / offline), the send is a **no-op server-side** and the score
  is **not queued or replayed on reconnect** — only the optimistic local value survives, and
  only until reload. **This is the primary Package B gap** (J8, EG-8-class durability).
- **Reconnect exists but doesn't carry score state.** `useRound` reconnects (1.2 s backoff,
  host fallback) and re-identifies, and it already implements **ack-tracked** operations for
  share/withdraw (unique op ids, retry-until-acked, persisted across reload). That ack/retry
  pattern is the proven template to extend to scores.
- **Local round persistence exists** (`gs:rounds` snapshot, cap 2000; `gs:lastRound` for
  resume) — Package A. Review renders from the snapshot offline (`RoundSnapshot`).
- **History/stats/handicap are unified** (Package A). Stats triggers a `syncDown` on mount
  (EG-1 addressed). Provisional managed rounds are excluded from verified stats (D-1).
- **GPS/yardage/maps, formats, handicap modes, shot + stat tracking** already exist in Round.
- **Known everyday gaps (from `GSS_QUALITY_GAPS.md`):** EG-1 stats-trigger (addressed),
  EG-2 WHS handicap (deferred to Package D), EG-7 guest migration (addressed, Package A A-05),
  plus the offline-durability gap above.

---

## 3. Journey-by-journey design

Each item: **current → desired → proposed UX → acceptance criteria (measurable).**

### J1 — Home & intuitive navigation
- **Current:** Home is a dense hub (~1269 lines) mixing casual + org entry points.
- **Desired:** one obvious primary action ("Play"), a resume banner when a round is in
  progress, and ≤ 4 clear destinations (Play, History, Stats, Profile).
- **UX:** a single primary "Start a round" CTA; a resume card (reuses `gs:lastRound`) when
  applicable; secondary nav as icon+label row. Org/outing entry behind a clearly separate
  "Events" affordance so it never clutters the everyday path.
- **Acceptance:** start-or-resume reachable in **1 tap** from Home; no everyday action needs
  more than 2; Lighthouse/axe pass retained; no horizontal scroll at 360 px.

### J2 — Course, layout & tee selection
- **Current:** course/hole data exists; selection flow is functional but not foregrounded.
- **Desired:** nearby / recent / favorite course pick; layout (9/18, which nine) and tee
  selection with rating/slope captured when available (feeds the future handicap, Package D).
- **UX:** location-sorted list with recents pinned; a compact layout+tee selector; remembers
  the golfer's last course/tee as the default.
- **Acceptance:** a returning golfer re-starts at their usual course in **≤ 2 taps**; tee/rating
  captured where data exists; graceful manual fallback when no GPS/course match.

### J3 — Starting or joining a round (defaults, friends, invitations, QR)
- **Current:** round creation exists; managed join via code/QR exists (`JoinOuting`,
  `GroupCheckin`).
- **Desired:** create a casual round with intelligent defaults, add friends from the account
  friends list, invite by share link, and let friends **join by code/QR** into a casual round
  (reusing the managed join pattern, not duplicating it).
- **UX:** "Start" → course (J2) → players (you + add friends / quick guest names) → **format
  default auto-selected** (J-formats). A share sheet yields a join code + QR; joiners land in
  the same account-aware identify step used for outings.
- **Acceptance:** solo round starts in **≤ 3 taps**; a friend joins by code in **≤ 3 taps**;
  no scoring access granted without the existing claim/identify step.

### J4 — Solo & group setup
- **Current:** multi-player scoring and attribution exist.
- **Desired:** clear "who is on this device" (the scorer) vs other players; one device can
  score several guests; verified account players keep their own attribution.
- **UX:** a player chip row with a clear "you" marker; add/remove guest; reorder.
- **Acceptance:** attribution is unambiguous; a guest can later migrate to an account
  (Package A A-05); no cross-player score bleed.

### J5 — Personal hole experience (GPS, yardage, map, navigation)
- **Current:** `HoleMap*` / `CourseMap*` + shot tracking exist in Round.
- **Desired:** per-hole view with front/center/back yardage, optional map, next/prev hole,
  and optional shot tracking — all opt-in and fast.
- **UX:** hole header with yardage; swipe/tap hole nav; map and shot tracking behind a toggle
  (persisted, already `gs:trackStats`-style).
- **Acceptance:** hole-to-hole nav in **1 tap/swipe**; GPS failure degrades to manual yardage
  without blocking scoring.

### J6 — Score entry, quick correction, optional statistics
- **Current:** stepper-based entry with optimistic update; stat tracking present.
- **Desired:** one-thumb score entry, instant correction, and optional per-hole stats
  (FIR/GIR/putts) that never gate advancing.
- **UX:** extract a reusable **`ScorePad`** (big +/- or tap-a-number) with an undo; stats as a
  secondary expandable row; "to-par" feedback inline.
- **Acceptance:** enter a hole score in **1 tap**; correct it in **1 tap**; stats add **0**
  required taps to advance; score entry works fully offline (§4).

### J7 — Scorecard & live standings
- **Current:** standings + scorecard exist (`golf.ts`, Round, `RoundSnapshot`).
- **Desired:** a clean default standings card (net/gross) with advanced formats optional, and
  a full scorecard grid.
- **UX:** reuse `RoundSnapshot`'s grid for the card; a format switcher only when > 1 format
  is active; never fabricate an individual score for a team ball (already honored).
- **Acceptance:** standings reflect the latest **acked** scores; a provisional/managed row is
  labeled (D-1); renders offline from the local snapshot.

### J8 — Weak-signal / offline durability & resume  ← **package spine (see §4)**
- **Current:** fire-and-forget sends; no offline queue/replay (evidence §2).
- **Desired:** **a score entered offline is never lost**; it is durably queued locally,
  retried, and reconciled on reconnect with a per-score acknowledgment, and survives reload,
  app kill and device handoff.
- **Acceptance:** §4's acceptance matrix.

### J9 — Completion, review, next action
- **Current:** snapshot save on end; `RoundSnapshot` review exists (Package A A-01).
- **Desired:** a rewarding finish — score vs par, bests, trend vs recent rounds — then share
  and a clear next action ("Start another" / "View history").
- **UX:** a completion summary built from `golfStats` + history; share via the existing sheet;
  one primary next-action button.
- **Acceptance:** finishing writes to history exactly once (idempotent, Package A); the
  summary is reviewable offline; a clear single next step.

### J10 — Seamless integration into Package A history & stats
- **Current:** snapshot → `/api/account/round` → UserProfile → `/me` → History/Stats (Package A).
- **Desired:** every completed casual round lands in unified history/stats/handicap with no
  extra step; guest rounds migrate with the explicit prompt (A-05).
- **Acceptance:** a completed round appears in History on another device after sync; counts in
  stats/handicap only when verified + eligible (D-1/A-06); no duplicates (recordId identity).

### J11 — Returning golfer / next round
- **Current:** `gs:lastRound` + history exist.
- **Desired:** a returning golfer sees their recent course and can start their next round in
  the fewest taps, with their defaults remembered.
- **Acceptance:** returning start **≤ 2 taps**; last course/tee/format pre-filled.

---

## 4. Architecture — the durable scoring outbox (the one new subsystem)

**Problem:** scores entered during weak signal/offline are lost server-side.

**Design (client-first, no new infra, reuses the DO WebSocket + the existing ack pattern):**

1. **Local durable outbox.** Every scoring mutation (`score`, stat, format, team score) is
   written FIRST to a per-round persisted outbox (`gs:outbox:<code>`) as an entry
   `{ opId, type, payload, ts, acked:false }`, and the optimistic local state updates. The
   snapshot (`gs:rounds`) remains the offline-truth for review.
2. **Send + per-op ack.** When the socket is open, queued entries are sent; the GolfRound DO
   replies with an ack carrying the `opId`. On ack, the entry is marked `acked` and dropped.
   This extends the **existing** op-id/ack/retry mechanism already used for share/withdraw.
3. **Reconnect replay.** On reconnect (the existing reconnect path), unacked entries are
   replayed in order before anything else, so a drop/reload/app-kill loses nothing.
4. **Idempotent apply at the DO.** Each op carries a stable `opId`; the DO applies an op at
   most once (dedupe), so replay is safe and convergent. Scores are last-write-per-hole by
   op order; a correction is just a newer op on the same hole.
5. **Acknowledged state in the UI.** Each hole shows a subtle sync state: pending (queued) →
   saved (acked). "All saved" vs "N pending" is visible but never blocks play.
6. **Recovery.** If the DO reports an op it never received (gap), the client re-sends from the
   outbox; the snapshot guarantees the golfer can always review and finish offline, and the
   outbox guarantees eventual server convergence.

**Boundary:** this is casual-round scoring durability. It does **not** implement the outing
**authoritative managed projection** (Phase B) — managed rounds remain provisional (D-1).

**Why no new infra:** the outbox is localStorage; acks ride the existing WebSocket; dedupe is
in-DO state. No new DO class, no queue service, no DB, no recurring cost.

---

## 5. Measurable acceptance criteria (consolidated, charter §11)

- **Durability:** with the network disabled, enter 18 holes of scores, kill and relaunch the
  app, re-enable network → **0 lost scores**; server state converges to the local outbox.
- **Correction:** a corrected hole converges to the correction on every device after sync.
- **Idempotency:** replaying the entire outbox twice yields identical server state (no dupes).
- **Taps:** start/resume ≤ 1 from Home; hole score ≤ 1 tap; correction ≤ 1 tap; friend join
  ≤ 3 taps; returning start ≤ 2 taps.
- **Honesty:** provisional/managed rows labeled; GSS index labeled estimate; no fabricated
  team individual score.
- **Integration:** a completed round appears in unified History/Stats on a second device and
  counts only when verified + eligible; no duplicates.
- **Quality gates:** a11y material violations = 0; walkthrough PASS; mobile (360 px) + desktop
  screenshots of every journey; full regression green.

---

## 6. Competitive benchmarks (everyday scoring apps)

Per charter GATE 7, competitor ratings require **actual documented or hands-on evidence** — not
assumption. The competitor column below is therefore marked UNVERIFIED and must be filled with
dated, sourced evidence (hands-on testing or published documentation) before any rating is
assigned. The GSS column states **engineering ACCEPTANCE TARGETS** for Package B (what B-slice
acceptance must prove), NOT measured competitor results.

| Capability | Competitor evidence (UNVERIFIED — needs dated hands-on/doc proof) | GSS acceptance TARGET |
|---|---|---|
| Offline scoring | TBD — test 18Birdies / TheGrint / GolfShot weak-signal behaviour | **0 lost scores** (durable outbox + replay), proven by the B1 matrix |
| Per-score save feedback | TBD | Four honest states (device / waiting / confirmed / conflict) |
| Taps to score a hole | TBD | 1 tap (engineering target) |
| Cross-device history | TBD | Unified Package A store, verified-only stats |
| Group + guest attribution | TBD | Supported + account migration (A-05) |
| Handicap | TBD (WHS/GHIN integrations claimed) | Unofficial GSS estimate now; WHS = Package D |

Charter requirement retained: every committed core capability must independently reach competitive
parity or better, judged against the evidence filled in above — not against these targets alone.
(Benchmarks maintained in `COMPETITIVE_BENCHMARKS.md`; this is the Package B delta.)

---

## 7. Implementation sequence (when/if authorized — NOT now)

1. **B-slice 1 — Durable outbox core** (§4 steps 1–4): outbox + per-op ack + reconnect replay
   + in-DO dedupe. Ships the durability guarantee. Heaviest; do first, with the acceptance
   matrix (§5 durability/idempotency).
2. **B-slice 2 — Score entry UX** (`ScorePad`, J6) + acked-state UI (J7/J8) on top of the outbox.
3. **B-slice 3 — Start/join flow** (J1–J4): Home clarity, course/tee (J2), casual friend
   join by code/QR reusing the managed pattern.
4. **B-slice 4 — Hole experience** (J5) polish: GPS/yardage/map/shot toggles.
5. **B-slice 5 — Completion & integration** (J9/J10/J11): summary, history landing, returning
   golfer defaults.

Each slice: design + QA the whole slice journey up front; back-end tests **and** real-screen
walkthroughs (golfer on mobile + desktop); no deploy/promotion without explicit owner
authorization.

---

## 8. Explicit boundaries / out of scope

- **No** outing Phase B authoritative managed projection writer.
- **No** WHS/GHIN-grade handicap computation or posting (Package D).
- **No** full course-mapping build-out beyond existing GPS/yardage.
- **No** new DO class, migration, Firebase, paid service, or recurring expense.
- **No** implementation until this design is reviewed and explicitly authorized.
