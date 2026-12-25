# PAR9 — Accurate course par and scorecard-first course data (Package 9, Addendum A1–A4, A7 par parts)

Status: see the status line at the end.

## 1. The reported hole

The owner saw this in a Ryder Cup match: **Hole 9, Par 5, card 170 yds, mapped centre 192 yds, unrecorded-score
suggestion 5.**

**Identification.** The 17 production catalog records I could reach were checked, Wanaki and both Legends courses
first. Exactly one card has 170 yds at hole 9: **The Legends at Merrill Hills (c_d33c5b93), White tees.** Its
production hole map (OSM) measures hole 9 tee-to-green as **192 yds**, which is the **Black** tee's card yardage. The
map line starts at the back tee, the same mechanism as the P3 hole 8 finding (White 343 vs map 409, Black 410). Wanaki
hole 9 and the Bristlecone hole 9 rows don't fit 170/192.

**Correct par: 3.** Evidence used:
- Production catalog, read 2026-12-18: hole 9 par 3 on all 7 tee rows (Black 192, White 170 and so on).
- OSM hole 9 `par=3` (saved map, `worker/fixtures/par9/map_merrill_hills.json`).
- Published scorecard via search results. GolfAdvisor/GolfPass "scorecard and layout" shows the front-nine par row
  4,5,4,5,3,4,4,4,3 (= 36, hole 9 par 3). GolfLink lists par 72 and back nine 4,4,3,5,4,4,3,5,4.
  Sources: https://www.golfpass.com/travel-advisor/courses/13905-the-legend-at-merrill-hills/scorecard-and-layout,
  https://golfadvisor.com/courses/13905-the-legend-at-merrill-hills,
  https://golflink.com/golf-courses/wi/waukesha/the-legend-at-merrill-hills
- The legacy seed in the repo root (`worker/seed.ts`): hole 9 par 3.
- **Not reachable:** the course's own website and the golfpass.com scorecard page itself (this sandbox can't resolve
  `www.golfpass.com`; it must be allowed in network settings to fetch the card directly). The par row above comes from
  search-result extracts, not a page I opened. An admin should confirm against the printed card and use **Verify card**.

## 2. Root cause

The par 5 is **not in the catalog**. It is in the owner's Cup's **immutable competition snapshot**. A stale or bad
snapshot got through because three separate gaps lined up:

1. **Unvalidated par edits reached the catalog (pre-P3).** The Home course card allowed per-hole par edits
   (`editPar`, 0..7, no plausibility check), and every everyday round upserted the round's top-level holes back
   into the catalog. One mistaken par edit therefore became the catalog's par until a later card overwrote it. P3
   stopped rounds from rewriting card data. The catalog is correct today, but any Cup snapshot taken in that window
   kept the bad value.
2. **The snapshot gate warned but didn't block.** `courseQA.validateCard` judges a par 5 implausible only under
   165 yds (`YD_RANGE` par 5 lower bound 330 × 0.5), and only as a **warning**. `snapshotInputProblems` rejects errors
   only. A 170-yd par 5 passed. Meanwhile Home's `courseIntegrityReport` (par 5 < 350 flagged) is a separate,
   divergent validator that the competition path never used.
3. **The legacy `course` Cup message had no gate at all.** Older clients (`CourseSearchBox`) set the Cup course
   with no snapshot validation whatsoever.

The snapshot is immutable by design, so the Cup kept showing par 5 after the catalog was right again. Distance has
no say in par, so nothing downstream questioned it. The suggestion "5" is simply the snapshot's par.

Ruled out: hole-number association (hole 9 is the only row with these numbers, and SI 16 matches the card row),
wrong course or layout (the 170 and 192 pair fits only this course), tee association (192 = Black is the **map's**
distance, as expected), and OSM overwriting (OSM says par 3, and OSM never wrote card par in the code path).

**Unknown:** the owner's exact Cup code. I can't read the owner's Cup state, so the snapshot wasn't inspected
directly. The fix below is the audited commissioner correction. A server-side gate now also stops any new snapshot
like it.

