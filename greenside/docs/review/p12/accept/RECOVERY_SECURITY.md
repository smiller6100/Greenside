# Recovery and account privacy: never roll back to bare 19749e4

Status: prepared locally, nothing pushed, nothing deployed. Every command below needs the owner's explicit,
per-action authorisation.

## The problem

Build `19749e456813bd2c063df84eafa3cd033727477b` (live before the Package 12 promotion) answers
`GET /api/account/card/<account id>` with that account's ten latest round snapshots (course, every player's name and
scores, round code) for any signed-in golfer who holds the id. Adding a friend needed no consent. Account ids are not
secret: they appear in Ryder Cup rosters (`acct_<id>`), club staff lists and the old "friend code".

The current build (`92690e7`) closes this: a friendship needs a request and an acceptance, is stored on both accounts,
and the owner's own account object decides at read time what an accepted friend may see (rounds and statistics are
separate switches, both off until the golfer turns them on).

Rolling production back to bare 19749e4 would open the exposure again, now on top of data golfers believe is private.
`worker/privx_recovery_test.mjs` reproduces this: bare 19749e4 on storage written by the current build serves the
snapshots to a stranger, a pending requester and a blocked golfer alike.

## Recovery order

1. **Roll forward first.** Fix the defect on the dev branch and promote the fix. This keeps every privacy control.
2. **If a rollback is unavoidable, use the patched build** `rollback-19749e4-privacy`
   (`32b155a4de736843c38493bbcd3baa630bc23b5e`, 19749e4 plus one commit). Never promote bare 19749e4, never `git revert` the
   promotion merge (that restores the bare tree).
3. **Roll forward again** as soon as the fix is ready. Nothing needs migrating in either direction.

## Automated safeguards (added after the release acceptance; in development, not deployed)

Three things now stand between a tree and the live Worker. None of them needs anyone to remember this document.

1. **The route matrix gates every deploy.** `worker/privx_matrix_test.mjs` is a registered suite. The deploy workflow
   runs the release gate first (`.github/workflows/gate.yml`) and deploys only when the gate gives its verdict for
   that exact commit: every registered suite ran exactly once and passed, with the running-app gates and both audits.
   The test starts the built Worker and fails if any audience other than an accepted friend with sharing on receives
   a round through `/api/account/card/<id>` or `/api/friends/view/<id>`.
2. **The privacy deploy guard** (`tools/privacy_deploy_guard.sh`, a step of the deploy job before the build). It
   reads the tree and refuses it when the account object answers `/card` without the secret, when the Worker fetches
   that read, or when the tree does not carry and register the test for its build:
   - consent build: `worker/privx_matrix_test.mjs` registered, plus the friendship checks on both accounts;
   - patched rollback build: `worker/rollback_privacy_test.mjs` registered, plus the card route answering no rounds.
   Bare 19749e4 fails on all three counts. Checked against the real trees: bare `19749e4` refused; the local branch
   `rollback-19749e4-privacy` (`32b155a`) accepted; the development tree accepted.
3. **`worker/release_guard_test.mjs`** (registered) keeps the first two honest: it fails if the deploy job loses its
   condition, the guard step or the verdict, and it runs the guard on copies of the tree with each part of the
   closure taken out.

Limits, stated plainly:

- A workflow can only guard a tree that contains it. Bare 19749e4 carries its own older `deploy.yml`, with no gate
  and no guard, so pushing that tree to the live branch would still deploy it. The guard therefore also has to be
  run by hand before any promotion (next section). GitHub cannot be made to refuse such a push from inside the
  repository; a branch protection rule or a required reviewer on a deployment environment would do it, and that is
  an owner setting.
- A version rollback from the Cloudflare dashboard goes through no workflow at all. Do not use it to go back to
  the 19749e4 deployment.
- The live build `41550ee` (= dev `92690e7`) is a consent build from before the matrix test was written. The guard
  refuses it by default, so no new deploy can drop the test; for a deliberate rollback to that build only, run the
  guard with `--earlier-consent-build`. Its own workflow has no guard, so the hand check is the only one.

