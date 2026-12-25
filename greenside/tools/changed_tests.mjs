#!/usr/bin/env node
// Which registered suites and running-app gates cover a set of changed files. Used by run_changed_tests.sh.
//
// How coverage is derived (nothing is listed by hand, so it cannot go stale):
//   * a suite covers its own file and every local helper it imports;
//   * a suite covers every source file that esbuild puts into a *_bundle.mjs it loads (the bundle lines of
//     run_all_tests.sh are rebuilt in memory with a metafile, so this is the real input list);
//   * a suite covers every file or directory under src/ worker/ public/ ux/ scripts/ tools/ docs/ that it names in a
//     string (the static suites read source files this way); a suite that walks the tree covers all of src/ and worker/;
//   * every gate runs the built SPA against the worker bundle, so any file that goes into either covers EVERY gate.
//     `--gates=related` narrows that to the gates that name a data-testid or an /api/ path found in the changed files:
//     a quick inner loop, not a substitute for the full gate run.
// Conservative fallbacks: a change to the runner, the toolchain or the build configuration, and any change covered by
// more than half of the suites, selects the FULL run. A changed test file that is not registered is reported.
//
//   node tools/changed_tests.mjs [--base <ref>] [--gates=all|related|none] [--json] [files...]
// With no files: files changed between <ref> (default HEAD~1) and the working tree, plus untracked files.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { registry } from "./ci_plan.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const rd = (f) => { try { return fs.readFileSync(path.join(ROOT, f), "utf8"); } catch { return ""; } };
const isFile = (f) => { try { return fs.statSync(path.join(ROOT, f)).isFile(); } catch { return false; } };
const isDir = (f) => { try { return fs.statSync(path.join(ROOT, f)).isDirectory(); } catch { return false; } };

const FULL_FILES = new Set(["package.json", "package-lock.json", "tsconfig.json", "run_all_tests.sh", "scripts/check_merge_markers.sh", "tools/ci_plan.mjs"]);
const BUILD_FILES = new Set(["package.json", "package-lock.json", "tsconfig.json", "vite.config.ts", "index.html", "wrangler.jsonc"]); // every gate depends on these
const IGNORED = (f) => /^docs\//.test(f) || /\.(md|png|jpe?g|webp|gif|pdf)$/i.test(f) || /^automapper\//.test(f) || /^greenside \(1\)\//.test(f) || /^tools\/ci_durations\.tsv$/.test(f) || /^tools\/ci_wait\.sh$/.test(f);

export function gateList() {
  return [...rd("ux/run_app_gates.sh").matchAll(/^(ux\/[A-Za-z0-9_]+\.mjs)\s*$/gm)].map((m) => m[1]);
}

