# Commercial and administrative readiness (Package 12 final, workstream H)

Written against dev `aff53d7` plus this workstream's commit. Nothing described here activates billing, charges
anyone, contacts production, or changes a default. Every new switch is off until the owner sets it.

How to read this document: each area has four parts. **Exists** is what is in the code today. **Enforced on the
server** is what a modified app or a hand-written request cannot get around. **Missing** is what a commercial
launch would still need. **Owner decision** is what only the owner can settle.

Tests named below are in `greenside/worker/`. The two new ones are `p12f_commercial_test.mjs` (121 checks) and
`p12f_tenant_matrix_test.mjs` (534 checks).

## Summary

| Area | State |
|---|---|
| Course registration and ownership verification | Not built. Club creation is closed in pilot and unverified at general availability. |
| Course representative onboarding | Not built beyond "the creating account becomes the owner". |
| Staff invitations, permissions, revocation | Built and enforced on the server. Two gaps listed. |
| Platform administrator accounts | Built, off. Activation runbook and lock-out safeguards added in this workstream. |
| Account lifecycle | Recovery built. Data export added (server only). Deletion not built. |
| Feature entitlements | Added: one server check, grants everything today, denial proven enforced. No payment provider. |
| Tenant isolation | Verified: every organization route refuses another club's owner (new test matrix). |
| Administrative auditing | Good for course data and administrators. Club staff changes are not audited. |
| Data retention and recovery | Partly defined. No backup or restore procedure of our own. |
| Operational monitoring | Added: read-only health endpoint. Request and error counting is available but off. |
| Abuse prevention | Broad rate limiting exists. Gaps listed. |
| Cost visibility | Estimate below. No measured production figures were read. |

## 1. Course registration and ownership verification

**Exists**
- `POST /api/org/create` creates a club ("organization"). The signed-in account that creates it becomes its only
  owner. The club has a name, an environment (`prod` or `test`) fixed at creation, and a `plan` field (always
  `free`).
- The whole Course Management area is controlled by `COURSE_MGMT`: unset = off (503), `pilot` = only the test club
  works and club creation answers 403, `ga` = anyone signed in can create a club.
- A club is **not linked to a catalog course**. Choosing a course for an event gives the club no rights over that
  course's data, and gives the course no rights over a golfer's private event (`worker/facilityAuth.ts`).

**Enforced on the server**
- Club creation needs a signed-in account, `COURSE_MGMT=ga`, and (new) the `course.management` entitlement for
  that account.
- A club's environment can never be changed after creation, so test data cannot become real data.

**Missing**
- Any proof that the person creating "Brandybrook Golf Club" represents Brandybrook. At `ga` today, anyone could.
- A link from a club to its catalog course(s), with rules for who may claim a course and how a dispute is settled.
- A review queue (request, evidence, approve or reject, audit) and a way to suspend or close a club. The new
  entitlement override can stop a club creating new events, which is a partial suspension only.
- Duplicate-claim handling, club closure, and transfer of a club when a course changes hands.

**Owner decision**
1. How ownership is verified: manual review by you (recommended first), a code sent to the course's published
   phone or email, a domain check, or a signed agreement.
2. Whether `COURSE_MGMT` ever goes to `ga` (open self-service), or clubs are created only by you after
   verification. Recommendation: keep creation closed and add an owner-only "create a club for this account" action.
3. What a verified club may do with its course's catalog data (nothing today; scorecards stay authoritative and
   are edited only in Course Data Admin).

## 2. Authorised course representative onboarding

**Exists**
- The creating account is the owner. Ownership moves only by a two-step transfer: the owner starts it, the target
  account accepts, the owner applies it. A club can never have zero owners.
- Platform owners can create the test club for themselves (`POST /api/org/test-club`).

**Enforced on the server**
- Only an owner can grant or remove the owner role; an admin cannot promote anyone, including themselves, to owner
  (`worker/org.ts` `canChangeRole`, `wouldRemoveLastOwner`). Tested in `phase1_org_test.mts`.

**Missing**
- An onboarding journey: invitation from the platform to a named representative, acceptance of terms, first-run
  setup (course link, branding, staff), and a record of who was authorised and by whom.
