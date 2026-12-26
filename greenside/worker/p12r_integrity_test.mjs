// P12R §1 / §5 — the independent review's findings, each reproduced as the request an attacker or a stale client would
// actually send, against the real worker with the real Marquette (two 18s, one clubhouse) and Ironwood (three nines
// numbered 1-9 in one boundary) OpenStreetMap fixtures.
//   A. round creation cannot bank a map from the round's own (client-sent) card or coordinates
//   B. a course the catalog does not know is served live and nothing is kept for anyone else
//   C. POST /api/holemap: a client-sent card numbers / judges for that client only
//   D. a golfer's pin is a suggestion and a private pin; the shared map changes only when an administrator accepts it
//   E. one wrong hole on a course that passes overall: that hole is held; on a verified map it is flagged, not hidden
//   F. identity: a merged id resolves to its survivor; three nines need a layout; a far coordinate is not this course
//   G. OpenStreetMap candidates are named by stable ids and bound to their geometry, whatever order the provider answers
//   H. an ambiguous build (duplicate hole numbers in the chosen ground) is withheld and never banked
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { readFileSync } from "node:fs";
import { join } from "node:path";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd();
console.log("P12R map integrity (review findings, real OSM fixtures)");
const OSM = JSON.parse(readFileSync(join(ROOT, "worker/fixtures/osm/marquette_gc.json"), "utf8"));
const IRON = JSON.parse(readFileSync(join(ROOT, "worker/fixtures/osm/ironwood_27.json"), "utf8"));
const holeWays = OSM.elements.filter((e) => e.tags.golf === "hole");
const south = holeWays.filter((w) => w.geometry[0].lat < 46.5312), north = holeWays.filter((w) => w.geometry[0].lat >= 46.5312);
const parOf = (ws) => { const o = {}; for (const w of ws) o[Number(w.tags.ref)] = Number(w.tags.par); return o; };
const cardOf = (pars, extra = {}) => Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: pars[i + 1], si: i + 1, ...(extra[i + 1] ? { yards: extra[i + 1] } : {}) }));
const GW_CARD = cardOf(parOf(south), { 7: 347, 13: 514 }), HT_CARD = cardOf(parOf(north));
const CLUB = { lat: 46.5336581, lng: -87.4238937 };
const ironBox = IRON.elements.flatMap((e) => (e.geometry || []).map((p) => [p.lat, p.lon])); const IRONC = { lat: ironBox.reduce((s, p) => s + p[0], 0) / ironBox.length, lng: ironBox.reduce((s, p) => s + p[1], 0) / ironBox.length };
const DO = (c) => ({ className: c, useSQLite: true });
const mkMf = (order) => new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  outboundService: async (req) => {
    const u = new URL(req.url);
    if (/overpass/.test(u.hostname)) { const body = decodeURIComponent(await req.text().catch(() => "")) + u.search; const iron = body.includes(IRONC.lat.toFixed(2)); const els = iron ? IRON.elements : /46\.5\d/.test(body) ? OSM.elements : []; /* P12 round 3: like the real provider, nothing is mapped away from the fixtures (a saved map that is not positively validated is now re-derived, so the stub must not hand Marquette to another coordinate) */ return new Response(JSON.stringify({ elements: order === "reversed" ? [...els].reverse() : els }), { headers: { "content-type": "application/json" } }); }
    return new Response("no network in test", { status: 599 });
  },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
