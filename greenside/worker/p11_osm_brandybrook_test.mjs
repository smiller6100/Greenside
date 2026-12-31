// P11 §7 — the owner's report: "Brandybrook is in OpenStreetMap, but GS2 can't generate the hole view". Reproduced with
// REAL OpenStreetMap data (worker/fixtures/osm_brandybrook_api.json: an api.openstreetmap.org extract around The Legend
// at Brandybrook, (c) OpenStreetMap contributors, ODbL) through the REAL worker route /api/holemap (miniflare). The
// Overpass mirrors answer with an error page (as they did from this environment), so the worker must fall back to the
// canonical OSM API — exactly the production path. Also: a missing-geometry answer is distinguished from a provider
// failure, the generated map is saved and reused (no second OSM fetch), and OSM's par tags never replace the card.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { readFileSync } from "node:fs";
import { join } from "node:path";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd();
console.log("P11 OSM hole generation — Brandybrook (real OSM data)");
const OSM = readFileSync(join(ROOT, "worker/fixtures/osm_brandybrook_api.json"), "utf8");
const EMPTY = JSON.stringify({ version: "0.6", elements: [] });
const NOMI = readFileSync(join(ROOT, "worker/fixtures/nominatim_legend_brandybrook.json"), "utf8"); // real answer for "legend brandybrook Wales WI"
const nomiQs = [];
let mode = "brandybrook", osmCalls = 0, overpassCalls = 0;
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  outboundService: async (req) => {
    const u = new URL(req.url);
    if (/overpass/.test(u.hostname)) { overpassCalls++; return new Response("<html><body>rate limited</body></html>", { status: mode === "down" ? 504 : 200, headers: { "content-type": "text/html" } }); }
    if (u.hostname === "nominatim.openstreetmap.org") { const q = (u.searchParams.get("q") || "").toLowerCase(); nomiQs.push(q); return new Response(/legend brandybrook/.test(q) ? NOMI : "[]", { headers: { "content-type": "application/json" } }); }
    if (u.hostname === "api.openstreetmap.org") { osmCalls++; if (mode === "down") return new Response("unavailable", { status: 503 }); return new Response(mode === "empty" ? EMPTY : OSM, { headers: { "content-type": "application/json" } }); }
    return new Response("no network in test", { status: 599 });
  },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = "http://127.0.0.1:8787"; let ip = 20;
