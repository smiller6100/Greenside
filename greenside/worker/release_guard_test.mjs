// Release safeguards: what stands between a commit and `wrangler deploy`, checked without GitHub.
//   1. the workflow files: deploy needs the release gate's verdict for the exact commit; the gate's verdict needs every
//      suite shard, every running-app gate shard and both audits. The needs/if rules are read from the YAML and run
//      through a model of the GitHub Actions rules (below) for: all green, one shard red, the verifier red, an audit
//      skipped, a cancelled run. The model is this file's reading of the documented rules; it is not Actions itself.
//   2. the exactly-once proof for the running-app gates and the audits (tools/ci_plan.mjs), with real manifests
//      written by the real gate runner on stand-in gates: missing, repeated, zero-check, failed, wrong-commit.
//   3. the privacy deploy guard (tools/privacy_deploy_guard.sh) on copies of this tree with the closure taken out.
//   4. the build stamp (scripts/buildStamp.ts) and the service worker rule that keeps it out of the cache.
//   5. tools/verify_live.sh against a local stand-in host whose /api is the real built Worker (miniflare): GET only,
//      never /api/courses/<id> or /api/holemap, right and wrong revision, a build with no stamp.
// Nothing here contacts the live site. Run from greenside/ after the worker bundle:  node worker/release_guard_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { spawnSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildSync } from "esbuild";
import { gateRegistry, gateShards, verifyGates, verifyAudits, AUDITS, registry } from "../tools/ci_plan.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), REPO = path.resolve(ROOT, "..");
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
console.log("Release safeguards: deploy gating, exactly-once proof, privacy guard, build stamp, live check");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "relguard-"));
const sh = (cmd, args, opt = {}) => { const r = spawnSync(cmd, args, { encoding: "utf8", ...opt }); return { code: r.status, out: (r.stdout || "") + (r.stderr || "") }; };

// ---------------------------------------------------------------- 1. workflows
// A reader for the plain block YAML these three files use: jobs, and per job its needs / if / uses / matrix and steps.
const wf = (name) => fs.readFileSync(path.join(REPO, ".github/workflows", name), "utf8");
function jobsOf(text) {
  const lines = text.split("\n"), start = lines.findIndex((l) => l === "jobs:"), jobs = {}; let cur = null;
  for (const l of lines.slice(start + 1)) {
    let m;
    if ((m = l.match(/^  ([A-Za-z0-9_-]+):\s*$/))) { cur = jobs[m[1]] = { needs: [], if: "", uses: "", body: "", steps: [] }; continue; }
    if (!cur) continue;
    cur.body += l + "\n";
    if ((m = l.match(/^    needs: \[(.*)\]\s*$/))) cur.needs = m[1].split(",").map((s) => s.trim()).filter(Boolean);
    else if ((m = l.match(/^    if: \$\{\{ (.*) \}\}\s*$/))) cur.if = m[1];
    else if ((m = l.match(/^    uses: (\S+)/))) cur.uses = m[1];
    else if ((m = l.match(/^      - name: (.*)$/)) || (m = l.match(/^      - uses: (.*)$/))) cur.steps.push({ name: m[1], text: "" });
    if (cur.steps.length) cur.steps[cur.steps.length - 1].text += l + "\n";
  }
  return jobs;
}
const GATE = jobsOf(wf("gate.yml")), DEPLOY = jobsOf(wf("deploy.yml")), REGR = jobsOf(wf("regression.yml"));
const gateText = wf("gate.yml"), deployText = wf("deploy.yml"), regrText = wf("regression.yml");

