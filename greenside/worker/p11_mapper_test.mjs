// (scaffold shared with p11_osm_brandybrook_test) P11 §7 — the owner's report: "Brandybrook is in OpenStreetMap, but GS2 can't generate the hole view". Reproduced with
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
console.log("P11 universal course mapper (admin) — real Brandybrook OSM data");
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


// P11 review 4 §4 — the UNIVERSAL mapper's server side: any catalog course + physical layout; discover / generate from
// OSM through the same route rounds use; whole-course status for ALL 18 holes against the authoritative card; audited
// admin tee / green corrections with a version check; verification needs evidence; verified maps are protected from
// automated regeneration; multi-course facilities map per layout; outage vs missing geometry. Captured OSM data is
// not a live-provider or on-course acceptance.
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
const up = async (b) => (await CAT.fetch("https://do/upsert", { method: "POST", body: JSON.stringify(b) })).json();
const adm = async (p, b, key = "K") => { const r = await mf.dispatchFetch(base + p, { method: b ? "POST" : "GET", headers: { "x-admin-key": key, "content-type": "application/json" }, body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch {} return { status: r.status, body: j }; };
const teeCard = (t) => ({ name: t.name, holes: t.yards.map((y, i) => ({ num: i + 1, par: OFF.rows[t.par].holes[i], si: OFF.rows[t.si].holes[i], yards: y })) });
const TEES = OFF.tees.map(teeCard), BLUE = TEES.find((t) => t.name === "Blue");
const bb = await up({ name: OFF.course, where: OFF.where, holes: BLUE.holes, tees: TEES, defaultTee: "Blue", source: "provider", coordSrc: "provider", lat: LAT, lng: LNG });
ok(bb && bb.id, "Brandybrook is a catalog record");
ok((await adm(`/api/admin/courses/mapview?id=${bb.id}`, null, "nope")).status === 401, "the mapper needs the admin key");
ok((await adm(`/api/admin/courses/mapedit`, { id: bb.id, reason: "x", edits: [] }, "nope")).status === 401, "map edits need the admin key");
{ const r = await mf.dispatchFetch(base + `/api/admin/courses/mapview?id=${bb.id}`); ok(r.status === 401, "no key at all: refused"); }
{ const a = await (await mf.dispatchFetch(base + "/api/account/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Signed In Golfer" }) })).json();
  const r = await mf.dispatchFetch(base + `/api/admin/courses/mapedit`, { method: "POST", headers: { "x-account-id": a.accountId, "x-account-secret": a.secret, "content-type": "application/json" }, body: JSON.stringify({ id: bb.id, reason: "x", edits: [] }) });
  ok(r.status === 401, "a signed-in golfer account (not a platform admin) cannot edit maps"); }
