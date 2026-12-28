# GSS — Course Intelligence (pace-of-play + performance analytics) — committed requirement

**Status (2026-12-28):** A and B live since Package 15. C and D built in Package 16 Phase A, on development, NOT deployed.
Derived from the shared scoring records; there is no separate stats system.

## How every Course Intelligence figure is worked out (Package 16)

Code: `src/lib/courseIntel.ts` (pure), `GET /api/org/:id/intel`. Screen: Course Management, Reports, Course intelligence.

**Whose rounds count.** Only the club's own outings and tournaments, and league weeks once final. Never: a round shared for
pace, everyday golf at the course, a Ryder Cup, a simulator round, the GS2 Test Golf Club, a scramble or other team ball.
A club sees only its own events.

**Which course, which holes.** One course and one layout at a time. A course is its catalog record (merged records count as one), or
its name together with its town or position; two courses of one name in two towns are two, and a name alone joins nothing. A
layout is the nines that were played: 18 holes, front, back, or the named nines in order. At a course with several named nines a
round that does not say which one it was is listed by itself ("Nines not recorded"), never added to one of them, nor to another
round of the same tournament or league week: sharing an event does not prove the same course or holes. One group's league round can
never reach the minimum, so it is counted as activity and not offered as a choice.

**Events.** The event list holds every event at that course: outings, tournaments (all rounds as one), final league weeks,
scrambles and other team events, and Ryder Cups. Those without a golfer's own scorecard say so and show no average.
"All club activity" covers every course and format in the period; the other filters do not change it, and the screen says so.

| Figure | Rule | Shown when |
|---|---|---|
| Average score, to par | Complete cards only, each against the par of that golfer's own tee | 5 different rounds by 3 golfers |
| Average by hole, hardest and easiest | Every scored hole of a finished event | 5 different rounds by 3 golfers on that hole |
| Birdies, pars, bogeys | Share of scored holes | same |
| Fairways | Hit, of tee shots recorded on par 4s and 5s | 5 different rounds by 3 golfers **who recorded it**; fourteen fairways in one round are one round |
| Greens, putts | Of holes where putts were recorded | same |
| By tee, by handicap range, by day, week or month | The same rules inside each group | same, in that group |
| Pace | The pace report's own figures (`src/lib/paceReport.ts`) | its own rules |

- Below the minimum the figure is **withheld**, with how many more are needed. Something nobody recorded has no figure; it is
  never 0. Golfers are counted by account and by name, and the smaller count is used, so one person cannot count twice.
- The answer holds totals only: no name, account, round code, single card or position. Club staff only. Consent and staff access are
  read again as the last thing before the answer leaves: withdrawn or removed while it was being read, it is not in it. The screen
  forgets everything when access is refused or the account or club changes. At most 80 events and 400 days in one reading; the screen says when the limit was reached.
- Nothing is stored for it. It is worked out when the screen is opened, so a corrected score is right at the next opening.

## A. Live course operations
Active groups + current holes; GPS-based pace tracking **with consent**; time-on-hole; waiting time between
holes where reliably measurable; group spacing; pace vs course-defined targets; delayed groups; bottleneck
**origin** vs downstream congestion; projected finish times; ranger-friendly mobile views; clubhouse
desktop + TV monitoring (reuse the existing Clubhouse board).

**P5 increment (review branch, not deployed):** active groups + current hole, pace vs a course-defined
target (org setting; par-weighted per hole; 9 holes = half), group spacing (holes + estimated minutes,
shotgun-aware), bottleneck origin (stacking or tight gap behind a behind-pace group; the most-behind group is
named as the cause), projected finish, ranger list with persisted "contacted" marks, clubhouse TV board.
Limits: no per-hole timestamps exist, so time-on-hole / waiting time are NOT measured — position is GPS hole or
holes scored, gaps are estimated from the target; pace needs the outing's scheduled start (no start ⇒
"Pace unknown"); sequential tee times assume the org's fixed interval.

## B. Historical pace analytics
Average / median / percentile round durations; **9 vs 18 separately**; per-hole playing + waiting times;
bottleneck frequency + severity; pace by day/time/season/group-size; pace by event + scoring format; % of
rounds meeting pace targets; historical trend comparisons.

## C. Hole & course performance
Avg gross + to-par; scoring distribution; eagle/birdie/par/bogey/double+ rates; **observed hole difficulty**
(distinct from official stroke index); FIR (par-3s excluded from opportunities), miss direction; GIR; avg
putts; 3-putt %; scrambling / up-and-down / sand-save where supported; performance by tee/layout/handicap
range; course-wide + hole-specific trends; **sample sizes + coverage** shown.

## D. Course-management experience
Clean dashboard with actionable insights; hole-by-hole drill-down; date/tee/layout/event/format filters;
comparison periods; course-defined pace targets; export; responsive desktop/tablet/mobile.

## Data integrity & privacy (shared ecosystem)
Source analytics from everyday golf, leagues, outings, tournaments, Ryder Cups + existing GPS/scoring. **No
separate stats system.** Deduplicate the same round across parallel competitions (reuse the tournament
"one scorecard → many projections, one history record" rule, GSS_TOURNAMENT_DESIGN §11.2); exclude team-ball
results from individual stats; separate provisional vs authoritative; re-derive on authorized score
corrections; **unknown ≠ zero**; correct denominators (FIR excludes par-3s); handle incomplete / WD /
shortened / weather-delayed rounds; distinguish group pace from individual activity; account for shotgun
starts, different starting holes, nine-hole layouts; handle GPS gaps / inaccurate fixes / disabled sharing;
show sample size + confidence; respect privacy, location consent, org permissions, retention; **no
cross-course / cross-org leakage**; don't expose private historical GPS tracks unnecessarily.

## Architecture & cost (reuse-first)
Reuse Cloudflare Workers + authoritative scoring records (GolfRound) + Organization DO permissions +
Clubhouse board. Evaluate **incremental aggregation** (push settled-score + position deltas into a bounded
per-course/per-hole rollup, not a growing blob — reuse the B1 sharding pattern where a rollup can exceed the
~128KB per-value cap), **sampling**, **retention limits**, correction handling, query performance. **Do not
assume unlimited GPS storage or unrestricted polling.** Avoid battery drain (sane GPS cadence, consent-gated).
**No Firebase, no paid analytics service, no new infra** without explicit owner approval.

## Competitive acceptance (dated evidence)
Benchmark vs **Tagmarshal** (pace-of-play + course-intelligence market leader: GPS tags on bags/carts,
real-time bottleneck alerts, 360° coverage, historical dashboards, ranger/clubhouse views — golf.com /
thegolfwire, verified 2026-12-14), **Golf Genius** (events/analytics) and relevant golf-analytics products.
GSS differentiator: **phone-GPS + existing scoring, no hardware tags** — lower cost, consent-gated. Each
committed capability must independently meet **minimum parity, target above-market**, dated evidence,
measurable acceptance; **no averaging away** weak capabilities.

## Roadmap & gates
Phased within Course Management; live ops + historical pace + hole/course performance as separable slices.
Permanent acceptance gates: consent + privacy + org isolation verified before any GPS pace feature ships;
unknown-≠-zero and correct denominators verified before any performance stat ships; dedupe-across-competitions
verified before aggregate stats ship.