## 3. What changed (architecture: the scorecard is authoritative, geometry is positions only)

| Piece | File | What it does |
|---|---|---|
| Scorecard trust validator (pure) | `src/lib/scorecardTrust.ts` | `assessCard` checks placeholder pars, par against distance on the reference (longest full-length) tee (par 3 > 280 / par 4 < 180 / par 5 < 250 = error; softer warn bands), adjacent-hole transposition on any full-length tee row, tee rows out of column order, OCR digit suggestions (3↔5, 5↔6 only when the distance agrees), printed totals, source conflicts, map par tags (evidence only), missing/duplicate holes, SI validity, 9/18/27 holes. Gives `status` verified/consistent/review/invalid, `confidence`, and holes in doubt. Also exports `cardPrecedence`, `competitionParGate`, `officialUse`, `fairwayApplies`, `yardageAlerts`. |
| Catalog precedence | `worker/CourseCatalog.ts` | Geometry sources (osm/map/geometry/crowd) never write par or card yardage. A verified card is never replaced. A card with more par errors or lower confidence is **refused** and kept as a candidate with the reason. Each row gets an audit stamp (`audit` column via in-DO `ALTER TABLE`, no migration). |
| Whole-catalog audit + admin correction | `CourseCatalog.ts` `/auditall`, `/correctcard`; `worker/index.ts` `GET /api/admin/courses/audit`, `POST /api/admin/courses/correct` (admin-key gated) | The audit re-stamps every stored row. A correction requires a reason; it logs who, when, why and evidence plus the before/after version, bumps the version, sets provenance to admin and can optionally verify. |
| Competition snapshot gate | `worker/competition.ts` (`PAR9-GATE` block) | `snapshotInputProblems` refuses a card whose par is in doubt ("Par is in doubt on hole(s) …"). Applies to `addCourse`, `/api/cup/create` (a bad card now seeds no course) and the legacy `course` message (which had no gate before). |
| Audited Cup correction | `worker/courseCorrect.ts`, `CupEvent` `courseCorrect` case | Commissioner only. A reason is required. The stored snapshot is **never** modified: the correction is an overlay (`state.courseCorrections`) with from/to, evidence and computed impact, mirrored to the audit trail. Allowed on a finalized Cup, like score corrections. |
| Overlay everywhere | `src/lib/courseRecon.ts`, `src/lib/cupState.ts` `courseForSession` | Every Cup consumer (hole view, scorecard, hub stats, final, lifecycle) reads the corrected card. `correctionImpact` lists the sessions and matches affected, scores on the hole, likely "tapped par" scores, and match results that would change. |
| Commissioner UI | `src/components/cup/CourseCardCheck.tsx` (Cup › Setup › Course & tees) | "Par in doubt on hole 9" › Review opens a sheet with a visible 44×44 X, Escape and focus restore, and nothing is sent on close. It shows the catalog's current par (only when the catalog isn't in doubt itself), a par 3/4/5 choice, an impact preview, a required reason and optional evidence. Afterwards the line reads "Card corrected · hole 9". Golfers are never interrupted mid-round. |
| Course picker | `src/components/CoursePicker.tsx` | A layout with holes in doubt can't be picked for a match ("queued for course-data review"). Everyday rounds are unaffected. |
| Admin review queue + QA trust panel | `src/components/CourseReviewQueue.tsx` (Home, admin key), `CourseQAPanel.tsx` | The review queue comes from the whole-catalog audit. The panel shows trust status, issues, yardage alerts (map vs card, tolerance max(15 yds, 8%), alert above max(40, 15%)) and the correction log, and has hole/par correction with reason, Save, Save & verify, and Verify card. |
| Fairway | (existing) `HoleMapGL` shows the fairway control only for `par >= 4` | Corrected data flows in, so the corrected par 3 offers no fairway tracking (asserted in the app test). |

Locked snapshots and historical results are never silently rewritten. The upgrade test proves the stored snapshot is
byte-identical after the upgrade and after the correction.

