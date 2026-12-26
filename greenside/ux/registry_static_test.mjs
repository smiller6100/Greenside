// No browser test may stay outside the release gates without a word. The rules are in ux/gate_registry.mjs, the
// documented exceptions in ux/gate_exceptions.json. This suite applies them to this checkout, and first proves on small
// made-up trees that each rule really refuses what it is there to refuse. It opens no browser.
//   node ux/registry_static_test.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkRegistry, EXCEPTIONS } from "./gate_registry.mjs";
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
let pass = 0, fail = 0; const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  FAIL " + n + (d ? "  " + d : "")); } };

// ---- the rules themselves, on made-up trees
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "registry-"));
const PW = 'import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const b = await pw.chromium.launch();\n';
const T = PW + 'console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);\n';
const WHY = "a reason long enough to be read by the next person";
const base = () => ({ "ux/a_test.mjs": T, "ux/b_test.mjs": T, "worker/s_test.mjs": 'console.log("1 passed, 0 failed");\n' });
let n = 0;
// gates: lines of the GATES list; list: the exceptions (or a raw string); files: added to, or with null removed from, the base tree
function tree({ files = {}, gates = ["ux/a_test.mjs", "ux/b_test.mjs"], suites = ["worker/s_test.mjs"], list = [] } = {}) {
  const root = path.join(TMP, "t" + (++n)), all = { ...base(), ...files };
  all["ux/run_app_gates.sh"] ??= `#!/bin/bash\nGATES="\n${gates.join("\n")}\n"\n`;
  all["run_all_tests.sh"] = `# RUNNER:SUITES-BEGIN\n${suites.map((s, i) => `run "suite ${i}" "node" ${s}`).join("\n")}\n# RUNNER:SUITES-END\n`;
  if (list !== null) all[EXCEPTIONS] = typeof list === "string" ? list : JSON.stringify(list);
  for (const [f, s] of Object.entries(all)) { if (s === null) continue; fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), s); }
  return checkRegistry(root).problems;
}
const clean = (name, t) => { const p = tree(t); ok("accepted: " + name, p.length === 0, p.join(" | ")); };
const refused = (name, t, re) => { const p = tree(t); ok("refused: " + name, p.length === 1 && re.test(p[0]), p.length ? p.join(" | ") : "no problem reported"); };
const C = { "ux/c_test.mjs": T }, ex = (o) => [{ file: "ux/c_test.mjs", status: "duplicate", coveredBy: ["ux/a_test.mjs"], reason: WHY, ...o }];
const NOT_RUN = (f) => new RegExp(`^${f.replace(/[.]/g, "\\.")}: a browser test that no release gate runs`);

clean("every test is registered", {});
clean("a duplicate, listed with what covers it", { files: C, list: ex() });
clean("an obsolete test, listed", { files: C, list: ex({ status: "obsolete", coveredBy: [] }) });
clean("a tool a person runs, listed", { files: { "ux/smoke.mjs": T }, list: ex({ file: "ux/smoke.mjs", status: "manual", coveredBy: undefined }) });
clean("a static test that runs as a regression suite", { files: { "ux/s_static_test.mjs": 'console.log("1 passed")' }, suites: ["worker/s_test.mjs", "ux/s_static_test.mjs"] });

