# WS-LG — League filing readiness (server-side), competition integrity follow-up, documentation reconciliation

Base: `claude/cool-gates-flb7v7` @ `effa842` (code `b4fcb21`).
Status: **committed in worktree (SHA in the hand-off report); not merged, not pushed, not deployed.** Production
remains `0c42f26`. No new DO classes, no migrations (one plain GolfRound storage key `devSync`), no paid services,
no emojis.

## 1. The finding
The reviewer: don't rely on the local phone's pending-operation count as evidence that every participant's score has
reached the server. Integrity 3 added a guard in `Round.tsx` that refuses to submit while *this* phone holds unsynced
scores or unresolved conflicts. That guard says nothing about the other phones in the group, and it was the only
check that a card was finished: the League DO filed an unfinished card (marked incomplete), and a scorekeeper's phone
with scores that never reached the round was invisible to it.

## 2. What changed

### Server-side readiness per golfer (`src/lib/leagueReadiness.ts`, `worker/League.ts` submit-round)
Before any card is filed, the League DO checks every golfer being filed (official cards and suggestions awaiting
confirmation), using only what the Worker attaches from the round's authoritative GolfRound:

| Check | Source | Reason shown |
|---|---|---|
| every hole of the round has a valid score for that golfer | authoritative card (`/state`) | "Bo Lee: no score on holes 17 and 18." |
| no unresolved cross-device conflict | GolfRound `sconf` via `/league-verify` | "…unresolved score conflict (Amy Day, hole 3; Ben Ross, hole 11)…" (every golfer and hole is named now, not just the first) |
| no other phone reporting unsynced scores for that golfer | GolfRound `devSync` via `/league-verify` (new) | "Ben Ross: 2 scores on another phone haven't reached the round yet. Open the round on that phone so they sync." |

- A golfer who isn't ready is **not filed at all** (not even as a suggestion). The others in the same submission are
  filed. The reply lists `notReady: [{name, reason, holes, count, message}]`; the app shows "Not filed yet: …".
- If nobody in the submission is ready: `409 card_not_ready` with the same per-golfer list.
- **Admin override:** only a league admin may file anyway: `incomplete` (unfinished card, e.g. a golfer left after 9)
  or `unsynced` (a phone that died with a stale report). It needs a reason (≥3 characters), is audited as
  `readiness.override` with the reason and what was overridden, and an unfinished card is still stored as
  incomplete and unranked. A conflict is never overridable (it is resolved on the scorecard).
- The submitting phone's own outbox is still checked in the app first; the server only ignores that one phone's
  own report (the app sends its device id as `dev`), never anyone else's.

### Other phones' unsynced scores (`worker/roundSync.ts`, `src/lib/useRound.ts`, `worker/GolfRound.ts`)
GolfRound did not track pending operations on other devices, so it now does, minimally:
- Each phone sends `{type:"syncReport", dev, pend:{playerId:count}}` over the round socket whenever its count of
  score changes the round hasn't accepted (queued, refused, or in conflict on that phone) changes, and again on
  every (re)identify. An empty report clears it.
- GolfRound stores `devSync` (one storage key; zero counts dropped; unknown players dropped; 64 devices max; reports
  expire after 12 h). Reports are accepted from an identified player socket or the host; an unidentified
  (spectator-link) socket is ignored.
- A report can only **block** filing, never make a card official; a false report is visible to the admin, who can
  file over it with an audited reason.
- `/league-verify` stays Worker-internal (no public route reaches it).

### Journey gaps closed
- **Commissioner (File a round):** the refusal names each golfer and offers "File anyway — unfinished card" or
  "File anyway — scores still on another phone", with a reason prompt. Overrides accumulate across retries (e.g.
  date + unfinished) and reset when the round code or week changes. A partly filed round keeps the "Not filed yet"
  list and the remaining override on screen. Week history label: "Filed a card that wasn't ready".
- **Player (Round → Submit to league):** a partly filed submission keeps the sheet open with the per-golfer reasons
  (it used to close after 2.6 s). The sheet text no longer says cards are matched by scorecard names (names never
  attribute a card): "Your card is recorded; playing partners and substitutes confirm theirs in Leagues. A card is
  filed once every hole is scored and synced."

### Assertion corrected (defective behaviour)
`worker/p4_league_do_test.mjs`: "an unfinished card is recorded as incomplete" asserted that an admin could file a
3-hole card with only a date override. That validated the defect (an unfinished card filed without anyone saying
so). It now asserts the refusal (`card_not_ready`, "Eli Ray: no score on holes 4-18", override offered) and that the
admin's explicit `incomplete` override with a reason files it, still incomplete and unranked.

