# INTEL8: unified course intelligence correctness and privacy (Package 8, memo §5)

Status: committed in worktree bdcc298; not merged/deployed. (Code tip f59dcdf; full suite run there; this SHA adds evidence only.)

## Reviewer finding, reproduced

`src/lib/intelDedup.ts` (INTEL-NAV) folded two projections into one group when they were on the same facility,
shared at least one identified account that was at least half of the SMALLER identified group, and had activity
windows within 30 minutes of each other.

`worker/intel8_test.mjs` §1–2 keeps that rule verbatim as `OLD_RULE` and shows it folding three legitimate groups:
- a club outing four-ball (4 identified) and a different group 12 min behind it: an everyday round its member W hosts for two guests and shares signed in (W is its only identified member, so 1 of 1 = "half the smaller group");
- the same four-ball and a league pairing of two of its members teeing 25 min later;
- a golfer's morning Ryder Cup singles and the same golfer's afternoon everyday round (21 min gap, inside the 30-min slack).

In each case the second group disappeared from the board, the counts and the TV. None of them is folded now.

## What changed

### 1. Association model (src/lib/intelDedup.ts, `assessPair`)

Two groups in two different scoring objects are **proven** to be one physical group only if ALL of:
- **Same physical course.** Same facility key AND a compatible course identity:
  - catalog course id equal when both carry one;
  - overlapping nines / hole numbers (a front-nine loop and a back-nine loop are different courses).
- **No conflicting stable association.** Two projections of the same event never associate: two Cup sessions/matches of one Cup (`cup:CODE#…`), or a tournament round and its `R<n>` child (`state.tourParent`). They are distinct groups by construction.
- **Participation.** Shared identified members are at least half of the identified members of BOTH groups (was: of the smaller one).
- **Consistent timing.** First recorded holes within 15 min, and a hole-by-hole match: every hole both recorded is within 8 min, on at least 2 holes, or at least **3** when only ONE golfer is shared. One shared golfer is never enough on its own.

**Contradictions prove two groups**, and nothing is associated:
- activity windows that do not overlap (slack cut from 30 to 10 min);
- any common hole recorded more than 20 min apart;
- starts more than 45 min apart;
- simultaneous first holes on different tees (split start).

**Anything in between is `uncertain`.** Both groups stay on the board and are counted (golfers are still counted once by identity). Each is marked:
- `_maybe` / client `maybe`;
- `intel.groups[].assoc = "uncertain"` with `maybe: [formats]`;
- `intel.dedup.uncertain` and `intel.dedup.possible: [{a, b, reason}]`.

Pace spacing and bottlenecks skip the pair (`maybeSame`), so a possibly-identical pair is never reported as one group holding the other up.

**Proven folds** are recorded as `assoc = "proven"` with `also`, and `merged[].evidence = "proven"`.

**The kept side is time-stable.** Order: format rank, then the club's own projection, then the object key. INTEL-NAV ordered by stamp count, which grows during play and could flip the kept group, and with it the TV number.

**Guest-only groups** (no identity) never take part. Folding removes only the duplicate group, never the other groups of its round.

**Staff view.** `CmIntelSummary` shows a dashed note when there are uncertain pairs: "1 possible duplicate: groups that share a golfer and are out at the same time, but could not be confirmed as one group. Both are shown and counted." It lists them as "Ryder Cup and Everyday group · unconfirmed". The "counted once" note appears only for proven folds.

### 2. Multi-course events and split starts

**Multi-course (src/lib/paceField.ts).** `resolveFacilities` gives each catalog course its own key (`<facility>|cid:<id>`) when rounds on one facility name two or more different course ids. As a result, groups on North #5 and South #5 are not spaced against each other or associated.
- Rounds without a course id keep the plain key.
- A single-course facility is unchanged, so TV keys and spacing are unchanged.
- Cup sessions now carry their snapshot's `catalogCourseId` as `state.courseId`.

