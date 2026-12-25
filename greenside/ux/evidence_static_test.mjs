// Running the gates leaves the checkout clean. ux/run_app_gates.sh runs every gate with SHOTS=0; a gate that names its
// screenshot folder itself can ignore that and write into docs/review/* (that is how 66 images reached a commit).
// So: every registered gate, and every local script it runs through, names docs/review only through
// evidenceDir() (ux/evidence_dir.mjs); and evidenceDir() itself is exercised: with SHOTS=0 it hands back a folder
// outside the checkout, otherwise docs/review/<parts> under the app root.
//   node ux/evidence_static_test.mjs
import { readFileSync, existsSync, statSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
const here = dirname(fileURLToPath(import.meta.url)), ROOT = resolve(here, "..");
let pass = 0, fail = 0; const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  FAIL " + n + (d ? "  " + d : "")); } };

const gates = [...readFileSync(join(here, "run_app_gates.sh"), "utf8").matchAll(/^ux\/([A-Za-z0-9_]+\.mjs)\s*$/gm)].map((m) => m[1]);
ok("the gate list was read", gates.length >= 60, String(gates.length));
ok("the runner still runs every gate with SHOTS=0", /SHOTS=0 timeout \d+ node "?\$f"?/.test(readFileSync(join(here, "run_app_gates.sh"), "utf8")));
const src = (f) => readFileSync(join(here, f), "utf8");
const reaches = (f) => [...src(f).matchAll(/["'`]\.?\/?([A-Za-z0-9_]+\.mjs)["'`]/g)].map((m) => m[1]).filter((n) => n !== f && existsSync(join(here, n)));
const all = new Set(); const walk = (f) => { if (all.has(f)) return; all.add(f); reaches(f).forEach(walk); }; gates.forEach(walk);
// The premium audit runner keeps its tracked results file (docs/review/premium/audit_results.json) and its contact
// sheets there in its full, non-gate mode only; its gates pass PA_OUT / --gate and write neither.
const EXEMPT = new Set(["premium_audit.mjs", "evidence_static_test.mjs", "evidence_dir.mjs"]);
// code only: a line's trailing or whole-line comment may still say where the evidence lives
const code = (f) => src(f).split("\n").map((l) => l.replace(/^\s*\/\/.*$/, "").replace(/\s\/\/ .*$/, "").replace(/^\s*\*.*$/, "").replace(/\/\*\*.*\*\/\s*$/, ""));
const DIRECT = /["'`]docs["'`]\s*,\s*["'`]review["'`]|docs\/review/;
const open = []; for (const f of all) { if (EXEMPT.has(f)) continue; code(f).forEach((l, i) => { if (DIRECT.test(l)) open.push(`${f}:${i + 1}`); }); }
ok("every gate names its screenshot folder through evidenceDir()", open.length === 0, open.slice(0, 12).join(" "));
// ...and none takes the value of SHOTS itself as a folder without first ruling out "0" (one gate did: every gate run
// wrote its screenshots into a folder named 0 at the app root).
const asPath = []; for (const f of all) { if (EXEMPT.has(f)) continue; code(f).forEach((l, i) => { if (/[:(=,|]\s*process\.env\.SHOTS\s*(\)|;|,|:|\|\||$)/.test(l) && !/process\.env\.SHOTS\s*!==\s*"0"/.test(l)) asPath.push(`${f}:${i + 1}`); }); }
ok("no gate uses SHOTS=0 as the name of a folder", asPath.length === 0, asPath.slice(0, 12).join(" "));
const writers = [...all].filter((f) => !EXEMPT.has(f) && /evidenceDir\(/.test(src(f)));
ok("the gates that keep evidence were found", writers.length >= 40, String(writers.length));

const run = (shots) => spawnSync(process.execPath, ["--input-type=module", "-e", `import { evidenceDir } from ${JSON.stringify(join(here, "evidence_dir.mjs"))}; console.log(evidenceDir(${JSON.stringify(ROOT)}, "p12", "final"));`], { env: { ...process.env, SHOTS: shots }, encoding: "utf8" }).stdout.trim();
const off = run("0"), on = run("1");
ok("with SHOTS=0 the folder is outside the checkout", off !== "" && !resolve(off).startsWith(resolve(ROOT, "..") + sep), off);
ok("with SHOTS=0 the folder exists, so a screenshot taken anyway does not fail the gate", off !== "" && existsSync(off) && statSync(off).isDirectory(), off);
ok("without SHOTS=0 it is docs/review/p12/final under the app", resolve(on) === join(ROOT, "docs", "review", "p12", "final"), on);
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
