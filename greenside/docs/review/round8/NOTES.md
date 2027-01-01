# ROUND8: the golfer's round and Home flow (PREMIUM #11, #27; memo §8 redundancies in this area)

Base: `claude/cool-gates-flb7v7` at 75da8c4 (code cf73318). Tag: `ROUND8`. Production (921e9b8) is untouched: no
deploy, no push, no flag change. Everything here is a client-side forward change; no worker, storage-key rename or DO
change. Round.tsx and Home.tsx edits are small and labelled `ROUND8`; new logic is in new modules:
- `src/lib/homeResume.ts`: which rounds Home offers (pure, unit-tested)
- `src/components/home/HomeResume.tsx`: the Resume action and chooser
- `src/components/tournament/TourEventLink.tsx`: the one return path from a tournament round to its event
- CSS: one block at the end of `src/styles.css` (`/* ROUND8 ... */ ... /* ROUND8 end */`)

## What changed

### #11: "Play", with "Hole | Scorecard" inside (all Round.tsx formats)
- The primary round bottom tab now reads **Play** (flag icon), in every format Round.tsx renders: everyday, outing
  (organizer and golfer), league cards and tournament rounds. They share one tab bar, so it is one change.
- Inside Play the segment reads **Hole | Scorecard** (it said "Hole | Full Card"). Games stays a third segment when
  side games are on.
- Scorecard editing is still direct: a Scorecard cell opens the shared editor.
- The hole-map score dock is unchanged: a dock tap records par and never opens the editor (OWNER-3/4). hole_parity
  and owner5_hole_app re-assert this. Only labels changed.
- Ryder Cup has no bottom tab. Its own control already reads "Hole | Matches | Scorecard", so it now matches everyday.
- Copy that named the old tabs was updated:
  - Wolf, Bingo Bango Bongo and scramble hints: "on the Play tab".
  - GAME_HELP in `lib/golf.ts`.
  - Stats' "Track fairways & putts on the Play tab".
  - The unmapped-hole messages in HoleExperience and HoleMapGL: "on the Scorecard".
  - The empty Leaderboard line: "No scores yet. Tap Play to start scoring." Spectators see only "No scores yet.",
    because they cannot score.

### PREMIUM §2.6: a clear Leave path
- The first tab said "Home" but opened a sheet. It now reads **Leave** (exit icon, `aria-label="Leave round"`).
- In the sheet, the leave choices come first: one line of explanation, then **Leave — keep it**, **End round** and
  **Stay**.
- A hairline separates them from the share code, share link, join QR and outing tools. Before, these sat above the
  leave buttons, and for an outing organizer the admin panel pushed Leave below the fold.

### #27: Resume round on Home
- Home read only `gs:lastRound`. It now uses `resumableRounds()` over `gs:rounds`, which already merges this device's
  rounds and the account's synced history (`syncDown`). Home recomputes after the sign-in sync.
- **Offered:** an unfinished round. That means not ended on this device (`gs:ended`), not `endedAt`, not finalized or
  corrected by its competition, and not hidden, cancelled, superseded or provisional. The golfer must be a player in
  it (`me`), or it is the round last opened here (an organizer view).
- **Not offered:**
  - finished, ended or finalized rounds
  - imports and Ryder Cup records (Cup has its own CupOpsIndicator)
  - rounds idle for more than 3 days (abandoned rounds do not haunt Home), unless the round is the one last opened
    here, which is the previous behaviour, kept
- **One round:** a prominent lime **Resume round** card showing course, format, date and "Thru N". "Edit round
  settings" is kept for the round last opened here.
- **Several rounds:** the last-opened round stays the prominent card, and an "Also in progress" chooser lists the
  others. Each row shows course, format, date and progress, with a 44 px "Resume" pill.
- **Landing:** resume opens the existing code and never POSTs a new round (asserted). It sets the existing
  `gs:openScore:<code>` flag, so the round opens on the Play tab. There the existing `resumeHoleIdx`
  (`src/lib/resumeHole.ts`) and the T3 shotgun rule pick the next unscored hole or the group's assigned start hole. A
  round not started opens on its start hole.
