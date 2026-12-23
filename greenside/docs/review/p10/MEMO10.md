# Package 10 — Commercial Readiness, Security, Reliability, Product Completion (owner + ChatGPT, 2026-12-19)
Source of truth for Package 10 scope (condensed but complete). Baseline: prod `2442a6d`, dev `2253c4f`.
Production deploy requires separate explicit owner authorization AFTER independent ChatGPT review.

## §3 Independent audit findings (HIGHEST PRIORITY — reproduce with tests, fix, keep regression)
- **A Mandatory accounts (leagues + Ryder Cups):** server-side auth for create/join/participate/score/manage on
  every HTTP, WS, legacy, deep-link path (worker/index.ts league-create + Cup-create still allow signed-out).
  Verify account ownership, not just a stored member credential. Sign-in returns to intended destination.
  Legacy users: safe migration, history preserved. Spectator/clubhouse displays keep read-only access.
  Casual everyday golf stays login-free.
- **B Test-club isolation:** worker/leagueStart.ts shared round config hard-codes env "prod", orgId null, owner null.
  League rounds must inherit authoritative env + provenance. Test activity must never reach prod course
  intelligence, real clubhouse displays, prod analytics, shared catalog, AutoMapper training, other customers.
  Audit siblings: outings, tournaments, Cups. Private golfer events stay distinct from course events but
  contribute eligible consented course intelligence.
- **C League round creation recovery:** check→reserve→create→commit spans DOs. Durable idempotent create +
  recovery. Test duplicate taps, concurrent phones, interruption at each step, commit failure after create,
  reservation expiry, lost response after commit, failed init, DO eviction, retries. No duplicate official
  entries/lost associations/phantom success/orphans. Fixed-duration reservation is not the sole guarantee.
- **D League account-bound auth:** League.ts / leagueStart.ts / leagueDash.ts — release lacks start's
  account-mismatch check; some checks accept empty account. Consistent auth for start/resume/release/submit/
  confirm/recover. Negative tests: direct API, switched account, copied credential, old app version.
- **E Cup public privacy:** publicSchemas.ts still exposes account-linked roster ids + commissioner account
  fields. Migrate to competition-scoped opaque ids + minimum projections, preserving scores, match assignments,
  commissioner authority, seat ownership, history/stats, invitations, account binding. Audit nested objects,
  dynamic keys, socket broadcasts, audit entries, chat, concessions.
- **F Invalid coordinates:** Number(null)===0 accepted as a coordinate. Reject/recover missing, non-finite,
  geographically invalid, wrong-course coords in league round creation and all course-resolution paths.
  Validate course identity, layout, tee. Never show an unrelated hole; scoring + fallback still work.
- **G Staff auth:** keep FACSEC8/CTX9; resolve remaining legacy-grant exceptions; verify account binding,
  logout, switching, demotion, revocation, expiry, reconnect across formats.

## §4 Approved owner decisions (the 10 Package 9 questions)
1. Cup individual points: each partner gets full individual credit; team standings count the match once.
2. Concessions: clear confirmation before conceding; valid concession can't be withdrawn (Rule 3.2b(1));
   authorized, audited correction of an ERRONEOUS recorded entry with reason + impact (not general undo).
3. Unfinished matches: commissioner resolves per predefined rules; suspend/resume; distinguish scheduled
   short matches from interrupted; never silently reallocate handicaps or pick winners.
4. Incorrect par: everyday golf stays playable; verified scorecard is authoritative (par, SI, yardage); block
   publication of official results that materially depend on disputed data; gross results not depending on
   par/SI not blocked; streamlined audited snapshot correction.
5. Scorecard validation: auto-investigate suspicious par/SI/yardage/transposed holes/tee association/duplicate
   layouts/placeholder data; thresholds are signals only; never overwrite verified data; extend shared
   scorecard trust to everyday, leagues, tournaments, outings, Cups; remove placeholder generation at source;
   no fabricated data.
6. Handicap allowances (USGA Appendix C, verified): individual stroke/Stableford/Par-Bogey/Max Score 95%;
   four-ball stroke + four-ball Stableford 85%; four-ball Par/Bogey 90%; singles match 100%; four-ball match
   90%; foursomes 50% of combined; Greensomes/Chapman 60% low / 40% high; best 1/2/3 of 4 stroke 75/85/100%;
   2-person scramble 35/15; 3-person 30/20/10; 4-person 25/20/15/10 by handicap. Correct rounding sequence,
   plus handicaps, 9 vs 18 holes. Organizer-configurable alternatives. Keep casual default where applicable.
   Label GS2 custom formats/unofficial handicaps vs WHS. Preserve historical calc versions + locked rules.
   Don't enable a game just because its allowance is known.