## Before any promotion or rollback (owner-authorised only)

From a current development checkout, with the tree to promote in `$T` (a commit or branch):

    D=$(mktemp -d) && git archive "$T" greenside | tar -x -C "$D"
    bash greenside/tools/privacy_deploy_guard.sh "$D/greenside"        # must end with PRIVACY GUARD OK

Stop if it ends with PRIVACY GUARD FAIL. After the deploy run has finished, and only when the owner has asked for a
live check:

    bash greenside/tools/verify_live.sh https://<the live host> "$T"

It sends ten GET requests without any account and confirms the revision from `/version.json` (the build stamp). A
build from before the stamp, including the patched rollback build and `41550ee`, has no stamp: the script says "not
confirmed" for those, and the two-account check below remains the way to confirm a rollback.

## What the patched build changes (and nothing else)

Patch: `docs/review/p12/accept/rollback_privacy.patch` (same content as the local branch).

- `GET /api/account/card/<id>`: still needs a sign-in; now answers `{ ok, name, rounds: [] }` for everyone. The shape is
  kept because that build's Friends screen reads the name from this reply when a golfer is added by code.
- The account object's secretless `/card` read is removed.
- Removing a golfer (`POST /api/account/friends { removeId }`) also deletes the newer build's friendship rows
  (`fr2:`, `frq:in:`, `frq:out:`) on that account, so a removal made during the rollback still holds after rolling
  forward (the view needs the friendship on both accounts).
- One added test, registered in that tree's `run_all_tests.sh`: `worker/rollback_privacy_test.mjs`.

No new Durable Object class, no Wrangler migration, no storage change. `wrangler.jsonc` is identical in 19749e4 and
92690e7.

## What golfers get while the patched build is live

- Nobody sees another golfer's rounds or statistics, accepted friends included (that build has no consent model).
- Requests, acceptance, block and the privacy switches are not available (that build has no screens for them). The
  stored choices are untouched and apply again after rolling forward.
- Everything else is 19749e4: on the same storage, the answers to the account reads compared in the test are
  byte-for-byte those of bare 19749e4.

## Proof (worker tests, miniflare; registered in `run_all_tests.sh`)

- `worker/privx_recovery_test.mjs`: one storage through four builds. Real 19749e4 (defect reproduced) -> current build
  (nothing written by 19749e4 grants visibility) -> bare 19749e4 and patched 19749e4 on copies of the current build's
  storage -> current build again.
- `worker/privx_matrix_test.mjs`: current build, every surface against every audience (below).
- On the rollback branch: `worker/rollback_privacy_test.mjs` (8 checks) and the existing
  `worker/p12r3_sandbox_test.mjs` (109) pass. The rest of that tree's suite was not run locally; the deploy workflow
  runs all of it before it deploys and stops on any failure.

## Commands (owner-authorised only; the project's commit-tree promotion onto `stage-a-live-course`)

Recreate the branch if the local one is gone:

    git fetch origin 19749e456813bd2c063df84eafa3cd033727477b
    git checkout -b rollback-19749e4-privacy 19749e456813bd2c063df84eafa3cd033727477b
    git apply --index greenside/docs/review/p12/accept/rollback_privacy.patch     # the patch file from the dev branch
    git commit -m "Privacy rollback patch on 19749e4: the account card route serves no rounds"

Check it before promoting (from `greenside/` on that branch):

    npm ci
    RUNNER_LOG=/tmp/rollback_suite.log bash run_all_tests.sh

Promote (a new commit on the live branch whose tree is the patched build; no force-push, no history rewrite):

    git fetch origin stage-a-live-course
    LIVE=$(git rev-parse origin/stage-a-live-course)
    RB=$(git rev-parse rollback-19749e4-privacy)
    git diff --stat 19749e456813bd2c063df84eafa3cd033727477b "$RB"      # must list only: worker/index.ts, worker/UserProfile.ts,
                                                                        # worker/rollback_privacy_test.mjs, run_all_tests.sh
    NEW=$(git commit-tree "$RB^{tree}" -p "$LIVE" -p "$RB" -m "Roll back to 19749e4 + privacy patch (card route serves no rounds)")
    git push origin "$NEW":refs/heads/stage-a-live-course
    gh run watch --repo smiller6100/Greenside --branch stage-a-live-course

