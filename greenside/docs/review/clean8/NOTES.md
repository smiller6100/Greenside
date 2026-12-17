# CLEAN8 (Package 8, memo §8 + §11): golfer-side redundancy cleanup

**Status: committed in worktree (SHA in the commit that carries this file; see the final report); not merged/deployed.**
Base: `origin/claude/cool-gates-flb7v7` @ `75da8c4`.
- No new DO classes, no migrations, no renamed keys, no paid services, no emojis.
- `CUP_HISTORY` and `STORE_JOURNAL` stay off.
- No worker change. Everything is SPA presentation plus one additive field on the shared handicap hook.
- **Forward-safe:** old clients keep working against the same API, and no stored data changes shape.

## What changed

| # | Redundancy (memo §8 / PREMIUM_AUDIT §2) | Change | Files |
|---|---|---|---|
| 1 | **Stats showed the round count three times:** the sample line "4 rounds · 36 holes", a "4 ROUNDS" tile, and the fairway note "…across 4 rounds". | The count is shown once, in the sample line, which also carries the filter and exclusions. The "rounds" tile is gone; three tiles remain. The fairway note keeps its own denominator ("Based on 21 tee shots…") but no longer repeats the round count. | `src/screens/Stats.tsx`, CSS |
| 2 | **Stats footer said "Saved on this device" to every golfer**, including signed-in golfers whose rounds sync. | New pure `lib/dataSource.ts` `dataSourceNote()` gives one of four messages: guest "Saved on this device only. Sign in to keep your rounds on every device."; signed in "Syncing with your account…"; "Synced with your account." (plus "N earlier rounds are on this device only." for unassociated guest rounds); or, when the account can't be reached, "Showing the rounds on this device. Your account couldn't be reached…". The hook `useHandicap` exposes `syncOk` (additive; `syncDown()` returns null on failure). | `src/lib/dataSource.ts` (new), `src/lib/handicap.ts` (labelled), `Stats.tsx` |
| 3 | **Ryder Cup hub after the matches repeated the result and score three times:** banner "Eagles win the Cup 2½–½", the big board 2½ / ½, and the final card "Eagles win 2½–½". The final card also repeated each session's score, which the session strip shows. | One summary: the board, with the banner stating the result and the big numbers giving the score. One details card: "Final results · Locked by the commissioner" (or "Awaiting the commissioner's final lock"), Top points, and the History link. Per-session results stay on the session strip only. The golfer's own record is still shown once, in their action card. | `CupScoreboard.tsx`, `CupFinal.tsx` |
| 4 | **"Sunday Singles" session card plus the Matches list showed the same session twice on a phone**, and the single half-width chip left an empty column. | A one-session Cup has no session strip; the Matches session head names the session once. With two or more sessions the strip remains as the switcher. The session head no longer repeats a format that the session name already says: "Foursomes · Foursomes · Alternate shot" becomes "Foursomes · Alternate shot · one ball per side". | `CupHub.tsx` |
| 5 | **Cup sharing had several entries:** a code-only "share" icon, the commissioner's header "Invite golfers" icon (a second door to Setup › Players & teams › Invite golfers), and a "Cup code … share it" footer. | There is now one header **Share** entry for every role. The commissioner gets the existing sheet, retitled **Invite & share**, with the invite routes (in-app, Text, Email, QR, Copy, Reset) plus a **Share the board (watch only)** section and the Cup code. Golfers and spectators get **Share this Cup**: the board link (Text / Copy link / More), the Cup code with Copy code, and one line saying joining is by the commissioner's invitation. The footer is removed. The Setup › Players & teams "Invite golfers" button stays: it is the in-context step, and it opens the same sheet. | `src/components/cup/CupShare.tsx` (new), `Cup.tsx` (labelled) |
| 6 | **The Cup hub "Lost or new phone?" hint duplicated the per-golfer device buttons.** | The hint is replaced by one **Seats & devices** row ("lost or new phone"). Seats & devices already leads with "Lost or new phone? Issue a new seat — the old device stops scoring at once." The per-golfer device buttons are now 44 px targets; they were 30 px. | `CupHub.tsx`, CSS |
| 7 | **Leagues: "Remove from my leagues" sat under every tab.** | It moved to a **Your membership** card at the end of the league's Roster tab. Removal now uses an inline confirmation (Remove / Keep) that says what happens. An admin-key device gets a warning that it loses admin access; account commissioners are told they stay commissioners; members are told results stay and they can rejoin with the code. | `Leagues.tsx` (labelled) |
| 8 | **Version shown twice:** the drawer had "GS2 · Green Side Strokes v168" and every Account subpage had "Build …". | It now appears once, on the Settings (Account) landing and the guest sign-in page that serves as Settings: "GS2 · Green Side Strokes v168 · build …". The version constant moved to `lib/appVersion.ts`. | `appVersion.ts` (new), `Profile.tsx`, `Home.tsx` (2 lines, labelled) |
| 9 | **Account showed the device-round import notice twice** (alert + "4" badge). | The alert stays and opens Privacy & data. The badge is gone. | `Profile.tsx` |
| 10 | **Drawer History count badge ("6") was not actionable.** | Removed. Rounds awaiting account association are already flagged in Settings (#9). `roundsCount` is now optional and unused, so Home.tsx needs no change. | `GolferNav.tsx` |
| 11 | Clutter seen while doing the above. | An empty league roster no longer shows its column header or the index legend paragraph: no rows, nothing to explain. | `Leagues.tsx` |

**Terminology and grammar on these screens:**
- New and changed copy uses sentence case: "Seats & devices", "Invite & share", "Share this Cup", "Your membership", "Final results".
- Every count it adds is pluralized: "1 earlier round is…", "4 earlier rounds are…".
- "Ryder Cup" is the format/product name (menu, History badge, Stats filter). Inside an event the app says "the Cup" ("Cup setup", "Cup chat", "Cup code", "Share this Cup"). This was already consistent; no change.

## §11 check (no behaviour change; assertions added)
`worker/clean8_test.mjs` (new, 18/0) runs through the app's own modules:
- **Unrecorded fairways are never misses.** No `fir` and the wire "clear" (`fir:null`) count as "not recorded", never as a recorded miss. A round with no fairway entries has zero opportunities and zero misses. Par 3s are excluded.
- **Team ball is never individual.** Scramble, foursomes, alternate shot and unknown formats are never individually eligible.
- **No handicap contribution.** Cup singles and four-ball records are excluded from the handicap.
- **Cup own-ball tally.** A fairway counts only on a hole with a gross.
- **Flags stay off.** `wrangler.jsonc` does not turn on `CUP_HISTORY` or `STORE_JOURNAL`.
- **Footer note.** It also covers `dataSourceNote` in all four states, including singular and plural.

The existing STATS-CI / CUPSTATS / CUPSTATS2 suites still pass unchanged: hit / L / R / unknown rows, opportunities and samples, filters, most-common-miss threshold, concessions, pickups, shortened matches, corrections, deleted matches, and no duplicates.

## Tests
| Suite | Result |
|---|---|
| `ux/clean8_app_test.mjs` (new; real worker + built SPA + live Cup socket; 390 signature/daylight/battery, 320, 1280, 390 @ 1.3x text; contrast ≥ 4.5:1 on every new text; 44 px targets) | **378 / 0** |
| `worker/clean8_test.mjs` (new; registered in `run_all_tests.sh`, bundle `clean8_bundle.mjs`) | **18 / 0** |
| cup_hub 101/0 · cup_commish 155/0 · cupstats_app 148/0 · cupstats2_app 59/0 · commish_app 92/0 · stats_fairway 57/0 · p4_leagues 179/0 · b9_account_friends 26/0 · b3_account_sync 9/0 · b7_history_nav 20/0 · gs2_drawer_overlay 72/0 · gs2_drawer_parity 150/0 · rshared2_invite 72/0 · rshared2_addgolfers 125/0 · intelnav_app 77/0 · a2f_a11y 111/0 | all 0 failed |
| `node ux/premium_audit.mjs --gate` (PA_PORT=8977; 8931 was held by another agent) | **1775 / 0** |
| `bash run_all_tests.sh` | **6016 passed / 0 failed, 141 suites** (baseline 5997 / 140; +18 new CLEAN8 suite, +1 elsewhere on this base) |

**Failure injection (app test):**
- Signed in with the account API aborted, the Stats footer says the account couldn't be reached and never claims "Synced".
- With the sync in flight it says "Syncing", never "Saved on this device" (unit test).
- Removing a league: Keep cancels and the league stays; Remove takes it off this device.
- Share sheet: Escape closes it; Copy link puts the board URL on the clipboard and confirms "Copied".

**Assertions corrected.** Each one validated the redundancy this workstream removes:
- `stats_fairway_test`: "fairway sample spans … across 4 rounds" became "fairway note does not repeat the round count". The "4 rounds, league-linked round counted once" proof is still asserted on the sample line.
- `cupstats_app_test`:
  - The round count is read from the sample line, not a "1 rounds" tile.
  - "final: Eagles win 2½–½, each session listed" now finds the result on the board and the sessions on the strip, and asserts the card does not repeat the result.
  - Dropped the contrast probe on the removed `.cupfin-sess`.
- `cupstats2_app_test`:
  - The Stats round count comes from the sample line.
  - The final result is read from the board.
- `rshared2_invite_test`: "header Invite button opens the SAME sheet" now uses the header **Share** button (same sheet, same link).
- `a2f_a11y`: the Cup invite sheet focus check opens it from the header Share button.

## Screenshots: `docs/review/clean8/before/` vs `after/`
- **How they were made:** the same seeded data and script (`ux/clean8_app_test.mjs`). The "before" set used the base build (`MODE=before DIST=<base dist>`); steps that need the new UI are skipped there.
- **Viewports:** each surface at 390 signature / daylight / battery, 320, 1280 daylight, and 390 @ 1.3x text.
- **Surfaces:**
  - `stats_guest_*`, `stats_signedin_synced_*`, `stats_signedin_offline_*`;
  - `cup_final_golfer_*`, `cup_share_golfer_*`;
  - `cup_one_session_*`, `cup_teams_commish_*`, `cup_seats_*`, `cup_share_commish_*`;
  - `league_standings_*`, `league_membership_confirm_*`;
  - `account_landing_*`;
  - `drawer_*`.

**Render time** (navigation to meaningful content, warm local build, median / max over the 6 combos, on a shared, loaded machine):
- Stats 178 / 206 ms
- Cup hub (final) 238 / 287 ms
- Cup hub (commissioner) 175 / 239 ms
- League open 90 / 100 ms
- Account 135 / 162 ms

None of these is over ~300 ms. Earlier runs under heavier parallel load reached 300–580 ms; numbers vary with machine load.

## For review (seen, not changed: outside this slice or an owner decision)
1. **"1 tournaments".**
   - `CourseMgmt.tsx:488` prints `${n} tournaments · ${n} leagues · ${n} Cups` without pluralization. This is DESK8's file; it is a one-line fix with a `plural()` helper.
   - `Tournament.tsx:208` can print "1 rounds" for a multi-round event with one remaining round (Tournament.tsx hotspot).
2. **Cup points semantics differ between two displays.**
   - "Top points" shares a pairs match's point between partners (½ each, CUPSTATS2).
   - The action card "You went … · N points for Eagles" and the You tab credit the full match point, which is the official Ryder Cup convention.
   - A golfer in a four-ball can therefore see 3 in one place and 2 in another. Owner decision: pick one rule.
   - A halved foursomes credits ¼ each in Top points, which `formatPoints` rounds to ½.
3. **Match cards in a session list repeat the session's format** ("Foursomes" on every card under "Foursomes"). This is the shared `MatchCard`; left as is.
4. **The commissioner's "Join this Cup — Playing too?" card** appears at the top of the commissioner's hub. DESK8 owns that prompt.
5. **Leagues has the same share pattern as the Cup did.** A header icon labelled "Share league code" opens a sheet titled "Invite golfers". It could take the Cup's role-aware treatment.
6. **Stats as a guest has two sign-in mentions:** the index card ("Sign in to save your index across devices") and the footer. They are different subjects; low priority.
7. **Personal information repeats the @username** shown in the landing header (PREMIUM_AUDIT §2 #8). Intentional (login vs display name).
8. **Dead CSS left in place:** `.cuph-hint`, `.cup-code-foot`, `.cupfin-sess`, `.dn-n`, `.drawer-ver`, `.pf-link-badge`. It is harmless and avoids edits deep in `styles.css` while other agents edit it.
9. **Owned by other agents:** the import entry points ("Scan a scorecard" vs "Import"; ROUND8), Course Management exits and dashboards (DESK8), and Home navigation (ROUND8).

## Limitations
- `syncOk` reflects the most recent `syncDown()` of the Stats screen. If another sync starts later on the same page (rare), the earlier one returns null and the footer would briefly say the account couldn't be reached until the next visit.
- The "N earlier rounds on this device only" count is the unassociated guest casual rounds, the same set Settings › Privacy & data offers to add. Other device-only records (for example a Cup seat's guest records) are not counted.
- Physical iPhone/PWA acceptance of these screens is outstanding; emulation is not physical acceptance.
