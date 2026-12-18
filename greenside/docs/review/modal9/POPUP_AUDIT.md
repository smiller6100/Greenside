# MODAL9 — App-wide popup / overlay audit (Package 9 A5, A6)

Scope: every popup, modal, dialog, bottom sheet, popover and full-screen layer in `src/` (found by grepping
`role="dialog|alertdialog"`, `aria-modal`, the backdrop classes `modal / chatwrap / editwrap / roundswrap /
drawer-wrap / tn-modal / rm-modal-bg / sa-print-overlay`, every `position: fixed` + `inset: 0` rule in
`styles.css`, inline `position: "fixed"` styles and `window.confirm/alert/prompt`).

Contract (enforced by `src/components/ui/Sheet.tsx` + `Dialog.tsx`, and by the `src/lib/overlay9.ts` hook for
bespoke markup): visible X at top-right of a header that never scrolls away, 44 x 44 CSS px, accessible name
"Close"; Escape closes the topmost overlay only; browser/PWA Back closes it without leaving the screen; focus
moves in, Tab is contained (modal), focus returns to the opener; safe areas, portrait + landscape, on-screen
keyboard (visualViewport); closing only closes. Unsaved input asks "Discard ...?" (Keep editing / Discard).

Mode: **Sheet** = migrated to the shared component. **Hook** = keeps its own (already compliant) markup and
uses the shared `useOverlay` contract. **Native** = browser dialog. **N/A** = not an overlay.

"X" in the Before column is the close control's measured/declared size and accessible name.

