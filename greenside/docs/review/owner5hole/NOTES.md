# OWNER5-HOLE — Cup scoring banner without overlap (O5-01) and tee-to-green hole orientation (O5-05)

**Status: committed in worktree `SHA_PLACEHOLDER`; not merged/deployed.** Work commit `09c759c` on `801dc3d`, then dev `a9846b4` (COURSE-COMP, STORE2, TOUR7, PREMIUM) merged in. Conflicts: appended CSS blocks and suite lines, both kept. All results below are on the merged tip unless marked otherwise.

Both fixes are in shared code, so they apply to every format: everyday rounds, outings, leagues, tournaments, and Cup singles, four-ball, foursomes and scramble. The hole map (`HoleMapGL`) is used by every format. The Cup header (`CupMatchStatus`) is used by every Cup format.

## O5-05 — why the default orientation was inconsistent, and what changed

`HoleMapGL` already tried to point the camera from tee to green. Measured in the running app, it failed for these reasons:

| # | Root cause | Effect the owner saw | Fix |
|---|---|---|---|
| 1 | `map.fitBounds(bounds, {bearing})` fits the **axis-aligned lng/lat box** and then rotates it. On a hole that doesn't run N–S or E–W, the empty corners of that box swing out sideways. A 45° hole becomes a square diamond, and the width limit wins on a portrait phone. | Diagonal holes were drawn tiny. Before: a 400-yd NE/NW hole used **99 px of a 562 px map band (18%)**, and NNE/SSE holes about 27%. Only N–S/E–W holes filled the screen, so the result changed from hole to hole. | New `src/components/hole/playingCamera.ts` solves the camera from the **actual points** (tee, the line-of-play corners, the green outline) in the rotated screen frame. After: every bearing fills **about 80% of the band** (tee just above the dock, green just below the hole header). |
| 2 | Horizontal padding was the B/C/F panel width plus the totals card width (`lw+10`, `rw+10`), but those cards only sit at the **top** of the map. The Cup totals card is wider. | Cup holes were framed smaller and off-centre compared with everyday holes, so the camera differed by format. | Padding is measured from the overlays that are actually there: below the hole header, above the dock (or the attribution band), with small symmetric sides. The camera is the same in every format. |
| 3 | Top and bottom padding were fixed at 54 and 150 px, whatever the real header and dock heights were. | With a taller dock (group rows, putts + fairway, safe-area padding, larger text), the tee could sit under the dock, or the green under the header. | Measured per frame (`measurePlayingPad`). |
| 4 | The camera was framed only once, on map load or a hole change. When the map box later changed size, MapLibre kept the old centre and zoom. The size changes when the 100dvh layout settles, when the Cup header fills in after the match loads, when the phone rotates, or with larger text. | Before: after a resize to 375×667, the **green was off the top (y = −15) and the tee was under the dock**. | A ResizeObserver re-solves the playing view once the map has **settled** at a new size (220 ms debounce, and only if the size differs from the one the view was solved for), and only while the golfer hasn't moved the camera. |
| 5 | Tee-only holes jumped to the tee with no bearing, so they kept the previous hole's rotation. Holes without a real tee were rotated from a point on the green: a Course-Mapper export uses the green **front** as its "tee". | The odd rotated or north-up hole. | Explicit bearing for every hole. A "tee" within 45 m of the green centre is not treated as a tee: its front→centre direction is used as the approach bearing, and only the green is framed. If there is no usable direction, the map is north-up. |
| 6 | Server: some OSM `golf=hole` ways are drawn **green → tee**, and the parser took `line[0]` as the tee. | On those courses the hole was upside down, with the green at the bottom, and the distances started from the green. | `worker/index.ts parseHoleMap`: if a way's start lies on a green (< 30 m) and its end is not near one (> 80 m), the way is reversed. The same orientation is used to attach tee boxes. Forward ways are untouched, including a tee that sits next to another hole's green. Maps already saved/cached keep their stored orientation until they are refreshed. |

