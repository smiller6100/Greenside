// DISPLAY-B — the course is permanent on every club display; live activity is an overlay.
// Real worker (Miniflare) + the REAL OpenStreetMap fixture and official scorecard used by the Mapping Center tests
// (a regression fixture only: nothing in the product code names a course). The provider is a stub that answers like
// the real one and can be emptied or switched off.
//   A. no course chosen: "unset"; the pace payload still answers
//   B. staff choose the course (permissions, catalog-confirmed identity only)
//   C. ZERO groups: the whole course is served (the defect: it used to exist only through a round)
//   D. markers: only a group whose golfer shares location, on this course; the others stay list-only
//   E. tenant isolation and display-key permissions / revocation
//   F. the public /tv payload is unchanged; /display adds only `groups` and `markers`
//   G. holds are respected (a hole the scorecard contradicts is not drawn)
//   H. unmapped course / provider outage: explained state, one Mapping Center task, no repeated provider requests
//   I. the test club draws its own synthetic course, labelled; no real club can be pointed at it
//   J. the course of a club's own event is adopted when nothing was chosen
//   K. the last group finishes: marker gone, course still served
// Build: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs --log-level=error
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(); const JF = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
console.log("DISPLAY-B course displays (course independent of live activity; real OSM fixture, stubbed provider)");
const cardJ = JF("worker/fixtures/corpus_p12/p12_legend_bristlecone_card.json");
const TEES = cardJ.tees.map((t) => ({ name: t.name, holes: t.yards.map((y, i) => ({ num: i + 1, par: cardJ.rows[t.parRow][i], si: cardJ.rows[t.siRow][i], yards: y })) }));
const HOLES = TEES.find((t) => t.name === "Blue").holes;
const OSM = JF("worker/fixtures/osm/legend_bristlecone.json");
const AT = { lat: 43.1141, lng: -88.3225 }, FAR = { lat: 44.5, lng: -90.1 }, FAR2 = { lat: 45.2, lng: -91.3 };
let V = "real", down = false, osmCalls = 0;
const variant = () => { const els = JSON.parse(JSON.stringify(OSM.elements));
  if (V === "short3") { const w = els.find((e) => e.tags?.golf === "hole" && e.tags.ref === "3"); const g = w.geometry, a = g[g.length - 1], b = g[0]; w.geometry = [{ lat: a.lat + (b.lat - a.lat) * 0.3, lon: a.lon + (b.lon - a.lon) * 0.3 }, a]; return els; }
  return els; };
