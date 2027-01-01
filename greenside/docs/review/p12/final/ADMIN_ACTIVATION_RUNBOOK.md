# Administrator accounts: activation and recovery runbook

Status: administrator accounts are **built and switched off**. Nothing in this runbook has been done in production.
Switching them on is an owner decision; this document is the procedure to follow when that decision is made.

Background: `docs/review/p12/P12R3_ADMIN_ACCOUNTS.md` (what the feature does).
Tests: `worker/p12r3_adminauth_test.mjs`, `worker/p12f_commercial_test.mjs` section D.

## The three switches

All three are plain variables in the Cloudflare dashboard (Workers, `greenside`, Settings, Variables). No deploy and
no code change is needed; a change takes effect within about a minute.

| Variable | Today | Meaning |
|---|---|---|
| `PLATFORM_OWNERS` | set (used by the test club) | Comma-separated GS2 account ids that are owners for as long as they are listed. |
| `ADMIN_ACCOUNTS` | not set | `on` = accounts holding a role can sign in to Course Data Admin. |
| `ADMIN_KEY_MODE` | not set | not set / `primary` = the shared password works as today. `recovery` = it still works, with owner rights, and every use is recorded as `recovery-key`. `off` = it is refused everywhere. |

`ADMIN_KEY` itself must stay set in every mode. Sign-up links, claim cards and spectator links are derived from it.
`ADMIN_KEY_MODE=off` only stops it being accepted as an administrator credential.

## The preflight check

`GET /api/admin/readiness` is a read-only check that answers in every configuration, including today's. It changes
nothing. It reports:

- which `PLATFORM_OWNERS` ids are real GS2 accounts (a mistyped id is the most likely way to lock yourself out);
- how many owners could sign in right now (`ownersAbleToSignIn`);
- whether the check was read with the shared password or with an owner's own admin session (`readWith`);
- three verdicts: `safe.enableAccounts`, `safe.keyRecovery`, `safe.keyOff`.

`safe.keyOff` is true only when accounts are on, at least one owner can sign in, **and the check itself was read
with an owner's admin session**. Reading it with the password can never return `safe.keyOff: true`, because that
would not prove account sign-in works.

How to read it with the password (from a computer, replacing the two placeholders):

```
curl -H "x-admin-key: <the admin password>" https://<your site>/api/admin/readiness
```

How to read it as an owner: there is no button for it yet (see "Not built"). Until there is, ask for it to be run
for you in a session, or keep the password in `recovery` mode, which is the recommended resting state anyway.

## Activation, step by step

Do one step, verify, then move on. Every step is reversible by removing the variable.

### Step 0. Before changing anything

1. Find your GS2 account id: it is the code shown under "Your friend code" on the Friends screen. It starts with
   `a_`.
