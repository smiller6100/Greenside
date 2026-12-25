#!/usr/bin/env node
// Type-check baseline: no new type error may enter the app (docs/TYPESCRIPT_HEALTH.md).
//
//   node tools/typecheck_baseline.mjs            check the client and the server against the committed baseline
//   node tools/typecheck_baseline.mjs --update   write the baseline after errors were FIXED (refuses to add errors)
//   node tools/typecheck_baseline.mjs --update --accept-new   also record new errors (needs a reviewed reason)
//   node tools/typecheck_baseline.mjs --list     every current error, with its line
//
// Two programs, because they run on different platforms: tsconfig.json (src/, browser) and tsconfig.worker.json
// (worker/index.ts and everything it imports, no DOM). esbuild and vite strip types without checking them, so this is
// the only step that reads them. An error is identified by file + code + message, with a count per identity. The line is
// not part of it, so an unrelated edit does not trip the check. It fails on an error the baseline does not hold and on
// a baseline entry that no longer exists: a fixed error may not come back unnoticed.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const BASELINE = path.join(ROOT, "tools/typecheck_baseline.json");
export const PROJECTS = { client: "tsconfig.json", server: "tsconfig.worker.json" };
const REFRESH = "node tools/typecheck_baseline.mjs --update";

// The compiler prints the members of a union in the order it first met them, which an edit in another file can change.
const UNION = /(?:"[^"]*"|[\w.$]+)(?: \| (?:"[^"]*"|[\w.$]+))+/g;
export const normalize = (msg) => msg.split(ROOT + "/").join("").replace(UNION, (u) => u.split(" | ").sort().join(" | ")).replace(/\s+/g, " ").trim();

/** The errors of one compiler run: the first line of each (the indented lines below it only elaborate). */
export function parse(out) {
  const errors = [];
  for (const line of out.split(/\r?\n/)) {
    const m = line.match(/^(\S.*?)\((\d+),(\d+)\): error (TS\d+): (.*)$/);
    if (m) { errors.push({ file: m[1].split(path.sep).join("/"), line: Number(m[2]), code: m[4], msg: normalize(m[5]) }); continue; }
    const g = line.match(/^error (TS\d+): (.*)$/);   // about the project itself (no input, bad option)
    if (g) errors.push({ file: "(project)", line: 0, code: g[1], msg: normalize(g[2]) });
  }
  return errors;
}
export const keyOf = (e) => `${e.file} ${e.code} ${e.msg}`;
export function tally(errors) {
  const t = {}; for (const e of errors) { const k = keyOf(e); t[k] = (t[k] || 0) + 1; }
  return Object.fromEntries(Object.entries(t).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}
/** fresh: more of an error than the baseline allows. stale: fewer than it still allows. */
export function compare(current, baseline) {
  const fresh = [], stale = [];
  for (const k of new Set([...Object.keys(current), ...Object.keys(baseline)])) {
    const n = (current[k] || 0) - (baseline[k] || 0);
    if (n > 0) fresh.push({ key: k, n }); else if (n < 0) stale.push({ key: k, n: -n });
  }
  return { fresh, stale };
}

/** One compiler run over a project: its errors and the files it read. Rejects when the compiler did not finish. */
export function runTsc(config) {
  const tsc = path.join(path.dirname(createRequire(path.join(ROOT, "package.json")).resolve("typescript/package.json")), "bin/tsc");
  return new Promise((res, rej) => {
    const p = spawn(process.execPath, [tsc, "--noEmit", "--pretty", "false", "--listFiles", "-p", config], { cwd: ROOT });
    let out = "", err = ""; p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (err += d));
    p.on("error", rej);
    p.on("close", (code, sig) => {
      const errors = parse(out);
      if (sig || ![0, 1, 2].includes(code) || (code !== 0) !== errors.length > 0) return rej(new Error(`tsc -p ${config} did not finish normally (exit ${code ?? sig}, ${errors.length} errors read): ${(err || out).slice(-400)}`));
      const files = out.split(/\r?\n/).filter((l) => path.isAbsolute(l) && !l.includes("/node_modules/")).map((l) => path.relative(ROOT, l).split(path.sep).join("/"));
      res({ errors, files: new Set(files) });
    });
  });
}
export async function runAll() {
  const names = Object.keys(PROJECTS), r = await Promise.all(names.map((n) => runTsc(PROJECTS[n])));
  return Object.fromEntries(names.map((n, i) => [n, r[i]]));
}
export const readBaseline = (file = BASELINE) => JSON.parse(fs.readFileSync(file, "utf8"));

/** The next baseline, or the errors that keep it from being written. */
export function refreshed(tallies, baseline, acceptNew) {
  const blocked = Object.keys(tallies).flatMap((n) => compare(tallies[n], baseline[n] || {}).fresh.map((f) => ({ project: n, ...f })));
  return blocked.length && !acceptNew ? { blocked } : { blocked: [], next: tallies };
}

export function describe(name, errors, baseline) {
  const { fresh, stale } = compare(tally(errors), baseline); const lines = [];
  for (const f of fresh) lines.push(`NEW ${name} error (${f.n} more than the baseline): ${f.key}  [now at line ${errors.filter((e) => keyOf(e) === f.key).map((e) => e.line).join(", ")}]`);
  for (const s of stale) lines.push(`STALE ${name} baseline (${s.n} fixed, still allowed): ${s.key}`);
  if (fresh.length) lines.push("Fix the new error. Do not silence it with a cast or a suppression comment.");
  if (stale.length) lines.push(`Lock the fix in: ${REFRESH}`);
  return lines;
}

async function main(args) {
  const known = ["--update", "--accept-new", "--list"]; const bad = args.find((a) => !known.includes(a));
  if (bad) { console.error("typecheck_baseline: unknown option " + bad); process.exit(2); }
  const runs = await runAll();
  if (args.includes("--list")) { for (const [n, r] of Object.entries(runs)) for (const e of r.errors) console.log(`${n}\t${e.file}:${e.line}\t${e.code}\t${e.msg}`); return; }
  const base = fs.existsSync(BASELINE) ? readBaseline() : {};
  if (args.includes("--update")) {
    const r = refreshed(Object.fromEntries(Object.entries(runs).map(([n, x]) => [n, tally(x.errors)])), base, args.includes("--accept-new"));
    if (r.blocked.length) { for (const b of r.blocked) console.log(`NEW ${b.project} error: ${b.key} (${b.n})`); console.log("Baseline not written: it may only shrink. Fix these errors first."); process.exit(1); }
    fs.writeFileSync(BASELINE, JSON.stringify(r.next, null, 1) + os.EOL);
    console.log("Baseline written: " + Object.entries(runs).map(([n, x]) => `${n} ${x.errors.length}`).join(", ")); return;
  }
  let failed = 0;
  for (const [n, r] of Object.entries(runs)) { const lines = describe(n, r.errors, base[n] || {}); if (lines.length) failed++; for (const l of lines) console.log(l); console.log(`${n}: ${r.errors.length} known errors in ${new Set(r.errors.map((e) => e.file)).size} files, ${r.files.size} files checked`); }
  if (failed) { console.log("TYPE CHECK FAILED"); process.exit(1); }
  console.log("No new type errors; the baseline is current.");
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2)).catch((e) => { console.error("typecheck_baseline: " + (e.message || e)); process.exit(2); });