- Terms of service and a data processing agreement for clubs.
- Recovery when a club's only owner leaves the course or loses their account. Today that needs a platform owner to
  act directly on stored data; there is no audited route for it.

**Owner decision**
4. Terms a representative must accept, and who signs for the course.
5. Whether a platform owner may reassign a club's ownership on documented request (an audited "club recovery"
   route would be the build).

## 3. Staff invitations, permissions and revocation

**Exists**
- Five roles: owner, admin, manager, proshop, viewer. Seven actions in an explicit table (`worker/org.ts`): view,
  run the board, manage events, see contact details and export, edit branding, manage staff, transfer ownership.
- Invitations: an owner or admin creates an invite for a role; it is a single-use 8-character code valid 7 days;
  a signed-in account accepts it.
- Revocation and role change take effect at once. A removed or demoted member's grants on club events are refused
  from the same write, and a clean-up of their open connections runs and reports its real status
  (`worker/facsec8.ts`, tested in `facsec8_test.mjs`, 76 checks).

**Enforced on the server**
- Every organization route reads the caller's **current** role from the club's own record on each request. The
  copy of memberships kept on the account is for display only and never authorises anything.
- Contact details and registration export need manager or above; proshop and viewer never receive them.

**Missing**
- Invites are not bound to a person. Whoever holds the code and is signed in can accept it. There is no limit on
  wrong codes per club (a signed-in account could guess; 8 characters and a 7-day life make this slow, not
  impossible).
- No list of outstanding invites with a cancel action in the server contract that is audited.
- Staff changes (invite, accept, revoke, role change, transfer) are **not written to an audit trail**. Ranger
  actions are (`ranger-audit`).
- No "sign out this staff member everywhere" beyond revocation, and no time-limited staff access.

**Owner decision**
6. Whether invites should be bound to a username or email, and whether a club owner must confirm each acceptance.

## 4. Platform administrator accounts

**Exists** (built in round 3, off by default)
- Individual GS2 accounts with an `owner` or `data-admin` role, 30-minute sessions, the role re-read on every
  request, immediate revocation, named audit rows. See `docs/review/p12/P12R3_ADMIN_ACCOUNTS.md`.

**Added in this workstream**
- `GET /api/admin/readiness`: a read-only preflight the owner reads before changing any switch. It names mistyped
  owner ids, counts the owners who could sign in, and says whether each switch is safe.
- A last-owner guard: with the shared password off, the only owner cannot be removed or demoted.
- A tested emergency recovery: locked out with the password off, one dashboard variable restores owner access, and
  the password (in recovery mode) grants an owner who then signs in.
- The runbook: `docs/review/p12/final/ADMIN_ACTIVATION_RUNBOOK.md`.

**Enforced on the server**
- One gate (`adminGate` in `worker/index.ts`) authorises every `/api/admin/*` route. Owner-only routes refuse a
  data-admin. The app's menus are convenience only.

**Missing**
- A screen for the preflight (endpoint only today).
- A record of administrator sign-ins, and a limit on wrong passwords per address.
- The Clubhouse and Outing dashboards still ask for the password on their own screens.

**Owner decision**
7. Whether and when to switch accounts on, and the resting key mode. Recommendation: accounts on, key in
   `recovery`, two owners. Do not use `off` until the preflight has a screen.

## 5. Account lifecycle: recovery, export, deletion

**Exists**
- Recovery: username and password sign-in on any device; one-time recovery codes; a platform owner can reset a
  password (`POST /api/admin/account-reset`); rotating the device secret signs other devices out.
- Round deletion with a 30-day restore window, following the account across devices.

**Added in this workstream**
- `GET /api/account/export`: the signed-in account's own data as one downloadable JSON document (name, username,
  rounds, test rounds, friends, handicap seed, preferences, club memberships, recently deleted rounds). It never
  contains the account secret or password material. Limited to 20 per hour per account.

**Enforced on the server**
- Export needs the account's own id and secret. Another account's export contains only that other account's data
  (tested, section F).

