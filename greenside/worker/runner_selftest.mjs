// RUNNER self-test: proves run_all_tests.sh decides pass/fail from process exit status and a strict summary line.
// Each scenario copies the REAL runner into a throwaway sandbox (its own git repo, so the real merge-marker guard
// runs), swaps only the text between the "# RUNNER:BUNDLES-BEGIN/END" and "# RUNNER:SUITES-BEGIN/END" markers
// for fixture lines, runs it, and asserts the verdict and exit code. Nothing in the real tree is built or touched.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RUNNER = fs.readFileSync(path.join(ROOT, 'run_all_tests.sh'), 'utf8');
const GUARD = fs.readFileSync(path.join(ROOT, 'scripts/check_merge_markers.sh'), 'utf8');
const HAS_TIMEOUT = spawnSync('bash', ['-c', 'command -v timeout']).status === 0;

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('  FAIL: ' + m); } };

// ---- static contract of the real runner ----
const iGuard = RUNNER.indexOf('run "merge-marker guard (first)"');
const iBB = RUNNER.indexOf('# RUNNER:BUNDLES-BEGIN'), iBE = RUNNER.indexOf('# RUNNER:BUNDLES-END');
const iSB = RUNNER.indexOf('# RUNNER:SUITES-BEGIN'), iSE = RUNNER.indexOf('# RUNNER:SUITES-END');
ok(iGuard > 0 && iBB > iGuard && iBE > iBB && iSB > iBE && iSE > iSB, 'runner keeps guard -> bundles -> suites order with section markers');
ok(RUNNER.search(/^run "/m) === iGuard, 'merge-marker guard is the first registered suite');
const suiteLines = RUNNER.slice(iSB, iSE).split('\n').filter((l) => /^run /.test(l));
ok(suiteLines.length > 50, `real runner registers suites (${suiteLines.length})`);
for (const l of suiteLines) {
  const m = l.match(/^run "[^"]+" +"[^"]+" +(\S+)/);
  ok(!!m && fs.existsSync(path.join(ROOT, m[1])), `registered suite file exists: ${l.trim()}`);
}

// ---- sandbox helpers ----
const FIX = {
  'worker/good.mjs': `import fs from 'node:fs'; fs.writeFileSync(new URL('../ran_good.txt', import.meta.url), 'x'); console.log('good: 3 passed, 0 failed');`,
  'worker/env.mjs': `const ok = process.env.TZ === 'Asia/Tokyo'; console.log(ok ? 'env: 1 passed, 0 failed' : 'env: 0 passed, 1 failed'); process.exit(ok ? 0 : 1);`,
  'worker/consumer.mjs': `import { answer } from '../ok_bundle.mjs'; const g = answer() === 42; console.log(\`consumer: \${g ? 1 : 0} passed, \${g ? 0 : 1} failed\`); process.exit(g ? 0 : 1);`,
  'worker/failing.mjs': `console.log('a: ok'); console.log('FAIL: b'); console.log('failing: 2 passed, 1 failed'); process.exit(1);`,
  'worker/crash.mjs': `console.log('starting... OK'); throw new Error('boom before summary');`,
  'worker/zero_failed_exit1.mjs': `console.log('zero: 4 passed, 0 failed'); process.exit(1);`,
  'worker/ok_only.mjs': `console.log('OK'); console.log('\u2713 all tests passed!');`,
  'worker/fail_exit0.mjs': `console.log('fe: 1 passed, 2 failed'); process.exit(0);`,
  'worker/malformed.mjs': `console.log('summary: passed=5 failed=0');`,
  'worker/no_asserts.mjs': `console.log('none: 0 passed, 0 failed');`,
  'worker/hang.mjs': `console.log('hang: 1 passed, 0 failed'); setInterval(() => {}, 1000);`,
  'src/ok.ts': `export const answer = (): number => 42;`,
  'src/ok2.ts': `export const two = (): number => 2;`,
  'src/bad.ts': `export const broken = (: number => ;`,
};

function sandbox(bundleLines, suiteLines, { extraFiles = {}, stale = [] } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs_runner_selftest_'));
  const text = RUNNER.slice(0, iBB) + '# RUNNER:BUNDLES-BEGIN\n' + bundleLines.join('\n') + '\n' +
    RUNNER.slice(iBE, iSB) + '# RUNNER:SUITES-BEGIN\n' + suiteLines.join('\n') + '\n' + RUNNER.slice(iSE);
  fs.writeFileSync(path.join(dir, 'run_all_tests.sh'), text);
  fs.mkdirSync(path.join(dir, 'scripts'));
  fs.writeFileSync(path.join(dir, 'scripts/check_merge_markers.sh'), GUARD);
  for (const [f, body] of Object.entries({ ...FIX, ...extraFiles })) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), body + '\n');
  }
  for (const s of stale) fs.writeFileSync(path.join(dir, s), 'export const answer = () => "STALE";\n');
  fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(dir, 'node_modules'));
  const g = (...a) => spawnSync('git', a, { cwd: dir, encoding: 'utf8' });
  g('init', '-q'); g('add', '-A');
  return dir;
}
function runIn(dir, env = {}) {
  const r = spawnSync('bash', ['run_all_tests.sh'], { cwd: dir, encoding: 'utf8', env: { ...process.env, ...env }, timeout: 180000 });
  return { code: r.status, out: (r.stdout || '') + (r.stderr || '') };
}
const cleanup = (dir) => fs.rmSync(dir, { recursive: true, force: true });
const exists = (dir, f) => fs.existsSync(path.join(dir, f));
const show = (r) => '\n' + r.out.split('\n').slice(-15).map((l) => '      | ' + l).join('\n');

