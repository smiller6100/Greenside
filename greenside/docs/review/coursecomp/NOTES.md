# COURSE-COMP: club competitions vs private competitions (O5-06..O5-11)

Status: committed in worktree __SHA__; not merged/deployed.

## What changed

### Ownership model
Every league, Ryder Cup and tournament now has an ownership marker, `owner: {kind: 'golfer'|'facility', facilityId}`.
- **Facility-owned**: created only from Course Management through a server route that checks the caller's live org role (`manageEvents`). The record lands in the org's event index, and the `owner` and `env` come from the org, never from the client.
- **Golfer-owned (private)**: everything created through the public routes. `/api/cup/create` and `/api/round` force `owner: null`, so any `owner` or `env` the client declares is dropped. Picking a course at create time gives that facility nothing.
- **Migration**: there is no data rewrite. `ownerOf()` in `worker/facilityAuth.ts` defaults a league or Cup with no marker to golfer, and a tournament with an `orgId` (the existing club tournaments) to facility. Existing records keep exactly the ownership they had before.

### Authorization (`worker/facilityAuth.ts`, a small new module)
`facilityStaffDecision(owner, facilityId, eventEnv, member, action)` refuses with one of these errors: private-event, other-facility, not-a-member, forbidden (role) or env. Roles come from the existing org RBAC (`org.ts can()`), with no new role system: owner, admin and manager can manage, and proshop and viewer can only view. `organizerAuthorized(commissioner, facility)` is the single composition point for COMMISH:

    authorized = commissioner OR (facility-owned AND staff role)

COMMISH's multi-commissioner list plugs in as the `commissioner` argument. I did not implement commissioner lists.

### Same engines, no duplicates
- Club leagues are ordinary League DO instances and club Cups are ordinary CupEvent instances. Staff manage them with the engines' own organizer credentials: the league `adminSecret` and the Cup `adminToken`.
- Staff receive the credential from `POST /api/org/:id/(league|cup)/:code/console`. On every call that route re-checks four things: the live org role, the owner marker read from the DO (`/__owner`, internal hostname only), membership in the org's index, and env. It is rate-limited.
- When someone holding `manageEvents` is revoked, or demoted below it, every facility credential of that org is rotated (`/__owner-rotate`, facility-owned records only). A copy the person kept in localStorage therefore stops working.
- Club tournaments keep the existing `requireStaff` path.
- Private tournaments reuse the same GolfRound tournament engine. The organizer is stored only as a one-way key, `k:` + sha256("gs2-organizer:"+accountId), so no account id appears in public round state. `requireStaff` checks that key for golfer-owned tournaments, so club staff have no path in.

### Course Management console (`CourseMgmt.tsx` plus the new `components/facility/ClubCompetitions.tsx`)
- The nav is grouped into **Events** (Outings, Tournaments, Leagues, Ryder Cup), **On the course** (Live, Clubhouse, Reports) and **Club** (Staff, Settings). Each competition section shows a live count.
- Tournaments is now its own section; it is no longer inside Outings. The Leagues placeholder is gone and Leagues is a working section. Ryder Cup is new.
- The three competition sections share one switch (Tournaments | Leagues | Ryder Cup), one row design with a status chip and next step, an empty state and a scope note ("Only competitions your club creates appear here…").
- Creating a league is inline: name, then "Create and set up", which opens the League console. Creating a Cup opens a club-mode Cup create (`#/cup-club/<org>`, with "playing too" off by default).
- Back from the League, Cup or Tournament screens returns to the right CM section.
- The mobile bottom nav is Overview / Outings / Compete / Live / Staff, or Reports for roles without staff access. Settings moved to the drawer only, so non-admins no longer see admin tabs.
- Read-only roles (proshop/viewer) see the rows but cannot open consoles.
- The Overview "Planned: Leagues" stat is now a live "Competitions" stat plus a "Run a competition" quick action.

### Golfer side
The Tournament hub has an "Organize for friends" card that leads to a private tournament. It is gated by `COURSE_MGMT==="ga"`, so the test-environment gating is preserved. The hero shows a "Private · you organize" chip. Share/duplicate/series controls are hidden for private tournaments, because those depend on the org.

## Test evidence
- **New worker suite** `worker/coursecomp_test.mjs` (full worker, miniflare): **105 passed, 0 failed**. It covers:
  - pure decision tests;
  - a private league, Cup and tournament at Lakeside that are invisible to Lakeside staff, including spoofed `owner`/`env` on the public routes;
  - a club league and Cup managed by staff through the same-engine ops;
  - another facility's owner, proshop and viewer all refused;
  - revoke and demote rotating the credentials, with the old secret then rejected by the engine;
  - direct API bypasses: forged owner on create, console call for a private code, console call for another org's code, `/__owner` reached from a public hostname, `organize` on a club tournament, and a non-organizer `organize`;
  - pilot gating and GSS Test Golf Club isolation.
