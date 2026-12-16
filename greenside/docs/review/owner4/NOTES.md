# OWNER-4 — Cup scores top-right, tap-to-record par, full-screen hole view, no clipped rims

> **Deployment status (reconciled 2026-12-16 against git + GitHub Actions; see `docs/GS2_DEPLOY_ROLLBACK.md`):** merged into `claude/cool-gates-flb7v7` and **deployed to production as `0c42f26`** (dev `8a51f87`, Actions run 49841288988, success). Deployment is not independent review or physical acceptance: unless a row below says otherwise, those states are still open.

Branch: worktree off `claude/cool-gates-flb7v7` (b1b0af3). Merged as dev `8a51f87` and deployed to production as `0c42f26` (Actions run 49841288988).
States: **Des** designed · **Imp** implemented · **FV** functionally verified (automated, running app) · **IV**
integration verified (real endpoints) · **IR** independently reviewed · **Dep** deployed · **PA** physically
accepted on the owner's iPhone. **Dep** is met for every row (`0c42f26`); IR/PA remain open (the owner is reviewing on his phone).

All changes are in the shared hole experience (`HoleMapGL` via `HoleExperience`), so everyday, outing, league,
tournament and Ryder Cup behave the same.

## Owner feedback → what changed

| # | Owner said | Before | After | Des | Imp | FV | IV |
|---|---|---|---|---|---|---|---|
| 1 | "Move our scores to the top right just like in the everyday rounds." | In the Cup, the scores sat in a large panel halfway down the right side, labelled "TAP TO SCORE". | Every format now uses the same small totals card at the top right, under the hole header. In the Cup and other team formats, each row is a button that picks whose score the dock enters. The selected row gets a light fill and a thin border drawn inside the row. The "TAP TO SCORE" panel is gone. | ✓ | ✓ | ✓ | ✓ |
| 2 | "When I tap the 4 … that needs to make my score a 4. I want [the editor] to appear in the scorecard only." | Tapping the grey par number opened the full score editor. | If the hole has no score, tapping the number records the par shown (for example 4) for whoever is selected. If the hole is already scored, the number is display only, and − / + change it. The dock never opens the editor. The editor opens only from Scorecard / Full Card cells. New hint text: "You get 1 stroke here · Tap the number to record par". Once scored: "Use − / + to change", or just the stroke note. The Cup will not overwrite an existing score through this path. | ✓ | ✓ | ✓ | ✓ |
| 3 | "Fit the entire screen … no weird dead space." | The map was fixed at 72% of the screen height, so there was an empty band at the bottom and extra gaps between the header, tabs and map. | Whenever the satellite hole view is showing, the page is exactly the screen height (`100dvh`). The header, tabs and map stack with 4px gaps. The map fills the remaining height and runs edge to edge. In the Cup, the map reaches the bottom of the screen, and the iPhone home-indicator area is padded inside the attribution strip and dock rather than left empty. In Round, the map runs down to the bottom nav, which already handles that area. "Connecting…" and "Saving…" are now small floating pills, so they no longer push the layout down. | ✓ | ✓ | ✓ | ✓ |
| 4 | "Little white rims … seem to be cut off." | (a) The selected-row ring sat outside the row and was clipped at the screen edge. (b) Team swatches had a double ring (card colour plus ink). (c) The Cup header card and tabs ran to the screen edge, so their rounded corners were cut off. (d) The default focus ring sits 2px outside each control, so the tab scroller and the map clipped it. | (a) The ring is now drawn inside the row. (b) Swatches keep a thin 1px inner border, only for contrast (white team on a light background, dark team on a dark background). (c) The Cup header and tabs are now 8px in from the screen edge, and the map has no rounded corners against the screen edge. (d) In the hole view, header and tabs, the focus ring is drawn just inside each control, so keyboard focus still shows. | ✓ | ✓ | ✓ | ✓ |
| 5 | Cup header showed "Nassau 2–0 thru…"; "Approx. · mapped tee" wrapped onto two lines. | Long headlines dropped the "· N left" part, and the detail could still be cut off. | The detail always reads in full ("thru 7 · 11 left"). Long headlines such as Nassau points use a smaller font. The distance caption now reads "≈ mapped tee" and stays on one line. | ✓ | ✓ | ✓ | ✓ |

