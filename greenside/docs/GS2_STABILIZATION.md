# Production stabilization register

Defects in the LIVE release, kept apart from feature work so that each fix can be released on its own. Last
full release: `bb26492` (Package 15). A fix goes live only on the owner's explicit authorization. "Development" fixes below are inside
Package 16; each can be cut out as its own small release on top of `bb26492`.

| # | Found | What is wrong in production | Severity | Fix | Can go alone |
|---|---|---|---|---|---|
| S1 | 2026-12-28, building Course Intelligence | A club's Reports, "Scoring by hole", averages the scores of rounds that golfers shared for **pace only** (and of club Ryder Cup and unfinished league rounds). The share screen says "Never names, scores or locations." Averages only: no name, no single score, no round is shown | **Privacy** | Development: those rounds no longer reach any score figure (`worker/index.ts`, `/reports`). Proof: `worker/p16_intel_test.mjs` R2 | **Released alone** on the owner's authorization, 2026-12-28: `fab7f60` on top of `bb26492`, with its own test (`worker/s1_pace_scores_test.mjs`: fails on the version before, passes with the fix). State of the release: `GS2_PROGRESS_REGISTER.md` |
| S2 | 2026-12-28, building the round report | A round opened from its own address (`#/history/<code>`) could close by itself, or open again after Back or a refresh | Minor | Development: `src/screens/History.tsx`. Proof: `ux/p16_report_app_test.mjs` | Yes |
| S3 | 2026-12-28, reviewing shot tracking for Phase B | Club distances from tracked shots are read from every golfer who used that phone, and stay on that phone. On a shared phone, one golfer's shots count in another's Stats | Medium | Not fixed. First step of Phase B (below in `ROADMAP_FUTURE.md`); the shared-phone part can be fixed alone | Yes |

**From the owner's iPhone checklist** (`docs/review/p15/IPHONE_CHECKLIST.md`): no results received yet.

**Prepared, waiting for the owner:** Merrill Hills hole 17 and the Ironwood position (`docs/review/p15/PROD_CORRECTIONS.md`).
