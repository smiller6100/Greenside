# Workstream H — Stats/History fairway experience, accessibility, QA process

**Status: merged into dev at `08320c4`; not deployed.** (Workstream commit `e0e0250`. Reconciled by WS-LG against git ancestry; production remains `0c42f26`.)
Base: `origin/claude/cool-gates-flb7v7` @ `914a02f`. No new DO classes, no migrations, no paid services, no emojis.

## 1. Stats: the fairway experience
- New pure module `src/lib/personalStats.ts` (per-round metrics, the fairway rule, filters). `Stats.tsx` keeps
  its layout but now reads from it; the per-round metrics moved there unchanged, apart from the fairway tally and
  the date, which is now the shared played date (`playedAtOf`) and no longer `endedAt || savedAt`.
- **Off the tee** section: fairways hit %, a stacked strip, and four result cards: Hit / Missed left / Missed
  right / **Missed, side unknown**. Each card shows a count and a percentage.
  - Denominator = par 4/5 holes where a fairway result was recorded. Par 3s are never counted, even when a
    stray `fir` value is stored on one.
  - A recorded miss with no side (`fir:false`, no `fwMiss`, which is the wire value `false`) is counted as
    "Missed, side unknown". Nothing recorded (no `fir`) is **not recorded**: it is reported as "N not recorded
    (not counted)" and is never treated as a miss. Read through `lib/fairway.fairwayOf`, so it stays compatible
    with the wire format (true | false | "L" | "R" | null). A wire "L"/"R" echo is tolerated.
  - Sample counts: "n=22 par 4/5 holes with a fairway result · 4 rounds · 6 not recorded (not counted) · par 3s
    excluded", plus a small-sample note under 20 holes. A miss tendency is shown only when there are 3 or more
    misses with a recorded side and one side has at least 1.5 times the other.
  - When there are no fairway results at all, the section says so and states how many scored par 4/5 holes have
    no result. It never shows fabricated 0% cards.
- **Filters** (performance figures only): Dates (all / 30 / 90 days / 12 months), Format (Casual / Imported /
  League / Outing / Tournament, offered only when there is data), Course (eligible courses only). A sample line
  sits above the tiles: "n=4 rounds · 36 holes · …". When no rounds match, a clear state offers "Show all rounds".
  The handicap estimate and personal bests are never filtered.
- Cup `golfStats.holeStats` now reads fairways through the same `fairwayOf` rule, so the two can't disagree.

## 2. One personal record per played round (identity)
- `history.dedupeRecords`: one record per `env:code:participant`. It uses the same winner rule as the sync merge
  (authority first, then revision), keeps the original order and has no cap. It now sits in front of
  `historyForDisplay`, `eligibleForIndividualStats`, `eligibleForGrossStats` and `eligibleForHandicapInput`.
  `mergeRecords` shares the rule through `supersedes()`.
- Verified with a round that is both an everyday round and league-linked. It is stored twice: the local casual
  copy and the authoritative league copy (`rev`, finalized, association `LG1`). Result: **one** History card
  (the league record), **one** Stats round and **one** handicap differential. Team-ball rounds (scramble,
  foursomes) are excluded from individual stats, and so are provisional, test-env and hidden rounds. Different
  participants on the same round code stay separate records.
- Sources: live everyday rounds, imports (`source:"import"`), league-linked rounds and official tournament rounds
  all reach Stats through the one eligibility gate. History also now labels imports **Imported** (they read
  "Casual" before) and gives them a filter chip.

## 3. History titles in Signature (contrast)
History cards had hard-coded dark ink (`#11231a`, `#5a6b61`) on `var(--card)`. On Signature's fairway-green card,
the tournament titles and scores were unreadable (axe: 20 contrast nodes on History, Signature). All History
and Stats text now uses appearance tokens. The running-app test measures the computed contrast of titles,
scores and meta text in all three appearances and requires at least 4.5:1.

## 4. Accessibility runner (restored and extended)
- `axe-core` is now a devDependency (`npm i -D axe-core`, ^4.14.1). `a2f_a11y.mjs` resolves it from
  `node_modules` and falls back to the old `/tmp/qrtools` path. It also proxies WebSockets, so live screens render.
- Coverage: the original seven registration/scoring-pass screens, plus **home, hole view, scorecard (full
  card), Cup hub, tournament hub, league, stats, history and settings (Profile)** in Signature, Daylight and
  Battery Saver, plus spot checks at 1280 px. It also has focus-restoration checks (section 3 of the runner).
  `A11Y_SHOTS=<dir>` writes a screenshot of every audited screen.
- **Before** (`914a02f` built with the same runner): 18 passed, 29 failed, **42 material (serious/critical)
  violations**. Focus restoration failed for the score editor, the Cup invite sheet, the Stats index editor and
  the History round review.