7. Chicago/Quota: configurable; 100% default allowed, labelled GS2 custom format.
8. Net + gross both in one round, strokes entered once, no duplicate cards/navigation; both selectable.
9. Money/stakes: points only. Remove/disable wagering, settle-up, payment prompts; keep historical data.
   No real payments/wagering/pools/payouts in P10 (future: separately reviewed Stripe architecture).
10. Satellite: no persistent caching/bulk download/redistribution of third-party imagery until permissions
   verified; keep improving legitimate load performance, GPS, geometry, offline scoring.

## §5 League completion
Schedule create/manage; start/resume/submit scheduled round; makeup + advance play; substitutions + approved
exceptions; locked per-event handicap/scoring rules; season points + standings; result confirm/correct/recover;
commissioner review + audit; account sync; cross-device. Keep ordinary hole view + shared scorecard; partner
confirmation before a card is official. Contextual "Today's League Round" Home shortcut only when relevant
(disappears/changes when completed/cancelled/submitted/unavailable) — no new menu category. Course leagues in
Course Management; personal leagues in golfer ecosystem; staff-who-play separated.

## §6 Ryder Cup completion
Feels like everyday GS2 + competition parts: hole view/GPS, prominent hole info, consistent strokes/putts/
fairway entry, editable scorecards with correct ownership, match status + standings, multi-course/per-session
layouts, scheduled + interrupted matches, commissioner settings + delegation, audited par/SI corrections,
account switching + cross-device, durable queued-score replay. Complete + verify Cup History/Stats integration
(corrections, substitutions, concessions, shortened, deleted, finalized). CUP_HISTORY stays OFF in prod.
No invented personal stats where individual strokes weren't recorded.

## §7 Unified game catalog
Next phase into leagues/outings/tournaments using the same definitions, format picker, engines, validation.
Each offered format: correct engine, complete inputs, correct handicap, clear results, natural UX, automated +
running-app verification. Don't expose unfinished games.

## §8 Course management + scale
Verify full course-management journey (outings, tournaments, leagues, Cups, live intelligence, clubhouse,
staff, course info/settings). Independent events contribute eligible course intelligence (consent/privacy).
Load test: minimum 20 courses, 400 registered golfers, concurrent rounds + score updates, simultaneous events,
management + clubhouse viewers, reconnect bursts, offline replay; plus higher loads to find limits. Report
request counts, latency percentiles, errors, storage ops, CPU, socket behaviour, cost assumptions.
Registered ≠ concurrent active users.

## §9 Flow/visual
Keep Coastal/Apex + design system. Fix overlapping controls/banners, inconsistent scorecard actions, bulky
headers, redundant info, unnecessary scrolling, misalignment, inaccessible dismissal, remaining native
confirms, wrong loading/offline/error states. Low power never compromises GPS/scoring. Remove dead UI +
duplicate nav. No new app-wide redesign. Verify real screens mobile/tablet/desktop by journey.

## §10 Performance
First usable hole view, fast hole switching, cached course metadata (where permitted), efficient requests/
storage, durable score sync, offline recovery, safe PWA updates, responsive dashboards. CSS split/preload/
threshold changes only with measured benefit. STORE_JOURNAL stays OFF in prod. No new DO classes/migrations/
services/recurring costs.

## §11 Course data
Merrill Hills hole 9 snapshot correction (only via authorized workflow on the actual snapshot — never claim
done otherwise); Legends hole 8 tee association; Merrill Hills hole 17 par; Wanaki + queued catalog anomalies;
wrong coordinates; transposed yardage columns; missing/unreliable scorecards. Carry forward mapping roadmap
(NAIP, LiDAR, OSM, independent catalog). No paid services/training/unlicensed collection.

## §12–14 Process + deliverable
Efficiency protocol in CLAUDE.md. Seven-state register; reconcile stale entries (Package 8 + 9 deploy status);
distinguish automated / independent review / deployed / physical owner acceptance (never self-mark the last).
Final consolidated review: exact SHAs, implemented requirements, reproduced+fixed findings, before/after perf,
full regression totals, running-app journeys, security + failure-injection evidence, capacity + cost,
screenshots, outstanding + limitations, open owner decisions, release + rollback plan. Nothing silently dropped.
