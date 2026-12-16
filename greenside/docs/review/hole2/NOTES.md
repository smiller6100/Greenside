# WS-A2 — the shared personal hole experience, physical readiness

Base: `claude/cool-gates-flb7v7` @ 914a02f. Status: **merged into dev at `e2b6396`; not deployed.** (Workstream commit `88306ca`; integration fix `b4fcb21` on top. Reconciled by WS-LG against git ancestry; production remains `0c42f26`.)
Nothing here is independently reviewed (IR), deployed (Dep) or physically accepted on the owner's iPhone (PA).

Everything lives in the shared hole experience (`HoleExperience` + `HoleMapGL`), so everyday, outing, league,
tournament and Ryder Cup behave the same. The everyday flow is unchanged: same totals card, same dock, dock tap
records par, the dock never opens the editor (only Scorecard / Full Card cells do).

## What changed

| # | Ask | Before | After |
|---|---|---|---|
| 1 | Cup totals-card rows meet the 44px touch target without a bulky overlay | Group-scoring rows were 30px tall, one per line (four-ball card about 100 x 129px). | In group / match scoring the card is a compact 2-column grid of 44 x 44px (or larger) buttons: name (with team swatch) over the running total. In four-ball, your side is the top row and the other side is the bottom row. The card is about 123 x 96px at 375 wide, shorter than before. A 2px grid gap keeps hit zones from overlapping. Singles and foursomes are one row of two. Everyday's single "Total" card is unchanged. |
| 2 | It must always be clear whose score the dock enters, and the golfer can't change by accident during a save | The dock label said "Score" for you and a first name for others. A tap on another row switched straight away, even while a save was in flight. | The dock label names the selected ball ("You", "Bo", "Europe") with its team swatch, and the score group is announced as "Score for Bo Larsen". While a Cup score or stat write is pending (the existing `pend` / Saving state), the other rows are marked busy. The first tap on another row does not switch. The dock caption says "Saving your score · tap Bo again to switch", and a second tap switches. A lost acknowledgement can't lock the scorer in. The selection also survives the Hole > Scorecard > Hole round trip on the same hole. It is kept in memory only and is not a new storage key. It still resets to the viewer on a new hole, as in OWNER-4. |
| 3 | Safe areas / iPhone PWA hardening | Overlays and headers ignored left / right / top insets. The bottom nav used `env()` directly. In landscape (844x390) the map's 300px minimum pushed the Round dock over the bottom nav and the Cup attribution off screen. At 320 wide the attribution was cut off ("OpenStr…"). | All insets come from `--sa-t/r/b/l`, which default to `env(safe-area-inset-*)`. Overlays (panel, totals card, gear, hole header, dock, info and shots sheets, attribution text) clear the notch in landscape, while the map stays full-bleed. The Cup header and Round top bar clear a top inset (standalone status bar / Dynamic Island). The home-indicator area is padded inside the attribution band (Cup) or the bottom nav (Round). On short screens (height up to 560px) the map's minimum height is dropped. In phone landscape (height up to 500px) the playing view uses the full width: the distance panel sits upper-left, the hole header sits between it and the gear, and the dock is centred between the panel and the totals card. The keyboard legend is hidden on a phone on its side. At 320 wide the full attribution fits on one line. A fill guard (`useFillViewportGuard`) resets a stray window / frame scroll offset after an input loses focus, after a (visual) viewport resize and after rotation, but only while the satellite hole view is showing. The page stays `100dvh`, which follows the iOS toolbar. `svh` would leave a band and `lvh` would hide the dock under the toolbar. |
| 3b | Keyboard (found while testing) | The outing contest sheet (Long drive / Closest to the pin, opened from the gear menu) was a component defined inside `Round`'s render, so every keystroke remounted the input. The field lost focus, which on a phone also closes the keyboard, after each digit. | It is now rendered as a function call, so typing keeps focus. Chat's scroll-to-latest uses `block: "nearest"` so it doesn't scroll the page behind the sheet. |
| 4 | League-linked journey in the parity gate | The parity gate's comment said "the everyday view covers it". | A real league (League DO: season + this week's event on the same course / tee) and a league round (GolfRound DO, `roundType: "league"`) are created through the backend APIs. The test enters from the league's page: League > Leagues > Home "Resume your round" > Scorecard tab > hole 8. It checks the full shared-surface audit, the top-right totals card in everyday's place, position parity with everyday, and that a dock tap records par 4 in the league round's GolfRound DO with no editor. Then "Submit to league" on the leaderboard files the card into the week (League DO result: `roundCode` = the league round, hole 8 = 4, complete). |
| 5 | Focus goes back to the invoking control | Closing the gear menu, "About these yardages", shot tracking, the contest sheet or chat left focus on `<body>`. | `useFocusReturn` returns focus to the control that opened the surface. When that control was a menu item that has since unmounted, focus goes to the gear button (and to the chat button for chat). Escape closes the gear menu, the yardage info and shot tracking. The Cup match-details disclosure keeps focus on its toggle. |