let mf = mkMf("ok"); await mf.ready;
const base = "http://127.0.0.1:8787"; let ip = 20;
const call = async (p, { body, admin, method } = {}) => { const r = await mf.dispatchFetch(base + p, { method: method || (body ? "POST" : "GET"), headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${ip++ % 250}`, ...(admin ? { "x-admin-key": "K" } : {}) }, body: body ? JSON.stringify(body) : undefined }); let j = {}; try { j = await r.json(); } catch { /* */ } return { status: r.status, j }; };
const cat = async (path, body) => { const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); return (await ns.get(ns.idFromName("global")).fetch(`https://do/${path}`, body ? { method: "POST", body: JSON.stringify(body) } : {})).json(); };
const until = async (f, ms = 6000) => { const t = Date.now(); for (;;) { const v = await f(); if (v || Date.now() - t > ms) return v; await new Promise((r) => setTimeout(r, 60)); } };
const saved = (key) => cat(`getmap?key=${encodeURIComponent(key)}`);
const tee7 = (m) => (m?.holes || []).find((h) => h.ref === 7)?.tee?.[0];
const isGreywalls = (m) => tee7(m) != null && tee7(m) < 46.5312;

const GW = await cat("upsert", { name: "Marquette Gc — Greywalls", where: "Marquette, MI", holes: GW_CARD, source: "provider", coordSrc: "provider", ...CLUB });
const players = [{ id: "p1", name: "A", hcp: 10 }];

// ---- A. round creation ----
{ // The round claims Greywalls' id but carries HERITAGE's card and a coordinate inside Heritage. Before this package
  // the round's own card steered which course's holes were banked under the Greywalls id for every golfer.
  const r = await call("/api/round", { body: { name: "r", courseName: "Marquette Gc — Greywalls", courseId: GW.id, lat: 46.5365, lng: -87.4262, course: HT_CARD, players } });
  const m = await until(async () => { const s = await saved(`cid:${GW.id}`); return s.found ? s : null; });
  ok(r.j.code && m && isGreywalls(m.map), `A: a round carrying another course's card and coordinate still banks Greywalls' own holes under the Greywalls id (hole 7 tee lat ${tee7(m?.map)})`);
  const lied = GW_CARD.map((h) => ({ ...h, par: 3 }));
  await cat("savemap", { coordkey: `cid:${GW.id}`, name: "osm", map: { available: false, holes: [] }, force: true }).catch(() => {});
  await call("/api/round", { body: { name: "r2", courseName: "Marquette Gc — Greywalls", courseId: GW.id, ...CLUB, course: lied, players } });
  await new Promise((r2) => setTimeout(r2, 400));
  const m2 = await saved(`cid:${GW.id}`);
  ok(!m2.found || !m2.map?.available || isGreywalls(m2.map), "A: an all-par-3 client card cannot make the worker bank a different course");
}
// ---- B. unknown course ----
{ const r = await call("/api/round", { body: { name: "typed", courseName: "My Back Forty", lat: CLUB.lat, lng: CLUB.lng, course: HT_CARD, players } });
  const live = await call(`/api/holemap?lat=${CLUB.lat}&lng=${CLUB.lng}&holes=18&course=${encodeURIComponent("My Back Forty")}`);
  await new Promise((r2) => setTimeout(r2, 400));
  const k = `${CLUB.lat.toFixed(4)},${CLUB.lng.toFixed(4)}`;
  const s1 = await saved(`${k}|mybackforty`), s2 = await saved(k);
  ok(r.j.code && live.j.available === true && !s1.found && !s2.found, `B: a typed course is served a live map but nothing is banked (name key ${s1.found}, coordinate key ${s2.found})`);
  // The round above made a catalog RECORD for "My Back Forty" from the golfer's own card (provenance "round"). P13: the
  // record is not official, but its card is measured against the ground like any other; what it proves is kept for that
  // record only, never as verified, and never under the name or the coordinate.
  const rec = (live.j.cid ? await cat(`getraw?id=${live.j.cid}`) : null);
  ok(live.j.trusted !== true && live.j.geoState !== "verified" && (!live.j.cid || (rec.authoritative === false && (await saved(`cid:${live.j.cid}`)).verified !== true)), `B: a golfer-created catalog record stays unofficial and its map unverified (${live.j.geoState}, provenance ${rec?.provenance})`);
}
// ---- C. POST with a client card ----
{ const p = await call("/api/holemap", { body: { lat: CLUB.lat, lng: CLUB.lng, holes: 18, course: "My Back Forty", card: GW_CARD.map((h) => ({ num: h.num, par: h.par, yards: h.yards || 400 })) } });
  await new Promise((r2) => setTimeout(r2, 300));
  const k = `${CLUB.lat.toFixed(4)},${CLUB.lng.toFixed(4)}`;
  ok(p.j.available !== undefined && !(await saved(`${k}|mybackforty`)).found && !(await saved(k)).found, "C: a client-sent card on an unknown course judges that response only; nothing is saved");
  const p2 = await call("/api/holemap", { body: { lat: 46.5365, lng: -87.4262, holes: 18, course: "Marquette Gc — Greywalls", courseId: GW.id, card: HT_CARD } });
  const m = await saved(`cid:${GW.id}`);
  ok(p2.j.available && isGreywalls(p2.j) && m.found && isGreywalls(m.map), "C: on a catalog course the catalog's card decides, whatever card and coordinate the client sends");
}
// ---- D. golfer pins ----
{ const before = await saved(`cid:${GW.id}`); const v0 = before.version; const h3 = before.map.holes.find((h) => h.ref === 3);
  const pin = { lat: CLUB.lat, lng: CLUB.lng, holeNum: 3, par: 4, courseName: "Marquette Gc — Greywalls", mapCourse: "Marquette Gc — Greywalls", holes: 18, courseId: GW.id, green: { lat: h3.greenC[0] + 0.003, lng: h3.greenC[1], src: "tap" }, tee: { lat: h3.greenC[0] + 0.0057, lng: h3.greenC[1], src: "tap" } };
  // P12R3: a pin 3.7 km from every mapped hole of the course (what this section used to file) is now refused at the door.
  const farPin = await call("/api/savehole", { body: { ...pin, green: { lat: 46.50, lng: -87.40, src: "tap" }, tee: { lat: 46.5027, lng: -87.40, src: "tap" } } });
  ok(farPin.j.ok === false && farPin.j.reason === "off-course" && !((await call("/api/admin/courses/suggestions", { admin: true })).j.suggestions || []).length, `D: a pin kilometres from the mapped course is refused, not queued (${farPin.j.reason})`);
  const r = await call("/api/savehole", { body: pin });
  const after = await saved(`cid:${GW.id}`);
  ok(r.j.ok && r.j.pending === true && r.j.hole?.ref === 3 && after.version === v0 && JSON.stringify(after.map.holes.find((h) => h.ref === 3).greenC) === JSON.stringify(h3.greenC), "D: a golfer's pin is acknowledged (and returned for their own device) but the shared map is unchanged");
  const list = await call("/api/admin/courses/suggestions", { admin: true }); const sg = (list.j.suggestions || []).find((x) => x.cid === GW.id && x.hole === 3);
  ok((await call("/api/admin/courses/suggestions")).status === 401 && sg && sg.course === "Marquette Gc — Greywalls" && sg.by === "guest", `D: it waits in the administrator's queue (${(list.j.suggestions || []).length} open)`);
  ok((await call("/api/admin/courses/suggestion", { body: { id: sg.id, action: "accept" } })).status === 401, "D: only an administrator decides");
  const dz = await call("/api/admin/courses/suggestion", { admin: true, body: { id: sg.id, action: "dismiss" } });
  const after2 = await saved(`cid:${GW.id}`);
  ok(dz.j.ok && dz.j.status === "dismissed" && after2.version === v0 && !((await call("/api/admin/courses/suggestions", { admin: true })).j.suggestions || []).some((x) => x.id === sg.id), "D: dismissing (no written reason asked for, P13) leaves the map alone and clears the queue");
  const good = { ...pin, holeNum: 4, green: { lat: h3.greenC[0] + 0.00002, lng: h3.greenC[1], src: "tap" }, tee: undefined };
  await call("/api/savehole", { body: good });
  const sg2 = ((await call("/api/admin/courses/suggestions", { admin: true })).j.suggestions || []).find((x) => x.hole === 4);
  const ac = await call("/api/admin/courses/suggestion", { admin: true, body: { id: sg2.id, action: "accept", reason: "checked against imagery" } });
  const after3 = await saved(`cid:${GW.id}`);
  ok(ac.j.ok && ac.j.status === "accepted" && after3.version > v0, `D: an administrator's accept is what changes the shared map (version ${v0} -> ${after3.version})`);
  const act = await cat(`adminactivity?key=${encodeURIComponent("cid:" + GW.id)}`);
  ok(JSON.stringify(act).includes("suggestion-accept") && JSON.stringify(act).includes("suggestion-dismiss"), "D: both decisions are in the audit trail");
  const anon = await call("/api/savehole", { body: { lat: 45.1, lng: -89.1, holeNum: 1, par: 4, courseName: "Nowhere GC", mapCourse: "Nowhere GC", holes: 18, green: { lat: 45.103, lng: -89.1, src: "tap" } } });
  ok(anon.j.ok && anon.j.pending && !(await saved("45.1000,-89.1000|nowheregc")).found, "D: a pin at a course the catalog does not know creates no shared map either");
}
// ---- E. per-hole guidance ----
{ const line = (i, yds) => { const la = 44.0 + i * 0.006; return [[la, -90], [la + (yds * 0.9144) / 111195, -90]]; };
  const card = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1, yards: 400 }));
  const C = await cat("upsert", { name: "Per Hole Golf Club", where: "Test, WI", lat: 44.05, lng: -90, holes: card, tees: [{ name: "White", holes: card }], source: "provider", coordSrc: "provider" });
  const holes = card.map((h, i) => { const l = line(i, i === 4 ? 120 : 398); return { ref: h.num, par: 4, line: l, tee: l[0], greenC: l[1] }; });
  await cat("savemap", { coordkey: `cid:${C.id}`, name: "osm", map: { available: true, holes, counts: { found: 18, greens: 18, bunkers: 0, water: 0 } }, force: true });
  const q = `/api/holemap?lat=44.05&lng=-90&holes=18&cid=${C.id}&course=${encodeURIComponent("Per Hole Golf Club")}`;
  const a = (await call(q)).j;
  ok(a.available && a.guidance !== "withheld" && a.assoc?.status === "review" && JSON.stringify(a.holdHoles) === "[5]" && a.geoState === "plausible", `E: 17 good holes and one 120-yard "par 4": the course is served, hole 5 alone is held (${a.assoc?.status}, hold ${JSON.stringify(a.holdHoles)}, ${a.geoState})`);
  await cat("savemap", { coordkey: `cid:${C.id}`, name: "admin", map: { available: true, holes, counts: { found: 18, greens: 18, bunkers: 0, water: 0 } }, force: true, provenance: "admin", verified: true });
  const v = (await call(q)).j;
  // P12 round 3 (owner directive): a verified map no longer keeps guidance on a hole the authoritative scorecard
  // contradicts. The geometry stays, the hole is flagged AND held; the other 17 keep their distances.
  ok(v.available && v.trusted === true && JSON.stringify(v.holdHoles) === "[5]" && JSON.stringify(v.conflict) === "[5]" && v.geoState === "verified" && v.guidance !== "withheld", `E: the same map once a person verified it: hole 5 is flagged and held, the rest keep guidance (conflict ${JSON.stringify(v.conflict)}, hold ${JSON.stringify(v.holdHoles)})`);
  const dup = holes.map((h) => (h.ref === 9 ? { ...h, ref: 8 } : h));
  await cat("savemap", { coordkey: `cid:${C.id}`, name: "osm", map: { available: true, holes: dup, counts: { found: 18, greens: 18, bunkers: 0, water: 0 } }, force: true, provenance: "osm", verified: false });
  const d = (await call(q)).j;
  ok(d.available && (d.holdHoles || []).includes(8) && (d.holdHoles || []).includes(5) && d.geoState === "incomplete", `E: a hole number mapped twice is held too, and a missing hole makes the course "incomplete" (${JSON.stringify(d.holdHoles)}, ${d.geoState})`);
}
// ---- F. identity ----
{ const nine = (n, off) => Array.from({ length: 9 }, (_, i) => ({ num: off + i + 1, par: 4, si: i + 1, yards: 380, nine: n }));
  const T = await cat("upsert", { name: "Three Nines Facility", where: "Test, WI", lat: 45.2, lng: -90.2, holes: [...nine("Red", 0), ...nine("White", 9), ...nine("Blue", 18)], source: "provider", coordSrc: "provider" });
  const i0 = await cat(`courseident?cid=${T.id}&lat=45.2&lng=-90.2`), i1 = await cat(`courseident?cid=${T.id}&lat=45.2&lng=-90.2&layout=${encodeURIComponent("n:red+blue")}`), i2 = await cat(`courseident?cid=${T.id}&lat=45.2&lng=-90.2&layout=${encodeURIComponent("n:red+gold")}`);
  ok(i0.ok === false && i0.reason === "layout-required" && i1.ok === true && i2.ok === false, `F: a 27-hole facility has no "whole course" map identity; the played nines must be named and must exist (${i0.reason}, ${i1.ok}, ${i2.reason})`);
  const far = await cat(`courseident?cid=${GW.id}&lat=44.0&lng=-88.0`);
  ok(far.ok === false && far.reason === "far", "F: a coordinate 300 km away is not this course");
  const ident = await cat(`courseident?cid=${GW.id}&lat=${CLUB.lat}&lng=${CLUB.lng}`);
  ok(ident.ok && ident.cid === GW.id && Math.abs(ident.lat - CLUB.lat) < 1e-6 && ident.sandbox === false, "F: a confirmed identity returns the canonical id and the catalog's own coordinate");
  ok((await cat(`courseident?cid=c_doesnotexist&lat=1&lng=1`)).ok === false, "F: an unknown id is refused");
}
// ---- G. stable OSM ids ----
{ const l1 = (await call(`/api/admin/courses/osmcourses?id=${GW.id}`, { admin: true })).j.courses || [];
  await mf.dispose(); mf = mkMf("reversed"); await mf.ready;
  const GW2 = await cat("upsert", { name: "Marquette Gc — Greywalls", where: "Marquette, MI", holes: GW_CARD, source: "provider", coordSrc: "provider", ...CLUB });
  const l2 = (await call(`/api/admin/courses/osmcourses?id=${GW2.id}`, { admin: true })).j.courses || [];
  const byId = (l) => Object.fromEntries(l.map((c) => [c.osmId, c]));
  const a = byId(l1), b = byId(l2); const ids = Object.keys(a);
  ok(l1.length >= 2 && l2.length === l1.length && ids.every((id) => b[id] && b[id].sig === a[id].sig && b[id].name === a[id].name), `G: with the provider's answer reversed, every OpenStreetMap id still names the same course and geometry (${ids.join(", ")})`);
  // (In this fixture the parser's own ordering happened to give both courses the same position either way; the
  //  position is no longer what a choice means, so the test asserts the ids and signatures, not the positions.)
}
// ---- H. ambiguous builds ----
{ const r = (await call(`/api/holemap?lat=${IRONC.lat}&lng=${IRONC.lng}&holes=18&course=${encodeURIComponent("Ironwood Golf Course")}`)).j;
  ok(r.available && r.ambiguous && (r.ambiguous.dup.length > 0 || r.ambiguous.suffixed > 0) && r.guidance === "withheld" && r.geoState === "conflicting", `H: three nines numbered 1-9 in one boundary: the blended build is flagged and its distances withheld (${JSON.stringify(r.ambiguous)}, ${r.guidance})`);
  const I = await cat("upsert", { name: "Ironwood Golf Course", where: "Sussex, WI", lat: IRONC.lat, lng: IRONC.lng, holes: Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1 })), source: "provider", coordSrc: "provider" });
  await call(`/api/holemap?lat=${IRONC.lat}&lng=${IRONC.lng}&holes=18&cid=${I.id}&course=${encodeURIComponent("Ironwood Golf Course")}`);
  await new Promise((r2) => setTimeout(r2, 300));
  ok(!(await saved(`cid:${I.id}`)).found, "H: and it is never banked as that course's shared map");
}
await mf.dispose();
console.log(`P12R map integrity: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