let v = (await adm(`/api/admin/courses/mapview?id=${bb.id}`)).body;
ok(v.ok && v.location && v.saved && v.saved.version === 1 && v.saved.provenance === "osm" && v.layouts.length === 1, `opens any catalog course: location known, one layout, and a map good enough for golfers is saved by itself the first time anybody opens it (P13; version ${v.saved?.version}, ${v.saved?.provenance})`);
// discover + generate (the same call a round makes)
const gen = await api("/api/holemap", { lat: LAT, lng: LNG, holes: 18, course: OFF.course, courseId: bb.id, card: BLUE.holes.map((h) => ({ num: h.num, par: h.par, si: h.si })) });
ok(gen.status === 200 && gen.body.available, `Discover generates the map from OSM (${gen.status})`);
v = (await adm(`/api/admin/courses/mapview?id=${bb.id}`)).body;
const sh = (v.saved?.map?.holes || []);
ok(v.saved && v.saved.version >= 1 && !v.saved.verified, `the generated map is saved for the course id (version ${v.saved?.version}, unverified)`);
// ALL 18 holes: one physical hole per card hole, a green and a tee, distance consistent with the card
const card = BLUE.holes;
for (const h of card) {
  const m = sh.find((x) => Number(x.ref) === h.num);
  const allYds = TEES.map((t) => t.holes[h.num - 1].yards);
  const d = m && Number(m.teeToGreenYds);
  const near = d && allYds.some((y) => Math.abs(d - y) <= Math.max(60, y * 0.2));
  ok(m && Array.isArray(m.greenC) && (Array.isArray(m.tee) || (m.tees && m.tees.length)) && near, `hole ${h.num}: green + tee mapped, ${d} yds vs card ${Math.min(...allYds)}-${Math.max(...allYds)}`);
}
const osmPar = Object.fromEntries(sh.map((x) => [Number(x.ref), Number(x.par) || null]));
ok(osmPar[8] === 5 && osmPar[13] === 4, `OSM's own par tags disagree on holes 8 and 13 (${osmPar[8]}, ${osmPar[13]})`);
const rec = (await api(`/api/courses/${bb.id}`)).body;
ok(rec.holes[7].par === 4 && rec.holes[12].par === 5, "the catalog card keeps the official pars (OSM par tags never overwrite it)");
// audited admin correction of hole 5's green and tee
const ver = v.saved.version, h5 = sh.find((x) => Number(x.ref) === 5);
const newG = [h5.greenC[0] + 0.0001, h5.greenC[1] + 0.0001];
ok((await adm("/api/admin/courses/mapedit", { id: bb.id, baseVersion: ver, edits: [{ ref: 5, greenC: newG }], preview: true })).body.ok, "an edit needs no written reason (P13)");
const pv = (await adm("/api/admin/courses/mapedit", { id: bb.id, baseVersion: ver, reason: "green centre on the putting surface", edits: [{ ref: 5, greenC: newG }], preview: true })).body;
ok(pv.ok && pv.preview && pv.changes.length === 1 && (await adm(`/api/admin/courses/mapview?id=${bb.id}`)).body.saved.version === ver, "a preview lists the change and writes nothing");
const e1 = (await adm("/api/admin/courses/mapedit", { id: bb.id, baseVersion: ver, reason: "green centre on the putting surface", edits: [{ ref: 5, greenC: newG }] })).body;
ok(e1.ok && e1.version === ver + 1, `the edit is saved as a new version (${e1.version})`);
const stale = await adm("/api/admin/courses/mapedit", { id: bb.id, baseVersion: ver, reason: "late edit", edits: [{ ref: 6, greenC: newG }] });
ok(stale.status === 409 && stale.body.error === "stale-map", "an edit made from an older version is refused");
v = (await adm(`/api/admin/courses/mapview?id=${bb.id}`)).body; const h5b = v.saved.map.holes.find((x) => Number(x.ref) === 5);
ok(v.saved.provenance === "admin" && Math.abs(h5b.greenC[0] - newG[0]) < 1e-6 && h5b.adminEdited && Array.isArray(h5b.green), "the saved map carries the admin placement (green outline moved with it)");
// verification
ok((await adm("/api/admin/courses/mapedit", { id: bb.id, baseVersion: e1.version, verify: true, preview: true })).body.ok, "verifying asks for no written reason or evidence (P13)");
const vf = (await adm("/api/admin/courses/mapedit", { id: bb.id, baseVersion: e1.version, reason: "checked every hole", evidence: "satellite + club yardage book, Dec 2026", verify: true })).body;
ok(vf.ok && vf.verified, "verified with evidence");
ok((await adm("/api/admin/courses/mapedit", { id: bb.id, baseVersion: vf.version - 1, edits: [{ ref: 1, tee: h5.greenC }] })).status === 409, "a change made against an older version of a verified map is refused");
// automated regeneration never replaces the verified map
const calls0 = osmCalls; const again = await api("/api/holemap", { lat: LAT, lng: LNG, holes: 18, course: OFF.course, courseId: bb.id, card: BLUE.holes });
ok(again.body.available && Math.abs(again.body.holes.find((x) => Number(x.ref) === 5).greenC[0] - newG[0]) < 1e-6 && osmCalls === calls0, "rounds get the verified admin map, with no OSM call");
const saveOver = await (await CAT.fetch("https://do/savemap", { method: "POST", body: JSON.stringify({ coordkey: v.saved.key, name: "osm", map: gen.body, provenance: "osm" }) })).json();
ok(saveOver.ok === false && saveOver.skipped === "lower-confidence", "an automated OSM save over the verified map is refused");
// a multi-course facility maps per physical layout
const nineCard = (nine, off) => Array.from({ length: 9 }, (_, i) => ({ num: i + 1, nine, par: [4, 4, 3, 5, 4, 4, 3, 5, 4][i], si: 2 * i + 1 + off, yards: 350 + i }));
const fac = await up({ name: "Three Nines Club", where: "Ninetown WI", holes: [...nineCard("Red", 0), ...nineCard("White", 1), ...nineCard("Blue", 0)], source: "provider", coordSrc: "provider", lat: 44.7, lng: -88.7 });
const fv = (await adm(`/api/admin/courses/mapview?id=${fac.id}`)).body;
ok(fv.ok && fv.layouts.length === 7 && fv.layouts.some((l) => l.layout === "n:red+white"), `a 27-hole facility offers the whole course and each pairing of nines (${fv.layouts?.length})`);
ok((await adm(`/api/admin/courses/mapview?id=${fac.id}&layout=${encodeURIComponent("n:red+white")}`)).body.layoutLabel === "Red + White nines", "a layout opens by its own identity");
ok((await adm(`/api/admin/courses/mapview?id=${fac.id}&layout=${encodeURIComponent("n:gold+red")}`)).status === 400, "an unknown layout is refused");
// no location; outage vs missing geometry
const nl = await up({ name: "Unplaced Links", where: "Nowhere WI", holes: BLUE.holes, source: "scan-user", coordSrc: "user" });
ok((await adm(`/api/admin/courses/mapview?id=${nl.id}`)).body.location === false, "a course without a location says so (set it with the location correction)");
mode = "down"; const out = await api("/api/holemap", { lat: 44.7, lng: -88.7, holes: 27, course: "Three Nines Club", courseId: fac.id, card: [] });
ok(!out.body.available && out.body.reason === "provider-unavailable", `an OSM outage is reported as an outage (${out.status} ${out.body.reason})`);
mode = "empty"; const none = await api("/api/holemap", { lat: 44.7, lng: -88.7, holes: 27, course: "Three Nines Club", courseId: fac.id, card: [] });
ok(!none.body.available && none.body.reason === "no-geometry", `OSM answering with nothing mapped is 'no geometry' (${none.status} ${none.body.reason})`);
ok(!(await adm(`/api/admin/courses/mapview?id=${fac.id}`)).body.saved, "neither failure saves a map");
await mf.dispose();
console.log(`\nP11 universal mapper: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
