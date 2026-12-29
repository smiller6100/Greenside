// Finding a course: (1) a card service that does not answer is said, never kept as "no such course"; (2) a course no service has is found by its
// name on OpenStreetMap, opens at once with what the map holds, and becomes a scorecard only when the map holds the whole one AND says how many holes the
// course has; (3) the golfer's own scan completes the course that was picked, on one record, and nothing weaker replaces it. The course, its outline and its holes are real captured
// OpenStreetMap data ((c) OpenStreetMap contributors, ODbL: worker/fixtures/osm_glen_erin.json). Every request to an outside service is faked here.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { readFileSync } from "node:fs";
import { inOutline, osmCard, osmDeclared, osmHit, osmQueries, osmWhere, osmWhy, otherCourses, outlineBox } from "./osmcourse_bundle.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) { PASS++; if (process.env.V) console.log("  ok:", m); } else { FAIL++; console.log("  FAIL:", m); } };
const F = JSON.parse(readFileSync("worker/fixtures/osm_glen_erin.json", "utf8")), clone = (x) => JSON.parse(JSON.stringify(x));
const PAR = [4, 3, 4, 4, 4, 4, 3, 5, 4, 5, 4, 4, 4, 3, 4, 3, 4, 5], SI = [14, 18, 10, 6, 2, 8, 16, 4, 12, 1, 11, 3, 15, 13, 7, 17, 9, 5];