Not a cause (checked):
- **Satellite tiles loading late:** the camera does not depend on tiles.
- **GPS updates:** the GPS effect only moves the golfer dot and the aim line.
- **Score entry:** the per-hole effect is keyed on a geometry hash, not on scores.
- **Format-specific code paths:** there are none for the camera.

What the golfer can still do:
- **Manual control is preserved.** A camera move that carries an input event (drag, pinch, two-finger rotate, wheel) marks the view as the golfer's own. After that, score entry, GPS fixes and resizes leave it alone.
- **Recenter hole** (gear menu) animates back to the playing view.
- **A new hole** always opens in the playing view.

Unchanged: attribution, GPS yardage maths (B/C/F, target, origin caption), map creation, and the capture ("Map this hole") flow.

## O5-01 — Cup scoring banner

**Reproduced first** (`ux/owner5_hole_app_test.mjs` run against the pre-fix build; screenshots `*_before_*`). There were 144 overlap failures in total. The main ones:

- At 320 px, "thru 7 · 11 left" ran under the Cup pill. At 430 px (where the pill shows team names), the pill was wider than the space beside the status and ran over the headline.
- With larger text:
  - the Cup pill escaped the banner (off screen);
  - the hole header's "Par 4 · 400 yds" ran under the next-hole button;
  - the B/C/F panel and the totals card slid under the hole header (they had a fixed `top: 70px`);
  - the totals card ran under the B/C/F panel at 320 px in four-ball;
  - first names in the totals card were cut off with no ellipsis;
  - Nassau segment values overflowed the details panel.

**Changes:**

`src/components/hole/cupAdapter.tsx`:
- The headline detail and its disclosure chevron wrap together, so a chevron never sits alone on a line.
- The Cup pill shows team names only when both are short (8 characters or fewer, e.g. "USA", "Europe"). The swatches still identify the teams.

`src/styles.css` (one `/* OWNER5-HOLE */` block):
- The status line wraps the detail under the headline instead of running under the pill. The detail is never truncated, which keeps the OWNER-4 rule.
- If even the headline can't sit beside the pill, the pill drops to its own right-aligned line.
- The names row fills the status column but never sets its minimum width. The two sides wrap onto two lines when they don't both fit, and a single long side ends in an ellipsis.
- Tighter gaps, so "Nassau 2–0 thru 7 · 11 left" still fits on one line at 390 px.
- The hole-header meta can wrap.
- The totals card is capped so it can't run under the B/C/F panel, and long first names end in an ellipsis. Rows stay 44 px minimum.
- On a short map, the panel's club tip and origin caption step aside instead of colliding with the dock (`gm-tight`, with hysteresis so it doesn't flicker).
- The Cup tabs share the row instead of scrolling "Scorecard" out of view.
- Landscape: the dock keeps clear of the totals card's real width.

`src/components/HoleMapGL.tsx`: one ResizeObserver exposes `--gm-top-b` (bottom of the hole header), `--gm-panel-r` and `--gm-tot-w` to the CSS.

**Kept:** top-right totals card under the hole header (like everyday), full-height map, nothing below the map, a dock tap records par (re-verified against the CupEvent DO) and never opens the editor, and no bulky overlays.

## Premium-audit items assigned to OWNER5-HOLE (coordinator message)

| Audit # | Item | Status |
|---|---|---|
| P0 #5 | Unknown Cup code (`#/cup/ZZZZZZ`) spun on "Loading the Cup…" forever | **Fixed.** Before the first state arrives, a closed socket triggers `GET /api/cup/:code`. A 404 shows "We couldn't find that Cup", with the code and a 44 px **Back to Home**, and stops retrying. A network failure shows "Can't reach the Cup right now" with **Try again** after 3 attempts, and keeps retrying. Gate-tested. |
| P1 #26 | Cup hub header actions were bare 18–22 px icons | **Fixed:** 44×44 targets with a 4 px gap. The title ellipsizes and never collides with them. Gate-tested at 320 and 390. |
| P1 #7 | Round leaderboard leader card: sub-line 1.17:1, "You" tag 1.8:1 | **Fixed:** sub-line, units and the "You" tag (outlined) use the card's own text colour. Measured against both gradient stops in all three appearances: all ≥ 4.5:1. Gate-tested. |
| P1 #10 | Resuming a round lands on the Leaderboard, then Hole 1 | **For review** (not changed). This is the Round.tsx initial-tab and hole policy, which is a hotspot. It needs a product decision on whether the first view after resume is the next unscored hole or the board. |
| P1 #11 | Bottom tab "Scorecard" opens the hole view; "Hole \| Full Card" inside it | **For review.** This is naming of the OWNER-3 structure that the owner approved. Renaming it needs the owner. |
| P2 #38 and the Round tap-target rows (`scard-tap` 29×34, `sp-q`, `fwb`, `pbtn`) | Round surfaces | **For review.** These are outside this slice: the Round scorecard and ScorePad. |

