# GAMES9 — Game catalog, format picker and `scoreGame` API

Status: see the status line at the end.
Memo: Package 9 §9 (game catalog), §10 (format selection UX), §13 (WHS Appendix C part).
Register: [GAME_CATALOG.md](GAME_CATALOG.md) (generated from `src/lib/games/catalog.ts`).

## 1. Root cause (why this work was needed)

- Formats and games were two hard-coded lists (`FORMAT_DEFS`, `GAME_DEFS` in `src/lib/golf.ts`) shown as rows of
  toggle chips: Scoring (Net/Gross), an "Advanced" disclosure (Stableford/Chicago/Skins mixed in with the golfer's own
  handicap), and a "Games" disclosure (Wolf, Nines, Sixes, Vegas, Nassau, Best Ball, BBB). Twelve chips, no rules, no
  settings, no player-count checks, no handicap allowance shown anywhere. Adding a format meant another chip.
- Each competition surface (everyday, outing, league, tournament, Ryder Cup) has its own engine and its own idea of
  which formats exist; there was no single place that says what a format is, how it is handicapped and where it is
  truly playable.
- Handicap use was implicit: the legacy everyday games apply the full Course Handicap; Appendix C allowances were
  only used by tournaments (WHS8).

## 2. What changed

### Catalog + engines (pure, no UI, no storage) — `src/lib/games/`
- `catalog.ts`: 38 typed game definitions (id, family, name, short rule, rules list, players, team size, inputs,
  handicap allowance with source and confirmed flag, variants, tie handling, and per-context **pillars**: engine /
  input / handicap / results / UX / tests). `isPlayable(def, ctx)` is true only when all six exist. Pickers only list
  `gamesFor(ctx)`.
- `core.ts`: shared types and helpers (playing handicap = roundWHS(CH x allowance), stroke allocation by stroke index
  incl. plus handicaps, ranking with shared positions or card-off, formatting).
- `individual.ts` (stroke net/gross, Stableford, Modified Stableford, Quota, Chicago, Par/Bogey, Maximum Score),
  `match.ts` (singles, four-ball, Nassau, round robin, Nine Points, 6-6-6, Vegas), `team.ts` (better ball, best N of
  4, Irish four-ball, aggregate, scrambles), `side.ts` (skins gross/net with carry-over and validation; Wolf and BBB via
  the existing `golf.ts computeGames`; CTP/long drive contests). Match play reuses `cup.ts computeMatch`; team
  handicaps reuse `tourTeams.ts`. No new engine duplicates an existing one.
- `round.ts`: adapter between the picker and the everyday round (`payloadFromGames`, `gamesFromRound`,
  `cleanRoundGames`, `cardsFromRound`, `roundBoards`).

### Everyday UI
- `src/components/games/FormatPicker.tsx`: searchable bottom sheet, family filter (All / Individual / Match / Team /
  Side), one row per playable game with its one-line rule, tick on the current choice, one tap picks and closes.
- `GameSettings.tsx`: rules, handicap allowance chips with an honest badge ("WHS recommended", "GS2 everyday default",
  "GS2 custom (not in Appendix C)", "Custom · WHS N%"), variants, point tables with 44 px steppers, team builder.
  Done is disabled with a visible reason when teams are unbalanced. Close discards the draft.
- `GameSheet.tsx`: the shared sheet both use — portalled, `role=dialog aria-modal`, visible 44x44 X labelled "Close",
  Escape closes, focus trapped and returned to the opener, closing never applies anything (MODAL9 can migrate it).
