# FACSEC8 — facility competition authorization (memo §2, P0; Package 7 is live)

Status: committed in worktree 4a1f510 (code; this NOTES commit on top); not merged/deployed. No production deploy and no production flag changes.

## The defect (Package 7, deployed as 921e9b8)
COURSE-COMP let course staff run club Leagues and Ryder Cups by handing them each event's **shared** organizer
credential (League `meta.adminSecret`, Cup storage `adminToken`). On staff revoke/demote, `rotateFacilityKeys`
(worker/facilityRoutes.ts) rotated those credentials one event at a time inside one `try`: an exception on the first
child aborted the loop for every later event, and the revoke still answered `{ok:true}`. A revoked manager's copy
therefore kept working on every event after the failing one, and the owner was told the removal had succeeded.

## The new authority model (worker/facsec8.ts, new module)
1. **Staff act as themselves.** Opening a club event from Course Management (`POST /api/org/:id/(league|cup)/:code/console`)
   or creating one re-verifies the account's live role at the Organization DO and issues a **per-staff grant** for that
   one event: `fsg_` + 32 random chars. The event DO stores only its SHA-256, bound to the account, the role, the
   member's revocation generation, and a 24 h expiry. The response keeps the old field names (`adminSecret` /
   `adminToken`), so an SPA still on the Package 7 build keeps working without an update. The event's shared
   credential is never returned again: `__owner` now answers `""`, and `rotateFacilityKeys` is removed.
2. **Server-authoritative on every use.** Every League HTTP request and every Cup socket message that presents a grant
   re-reads the account's current role at the Org DO through `verifyStaff`. That check applies the same pure
   `facilityStaffDecision` (facility owner marker, same club, manageEvents role, same env) and also requires the
   generation to still match. League requests can instead carry the Worker-verified account (`x-league-acct`, from
   x-account-id/x-account-secret); that path gets the same live check.
3. **Fail closed.** If the Org DO errors or takes longer than 4 s, the request is refused with
   `503 auth-unavailable` and nothing is written. The console and the create route refuse the same way.
4. **Revocation is atomic and immediate.** A revoke, or a demotion below manageEvents, bumps the member's generation
   (`staffGen`) in the **same storage put** as the membership change. From that commit on, every grant the account
   holds is refused on every club event. That refusal does not depend on any per-event delivery.
5. **Durable, honest clean-up.** The per-event work is to drop the dead grants and to close the account's open Cup
   sockets with a `denied` frame and close code 4403. It is stored as an intent, `staffRev:<acct>:<gen>`, in the same
   put as the membership change. The Worker runs it once inline. After that, the Org DO **alarm** retries the
   outstanding items with backoff (15 s doubling, capped at 1 h; 0.4 s in TEST_MODE). The alarm survives restarts.
   Each item is independent, so a failing event no longer stops the others, and redelivery is idempotent.
   - The revoke/setrole response now carries
     `revocation: {adminAccess:"revoked", cleanup:"complete"|"pending", pending:[{type,code,tries}]}`.
   - `cleanup` reads `"complete"` only once every affected event has acknowledged.
   - Course Management > Staff shows the result. While anything is outstanding it shows a persistent "closing their
     open sessions in N events… retries automatically" line, driven by `staffRev` on `/api/org/:id/get`.
6. **Sockets and queued ops.** A Cup socket is bound to the staff account (socket attachment) the first time a grant
   verifies on it. The current SPA sends `staffHello` on connect, so even an idle organizer screen is bound. On
   revocation that socket is told and closed. A queued admin op replayed later (Cup offline queue, League retry) is
   re-verified like any other request and refused, so nothing is written.
7. **Actor-specific audit.**
   - Club League week/league audit entries now record `by: "staff:s:<12 hex>"`, a one-way per-account reference, in
     place of the generic `"admin"`. Idempotency keys are per staff member.
   - Both DOs keep a non-broadcast `staffAudit` (console.open, event.create, league.<op>, cup.<msg type>, staff.revoked
     with how many credentials and sockets were removed). It is returned to verified staff in the console response.
   - No raw account id appears in any audit record or in the public Cup state.