## Tests

| Gate | Result |
|---|---|
| **New** `ux/owner5_hole_app_test.mjs` (running app, real Worker + DOs) | **1578 passed, 0 failed** |
| — before the fix (same gate, pre-fix build) | 1350 passed, **298 failed** (144 overlap, 64 totals-card placement, 62 "hole uses the screen height", 16 tee/green off the visible map after resize, 12 compact budget) |
| **New** `worker/owner5_holemap_orient_test.mjs` (registered in `run_all_tests.sh`) | 7/0. Mutation (reversal disabled): 4/3 |
| hole_parity | **2099 passed, 0 failed** (after the corrected tournament read; pre-merge 2099/0) |
| cup_hub | 101/0 |
| cupops_recovery | 125/0 |
| live_scorecard_app | 107/0 |
| scorecard_visual | 84/0 |
| p0_tour_shots | 39/0 |
| cup_commish | 155/0 |
| `bash run_all_tests.sh` | **5542 passed, 0 failed, 133 suites, RESULT: PASS** (pre-merge: 5172/0, 127) |
| `node ux/premium_audit.mjs --gate` | 1775 passed, 0 failed |

The gate checks the following.

**Orientation**, per format (everyday, outing, league, tournament, Cup singles, four-ball, foursomes, scramble). The tee and green are projected through the live MapLibre camera on:
- hole load;
- a hole sweep covering N, NE, E, SE, S, SW, W, NW, a dogleg, a tee-less green-front hole and six more bearings (all 18 holes in everyday and Cup singles, a sample elsewhere);
- after a score entry (dock number, then +);
- after GPS turned on plus four walking fixes;
- after a manual pan and rotate, then Recenter;
- after a hole change following manual moves;
- after resizes to 430×932 and 375×667.

For each, it asserts:
- tee y > green y;
- both inside the visible band between the hole header and the dock;
- the line of play within 3° of vertical;
- the tee→green span is at least 50% of the band height;
- dogleg corners are in view;
- the camera is unchanged by score entry and GPS;
- the golfer's manual camera survives score entry and GPS.

**Banner and overlays**, for all four Cup formats × three appearances:
- 320×568, 375×667, 390×844 and 430×932, at text 1×, 1.3× and 1.6× (1.6× from 375 px up);
- the details disclosure open;
- notch insets in portrait and landscape;
- landscape 844×390 at 1× and 1.3×;
- 1280×860.

The banner checks are:
- every pair of visible text runs (em box, clipped to clipping containers), icons, swatches and controls must not intersect;
- cards must not intersect each other;
- nothing may escape its card or the screen;
- clipped text must end in an ellipsis, and nothing may be scrolled out of view;
- the OWNER-3/4 shape: no page scroll, map to the screen bottom, totals card top-right under the hole header, the map keeps its height, the banner stays compact (≤ 150 px, or ≤ 32% of the screen with larger text), no side rail, no editor.

**Corrected assertions:** one, from the merge. `ux/hole_parity_test.mjs` (tournament dock check) read putts and fairway through an **anonymous** `GET /api/round/CODE`. TOUR7 now projects that read: statistics are staff/group-only. That made the check fail on the merged tip (2098/1). It now reads as Sam, who is the organizer and the golfer, which is the same correction TOUR7 made in its own suites. The assertion's values are unchanged.