const near = (la, ln, c) => Math.abs(la - c.lat) < 0.06 && Math.abs(ln - c.lng) < 0.08;
const DO = (c) => ({ className: c, useSQLite: true });
const mk = (bindings = {}, persist) => new Miniflare({ ...(persist ? { durableObjectsPersist: persist } : {}), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1", ...bindings },
  outboundService: async (req) => {
    const u = new URL(req.url);
    if (/overpass/.test(u.hostname)) { osmCalls++; if (down) return new Response("down", { status: 504 });
      const body = decodeURIComponent(await req.text().catch(() => "")); const m = /around:\d+,(-?[\d.]+),(-?[\d.]+)/.exec(body); const la = m ? Number(m[1]) : NaN, ln = m ? Number(m[2]) : NaN;
      return new Response(JSON.stringify({ elements: near(la, ln, AT) ? variant() : [] }), { headers: { "content-type": "application/json" } }); }
    if (u.hostname === "api.openstreetmap.org") { osmCalls++; return down ? new Response("down", { status: 503 }) : new Response(JSON.stringify({ elements: [] }), { headers: { "content-type": "application/json" } }); }
    return new Response("no network in test", { status: 599 });
  },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
let mf = mk(); await mf.ready;
const base = "http://127.0.0.1:8787"; let ip = 0; const fip = () => `198.51.${100 + Math.floor(ip / 250)}.${(++ip) % 250 + 1}`;
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
const post = async (p, a, b, extra = {}) => J(await mf.dispatchFetch(base + p, { method: "POST", headers: { ...(a ? auth(a) : {}), "content-type": "application/json", "cf-connecting-ip": fip(), ...extra }, body: JSON.stringify(b || {}) }));
const get = async (p, a, extra = {}) => J(await mf.dispatchFetch(base + p, { headers: { ...(a ? auth(a) : {}), "cf-connecting-ip": fip(), ...extra } }));
const raw = async (p, a, extra = {}) => (await mf.dispatchFetch(base + p, { headers: { ...(a ? auth(a) : {}), "cf-connecting-ip": fip(), ...extra } })).text();
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret }; };
async function member(org, A, role) { const m = await acct(role); const inv = await post(`/api/org/${org}/invite`, A, { role }); await post(`/api/org/${org}/accept`, m, { code: inv.code }); return m; }
const until = async (f, ms = 8000) => { const t = Date.now(); for (;;) { const v = await f(); if (v || Date.now() - t > ms) return v; await new Promise((r) => setTimeout(r, 40)); } };
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
const cat = async (path, body) => (await CAT.fetch(`https://do/${path}`, body ? { method: "POST", body: JSON.stringify(body) } : {})).json();
const up = (name, at = AT, extra = {}) => cat("upsert", { name, where: "Hartland, WI", holes: HOLES, tees: TEES, defaultTee: "Blue", source: "provider", coordSrc: "provider", ...at, ...extra });
const tasks = async (c) => { const r = await J(await mf.dispatchFetch(`${base}/api/admin/courses/mapcenter?status=active&id=${c.id}&limit=400`, { headers: { "x-admin-key": "K", "cf-connecting-ip": fip() } })); const o = await J(await mf.dispatchFetch(`${base}/api/admin/courses/mapcenter?status=outage&id=${c.id}&limit=400`, { headers: { "x-admin-key": "K", "cf-connecting-ip": fip() } }));
  return [...(r.courses || []), ...(o.courses || [])].flatMap((x) => x.layouts.flatMap((l) => l.holes.flatMap((h) => h.tasks))); };

const A = await acct("Owner");
const org = (await post("/api/org/create", A, { name: "Riverside Club" })).orgId;
const P = await member(org, A, "proshop"), VW = await member(org, A, "viewer"), X = await acct("Outsider");
const HOME = await up("Riverside Links"), OTHER = await up("Elsewhere Golf Club", FAR), BARE = await up("Unmapped Meadows", FAR2);
ok(!!org && !!HOME.id && !!OTHER.id, "setup: a club and catalog courses");

// ---- A ----
let cm = await get(`/api/org/${org}/course-map`, A);
ok(cm.s === 200 && cm.state === "unset" && cm.map === null && cm.canSet === true, `A: no course chosen and no event: "unset", staff may choose (${cm.state})`);
let d0 = await get(`/api/org/${org}/display`, A);
ok(d0.ok && d0.rows.length === 0 && d0.groups === 0 && Array.isArray(d0.markers) && d0.markers.length === 0, "A: the live overlay answers with zero groups");
ok(osmCalls === 0, "A: an unset course makes no provider request");

// ---- B ----
ok((await post(`/api/org/${org}/display-course`, VW, { courseId: HOME.id })).s === 403, "B: a viewer cannot choose the course");
ok((await post(`/api/org/${org}/display-course`, X, { courseId: HOME.id })).s === 403, "B: an outsider cannot choose the course");
ok((await post(`/api/org/${org}/display-course`, null, { courseId: HOME.id })).s === 401, "B: signed out: refused");
ok((await post(`/api/org/${org}/display-course`, A, { courseId: "c_deadbeef" })).s === 422, "B: an id the catalog does not know is refused");
ok((await post(`/api/org/${org}/display-course`, A, { courseId: "Riverside Links", name: "x", at: [1, 2] })).s === 400, "B: free text is not an identity");
const set = await post(`/api/org/${org}/display-course`, P, { courseId: HOME.id, name: "Forged Name", at: [10, 10] });
ok(set.ok && set.displayCourse.cid === HOME.id && set.displayCourse.name === "Riverside Links" && Math.abs(set.displayCourse.at[0] - AT.lat) < 1e-6 && set.displayCourse.auto === false, `B: pro shop sets it; name and coordinate are the catalog's, not the request's (${JSON.stringify(set.displayCourse)})`);