- **League card:**
  - A complete card that has not been filed is offered as **Submit to league** ("Card complete"), for 7 days, when
    this device belongs to a league.
  - It opens on the Leaderboard, where the results and the existing Submit to league flow live (the P7 rule).
  - A successful filing sets `gs:leagueFiled:<code>` (a new key; no existing key renamed), and Home stops offering
    the card.
  - A complete casual card with no league counts as finished and is not offered.
- **Start a new round while one is going:** the prompt used to say "Delete it", but it only forgot `gs:lastRound`.
  - It now says "End it and start a new round, or go back to it?"
  - **End it & start new** ends the old round on this device, exactly as the round's own End round does
    (`gs:ended`, `endedAt`).
  - Resume therefore no longer offers it. History still has it and can reopen it.

### Memo §8 redundancies in this area
- **Course scan vs past-round import:**
  - Home's button now reads **Scan course scorecard**, and the no-card action reads "Scan the course scorecard".
    Both read a course.
  - History keeps the only import entry point, **Add a past round — scan your finished card or enter it**. Its scan
    option reads **Scan your finished card**.
  - The drawer no longer has an import item: the permanent 8-item golfer menu (INTEL-NAV) already dropped it, so
    nothing needed removing there.
- **Demo and placeholder content:**
  - The "demo Par 72" hint is gone. Signed-in golfers see "Course not listed? Scan its scorecard and we'll add it for
    everyone."
  - Guests also see "…or leave it blank for a standard par 72".
  - The dead `FullLogo` lockup is deleted from `components/Logo.tsx`, along with its import.
- **One return path to a tournament event (owner5b NOTES §3):**
  - A tournament round's Leaderboard tab starts with one **Event leaderboard · <event name>** link (`#/t/<parent>`,
    which follows `tourParent` for later rounds).
  - The "Tournament leaderboard" button buried in the Leave sheet is removed.
  - The TourJoinSheet's "Open the event page" stays. It appears only when the entrant flow cannot continue.

## Tests
- **New worker-level suite** `worker/round8_resume_test.mjs`: 31/0, registered as "ROUND8 home resume".
  - Covers the offered and not-offered rules: ended, finalized, corrected, hidden, cancelled, superseded,
    provisional, import, cup, complete versus league-unfiled versus filed, the filing window, the idle window, a
    spectator copy, an organizer's last round, ordering, one entry per code across local and synced slots, the
    synced (rev) record, the last-opened fallback, case-insensitive codes and tournament titles.
  - Mutation check: dropping the `isFinalized` filter fails 4 assertions. Ignoring `filed` fails 5.
- **New running-app gate** `ux/round8_round_home_test.mjs`: 167/0. It runs on a real miniflare backend (GolfRound,
  tournament, accounts, cloud history). Port `R8_PORT` (default 8977); `SHOTS=0` skips screenshots. It covers:
  - **#11 in four formats** (everyday, outing organizer, league member card, tournament): the tabs read
    "Leave · Leaderboard · Play" and the segment "Hole | Scorecard", with no "Full Card" text and 44 px tabs.
  - **Everyday editing:** a quick-score tap records the score with no editor, the Scorecard segment opens no editor,
    and a cell opens the editor.
  - **Leave sheet** in three appearances: the order is Leave, End, Stay, then the code and QR, and End round is
    visible without scrolling.
  - **Tournament round:** one Event leaderboard link, at the top, 44 px, opening `#/t/<code>`, and no duplicate in
    the Leave sheet. An everyday round has none.
  - **Home resume, single round:** thru 6 lands on Hole 7 in the Play tab, with no editor and no `POST /api/round`.
  - **Home resume, several rounds:** the chooser order and row content are checked, ended and finished rounds are
    absent, and a round not started lands on Hole 1.
  - **Home resume, league card:** Submit to league opens the Leaderboard with `.leaguesubmit`. Once filed, the card
    is not offered.
  - **Home resume, synced:** a round from the account's cloud history, not on this device, is offered after sign-in.
  - **Nothing to resume:** no Resume card.
  - **§8 copy checks:** no "demo" for signed-in golfers, "Scan course scorecard", History's wording and the Import
    scan wording.
  - **Layout matrix:** 390x844, 320x568, 844x390 landscape, 1280x900 and 390 at 1.3x zoom, in signature, daylight
    and battery.
    - No sideways scroll on Home or the Play tab.
    - The primary is at least 56 px and the chooser rows at least 44 px.
    - The heading is never clipped.
    - Resume text contrast is at least 4.5:1.
    - Round tabs are 44 px with unclipped labels.
