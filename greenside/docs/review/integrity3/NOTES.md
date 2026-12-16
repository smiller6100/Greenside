# Integrity 3: tournament gate revocation, league integrity, league flake

Workstream D (competition integrity and distributed coordination). Base: `claude/cool-gates-flb7v7` @ 914a02f.
Status: **merged into dev at `13ed32d`** (WS-D merge; it reached the dev first-parent line through `2d4d3bf`)**; not deployed.** Workstream commit `61fc3c9`. Reconciled by WS-LG against git ancestry; production remains `0c42f26`. Follow-up league work: `docs/review/leagues3/NOTES.md`.

## 1. Tournament gate revocation

### Problem
Round 1 of a tournament is hosted inside the parent GolfRound, so its gate is atomic with the record. Rounds 2-4
are child GolfRounds (`CODE+"R"+n`) that only see a *projection* of the parent record (who may score, whether the
round is open). Before this work a restrictive change (DQ, withdrawal, check-in revocation, suspension, cancel,
round close at finalize) was saved in the parent and then pushed to the child once, best effort. If the push failed,
the child kept the old permissive projection with no end date, and the organizer screen said nothing. A golfer who
had been DQ'd could keep posting scores into round 2 for the rest of the day.

### Protocol (worker/tournament.ts header comment has the full text)
1. **Intent before fan-out.** Each change to a child's projection gets a monotonic version (`seq`) and is written as
   a durable intent (`tourProj:<n>`: payload, seq, issue time, ack, retries, last error) in the *same* storage put
   as the record change and its audit row (`TourEngine.save`). A crash after that put loses nothing: the intent is
   there and the retry alarm was armed in the same commit. A crash before it means the change never happened (no
   record change, no audit, no intent).
2. **Delivery, verified acks.** `deliver()` pushes the stored payload. Only a reply that echoes exactly that
   version counts as an ack. A lost reply, a 5xx, or a child already ahead does not complete the change.
3. **Retry.** Unacknowledged intents are re-delivered by the DO alarm (shared with the position sweep) with backoff
   (2 s doubling to 60 s, stops after 120 tries and stays visible as pending). `sync` / "Retry now" re-delivers at
   once. Re-delivery of the same version is idempotent: the child echoes and does not re-apply.
4. **Leases.** A child's permissive projection is valid for at most `TOUR_LEASE_MS` (20 s) after the parent issued
   it. Past that, before accepting a score under the write lock, the child verifies with the parent through a
   lock-free `/tour/gate` read and applies the parent's current intent. If the parent can't be reached and the lease
   has expired, the score is refused *transiently* (it stays queued on the phone and is retried). So the window in
   which a committed restrictive change can be missed is bounded by the lease, even when every push fails.
5. **Restrictive wins.** A child applies projections monotonically (an older version is ignored and the current one
   echoed). A closed / cancelled round is only reopened by a projection that explicitly carries `reopen` (rollback of
   an unacknowledged close, or reinstatement). A stored terminal refusal is always re-verified with the parent
   before it refuses, so a reinstatement that hasn't arrived yet isn't dropped.
6. **Pending vs complete in the UI.** The organizer view now shows, per child round, "Round N: change pending,
   waiting for round N to confirm. Scoring there follows it by <time> at the latest." with **Retry now**, and
   "Round N confirmed the latest change at <time>." once the verified ack arrives. Round 1 is never pending.
7. **Authoritative reads are strict.** Finalize, round completion and corrections read every round's card. A round
   that can't be read now fails the action (503 `round-unreachable`) instead of counting as an empty card. The
   read-only view still renders and names the round it couldn't read.
8. **Interrupted close.** If finalize/complete closes a child and then can't finish, the close is rolled back by a
   newer `reopen` intent and audited as `round-close-rolled-back`, so the round is never left closed while the record
   says it's live.

No new DO classes, no migrations: everything is plain DO storage keys inside the existing GolfRound. Test-only
failure seams (`__tourFailProject`, `__tourFailGate`, `__tourLoseAck`, `__tourCrash`, `__tourCrashSettle`,
`__tourFailScores`, short lease/retry bindings) only work with `TEST_MODE=1` and are consumed on read.