After the run succeeds, confirm in the app with two of the owner's own accounts: open Friends on one, open the other
golfer; no rounds are listed.

Roll forward again (same form, tree of the fixed dev commit):

    git fetch origin stage-a-live-course
    LIVE=$(git rev-parse origin/stage-a-live-course)
    DEV=<full SHA of the fixed dev commit>
    NEW=$(git commit-tree "$DEV^{tree}" -p "$LIVE" -p "$DEV" -m "Promote <what> (dev <short sha>) to live")
    git push origin "$NEW":refs/heads/stage-a-live-course

Do not use for a rollback: `git revert -m 1 <promotion merge>`, `git commit-tree 19749e4^{tree} ...`, or a Cloudflare
dashboard version rollback to the 19749e4 deployment. Each one puts the bare build back.

## Who can read another account (current build)

| Surface | Signed out | Stranger with the id | One-sided legacy record | Pending | Accepted, sharing off | Accepted, sharing on | Blocked | Test-club account |
|---|---|---|---|---|---|---|---|---|
| `GET /api/friends/view/<id>` | 401 | 403 | 403 | 403 | name only | summaries / totals chosen by the owner | 403 | 403 |
| `GET /api/account/card/<id>` (old app) | 401 | 403 | 403 | 403 | name, no rounds | name + round summaries | 403 | 403 |
| `/api/account/me`, `export`, `leagues`, `deletion-request`, `GET /api/friends` | 401 | caller's own data only | same | same | same | same | same | same |
| `GET /api/account/find?u=` (exact username) | 401 | id + display name | same | same | same | same | same | same |
| `GET /api/account/username-available` | taken / free | same | same | same | same | same | same | same |
| `POST /api/friends/request` (username or code) | 401 | name; "sent" | same | same | same | same | "sent" (never delivered) | same |
| Admin deletion preview | no | no | no | no | no | no | no | no (platform admin credential only) |

The 403 is one fixed body for a non-friend, a blocked golfer, a wrong id and an id that does not exist. A friend's
view never carries a round code, other players or a raw scorecard. Sandbox rounds are never included.

Inside the Worker, the only account-object reads that need no account secret are `/ident` (display name, exists),
`/fr-peer/view` (refused by the owner's object unless it holds the friendship), `/lifecycle` (counts, platform admin)
and `/currentsecret` (sign-in reconcile, recovery, tournament history write). The matrix test reads the object's route
list from its source and fails if a new secretless route or a new caller appears.

Tournament, league, Ryder Cup, spectator, display and TV payloads are built from the event's own records. No code
path reads an account's saved rounds, statistics or handicap seed into them (source inventory in the matrix test).
They do carry account ids of participants in places (Cup roster ids, commissioner lists); an id alone now opens
nothing.

## Changed in this pass

- `GET /api/account/username-available` had no limit, so the username space could be swept anonymously. It now allows
  300 checks per address in ten minutes. A limited reply gives no verdict and never blocks a sign-up.

## Known limits

- All of this was verified in miniflare and Chromium. Nothing here is iPhone verification.
- The workflow changes have not run on GitHub Actions yet. Their job conditions were checked by reading the files
  into a model of the Actions rules (all green; one shard red; the proof red; an audit skipped; a cancelled run),
  which is not the same as a real run.
- The guard reads source text. It proves the known open read is absent and the tests are present; the tests prove
  the behaviour.
- A golfer cannot change the privacy switches while the patched build is live. Nothing is served during that time.
- A friend request by code tells the sender whether the id is a real account and its display name (the same name
  `find` returns for a username). Ids are 14 random characters; requests are limited to 20 an hour per account.