**Missing** (see "Gap stream 4 follow-up" below: a deletion REQUEST and the export button now exist; deletion itself still does not)
- **Account deletion.** There is no way for a golfer to delete their account. This is the largest lifecycle gap.
  A correct deletion has to: confirm identity again; refuse or hand over when the account is the only owner of a
  club, the only commissioner of a league or Ryder Cup, or a platform owner; erase the profile; release or
  tombstone the username; remove the account from clubs, friends lists and rosters; and decide what happens to the
  golfer's name and scores inside other people's shared rounds. It was not built here because each of those is a
  product decision and a mistake is irreversible.
- A button for export in the app (the endpoint exists; no screen calls it yet).
- Email. There is no email address on an account, so there is no emailed password reset and no way to notify a
  golfer. Recovery depends on the golfer having set a password or saved recovery codes.
- A privacy policy and a published retention statement.

**Owner decision**
8. Deletion policy: what happens to a deleted golfer's scores in other people's rounds (recommended: keep the
   scores, replace the name with "Deleted golfer"), whether a username can be reused, and the waiting period
   before deletion is final (recommended: 30 days, matching round deletion).
9. Whether to collect an email address (it enables reset and notices, and creates a duty to protect it; a paid
   email service is currently ruled out).

## 6. Feature entitlements

**Added in this workstream** (`worker/entitlements.ts`)
- One check, `entitled(subject, feature)`, used by every commercial gate. A subject is an account (`acct:<id>`) or
  a club (`org:<id>`). Two features exist:

| Feature | Meant for | Routes gated today |
|---|---|---|
| `league.personal` | a future personal league subscription | `POST /api/league/create` |
| `course.management` | a future Course Management subscription | `POST /api/org/create`; `POST /api/org/:id/outing`, `/tournament`, `/league`, `/cup` |

- **Today every plan grants every feature**, so with no override stored nothing is denied and behaviour is
  unchanged.
- A denial exists in one form: an owner-set, audited override for one subject and one feature
  (`GET` and `POST /api/admin/entitlements`, owner only). It doubles as a way to stop one account or club
  creating new things.
- **No payment provider, no prices, no checkout, no customer records.** A future subscription would write the
  plan; the table `PLAN_GRANTS` is where a plan's features are narrowed.

**Enforced on the server** (tested, section C)
- A denied account's league creation answers 403 `not-entitled` and returns no league code or admin secret.
- A denied club's outing, tournament, league and Ryder Cup creation each answer 403 and create nothing.
- Other accounts and other clubs are unaffected. Clearing the override restores access.
- A non-member asking about a denied club is refused as a non-member; the club's entitlement state is not
  disclosed to another tenant.
- Every set and clear is recorded with the acting credential, subject, feature and reason.

**Deliberate limits**
- Only **creation** is gated. Scoring, reading, and finishing anything that already exists are never gated: a
  lapsed entitlement must not strand golfers mid-round or hide their history.
- If the override store cannot be read, the plan decides (granted today). An outage therefore never blocks golf.
  When a plan stops granting a feature, that denial needs no store read and still holds.
- The test club is not gated and cannot be given an override.
- The app shows the server's refusal message; there is no upgrade screen, because nothing is for sale.

**Missing**
- Plans, prices, a payment provider, receipts, tax, refunds, trial and grace periods, dunning.
- A stored plan per account (clubs have a `plan` field; accounts do not).
- Entitlement checks on more than creation, if you later want read-only modes for lapsed clubs.
- A golfer joining a league, a Ryder Cup creation and a private tournament are intentionally not gated.

**Owner decision**
10. What is paid: personal leagues, Course Management, both, and what stays free forever. Whether joining is
    always free (recommended) and only organising is paid.
11. Payment provider and who the merchant of record is. Not started; no integration exists.
12. What a lapsed club keeps: recommended read access and running events finish, no new events.

## 7. Tenant isolation

**Verified in this workstream** (`p12f_tenant_matrix_test.mjs`)
- The test reads every `/api/org/...` route pattern out of the Worker's source: 29 patterns across five files,
  including every action in the two action lists (12 club actions, 22 outing scoring actions). **A route added
  later without a row in the matrix fails the test.**
- Two clubs are created. The second club's **owner** sends every request at the first club: 63 rows.
- Result: every row is refused. 60 with 403, 1 with 401 (display board with no sign-in and no key), 2 answer
  `ok:false` with status 200 (accepting an invite with a wrong code; accepting a transfer that does not exist).
  No refusal contains the first club's name, event names, golfer names, staff ids, codes or display key.