8. **The Package 7 shared credentials are retired.** On first touch of a club event (a Course Management list view,
   a console open, a create, or a clean-up delivery), the DO replaces the old shared secret/token with a random value
   that is never disclosed (`fs8Retired`).
   - A client still presenting it gets `staff-reauth`: "Your Course Management access to this event changed or
     expired. Reopen it from Course Management." This applies on the League (HTTP 403) and on the Cup (socket
     `denied`). It is never a silent success and never a member fallback.
   - A signed-in staff member on the old SPA also sends account headers, so their League screen keeps working through
     the account path.

Preserved:
- Private (golfer-owned) events. Their commissioner paths (commissioners.ts, cupCommish.ts, leagueCommish.ts) are
  untouched, and a grant means nothing on a private event.
- Lead commissioner protection (unchanged code; club events still never get commissioner accounts).
- O5-04: staff organize but cannot change a golfer's stats during play. This is verified on a staff-run club Cup.
- Public board/TV reads.
- GSS Test Golf Club env gating: the env must match on every use.
- Club tournaments and outings were already account-verified per request (`requireStaff`; an org outing never
  returns a coordinator token), so they are unchanged.

No new DO classes and no migrations. Only plain storage keys were added: `staffGrants`, `staffAudit` and `fs8Retired`
in League/CupEvent, and `staffGen`, `staffRev:*` and `staffRevLog` in Organization, plus one `alarm()` handler on the
existing Organization class. Deployed data is compatible: club events from P7 already carry
`{kind:'facility', facilityId}`.

A concurrency hazard found while building this was fixed. The cross-DO role check opens the Cup DO's input gate, so a
check made *after* reading the Cup state would let two messages interleave and lose an update; the first test run
showed this as a lost team assignment. `preStaff()` now runs the check **before** the state is read, both on the
socket and on `/acct`. League POSTs were already serialized by its mutex.

## Tests and failure-injection evidence
New suite `worker/facsec8_test.mjs` (76/0): a real worker under miniflare, registered in run_all_tests.sh.
TEST_MODE-only seams inject the failures:
- Org `/meta` errors (`__test_fail_meta`).
- An event DO's clean-up delivery returns 500 (`down`), or applies the clean-up and then loses the acknowledgement
  (`ackloss`).
- The Org DO's clean-up is held as if the instance died (`__test_rev_hold`).

| Requirement | Evidence (assertions in facsec8_test.mjs) |
|---|---|
| individually authenticated staff | A: create/console return distinct `fsg_` grants per account; only hashes stored; account path verified live |
| stale credentials | B: a P7 shared League secret and Cup token, recreated exactly as P7 stored them, get `staff-reauth` with the message on state/admin/socket; secrets retired by console open **and** by a mere CM list view |
| fail closed | C: Org DO unavailable gives 503 `auth-unavailable` on league admin (nothing written), console, and Cup socket (`denied`); recovers without lock-out |
| unavailable child | D: child down: the revoked grant is still refused on that child's event; status `pending` names it; alarm completes it once the child is back |
| partial propagation | D: the other events complete in the same pass even though one child throws (the P7 repro) |
| lost acknowledgement | D: child applies the clean-up but the ack is lost; reported pending; idempotent redelivery; socket closed once |
| restart mid-revocation | E: clean-up held, full runtime dispose and recreate on the same storage, grant still refused, intent completes from the durable alarm |
| concurrent role changes | F: 6 admin ops racing a demotion: each either completes or is refused cleanly; the roster holds exactly the acknowledged ops; demote and re-promote keeps the old grant dead by generation alone; a late clean-up never kills a new grant |
| sockets + queued ops | G: the acting socket and an idle hello-only socket are both told and closed (4403); a queued op replayed on reconnect is refused |
| cross-club | H: Hilltop staff get nothing on Lakeside events by console, account path, or a Hilltop grant (league + Cup) |
| actor audit | I: per-account refs in staffAudit and week audit (`staff:s:…`, never generic `admin`); no account id in public state |
| private events, O5-04 | J: golfer league/Cup commissioners unaffected; lead preserved; staff grant ignored on a private Cup; staff cannot change a golfer's putts during play |