## Evidence (this folder, ~1.6 MB)

- `banner_before_*` / `banner_after_*`: every Cup format at 390×844 (signature + daylight), 320×568, 844×390 landscape (with notch insets) and larger text. The before set has 320 at 1.6× text; the after set has 320 at 1.3× and 375 at 1.6×, see Limitations.
- `banner_after_fourball_1280_{signature,daylight}.jpg`.
- `orient_before_*` / `orient_after_*`: hole 8 (a 400-yd NW hole) at 390×844 in everyday and every Cup format. Before, the hole is a stub in the middle of the map. After, the tee is just above the dock and the green just under the header. Tiles are blocked in tests, so the background is plain and the line of play and aim pin show the framing.
- `cup_fourball_scored_{before,after}_390x844.jpg`: dock tap recorded par.
- `cup_not_found_390x844.jpg`, `cup_hub_header_390x844.jpg`, `round_leader_{signature,daylight}_390x844.jpg`.

## Limitations

- **Larger text is simulated.** The app sizes type in px, so iOS Dynamic Type does not scale it in Safari or the PWA. The gate applies both the literal root scale and a text-only zoom of every computed font size. At **320×568 with 1.6× text** there is no room for a map at all (banner, tabs, hole header and dock exceed the screen), so 1.6× is checked from 375 px up.
- **Device fonts differ.** "Nassau 2–0 thru 7 · 11 left" fits on one line at 390 px with about 2 px to spare in the test fonts. On the device's SF font it may wrap the detail under the headline. That would still be overlap-free, but one line taller.
- **Safe areas are emulated** with the CSS variables the app reads, because Chromium reports 0 for `env()`. They need physical acceptance on the owner's iPhone.
- **Rotation is synthetic.** Two-finger rotate can't be driven from a desktop pointer, so the gate rotates with an attached input event, the same way MapLibre's touch handler does. Pan is a real mouse drag.
- **Stored hole maps keep their orientation.** The OSM reversal applies when a hole map is parsed. Maps already stored keep their orientation until refreshed.
- **Partial holes are not tee-framed.** Holes with no green (tee-only) still open centred on the tee at zoom 15.5, now with an explicit bearing. Holes with no real tee are framed on the green only.

## For review

**(a) Redundancies seen**
- The Cup hub "share" button copies only the code, while the commissioner has a full Invite sheet. Two sharing paths with different results.
- Round: the bottom tab "Scorecard" plus the "Hole | Full Card" segment (audit #11).
- The Cup header shows the match status, and the totals card can repeat it as `totalsHead` in other formats (T6). Not repeated in the Cup today. Keep an eye on it.

**(b) Render time.** Navigation to the framed hole view on a warm local build, measured by the gate (`msMeaningful`):

| Format | After (ms) | Before (ms) |
|---|---|---|
| everyday | 1219 | 1323 |
| outing | 1198 | 1169 |
| league | 1190 | 1146 |
| tournament | 1132 | 1285 |
| Cup singles | 729 | 1488 |
| Cup four-ball | 840 | 951 |
| Cup foursomes | 1143 | 1074 |
| Cup scramble | 1143 | 1474 |

These numbers include scripted waits of 700 ms (round, before tapping the Scorecard tab) and 400 ms (Cup, before tapping "Resume your match"). Net, it is roughly 400–800 ms. That is above the ~300 ms bar. Most of it is the MapLibre style load and first frame, plus the Cup socket's first state. It is not caused by this change: the camera solve is a few microseconds.

**(c) Tournament round opened by code (from TOUR7, not changed here):** `#/r/CODE` for a tournament round shows the everyday "Join the outing" sheet. It should offer the tournament's own entry path: identify as an entrant, or watch as a spectator. That is Round.tsx join flow plus tournament gating, outside the hole and banner slice.

**(d)** Under load, the outing view briefly changes the map box size when GPS is switched on: a transient pill or layout change that returns to the same size. It is harmless now (refits only on a settled, different size), but the source of the layout flicker is worth a look.