## Files
- `src/components/hole/useHoleViewport.ts` (new): `useFocusReturn` and `useFillViewportGuard`.
- `src/components/HoleMapGL.tsx`: the grid totals card, pending lock with a second-tap confirm, selection memory, dock identity label, gear focus return and Escape.
- `src/components/hole/HoleExperience.tsx`: focus return for info and shots, Escape, the fill guard, and `scorePending` passed through.
- `src/components/hole/types.ts`: `scorePending` on the adapter.
- `src/screens/Cup.tsx`: adapter only. It passes `scorePending: saving` and orders players as you, your partner, then the other side. Socket and outbox code are untouched.
- `src/screens/Round.tsx`: contest sheet no longer remounts its input; focus return for chat and contest; `nearest` scroll.
- `src/styles.css`: one appended block, `/* ==== WS-A2 … */ … /* ==== end WS-A2 ==== */`.
- `ux/hole_parity_test.mjs`: WS-A2 section, league setup, `dropAcks`, `entry: "league"`, a wait for map framing (fixes flakiness on a loaded machine), and a `HP_PORT` override.
- `ScoreEditor.tsx` is not touched.

## Tests (running app, real backend)
New WS-A2 checks in `ux/hole_parity_test.mjs`:
- **Hit targets:** at 375x667, in Cup four-ball, singles and foursomes, and at every landscape and small size, each totals-card row is at least 44 x 44. Every point sampled on a 7 x 6 grid across the row resolves to that row (`elementFromPoint`). No two rows intersect, and every row is in view. All four four-ball balls are selectable, and the dock label and score-group name follow each one.
- **Pending:** acks are withheld through `routeWebSocket`, which keeps the write in flight; the write itself still reaches the DO. While pending, three rows are marked busy. One tap does not switch. The caption explains. Par lands on the viewer's ball. A second tap switches. The selection survives a Scorecard tab visit.
- **Fill and overlays:** checked at 320x568, 844x390, 667x375 and 932x430 for everyday, league, outing, tournament and Cup singles, four-ball and foursomes. Each check confirms no scroll, no dead band, the map's minimum height, and no clipped rings. Panel, totals, dock, header and gear don't overlap each other, all sit inside the map and above the attribution, and the attribution is not truncated.
- **Injected safe areas:** portrait top 47 / bottom 34 and landscape left 47 / right 47 / bottom 21, for everyday and Cup four-ball. The header clears the status bar, the home indicator is padded, the map stays full-bleed, and overlays clear the notch.
- **Mid-session resize:** toolbar shown (390x760), toolbar hidden, landscape, portrait, 320x568, then restored. Fill and overlays are checked at each step, and the Cup selection is kept.
- **Keyboard:** outing contest and chat. The keyboard is emulated by shrinking the viewport while the field has focus. Typing keeps focus (this caught the remount bug), the sheet stays above the keyboard, and there is no stray scroll after dismissal. Focus returns to the gear or chat button, and the page fills the screen again.
- **Focus:** gear menu (keyboard open, Escape), "About these yardages", shot tracking and the Cup disclosure.
- **League journey:** as described in item 4 above.

| Test | Passed | Failed |
|---|---|---|
| hole_parity (OWNER-4 baseline 820) | 2099 | 0 |
| cup_hub | 101 | 0 |
| b4_hole_experience | 9 | 0 |
| rshared_hole_experience | 4 | 0 |
| p4_leagues | 177 | 0 |
| `bash run_all_tests.sh` (baseline 3064/0) | 3064 (86 suites) | 0 |

## Screenshots (this folder)
- `hole_{375x667,390x844,430x932,844x390,320x568}_signature.jpg` and `hole_390x844_{daylight,battery}.jpg`: everyday, league round, Cup four-ball, Cup singles and tournament.
- `fourball_select_375x667.jpg`: You selected; Bo selected (the dock names Bo); saving, where a second tap is needed to switch.
- `safe_area_portrait_390x844.jpg` and `safe_area_landscape_844x390.jpg`: with injected iPhone insets.

## What can't be emulated (needs the owner's iPhone, PA)
- **Real `env(safe-area-inset-*)` values.** Chromium reports 0. The layout is proven with injected values through `--sa-*`, but whether iOS reports a top inset in the installed PWA (no `apple-mobile-web-app-status-bar-style` meta, so the default is non-translucent) needs a device check.
- **iOS Safari toolbar collapse and expand.** This is emulated as viewport height changes. The real dvh transitions and MapLibre's resize during the animation are not.
- **The iOS on-screen keyboard.** It is emulated by shrinking the viewport. iOS does not resize the layout viewport. It pans the visual viewport and can leave `scrollY` offset, which is what the fill guard resets. Whether iOS still pans a fixed bottom sheet (contest, chat) behind the keyboard needs a check.
- **Rotation on the device,** including the notch side and the home-indicator inset in landscape; tested here as a resize.
- **Touch accuracy** on the 44 x 44 grid cells with a thumb on the course, and readability of the 11px names in sunlight in Daylight mode.
- **iOS < 15.4** (no `:has()`): fill mode and the landscape layout fall back to the old fixed-height map, as in OWNER-4.

## Known limitations
- There is no in-app "play this week" button on a league event. League play is still an everyday round submitted from its leaderboard, so the journey's entry is the league page, then Home "Resume your round". Adding a direct link from the league week is a product decision, not part of this hardening.
- The GPS hole suggestion pill, when it appears, can sit over part of the totals card. It is transient and dismissable, and unchanged.
- While a write is pending, the busy state applies to the Cup only. Everyday rounds have a single ball in the dock, with no target to switch.