- `GamesField.tsx`: the setup row — `Net` `Gross` `More formats` chips (the chosen catalog game replaces the "More
  formats" label), a one-line summary that opens Rules & settings, player-count warnings, and a Side games row
  (chips with remove X, one "Add side game").
- `GameBoard.tsx`: leaderboard tab for every catalog game (rows, lines such as "38 pts · quota 27", hole-by-hole on
  demand, problem state, footer stating the allowance and tie rule, or "Handicaps are off for this round").
- `Home.tsx` (Start): the Scoring chips + Advanced chips + Games disclosure are replaced by `GamesField`. The golfer's
  own handicap moved to its own small "Your handicap" disclosure (same input, same aria-label). The last choice is
  remembered in the profile (`games9`, new key) and Quick round reuses a remembered individual format.
  Outings keep Net / Gross only (outing formats still come from the outing scoring assignment).
- `Round.tsx`: Edit round uses the same `GamesField`; leaderboard gets one tab per catalog board (main first, side
  games after); a round opens on its own format. Outing Edit round unchanged.
- `styles.css`: one `/* GAMES9 */ ... /* GAMES9 end */` block, existing tokens only (re-skinned later by DESIGN9).

### Worker (deployed path — forward-compatible)
- `worker/GolfRound.ts`: create and `setRules` accept three NEW optional keys `gameId`, `gameConfig`, `sideGames`,
  cleaned server-side by `cleanRoundGames` (unknown / unplayable / side-only-as-main ids dropped, unknown settings
  dropped, max 4 side games, no duplicates, outing and tournament rounds ignore them). Keys are only written when used.
  No storage key renamed, no new DO class, no migration.
- Old SPAs: `formats.net` (or `gross`) is always set, so an old client still shows a Net/Gross tab; Wolf and BBB still
  travel as `games.wolf` / `games.bbb`. An old client's `setRules` (no catalog keys) leaves `gameId` untouched (D3).
- Edit round of a pre-GAMES9 round: extra legacy tabs (Net + Gross together, Stableford, Chicago, field Skins) are kept
  while the format stays classic Net/Gross; legacy-only games (Nines, Sixes, Vegas, Nassau, Best Ball) show as
  "(classic)" side games and are kept unless the golfer removes them (R8, R9).

## 3. `scoreGame` API contract (for LGSCHED9 and any other surface)

```ts
import { gamesFor, gameDef, defaultConfig, cleanConfig, configSummary, scoreGame } from "src/lib/games/catalog";
// pick:   gamesFor("league")                 -> GameDef[] playable in that context
// store:  { gameId: string, gameConfig: cleanConfig(gameId, raw, ctx) }   (never trust a client config)
// score:  scoreGame(gameId, config, cards, handicaps) -> GameResult
//   cards: { holes: {par, si}[], players: {id, name}[], scores: Record<playerId, (number|null)[]>,
//            teams?: string[][], extra?: { wolf?, bbb?, contests?, teamScores? } }
//   handicaps: Record<playerId, number | null>   // Course Handicap; null = no handicap (plays scratch), gross formats ignore
//   GameResult: { gameId, ok, problem, better: "low"|"high", rows: ResultRow[] (rank incl. "T2", value, display,
//                 detail), lines, holes (hole-by-hole), playing (PH per player), allowanceText, tieText, complete }
```
- Pure, deterministic, no I/O; a 9-hole card is scored over 9 holes (quota prorated).
- `ok:false` with a human `problem` when the players do not fit the game (e.g. Vegas needs 4 in two teams).
- The picker component works for any context: `<FormatPicker context="league" .../>` or
  `<GamesField context="league" sides={false} allowed={[...]} />`. `gamesFor("league")` today = Net, Gross,
  Stableford, singles match, four-ball match (the formats the league engines already support).
- **LGSCHED9 hook (merged dev 43a56db):** `leagueCore.registerLeagueGame` accepts a catalog game only when it maps to a
  league ranking engine (net | gross | stableford | match). Every catalog game playable in a league maps to a league
  id that ALREADY exists (`src/lib/games/league.ts`: stroke-net->net, stroke-gross->gross, stableford->stableford,
  match-singles / match-fourball->match; fixtures L1-L3 assert none is unmapped). GAMES9 therefore registers no
  aliases: a "Net stroke play" row next to "Net" in the event editor, carrying catalog allowance/tie variants the
  league engine does not apply, would be decorative. New league games (Quota, team formats...) are registered there
  once their catalog engine feeds league standings (Phase 2).
- GAMES9 deliberately did NOT edit `Leagues.tsx` or the outing ScoringAssignment (owned by LGSCHED9 / outing work);
  wiring them is Phase 2 in the register.

## 4. Worked examples (hand-computed; all in `worker/games9_test.mjs`)

Course pars 4,4,3,5,4,4,3,4,5 | 4,4,3,5,4,4,3,4,5 (par 72), SI 5,13,17,1,9,7,15,11,3 | 6,14,18,2,10,8,16,12,4.
Ann Course Handicap 12; Bob, Cy, Dee 0.
- Net stroke: 100% -> PH 12, net -10; 95% -> PH roundWHS(11.4)=11, net -9.
- Quota: base 36 -> quota 36-12=24, Ann scores 35 pts -> +11; base 39 -> +8. Chicago: 39-12=27 -> +8.
- Plus handicap +2 gives back on SI 17 and 18; +2.5 rounds to +3 (0.5 away from zero) -> +1 net.
- Singles match Ann v Bob, 100%: Ann wins 6&5. Four-ball 90% off low: "Ann & Bob wins 7&5".
- Best 1 of 4 at 75%: Ann PH 9 gets a stroke on SI 1-9 -> team -10 (my first hand calc said -9; recount found the SI 6
  hole on the back nine — corrected before the first run, recorded honestly).
- Net skins with carry-over: Ann 17 skins, 1 still open; gross skins 1/3/14/0; no carry 1/1/1.
- Full list: 210 fixtures (individual, match, team, side, 9-hole, plus handicaps, ties/card-off, config cleaning,
  payload/legacy round trips, handicaps-off rounds).

## 5. Evidence

### Pure fixtures
`node worker/games9_test.mjs` -> **210 passed, 0 failed** (registered in `run_all_tests.sh` as
"GAMES9 game catalog fixtures (pure)", bundle `games9_bundle.mjs`).

### Real backend, running app — `node ux/games9_app_test.mjs` (miniflare + built SPA + Playwright; port `G9_PORT`, default 9471)
- A: setup shows Net / Gross / More formats; old 12 chips gone; picker groups families, lists only playable games,
  search "quota" finds Quota + Chicago, empty search says so; pick Quota in one tap; Rules & settings shows rules and
  "GS2 custom" badge; change base to 39; Add side game opens on Side games; Skins (net) with 1 golfer warns "at least
  2", warning clears when a partner is added.
- C: created round stores `gameId:"quota"`, `gameConfig.base:"39"`, side `skins-net`, `formats.net:true`; leaderboard
  tabs Quota | Net | Skins (net), opens on Quota; Quota board +11 / -21 with "38 pts · quota 27", allowance stated;
  Net skins 18 with hole-by-hole on demand (scores sent over the real WebSocket).
- D: Edit round uses the same field; switch to Stableford -> stored, side game kept, board 49 / 18 pts.
- Failure injection: D3 old-client `setRules` without catalog keys leaves the format; D4 forged
  `gameId:"match-foursomes"` (not playable everyday), `mystery-hole` side and `{carryover:"maybe", stake:5}` are
  refused / cleaned (stored side becomes skins-gross with carryover "on", no `stake`); D5 wrong admin token changes
  nothing.
- B (popup rules): picker and settings open as dialogs, X >= 44x44, labelled "Close", on screen, Escape closes, focus
  returns to the opener, closing without a choice changes nothing, closing settings discards the draft, closing the
  picker inside Edit round leaves Edit round open.
- E: no horizontal scroll at 320 / 390 / 1280 in Signature and Daylight; picker fits, rows >= 44 px; Match filter;
  Nassau offers "Auto" allowance (singles 100 / four-ball 90). No page errors.
- Result: **75 passed, 0 failed** (latest run noted in the status line).

### Before / after (390 x 844, Signature)
- Before: `games9_BEFORE_setup_390_signature.png` (base 0c6ecd5: Scoring + Advanced + Games, 12 chips, handicap input
  mixed into Advanced).
- After: `games9_setup_390_signature.png`, `games9_setup_chosen_390_signature.png`, `games9_picker_390_signature.png`,
  `games9_settings_quota_390_signature.png`, `games9_board_quota_390_signature.png`, `games9_board_skins_390_signature.png`,
  `games9_edit_picker_390_signature.png`; 320: `games9_setup_320_signature.png`, `games9_picker_320_signature.png`,
  `games9_settings_nassau_320_signature.png`; 1280: `games9_setup_1280_signature.png`, `games9_picker_1280_signature.png`,
  `games9_settings_nassau_1280_signature.png`; Daylight: `games9_setup_390_daylight.png`, `games9_picker_390_daylight.png`,
  `games9_settings_nassau_390_daylight.png`. Battery Saver not captured (appearance-only; same components).

### Tap counts (from the Start screen, Format row visible)
| Task | Before | After |
|---|---|---|
| Net or Gross | 1 | 1 |
| Stableford | 2 (Advanced, chip) | 2 (More formats, row) |
| Skins / Wolf side game | 2 (Choose games, chip) | 2 (Add side game, row) |
| Quota, Nassau, match play, Vegas with teams, best N of 4 ... | not available | 2 (+ settings only if wanted) |
| See the rules / handicap use of a format | not available | 1 (summary line) |

## 6. Limitations (honest)
- Appendix C source could not be fetched (usga.org 403 through the proxy, 2026-12-18). Unconfirmed figures are flagged
  `confirmed:false` and listed in GAME_CATALOG.md for reviewer verification.
- League season setup and outing scoring assignment still use their own controls (Phase 2; API ready).
- 8 games registered but not playable (team-ball entry, drive counts, putt length, mystery draw missing).
- Net + Gross can no longer both be chosen at creation (single main format); old rounds that have both keep both on
  edit.
- Legacy everyday Net tab uses the full 18-hole handicap on 9-hole rounds; catalog boards play 9-hole rounds off half
  (WHS). Both are shown on a 9-hole catalog round; the legacy tab was not changed (deployed behaviour).
- Legacy Vegas uses `${lo}${hi}` for 10+ scores; catalog Vegas puts the 10+ score first (documented rule). Legacy Vegas
  is kept only as "(classic)".
- The existing stakes / settle-up UI (pre-existing wagering) is untouched; the catalog has points only.
- A forged unplayable `gameId` through `setRules` clears the round's catalog format back to classic Net (never stores
  the forged id). A real client never sends one.
