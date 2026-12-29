// Finding a course: (1) a card service that does not answer is said, never kept as "no such course"; (2) a course no service has is found by its
// name on OpenStreetMap, and becomes a scorecard only when the map holds the whole one. The course, its outline and its holes are real captured
// OpenStreetMap data ((c) OpenStreetMap contributors, ODbL: worker/fixtures/osm_glen_erin.json). Every request to an outside service is faked here.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { readFileSync } from "node:fs";
import { inOutline, osmCard, osmHit, osmQueries, osmWhere, outlineBox } from "./osmcourse_bundle.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) { PASS++; if (process.env.V) console.log("  ok:", m); } else { FAIL++; console.log("  FAIL:", m); } };
const F = JSON.parse(readFileSync("worker/fixtures/osm_glen_erin.json", "utf8")), clone = (x) => JSON.parse(JSON.stringify(x));
const PAR = [4, 3, 4, 4, 4, 4, 3, 5, 4, 5, 4, 4, 4, 3, 4, 3, 4, 5], SI = [14, 18, 10, 6, 2, 8, 16, 4, 12, 1, 11, 3, 15, 13, 7, 17, 9, 5];

// ---- the card, from the holes alone
{
  const at = new Map(F.map.elements.filter((e) => e.type === "node").map((n) => [n.id, n]));
  const els = F.map.elements.filter((e) => e.type === "way").map((w) => ({ type: "way", id: w.id, tags: w.tags, geometry: w.nodes.map((n) => at.get(n)) })), ring = F.lookup[0].geojson;
  const edit = (f) => { const e = clone(els); f(e.filter((x) => x.tags.golf === "hole").sort((a, b) => a.tags.ref - b.tags.ref), e); return osmCard(ring, e); };
  const c = osmCard(ring, els);
  ok(c.ok && c.holes.length === 18 && c.holes.every((h, i) => h.num === i + 1 && h.par === PAR[i] && h.si === SI[i]), "all eighteen holes with the par and stroke index the map holds");
  ok(c.holes.every((h) => h.yards === 0), "no yardage is measured off the map: it stays unknown");
  const no = (r, why, m) => ok(!r.ok && r.reason === why, `${m} (${r.reason || "a card"})`);
  no(edit((h) => { delete h[4].tags.handicap; }), "incomplete", "one stroke index missing: no card"); no(edit((h) => { delete h[4].tags.par; }), "incomplete", "one par missing: no card");
  no(edit((h) => { h[4].tags.handicap = h[5].tags.handicap; }), "incomplete", "a stroke index twice: no card"); no(edit((h) => { h[4].tags.par = "4;5"; }), "incomplete", "a par that says two things: no card");
  no(edit((h) => { h[4].tags.par = "9"; }), "incomplete", "a par no golf hole has: no card"); no(edit((h, e) => { e.splice(e.indexOf(h[17]), 1); }), "incomplete", "seventeen holes: no card");
  no(edit((h) => { h[17].tags.ref = "17"; }), "several-courses", "a hole number twice is two courses in one place: no card"); no(edit((h) => { h.slice(9).forEach((x) => { x.tags["golf:course:name"] = "South"; }); }), "several-courses", "holes named for different courses: no card");
  no(osmCard(ring, els.filter((e) => e.tags.golf !== "hole")), "no-holes", "greens and tees but no holes: no card"); no(osmCard(null, els), "no-holes", "no outline: nothing is taken from around it");
  const nine = edit((h, e) => { h.slice(9).forEach((x) => e.splice(e.indexOf(x), 1)); h.slice(0, 9).sort((a, b) => a.tags.handicap - b.tags.handicap).forEach((x, i) => { x.tags.handicap = String(i + 1); }); }); ok(nine.ok && nine.holes.length === 9, "a nine-hole course is a course");
  const beside = edit((h, e) => { const x = clone(h[0]); x.id = 1; x.geometry.forEach((g) => { g.lon += 0.05; }); e.push(x); }); ok(beside.ok && beside.holes.length === 18, "a hole of the course next door is left out");
  const [lng, lat] = ring.coordinates[0][0], box = (d) => [[lng - d, lat - d], [lng + d, lat - d], [lng + d, lat + d], [lng - d, lat + d], [lng - d, lat - d]];
  ok(inOutline({ type: "MultiPolygon", coordinates: [[box(0.001)], [box(0.01)]] }, lat + 0.005, lng) && !inOutline({ type: "MultiPolygon", coordinates: [[box(0.001)]] }, lat + 0.005, lng) && !inOutline({ type: "Point", coordinates: [lng, lat] }, lat, lng), "an outline in several parts counts every part, and a point has no inside");
  const b = outlineBox(ring), my = 111320, mx = my * Math.cos((b.lat * Math.PI) / 180); ok(ring.coordinates[0].every(([x, y]) => Math.abs(y - b.lat) * my < b.half && Math.abs(x - b.lng) * mx < b.half) && b.half < 1500 && !outlineBox({ type: "Point", coordinates: [lng, lat] }) && !outlineBox({ type: "Polygon", coordinates: [box(1)] }), `the square asked for holds the whole outline, never part of it (${b.half} m)`);
  ok(osmWhere({ town: "Exeter", "ISO3166-2-lvl4": "CA-ON", country: "Canada" }) === "Exeter, ON" && osmWhere({ city: "St Andrews", "ISO3166-2-lvl4": "GB-SCT", country: "United Kingdom" }) === "St Andrews, United Kingdom" && osmWhere(null) === "", "places read the way the card services write them");
  ok(osmQueries("  glen   erin ").join("|") === "glen erin|glen erin golf course" && osmQueries("Pebble Beach Golf Links").join("|") === "Pebble Beach Golf Links|Pebble Beach golf course" && osmQueries("lawsonia golf course").length === 1 && osmQueries("Golf Club").join("|") === "Golf Club|Golf golf course", "the words as typed first, then the name as a golf course");
  const p = F.search[0]; ok(osmHit(p)?.id === "osm_w23811015" && !osmHit({ ...p, type: "residential" }) && !osmHit({ ...p, osm_type: "node" }) && !osmHit({ ...p, name: "" }) && !osmHit({ ...p, lat: "x" }), "only a golf course with a name, an outline and a position is a listing");
}