// ---- the card, from the holes alone
{
  const at = new Map(F.map.elements.filter((e) => e.type === "node").map((n) => [n.id, n]));
  const els = F.map.elements.filter((e) => e.type === "way").map((w) => ({ type: "way", id: w.id, tags: w.tags, geometry: w.nodes.map((n) => at.get(n)) })), ring = F.lookup[0].geojson, D18 = { tags: { "golf:course": "18_hole" } }, D9 = { tags: { holes: "9" } };
  const edit = (f, o = D18) => { const e = clone(els); f(e.filter((x) => x.tags.golf === "hole").sort((a, b) => a.tags.ref - b.tags.ref), e); return osmCard(ring, e, o); };
  const c = osmCard(ring, els, D18);
  ok(c.ok && c.holes.length === 18 && c.holes.every((h, i) => h.num === i + 1 && h.par === PAR[i] && h.si === SI[i]), "all eighteen holes with the par and stroke index the map holds");
  ok(c.holes.every((h) => h.yards === 0), "no yardage is measured off the map: it stays unknown");
  const no = (r, why, m) => ok(!r.ok && r.reason === why, `${m} (${r.reason || "a card"})`);
  no(edit((h) => { delete h[4].tags.handicap; }), "incomplete", "one stroke index missing: no card"); no(edit((h) => { delete h[4].tags.par; }), "incomplete", "one par missing: no card");
  no(edit((h) => { h[4].tags.handicap = h[5].tags.handicap; }), "incomplete", "a stroke index twice: no card"); no(edit((h) => { h[4].tags.par = "4;5"; }), "incomplete", "a par that says two things: no card");
  no(edit((h) => { h[4].tags.par = "9"; }), "incomplete", "a par no golf hole has: no card"); no(edit((h, e) => { e.splice(e.indexOf(h[17]), 1); }, {}), "incomplete", "seventeen holes: no card");
  no(edit((h) => { h[17].tags.ref = "17"; }), "several-courses", "a hole number twice is two courses in one place: no card"); no(edit((h) => { h.slice(9).forEach((x) => { x.tags["golf:course:name"] = "South"; }); }), "several-courses", "holes named for different courses: no card");
  no(osmCard(ring, els.filter((e) => e.tags.golf !== "hole"), D18), "no-holes", "greens and tees but no holes: no card"); no(osmCard(null, els), "no-holes", "no outline: nothing is taken from around it");
  // Nine valid holes do not make a nine-hole course: the map has to say so itself.
  const half = (h, e) => { h.slice(9).forEach((x) => e.splice(e.indexOf(x), 1)); h.slice(0, 9).sort((a, b) => a.tags.handicap - b.tags.handicap).forEach((x, i) => { x.tags.handicap = String(i + 1); }); }, said = (tags) => ({ tags });
  no(edit(half, {}), "count-unknown", "nine of the eighteen, renumbered, and nothing says how many holes the course has: no card"); no(edit(() => {}, {}), "count-unknown", "eighteen whole holes and nothing says that is all of it: no card");
  no(edit(half), "count-differs", "nine mapped holes of a course that says it has eighteen: no card"); no(edit(half, said({ "golf:par": "71" })), "count-differs", "nine mapped holes of a par 71: no card");
  for (const v of ["27_hole", "36_hole"]) no(edit(() => {}, said({ "golf:course": v })), "count-differs", `eighteen mapped holes of a ${v} course: no card`);
  no(edit(() => {}, said({ "golf:course": "18_hole", holes: "27" })), "count-unknown", "tags that contradict each other say nothing"); no(edit((h) => { delete h[4].tags.ref; }), "incomplete", "a hole without its number: no card");
  const nine = edit(half, D9); ok(nine.ok && nine.holes.length === 9 && nine.holes.every((h, i) => h.num === i + 1 && h.par === PAR[i]), "a course that says it has nine holes, and has them, is a nine-hole course"); ok(edit(half, said({ "golf:par": "35" })).ok && edit(() => {}, said({ "golf:par": "71" })).ok, "the course's own total par is evidence too");
  ok(osmDeclared({ "golf:course": "18_hole" }).holes === 18 && osmDeclared({ "golf:holes": "9" }).holes === 9 && osmDeclared({ holes: "18 holes" }).holes === 18 && osmDeclared({ holes: "9;18" }).holes === null && osmDeclared({ "golf:course": "putting" }).holes === null && osmDeclared(null).par === null, "what an outline says about its course is read, and only that");
  // What opens when it is not proven: what is known, and blanks. Never a guess.
  const u = edit((h) => { delete h[4].tags.handicap; delete h[7].tags.par; }, {}); ok(u.holes.length === 18 && u.mapped === 18 && u.holes[4].si === 0 && u.holes[3].si === SI[3] && u.holes[17].si === SI[17] && u.holes[4].par === PAR[4] && u.holes[7].par === 0 && u.holes[0].par === PAR[0], "a value the map does not have is unknown, the others are shown");
  ok(edit(half, {}).holes.length === 9 && edit(half).holes.length === 18 && edit(half).holes.slice(9).every((h) => !h.par && !h.si), "nine holes are shown for one to nine; a course that says eighteen shows eighteen, the unmapped ones blank");
  ok(edit((h) => { h[17].tags.ref = "17"; }).holes.every((h) => !h.par && !h.si), "holes of more than one course are shown as none"); ok(/18 mapped holes.*nothing says how many holes/.test(osmWhy(edit(() => {}, {}), {})) && /9 mapped holes; the course says 18 holes/.test(osmWhy(edit(half), D18.tags)), "and why is said in words for Course Data Admin");
  const beside = edit((h, e) => { const x = clone(h[0]); x.id = 1; x.geometry.forEach((g) => { g.lon += 0.05; }); e.push(x); }); ok(beside.ok && beside.holes.length === 18, "a hole of the course next door is left out");
  // Courses that share ground: a small one inside a big one keeps its own holes, and an excluded piece is not part of the course.
  const pts = (e) => e.geometry.flatMap((g) => [[g.lon, g.lat]]), around = (hs) => { const p = hs.flatMap(pts), x = p.map((q) => q[0]), y = p.map((q) => q[1]), d = 0.0002, [a, b, c1, d1] = [Math.min(...x) - d, Math.min(...y) - d, Math.max(...x) + d, Math.max(...y) + d]; return [[a, b], [c1, b], [c1, d1], [a, d1], [a, b]]; };
  const all = els.filter((e) => e.tags.golf === "hole").sort((a, b) => a.tags.ref - b.tags.ref), short = [1, 2, 3].map((k) => ({ type: "way", id: 900 + k, tags: { golf: "hole", ref: String(k), par: "3", handicap: String(k) }, geometry: [0, 1, 2].map((q) => { const [x, y] = ring.coordinates[0][0]; const cx = ring.coordinates[0].reduce((a, v) => a + v[0], 0) / ring.coordinates[0].length, cy = ring.coordinates[0].reduce((a, v) => a + v[1], 0) / ring.coordinates[0].length; return { lon: cx + (x - cx) * 0 + q * 0.00001 + k * 0.00005, lat: cy + (y - cy) * 0 + q * 0.00001 }; }) }));
  const par3 = around(short), way = { type: "way", id: 77, tags: { leisure: "golf_course", name: "The Short Course" }, geometry: par3.map(([lon, lat]) => ({ lat, lon })) };
  no(osmCard(ring, [...els, ...short], D18), "several-courses", "a short course inside the outline, drawn without its own outline: no card"); { const o = otherCourses([way, { ...way, id: 23811015 }], "w23811015"); const x = osmCard(ring, [...els, ...short], { ...D18, others: o, name: "Glen Erin Golf Club" }); ok(o.length === 1 && x.ok && x.holes.length === 18 && x.holes.every((h, i) => h.par === PAR[i]), "with its own outline its holes are its own, and the big course is whole"); }
  { const cut = around([all[6]]), hole = { type: "Polygon", coordinates: [ring.coordinates[0], cut] }, mid = all[6].geometry[0]; ok(inOutline(ring, mid.lat, mid.lon) && !inOutline(hole, mid.lat, mid.lon) && !osmCard(hole, els, D18).ok, "ground cut out of the outline is not the course: a point and a hole in it are outside"); }
  { const same = { name: "Another Name", outline: { type: "Polygon", coordinates: [ring.coordinates[0].map(([x, y]) => [x * (1 - 1e-10), y])] } }; ok(osmCard(ring, els, { ...D18, others: [same], name: "Glen Erin Golf Club" }).ok, "the same ground drawn twice does not take the holes from either"); }
  { const rel = { type: "relation", id: 5, tags: { leisure: "golf_course", name: "Whole Club" }, members: [{ type: "way", ref: 77, role: "outer", geometry: way.geometry }] }; ok(otherCourses([way, rel], "r5").length === 0 && otherCourses([way, rel], "w1").length === 2, "the pieces a course is made of are not other courses"); }
  const [lng, lat] = ring.coordinates[0][0], box = (d) => [[lng - d, lat - d], [lng + d, lat - d], [lng + d, lat + d], [lng - d, lat + d], [lng - d, lat - d]];
  ok(inOutline({ type: "MultiPolygon", coordinates: [[box(0.001)], [box(0.01)]] }, lat + 0.005, lng) && !inOutline({ type: "MultiPolygon", coordinates: [[box(0.001)]] }, lat + 0.005, lng) && !inOutline({ type: "Point", coordinates: [lng, lat] }, lat, lng), "an outline in several parts counts every part, and a point has no inside");
  const b = outlineBox(ring), my = 111320, mx = my * Math.cos((b.lat * Math.PI) / 180); ok(ring.coordinates[0].every(([x, y]) => Math.abs(y - b.lat) * my < b.half && Math.abs(x - b.lng) * mx < b.half) && b.half < 1500 && !outlineBox({ type: "Point", coordinates: [lng, lat] }) && !outlineBox({ type: "Polygon", coordinates: [box(1)] }), `the square asked for holds the whole outline, never part of it (${b.half} m)`);
  ok(osmWhere({ town: "Exeter", "ISO3166-2-lvl4": "CA-ON", country: "Canada" }) === "Exeter, ON" && osmWhere({ city: "St Andrews", "ISO3166-2-lvl4": "GB-SCT", country: "United Kingdom" }) === "St Andrews, United Kingdom" && osmWhere(null) === "", "places read the way the card services write them");
  ok(osmQueries("  glen   erin ").join("|") === "glen erin|glen erin golf course" && osmQueries("Pebble Beach Golf Links").join("|") === "Pebble Beach Golf Links|Pebble Beach golf course" && osmQueries("lawsonia golf course").length === 1 && osmQueries("Golf Club").join("|") === "Golf Club|Golf golf course", "the words as typed first, then the name as a golf course");
  const p = F.search[0]; ok(osmHit(p)?.id === "osm_w23811015" && !osmHit({ ...p, type: "residential" }) && !osmHit({ ...p, osm_type: "node" }) && !osmHit({ ...p, name: "" }) && !osmHit({ ...p, lat: "x" }), "only a golf course with a name, an outline and a position is a listing");
}

