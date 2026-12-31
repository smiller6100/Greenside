#!/usr/bin/env node
// What GS2 can make of every course osm_extract.py took out of an OpenStreetMap file. Offline; the rules are the Worker's own, not a copy of them:
// this builds worker/index.ts and calls its map builder (parseHoleMap) and its survey (worker/stateSurvey.ts), exactly what a golfer's request goes through.
//
//   node tools/courses/osm_read.mjs <work folder>/<area> [--jobs 3] [--maps]
//
//   <area>/read.ndjson    one line per course, written as it is read: stop it and start it again, and it goes on where it was. A course whose ground did
//                         not change, read by the same rules, is not read again.
//   <area>/survey.json    the list in the form Course Data Admin shows, with its counts; every course that could not be read is named with its reason.
//   <area>/maps.ndjson.gz (--maps) the hole maps it built, for checking. Nothing here writes to GS2.
import { build } from "esbuild"; import { createHash } from "node:crypto"; import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"; import { gunzipSync, gzipSync } from "node:zlib";
import { dirname, join, resolve } from "node:path"; import { fileURLToPath, pathToFileURL } from "node:url"; import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../.."), lines = (f) => gunzipSync(readFileSync(f)).toString("utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));

/** One course: the row and its map. `shapes`: every shape of the area by its id. */
function readOne(E, c, row, shapes) {
  if (row.st === "failed") return { row };
  const els = c.shapes.map((k) => { const e = shapes.get(k); return e.type !== "relation" || !c.covered ? e : { ...e, members: e.members.map((m) => (m.type === "way" && !m.geometry ? { ...m, away: true } : m)) }; });
  const build = (list, lat, lng, id) => E.parseHoleMap({ elements: list }, lat, lng, 0, id ? null : row.name || null, null, id ? { pickOsm: id } : undefined);
  const got = E.readCourse(row, els, build), out = got ? { ...row, ...got, st: "done", tries: 1 } : { ...row, st: "failed", tries: E.TRIES, why: "A piece of this course's ground is not in the file." };
  let map = null; if (got && out.holes) try { map = build(els, row.lat, row.lng, row.id.slice(4)); if (!map?.available) map = build(els, row.lat, row.lng, null); } catch { map = null; }
  return { row: out, map: map?.available ? map : null, declared: E.osmDeclared(c.tags) };
}

if (!isMainThread) {
  const { engine, home, ids, maps } = workerData, E = await import(pathToFileURL(engine)), shapes = new Map(lines(join(home, "shapes.ndjson.gz")).map((x) => [x.k, x.e]));
  const all = lines(join(home, "ground.ndjson.gz")), rows = new Map(E.surveyRows(all.map((c) => ({ type: c.type, id: c.ref, tags: c.tags, bounds: c.bounds }))).map((r) => [r.id, r])), want = new Set(ids);
  for (const c of all) { if (!want.has(c.id)) continue; const t = performance.now(); let r; try { r = readOne(E, c, rows.get(c.id), shapes); } catch (e) { r = { row: { ...rows.get(c.id), st: "failed", tries: E.TRIES, why: `It could not be read: ${String(e?.message || e).slice(0, 120)}` } }; }
    parentPort.postMessage({ id: c.id, mark: c.mark, row: r.row, declared: r.declared, ms: Math.round(performance.now() - t), ...(maps && r.map ? { map: r.map } : {}) }); }
  parentPort.close();
} else {
  const args = process.argv.slice(2), home = resolve(args.find((a) => !a.startsWith("--")) || "."), jobs = Number(args[args.indexOf("--jobs") + 1]) || 3, maps = args.includes("--maps"), t0 = Date.now();
  if (!existsSync(join(home, "ground.ndjson.gz"))) { console.error("No ground.ndjson.gz here. Run osm_extract.py first."); process.exit(2); }
  const engine = join(home, ".engine.mjs"); mkdirSync(home, { recursive: true });
  await build({ stdin: { contents: `export * from ${JSON.stringify(join(ROOT, "worker/index.ts"))}; export { readCourse, surveyRows, surveyCounts, TRIES } from ${JSON.stringify(join(ROOT, "worker/stateSurvey.ts"))}; export { osmDeclared } from ${JSON.stringify(join(ROOT, "worker/osmCourse.ts"))};`, resolveDir: ROOT }, bundle: true, format: "esm", platform: "neutral", mainFields: ["module", "main"], outfile: engine, logLevel: "error",
    // the builder is not something the Worker offers to anybody; only this offline build can call it
    plugins: [{ name: "builder", setup: (b) => b.onLoad({ filter: /worker\/index\.ts$/ }, () => ({ contents: readFileSync(join(ROOT, "worker/index.ts"), "utf8") + "\nexport { parseHoleMap };\n", loader: "ts" })) }] });
  const rules = createHash("sha1").update(readFileSync(engine)).digest("hex").slice(0, 12), man = JSON.parse(readFileSync(join(home, "manifest.json"), "utf8")), log = join(home, "read.ndjson");
  const had = new Map(); if (existsSync(log)) for (const l of readFileSync(log, "utf8").split("\n")) { if (!l) continue; try { const x = JSON.parse(l); had.set(x.id, x); } catch { /* the line an interrupted run was writing */ } }
  const ids = Object.keys(man.courses), todo = ids.filter((i) => { const x = had.get(i); return !x || x.mark !== man.courses[i].mark || x.rules !== rules || (maps && x.row.holes); }), done = new Map(ids.filter((i) => !todo.includes(i)).map((i) => [i, had.get(i)])), drawn = [];
  writeFileSync(log + ".part", [...done.values()].map((x) => JSON.stringify(x) + "\n").join("")); renameSync(log + ".part", log);
  const E = await import(pathToFileURL(engine)), n = Math.max(1, Math.min(jobs, todo.length));
  if (todo.length) await Promise.all(Array.from({ length: n }, (_, k) => new Promise((ok, no) => { const w = new Worker(fileURLToPath(import.meta.url), { workerData: { engine, home, maps, ids: todo.filter((_, i) => i % n === k) } });
    w.on("message", ({ map, ...m }) => { const x = { ...m, rules }; done.set(m.id, x); appendFileSync(log, JSON.stringify(x) + "\n"); if (map) drawn.push(JSON.stringify({ id: m.id, map })); }); w.on("error", no); w.on("exit", ok); })));
  const rows = ids.map((i) => done.get(i)?.row).filter(Boolean).sort((a, b) => Number(!a.name) - Number(!b.name) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id)), missing = ids.filter((i) => !done.has(i)), counts = E.surveyCounts(rows);
  writeFileSync(join(home, "survey.json"), JSON.stringify({ area: man.area, name: man.name, source: man.source, licence: man.licence, rules, madeAt: new Date().toISOString(), counts, missing, since: man.since, rows: rows.map((r) => ({ ...r, mark: man.courses[r.id].mark })) }));
  if (maps) writeFileSync(join(home, "maps.ndjson.gz"), gzipSync(drawn.join("\n") + "\n")); rmSync(engine, { force: true });
  const ms = todo.map((i) => done.get(i)?.ms || 0).sort((a, b) => a - b); console.log(JSON.stringify({ area: man.area, read: todo.length, kept: ids.length - todo.length, seconds: Math.round((Date.now() - t0) / 100) / 10, slowestMs: ms.at(-1), medianMs: ms[ms.length >> 1], failed: rows.filter((r) => r.st === "failed").map((r) => [r.id, r.name, r.why]), counts }, null, 1)); process.exit(missing.length ? 1 : 0);
}