2. Make sure that account has a **username and password** (Account screen: "Add a username and password so you can
   sign in on any device"). An account that exists only on one phone cannot be signed in to from another device if
   the phone is lost.
3. Generate recovery codes for that account (Account screen, "Generate recovery codes") and store them outside the
   phone.
4. Confirm `PLATFORM_OWNERS` contains exactly that id (no spaces inside the id, commas between ids).
5. Run the preflight with the password.

Verification checklist for step 0:

- [ ] `checks` entry `key-configured` passes
- [ ] `checks` entry `owners-listed` passes
- [ ] `checks` entry `owners-exist` passes (every listed id is a real account)
- [ ] `safe.enableAccounts` is `true`
- [ ] You can sign in to your GS2 account with username and password on a second device

Do not continue if any box is unticked.

### Step 1. Turn accounts on (the password keeps working exactly as before)

Set `ADMIN_ACCOUNTS=on`. Leave `ADMIN_KEY_MODE` unset.

Verification:

- [ ] Signed in as the owner, the app menu shows Course Data Admin and it opens **without** asking for the password
- [ ] The header of Course Data Admin names your account
- [ ] Course Data Admin still opens with the password in a private browser window (nothing was taken away)
- [ ] Preflight with the password: `accounts` is `true`, `safe.keyRecovery` is `true`

Undo: remove `ADMIN_ACCOUNTS`.

### Step 2. Add a second owner (strongly recommended)

In Course Data Admin, Administrators, add a second account with the owner role (a reason is required and recorded).
Alternatively add a second id to `PLATFORM_OWNERS`.

Verification:

- [ ] The second owner opens Course Data Admin from their own account
- [ ] Preflight: `ownersAbleToSignIn` is 2 or more, `checks` entry `second-owner` passes

### Step 3. Make the password break-glass

Set `ADMIN_KEY_MODE=recovery`.

Verification:

- [ ] Course Data Admin opens with your account as before
- [ ] Opening it with the password still works, and Activity shows that use as `recovery-key` followed by a short code
- [ ] Preflight with the password: `keyMode` is `recovery`

This is the **recommended resting state**. The password remains available for emergencies and any use of it is
visible. Stop here unless there is a specific reason to go further.

Undo: remove `ADMIN_KEY_MODE`.

### Step 4. Optional: switch the password off

Only after step 3 has been in place for a while, and only if the preflight read **as an owner** says
`safe.keyOff: true`. Set `ADMIN_KEY_MODE=off`.

Verification:

- [ ] Course Data Admin opens with your account
- [ ] Opening it with the password is refused
- [ ] The second owner can still open it

Undo: set `ADMIN_KEY_MODE=recovery`.

## Recovery

### Nobody can open Course Data Admin

Cause: accounts are on, the password is off, and no owner can sign in (for example the owner id was removed from
`PLATFORM_OWNERS` by mistake, or the owner lost access to the account).

Fix, from the Cloudflare dashboard only (no code, no deploy):

1. Set `ADMIN_KEY_MODE=recovery` (or remove the variable). Wait about a minute.
2. Open Course Data Admin with the password. It has owner rights.
3. In Administrators, grant the owner role to a working account (by username), with a reason. Or correct
   `PLATFORM_OWNERS`.
4. Sign in with that account and confirm Course Data Admin opens.
5. Decide whether to return to `off`; `recovery` is the safer resting state.

This exact sequence is tested (`p12f_commercial_test.mjs` D3 and D4): locked out with the key off; one variable
change; the password opens administration; it grants an owner; that owner signs in; the grant is recorded as made
with the recovery key.

### Go back to exactly how it was before

Remove `ADMIN_ACCOUNTS` and `ADMIN_KEY_MODE`. The deployment is password-only again. Stored administrator records
and audit rows stay in place and are ignored while accounts are off.

### An owner lost their phone

The owner signs in on another device with username and password, or uses one of the account's recovery codes on the sign-in screen. If neither exists, a second owner (or the recovery password) resets that account's password from
Course Data Admin (`POST /api/admin/account-reset`, owner only).

### An administrator should lose access now

Administrators, Remove (a reason is required). The server refuses that account's very next request; sessions issued
before the removal never work again, even if the role is granted back.

## Safeguards that exist in the server

| Risk | Safeguard | Tested |
|---|---|---|
| Mistyped owner id | Preflight reports ids that are not accounts and says enabling is not safe | D1 |
| Switching the password off before account sign-in is proven | `safe.keyOff` is true only when read with an owner's session | D2 |
| Removing or demoting the only owner while the password is off | Refused with `last-owner` (409); adding a second owner first makes it possible | D5 |
| Owner id removed from `PLATFORM_OWNERS` with the password off | One variable (`ADMIN_KEY_MODE=recovery`) restores owner access | D3, D4 |
| A removed owner keeping an open session | Role is re-read on every request; old sessions are permanently invalid | p12r3_adminauth C, D |
| Silent use of the shared password | In recovery mode every use is recorded as `recovery-key` | p12r3_adminauth E, D4 |
| Removing a bootstrap owner in the app | Refused; bootstrap owners are changed only in the dashboard | p12r3_adminauth |

The last-owner guard is deliberately **not** applied while the password is accepted (`primary` or `recovery`),
because in that state the password holder can grant an owner again.

## What the server cannot protect against

- Losing access to the Cloudflare account. The dashboard is the root of recovery. Keep two-factor recovery codes
  for Cloudflare itself, and consider a second Cloudflare member with access.
- Removing or changing `ADMIN_KEY`. It breaks existing sign-up links and claim cards whatever the mode.
- A mistake in `PLATFORM_OWNERS` made **after** the password was switched off. The preflight cannot be read in that
  state; the fix is the recovery procedure above.

## Not built

- A screen for the preflight. Today it is an endpoint only. A small "Activation check" panel under Administrators
  would let the owner read it as themselves with one tap.
- A record of administrator sign-ins (only writes and administrator changes are recorded).
- A per-IP limit on wrong administrator passwords (see `COMMERCIAL_READINESS.md`, abuse prevention).
