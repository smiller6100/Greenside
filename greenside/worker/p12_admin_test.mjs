// P12 §3 — the Course Data Admin workspace's server side (REAL worker in miniflare, REAL Marquette GC OpenStreetMap
// data). Covers: platform-admin authorization on every new route; the course database list and the dashboard counts
// agreeing with each other; the OpenStreetMap courses at a facility judged against the scorecard; "use this OSM course";
// hole renumbering / swapping (one-to-one, audited, version-checked); polygon, centerline and tee-box edits; hand
// mapping from nothing; verified-map protection; archive (recoverable, hidden from golfer search) and restore; the
// geometry QA pipeline writing diagnostics only; the activity trail.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { readFileSync } from "node:fs";
import { join } from "node:path";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd();
console.log("P12 Course Data Admin workspace (server)");
const OSM = JSON.parse(readFileSync(join(ROOT, "worker/fixtures/osm/marquette_gc.json"), "utf8"));
const holeWays = OSM.elements.filter((e) => e.tags.golf === "hole");
const parOf = (ws) => { const o = {}; for (const w of ws) o[Number(w.tags.ref)] = Number(w.tags.par); return o; };
const GW_PAR = parOf(holeWays.filter((w) => w.geometry[0].lat < 46.5312)), HT_PAR = parOf(holeWays.filter((w) => w.geometry[0].lat >= 46.5312));
const cardOf = (pars, yards = {}) => Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: pars[i + 1], si: i + 1, ...(yards[i + 1] ? { yards: yards[i + 1] } : {}) }));
const CLUB = { lat: 46.5336581, lng: -87.4238937 };
let mode = "ok"; let MOVED = [];
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  outboundService: async (req) => {
    const u = new URL(req.url);
    if (/overpass/.test(u.hostname)) return mode === "down" ? new Response("down", { status: 504 }) : new Response(JSON.stringify({ elements: mode === "reversed" ? [...OSM.elements].reverse() : mode === "moved" ? MOVED : OSM.elements }), { headers: { "content-type": "application/json" } });
    if (u.hostname === "api.openstreetmap.org") return new Response("unavailable", { status: 503 });
    return new Response("no network in test", { status: 599 });
  },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const B = "http://x";
const call = async (p, { body, key = "K", method } = {}) => { const r = await mf.dispatchFetch(B + p, { method: method || (body ? "POST" : "GET"), headers: { "content-type": "application/json", ...(key ? { "x-admin-key": key } : {}) }, body: body ? JSON.stringify(body) : undefined }); let j = null; try { j = await r.json(); } catch {} return { status: r.status, j }; };
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
const up = async (b) => (await CAT.fetch("https://do/upsert", { method: "POST", body: JSON.stringify(b) })).json();
const GWH = cardOf(GW_PAR, { 7: 347, 13: 514 });
const GW = await up({ name: "Marquette Gc — Greywalls", where: "Marquette, MI", holes: GWH, tees: [{ name: "White", holes: GWH }], defaultTee: "White", source: "provider", coordSrc: "provider", ...CLUB });
// QA4 — par order alone no longer validates a map. Heritage's card carries the yardages measured on its own mapped holes
// (read with hv=1 from a lookup by name, no course id), so its map is positively validated and banked by a normal lookup.
const { mappedYards } = await import(join(ROOT, "worker/_qa4_yards.mjs"));
const HT_YDS = mappedYards((await (await mf.dispatchFetch(`${B}/api/holemap?lat=${CLUB.lat}&lng=${CLUB.lng}&holes=18&course=${encodeURIComponent("Marquette Golf Club")}&hv=1`)).json()).holes);
const HT = await up({ name: "Marquette Gc — Heritage", where: "Marquette, MI", holes: cardOf(HT_PAR, HT_YDS), source: "provider", coordSrc: "provider", ...CLUB });
const NOLOC = await up({ name: "Nowhere Links", where: "Lost, MI", holes: cardOf(GW_PAR), source: "round" });

