# ChatGPT memo — "Consolidated Owner Directive & Commercial Readiness Review" (condensed)

Received 2026-12-22 after Package 10 work began. Supersedes ordering of MEMO10 where they overlap.
No production deploy without explicit owner authorization. Seven-state register continues.

## P0 — release blockers
1. **Canonical course identity**: stable GS2 ids separating facility / physical course / layout / tee /
   scorecard revision / geometry revision / provider ids; aliases (e.g. "The Legends of Brandybrook" vs
   "The Legend At Brandybrook" — reconcile records, not display). Same id across Everyday, history entry,
   leagues, tournaments, Cup, outings, OSM, mapper, Course Mgmt, stats/intel. Never names/approx coords/
   transient search results as identity. Auditable duplicate reconciliation preserving scores, rounds,
   handicap contributions, verified scorecards/maps, CM associations, intel, competition refs; no blind
   merges; no silent rewrite of finalized results.
2. **Course search/selection**: one shared picker; every shown course selectable; scorecard via canonical
   id; no forced "create unmatched course" when it exists; no error before a selection/failed request;
   distinguish missing scorecard vs provider outage vs missing map; no catalog records from failed lookups;
   dedupe across providers/cache/aliases. **Remove Favorites; "Favorites & Recent" -> "Recently searched"**
   (compact unique list; keep data). Name+town search, location info, nearby when authorized, partial/alt
   names, predictable order, honest loading/errors. Identical across all picker journeys.
3. **OSM hole generator (highest priority)**: Legend at Brandybrook has numbered OSM holes but GS2 shows
   "can't find course" + zero-yard holes. Trace whole pipeline (discovery, id, location, request, retrieval,
   boundary, numbering, tee/green, fairway/hazard, generation, validation, persistence, retrieval,
   rendering). Find real cause (name mismatch, missing coords, restrictive query, stale keys, unsupported
   feature forms, bad responses). Generate centerlines, tees, greens, fairways, bunkers, water, boundary;
   orient tee->green; attribution/licensing; persist under canonical id; reuse; verified geometry protected
   from automatic replacement; outage != unmapped. Confidence-based tee association; never scale scorecard
   yardage into tee coords; distinguish scorecard yardage / approx mapped tee / verified tee / GPS.
   No LiDAR/ML/aerial segmentation/paid services.
4. **Scorecard accuracy**: defects seen: par 3 shown as par 5, wrong SI, wrong/zero yardages, searchable
   courses with no usable card, misread rows, cards not tied to maps. Licensed scorecard = authority for
   scoring attrs; OSM = geometry; neither blindly overwrites. Validate holes/order/par/SI/tee names/yardage/
   rating/slope/categories/out-in-total/9-18-multi-nine. Never parse Par/Handicap rows as tees; never
   fabricate; missing yardage != 0. Validation: yardage & par vs printed totals, SI validity, OCR column
   alignment, geometry vs card same hole, suspicious diffs -> admin QA. Hole length alone != par.
   Golfers are NOT the verification workforce. Fix affected records; assess downstream (net, match,
   Stableford, handicap, FIR, GIR, intel, history); preserve strokes & audited history.
5. **Real-course regression corpus** (+ unfamiliar, multi-layout, 9-hole, bad photos): report id,
   scorecard & geometry provenance, tees, par/SI comparison, map coverage, gaps, search/load times,
   running-app screenshots. No overclaiming.
6. **Restore /mapper** as universal admin tool (any canonical course; load card + OSM; verified vs
   unverified; edit; tee/hole association; golfer-view & CM-map preview; drafts; validate; revisions;
   admin auth; provenance; protect verified). Fallback, not a substitute for auto generation.

## P1 — golfer experience & competition integrity
7. **Minus on unrecorded hole** records par-1 (par 3: suggested 3 / minus 2 / plus 4) on all surfaces.
8. **Fairway L/R** shown as unknown in Stats: verify persistence end-to-end (hole entry, scorecard, outbox,
   acks, completed, history, aggregation). Wording "Not tracked". Keep hit / miss L / miss R / miss
   untracked / unrecorded distinct; par 3s excluded.
9. **Resume**: one primary Resume; others compact; setup vs played distinguished; discard unplayed drafts;
   protect competition-linked/scored rounds; no duplicate history/stats/handicap.
10. **Leagues**: auto-generate schedule from season range (weekly Mon–Sun default / biweekly / monthly /
    custom; specific-day vs window; makeups, play-ahead, weather, holidays, special events; preview;
    generate missing future weeks w/o dupes; league timezone). Many real formats via shared engines, season
    default + per-week override, special weeks w/ points treatment, snapshot once scoring starts. Points
    editor (position, points, remaining finishers, ties, participation, weighting, preview) replacing comma
    input. Dashboard: next / when / course+tee / game / Start-Resume / standing / latest results; commish
    controls separate.
11. **Ryder Cup usability**: separate setup sections, defaults, progressive disclosure; fix "4 of 5 ready"
    mismatch, truncation, grammar, contradictory status; don't say finalized before commissioner finalizes.
    Keep Nassau 3-point. Verify traditional/halved/Nassau/team-ball/participation/totals/projected vs
    confirmed/threshold/ties/concessions/shortened/finalization; no double counting partners.
    Account + completed username required. CUP_HISTORY stays off.