- For event routes the second owner also asks through their **own** club id for the first club's event code. All
  refused: being a member of the club in the address does not open another club's event.
- Without any sign-in every row answers 401.
- Control: the first club's own owner gets a different, non-refusal answer on each row, so each row is a real
  route reached with the right method.
- After the whole matrix the first club's name, members, events, display state, invites and settings are
  unchanged, and its display key still works.
- Mutation check during development: removing one permission line made the matrix fail on exactly that route,
  reporting the leaked event name and golfer name.

**Enforced on the server**
- Membership is read from the club's record on every request; each event is also checked to belong to the club
  named in the address and to the same environment (`prod` or `test`).
- One club route is public by design: `GET /api/org/:id/pace-share-info` returns only whether the club accepts
  shared pace and its display name. The matrix asserts it returns nothing else.

**Missing**
- The matrix covers organization routes. League, Ryder Cup and private tournament routes are protected by their
  own commissioner and seat rules, tested elsewhere (`commish_test`, `cup_commish_security_test`,
  `cup_roster_security_test`, `coursecomp_test`), not by this matrix.
- Two refusals use status 200 with `ok:false` instead of 403. Harmless, inconsistent.
- No per-club data export or deletion.

## 8. Administrative auditing

**Exists**
- Course data: every scorecard correction, map edit, publish, restore, merge, archive, location change,
  verification and suggestion decision is recorded with time, action, course, actor and reason (`mapaudit`), and
  shown under Activity and each course's History.
- Platform administrators: every grant and revoke, with reason and actor. With accounts on, every admin write is
  recorded under the acting account; in recovery mode under `recovery-key`.
- Entitlements: every set and clear (new).
- Tournaments (`tour_audit`), registration (`reg_audit`), ranger actions, test-course reset.

**Enforced on the server**
- With accounts on, the actor is taken from the verified session, never from what the app sends.
- The health endpoint and the preflight write no audit rows (tested).

**Missing**
- Club staff changes are not audited (section 3).
- Account-level events are not recorded: sign-in, password change, recovery-code use, admin password reset of an
  account (the reset is recorded as an admin action only when accounts are on).
- Administrator sign-ins are not recorded.
- Audit rows are not tamper-evident and have no retention rule; they live in the same store an owner can edit.
- No export of the audit trail.

**Owner decision**
13. How long audit records are kept, and whether an off-platform copy is wanted.

## 9. Data retention and recovery

**Exists**
- Deleted rounds are restorable for 30 days; after that the kept copy is dropped and only the marker remains.
- Live GPS positions are dropped after about two minutes without an update and are never part of history.
- Rate-limit records delete themselves when idle. Invites expire after 7 days. Admin sessions last 30 minutes.
- Map history: every published map version is kept and can be restored. Course merges can be undone.
- Rollback: Package 12 data is readable by the Package 11 build and the reverse (`p12r_rollback_test`,
  `p12r3_upgrade_test`).

**Missing**
- **No backup or restore procedure of our own.** Storage is Cloudflare Durable Objects. Cloudflare documents
  point-in-time recovery for SQLite-backed objects (30 days), but it has never been exercised for this
  application and there is no runbook or tooling. Until it has been tried, treat recovery from data loss or a bad
  write as unproven.
- No retention limits for finished rounds, old events, registrations (which hold names and, where collected,
  contact details), audit rows or inactive accounts. They are kept indefinitely.
- No export of a club's data, and no off-platform copy of the course catalog.
- No stated recovery time or recovery point objectives.

**Owner decision**
14. Retention periods for registrations with contact details, finished events and inactive accounts.
15. Authorise a recovery drill on a non-production copy (it needs Cloudflare account access).

## 10. Operational monitoring (no paid service)

**Added in this workstream**: `GET /api/admin/health` (platform data-admin or owner; read-only; never cached).

