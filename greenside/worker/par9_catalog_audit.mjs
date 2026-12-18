// PAR9 — run the scorecard trust validator (src/lib/scorecardTrust.ts) over a set of catalog records and print a
// Markdown report. Input: a directory of course JSON files in the /api/courses/:id shape (holes, tees, defaultTee,
// provenance, verified) — e.g. worker/fixtures/par9/catalog (the production records read on 2026-12-18) — plus
// optional saved hole maps (map_<id>.json, OSM par tags used as EVIDENCE only).
// On the deployed worker the same validator runs over the WHOLE stored catalog: GET /api/admin/courses/audit.
// Run: node worker/par9_catalog_audit.mjs [dir] > report.md
import { build } from "esbuild";
import { readdirSync, readFileSync, existsSync, unlinkSync } from "node:fs";
import { join } from "node:path";
const cwd = process.cwd();
const dir = process.argv[2] || join(cwd, "worker/fixtures/par9/catalog");
const out = join(cwd, "_par9_audit_bundle.mjs");
await build({ stdin: { contents: `export * from "${cwd}/src/lib/scorecardTrust.ts";`, resolveDir: cwd, loader: "ts" }, bundle: true, format: "esm", outfile: out, logLevel: "silent" });
const M = await import(out + "?t=" + Date.now());
try { unlinkSync(out); } catch { /* */ }
const maps = { c_d33c5b93: "map_merrill_hills.json", c_2c27eec4: "map_wanaki.json" };
const rows = [];
for (const f of readdirSync(dir).filter((x) => x.endsWith(".json")).sort()) {
  const d = JSON.parse(readFileSync(join(dir, f), "utf8"));
  const mp = maps[d.id] && existsSync(join(dir, "..", maps[d.id])) ? JSON.parse(readFileSync(join(dir, "..", maps[d.id]), "utf8")) : null;
  const t = M.assessCard(d, { provenance: d.provenance, verified: d.verified, candidates: d.candidates || null, mapHoles: mp ? mp.holes : null });
  rows.push({ d, t, mp });
}
const esc = (s) => String(s).replace(/\|/g, "\\|");
const lines = [];
lines.push(`| Course | Id | Holes | Tees | Par | Status | Confidence | Holes in doubt | Errors | Warnings |`, `|---|---|---|---|---|---|---|---|---|---|`);
for (const { d, t } of rows) lines.push(`| ${esc(d.name)} | ${d.id} | ${t.holes.length} | ${(d.tees || []).length} | ${t.parTotal ?? "—"} | ${t.status} | ${t.confidence} | ${t.parErrors} | ${t.issues.filter((i) => i.severity === "error").length} | ${t.issues.filter((i) => i.severity === "warn").length} |`);
lines.push("");
for (const { d, t, mp } of rows) {
  const notable = t.issues.filter((i) => i.severity !== "info");
  lines.push(`### ${d.name} (${d.id}) — ${t.status}`);
  lines.push(`${t.summary}${mp ? " Map par tags compared (evidence only)." : ""}`);
  if (!notable.length) { lines.push("", "No errors or warnings.", ""); continue; }
  lines.push("");
  for (const i of notable) lines.push(`- **${i.severity}** \`${i.code}\` ${esc(i.msg)}${i.suggestion ? ` _(${i.suggestion})_` : ""}`);
  const sus = t.holes.filter((h) => h.status === "suspect");
  if (sus.length) lines.push(`- Holes in doubt: ${sus.map((h) => `${h.nine ? h.nine + " " : ""}${h.num} (par ${h.par}, ${h.refYards ?? "?"} yds ${h.refTee || ""})`).join("; ")}`);
  lines.push("");
}
console.log(lines.join("\n"));
const tot = { courses: rows.length, review: rows.filter((r) => r.t.status === "review").length, invalid: rows.filter((r) => r.t.status === "invalid").length, consistent: rows.filter((r) => r.t.status === "consistent").length };
console.error(`audited ${tot.courses}: consistent ${tot.consistent}, review ${tot.review}, invalid ${tot.invalid}`);
