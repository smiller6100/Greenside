// WS-G (P3b) — collision-safe hole-map keys + tee-box association, against the REAL worker bundle + DOs
// (miniflare, no network: saved maps only).
//   * Legacy coordinate key still served to old clients; a course-scoped key adopts the legacy map once (read old,
//     write new), never rewriting the legacy row.
//   * Two courses sharing one clubhouse coordinate no longer read/write each other's map.
//   * Verified legacy maps stay write-protected after migration; admin tee associations survive map refreshes.
//   * Course QA tee association: auto proposal with confidence, confirm/assign/clear (admin only), the confirmed
//     box reaches the golfer's hole map, nothing is computed from yardage.
// Run: node worker/p3b_map_keys_routes_test.mjs  (needs worker_bundle.mjs)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { join } from "node:path";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DO = (c) => ({ className: c, useSQLite: true });
// Outbound mock: Overpass answers for the shared-clubhouse facility below with two named course boundaries; every
// other outbound request fails fast (no network in tests).
const FAC = [43.4004, -88.3005];
const gg = (pts) => pts.map(([la, lo]) => ({ lat: la, lon: lo }));
const facilityElements = () => {
  const els = [];
  const d = 0.01; // ~1.1 km squares: North above the clubhouse, South below; the clubhouse sits just inside North
  els.push({ type: "way", id: 1, tags: { leisure: "golf_course", name: "Fixture Facility North" }, geometry: gg([[FAC[0] - 0.0005, FAC[1] - d], [FAC[0] - 0.0005, FAC[1] + d], [FAC[0] + d, FAC[1] + d], [FAC[0] + d, FAC[1] - d], [FAC[0] - 0.0005, FAC[1] - d]]) });
  els.push({ type: "way", id: 2, tags: { leisure: "golf_course", name: "Fixture Facility South" }, geometry: gg([[FAC[0] - 0.0006, FAC[1] - d], [FAC[0] - 0.0006, FAC[1] + d], [FAC[0] - d, FAC[1] + d], [FAC[0] - d, FAC[1] - d], [FAC[0] - 0.0006, FAC[1] - d]]) });
  for (let i = 0; i < 9; i++) {
    const lo = FAC[1] - 0.008 + i * 0.0018;
    els.push({ type: "way", id: 100 + i, tags: { golf: "hole", ref: String(i + 1), par: "4" }, geometry: gg([[FAC[0] + 0.0010, lo], [FAC[0] + 0.0040, lo]]) });
    els.push({ type: "way", id: 200 + i, tags: { golf: "hole", ref: String(i + 1), par: "3" }, geometry: gg([[FAC[0] - 0.0012, lo], [FAC[0] - 0.0030, lo]]) });
  }
  return els;
};
const outboundService = async (req) => {
  const u = new URL(req.url);
  if (/overpass/.test(u.hostname)) {
    const body = decodeURIComponent((await req.text()).replace(/^data=/, ""));
    const near = body.includes(String(FAC[0])) && body.includes(String(FAC[1]));
    return new Response(JSON.stringify({ elements: near ? facilityElements() : [] }), { headers: { "content-type": "application/json" } });
  }
  return new Response("blocked in tests", { status: 503 });
};
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", outboundService,
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
console.log("P3b map keys + tee association (real worker + DOs)");
const base = "http://127.0.0.1:8787";
let ip = 20;
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return { _raw: t, _status: r.status }; } };
const api = async (p, b, h = {}) => { const r = await mf.dispatchFetch(base + p, { method: b ? "POST" : "GET", headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${ip++}`, ...h }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, body: await J(r) }; };
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG");
const cat = ns.get(ns.idFromName("global"));
const doPost = async (p, b) => (await cat.fetch("https://do" + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) })).json();
const doGet = async (q) => (await cat.fetch("https://do/getmap?" + q)).json();

// geometry helpers (hole running north from its tee)
const at = (o, northM, eastM = 0) => [o[0] + northM / 110540, o[1] + eastM / (111320 * Math.cos((o[0] * Math.PI) / 180))];
const box = (c, r = 6) => [at(c, r), at(c, 0, r), at(c, -r), at(c, 0, -r)];
const mkHole = (ref, par, green, backYds, boxYds = []) => {
  const start = at(green, -backYds / 1.09361);
  return { ref, par, line: [start, green], tee: start, greenC: green, green: box(green, 12), fairways: [], rough: [], hazards: [],
    tees: [box(start), ...boxYds.map((y) => box(at(green, -y / 1.09361, 2)))], teeToGreenYds: backYds };
};
const mkMap = (n, o, extra = {}) => ({ available: true, holes: Array.from({ length: n }, (_, i) => mkHole(i + 1, 4, at(o, 600 * (i + 1)), 380, extra[i + 1] || [])), counts: { found: n, courses: 1 } });

// ---- 1. Shared clubhouse coordinate: legacy map, two courses ----
const C = [43.1001, -88.0002];
const legacyKey = "43.1001,-88.0002";
await doPost("/savemap", { coordkey: legacyKey, name: "osm", map: mkMap(18, C) });
const before = await doGet(`key=${legacyKey}`);
// Old client (no course) -> legacy behaviour exactly
let r = await api("/api/holemap", { lat: C[0], lng: C[1], holes: 18, card: [] });
ok(r.body.available && r.body.holes.length === 18 && r.body.scope === undefined, "old client (no course) reads the legacy map unchanged");
// New client, course North -> adopts the legacy map into its scoped key
r = await api("/api/holemap", { lat: C[0], lng: C[1], holes: 18, card: [], course: "Brown Deer North" });
ok(r.body.available && r.body.holes.length === 18 && r.body.scope === "browndeernorth", `North served the legacy map via its scoped key (scope ${r.body.scope})`);
let sc = await doGet(`key=${encodeURIComponent(legacyKey + "|browndeernorth")}`);
// P12 round 3: a golfer's READ never writes. North was served the legacy map, and nothing was copied into a name key.
ok(!sc.found, "a read does not migrate: no scoped row was written for North");
const after = await doGet(`key=${legacyKey}`);
ok(after.found && after.version === before.version && JSON.stringify(after.map) === JSON.stringify(before.map), "legacy row untouched by the migration");
// Course South at the SAME coordinate: the legacy map is North's now -> South does not inherit it
const sh = await api("/api/savehole", { lat: C[0], lng: C[1], holeNum: 1, par: 3, mapCourse: "Brown Deer South", courseName: "Brown Deer South", holes: 9, green: { lat: C[0] + 0.001, lng: C[1], src: "tap" }, tee: { lat: C[0] - 0.0005, lng: C[1], src: "tap" } }, { "x-admin-key": "K" });
ok(sh.body.ok && sh.body.holes === 1, `South's crowd hole saved to its own map (holes ${sh.body.holes})`);
sc = await doGet(`key=${encodeURIComponent(legacyKey + "|browndeersouth")}`);
ok(sc.found && sc.map.holes.length === 1 && sc.map.holes[0].par === 3, "South's scoped map holds only South's hole");
const north = await doGet(`key=${encodeURIComponent(legacyKey + "|browndeernorth")}&legacy=${legacyKey}&scope=browndeernorth&holes=18&adopt=0`);
ok(north.map.holes.length === 18 && north.map.holes[0].par === 4, "North's map is not touched by South's contribution");
ok(JSON.stringify((await doGet(`key=${legacyKey}`)).map) === JSON.stringify(before.map), "legacy map still untouched");
r = await api("/api/holemap", { lat: C[0], lng: C[1], holes: 9, card: [], course: "Brown Deer South" });
ok(r.body.available && r.body.holes.length === 1 && r.body.scope === "browndeersouth", "South's hole view reads South's map");
// GET route (course param) and the old GET (no course) both still work
r = await api(`/api/holemap?lat=${C[0]}&lng=${C[1]}&holes=18&course=${encodeURIComponent("Brown Deer North")}`);
ok(r.body.available && r.body.holes.length === 18, "GET with course reads the scoped map");
r = await api(`/api/holemap?lat=${C[0]}&lng=${C[1]}&holes=18`);
ok(r.body.available && r.body.holes.length === 18, "GET without course reads the legacy map");
// Old-client savehole (no mapCourse) still writes the legacy key
const legacyWrite = await api("/api/savehole", { lat: C[0], lng: C[1], holeNum: 19, courseName: "osm", green: { lat: C[0] + 0.003, lng: C[1], src: "tap" } }, { "x-admin-key": "K" });
ok(legacyWrite.body.ok && (await doGet(`key=${legacyKey}`)).map.holes.some((h) => h.ref === 19), "old-client savehole keeps writing the legacy key");

// ---- 1b. Live OSM at a shared clubhouse point: the course name picks the matching OSM boundary ----
{ const north = await api("/api/holemap", { lat: FAC[0], lng: FAC[1], holes: 9, card: [] });
  ok(north.body.available && north.body.holes.length === 9 && north.body.holes.every((h) => h.par === 4), `no course name: the boundary under the clubhouse (North, par 4s) as before (${north.body.holes?.[0]?.par})`);
  const south = await api("/api/holemap", { lat: FAC[0], lng: FAC[1], holes: 9, card: [], course: "Fixture Facility South" });
  ok(south.body.available && south.body.holes.length === 9 && south.body.holes.every((h) => h.par === 3), `course "South": South's own boundary (par 3s) (${south.body.holes?.[0]?.par})`);
  const n2 = await api("/api/holemap", { lat: FAC[0], lng: FAC[1], holes: 9, card: [], course: "Fixture Facility North" });
  ok(n2.body.holes.every((h) => h.par === 4), "course North still gets North");
  const fk = "43.4004,-88.3005";
  const sS = await doGet(`key=${encodeURIComponent(fk + "|fixturefacilitysouth")}`), sN = await doGet(`key=${encodeURIComponent(fk + "|fixturefacilitynorth")}`);
  // P12R §1: these names are not catalog courses, so the live answers above are served but NOT kept as a shared map.
  ok(!sS.found && !sN.found, "a course the catalog does not know is served live and never banked (no authoritative identity)");
}

// ---- 2. 27-hole facility: a 27-hole legacy map is not handed to an 18 ----
const F = [43.2002, -88.1003], fKey = "43.2002,-88.1003";
await doPost("/savemap", { coordkey: fKey, name: "osm", map: mkMap(27, F) });
const f18 = await doGet(`key=${encodeURIComponent(fKey + "|redwhite")}&legacy=${fKey}&scope=redwhite&holes=18`);
ok(!f18.found, "27-hole legacy map not adopted for an 18-hole layout");
const f27 = await doGet(`key=${encodeURIComponent(fKey + "|facility")}&legacy=${fKey}&scope=facility&holes=27&adopt=1`); // P12 round 3: the copy is explicit (no Worker route sends adopt=1)
ok(f27.found && f27.map.holes.length === 27, "27-hole layout adopts it");
const nohint = await doGet(`key=${encodeURIComponent(fKey + "|x9x")}&legacy=${fKey}&scope=x9x&holes=27&adopt=1`);
ok(!nohint.found, "a second course cannot adopt an already-claimed legacy map");

// ---- 3. Verified legacy map stays protected after migration ----
const V = [43.3003, -88.2004], vKey = "43.3003,-88.2004";
await doPost("/savemap", { coordkey: vKey, name: "Verified Links", map: mkMap(18, V), verified: true });
const vs = await doGet(`key=${encodeURIComponent(vKey + "|verifiedlinks")}&legacy=${vKey}&scope=verifiedlinks&holes=18&adopt=1`);
ok(vs.found && vs.verified === true && vs.confidence >= 0.95, "verified flag + confidence copied to the scoped key");
const over = await doPost("/savemap", { coordkey: vKey + "|verifiedlinks", name: "osm", map: mkMap(3, V), legacy: vKey, scope: "verifiedlinks" });
ok(over.ok === false && over.skipped === "lower-confidence", "an automatic OSM save cannot overwrite the verified (migrated) map");

// ---- 4. Course QA tee association (Legends-shaped hole 8) ----
const L = [42.9838, -88.2923];
const PAR = Array(18).fill(4);
const SI = Array.from({ length: 18 }, (_, i) => i + 1);
const BLACK = Array(18).fill(380); BLACK[7] = 410;
const WHITE = Array(18).fill(330); WHITE[7] = 343;
const mkTee = (name, ys) => ({ name, holes: ys.map((y, i) => ({ num: i + 1, par: PAR[i], si: SI[i], yards: y })) });
await api("/api/round", { name: "R", courseName: "Fixture Legends", courseWhere: "Testville, WI", lat: L[0], lng: L[1], course: mkTee("White", WHITE).holes, tees: [mkTee("Black", BLACK), mkTee("White", WHITE)], teeName: "White", players: [{ name: "Pat" }], formats: { gross: true } });
const cid = ((await api("/api/courses/search?q=fixture legends")).body.courses || [])[0]?.id;
ok(!!cid, "fixture course banked");
// Saved map (legacy key, as maps were saved before WS-G): hole 8 line ≈409, White box ≈343; other holes line only
const lmap = mkMap(18, L); lmap.holes[7] = mkHole(8, 4, at(L, 600 * 8), 409, [343]);
const lKey = "42.9838,-88.2923";
await doPost("/savemap", { coordkey: lKey, name: "osm", map: lmap });
let qa = await api(`/api/admin/courses/qa?id=${cid}&tee=White`, null, { "x-admin-key": "K" });
const ta8 = (qa.body.teeAssoc || []).find((h) => h.num === 8);
const w8 = ta8?.tees.find((t) => t.name === "White");
ok(qa.body.ok && ta8 && ta8.boxes.length === 2, `QA lists hole 8's two mapped boxes (${ta8?.boxes?.map((b) => b.distYds)})`);
ok(w8 && w8.status === "probable" && w8.box === 1 && w8.confidence >= 0.8, `White auto-associated with the ≈343 box, probable (${w8?.status} ${w8?.confidence})`);
ok(/legacy key/.test(qa.body.map.source), `QA reads through the legacy key without migrating (${qa.body.map.source})`);
ok(!(await doGet(`key=${encodeURIComponent(lKey + "|fixturelegends")}`)).found, "QA is read-only: no scoped row created");
const w1 = ta8 && (qa.body.teeAssoc || []).find((h) => h.num === 1).tees.find((t) => t.name === "White");
ok(w1 && w1.status === "uncertain" && w1.box == null, "hole 1 (no White box mapped) stays uncertain");
// Admin gate + validation
ok((await api("/api/admin/courses/teeassoc", { id: cid, tee: "White", hole: 8, box: 1 })).status === 401, "tee association requires the admin key");
ok((await api("/api/admin/courses/teeassoc", { id: cid, tee: "Gold", hole: 8, box: 1 }, { "x-admin-key": "K" })).body.error === "bad-input", "unknown tee refused");
ok((await api("/api/admin/courses/teeassoc", { id: cid, tee: "White", hole: 8, box: 7 }, { "x-admin-key": "K" })).body.error === "bad-box", "non-existent box refused (no free coordinates)");
// Confirm
const cf = await api("/api/admin/courses/teeassoc", { id: cid, tee: "White", hole: 8, box: 1 }, { "x-admin-key": "K" });
// WS-CID (corrected): admin course QA knows the catalog id, so the confirmation is stored on the immutable id key
// ("cid:<id>"), not the name-scoped key (a name is not an identity — see worker/cid_map_identity_routes_test.mjs).
ok(cf.body.ok && cf.body.teeSets?.White?.verified && cf.body.key === "cid:" + cid, `confirmed box stored on the course's id-keyed map (${cf.body.key})`);
const exp = ta8.boxes.find((b) => b.idx === 1).c;
ok(cf.body.teeSets.White.c[0] === exp[0] && cf.body.teeSets.White.c[1] === exp[1], "stored coordinate is exactly the mapped box centroid");
ok(!(await doGet(`key=${lKey}`)).map.holes[7].teeSets, "legacy row not modified by the confirmation");
qa = await api(`/api/admin/courses/qa?id=${cid}&tee=White`, null, { "x-admin-key": "K" });
ok((qa.body.teeAssoc || []).find((h) => h.num === 8).tees.find((t) => t.name === "White").status === "verified", "QA now shows hole 8 White as confirmed");
// Golfer's hole map (current client: sends the round's catalog course id) carries the verified association
r = await api("/api/holemap", { lat: L[0], lng: L[1], holes: 18, card: [], course: "Fixture Legends", courseId: cid, hv: 1 /* as the current client sends: it applies the hold list itself (WCA: without it an unvalidated map arrives with no geometry) */ });
ok(r.body.holes.find((h) => h.ref === 8)?.teeSets?.White?.verified === true, "golfer's hole map carries the confirmed White box");
// Assign the box the hole line starts in to Black on hole 1
const as1 = await api("/api/admin/courses/teeassoc", { id: cid, tee: "Black", hole: 1, box: 0 }, { "x-admin-key": "K" });
ok(as1.body.ok && as1.body.teeSets.Black.box === 0, "admin can assign the line-start box to a tee");
// Survives an automatic map refresh (higher-confidence OSM save without teeSets)
const ref = mkMap(18, L); ref.holes[7] = mkHole(8, 4, at(L, 600 * 8), 409, [343]);
await doPost("/savemap", { coordkey: "cid:" + cid, name: "osm", map: ref, confidence: 0.9, legacy: lKey, scope: "fixturelegends", force: true }); // P12 round 3: seeded (this golfer-created course has no authoritative card, so an unforced automatic save is refused)
r = await api("/api/holemap", { lat: L[0], lng: L[1], holes: 18, card: [], course: "Fixture Legends", courseId: cid, hv: 1 /* as the current client sends: it applies the hold list itself (WCA: without it an unvalidated map arrives with no geometry) */ });
ok(r.body.holes.find((h) => h.ref === 8)?.teeSets?.White?.verified === true && r.body.holes.find((h) => h.ref === 1)?.teeSets?.Black, "confirmed tee boxes survive a map refresh");
// Clear
const cl = await api("/api/admin/courses/teeassoc", { id: cid, tee: "White", hole: 8, clear: true }, { "x-admin-key": "K" });
ok(cl.body.ok && !cl.body.teeSets.White, "admin can clear a confirmation");
qa = await api(`/api/admin/courses/qa?id=${cid}&tee=White`, null, { "x-admin-key": "K" });
ok((qa.body.teeAssoc || []).find((h) => h.num === 8).tees.find((t) => t.name === "White").status === "probable", "after clearing, back to the auto proposal");
// The catalog card itself never changed through any of this
const g = await api(`/api/courses/${cid}`);
ok(g.body.tees.find((t) => t.name === "White").holes[7].yards === 343 && g.body.tees.find((t) => t.name === "Black").holes[7].yards === 410, "scorecard yardages untouched");

console.log(`${PASS} passed, ${FAIL} failed`);
await mf.dispose();
process.exit(FAIL ? 1 : 0);