const GOOD_SUITE = 'run "good suite"        "node" worker/good.mjs';

// A. Everything good (bundle helper, env argument, a suite consuming a fresh bundle) -> PASS, exit 0.
{
  const d = sandbox(['bundle src/ok.ts                  ok_bundle.mjs'],
    [GOOD_SUITE, 'run "env suite"         "node" worker/env.mjs "TZ=Asia/Tokyo"', 'run "consumer"          "node" worker/consumer.mjs']);
  const r = runIn(d);
  ok(r.code === 0, 'A: all-green sandbox exits 0' + show(r));
  ok(/== RESULT: PASS ==/.test(r.out), 'A: prints RESULT: PASS');
  ok(/== TOTAL: 6 passed, 0 failed across suites \(4 suites green, 0 suites with issues\)/.test(r.out), 'A: totals 6/0 over 4 suites (guard + 3)' + show(r));
  ok(/ok_bundle ok/.test(r.out), 'A: bundle reported ok');
  cleanup(d);
}

// B. Bundle compilation failure via the `bundle` helper, with a stale bundle already on disk.
{
  const d = sandbox(['bundle src/ok.ts ok_bundle.mjs', 'bundle src/bad.ts bad_bundle.mjs', 'bundle src/ok2.ts ok2_bundle.mjs'],
    [GOOD_SUITE], { stale: ['bad_bundle.mjs'] });
  const r = runIn(d);
  ok(r.code !== 0 && r.code !== null, 'B: compile failure exits non-zero' + show(r));
  ok(/BUNDLE FAILED: bad_bundle\.mjs/.test(r.out), 'B: names the failing bundle');
  ok(!exists(d, 'bad_bundle.mjs'), 'B: stale bad_bundle.mjs was deleted, not reused');
  ok(!exists(d, 'ok2_bundle.mjs'), 'B: stops immediately (later bundles not built)');
  ok(!/== running suites ==/.test(r.out) && !exists(d, 'ran_good.txt'), 'B: no suite ran after the compile failure');
  ok(!/RESULT: PASS/.test(r.out), 'B: never reports PASS');
  cleanup(d);
}