**Split / shotgun start (src/lib/pace.ts, `inferStartPos`).** An explicit tee-sheet start (`groupStarts`) wins. Otherwise a group whose recorded progression clearly began on another tee is attributed to that tee. This covers Cup matches, shared everyday/league rounds and unlabelled outing groups, none of which carry a start label.
- The start is inferred only when the earliest recorded hole is at position 3 or later.
- The recorded order must fit a route from there at least as well as one from the 1st tee.
- The route must not imply implausibly fast play: holes 1–4 entered a minute after hole 6 is a back-fill, not a 5th-tee start.

Provenance is exposed per group as `startEvidence`: `tee-sheet`, `progression` or `default`.

### 3. Tournament child rounds past R8 (worker/intelChildren.ts, worker/index.ts loadOrgRounds)

Every child the tournament's own round count names is read, in parallel (INTEL-NAV read them one after another and stopped at R8). The hard cap is `TOUR_CHILD_MAX = 12`, well above the configured maximum (cleanConfig clamps to 4 rounds, or 5 for a knockout), so a corrupt count cannot fan out. A child must still:
- name this parent (`tourParent`);
- belong to the club and the club's environment;
- have players.

**Not done: children of a *shared* golfer-organized tournament.** Only the parent's code is consented and aliased. Withdrawal purges, consent re-checks and alias scrubbing are all keyed per shared code, so adding child codes needs that machinery extended first (see Limitations).

### 4. TV numbers: stable and anonymous

- TV registry keys are unchanged (internal `code:group`).
- The kept side of a fold is now time-stable, so the kept group's number survives the uncertain-to-proven transition (tested).
- The TV payload carries no codes, aliases, account tokens or player ids for any source (tested across outing, league, everyday and Cup).

### 5. Protected per-club aliases (worker/intelUnify.ts, worker/Organization.ts)

**Before:** the alias was `S` + 10 hex of SHA-256(`pace-alias:<org>:<CODE>`). Anyone with a code and a club id could compute it.

**Now:** `S` + 10 hex of **HMAC-SHA-256(clubKey, `pace-alias:<CODE>`)**.
- `clubKey` is 32 random bytes kept in that club's existing Organization DO under the plain storage key `aliasKey`. It is created lazily, inside `blockConcurrencyWhile`, by the worker-internal `POST https://do/alias-key`.
- No new DO class, no migration.
- No public route reaches it: the `/api/org/:id/<action>` list is a fixed allow-list. Tested: `/api/org/:id/alias-key` does not return it, and the org view, board and reports never carry it.
- The key is never rotated. A club reset deletes named keys only, not `aliasKey`. So aliases are stable for the club, unlinkable across clubs, and not derivable from public codes.
- The worker caches keys per isolate (at most 500 entries). This is safe because the key never changes.
- **If the key cannot be read, the request fails closed:** that request uses a random key. Staff then see unstable aliases, never a code or a derivable alias, and inbound actions on them simply do not resolve.

**Staff-visible alias strings change once** when this ships. The format is unchanged (`S` + 10 upper-case hex). The tracking numbers, ranger marks and sightings are stored under the real code inside the club, so they carry over.

**Inbound transition:** a staff action sent with an already-displayed legacy alias still resolves. It only maps back to a code the club already holds, for a route that already authorized the actor. The legacy alias is never emitted again.

### 6. Provenance in merged views

A fold removes the duplicate group. It never blends the duplicate's stamps into the kept group or relabels them. The kept group's hole, pace and clock evidence remain its own:
- `measured` only from a validated GPS fix or staff sighting;
- `score-entry` from score-submission timing;
- `estimate` from estimated progression.

Tested: an owned outing with a GPS fix absorbing an everyday duplicate keeps its own thru and its own evidence classes.

## Shared-file edits (minimal, labelled [INTEL8])

**worker/index.ts** (FACSEC8 also edits this file):
- one import line;
- `bindAliasStore(env.ORG)` after `orgStub`;
- the child-round loop rewritten in place as a parallel map;
- `maybe` added to `clientRounds`.

No facility-authorization code was touched.

**worker/Organization.ts:** one worker-internal `/alias-key` block.

**src/styles.css:** one delimited `/* INTEL8 */` block at the end.