`ux/p4_leagues_test.mjs`'s round helper used a fixed 350 ms sleep before returning; with readiness that would turn a
slow machine into a refusal, so it now waits for the authoritative state to hold every score (same fix Integrity 3
made in the worker suites). It also accepts `P4_PORT`.

## 3. Tests and failure injection

### `worker/wslg_league_readiness_test.mjs` (new, registered): 36 passed, 0 failed (run 5x, all green)
1. Pure: missing holes, invalid stroke value, conflict, other phone's report, zero report ignored, hole lists,
   conflicts never overridable.
2. Missing holes: Ann filed, Bo not filed with "no score on holes 17 and 18"; Bo's own submission still refuses his
   card; a round holding only unready golfers → 409; a member can't override or send their own round state.
   Bo finishes → filed.
3. Admin override: 409 with `canOverride: ["incomplete"]`; no reason → `reason_required`; with a reason →
   filed incomplete, unranked, audited with reason + detail.
4. Two phones: Ben's phone reports 2 unsynced scores (an unknown player in the report is dropped) → Amy's submission
   files Amy and refuses Ben; Ben submitting from another phone is refused; Ben's own phone submitting is excluded;
   a spectator socket can't report; an empty report clears it; admin files over a stale report with an audited
   reason; device reports aren't reachable from a public route.
5. Cross-device conflicts on two golfers: both named; `incomplete` + `unsynced` overrides don't bypass them.
6. Idempotent replay of a partial filing; finalized week refuses before readiness.
7. Concurrency: two golfers file one round while the commissioner finalizes (either the finalize wins and both are
   refused `finalized`, or cards land first and the finalize is refused `pending`; never a card after a finalize; no
   member recorded twice); two commissioners at one revision → one files, one `stale`; no `ifRev` from the current
   client → `rev_required`.

### `ux/wslg_sync_report_test.mjs` (new running-app gate, real browser + IndexedDB outbox + GolfRound): 10 passed, 0 failed (3 runs)
- On identify the phone reports (empty), tagged with its device id.
- Scores entered offline (socket cut): on reconnect the phone reports `{p1: n}` before acknowledgement, then `{}`
  once the round holds them; the round ends with no report.
- A lost edit (another phone changed the cell while this one was offline) stays reported (`{p1: 1}`) while the
  conflict is open; `/league-verify` carries it, excluded only for the reporting phone; the round's own conflict
  record agrees. No page errors.

### Existing suites
p4_league_core 83/0, p4_league_do 106/0 (assertion corrected above), p4_league_integrity_core 60/0,
p4_league_integrity 103/0, integrity2_league_core 44/0, integrity2_league 55/0, integrity3_league 39/0.

Coverage re-checked for the reviewer's list: proof-based attribution, historical membership, guest and substitute
participation, mandatory revisions, finalized protection and audited recovery are covered by integrity2/3 suites
(unchanged, green); cross-device conflicts, concurrent commissioner actions and readiness are added here.

### Running-app gates and full suite
See §5.

## 4. Screenshots
- `file_round_not_ready_390_signature.png`, `file_round_not_ready_390_daylight.png`: the commissioner's File a round
  sheet refusing an unfinished card with the golfer's missing holes and the audited "File anyway" link (390x844;
  produced by `ux/p4_leagues_test.mjs`).

## 5. Test runs (final)
All on this worktree after `npx vite build` and the worker bundle:
- `bash run_all_tests.sh` (merge-marker check first): **3792 passed, 0 failed, 102 suites green** (baseline 3755 /
  101: +36 WS-LG readiness suite, registered; +1 net in p4_league_do from the corrected assertion).
- `ux/p4_leagues_test.mjs`: **179 passed, 0 failed** (177 + 2 new: per-golfer refusal with the audited override;
  changing the round code withdraws it).
