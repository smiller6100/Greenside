// GAP3 — course display completion (worker side). Real worker (Miniflare), the REAL OpenStreetMap fixtures used by
// the Mapping Center and loop tests (regression fixtures only: nothing in the product code names a course), a stubbed
// provider that can be switched off.
//   A. several courses per club: staff list them; a display names the one it shows; a display KEY can only name a
//      listed course; markers follow the course the display shows
//   B. composed nines (a 27-hole facility): the whole course cannot be a display course; a pair of nines can; a group
//      playing other nines is drawn on the RIGHT loop of the display, or not at all
//   C. push: the club's display socket says "re-read now" when a group first goes out and when its first shared
//      location arrives; key rotation closes it; another club's key cannot open it
//   D. provider recovery after an outage, with the negative-cache window shortened by the TEST-ONLY setting; the
//      setting does nothing without TEST_MODE
//   E. location consent, tenant isolation and display-key revocation on the new parameters
//   F. event branding: who may set it, tenant isolation, validation, registration page, display (opaque ids only),
//      spectator extras (branding + course drawing, no golfer; key, rotation, revocation)
// Build: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs --log-level=error
//        npx esbuild worker/displayCourse.ts --bundle --format=esm --outfile=displaycourse_bundle.mjs --log-level=error
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { readFileSync } from "node:fs";
import { join } from "node:path";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(); const JF = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
console.log("GAP3 course display completion (several courses, composed nines, push, provider recovery)");
const { displayHoleFor, displayMarkerHoles, layoutLabel, displayCourseKey } = await import(join(ROOT, "displaycourse_bundle.mjs"));

// ---------------------------------------------------------------- pure: the hole a group is drawn on
{
  const C = "c_1234abcd";
  const whole = { cid: C, name: "X", at: [43, -88], layout: null };
  const rw = { cid: C, name: "X", at: [43, -88], layout: "n:red+white" };
  const rd = (extra) => ({ courseId: C, ...extra });
  ok(displayHoleFor(rd({}), whole, 7) === 7, "pure: whole course on the display, round on the whole course: the same hole");
  ok(displayHoleFor(rd({ courseLayout: "nines", nines: ["Red", "White"] }), whole, 7) === null, "pure: a round on composed nines is never drawn on a whole-course display");
  ok(displayHoleFor(rd({ courseLayout: "nines", nines: ["Red", "White"] }), rw, 12) === 12, "pure: Red + White round on a Red + White display: hole 12 is hole 12");
  ok(displayHoleFor(rd({ courseLayout: "nines", nines: ["White", "Red"] }), rw, 12) === 3, "pure: White + Red round, hole 12 is Red 3: hole 3 on a Red + White display");
  ok(displayHoleFor(rd({ courseLayout: "nines", nines: ["White", "Red"] }), rw, 4) === 13, "pure: White + Red round, hole 4 is White 4: hole 13 on a Red + White display");
  ok(displayHoleFor(rd({ courseLayout: "nines", nines: ["Blue", "Red"] }), rw, 4) === null, "pure: a group on a nine the display does not show (Blue) is not drawn");
  ok(displayHoleFor(rd({ courseLayout: "nines", nines: ["Blue", "Red"] }), rw, 15) === 6, "pure: the same round's second nine (Red 6) is drawn on hole 6");
  ok(displayHoleFor(rd({}), rw, 5) === null, "pure: a whole-course round is never drawn on a composed-nines display");
  ok(displayHoleFor({ courseId: "c_ffff0000", courseLayout: "nines", nines: ["Red", "White"] }, rw, 5) === null, "pure: the same nine names at ANOTHER course are not drawn");
  ok(displayHoleFor(rd({ courseLayout: "nines", nines: ["Red", "White"] }), rw, 19) === null && displayHoleFor(rd({ courseLayout: "nines", nines: ["Red", "White"] }), rw, 0) === null && displayHoleFor(rd({ courseLayout: "nines", nines: ["Red", "White"] }), rw, 2.5) === null, "pure: a hole outside the round is not drawn");
  const groups = [{ key: "g1", posSource: "gps", curHole: 12, status: "onpace", eventCode: "AAA" }, { key: "g2", posSource: "score", curHole: 3, status: "onpace", eventCode: "AAA" }, { key: "g3", posSource: "gps", curHole: 2, status: "onpace", eventCode: "BBB" }];
  const rounds = [{ code: "AAA", state: rd({ courseLayout: "nines", nines: ["White", "Red"] }) }, { code: "BBB", state: rd({ courseLayout: "nines", nines: ["Blue", "White"] }) }];
  const mh = displayMarkerHoles(groups, { g1: 4, g2: 5, g3: 6 }, rounds, rw);
  ok(JSON.stringify(mh) === JSON.stringify([{ no: 4, hole: 3 }]), `pure: only the group sharing location on a nine the display shows gets a marker, on its translated hole (${JSON.stringify(mh)})`);
  ok(layoutLabel("n:red+white") === "Red + White" && displayCourseKey(rw) === C + "/n:red+white" && displayCourseKey(whole) === C, "pure: layout label and display course id");
}