**src/components/intelnav/CmDashboards.tsx:** the uncertain note (not a DESK8 hotspot file).

## Test evidence

| Suite | Result |
|---|---|
| worker/intel8_test.mjs (new, registered; bundle `worker/_intel8_entry.ts`) | 55 passed, 0 failed |
| worker/intel8_routes_test.mjs (new, registered; full worker) | 23 passed, 0 failed (board with a 10-round tournament: ~20–27 ms) |
| ux/intel8_app_test.mjs (new running-app gate, INTEL8_PORT) | 51 passed, 0 failed |
| worker/intelnav_unit_test.mjs | 42 passed, 0 failed |
| worker/intelnav_routes_test.mjs | 89 passed, 0 failed (was 67; +uncertain-then-proven through the routes) |
| worker/p5_intel2_routes / p5_intel3_routes / cid_consent_routes / lgcid_consent_routes | 52/0 · 50/0 · 70/0 · 28/0 |
| worker/p5_intel_test.mjs (F unit) | 117 passed, 0 failed (caught a real defect in the first start-hole rule: a lone hole-3 stamp of a group that scored 1–3 was read as a 3rd-tee start; fixed by requiring the scored holes to run from the inferred tee) |
| ux/intelnav_app_test.mjs | 77 passed, 0 failed |
| ux/p5_pace_test.mjs | 105 passed, 0 failed |
| Full suite `bash run_all_tests.sh` (at f59dcdf) | **6081 passed, 0 failed, 142 suites green** (baseline 5997/0 over 140 suites + the 2 new INTEL8 suites; RESULT: PASS, 810 s) |
| `node ux/premium_audit.mjs --gate` (PA_PORT=18994) | 1775 passed, 0 failed (P0 0 · P1 19 · P2 76 grouped findings, unchanged categories) |
| `node a2f_a11y.mjs` | 111 passed, 0 failed, 0 material violations |

**What intel8_test covers:**
- the reviewer's case (old rule folds, new rule keeps both and marks them uncertain);
- a few shared accounts with a 25-minute gap;
- successive groups on one golfer;
- split start with a shared golfer;
- two matches of one Cup;
- a tournament round and its child;
- guest-only groups preserved;
- genuine dual projection (league + everyday of one group, folded once);
- Cup + everyday: uncertain after one hole, proven after three, with a stable TV number;
- a stable kept side;
- the uncertain pair is never "held up" by itself;
- provenance kept through a merge;
- start-hole inference (10th tee, 1st tee, back-fills), a two-tee Cup start, tee-sheet precedence;
- multi-course keys, North/South never associated, a defence-in-depth course-id check, nine-hole loops, multi-course Cup course ids;
- child codes R2–R12 and the cap;
- anonymous TV across four sources;
- HMAC alias format, stability, cross-club unlinkability, not the legacy hash, scrub, and legacy inbound.

**What intel8_routes_test covers:**
- per-club random keys, stable;
- the board uses HMAC(key, code) and never the legacy alias or the code;
- the key is never reachable or echoed;
- ranger actions by the new alias and by the legacy alias;
- marks and the TV number keep working;
- another club cannot use this club's alias;
- a 10-round tournament: R2–R10 all on the board, a stray child naming another parent refused, round 9's progression read, no intra-event association.

### Failure injection (mutation applied to source, bundle rebuilt, suite rerun, source restored)

| Mutation | Result |
|---|---|
| M1 participation back to "half the smaller group" | intel8 51/1 (fails) |
| M2 timing not required for proof | 50/2 (fails) |
| M3 30-minute slack restored | 50/2 (fails) |
| M4 same-event rule removed | 50/2 (fails) |
| M5 course-id check removed | 52/1 (fails) |
| M6 uncertain pairs not marked | 48/4 (fails) |
| M7 start-hole inference off | 49/3 (fails) |
| M8 kept side ordered by stamp count (INTEL-NAV) | 51/1 (fails: TV key flips) |
| M9 aliases back to the public-input hash | routes 16/7 (fails) |
| M10 multi-course split off | intel8 49/3 (fails) |
| M11 child cap back to R8 | routes 20/3 (fails) |

