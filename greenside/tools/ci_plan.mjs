#!/usr/bin/env node
// CI plan for run_all_tests.sh: which registered suite runs in which shard, in what order, and the proof afterwards
// that every registered suite ran exactly once. The registry stays where it is (the `run "..."` lines between the
// RUNNER:SUITES markers of run_all_tests.sh); this file only reads it.
//
//   node tools/ci_plan.mjs list                 registered suite files, in registration order
//   node tools/ci_plan.mjs quick                the fast-fail tier (measured <= QUICK_S seconds), registration order
//   node tools/ci_plan.mjs shard <i> <n>        the files of shard i of n (1-based)
//   node tools/ci_plan.mjs plan <n>             per-shard suite count and estimated seconds (and the dry-run proof)
//   node tools/ci_plan.mjs verify <n> <manifest...>   exit 1 unless the manifests of all n shards together hold every
//                                                registered suite exactly once, all OK, with assertions > 0
//   node tools/ci_plan.mjs record <runner log...>     rewrite the suite rows of tools/ci_durations.tsv from real logs
// The running-app gates (the GATES list of ux/run_app_gates.sh) and the two browser audits use the same manifest and
// the same proof:
//   node tools/ci_plan.mjs gates                registered running-app gates, in registration order
//   node tools/ci_plan.mjs gshard <i> <n>       the gate files of shard i of n
//   node tools/ci_plan.mjs gplan <n>            per-shard gate count and estimated seconds
//   node tools/ci_plan.mjs gverify <n> <manifest...>  every registered gate exactly once, all OK, assertions > 0
//   node tools/ci_plan.mjs averify <manifest...>      both audits (AUDITS below) exactly once, all OK, assertions > 0
//   node tools/ci_plan.mjs record-gates <summary.txt...>  rewrite the gate rows of tools/ci_durations.tsv
// With EXPECT_COMMIT=<sha> in the environment, verify / gverify / averify also fail unless every manifest was written
// for exactly that commit (the "# commit" header), so the proof is about the revision being deployed and no other.
//
// Shard assignment is deterministic for a given checkout: suites sorted by measured duration (longest first, file
// name breaks ties), each given to the shard with the least time so far (lowest index breaks ties). A suite with no
// measurement counts as DEFAULT_S seconds, so a newly registered suite is always in exactly one shard.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DUR_FILE = path.join(ROOT, "tools/ci_durations.tsv");
const QUICK_S = 2, DEFAULT_S = 6, GATE_DEFAULT_S = 45;
// The browser audits of the release gate: id -> command (run from greenside/ by tools/ci_audit.sh).
export const AUDITS = { a11y: "node a2f_a11y.mjs", premium: "node ux/premium_audit.mjs --gate" };

export function registry(root = ROOT) {
  const text = fs.readFileSync(path.join(root, "run_all_tests.sh"), "utf8");
  const a = text.indexOf("# RUNNER:SUITES-BEGIN"), b = text.indexOf("# RUNNER:SUITES-END");
  if (a < 0 || b < a) throw new Error("run_all_tests.sh: RUNNER:SUITES markers not found");
  const out = [];
  for (const line of text.slice(a, b).split("\n")) {
    if (!/^run /.test(line)) continue;
    const m = line.match(/^run "([^"]+)" +"([^"]+)" +(\S+)(?: +"([^"]*)")?/);
    if (!m) throw new Error("run_all_tests.sh: unparseable registration line: " + line);
    out.push({ name: m[1], runner: m[2], file: m[3], env: m[4] || "" });
  }
  const seen = new Set();
  for (const s of out) { if (seen.has(s.file)) throw new Error("run_all_tests.sh: suite file registered twice: " + s.file); seen.add(s.file); }
  return out;
}

// The running-app gates: the ux/*.mjs lines of the GATES list in ux/run_app_gates.sh (the same lines the runner reads).
export function gateRegistry(root = ROOT) {
  const text = fs.readFileSync(path.join(root, "ux/run_app_gates.sh"), "utf8");
  const out = [...text.matchAll(/^(ux\/[A-Za-z0-9_]+\.mjs)\s*$/gm)].map((m) => ({ name: path.basename(m[1], ".mjs"), file: m[1] }));
  if (!out.length) throw new Error("ux/run_app_gates.sh: no gate registered");
  const seen = new Set();
  for (const g of out) { if (seen.has(g.file)) throw new Error("ux/run_app_gates.sh: gate registered twice: " + g.file); seen.add(g.file); }
  return out;
}

