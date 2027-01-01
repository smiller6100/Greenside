// Type check (release gate): no type error beyond the committed baseline, in the browser program (src/) and in the server
// program (worker/index.ts and its imports). esbuild and vite do not type-check, so nothing else in the gate reads types.
//   node worker/typecheck_baseline_test.mjs          (from greenside/)
// The rule, the baseline and the refresh command: tools/typecheck_baseline.mjs. The remaining debt: docs/TYPESCRIPT_HEALTH.md.
import fs from "node:fs";
import path from "node:path";
import { ROOT, PROJECTS, normalize, parse, tally, compare, describe, refreshed, readBaseline, runAll, runTsc } from "../tools/typecheck_baseline.mjs";
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const throws = async (p) => { try { await p; return false; } catch { return true; } };
console.log("Type-check baseline (client + server)");

// ---- the comparison rule
const T = (f, l, c, m) => `${f}(${l},7): error ${c}: ${m}`;
const base = tally(parse([T("src/a.ts", 10, "TS18046", "'d' is of type 'unknown'."), T("src/a.ts", 20, "TS18046", "'d' is of type 'unknown'."), "  Type 'x' elaborates.", T("src/b.tsx", 3, "TS2339", "Property 'q' does not exist on type 'R'.")].join("\n")));
const same = tally(parse([T("src/a.ts", 110, "TS18046", "'d' is of type 'unknown'."), T("src/a.ts", 7, "TS18046", "'d' is of type 'unknown'."), T("src/b.tsx", 99, "TS2339", "Property 'q' does not exist on type 'R'.")].join("\n")));
ok(Object.keys(base).length === 2 && Object.values(base).reduce((a, b) => a + b) === 3, "errors are identified by file, code and message, with a count");
{ const c = compare(same, base); ok(!c.fresh.length && !c.stale.length, "moved lines are not a change"); }
{ const more = { ...base }; const k = Object.keys(base)[0]; more[k]++; ok(compare(more, base).fresh[0]?.key === k && compare(base, more).stale[0]?.key === k, "one more of a known error is new; one fewer makes the baseline stale"); }
{ const other = tally(parse(T("src/a.ts", 10, "TS2304", "Cannot find name 'zz'."))); const c = compare({ ...base, ...other }, base); ok(c.fresh.length === 1 && /TS2304/.test(c.fresh[0].key), "another error in a file that already has some is new"); }
ok(normalize(`'"b" | "a" | undefined' and ${ROOT}/src/x`) === normalize(`'"a" | undefined | "b"' and src/x`), "union order and the checkout path do not matter");
ok(parse("error TS18003: No inputs were found in config file 'x'.").length === 1, "an error about the project itself counts");
{ const add = refreshed({ client: { a: 1, b: 1 } }, { client: { a: 1 } }, false), drop = refreshed({ client: { a: 1 } }, { client: { a: 2 } }, false);
  ok(add.blocked.length === 1 && !add.next && drop.next.client.a === 1, "a refresh may lower the baseline and refuses to add an error to it"); }

// ---- this checkout
const runs = await runAll(), known = readBaseline();
for (const n of Object.keys(PROJECTS)) {
  const lines = describe(n, runs[n].errors, known[n] || {}); for (const l of lines) console.log("    " + l);
  ok(lines.length === 0, `${n} (${PROJECTS[n]}): no new type error, and the baseline is current`);
  console.log(`    ${n}: ${runs[n].errors.length} known errors, ${runs[n].files.size} files checked`);
}
const walk = (d, out = []) => { for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) { const f = `${d}/${e.name}`; if (e.isDirectory()) { if (!/fixtures|node_modules/.test(e.name)) walk(f, out); } else if (/\.tsx?$/.test(e.name)) out.push(f); } return out; };
const src = walk("src"), missing = src.filter((f) => !runs.client.files.has(f));
ok(src.length > 100 && missing.length === 0, `every file under src/ is in the client program (${missing.slice(0, 3).join(", ") || src.length})`);
{ const need = ["index", "GolfRound", "CourseCatalog", "UserProfile", "League", "CupEvent", "AccountCred", "Organization"].map((x) => `worker/${x}.ts`).filter((f) => !runs.server.files.has(f)); ok(need.length === 0, `the Worker and every Durable Object are in the server program (${need.join(", ") || "all"})`); }
{ const hits = [...src, ...walk("worker")].filter((f) => /@ts-(ignore|expect-error|nocheck)\b/.test(fs.readFileSync(path.join(ROOT, f), "utf8"))); ok(hits.length === 0, `no suppression comment hides a type error (${hits.join(", ") || "none"})`); }

// ---- an introduced error really is caught by the compiler under each project's own options
const dir = fs.mkdtempSync(path.join(ROOT, ".typecheck-probe-"));   // inside the app, so the type packages resolve
try {
  for (const [n, config] of Object.entries(PROJECTS)) {
    fs.writeFileSync(path.join(dir, "probe.ts"), `export async function f(r: Response): Promise<string> { const d: { gone: null } | null = await r.json(); return d.gone; }\n${n === "server" ? "export const w = window.innerWidth;\n" : ""}`);
    fs.writeFileSync(path.join(dir, "tsconfig.json"), JSON.stringify({ extends: `../${config}`, include: ["probe.ts"] }));
    const r = await runTsc(path.join(dir, "tsconfig.json")); const codes = r.errors.map((e) => e.code).sort().join(" "); const lines = describe(n, [...runs[n].errors, ...r.errors], known[n] || {}).filter((l) => l.startsWith("NEW") && l.includes("probe.ts"));
    ok(lines.length === r.errors.length && codes === (n === "server" ? "TS18047 TS2304 TS2322" : "TS18047 TS2322"), `${n}: an introduced null dereference${n === "server" ? ", wrong type and browser global" : " and wrong type"} fails the check (${codes})`);
  }
  ok(await throws(runTsc(path.join(dir, "absent.json"))) || (await runTsc(path.join(dir, "absent.json"))).errors.length > 0, "a project that cannot be read is a failure, not an empty result");
} finally { fs.rmSync(dir, { recursive: true, force: true }); }

console.log(`\nType-check baseline: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