// ---- the running server
const calls = []; let names = "real", holes = "real", tags = null, gca = 200, gc = 200, found = [];
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", GOLF_API_KEY: "a", GOLFCORE_KEY: "b", PROV_LIMIT: "40", TEST_MODE: "1" },
  outboundService: async (req) => {
    const u = new URL(req.url), say = (b, s = 200) => new Response(typeof b === "string" ? b : JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } }); calls.push(u);
    if (u.hostname === "api.golfcourseapi.com") return gca === "junk" ? say("<html>") : gca === 200 ? say({ courses: found }) : say({ error: "no" }, gca);
    if (/golfcore/.test(u.hostname)) return gc === 200 ? say({ courses: [] }) : say({}, gc);
    if (u.hostname === "nominatim.openstreetmap.org") { if (names === "down") return say("busy", 503); if (u.pathname === "/lookup") { const id = u.searchParams.get("osm_ids"), nm = { W23811015: "Glen Erin Golf Club", W23811016: "Prairie Nine Golf Club" }[id]; return say(nm ? [{ ...clone(F.lookup[0]), osm_id: Number(id.slice(1)), name: nm, ...(tags && u.searchParams.get("extratags") === "1" ? { extratags: tags } : {}) }] : []); } return say(/glen erin.*golf/i.test(u.searchParams.get("q")) ? F.search : []); }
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
  const shown = (x, why) => x.s === 200 && x.id === "osm_w23811015" && x.name === "Glen Erin Golf Club" && x.unconfirmed === why && x.provenance === "osm" && x.verified === false && !x.tees.length && Math.abs(x.lat - 42.6085) < 0.01;
  holes = "partial"; a = await get("/api/courses/osm_w23811015"); ok(shown(a, "incomplete") && a.holes.length === 18 && a.holes[6].si === 0 && a.holes[0].si === SI[0] && a.holes[0].par === PAR[0], `a stroke index is missing on the map: the course still opens, and that one value is unknown (${a.s} ${a.unconfirmed})`);
  holes = "real"; a = await get("/api/courses/osm_w23811015"); ok(shown(a, "count-unknown") && a.holes.every((h, i) => h.par === PAR[i] && !h.yards), "eighteen whole holes and nothing says that is all of the course: it opens, unconfirmed");
  tags = { "golf:course": "27_hole" }; a = await get("/api/courses/osm_w23811015"); ok(shown(a, "count-differs"), "the course says it has more holes than the map: it opens, unconfirmed"); ok(!(await search("glen erin")).courses.length, "and nothing was saved from any of it");
  const mc = await until(async () => { const d = await get("/api/admin/courses/mapcenter?view=missing", { "x-admin-key": "K" }); return (d.missing || []).find((m) => m.name === "Glen Erin Golf Club" && /27 holes/.test(m.why || "")) ? d.missing : null; });
  ok(mc?.filter((m) => m.name === "Glen Erin Golf Club").length === 1 && mc[0].n === 0 && mc[0].located, `Course Data Admin has it once, with what does not match and no round counted (${JSON.stringify(mc)?.slice(0, 300)})`);
  { const u = calls.filter((x) => x.hostname === "api.openstreetmap.org").at(-1), [w, s, e, nn] = u.searchParams.get("bbox").split(",").map(Number); ok(F.lookup[0].geojson.coordinates[0].every(([x, y]) => x > w && x < e && y > s && y < nn), "the holes are asked for the whole course"); }
  tags = { "golf:course": "18_hole" }; a = await get("/api/courses/osm_w23811015"); glen = a;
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
{ // 6. the course nobody could confirm: played, marked, never an event; then a golfer's scan completes it, on one record
  tags = null; const ID = "osm_w23811016", ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"), CAT = ns.get(ns.idFromName("global")), raw = async (id) => (await CAT.fetch("https://do/getraw?id=" + id)).json();
  let nip = 0; const post = async (b) => { const r = await mf.dispatchFetch("http://127.0.0.1:8787/api/round", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113." + (80 + nip++) }, body: JSON.stringify(b) }); return { s: r.status, ...(await r.json().catch(() => ({}))) }; }, state = async (c) => get(`/api/round/${c}`), mine = async () => (await search("prairie nine")).courses;
  const c = await get("/api/courses/" + ID), bare = c.holes.map((h) => ({ num: h.num, par: h.par, si: h.si, yards: 0 })), players = [{ id: "p1", name: "A", hcp: 8 }]; ok(c.s === 200 && c.unconfirmed === "count-unknown" && c.holes.length === 18, `another course opens unconfirmed (${JSON.stringify(c).slice(0, 200)})`);
  const rd = { name: "R", courseName: c.name, courseWhere: c.where, courseId: ID, lat: c.lat, lng: c.lng, course: bare, players, teeName: "Tees", tees: [{ name: "Tees", total: 0, holes: bare }] };
  const d1 = await post(rd), s1 = await state(d1.code); ok(d1.s === 200 && s1.cardFrom === "map" && !s1.courseId && s1.osmId === ID && s1.course.length === 18, `an everyday round starts on it, and the round says its card is the map's (${s1.cardFrom} ${s1.courseId})`);
  const typed = bare.map((h, i) => (i ? h : { ...h, par: 5 })), d2 = await post({ ...rd, course: typed, tees: [{ name: "Tees", total: 0, holes: typed }] }), s2 = await state(d2.code); ok(s2.cardFrom === "map" && s2.course[0].par === 5, "one par changed by hand does not make it a scorecard");
  await new Promise((r) => setTimeout(r, 300)); ok(!(await mine()).length, "and neither round saved the map's card as a course");
  for (const more of [{}, { courseSource: "custom" }]) { const e = await post({ ...rd, ...more, roundType: "tournament", format: "net" }); ok(e.s >= 400 && e.error === "course-card-from-map" && !e.code, `an event is refused on it${more.courseSource ? ", however it is called" : ""} (${e.s} ${e.error})`); }
  const forged = await post({ ...rd, courseId: null, cardFrom: undefined, course: bare }), sf = await state(forged.code); ok(!sf.osmId && sf.course.length === 18, "a round without the course's id carries none");
  // the scan: eighteen holes with yardages, a rating, a slope and one stroke index the photo did not give
  const card = PAR.map((par, i) => ({ num: i + 1, par, si: SI[i], yards: [165, 390, 520][par - 3] })), tee = { name: "White", total: card.reduce((a, h) => a + h.yards, 0), rating: 71.2, slope: 128, holes: card }, front = card.slice(0, 9);
  const d3 = await post({ ...rd, courseName: "PRAIRIE 9 G.C.", course: front, tees: [{ ...tee, holes: front }], teeName: "White", catalogHoles: card, catalogTees: [tee], cardScanned: true }), s3 = await state(d3.code); ok(d3.s === 200 && /^c_/.test(s3.courseId || "") && !s3.cardFrom && !s3.cardScanned && !s3.osmId, `a round on the scanned card is on the course's own record and is not the map's any more (${s3.courseId} ${s3.cardFrom})`);
  const l = await mine(), r = await raw(s3.courseId); ok(l.length === 1 && l[0].id === s3.courseId && r.name === "Prairie Nine Golf Club" && r.where === "Janesville, WI" && r.ext.osm === "w23811016" && r.coordSrc === "geometry", `one record, with the course's own name, place and map id, not the photo's (${r.name}; ${r.where})`);
  ok(r.holes.length === 18 && r.tees.length === 1 && r.tees[0].holes[10].yards === card[10].yards && r.tees[0].rating === 71.2 && r.tees[0].slope === 128 && r.provenance === "scan-user" && !r.authoritative, `nine holes were played and the whole card is kept, as a golfer's scan, not as an authority (${r.holes.length} ${r.provenance})`);
  const again = await get("/api/courses/" + ID); ok(again.id === s3.courseId && again.tees.length === 1 && !again.unconfirmed, "the next golfer who picks the map's listing gets the whole card");
  // nothing weaker takes its place
  const v = r.version, d4 = await post({ ...rd, courseId: ID }), s4 = await state(d4.code); await new Promise((x) => setTimeout(x, 300)); const r4 = await raw(s3.courseId); ok(r4.version === v && r4.tees[0].holes[10].yards === card[10].yards && r4.provenance === "scan-user", `a round from an old map card leaves it alone (${r4.version} ${r4.provenance})`); ok((await mine()).length === 1 && s4.cardFrom === "map", "adds no second course, and is still marked");
  // a map card that was confirmed by its own tags is still only the map's when it is played
  tags = { "golf:course": "18_hole" }; const g = await raw(glen.id); ok(g.provenance === "provider", "the other course kept its own card");
}
{ // 7. a card proven by the map and saved: a round on it is marked by the server, whatever the app says; a scan replaces it, also with another hole count
  const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"), CAT = ns.get(ns.idFromName("global")), up = async (b) => (await CAT.fetch("https://do/upsert", { method: "POST", body: JSON.stringify(b) })).json(), raw = async (id) => (await CAT.fetch("https://do/getraw?id=" + id)).json();
  const nine = PAR.slice(0, 9).map((par, i) => ({ num: i + 1, par, si: i + 1, yards: 0 })), at = { lat: 44.1, lng: -90.2 }, m = await up({ name: "Cedar Hollow Golf Course", where: "Mauston, WI", ...at, coordSrc: "geometry", holes: nine, ext: { osm: "w5550001" }, source: "osm" });
  const post = async (b, ip) => { const r = await mf.dispatchFetch("http://127.0.0.1:8787/api/round", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": ip }, body: JSON.stringify(b) }); return { s: r.status, ...(await r.json().catch(() => ({}))) }; };
  const rd = { name: "R", courseName: "Cedar Hollow Golf Course", courseWhere: "Mauston, WI", courseId: m.id, ...at, players: [{ id: "p1", name: "A", hcp: 8 }] }, a = await post({ ...rd, course: nine }, "203.0.113.120"), s = await get(`/api/round/${a.code}`); ok(s.courseId === m.id && s.cardFrom === "map", `a round on a saved map card is marked without the app saying so (${s.cardFrom})`);
  const edited = nine.map((h, i) => (i ? h : { ...h, par: 5 })); await up({ ...rd, name: rd.courseName, where: rd.courseWhere, holes: edited, source: "round" }); let r = await raw(m.id); ok(r.provenance === "osm" && r.holes[0].par === PAR[0], "a par changed by hand does not turn it into somebody's scorecard");
  const card = PAR.map((par, i) => ({ num: i + 1, par, si: SI[i], yards: [165, 390, 520][par - 3] })), b = await post({ ...rd, course: card, tees: [{ name: "Blue", total: 1, holes: card }], teeName: "Blue", cardScanned: true }, "203.0.113.121"), s2 = await get(`/api/round/${b.code}`); r = await until(async () => { const x = await raw(m.id); return x.holes.length === 18 ? x : null; });
  ok(b.s === 200 && !s2.cardFrom && r?.holes.length === 18 && r.provenance === "scan-user" && r.ext.osm === "w5550001", `the scanned card says how many holes the course has, on the same record (${r?.holes.length} ${r?.provenance})`);
}
console.log(`Course search: services that do not answer, and courses found on the map: ${PASS} passed, ${FAIL} failed`);
await mf.dispose(); process.exit(FAIL ? 1 : 0);