## 4. Automatic retrieval of scorecards (investigation)

Lawful, no-cost options, in order of trust:
1. **Course's own published scorecard** (website or PDF). Authoritative. Not machine-reachable from this sandbox, and
   each club's site differs, so this isn't automatable without a per-site fetch-and-parse step. Registered as the
   admin "evidence" field. The admin attaches the URL and verifies.
2. **Existing provider APIs already contracted** (`GOLF_API` golfcourseapi, `GOLFCORE`): already banked with
   provenance "provider" or "golfcore". PAR9 adds precedence so a worse provider card can't replace a better one.
   Known weakness, recorded and not changed: `courseToHoles` falls back to `par: Number(h.par) || 4`. That is the
   placeholder that produced Pewaukee's 18× par 4. The validator flags it, so it can't reach a competition.
3. **OSM `par` tags:** used as **evidence only** (map-par-conflict), never as a source of par.
4. **Golfer scorecard scan (OCR):** confidence 0.5; the OCR digit-suggestion check is built.

No paid services. Design registered: provider results go through `assessCard` and `cardPrecedence`; anything in
doubt goes to the admin review queue; an admin verifies against the published card and the card is then
write-protected.

## 5. Historical scoring impact

- **Match play results:** depend on gross scores and SI, not par, so a wrong par **doesn't change who won a hole**
  in gross match play. Net match play depends on SI, which the snapshot gate also checks.
- **What a wrong par does change:** the unrecorded-score suggestion (one tap records it), so a golfer who tapped
  "par" on hole 9 recorded 5 instead of 3. `correctionImpact` flags these as `parTapSuspects` (score equals the old
  par) so the commissioner can review them with the existing audited score correction. Scores are never changed
  automatically. It also affects to-par displays, par-type stats and Stableford, which `officialUse` marks blocked or
  flagged while par is in doubt.
- **Everyday rounds:** unaffected by this snapshot. Rounds store their own holes. Since P3 they don't write back to
  the catalog.
- **Leagues and tournaments:** no par-in-doubt gate is integrated yet (limitation below). Their course comes from
  the same catalog, which is correct for this hole.

## 6. Evidence (tests)

| Test | Result |
|---|---|
| `worker/par9_scorecard_test.mjs` (pure validator + fixtures from 17 production cards) | 68 passed, 0 failed |
| `worker/par9_routes_test.mjs` (real worker + DOs; pre-PAR9 production gate → PAR9 on persisted storage) | 26 passed, 0 failed |
| `ux/par9_app_test.mjs` (running app, real SPA + worker, two-phase upgrade) | 48 passed, 0 failed |
| Full suite and gates | see section 8 |

The routes test reproduces the owner's Cup: the pre-PAR9 gate (bundle with the PAR9-GATE block stripped) accepts
hole 9 "par 5, 170 yds", and the hole is scored and locked. On upgrade the snapshot is unchanged. The same card is
refused by `addCourse`, the legacy `course` message and `/api/cup/create`. The commissioner correction applies with
a reason, a non-commissioner is refused, and a finalized Cup still accepts the audited correction. On the catalog
side: a worse provider card is refused, geometry never changes par or yardage, and the admin audit, correction and
verify flow works.

**Screenshots** (`docs/review/par9/`, 390×844 unless noted):
- `hole9_before_par5_390.jpg`: BEFORE. The golfer's hole 9 header reads "Par 5 · 170 yds" (the test env has no mapped
  geometry, so the hole opens in "map this hole" mode). `hole9_before_par5_390_scoring.jpg` shows the score entry after
  Skip: "Hole 9 · Par 5 · SI 16". On a mapped hole the dock's one-tap suggestion is the hole's par (`record par N`),
  which is the owner's "5". Note the setup line in `commissioner_par_in_doubt_390.jpg` even reads "Par 73".