refused("a *_test.mjs nobody registered", { files: C }, NOT_RUN("ux/c_test.mjs"));
refused("one with no browser in it (the name is enough)", { files: { "ux/c_test.mjs": "// empty\n" } }, NOT_RUN("ux/c_test.mjs"));
refused("one in a folder under ux/", { files: { "ux/deep/er/c_test.mjs": T } }, NOT_RUN("ux/deep/er/c_test.mjs"));
refused("a browser test with another name", { files: { "ux/walk_the_app.mjs": T } }, NOT_RUN("ux/walk_the_app.mjs"));
refused("a browser test outside ux/", { files: { "old_browser_check.mjs": T } }, NOT_RUN("old_browser_check.mjs"));
refused("a browser test among the server tests", { files: { "worker/x.mjs": T } }, NOT_RUN("worker/x.mjs"));
refused("a browser opened through a local script", { files: { "ux/kit.mjs": PW + "export const page = 1;\n", "ux/uses_kit.mjs": 'import { page } from "./kit.mjs";\nif (!page) process.exit(1);\n' } }, NOT_RUN("ux/uses_kit.mjs"));
refused("a browser driven over WebDriver", { files: { "ux/w.mjs": 'spawn("WebKitWebDriver"); console.log("1 passed, 0 failed");\n' } }, NOT_RUN("ux/w.mjs"));
refused("a test only another test mentions", { files: { ...C, "ux/a_test.mjs": T + 'const seeAlso = "c_test.mjs";\n' } }, NOT_RUN("ux/c_test.mjs"));
refused("a test only a comment in the gate list names", { files: { ...C, "ux/run_app_gates.sh": '# ux/c_test.mjs\nGATES="\nux/a_test.mjs\nux/b_test.mjs\n"\n' } }, NOT_RUN("ux/c_test.mjs"));
clean("a script that only takes pictures", { files: { "ux/pics.mjs": PW + "await b.close(); process.exit(0);\n" } });
clean("a script whose comment mentions a browser test", { files: { "ux/note.mjs": "// playwright.launch( and 3 passed, 0 failed\nexport const x = 1;\n" } });
clean("the part of a gate that the gate starts by name", { files: { "ux/a_test.mjs": 'spawn("node", ["ux/part.mjs"]); process.exit(1);\n', "ux/part.mjs": T } });

refused("a listed file that does not exist", { list: ex() }, /ux\/c_test\.mjs does not exist/);
refused("a listed file that is also registered", { list: ex({ file: "ux/b_test.mjs" }) }, /ux\/b_test\.mjs is also registered/);
refused("covered by a gate that is not registered", { files: C, list: ex({ coveredBy: ["ux/zz_test.mjs"] }) }, /covered by ux\/zz_test\.mjs, which is not registered/);
refused("a duplicate of nothing", { files: C, list: ex({ coveredBy: [] }) }, /duplicate of nothing/);
refused("an empty reason", { files: C, list: ex({ reason: "  " }) }, /gives no reason/);
refused("no reason at all", { files: C, list: ex({ reason: undefined }) }, /gives no reason/);
refused("a status nobody defined", { files: C, list: ex({ status: "later" }) }, /has the status "later"/);
refused("a file listed twice", { files: C, list: [...ex(), ...ex()] }, /listed twice/);
refused("a list that cannot be read", { list: "[{" }, /cannot be read/);
refused("no list at all", { list: null }, /cannot be read/);

refused("a gate line naming no file", { gates: ["ux/a_test.mjs", "ux/b_test.mjs", "ux/gone_test.mjs"] }, /names ux\/gone_test\.mjs, which does not exist/);
refused("a gate named twice", { gates: ["ux/a_test.mjs", "ux/b_test.mjs", "ux/a_test.mjs"] }, /names ux\/a_test\.mjs twice/);
refused("a gate line the CI plan would skip", { files: { "ux/c-d.mjs": "export {};\n" }, gates: ["ux/a_test.mjs", "ux/b_test.mjs", "ux/c-d.mjs"] }, /"ux\/c-d\.mjs" is not a line the CI plan can read/);
fs.rmSync(TMP, { recursive: true, force: true });

// ---- this checkout
const r = checkRegistry(ROOT);
for (const p of r.problems) ok(p, false);
ok("every browser test here is registered or a documented exception", r.problems.length === 0, `${r.problems.length} problem(s) above`);
ok("the gate list and the browser tests were really read", r.gates.length >= 90 && r.tests.length >= 100, `${r.gates.length} gates, ${r.tests.length} browser tests`);
const by = (s) => r.list.filter((x) => x.status === s).length;
console.log(`${r.gates.length} gates registered; exceptions: ${by("duplicate")} duplicate, ${by("obsolete")} obsolete, ${by("manual")} manual`);
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