| Section | What it reports | Source |
|---|---|---|
| `build`, `config` | Build identifier; which switches are in force (Course Management mode, admin accounts, key mode, storage journal, containment, rate limiter present, request counting) | environment |
| `counts` | Courses, hidden records, saved hole maps, platform administrators, entitlement overrides, audit rows | catalog |
| `queues` | Open Mapping Center tasks, open golfer pin suggestions, open card conflicts, unpublished map drafts, rounds registered as live | catalog |
| `usage` | Rounds started, players in those rounds, scorecard scans: today, 7 days, 30 days | existing daily counters |
| `providerRequests` | Live OpenStreetMap lookups by outcome (found, none, unavailable, withheld) and the unavailable rate | existing daily counters |
| `requests` | Requests, API requests, 5xx responses, 429 responses, uncaught exceptions, error rate | **off unless `OPS_METRICS=on`** |
| `storage` | Size of the catalog database | catalog |

A figure whose source does not exist yet reads as `null`, and a rate with no requests reads as `null`, never as an
invented zero.

Request and error counting is off by default because it adds work: with `OPS_METRICS=on` each running copy of
the Worker counts in memory and writes its totals at most once a minute. The figures are a lower bound (counts
held by a copy that is shut down are lost) and say so. Estimated cost at the public Durable Object request price:
well under one US cent a month for one busy copy. It is still a new recurring cost, so it is an owner decision.