// ---- the running server
const calls = []; let names = "real", holes = "real", gca = 200, gc = 200, found = [];
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", GOLF_API_KEY: "a", GOLFCORE_KEY: "b", PROV_LIMIT: "40", TEST_MODE: "1" },
  outboundService: async (req) => {
    const u = new URL(req.url), say = (b, s = 200) => new Response(typeof b === "string" ? b : JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } }); calls.push(u);
    if (u.hostname === "api.golfcourseapi.com") return gca === "junk" ? say("<html>") : gca === 200 ? say({ courses: found }) : say({ error: "no" }, gca);
    if (/golfcore/.test(u.hostname)) return gc === 200 ? say({ courses: [] }) : say({}, gc);
    if (u.hostname === "nominatim.openstreetmap.org") { if (names === "down") return say("busy", 503); if (u.pathname === "/lookup") return say(/^W23811015$/.test(u.searchParams.get("osm_ids")) ? F.lookup : []); return say(/glen erin.*golf/i.test(u.searchParams.get("q")) ? F.search : []); }
    if (/overpass/.test(u.hostname)) return say("<html>busy</html>");
    if (u.hostname === "api.openstreetmap.org") { if (holes === "down") return say("busy", 503); const m = clone(F.map); if (holes === "partial") delete m.elements.find((e) => e.tags?.golf === "hole" && e.tags.ref === "7").tags.handicap; return say(m); }
    return new Response("no network in test", { status: 599 });
  },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
let ip = 0; const get = async (p, h = {}) => { const r = await mf.dispatchFetch("http://127.0.0.1:8787" + p, { headers: { "cf-connecting-ip": `198.51.100.${++ip % 250}`, ...h } }); return { s: r.status, ...(await r.json().catch(() => ({}))) }; };
const search = (q, h) => get(`/api/courses/search?q=${encodeURIComponent(q)}`, h), map = (q, h) => get(`/api/courses/map?q=${encodeURIComponent(q)}`, h), n = (re) => calls.filter((u) => re.test(u.hostname + u.pathname)).length;
const until = async (f, ms = 10000) => { const t = Date.now(); for (;;) { const v = await f(); if (v || Date.now() - t > ms) return v; await new Promise((r) => setTimeout(r, 60)); } };
const LISTING = [{ id: 501, club_name: "Quarry Bend", course_name: "", location: { city: "Dells", state: "WI" } }];

