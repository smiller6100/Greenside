# GS2 — Consolidated Review 3: owner iPhone feedback, integrity 2, tournaments T2, course intelligence 2, P3

## 1. Reconciliation
| | SHA | Notes |
|---|---|---|
| Production | `6031c64` | promotes dev `8edf83d`; Actions run 49828648937 success (Build + Deploy) — owner: "deploy it so I can test on my phone" |
| Previous production (rollback target) | `02dd0e4` | dev `82ddc77`; run 49799894376 success — the build the owner tested on the iPhone |
| Earlier | `66f18bb`, `94b20ed`, `fcf7044` | |
| Development | `claude/cool-gates-flb7v7` — `8edf83d` + docs commits after it (docs only) | |
Merge trees were verified identical to the tested dev tip before each push. A stray `=======` merge-marker line that had
reached production CSS in `02dd0e4` (it voided one tournament style rule) is removed in `6031c64`.

## 2. Owner complaint → fix (evidence: `docs/review/owner3/`, side-by-side everyday | Cup | tournament)
| Owner said | Fix |
|---|---|
| "Ryder cup still isn't the same as our everyday round. It's a bunch of junk beneath it." | Nothing renders below the map in any format. Cup STATS FOR panel, duplicate putts, fairway n/a, Nassau row removed; Cup putts/fairway live in the same score dock as everyday. Outing long-drive/closest-to-pin moved to a gear-menu sheet. |
| "We don't need a disclaimer either." | Disclaimer removed; a small "Approx. · mapped tee" tag when card and map disagree; detail under gear → About these yardages. |
| "I can only edit a card in Ryder cup on the hole view not the score card itself." | Cup Scorecard tab cells open the shared editor for match players and commissioner; spectators / finalized read-only; finalized commissioner corrections require a reason (server-audited). |
| "Site wide when I enter a score on the score card tab I want to be able to add putts and hit fairway." | One `ScoreEditor` from every editable card: strokes (−/+, quick numbers, Other), putts (−/+, 0–3; blank = unknown), fairway Left / Hit / Right (hidden on par 3), Save & next / Done; team-ball shows no individual stats. Schema: `fir` unchanged + optional `fwMiss: "L"|"R"` (old data reads fine). Historical entry now stores stats too. |
| "Make the hole info more prominent." | Shared header: 32px hole number, "Par 4 · 343 yds", SI with stroke dots, 44px prev/next. |
| "The top is a little too bulky and unorganized." | Cup header ≤80px, two rows: your-side status, holes left, labelled "Cup" score with team colours; golfers row; tap for teams/format/session/course/tee and Nassau. Map starts within 12px of the everyday position (tested). |

## 3. Other workstreams
- **Integrity 2:** league official attribution = verified proof only (`proven || sameName` removed); "It's mine" needs a Worker proof; score conflicts recorded in GolfRound and refused at submission; finalized weeks locked on every path; `ifRev` mandatory for the current client; League DO POSTs serialized; admin "File a round"; one match engine (`leagueMatch` on `matchStatus` + `computeMatch`), better ball and allowances. Cup: recovery codes expire (72h), retired seats can't be re-created via the shared invite, commissioner `seatRotate` for account seats (no UI yet).
- **Tournaments:** parent/child architecture (parent + R1 in GolfRound(code), R2–R4 in GolfRound(code+Rn), sequence-numbered idempotent projections, retry); scoring gate serialized under the write lock on every path; plus handicaps; check-in off/remind/require; shortened rounds/events; History shows tournament name once per round; **T2** multi-round/day/course, cut, playoffs, aggregate board. T3–T5 remain. Design doc §12–13 updated.
- **Course intelligence 2:** consented progress for leagues, Ryder Cup, tournaments and everyday groups (club opt-in + host share); provenance labels (measured / device-reported / score-time / estimated "~"); facility identity; TV numbers never lost while active, exhaustion fallback, key protection (constant-time, rate-limited, never in query/logs); reports with source filters and scoring-by-hole from eligible individual cards.
- **P3:** Hole 8 root cause — everyday rounds rewrote the shared catalog's holes and default tee; now a round never overwrites a course with yardages (stored as a reviewable candidate; verified courses locked). Stored data: Hole 8 Black 410 ≈ map 409 → the map line starts at the back tee and 343 is the White card. Cup commissioner course/layout/tee picker per session with data and map checks; scorecard course identification (no paid lookups) with confirm, attach-later from History, admin course QA panel, safe contribution.

## 4. Final-tip results (dev `8edf83d` = production `6031c64` tree)
- `bash run_all_tests.sh`: **3064 passed, 0 failed, 86 suites**.
- Running-app gates (real backend): hole_parity **476/0** (everyday, outing, tournament, Cup singles/four-ball Nassau/foursomes, finalized Cup, spectator; 375/390/820/1280 × 3 appearances) · cup_hub 101/0 · tournament 185/0 · p4_leagues 177/0 · p5_pace 79/0 · p3_course 43/0 · rshared2_invite 72/0 · live_scorecard 107/0 · hist_entry 77/0 · b5_import 11/0 · b8_import_course 28/0 · rshared3_coursepicker 86/0 · b6_players 30/0 · b4_hole_experience 9/0 · scorecard_visual 84/0 · mybag_dnd_edit 107/0 · gs2_drawer_parity 150/0 · b3_entry 9/0.

## 5. Limitations
- Owner re-test on iPhone needed for everything (H0a–H0e first).
- Dock buttons look 28–32px with ≥44px invisible tap areas (fits one row at 375px).
- Stats screens don't yet show fairway miss left/right (data captured).
- a11y runner (axe) not available in this container; contrast/touch checks are in the parity test.
- Tournaments: T3 (templates, waves, substitutions), T4, T5 not started; cut is field-wide; tests not at 144-golfer scale.
- Leagues: golfers who never opened the round on their phone need admin confirmation; `seatRotate` has no Cup UI yet.
- P3: printed-card reading needs real photos; identification searches the saved catalog only; hole view still measures from the hole line's start, not the chosen tee box (follow-up); real Legends geometry not fetched (sandbox network).
- Course intelligence: GPS hole device-reported; shared rounds give score timing only.

## 6. Rollback
`git revert -m 1 6031c64` on `stage-a-live-course` → `02dd0e4`. That restores the old Cup hole view and the cluttered layout and
re-opens the league name fallback and non-expiring Cup recovery codes, so prefer a forward fix. All new stored fields are additive.
