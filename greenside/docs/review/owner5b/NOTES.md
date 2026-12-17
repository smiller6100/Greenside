# OWNER5B: Round.tsx follow-up (PREMIUM #10, #11, #38, the round tap targets, and the TOUR7 join sheet)

Base: `claude/cool-gates-flb7v7` at ada6778 (OWNER5-HOLE merged). Tag: `OWNER5B`. All Round.tsx edits are small and
labelled. New logic is in new modules: `src/lib/resumeHole.ts` and `src/components/tournament/TourJoinSheet.tsx`.
The CSS is a single delimited block at the end of `src/styles.css` (`/* OWNER5B ... */ ... /* OWNER5B end */`).

## What changed

### PREMIUM #10: resume lands on the next hole to play (FIXED)
- A golfer reopening a round in which they have scored at least one hole now lands on the **Scorecard tab (Hole view)**, on their **next unscored hole**.
  - The next hole is found by walking their own play order. A shotgun or two-tee group starts at `groupStarts` and wraps past the last card hole.
  - With every hole scored, they keep the default landing (Leaderboard: results, Submit to league). Changed in P7 `aee419a`; originally the last hole of the play order, which hid "Submit to league".
- Two cases keep the Leaderboard landing:
  - A spectator (no identity on this device).
  - A golfer with no scores yet (a fresh round, so not a resume). The existing T3 rule still applies: a tournament shotgun first visit opens on the group's starting hole.
- `resumeHoleIdx(course, myScores, startIdx)` is in `src/lib/resumeHole.ts`. It is called once from the existing `didInit` effect.
- The editor never opens by itself, so OWNER-3/4 is unchanged.

### PREMIUM #11: "Scorecard" opens the Hole view (KEPT, listed for owner review)
- This is not a wiring defect. The bottom "Scorecard" tab is OWNER-3's single scoring destination: Hole view by default (the map plus dock, or the diagram cards), with "Full Card" one tap away.
  - The editor opens only from a Full Card cell.
  - The dock records par and never opens the editor.
- The gate re-asserts all of the above. The naming question is listed under "For review" below.

### TOUR7: a tournament round opened by code (#/r/CODE) (FIXED)
- With no identity on the device, the everyday "Join the outing" sheet (foursome picker, name, handicap) no longer appears for a tournament round.
- It is replaced by the tournament's own sheet (`TourJoinSheet`):
  - A "Tournament" badge.
  - The event name.
  - One line explaining that the committee sets the field.
  - **"I'm playing in this event"**: goes through the existing entrant flow, `playTournament(tourParent || code)`, which uses the account or this device's guest entry.
    - If the card is this round, the screen takes the stored identity and opens the golfer's own card on their next hole.
    - If the card is another round of the event, the entrant flow navigates there.
  - **"Watch"**: the spectator view, i.e. the existing `claim(null)`.
  - **Errors**: an unknown device, a waitlisted golfer, an event not at this stage, or offline shows the entrant flow's own reason, plus a 44 px **"Open the event page"** link (`#/t/<event>`). Registration, sign-in and check-in live on that page.
- Not changed: non-tournament outings keep "Join the outing", and everyday rounds keep "Join this round".

### PREMIUM #38 (FIXED)
- **"Tracking fairways & putts"** is now a real switch:
  - `role="switch"` with `aria-checked`.
  - A visible track and thumb.
  - Left-aligned with the cards it controls.
  - A constant label, "Track fairways & putts", with the state shown by the switch.
  - Turning it off hides the stat rows (asserted).
- **"scratch here"** was shown for any golfer receiving no stroke on the hole, including a 10-handicap.
  - A golfer with a handicap now reads **"no stroke here"**.
  - "scratch" is shown only for a 0 handicap.

### Round tap targets (FIXED where clearly right)
- Brought to 44x44 in the round:
  - Top-bar Share, Chat and Edit (were 40).
  - Bottom tabs (were 43 tall).
  - Hole-view quick-score `sp-q` (was 32x30).
  - Clear (was 36x42).
  - Fairway `fwb` (was 30x30).
  - Putts `pbtn` (was 28x28).
  - The tracking switch (was 31 tall).