// ---- 1. authorization: every workspace route is platform-admin only (no key, wrong key)
for (const [p, body] of [["/api/admin/courses/dashboard"], ["/api/admin/courses/list"], ["/api/admin/courses/activity"], [`/api/admin/courses/osmcourses?id=${GW.id}`], ["/api/admin/courses/archive", { id: GW.id, reason: "test" }], ["/api/admin/courses/geoqa", {}], ["/api/admin/courses/mapedit", { id: GW.id, create: true, baseVersion: 0, reason: "test", edits: [] }]]) {
  const a = await call(p, { body, key: "" }), b = await call(p, { body, key: "wrong" });
  ok(a.status === 401 && b.status === 401, `${p.split("?")[0]} refuses a caller without the platform admin key (${a.status}, ${b.status})`);
}
// a signed-in golfer account is not a platform admin
{ const acc = await (await mf.dispatchFetch(B + "/api/account/signup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "p12golfer", password: "secret123", name: "Gil" }) })).json();
  const r = await mf.dispatchFetch(B + "/api/admin/courses/list", { headers: { "x-account-id": acc.accountId, "x-account-secret": acc.secret } });
  ok(r.status === 401, `a golfer account cannot read the course database (${r.status})`); }

// ---- 2. the wrong map as production has it, then the database + dashboard
const htMap = await (await mf.dispatchFetch(`${B}/api/holemap?lat=${CLUB.lat}&lng=${CLUB.lng}&holes=18&course=${encodeURIComponent("Marquette Gc — Heritage")}&cid=${HT.id}`)).json();
ok(htMap.available && htMap.holes.length === 18, "setup: Heritage's map is saved by a normal lookup");
await CAT.fetch("https://do/savemap", { method: "POST", body: JSON.stringify({ coordkey: `cid:${GW.id}`, name: "osm", map: { available: true, holes: htMap.holes, osmName: "Marquette Golf Club" }, force: true }) });
const list = (await call("/api/admin/courses/list")).j;
const row = (id) => list.courses.find((c) => c.id === id);
ok(list.ok && list.courses.length === 3, `the database lists every course once (${list.courses?.length})`);
ok(row(GW.id).map.assoc === "mismatch" && row(GW.id).review.includes("map"), `Greywalls is flagged: its saved map does not match its scorecard (${row(GW.id).map.assoc}; ${row(GW.id).map.assocNote})`);
ok(row(HT.id).map.status === "complete" && row(HT.id).map.assoc !== "mismatch" && !row(HT.id).review.includes("map"), `Heritage's map is not flagged (${row(HT.id).map.assoc})`);
ok(row(NOLOC.id).map.status === "none" && !row(NOLOC.id).located && row(NOLOC.id).review.includes("location"), "a course with no location and no map says so");
ok(row(GW.id).layout === "18 holes" && row(GW.id).where === "Marquette, MI" && row(GW.id).card.status === "incomplete", `list rows carry layout, place and scorecard state (${row(GW.id).card.status}: yardage missing on 16 holes)`);
const dash = (await call("/api/admin/courses/dashboard")).j;
ok(dash.ok && dash.counts.courses === 3 && dash.counts.mapMismatch === 1 && dash.counts.mapMissing === 1 && dash.counts.noLocation === 1 && dash.counts.mapVerified === 0, `dashboard counts are the list's counts (${JSON.stringify(dash.counts).slice(0, 200)})`);
ok(dash.counts.needsReview === list.courses.filter((c) => c.review.length).length, "the 'needs review' number equals the rows that say why");
ok(dash.provider.total >= 1 && dash.provider.ok >= 1, `provider health counts real lookups only (${JSON.stringify(dash.provider)})`);

// ---- 3. the OpenStreetMap courses at the facility, judged against the scorecard
const osm = (await call(`/api/admin/courses/osmcourses?id=${GW.id}`)).j;
const gwC = osm.courses?.find((c) => /Greywalls/.test(c.name || "")), htC = osm.courses?.find((c) => c.name === "Marquette Golf Club");
ok(osm.ok && osm.courses.length === 2 && gwC && htC, `both OSM courses at the facility are offered (${(osm.courses || []).map((c) => c.name).join(" | ")})`);
ok(gwC.assoc.status !== "mismatch" && htC.assoc.status === "mismatch" && gwC.holes === 18 && gwC.outline.length === 18, `each is judged against the card (Greywalls ${gwC.assoc.status}, Heritage ${htC.assoc.status})`);
mode = "down";
{ const d = await call(`/api/admin/courses/osmcourses?id=${GW.id}`); ok(d.status === 503 && d.j.error === "provider-unavailable", "OpenStreetMap unreachable is reported as unavailable, not as 'no courses'"); }
mode = "ok";
ok((await call(`/api/admin/courses/osmcourses?id=${NOLOC.id}`)).j.error === "no-location", "a course without a location cannot be looked up (said plainly)");

// ---- 4. use the right OSM course (preview first, then save; reason required; version-checked)
const view0 = (await call(`/api/admin/courses/mapview?id=${GW.id}`)).j;
ok(view0.assoc.status === "mismatch" && view0.card.length === 18 && view0.assoc.holes.find((h) => h.num === 7).verdict === "fails", "the workspace gets the full per-hole report for the saved map");
{ const hd = await call("/api/admin/courses/delete", { body: { id: GW.id } }); const still = (await call(`/api/admin/courses/mapview?id=${GW.id}`)).j;
  ok(hd.status === 410 && hd.j.error === "retired" && still.ok && still.course?.id === GW.id, `the legacy hard-delete endpoint is retired (410) and deletes nothing (${hd.status})`); }
// P12R §5 — the review finding: the chosen course was an array position, so a provider answering in another order could
// swap which course "Use this course" applied. It is now the OpenStreetMap boundary id plus the previewed geometry.
ok(/^[wr]\d+/.test(gwC.osmId) && /^[wr]\d+/.test(htC.osmId) && gwC.osmId !== htC.osmId && typeof gwC.sig === "string", `each OSM course carries its stable OpenStreetMap id and a geometry signature (${gwC.osmId}, ${htC.osmId})`);
ok((await call("/api/admin/courses/mapedit", { body: { id: GW.id, baseVersion: view0.saved.version, useOsm: gwC.i, reason: "by position" } })).j.error === "osm-choice-required", "a bare position is no longer accepted as a choice");
ok((await call("/api/admin/courses/mapedit", { body: { id: GW.id, baseVersion: view0.saved.version, useOsm: { osmId: gwC.osmId, sig: "18-deadbeef" }, reason: "stale preview" } })).status === 409, "a preview whose geometry no longer matches OpenStreetMap is refused (osm-changed)");
ok((await call("/api/admin/courses/mapedit", { body: { id: GW.id, baseVersion: view0.saved.version, useOsm: { osmId: "w1", sig: gwC.sig }, reason: "gone" } })).status === 409, "a course that is no longer in OpenStreetMap is refused, never replaced by a neighbour");
ok((await call("/api/admin/courses/mapedit", { body: { id: GW.id, baseVersion: view0.saved.version, useOsm: { osmId: gwC.osmId, sig: gwC.sig }, reason: "" } })).j.error === "reason-required", "no reason, no change");
const prev = (await call("/api/admin/courses/mapedit", { body: { id: GW.id, baseVersion: view0.saved.version, useOsm: { osmId: gwC.osmId, sig: gwC.sig }, reason: "Greywalls is the southern course", preview: true } })).j;
ok(prev.ok && prev.preview && prev.holes.length === 18 && prev.holes.find((h) => h.ref === 7).lineYds > 400, `preview shows the result without saving (hole 7 would be ${prev.holes?.find((h) => h.ref === 7)?.lineYds} yds)`);
ok((await call(`/api/admin/courses/mapview?id=${GW.id}`)).j.saved.version === view0.saved.version, "a preview saves nothing");
ok((await call("/api/admin/courses/mapedit", { body: { id: GW.id, baseVersion: view0.saved.version + 5, useOsm: { osmId: gwC.osmId, sig: gwC.sig }, reason: "stale" } })).status === 409, "a stale version is refused");
const rep = (await call("/api/admin/courses/mapedit", { body: { id: GW.id, baseVersion: view0.saved.version, useOsm: { osmId: gwC.osmId, sig: gwC.sig }, reason: "Greywalls is the southern course" } })).j;
ok(rep.ok && rep.assoc && rep.assoc.status !== "mismatch", `the right course is saved and re-checked (${rep.assoc?.status})`);
let view = (await call(`/api/admin/courses/mapview?id=${GW.id}`)).j;
ok(view.saved.map.holes.find((h) => h.ref === 7).tee[0] < 46.5312 && view.saved.provenance === "admin" && view.assoc.status !== "mismatch", "the saved map is now Greywalls' holes, marked as an admin correction");
// an automatic lookup never replaces the admin's map
{ const m = await (await mf.dispatchFetch(`${B}/api/holemap?lat=${CLUB.lat}&lng=${CLUB.lng}&holes=18&course=${encodeURIComponent("Marquette Gc — Greywalls")}&cid=${GW.id}`)).json();
  ok(m.available && !m.guidance && m.holes.find((h) => h.ref === 7).tee[0] < 46.5312, "golfers are served the corrected map"); }

// ---- 5. renumber / swap
// (13 is the par 5; P3 is a par 3: swapping them breaks both holes against the card)
const P3 = Number(Object.keys(GW_PAR).find((k) => GW_PAR[k] === 3));
const h7 = view.saved.map.holes.find((h) => h.ref === 13), h15 = view.saved.map.holes.find((h) => h.ref === P3), g7 = view.saved.map.holes.find((h) => h.ref === 7);
const sw = (await call("/api/admin/courses/mapedit", { body: { id: GW.id, baseVersion: view.saved.version, renumber: { 13: P3, [P3]: 13 }, reason: "testing a swap" } })).j;
ok(sw.ok && sw.changes.filter((c) => c.field === "number").length === 2, "two holes swap numbers in one audited save");
view = (await call(`/api/admin/courses/mapview?id=${GW.id}`)).j;
ok(JSON.stringify(view.saved.map.holes.find((h) => h.ref === P3).tee) === JSON.stringify(h7.tee) && JSON.stringify(view.saved.map.holes.find((h) => h.ref === 13).tee) === JSON.stringify(h15.tee), "the geometry moved with the numbers");
ok(view.assoc.suggestion && view.assoc.suggestion.kind === "swap", `the report names the swap and how to undo it (${view.assoc.suggestion?.detail})`);
ok((await call("/api/admin/courses/mapedit", { body: { id: GW.id, baseVersion: view.saved.version, renumber: { 13: P3 }, reason: "collision" } })).j.error === "renumber-collision", "two holes can never share a number");
ok((await call("/api/admin/courses/mapedit", { body: { id: GW.id, baseVersion: view.saved.version, renumber: { 30: 2 }, reason: "unknown" } })).j.error === "renumber-unknown-hole", "an unmapped hole cannot be renumbered");
ok((await call("/api/admin/courses/mapedit", { body: { id: GW.id, baseVersion: view.saved.version, renumber: { 7: 99 }, reason: "range" } })).j.error === "bad-renumber", "hole numbers stay in range");
const back = (await call("/api/admin/courses/mapedit", { body: { id: GW.id, baseVersion: view.saved.version, renumber: Object.fromEntries(view.assoc.suggestion.mapping.map((x) => [x.ref, x.num])), reason: "apply the suggested numbering" } })).j;
view = (await call(`/api/admin/courses/mapview?id=${GW.id}`)).j;
ok(back.ok && view.assoc.status !== "mismatch" && JSON.stringify(view.saved.map.holes.find((h) => h.ref === 13).tee) === JSON.stringify(h7.tee), "applying the suggestion restores the correct numbering");

// ---- 6. shapes: centerline, green outline, tee boxes, fairway, bunker, water
const g = g7.greenC, sq = (c, d = 0.00008) => [[c[0] - d, c[1] - d], [c[0] - d, c[1] + d], [c[0] + d, c[1] + d], [c[0] + d, c[1] - d]];
const shapes = (await call("/api/admin/courses/mapedit", { body: { id: GW.id, baseVersion: view.saved.version, reason: "trace hole 7 from imagery",
  edits: [{ ref: 7, line: [g7.tee, [(g7.tee[0] + g[0]) / 2, (g7.tee[1] + g[1]) / 2 + 0.0004], g], green: sq(g), tees: [sq(g7.tee, 0.00004)], fairways: [sq([(g7.tee[0] + g[0]) / 2, (g7.tee[1] + g[1]) / 2], 0.0003)], hazards: [{ kind: "bunker", poly: sq([g[0] + 0.0002, g[1]]) }, { kind: "water", poly: sq([g[0] - 0.0003, g[1]]) }] }] } })).j;
ok(shapes.ok && ["centerline", "green-shape", "tee-boxes", "fairways", "hazards"].every((f) => shapes.changes.some((c) => c.field === f)), `every shape kind is saved (${shapes.changes?.map((c) => c.field).join(", ")})`);
view = (await call(`/api/admin/courses/mapview?id=${GW.id}`)).j;
{ const h = view.saved.map.holes.find((x) => x.ref === 7);
  ok(h.line.length === 3 && h.green.length === 4 && h.tees.length === 1 && h.fairways.length === 1 && h.hazards.length === 2 && h.adminEdited && Math.abs(h.greenC[0] - g[0]) < 1e-6, "the hole carries the traced shapes; the green centre follows the outline"); }
ok((await call("/api/admin/courses/mapedit", { body: { id: GW.id, baseVersion: view.saved.version, reason: "bad shape", edits: [{ ref: 7, green: [[1, 2], [3, 4]] }] } })).j.error === "bad-shape", "a two-point 'polygon' is refused");
ok((await call("/api/admin/courses/mapedit", { body: { id: GW.id, baseVersion: view.saved.version, reason: "bad shape", edits: [{ ref: 7, hazards: [{ kind: "lava", poly: sq(g) }] }] } })).j.error === "bad-shape", "only bunker and water hazards exist");
ok((await call("/api/admin/courses/mapedit", { body: { id: GW.id, baseVersion: view.saved.version, reason: "bad shape", edits: [{ ref: 7, line: [[200, 0], [0, 0]] }] } })).j.error === "bad-shape", "coordinates off the planet are refused");

// ---- 7. verify, then the verified map is protected
ok((await call("/api/admin/courses/mapedit", { body: { id: GW.id, baseVersion: view.saved.version, verify: true, reason: "checked against the yardage book" } })).j.error === "evidence-required", "verifying needs evidence");
const ver = (await call("/api/admin/courses/mapedit", { body: { id: GW.id, baseVersion: view.saved.version, verify: true, reason: "checked against the yardage book", evidence: "club yardage book 2026, holes 1-18" } })).j;
ok(ver.ok && ver.verified, "the map is verified with a reason and evidence");
view = (await call(`/api/admin/courses/mapview?id=${GW.id}`)).j;
ok((await call("/api/admin/courses/mapedit", { body: { id: GW.id, baseVersion: view.saved.version, renumber: { 1: 2, 2: 1 }, reason: "no evidence" } })).j.error === "evidence-required", "a verified map cannot be renumbered without evidence");
ok((await call("/api/admin/courses/mapedit", { body: { id: GW.id, baseVersion: view.saved.version, useOsm: { osmId: htC.osmId, sig: htC.sig }, reason: "no evidence" } })).j.error === "evidence-required", "a verified map cannot be replaced from OpenStreetMap without evidence");
{ const m = await (await mf.dispatchFetch(`${B}/api/holemap?lat=${CLUB.lat}&lng=${CLUB.lng}&holes=18&course=${encodeURIComponent("Marquette Gc — Greywalls")}&cid=${GW.id}`)).json();
  ok(m.trusted === true && m.holes.find((h) => h.ref === 7).line.length === 3, "golfers get the verified map, flagged as verified"); }
ok((await call("/api/admin/courses/list")).j.courses.find((c) => c.id === GW.id).map.status === "verified", "the database shows it verified");

// ---- 8. hand mapping from nothing (a course OpenStreetMap does not have)
const HAND = await up({ name: "Hand Drawn Par 3", where: "Marquette, MI", holes: Array.from({ length: 9 }, (_, i) => ({ num: i + 1, par: 3, si: i + 1, yards: 150 })), source: "round", coordSrc: "user", lat: 46.9, lng: -87.9 });
ok((await call("/api/admin/courses/mapedit", { body: { id: HAND.id, baseVersion: 0, reason: "hand map", edits: [{ ref: 1, tee: [46.9, -87.9], greenC: [46.9012, -87.9] }] } })).j.error === "no-map", "editing a map that does not exist is refused unless it is created");
const made = (await call("/api/admin/courses/mapedit", { body: { id: HAND.id, baseVersion: 0, create: true, reason: "hand map from imagery", edits: [{ ref: 1, tee: [46.9, -87.9], greenC: [46.9012, -87.9], line: [[46.9, -87.9], [46.9012, -87.9]] }] } })).j;
ok(made.ok && made.version === 1, "a new map is started by hand");
{ const v = (await call(`/api/admin/courses/mapview?id=${HAND.id}`)).j; const h = v.saved.map.holes[0];
  ok(v.saved.provenance === "admin" && h.ref === 1 && Math.abs(h.teeToGreenYds - 146) <= 2, `hole 1 measures ${h.teeToGreenYds} yds from the placed tee and green`);
  ok((await call("/api/admin/courses/list")).j.courses.find((c) => c.id === HAND.id).map.status === "partial", "one of nine holes mapped reads as partial"); }

// ---- 9. archive (recoverable) and restore
ok((await call("/api/admin/courses/archive", { body: { id: NOLOC.id } })).j.error === "reason-required", "archiving needs a reason");
ok((await call("/api/admin/courses/archive", { body: { id: NOLOC.id, reason: "test record" } })).j.archived === true, "a course is archived");
const srch = async (q) => ((await (await mf.dispatchFetch(`${B}/api/courses/search?q=${q}`)).json()).courses || []).filter((c) => c.saved);
ok((await srch("nowhere")).length === 0, "an archived course is gone from golfer search");
{ const l = (await call("/api/admin/courses/list")).j; ok(l.courses.find((c) => c.id === NOLOC.id)?.archived === true && (await call("/api/admin/courses/dashboard")).j.counts.archived === 1, "it stays in the admin database, counted as archived");
  const raw = await (await CAT.fetch(`https://do/getraw?id=${NOLOC.id}`)).json(); ok(raw.found && raw.holes.length === 18, "its scorecard is kept (nothing deleted)"); }
ok((await call("/api/admin/courses/archive", { body: { id: NOLOC.id, restore: true, reason: "not a test record" } })).j.archived === false && (await srch("nowhere")).length === 1, "restoring puts it back in search");

// ---- 10. geometry QA pipeline: diagnostics only
{ const before = (await call(`/api/admin/courses/mapview?id=${HT.id}`)).j.saved;
  let next = "", n = 0, seen = []; do { const r = (await call("/api/admin/courses/geoqa", { body: { after: next, limit: 2 } })).j; seen.push(...r.checked); next = r.next; n++; } while (next && n < 10);
  ok(seen.length === 3 && seen.every((x) => x.status), `the QA run pages through every id-keyed map (${seen.map((x) => x.status).join(", ")})`);
  const after = (await call(`/api/admin/courses/mapview?id=${HT.id}`)).j.saved;
  ok(after.version === before.version && JSON.stringify(after.map) === JSON.stringify(before.map) && after.verified === before.verified, "QA changes no geometry, version or verification"); }

// ---- 11. activity trail
{ const a = (await call("/api/admin/courses/activity")).j.activity, mine = (await call(`/api/admin/courses/activity?id=${GW.id}`)).j.activity;
  ok(a.some((x) => x.op === "admin-replace") && a.some((x) => x.op === "admin-verify") && a.some((x) => x.op === "course-archive") && a.some((x) => x.op === "course-restore") && a.some((x) => x.op === "admin-create"), `every admin action is in the trail (${[...new Set(a.map((x) => x.op))].join(", ")})`);
  ok(mine.length >= 5 && mine.every((x) => x.courseId === GW.id) && mine.every((x) => x.reason && /^admin-key:[0-9a-f]{8}$/.test(x.by)), "a course's own history carries who (a key fingerprint, never the key) and why");
  ok(a[0].at >= a[a.length - 1].at && a.find((x) => x.op === "admin-verify").evidence.includes("yardage book"), "newest first, with the evidence given"); }
await mf.dispose();
console.log(`P12 admin workspace: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