**Also available at no cost, outside the app**
- Cloudflare dashboard, Workers analytics: requests, errors, CPU time, by route.
- Cloudflare dashboard, Durable Objects: requests, storage, active objects per class.
- `observability` is already enabled in `wrangler.jsonc` (Workers Logs, within the plan's included volume).
- `GET /api/version` for the live build.

**Missing**
- Alerts. Nothing notifies anyone when errors rise or a provider is down. Cloudflare notifications can do part of
  this at no cost; they are not configured from this repository.
- An external uptime check.
- Counts of rounds, leagues, cups, clubs and accounts as objects (each is its own Durable Object; counting them
  needs the Cloudflare dashboard or a registry we do not keep).
- Scorecard scan (AI) usage against its daily allowance, beyond the scan counter.
- A screen for the health endpoint.

**Owner decision**
16. Turn on `OPS_METRICS`, or rely on the Cloudflare dashboard.
17. Who is alerted, and how (Cloudflare notification email is free).

## 11. Abuse prevention

**Exists**: one rate limiter (`worker/ratelimit.ts`, a Durable Object per bucket, sliding window). Routes marked
"closed" refuse when the limiter itself is unavailable.

| Area | Limit | If limiter is down |
|---|---|---|
| Sign-up | 20 per hour per address | closed |
| Sign-in | per username and per address, 15 minutes | closed |
| Recovery-code redeem | per username and per address, 1 hour | closed |
| Account find, link, claim | per account and per address | closed |
| Account export (new) | 20 per hour per account | open |
| Public registration (resolve, sign-up, claim, resume, find, walk-up, group check-in, manage) | per address and per event code | closed |
| Course identify, contribute, scorecard scan | per address | contribute closed; others open |
| Golfer pin suggestions | per account or guest tag, with caps and plausibility checks | see `pinSuggest.ts` |
| League create, league join | 30 per hour, 40 per 10 minutes, per address | open |
| Club league or cup create; console open; private tournament create | per club, per account, per address | open |
| Clubhouse display, tournament watch, spectator sockets | per address, plus a 10 per 10 minutes limit on wrong keys | open |
| Pace share, pace info | per address | open |
| Tournament admin and entry | per address and per code | open |

Other controls: input size and shape limits; the sandbox pass and socket tickets; the Mapping Center caps;
`CONTAINMENT=1` closes new public registration while scoring continues.

**Gaps** (not changed in workstream H; the first six rows are closed by "Gap stream 4 follow-up" below, the last two remain)

| Gap | Risk | Suggested limit |
|---|---|---|
| Wrong administrator password on `/api/admin/*` | Guessing the shared password. Low while it is long and random. | 10 wrong per 10 minutes per address, checked before the password is compared |
| `POST /api/account/create` (device-only account) | Unlimited object creation, which is storage cost | 30 per hour per address |
| `POST /api/round` (start a round) | Unlimited object creation | 60 per hour per address |
| `POST /api/cup/create` | Needs an account; no limit | 20 per hour per account |
| `POST /api/org/:id/accept` wrong invite codes | A signed-in account can guess a club's invite code | 10 wrong per hour per account and per club |
| `GET /api/courses/search`, `/geocode`, `/weather`, `/holemap` | Each can cause an outside provider request; answers are cached, cache misses are not limited | per address, generous |
| Limits are per address | A shared address (a clubhouse network) shares one budget; a distributed attacker has many | per-account limits where signed in |
| No bot challenge | Automated sign-ups | Cloudflare Turnstile is free; it is an outside dependency, so an owner decision |

**Owner decision**
18. Authorise closing the gaps above as a follow-up change with its own tests.
19. Confirm the shared administrator password is long and random (at least 32 random characters).

## 12. Infrastructure usage and cost visibility

**This is an estimate.** No production usage figures were read. Prices are Cloudflare's public list prices as
known when this was written and may have changed; check the Cloudflare pricing pages before relying on them.

**Public prices assumed (US dollars)**

| Item | Included in Workers Paid ($5 a month) | Beyond that |
|---|---|---|
| Worker requests | 10 million a month | $0.30 per million |
| Worker CPU time | 30 million CPU-milliseconds a month | $0.02 per million |
| Durable Object requests | 1 million a month | $0.15 per million |
| Durable Object duration | 400,000 GB-seconds a month | $12.50 per million GB-seconds |
| Durable Object SQLite storage | 5 GB | $0.20 per GB-month |
| Durable Object SQLite rows read | 25 billion a month | $0.001 per million |
| Durable Object SQLite rows written | 50 million a month | $1.00 per million |
| Static assets (the app's files) | free and unlimited | |
| Workers AI (scorecard scan) | 10,000 neurons a day | $0.011 per 1,000 neurons |

A WebSocket message arriving at a Durable Object is billed as one twentieth of a request. Connections that use
hibernation (round and Ryder Cup sockets do) are not billed duration while idle.

**Assumptions for one golfer playing one 18-hole round** (stated so they can be corrected with real figures)

- Starting and loading the round: about 25 Worker requests and 40 Durable Object requests (round, catalog,
  profile, identity checks, hole map).
- Scoring: 18 holes, about 3 socket messages a hole including retries and acknowledgements: 54 messages, billed
  as about 3 Durable Object requests; about 60 row writes.
- Position sharing where enabled: one update every 20 seconds for 4.5 hours is about 810 messages, billed as about
  41 Durable Object requests.
- History save, statistics, handicap: about 10 Worker requests, 15 Durable Object requests, 20 row writes.
- Total per golfer-round, rounded up: **40 Worker requests, 100 Durable Object requests, 100 row writes.**

Capacity tests (`capacity20_bench`, `capacity400_bench`, `spect_bench`) measured Durable Object requests on
spectator and scoring paths locally; they support the order of magnitude, not production billing.

**Monthly estimate**

| Golfer-rounds a month | Worker requests | Durable Object requests | Rows written | Estimated bill |
|---|---|---|---|---|
| 1,000 | 40,000 | 100,000 | 100,000 | $5 (all within the included amounts) |
| 10,000 | 400,000 | 1,000,000 | 1,000,000 | $5 (at the edge of included Durable Object requests) |
| 100,000 | 4,000,000 | 10,000,000 | 10,000,000 | about $6.35 ($5 + 9 million extra Durable Object requests at $0.15 per million) |
| 1,000,000 | 40,000,000 | 100,000,000 | 100,000,000 | about $79 ($5 + $9 Worker requests + $14.85 Durable Object requests + $50 rows written) |

Storage: a finished round is a few tens of kilobytes; one million rounds is in the tens of gigabytes, about $2 to
$10 a month. Clubhouse displays and spectators add Durable Object requests in proportion to viewers; the
spectator design sends changes over one socket per viewer rather than polling.

**What could make the real bill differ**
- Duration charges if any object stays awake without hibernation (for example long timers). Not measured.
- Scorecard scans beyond the free daily AI allowance.
- Abuse of the unlimited creation routes in section 11.
- Outside providers are free tiers today (OpenStreetMap Overpass, Open-Meteo, the course providers' keys);
  their usage limits, not Cloudflare's, are the nearer ceiling. Satellite imagery terms are an open owner decision.

**How to see real figures at no cost**
- Cloudflare dashboard: Workers analytics, Durable Objects analytics, and Billing, usage this period.
- `GET /api/admin/health` for rounds started, scans and provider lookups, to divide the bill by.

**Missing**
- A measured cost per round from production. One week of dashboard figures divided by the health endpoint's
  rounds-started count would replace the assumptions above.
- A spending alert. Cloudflare billing notifications are free and are not configured from this repository.

**Owner decision**
20. Set a Cloudflare billing alert threshold.
21. Share one week of dashboard usage figures so the estimate can be replaced with measurements.

## Gap stream 4 follow-up

Built after workstream H, on top of the merged tree. Server tests: `worker/gap4_test.mjs`. Running-app gates:
`ux/gap4_sandbox_app_test.mjs`, `ux/gap4_account_app_test.mjs`. Nothing here adds a Durable Object class, a
migration, a binding or a default-on switch.

### Rate limits added (section 11 gaps)

Every limit below uses the existing limiter. The rule for choosing fail-open or fail-closed: a route a golfer needs
in order to play or score fails open (a limiter outage must never stop golf); a route that only guards
administration or a global table may refuse.

| Route | Limit | Keyed by | If the limiter is down | Why it cannot block legitimate play |
|---|---|---|---|---|
| Wrong shared administrator key on `/api/admin/*` | 10 wrong per 10 minutes, checked before the key is compared | address | open (the key comparison still decides) | Counts wrong keys only. A request with no key is not a guess. Golfers never send this key. |
| `POST /api/account/create` (device account) | 120 per hour | address, only when the platform supplied a real client address | open | An outing's worth of new phones on one clubhouse network fits. An existing account is never affected. |
| `POST /api/round` | 120 per hour per signed-in account; 240 per hour per address for a golfer without an account | account, else address | open | Far above real use (a 36-group shotgun is one request). The account key means a shared clubhouse network does not share a budget for signed-in golfers. Opening and scoring an existing round is not counted. |
| `POST /api/cup/create` | 20 per hour | account | open | A Cup needs an account already; nobody creates 20 in an hour. Playing a Cup is not counted. |
| `POST /api/org/:id/accept` wrong invite codes | 10 wrong per hour per account, 100 wrong per hour per club, checked before the code is looked at | account and club | open | Counts wrong codes only; a correct code never consumes budget. Not on any scoring path. |
| Provider cache misses (`/api/courses/search`, `/geocode`, `/weather`, hole maps) | 1200 misses per 10 minutes | address, only when a real client address is known | open | Counts only requests that actually reach an outside provider. Over budget, the golfer still gets the catalog and anything already cached; weather is simply not shown. No distance is invented and scoring never depends on it. |
| Deletion request and course claim (new routes) | 10 per hour per account | account | closed | Not golf; they write to a global review table. |

A local or test harness always presents `127.0.0.1`; address-keyed limits are skipped there so that every caller
does not fall into one bucket. The message a limited golfer reads is "Too many ... from here in the last hour.
Try again in a few minutes."

Still open from section 11: a bot challenge (owner decision), and address-keyed limits on the older routes.

### Auditing added (section 8)

All rows go to the existing platform audit store (`mapaudit` in the catalog) or the account's own log. No new store.

| Event | Where | What is recorded | What is never recorded |
|---|---|---|---|
| Administrator sign-in (shared key or account) | `platform:admin-signin` | how, the principal, the key's fingerprint or the account role | the key |
| Refused administrator key | `platform:admin-signin` | a one-way tag of the address and the route | the address, the key tried |
| Club staff invite, accept, revoke, role change, transfer start, transfer accept | `org:<club>` | who acted, on whom, role before and after | the invite code; refused changes leave no row |
| Account created, signed in, credentials set, exported, signed out everywhere, deletion requested / withdrawn / decided, claim sent | the account's own event log (last 60) | the event and its time | secrets, passwords |
| Deletion request and decision; course claim and decision | `platform:account-deletion`, `platform:course-claims` | who, reason, and for a claim `granted: nothing` | |

The owner reads the platform rows in Course Data Admin, Dashboard, System, "Security log".

### Account lifecycle (section 5)

- **Export in the app.** Settings, Privacy & data, "Download my data" saves `gs2-account-export.json` from the
  existing endpoint.
- **Deletion request. Nothing is deleted.** The same screen has "Ask to delete my account". The golfer confirms in
  the app's own dialog, which says nothing is deleted when the request is sent. The request is stored on the account
  and in the catalog's `platform_requests` table, and the golfer sees its status and can withdraw it. The account
  keeps working exactly as before, including after the owner's decision.
- **Owner side.** System lists each request with a preview computed from the account's own contents at the time of
  reading: what would be removed (friendships, partners list, username and password, event log, rounds, preferences),
  what would be kept without the golfer's identity (league roster spots, Cup seats, rounds shared with other
  golfers), what has to be resolved first (owning a club), and what the preview did not check (sole commissioner of
  a league or Cup, live rounds in progress). The owner can **Acknowledge** or **Decline**, each with a reason; both
  are audited. **There is no execute operation anywhere in the code.** Carrying out a deletion remains owner
  decision 8 and needs its own reviewed change.

### Course claims (sections 1 and 2): the non-binding part only

- Course Management onboarding (a golfer in no club) offers "Claim this course": course name, where, role, contact
  and evidence in the claimant's own words. Evidence is required. The form says it changes no access.
- The claim waits in System for the platform owner, who approves or declines with a reason. The decision is
  recorded and audited with `granted: nothing`. **Approval changes no role, membership, course record or
  entitlement.** Any access is given by hand with the existing Course Management tools, as before.
- Tested: a golfer who selects and plays a course, who sends a claim, and whose claim is approved has no club, no
  administrator role, and is refused by every administrative read and write tried (`gap4_test.mjs` section I and the
  running-app gate).

### System section (section 10)

Course Data Admin, Dashboard, one collapsed "System" row: the readiness preflight and health figures, read-only,
plus the two review lists and the security log above. It is not a navigation entry.

### Sandbox competitions and league list

- Leagues and Ryder Cups of the GS2 Test Golf Club refuse every golfer-facing route (and the Cup socket) unless the
  Worker confirmed an eligible tester's own account on that request. The client attaches account credentials only
  after the server has said the competition is a test-club one, so an ordinary league or Cup request is unchanged
  and still needs nothing. A non-tester sees "This is a GS2 test league / Ryder Cup / round" with a plain
  explanation. A test tournament's link still answers "We couldn't find that tournament." because the tournament
  engine deliberately does not confirm that a test event exists.
- "My leagues" follows the account: the account keeps `{code, name}` only. A new device re-attaches through the
  league's own account check, so the list cannot give access the league would not. Test-club leagues are not added
  to the account record.

## What changed in the code for this workstream

| File | Change |
|---|---|
| `worker/entitlements.ts` (new) | The entitlement layer: features, plan table, decision, override store, audit. |
| `worker/opsHealth.ts` (new) | Health figures and the optional request counter. |
| `worker/adminAuth.ts` | Preflight read; last-owner guard; health readable by a data-admin. |
| `worker/CourseCatalog.ts` | Three internal routes: `/entitle`, `/opshealth`, `/opsflush`. One new table, created on first use. |
| `worker/index.ts` | `/api/admin/health`, `/api/admin/readiness`, `/api/admin/entitlements`, `/api/account/export`; entitlement checks on five create routes; the optional request counter around the entry point (a plain pass-through when off). |
| `worker/p12f_commercial_test.mjs`, `worker/p12f_tenant_matrix_test.mjs` (new) | 121 and 534 checks; registered in `run_all_tests.sh`. |

No new Durable Object class, no migration, no new binding, no new default. No screen was changed.

New optional variable: `OPS_METRICS=on`. Existing variables are unchanged.

## Not verified

- Anything on a physical device. No screen changed, so there is nothing new to check on a phone.
- Production. Nothing was read from or sent to production.
- The cost estimate against a real bill.
- Cloudflare point-in-time recovery.
- The full regression suite and the running-app gates as a whole were not run for this workstream; the two new
  suites and 33 neighbouring suites were (list in the workstream report).
