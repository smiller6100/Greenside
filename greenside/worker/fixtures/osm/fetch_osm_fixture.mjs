// Fetch one facility's golf geometry from OpenStreetMap's own API and write a corpus fixture.
// Usage: node fetch_osm_fixture.mjs <out.json> <minLon,minLat,maxLon,maxLat> ["label"]
//        node fetch_osm_fixture.mjs --find "<search text>"        (Nominatim: prints candidates + bounding boxes)
// Polite use only: one facility per call, a generic User-Agent, no personal details. (c) OpenStreetMap contributors, ODbL.
// This is the tool the P12R3 corpus fixtures in this folder were made with (2026-12-23). It is NOT run by any test:
// tests read the committed fixtures and never touch the network. Re-running it later fetches whatever OSM holds then,
// so a refreshed fixture can change the outcomes asserted in worker/p12r3_universal_test.mjs.
import { writeFileSync } from "node:fs";
const UA = "osm-golf-fixture-fetch/1.0";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const getJson = async (url) => { for (let i = 0; i < 3; i++) { try { const r = await fetch(url, { headers: { "user-agent": UA, accept: "application/json" } }); if (r.ok) return await r.json(); if (r.status === 400 || r.status === 509) return { _err: r.status, _text: (await r.text()).slice(0, 200) }; } catch (e) { /* retry */ } await sleep(2500); } return { _err: "unreachable" }; };
if (process.argv[2] === "--find") {
  const j = await getJson(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(process.argv[3])}&format=json&limit=6`);
  for (const x of Array.isArray(j) ? j : []) { const b = x.boundingbox.map(Number); console.log(`${x.class}/${x.type} ${x.osm_type}/${x.osm_id} bbox=${b[2].toFixed(4)},${b[0].toFixed(4)},${b[3].toFixed(4)},${b[1].toFixed(4)} :: ${x.display_name}`); }
  if (!Array.isArray(j) || !j.length) console.log("no result", JSON.stringify(j).slice(0, 200));
  process.exit(0);
}
const [, , out, bboxS, label] = process.argv;
const [w, s, e, n] = bboxS.split(",").map(Number);
const tiles = async (w, s, e, n, depth = 0) => {
  const j = await getJson(`https://api.openstreetmap.org/api/0.6/map.json?bbox=${w.toFixed(5)},${s.toFixed(5)},${e.toFixed(5)},${n.toFixed(5)}`);
  if (j._err) { if (depth >= 3 || j._err === "unreachable") throw new Error(`map call failed: ${j._err} ${j._text || ""}`); await sleep(1200);
    const mx = (w + e) / 2, my = (s + n) / 2; const parts = []; for (const [a, b, c, d] of [[w, s, mx, my], [mx, s, e, my], [w, my, mx, n], [mx, my, e, n]]) { parts.push(...(await tiles(a, b, c, d, depth + 1))); await sleep(1200); } return parts; }
  return j.elements || [];
};
const raw = await tiles(w, s, e, n);
const seen = new Set(); const els = raw.filter((x) => { const k = x.type + x.id; if (seen.has(k)) return false; seen.add(k); return true; });
const nodes = new Map(); for (const x of els) if (x.type === "node") nodes.set(x.id, x);
const KEEP = /^(golf|leisure|name|ref|par|handicap|type|course|loc_name|alt_name|official_name|sport|route|site|network|holes)(:|$)/;
const trim = (t) => { const o = {}; for (const [k, v] of Object.entries(t || {})) if (KEEP.test(k)) o[k] = v; return o; };
const r6 = (x) => Math.round(x * 1e6) / 1e6;
const geomOf = (wy) => (wy.nodes || []).map((id) => nodes.get(id)).filter(Boolean).map((p) => ({ lat: r6(p.lat), lon: r6(p.lon) }));
const ways = new Map(); for (const x of els) if (x.type === "way") ways.set(x.id, x);
const SKIP = /^(cartpath|path|clubhouse|driving_range|practice|putting_green|pitching_green)$/; // not used by the hole map; dropped to keep fixtures small
const isGolf = (t) => t && ((t.golf != null && !SKIP.test(t.golf)) || t.leisure === "golf_course");
const outEls = []; const used = new Set();
for (const x of els) if (x.type === "way" && isGolf(x.tags)) { outEls.push({ type: "way", id: x.id, tags: trim(x.tags), geometry: geomOf(x) }); used.add(x.id); }
for (const x of els) if (x.type === "node" && x.tags && x.tags.golf != null) outEls.push({ type: "node", id: x.id, lat: r6(x.lat), lon: r6(x.lon), tags: trim(x.tags) });
for (const x of els) if (x.type === "relation" && Array.isArray(x.members)) {
  const golfRel = isGolf(x.tags) || x.members.some((m) => m.type === "way" && ways.get(m.ref)?.tags?.golf === "hole");
  if (!golfRel) continue;
  outEls.push({ type: "relation", id: x.id, tags: trim(x.tags), members: x.members.map((m) => ({ type: m.type, ref: m.ref, role: m.role || "", ...(m.type === "way" ? { geometry: ways.has(m.ref) ? geomOf(ways.get(m.ref)) : [] } : {}) })) });
}
const today = new Date().toISOString().slice(0, 10);
const doc = { _source: `api.openstreetmap.org map call (GET /api/0.6/map.json?bbox=${bboxS}), fetched ${today}; (c) OpenStreetMap contributors, ODbL. Golf features only (golf=* ways, nodes and relations except cart paths, paths, clubhouses and practice areas, leisure=golf_course boundaries, relations that hold golf=hole ways); tags trimmed to golf/leisure/name/ref/par/handicap/type/course keys; coordinates rounded to 6 decimals.`,
  _label: label || null, _bbox: [w, s, e, n], _fetched: today, elements: outEls };
writeFileSync(out, JSON.stringify(doc));
const c = {}; for (const x of outEls) { const k = x.type + ":" + (x.tags.golf || x.tags.leisure || x.tags.type || "?"); c[k] = (c[k] || 0) + 1; }
console.log(out, JSON.stringify(c));
for (const x of outEls) if (x.tags.leisure === "golf_course") console.log(`  boundary ${x.type}/${x.id} "${x.tags.name || ""}" ${x.type === "relation" ? `members=${x.members.length} roles=${[...new Set(x.members.map((m) => m.role))].join("/")}` : `pts=${x.geometry.length}`}`);
console.log("  hole refs:", outEls.filter((x) => x.tags.golf === "hole").map((x) => `${x.tags.ref ?? "∅"}${x.tags.name ? `[${x.tags.name}]` : ""}`).join(","));
for (const x of outEls) if (x.type === "relation" && x.tags.leisure !== "golf_course") console.log(`  relation ${x.id} ${JSON.stringify(x.tags)} members=${x.members.length}`);