const cardJ = JF("worker/fixtures/corpus_p12/p12_legend_bristlecone_card.json");
const TEES = cardJ.tees.map((t) => ({ name: t.name, holes: t.yards.map((y, i) => ({ num: i + 1, par: cardJ.rows[t.parRow][i], si: cardJ.rows[t.siRow][i], yards: y })) }));
const HOLES = TEES.find((t) => t.name === "Blue").holes;
const OSM = JF("worker/fixtures/osm/legend_bristlecone.json"), IRON = JF("worker/fixtures/osm/ironwood_27.json");
const AT = { lat: 43.1141, lng: -88.3225 }, IAT = { lat: 43.1321, lng: -88.2806 }, OUT = { lat: 46.1, lng: -92.2 };
let down = false, osmCalls = 0, outServe = false;
const near = (la, ln, c, d = 0.05) => Math.abs(la - c.lat) < d && Math.abs(ln - c.lng) < d;
const DO = (c) => ({ className: c, useSQLite: true });
const mk = (bindings = {}) => new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", ...bindings },
  outboundService: async (req) => {
    const u = new URL(req.url);
    if (/overpass/.test(u.hostname)) { osmCalls++; if (down) return new Response("down", { status: 504 });
      const body = decodeURIComponent(await req.text().catch(() => "")); const m = /around:\d+,(-?[\d.]+),(-?[\d.]+)/.exec(body); const la = m ? Number(m[1]) : NaN, ln = m ? Number(m[2]) : NaN;
      // the "outage" course sits on its own ground: once the provider is back it serves the 18-hole fixture moved there
      const moved = () => OSM.elements.map((e) => ({ ...e, ...(e.lat != null ? { lat: e.lat - AT.lat + OUT.lat, lon: e.lon - AT.lng + OUT.lng } : {}), ...(e.geometry ? { geometry: e.geometry.map((p) => ({ lat: p.lat - AT.lat + OUT.lat, lon: p.lon - AT.lng + OUT.lng })) } : {}), ...(e.bounds ? { bounds: undefined } : {}) }));
      const els = near(la, ln, IAT, 0.01) ? IRON.elements : near(la, ln, AT, 0.01) ? OSM.elements : near(la, ln, OUT) && outServe ? moved() : [];
      return new Response(JSON.stringify({ elements: els }), { headers: { "content-type": "application/json" } }); }
    if (u.hostname === "api.openstreetmap.org") { osmCalls++; return down ? new Response("down", { status: 503 }) : new Response(JSON.stringify({ elements: [] }), { headers: { "content-type": "application/json" } }); }
    return new Response("no network in test", { status: 599 });
  },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
