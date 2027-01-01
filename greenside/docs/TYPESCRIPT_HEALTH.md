# TypeScript health

Date: 2026-12-25. Measured on 32a4929. Two programs are checked, because they run on different platforms:

- **Client**, `tsconfig.json`: everything under `src/`, with the browser library.
- **Server**, `tsconfig.worker.json` (new): `worker/index.ts` and everything it imports, on the Workers platform with no
  browser library. Until now the server was never type-checked; esbuild and vite remove types without reading them.

| | 32a4929 | Now |
|---|---|---|
| Client errors | 113 | 107 |
| Server errors | 38 | 19 |

The client number barely moves on purpose: 102 of the 113 are one harmless pattern, and casting them away would only hide it.

## Errors by category

Severity: **release** = could really misbehave, fixed here; **low** = the code is right and the declaration is not, or the
compiler cannot see a guard; **style** = no effect. No category affects payments: the app takes none.

### Client (113)

| Category | Count | Files | Cause | Severity | Runtime effect | Decision |
|---|---|---|---|---|---|---|
| Unparsed answer (`response.json()` is `unknown`) | 102 (82 TS18046, 18 TS2339, TS2322, TS2698) | account 38, PublicSignup 20, RegistrationManager 24, OutingDash 9, Round 5, Home 4, Cup 2 | the platform types say, correctly, that a body can be anything; the code reads fields from it unchecked | release at five places, low elsewhere | see the next table | the places that misbehaved are fixed; 100 errors stay for stage 1 |
| Field missing from a declared type | 3 (TS2339) | HoleMapGL 1, Round 2 | `derived` and `stats` exist in the data and not in the type | low | none: both are sent and used. `derived` matters for accuracy (it stops front/back yardages being measured to a synthetic green), and both hole maps do honour it | declared |
| Guard the compiler cannot follow | 6 (TS18047 4, TS2345 2) | useRound 3, OutingDetailView 1, Round 1, PendingReconciler 1 | `isReady(s)` already refuses a null socket; the league sheet exists only once the round has loaded; a null admin token is sent as an empty one | low | none | OutingDetailView written as a real check; 5 stay |
| Comparison that cannot be true | 1 (TS2367) | history | a lifecycle value `"superseded"` that nothing writes | low | none: an extra guard on stored records | stays (also counted once by the server) |
| Implicit any | 1 (TS7006) | Cup | callback parameter | style | none | stays |

### Where an unreadable or null answer goes (client)

| Place | Guard | Result |
|---|---|---|
| account: create, sign up, sign in, set credentials, claim, link code, rotate secret, friends, friend card | all inside `try` | a null or broken body becomes the ordinary failure answer; nobody is signed in by it |
| account: `setHcpSeed`, `syncDown` | explicit check / `try` | the seed stays "not synced"; the sync is retried |
| account: `pushRoundConfirmed` | `try`, but an unreadable or empty 200 counted as **confirmed** | **fixed** (data integrity, below) |
| Cup list, Home locate, OutingDash search and pick, PublicSignup claim / open / submit, Round geocode and weather | inside `try` or `.catch` | an error text, or the feature is absent |
| RegistrationManager load and actions | explicit check / `try` | an error state or message |
| PublicSignup: management link, Manage, Cancel | **none** (Cancel has no type error; same defect) | **fixed**: the link stayed on "Loading" for good; the buttons did nothing |
| RegistrationManager: import check, import commit, export (export has no type error; same defect) | **none** for a failed request | **fixed**: nothing was said |

### Server (38)

