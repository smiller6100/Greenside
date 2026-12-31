// P3 — catalog provenance, identification, contribution, course QA and Cup snapshot gate, against the REAL
// worker bundle + Durable Objects (miniflare). No network: no provider keys, no Overpass (saved maps only).
//   * Hole 8 root cause: a later everyday round on another tee no longer rewrites the shared card/default tee.
//   * Verified cards are write-protected (differing rounds become candidates).
//   * /api/courses/identify: confident tee-recognised match from printed text; ambiguous; none.
//   * /api/courses/contribute: refused (golfers add no courses); /api/courses/wanted files one task per course
//     never overwritten (candidate), test-env refused.
//   * /api/admin/courses/qa: admin-gated; card checks + card-vs-map with back-tee cause from a SAVED map.
//   * Cup addCourse: tee/layout/rating/slope recorded; bad card rejected; locked snapshot never re-pointed.
// Run: node worker/p3_catalog_routes_test.mjs  (needs worker_bundle.mjs)
import { seedCourse } from "./_seed.mjs";
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { join } from "node:path";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
console.log("P3 catalog routes (real worker + DOs)");
const base = "http://127.0.0.1:8787";
let ip = 10;
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return { _raw: t, _status: r.status }; } };
const api = async (p, b, h = {}) => { const r = await mf.dispatchFetch(base + p, { method: b ? "POST" : "GET", headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${ip++}`, ...h }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, body: await J(r) }; };
// P10-A: leagues and Ryder Cups can only be created by a signed-in GS2 account; each create signs up its creator.
const creatorH = async (name = "Creator") => { const d = await (await mf.dispatchFetch(base + "/api/account/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) })).json(); return { "x-account-id": d.accountId, "x-account-secret": d.secret }; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A course with three tees. Hole 8 per tee: Black 410 / Blue 391 / White 343 (only the structure matters here).
const PAR = [4, 5, 4, 5, 3, 4, 4, 4, 3, 4, 4, 3, 5, 4, 4, 3, 5, 4];
const SI = [8, 4, 6, 10, 18, 14, 2, 12, 16, 5, 9, 15, 3, 11, 13, 17, 1, 7];
const BLACK = [448, 522, 391, 490, 205, 375, 447, 410, 192, 428, 370, 157, 532, 387, 354, 152, 527, 412];
const row = (d, h8) => BLACK.map((y, i) => (i === 7 ? h8 : y - d));
const mkTee = (name, ys, rating, slope) => ({ name, rating, slope, total: ys.reduce((a, b) => a + b, 0), holes: ys.map((y, i) => ({ num: i + 1, par: PAR[i], si: SI[i], yards: y })) });
const TEES = [mkTee("Black", BLACK, 73.1, 135), mkTee("Blue", row(25, 391), 71.4, 131), mkTee("White", row(60, 343), 69.0, 125)];
const LAT = 42.98, LNG = -88.29;
const roundCfg = (teeName) => ({ name: "Sat game", courseName: "Fixture Hills", courseWhere: "Testville, WI", lat: LAT, lng: LNG,
  course: TEES.find((t) => t.name === teeName).holes, tees: TEES, teeName, players: [{ name: "Pat" }], formats: { gross: true } });

// ---- 1. Hole 8 root cause: rounds don't rewrite the shared card ----
const at = { lat: LAT, lng: LNG };
await api("/api/round", roundCfg("Black")); await sleep(150);
ok(!((await api("/api/courses/search?q=fixture")).body.courses || []).length, "a round at a course GS2 does not have puts nothing in the shared catalog");
await seedCourse(mf, { name: "Fixture Hills", where: "Testville, WI", ...at, holes: TEES[0].holes, tees: TEES, defaultTee: "Black" });
let s = await api("/api/courses/search?q=fixture");
const cid = (s.body.courses || [])[0]?.id;
ok(cid && cid.startsWith("c_"), "the course is on record");
let g = await api(`/api/courses/${cid}`);
ok(g.body.defaultTee === "Black" && g.body.holes[7].yards === 410 && g.body.provenance === "scan-user", `stored default tee Black, hole 8 = 410 (${g.body.defaultTee}/${g.body.holes?.[7]?.yards}/${g.body.provenance})`);
await api("/api/round", roundCfg("White"));
g = await api(`/api/courses/${cid}`);
ok(g.body.defaultTee === "Black" && g.body.holes[7].yards === 410, `a later White-tee round no longer rewrites the default tee / top-level card (${g.body.defaultTee}/${g.body.holes[7].yards})`);
let qa = await api(`/api/admin/courses/qa?id=${cid}`, null, { "x-admin-key": "K" });
ok(qa.body.ok && qa.body.candidates.length === 0, "same card re-saved by a round -> no candidate noise");
const edited = roundCfg("White"); edited.tees = TEES.map((t) => t.name === "White" ? { ...t, holes: t.holes.map((h, i) => (i === 7 ? { ...h, yards: 350 } : h)) } : t);
await api("/api/round", edited);
qa = await api(`/api/admin/courses/qa?id=${cid}`, null, { "x-admin-key": "K" });
g = await api(`/api/courses/${cid}`);
ok(qa.body.candidates.length === 1 && qa.body.candidates[0].provenance.source === "round" && g.body.tees.find((t) => t.name === "White").holes[7].yards === 343, "a round with a DIFFERENT card becomes a candidate; stored card unchanged");

// ---- 2. Verified cards are write-protected ----
{ const bad = await api(`/api/admin/courses/verify`, { id: cid, verified: true }, { "x-admin-key": "nope" }); g = await api(`/api/courses/${cid}`); ok(bad.status === 401 && g.body.verified === false, `verify refused without the admin key (status ${bad.status})`); }
{ const v0 = qa.body.version, bare = await api(`/api/admin/courses/verify`, { id: cid, verified: true }, { "x-admin-key": "K" }), nocheck = await api(`/api/admin/courses/verify`, { id: cid, verified: true, baseVersion: v0 }, { "x-admin-key": "K" }), stale = await api(`/api/admin/courses/verify`, { id: cid, verified: true, baseVersion: v0 + 7, checked: "card" }, { "x-admin-key": "K" }); g = await api(`/api/courses/${cid}`);
  ok(!bare.body.ok && nocheck.body.error === "check-required" && !stale.body.ok && g.body.verified === false, `the older verify switch cannot skip the check: no version (${bare.body.error}), nothing compared (${nocheck.body.error}), another version (${stale.body.error})`); }
const vr = await api(`/api/admin/courses/verify`, { id: cid, verified: true, baseVersion: qa.body.version, checked: "card" }, { "x-admin-key": "K" });
ok(vr.body.ok && vr.body.verified, "admin marks the card verified");
g = await api(`/api/courses/${cid}`); ok(g.body.verified === true, "verified flag visible on the record");
const unauth = await api(`/api/admin/courses/qa?id=${cid}`);
ok(unauth.status === 401 || unauth.status === 403 || unauth.body.ok !== true, `course QA requires the admin key (status ${unauth.status})`);

// ---- 3. Identification from printed text ----
let id = await api("/api/courses/identify", { holes: 18, signature: { course: "FIXTURE HILLS G.C.", city: "Testville", par: PAR, tees: [{ name: "WHITE", yards: row(60, 343), rating: 69.0, slope: 125 }] } });
ok(id.body.status === "confident" && id.body.candidates[0].id === cid && id.body.candidates[0].tee === "White" && id.body.candidates[0].slope === 125, `confident match, White recognised from yardage columns (${id.body.status} ${id.body.candidates?.[0]?.tee})`);
{ const gold = mkTee("Gold", row(10, 400), null, null); await seedCourse(mf, { name: "Fixture Hills North", where: "Otherton, WI", ...at, holes: gold.holes, tees: [gold], defaultTee: "Gold" }); }
id = await api("/api/courses/identify", { holes: 18, signature: { course: "Fixture Hills" } });
ok(id.body.status === "ambiguous" && id.body.candidates.length >= 2, `name only with two Fixture Hills -> ambiguous (${id.body.status}, ${id.body.candidates?.length})`);
id = await api("/api/courses/identify", { holes: 18, signature: { course: "Nowhere Pines" } });
ok(id.body.status === "none" && !id.body.candidates.length, "unknown course -> none");
id = await api("/api/courses/identify", { holes: 18, signature: {} });
ok(id.body.status === "none", "empty signature -> none");

// ---- 4. A golfer cannot add a course (course authority); an installed older app that still asks is answered plainly ----
{ const before = JSON.stringify((await api("/api/courses/search?q=links")).body.courses || []), newCourse = { name: "Brand New Links", where: "Newtown, WI", holes: PAR.map((par, i) => ({ num: i + 1, par, si: SI[i] })), tees: [{ name: "Blue", holes: row(25, 391).map((y, i) => ({ num: i + 1, yards: y })) }] };
  const c = await api("/api/courses/contribute", { course: newCourse, confirmed: true }), d = await api("/api/courses/contribute", { course: { ...newCourse, name: "Fixture Hills", where: "Testville, WI" }, confirmed: true }); g = await api(`/api/courses/${cid}`);
  ok(c.status === 403 && c.body.ok === false && /round is saved without it/.test(c.body.message) && d.status === 403, `adding a course from a golfer's photo is refused, in words the older app can show (${c.status} ${c.body.message})`);
  ok(JSON.stringify((await api("/api/courses/search?q=links")).body.courses || []) === before && g.body.tees.length === 3, "nothing is added and nothing changes");
  const w = await api("/api/courses/wanted", { name: "Wanted Pines", where: "Newtown, WI", lat: 44.1, lng: -89.2 }), w2 = await api("/api/courses/wanted", { name: "wanted  pines", where: "Newtown, WI", lat: 44.1, lng: -89.2 }), junk = await api("/api/courses/wanted", { name: "x" }), test = await api("/api/courses/wanted", { name: "Test Only Pines", env: "test" });
  await sleep(200); const m = ((await api("/api/admin/courses/mapcenter", null, { "x-admin-key": "K" })).body.missing || []).filter((x) => /pines/i.test(x.name));
  ok(w.body.ok && w2.body.ok && junk.status === 400 && test.body.ok && m.length === 1 && m[0].n === 2 && m[0].cid === null, `a course golfers look for and GS2 has no scorecard for is one task, however many ask (${JSON.stringify(m.map((x) => [x.name, x.n]))})`); }

// ---- 5. Course QA with a SAVED map (crowd-placed tee + green for hole 8 ≈ 409 yds) ----
const green = [LAT + 0.004, LNG];
const teeAt = (yds) => [green[0] - (yds / 1.09361) / 110540, green[1]];
// WS-CID (corrected): this crowd placement used to be sent with no course at all (coordinate-only key) and QA read
// it for "Fixture Hills" although "Fixture Hills North" shares the coordinate — an unidentified map at a multi-course
// facility attributed by guess. The current client sends the round's catalog course id, so the map is this course's.
const sh = await api("/api/savehole", { lat: LAT, lng: LNG, holeNum: 8, par: 4, courseName: "Fixture Hills", mapCourse: "Fixture Hills", holes: 18, courseId: cid, green: { lat: green[0], lng: green[1], src: "tap" }, tee: { lat: teeAt(409)[0], lng: teeAt(409)[1], src: "tap" } }, { "x-admin-key": "K" });
ok(sh.body.ok, "saved crowd map for hole 8");
qa = await api(`/api/admin/courses/qa?id=${cid}&tee=White`, null, { "x-admin-key": "K" });
const h8 = (qa.body.geometry?.holes || []).find((h) => h.num === 8);
ok(qa.body.card.ok && /saved/.test(qa.body.map.source), `QA reads the stored card + SAVED map (${qa.body.map.source})`);
ok(h8 && h8.status === "flag" && h8.cardYds === 343 && Math.abs(h8.mapYds - 409) <= 2 && h8.matchedTee === "Black", `hole 8 flagged: White 343 vs map ≈${h8?.mapYds}, matches Black (${h8?.causes?.[0]})`);
qa = await api(`/api/admin/courses/qa?id=${cid}&tee=Black`, null, { "x-admin-key": "K" });
ok((qa.body.geometry?.holes || []).find((h) => h.num === 8)?.status === "ok", "same map vs the Black tee -> within tolerance");
ok((await api(`/api/admin/courses/qa?id=c_missing`, null, { "x-admin-key": "K" })).status === 404, "unknown course -> 404");

// ---- 6. Cup: explicit tee selection recorded; bad card rejected; locked snapshot immutable ----
const cupBase = { catalogCourseId: cid, name: "Fixture Hills", where: "Testville, WI", holes: TEES[2].holes.map((h) => ({ num: h.num, par: h.par, si: h.si, yards: h.yards })), teeName: "White", layout: "18", rating: 69.0, slope: 125, catalogVersion: "1", qa: { ok: true, errors: [], warnings: 0, geometry: "1 of 1 compared holes differ" } };
const cup = (await api("/api/cup/create", { name: "Fixture Cup", method: "gross", teams: { A: { name: "A", color: "#15392a" }, B: { name: "B", color: "#9a2b2b" } } }, await creatorH())).body;
const r = await mf.dispatchFetch(`${base}/api/cup/${cup.code}`, { headers: { Upgrade: "websocket" } });
const ws = r.webSocket; ws.accept();
const send = (o) => ws.send(JSON.stringify({ ...o, token: cup.adminToken }));
const state = async () => (await api(`/api/cup/${cup.code}`)).body;
send({ type: "addCourse", setDefault: true, course: cupBase }); await sleep(250);
let st = await state();
let def = st.courses[st.defaultCourseId];
ok(def.teeName === "White" && def.layout === "18" && def.rating === 69 && def.slope === 125 && def.teeTotal === TEES[2].total && def.catalogCourseId === cid && def.qa?.ok, "Cup default snapshot records tee, layout, rating/slope, tee total, catalog id, QA");
send({ type: "addCourse", setDefault: true, course: { ...cupBase, teeName: "Bad", holes: cupBase.holes.map((h, i) => (i === 2 ? { ...h, si: 7 } : h)) } }); await sleep(200);
st = await state(); ok(st.courses[st.defaultCourseId].teeName === "White" && Object.keys(st.courses).length === 1, "a card failing QA (duplicate SI) is rejected by the DO");
send({ type: "sessionAdd", name: "Day 1", format: "singles" }); await sleep(150);
st = await state(); const sess = st.sessions[0];
send({ type: "addCourse", sessionId: sess.id, course: { ...cupBase, teeName: "Blue", holes: TEES[1].holes.map((h) => ({ num: h.num, par: h.par, si: h.si, yards: h.yards })), rating: 71.4, slope: 131 } }); await sleep(200);
st = await state();
const blueId = st.sessions[0].courseId;
ok(blueId && st.courses[blueId].teeName === "Blue" && st.courses[st.defaultCourseId].teeName === "White", "session override picks Blue; default White snapshot untouched");
// lock the session by scoring
send({ type: "rosterAdd", players: [{ name: "Ann", hcp: 0, team: "A" }, { name: "Bob", hcp: 0, team: "B" }] }); await sleep(200);
st = await state();
send({ type: "matchAdd", sessionId: sess.id, sideA: [st.roster[0].id], sideB: [st.roster[1].id] }); await sleep(200);
st = await state();
const mt = st.matches[0];
if (mt) { send({ type: "score", matchId: mt.id, slot: st.roster[0].id, hole: 0, value: 4, courseId: blueId }); await sleep(250); }
st = await state();
const locked = !!st.sessions[0].courseLockedAt;
send({ type: "addCourse", sessionId: sess.id, course: { ...cupBase, teeName: "Black", holes: TEES[0].holes.map((h) => ({ num: h.num, par: h.par, si: h.si, yards: h.yards })), rating: 73.1, slope: 135 } }); await sleep(200);
st = await state();
ok(!!mt && (locked && st.sessions[0].courseId === blueId && st.courses[blueId].teeName === "Blue" && st.courses[blueId].holes[7].yards === 391), `locked (scored) session is never re-pointed and its snapshot never rewritten (locked=${locked}, match=${!!mt})`);
try { ws.close(); } catch {}

console.log(`${PASS} passed, ${FAIL} failed`);
await mf.dispose();
process.exit(FAIL ? 1 : 0);
