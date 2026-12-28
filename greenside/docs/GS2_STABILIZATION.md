# Production stabilization register

Defects in the LIVE release, kept apart from feature work so that each fix can be released on its own. Last
full release: `bb26492` (Package 15); live now: `fab7f60`, which is that and S1. A fix goes live only on the owner's explicit authorization. "Development" fixes below are inside
Package 16; each can be cut out as its own small release on top of `bb26492`.

| # | Found | What is wrong in production | Severity | Fix | Can go alone |
|---|---|---|---|---|---|
| S1 | 2026-12-28, building Course Intelligence | A club's Reports, "Scoring by hole", averages the scores of rounds that golfers shared for **pace only** (and of club Ryder Cup and unfinished league rounds). The share screen says "Never names, scores or locations." Averages only: no name, no single score, no round is shown | **Privacy** | Development: those rounds no longer reach any score figure (`worker/index.ts`, `/reports`). Proof: `worker/p16_intel_test.mjs` R2 | **Released alone** on the owner's authorization, 2026-12-28: `fab7f60` on top of `bb26492`, with its own test (`worker/s1_pace_scores_test.mjs`: fails on the version before, passes with the fix). GitHub stopped the first two attempts for two tests that relied on the speed of its machine (`ux/p15_golf_app_test.mjs`, `ux/test_site_own_app_test.mjs`); each cause was reproduced and both tests are corrected on development |
| S2 | 2026-12-28, building the round report | A round opened from its own address (`#/history/<code>`) could close by itself, or open again after Back or a refresh | Minor | Development: `src/screens/History.tsx`, which also opens a link to a round just looked at (seen on development only). Proof: `ux/p16_report_app_test.mjs` | Yes |
| S3 | 2026-12-28, reviewing shot tracking for Phase B | Club distances from tracked shots are read from every golfer who used that phone, and stay on that phone. On a shared phone, one golfer's shots count in another's Stats | Medium | Not fixed. First step of Phase B (below in `ROADMAP_FUTURE.md`); the shared-phone part can be fixed alone | Yes |
| S4 | 2026-12-28, a GitHub test run | A correction made **without signal** that lowers strokes and putts together could be sent in the wrong order when both were saved in the same thousandth of a second. The round then refused the strokes and listed them for the golfer to settle. **Nothing was lost or silently wrong,** but the golfer had to fix it by hand | Scoring, rare | Development: `src/lib/outbox.ts`; a held change is always later than those before it, whatever the clock says. Proof: `worker/b1_outbox_test.mjs` 12 and `ux/sv2_correction_app_test.mjs` E5 and E6, where the tie is now certain | Yes, app only |
| S5 | 2026-12-28, Phase A review | **Stats** counts a round without a course record as a round at the one catalog course that has the same name, even when it was played at another course of that name | Statistics | Development: name **and** town must match (`src/lib/personalStats.ts`). Proof: `worker/ws_h_stats_test.mjs` A | Yes, app only |
| S6 | 2026-12-28, Phase A review | A league week on **one named nine** of a course whose nines are all numbered 1 to 9 could not be started: "tee-card-mismatch". Nothing was scored wrongly; it did not start | Leagues, rare | Development: the week keeps the nine it was picked with (`src/lib/leagueCore.ts`, `worker/leagueStart.ts`). Proof: `worker/p16_intel_test.mjs` R9 | Yes |
| S7 | 2026-12-28, Phase A review | A club's **pace report** checked consent again just before answering, but not whether the person was still staff: removed in that same second, they got one more answer | Privacy, very narrow | Development: both are read last (`worker/index.ts`, `lastCheck`). Proof: `worker/p16_intel_test.mjs` R7 | Yes |

**Rollback:** the safe version to return to is `fab7f60`. Not `bb26492`: it brings S1 back.

**From the owner's iPhone checklist** (`docs/review/p15/IPHONE_CHECKLIST.md`): no results received yet.

**Prepared, waiting for the owner:** Merrill Hills hole 17 and the Ironwood position (`docs/review/p15/PROD_CORRECTIONS.md`).