### Failure-injection matrix (worker/integrity3_tour_gate_test.mjs, 83 checks, 83 passed / 0 failed, repeated x4)
| Scenario | Change | Injected failure | Expected | Result |
|---|---|---|---|---|
| S1 | DQ | fan-out network failure | pending shown with error and lease bound; child refuses after the lease (pulled from parent); alarm completes; duplicate delivery idempotent | pass |
| S2 | suspend | push AND verification failing | accept only inside the unexpired lease; after it, transient refusal; learns suspension once reachable; resume confirmed | pass |
| S3 | withdrawal / check-in revocation | parent crash before commit; crash after commit before fan-out | before: nothing happened, golfer can score; after: revocation + audit + intent durable, alarm armed, child enforces, alarm completes | pass |
| S4 | self-withdrawal; NC eligibility | ack lost at child reply; ack lost at parent | pending until a verified echo; never applied twice; repeated sync idempotent | pass |
| S5 | DQ | stale (older) projection replayed; projection from a non-parent object | ignored, DQ stands; refused; gate endpoint answers only its own child | pass |
| S6 | suspend | burst of scores racing the suspension | every score either stored (applied) or refused transiently; nothing after the confirmed suspension | pass |
| S7 | reinstatement | push failing | child verifies before refusing; score accepted | pass |
| S8 | cancel round | push failing | refuses after the lease; newer non-reopen projection can't reopen | pass |
| R3 | finalize | close can't be delivered; close applied but ack lost; crash after close | 503, nothing official; unacknowledged close rolled back (audited); child reopened; Retry reconciles | pass |
| R3 | finalize | scores racing the atomic close | every racing score is in the official card or refused; official strokes equal the child card; finalized round accepts nothing | pass |
| C | correction after official | one round unreadable | correction refused (no official version from partial cards); view names the round; audit and official log agree version for version | pass |
| E | cancel whole event | push failing | child enforces after the lease; alarm confirms | pass |

Corrections: a finalized correction and an official status change need a reason; the correction writes the child
card, publishes a new version, and audits reason + before/after + version.

### Screenshots (390x844, Signature)
- `gate_pending_390_signature.png`: organizer view with round 2 pending after a failed push.
- `gate_confirmed_390_signature.png`: the same after Retry now, confirmed.
Produced by `node ux/integrity3_gate_shots.mjs` (17 passed, 0 failed).

## 2. Leagues

Attribution stays proof-based: a card is official for a member only through the device's round key, the member's
verified account, or explicit commissioner association. A same name is never enough.