- `commissioner_par_in_doubt_390.jpg`: Setup › Course & tees, "Par in doubt on hole 9".
- `correction_sheet_390.jpg`, `correction_sheet_ready_390.jpg`: the sheet (X, catalog par 3, impact, reason).
- `commissioner_card_corrected_390.jpg` (+ `_daylight_390`, `_battery_390`, `_1280`, `_320`): "Card corrected · hole 9".
- `hole9_after_par3_390.jpg` (+ `_daylight_390`, `_battery_390`, and `_scoring` variants): AFTER. "Par 3 · 170 yds" and
  "Par 3 · SI 16", with no fairway control. In this env no fairway control was offered BEFORE either: stat tracking is
  off for this golfer. On the app side the control appears only for `par >= 4`.

Taps for the commissioner fix: Setup › Course & tees › Review › Par 3 › reason › Apply correction (5 taps + typing).

**Fix made during the full run.** The first full run failed `A1 score-op integrity` ("no fairway on a par 3"). The
placeholder rule (at least n−1 holes par 4) was too broad. The A1 fixture's 17 × par 4 + one par 3 card (no yardages)
was refused at `/api/cup/create`, so that Cup fell back to the demo course. The rule now flags only an **all-par-4**
row (the provider `|| 4` signature), and a regression check was added. A1 then passed 44/0.

## 8. Full suite and gates

Full suite `bash run_all_tests.sh`: **6,624 passed, 0 failed, 152 suites** (baseline 6,528 / 150; +2 PAR9 suites). Running-app gates touching Cup, CoursePicker,
Home, QA panel and hole view all passed 0 failed: cup_hub 101, cup_commish 155, cupstats 148, cupstats2 59,
rshared3_coursepicker 86, p3_course 43, cupops_recovery 125, sv2_correction 46, commish_app 92, owner5_hole 1578,
p3b_course_geometry 39, lgcid_claimmap 13, score_ops_integrity 70, clean8 378, p4_leagues 179, tournament 186,
rshared2_invite 72, rshared2_addgolfers 125, hole_parity 2099, par9_app 48. Also premium_audit --gate 1775/0 and
a2f_a11y 111/0 (0 material violations).

**Flaky / environmental:**
- Several gates first died with `EADDRINUSE`. Other worktrees' agents were running gates on the same fixed ports
  (8931, 8957). They were rerun on private ports (`HP_PORT` / `PA_PORT`; addgolfers from a temporary copy with its
  port changed, then deleted) and passed.
- `T3 large field 144 (perf)` failed once in the full run under heavy machine load (2,331 of 2,592 applied; 261
  refused at about 11 ops/s). Rerun alone it passed 12/0. Not related to PAR9 (no tournament path changed).

## 7. Limitations / For review

- The owner's actual Cup was not inspected (code unknown). The commissioner must open it and apply the correction.
  Cups created after this build can't take such a card.
- The snapshot gate judges the chosen tee's distances (plus placeholder and swap checks). A bad par on a short
  forward tee that is plausible at that length isn't flagged.
- Leagues, tournaments and everyday official-use gating (`officialUse`) aren't wired beyond the Cup and the
  competition course picker. That's the next step.
- Home's `courseIntegrityReport` still duplicates part of the validator. It should be folded into `assessCard`.
- The provider placeholder `par || 4` in `courseToHoles` is unchanged. Its output is flagged and refused, not altered.
- Merrill Hills hole 17 (catalog par 4, OSM and published card par 5) and its SI row (front nine differs from
  GolfAdvisor) are queued for admin review, not changed.
- Catalog audit covers 17 reachable production records, not the whole catalog. Run `GET /api/admin/courses/audit`
  after deploy.
- `www.golfpass.com` must be allowed in network settings to fetch that scorecard page directly.
- Not deployed. Production still runs the pre-PAR9 gate.

For review: the thresholds in `PAR_DIST` (par 3 > 280, par 4 < 180, par 5 < 250 = error), whether `officialUse`
should hard-block to-par results, and whether the commissioner should also be able to correct SI from the sheet
(the server supports it; the UI offers par only).

---
Status: committed in worktree 7f48708 (branch of origin/claude/cool-gates-flb7v7 @0c6ecd5); not merged/deployed.