- `ux/tournament_test.mjs`: **185 passed, 0 failed**.
- `ux/hole_parity_test.mjs`: **2099 passed, 0 failed** (includes the league-linked journey: dock tap -> Submit to
  league files Sam's complete card).
- `ux/wslg_sync_report_test.mjs`: **10 passed, 0 failed**.
- Flakes seen while another agent's full suite was also running on the machine, both green on re-run and not in
  code WS-LG touched: `b1_dclosure_test` (1 of 34: a 1440-op stale-conflict check with an 8 s / 1.5 s window; 2 of 9
  runs under heavy load, 0 of 8 at load ~10, 0 of 12 on the base commit under the same load) and one
  `hole_parity` run (3 checks: the outing hole view at 844x390 threw MapLibre "Invalid LngLat (NaN, …)"; the next
  full run was 2099/0). Recorded so they can be watched.
- One existing test was corrected because it relied on the old behaviour: `worker/p5_intel2_routes_test.mjs`
  submitted a league round with no scores at all (filed as "incomplete") to check the pace "League round" label;
  the golfer now plays the nine first (51/0).
- Screenshots the UX gates rewrite on every run were reverted; only the two new ones in this folder are added.

## 6. Documentation reconciliation (Part 2)
- `docs/GS2_PROGRESS_REGISTER.md`: the opening named `fcf7044` as live production. Replaced with the reconciled
  baseline (production `0c42f26`, run 49841288988; rollback `6031c64`; earlier `02dd0e4`, `66f18bb`, `94b20ed`,
  `fcf7044`; dev tip `effa842`, code `b4fcb21`). The Complete / In review / In progress / Blocked / Unstarted legend
  is replaced by the seven-state register (Des / Imp / FV / IV / IR / Dep / PA) with PA defined as owner-only and
  separate from automated testing. Sections 1–12 and the rebrand status restated in those states; several "not
  deployed" claims were stale and are corrected from git ancestry (handicap starting-index integrity, R-IMPORT-1,
  R-ACCT-1, R-HIST-ENTRY, the `gs2-design` R-SHARED-1 units and R-SHARED-3 are in `94b20ed`; leagues phase 1, P5,
  R-SHARED-2 in `66f18bb`; league integrity / match play, Cup hub, T0/T1 in `02dd0e4`; R-SHARED-1 adapter and P3 in
  `6031c64`). A blank line that split the register table (rows A1–H didn't render as table rows) is removed. WS-LG row
  added.
- `docs/GSS_REQUIREMENTS_REGISTER.md`: the IMP / FT / VV / IV / PA / IR / DEP milestones and "Done / Partial /
  Deferred" statuses are restated in the seven states (FT + VV → FV); the grid and both consolidated tables use the
  seven columns; stale "not deployed / deferred" entries corrected (R-IMPORT-2/3 and R-CATALOG-1 were built in P3 and
  deployed in `6031c64`; the GS2-B…E "not started" line predated the GS2 deploys). R-LG-READY added.
- Review NOTES status lines → "merged into dev at <sha>; not deployed", from `git log --merges` and
  `git merge-base --is-ancestor`: cup2 `e27f9cc`, stats `08320c4`, tournament2 `b2de694`, p3b `5f2f78f`, scoreops
  `b646a90` and integrity3 `13ed32d` (both reached the dev first-parent line through `2d4d3bf`), hole2 `e2b6396`,
  pace2 `cf61054` (WS-F landed as a single commit with no merge commit). No other `docs/review/*/NOTES*.md` said
  "not merged" or "committed in worktree".
- `docs/GS2_DEPLOY_ROLLBACK.md`: confirmed against git (`0c42f26` = merge of `6031c64` + dev `8a51f87`; `6031c64` ←
  `8edf83d`; `02dd0e4` ← `82ddc77`; `66f18bb` ← `ddb5e3a`; `94b20ed` ← `fc8a07c`; `fcf7044` the pre-review base).
  Corrected the stale Development row ("merges after `ddb5e3a` are NOT deployed") to the dev tip and the list of
  undeployed merges, and pointed the deployment log at the history table for the three later promotions.
- `docs/GS2_OWNER_ACCEPTANCE_CHECKLIST.md`: "Build under test (LIVE): `fcf7044`" → `0c42f26`; Journeys G, I–L were
  headed "NOT deployed" although they are in production; corrected.

## 7. Limitations
- **A phone that never reconnects can't report.** If a scorekeeper's phone is offline from the moment it scores until
  after the card is filed, nothing reaches the round. That golfer's card is then usually unfinished on the server and
  refused; but an offline *correction* to a hole the round already has can't be seen by anyone until that phone
  reconnects (then it arrives as an ordinary correction and the league card can be re-filed as a correction).
- **Reports are hints from round participants.** A participant could falsely report pending scores to block a
  golfer; the admin sees the reason and can file over it with an audited reason. Reports expire after 12 h.
- **Round-wide conflict refusal** is kept (stricter than per golfer): a conflict on a non-member guest in the same
  round also blocks the submission. It is now named precisely.
- The admin override uses the browser's native prompt for the reason (as the other recovery actions do).
- Report timing: the phone reports on change and on identify; between a phone's last ack and its clearing report
  there is a moment where the report is stale-positive (blocks, never admits).
- No real-device test; the sync report was checked in Chromium (Playwright) only.