- Tournament / Ryder Cup setup was not changed (Ryder Cup formats kept as they are).

## 7. For review
1. Confirm the `confirmed:false` Appendix C figures (Stableford / Par-Bogey / Max Score 95%, best 1/2/3 of 4
   75/85/100, greensomes / Chapman 60/40).
2. Quota and Chicago use 100% Course Handicap and are labelled "GS2 custom" — owner to accept.
3. Whether to keep the pre-existing stakes / settle-up UI now that the catalog is points only.
4. Removing the "Net and Gross together" creation option (see Limitations).
5. LGSCHED9 to wire `FormatPicker` + `scoreGame` into league event config.

## 8. Defects found during the final runs (fixed) and flaky tests

- **stage_a GPS identity/consent suite broke** (first full run: "Cannot find module .../src/lib/games/catalog").
  Root cause: `worker/GolfRound.ts` now imports `src/lib/games/round.ts`, and that suite loads GolfRound with
  `node --experimental-strip-types`, which needs explicit file extensions. Fix: every relative import inside
  `src/lib/games/` now ends in `.ts` (the convention the worker already uses), and `tsconfig.json` gains
  `"allowImportingTsExtensions": true` (permitted because the SPA config is `noEmit`). Suite: 65 passed, 0 failed.
  After merging dev, CUP9's new `import ... from "./whs"` in `src/lib/cup.ts` (reached via GolfRound -> games ->
  cup) broke the same suite again; `cup.ts` line 16 now imports `"./whs.ts"` (one labelled edit). The stage_a suite
  is the regression guard for this chain.
  `tsc --noEmit` reports no errors in `src/lib/games/` or `src/components/games/`; Round.tsx keeps its 12
  pre-existing errors and Home.tsx's 9 are the existing untyped `fetch().json()` patterns, none on GAMES9 lines.