- **Tests updated for the rename.** These are mechanical changes to how tests find elements; no assertion was
  weakened:
  - `getByText("Scorecard").last()` and `nav.tabs "Scorecard"` became `nav.tabs "Play"`.
  - `"Full Card"` became `"Scorecard"`, with an exact match for `getByRole`.
  - The round's `"Home"` tab became `"Leave"`.
  - `owner5b` expects `tab === "Play"`.
  - `b5_import` looks for "Scan your finished card".
  - Files: `a2f_a11y.mjs`, `ux/premium_audit.mjs`, `ux/hole_parity_test.mjs`, `owner5b_round_app`, `owner5_hole_app`,
    `live_scorecard_app`, `b1_*`, `b2_*`, `b3_*`, `b4_hole_experience`, `rshared_hole_experience`,
    `score_ops_integrity`, `score_validity_app`, `sv2_correction_app`, `p3b_course_geometry`, `wslg_sync_report` and
    `b5_import`.
  - No assertion validated defective behaviour, so none was corrected.

## Screenshots (this folder)
- `home_resume_single_signature_390x844.jpg`, `home_resume_multi_{signature,daylight,battery}_{390x844,320x568,844x390,1280x900,390x844_x13}.jpg`
- `home_resume_league_submit_signature_390x844.jpg`, `home_resume_synced_signedin_signature_390x844.jpg`
- `round_play_{signature,daylight,battery}_{390x844,320x568,844x390,1280x900,390x844_x13}.jpg`, `round_play_hole_*`, `round_play_scorecard_*`
- `round_leave_sheet_{signature,daylight,battery}_390x844.jpg`, `round_tour_eventlink_signature_390x844.jpg`

## For review
(a) **Redundancies and clutter seen, not changed:**
1. **Leave sheet sharing vs the top-bar Share:** the sheet repeats the code, "Share live scorecard" and the join QR,
   which the top-bar Share and invite sheet already offer. The b3 QR gates read the QR from the Leave sheet, so it is
   kept. Recommend: Leave sheet = leave choices plus outing organizer tools only.
2. **Dead "My rounds" overlay in Home.tsx** (`roundsOpen`, about 60 lines, "Saved on this device — no account"):
   nothing opens it any more (History replaced it). This is safe to delete; it was left alone because Home.tsx is a
   hotspot this round.
3. **"You'll get a short code to share with the group."** under Create round, and **"Ask whoever started the round
   for the code."** under Join: low-value instructions.
4. **"Tap the number to log par · everyone sees it immediately"** foot on the diagram hole view. It is duplicated by
   the visible quick-score row.
5. **The Leaderboard foot "Updates the instant anyone logs a score"** appears on every board, permanently.
6. **The Quick tab's "Blank round · Par 72"** is still the standard-card fallback. That is fine; it is the only
   remaining "Par 72" mention.