// C. Same failure written in the legacy one-line form other agents may merge in (output sent to /dev/null).
{
  const d = sandbox([
    'npx esbuild src/ok.ts  --bundle --format=esm --outfile=ok_bundle.mjs >/dev/null 2>&1 && echo "  ok_bundle ok"',
    'npx esbuild src/bad.ts --bundle --format=esm --outfile=bad_bundle.mjs >/dev/null 2>&1 && echo "  bad_bundle ok"',
    'npx esbuild src/ok2.ts --bundle --format=esm --outfile=ok2_bundle.mjs >/dev/null 2>&1 && echo "  ok2_bundle ok"',
  ], [GOOD_SUITE], { stale: ['bad_bundle.mjs'] });
  const r = runIn(d);
  ok(r.code !== 0 && r.code !== null, 'C: legacy-form compile failure exits non-zero' + show(r));
  ok(/BUNDLE FAILED: bad_bundle\.mjs/.test(r.out), 'C: failure is visible despite >/dev/null');
  ok(!exists(d, 'bad_bundle.mjs') && !exists(d, 'ok2_bundle.mjs') && !exists(d, 'ran_good.txt'), 'C: stale removed, nothing after it built or run');
  ok(exists(d, 'ok_bundle.mjs'), 'C: legacy form still builds good bundles');
  cleanup(d);
}

// D. Each defective suite, alongside a good one, must fail the run.
const BAD = [
  ['failing suite (1 failed, exit 1)', 'worker/failing.mjs', /1 failed/],
  ['crash before summary', 'worker/crash.mjs', /NO SUMMARY LINE.*exit code 1/],
  ['zero failed but exit 1', 'worker/zero_failed_exit1.mjs', /exit code 1/],
  ['only OK / checkmark output', 'worker/ok_only.mjs', /NO SUMMARY LINE/],
  ['failures but exit 0', 'worker/fail_exit0.mjs', /exited 0 despite failures/],
  ['malformed summary', 'worker/malformed.mjs', /NO SUMMARY LINE/],
  ['zero assertions', 'worker/no_asserts.mjs', /no assertions ran/],
  ['missing test file', 'worker/does_not_exist.mjs', /exit code 127/],
];
if (HAS_TIMEOUT) BAD.push(['hang (timeout)', 'worker/hang.mjs', /TIMEOUT after 3s/]);
for (const [label, file, reason] of BAD) {
  const d = sandbox(['bundle src/ok.ts ok_bundle.mjs'], [GOOD_SUITE, `run "${label}" "node" ${file}`, 'run "good suite again"  "node" worker/good.mjs']);
  const r = runIn(d, { RUN_TIMEOUT: '3' });
  const failLine = r.out.split('\n').find((l) => l.startsWith('  FAIL ') && l.includes(label)) || '';
  ok(r.code === 1, `D[${label}]: runner exits 1 (got ${r.code})` + show(r));
  ok(!!failLine && reason.test(failLine), `D[${label}]: suite reported FAIL with reason ${reason}` + show(r));
  ok((r.out.match(/^ {2}OK {3}good suite/gm) || []).length === 2, `D[${label}]: the surrounding good suites still ran and passed`);
  ok(/== RESULT: FAIL ==/.test(r.out) && !/RESULT: PASS/.test(r.out), `D[${label}]: final verdict FAIL`);
  ok(/== TOTAL: \d+ passed, [1-9]\d* failed/.test(r.out), `D[${label}]: TOTAL line never says 0 failed`);
  cleanup(d);
}

// E. Merge markers: the guard runs first and stops the runner before any bundle is built.
{
  const d = sandbox(['bundle src/ok.ts ok_bundle.mjs'], [GOOD_SUITE],
    { extraFiles: { 'src/conflict.ts': '<<<<<<< HEAD\nexport const a = 1;\n=======\nexport const a = 2;\n>>>>>>> other' } });
  const r = runIn(d);
  ok(r.code === 1, 'E: merge markers exit 1' + show(r));
  ok(/FAIL merge-marker guard \(first\)/.test(r.out), 'E: guard reported as FAIL');
  ok(!exists(d, 'ok_bundle.mjs') && !/== building bundles ==/.test(r.out), 'E: no bundle built after guard failure');
  cleanup(d);
}