export function durations() {
  const d = { suite: new Map(), gate: new Map() };
  if (!fs.existsSync(DUR_FILE)) return d;
  for (const line of fs.readFileSync(DUR_FILE, "utf8").split("\n")) {
    if (!line || line.startsWith("#")) continue;
    const [kind, file, secs, checks] = line.split("\t");
    if (d[kind]) d[kind].set(file, { secs: Number(secs), checks: Number(checks) || 0 });
  }
  return d;
}

export function shards(n, reg = registry(), dur = durations(), kind = "suite") {
  if (!Number.isInteger(n) || n < 1 || n > 32) throw new Error("shard count must be 1..32");
  const fallback = kind === "gate" ? GATE_DEFAULT_S : DEFAULT_S;
  const secsOf = (d, file) => (d[kind].has(file) ? d[kind].get(file).secs : fallback);
  const bins = Array.from({ length: n }, () => ({ secs: 0, files: [] }));
  const order = [...reg].sort((x, y) => secsOf(dur, y.file) - secsOf(dur, x.file) || (x.file < y.file ? -1 : 1));
  for (const s of order) {
    let best = 0;
    for (let i = 1; i < n; i++) if (bins[i].secs < bins[best].secs) best = i;
    bins[best].secs += secsOf(dur, s.file); bins[best].files.push(s.file);
  }
  const pos = new Map(reg.map((s, i) => [s.file, i]));
  for (const b of bins) b.files.sort((x, y) => pos.get(x) - pos.get(y));
  return bins;
}

export const gateShards = (n, reg = gateRegistry(), dur = durations()) => shards(n, reg, dur, "gate");

export function quick(reg = registry(), dur = durations()) {
  return reg.filter((s) => dur.suite.has(s.file) && dur.suite.get(s.file).secs <= QUICK_S).map((s) => s.file);
}

