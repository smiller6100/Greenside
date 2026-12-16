# WS-CUPSTATS: Ryder Cup matches in personal History and Stats, plus Cup completion polish

**Status:** committed in worktree `<sha>` (the follow-up commit fills in this line); not merged or deployed.
**Base:** `origin/claude/cool-gates-flb7v7` @ `effa842`.
**Constraints kept:** no new DO classes, no migrations, no renamed storage keys, no paid services, no emojis.

## 1. What a golfer gets (approved direction)

| Format | History | Stats (fairways, putts, GIR, scoring) | Handicap estimate | Personal bests |
|---|---|---|---|---|
| Singles | yes, one record per match | yes, own ball | **no** | no |
| Four-ball | yes | yes, **own ball only** (a partner's ball is never included) | **no** | no |
| Foursomes | yes, as **participation** ("Team round" plus the match result) | **never** | no | no |
| Scramble | yes, as participation | never | no | no |

- **Only holes actually played and recorded.** A record's `course` lists only the holes on which the match recorded a score. A singles won 4&3 with nothing entered on 16 to 18 has 15 holes. The golfer's scores and stats cover only holes they scored themselves. A picked-up hole in four-ball is part of the match but has no score for that golfer, so nothing is invented and nothing is counted twice.
- **Shared ball is never attributed to one person.** Foursomes and scramble records carry an empty `scores`/`stats`. `history.isIndividualEligible` also fails closed on `foursomes`/`scramble`. `fourball`/`four-ball` were added to the own-ball set; before this, a Cup four-ball would have failed closed as an unknown format.
- **Handicap rule (my choice, documented):** Cup match play is **excluded from the handicap estimate** and **included in performance Stats**.
  - Why: match play has conceded holes and putts, and GS2 doesn't capture a hole-by-hole "most likely score", so it doesn't produce a postable stroke-play score.
  - How: `history.isHandicapExcluded(r)` returns true for `handicapExcluded: true` or any `source: "cup"` (fails closed). `eligibleForHandicap` checks it first.
  - The same score-integrity rule keeps Cup matches out of **stroke-play personal bests** (`highlights.personalBests`).
  - The Stats screen's "avg vs par" and "best round" tiles **do** include Cup own-ball rounds (normalized per 18, as with other partial rounds).
- **In progress.** A match that has started but isn't final shows in History as "In progress" (holes so far) and doesn't count in Stats until it is final.
- **Stopped matches.** A match stopped by finalizing the Cup is final as played ("Stopped · …").
- **Corrections.** An audited commissioner correction turns the record into `lifecycle: "corrected"`. The next export supersedes the earlier copy.

## 2. Design (server-side export → existing record pipeline)

- **`src/lib/cupRecords.ts` (new, pure).** `cupRecordsFor(state, rosterId, rev)` builds the golfer's records. It uses the Cup's own engine (`cupState.matchResultFor`, `matchStatus.fromSide`), so the result text ("Won 4&3", "Halved", "Lost 10&8") matches the Cup board exactly. The Durable Object and the client import the same file.
- **`worker/cupExport.ts` (new).** The read-only export.
  - It resolves the golfer **from the credential only**:
    - Worker-verified account → `acct_<id>`, or
    - seat credential (`ptoken`) → `resolveActor`.
  - It never accepts a target id. It returns 403 without a valid credential and 404 for a verified account that isn't on the roster.
- **`worker/CupEvent.ts`.** One internal-only handler (`https://do/history-export`, `hostname === "do"`) plus its import. Both are tagged `[WS-CUPSTATS]`. Nothing else in the DO changed: the op ledger and the score/stat paths were left to the other workstreams.
- **`worker/index.ts`.** New `POST /api/cup/<code>/history` route.
  - With `x-account-id`: account authentication. A bad secret returns 401.
  - Otherwise: seat credential from the body. A client `acctId` is never forwarded.
  - Responses are `no-store`.
- **Identity:** `history.recordId` = `prod:CUP-<CUP>-<matchId>:<rosterId>`. The roster id is the seat, so all of these resolve to **one** record:
  - the same match fetched again;
  - the same match on another device;
  - the same match fetched by seat credential **and** by account.

  Each export carries `rev` = the server time of the export. A later export supersedes an earlier one through the existing `supersedes()` rule (authority first, then revision). `dedupeRecords` and `mergeRecords` are unchanged and do the de-duplication.
- **Client, `src/lib/cupHistory.ts` (new).**
  - `refreshCupRecords()` exports every Cup in `gs:cups`, by seat credential and/or account.
  - Records are stored in their **own key** `gs:cuprec`, never in `gs:rounds`. `gs:rounds` is the account-upload set, and uploading a Cup projection would re-file it as a casual round.
  - Each successful export **replaces** that golfer's records for that Cup.
  - Account isolation follows the `gs:rounds` rule: `acct` tag, `isolateForAccount` / `guestRoundsOnly`.
  - A response that lands after an account switch is discarded.
  - Hide is stored by identity in `gs:cuprec:hidden`, so a re-export can't bring a hidden match back.
- **Wiring (minimal):**
  - `handicap.ts` `loadRawRounds()` returns `withCupRecords(gs:rounds)` and refreshes on mount. This hook feeds both Stats and Account.
  - `History.tsx` reads `withCupRecords(...)`, refreshes on mount, hides through `hideCupRecord`, titles a Cup card by the Cup, shows format and result chips, and its review uses `CupRecordDetail`.
    - Own ball: the match card plus the golfer's own scorecard, with no standings board.
    - Shared ball: the match card and a participation note.
    - The review button is "Open the Cup", never a casual-round "Resume".
  - Stats' format filter gains **Ryder Cup** (`personalStats.KindKey`).

### Test gate (owner acceptance before release)
The codebase gates on **deployment env vars** (`COURSE_MGMT`, `TEST_MODE`); it has no client feature-flag system, so I followed that pattern.

- The export route is enabled only when the deployment binds **`CUP_HISTORY="on"`**, or under the `TEST_MODE="1"` harness. Otherwise it answers `404 {error:"disabled"}`.
- Production binds neither (`keep_vars` preserves dashboard vars, and `TEST_MODE` must stay absent), so **it is off in production until the owner sets `CUP_HISTORY=on`**.
- When the route is disabled the client clears `gs:cuprec` and shows nothing new. Copy that promises "goes into your Stats" (the match-complete sheet) only appears once the server has actually exported for this device.
- The tests bind `CUP_HISTORY: "on"`. `ws_cupstats_test` also proves the route is off without it.

## 3. Cup workflow polish
- **Match complete** (`components/cup/CupFinal.tsx` `MatchComplete`): a one-time sheet that opens at the **moment** the golfer's own match ends while they are in it.
  - It shows the result in their words ("Won 4&3") and "15 of 18 holes — closed out early".
  - It shows their own-ball holes, putts and fairways, and states where the match counts.
  - Actions: **Back to the Cup** (primary) or **Match scorecard**.
  - It waits while the score editor is open, so a clinching "Save & next" doesn't stack two dialogs.
  - It never opens over an already-final match: reviewing a match, a finalized Cup or another device.
- **Cup final** (`CupFinalSummary` in the hub): shown once every match is final or the Cup is finalized, to **everyone**: golfers, captains, the commissioner and spectators.
  - It shows the result line, each session's score and the top points earners (W–L–H and points).
  - Seated golfers with exported records also get "Your matches are in your History".
  - The golfer's own record stays in the existing action card and isn't repeated here.
  - Before the commissioner's lock it reads "awaiting the commissioner's final lock".
- **Commissioner match setup** (`components/cup/PairingRow.tsx`): each pairing row shows team colours, first names with handicaps (frozen handicaps once played), a "team ball" tag and live status ("Not started" / "Eagles 2 UP · thru 7" / "Eagles won 4&3").
  - The remove control stays on the same line and only appears while nothing is scored.
  - Each session has a line such as "2 matches · 2 pts in play", plus "Not yet paired: …" names. The existing "Everyone is paired" / "N left" line is kept.
- `RoundSnapshot` gains an optional `board={false}`. The default is unchanged for every other caller.
- Cup.tsx edits are three lines plus two imports, all labelled `WS-CUPSTATS`.
- CSS is in one delimited block at the end of `styles.css`.
  - Text uses appearance tokens (`--ink`, `--mut`, `--over-text`, `--gold-text`).
  - Contrast was measured at ≥ 4.5:1 in the running app (Signature and Daylight).

## 4. Tests
| Suite | Result |
|---|---|
| `worker/ws_cupstats_test.mjs` (new, in `run_all_tests.sh`, with bundle `worker/_cupstats_entry.ts`) | **59 / 0** |
| `ux/cupstats_app_test.mjs` (new running-app gate; `SHOTS=1` writes this folder) | **137 / 0** |
| `bash run_all_tests.sh` | **3814 passed / 0 failed**, 102 suites (baseline 3755 / 101; +59 from the new suite) |
| Gates on the final build: `ux/stats_fairway_test` 41/0 · `ux/hist_entry_app_test` 77/0 · `ux/cup_hub_test` 101/0 · `ux/cup_commish_test` 155/0 · `ux/hole_parity_test` 2099/0 | **all green** |

What `ws_cupstats_test` covers:
- **Singles:** won 4&3, 15 holes, nothing on 16 to 18, own ball only. Putts and the fairway hit / L / R / unknown tally come through the real `roundMetrics`.
- **Four-ball:** a picked-up hole has no score; the partner's scores and stats are never included.
- **Foursomes:** no scores or stats; not eligible for Stats; shown in History.
- **Handicap:** excluded, including a complete 18-hole Cup singles, while the same card as a casual round is eligible. Personal bests are excluded too.
- **Repeated fetch:** the revision rises and the records dedupe to one per match.
- **Account vs seat:** identical identities.
- **Privacy:**
  - another golfer's credential returns only their own records;
  - client-supplied `id` / `me` / `acctId` are ignored;
  - a forged `acctId` gets 403;
  - a bad, empty or admin token gets 403;
  - a wrong account secret gets 401;
  - a signed-in non-roster golfer gets 404;
  - a credential from another Cup gets 403;
  - the internal DO path is unreachable publicly.
- **Lifecycle:** an in-progress match is in History but not Stats; an audited correction is "corrected" and supersedes; a stopped match is final as played.
- **Gate:** the route is off without `CUP_HISTORY`.
- **Static:** the CupEvent edit is limited to the handler, and the export never writes.

What `cupstats_app_test` covers (real SPA, worker and live socket):
- Commissioner pairing rows and the session line.
- The match-complete sheet appears live when hole 15 clinches 4&3, then never again; it doesn't appear over the already-final foursomes.
- History has exactly 2 Cup cards after two reloads. `gs:rounds` stays empty.
- Singles review: Won 4&3, 15 of 18 holes, her scorecard, no standings board, "Open the Cup".
- Foursomes: Team round / Halved, participation only, no scorecard.
- **Stats:** hit 2 / left 1 / right 1 / unknown 1, n=5, 1 round, 31 putts per round. The foursomes contributes nothing. Ryder Cup appears in the filter.
- The final summary is seen by Ann (with the History link) and by a spectator (without it). The link opens History.
- No page errors, no horizontal overflow, contrast ≥ 4.5:1 throughout.

No existing assertion was changed.

**hole_parity note.** Two earlier full runs on an intermediate build each failed 3 assertions, all in "WS-A2 fill outing 844x390" (map missing, `Invalid LngLat (NaN, …)`).
- The same sweep run in isolation on that build passed (117/0).
- The final build passes the whole suite (2099/0), matching baseline `effa842`.
- None of this slice touches `Round.tsx` or the outing map.
- So this looks like a timing flake in the landscape map fill under load, not a regression. It's recorded here in case it recurs.

## 5. Limitations
- **Played date** = the session's start time (the commissioner's "Start session"), else the Cup's creation time. The Cup stores no per-score timestamps, and adding them would mean touching the score path, which belongs to another workstream.
- **Refresh timing.** Records refresh when History, Stats or Account (the shared hook) opens, when a match completes, and when the Cup final summary shows. There is no push. A guest's Cup is found through `gs:cups` and its seat credential on this device. A Cup this device never joined arrives only through the account route, once it is in the account's cup list.
- **Home "My rounds"** reads `gs:rounds` only, so Cup matches appear in History and Stats but not in the Home recent-rounds strip.
- **Revision clock.** Each export's `rev` is the server clock, so every refresh rewrites the stored copies (harmless; it is the authoritative state).
- **Hidden rounds.** Hiding is per device (`gs:cuprec:hidden`) and isn't synced to the account, unlike a hidden `gs:rounds` record that syncs.
- **Top points list** credits a side's points to each golfer on it, the usual Ryder Cup convention. It doesn't break ties beyond wins and losses.
- Battery Saver screenshots weren't captured. Battery uses the same tokens.