| # | Popup | Where | Before | After | Mode |
|---|---|---|---|---|---|
| 1 | **Invite your group** (QR, code, Share join link, Start scoring) — owner's P0 | `screens/Round.tsx` | **No X, no Escape, no Back, backdrop inert.** Only exit was "Start scoring"; in landscape 844x390 even that was below the fold (`before_invite_844x390.jpg`) — a true trap (owner force-closed the app) | X / Escape / Back close to the round (review; nothing scored or started). Explicit **Back to Home** (round kept, resumable from Home) and **Cancel round** (asks first; dismissing the question does nothing). Landscape: QR shrinks, Start scoring reachable by scrolling, X fixed | Sheet |
| 2 | Leave / round menu (Leave — keep it, End round, Stay, share, outing admin) | `screens/Round.tsx` | No X; no Escape/Back; Stay only as a text button | X / Escape / Back = Stay; focus returns to Leave. End round only from its own button | Sheet |
| 3 | Join this round / Join the outing (claim a name) — required step | `screens/Round.tsx` | No X; only "Join"/"Just watching" (both selections) — a visitor could not decline | X / Escape / Back exit to Home with nothing claimed (not even "watching"); a typed name asks before it is discarded; backdrop tap does not dismiss a required step | Sheet |
| 4 | Tournament entry ("I'm playing" / Watch) | `components/tournament/TourJoinSheet.tsx` | No X | X / Escape / Back go to the event page (or Home); entering and watching stay explicit choices | Sheet |
| 5 | Sponsors (outing admin) | `screens/Round.tsx` | Backdrop + Done; no X | Shared X / Escape / Back | Sheet |
| 6 | Submit to a league | `screens/Round.tsx` | Backdrop + Cancel; no X | Shared; closing files nothing | Sheet |
| 7 | Settle up | `screens/Round.tsx` | Bare "✕" glyph, no accessible name, ~24 px | Shared 44 px X "Close" | Sheet |
| 8 | Group chat (round) | `screens/Round.tsx` | Bare "✕", no name | Shared; an unsent message is kept as a draft (state survives close) | Sheet |
| 9 | Edit round (formats, games, handicaps, stakes, teams) | `screens/Round.tsx` | Bare "✕"; backdrop tap silently discarded edits | Shared; any change → "Discard your changes to this round?" (Keep editing / Discard) on X, Escape, Back or backdrop; nothing saved on close | Sheet |
| 10 | Contest card (CTP / long drive, outings) | `screens/Round.tsx` | 44 px X labelled lowercase "close"; no Escape / Back | X named "Close"; Escape / Back close; nothing posted on close (non-modal: hole stays usable) | Hook |
| 11 | Score editor (OWNER-3/4/5) | `components/ScoreEditor.tsx` (Round, Cup, ImportRound) | 44 px X, Escape, own trap — but **Back left the round** | Back now closes the editor; strokes are sent when tapped and queued ops stay in the outbox (close discards nothing). Still opens only from Scorecard cells; the dock never opens it | Hook |
| 12 | Start a new round? | `screens/Home.tsx` | No X | X / Escape / Back = Cancel (old round kept, nothing created) | Dialog |
| 13 | My rounds / round snapshot | `screens/Home.tsx` | Bare "✕"; **no opener exists in the current UI** (dead overlay) | Shared, with in-sheet Back arrow — see "For review" | Sheet |
| 14 | Admin (password, usage, saved courses) | `screens/Home.tsx` | No X | Shared | Sheet |
| 15 | Golfer menu drawer | `screens/Home.tsx` + `components/NavDrawer.tsx` | 44 px X with **no accessible name**; Back left Home | X named "Close menu"; Back closes the drawer | Hook (NavDrawer) |
| 16 | Course-management drawer (phones) | `screens/CourseMgmt.tsx` | **No close control** (backdrop / Escape only) | Shared 44 px X "Close menu" + Back | Hook (NavDrawer) |
| 17 | Friend card | `screens/Friends.tsx` | No X | Shared | Sheet |
| 18 | League sheets (Invite golfers, New/Edit season, Add/Edit event, File a round, Substitutes, Edit member, Pairings, ...) | `screens/Leagues.tsx` (`Sheet` wrapper) | 40 px X; window-level Escape (closed even when a nested picker was on top); no Back | Shared component (one wrapper, every league sheet) | Sheet |
| 19 | Tournament sheets (reasoned actions, manage, bracket, extras, ...) | `components/tournament/TourPrimitives.tsx` `TnSheet` | 34 px X; window Escape; no Back | Shared component; first field focused for forms | Sheet |
| 20 | Select course / Confirm course & tees | `components/CoursePicker.tsx` | 40 px X labelled "close"; no Back | Shared; X / backdrop close without choosing; Escape / Back step from the course detail to the list first | Sheet |
| 21 | Add golfers (golfer selection) | `components/AddGolfers.tsx` | 40 px X "close"; picked-but-not-added golfers silently lost | Shared; picks pending → "Discard N golfers you picked?" | Sheet |
| 22 | Cup — Invite & share | `screens/Cup.tsx` | 40 px X "close"; no Back | 44 px X "Close"; Back / Escape via hook; hands over to Add golfers | Hook |
| 23 | Cup — Share this Cup | `components/cup/CupShare.tsx` | 40 px X "close" | Hook; 44 px X "Close" | Hook |
| 24 | Cup — Seats & devices | `components/cup/SeatManager.tsx` | 40 px X "close" | Hook; 44 px X "Close" | Hook |
| 25 | Cup — Match complete | `components/cup/CupFinal.tsx` | 44 px X; no Back | Hook; shown once per match (seen key), never auto-reopens | Hook |
| 26 | Cup chat | `screens/Cup.tsx` | Bare "✕" | Shared | Sheet |
| 27 | My Bag — add / edit club (+ remove confirmation) | `components/MyBag.tsx` | 44 px X; no Back | Hook; Escape / Back step out of the remove confirmation first | Hook |
| 28 | Registration — Add / Edit golfer | `screens/RegistrationManager.tsx` | ~26 px X; backdrop silently discarded typed details | Shared; edits ask before discard; first field focused | Sheet |
| 29 | Registration — Import preview | `screens/RegistrationManager.tsx` | ~26 px X | Shared; closing imports nothing | Sheet |
| 30 | Scoring passes print view (full-screen) | `screens/ScoringAssignment.tsx` | Small text "Close"; no Escape / Back | 44 px X "Close"; Escape / Back | Hook |
| 31 | Hole — About these yardages | `components/hole/HoleExperience.tsx` | 44 px X "close"; Escape only when focused inside | Hook (non-modal): Escape / Back | Hook |
| 32 | Hole — Shot tracking panel | `components/hole/HoleExperience.tsx` | ~20 px X "close" | 44 px X "Close"; Escape / Back; marks nothing on close | Hook |
| 33 | Hole map tools menu (gear) | `components/HoleMapGL.tsx` | Tap-outside / gear toggle; Escape only when focused | Hook: Escape / Back close the menu (never the round) | Hook |
| 34 | CM live map full screen | `screens/CourseMgmt.tsx` | Same 16 px "Full screen" icon to exit, no label | 44 px X "Close" while full screen; Escape / Back exit | Hook |
| 35 | CM pace board TV-mode preview | `components/PaceTvBoard.tsx` | "Exit TV mode" small text button | 44 px X "Close" (title "Exit TV mode"); Escape / Back | Hook |
| 36 | Cup celebration toast | `components/cup/Celebration.tsx` | X ~28 px ("Dismiss") | 44 px target; non-modal status | CSS |
| 37 | PWA update prompt | `components/UpdatePrompt.tsx` | 44 px X ("Update later") — already compliant | Unchanged; non-modal; never reloads by itself (PERF8) | N/A |
| 38 | Loading / chunk-error frames | `components/RouteFallback.tsx` | Screen-level, not an overlay; Back works | Unchanged | N/A |
| 39 | Cup connection / saving pills | `screens/Cup.tsx` | Non-blocking status | Unchanged | N/A |
| 40 | Native confirms / prompts | various | Browser `prompt()` / `confirm()`: always offer Cancel / Escape (no trap) but not in the GS2 design system, tiny on iPhone | **Leagues + season setup + event editor: all 7 `prompt()` reason prompts and 6 `confirm()` boxes moved to the in-app `askText` / `askConfirm` (`components/ui/ask9.tsx`, built on `<Dialog>`): 44 px X, Escape / Back = cancel, a required reason keeps the confirm button disabled.** Still native (listed in the static gate's allowlist, follow-up): Round outing admin (delete group, remove player), Registration purge, Scoring assignment (4). `alert()` messages in Leagues remain (informational, OK only). `prompt()` is now banned app-wide by the static gate. | Dialog / Native |
| 41 | Scorecard scanning (ImportRound) | `screens/ImportRound.tsx` | Uses Score editor (#11) and Select course (#20) | Covered by those rows | — |
| 42 | League season setup / event editor sheet (LGSCHED9) | `components/league/LgSheet.tsx` | Own sheet: 44 px X, Escape, backdrop; no Back, no focus trap, no keyboard / landscape handling | Rebuilt on `<Sheet>` (keeps `lgs-*` hooks, fixed `.lgs-foot` via the new `foot` prop): + Back, focus trap, safe areas, landscape, keyboard | Sheet |
| 43 | Cup concede hole / match (CUP9) | `components/cup/CupConcede.tsx` | Own sheet: 44 px X, Escape, backdrop; no Back | `<Sheet>` (keeps `.cup9-sheet` / `.cup9-x`); closing concedes nothing | Sheet |
| 44 | Cup course card correction (PAR9) | `components/cup/CourseCardCheck.tsx` | Own sheet: 44 px X, Escape only when focus inside; no Back; started correction lost silently on close | `<Sheet>` (keeps `.ccc-sheet` / `.ccc-x`), actions in the fixed footer; a started correction asks "Discard this correction? Nothing has been applied." | Sheet |
| 45 | Course review queue (PAR9) | `components/CourseReviewQueue.tsx` | Inline panel — no overlay | Unchanged | N/A |
| 46 | League round — Submit to the league (LGDASH9 copy) | `screens/Round.tsx` | Hand-written sheet: X but **no Escape, no Back** | Shared `<Sheet>` (testId `league-submit-sheet`); closing files nothing | Sheet |
| 47 | League week — Playing partners (LGDASH9) | `components/league/dash/WeekCard.tsx` | Own sheet: X, window Escape (closed every sheet at once), no Back / focus trap | `<Sheet>` (keeps `.lgx-sheet` / `.lg9-x`); closing keeps the previous group, starts nothing | Sheet |
| 48 | League week — Submit a round you played (LGDASH9) | `components/league/dash/WeekCard.tsx` | Same as #47 | `<Sheet>` | Sheet |
| 49 | League week — Release round confirm (LGDASH9) | `components/league/dash/WeekCard.tsx` | Native `confirm()` | `askConfirm` ("Release round"); close = keep | Dialog |
| 50 | Stats — How your stats are counted (STATS9) | `screens/Stats.tsx` | Own sheet: 44 px X, document Escape; no Back, no focus trap | `<Sheet>` (keeps `.s9-sheet` / `.s9-close`) | Sheet |
| 51 | Format picker + game settings (GAMES9 `GameSheet`) | `components/games/GameSheet.tsx` | Own portalled sheet: 44 px X, Escape when focus inside, Tab trap; no Back | `<Sheet>` inside the portal (keeps `gp-*`, in-sheet Back, fixed footer); a picker closed without a choice changes nothing | Sheet |
| 52 | Branded loading state (LOAD9 `GsLoading`) | `components/GsLoading.tsx` | In-content loader, not an overlay; timeout / offline offer Retry + Home | Unchanged — not a trap (route Back works; Home offered) | N/A |
| 53 | League icon buttons (remove substitute / guest) | `styles.css` `.lgx-iconbtn` | 40 x 40 | 44 x 44 | CSS |

## Permanent regression checks
- `worker/modal9_static_test.mjs` (registered in `run_all_tests.sh`): fails when any file renders dialog/overlay
  markup without the shared component or hook, hand-writes a backdrop outside the listed hook components, has a
  `role="dialog"` without a "Close" control, labels a close control lowercase "close", uses a bare ✕/× glyph,
  or when the shared component / hook / CSS lose a contract part (44 px X, Escape, Back, focus, safe areas,
  keyboard, token-only CSS), and on any native `prompt()` or a native `confirm()` outside the listed
  follow-up files. Verified to fail on an injected `<div className="modal"><div role="dialog">`.
- `ux/modal9_app_test.mjs` (running app, real worker): measures every dialog it meets (X present, named
  "Close", >= 44 x 44, in the viewport, still visible after the body scrolls) and drives Escape, Back, the X,
  focus return, no-action-on-close (server state + local storage), unsaved-change honesty and no auto-reopen
  across the invite, leave, edit-round, join, add-golfers, start-new and menu-drawer journeys, in portrait,
  landscape, desktop and all three appearances.
