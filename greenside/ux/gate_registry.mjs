// Which browser tests are accounted for. A browser test may not stay outside the release gates without a word: every one
// is registered in ux/run_app_gates.sh (or runs as a suite of run_all_tests.sh, or as an audit of tools/ci_plan.mjs), or
// is on the list of documented exceptions, ux/gate_exceptions.json. ux/registry_static_test.mjs applies checkRegistry()
// to this checkout and proves each rule on small made-up trees.
//
// ux/gate_exceptions.json is an array of
//   { "file": "ux/x_test.mjs", "status": "duplicate" | "obsolete" | "manual", "coveredBy": ["ux/y_test.mjs"], "reason": "..." }
//   duplicate  every check is made by the registered gates in coveredBy; the reason says which check is where
//   obsolete   the feature is gone; the reason cites the change
//   manual     a person runs it (CI cannot, or it is a tool); the reason says why it is not a gate
//
// What must be accounted for:
//   1. every file named *_test.* anywhere under ux/, whatever is in it;
//   2. by content, whatever the name: any script of the app that opens a browser (itself, or through a local script it
//      imports) and gives a verdict (prints passed / FAIL, or can exit non-zero). A script that a registered gate, suite
//      or audit itself imports or starts is part of that gate, so it is not asked for again.
import fs from "node:fs";
import path from "node:path";
import { registry, AUDITS } from "../tools/ci_plan.mjs";