- **After**: **47 passed, 0 failed, 0 material violations, 0 minor**. Focus restoration passes 5 of 5.
- Real fixes:
  - **Names.** Back buttons had no accessible name on 17 screens, and the hole view's previous/next buttons had
    none either; all are named now. The score-status dot gets `role="img"`. The empty ScorePad name now
    contains its visible text ("4, Sam: tap to log par"). The tournament roster row now uses visible text plus a
    visually hidden "Manage" in place of a mismatched `aria-label`. History filter chips get `aria-pressed`.
  - **Contrast.** New text-safe tokens `--over-text` and `--gold-text` per appearance: `--over`/`--even` are
    fill colours and only reach 3.9:1 as small text on the Signature card. They are used for:
    - over-par figures, danger links, the in-progress pill and the small-sample note;
    - signup and registration panels (hard-coded near-white panels under Signature's light text);
    - scoring-assignment pool and tabs, group check-in eyebrow and "you" tag, Profile build line;
    - Daylight segmented-control labels;
    - the hole-map green tag (white on `#1f8a4c` was 4.37:1, now on `#187040`).
  - **Focus restoration.**
    - Cup invite sheet: returns focus to its opener.
    - Score editor: falls back to the same card cell by a stable `data-cell` key when the cell re-rendered
      while the editor was open (before, focus fell to `<body>`).
    - Stats index editor: Save, Cancel and Escape return focus to its trigger. Enter saves.
    - History: opening a round moves focus to its heading, and Back returns focus to that round's card.

## 5. QA process: merge-marker guard
`scripts/check_merge_markers.sh` scans every tracked text source under `greenside/` (code, css, html, md, json,
yml, sh) for lines that are exactly a conflict marker (`<<<<<<< `, `=======`, `>>>>>>> `, `||||||| `). It skips
binaries. Verified against a probe file containing markers: exit 1 and file:line output. It is the **first**
suite in `run_all_tests.sh`, and `.github/workflows/deploy.yml` runs it as a step **before Build**. The rest of
the workflow is unchanged. `.gitignore` gains `*_bundle.mjs`, so a new bundle can never be committed by accident.

## 6. Notes reconciliation
Status lines were corrected against git ancestry of each promotion merge and `docs/GS2_DEPLOY_ROLLBACK.md`:
| Notes | Deployed first in production | Dev SHA | Run |
|---|---|---|---|
| cup, hole, leagues/INTEGRITY, pace/INTEL, tournament/NOTES | `02dd0e4` | `82ddc77` | 49799894376 |
| integrity2, owner3, p3, tournament/NOTES2 | `6031c64` | `8edf83d` | 49828648937 |
| owner4 | `0c42f26` | `8a51f87` | 49841288988 |

Each file now has a dated "Deployment status" line. Stale lines such as "not pushed / not deployed" were
rewritten as "when written … since deployed". The rollback doc's "previous production" row (now `6031c64`), the
history-table order and the rollback step (`git revert -m 1 0c42f26`) were corrected too.

## 7. Tests
| Suite | Result |
|---|---|
| `bash run_all_tests.sh` (incl. merge-marker guard first + new `worker/ws_h_stats_test.mjs`) | **3096 passed, 0 failed, 88 suites** (baseline 3064/86) |
| `worker/ws_h_stats_test.mjs` (pure pipeline: fairway rule, dedupe, eligibility, handicap inputs, filters) | 31 / 0 |
| `ux/stats_fairway_test.mjs` (running app; `SHOTS=1` writes this folder) | 41 / 0 |
| `node a2f_a11y.mjs` | 47 / 0, 0 material |
| Regression: `ux/b7_history_nav_test`, `ux/b2_history_journey_test`, `ux/tournament_test`, `ux/live_scorecard_app_test`, `ux/hole_parity_test` | 20/0, 15/0, 185/0, 107/0, 820/0 |

## 8. Screenshots (this folder)
Stats and History at 390x844 and 1280, in Signature, Daylight and Battery Saver, plus close-ups of the fairway
section at 390 in each appearance.

## 9. Known limitations / deferred
- **Ryder Cup matches are not in personal History/Stats.** Cup play is stored in the CupEvent DO and shown in
  the Cup's own "My Cup Stats", which now uses the same fairway rule. Feeding Cup matches into personal Stats
  needs a Cup projection into the account history, a server-side design decision, so it is not done here.
  Singles/four-ball would count as own-ball and foursomes as team ball.
- The Stats format filter uses the record's source. An everyday round filed to a league appears under
  **League** once the league-associated server copy reaches the device; before that sync it appears under Casual.
  It is one record either way.
- The hole view was audited with the map unavailable (satellite and tile hosts are blocked in this sandbox), so
  map overlays other than the green tag were not axe-scanned.
- The `--over-text` / `--gold-text` tokens are used only where violations were found; other screens still use
  `--over` as text where it passed.
