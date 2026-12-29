# Production stabilization register

Defects in the LIVE release, kept apart from feature work so that each fix can be released on its own. Last
full release and live now: `9d89e81` (Package 16 Phase B, second part, 2026-12-29 19:12 UTC). S1 to S10 are in it. A fix goes live only on the
owner's explicit authorization. A critical fix is cut out as its own small release on top of `9d89e81`.

| # | Found | What is wrong in production | Severity | Fix | Can go alone |
|---|---|---|---|---|---|
| S1 | 2026-12-28, building Course Intelligence | A club's Reports, "Scoring by hole", averages the scores of rounds that golfers shared for **pace only** (and of club Ryder Cup and unfinished league rounds). The share screen says "Never names, scores or locations." Averages only: no name, no single score, no round is shown | **Privacy** | Development: those rounds no longer reach any score figure (`worker/index.ts`, `/reports`). Proof: `worker/p16_intel_test.mjs` R2 | **Released alone** on the owner's authorization, 2026-12-28: `fab7f60` on top of `bb26492`, with its own test (`worker/s1_pace_scores_test.mjs`: fails on the version before, passes with the fix). GitHub stopped the first two attempts for two tests that relied on the speed of its machine (`ux/p15_golf_app_test.mjs`, `ux/test_site_own_app_test.mjs`); each cause was reproduced and both tests are corrected on development |
| S2 | 2026-12-28, building the round report | A round opened from its own address (`#/history/<code>`) could close by itself, or open again after Back or a refresh | Minor | Development: `src/screens/History.tsx`, which also opens a link to a round just looked at (seen on development only). Proof: `ux/p16_report_app_test.mjs` | **Live** in `38b5b68` |
| S3 | 2026-12-28, reviewing shot tracking for Phase B | Club distances from tracked shots are read from every golfer who used that phone, and stay on that phone. On a shared phone, one golfer's shots count in another's Stats | Medium | Development (Phase B, step B1): shots belong to the signed-in golfer and follow their account; nothing else on the phone is counted (`src/lib/shotStore.ts`, `worker/shots.ts`). The released build shows 127 from two golfers' shots, this one 152. Proof: `worker/p16b_shots_test.mjs` 2 and `ux/p16_shots_app_test.mjs` C. | **Live** in `340eaa9` |
| S4 | 2026-12-28, a GitHub test run | A correction made **without signal** that lowers strokes and putts together could be sent in the wrong order when both were saved in the same thousandth of a second. The round then refused the strokes and listed them for the golfer to settle. **Nothing was lost or silently wrong,** but the golfer had to fix it by hand | Scoring, rare | Development: `src/lib/outbox.ts`; a held change is always later than those before it, whatever the clock says. Proof: `worker/b1_outbox_test.mjs` 12 and `ux/sv2_correction_app_test.mjs` E5 and E6, where the tie is now certain | **Live** in `38b5b68` |
| S5 | 2026-12-28, Phase A review | **Stats** counts a round without a course record as a round at the one catalog course that has the same name, even when it was played at another course of that name | Statistics | Development: name **and** town must match (`src/lib/personalStats.ts`). Proof: `worker/ws_h_stats_test.mjs` A | **Live** in `38b5b68` |
| S6 | 2026-12-28, Phase A review | A league week on **one named nine** of a course whose nines are all numbered 1 to 9 could not be started: "tee-card-mismatch". Nothing was scored wrongly; it did not start | Leagues, rare | Development: the week keeps the nine it was picked with (`src/lib/leagueCore.ts`, `worker/leagueStart.ts`). Proof: `worker/p16_intel_test.mjs` R9 | **Live** in `38b5b68` |
| S7 | 2026-12-28, Phase A review | A club's **pace report** checked consent again just before answering, but not whether the person was still staff: removed in that same second, they got one more answer | Privacy, very narrow | Development: both are read last (`worker/index.ts`, `lastCheck`). Proof: `worker/p16_intel_test.mjs` R7 | **Live** in `38b5b68` |
| S8 | 2026-12-28, Phase A final review | Nine holes picked from an eighteen (a round with gaps) counted as a **nine-hole round** in Stats averages, "Lowest 9" and friends' averages. Scores were never changed | Statistics | Development: only a whole nine or eighteen is a complete round (`history.wholeHoles`, the rule the handicap has). Proof: `worker/p16_report_test.mjs` Z1 to Z4 | **Live** in `38b5b68` |
| S9 | 2026-12-29, building the new Scorecard | **Ryder Cup, inside a match, "Matches":** the list of the other matches is unreadable. Each side's name stands in a tall dark block, because the row uses a style name that belongs to Course Management's side menu. The same matches on the Cup's own page are fine; no score is affected | Ryder Cup, display | Development: the row has a name of its own (`src/screens/Cup.tsx`). Proof: `ux/p16c_course_app_test.mjs` D. One line, can be released alone | **Live** in `9d89e81`, not released separately |
| S10 | 2026-12-29, building the hazard list | **Smart Caddie on a par 3 across water** that also lies beside or behind the green: the water was read as one hazard longer than the hole, and laying up with a wedge was suggested. Distances were right; only the suggestion was not | Advice | Development: a hazard is measured along the line of play and split where there is dry ground (`src/lib/caddie.ts`). Proof: `worker/p16c_caddie_test.mjs` | **Live** in `9d89e81`, not released separately |
| S11 | 2026-12-29, the owner's iPhone | **Hole View away from the course:** 67,624 yards to the center and a 3 wood for it. The position and the arithmetic were right (38 miles); there was no rule for a golfer who is not at the course, and a shot could even be marked there | GPS, advice | Development: more than a mile from every mapped point of the course, the hole measures from the mapped tee and says how far away the golfer is; no shot is recorded (`src/lib/courseRange.ts`). Proof: `worker/p16d_range_test.mjs`, `ux/p16d_hole_app_test.mjs` A | Yes. **Not live** |
| S12 | 2026-12-29, the owner's iPhone | **Hole View: a white strip behind the clock.** Newer iPhones take that colour from the page, not from the setting GS2 used, and GS2's page had none | Display | Development: the page and a thin bar across the top edge are the course's dark while a hole is open (`src/lib/prefs.ts`, `.hx-edge`). Proof: same file, E | Yes. **Not live** |
| S13 | 2026-12-29, the owner's iPhone | **Shot tracking covered the lower half of the hole** | Hole View | Development: Track Shot, a small section under the distances. Proof: same file, B to D | With S11. **Not live** |