const api = async (p, b) => { const r = await mf.dispatchFetch(base + p, { method: b ? "POST" : "GET", headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${ip++}` }, body: b ? JSON.stringify(b) : undefined }); const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch { /* */ } return { status: r.status, body: j }; };
const OFF = JSON.parse(readFileSync(join(ROOT, "worker/fixtures/corpus/legend_brandybrook_2026.json"), "utf8"));
const PAR = OFF.rows.parMen.holes, SI = OFF.rows.hcpMen.holes;
const LAT = 43.0068, LNG = -88.3547; // the catalog's location for the course (OSM relation 5338766 centre: 43.0067952, -88.3548170)

// 1. hole generation from real OSM data
const r1 = await api("/api/holemap", { lat: LAT, lng: LNG, holes: 18, course: OFF.course, card: PAR.map((p, i) => ({ num: i + 1, par: p, si: SI[i] })), hv: 1 /* as the app sends: it applies holds itself, so the geometry is in the answer */ });
const m = r1.body;
const holes = (m.holes || []).filter((h) => h && h.green);
ok(r1.status === 200 && m.available === true, `a hole map is generated for Brandybrook (${r1.status} ${m.error || ""})`);
ok(holes.length === 18, `all 18 holes have a green (${holes.length})`);
// WCA — this card has par and stroke index only (no yardage), and OSM's par tags disagree with it on two holes (below):
// nothing positively ties the card to the mapped holes, so the geometry is built and kept but gives no distances.
ok(m.guidance === "withheld" && m.guidanceWhy === "unvalidated" && m.assoc && m.assoc.validated === false, `a par-only card that the map's par tags do not confirm validates nothing: guidance withheld as unvalidated (${m.guidance}/${m.guidanceWhy})`);
ok(holes.filter((h) => h.tee || (h.tees && h.tees.length)).length === 18, `all 18 holes have a tee (${holes.filter((h) => h.tee || (h.tees && h.tees.length)).length})`);
ok(new Set(holes.map((h) => Number(h.ref))).size === 18 && holes.every((h) => Number(h.ref) >= 1 && Number(h.ref) <= 18), "holes are numbered 1..18 once each (from OSM's ref tags)");
ok(overpassCalls > 0 && osmCalls > 0, `the Overpass error page fell back to the canonical OSM API (overpass ${overpassCalls}, osm ${osmCalls})`);
// hole 1 green sits where OSM draws it (the pin of ref 1), within ~60 m
const raw = JSON.parse(OSM); const nodeAt = new Map(raw.elements.filter((e) => e.type === "node").map((e) => [e.id, e]));
// OSM draws each hole as a line from tee to pin: the line's last node is that hole's pin.
const pins = raw.elements.filter((e) => e.tags?.golf === "hole" && e.tags?.ref).map((e) => ({ ...nodeAt.get(e.nodes[e.nodes.length - 1]), tags: { ref: e.tags.ref } }));
const h1 = holes.find((h) => Number(h.ref) === 1); const p1 = pins.find((p) => p.tags.ref === "1");
const gc = (h) => (Array.isArray(h.greenC) ? { lat: h.greenC[0], lng: h.greenC[1] } : h.greenC);
const dist = (a, b) => { const R = 6371000, dl = ((b.lat - a.lat) * Math.PI) / 180, dn = ((b.lng - a.lng) * Math.PI) / 180; const x = Math.sin(dl / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
ok(p1 && h1 && dist(gc(h1), { lat: p1.lat, lng: p1.lon }) < 40, `hole 1's green is OSM's hole 1 green (${p1 && h1 ? Math.round(dist(gc(h1), { lat: p1.lat, lng: p1.lon })) : "?"} m from its pin)`);
ok(holes.every((h) => { const p = pins.find((x) => Number(x.tags.ref) === Number(h.ref)); return p && dist(gc(h), { lat: p.lat, lng: p.lon }) < 40; }), "every hole's green matches OSM's pin for that hole number");
// OSM tags par 5 on hole 8 and par 4 on hole 13; the official card says 4 and 5. The map must not overrule the card.
const osmPar = Object.fromEntries(raw.elements.filter((e) => e.tags?.golf === "hole").map((e) => [Number(e.tags.ref), Number(e.tags.par)]));
ok(osmPar[8] === 5 && osmPar[13] === 4 && PAR[7] === 4 && PAR[12] === 5, "evidence: OSM's par tags on holes 8 and 13 disagree with the official card");
// 2. reuse: saved, then served without another OSM fetch
const calls = osmCalls + overpassCalls;
const r2 = await api(`/api/holemap?lat=${LAT}&lng=${LNG}&holes=18&course=${encodeURIComponent(OFF.course)}&hv=1`);
ok(r2.body.available === true && (r2.body.holes || []).filter((h) => h && h.green).length === 18 && osmCalls + overpassCalls === calls, `opening the course again reuses the saved map (no OSM call: ${osmCalls + overpassCalls - calls})`);
// 2b. THE LIVE DEFECT, end to end. Production's saved record "The Legends of Brandybrook" (Wales WI) has NO location
//     (checked read-only on greensidestrokes.com: c_d2f4a679, lat/lng null), and OSM's name search finds nothing for
//     that spelling (OSM: "The Legend at Brandybrook"). A round started from the saved record must still find the
//     course, bank the location on the record, and get the hole map; the next round reuses both.
{ const cat = (await mf.getDurableObjectNamespace("COURSE_CATALOG")); const C = cat.get(cat.idFromName("global"));
  const card = PAR.map((p, i) => ({ num: i + 1, par: p, si: SI[i], yards: OFF.tees.find((t) => t.name === "Blue").yards[i] }));
  await C.fetch("https://do/upsert", { method: "POST", body: JSON.stringify({ name: "The Legends of Brandybrook", where: "Wales WI", holes: card, source: "scan-user", coordSrc: "user" }) });
  const rec = ((await (await C.fetch("https://do/list")).json()).courses || []).find((c) => c.name === "The Legends of Brandybrook");
  const raw0 = await (await C.fetch(`https://do/getraw?id=${rec.id}`)).json();
  ok(rec && raw0.lat == null, "seed: the saved record has no location (as on the live site)");
  mode = "brandybrook"; const before = osmCalls;
  const rr = await api("/api/round", { name: "Saturday", courseId: rec.id, courseName: "The Legends of Brandybrook", courseWhere: "Wales WI", course: card, players: [{ name: "Sam" }], formats: { gross: true } });
  const st = (await api(`/api/round/${rr.body.code}`)).body;
  ok(rr.status === 200 && Math.abs(st.lat - 43.0068) < 0.002 && Math.abs(st.lng + 88.3548) < 0.002, `the round finds the course location from the shortened name form (${st.lat}, ${st.lng}; queries ${JSON.stringify(nomiQs)})`);
  const raw1 = await (await C.fetch(`https://do/getraw?id=${rec.id}`)).json();
  ok(Math.abs(raw1.lat - 43.0068) < 0.002 && raw1.coordSrc === "geocode", `the location is banked on the saved record, marked as a name lookup (never identity evidence) (${raw1.lat}, ${raw1.coordSrc})`);
  const hm = await api("/api/holemap", { lat: st.lat, lng: st.lng, holes: 18, course: "The Legends of Brandybrook", cid: rec.id, card: card.map((h) => ({ num: h.num, par: h.par, si: h.si })), hv: 1 });
  ok(hm.body.available === true && (hm.body.holes || []).filter((h) => h && h.green).length === 18, `the hole view gets all 18 holes for the saved record (${hm.body.error || ""})`);
  const calls2 = osmCalls + overpassCalls;
  const hm2 = await api(`/api/holemap?lat=${st.lat}&lng=${st.lng}&holes=18&course=${encodeURIComponent("The Legends of Brandybrook")}&cid=${rec.id}`);
  ok(hm2.body.available === true && osmCalls + overpassCalls === calls2, "the next round reuses the saved map (no OSM call)");
  void before; }

// 3. missing geometry vs provider failure
mode = "empty";
const r3 = await api(`/api/holemap?lat=44.5&lng=-89.5&holes=18&course=Nowhere%20Links`);
ok(r3.body.available === false && r3.body.reason === "no-geometry", `OSM answered but has no golf holes there: reason no-geometry (${r3.body.reason} / ${r3.body.error})`);
mode = "down";
const r4 = await api(`/api/holemap?lat=44.6&lng=-89.6&holes=18&course=Somewhere%20Else`);
ok(r4.body.available === false && r4.body.reason === "provider-unavailable", `no OSM server answered: reason provider-unavailable, retryable (${r4.body.reason} / ${r4.body.error})`);
await mf.dispose();
console.log(`\nP11 OSM Brandybrook: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