let mf = mk({ TEST_MODE: "1", DISPLAY_NEG_TTL_S: "2" }); await mf.ready;
const base = "http://127.0.0.1:8787"; let ip = 0; const fip = () => `198.51.${100 + Math.floor(ip / 250)}.${(++ip) % 250 + 1}`;
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
const post = async (p, a, b, extra = {}) => J(await mf.dispatchFetch(base + p, { method: "POST", headers: { ...(a ? auth(a) : {}), "content-type": "application/json", "cf-connecting-ip": fip(), ...extra }, body: JSON.stringify(b || {}) }));
const get = async (p, a, extra = {}) => J(await mf.dispatchFetch(base + p, { headers: { ...(a ? auth(a) : {}), "cf-connecting-ip": fip(), ...extra } }));
const raw = async (p, a, extra = {}) => (await mf.dispatchFetch(base + p, { headers: { ...(a ? auth(a) : {}), "cf-connecting-ip": fip(), ...extra } })).text();
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret }; };
async function member(org, A, role) { const m = await acct(role); const inv = await post(`/api/org/${org}/invite`, A, { role }); await post(`/api/org/${org}/accept`, m, { code: inv.code }); return m; }
const until = async (f, ms = 8000) => { const t = Date.now(); for (;;) { const v = await f(); if (v || Date.now() - t > ms) return v; await new Promise((r) => setTimeout(r, 40)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
const cat = async (path, body) => (await CAT.fetch(`https://do/${path}`, body ? { method: "POST", body: JSON.stringify(body) } : {})).json();
const up = (name, at = AT, extra = {}) => cat("upsert", { name, where: "Hartland, WI", holes: HOLES, tees: TEES, defaultTee: "Blue", source: "provider", coordSrc: "provider", ...at, ...extra });
const admin = async (p, body) => J(await mf.dispatchFetch(base + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", "x-admin-key": "K", "cf-connecting-ip": fip() }, body: body ? JSON.stringify(body) : undefined }));
const k = (key) => ({ "x-tv-key": key });
const mkOuting = async (o, a, name, c, at, holes = HOLES, extra = {}) => { const r = await post(`/api/org/${o}/outing`, a, { name, courseName: c.name, courseId: c.id, lat: at.lat, lng: at.lng, course: holes.map((h) => ({ num: h.num, par: h.par, si: h.si })), players: [], teeName: "Blue", ...extra }); if (r.code) await post(`/api/org/${o}/outing/${r.code}/schedule`, a, { startsAt: Date.now() - 20 * 60000, tz: "America/Chicago" }); return r; };
async function sock(code, p, at = AT) {
  const res = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; const inbox = []; ws.accept(); ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  const waitFor = (pred, ms = 4000) => until(() => inbox.find(pred) || null, ms);
  ws.send(JSON.stringify({ type: "addPlayer", id: p.id, name: p.name, hcp: 10, group: p.group }));
  const sess = await waitFor((m) => m.type === "session" && m.pid === p.id);
  ws.send(JSON.stringify({ type: "identify", pid: p.id, sk: sess?.sk, rid: 1 })); await waitFor((m) => m.type === "identified");
  let n = 0;
  const score = async (hole, strokes) => { const opId = `${p.id}-${hole}-${++n}`; ws.send(JSON.stringify({ type: "op", op: { opId, kind: "score", player: p.id, hole, value: strokes, seq: n, basis: 0 } })); return waitFor((m) => m.type === "opAck" && m.opId === opId); };
  const share = async (hole) => { ws.send(JSON.stringify({ type: "shareStart", id: p.id, op: "s" + (++n) })); const ack = await waitFor((m) => m.type === "shareAck"); inbox.length = 0; ws.send(JSON.stringify({ type: "pos", id: p.id, lat: at.lat + 0.001, lng: at.lng + 0.001, acc: 6, hole, gen: ack?.gen, age: 1000 })); };
  return { ws, score, share };
}
// a display's push socket, as the browser opens it
async function push(org, key, ipAddr) {
  const res = await mf.dispatchFetch(`${base}/api/org/${org}/display-live`, { headers: { Upgrade: "websocket", "sec-websocket-protocol": `gs2-spect.1, k.${key}`, "cf-connecting-ip": ipAddr || fip() } });
  if (res.status !== 101 || !res.webSocket) return { status: res.status, frames: [], closed: null };
  const ws = res.webSocket; const o = { status: 101, ws, frames: [], closed: null };
  ws.accept(); ws.addEventListener("message", (e) => { if (e.data === "pong") { o.pong = true; return; } try { o.frames.push(JSON.parse(e.data)); } catch { /* */ } });
  ws.addEventListener("close", (e) => { o.closed = { code: e.code, reason: e.reason }; });
  return o;
}

const A = await acct("Owner");
const org = (await post("/api/org/create", A, { name: "Riverside Club" })).orgId;
const P = await member(org, A, "proshop"), VW = await member(org, A, "viewer"), X = await acct("Outsider");
const HOME = await up("Riverside Links"), SECOND = await up("Riverside Short Course", { lat: AT.lat + 0.0002, lng: AT.lng }), LOOSE = await up("Somewhere Else Golf Club", { lat: AT.lat + 0.0004, lng: AT.lng });
ok(!!org && !!HOME.id && !!SECOND.id && HOME.id !== SECOND.id, "setup: a club and catalog courses");

// ---------------------------------------------------------------- A. several courses
ok((await post(`/api/org/${org}/display-course`, P, { courseId: HOME.id })).ok, "A: the default course is set");
let cm = await get(`/api/org/${org}/course-map`, A);
ok(cm.state === "mapped" && cm.course.id === HOME.id && cm.courses === undefined, `A: one course: no list is sent (${JSON.stringify(cm.courses)})`);
ok((await post(`/api/org/${org}/display-course`, VW, { courseId: SECOND.id, add: true })).s === 403 && (await post(`/api/org/${org}/display-course`, X, { courseId: SECOND.id, add: true })).s === 403 && (await post(`/api/org/${org}/display-course`, null, { courseId: SECOND.id, add: true })).s === 401, "A: a viewer, an outsider and a signed-out caller cannot add a course");
const add = await post(`/api/org/${org}/display-course`, P, { courseId: SECOND.id, add: true, name: "Forged" });
ok(add.ok && add.displayCourse.cid === HOME.id && add.displayCourses.length === 2 && add.displayCourses[1].cid === SECOND.id && add.displayCourses[1].name === "Riverside Short Course", `A: pro shop adds a second course; the default stays, the name is the catalog's (${JSON.stringify(add.displayCourses?.map((x) => x.name))})`);
ok((await post(`/api/org/${org}/display-course`, P, { courseId: SECOND.id, add: true })).already === true && (await get(`/api/org/${org}/course-map`, A)).courses.length === 2, "A: adding the same course twice lists it once");
ok((await post(`/api/org/${org}/display-course`, P, { courseId: "c_deadbeef", add: true })).s === 422 && (await post(`/api/org/${org}/display-course`, P, { courseId: SECOND.id, layout: "n:red+white", add: true })).s === 422 && (await post(`/api/org/${org}/display-course`, P, { courseId: SECOND.id, layout: "whatever", add: true })).s === 400, "A: an unknown course, nines the course does not have, and a malformed layout are refused");
const key = (await post(`/api/org/${org}/tv-key`, A, { action: "create" })).key;
cm = await get(`/api/org/${org}/course-map`, null, k(key));
ok(cm.state === "mapped" && cm.course.name === "Riverside Links" && JSON.stringify(cm.courses) === JSON.stringify([{ id: HOME.id, name: "Riverside Links", layout: null }, { id: SECOND.id, name: "Riverside Short Course", layout: null }]), `A: a display is told the courses it can be set to, default first (${JSON.stringify(cm.courses)})`);
const cm2 = await get(`/api/org/${org}/course-map?c=${SECOND.id}`, null, k(key));
ok(cm2.state === "mapped" && cm2.course.name === "Riverside Short Course" && cm2.course.id === SECOND.id && cm2.map.holes.length === 18, `A: the display link set to the second course draws the second course (${cm2.course?.name})`);
const cmLoose = await get(`/api/org/${org}/course-map?c=${LOOSE.id}`, null, k(key));
ok(cmLoose.state === "mapped" && cmLoose.course.id === HOME.id && cmLoose.course.name === "Riverside Links", `A: a display KEY naming a course the club has not listed gets the club's default, never that course (${cmLoose.course?.name})`);
ok((await get(`/api/org/${org}/course-map?c=${encodeURIComponent("../../x")}`, null, k(key))).course.id === HOME.id && (await get(`/api/org/${org}/course-map?c=${encodeURIComponent(SECOND.id + "/n:zz+yy")}`, null, k(key))).course.id === HOME.id, "A: a malformed or unlisted layout names nothing: the default is served");
const cmStaff = await get(`/api/org/${org}/course-map?c=${LOOSE.id}`, VW);
ok(cmStaff.state === "mapped" && cmStaff.course.name === "Somewhere Else Golf Club", "A: a signed-in member (Live Course) may draw the catalog course of a round being played");
ok(!/"cid"|yards|teeToGreen|cardRev/.test(await raw(`/api/org/${org}/course-map?c=${SECOND.id}`, null, k(key))), "A: still a drawing only: no yardage or identity internals");
// markers follow the display's course
const o1 = await mkOuting(org, A, "Member Day", HOME, AT), o2 = await mkOuting(org, A, "Short Course Scramble", SECOND, { lat: AT.lat + 0.0002, lng: AT.lng });
ok(!!o1.code && !!o2.code, `A: an outing on each course (${JSON.stringify(o2).slice(0, 120)})`);
const amy = await sock(o1.code, { id: "pAmy", name: "Amy Lee", group: "1" }), bo = await sock(o2.code, { id: "pBo", name: "Bo Park", group: "1" }), cy = await sock(o2.code, { id: "pCy", name: "Cy Young", group: "2" });
await amy.score(1, 4); await bo.score(1, 4); await cy.score(1, 4); await amy.share(2); await bo.share(2);
let d = await until(async () => { const x = await get(`/api/org/${org}/display`, null, k(key)); return x.rows?.length === 3 && x.markers?.length === 1 ? x : null; });
let d2 = await until(async () => { const x = await get(`/api/org/${org}/display?c=${SECOND.id}`, null, k(key)); return x.markers?.length === 1 ? x : null; });
ok(d && d2 && d.rows.length === 3 && d2.rows.length === 3 && d.markers[0] !== d2.markers[0] && d.markerHoles.join() === "2" && d2.markerHoles.join() === "2", `A: each display draws only the group sharing location on ITS course (default: ${JSON.stringify(d?.markers)}, second: ${JSON.stringify(d2?.markers)})`);
ok(d2 && d2.rows.filter((r) => !d2.markers.includes(r.no)).length === 2, "A (consent): the second course's group that has NOT shared location is listed and never drawn");
ok(JSON.stringify(Object.keys(d2).filter((x) => x !== "s").sort()) === JSON.stringify(["behind", "club", "groups", "markerHoles", "markers", "notes", "ok", "onPace", "rows", "targetMin18", "updatedAt"]) && d2.markerHoles.every((n) => Number.isInteger(n)), "A: the overlay carries tracking numbers and hole numbers only");
const dTxt = (await raw(`/api/org/${org}/display?c=${SECOND.id}`, null, k(key))).replace(/"club":"[^"]*"/, "");
ok(!/Amy|Bo Park|Cy Young|pAmy|pBo|pCy|Member Day|Scramble|43\.11|-88\.32|"lat"|"lng"/.test(dTxt) && !dTxt.includes(o1.code) && !dTxt.includes(o2.code), "A: ADVERSARIAL: no name, player id, event name, round code or coordinate in the overlay for a chosen course");
ok((await get(`/api/org/${org}/display?c=${LOOSE.id}`, null, k(key))).markers.join() === d.markers.join(), "A: an unlisted course named by a display key changes nothing: the default's markers");
// tenants
const B2 = await acct("Owner2"); const org2 = (await post("/api/org/create", B2, { name: "Hilltop" })).orgId;
await post(`/api/org/${org2}/display-course`, B2, { courseId: LOOSE.id });
ok((await get(`/api/org/${org2}/course-map?c=${SECOND.id}`, null, k(key))).s === 403 && (await get(`/api/org/${org2}/display?c=${SECOND.id}`, null, k(key))).s === 403 && (await get(`/api/org/${org}/course-map?c=${SECOND.id}`, B2)).s === 403, "A (tenants): this club's key opens nothing at another club, whatever course it names; another club's owner is refused here");
ok((await post(`/api/org/${org}/display-course`, B2, { action: "remove", courseId: SECOND.id })).s === 403 && (await post(`/api/org/${org}/display-course`, VW, { action: "remove", courseId: SECOND.id })).s === 403, "A (tenants): another club's owner and a viewer cannot remove a course");
// remove
const rm = await post(`/api/org/${org}/display-course`, P, { action: "remove", courseId: SECOND.id });
ok(rm.ok && rm.displayCourses.length === 1 && (await post(`/api/org/${org}/display-course`, P, { action: "remove", courseId: SECOND.id })).s === 404, "A: staff remove the second course; removing it again says it is not listed");
ok((await get(`/api/org/${org}/course-map?c=${SECOND.id}`, null, k(key))).course.id === HOME.id, "A: a display still set to the removed course falls back to the default");
ok((await post(`/api/org/${org}/display-course`, P, { courseId: SECOND.id, add: true })).ok, "A: (re-added for the next sections)");

// ---------------------------------------------------------------- C. push
const ps = await push(org, key);
ok(ps.status === 101 && (await until(() => ps.frames.length === 1)) && ps.frames[0].t === "snap" && ps.frames[0].d.n === 0, `C: the display's socket opens with the display key and greets (${ps.status} ${JSON.stringify(ps.frames)})`);
ok((await push(org, "0000000000000000000000000000000000000000")).status === 403 && (await push(org2, key)).status === 403 && (await push(org, "")).status === 403, "C: a wrong key, this key at another club, and no key are refused");
{ const r = await mf.dispatchFetch(`${base}/api/org/${org}/display-live`, { headers: { "cf-connecting-ip": fip() } }); ok(r.status === 426, `C: not a socket request: refused (${r.status})`); await r.text(); }
ps.ws.send("ping"); ok(await until(() => ps.pong === true, 3000), "C: the heartbeat is answered");
const o3 = await mkOuting(org, A, "Afternoon Nine", HOME, AT);
const di = await sock(o3.code, { id: "pDi", name: "Di Ng", group: "7" });
await sleep(300); const before = ps.frames.length;
ok(before === 1, `C: setting up an outing and joining it sends nothing (${before})`);
const t0 = Date.now(); await di.score(1, 4);
const f1 = await until(() => ps.frames.length > before, 5000);
ok(f1 && ps.frames[ps.frames.length - 1].d.n === 1 && Date.now() - t0 < 5000, `C: the group's FIRST score tells the display to re-read, within seconds (${Date.now() - t0} ms)`);
ok(JSON.stringify(ps.frames[ps.frames.length - 1]) === JSON.stringify({ t: "snap", v: 2, d: { n: 1 } }), `C: the push carries a counter and nothing about the group (${JSON.stringify(ps.frames[ps.frames.length - 1])})`);
const n1 = ps.frames.length; await sleep(3200); // (the round's own 3 s spacing between nudges)
await di.share(2);
ok(await until(() => ps.frames.length > n1, 5000), "C: the group's FIRST shared-location fix tells the display again (the marker can now be drawn)");
d = await until(async () => { const x = await get(`/api/org/${org}/display`, null, k(key)); return x.markers?.length === 2 ? x : null; });
ok(d && d.markers.length === 2, `C: the re-read the push asks for finds the new marker (${JSON.stringify(d?.markers)})`);
const n2 = ps.frames.length; await sleep(3200);
await di.score(2, 4); await di.score(3, 5); await sleep(500);
ok(ps.frames.length === n2, `C: later scores of a group already out send nothing: no stream of pushes (${ps.frames.length - n2})`);
// another club's round never wakes this display
const o4 = await mkOuting(org2, B2, "Hilltop Open", LOOSE, { lat: AT.lat + 0.0004, lng: AT.lng });
const ed = await sock(o4.code, { id: "pEd", name: "Ed Poe", group: "1" }); await ed.score(1, 4); await ed.share(1); await sleep(600);
ok(!!o4.code && ps.frames.length === n2, "C (tenants): another club's group going out does not reach this club's display");
// revocation
const ps2 = await push(org, key);
const key2 = (await post(`/api/org/${org}/tv-key`, A, { action: "create" })).key;
const bye = (o) => o.frames.length && o.frames[o.frames.length - 1].t === "bye" && o.frames[o.frames.length - 1].why === "revoked";
const held = async (o) => { const nsO = await mf.getDurableObjectNamespace("ORG"); return (await (await nsO.get(nsO.idFromName(o)).fetch("https://do/display-wake", { method: "POST" })).json()).sent; };
ok((await until(() => bye(ps) && bye(ps2), 3000)) && (await until(() => ps.closed, 3000)) && ps.closed.code === 4403 && (await held(org)) === 0, `C: rotating the display link ends every socket holding the old key at once: each is told "revoked", and the club holds none (${JSON.stringify([ps.closed, ps2.frames.slice(-1)])})`);
ok((await push(org, key)).status === 403, "C: the old key cannot reconnect");
const ps3 = await push(org, key2);
ok(ps3.status === 101, "C: the new key connects");
ok((await held(org)) === 1, "C: (the club holds exactly the one socket on the new key)");
await post(`/api/org/${org}/tv-key`, A, { action: "disable" });
ok((await until(() => bye(ps3), 3000)) && (await held(org)) === 0 && (await push(org, key2)).status === 403, "C: turning the link off ends the socket and refuses a new one");
ok((await get(`/api/org/${org}/display?c=${SECOND.id}`, null, k(key2))).s === 403 && (await get(`/api/org/${org}/course-map?c=${SECOND.id}`, null, k(key2))).s === 403, "E: a disabled link reads neither the overlay nor a chosen course");

// ---------------------------------------------------------------- B. composed nines (27 holes)
{
  const probe = await cat("upsert", { name: "Loop probe", where: "Test", ...IAT, holes: Array.from({ length: 9 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1 })), source: "provider", coordSrc: "provider" });
  const o = await admin(`/api/admin/courses/osmcourses?id=${probe.id}`); const by = {}; if (!(o.courses || []).length) console.log("  probe:", JSON.stringify(o).slice(0, 300)); for (const c of o.courses || []) if (c.loop) by[c.loop] = c;
  const rows = (cand, nine) => Array.from({ length: 9 }, (_, i) => { const h = (cand.outline || []).find((x) => x.ref === i + 1); const y = h && h.yds ? h.yds : 380; return { num: i + 1, par: (h && h.par) || (y < 250 ? 3 : y > 470 ? 5 : 4), si: i + 1, yards: Math.round(y), nine }; });
  const holes27 = [["Red", "birr"], ["White", "loop1"], ["Blue", "loop2"]].flatMap(([nine, kk]) => rows(by[kk], nine));
  const C = await cat("upsert", { name: "Three Nines Golf Course", where: "Sussex, WI", ...IAT, holes: holes27, tees: [{ name: "White", holes: holes27 }], source: "provider", coordSrc: "provider" });
  ok(Object.keys(by).sort().join() === "birr,loop1,loop2" && !!C.id, "B: setup: a 27-hole facility with three named nines on three mapped loops (test card built from the geometry)");
  for (const [nine, loop] of [["red", "birr"], ["white", "loop1"], ["blue", "loop2"]]) await admin("/api/admin/courses/looplink", { id: C.id, nine, loop, reason: "checked against the club's course guide (test)" });
  const A7 = await acct("Owner7"); const org7 = (await post("/api/org/create", A7, { name: "Three Nines Club" })).orgId;
  const whole = await post(`/api/org/${org7}/display-course`, A7, { courseId: C.id });
  ok(whole.s === 422, `B: a facility of three nines has no whole-course display: refused (${whole.s})`);
  ok((await post(`/api/org/${org7}/display-course`, A7, { courseId: C.id, layout: "n:red+gold" })).s === 422, "B: a nine the course does not have is refused");
  const set = await post(`/api/org/${org7}/display-course`, A7, { courseId: C.id, layout: "n:red+white" });
  ok(set.ok && set.displayCourse.layout === "n:red+white" && set.displayCourse.cid === C.id, `B: staff choose Red + White (${JSON.stringify(set.displayCourse)})`);
  const add2 = await post(`/api/org/${org7}/display-course`, A7, { courseId: C.id, layout: "n:white+blue", add: true });
  ok(add2.ok && add2.displayCourses.length === 2, "B: and list White + Blue for another screen");
  const key7 = (await post(`/api/org/${org7}/tv-key`, A7, { action: "create" })).key;
  const m = await get(`/api/org/${org7}/course-map`, null, k(key7));
  ok(m.state === "mapped" && m.course.layout === "Red + White" && m.course.holes === 18 && m.map.holes.map((h) => h.n).join() === Array.from({ length: 18 }, (_, i) => i + 1).join(), `B: the display draws Red + White as holes 1 to 18 (${m.state} ${m.course?.layout} n=${m.map?.holes?.length})`);
  ok(JSON.stringify(m.courses) === JSON.stringify([{ id: `${C.id}/n:red+white`, name: "Three Nines Golf Course", layout: "Red + White" }, { id: `${C.id}/n:white+blue`, name: "Three Nines Golf Course", layout: "White + Blue" }]), `B: both layouts are offered to the display (${JSON.stringify(m.courses)})`);
  const mwb = await get(`/api/org/${org7}/course-map?c=${encodeURIComponent(C.id + "/n:white+blue")}`, null, k(key7));
  const dist = (a, b) => Math.hypot((a[0] - b[0]) * 110540, (a[1] - b[1]) * 111320 * Math.cos(a[0] * Math.PI / 180));
  const first = (mm, n) => mm.map.holes.find((h) => h.n === n).line[0];
  ok(mwb.state === "mapped" && mwb.course.layout === "White + Blue" && dist(first(mwb, 1), first(m, 10)) < 5 && dist(first(m, 1), first(mwb, 1)) > 50, `B: the White + Blue screen draws White as 1 to 9: its hole 1 is the Red + White screen's hole 10 (${Math.round(dist(first(mwb, 1), first(m, 10)))} m apart)`);
  // a round on White + Red: hole 12 is Red 3
  const card18 = (a, b) => [...holes27.filter((h) => h.nine === a), ...holes27.filter((h) => h.nine === b)].map((h, i) => ({ num: i + 1, par: h.par, si: i + 1 })); // play order 1 to 18 (the round's own numbering)
  const oc = await mkOuting(org7, A7, "Nines Day", C, IAT, card18("White", "Red"), { courseLayout: "nines", nines: ["White", "Red"], teeName: undefined, customCard: { reason: "test: composed nines in play order" } });
  ok(!!oc.code, `B: an outing on White + Red (${JSON.stringify(oc).slice(0, 200)})`);
  const fa = await sock(oc.code, { id: "pFa", name: "Fay Wu", group: "1" }, IAT), gu = await sock(oc.code, { id: "pGu", name: "Gus Ix", group: "2" }, IAT);
  for (let h = 1; h <= 11; h++) await fa.score(h, 4);
  await gu.score(1, 4); await fa.share(12);
  const dd = await until(async () => { const x = await get(`/api/org/${org7}/display`, null, k(key7)); return x.markers?.length === 1 ? x : null; });
  const faRow = dd?.rows.find((r) => r.no === dd.markers[0]);
  ok(dd && faRow && faRow.hole === 12 && dd.markerHoles[0] === 3, `B: the group on hole 12 of White + Red (Red 3) is drawn on hole 3 of the Red + White display (row hole ${faRow?.hole}, drawn on ${dd?.markerHoles?.[0]})`);
  const dwb = await get(`/api/org/${org7}/display?c=${encodeURIComponent(C.id + "/n:white+blue")}`, null, k(key7));
  ok(dwb.ok && dwb.markers.length === 0 && dwb.rows.length === 2, `B: the White + Blue screen does not show Red, so that group is listed but not drawn there (${JSON.stringify(dwb.markers)})`);
  await gu.share(2);
  const dd2 = await until(async () => { const x = await get(`/api/org/${org7}/display?c=${encodeURIComponent(C.id + "/n:white+blue")}`, null, k(key7)); return x.markers?.length === 1 ? x : null; });
  ok(dd2 && dd2.markerHoles[0] === 2, `B: a group on White 2 is drawn on hole 2 of the White + Blue screen (${JSON.stringify(dd2?.markerHoles)})`);
  const dd3 = await get(`/api/org/${org7}/display`, null, k(key7));
  ok(dd3.markers.length === 2 && JSON.stringify([...dd3.markerHoles].sort((a, b) => a - b)) === "[3,11]", `B: and on hole 11 of the Red + White screen, beside the first group on hole 3 (${JSON.stringify(dd3.markerHoles)})`);
}

// ---------------------------------------------------------------- F. event branding (title banner + sponsor) and the spectator course
{
  const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const oc = (await mkOuting(org, A, "Charity Scramble", HOME, AT)).code;
  const org9 = (await post("/api/org/create", X, { name: "Other Club" })).orgId; const oc9 = (await mkOuting(org9, X, "Their Outing", HOME, AT)).code;
  ok(!!oc && !!oc9, "F setup: an outing at each club");
  const key9 = (await post(`/api/org/${org9}/tv-key`, X, { action: "create" })).key;
  const good = { title: "Charity Scramble for the Food Bank", banner: { name: "Harbor Bank", img: PNG } };
  const MG = await member(org, A, "manager");
  const eb = (o, c, a, b) => (b === undefined ? get(`/api/org/${o}/event-brand/${c}`, a) : post(`/api/org/${o}/event-brand/${c}`, a, b));
  ok((await eb(org, oc, null, good)).s === 401 && (await eb(org, oc, X, good)).s === 403 && (await eb(org, oc, VW, good)).s === 403 && (await eb(org, oc, P, good)).s === 403, "F: branding is refused without a sign-in (401), to another club's owner (403), to a viewer (403) and to pro shop staff, who do not manage events (403)");
  ok((await eb(org9, oc, X, good)).s === 403 && (await eb(org, oc9, A, good)).s === 403, "F: a club cannot brand another club's event by putting its own club id, or the other event's code, in the URL");
  ok((await eb(org, oc, null)).s === 401 && (await eb(org, oc, X)).s === 403, "F: reading it through the staff route follows the same rule");
  ok((await get(`/api/round/${oc}/sponsors`, null)).title === "" , "F: none of the refused requests stored anything");
  const bad1 = await eb(org, oc, MG, { title: "T", banner: { name: "S", img: "data:image/svg+xml;base64,PHN2Zy8+" } });
  const bad2 = await eb(org, oc, MG, { title: "T", banner: { name: "S", img: "https://example.com/logo.png" } });
  ok(bad1.s === 400 && bad1.ok === false && bad2.s === 400 && bad2.ok === false, `F: an SVG and a remote image URL are refused (${bad1.s} ${bad1.error}, ${bad2.s} ${bad2.error})`);
  const big = await eb(org, oc, MG, { title: "T", banner: { name: "S", img: "data:image/png;base64," + "A".repeat(410000) } });
  ok(big.s === 413 && big.ok === false, `F: an oversized request is refused with 413 (${big.s})`);
  const set = await eb(org, oc, MG, good);
  ok(set.s === 200 && set.ok && set.brand.title === good.title && set.brand.banner.name === "Harbor Bank" && set.brand.banner.img === PNG, `F: an event manager sets the title banner and sponsor of the club's own outing (${set.s} ${set.error || ""})`);
  const pub = await get(`/api/round/${oc}/sponsors`, null);
  ok(pub.title === good.title && pub.banner.name === "Harbor Bank", "F: it is the round's one sponsor record (the same one the organizer's sheet edits): no second store");
  const sc = await eb(org, oc, MG, { title: "<b>Bold</b> & co", banner: null });
  ok(sc.ok && sc.brand.title === "bBold/b & co" && sc.brand.banner === null, `F: angle brackets are stripped from a title (no markup is stored) and the sponsor can be removed (${JSON.stringify(sc.brand)})`);
  await eb(org, oc, MG, good);
  // registration page
  const link = (await post(`/api/org/${org}/outing/${oc}/registration`, A, { rotate: true, patch: { mode: "individual", capacity: 10, collectEmail: "off" } })).regLinkId;
  const rs = await post("/api/reg/resolve", null, { regLinkId: link });
  ok(!!link && rs.ok && rs.event.brand && rs.event.brand.title === good.title && rs.event.brand.banner.name === "Harbor Bank", `F: the registration page's event carries the branding (${JSON.stringify(rs.event && rs.event.brand || rs).slice(0, 80)})`);
  // tournament: TV branding by opaque board id, and the spectator extras
  const PARS = HOLES.map((h) => h.par), TCOURSE = { id: HOME.id, name: "Riverside Links", where: "Hartland, WI", teeName: "Blue", layout: "18", holeNums: PARS.map((_, i) => i + 1), pars: PARS, si: HOLES.map((h) => h.si), yards: HOLES.map((h) => h.yards), rating: 72.3, slope: 131 };
  const tr = await post(`/api/org/${org}/tournament`, A, { cfg: { name: "Club Championship", startsAt: Date.now() + 3600000, course: TCOURSE, format: "gross", groupSize: 4, checkin: "off" } });
  const G = await acct("Eve Lund"); await post(`/api/org/${org}/tournament/${tr.code}/admin`, A, { action: "publish" });
  await post(`/api/tournament/${tr.code}/register`, G, { name: "Eve Lund", hcpIndex: 8 });
  const adm = (b) => post(`/api/org/${org}/tournament/${tr.code}/admin`, A, b);
  await adm({ action: "drawGroups", order: "registration" }); const st = await adm({ action: "start" });
  ok(!!tr.code && st.ok !== false, `F setup: a live tournament on the club's catalog course (${JSON.stringify(st).slice(0, 160)})`);
  const tset = await eb(org, tr.code, A, { title: "Members Charity Classic", banner: { name: "Lakeside Motors", img: PNG } });
  ok(tset.ok && tset.brand.title === "Members Charity Classic", `F: the same route brands a tournament (${tset.s} ${tset.error || ""})`);
  const tvk = (await get(`/api/org/${org}/tv-key`, A)).key || (await post(`/api/org/${org}/tv-key`, A, { action: "create" })).key;
  let tb = await get(`/api/org/${org}/tv-brand`, null, k(tvk));
  ok(tb.s === 200 && tb.ok && Object.keys(tb.brands).length === 0, `F: a tournament that is NOT on the display sends no branding to the display (${JSON.stringify(tb).slice(0, 100)})`);
  await post(`/api/org/${org}/tournament/${tr.code}/share`, A, { action: "settings", display: true });
  tb = await get(`/api/org/${org}/tv-brand`, null, k(tvk));
  const boards = await get(`/api/org/${org}/tv-tour`, null, k(tvk)); const sids = (boards.boards || []).map((b) => b.sid);
  ok(tb.ok && sids.length === 1 && Object.keys(tb.brands).join() === sids[0] && tb.brands[sids[0]].title === "Members Charity Classic" && tb.brands[sids[0]].banner.name === "Lakeside Motors", `F: once it is on the display its branding is sent, keyed by the board's opaque id (${Object.keys(tb.brands).join()} / ${sids.join()})`);
  ok(!JSON.stringify(tb).includes(tr.code) && !JSON.stringify(tb).includes(oc), "F: the display branding carries no event or round code (and nothing of the outing, which has no board)");
  ok((await get(`/api/org/${org}/tv-brand`, null, k(key9))).s === 403 && (await get(`/api/org/${org}/tv-brand`, null)).s === 401 && (await get(`/api/org/${org}/tv-brand`, X)).s === 403, "F: another club's display key (403), no credential (401) and another club's owner (403) get no branding");
  // spectator extras
  const wx = (key, o = org) => get(`/api/org/${o}/watch-extras`, null, key ? { "x-watch-key": key } : {});
  const wkey = (await post(`/api/org/${org}/tournament/${tr.code}/share`, A, { action: "create" })).key;
  const e1 = await wx(wkey);
  ok(e1.s === 200 && e1.ok && e1.brand.title === "Members Charity Classic" && e1.state === "mapped" && e1.course.name === "Riverside Links" && e1.map.holes.length === 18, `F: the spectator link gets the branding and the course drawing (${e1.s} ${e1.state} ${e1.map && e1.map.holes.length})`);
  // every word the answer carries (names, values and keys, not the picture's bytes or the drawing's numbers: a code made only of
  // digits, about one in 200, also turns up inside 185 kB of coordinates)
  const said = (v) => (typeof v === "string" ? (v.startsWith("data:image/") ? "" : v + "\n") : v && typeof v === "object" ? Object.entries(v).map(([k, x]) => (Array.isArray(v) ? "" : k + "\n") + said(x)).join("") : "");
  ok(said({ a: [{ note: "x" + tr.code }] }).includes(tr.code) && said({ [tr.code]: 1 }).includes(tr.code), "F: (the check itself finds a code in a value or a key)");
  ok(Object.keys(e1).sort().join() === "brand,course,map,ok,s,state" && !/Eve Lund|markers|"lat"|"lng"/.test(JSON.stringify(e1)) && !said(e1).includes(tr.code) && !said(e1).includes(G.id), `F: nothing else: no golfer, no marker, no coordinates, no code (${Object.keys(e1).sort().join()})`);
  ok((await wx(null)).s === 403 && (await wx("WRONGKEY123")).s === 403 && (await wx(wkey, org9)).s === 403 && (await wx(tvk)).s === 403, "F: no key, a wrong key, the right key at another club and a DISPLAY key are all refused (403)");
  const c0 = osmCalls; await wx(wkey); ok(osmCalls === c0, "F: the spectator page never causes a provider request");
  const wkey2 = (await post(`/api/org/${org}/tournament/${tr.code}/share`, A, { action: "rotate" })).key;
  ok(!!wkey2 && wkey2 !== wkey && (await wx(wkey)).s === 403 && (await wx(wkey2)).s === 200, "F: rotating the spectator link ends the old link's extras; the new one works");
  await post(`/api/org/${org}/tournament/${tr.code}/share`, A, { action: "revoke" });
  ok((await wx(wkey2)).s === 403, "F: revoking the spectator link ends its extras");
}

// ---------------------------------------------------------------- D. provider recovery (negative cache shortened: TEST ONLY)
{
  const DOWN = await up("Outage Valley", OUT);
  const A5 = await acct("Owner5"); const org5 = (await post("/api/org/create", A5, { name: "Valley" })).orgId;
  await post(`/api/org/${org5}/display-course`, A5, { courseId: DOWN.id });
  down = true; outServe = true;
  let c = await get(`/api/org/${org5}/course-map`, A5);
  ok(c.state === "unavailable" && c.map === null, `D: provider down: "unavailable" (${c.state})`);
  const c1 = osmCalls; down = false;
  c = await get(`/api/org/${org5}/course-map`, A5);
  ok(c.state === "unavailable" && osmCalls === c1, `D: provider back, inside the window: still "unavailable" and the provider is NOT asked again (${c.state}, ${osmCalls - c1} calls)`);
  await sleep(2600);
  c = await until(async () => { const x = await get(`/api/org/${org5}/course-map`, A5); return x.state === "mapped" ? x : null; }, 6000);
  ok(c && c.state === "mapped" && c.map.holes.length === 18 && osmCalls > c1, `D: after the window the provider is asked once more and the course is drawn by itself (${c?.state}, n=${c?.map?.holes?.length})`);
  const c2 = osmCalls; await get(`/api/org/${org5}/course-map`, A5); await get(`/api/org/${org5}/course-map`, A5);
  ok(osmCalls === c2, "D: once drawn, re-reading asks the provider nothing");
  const tk = await until(async () => { const r = await admin(`/api/admin/courses/mapcenter?status=outage&id=${DOWN.id}&limit=50`); return r.ok ? r : null; });
  ok(tk && (tk.courses || []).length === 0, `D: the outage task filed while the provider was down is no longer outstanding (${(tk?.courses || []).length})`);
}
await mf.dispose();
// the setting is test-only: without TEST_MODE the 2-minute window stands
{
  mf = mk({ DISPLAY_NEG_TTL_S: "1" }); await mf.ready;
  const ns2 = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT2 = ns2.get(ns2.idFromName("global"));
  const DOWN = await (await CAT2.fetch("https://do/upsert", { method: "POST", body: JSON.stringify({ name: "Outage Valley", where: "Hartland, WI", holes: HOLES, tees: TEES, defaultTee: "Blue", source: "provider", coordSrc: "provider", ...OUT }) })).json();
  const A5 = await acct("Owner5"); const org5 = (await post("/api/org/create", A5, { name: "Valley" })).orgId;
  await post(`/api/org/${org5}/display-course`, A5, { courseId: DOWN.id });
  down = true; outServe = true;
  let c = await get(`/api/org/${org5}/course-map`, A5);
  const c1 = osmCalls; down = false; await sleep(1600);
  const c3 = await get(`/api/org/${org5}/course-map`, A5);
  ok(c.state === "unavailable" && c3.state === "unavailable" && osmCalls === c1, `D: WITHOUT TEST_MODE the shortened window is ignored: still inside the 2-minute window, provider not asked (${c3.state}, ${osmCalls - c1} calls)`);
  await mf.dispose();
}
console.log(`${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