7. **Desktop 1280:** Home and the round are still a 440 px phone column (PREMIUM #24, DESK8).
8. **The Scorecard grid cells** (`scard-tap` 29x34) are below 44 px. This was kept by OWNER5B as a dense-grid
   design decision.

(b) **Render timing** (warm local build, no CPU throttle, this gate):
- Home to the Resume card visible: median 130–213 ms over 21 loads. The range is across two runs on a shared, loaded
  machine.
- Resume tap to the hole shown: median 78–84 ms.
- Nothing new is slow. The score editor and Full Card numbers are PERF8's.

## Limitations
- **Cross-device resume:** a synced round that was started on another phone opens the round. If this device has no
  player identity for it (`gs:me:<code>`), the round shows its existing "Join this round" picker, the same as
  History's Resume. Identity is never fabricated.
- **League "unfiled":** this state is known per device (`gs:leagueFiled`). A card filed on another phone could be
  offered here until its 7-day window ends. Opening it shows the league's own readiness and "already filed" refusal.
- **Physical iPhone/PWA acceptance** of the new Home card and tab names is outstanding. Emulation is not physical
  acceptance.

- Committed screenshots in other review folders (owner5b, hole2, premium sheets and others) still show the old
  "Home / Scorecard" tab labels and "Full Card". The gates regenerate them on their next run. They were reverted here
  so this commit carries only intended changes.

## Verification (run serially on this tree; machine shared with other agents)
| Check | Result |
|---|---|
| Full suite `bash run_all_tests.sh` | **6029 passed, 0 failed, 141 suites** (baseline 5997 / 140, plus "ROUND8 home resume" 31/0 and +1 elsewhere on base) |
| round8_round_home_test (new) | 167/0 (final build) |
| ROUND8 home resume (worker, new) | 31/0 |
| hole_parity_test (HP_PORT) | 2099/0. The first run under heavy load gave 2097/2: two Ryder Cup singles totals-card rows at 844x390 reported elementFromPoint misses, 36/36. That is a Cup screen this change does not touch. A rerun gave 2099/0. |
| live_scorecard_app_test | 107/0 |
| scorecard_visual_test | 84/0 |
| owner5_hole_app_test | 1578/0 |
| owner5b_round_app_test | 79/0 (baseline 79) |
| b4_hole_experience_test | 9/0 |
| rshared_hole_experience_test | 4/0 |
| cupops_recovery_test | 125/0 |
| p4_leagues_test | 179/0 |
| wslg_sync_report_test | 10/0 |
| lgcid_readiness_app_test | 20/0 |
| b1_completion / b1_journey | 8/0, 10/0 |
| b2_desktop_keyboard / b2_history_journey / b2_offline_conflict | 16/0, 15/0, 6/0 |
| b3_account_sync / b3_entry / b3_qr_join / b3_selection | 9/0, 9/0, 7/0, 8/0 |
| b5_import_test | 11/0 |
| b7_history_nav_test | 20/0 |
| b8_import_course_test | 28/0 |
| score_ops_integrity / score_validity_app / sv2_correction_app | 70/0, 42/0, 46/0 |
| p3b_course_geometry / rshared3_coursepicker | 39/0, 86/0 |
| intelnav_app / gs2_drawer_overlay / hist_entry_app | 77/0, 72/0, 77/0 |
| tournament / tournament_t5 / tournament_t6 / spect_app | 186/0, 120/0, 169/0, 67/0 |
| cupstats_app_test | 151/0 |
| tour7_shots / p0_tour_shots / integrity3_gate_shots | 152/0, 39/0, 17/0 |
| `node ux/premium_audit.mjs --gate` | 1775/0 |
| `node a2f_a11y.mjs` | 111/0, 0 material violations |

Note on build order:
- The first gate batch (hole_parity through rshared3_coursepicker) ran before the "End it & start new" prompt edit.
- The second batch (b5_import onward, premium_audit, a2f, the hole_parity rerun) and the full suite ran after it.
- Two cosmetic edits came last: the spectator empty-board line, and the chooser meta wrapping at 320 and 1.3x. After
  them, round8_round_home_test (167/0), owner5b_round_app (79/0) and live_scorecard_app (107/0) were rerun on the
  final build.

Status: committed in worktree (SHA in the hand-off report); not merged/deployed.