// a file plus the local scripts it imports or spawns by relative name (transitive)
function closure(file, seen = new Set()) {
  if (seen.has(file) || !isFile(file)) return seen;
  seen.add(file);
  const dir = path.posix.dirname(file), text = rd(file);
  for (const m of text.matchAll(/["'`](\.{1,2}\/[A-Za-z0-9_\-./]+\.(?:mjs|mts|ts|js))["'`]/g)) {
    const t = path.posix.normalize(path.posix.join(dir, m[1]));
    if (!/_bundle\.mjs$/.test(t)) closure(t, seen);
  }
  return seen;
}

async function bundleInputs() {
  const esbuild = (await import("esbuild")).default ?? (await import("esbuild"));
  const text = rd("run_all_tests.sh"), a = text.indexOf("# RUNNER:BUNDLES-BEGIN"), b = text.indexOf("# RUNNER:BUNDLES-END");
  const jobs = [];
  for (const line of text.slice(a, b).split("\n")) {
    const m = line.match(/^bundle +(\S+) +(\S+)((?: +--\S+)*)/); if (!m) continue;
    const alias = {}; for (const f of m[3].trim().split(/\s+/).filter(Boolean)) { const x = f.match(/^--alias:([^=]+)=(.+)$/); if (x) alias[x[1]] = path.resolve(ROOT, x[2]); }
    jobs.push(esbuild.build({ absWorkingDir: ROOT, entryPoints: [m[1]], bundle: true, format: "esm", write: false, metafile: true, alias, logLevel: "silent" })
      .then((r) => [m[2], Object.keys(r.metafile.inputs).filter((f) => !f.startsWith("node_modules/") && !f.includes(":"))], () => [m[2], null]));
  }
  return new Map(await Promise.all(jobs));
}

function suiteRefs(file) {
  const files = new Set(), prefixes = new Set(), bundles = new Set();
  for (const f of closure(file)) {
    files.add(f);
    const text = rd(f);
    for (const m of text.matchAll(/\b([A-Za-z0-9_]+_bundle\.mjs)\b/g)) bundles.add(m[1]);
    for (const m of text.matchAll(/["'`](?:\.{0,2}\/)*((?:src|worker|public|ux|scripts|tools|docs)\/[A-Za-z0-9_\-./ ]*[A-Za-z0-9_\-.])\/?["'`]/g)) {
      if (isFile(m[1])) files.add(m[1]); else if (isDir(m[1])) prefixes.add(m[1].replace(/\/$/, "") + "/");
    }
    for (const m of text.matchAll(/["'`](?:\.{0,2}\/)*(index\.html|wrangler\.jsonc|package\.json|tsconfig\.worker\.json|vite\.config\.ts|run_all_tests\.sh)["'`]/g)) files.add(m[1]);
    if (/\bwalk\(|readdirSync\(process\.cwd\(\)/.test(text)) { prefixes.add("src/"); prefixes.add("worker/"); }
  }
  return { files, prefixes, bundles };
}

export function changedFiles(base) {
  const git = (...a) => execFileSync("git", a, { cwd: ROOT, encoding: "utf8" }).split("\n").filter(Boolean);
  const top = execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: ROOT, encoding: "utf8" }).trim();
  const rel = path.relative(top, ROOT).split(path.sep).join("/");
  const all = new Set([...git("diff", "--name-only", base, "--"), ...git("ls-files", "--others", "--exclude-standard", "--full-name")]);
  // git prints repository-relative paths: keep them, marking what lies outside this app directory
  return [...all].map((f) => (rel && f.startsWith(rel + "/") ? f.slice(rel.length + 1) : rel ? "//" + f : f));
}

export async function select(changed, { gatesMode = "all" } = {}) {
  const reg = registry(), gates = gateList(), bundles = await bundleInputs();
  const regFiles = new Set(reg.map((s) => s.file)), gateFiles = new Set(gates);
  const cover = reg.map((s) => {
    const r = suiteRefs(s.file), files = new Set(r.files); let unknownBundle = false;
    for (const b of r.bundles) { const inp = bundles.get(b); if (inp) for (const f of inp) files.add(f); else if (inp === null) unknownBundle = true; }
    return { file: s.file, files, prefixes: [...r.prefixes], unknownBundle };
  });
  const gateCover = gates.map((g) => ({ file: g, files: closure(g), text: [...closure(g)].map(rd).join("\n") }));
  const spaInputs = new Set(bundles.get("worker_bundle.mjs") || []);
  const out = { full: false, reasons: [], suites: new Set(), gates: new Set(), allGates: false, notes: [], perFile: [] };
  const appChanged = [];
  for (const f of changed) {
    if (f.startsWith("//")) {
      if (/^\/\/\.github\//.test(f)) out.notes.push(`${f.slice(2)}: workflow file; no suite covers it (validate the YAML; CI itself is the test)`);
      else out.notes.push(`${f.slice(2)}: outside the app directory; no registered test covers it`);
      continue;
    }
    if (FULL_FILES.has(f)) { out.full = true; out.reasons.push(`${f} is shared by every suite`); }
    if (BUILD_FILES.has(f)) { out.allGates = true; out.reasons.push(`${f} is part of every build`); }
    if (IGNORED(f)) { out.perFile.push([f, "not covered by tests (documentation, image or CI data)"]); continue; }
    const mine = cover.filter((c) => c.files.has(f) || c.prefixes.some((p) => f.startsWith(p))).map((c) => c.file);
    for (const s of mine) out.suites.add(s);
    const g = gateCover.filter((c) => c.files.has(f)).map((c) => c.file);
    for (const x of g) out.gates.add(x);
    const isApp = /^(src|public)\//.test(f) || spaInputs.has(f) || (/^worker\//.test(f) && /\.ts$/.test(f) && !/^worker\/(fixtures|_)/.test(f));
    if (isApp) appChanged.push(f);
    if (/^(worker|ux)\/.*_(test|bench)\.m[jt]s$/.test(f) && !regFiles.has(f) && !gateFiles.has(f) && !mine.length && !g.length) out.notes.push(`${f}: looks like a test but is not registered in run_all_tests.sh or ux/run_app_gates.sh, so nothing runs it`);
    if (mine.length > reg.length / 2) { out.full = true; out.reasons.push(`${f} is covered by ${mine.length} of ${reg.length} suites`); }
    out.perFile.push([f, `${mine.length} suite(s), ${g.length} gate(s) directly${isApp ? "; app source (running-app gates apply)" : ""}`]);
  }
  if (cover.some((c) => c.unknownBundle)) { out.full = true; out.reasons.push("a bundle failed to build, so coverage is unknown"); }
  if (appChanged.length && gatesMode === "all") out.allGates = true;
  if (appChanged.length && gatesMode === "related") {
    const tokens = new Set();
    for (const f of appChanged) {
      const text = rd(f);
      for (const m of text.matchAll(/data-testid=["'{`]+([A-Za-z0-9_-]{3,})/g)) tokens.add(m[1]);
      for (const m of text.matchAll(/["'`](\/api\/[A-Za-z0-9_\-/]{3,})/g)) tokens.add(m[1]);
    }
    if (!tokens.size) { out.allGates = true; out.reasons.push("the changed app files name no test id or API path, so no gate can be singled out"); }
    else { for (const c of gateCover) if ([...tokens].some((t) => c.text.includes(t))) out.gates.add(c.file); out.notes.push(`--gates=related: ${out.gates.size} gate(s) name a test id or API path from the changed files; this is a quick loop, not the full gate run`); }
  }
  if (gatesMode === "none") { out.allGates = false; out.gates.clear(); if (appChanged.length) out.notes.push("--gates=none: app source changed but no running-app gate was selected"); }
  const order = new Map(reg.map((s, i) => [s.file, i]));
  return { full: out.full, reasons: [...new Set(out.reasons)], suites: [...out.suites].sort((a, b) => order.get(a) - order.get(b)), gates: out.allGates ? gates : gates.filter((g) => out.gates.has(g)),
    allGates: out.allGates, notes: out.notes, perFile: out.perFile, totals: { suites: reg.length, gates: gates.length } };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2); let base = "HEAD~1", gatesMode = "all", json = false; const files = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--base") base = args[++i]; else if (a.startsWith("--base=")) base = a.slice(7);
    else if (a.startsWith("--gates=")) gatesMode = a.slice(8); else if (a === "--json") json = true;
    else if (a.startsWith("--")) { console.error("changed_tests: unknown option " + a); process.exit(2); } else files.push(a.replace(/^greenside\//, ""));
  }
  if (!["all", "related", "none"].includes(gatesMode)) { console.error("changed_tests: --gates must be all, related or none"); process.exit(2); }
  try {
    const changed = files.length ? files : changedFiles(base);
    const r = await select(changed, { gatesMode });
    if (json) console.log(JSON.stringify({ changed, ...r }));
    else {
      console.log(`changed files (${changed.length}${files.length ? ", given" : `, against ${base}`}):`);
      for (const [f, why] of r.perFile) console.log(`  ${f}: ${why}`);
      for (const n of r.notes) console.log(`  note: ${n}`);
      if (r.full) console.log(`suites: FULL run (${r.reasons.join("; ")})`); else console.log(`suites: ${r.suites.length} of ${r.totals.suites}`);
      console.log(`gates: ${r.allGates ? "ALL " : ""}${r.gates.length} of ${r.totals.gates}`);
    }
  } catch (e) { console.error("changed_tests: " + (e.stderr || e.message)); process.exit(2); }
}