New suite `worker/integrity3_league_test.mjs` (39 checks, 39/0) walks: guest member without an account filing her
own card; host-entered golfer (pending suggestion only, can't claim it without the key); commissioner association
(audited, method admin); same-name card from an unrelated round (never official); substitutes (identity kept,
points to the absent member, admin confirmation); historical membership (a removed member keeps her points);
finalized weeks (refuse removal, filing, deletion even with a reason; reopen needs a reason); mandatory revisions
(a current client without the week revision is refused); concurrent mutations (three admins at one revision:
exactly one applies, two `stale`).

### Findings and fixes
- **Recovery actions weren't audited with a reason.** Deleting a week with cards silently deleted its results and
  its audit trail; removing / replacing a recorded card, re-scoring a locked week, clearing a substitute with a card,
  deleting a season with results, detaching a verified account and filing with an eligibility override needed no
  reason. All of these now require a reason of at least 3 characters (`reason_required`) and record it with what
  was changed. Week / season deletion writes the reason and the cards it held to a league-level history.
  Routine actions (signing out a device, deleting an empty week) still need none.
- **The league history was never visible.** `state` now returns `leagueHistory` (admin only, last 100) and the
  Leagues screen shows a "Week history" disclosure with readable labels. The app prompts for the reason on each of
  the actions above.
- **Unsynced scores could be filed.** The league reads the round's authoritative card. `Round.tsx` would submit
  while this phone still held unsynced scores or unresolved conflicts / rejections, filing a card without them. It
  now refuses with "N scores haven't reached the round yet. Submit once they sync (you're offline)." or "Resolve the
  scores marked Review or Fix on the card first."

Existing league suites were updated to pass reasons where the action now needs one: p4_league_do 105/0,
p4_league_integrity 103/0, integrity2_league 55/0, `ux/p4_leagues_test.mjs` green.

## 3. Load-dependent league flake

### Symptom
`docs/review/tournament/NOTES2.md` recorded the P4 league DO suite failing 4 checks in one full run and passing on
re-runs.

### Root cause
Each league suite builds its rounds with a `makeRound` helper that sends `addPlayer` and `score` messages over the
round's websocket without waiting for them, then sleeps a fixed 120 ms / 300 ms and submits the round to the
league. The league reads the round's **authoritative** card, so if the GolfRound hasn't applied every score by then
the card is filed short and the standings checks fail. (Scores for a player the round hasn't added yet are dropped,
which is why the 120 ms `addPlayer` sleep matters too.) The race only loses when the machine is loaded.

### Evidence
- Probe (`latency_probe.mjs`, 4 players x 18 holes per round, read the authoritative state exactly 300 ms after the
  last send, as the harness does):
  - moderate load (league suites running concurrently + 2 CPU burners, load ~11 on 4 cores): send-to-applied
    p50 93 ms, p90 145 ms, max 188 ms; 0/20 rounds short at 300 ms.
  - heavy load (+12 burners, load ~19): p50 629 ms, p90 1040 ms, max 1190 ms; 1/25 rounds was missing 50 of 72
    scores at 300 ms. That is exactly the read the harness submits.
- Old harness, 20 iterations x (3 suites x 2 copies concurrently) + 2 burners: 120/120 runs green (the margin
  holds at moderate load, which is why it was rare).
- Old harness, 4 iterations x 6 concurrent suites + 10 burners (load 16-18): 24/24 green. The suites as a whole
  rarely lose the race; it needs the machine to stall a DO for more than ~300 ms at the wrong moment (the probe
  shows that happens at roughly load 19+ on this box, and the original failure was in a full run while other work
  was loading the machine).
- Timing sensitivity, made deterministic: the same old harnesses with the 300 ms settle sleep set to 0 (the
  equivalent of a DO that's 300 ms slower) -> `p4_league_integrity` 95 passed / 3 failed (the match-play card read
  "Not started": the round hadn't applied the scores when it was read). With the authoritative wait the result
  can't depend on the delay.
- Remaining fixed sleeps that stood in for a server reply were replaced too: `integrity2_league_test` waits for
  each op's `opAck` / `opConflict` and polls the conflict record after `conflictAck`; `p4_league_integrity_test`
  waits for the corrected score to be stored. The one left is a negative check (acknowledging an unknown op clears
  nothing), which a slow server can't turn into a false failure.
- New harness, 6 iterations x 6 concurrent suites + 10 burners (load 14-20): 36/36 green.
- Final harness, 20 iterations x 6 concurrent suites (each suite run 40 times) + 4 burners (load 7-13): 120/120 runs green, every run 105/0, 103/0, 55/0.

### Fix
The race is in how the tests create rounds, plus a real product analog:
- Harnesses (`p4_league_do_test`, `p4_league_integrity_test`, `integrity2_league_test`, new `integrity3_league_test`)
  now wait for the round's authoritative state (players present with their sessions, then every sent score stored)
  instead of fixed sleeps.
- Product: league submit is refused while the phone has unsynced scores or unresolved conflicts (above), so a real
  golfer can't hit the same race from the app.

## 4. Known limitations
- **Lease window.** If the push is lost, a child may accept a score for up to 20 s after the restrictive change
  committed (bounded; after that it verifies with the parent). The UI states the bound.
- **Verification linearization.** A child that verified just before a change commits may accept one score in that
  instant; the change then arrives through delivery or the next verification.
- **Retries stop after 120 tries** (~2 h at the 60 s cap). The change stays shown as pending with Retry now.
- **Correction after the child card write.** If a correction writes the child card and the parent then can't
  publish, the action returns 503 and the organizer retries; the child card already holds the corrected strokes.
- **Lock-free gate read** answers from the parent's stored intent; it doesn't take the write lock, by design, so a
  child can't deadlock against a parent that's waiting on it.
- `a2f_a11y.mjs` needs axe-core at `/tmp/qrtools`, which isn't in this container; contrast is checked by the UX gates.
- No real-device test; the gate UX was checked in Playwright at 390x844 only.

## 5. Test runs
All on this worktree after `npx vite build` and the worker bundle:
- `bash run_all_tests.sh`: **3186 passed, 0 failed, 88 suites green** (baseline 3064; +83 Integrity3 tournament
  gate, +39 Integrity3 league journeys, both registered).
- `node ux/tournament_test.mjs`: 185 passed, 0 failed.
- `node ux/p4_leagues_test.mjs`: 177 passed, 0 failed.
- `node ux/integrity3_gate_shots.mjs`: 17 passed, 0 failed.
- Earlier standalone: t0_tournament 117/0, t2_tournament_multiround 86/0.
The UX gates rewrite their existing screenshots on every run; those rewrites were not committed (no visual change
outside the Manage gate rows, which are in this folder).