- **New running-app gate** `ux/coursecomp_app_test.mjs`: **174 passed, 0 failed**. The manager walks through all three competitions to the leaderboard:
  - a tournament from creation through registration, groups, start, live scores and finalize, ending on a leaderboard of 4 or more rows;
  - a league from inline creation through season, event, members and a filed round to a weekly board of 3 rows;
  - a club Ryder Cup with roster, session, matches and scores, ending at "Team USA 1 – 1 Team Europe", Tied.

  It also checks that private competitions at the same course are absent from every CM list and count, and that a viewer is read-only. A premium sweep covers 3 appearances × 320/390/1280 widths plus 130% zoom: no horizontal scroll, tap targets of 40px or more, no clipped text, and small text at 4.5:1 or better.
- **Gates** (run one at a time, after the change):

  | Gate | Result |
  | --- | --- |
  | tournament_test | 186/0 |
  | tournament_t6 | 169/0 |
  | tournament_t5 | 120/0 |
  | p4_leagues | 179/0 |
  | cup_commish | 155/0 |
  | cup_hub | 101/0 |
  | p5_pace | 105/0 |
- **Full suite** (`run_all_tests.sh`, new suite registered): **5270 passed, 0 failed, 127 suites green** (baseline 5164/0 over 126 suites; +1 suite, the new COURSE-COMP worker suite).
- **Failure injection during development**:
  - The organizer could still reach a private tournament in pilot through an `&& !organizer` gate bypass. The worker test caught it and I removed the bypass.
  - A raw account id was stored as the organizer. I replaced it with the hashed key, and a test asserts that no account id appears in the public view.
  - The count badge contrast was 3.60:1. The contrast sweep caught it and it is fixed.

### Corrected existing assertions
`ux/tournament_t6_test.mjs` (line 281/292) and `ux/tournament_t5_test.mjs` (lines 209/312) opened the club tournaments panel through the **Outings** nav button. T6 also asserted "Back returns to Course management on the Outings section". Owner requirement O5 makes Tournaments its own section rather than part of Outings, so both tests now open Tournaments (desktop) or Compete (mobile bottom nav), and T6 asserts a return to the Tournaments section. The assertions about what the panel shows are unchanged.

## Screenshots (this folder)
- 390x844 and 1280, in signature and daylight, plus battery at 390, 320 and zoom 130%.
- Overview, nav drawer, each section (filled and empty), league creation, the league leaderboard, Cup creation, the Cup board, the tournament leaderboard, the private tournament hub card, and a private tournament.

Render times (warm local build, navigation to meaningful content): overview 131–221 ms; section switches 38–194 ms. Nothing was over 300 ms in the final run; an earlier run peaked at 341 ms on the 390 overview.

## Limitations
- A credential that staff were already issued stays valid until a revoke or demote rotates it. That is by design: rotation happens on role loss, not on a timer. After a rotation, the remaining staff silently reopen the console from CM to get the new credential; a stale credential fails with the engine's normal admin error.
- Cup and League screens show no ownership badge ("Club event" / "Private"). The badge appears only on tournaments and in CM.
- Private tournaments have no share card, duplicate or series, because all three depend on an org. Their env is "prod" and they are available only where `COURSE_MGMT==="ga"`, so they don't appear in pilot.
- COMMISH composition is a single function, `organizerAuthorized`. Wiring the commissioner list into it is COMMISH's job.
- On the club Cup board, a staff commissioner still sees the golfer "Join this Cup, Playing too?" prompt. It is harmless but redundant (see For review).

## For review
**(a) Redundancies observed**
- On the Cup board, staff see "Join this Cup — Playing too? Add yourself" for a club Cup they run without playing. CupHome should hide it for club-owned Cups.
- Before this change, the CM mobile bottom nav showed Staff and Settings to roles that cannot use them, and Settings duplicated the drawer entry. It is fixed here.
- `.cm-empty .s` (#8a9a90, pre-existing) is below 4.5:1 on cream. I fixed it only inside the new competition empty states; the other CM empty states still have it.
- Club tournament rows (OrgTournaments) and the new league/Cup rows use two row components that look alike. They could share one component in a follow-up.

**(b) Slow pages (>~300 ms)**
- CM overview at 390: 341 ms in one earlier run, 196 ms in the final run. Nothing else exceeded 300 ms. Section switches were 38–209 ms across all runs.
