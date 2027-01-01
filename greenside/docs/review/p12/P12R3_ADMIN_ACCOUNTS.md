# Platform administration by account (P12R3)

Course Data Admin and every `/api/admin/*` route can be opened by individual GS2 accounts instead of the one shared
password. It is built and tested, and it is **off until the owner switches it on**. With no new variable set, the
deployed behaviour is exactly what it was.

## What it does

- **Administrators are GS2 accounts.** The accounts listed in `PLATFORM_OWNERS` (already used for the test club) are
  the bootstrap owners. Owners add and remove other administrators from the Administrators panel on the Course Data
  Admin dashboard. Every add and remove needs a reason and is recorded with the acting account.
- **Two roles.** `owner`: everything, including administrators, account password reset, the test organization,
  storage release, commissioner recovery and resetting usage counts. `data-admin`: course scorecards, maps, review,
  duplicates, imports, coverage and read-only usage.
- **Sign-in.** A signed-in account that holds a role exchanges its normal account sign-in for an admin session
  (`POST /api/admin/session`). The session lasts 30 minutes, is bound to that account, is renewed by the app while the
  account is still authorized, and is kept in memory only (never in browser storage or a URL).
- **Removal is immediate.** The server reads the account's current role on every request. Removing the role, or
  removing an account from `PLATFORM_OWNERS`, refuses the very next request of any session that account has open. A
  session issued before a removal never works again, even if the role is granted back.
- **Audit.** Admin writes are recorded in the existing audit trail (`mapaudit`, shown under Activity and each course's
  History) with the actor `acct:<account id>`. Routes that had no audit row of their own (rename, verify, tee
  association, usage reset, account reset, import start / cancel, and so on) now add an "Admin change" row. Old rows
  are unchanged and still shown.
- **One gate.** `adminGate` in `worker/index.ts` authorizes every `/api/admin/*` request. The three other
  platform-password routes (`/api/clubhouse`, `/api/coursemap`, an administrator's direct pin on `/api/savehole`) use
  the same check. Nothing in the app is trusted: the menu entry and the panel are only hidden for convenience.
- **The shared password becomes recovery access.** It can stay as it is, be kept as break-glass (recorded as
  `recovery-key:<fingerprint>`), or be switched off.

## Switches (Cloudflare dashboard variables; no code change, no migration)

| Variable | Value | Effect |
|---|---|---|
| `ADMIN_ACCOUNTS` | unset | Account administration is off. Sign-in routes answer 404; a session token is not a credential. |
| | `on` | Accounts holding a role can sign in. |
| `PLATFORM_OWNERS` | `id,id` | (existing) Bootstrap owners. Only used for administration when `ADMIN_ACCOUNTS=on`. |
| `ADMIN_KEY_MODE` | unset or `primary` | The shared password works and is recorded exactly as before. |
| | `recovery` | The shared password works, with owner rights, and each use is recorded as `recovery-key`. |
| | `off` | The shared password is refused on every route. |
| `ADMIN_SESSION_TTL_S` | unset | Session lifetime 1800 seconds. Any value from 1 to 3600 is accepted. |

`ADMIN_KEY` itself must stay set whatever the mode: sign-up links, scoring claim cards and spectator links are derived
from it (see `worker/registration.ts`). `ADMIN_KEY_MODE=off` only stops it being accepted as an admin credential.

## Activation (owner decision; each step is reversible)

1. Confirm `PLATFORM_OWNERS` lists the owner's account id (it already does where the test club is provisioned).
2. Set `ADMIN_ACCOUNTS=on`. Open the app signed in as the owner: the menu shows Course Data Admin and it opens
   without a password, with the account named in the header.
3. Add any other administrators from the dashboard's Administrators panel.
4. Set `ADMIN_KEY_MODE=recovery`. The password still opens the workspace, and its use is now visible in Activity.
5. Optional, later: set `ADMIN_KEY_MODE=off`. Do this only once account sign-in has been used for a while. Set it back
   to `recovery` whenever break-glass access is needed.

## Rollback

- Remove `ADMIN_KEY_MODE` (or set `primary`) and remove `ADMIN_ACCOUNTS`. The deployment is back to the shared
  password only. Stored administrator records and audit rows stay in place and are ignored while off.
- An older build of the Worker ignores the two new tables and the new audit rows (they are additive; existing tables
  and columns are unchanged).
- Lock-out recovery: if no owner can sign in and the password is off, set `ADMIN_KEY_MODE=recovery` in the dashboard.

## Routes behind the gate

Open to `data-admin` and `owner`: `GET /api/admin/session`, `GET /api/admin/stats`, `/api/admin/osm-import`,
`GET /api/admin/coverage`, and everything under `/api/admin/courses` (`courses`, `list`, `dashboard`, `activity`,
`audit`, `qa`, `mapcandidates`, `mapview`, `osmcourses`, `suggestions`, `duplicates`, `conflicts`, `merges`, and the
writes `archive`, `geoqa`, `mapedit`, `claimmap`, `teeassoc`, `correct`, `location`, `verify`, `rename`, `suggestion`,
`merge`, `unmerge`, `conflicts/resolve`, `delete` (retired, 410)).

Owner only: `/api/admin/administrators`, `POST /api/admin/stats/reset`, `POST /api/admin/account-reset`,
`POST /api/admin/test-org`, `POST /api/admin/commish-recover`, `GET /api/admin/store-status`,
`GET /api/admin/store-round`, `POST /api/admin/store-drain`, and any admin path not listed here.

Answered by the gate itself, before a credential is required: `POST /api/admin/check` (unchanged),
`GET /api/admin/access` (what the deployment offers and whether the calling account holds a role),
`POST /api/admin/session` (needs the account's own sign-in and a role).

## Known limits

- A bootstrap owner has no stored username, so Activity shows it as "Account" plus the first characters of its id.
  Administrators added by username are shown by username.
- Sign-ins themselves are not recorded, only writes and administrator changes.
- The generic "Admin change" row records that a write was requested and by whom, not whether it succeeded. Routes
  with their own audit row (archive, map edit, merge, correction, location, suggestions) record the outcome as before.
- `/api/clubhouse` and the Outing dashboard still ask for the platform password in their own screens; the server
  accepts an admin session there, the screens do not offer it yet.

Tests: `worker/p12r3_adminauth_test.mjs` (server), `ux/p12r3_adminauth_app_test.mjs` (running app).