- Checked at 390 and 320: no overlap, nothing leaves its card, and no sideways scroll. At 320 the six quick-score buttons still fit on one row.
- **Kept**: the Full Card grid's `scard-tap` (29x34) and `scard-nm` (70x34).
  - It is a dense 18-hole spreadsheet. 44 px cells would push a 9-hole half past the 390 width and make the card scroll sideways.
  - Each cell already opens the full-size 44 px ScoreEditor.
  - This needs a design decision, not a size bump, so it is listed for review.

### Found during inspection and fixed: scores made right after a mid-session claim stayed pending (useRound)
- When the golfer's identity changed on an open socket, `src/lib/useRound.ts` re-sent `identify` without the request id that the 2D/Fix-D ready contract requires. Two cases trigger this:
  - Everyday "Join this round", then picking a name.
  - The new tournament "I'm playing in this event" on the same code.
- The server's `identified` ack was therefore ignored and the socket never became ready for the new identity. Every score entered afterwards sat in "pending" until the next reconnect.
  - The gate saw this as `sp-pending` with nothing on the server, in both cases.
- The effect now calls the existing `identify(sock)` (request id plus bound identity, readiness reset first). Scores reach the round immediately and show `sp-confirmed`.
- Mutation check: with the old `useRound.ts`, the two new gate assertions fail (80/2). With the fix, the gate passes 82/0.

### Found during inspection and fixed: the course-capture map painted over the scoring cards
- On a course with a location but no hole map yet, the hole view shows the "Place the Green" capture map above the diagram scoring cards.
- The OWNER-4 full-height playing-map rules (`.frame:has(.hx .glmap) ...`) collapsed the map's column to 0 px, so the 300 px map was painted over the golfer's own card at 390 and 320. The quick-score and putts buttons were unclickable (Playwright reported "subtree intercepts pointer events").
- One OWNER5B rule (`.hole-body:has(> .cards)`) keeps the capture map at its own height, with the cards scrolling below it.
- The satellite playing view (no scoring cards in the hole body) is unchanged.
- Screenshots: `hole_controls_*`.

## Tests
- **New running-app gate** `ux/owner5b_round_app_test.mjs`: 82 passed, 0 failed.
  - Real miniflare backend: GolfRound, Organization, tournament.
  - Port `O5B_PORT`, default 8963. `SHOTS=0` skips screenshots.
  - Covers #10 (thru 6 lands on Hole 7; a gap at 7 lands on Hole 7; all 18 lands on Hole 18; a spectator or fresh round lands on the Leaderboard; no editor).
  - Covers #11 (Scorecard opens Hole; Full Card opens the grid; a cell opens the editor).
  - Covers TOUR7 at 390/320 x signature/daylight: the sheet, no outing picker, the two actions, 44 px, the not-entered reason and the event-page link, Watch leading to the spectator Leaderboard, and a signed-in entrant reaching their own card with identity and scoring credential stored, and with no sheet on reload.
  - Covers #38 (switch semantics, alignment, label, "scratch" only at 0).
  - Covers the tap-target sizes, overlap and overflow, and that a quick-score tap records the score with no editor.
  - Covers a mid-session claim followed by a score reaching the server, for both the everyday name pick and the tournament "I'm playing".
- **New worker-level suite** `worker/owner5b_resume_test.mjs`: 13/0, registered as "OWNER5B resume landing".
  - Covers `resumeHoleIdx` in normal order, gaps, all scored, a shotgun start at 10 (including the wrap), a back-nine card, and null cells.
  - Mutation check: making "all scored" return the start hole fails 2 assertions.
- **Corrected assertion** in `ux/hole_parity_test.mjs` (the defective-behaviour rule):
  - `open()` clicked "next hole" 7 times assuming every round opens on Hole 1.
  - The league round is pre-scored except hole 8, so it now correctly resumes on Hole 8, and the old loop walked to Hole 15. Six league assertions failed only because of that assumption.
  - Navigation now starts from the hole actually shown (`goHoleFrom`), in both directions. Every league assertion is unchanged.

