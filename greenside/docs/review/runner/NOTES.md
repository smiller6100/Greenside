# WS-RUNNER: run_all_tests.sh hardening (2026-12-16)

Reviewer finding: `run_all_tests.sh` decided pass/fail by parsing output. It ignored process exit status,
silently skipped failed esbuild compilations (`>/dev/null 2>&1 && echo ok`), and accepted any output containing
"OK", a checkmark or "all passed" when there was no summary. It also always exited 0.

## What changed
- `greenside/run_all_tests.sh`
  - Order: the merge-marker guard runs first. If it fails, the runner stops (exit 1) before building anything.
  - Bundles go through one helper, `bundle <entry> <out> [extra esbuild flags]`. `--bundle --format=esm` are implied. All 25
    existing esbuild lines were converted. Each bundle is **deleted before it is built**, and it is deleted again on failure.
    On a non-zero esbuild exit or an empty output file the runner prints the esbuild error and **exits 1 at once**. No suite runs.
  - Safety net for merges: `npx` is wrapped as a shell function, so a legacy line
    `npx esbuild ... --outfile=x_bundle.mjs >/dev/null 2>&1 && echo "  x_bundle ok"` is fail-fast too, with the same
    stale-delete. Its error still shows, because it goes to a saved stderr (fd 3).
  - `run "<label>" "<runner>" <file> ["ENV=..."]` keeps the same name and signature. A suite passes only if all of these hold:
    exit code 0; no timeout; a summary line `N passed, M failed` (the last one counts); M == 0; N > 0.
    "OK", checkmarks or "all passed" are never accepted. If the suite exits 0 with M > 0, it is reported as a harness defect.
    A missing test file fails with exit 127. Each suite has a wall-clock limit (`RUN_TIMEOUT`, default 900 s, via coreutils `timeout`).
    Failing suites print the failing lines plus the last lines of their output. The final summary lists every bad suite and its reason.
  - A failed suite always adds at least 1 to TOTAL failed, so the TOTAL line can never read "0 failed" when something failed.
    The runner **exits 1** if any bundle, suite or the guard fails, or if no suite ran. Otherwise it prints `== RESULT: PASS ==` and exits 0.
  - The `# RUNNER:BUNDLES-BEGIN/END` and `# RUNNER:SUITES-BEGIN/END` comment markers delimit the lists. The self-test uses them.
- `greenside/worker/runner_selftest.mjs` (new; registered as the first suite: `run "RUNNER self-test (sandboxed)"`).
  For each scenario it copies the **real** runner into a temp sandbox, which is its own git repo, so the real merge guard runs.
  It swaps only the bundle and suite lists for fixtures, runs the copy, and asserts the exit code and verdict.
  It also checks the runner's structure statically: the guard comes first, the markers are in order, and every registered suite file exists.
  Scenarios:
  - A. All green: helper bundle, env-argument suite, a suite importing a freshly built bundle. Expect exit 0 and PASS.
  - B. Compile failure through `bundle` with a stale bundle already on disk. Expect non-zero exit, the stale file deleted, later bundles not built, no suite run.
  - C. The same failure written in the legacy `npx esbuild ... >/dev/null 2>&1 && echo` form. Expect the same outcome, with the error still visible.
  - D. Each of these, run between two good suites: a failing suite (1 failed, exit 1); a **crash before the summary**;
    a suite that prints **"0 failed" but exits 1**; output with only OK or a checkmark; failures reported with exit 0;
    a malformed summary; zero assertions; a missing file; a hang (timeout). Every one must give a FAIL line with the right reason,
    a runner exit of 1, and a TOTAL that is not "0 failed". The surrounding good suites must still run.
  - E. Merge markers present. Expect exit 1, with no bundle built.
- `.github/workflows/deploy.yml`: a new step `Regression gate (run_all_tests.sh)` runs after the merge-marker step and **before Build**
  (`timeout-minutes: 45`, `RUN_TIMEOUT=900`). A non-zero exit stops the job, so Build and Deploy never run. The existing
  merge-marker step is kept; the merge-marker check now runs twice, which is harmless.