**Rollback:** the safe version to return to is `340eaa9`, then `38b5b68`, then `fab7f60`. Going back to `340eaa9` brings S9 and S10 back, and shots saved meanwhile lose their aim, not their distance. Not `bb26492`: it brings S1 back.

**Noted, not a defect:** a tournament round finds its hole map by the course's name and place, not by the course record the event was made with. For a course under two names it can find none.

## Physical iPhone acceptance: open

No result from a real iPhone has been received for Package 15 or 16. Everything below passed in Chromium at phone sizes, and the smoke test in WebKitGTK; neither is Safari on an iPhone.
Each item stays open until the owner reports it. A failure becomes a numbered line in the table above.

| # | To accept on the iPhone | Checklist | Status |
|---|---|---|---|
| D1 | Package 15 | `docs/review/p15/IPHONE_CHECKLIST.md` | Open |
| D2 | Phase A: round report, Report an issue, Course Intelligence | `docs/review/p16/IPHONE_CHECKLIST.md`, Phase A | Open |
| D3 | Tracked shots, on two phones and with two golfers on one phone | same, "Phase B: tracked shots" | Open |
| D4 | Full-screen hole: clock, camera and home bar, landscape, larger text, reading it in the sun | same, "second part", 1 to 5, 12, 13, 16 | Open |
| D5 | Scoring by thumb, the Scorecard's sections, a Ryder Cup match, a tournament or league round | same, 4, 6, 7, 14, 15 | Open |
| D6 | GPS on a real course: distances, hazards, aim and tracked shots | same, 8 to 10, 22, 23 | Open |
| D7 | Distance arcs: walking, pinching, turning the map, kept after closing GS2 | same, 17 to 21 | Open |
| D8 | Airplane mode in the middle of a round | same, 11 | Open |
| D9 | Hole View refinements, once they are live: the top edge, Track Shot, away from the course | same, "Hole View refinements" | Open |

**Prepared, waiting for the owner:** Merrill Hills hole 17 and the Ironwood position (`docs/review/p15/PROD_CORRECTIONS.md`).