// A manifest is what run_all_tests.sh writes with RUNNER_MANIFEST=<path>:
//   "# shard i/n" header lines, then one row per suite: STATUS \t file \t passed \t failed \t seconds \t name,
//   then "# exit <code>". STATUS is OK or FAIL.
export function readManifest(file) {
  const rows = []; let shard = "", exit = null, commit = "";
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    if (!line) continue;
    let m;
    if ((m = line.match(/^# shard (\S+)/))) { shard = m[1]; continue; }
    if ((m = line.match(/^# commit (\S+)/))) { commit = m[1]; continue; }
    if ((m = line.match(/^# exit (\d+)/))) { exit = Number(m[1]); continue; }
    if (line.startsWith("#")) continue;
    const [status, f, p, fl, secs, name] = line.split("\t");
    rows.push({ status, file: f, passed: Number(p), failed: Number(fl), secs: Number(secs), name });
  }
  return { file, shard, exit, commit, rows };
}

// opt.labels: the shard labels that must each appear once (default 1/n .. n/n). opt.where: the registry's file, for
// the messages. opt.commit (default EXPECT_COMMIT): when set, every manifest must carry exactly this commit.
export function verify(n, manifestFiles, reg = registry(), opt = {}) {
  const problems = [], ms = manifestFiles.map(readManifest);
  const want = new Set(opt.labels || Array.from({ length: n }, (_, i) => `${i + 1}/${n}`));
  const where = opt.where || "run_all_tests.sh", commit = opt.commit !== undefined ? opt.commit : (process.env.EXPECT_COMMIT || "");
  for (const m of ms) {
    if (commit && m.commit !== commit) problems.push(`${m.file}: written for commit "${m.commit || "none"}", not for ${commit}`);
    if (!want.has(m.shard)) problems.push(`${m.file}: unexpected or repeated shard label "${m.shard}"`);
    want.delete(m.shard);
    if (m.exit !== 0) problems.push(`shard ${m.shard}: runner exit ${m.exit === null ? "missing (the run did not finish)" : m.exit}`);
  }
  for (const s of want) problems.push(`shard ${s}: no manifest (the shard did not run or did not upload)`);
  const count = new Map(); let passed = 0;
  for (const m of ms) for (const r of m.rows) {
    count.set(r.file, (count.get(r.file) || 0) + 1); passed += r.passed || 0;
    if (r.status !== "OK") problems.push(`shard ${m.shard}: ${r.file} is ${r.status}`);
    else if (!(r.passed > 0) || r.failed !== 0) problems.push(`shard ${m.shard}: ${r.file} is OK with ${r.passed} passed, ${r.failed} failed`);
  }
  const known = new Set(reg.map((s) => s.file));
  for (const s of reg) { const c = count.get(s.file) || 0; if (c !== 1) problems.push(`${s.file}: ran ${c} times (must be exactly once)`); }
  for (const f of count.keys()) if (!known.has(f)) problems.push(`${f}: ran but is not registered in ${where}`);
  if (!(passed > 0)) problems.push("total assertions is zero");
  return { problems, suites: reg.length, ran: [...count.values()].reduce((a, b) => a + b, 0), passed };
}

export const verifyGates = (n, files, reg = gateRegistry(), opt = {}) => verify(n, files, reg, { where: "ux/run_app_gates.sh", ...opt });
export const verifyAudits = (files, opt = {}) => verify(0, files, Object.keys(AUDITS).map((id) => ({ name: id, file: "audit:" + id })), { where: "tools/ci_plan.mjs AUDITS", labels: Object.keys(AUDITS).map((id) => "audit:" + id), ...opt });

// Gate durations from the summary of a gate run ("  OK   <gate>  <summary line> (<n>s)").
function recordGates(logs) {
  const reg = gateRegistry(), got = new Map();
  for (const log of logs) for (const line of fs.readFileSync(log, "utf8").split("\n")) {
    const m = line.match(/^  OK   (\S+)  .*?(\d+) passed, 0 failed \((\d+)s\)$/); if (!m) continue;
    got.set("ux/" + m[1] + ".mjs", { secs: Number(m[3]), checks: Number(m[2]) });
  }
  const old = durations(), lines = fs.existsSync(DUR_FILE) ? fs.readFileSync(DUR_FILE, "utf8").split("\n") : [];
  const keep = lines.filter((l) => l.startsWith("#") || l.startsWith("suite\t"));
  const rows = reg.map((g) => { const v = got.get(g.file) || old.gate.get(g.file); return v ? `gate\t${g.file}\t${v.secs}\t${v.checks}` : null; }).filter(Boolean);
  fs.writeFileSync(DUR_FILE, [...keep, ...rows].join("\n") + "\n");
  console.log(`recorded ${got.size} gate durations from ${logs.length} summary file(s); ${rows.length} of ${reg.length} gates have a measurement`);
}

function record(logs) {
  const reg = registry(), byName = new Map(reg.map((s) => [s.name, s.file])), got = new Map();
  for (const log of logs) for (const raw of fs.readFileSync(log, "utf8").split("\n")) {
    const line = raw.replace(/^\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z /, "");
    const m = line.match(/^  OK   (.*) \((\d+)s\)$/); if (!m) continue;
    // the label is padded to 34 columns and followed by the suite's own summary line: match the longest registered name
    let hit = null; for (const name of byName.keys()) if (m[1].startsWith(name) && (!hit || name.length > hit.length)) hit = name;
    if (!hit) continue;
    const c = m[1].match(/(\d+) passed, \d+ failed/);
    if (!got.has(byName.get(hit))) got.set(byName.get(hit), { secs: Number(m[2]), checks: c ? Number(c[1]) : 0 });
  }
  const old = durations(), keep = fs.existsSync(DUR_FILE) ? fs.readFileSync(DUR_FILE, "utf8").split("\n").filter((l) => l.startsWith("#") || l.startsWith("gate\t")) : [];
  const head = keep.filter((l) => l.startsWith("#")), gates = keep.filter((l) => l.startsWith("gate\t"));
  const rows = reg.map((s) => { const v = got.get(s.file) || old.suite.get(s.file); return v ? `suite\t${s.file}\t${v.secs}\t${v.checks}` : null; }).filter(Boolean);
  fs.writeFileSync(DUR_FILE, [...head, ...rows, ...gates].join("\n") + "\n");
  console.log(`recorded ${got.size} suite durations from ${logs.length} log(s); ${rows.length} of ${reg.length} suites have a measurement`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, ...a] = process.argv.slice(2);
  try {
    if (cmd === "list") console.log(registry().map((s) => s.file).join("\n"));
    else if (cmd === "quick") console.log(quick().join("\n"));
    else if (cmd === "shard") {
      const i = Number(a[0]), n = Number(a[1]);
      if (!Number.isInteger(i) || i < 1 || i > n) throw new Error("usage: shard <i> <n> with 1 <= i <= n");
      console.log(shards(n)[i - 1].files.join("\n"));
    } else if (cmd === "plan") {
      const n = Number(a[0] || 4), reg = registry(), bins = shards(n, reg), all = bins.flatMap((b) => b.files);
      bins.forEach((b, i) => console.log(`shard ${i + 1}/${n}: ${String(b.files.length).padStart(3)} suites, about ${b.secs}s`));
      const uniq = new Set(all), miss = reg.filter((s) => !uniq.has(s.file));
      console.log(`registered ${reg.length}; assigned ${all.length}; distinct ${uniq.size}; missing ${miss.length}; quick tier ${quick(reg).length}`);
      if (all.length !== reg.length || uniq.size !== reg.length || miss.length) { console.log("PLAN FAIL: the shards do not cover every registered suite exactly once"); process.exit(1); }
      console.log("PLAN OK: every registered suite is in exactly one shard");
    } else if (cmd === "verify") {
      const n = Number(a[0]), r = verify(n, a.slice(1));
      console.log(`shard check: ${r.ran} suite runs for ${r.suites} registered suites across ${n} shards; ${r.passed} assertions passed`);
      if (r.problems.length) { for (const p of r.problems) console.log("  PROBLEM: " + p); console.log("SHARD CHECK FAIL"); process.exit(1); }
      console.log("SHARD CHECK OK: every registered suite ran exactly once and passed");
    } else if (cmd === "record") record(a);
    else if (cmd === "record-gates") recordGates(a);
    else if (cmd === "gates") console.log(gateRegistry().map((g) => g.file).join("\n"));
    else if (cmd === "gshard") {
      const i = Number(a[0]), n = Number(a[1]);
      if (!Number.isInteger(i) || i < 1 || i > n) throw new Error("usage: gshard <i> <n> with 1 <= i <= n");
      console.log(gateShards(n)[i - 1].files.join("\n"));
    } else if (cmd === "gplan") {
      const n = Number(a[0] || 8), reg = gateRegistry(), bins = gateShards(n, reg), all = bins.flatMap((b) => b.files);
      bins.forEach((b, i) => console.log(`gate shard ${i + 1}/${n}: ${String(b.files.length).padStart(3)} gates, about ${b.secs}s`));
      const uniq = new Set(all), miss = reg.filter((g) => !uniq.has(g.file));
      console.log(`registered ${reg.length}; assigned ${all.length}; distinct ${uniq.size}; missing ${miss.length}`);
      if (all.length !== reg.length || uniq.size !== reg.length || miss.length || bins.some((b) => !b.files.length)) { console.log("GATE PLAN FAIL: the shards do not cover every registered gate exactly once (or a shard is empty)"); process.exit(1); }
      console.log("GATE PLAN OK: every registered gate is in exactly one shard");
    } else if (cmd === "gverify") {
      const n = Number(a[0]), r = verifyGates(n, a.slice(1));
      console.log(`gate shard check: ${r.ran} gate runs for ${r.suites} registered gates across ${n} shards; ${r.passed} assertions passed`);
      if (r.problems.length) { for (const p of r.problems) console.log("  PROBLEM: " + p); console.log("GATE SHARD CHECK FAIL"); process.exit(1); }
      console.log("GATE SHARD CHECK OK: every registered gate ran exactly once and passed");
    } else if (cmd === "averify") {
      const r = verifyAudits(a);
      console.log(`audit check: ${r.ran} audit runs for ${r.suites} audits; ${r.passed} assertions passed`);
      if (r.problems.length) { for (const p of r.problems) console.log("  PROBLEM: " + p); console.log("AUDIT CHECK FAIL"); process.exit(1); }
      console.log("AUDIT CHECK OK: both audits ran exactly once and passed");
    } else { console.log("usage: node tools/ci_plan.mjs list | quick | shard <i> <n> | plan <n> | verify <n> <manifest...> | record <log...> | gates | gshard <i> <n> | gplan <n> | gverify <n> <manifest...> | averify <manifest...> | record-gates <summary...>"); process.exit(2); }
  } catch (e) { console.error("ci_plan: " + e.message); process.exit(2); }
}
