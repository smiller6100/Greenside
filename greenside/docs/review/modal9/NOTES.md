# MODAL9 — Universal popup dismissal + navigation-trap audit (Package 9 A5, A6, A7 popup parts, §14)

## Owner defect (A5) — root cause
"Invite your group" (`src/screens/Round.tsx`, opened automatically after **Start & invite** via the
`gs:inviteOnOpen` session flag) was a hand-built `<div className="modal"><div className="sheet">` with:
- no close control, no `role="dialog"`, no Escape handler, no history entry (Back did nothing useful) and an
  inert backdrop;
- one exit only — **Start scoring** — which in landscape (844x390) sat below the fold of a 90vh sheet with
  no visible scroll affordance (`before_invite_844x390.jpg`), so on an iPhone turned sideways there was
  literally no way out except force-closing the app.

Systemic cause: every screen hand-rolled its own backdrop + panel, so close controls, Escape, Back and focus
handling depended on each author remembering them. 41 overlay sites were audited (`POPUP_AUDIT.md`); 17 had
no X at all or an X with no accessible name, none supported Back, several silently discarded typed input.

## What changed
- **`src/lib/overlay9.ts`** — one overlay stack for the whole app (`useOverlay`): Escape closes the topmost
  overlay only (capture phase, so a screen handler underneath never fires); each open overlay owns one same-URL
  history entry (no hashchange, so routing never sees it) and Back closes it; closing by X/Escape/backdrop
  consumes that entry, but never when the close already navigated (no going back past a route); pushes are
  queued while a consume is in flight (sheet → sheet hand-offs stay consistent); focus is captured at render
  time (before child effects move it) and restored to the opener; ref-counted iOS-safe scroll lock;
  visualViewport keyboard tracking; an `onClose` that returns `false` keeps the overlay open and re-arms Back
  (used for unsaved-change questions and in-sheet "step back"); a reload strips stale markers.
- **`src/components/ui/Sheet.tsx`, `Dialog.tsx`** — the shared components: fixed header (title, optional
  subtitle / leading control) with the X at top-right, 44 x 44, `aria-label="Close"`, scrolling body, `dirty`
  → "Discard ...?" (Keep editing / Discard), `backdropClose={false}` for required steps, `ConfirmDialog` whose
  X/Escape/Back always mean Cancel.
- **CSS**: one `/* MODAL9 */ ... /* MODAL9 end */` block at the end of `styles.css`, tokens only
  (`--card --ink --mut --line --focus --drawer-ink`), safe-area padding, `dvh` sizing, landscape rules,
  keyboard-open (`.m9-kb`) sizing. DESIGN9's Coastal/Apex token change re-skins it with no edits.
- **Invite your group**: shared Sheet. X / Escape / Back close to the round (review); nothing is scored or
  started. Added **Back to Home** (keeps the round; Home shows Resume) and **Cancel round** (asks first;
  "Keep the round" or dismissing the question does nothing; confirming uses the existing End-round path:
  marks ended, keeps any entered scores in History). The auto-open flag is consumed on first open, so a
  dismissed invite never re-opens by itself.
- **Migrated to the shared Sheet/Dialog**: Round (invite, leave, join/claim, sponsors, submit to league,
  settle up, chat, edit round), Home (start-new dialog, my rounds, admin), Friends card, all league sheets
  (one wrapper), all tournament sheets (`TnSheet`), TourJoinSheet, CoursePicker, AddGolfers, Cup chat,
  Registration golfer + import modals.
- **Hook-based (own markup kept, contract added)**: ScoreEditor (Back now closes the editor instead of
  leaving the round), Cup invite / share / seats / match-complete, My Bag club form, NavDrawer (+ new X for
  the course-management drawer, accessible name for the golfer drawer X), contest card, hole yardage info,
  shot tracking, map-tools menu, CM full-screen map, pace TV-mode preview, scoring-pass print view.
- Required steps: the join/claim sheet and tournament entry no longer trap a visitor — X exits (Home / the
  event page) with nothing claimed, joined or set to "watching"; a typed name asks before it is discarded.
- Unsaved changes: Edit round, Add golfers (picked golfers), Registration golfer form, Join sheet name ask
  before discarding; chat keeps an unsent message as a draft.