The M1–M8 and M10 counts were taken before the M5 defence-in-depth assertion was added (52 assertions then, 53 now), so a rerun today shows one more pass for each. The failures are unchanged. M5 was measured after that assertion was added (52/1 of 53).

### Existing assertions corrected (they validated defective behaviour)

- **intelnav_unit_test `OVERLAP_SLACK_MS === 30 min` → 10 min.** The 30-minute slack is what let successive groups associate.
- **intelnav_routes_test and ux/intelnav_app_test seeded the Cup/everyday duplicate with ONE common hole** and required a fold. One shared golfer plus one hole is exactly the weak evidence the reviewer rejected. The seeds now score three aligned holes. The routes test additionally asserts that after one hole both groups are kept and marked uncertain, and that neither carries a code.
- **intelnav_routes, p5_intel2_routes, p5_intel3_routes, cid_consent_routes, lgcid_consent_routes** computed the staff alias from public inputs (SHA-256 of org + code). They now read the club key from the Org DO (`loadAL`) and compute the HMAC. p5_intel2 also asserts that two clubs have unrelated aliases for one round.

## Premium bar / UI

The Live Course summary was checked:
- with the uncertain note at 390 and 1280 in signature, daylight and battery;
- at 320 with larger text (note text at 16 px);
- after proof (390, signature and daylight).

Results:
- contrast ≥ 4.5:1 for the note text, list items and the muted "unconfirmed";
- no overflow;
- no codes on screen.

Screenshots are in this folder: `*_live_summary_uncertain.png`, `*_live_uncertain.png`, `*_live_summary_proven.png` and `mobile_320_signature_live_summary_uncertain_largetext.png`. The note is plain text with no controls, so there are no tap targets.

## For review

**(a) Redundancies**
- The Live Course "Congestion at hole N" banner and the summary evidence chips both summarise field state above the tabs. This is a candidate for one strip.
- The CM Overview "on course" stats still repeat the Live summary counts (already noted by INTEL-NAV).

**(b) Slow pages** (render_timings.json, warm local build, navigation to `.inav-sum`)

| Live Course view | ms |
|---|---|
| 390 signature / daylight / battery | 509 / 319 / 329 |
| 1280 signature / daylight / battery | 356 / 392 / 262 |
| 320 | 509 |
| proven 390 signature / daylight | 586 / 469 |

Every view except 1280 battery (262 ms) is over ~300 ms; an earlier run had 1280 battery at 655 ms, so the spread between runs is large. Most of the time is the CM bundle plus the first board poll, as INTEL-NAV measured (201–569 ms). The board route itself took 20–27 ms in the worker test with a 10-round tournament.

## Limitations

- **Identity coverage is still thin.** An everyday or league round identifies only its verified sharer. Two projections of one group shared by two *different* golfers share no identity and are never associated (they are counted twice). This is correct by the "never guess" rule, but it is a counting gap. Cup team-ball slots carry no identity.
- **An uncertain pair is counted as two groups** and is excluded from spacing/bottleneck detection against each other. If they really are two groups (e.g. the four-ball and the group 12 min behind it), a congestion signal between them is suppressed until the evidence resolves.
- **Thresholds are judgement calls** and need owner review: 8 min per hole, 20 min contradiction, 15/45 min start, 2/3 aligned holes, 10 min window slack.
- **Start-hole inference** does not infer a start on position 2. One unscored opening hole is too common to read as a different tee.
- **Shared golfer-organized tournaments** still contribute only their parent (round-1) object. The children's codes would need consent re-check, withdrawal purge and alias scrubbing extended to child codes first.
- **The multi-course split relies on catalog course ids.** Rounds without one keep the plain facility key and are compared with both courses' rounds as before.
- **Staff-visible alias strings change once** on deploy (documented above). Legacy aliases are accepted inbound only.
- **No production deploy and no flag changes.** This forward fix is compatible with stored data:
  - the new `aliasKey` storage key is created lazily;
  - TV and ranger keys are unchanged;
  - old SPA clients ignore the new `maybe` / `assoc` / `startEvidence` fields.