export const EXCEPTIONS = "ux/gate_exceptions.json";
const STATUS = ["duplicate", "obsolete", "manual"];
const DIRS = ["ux", "worker", "scripts", "tools"]; // searched to any depth, and the files directly in the app root
const SCRIPT = /\.(m|c)?[jt]s$/, SKIP = /^(node_modules|dist|\..*)$/;
const TEST_NAME = /_test\.(m|c)?[jt]s$/;
const BROWSER = /\bfrom\s*["'][^"']*(playwright|puppeteer)|\b(import|require\([^()]*\)|require)\s*\(\s*["'][^"']*(playwright|puppeteer)|\.(launch|launchPersistentContext|connectOverCDP)\s*\(|WebDriver|selenium/;
const VERDICT = /\bpassed\b|\bFAIL(ED|URE)?\b|\bfailures?\b|\bassert\b|process\.exitCode\s*=|process\.exit\(\s*(?!0?\s*\))/;

// code only: what a comment says about a test, or about another file, decides nothing here
const code = (s) => s.replace(/^\s*\/\*[\s\S]*?\*\//gm, "").split("\n").map((l) => (/^\s*(\/\/|\*)/.test(l) ? "" : l.replace(/(^|\s)\/\/ .*$/, ""))).join("\n");

export function checkRegistry(root) {
  const problems = [], at = (f) => path.join(root, f), isFile = (f) => { try { return fs.statSync(at(f)).isFile(); } catch { return false; } };
  const memo = new Map(), src = (f) => { if (!memo.has(f)) memo.set(f, code(fs.readFileSync(at(f), "utf8"))); return memo.get(f); };

  // ---- the registered gates: exactly the lines the runner reads
  const block = fs.readFileSync(at("ux/run_app_gates.sh"), "utf8").match(/^GATES="\n([\s\S]*?)\n?"$/m), gates = [];
  if (!block) problems.push("ux/run_app_gates.sh: the GATES list was not found");
  for (const l of (block ? block[1] : "").split("\n").map((x) => x.trim()).filter(Boolean)) {
    if (!/^ux\/[A-Za-z0-9_]+\.mjs$/.test(l)) problems.push(`ux/run_app_gates.sh: "${l}" is not a line the CI plan can read (ux/<letters, digits, _>.mjs)`);
    else if (!isFile(l)) problems.push(`ux/run_app_gates.sh names ${l}, which does not exist`);
    if (gates.includes(l)) problems.push(`ux/run_app_gates.sh names ${l} twice`); else gates.push(l);
  }
  const run = new Set([...gates, ...registry(root).map((s) => s.file), ...Object.values(AUDITS).flatMap((c) => c.split(/\s+/).filter((w) => SCRIPT.test(w)))]);

  // ---- the documented exceptions
  let list = [];
  try { list = JSON.parse(fs.readFileSync(at(EXCEPTIONS), "utf8")); if (!Array.isArray(list)) throw new Error("not a list"); }
  catch (e) { list = []; problems.push(`${EXCEPTIONS}: cannot be read (${String(e.message || e).slice(0, 80)})`); }
  const listed = new Set();
  for (const x of list) {
    const f = String(x?.file || ""), by = Array.isArray(x?.coveredBy) ? x.coveredBy : [];
    if (listed.has(f)) problems.push(`${EXCEPTIONS}: ${f} is listed twice`); listed.add(f);
    if (!f || !isFile(f)) problems.push(`${EXCEPTIONS}: ${f || "(no file)"} does not exist`);
    if (run.has(f)) problems.push(`${EXCEPTIONS}: ${f} is also registered; it is one or the other`);
    if (!STATUS.includes(x?.status)) problems.push(`${EXCEPTIONS}: ${f} has the status "${x?.status}" (${STATUS.join(", ")})`);
    if (typeof x?.reason !== "string" || x.reason.trim().length < 20) problems.push(`${EXCEPTIONS}: ${f} gives no reason`);
    if (x?.status === "duplicate" && !by.length) problems.push(`${EXCEPTIONS}: ${f} is a duplicate of nothing (coveredBy is empty)`);
    for (const g of by) if (!run.has(g)) problems.push(`${EXCEPTIONS}: ${f} is said to be covered by ${g}, which is not registered`);
  }

  // ---- every script of the app, and what each one reaches
  const files = [], walk = (d) => { for (const e of fs.readdirSync(at(d || "."), { withFileTypes: true })) { const f = d ? `${d}/${e.name}` : e.name; if (e.isDirectory()) { if (d && !SKIP.test(e.name)) walk(f); } else if (e.isFile() && SCRIPT.test(e.name) && !/_bundle\.m?js$/.test(e.name)) files.push(f); } };
  walk(""); for (const d of DIRS) if (fs.existsSync(at(d))) walk(d);
  const known = new Set(files);
  const links = (f, re) => [...src(f).matchAll(re)].map((m) => path.posix.normalize(path.posix.join(m[1].startsWith(".") ? path.posix.dirname(f) : "", m[1]))).flatMap((n) => (known.has(n) ? [n] : known.has(path.posix.join(path.posix.dirname(f), n)) ? [path.posix.join(path.posix.dirname(f), n)] : [])).filter((n) => n !== f);
  const imports = (f) => links(f, /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["'](\.{1,2}\/[^"']+)["']/g);
  const names = (f) => links(f, /["'`]([\w./-]+\.(?:m|c)?[jt]s)["'`]/g); // imports, and scripts it starts by name
  const reach = (from, next) => { const seen = new Set(), go = (f) => { for (const n of next(f)) if (!seen.has(n)) { seen.add(n); go(n); } }; from.forEach(go); return seen; };
  // A test named by another test is still a test of its own, so it is never excused this way.
  const partOfGate = reach([...run].filter((f) => known.has(f)), (f) => names(f).filter((n) => !TEST_NAME.test(n)));
  const opens = (f) => BROWSER.test(src(f)) || [...reach([f], imports)].some((n) => BROWSER.test(src(n)));

  const tests = [];
  for (const f of files) {
    const byName = f.startsWith("ux/") && TEST_NAME.test(f);
    if (!byName && !(opens(f) && VERDICT.test(src(f)) && !partOfGate.has(f))) continue;
    tests.push(f);
    if (!run.has(f) && !listed.has(f)) problems.push(`${f}: a browser test that no release gate runs. Register it in ux/run_app_gates.sh, or give it an entry in ${EXCEPTIONS}`);
  }
  return { problems, gates, tests, list };
}
