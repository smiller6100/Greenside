// P11-4/5/6 — course identity evidence, persisted coordinate provenance and provider-response validation, through the
// REAL worker + CourseCatalog DO (miniflare) with STUBBED providers and geocoder (no network; same on every runner).
//   Identity: a provider id mapping is authoritative; an exact name+town key is only a candidate (refused on conflicting
//   coordinates, a different id from the same provider, or a provider listing with a different hole count); records with
//   identical display names stay distinct; name-geocoded or client-supplied coordinates never corroborate.
//   Provenance: coord_src persisted; lower-ranked sources never replace higher; a verified location changes only by admin;
//   a name-geocoded value stays "geocode" across saves and reloads.
//   Validation: GolfCore invalid JSON / no layouts / empty layouts / tees without holes / duplicate positions -> 502, not
//   cached; GolfCourseAPI printed total kept and reconciled.
// Run: node worker/p11_identity_test.mjs (needs worker_bundle.mjs, provider_cards_bundle.mjs)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { join } from "node:path";
import { readFileSync } from "node:fs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd();
const { courseToHoles } = await import(join(ROOT, "provider_cards_bundle.mjs"));
console.log("P11 identity, coordinate provenance, provider validation");
const GCA = JSON.parse(readFileSync(join(ROOT, "worker/fixtures/p11_gca_course.json"), "utf8")).course;
const GC = JSON.parse(readFileSync(join(ROOT, "worker/fixtures/p11_golfcore_course.json"), "utf8"));

// ---- totals (pure) ----
{ const c = courseToHoles(GCA); const b = c.tees.find((t) => t.name === "Blue");
  ok(b.printedTotal === GCA.tees.male[0].total_yards && b.total === b.printedTotal && b.totalMismatch === false, `printed course total kept (${b.printedTotal}), not discarded by the per-hole limit`);
  const g2 = JSON.parse(JSON.stringify(GCA)); g2.tees.male[0].holes[0].yardage += 10;
  const b2 = courseToHoles(g2).tees.find((t) => t.name === "Blue");
  ok(b2.totalMismatch === true && b2.total === b2.printedTotal && b2.knownTotal === b2.printedTotal + 10, "printed vs hole-sum discrepancy is reported, not concealed");
  const g3 = JSON.parse(JSON.stringify(GCA)); g3.tees.male[0].holes[4].yardage = 0;
  const b3 = courseToHoles(g3).tees.find((t) => t.name === "Blue");
  ok(b3.yardsComplete === false && b3.totalMismatch === false && b3.total === b3.printedTotal, "a missing hole yardage: printed total shown, card marked incomplete"); }

// ---- stubbed world ----
const BODY = {};         // gca id -> course
const GCB = {};          // golfcore slug -> body text
const calls = {};
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", GOLF_API_KEY: "dummy", GOLFCORE_KEY: "dummy" },
  outboundService: (req) => {
    const u = new URL(req.url); const k = u.hostname + u.pathname; calls[k] = (calls[k] || 0) + 1;
    if (u.hostname === "api.golfcourseapi.com") { const id = u.pathname.split("/").pop(); return BODY[id] ? Response.json({ course: BODY[id] }) : new Response("{}", { status: 404 }); }
    if (u.hostname === "api.golfcore.org") { const slug = decodeURIComponent(u.pathname.split("/").pop()); return GCB[slug] != null ? new Response(GCB[slug], { headers: { "content-type": "application/json" } }) : new Response("{}", { status: 404 }); }
    if (u.hostname === "nominatim.openstreetmap.org" && /geo only links/i.test(u.searchParams.get("q") || "")) return Response.json([{ class: "leisure", type: "golf_course", lat: "44.5001", lng: "x", lon: "-89.5001" }]);
    return new Response("no network in test", { status: 599 });
  },
  durableObjects: Object.fromEntries(["GOLF_ROUND:GolfRound", "COURSE_CATALOG:CourseCatalog", "USER_PROFILE:UserProfile", "LEAGUE:League", "CUP_EVENT:CupEvent", "ACCOUNT_CRED:AccountCred", "RATE_LIMIT:RateLimit", "ORG:Organization"].map((x) => { const [a, b] = x.split(":"); return [a, { className: b, useSQLite: true }]; })) });