### After merging dev (CTX9, LGSCHED9, CUP9, PAR9 — origin/claude/cool-gates-flb7v7 @ 43a56db)
- **LGSCHED9 `LgSheet`** (season setup, event editor) is now a thin wrapper over the shared `<Sheet>` — it gains
  Back, the focus trap, safe areas, landscape and keyboard handling. `<Sheet>` gained `foot` (fixed footer that
  stays put while the body scrolls), `footClassName` and `titleClassName`; the `lgs-*` hooks are kept.
- **CUP9 concede sheet** and **PAR9 Cup course-card correction sheet** migrated to `<Sheet>` (their `.cup9-*` /
  `.ccc-*` hooks kept). A started course correction now asks "Discard this correction? Nothing has been
  applied." instead of being lost silently. `CourseReviewQueue` renders no overlay (no change).
- **Native `prompt()` retired.** New `src/components/ui/ask9.tsx`: `askText()` / `askConfirm()` — promise-based
  in-app dialogs on `<Dialog>`: 44 px X, Escape / Back / X / Cancel resolve as cancelled (null / false), a
  required reason keeps the confirm button disabled (no bypass). All 7 reason prompts (EventEditor 2,
  SeasonSetup 1, Leagues 5 incl. file-anyway and remove-substitute) and the 7 league `confirm()` boxes
  (finalize, re-lock, delete event, re-flight, sign out device, remove from roster) use them; questions were
  rewritten as title + short explanation + a specific action verb ("Finalize week", "Delete season").
- Static gate now also fails on any native `prompt()` and on a native `confirm()` outside the three listed
  follow-up files. The four running-app tests that used to auto-accept the browser box (p4_leagues,
  lgcid_readiness, ctx9, coursecomp) answer the in-app dialog through `ux/m9_ask.mjs` with the same reason
  text; their assertions are unchanged.

