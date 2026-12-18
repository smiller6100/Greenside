# GS2 — Production reconciliation (Package 5 memo §2)

Established from the remote, not from the docs: `git fetch`, the GitHub compare API, and the Actions runs API and job log.

## Facts
| Question | Answer | Source |
|---|---|---|
| Remote production branch SHA | `stage-a-live-course` = **`0866fa9d53fdc6b1a93933f8b45d1f7851932076`** | `git rev-parse origin/stage-a-live-course` |
| Compared with `0c42f26` | 56 commits ahead, 0 behind. The reviewer's observation is correct: `0c42f26` is no longer production. | `GET /compare/0c42f26...stage-a-live-course` |
| Latest deployment run | **49916491288**, head `0866fa9`, completed **success**, created 2026-12-16T22:05:10Z | Actions runs API |
| Previous runs | 49841288988 → `0c42f26` success (16:05Z); 49828648937 → `6031c64` success (15:08Z) | Actions runs API |
| Cloudflare build | The job log for 49916491288 shows `wrangler 4.95.0`, `Deployed greenside triggers`, **Current Version ID `074a9e36-8b83-42b2-bf1d-e7126ad07cd5`**. It uploaded 6 changed assets: `index-DKyUgIde.js`, `index-CwLK0Gw1.css`, `HoleMapGL-DFiAEFLe.js`, `CourseMapGL-CzW4eg80.js`, `maplibre-gl-Cszm4LL-.js`, `index.html`. | job log |
| What `0866fa9` contains | A `--no-ff` merge of dev **`ec5c581`** into `0c42f26`; its **tree is byte-identical to dev `ec5c581`**, which was checked before pushing. Code = dev `f0fb8d3`, the Package 5 release candidate. **All Package 4 and Package 5 code is in production.** | `git diff --quiet HEAD origin/claude/cool-gates-flb7v7` before push |
| Owner authorization | The owner wrote **"deploy it so I can test on my phone"** in chat right after Package 5 was delivered, and before this memo. It is recorded in the merge commit message and in `docs/GS2_DEPLOY_ROLLBACK.md`. A ChatGPT memo was **not** treated as authorization. | merge message |
| Actual rollback baseline | **`0c42f26`**, last-known-good from run 49841288988, then `6031c64`. | |
| Dev now | `claude/cool-gates-flb7v7` = `aff8c17`. It differs from production only in the two docs files recording this deploy. | `git diff --stat` |

## Why the reviewer saw a discrepancy
Package 5 was written while production was still `0c42f26`, and it correctly said "not deployed". The owner then authorized and received the deploy, and the docs were updated in `aff8c17`. The reviewer compared remote state after that deploy against the Package 5 text. **No code reached production without the owner's authorization.** The docs were behind the remote for the few minutes between the deploy and `aff8c17`.

## Limits of this verification
- The sandbox's network proxy blocks `greensidestrokes.com` and `*.workers.dev`, so the served HTML/asset hashes could not be fetched from here. The served build is identified by the Actions log's Version ID and uploaded asset names. The owner can confirm it in the Cloudflare dashboard under Workers → greenside → Deployments: Version `074a9e36…` should be active.
- A local `vite build` of the same tree produces the same CSS hash (`index-CwLK0Gw1.css`) but different JS chunk hashes from CI. CI builds with `npm ci` plus `npm run build` on Node 22; the toolchain differs, and the code doesn't. A reproducible-build check is not in place.
- Dashboard-only variables (`keep_vars: true`) are not visible in the deploy log. `CUP_HISTORY` has never been set by this project, so Ryder Cup personal stats are **off**. `TEST_MODE` is deliberately not declared, so the failure-injection seams are inert. Tournaments are gated to the test environment.

## Actions taken
None on production. No redeploy and no rollback; per the memo, facts first.