Corrected assertions (they validated the defect, so they were changed rather than deleted):
- `worker/coursecomp_test.mjs` C and D asserted that the console returned the event's shared credential (`===
  cLg.adminSecret` / `=== cCup.adminToken`). They now assert a per-staff `fsg_` grant that differs from it.
- `worker/coursecomp_test.mjs` E used the **admin's** copy of the shared Cup credential to show that the **revoked
  manager** lost access. That was only true because one credential was shared. It now uses the manager's own grant,
  and it adds a check that the remaining admin's grant is unaffected.
- `worker/commish_test.mjs` reused the revoked manager's open socket to send the remaining manager's credential.
  That socket is now (correctly) closed by the revocation. The test asserts the closure and uses a new connection.

Running app (`ux/coursecomp_app_test.mjs` §8, new):
- A manager opens the club Cup and the club league **from Course Management**. Each gives their own grant, and the
  Cup shows Setup.
- The owner removes the manager in Staff and sees "Access removed… open event sessions are closed".
- The manager's open Cup screen shows "Your club access changed… Open Course Management". The grant is dropped from
  the device and the Setup control disappears.
- Their league screen shows the reauth card with "Open Course Management", not the member re-link card.
- The remaining manager reopens normally.
- The revocation message is checked for 4.5:1 contrast and no horizontal scroll at 390 daylight and at 1280 signature
  and daylight.

Screenshots in this folder: `facsec8_staff_revoked_{390,1280}_{signature,daylight}.png`,
`facsec8_cup_revoked_390_signature.png`, `facsec8_league_revoked_390_signature.png`.

Final-tip results: see "Final tip" below.

## Security-aware rollback note
- **Prefer a forward fix.** FACSEC8 is additive in storage. Old builds ignore the new keys. The Org DO's new
  `alarm()` is simply never called by an old build, and pending intents stay inert.
- **Rollback to 921e9b8 (Package 7, current production):** **re-opens the shared-credential model.**
  - The console again hands every manager the event's shared secret.
  - Revocation again depends on the best-effort `rotateFacilityKeys` loop, which can abort after the first failing
    child while reporting success.
  - Mitigation already in place: club events touched by FACSEC8 hold a retired secret that was never disclosed.
    Copies a removed staff member kept from P7 stay dead. Live staff simply reopen the console. Events nobody touched
    while FACSEC8 ran still hold their P7 secret.
  - FACSEC8 grants (`fsg_`) are not understood by 921e9b8. Staff would need to reopen events from Course Management.
- **Rollback to 0866fa9 (Package 5):** that build has no club Leagues or Ryder Cups (no facility routes or owner
  marker).
  - It re-opens every later security fix listed in the Package 7 rollback plan: TOUR7 live privacy, COMMISH, INTEL-NAV
    aliases and SPECT revocation.
  - Club events created since P7 would be treated as ordinary golfer events whose only admin is the shared secret. For
    events FACSEC8 has touched, that secret is retired and undisclosed, so nobody could administer them (fail closed,
    an operational outage for clubs). For untouched P7 events, any P7 staff copy (including from removed staff) would
    become a working admin credential again.
- **Recommendation:** do not roll back below this change for an authorization issue. For an outage, roll back only
  with the owner's authorization. Afterwards, re-deploy forward as soon as possible, and have clubs reopen events from
  Course Management.

## Limitations (honest)
- **Check-then-act window.** The role is verified at the start of each request or message. A demotion that commits in
  the few milliseconds between that check and the write can still let that one in-flight op land. The F tests show
  every *later* op is refused and nothing partial is written. This is the standard check-then-act window.
- **Revoked staff can still watch.** A revoked staff socket is closed, but the client reconnects as an ordinary viewer.
  Any holder of a Cup code may watch the public board, so this is not admin access.
- **Grant expiry and auto-renewal.** Grants expire after 24 h. A staff member who keeps a club Cup open longer must
  reopen it from Course Management; the screen says so. A silent background renewal (re-calling the console with
  account credentials) is not implemented.
- **Org DO dependency.** Every use calls the Org DO. Club-event admin traffic is low, but it adds one internal DO
  round-trip per staff action. If the Org DO is unavailable, staff are refused: fail closed by design.
- **Staff roster display.** The roster still shows truncated account ids rather than names (pre-existing). At 390 px
  the Remove button overflows the row card (pre-existing CM layout; see For review).
- **Not checked on a physical device.** Physical (iPhone/PWA) acceptance of the revoked-screen states has not been done.

## For review
(a) Redundancies seen:
- The Cup screen after revocation briefly shows two stacked banners: "Offline — reconnecting" while the client
  reconnects as a viewer, then the access-changed note. The reconnect banner is transient (about 1 s), but the two
  messages compete.
- Course Management > Staff: "Revoking a member instantly removes their access." is now restated by the
  post-revocation message; one of them could go.

(b) Render timing, warm local build, from the coursecomp running-app gate:
- Revoke click to confirmation message: 101–278 (owner Remove click to confirmation, including the inline clean-up of every club event) ms.
- Course Management overview at 390: about 300–430 ms, at or above the ~300 ms bar. This is pre-existing, outside
  this slice. Run-to-run numbers are in the gate output.
- Staff roster at 390: the Remove button overflows the card's right edge for longer role labels (visible in
  `facsec8_staff_revoked_390_signature.png`). Pre-existing CM layout; not changed here, to keep the CourseMgmt.tsx
  edits minimal.

## Files
- New: `worker/facsec8.ts`, `worker/facsec8_test.mjs`, `docs/review/facsec8/*`.
- Changed: `worker/Organization.ts` (generation, intents, alarm, internal status routes, TEST seams),
  `worker/League.ts`, `worker/CupEvent.ts` (grant auth, clean-up delivery, retirement, audit, socket binding),
  `worker/facilityRoutes.ts` (console/create issue grants, fail closed, rotation removed), `worker/index.ts`
  (revoke/setrole report the honest status), `src/screens/Cup.tsx` and `src/screens/Leagues.tsx` (reauth states,
  labelled FACSEC8), `src/screens/CourseMgmt.tsx` (revocation message plus pending line, labelled FACSEC8),
  `src/lib/facilityComp.ts`, `src/lib/org.ts`, `run_all_tests.sh` (one line), and the tests listed above.

## Final tip
Run on code tip `4a1f510` (worktree; not merged; not deployed):
- `bash run_all_tests.sh`: **6077 passed, 0 failed, 141 suites green**. The baseline was 5997/140. The new suite
  `FACSEC8 facility staff authority` contributes 76/0; COURSE-COMP is now 107/0 and COMMISH 131/0 (assertions
  corrected as listed above).
  - The first full run, made while the suite was being edited, had one unrelated timing flake in
    `package B1 scoring sync (DO)`. Rerun alone it passed 21/0 twice, and it passed in the final full run.
- Running-app gates on the final SPA/worker build: coursecomp_app 194/0 (incl. FACSEC8 §8), commish_app 92/0,
  cup_commish 155/0, cup_hub 101/0, cupops_recovery 125/0, cupstats_app 151/0, cupstats2_app 59/0, hole_parity
  2099/0, intelnav_app 77/0, lgcid_readiness_app 20/0, lgcid_claimmap_app 13/0, owner5_hole_app 1578/0, p3_course
  43/0, p4_leagues 179/0, p5_pace 105/0, rshared2_addgolfers 125/0, rshared2_invite 72/0, score_ops_integrity 70/0,
  score_validity_app 42/0, sv2_correction_app 46/0, tournament_t5 120/0, tournament_t6 169/0, wslg_sync_report 10/0,
  live_scorecard_app 107/0, owner5b_round_app 79/0, integrity3_gate_shots 17/0, p0_tour_shots 39/0, tour7_shots 152/0.
  - Several gates were rerun on free ports after EADDRINUSE collisions with other agents' runs (owner5_hole,
    p3_course, live_scorecard, coursecomp).
- `node ux/premium_audit.mjs --gate` 1775/0; `node a2f_a11y.mjs` 111/0, material violations 0.
- Gates regenerate other folders' screenshots. Those were reverted; only `docs/review/facsec8/` is committed.