- **Harness corrections in other gates** (the tests were wrong, not the app):
  - `ux/owner5_hole_app_test.mjs` (my OWNER5-HOLE gate): the "text cut without ellipsis" and overlap detectors now skip `.sr-only` text.
    - STATS-CI (merged after OWNER5-HOLE) added a visually hidden ". Show match details" hint inside the Cup banner button for screen readers.
    - It is clipped to 1 px by design, and the detector flagged it 144 times.
  - `ux/premium_checks.mjs` `isConsoleNoise`: a MapLibre "TypeError: Failed to fetch" thrown from the maplibre-gl bundle is now treated as harness noise.
    - The audit aborts every tile host itself.
    - `#/clubhouse` now redirects into Course Management's map (INTEL-NAV), so this appeared as a P0 console error on `clubhouse_in`.
    - It also fails on the untouched ada6778 build, so it is not caused by this change.

## For review (owner decision)
1. **#11 naming.** The bottom tab "Scorecard" opens the Hole scoring view, and "Full Card" inside it is the actual scorecard. Behaviour is kept because it is OWNER-3 and correct. Options:
   - Rename the bottom tab to "Play" or "Score".
   - Rename the segment to "Hole | Scorecard".
   - A rename touches every format's tab copy and the tests that click by name. It is one coordinated change, not done here.
2. **Full Card grid density.** `scard-tap` and `scard-nm` are 34 px tall. Choices:
   - Accept them as a dense data grid (each cell opens a 44 px editor).
   - Move to a 9-hole-at-a-time card with 44 px cells.
3. **Redundancy.** The tournament round now has three ways back to the event: the TOUR7 "Tournament leaderboard" button on the board, the event page link in the new sheet's error state, and Home. They stay as they are; the sheet link appears only when the entrant flow can't continue.
4. **Fresh round landing.** A golfer with no scores yet still opens on the Leaderboard, which was not asked to change.
   - Opening a brand-new round straight on Hole 1 would save one more tap.
   - It changes the creator's first view (handicap and teams review), so it is left for the owner.
5. **Slow pages.** Medians measured by the owner5b gate at 390/320, local miniflare, no CPU throttle:
   - Round open to tabs ready: 116 ms.
   - Tournament sheet visible: 143 ms.
   - "I'm playing in this event" to own card: 76 ms.
   - Nothing new is slow.
   - The SPA is still one main chunk of about 352 kB gz with no route code-split, as already listed in PREMIUM_AUDIT.

## Screenshots (this folder, deviceScaleFactor 1)
- `resume_hole7_{signature,daylight}_{390x844,320x568}.jpg`: reopening lands on Hole 7.
- `tour_sheet_{signature,daylight}_{390x844,320x568}.jpg`: the tournament entry sheet.
- `tour_sheet_not_entered_*`: the unknown-device reason plus "Open the event page".
- `tour_entrant_card_signature_390x844.jpg`: the signed-in entrant on their own card.
- `hole_controls_{signature,daylight}_{390x844,320x568}.jpg`: the 44 px controls, the switch, and "no stroke here" vs "scratch".
- `hole_controls_tracking_off_signature_390x844.jpg`: the switch off, with the stat rows hidden.

## Verification (final tree, run serially)
| Check | Result |
|---|---|
| Full suite (`bash run_all_tests.sh`) | 5947 passed, 1 failed. The only failure is the known `statsci_fairway_test` (no summary line), which is owned by STATS-CI. |
| owner5b_round_app | 82/0 |
| hole_parity | 2099/0 |
| live_scorecard_app | 107/0 |
| scorecard_visual | 84/0 |
| owner5_hole_app | 1578/0 |
| tour7_shots | 152/0 |
| tournament_t6 | 169/0 |
| `node ux/premium_audit.mjs --gate` | 1775/0 |
| OWNER5B resume landing (worker) | 13/0 |