await mf.ready;
const base = "http://127.0.0.1:8787"; let ip = 30;
const api = async (p, b, h = {}) => { const r = await mf.dispatchFetch(base + p, { method: b ? "POST" : "GET", headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${ip++}`, ...h }, body: b ? JSON.stringify(b) : undefined }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = { _raw: t }; } return { status: r.status, body: j }; };
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const cat = ns.get(ns.idFromName("global"));
const raw = async (id) => (await cat.fetch(`https://do/getraw?id=${id}`)).json();
const rows = async () => (((await (await cat.fetch("https://do/listfull")).json()).courses) || []);
const byName = async (n) => (await rows()).filter((c) => c.name === n);
const settle = () => new Promise((r) => setTimeout(r, 250)); // the provider route banks with waitUntil
const row = async (id) => (await (await cat.fetch(`https://do/get?id=${id}`)).json());
const round = (name, where, lat, lng, extra = {}) => api("/api/round", { name: "r", courseName: name, courseWhere: where, lat, lng, course: courseToHoles(GCA).holes, tees: courseToHoles(GCA).tees, teeName: "White", players: [{ name: "P" }], formats: { gross: true }, ...extra });

// 1. provider mapping
BODY.ridge001 = GCA;
ok((await api("/api/courses/ridge001")).status === 200, "provider course loads"); await settle();
let rh = await byName("Ridge Hollow Golf Club — Ridge Hollow");
if (!rh.length) rh = (await rows()).filter((c) => /ridge hollow/i.test(c.name));
ok(rh.length === 1, `provider course banked once (${rh.map((c) => c.name)})`);
const RID = rh[0]?.id;
{ const g = await row(RID); ok(g.coordSrc === "provider" && g.ext?.gca === "ridge001", `provenance persisted: coordSrc=provider, ext.gca=ridge001 (${g.coordSrc}, ${JSON.stringify(g.ext)})`); }
// renamed upstream, same provider id -> same record
BODY.ridge001r = undefined;
{ const ren = JSON.parse(JSON.stringify(GCA)); ren.club_name = "Ridge Hollow Country Club"; ren.course_name = "Main"; BODY.ridge001 = ren;
  await mf.dispatchFetch(base + "/api/courses/ridge001?nocache=1"); }
// (provider responses are cached for a year; bank a renamed listing directly as the provider route would)
await cat.fetch("https://do/upsert", { method: "POST", body: JSON.stringify({ ...courseToHoles({ ...GCA, club_name: "Ridge Hollow Country Club", course_name: "Main" }), source: "provider", coordSrc: "provider", ext: { gca: "ridge001" } }) });
ok((await rows()).filter((c) => /ridge hollow/i.test(c.name)).length === 1, "same provider id under a new name resolves to the SAME record (mapping beats name)");

// 2. exact-name collision with a different provider id -> distinct
await cat.fetch("https://do/upsert", { method: "POST", body: JSON.stringify({ ...courseToHoles(GCA), name: "Ridge Hollow Country Club — Main", source: "provider", coordSrc: "provider", ext: { gca: "ridge002" } }) });
ok((await rows()).filter((c) => /ridge hollow/i.test(c.name)).length === 2, "identical display name + different provider id -> a separate record");

// 3. exact key, conflicting coordinates (40 km) -> separate record; original location untouched
const before = await row(RID);
await round("Ridge Hollow Country Club — Main", before.where, before.lat + 0.36, before.lng);
const sameKey = (await rows()).filter((c) => c.name === "Ridge Hollow Country Club — Main");
ok(sameKey.length === 3, `exact name+town key with conflicting coordinates is NOT merged (${sameKey.length} records)`);
ok((await row(RID)).lat === before.lat, "the existing record's location is unchanged");

// 4. exact key, no coordinates, client save -> same record; provider location kept (rank)
const n0 = (await rows()).length;
await cat.fetch("https://do/upsert", { method: "POST", body: JSON.stringify({ name: "Lone Oak", where: "Oakton, WI", holes: courseToHoles(GCA).holes, tees: courseToHoles(GCA).tees, defaultTee: "White", source: "provider", coordSrc: "provider", lat: 45.0, lng: -90.0, ext: { gca: "oak1" } }) });
await round("Lone Oak", "Oakton, WI", 45.0004, -90.0004);
const oak = await byName("Lone Oak");
ok(oak.length === 1 && (await rows()).length === n0 + 1, "a matching key with no conflicting evidence is the same record");
{ const g = await row(oak[0].id); ok(g.lat === 45.0 && g.coordSrc === "provider", `a client-supplied location never replaces a provider location (${g.lat}, ${g.coordSrc})`); }

// 5. provider listing of a different hole count under the same key -> separate layout record
{ const nine = JSON.parse(JSON.stringify(GCA)); for (const t of [...nine.tees.male, ...nine.tees.female]) t.holes = t.holes.slice(0, 9);
  await cat.fetch("https://do/upsert", { method: "POST", body: JSON.stringify({ ...courseToHoles(nine), name: "Lone Oak", where: "Oakton, WI", source: "provider", coordSrc: "provider", lat: 45.0, lng: -90.0 }) });
  ok((await byName("Lone Oak")).length === 2, "a provider listing with a different hole count is another layout, not merged"); }

// 6. name-geocoded coordinates stay "geocode" and never corroborate
await round("Geo Only Links", "Pinewood, WI", null, null);
let geo = (await byName("Geo Only Links"))[0];
{ const g = await row(geo.id); ok(Math.abs(g.lat - 44.5001) < 1e-6 && g.coordSrc === "geocode", `a round's name-geocoded location is stored as geocode (${g.lat}, ${g.coordSrc})`); }
await cat.fetch("https://do/upsert", { method: "POST", body: JSON.stringify({ name: "The Geo Only Links", where: "Pinewood, WI", holes: courseToHoles(GCA).holes, tees: courseToHoles(GCA).tees, defaultTee: "White", source: "provider", coordSrc: "provider", lat: 44.5003, lng: -89.5003, ext: { gca: "geo1" } }) });
ok((await rows()).filter((c) => /geo only links/i.test(c.name)).length === 2, "an alias whose only location evidence is a saved name-geocode is NOT associated (no circular evidence after reload)");
// the provider location outranks the geocode on the geocoded record when the provider maps to it explicitly
await cat.fetch("https://do/setcoords", { method: "POST", body: JSON.stringify({ id: geo.id, lat: 44.7, lng: -89.7 }) });
{ const g = await row(geo.id); ok(g.lat === 44.5001, `an unlabelled setcoords (treated as geocode) does not replace an equal-ranked geocode (${g.lat})`); }
await cat.fetch("https://do/setcoords", { method: "POST", body: JSON.stringify({ id: geo.id, lat: 44.6, lng: -89.6, src: "provider" }) });
{ const g = await row(geo.id); ok(g.lat === 44.6 && g.coordSrc === "provider", "a higher-ranked source replaces a geocode"); }
await cat.fetch("https://do/setcoords", { method: "POST", body: JSON.stringify({ id: geo.id, lat: null, lng: null, src: "admin" }) });
ok((await row(geo.id)).lat === 44.6, "null never erases");

// 7. verified location: only admin changes it
await cat.fetch("https://do/setverified", { method: "POST", body: JSON.stringify({ id: RID, verified: true }) });
await cat.fetch("https://do/setcoords", { method: "POST", body: JSON.stringify({ id: RID, lat: 10, lng: 10, src: "geometry" }) });
ok((await row(RID)).lat === before.lat, "a verified course's location is not replaced by a non-admin source");
await cat.fetch("https://do/setcoords", { method: "POST", body: JSON.stringify({ id: RID, lat: before.lat + 0.001, lng: before.lng, src: "admin" }) });
ok(Math.abs((await row(RID)).lat - (before.lat + 0.001)) < 1e-9 && (await row(RID)).coordSrc === "admin", "an admin can re-place a verified location");

// 8. GolfCore response validation (each slug distinct so nothing is served from cache)
const gcCases = { badjson: "<html>nope</html>", nolayouts: JSON.stringify({ course: { name: "X" } }), emptylayouts: JSON.stringify({ course: { name: "X", layouts: [] } }),
  noholes: JSON.stringify({ course: { name: "X", layouts: [{ name: "A", holes: [], tees: [{ name: "B", holes: [] }] }] } }),
  duppos: JSON.stringify({ course: { name: "X", layouts: [{ name: "A", holes: [], tees: [{ name: "B", holes: [{ position: 1, yards: 300, par: 4 }, { position: 1, yards: 310, par: 4 }] }] }] } }) };
Object.assign(GCB, gcCases, { good: JSON.stringify({ course: GC }) });
for (const k of Object.keys(gcCases)) { const r = await api(`/api/courses/gc_${k}`); ok(r.status === 502 && /^upstream-/.test(r.body.error || ""), `GolfCore ${k}: 502 ${r.body.error}`); }
{ const n1 = calls["api.golfcore.org/v1/courses/badjson"]; await api("/api/courses/gc_badjson"); ok(calls["api.golfcore.org/v1/courses/badjson"] > n1, "a GolfCore error is not cached"); }
{ const r = await api("/api/courses/gc_good"); ok(r.status === 200 && r.body.tees.length === 2 && r.body.tees.every((t) => t.holes.every((h) => h.si >= 1)), `a valid GolfCore card loads with both layouts (${r.status})`); await settle();
  const g = (await rows()).find((c) => c.name === "Lakeside Hills"); const gr = g ? await row(g.id) : {};
  ok(gr.ext?.golfcore === "good" && gr.coordSrc === "provider", `GolfCore mapping + provenance persisted (${JSON.stringify(gr.ext)}, ${gr.coordSrc})`); }
{ const bad = JSON.parse(JSON.stringify(GC)); bad.layouts[0].holes[0].stroke_index = 1; /* hole 4 already has SI 1 */ GCB.badsi = JSON.stringify({ course: bad });
  const r = await api("/api/courses/gc_badsi"); const t = r.body.tees?.[0];
  ok(r.status === 200 && t && t.holes.every((h) => h.si === 0), "GolfCore non-permutation SI row is unknown (same rule as GolfCourseAPI)"); }

await mf.dispose();
console.log(`\nP11 identity/provenance: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