Also fixed in the same pass:
- **Map overlays and the notch:** the map overlays were offset by the top safe-area inset, but the map never sits at the top of the screen, so that offset was wrong on a notched iPhone. It has been removed.
- **Desktop at 1280px:** in the two-column Round layout, the map column now fills the full height, and the attribution sits above the bottom nav instead of hidden behind it.

## Files
`src/components/HoleMapGL.tsx` (totals card, dock number, hint, caption), `src/components/hole/HoleExperience.tsx`,
`src/components/hole/types.ts`, `src/components/hole/cupAdapter.tsx` (header detail), `src/screens/Round.tsx` and
`src/screens/Cup.tsx` (`onOpenPad` removed; Cup records par only when the ball has no score), `src/styles.css`
(OWNER-4 block, removed rail CSS, swatch rings, top safe-area offset on map overlays), `ux/hole_parity_test.mjs`.

## Tests
`ux/hole_parity_test.mjs` runs on the real backend (miniflare Worker with the GolfRound, CupEvent and Organization DOs). It now also checks:
- In every format there is no `.glmap-right`, `.gm-total` or "Tap to score". The totals card sits top-right under the hole header. In the Cup it is in exactly the same place as everyday's (within 2px), at most 180px wide, with one row per ball (2 singles, 4 four-ball, 2 foursomes team balls). The viewer's ball is selected by default, and the selection highlight is inset-only.
- **Dock number, everyday:** the par 4 suggestion is greyed. One tap saves 4 to the GolfRound DO, and no editor opens. A second tap does nothing. + then changes the score.
- **Dock number, Cup (all three formats):** one tap saves 4 to the CupEvent DO for the viewer's ball, or team ball in foursomes. Tapping another row in the totals card selects it, the dock label names that player, and a tap saves par for that ball.
- **Dock number, tournament:** a tap records par. Putts and fairway entered from the dock buttons are saved.
- **Editor:** it opens from Full Card / Scorecard cells, and putts and fairway are saved through it, as before.
- **Full-screen fill:** checked at 375×667, 390×844, 430×932, 820×1180 and 1280×860, for everyday, outing, tournament and Cup singles, four-ball and foursomes. Each check confirms that:
  - the document height equals the viewport (no scrolling)
  - the map and attribution reach the screen bottom (Cup) or the bottom nav (Round)
  - the nav sits on the screen bottom
  - the dock is above the attribution
  - the header→tabs and tabs→map gaps are each 4px or less
  - the map is at least 280px tall
- **Rings:** every hard ring (a box-shadow with spread and no blur) and every outline must stay inside the viewport and inside every clipping parent. This includes keyboard focus rings on all buttons in the header, tabs, map overlays and dock.
- **Cup header:** "thru 7 · 11 left" is present and not truncated, including the Nassau headline.
- **Distance caption:** "≈ mapped tee" on one line.

Results:

| Test | Passed | Failed |
|---|---|---|
| hole_parity (was 476 before OWNER-4) | 820 | 0 |
| cup_hub | 101 | 0 |
| b4_hole_experience | 9 | 0 |
| rshared_hole_experience | 4 | 0 |
| live_scorecard_app | 107 | 0 |
| tournament | 185 | 0 |
| `bash run_all_tests.sh` (86 suites green) | 3064 | 0 |

## Screenshots (this folder, all < 1.5 MB total)
- `before_after_390x844_{signature,daylight}.jpg`: before and after for everyday, Cup singles and Cup four-ball (Nassau).
- `hole_390x844_{signature,daylight,battery}.jpg`, `hole_375x667_signature.jpg` and `hole_430x932_signature.jpg`: everyday, Cup singles, Cup four-ball and tournament side by side.
- `hole_820_signature.jpg` and `hole_1280_signature.jpg`: tablet and desktop.

The test only regenerates the OWNER-3 evidence images when `OWNER3_SHOTS=1` is set, so that folder stays as it was.

## Known limitations
- Chromium cannot emulate `env(safe-area-inset-bottom)`, so the padding for the home-indicator area is checked in the code, not measured on a device. It needs a check on the owner's iPhone (PA).
- Rows in the Cup totals card are 30px tall, to keep the card the same compact size as everyday's. That is below the 44px touch-target guideline; each row is full card width.
- On a browser without CSS `:has()` (iOS < 15.4), the page falls back to the old fixed-height map. Everything still works.