| Category | Count | Files | Cause | Severity | Runtime effect | Decision |
|---|---|---|---|---|---|---|
| Same key twice in an answer | 1 (TS1117) | index (`/api/admin/courses/qa`) | the redacted correction log, then the old unredacted line left behind; the last one wins | release (admin-only, no privacy effect) | each entry carried the whole earlier card, which the redaction was written to leave out | fixed |
| Used before it exists | 2 (TS2448, TS2454), one place | GolfRound, `__fault` | `nos` is declared further down the same block | low (test-only route, 404 in production) | it armed the fault, then threw and answered 500 | fixed |
| Same import five times | 5 (TS2300) | tourPairings | merge residue | low | none: all five name the same function and the bundler folds them. A standard module loader refuses the file | four removed |
| Property overwritten by a spread | 2 (TS2783) | index, CourseCatalog | `ref` given before `...measureHole(h)`, which returns `ref` | low | none: the later one wins, and is the same hole number | the redundant one removed |
| Declaration behind the real value | 9 (TS2339 4, TS2322, TS2353, TS2345 3) | index, CourseCatalog, mapCenter, facilityRoutes, tournamentRoutes, tourPairings, Organization, GolfRound 2 | `CONTAINMENT`, `status`, `idKey`, `show`, the `"person"` identity, untyped sets | low | none: the values do arrive. The 503 of an unreachable catalog reaches the caller, containment works, the map identity key is used | declared |
| Possibly missing value | 3 (TS2345 2, TS2532) | GolfRound (claim cards), tournament, tourT6 | `ADMIN_KEY` is optional; two values that are always present | low | with no `ADMIN_KEY` configured, printing claim cards answers 500: a zero-length signing key is refused, so no guessable card is made. Production needs the key | stay |
| Platform type stricter than the platform | 3 (TS2345, TS2322 2) | security, index, GolfRound | a byte array as a PBKDF2 salt, an optional header, a string already checked against its list | low | none: password tests cover the salt | stay |
| Implicit any | 12 (TS7006 5, TS7053 3, TS2347 4) | index, tournament | untyped parameters and storage calls | style | none | stay |
| Comparison that cannot be true | 1 (TS2367) | history | as in the client | low | none | stays |

No error affects how a score is computed, who is authenticated, or which map is shown.

## Fixed because it could misbehave

1. **An account push is confirmed only by `{ok:true}`** (`src/lib/account.ts`). A 200 with a cut-off or foreign body counted
   as saved. The phone then remembered that content as stored and skipped sending it again on the next open, and a
   guest round could be tagged as moved to the account. Now it is unconfirmed and retried; the server ignores a repeat.
   The server always answers JSON here, so this needed a broken response: a possible fault, not an observed one.
2. **Registration screens say when a request did not get through** (management link, Manage, Cancel, CSV import and export).
3. **The card-check answer carries the correction log once, without the earlier cards.**
4. **The test-only fault route answers.**

Tests: `package_a_client_test`, `stage_a2d_recovery_test`, `p12r3_cardunit_test`, and `ux/acc_course_app_test` on the running
app. Every fix has a check that was seen to fail on the unfixed code, except export, whose check was added together with its fix.

## No new errors

`worker/typecheck_baseline_test.mjs` is a registered suite, so the release gate runs it. It compares both programs with
`tools/typecheck_baseline.json` by file, code and message, with a count for each. Line numbers are not compared.

- A new error fails. Fix it; `--update` refuses to add it.
- A fixed error fails too, until the baseline is lowered: `node tools/typecheck_baseline.mjs --update`
- Every error with its line: `node tools/typecheck_baseline.mjs --list`
- `--update --accept-new` records a new error. It is for a compiler or type-package upgrade, and is visible in review.
- Any `@ts-ignore`, `@ts-expect-error` or `@ts-nocheck` in `src/` or `worker/` fails. There are none.

What it cannot see: a new error swapped for an identical one fixed in the same file, anything already typed `any`, and
files outside the two programs (tests, `ux/`, build scripts). Renaming a file moves its entries.

## Why the count is not simply made smaller

Removing `@cloudflare/workers-types` from the client configuration would drop the client from 113 to 11 (measured). The
browser library types `response.json()` as `any`, so all 102 answer errors would disappear and nothing would be safer.
The five places that misbehaved would have gone on doing so, and new code could read any field of any answer unchecked. The
client does not need the Workers types for anything else, so removal is reasonable **after** stage 1. Casting the answers
to `any` one by one hides the same thing in more places, so that was not done either.

## Remaining work, in order

| Stage | Work | Removes | Risk |
|---|---|---|---|
| 1 | One small `readJson` helper in `src/lib` that returns a checked object or null, with a type for each answer; use it in account first, then PublicSignup, RegistrationManager, OutingDash, Round, Home, Cup | 100 client | low, one screen at a time, each with its running-app gate |
| 2 | Write the guards so the compiler can follow them: `isReady` as a type guard, `adminToken` accepting null, the round check in `submitLeague`; a plain refusal for claim cards when `ADMIN_KEY` is missing | 5 client, 3 server | low; touches scoring sync, so not in a release closeout |
| 3 | Types for the tournament storage calls and the untyped callbacks; decide whether `"superseded"` is a real lifecycle | 2 client, 13 server | none at runtime |
| 4 | Platform types: upgrade `@cloudflare/workers-types` for the salt, tidy the two literals; then consider separate client types | 3 server | none at runtime |

Each stage ends with `--update`, so the baseline only goes down. None of it blocks the release.