ok(Object.keys(GATE).join() === "suites,app-gates,audits,complete", `gate.yml jobs: ${Object.keys(GATE).join()}`);
ok(GATE.complete.needs.join() === "suites,app-gates,audits" && GATE.complete.if === "always()", "the verdict job needs every other gate job and always runs");
for (const j of ["suites", "app-gates", "audits"]) {
  ok(GATE[j].if === "" && GATE[j].needs.length === 0, `gate job ${j} has no condition and waits for nothing`);
  ok(!/continue-on-error/.test(GATE[j].body), `gate job ${j} never continues on error`);
  ok(GATE.complete.body.includes(`test "\${{ needs.${j}.result }}" = "success"`), `the verdict job requires ${j} == success`);
}
ok(!/continue-on-error/.test(gateText + deployText + regrText), "no workflow uses continue-on-error");
ok(!/\|\| true|set \+e/.test(gateText + deployText), "no gate or deploy step swallows a failing command");
{ // the verdict is the last step, after the checks, and is the only writer of the output
  const names = GATE.complete.steps.map((s) => s.name), iNeed = names.findIndex((n) => /ended in success/.test(n)), iProof = names.findIndex((n) => /ran exactly once and passed/.test(n)), iV = names.indexOf("Verdict");
  ok(iNeed >= 0 && iProof > iNeed && iV === names.length - 1 && iV > iProof, `verdict job order: results, proof, verdict last (${names.join(" | ")})`);
  ok(GATE.complete.steps.every((s) => !/^\s+if:/m.test(s.text)), "no step of the verdict job has a condition (a failed step stops the ones after it)");
  ok((gateText.match(/GITHUB_OUTPUT/g) || []).length === 1 && /echo "verdict=green:\$\{\{ github\.sha \}\}" >> "\$GITHUB_OUTPUT"/.test(GATE.complete.steps[iV].text), "the verdict is written once, for this commit");
  ok(/value: \$\{\{ jobs\.complete\.outputs\.verdict \}\}/.test(gateText) && /verdict: \$\{\{ steps\.verdict\.outputs\.verdict \}\}/.test(GATE.complete.body), "the workflow output is the verdict job's output");
  const proof = GATE.complete.steps[iProof].text;
  ok(/EXPECT_COMMIT: \$\{\{ github\.sha \}\}/.test(proof), "the proof is tied to this commit");
  for (const c of ['verify "$SHARDS" ../shard-logs/manifest_shard_*.tsv', 'gverify "$GATE_SHARDS" ../gate-logs/manifest_gates_*.tsv', "averify ../audit-logs/manifest_audit_*.tsv"]) ok(proof.includes("node tools/ci_plan.mjs " + c), `the proof runs: ${c}`);
  ok(/set -eu/.test(proof), "the proof stops at the first failing command");
}
{ // shard counts agree everywhere
  const mx = (j) => (GATE[j].body.match(/shard: \[([0-9, ]+)\]/) || [, ""])[1].split(",").map((s) => Number(s.trim()));
  const s = mx("suites"), g = mx("app-gates"), env = (k) => Number((gateText.match(new RegExp(`^  ${k}: "(\\d+)"`, "m")) || [])[1]);
  ok(s.join() === "1,2,3,4" && env("SHARDS") === 4 && GATE.suites.body.includes("SHARD: ${{ matrix.shard }}/4"), "suites: 4 shards in the matrix, in SHARD and in SHARDS");
  ok(g.join() === "1,2,3,4,5,6,7,8" && env("GATE_SHARDS") === 8 && GATE["app-gates"].body.includes("SHARD: ${{ matrix.shard }}/8"), "app gates: 8 shards in the matrix, in SHARD and in GATE_SHARDS");
  ok(/fail-fast: false/.test(GATE.suites.body) && /fail-fast: false/.test(GATE["app-gates"].body), "a red shard does not stop the others (one run names every failure)");
  ok(GATE["app-gates"].body.includes("run: bash ux/run_app_gates.sh") && /GATE_MANIFEST: /.test(GATE["app-gates"].body) && GATE["app-gates"].body.includes("bash tools/ci_tool_paths.sh"), "the gate job runs the registered gate runner with a manifest");
  const ids = [...GATE.audits.body.matchAll(/- \{ id: ([a-z0-9]+),/g)].map((m) => m[1]);
  ok(ids.join() === Object.keys(AUDITS).join() && GATE.audits.body.includes("run: bash tools/ci_audit.sh ${{ matrix.audit.id }}"), `the audit matrix is the AUDITS table (${ids.join()})`);
  ok(AUDITS.a11y === "node a2f_a11y.mjs" && AUDITS.premium === "node ux/premium_audit.mjs --gate", "the audits are the accessibility audit and the premium audit gate");
  for (const j of ["app-gates", "audits"]) ok(/uses: actions\/cache@v4/.test(GATE[j].body) && /hashFiles\('greenside\/package-lock\.json'\)/.test(GATE[j].body) && /cache-hit != 'true'/.test(GATE[j].body), `${j}: Chromium is cached by the lockfile`);
  ok(!/secrets\./.test(gateText) && !/wrangler/.test(gateText.replace(/^#.*$/gm, "")) && !/secrets\.|wrangler deploy/.test(regrText.replace(/^#.*$/gm, "")), "the gate and the review workflow hold no secret and no deploy step");
}
const DEPLOY_IF = "needs.gate.result == 'success' && needs.gate.outputs.verdict == format('green:{0}', github.sha)";
ok(Object.keys(DEPLOY).join() === "gate,deploy" && DEPLOY.gate.uses === "./.github/workflows/gate.yml" && DEPLOY.gate.if === "" && DEPLOY.gate.needs.length === 0, "deploy.yml: the gate job is the reusable release gate, unconditional");
ok(DEPLOY.deploy.needs.join() === "gate" && DEPLOY.deploy.if === DEPLOY_IF, `deploy job condition: ${DEPLOY.deploy.if}`);
ok(!/always\(\)|cancelled\(\)|failure\(\)/.test(deployText.replace(/^\s*#.*$/gm, "")), "deploy.yml uses no status function that could run a job after a failure or a cancel");
{ const names = DEPLOY.deploy.steps.map((s) => s.name), at = (re) => names.findIndex((n) => re.test(n)), iW = at(/^Deploy to Cloudflare/);
  ok(iW === names.length - 1, "wrangler deploy is the last step");
  for (const [re, what] of [[/^Release gate verdict/, "verdict"], [/^Privacy guard/, "privacy guard"], [/^Check for unresolved merge markers/, "merge markers"], [/^Build$/, "build"], [/^Build stamp names this commit/, "build stamp"]]) ok(at(re) >= 0 && at(re) < iW, `deploy step before wrangler: ${what}`);
  ok(DEPLOY.deploy.steps.every((s) => !/^\s+if:/m.test(s.text)), "no deploy step has a condition");
  const live = deployText.split("\n").filter((l) => !/^\s*#/.test(l));
  ok(live.filter((l) => /wrangler deploy/.test(l)).length === 1 && live.filter((l) => /secrets\./.test(l)).length === 1 && /wrangler deploy/.test(DEPLOY.deploy.steps[iW].text) && /secrets\.CLOUDFLARE_API_TOKEN/.test(DEPLOY.deploy.steps[iW].text), "one wrangler deploy, and the secret is used by that step only");
  ok(DEPLOY.deploy.steps[at(/^Privacy guard/)].text.includes("run: bash tools/privacy_deploy_guard.sh\n") , "the deploy runs the privacy guard with no option");
}
ok(/concurrency:\n  group: deploy-greenside\n  cancel-in-progress: false/.test(deployText), "deploys queue and are never cancelled by a newer push");
ok(/^  push:\n    branches: \[stage-a-live-course\]/m.test(deployText), "only the live branch deploys on push");
ok(REGR.gate.uses === "./.github/workflows/gate.yml" && REGR.regression.needs.join() === "gate" && REGR.regression.body.includes('test "${{ needs.gate.outputs.verdict }}" = "green:${{ github.sha }}"'), "review branches run the same gate and require the same verdict");

// The model. A job runs when its condition holds; with no status function in the condition, GitHub adds success():
// every needed job must have ended in success. always() runs regardless (also in a cancelled run). A matrix job is
// "success" only if every cell is. A called workflow ends in success only if none of its jobs failed or was
// cancelled, and gives its outputs only from jobs that ran.
function runGate(s) { // s: { suites, "app-gates", audits: "success"|"failure"|"cancelled"|"skipped", proof: bool, cancelled: bool }
  const res = {};
  for (const j of ["suites", "app-gates", "audits"]) res[j] = s.cancelled && s[j] === "success" && s.cancelAll ? "cancelled" : s[j];
  // complete: if always() -> runs. Its steps: every needs result must be "success", then the proof, then the verdict.
  let verdict = "", complete;
  if (GATE.complete.if !== "always()") complete = GATE.complete.needs.every((n) => res[n] === "success") ? "success" : "skipped";
  else if (s.completeCancelled) complete = "cancelled";
  else { const needsOk = GATE.complete.needs.every((n) => res[n] === "success"); complete = needsOk && s.proof ? "success" : "failure"; }
  if (complete === "success") verdict = "green:" + s.sha;
  const all = [...Object.values(res), complete];
  const result = all.includes("cancelled") ? "cancelled" : all.includes("failure") ? "failure" : all.every((r) => r === "skipped") ? "skipped" : "success";
  return { res, complete, verdict, result };
}
function deploys(s) {
  const g = runGate(s);
  // deploy: no status function in its condition -> implicit success() on needs, then the written condition.
  if (/always\(\)|cancelled\(\)|failure\(\)/.test(DEPLOY.deploy.if)) return { g, deploy: true, why: "status function" };
  const implicit = DEPLOY.deploy.needs.every((n) => (n === "gate" ? g.result : "success") === "success");
  const written = DEPLOY.deploy.if === DEPLOY_IF ? (g.result === "success" && g.verdict === "green:" + s.runSha) : true;
  return { g, deploy: implicit && written };
}
const green = { suites: "success", "app-gates": "success", audits: "success", proof: true, sha: "a".repeat(40), runSha: "a".repeat(40) };
const sim = (over) => deploys({ ...green, ...over });
ok(sim({}).deploy === true && sim({}).g.verdict === "green:" + "a".repeat(40), "model: all green -> verdict for the commit -> deploy runs");
ok(sim({ suites: "failure" }).deploy === false && sim({ suites: "failure" }).g.verdict === "", "model: one suite shard red -> no verdict, no deploy");
ok(sim({ "app-gates": "failure" }).deploy === false, "model: one running-app gate shard red -> no deploy");
ok(sim({ audits: "failure" }).deploy === false, "model: an audit red -> no deploy");
ok(sim({ proof: false }).deploy === false && sim({ proof: false }).g.complete === "failure", "model: all jobs green but the exactly-once proof red -> no deploy");
ok(sim({ audits: "skipped" }).deploy === false && sim({ audits: "skipped" }).g.complete === "failure", "model: the audits skipped -> the verdict job fails -> no deploy");
ok(sim({ "app-gates": "skipped" }).deploy === false && sim({ suites: "skipped" }).deploy === false, "model: gates or suites skipped -> no deploy");
ok(sim({ suites: "cancelled" }).deploy === false && sim({ audits: "cancelled" }).deploy === false, "model: a cancelled gate job -> no deploy");
ok(sim({ completeCancelled: true }).deploy === false, "model: the run cancelled while the verdict job runs -> no deploy");
ok(sim({ suites: "skipped", "app-gates": "skipped", audits: "skipped" }).deploy === false, "model: everything skipped -> no deploy");
ok(sim({ runSha: "b".repeat(40) }).deploy === false, "model: a verdict for another commit -> no deploy");
{ // the model must be able to say yes for a broken workflow: the old deploy.yml shape (needs the gate, gate = suites only)
  const old = { complete: { needs: ["suites"], if: "always()" } };
  const oldDeploy = (s) => { const r = { suites: s.suites }; const c = old.complete.needs.every((n) => r[n] === "success") && s.proof; return c; };
  ok(oldDeploy({ suites: "success", proof: true, audits: "failure", "app-gates": "failure" }) === true, "model check: the gate as it was at 537c86c deploys with a red audit and red running-app gates (the gap this closes)");
}

// ---------------------------------------------------------------- 2. exactly-once proof for gates and audits
const GREG = gateRegistry();
{ const N = 8, bins = gateShards(N), all = bins.flatMap((b) => b.files);
  ok(GREG.length >= 72 && all.length === GREG.length && new Set(all).size === GREG.length && bins.every((b) => b.files.length > 0), `every registered gate (${GREG.length}) is in exactly one of ${N} shards, none empty`);
  const text = fs.readFileSync(path.join(ROOT, "ux/run_app_gates.sh"), "utf8");
  ok(JSON.stringify(GREG.map((g) => g.file)) === JSON.stringify(text.split("\n").filter((l) => /^ux\//.test(l)).map((l) => l.trim())), "the plan reads the same GATES lines the runner runs");
  ok(GREG.every((g) => fs.existsSync(path.join(ROOT, g.file))), "every registered gate file exists");
  const secs = bins.map((b) => b.secs); ok(Math.max(...secs) - Math.min(...secs) <= 60, `gate shards are balanced by measured time (${secs.join(", ")} s)`);
}
// A sandbox copy of the real gate runner + plan with four stand-in gates, run for real in two shards.
const SB = path.join(TMP, "sb"); fs.mkdirSync(path.join(SB, "ux"), { recursive: true }); fs.mkdirSync(path.join(SB, "tools"));
fs.copyFileSync(path.join(ROOT, "tools/ci_plan.mjs"), path.join(SB, "tools/ci_plan.mjs"));
fs.writeFileSync(path.join(SB, "run_all_tests.sh"), "# RUNNER:SUITES-BEGIN\n# RUNNER:SUITES-END\n");
const realRunner = fs.readFileSync(path.join(ROOT, "ux/run_app_gates.sh"), "utf8");
const writeSb = (gates) => { fs.writeFileSync(path.join(SB, "ux/run_app_gates.sh"), realRunner.replace(/GATES="\n[\s\S]*?\n"\n/, `GATES="\n${Object.keys(gates).map((g) => `ux/${g}.mjs`).join("\n")}\n"\n`)); for (const [g, src] of Object.entries(gates)) fs.writeFileSync(path.join(SB, `ux/${g}.mjs`), src); };
const good = (n) => `console.log("${n} passed, 0 failed");`;
const runShard = (i, n, extra = {}) => { const man = path.join(TMP, `m_${i}_${n}_${Math.random().toString(36).slice(2)}.tsv`); const r = sh("bash", ["ux/run_app_gates.sh"], { cwd: SB, env: { ...process.env, SHARD: `${i}/${n}`, GATE_MANIFEST: man, GATE_LOG_DIR: path.join(TMP, "logs" + i), GITHUB_SHA: "c".repeat(40), GATES_ONLY: "", ...extra } }); return { ...r, man }; };
const sbVerify = (n, files, commit = "c".repeat(40)) => sh("node", ["tools/ci_plan.mjs", "gverify", String(n), ...files], { cwd: SB, env: { ...process.env, EXPECT_COMMIT: commit } });
writeSb({ g_a: good(3), g_b: good(5), g_c: good(7), g_d: good(2) });
{ const a = runShard(1, 2), b = runShard(2, 2), v = sbVerify(2, [a.man, b.man]);
  ok(a.code === 0 && b.code === 0, `two green shards exit 0 (${a.code}, ${b.code})` + a.out.slice(-300));
  ok(v.code === 0 && /4 gate runs for 4 registered gates across 2 shards; 17 assertions passed/.test(v.out) && /GATE SHARD CHECK OK/.test(v.out), "gverify: 4 gates once each, 17 assertions: OK " + v.out.slice(-200));
  const ma = fs.readFileSync(a.man, "utf8");
  ok(/^# shard 1\/2\n# commit c{40}\n/.test(ma) && /\n# exit 0\n$/.test(ma) && /^OK\tux\/g_[a-d]\.mjs\t\d+\t0\t\d+\tg_[a-d]$/m.test(ma), "a gate manifest carries its shard, its commit, a row per gate and the exit code");
  const one = sbVerify(2, [a.man]); ok(one.code === 1 && /shard 2\/2: no manifest/.test(one.out) && /ran 0 times/.test(one.out), "gverify: a missing shard is named, with each gate that did not run");
  const twice = sbVerify(2, [a.man, a.man, b.man]); ok(twice.code === 1 && /ran 2 times/.test(twice.out), "gverify: a gate that ran twice fails");
  const other = sbVerify(2, [a.man, b.man], "d".repeat(40)); ok(other.code === 1 && /written for commit "c{40}", not for d{40}/.test(other.out), "gverify: manifests of another commit fail");
  const cut = path.join(TMP, "cut.tsv"); fs.writeFileSync(cut, ma.replace(/# exit 0\n$/, "")); const unf = sbVerify(2, [cut, b.man]); ok(unf.code === 1 && /runner exit missing/.test(unf.out), "gverify: a shard that did not finish fails");
  const none = sbVerify(2, []); ok(none.code === 1 && /total assertions is zero/.test(none.out), "gverify: no manifest at all fails (zero assertions)");
  const both = sh("bash", ["ux/run_app_gates.sh"], { cwd: SB, env: { ...process.env, SHARD: "1/2", GATES_ONLY: "ux/g_a.mjs", GATE_LOG_DIR: path.join(TMP, "logsx") } }); ok(both.code === 1 && /cannot be combined/.test(both.out), "the gate runner refuses SHARD together with GATES_ONLY");
  const badShard = sh("bash", ["ux/run_app_gates.sh"], { cwd: SB, env: { ...process.env, SHARD: "3/2", GATES_ONLY: "", GATE_LOG_DIR: path.join(TMP, "logsx") } }); ok(badShard.code === 1, "the gate runner fails on a shard that does not exist (never a green empty run)");
}
writeSb({ g_a: good(3), g_b: `console.log("0 passed, 0 failed");`, g_c: `console.log("4 passed, 1 failed"); process.exit(1);`, g_d: `console.log("no summary here");` });
{ const a = runShard(1, 1), v = sbVerify(1, [a.man]);
  ok(a.code === 1 && /1 green, 3 failing/.test(a.out), "the gate runner is red for a zero-check gate, a failing gate and a gate with no summary " + a.out.slice(-200));
  ok(v.code === 1 && /g_b\.mjs is FAIL/.test(v.out) && /g_c\.mjs is FAIL/.test(v.out) && /g_d\.mjs is FAIL/.test(v.out) && /runner exit 1/.test(v.out), "gverify names each of them and the red runner");
  const forged = path.join(TMP, "forged.tsv"); fs.writeFileSync(forged, `# shard 1/1\n# commit ${"c".repeat(40)}\nOK\tux/g_a.mjs\t3\t0\t1\tg_a\nOK\tux/g_b.mjs\t0\t0\t1\tg_b\nOK\tux/g_c.mjs\t4\t0\t1\tg_c\nOK\tux/g_d.mjs\t1\t0\t1\tg_d\nOK\tux/g_x.mjs\t1\t0\t1\tg_x\n# exit 0\n`);
  const f = sbVerify(1, [forged]); ok(f.code === 1 && /g_b\.mjs is OK with 0 passed/.test(f.out) && /g_x\.mjs: ran but is not registered in ux\/run_app_gates\.sh/.test(f.out), "gverify: an OK row with zero checks, and an unregistered gate, both fail");
}
{ // audits: the real tools/ci_audit.sh rule, on stand-in commands through a sandbox AUDITS table
  const AS = path.join(TMP, "as"); fs.mkdirSync(path.join(AS, "tools"), { recursive: true });
  fs.copyFileSync(path.join(ROOT, "tools/ci_audit.sh"), path.join(AS, "tools/ci_audit.sh"));
  const plan = fs.readFileSync(path.join(ROOT, "tools/ci_plan.mjs"), "utf8");
  const setAudits = (a11y, premium) => fs.writeFileSync(path.join(AS, "tools/ci_plan.mjs"), plan.replace(/export const AUDITS = \{[^}]*\};/, `export const AUDITS = { a11y: ${JSON.stringify(a11y)}, premium: ${JSON.stringify(premium)} };`));
  fs.writeFileSync(path.join(AS, "run_all_tests.sh"), "# RUNNER:SUITES-BEGIN\n# RUNNER:SUITES-END\n");
  for (const [n, src] of Object.entries({ ok: `console.log("audit: 12 passed, 0 failed. Material violations total: 0");`, zero: `console.log("0 passed, 0 failed");`, red: `console.log("9 passed, 2 failed"); process.exit(1);`, liar: `console.log("9 passed, 0 failed"); process.exit(3);`, mute: `` })) fs.writeFileSync(path.join(AS, n + ".mjs"), src);
  const audit = (id) => sh("bash", ["tools/ci_audit.sh", id], { cwd: AS, env: { ...process.env, GITHUB_SHA: "c".repeat(40) } });
  const av = (ids, commit = "c".repeat(40)) => sh("node", ["tools/ci_plan.mjs", "averify", ...ids.map((i) => `ci-logs/manifest_audit_${i}.tsv`)], { cwd: AS, env: { ...process.env, EXPECT_COMMIT: commit } });
  setAudits("node ok.mjs", "node ok.mjs");
  ok(audit("a11y").code === 0 && audit("premium").code === 0, "ci_audit: a green audit exits 0");
  { const v = av(["a11y", "premium"]); ok(v.code === 0 && /2 audit runs for 2 audits; 24 assertions passed/.test(v.out), "averify: both audits once: OK " + v.out.slice(-160)); }
  { const v = av(["a11y"]); ok(v.code === 1 && /shard audit:premium: no manifest/.test(v.out) && /audit:premium: ran 0 times/.test(v.out), "averify: a missing audit fails (an audit that was skipped leaves no manifest)"); }
  ok(av(["a11y", "premium"], "e".repeat(40)).code === 1, "averify: audits of another commit fail");
  ok(audit("nope").code === 2, "ci_audit: an unknown audit is an error");
  for (const [cmd, what] of [["node zero.mjs", "zero assertions"], ["node red.mjs", "failures"], ["node liar.mjs", "a clean summary but a non-zero exit"], ["node mute.mjs", "no summary line"]]) {
    setAudits(cmd, "node ok.mjs"); const r = audit("a11y"), v = av(["a11y", "premium"]);
    ok(r.code === 1 && v.code === 1 && /audit:a11y is FAIL/.test(v.out), `ci_audit + averify: an audit with ${what} is red`);
  }
  const real = verifyAudits([]); ok(real.problems.length >= 3 && real.suites === 2, "averify with no manifest: fails");
  ok(verifyGates(8, []).problems.length > GREG.length && registry().some((s) => s.file === "worker/release_guard_test.mjs") && registry().some((s) => s.file === "worker/privx_matrix_test.mjs"), "this test and the privacy route matrix are registered suites, so the gate runs them before any deploy");
}

// ---------------------------------------------------------------- 3. privacy deploy guard
{ const guard = (dir, ...opt) => sh("bash", [path.join(ROOT, "tools/privacy_deploy_guard.sh"), ...opt, dir]);
  const FILES = ["run_all_tests.sh", "worker/index.ts", "worker/UserProfile.ts", "worker/friendRoutes.ts", "worker/friends.ts", "worker/privx_matrix_test.mjs", "worker/wsg_friends_test.mjs"];
  const copy = (name, edit = {}) => { const d = path.join(TMP, "tree_" + name); for (const f of FILES) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); let t = fs.readFileSync(path.join(ROOT, f), "utf8"); if (edit[f]) t = edit[f](t); if (t !== null) fs.writeFileSync(path.join(d, f), t); } return d; };
  const must = (t, from, to) => { if (!t.includes(from)) throw new Error("fixture: text to replace not found: " + from); return t.replace(from, to); };
  { const r = guard(ROOT); ok(r.code === 0 && /PRIVACY GUARD OK \(consent build\)/.test(r.out), "guard: this tree may be deployed " + r.out.slice(-200)); }
  { const r = guard(copy("same")); ok(r.code === 0, "guard: an unchanged copy passes (the fixture is sound)"); }
  const regLine = (t) => t.split("\n").find((l) => l.includes("worker/privx_matrix_test.mjs") && l.startsWith("run "));
  const cases = [
    ["the matrix test is not registered", { "run_all_tests.sh": (t) => must(t, regLine(t) + "\n", "") }, /privx_matrix_test\.mjs is not present and registered/],
    ["the matrix test is commented out", { "run_all_tests.sh": (t) => must(t, regLine(t), "# " + regLine(t)) }, /not present and registered/],
    ["the matrix test file is gone", { "worker/privx_matrix_test.mjs": () => null }, /not present and registered/],
    ["the matrix test is emptied", { "worker/privx_matrix_test.mjs": () => "" }, /not present and registered/],
    ["the matrix test no longer checks the card route", { "worker/privx_matrix_test.mjs": (t) => t.split("/api/account/card/").join("/api/account/x/") }, /no longer checks the account-card route/],
    ["the viewer-side friendship check is removed", { "worker/friendRoutes.ts": (t) => must(t, '"/fr/has?id=" + encodeURIComponent(target)));\n    if (!mine ||', '"/fr/x?id=" + encodeURIComponent(target)));\n    if (!mine ||') }, /viewer-side friendship check/],
    ["the viewer-side friendship check no longer refuses", { "worker/friendRoutes.ts": (t) => must(t, "    if (!mine || mine.friend !== true) return refuse();\n", "") }, /viewer-side friendship check/],
    ["a blocked golfer can look the account up again", { "worker/friends.ts": (t) => { const i = t.indexOf('path.endsWith("/fr-peer/findable")'); return t.slice(0, i) + must(t.slice(i), ' || (await s.get("blk:" + viewer))', ""); } }, /a golfer who was blocked can look the account up again/],
    ["the owner-side consent read is replaced", { "worker/friendRoutes.ts": (t) => must(t, "/fr-peer/view?viewer=", "/card?viewer=") }, /owner-side consent read/],
    ["the owner's object stops checking the friendship", { "worker/friends.ts": (t) => must(t, ' || !(await s.get("fr2:" + viewer))', "") }, /no longer refuses a viewer/],
    ["the shared friends list stops checking the friendship", { "worker/friends.ts": (t) => { const i = t.indexOf('path.endsWith("/fr-peer/list")'); return t.slice(0, i) + must(t.slice(i), ' || !(await s.get("fr2:" + viewer))', ""); } }, /shared friends list no longer refuses/],
    ["the 19749e4 secretless /card read is back in the account object", { "worker/UserProfile.ts": (t) => t + '\n// if (path.endsWith("/card")) { return rounds }\n' }, /answers "\/card" without the account secret/],
    ["the Worker fetches the account object's /card again", { "worker/index.ts": (t) => t + '\n// env.USER_PROFILE.get(id).fetch("https://do/card");\n' }, /fetches the account object's "\/card" read/],
  ];
  for (const [what, edit, re] of cases) { const r = guard(copy("c" + cases.findIndex((c) => c[0] === what), edit)); ok(r.code === 1 && re.test(r.out) && /PRIVACY GUARD FAIL/.test(r.out), `guard refuses when ${what} ` + (r.code === 1 && re.test(r.out) ? "" : r.out.slice(-300))); }
  // the earlier consent build (no matrix test): refused for a deploy, accepted only with the rollback option
  const earlier = copy("earlier", { "run_all_tests.sh": (t) => must(t, regLine(t) + "\n", ""), "worker/privx_matrix_test.mjs": () => null });
  ok(guard(earlier).code === 1 && guard(earlier, "--earlier-consent-build").code === 0, "guard: a consent build without the matrix test is refused, and accepted only with --earlier-consent-build");
  const bare = copy("bare", { "run_all_tests.sh": (t) => t.split("\n").filter((l) => !/privx_|wsg_friends_test/.test(l)).join("\n"), "worker/privx_matrix_test.mjs": () => null, "worker/wsg_friends_test.mjs": () => null, "worker/friendRoutes.ts": () => null, "worker/friends.ts": () => null,
    "worker/UserProfile.ts": (t) => t + '\nif (path.endsWith("/card")) {}\n', "worker/index.ts": (t) => t + '\nfetch("https://do/card");\n' });
  { const r = guard(bare), r2 = guard(bare, "--earlier-consent-build"); ok(r.code === 1 && r2.code === 1 && /unknown build/.test(r.out) && (r.out.match(/REFUSED/g) || []).length === 3, "guard: a tree shaped like bare 19749e4 is refused on all three counts, with or without the option"); }
  // the patched rollback build: its own test registered, the card route answering with no rounds
  const rb = path.join(TMP, "tree_rb"); fs.mkdirSync(path.join(rb, "worker"), { recursive: true });
  fs.writeFileSync(path.join(rb, "run_all_tests.sh"), 'run "Privacy rollback patch: card route serves no rounds" "node" worker/rollback_privacy_test.mjs\n');
  fs.writeFileSync(path.join(rb, "worker/rollback_privacy_test.mjs"), 'get("/api/account/card/" + id)\n'); fs.writeFileSync(path.join(rb, "worker/UserProfile.ts"), "// no card read\n");
  fs.writeFileSync(path.join(rb, "worker/index.ts"), 'return Response.json({ ok: true, name: "", rounds: [] }, {});\n');
  ok(guard(rb).code === 0 && /patched rollback build/.test(guard(rb).out), "guard: the shape of the patched rollback build passes");
  fs.writeFileSync(path.join(rb, "worker/index.ts"), 'const r = await stub.fetch("https://do/card"); return r;\n');
  ok(guard(rb).code === 1, "guard: a rollback tree whose card route reads the account object is refused");
  ok(guard(path.join(TMP, "nowhere")).code === 1, "guard: a directory that is not a Greenside tree is refused");
  const patch = fs.readFileSync(path.join(ROOT, "docs/review/p12/accept/rollback_privacy.patch"), "utf8");
  ok(/\+run "Privacy rollback patch: card route serves no rounds" "node" worker\/rollback_privacy_test\.mjs/.test(patch) && /rounds: \[\] \}/.test(patch) && /-    if \(path\.endsWith\("\/card"\)\)/.test(patch), "the rollback patch on file still has the three things the guard looks for");
}

// ---------------------------------------------------------------- 4. build stamp + service worker
{ const out = path.join(TMP, "stamp.mjs");
  buildSync({ entryPoints: [path.join(ROOT, "scripts/buildStamp.ts")], bundle: true, format: "esm", platform: "node", outfile: out, external: ["vite"], logLevel: "silent" });
  const { buildStamp } = await import(pathToFileURL(out).href);
  const C = "1".repeat(40), T = "2".repeat(40), at = new Date("2026-12-25T00:00:00Z");
  const git = (dirty, fail) => (cmd) => { if (fail && fail.test(cmd)) throw new Error("git"); if (cmd === "git rev-parse HEAD") return C; if (cmd === "git rev-parse HEAD^{tree}") return T; if (/^git status --porcelain/.test(cmd)) return dirty; throw new Error("unexpected " + cmd); };
  ok(JSON.stringify(buildStamp(git(""), at)) === JSON.stringify({ commit: C, tree: T, dirty: false, built: "2026-12-25T00:00:00.000Z" }), "stamp: commit, tree, clean, build time");
  ok(buildStamp(git(" M src/App.tsx"), at).dirty === true, "stamp: tracked changes make the build dirty");
  ok(buildStamp(git("", /status/), at).dirty === true, "stamp: an unknown state counts as dirty");
  { const s = buildStamp(git("", /rev-parse/), at); ok(s.commit === "unknown" && s.tree === "unknown" && s.dirty === true, "stamp: outside a git checkout it claims no revision"); }
  { const s = buildStamp(); const head = sh("git", ["rev-parse", "HEAD"], { cwd: ROOT }).out.trim(), tree = sh("git", ["rev-parse", "HEAD^{tree}"], { cwd: ROOT }).out.trim();
    ok(s.commit === head && s.tree === tree && typeof s.dirty === "boolean", "stamp: on this checkout it names HEAD and its tree"); }
  const vite = fs.readFileSync(path.join(ROOT, "vite.config.ts"), "utf8");
  ok(/import buildStamp from "\.\/scripts\/buildStamp"/.test(vite) && /plugins: \[react\(\), routePreload\(\), buildStamp\(\)\]/.test(vite), "the build writes the stamp (vite.config.ts)");
  ok(/fileName: "version\.json"/.test(fs.readFileSync(path.join(ROOT, "scripts/buildStamp.ts"), "utf8")), "the stamp is the static file /version.json");
  const srcFiles = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? srcFiles(path.join(d, e.name)) : /\.(tsx?|css|html)$/.test(e.name) ? [path.join(d, e.name)] : []));
  ok(![...srcFiles(path.join(ROOT, "src")), path.join(ROOT, "index.html")].some((f) => fs.readFileSync(f, "utf8").includes("version.json")), "nothing in the app reads or shows /version.json");
  // the service worker's own fetch rule, run on its real source
  const swSrc = fs.readFileSync(path.join(ROOT, "public/sw.js"), "utf8");
  const handlers = {}, puts = [], self = { location: { origin: "https://app.test" }, addEventListener: (t, f) => { handlers[t] = f; }, skipWaiting() {}, clients: { claim() {} } };
  const cache = { match: async () => null, put: async (k) => { puts.push(typeof k === "string" ? k : k.url); }, add: async () => {} };
  const caches = { open: async () => cache, match: async () => null, keys: async () => [], delete: async () => true };
  const fetchStub = async (r) => ({ ok: true, type: "basic", clone() { return this; }, url: typeof r === "string" ? r : r.url });
  new Function("self", "caches", "fetch", swSrc)(self, caches, fetchStub);
  const fire = async (pathname, mode = "cors", method = "GET") => { let handled = false; const waits = []; handlers.fetch({ request: { url: "https://app.test" + pathname, method, mode }, respondWith: (p) => { handled = true; waits.push(p); }, waitUntil: (p) => waits.push(p) }); await Promise.all(waits); await new Promise((r) => setTimeout(r, 5)); return handled; };
  puts.length = 0;
  ok((await fire("/version.json")) === false && (await fire("/version.json", "navigate")) === false && puts.length === 0, "sw.js: /version.json is left to the network, as a fetch and as a page, and nothing is stored");
  ok((await fire("/api/account/me")) === false, "sw.js: /api is still never handled");
  ok((await fire("/assets/app-abc.js")) === true && puts.includes("https://app.test/assets/app-abc.js"), "sw.js: a static asset is still cached (the stand-in is able to see a store)");
  puts.length = 0; ok((await fire("/", "navigate")) === true && puts.includes("/index.html"), "sw.js: a page load still refreshes the cached shell");
  puts.length = 0; const w = []; handlers.message({ data: { type: "WARM", urls: ["/version.json", "/assets/x.js"] }, waitUntil: (p) => w.push(p) }); await Promise.all(w);
  ok(puts.join() === "https://app.test/assets/x.js", `sw.js: warming never stores /version.json (${puts.join()})`);
}

// ---------------------------------------------------------------- 5. verify_live.sh against a local stand-in
{ const DO = (c) => ({ className: c, useSQLite: true });
  const mf = new Miniflare({ modules: true, scriptPath: path.join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" }, outboundService: () => new Response("no network", { status: 599 }),
    durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
  await mf.ready;
  const HEAD = sh("git", ["rev-parse", "HEAD"], { cwd: ROOT }).out.trim(), TREE = sh("git", ["rev-parse", "HEAD^{tree}"], { cwd: ROOT }).out.trim();
  const INDEX = '<!doctype html><html><head><script type="module" src="/assets/index-AbC123.js"></script></head><body><div id="root"></div></body></html>';
  let seen = [], site = {};
  const server = createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    seen.push({ method: req.method, path: req.url, body: Buffer.concat(chunks).length, auth: !!(req.headers.authorization || req.headers.cookie || req.headers["x-account-id"] || req.headers["x-account-secret"]) });
    const u = new URL(req.url, "http://x"); const send = (code, type, body) => { res.statusCode = code; res.setHeader("content-type", type); res.end(body); };
    if (u.pathname.startsWith("/api")) {
      if (site.api && site.api[u.pathname]) return send(site.api[u.pathname][0], "application/json", site.api[u.pathname][1]);
      const r = await mf.dispatchFetch("http://localhost" + req.url, { method: req.method }); return send(r.status, r.headers.get("content-type") || "text/plain", Buffer.from(await r.arrayBuffer()));
    }
    if (u.pathname === "/version.json" && site.stamp) return send(200, "application/json", site.stamp);
    if (u.pathname === "/assets/index-AbC123.js") return send(200, "text/javascript", "console.log(1)");
    if (u.pathname === "/sw.js") return send(200, "text/javascript", site.sw || fs.readFileSync(path.join(ROOT, "public/sw.js")));
    if (u.pathname === "/manifest.webmanifest") return send(200, "application/manifest+json", fs.readFileSync(path.join(ROOT, "public/manifest.webmanifest")));
    return send(200, "text/html", INDEX);   // the hosting answers any other path with the app page
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r)); const BASE = "http://127.0.0.1:" + server.address().port;
  const stamp = (o = {}) => JSON.stringify({ commit: HEAD, tree: TREE, dirty: false, built: "2026-12-25T00:00:00.000Z", ...o });
  const live = (args, s) => new Promise((resolve) => { seen = []; site = s; const p = spawn("bash", [path.join(ROOT, "tools/verify_live.sh"), ...args], { cwd: ROOT }); let out = ""; p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (out += d)); p.on("close", (code) => resolve({ code, out, seen: seen.slice() })); });
  const clean = (r) => r.seen.length > 0 && r.seen.every((q) => q.method === "GET" && q.body === 0 && !q.auth && !/^\/api\/(courses\/|holemap)/.test(q.path) && !q.path.includes("?"));
  { const r = await live([BASE, HEAD], { stamp: stamp() });
    ok(r.code === 0 && /live revision is the expected commit/.test(r.out) && /verify_live: \d+ passed, 0 failed/.test(r.out), "live check: the expected commit is confirmed " + r.out.slice(-400));
    ok(clean(r), `live check: only GET, no body, no credential, never /api/courses/<id> or /api/holemap (${r.seen.map((q) => q.method + " " + q.path).join(", ")})`);
    ok(JSON.stringify(r.seen.map((q) => q.path)) === JSON.stringify(["/version.json", "/", "/assets/index-AbC123.js", "/sw.js", "/manifest.webmanifest", "/api/version", "/api/account/me", "/api/friends", "/api/friends/view/verifylive0000", "/api/account/card/verifylive0000"]), "live check: exactly the ten fixed requests");
    ok(/\/api\/account\/card\/verifylive0000 without a sign-in: 401/.test(r.out) && /\/api\/version: \{"version":"v\d+"\}/.test(r.out), "live check: the real Worker refuses the account routes without a sign-in and names its version"); }
  { const r = await live([BASE, HEAD.slice(0, 9)], { stamp: stamp({ commit: "9".repeat(40) }) }); ok(r.code === 0 && /same tree/.test(r.out), "live check: a promotion commit with the expected commit's tree is confirmed by its tree (short id accepted)"); }
  { const r = await live([BASE, HEAD], { stamp: stamp({ commit: "9".repeat(40), tree: "8".repeat(40) }) }); ok(r.code === 1 && /live revision is NOT the expected one/.test(r.out) && clean(r), "live check: another revision fails"); }
  { const r = await live([BASE, HEAD], { stamp: stamp({ dirty: true }) }); ok(r.code === 1 && /uncommitted changes/.test(r.out), "live check: a build made with uncommitted changes fails"); }
  { const r = await live([BASE, HEAD], {}); ok(r.code === 1 && /no build stamp/.test(r.out) && /not confirmed/.test(r.out) && clean(r), "live check: a build with no stamp (the app page answers) is reported as not confirmed"); }
  { const r = await live([BASE, HEAD], { stamp: '{"commit":"main","tree":"x","dirty":false}' }); ok(r.code === 1 && /no build stamp/.test(r.out), "live check: a malformed stamp fails"); }
  { const r = await live([BASE], { stamp: stamp() }); ok(r.code === 0 && /reported, not compared/.test(r.out), "live check: with no expected commit it reports the revision"); }
  { const r = await live([BASE, HEAD], { stamp: stamp(), api: { "/api/account/card/verifylive0000": [200, '{"ok":true,"rounds":[]}'] } }); ok(r.code === 1 && /card\/verifylive0000 without a sign-in answered 200/.test(r.out), "live check: an account route that answers without a sign-in fails"); }
  { const r = await live([BASE, HEAD], { stamp: stamp(), sw: 'self.addEventListener("fetch", () => {});' }); ok(r.code === 1 && /does not exclude \/version\.json/.test(r.out), "live check: a service worker that could cache the stamp fails"); }
  { const r = await live([], {}); const r2 = await live(["greenside.example"], {}); ok(r.code === 2 && r2.code === 2 && r.seen.length === 0 && r2.seen.length === 0, "live check: no base URL, or one without a scheme, is a usage error and sends nothing"); }
  { const r = await live(["http://127.0.0.1:1", HEAD], {}); ok(r.code === 1 && /status 000/.test(r.out), "live check: a host that does not answer fails"); }
  const script = fs.readFileSync(path.join(ROOT, "tools/verify_live.sh"), "utf8"), code = script.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
  ok((code.match(/curl -/g) || []).length === 1 && /curl -sS --max-time 20 -X GET /.test(code) && !/ -d | --data|-X (POST|PUT|DELETE|PATCH)| -F | -u | -L /.test(code), "verify_live.sh has one curl call: a GET with no body, no credential and no redirect");
  ok(/\/api\/courses\/\*\|\/api\/holemap\*\) echo "verify_live: refusing/.test(code) && !/greensidestrokes|workers\.dev/i.test(script), "verify_live.sh refuses the two provider paths and names no live host");
  server.close(); await mf.dispose();
}

fs.rmSync(TMP, { recursive: true, force: true });
console.log(`Release safeguards: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