12. **Shotgun compress-from-back**: 2 groups 1,18; 4 groups 1,16,17,18; 10 groups 1,10–18; 18 one each;
    19 doubles 1; 20 doubles 1,2. Labels 1A,1B,2A,2B,3,4 (no A on singles). Commish override, unavailable
    holes, 9-hole/multi-course, capacity. Explanation text full-width above cards, A/B note only when
    relevant. Same across tournaments/outings/leagues/Cup.

## P2 — Course Management & commercial
13. Personal vs CM context separation (course event opened from personal UI -> participant view, even for
    dual-role); contexts personal/commish/staff/admin/participant/guest/spectator; listings; private events
    contribute operational intel only with consent; private details not exposed to staff.
14. Course onboarding: rep account -> search facility -> claim -> verification (official contact, manual)
    -> approve/reject -> access -> staff roles; duplicates, ownership change, departures, lost accounts,
    revocation, recovery, audit, suspension, termination. Entitlements/billing architecture only (not active).
15. Guests: Everyday, private outings, private tournaments. Account required: leagues, Cup, social,
    organizers, CM. Clean conversion preserving guest rounds. Backend enforced.
16. Friends (limited): username search, invites, accept/decline, links/QR, remove, block, partner selection,
    optional sharing; no feeds/followers.
17. Registration URL + QR (copy, PNG, SVG, code, mobile page; stable; revoke/replace; closed/full/invite-only
    honest). Compact "Scan QR" (camera denial -> manual fallback; return after auth; never a credential).
18. Branding & sponsors (banner, logos, presenting sponsor, colors, preview, reuse); hole sponsors per
    event/course/layout/hole, tasteful, never obscuring map/yardage/score; secure uploads (limits, compression,
    safe formats, access control, orphan cleanup, cost control).
19. Full-screen clubhouse map: fix blue empty area; layouts full / leaderboard left / leaderboard right;
    refit on resize; options (event, groups, hole numbers, sponsors, leaderboard autoscroll); 1080p/4K;
    revocable read-only links; no private info on TVs; no wasteful polling.

## P3 — platform quality
20. Premium design (navy light + approved dark; not green); no clutter. 21. Every modal has Close; focus,
    back button, nested, PWA. 22. Performance + logo loading strategy, cold/warm measured. 23. Fix visual
    defects (overlapping banners, clipped chart values, truncation, shotgun order, map space, Cup status,
    redundant resume) and inspect similar. 24. Proactive QA. 25. Running-app gates (list of 22 journeys).
26. Capacity: 20 facilities / 400 users, 144/36 tournament; P50/P95/P99, throughput, errors, DO/storage,
    provider usage, cost; first bottlenecks. 27. Efficiency: batch, don't pause.
29. Next package: SHAs, register, root causes, course data comparisons, OSM results, identity evidence,
    screenshots, failure injection, regression, a11y, capacity, onboarding, QR/sponsors, policy decisions,
    physical checklist, release recommendation + rollback. States: implemented / functionally verified /
    independently verified / deployed / physically accepted.

## ChatGPT checkpoint review of 3f1084a (2026-12-22) — accepted as incremental; no deploy authorized
New P0 findings to resolve:
- A. Provider conversion (courseToHoles / gcToHoles): missing par -> 4; SI estimated from length; male tees exclude
  female; one SI row overwrites other tees; GolfCourseAPI rating/slope dropped; numbering by array order;
  GolfCore uses layouts[0] only. Keep unknown as unknown; keep tee categories, rating, slope, per-tee par/SI;
  never estimate authoritative attributes; audit siEstimated consumers + eligibility; audit OCR pipeline too.
- B. Search: name-only seen-set hides same-name courses in other towns/states/countries. Regression cases:
  same name diff town/state/country, same facility diff layouts, alt names, missing town, conflicting coords,
  same name diff provider ids.
- C. Alias match must only generate candidates; no persistent association without corroboration
  (coordinates, provider id, facility/layout). Blank town is not a match. Ambiguous stays recoverable.
- D. Coordinate self-heal must not borrow/persist from a weak name match (first hit). Upserts must not erase
  existing coordinates with null; protect verified location.
- E. Sanitizer: does not fix par/SI/yardage; may refill from a misread tee; refill only when all hole yards
  absent; positional. Use hole identity; handle partial/reordered/negative/implausible/9-hole/multi-nine;
  never imply verification; re-classify verified cards with structural defects.
- Brandybrook not accepted: needs authoritative card comparison (par/SI/yards/numbering/rating/slope).
- Provider: realistic response fixtures (alphanumeric ids, tee categories, layouts, missing/partial/invalid,
  429, outage, schema change); live smoke test when credentials/network exist, else report outstanding.
- Fairway: reproduce the exact owner workflow with fresh rounds (persist, reload, History, Stats).
- Tests must challenge assumptions; expected results independent of the code under test.
