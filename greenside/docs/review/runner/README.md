# docs/review/runner

- `full_suite_run.txt` is an **earlier workstream artifact** (WS-RUNNER, 2026-12-16: 4634 passed / 117 suites on that branch's tip). It is not the log of any later tip. For an exact final-tip log, run `RUNNER_LOG=<path> bash run_all_tests.sh` (writes the commit SHA, every suite with its counts, the totals and the exit code), or download the `regression-logs-<sha>` artifact of the GitHub Actions "Regression (no deploy)" workflow.
- `selftest_mutations.txt` records the WS-RUNNER mutation check; STATS-CI's RUNNER_LOG mutations are in `../statsci/runner_log_mutations.txt`.