{ // 1. no answer is not "no course"
  gca = 503; found = LISTING; let a = await search("quarry"); ok(a.s === 200 && a.courses.length === 0 && a.unavailable === true, "the service failed: the search says it is unavailable");
  gca = 200; a = await search("quarry"); ok(a.courses.length === 1 && !("unavailable" in a), "it answers again: the same search finds the course at once, nothing was kept from the failure");
  const k = n(/golfcourseapi/); a = await search("quarry"); ok(a.courses.length === 1 && n(/golfcourseapi/) === k, "a real answer is kept for the next golfer");
  found = []; a = await search("nowhere links"); ok(a.courses.length === 0 && !("unavailable" in a), "both services answered and neither knows it: no match, and nothing is called unavailable");
  gca = "junk"; a = await search("bend one"); ok(a.unavailable === true, "an answer that is not a list is no answer"); gca = 200;
  gc = 500; found = LISTING; a = await search("quarry bend"); ok(a.courses.length === 1 && a.unavailable === true, "one service of two is down: what the other has is shown, and the golfer is told the list may be short"); gc = 200;
  const same = { "cf-connecting-ip": "203.0.113.9" }; for (let i = 0; i < 40; i++) await search("budget " + i, same);
  const over = await until(async () => { const x = await search("quite new " + ip++, same); return x.unavailable ? x : null; }); ok(over?.courses.length === 0, "past an address's own limit a new search is unavailable, not empty");
}
{ // 2. a service that says no is left alone, then asked again
  gca = 429; await search("limit one"); const k = n(/golfcourseapi/); const a = await search("limit two"); ok(a.unavailable === true && n(/golfcourseapi/) === k, "over its limit: the next search does not ask it again, and still says so");
  const st = await until(async () => { const d = await get("/api/admin/courses/dashboard", { "x-admin-key": "K" }); return d.provider?.search?.some((x) => x.status === 429) ? d.provider.search : null; });
  ok(st?.some((x) => x.service === "GolfCourseAPI" && x.status === 429 && x.n === 1) && st.some((x) => x.service === "GolfCore" && x.status === 500), `the platform owner sees which service refused and why (${JSON.stringify(st)?.slice(0, 200)})`);
}
let glen;
{ // 3. by name on the map
  const k = calls.length; await search("glen erin"); ok(calls.slice(k).every((u) => !/openstreetmap/.test(u.hostname)), "typing never asks the map");
  names = "down"; let a = await map("glen erin"); ok(a.unavailable === true && a.courses.length === 0, "the map did not answer: said, not kept");
  names = "real"; a = await map("glen erin"); ok(a.courses.length === 1 && a.courses[0].name === "Glen Erin Golf Club" && a.courses[0].where === "Janesville, WI" && a.courses[0].id === "osm_w23811015" && a.courses[0].saved === false, `found by name with its town (${JSON.stringify(a.courses)})`);
  const q = calls.filter((u) => /nominatim/.test(u.hostname) && u.pathname === "/search").slice(-2).map((u) => u.searchParams.get("q")); ok(q.join("|") === "glen erin|glen erin golf course", "the words as typed, then as a golf course");
  const k2 = n(/nominatim/); a = await map("Glen  Erin"); ok(a.courses.length === 1 && n(/nominatim/) === k2, "the next golfer's same search asks nobody");
  a = await map("no such place"); ok(a.courses.length === 0 && !a.unavailable, "nothing by that name: a plain empty answer"); ok((await map("gl")).courses.length === 0, "two letters ask nothing");
}
{ // at most one a second, from everybody together
  const t = []; const was = calls.length; const t0 = Date.now(); await Promise.all(["alpha golf course", "bravo golf course", "delta golf course"].map((x) => map(x).then(() => t.push(Date.now() - t0)))); ok(calls.length - was === 3 && Math.max(...t) >= 2000, `three golfers at once are asked one after the other (${t.join(", ")} ms)`);
}
{ // 4. choosing it
  holes = "down"; let a = await get("/api/courses/osm_w23811015"); ok(a.s === 503, "the holes could not be read: try again, never 'no scorecard'");
  holes = "partial"; a = await get("/api/courses/osm_w23811015"); ok(a.s === 404 && a.error === "no-card" && a.reason === "incomplete", "a stroke index is missing on the map: the golfer scans the card, nothing is guessed"); ok(!(await search("glen erin")).courses.length, "and nothing was saved");
  { const u = calls.filter((x) => x.hostname === "api.openstreetmap.org").at(-1), [w, s, e, nn] = u.searchParams.get("bbox").split(",").map(Number); ok(F.lookup[0].geojson.coordinates[0].every(([x, y]) => x > w && x < e && y > s && y < nn), "the holes are asked for the whole course"); }
  holes = "real"; a = await get("/api/courses/osm_w23811015"); glen = a;
  ok(a.s === 200 && /^c_/.test(a.id) && a.name === "Glen Erin Golf Club" && a.where === "Janesville, WI" && a.holes.length === 18 && a.holes.every((h, i) => h.par === PAR[i] && h.si === SI[i] && !h.yards), `the course, ready to play (${a.s} ${a.id})`);
  ok(Math.abs(a.lat - 42.6085) < 0.01 && Math.abs(a.lng + 89.0432) < 0.01 && !(a.tees || []).length && !a.verified, "with its place, no invented tee, and not called verified");
  const s = (await search("glen erin")).courses; ok(s.length === 1 && s[0].id === a.id && s[0].saved && !s[0].verified, "every golfer's search finds it from now on");
  const k = calls.length, b = await get("/api/courses/osm_w23811015"); ok(b.id === a.id && calls.length === k, "choosing the map's listing again opens the same record and asks nobody");
  ok((await get("/api/courses/osm_w999")).s === 404 && (await get("/api/courses/osm_x5")).s !== 200 && (await get("/api/courses/osm_w23811015%27")).s !== 200, "an id that is no course is no course");
}
{ // 5. everyday golf yes, an event no; and the map never steers a scorecard
  const post = async (b) => { const r = await mf.dispatchFetch("http://127.0.0.1:8787/api/round", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.77" }, body: JSON.stringify(b) }); return { s: r.status, ...(await r.json().catch(() => ({}))) }; };
  const holes0 = glen.holes.map((h) => ({ num: h.num, par: h.par, si: h.si, yards: 0 })), rd = { name: "R", courseName: glen.name, courseWhere: glen.where, courseId: glen.id, lat: glen.lat, lng: glen.lng, course: holes0, players: [{ id: "p1", name: "A", hcp: 8 }] };
  const ev = await post({ ...rd, roundType: "tournament", format: "net" }); ok(ev.s >= 400 && ev.error === "course-card-from-map" && !ev.code, `an event is refused until the scorecard is scanned (${ev.s} ${ev.error})`);
  const day = await post({ ...rd, tees: [{ name: "Tees", total: 0, holes: holes0 }], defaultTee: "Tees", teeName: "Tees" }); ok(day.s === 200 && !!day.code, "an everyday round starts on it");
  await new Promise((r) => setTimeout(r, 400)); const after = await get(`/api/courses/${glen.id}`); ok(after.version === glen.version && after.provenance === "osm" && !after.needsReview && !(after.tees || []).length, `and leaves the shared card as it was (${after.version} ${after.provenance} ${after.needsReview})`);
  const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"), CAT = ns.get(ns.idFromName("global")), up = async (b) => (await CAT.fetch("https://do/upsert", { method: "POST", body: JSON.stringify(b) })).json(), raw = async (id) => (await CAT.fetch("https://do/getraw?id=" + id)).json();
  const r = await raw(glen.id); ok(r.provenance === "osm" && r.authoritative === false && r.coordSrc === "geometry" && r.ext.osm === "w23811015", "it is on file as the map's card, not an authority");
  const card = PAR.map((par, i) => ({ num: i + 1, par, si: SI[i], yards: [165, 390, 520][par - 3] })), at = { lat: glen.lat, lng: glen.lng };
  const u = await up({ name: glen.name, where: glen.where, ...at, coordSrc: "provider", holes: card, tees: [{ name: "White", holes: card }], defaultTee: "White", ext: { gca: "77" }, source: "provider" }), r2 = await raw(glen.id);
  ok(u.id === glen.id && r2.provenance === "provider" && r2.tees?.length === 1 && r2.holes[0].yards === 390, "a card service's own card, with yardages, takes its place on the same record");
  const w = await up({ name: glen.name, where: glen.where, ...at, coordSrc: "geometry", holes: card.map((h) => ({ ...h, par: 4, yards: 0 })), ext: { osm: "w23811015" }, source: "osm" }), r3 = await raw(glen.id);
  ok(w.id === glen.id && w.kept === true && JSON.stringify(r3.holes) === JSON.stringify(r2.holes) && r3.provenance === "provider" && r3.version === r2.version, "and the map never changes a card that is there");
}
console.log(`Course search: services that do not answer, and courses found on the map: ${PASS} passed, ${FAIL} failed`);
await mf.dispose(); process.exit(FAIL ? 1 : 0);