### After merging dev again (LGDASH9, STATS9, GAMES9, LOAD9 — @ de52d97)
- **Round "Submit to the league"** (LGDASH9 rewrote it as a hand-written sheet with no Escape / Back): resolved
  into the shared `<Sheet>` with LGDASH9's title and copy. STATS9's End-round push is folded into MODAL9's shared
  `endRoundAndExit` helper (one End-round path for the leave sheet and the invite sheet's Cancel round).
- **LGDASH9 Playing partners / Submit a round you played** → `<Sheet>` (the window-wide Escape that closed every
  sheet at once is gone; Escape now closes the topmost only). **Release round** native confirm → `askConfirm`.
  League icon buttons 40 → 44 px.
- **STATS9 method sheet** and **GAMES9 `GameSheet`** (format picker, game settings) → `<Sheet>`; GameSheet stays
  portalled to `<body>` (so it is never clipped inside Edit round) and keeps its in-sheet Back and footer.
- **LOAD9 `GsLoading`** is an in-content loader, not an overlay: no change (its timeout / offline state already
  offers Retry and Home).

OWNER-3/4/5 scoring behaviour is untouched: ScoreEditor still opens only from Scorecard cells, the dock never
opens it, every stroke is sent on tap and pending operations stay in the outbox — closing (now also via Back)
discards nothing.

## Tap counts (390x844)
| Task | Before | After |
|---|---|---|
| Close the invite popup without scoring | impossible in landscape; portrait: "Start scoring" (1, but it is the wrong action) | 1 (X / Back / Escape) |
| Leave the new round, keep it for later | 3 (Start scoring → Leave → Leave — keep it) | 1 (Back to Home) |
| Cancel the new round | 3 (Start scoring → Leave → End round) | 2 (Cancel round → Cancel round) |
| Decline to join a shared round | impossible without a selection ("Just watching" marks the seat) | 1 (X) |

## Evidence
- Running app (real worker, miniflare): `node ux/modal9_app_test.mjs` → **97 passed, 0 failed** (invite in
  390x844 / 844x390 / 1280x800 and signature / daylight / battery; leave; edit round dirty guard incl. Back;
  partner join; add golfers; start-new dialog; menu drawer). Server state is read back to prove closing records
  no score, adds no player and saves no rules.
- Static gate: `node worker/modal9_static_test.mjs` → **371 passed, 0 failed**; verified to FAIL on an injected
  hand-written `<div className="modal"><div role="dialog">`.
- Before/after screenshots (same journey, pre-change build `0c6ecd5` vs this build):
  `before_invite_390x844.jpg` / `after_invite_390x844.jpg`, `before_invite_844x390.jpg` /
  `after_invite_844x390.jpg`, `before_invite_1280x800.jpg` / `after_invite_1280x800.jpg`,
  `before_leave_390x844.jpg` / `after_leave_390x844.jpg`, `before_join_390x844.jpg` / `after_join_390x844.jpg`,
  plus `after_invite_{signature,daylight,battery}_390x844.jpg`, `after_invite_cancel_confirm_390x844.jpg`,
  `after_invite_back_home_390x844.jpg`, `after_edit_discard_ask_390x844.jpg`, `after_addgolfers_390x844.jpg`,
  `after_start_new_dialog_390x844.jpg`. Before-run measurement: the invite sheet exposed **0** dialogs / close
  controls and stayed open after Escape.
- Full suite + gates: see "Final regression" below.

## Defects found by the existing gates during this work (fixed, recorded honestly)
- **Hooks after an early return** (`owner5b_round_app_test`, React #310 on tournament rounds): the first cut put
  the hole-popover `useOverlay` calls below `HoleExperience`'s loading early returns. Moved above every return.
- **Hash navigation treated as Back** (`owner5b_round_app_test`, "Open the event page" landed on `/`): Chrome fires
  `popstate` for `location.hash = ...`; the overlay stack read it as Back and called the sheet's onClose (which
  itself navigated). Now only a pop that lands on the SAME URL as the overlay's entry closes it; route changes
  are left to the router. Covered by a new modal9 check (hash navigation with the invite open).
- **Scroll position lost after closing the drawer** (`gs2_drawer_overlay_test`, 12 checks): consuming the overlay's
  history entry made the browser "restore" the scroll offset saved while the body was pinned (0).
  `history.scrollRestoration` is now `manual` while overlays own entries (the scroll lock restores the exact
  offset itself) and restored afterwards. Covered by a new modal9 check (120 -> 120 px).
- `rshared2_addgolfers_test` sampled contrast on `.ag-head h3`; the shared header keeps that class
  (`headClassName`) so the migrated picker keeps its heading style — no assertion changed.

## Limitations (honest)
- Emulated only (Playwright Chromium with touch at 390/844/1280). iOS Safari standalone-PWA Back (edge swipe),
  the real on-screen keyboard (visualViewport sizing) and safe-area insets need a physical-device check —
  added to the owner acceptance checklist below.
- Bespoke hook-based overlays (Cup sheets, My Bag, ScoreEditor) keep their own header markup; their X meets the
  size/name contract but not the identical visual position of the shared Sheet header. Migrating them is low
  risk now that the hook carries the behaviour.
- League / tournament form sheets (season, event, reasoned actions) use the shared Sheet but do not yet pass
  `dirty`, so closing a half-filled form still discards it without asking (they did before too). The prop is
  in place; each form needs its own "changed" signal.
- 7 native `window.confirm` calls remain (Round outing admin 2, Registration 1, Scoring assignment 4), allow-listed
  in the static gate; and the informational `alert()` messages in Leagues. They are never a trap (Cancel /
  Escape always work) but are not Coastal/Apex styled. Moving them to `askConfirm` is mechanical; the tournament
  tests that auto-accept them need the `ux/m9_ask.mjs` helper at the same time.
- `askText` / `askConfirm` are exercised in the running app only through their confirm path (p4_leagues
  finalize / reopen, lgcid file-anyway). Their cancel path (X / Escape resolves null, nothing sent) is asserted
  statically, not yet driven by a running-app check; no screenshot of the reason dialog was captured.
- A reload while a sheet is open leaves one same-URL history entry; the next Back press there is a no-op.

## For review
- **Dead overlay**: Home's "My rounds" sheet has no opener anywhere in the current UI (`setRoundsOpen(true)` is
  never called) — History replaced it. Recommend deleting it (left in place, migrated, to keep this change
  behaviour-neutral).
- "Settle up" / stakes / Venmo in the round screen conflict with memo §9 ("points-based only, no wagering");
  out of MODAL9 scope, flagged for the game-catalog workstream.
- Remaining native confirms (above) → `askConfirm`.
- Owner acceptance checklist additions (physical iPhone, standalone PWA): (1) Start & invite → close the invite
  with the X, with Back swipe, and in landscape; (2) Back to Home and resume; (3) Cancel round; (4) open a
  shared join link on a second phone and close without joining; (5) open Edit round, change a format, swipe
  Back — you are asked before anything is discarded; (6) with the keyboard up in Add golfers, the X and the
  Add button stay reachable.

## Final regression
(filled below)

Status: committed in worktree (see SHA in the final report); not merged/deployed.
