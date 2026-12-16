# OWNER-3 — Ryder Cup = everyday round, one score editor site-wide, prominent hole info, compact Cup header

> **Deployment status (reconciled 2026-12-16 against git + GitHub Actions; see `docs/GS2_DEPLOY_ROLLBACK.md`):** merged into `claude/cool-gates-flb7v7` and **deployed to production as `6031c64`** (dev `8edf83d`, Actions run 49828648937, success). It remains in production through every later promotion (current production `0c42f26`). Deployment is not independent review or physical acceptance: unless a row below says otherwise, those states are still open.

Branch: worktree off `claude/cool-gates-flb7v7` (b9c336f). Since merged and deployed as `6031c64` (see above).
Status uses the register's seven states: **Des** designed · **Imp** implemented · **FV** functionally verified
(automated, running app) · **IV** integration verified (real endpoints) · **IR** independently reviewed ·
**Dep** deployed · **PA** physically accepted on the owner's iPhone. When written nothing here was IR/Dep/PA; **Dep** is now met for every row (`6031c64`). IR/PA remain open.

## Owner feedback → what changed

| # | Owner said | Before | After | Des | Imp | FV | IV | IR | Dep | PA |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | "The Ryder cup still isn't the same as our everyday round. It's a bunch of junk beneath it." | Under the Cup map: a STATS FOR panel, a second putts control, "fairway n/a", a Nassau row and a stats-off hint. Outings also had a Long-drive card. | Nothing renders below the map in any format. Cup putts and fairway are in the same score dock as everyday. Nassau moved into the header's tap-to-expand section. Outing Long drive / Closest to the pin is now a gear-menu item that opens a small sheet. | ✓ | ✓ | ✓ | ✓ | — | — | — |
| 2 | "We don't need a disclaimer either." | A yardage disclaimer paragraph under every hole | Removed. The distance panel shows a short "Approx. · mapped tee" tag only when the mapped tee and the card disagree. The full explanation is in gear menu → "About these yardages". | ✓ | ✓ | ✓ | ✓ | — | — | — |
| 3 | "I can only edit a card in Ryder cup on the hole view not the score card itself." | The Cup Scorecard tab was read-only | Tapping a cell on the Cup Scorecard tab opens the shared editor for anyone allowed to score (the match's players and the commissioner). Spectators and players in a finalized Cup see a read-only card with a note saying so. The commissioner can still correct a finalized Cup from the same editor, but must give a reason. The server checks this, and the change goes in the audit trail. | ✓ | ✓ | ✓ | ✓ | — | — | — |
| 4 | "Site wide when I enter a score on the score card tab I want to be able to add putts and hit fairway." | The scorecard opened a strokes-only pad | One shared `ScoreEditor` sheet now handles strokes, putts and fairway (Left / Hit / Right). It opens from every editable scorecard cell: everyday Full Card, outing/tournament own row, Cup Scorecard tab, historical entry. It also opens from the hole view's score number. | ✓ | ✓ | ✓ | ✓ | — | — | — |
| 5 | "Make the hole info more prominent." | Small "Hole 8 · Par 4" line | Shared hole header used by every format: 32px hole number, "Par 4 · 343 yds" on the first line, "SI 9" plus the viewer's stroke dots (•• +N) on the second, 44px prev/next buttons. | ✓ | ✓ | ✓ | ✓ | — | — | — |
| 6 | "The top is a little too bulky and unorganized." | Cup page: back row + title + status card + team rows + session line + Nassau row (~180px above the map) | Cup header is now two rows (≤80px, asserted). Row 1: back · viewer-relative status ("5 UP", "Nassau 2–0") · "thru 7 · 11 left" · a "Cup" score with team colours. Row 2: both sides' team colours and golfers, with your side in bold. Tapping the status opens teams, format · session · course · tee, and the Nassau Front/Back/Total. The map starts at about the same height as in an everyday round (within 12px, asserted). | ✓ | ✓ | ✓ | ✓ | — | — | — |

Systemic siblings fixed in the same pass:
- **Outing/tournament other group:** viewing another group's hole now shows a "Group N — view only" banner with a "Back to Group M" button, and the score dock is removed. The group switcher marks "· You".
- **Fairway icon bug:** the global `.hit` padding was squeezing the ✓ in the dock's "fairway hit" button down to a dot. Fixed.
- **Dock clipping:** score, fairway and putts no longer clip at 375 or 390px. Every small dock button has a ≥44px tap area through an invisible extension.

## Editor API (`src/components/ScoreEditor.tsx`)
`<ScoreEditor hole={{num, par|null, yards?, si?}} entity={{name, kind?, color?, sub?, isMe?}} pops value status cellId rev ackRev onAdjust onSet onClear onUndo scoreTone maxScore stats={{putts, fairway, onPutts, onFairway, status?}|null} statsNote readOnly readOnlyNote saveNote={{tone,text}} onClose onNext nextLabel hideSyncDot extra />`
- **Strokes:** −/+ buttons, quick numbers, and "Other" for typing any number. With no score yet, par shows as a suggestion. Tapping a number records it.
- **Putts:** −/+ plus quick 0–3. A blank is unknown. **0 putts is valid.**
- **Fairway:** Left / Hit / Right. Tapping the selected one again clears it back to unknown. Hidden on par 3s.
- **Team ball (foursomes/scramble):** no individual stats, with a note saying why.
- **Correcting strokes keeps that hole's putts and fairway.**
- **Footer:** "Save & next · Hole N" during hole-by-hole entry, otherwise "Done".
- **Save status:** the editor shows the real state (saving / offline-queued / rejected) through `saveNote` and never says "saved" by itself. Historical entry says "Kept on this page until you tap Save to my history."
- **Same component everywhere:** Round (everyday, outing, tournament), Cup MatchView (hole view, Scorecard tab, no-map fallback), ImportRound (historical).
- `Scorecard` gains `onCellExpand`: on touch, an inline-input cell opens the editor. Desktop typing into cells is unchanged.

## Stat schema decision (backward compatible, no migration)
- Keep `fir: boolean` as it is. Add one optional key, `fwMiss: "L" | "R"`, which is only ever present when `fir === false`.
- Old cells (`{fir:false}`) read as "missed, side unknown". Nothing is rewritten.
- The wire value of the existing `fir` stat op is extended to `true | false | "L" | "R" | null`. `src/lib/fairway.ts` `applyFirWire` is the single rule used by GolfRound, CupEvent and the optimistic client. One op per choice, so hit/miss and side can never disagree. `null` clears both.
- Invalid values: GolfRound treats them as legacy boolean; CupEvent nacks with `bad-value`.
- FW% and all stats readers count `fir === true` / `fir === false`, so their results are unchanged.
- Historical import now carries per-hole stats (`ip{n}` rows) into the saved round. Before, it saved `{}`.
- `worker/CupEvent.ts` (integrity workstream file) has a **small additive change**: the fir stat case accepts the side value. Nothing else in that file was touched.

## Tests (all on the real backend: miniflare Worker + GolfRound/CupEvent/Organization DOs)
- `ux/hole_parity_test.mjs` was rewritten for OWNER-3 and now runs on the real backend. Result: **476 passed, 0 failed**. It sets up real accounts, everyday and outing rounds, and a real tournament (org → config → publish → 4 registrations → draw → start). It also creates Singles, four-ball (Nassau) and foursomes Cups through the admin socket, plus a no-map Cup and a finalized Cup. It checks:
  - nothing below the map, no legacy selectors, prominent header ≥26px, 44px nav
  - "About these yardages"
  - editor strokes/putts/fairway persisted via API, card edits, par 3, Save & next, correction keeps putts, 0 putts persisted as 0
  - outing contest sheet posts to the server
  - outing/tournament other group view-only
  - Cup header ≤80px, "Cup" label, status shown once, map not pushed down, Nassau segments in the header
  - Cup Scorecard-tab editing, spectator read-only, finalized Cup (player locked; commissioner without a reason → nothing sent; with a reason → applied + audited)
  - Cup no-map fallback editor, team ball shows no stats
  - historical hole-by-hole editor (no sync dot, honest local note, Save & next, lands on the card)
  - position parity across formats
  - 375/390/820/1280 × Signature/Daylight/Battery: no horizontal scroll, header clear of the gear, dock not clipped, no page errors
- `worker/owner3_fairway_test.mts` (new, added to `run_all_tests.sh`): 23/0.
- `bash run_all_tests.sh`: **2628 passed, 0 failed, 79 suites green**.
- Running-app gates: cup_hub 101/0 · tournament 139/0 · live_scorecard_app 107/0 · hist_entry_app 77/0 · b5_import 11/0 · b8_import_course 28/0 · scorecard_visual 84/0 · b4_hole_experience 9/0 · rshared_hole_experience 4/0 · b6_players 30/0 · p4_leagues 170/0.
- Selector updates, only where the UI intentionally changed:
  - `cup_hub_test` back button is now `.hx-ms-back`
  - `b4_hole_experience_test` hole label is now `.gm-navmid .gm-hn`

## Screenshots (this folder, 1.6 MB, deviceScaleFactor 1, side by side everyday | Cup | tournament)
- `hole_390_{signature,daylight,battery}.jpg`, `hole_820_signature.jpg`, `hole_1280_battery.jpg`: hole view.
- `scorecard_390_{signature,daylight}.jpg`: Scorecard tab.
- `editor_par4_390_*.jpg`, `editor_par3_390_*.jpg`: the shared editor (fairway hidden on par 3).
- `cup_header_nassau_390.jpg`: compact header, Nassau opened inside it, team-ball editor.
- `readonly_competition_390.jpg`: Cup spectator card and hole, tournament other group view-only.
- `cup_finalized_correction_390.jpg`: commissioner correction with a reason.
- `historical_entry_390.jpg`: past-round card and the hole-by-hole editor.

## Known limitations / deferred
- The a11y runner (`a2f_a11y.mjs`) could not run here: axe-core is missing at `/tmp/qrtools`. Touch-target and contrast checks are covered in the parity test, but there is no axe pass.
- Dock buttons are 28–32px visually, with a ≥44px invisible tap area. This is a deliberate trade-off so score, fairway and putts fit on one row at 375px.
- Full Card editing on outings stays own-row (or coordinator) only, as before. Group-mates are scored from the hole view's tap-to-score rail (the server allows same group).
- Stats screens don't show miss left/right yet. The data is captured and FW% is unchanged.
- The old `docs/review/hole/parity_*.png` were left untouched to avoid binary churn. Current evidence is in this folder.

## Owner acceptance checklist (iPhone)
1. In an everyday round, a Cup match and a tournament, the hole screen looks the same: big hole number, Par · yds, SI and your stroke dots. Nothing is under the map.
2. Cup top: two compact rows. Tap the status to see teams, session/course and Nassau. The map starts about where it does in an everyday round.
3. Cup → Scorecard tab: tap your own cell. The editor opens; set strokes, putts and fairway. Spectators can't edit.
4. Everyday Full Card / tournament own row: tap a cell. It opens the same editor. Par 3 has no fairway. "Save & next" walks the holes.
5. Add a past round → "Enter hole by hole". Same editor; values land on the card.
6. Gear → "About these yardages". No disclaimer under the hole.
7. Outing: gear → "Long drive" / "Closest to the pin". Post works.