// F. STATS-CI — RUNNER_LOG=<path>: the exact run log (commit SHA, per-suite counts, totals, exit code) is written,
// and the runner's exit status passes through the tee unchanged (green -> 0; failing / timed-out suite -> 1).
{
  for (const [label, suites, want] of [
    ['green', [GOOD_SUITE], 0],
    ['failing', [GOOD_SUITE, 'run "failing suite" "node" worker/failing.mjs'], 1],
    ...(HAS_TIMEOUT ? [['hang', [GOOD_SUITE, 'run "hang suite" "node" worker/hang.mjs'], 1]] : []),
  ]) {
    const d = sandbox(['bundle src/ok.ts ok_bundle.mjs'], suites);
    spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'fixture'], { cwd: d });
    const sha = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: d, encoding: 'utf8' }).stdout.trim();
    const logf = path.join(d, 'logs', 'run.txt');
    const r = runIn(d, { RUNNER_LOG: logf, RUN_TIMEOUT: '3', GITHUB_SHA: '' });
    const log = fs.existsSync(logf) ? fs.readFileSync(logf, 'utf8') : '';
    ok(r.code === want, `F[${label}]: exit status ${want} passes through the log tee (got ${r.code})` + show(r));
    ok(sha.length === 40 && log.includes(`# commit: ${sha}`), `F[${label}]: log header names the exact commit SHA`);
    ok(/^ {2}OK {3}good suite +good: 3 passed, 0 failed/m.test(log), `F[${label}]: log has the per-suite line with its counts`);
    ok(/== TOTAL: \d+ passed, \d+ failed across suites/.test(log) && new RegExp(`# runner exit code: ${want} `).test(log), `F[${label}]: log has TOTAL and the runner exit code`);
    ok(want === 0 ? /== RESULT: PASS ==/.test(log) : (/== RESULT: FAIL ==/.test(log) && /^ {2}FAIL /m.test(log)), `F[${label}]: log carries the verdict`);
    ok((log.match(/^# run_all_tests\.sh log/gm) || []).length === 1, `F[${label}]: exactly one run in the log (no nested re-exec)`);
    cleanup(d);
  }
}

// G. CI plan: selection (ONLY, SHARD), order (fast tier first), FAIL_FAST, LIST, the manifest and the shard check.
//    The sandbox gets the REAL tools/ci_plan.mjs, so the shard assignment and the exactly-once check are the shipped ones.
{
  const PLAN_SRC = fs.readFileSync(path.join(ROOT, 'tools/ci_plan.mjs'), 'utf8');
  const { verify, registry } = await import(path.join(ROOT, 'tools/ci_plan.mjs'));
  const mark = (n) => `import fs from 'node:fs'; fs.writeFileSync(new URL('../ran_${n}.txt', import.meta.url), 'x'); console.log('${n}: 2 passed, 0 failed');`;
  const extra = {
    'tools/ci_plan.mjs': PLAN_SRC,
    'tools/ci_durations.tsv': ['suite\tworker/s_a.mjs\t30\t2', 'suite\tworker/s_b.mjs\t20\t2', 'suite\tworker/s_c.mjs\t1\t2', 'suite\tworker/s_d.mjs\t9\t2'].join('\n'),
    'worker/s_a.mjs': mark('a'), 'worker/s_b.mjs': mark('b'), 'worker/s_c.mjs': mark('c'), 'worker/s_d.mjs': mark('d'),
    'worker/s_env.mjs': `const leak = ['SHARD', 'ONLY', 'LIST', 'FAIL_FAST', 'RUNNER_MANIFEST'].filter((k) => process.env[k]); console.log(leak.length ? 'env: 0 passed, 1 failed ' + leak.join(',') : 'env: 1 passed, 0 failed'); process.exit(leak.length ? 1 : 0);`,
  };
  const SUITES = ['a', 'b', 'c', 'd'].map((n) => `run "suite ${n}" "node" worker/s_${n}.mjs`);
  const mk = (suites = SUITES) => sandbox([], suites, { extraFiles: extra });
  const ran = (d) => ['a', 'b', 'c', 'd'].filter((n) => exists(d, `ran_${n}.txt`)).join('');
  const order = (r) => (r.out.match(/^ {2}(?:OK|FAIL) +suite (\w)/gm) || []).map((l) => l.trim().slice(-1)).join('');

  // order: the suite measured at <= 2s runs first, the rest keep the registration order; FAST_FIRST=0 keeps it all
  { const d = mk(); const r = runIn(d); ok(r.code === 0 && order(r) === 'cabd' && ran(d) === 'abcd', `G: fast tier first, then registration order (got "${order(r)}")` + show(r)); cleanup(d); }
  { const d = mk(); const r = runIn(d, { FAST_FIRST: '0' }); ok(r.code === 0 && order(r) === 'abcd', `G: FAST_FIRST=0 keeps the registration order (got "${order(r)}")`); cleanup(d); }
  // ONLY
  { const d = mk(); const r = runIn(d, { ONLY: 'worker/s_b.mjs worker/s_d.mjs' });
    ok(r.code === 0 && ran(d) === 'bd' && /selection: 2 of 4 registered suites/.test(r.out), `G: ONLY runs exactly the named suites (ran "${ran(d)}")` + show(r)); cleanup(d); }
  { const d = mk(); const r = runIn(d, { ONLY: 'worker/s_b.mjs worker/not_registered.mjs' });
    ok(r.code === 1 && ran(d) === '' && /not a registered suite: worker\/not_registered\.mjs/.test(r.out), 'G: ONLY naming an unregistered file fails and runs nothing' + show(r)); cleanup(d); }
  { const d = mk(); const r = runIn(d, { ONLY: 'worker/s_b.mjs', SHARD: '1/2' }); ok(r.code === 1 && ran(d) === '', 'G: SHARD with ONLY is refused'); cleanup(d); }
  // LIST
  { const d = mk(); const r = runIn(d, { LIST: '1', SHARD: '1/2' });
    ok(r.code === 0 && ran(d) === '' && !/merge-marker|building bundles/.test(r.out) && /^worker\/s_\w\.mjs$/m.test(r.out), 'G: LIST=1 prints the selection and runs nothing' + show(r)); cleanup(d); }
  // FAIL_FAST
  { const d = mk(['run "failing suite" "node" worker/failing.mjs', ...SUITES]); const r = runIn(d, { FAIL_FAST: '1', FAST_FIRST: '0' });
    ok(r.code === 1 && ran(d) === '' && /4 selected suites were NOT run/.test(r.out) && /== RESULT: FAIL ==/.test(r.out), 'G: FAIL_FAST stops at the first failure, says how many were not run, exits 1' + show(r)); cleanup(d); }
  { const d = mk(['run "failing suite" "node" worker/failing.mjs', ...SUITES]); const r = runIn(d, { FAST_FIRST: '0' });
    ok(r.code === 1 && ran(d) === 'abcd', 'G: without FAIL_FAST every suite still runs after a failure'); cleanup(d); }
  // the selection variables never reach a suite (a suite that runs a nested runner must not be sharded or filtered)
  { const d = mk(['run "env probe" "node" worker/s_env.mjs']); const mf = path.join(d, 'm', 'one.tsv');
    const r = runIn(d, { ONLY: 'worker/s_env.mjs', FAIL_FAST: '1', RUNNER_MANIFEST: mf });
    ok(r.code === 0 && /env: 1 passed, 0 failed/.test(r.out), 'G: SHARD/ONLY/LIST/FAIL_FAST/RUNNER_MANIFEST are not visible to suites' + show(r)); cleanup(d); }
  // shards + manifests + the exactly-once check
  {
    const d = mk(); const reg = registry(d); const mfs = [1, 2].map((i) => path.join(d, 'm', `shard_${i}.tsv`)); const seen = [];
    for (const i of [1, 2]) {
      for (const n of ['a', 'b', 'c', 'd']) fs.rmSync(path.join(d, `ran_${n}.txt`), { force: true });
      const r = runIn(d, { SHARD: `${i}/2`, RUNNER_MANIFEST: mfs[i - 1] }); seen.push(ran(d));
      ok(r.code === 0 && new RegExp(`\\(shard ${i}/2\\)`).test(r.out), `G: shard ${i}/2 is green` + show(r));
    }
    ok(seen.join('|') === 'a|bcd', `G: deterministic duration-balanced split (30 | 20+9+1), got "${seen.join('|')}"`);
    const m1 = fs.readFileSync(mfs[0], 'utf8');
    ok(/^# shard 1\/2$/m.test(m1) && /^OK\tworker\/s_a\.mjs\t2\t0\t\d+\tsuite a$/m.test(m1) && /^# exit 0$/m.test(m1) && !/merge-marker/.test(m1), 'G: manifest has the shard label, one row per suite and the exit code');
    const v = verify(2, mfs, reg);
    ok(v.problems.length === 0 && v.ran === 4 && v.passed === 8, 'G: shard check passes when every suite ran exactly once' + '\n      ' + v.problems.join('\n      '));
    ok(verify(2, [mfs[0]], reg).problems.some((p) => /shard 2\/2: no manifest/.test(p)) && verify(2, [mfs[0]], reg).problems.some((p) => /s_b\.mjs: ran 0 times/.test(p)), 'G: a missing shard is caught (suites that ran 0 times are named)');
    ok(verify(2, [mfs[0], mfs[0]], reg).problems.some((p) => /s_a\.mjs: ran 2 times/.test(p)), 'G: a suite that ran twice is caught');
    const dropped = path.join(d, 'm', 'dropped.tsv'); fs.writeFileSync(dropped, fs.readFileSync(mfs[1], 'utf8').split('\n').filter((l) => !/s_c\.mjs/.test(l)).join('\n'));
    ok(verify(2, [mfs[0], dropped], reg).problems.some((p) => /s_c\.mjs: ran 0 times/.test(p)), 'G: a silently dropped suite is caught');
    const noexit = path.join(d, 'm', 'noexit.tsv'); fs.writeFileSync(noexit, fs.readFileSync(mfs[1], 'utf8').replace(/^# exit 0$/m, ''));
    ok(verify(2, [mfs[0], noexit], reg).problems.some((p) => /did not finish/.test(p)), 'G: a shard that never wrote its exit code is caught');
    const zero = path.join(d, 'm', 'zero.tsv'); fs.writeFileSync(zero, fs.readFileSync(mfs[0], 'utf8').replace(/^OK\t(\S+)\t2\t0/m, 'OK\t$1\t0\t0'));
    ok(verify(2, [zero, mfs[1]], reg).problems.some((p) => /OK with 0 passed/.test(p)), 'G: a suite recorded OK with zero assertions is caught');
    const stray = path.join(d, 'm', 'stray.tsv'); fs.writeFileSync(stray, fs.readFileSync(mfs[1], 'utf8').replace(/^# exit 0$/m, 'OK\tworker/ghost.mjs\t1\t0\t0\tghost\n# exit 0'));
    ok(verify(2, [mfs[0], stray], reg).problems.some((p) => /ghost\.mjs: ran but is not registered/.test(p)), 'G: an unregistered suite in a manifest is caught');
    cleanup(d);
  }
  // a failing suite in a shard: manifest says FAIL and exit 1, and the shard check refuses it
  { const d = mk(['run "failing suite" "node" worker/failing.mjs', ...SUITES]); const mf = path.join(d, 'm', 'all.tsv');
    const r = runIn(d, { SHARD: '1/1', RUNNER_MANIFEST: mf }); const m = fs.readFileSync(mf, 'utf8');
    const v = verify(1, [mf], registry(d));
    ok(r.code === 1 && /^FAIL\tworker\/failing\.mjs\t2\t1\t/m.test(m) && /^# exit 1$/m.test(m) && v.problems.some((p) => /failing\.mjs is FAIL/.test(p)) && v.problems.some((p) => /runner exit 1/.test(p)), 'G: a red shard is red in its manifest and in the shard check' + show(r)); cleanup(d); }
  // no selection can ever be green
  { const d = sandbox([], [], { extraFiles: extra }); const r = runIn(d); ok(r.code === 1 && /no suite was selected/.test(r.out), 'G: zero selected suites is a failure, not a pass' + show(r)); cleanup(d); }
}

console.log(`runner self-test: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