## Evidence
- The full suite under the new runner reported `4634 passed, 0 failed across suites (117 suites green, 0 suites with issues) in 540s`,
  then `RESULT: PASS`, exit 0. That is 4453/116 at baseline plus the 181-assertion self-test. Log: `full_suite_run.log`.
  Wall clock was **9 min 0 s** on this shared container, against 8 min 51 s for the old runner on the same base. Slowest suites:
  T3 large field 144 (101 s), stage_a2e e2e (33 s), P4 league integrity (25 s), T5 formats (24 s).
- Self-test alone: `runner self-test: 181 passed, 0 failed`, in about 8-10 s.
- Mutation check (`selftest_mutations.log`). Each mutation breaks one guarantee in a copy of the runner, and the self-test must then go red:
  ignore exit code (6 failed), bundle failure not fatal (6), final exit always 0 (9), accept missing summary (3),
  accept zero assertions (4), guard not fatal (1), no stale-bundle deletion (2). Removing only the pre-build delete is masked by the
  delete-on-failure path, so either delete alone keeps stale bundles out.

## Suite audit (exit status on failure)
All 115 pre-existing registered suites were checked statically. In each, the `process.exit(X ? 1 : 0)` / `if (X) process.exit(1)` counter
is the same one the assertion helper increments and the summary line prints. Async runners have `.catch(... process.exit(1))`, or end in an
unhandled rejection, which exits 1 on Node 22. `scripts/check_merge_markers.sh` exits 1 on hits. **No registered suite always exits 0, so no test file needed fixing.**
The stricter runner exposed no new failures: under the old runner every suite already printed a strict summary, and none fell back to "format varies".
Not registered, and left alone: `worker/runtime_test.sh`. It starts `wrangler dev` on a fixed port and runs `pkill -f workerd`,
which would kill other agents' processes. It does exit non-zero on failure.

## CI assessment
- The gate runs the full suite, not a subset. It is all Node plus miniflare/workerd, from `wrangler`'s dependencies. Workerd ships a
  linux-x64 binary that runs on `ubuntu-latest`. No browser or Playwright is involved; `ux/*.mjs` is not part of the runner.
  Expected CI time is about 8-12 min, plus `npm ci`.
- Four `.mts` suites use `npx tsx`. `tsx` is not in package.json, so CI downloads the latest tsx from npm at run time:
  this is a network dependency and is not version-pinned. Pinning it as a devDependency would need a package-lock change, which I left to the owner.
- Risks: suites with timing thresholds (large-field perf, the 144-golfer benches) could flake on a slower runner. `RUN_TIMEOUT` would catch
  a hang. This gate has not run on GitHub Actions yet; its first real run is the next push to `stage-a-live-course`, which needs the owner's authorization.
- The workflow only triggers on the live branch, so a red suite shows up at deploy time. A PR or review-branch CI workflow would catch it earlier. Not added; that is the owner's decision.

## Rules for other agents' lines (merge contract)
- Suites: `run "<label>" "node" worker/<file>.mjs` (optional 4th arg `"ENV=value"`). Put the line inside the
  `# RUNNER:SUITES-BEGIN/END` block. The test must print `N passed, M failed` and exit non-zero on any failure or crash.
- Bundles: preferred form `bundle <entry.ts> <name>_bundle.mjs [--alias:react=./worker/_mock_react.mjs]`, inside
  `# RUNNER:BUNDLES-BEGIN/END`. The old form `npx esbuild <entry> --bundle --format=esm --outfile=<name>_bundle.mjs >/dev/null 2>&1 && echo "  <name>_bundle ok"`
  still works and is still fail-fast. Converting it to `bundle` when merging is mechanical.

## Limitations
- Per-suite timeouts need coreutils `timeout`, which Linux and the Actions runner have. Without it, suites run with no limit.
- The self-test sandboxes live in `os.tmpdir()` and are removed after each scenario. It needs `git` and the `node_modules` tree.
- During the full run the proxy logged blocked connections to the production workers.dev host. The registered suites mock WebSocket and fetch
  (the useRound consumer test was rerun alone, with no such connections), so the connections most likely came from other agents' Playwright runs on this machine. This was not proven.

Status: committed in worktree (see commit SHA in report); not merged/deployed.