- **a11y: label-content-name-mismatch on Home** (3 = one per appearance). Root cause: the format summary button and
  side-game chips used an `aria-label` ("Quota rules and settings") that did not contain the visible text. Fix: no
  aria-label; the visible text stays the name and " rules and settings" is appended as `.sr-only` text.
- **Edit round dropped legacy tabs** (found by review, not by a test): an old round with Net + Gross (or Stableford /
  Chicago / Skins tabs) lost the extra tabs on save, and a "(classic)" side game could not be removed. Fixed in
  `payloadFromGames(sel, prev)`; fixtures R9.
- Flaky: `T3 large field 144 (perf)` failed once in the first full run ("2590 applied, 2 refused"; scoring took 275 s
  while the machine load average was 14-22 from parallel workstreams) and passed in the next full run. GAMES9 does not
  touch tournament rounds (catalog keys are ignored for tournament/outing rounds). Recorded as load-induced, not
  root-caused here.
- `ux/hole_parity_test.mjs` hit my own 900 s timeout once under the same load (no assertion failed); rerun with a
  longer timeout: 2099 passed, 0 failed.
- The GAMES9 fixture suite failed once in the first full run only because I edited the fixture file while that run
  was using the earlier bundle; rerun 207/0 (210/0 after the league fixtures).

## 9. Final verification (merged tree: GAMES9 + origin/claude/cool-gates-flb7v7 43a56db)

All bundles rebuilt by the runner.
- `bash run_all_tests.sh`: **7154 passed, 0 failed, 160 suites** (first merged run had 1 failure, stage_a GPS — the
  cup.ts extension issue above; fixed and rerun).
- `ux/games9_app_test.mjs` 75/0 · `ux/b3_entry_test.mjs` 9/0 · `ux/b3_selection_test.mjs` 8/0 · `ux/b6_players_test.mjs`
  30/0 · `ux/owner5b_round_app_test.mjs` 79/0 · `ux/round8_round_home_test.mjs` 167/0 · `ux/hole_parity_test.mjs`
  2099/0 · `ux/desk8_app_test.mjs` 234/0 · `node ux/premium_audit.mjs --gate` 1775/0 · `node a2f_a11y.mjs` 111/0.
  (The ux gates ran before the one-line cup.ts import fix, which changes no runtime behaviour.)
- desk8_app passed every run in this workstream (4 runs); no failure to root-cause from here.

Status: committed in worktree (GAMES9 commits on top of 43a56db; final SHA in the report); not merged/deployed.