// ---- C: zero groups ----
cm = await get(`/api/org/${org}/course-map`, A);
ok(cm.state === "mapped" && cm.course.name === "Riverside Links" && cm.course.test === false, `C: with NOBODY playing the course is served (${cm.state})`);
ok(cm.map.holes.length === 18 && cm.map.holes.map((h) => h.n).join() === Array.from({ length: 18 }, (_, i) => i + 1).join(), `C: all 18 holes, numbered (${cm.map?.holes?.length})`);
ok(cm.map.holes.every((h) => h.line.length >= 2 && h.green && Math.abs(h.green[0] - AT.lat) < 0.03 && Math.abs(h.green[1] - AT.lng) < 0.04), "C: every hole has a centre line and a green at this course's ground");
ok(cm.map.holes.filter((h) => h.greenPoly.length >= 3).length >= 15 && cm.map.holes.some((h) => h.fairways.length > 0) && cm.map.holes.some((h) => h.bunkers.length > 0), "C: greens, fairways and bunkers are drawn where mapped");
ok(cm.map.holes.every((h) => h.par === HOLES[h.n - 1].par), "C: pars are the scorecard's");
const b = cm.map.bounds; ok(b && b[0] < b[2] && b[1] < b[3] && cm.map.holes.every((h) => h.line.every((p) => p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3])), "C: bounds frame the whole course");
const cmTxt = await raw(`/api/org/${org}/course-map`, A);
ok(!/yards|teeToGreen|"dist|cardRev|"cid"|holdHoles/.test(cmTxt), "C: a display receives a drawing only: no yardage, distance or identity internals");
const key = (await post(`/api/org/${org}/tv-key`, A, { action: "create" })).key;
const kcm = await get(`/api/org/${org}/course-map`, null, { "x-tv-key": key });
ok(kcm.state === "mapped" && kcm.map.holes.length === 18 && kcm.canSet === false, "C: the shared display link gets the same course with zero groups, and cannot change it");
ok((await get(`/api/org/${org}/course-map`, VW)).state === "mapped", "C: any member sees the course");
const callsC = osmCalls;
await get(`/api/org/${org}/course-map`, A); await get(`/api/org/${org}/course-map`, null, { "x-tv-key": key });
ok(osmCalls === callsC, "C: re-reading the course makes no further provider request");

// ---- D: markers ----
const mkOuting = async (o, a, name, c, at) => (await post(`/api/org/${o}/outing`, a, { name, courseName: c.name, courseId: c.id, lat: at.lat, lng: at.lng, course: HOLES.map((h) => ({ num: h.num, par: h.par, si: h.si })), teeName: "Blue", players: [] }));
const o1 = await mkOuting(org, A, "Member Day", HOME, AT);
ok(!!o1.code, `D: an outing on the club's course (${JSON.stringify(o1).slice(0, 160)})`);
await post(`/api/org/${org}/outing/${o1.code}/schedule`, A, { startsAt: Date.now() - 20 * 60000, tz: "America/Chicago" });
async function sock(code, p) {
  const res = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; const inbox = []; ws.accept(); ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  const waitFor = (pred, ms = 4000) => until(() => inbox.find(pred) || null, ms);
  ws.send(JSON.stringify({ type: "addPlayer", id: p.id, name: p.name, hcp: 10, group: p.group }));
  const sess = await waitFor((m) => m.type === "session" && m.pid === p.id);
  ws.send(JSON.stringify({ type: "identify", pid: p.id, sk: sess?.sk, rid: 1 })); await waitFor((m) => m.type === "identified");
  let n = 0;
  const score = async (hole, strokes) => { const opId = `${p.id}-${hole}-${++n}`; ws.send(JSON.stringify({ type: "op", op: { opId, kind: "score", player: p.id, hole, value: strokes, seq: n, basis: 0 } })); return waitFor((m) => m.type === "opAck" && m.opId === opId); };
  const share = async (hole) => { ws.send(JSON.stringify({ type: "shareStart", id: p.id, op: "s" + (++n) })); const ack = await waitFor((m) => m.type === "shareAck"); inbox.length = 0; ws.send(JSON.stringify({ type: "pos", id: p.id, lat: AT.lat + 0.001, lng: AT.lng + 0.001, acc: 6, hole, gen: ack?.gen, age: 1000 })); };
  return { ws, score, share };
}
const disp = (o = org, a = A, extra = {}) => get(`/api/org/${o}/display`, a, extra);
const amy = await sock(o1.code, { id: "pAmy", name: "Amy Lee", group: "1" });
const bo = await sock(o1.code, { id: "pBo", name: "Bo Park", group: "2" });
await amy.score(1, 4); await bo.score(1, 5);
let d = await until(async () => { const x = await disp(); return x.rows?.length === 2 ? x : null; });
ok(d && d.groups === 2 && d.markers.length === 0, `D: two groups out, nobody sharing location: both on the list, NO marker (${JSON.stringify(d?.markers)})`);
await amy.share(2);
d = await until(async () => { const x = await disp(); return x.markers?.length === 1 ? x : null; });
const amyRow = d?.rows.find((r) => r.no === d.markers[0]);
ok(d && amyRow && amyRow.hole === 2 && d.rows.length === 2, `D: the group whose golfer shares location gets a marker, by tracking number (${JSON.stringify(d?.markers)})`);
const boRow = d?.rows.find((r) => r.no !== amyRow?.no);
ok(boRow && !d.markers.includes(boRow.no) && boRow.hole === 2, "D: the group that has NOT shared location is never drawn (still listed by pace, hole estimated from scores)");
// a second outing of the same club on ANOTHER course, sharing location: listed, never drawn on this course
const o2 = await mkOuting(org, A, "Away Day", OTHER, FAR);
await post(`/api/org/${org}/outing/${o2.code}/schedule`, A, { startsAt: Date.now() - 20 * 60000, tz: "America/Chicago" });
const cy = await sock(o2.code, { id: "pCy", name: "Cy Young", group: "1" });
await cy.score(1, 4); await cy.share(2);
d = await until(async () => { const x = await disp(); return x.rows?.length === 3 ? x : null; });
await new Promise((r) => setTimeout(r, 400)); d = await disp();
ok(d.rows.length === 3 && d.markers.length === 1 && d.markers[0] === amyRow.no, `D: a group sharing location on another course is not drawn on this course's map (${JSON.stringify(d.markers)})`);

// ---- F: payload shapes / privacy ----
const tvB = await get(`/api/org/${org}/tv`, null, { "x-tv-key": key });
ok(JSON.stringify(Object.keys(tvB).filter((k) => k !== "s").sort()) === JSON.stringify(["behind", "club", "notes", "ok", "onPace", "rows", "targetMin18", "updatedAt"]), "F: the public /tv payload is unchanged");
const dk = await disp(org, null, { "x-tv-key": key });
ok(JSON.stringify(Object.keys(dk).filter((k) => k !== "s").sort()) === JSON.stringify(["behind", "club", "groups", "markerHoles", "markers", "notes", "ok", "onPace", "rows", "targetMin18", "updatedAt"]) && dk.markerHoles.length === dk.markers.length && dk.markerHoles.every((n) => Number.isInteger(n)), `F: /display adds only groups + markers + the hole each marker is drawn on (${Object.keys(dk)})`);
ok(dk.rows.every((r) => Object.keys(r).sort().join() === "est,hole,kind,no,pace,status,thru") && dk.markers.every((n) => Number.isInteger(n)), "F: rows are the public rows; markers are tracking numbers only");
const dTxt = (await raw(`/api/org/${org}/display`, null, { "x-tv-key": key })).replace(/"club":"[^"]*"/, "");
ok(!/Amy|Bo Park|Cy Young|pAmy|pBo|pCy|Member Day|Away Day|43\.11|-88\.32|"lat"|"lng"/.test(dTxt) && !dTxt.includes(o1.code) && !dTxt.includes(o2.code), "F: ADVERSARIAL: no name, player id, event name, round code or coordinate in the display payload");
ok(dk.onPace + dk.behind <= dk.rows.length && dk.groups === 3, "F: totals: groups out, on pace, behind");

// ---- E: tenants + key ----
const B2 = await acct("Owner2"); const org2 = (await post("/api/org/create", B2, { name: "Hilltop" })).orgId;
const o3 = await mkOuting(org2, B2, "Hilltop Open", HOME, AT);
await post(`/api/org/${org2}/outing/${o3.code}/schedule`, B2, { startsAt: Date.now() - 20 * 60000, tz: "America/Chicago" });
const di = await sock(o3.code, { id: "pDi", name: "Di Ng", group: "1" }); await di.score(1, 4); await di.share(2);
const d2 = await until(async () => { const x = await disp(org2, B2); return x.rows?.length === 1 ? x : null; });
ok(d2 && d2.rows.length === 1, "E: the other club sees its own group");
d = await disp(org, null, { "x-tv-key": key });
ok(d.rows.length === 3 && d.markers.length === 1, "E: this club's display shows nothing of the other club playing the same course");
ok((await disp(org2, null, { "x-tv-key": key })).s === 403 && (await get(`/api/org/${org2}/course-map`, null, { "x-tv-key": key })).s === 403, "E: this club's display key opens nothing at another club");
ok((await disp(org2, A)).s === 403 && (await get(`/api/org/${org2}/course-map`, A)).s === 403 && (await get(`/api/org/${org}/course-map`, X)).s === 403, "E: a non-member is refused the overlay and the course");
ok((await get(`/api/org/${org}/course-map`, null)).s === 401 && (await disp(org, null)).s === 401, "E: no credential: refused");
const key2 = (await post(`/api/org/${org}/tv-key`, A, { action: "create" })).key;
ok((await disp(org, null, { "x-tv-key": key })).s === 403 && (await get(`/api/org/${org}/course-map`, null, { "x-tv-key": key })).s === 403, "E: a rotated display link stops working for the overlay and the course");
ok((await get(`/api/org/${org}/course-map`, null, { "x-tv-key": key2 })).state === "mapped", "E: the new link works");
await post(`/api/org/${org}/tv-key`, A, { action: "disable" });
ok((await disp(org, null, { "x-tv-key": key2 })).s === 403 && (await get(`/api/org/${org}/course-map`, null, { "x-tv-key": key2 })).s === 403, "E: a disabled display link stops working");

// ---- K: the last group finishes ----
for (let h = 2; h <= 18; h++) { await amy.score(h, 4); await bo.score(h, 4); }
d = await until(async () => { const x = await disp(); return x.rows && x.rows.filter((r) => r.hole != null).length === 1 ? x : null; });
ok(d && d.markers.length === 0 && d.groups === 1, `K: both groups on this course finished: no marker left (${JSON.stringify({ g: d?.groups, m: d?.markers })})`);
cm = await get(`/api/org/${org}/course-map`, A);
ok(cm.state === "mapped" && cm.map.holes.length === 18, "K: the course is still served after the last group finished");

// ---- G: holds ----
V = "short3"; const HOLD = await up("Shortened Third Golf Club", { lat: AT.lat + 0.0001, lng: AT.lng });
const A3 = await acct("Owner3"); const org3 = (await post("/api/org/create", A3, { name: "Held Club" })).orgId;
ok((await post(`/api/org/${org3}/display-course`, A3, { courseId: HOLD.id })).ok, "G: setup");
cm = await get(`/api/org/${org3}/course-map`, A3);
ok(cm.state === "mapped" && cm.held.includes(3) && !cm.map.holes.some((h) => h.n === 3) && cm.map.holes.length === 17, `G: a hole the scorecard contradicts is held and NOT drawn; the other 17 are (${cm.state} held ${JSON.stringify(cm.held)} n=${cm.map?.holes?.length})`);
V = "real";

// ---- H: unmapped / outage ----
const A4 = await acct("Owner4"); const org4 = (await post("/api/org/create", A4, { name: "Meadows" })).orgId;
await post(`/api/org/${org4}/display-course`, A4, { courseId: BARE.id });
const c0 = osmCalls;
cm = await get(`/api/org/${org4}/course-map`, A4);
ok(cm.state === "unmapped" && cm.map === null && cm.course.name === "Unmapped Meadows", `H: a course with no geometry is reported unmapped, with its name (${cm.state})`);
const t1 = await until(async () => { const t = await tasks(BARE); return t.some((x) => x.code === "map-missing") ? t : null; });
ok(t1 && t1.filter((x) => x.code === "map-missing").length === 1, `H: the display filed ONE Mapping Center task (${JSON.stringify((t1 || []).map((x) => x.code))})`);
const c1 = osmCalls;
for (let i = 0; i < 3; i++) await get(`/api/org/${org4}/course-map`, A4);
await new Promise((r) => setTimeout(r, 300));
const t2 = await tasks(BARE);
ok(t2.filter((x) => x.code === "map-missing").length === 1, "H: re-reading does not duplicate the task");
ok(c1 > c0 && osmCalls === c1, `H: and makes no further provider request (${c0} -> ${c1} -> ${osmCalls})`);
ok((await disp(org4, A4)).ok, "H: the pace list still answers for an unmapped course");
down = true; const DOWN = await up("Outage Valley", { lat: 46.1, lng: -92.2 });
const A5 = await acct("Owner5"); const org5 = (await post("/api/org/create", A5, { name: "Valley" })).orgId;
await post(`/api/org/${org5}/display-course`, A5, { courseId: DOWN.id });
cm = await get(`/api/org/${org5}/course-map`, A5);
ok(cm.state === "unavailable" && cm.map === null, `H: provider outage: "unavailable", not "unmapped" (${cm.state})`);
const t3 = await until(async () => { const t = await tasks(DOWN); return t.length ? t : null; });
ok(t3 && t3.every((x) => x.code === "provider-outage"), `H: an outage is filed as an outage, never as missing geometry (${JSON.stringify((t3 || []).map((x) => x.code))})`);
down = false;

// ---- J: adoption from the club's own event ----
const A6 = await acct("Owner6"); const org6 = (await post("/api/org/create", A6, { name: "Adopters" })).orgId;
const o6 = await mkOuting(org6, A6, "Opening Day", HOME, AT);
cm = await get(`/api/org/${org6}/course-map`, A6);
ok(!!o6.code && cm.state === "mapped" && cm.course.name === "Riverside Links" && cm.course.auto === true && cm.map.holes.length === 18, `J: nothing chosen: the catalog course of the club's own event is adopted and drawn (${cm.state})`);
ok((await post(`/api/org/${org6}/display-course`, A6, { action: "clear" })).ok && (await post(`/api/org/${org6}/display-course`, A6, { courseId: OTHER.id })).displayCourse.auto === false, "J: staff can replace the adopted course");

// ---- I: the test club ----
const callsI = osmCalls;
await mf.dispose();
const PERSIST = mkdtempSync(join(tmpdir(), "dispb-"));
mf = mk({}, PERSIST); await mf.ready;
const TO = await acct("PlatformOwner");
await mf.dispose(); mf = mk({ PLATFORM_OWNERS: TO.id }, PERSIST); await mf.ready;
const tc = await post("/api/org/test-club", TO, {});
ok(tc.ok && !!tc.course?.id, `I: setup: the test club is provisioned (${JSON.stringify(tc).slice(0, 160)})`);
cm = await get(`/api/org/gss-test-club/course-map`, TO);
ok(cm.state === "mapped" && cm.course.test === true && cm.course.name === "GS2 Test Golf Club" && cm.map.holes.length === 18, `I: the test club draws its synthetic course, flagged as test geometry (${cm.state} test=${cm.course?.test})`);
ok((await post(`/api/org/gss-test-club/display-course`, TO, { courseId: tc.course.id })).s === 409, "I: the test club's course cannot be changed");
const R = await acct("RealOwner"); const orgR = (await post("/api/org/create", R, { name: "Real Club" })).orgId;
ok((await post(`/api/org/${orgR}/display-course`, R, { courseId: tc.course.id })).s === 422, "I: a real club cannot be pointed at the test course");
ok((await get(`/api/org/${orgR}/course-map`, R)).state === "unset", "I: and stays without a course");
const tk = (await post(`/api/org/gss-test-club/tv-key`, TO, { action: "create" })).key;
const kc = await get(`/api/org/gss-test-club/course-map`, null, { "x-tv-key": tk });
ok(kc.state === "mapped" && kc.course.test === true, "I: the test club's display link shows the same labelled test course");
ok(osmCalls === callsI, "I: the synthetic course never asks a map provider");

await mf.dispose(); rmSync(PERSIST, { recursive: true, force: true });
console.log(`${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
