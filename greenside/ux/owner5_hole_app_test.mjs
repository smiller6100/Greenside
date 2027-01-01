// OWNER5-HOLE — running-app gate (REAL backend: miniflare Worker with GolfRound, CupEvent, Organization, League DOs).
//
// O5-01 Ryder Cup scoring banner: NO element overlap anywhere in the Cup playing surface — the compact match header
//   (back, status, detail, disclosure, Cup standing, both sides' golfer names), the tabs, and the map overlays
//   (hole header, B/C/F panel, top-right totals card, gear, dock, attribution). Checked by bounding-box intersection of
//   every visible text run (clipped to its clipping containers), icon, swatch and control, plus card-vs-card and
//   "escapes its card / the viewport" checks, across: Singles, Four-Ball (Nassau), Foursomes, Scramble · signature /
//   daylight / battery · 320x568, 375x667, 390x844, 430x932 · landscape 844x390 · notch safe-area insets · root font
//   1.3x / 1.6x and text-only zoom 1.3x / 1.6x (iOS Dynamic Type equivalent) · long golfer + team names.
//   OWNER-3/OWNER-4 rules re-checked: totals card top-right (like everyday), full-height map, nothing below the map,
//   dock tap records par, dock never opens the editor.
// O5-05 Default hole orientation: the golfer stands on the tee looking down the hole. The tee and green are projected
//   to screen coordinates with the live MapLibre camera: tee BELOW green (tee y > green y), both inside the visible
//   map between the hole header and the dock, near-vertical line of play, and the hole uses most of the height — on
//   hole load, after hole changes (N, NE, E, SE, S, SW, W, NW, dogleg, tee-less), after a score entry, after simulated
//   GPS updates, after a viewport resize/rotation, and after a manual rotate + pan then Recenter; in everyday,
//   outing, league, tournament and every Cup format. A manual camera survives score entry and GPS updates.
// Screenshots -> docs/review/owner5hole/ (deviceScaleFactor 1, JPEG).
// Run (after `npx vite build` + the worker bundle): node ux/owner5_hole_app_test.mjs   (port: O5_PORT, default 8957)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
import { evidenceDir } from "./evidence_dir.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) { PASS++; } else { FAIL++; console.log("  FAIL:", m); } };
const _t0 = Date.now(); const log = (...a) => console.log("[" + ((Date.now() - _t0) / 1000).toFixed(1) + "s]", ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.O5_PORT), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "owner5hole"); mkdirSync(SHOTS, { recursive: true });
const SHOT = process.env.SHOTS !== "0";
const SHOT_TAG = process.env.O5_TAG || "after";   // "before" when run against the pre-fix build for evidence
const QUICK = process.env.O5_QUICK === "1";
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => { wss.handleUpgrade(req, socket, head, async (client) => { const early = []; let mws = null; const onC = (d) => { const s = typeof d === "string" ? d : d.toString(); if (mws) { try { mws.send(s); } catch {} } else early.push(s); }; client.on("message", onC); try { const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": "203.0.113.9" } }); mws = r.webSocket; if (!mws) { client.close(); return; } mws.accept(); mws.addEventListener("message", (e) => { try { client.send(e.data); } catch {} }); mws.addEventListener("close", () => { try { client.close(); } catch {} }); for (const s of early.splice(0)) { try { mws.send(s); } catch {} } client.on("close", () => { try { mws.close(); } catch {} }); } catch { try { client.close(); } catch {} } }); });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
// P10-A: leagues and Ryder Cups can only be created by a signed-in GS2 account (server-enforced).
const creatorAcct = async (name = "Creator") => { const d = await (await mf.dispatchFetch(base + "/api/account/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) })).json(); return { id: d.accountId, accountId: d.accountId, secret: d.secret, name }; };
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status }; } };
let ipn = 60; const fip = () => `198.51.100.${(++ipn) % 250 + 1}`;
const auth = (a) => (a ? { "x-account-id": a.accountId, "x-account-secret": a.secret } : {});
const post = async (p, a, b) => J(await mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": fip(), ...auth(a) }, body: JSON.stringify(b || {}) }));
const get = async (p, a) => J(await mf.dispatchFetch(base + p, { headers: { "cf-connecting-ip": fip(), ...auth(a) } }));

// ---- One course whose holes point in EVERY direction, plus a dogleg and a tee-less (green-only) hole. ----
const LAT0 = 43.1700, LNG0 = -88.1450;
const PARS = [4, 4, 4, 3, 4, 4, 5, 4, 4, 4, 4, 4, 3, 4, 4, 5, 4, 4];
const SIS = [7, 3, 11, 1, 15, 5, 17, 9, 13, 8, 4, 12, 2, 16, 6, 18, 14, 10];
const BEARINGS = [0, 45, 90, 135, 180, 225, 270, 315, null /* 9 dogleg */, null /* 10 tee-less */, 30, 160, 250, 340, 110, 200, 290, 70];
const LENS = [380, 400, 370, 170, 390, 410, 520, 400, 0, 0, 360, 395, 165, 385, 400, 530, 375, 390];
const card = PARS.map((par, i) => ({ num: i + 1, par, yards: LENS[i] || 390, si: SIS[i] }));
const YD_LAT = 111320 * 1.0936133;                       // yards per degree of latitude
const ydLng = (lat) => YD_LAT * Math.cos(lat * Math.PI / 180);
const offs = (p, bearing, yds) => [p[0] + (yds * Math.cos(bearing * Math.PI / 180)) / YD_LAT, p[1] + (yds * Math.sin(bearing * Math.PI / 180)) / ydLng(p[0])];
const greenPoly = (g, b) => [offs(g, b, -14), offs(g, b + 90, 11), offs(g, b, 14), offs(g, b - 90, 11)];
const holes = card.map((c, i) => {
  const tee = [LAT0 + (i % 6) * 0.009, LNG0 + Math.floor(i / 6) * 0.014];
  if (c.num === 9) { // dogleg right: 250 yds at 20 deg, then 150 yds at 85 deg
    const corner = offs(tee, 20, 250), g = offs(corner, 85, 150);
    return { ref: 9, par: 4, tee, greenC: g, green: greenPoly(g, 85), line: [tee, corner, g], fairways: [], rough: [], tees: [], hazards: [], teeToGreenYds: 330 };
  }
  if (c.num === 10) { // Course-Mapper export without a tee: the server uses the green FRONT as the "tee" (worker mapperToHoleMap)
    const g = offs(tee, 200, 390), front = offs(g, 200, -14);
    return { ref: 10, par: 4, tee: front, greenC: g, green: greenPoly(g, 200), line: [front, g], fairways: [], rough: [], tees: [], hazards: [], teeToGreenYds: 390 };
  }
  const b = BEARINGS[i], g = offs(tee, b, LENS[i] - 8);
  return { ref: c.num, par: c.par, tee, greenC: g, green: greenPoly(g, b), line: [tee, g], fairways: [], rough: [], tees: [], hazards: [], teeToGreenYds: LENS[i] - 8 };
});
// trusted: a person verified this map. That is the one kind whose tee-less hole 10 is still drawn; on an unverified map the
// app withholds a hole that measures 14 yards against a 390-yard card (4529125), and this gate is about the camera.
const holemap = { available: true, trusted: true, counts: { holes: 18 }, holes };
const TEE8 = holes[7].tee;
const BAG = [
  { id: "c1", type: "driver", name: "Driver", carry: 250, order: 1, updatedAt: 1 }, { id: "c3", type: "iron", name: "5 Iron", carry: 185, order: 3, updatedAt: 1 },
  { id: "c4", type: "iron", name: "7 Iron", carry: 160, order: 4, updatedAt: 1 }, { id: "c5", type: "wedge", name: "PW", carry: 115, order: 5, updatedAt: 1 },
];

// ---- accounts (long names on purpose) ----
const LONG = "Bartholomew Montgomery-Fitzgerald";
const signup = async (username, name) => post("/api/account/signup", null, { username, password: "secret123", name });
const SAM = await signup("o5sam", LONG);
const ALEX = await signup("o5alex", "Maximiliano Castellanos-Villanueva");
const BO = await signup("o5bo", "Christopher Featherstonehaugh");
const CY = await signup("o5cy", "Alexandria Wolfeschlegelstein");
ok(SAM.ok && ALEX.ok && BO.ok && CY.ok, "setup: real accounts");
const accOf = (a, name, username) => ({ id: a.accountId, secret: a.secret, name, username });

// ---- everyday + outing rounds (real GolfRound DO) ----
const mkRound = async (body) => post("/api/round", null, body);
const made = await mkRound({ name: "Orientation Round", courseName: "Compass GC", customCard: { reason: "test scorecard" }, lat: LAT0, lng: LNG0, teeName: "White", players: [{ id: "p1", name: LONG, hcp: 10 }, { id: "p2", name: "Alex Reed", hcp: 14 }], course: card, formats: { net: true } });
const outing = await mkRound({ name: "Member Outing", courseName: "Compass GC", customCard: { reason: "test scorecard" }, lat: LAT0, lng: LNG0, teeName: "White", outing: true, teamMode: "individual", players: [{ id: "p1", name: LONG, hcp: 10, group: "1" }, { id: "p2", name: "Alex Reed", hcp: 14, group: "1" }, { id: "p3", name: "Bo Larsen", hcp: 4, group: "2" }], course: card, formats: { net: true } });
const lround = await mkRound({ name: "Compass GC · League", roundType: "league", courseName: "Compass GC", customCard: { reason: "test scorecard" }, lat: LAT0, lng: LNG0, teeName: "White", players: [{ id: "p1", name: LONG, hcp: 10 }, { id: "p2", name: "Alex Reed", hcp: 14 }], course: card, formats: { net: true } });
ok(!!made.code && !!outing.code && !!lround.code, "setup: everyday, outing and league rounds");

// ---- tournament (Organization -> tournament -> GolfRound, real scoring credential) ----
const ORG = (await post("/api/org/create", SAM, { name: "Compass Golf Club" })).orgId;
const TCOURSE = { customCard: { reason: "test scorecard" }, id: "cmp1", name: "Compass GC", where: "Test", teeName: "White", layout: "18", holeNums: card.map((h) => h.num), pars: PARS, si: SIS, yards: card.map((h) => h.yards), rating: 72.0, slope: 125, lat: LAT0, lng: LNG0 };
const TCODE = (await post(`/api/org/${ORG}/tournament`, SAM, { cfg: { name: "Compass Open", startsAt: Date.now() + 2 * 3600000, tz: "America/Chicago" } })).code;
const tadmin = (b) => post(`/api/org/${ORG}/tournament/${TCODE}/admin`, SAM, b);
await tadmin({ action: "config", patch: { course: TCOURSE, capacity: 8, groupSize: 2 } });
await tadmin({ action: "publish" });
for (const [a, n, idx] of [[SAM, LONG, 10], [ALEX, "Alex Reed", 14], [BO, "Bo Larsen", 4], [CY, "Cy Moreau", 8]]) await post(`/api/tournament/${TCODE}/register`, a, { name: n, hcpIndex: idx });
await tadmin({ action: "drawGroups", order: "handicap" });
const tst = await tadmin({ action: "start" });
const tplay = await post(`/api/tournament/${TCODE}/play`, SAM, {});
ok(tst.ok && tplay.ok && tplay.sk, `setup: tournament started, scoring credential held (${TCODE})`);

// ---- Ryder Cups (real CupEvent DO), one per format, long golfer + team names; Sam's seat is his ACCOUNT ----
async function cupSock(c) {
  const r = await mf.dispatchFetch(`${base}/api/cup/${c}`, { headers: { Upgrade: "websocket" } });
  const ws = r.webSocket; ws.accept(); const msgs = [];
  ws.addEventListener("message", (e) => { try { msgs.push(JSON.parse(e.data)); } catch {} });
  return { ws, msgs, send: (o) => ws.send(JSON.stringify(o)) };
}
const cupState = async (c) => get(`/api/cup/${c}`);
const CUPS = {};
const FORMATS = ["singles", "fourball", "foursomes", "scramble"];
for (const format of FORMATS) {
  const cup = await post("/api/cup/create", await creatorAcct(), { name: "Compass Cup", method: "low", teams: { A: { name: "Team Stars and Stripes", color: "#15392a" }, B: { name: "Continental Europe", color: "#1e5fa8" } },
    course: { customCard: { reason: "test scorecard" }, name: "Compass GC", where: "", lat: LAT0, lng: LNG0, teeName: "White", holes: card } });
  const C = cup.code, ADM = cup.adminToken; const adm = await cupSock(C); const A = (o) => adm.send({ ...o, token: ADM });
  A({ type: "meta", statsOn: true, statEntryMode: "personal", ...(format === "fourball" ? { scoring: "nassau" } : {}) });
  A({ type: "rosterAdd", reqId: "seed", players: [
    { name: LONG, acctId: SAM.accountId, hcp: 10, team: "A" }, { name: "Maximiliano Castellanos-Villanueva", hcp: 14, team: "A" },
    { name: "Christopher Featherstonehaugh", hcp: 4, team: "B" }, { name: "Alexandria Wolfeschlegelstein", hcp: 8, team: "B" },
    { name: "Dee Dalton", hcp: 6, team: "A" }, { name: "Eve Ellis", hcp: 9, team: "B" }] });
  await sleep(300);
  let st = await cupState(C);
  const id = (first) => st.roster.find((p) => p.name.startsWith(first)).id;
  const ME = "acct_" + SAM.accountId;
  A({ type: "sessionAdd", name: { singles: "Sunday Singles", fourball: "Saturday Morning Four-Ball", foursomes: "Saturday Afternoon Foursomes", scramble: "Friday Scramble" }[format], format }); await sleep(150);
  st = await cupState(C); const S = st.sessions[0].id;
  const sideA = format === "singles" ? [ME] : [ME, id("Maxi")], sideB = format === "singles" ? [id("Chris")] : [id("Chris"), id("Alexa")];
  A({ type: "matchAdd", sessionId: S, sideA, sideB });
  if (format === "singles") A({ type: "matchAdd", sessionId: S, sideA: [id("Dee")], sideB: [id("Eve")] });
  await sleep(250); st = await cupState(C);
  const mt = st.matches[0];
  const tb = format === "foursomes" || format === "scramble";
  const mine = [4, 3, 5, 3, 4, 4, 4], theirs = [4, 4, 5, 4, 5, 4, 5];
  for (let h = 0; h < 7; h++) {
    if (tb) { A({ type: "score", matchId: mt.id, slot: "A", hole: h, value: mine[h] }); A({ type: "score", matchId: mt.id, slot: "B", hole: h, value: theirs[h] }); }
    else { for (const p of sideA) A({ type: "score", matchId: mt.id, slot: p, hole: h, value: mine[h] }); for (const p of sideB) A({ type: "score", matchId: mt.id, slot: p, hole: h, value: theirs[h] }); }
  }
  if (format === "singles") { const m2 = st.matches[1]; for (let h = 0; h < 18; h++) { A({ type: "score", matchId: m2.id, slot: id("Dee"), hole: h, value: h < 5 ? 3 : 4 }); A({ type: "score", matchId: m2.id, slot: id("Eve"), hole: h, value: 4 }); } }
  await sleep(900);
  CUPS[format] = { C, ADM, ME, mt: (await cupState(C)).matches[0] };
  adm.ws.close();
}
ok(FORMATS.every((f) => CUPS[f] && CUPS[f].mt), "setup: four real Cups (singles, four-ball Nassau, foursomes, scramble)");
log("seeded", made.code, outing.code, lround.code, TCODE, FORMATS.map((f) => CUPS[f].C).join(","));

const browser = await blockProductionAll(await chromium.launch());
const framed = (pg) => pg.waitForFunction(() => !document.querySelector(".glmap-framing"), null, { timeout: 25000 }).catch(() => {});
async function open(kind, { width = 390, height = 844, appearance = "coastal", format = "singles", hole = 8, gpsAt = TEE8 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, timezoneId: "UTC", permissions: ["geolocation"], geolocation: { latitude: gpsAt[0], longitude: gpsAt[1], accuracy: 5 } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|services\.arcgis/, (r) => r.abort());
  await ctx.route(/\/api\/holemap/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(holemap) }));
  await ctx.route(/\/api\/weather/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"ok":false}' }));
  await ctx.route(/\/api\/geocode/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ lat: LAT0, lng: LNG0 }) }));
  const rcode = kind === "outing" ? outing.code : kind === "tournament" ? TCODE : kind === "league" ? lround.code : made.code;
  await ctx.addInitScript(([k, c, tok, b, ap, acc, tp]) => {
    if (sessionStorage.getItem("__init")) return; sessionStorage.setItem("__init", "1");
    localStorage.setItem("gs:bag", JSON.stringify(b)); localStorage.setItem("gs:clubrec", "on");
    if (ap !== "coastal") localStorage.setItem("gs:appearance", ap);
    if (acc) { localStorage.setItem("gs:account", JSON.stringify(acc)); localStorage.setItem("gs:bag:" + acc.id, JSON.stringify(b)); }
    if (k === "tournament") { localStorage.setItem(`gs:me:${c}`, tp.pid); localStorage.setItem(`gs:claimed:${c}`, "1"); localStorage.setItem(`gs:sk:${c}:${tp.pid}`, tp.sk); }
    else if (k !== "cup") { localStorage.setItem(`gs:me:${c}`, "p1"); localStorage.setItem(`gs:claimed:${c}`, "1"); if (k === "everyday" || k === "league") { localStorage.setItem(`gs:creator:${c}`, "1"); localStorage.setItem(`gs:admin:${c}`, tok); } }
  }, [kind, rcode, kind === "everyday" ? made.adminToken : kind === "league" ? lround.adminToken : "", BAG, appearance, kind === "cup" || kind === "tournament" ? accOf(SAM, LONG, "o5sam") : null, { pid: tplay.pid, sk: tplay.sk }]);
  const pg = await ctx.newPage();
  pg.setDefaultTimeout(12000);
  const errs = []; pg.on("pageerror", (e) => errs.push(String(e).slice(0, 160)));
  const t0 = Date.now();
  if (kind !== "cup") {
    await pg.goto(`${base}/#/r/${rcode}`, { waitUntil: "domcontentloaded", timeout: 20000 });
    await pg.waitForTimeout(700);
    await pg.locator("nav.tabs button", { hasText: "Hole" }).click().catch(() => {});
    await pg.waitForSelector(".glmap-top", { timeout: 15000 }).catch(() => {}); await framed(pg);
  } else {
    const C = CUPS[format].C;
    await pg.goto(`${base}/#/cup/${C}`, { waitUntil: "domcontentloaded", timeout: 20000 });
    await pg.waitForSelector(".cuph", { timeout: 10000 }).catch(() => {});
    await pg.waitForFunction((c) => !!localStorage.getItem("gs:cup:" + c + ":ptoken"), C, { timeout: 8000 }).catch(() => {});
    await pg.waitForTimeout(400);
    await pg.click(".cuph-next").catch(() => {});
    await pg.waitForSelector(".glmap-top", { timeout: 15000 }).catch(() => {}); await framed(pg);
  }
  const msMeaningful = Date.now() - t0;
  await goHole(pg, hole);
  await pg.waitForTimeout(700);
  return { ctx, pg, errs, msMeaningful };
}
async function goHole(pg, hole) {
  const cur = Number((await pg.locator(".gm-hn b").innerText().catch(() => "1")).trim()) || 1;
  for (let i = cur; i < hole; i++) { await pg.click(".gm-navbtn[aria-label='next hole']").catch(() => {}); await pg.waitForTimeout(40); }
  for (let i = cur; i > hole; i--) { await pg.click(".gm-navbtn[aria-label='previous hole']").catch(() => {}); await pg.waitForTimeout(40); }
}
const waitOnline = (pg) => pg.waitForFunction(() => document.querySelector(".oc-head .topbar")?.dataset.sync === "live", null, { timeout: 8000 }).catch(() => {});

// ======================= O5-05 camera probe =======================
// Projects THIS hole's tee + green (as served) through the live MapLibre camera; reports the visible map band
// (below the hole header, above the dock) so "inside the viewport" means visible, not hidden behind an overlay.
async function cam(pg, num) {
  const h = holes[num - 1];
  return pg.evaluate(([tee, green, line]) => {
    const cv = document.querySelector(".glmap-canvas"); const map = cv && cv.__gsMap; if (!map) return null;
    const cr = cv.getBoundingClientRect();
    const rel = (s, edge) => { const e = document.querySelector(s); if (!e || !e.offsetParent && getComputedStyle(e).position !== "fixed") return null; const b = e.getBoundingClientRect(); return b[edge] - cr.top; };
    const P = (p) => { const q = map.project([p[1], p[0]]); return { x: q.x, y: q.y }; };
    const c = map.getCenter();
    return { w: cr.width, h: cr.height, bearing: map.getBearing(), zoom: map.getZoom(), center: [c.lng, c.lat],
      tee: P(tee), green: P(green), line: line.map(P), top: rel(".glmap-top", "bottom") ?? 0, dock: rel(".glmap-dock", "top") ?? rel(".glmap-attrib", "top") ?? cr.height };
  }, [h.tee, h.greenC, h.line]);
}
const camSame = (a, b) => !!a && !!b && Math.abs(a.zoom - b.zoom) < 0.01 && Math.abs(((a.bearing - b.bearing + 540) % 360) - 180) < 0.2 && Math.abs(a.center[0] - b.center[0]) < 1e-6 && Math.abs(a.center[1] - b.center[1]) < 1e-6;
// The playing view: tee below green, both inside the visible map band, the line of play near-vertical, and (for a
// full-length hole) the tee->green span uses a good share of the band height ("full screen height used").
function playing(label, c, num, { minUse = 0.5 } = {}) {
  if (!c) { ok(false, `${label}: map camera readable`); return; }
  const h = holes[num - 1];
  const realTee = num !== 10;   // hole 10 has no tee: the green-front stand-in is not a tee
  const inBand = (p) => p.x >= 0 && p.x <= c.w && p.y >= c.top - 0.5 && p.y <= c.dock + 0.5;
  ok(inBand(c.green), `${label}: green inside the visible map band (${Math.round(c.green.x)},${Math.round(c.green.y)} in x0..${Math.round(c.w)} y${Math.round(c.top)}..${Math.round(c.dock)})`);
  if (realTee) {
    ok(c.tee.y > c.green.y, `${label}: tee below green (tee y ${Math.round(c.tee.y)} > green y ${Math.round(c.green.y)})`);
    ok(inBand(c.tee), `${label}: tee inside the visible map band (${Math.round(c.tee.x)},${Math.round(c.tee.y)} band y${Math.round(c.top)}..${Math.round(c.dock)})`);
    const dx = c.green.x - c.tee.x, dy = c.tee.y - c.green.y, ang = Math.abs(Math.atan2(dx, dy) * 180 / Math.PI);
    ok(ang <= 3, `${label}: line of play points straight up the screen (off by ${ang.toFixed(1)} deg)`);
    if (h.teeToGreenYds >= 300) ok(dy >= minUse * (c.dock - c.top), `${label}: hole uses the screen height (tee->green ${Math.round(dy)}px of a ${Math.round(c.dock - c.top)}px band, need >= ${Math.round(minUse * 100)}%)`);
    if (h.line.length > 2) ok(c.line.every(inBand), `${label}: dogleg corner inside the visible map band`);
  } else {
    ok(Number.isFinite(c.bearing), `${label}: tee-less hole gets a stable fallback camera (bearing ${c.bearing.toFixed(1)})`);
  }
}
async function setGps(pg, ctx, on) {
  const btn = pg.locator(".glmap-menu button", { hasText: on ? "Show my distance" : "Stop GPS tracking" });
  await pg.click(".glmap-gearbtn").catch(() => {}); await pg.waitForTimeout(150);
  if (await btn.count()) await btn.first().click().catch(() => {}); else await pg.keyboard.press("Escape").catch(() => {});
  await pg.waitForTimeout(500);
}
async function recenter(pg) {
  await pg.click(".glmap-gearbtn").catch(() => {}); await pg.waitForTimeout(150);
  await pg.locator(".glmenu-item", { hasText: "Recenter hole" }).click().catch(() => {});
  await pg.waitForTimeout(900);
}
// A REAL gesture: mouse-drag pan on the canvas (MapLibre marks it as user input).
async function dragPan(pg, dx, dy) {
  const b = await pg.locator(".glmap-canvas").boundingBox();
  const x = b.x + b.width / 2, y = b.y + b.height * 0.55;
  await pg.mouse.move(x, y); await pg.mouse.down(); await pg.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 }); await pg.mouse.move(x + dx, y + dy, { steps: 4 }); await pg.mouse.up();
  await pg.waitForTimeout(400);
}
// Two-finger rotate is not available to a desktop pointer, so rotate the camera the way a touch gesture does: with an
// originalEvent attached (MapLibre's own handlers pass one), which is how the map tells a user gesture apart.
const userRotate = (pg, deg) => pg.evaluate((d) => { const m = document.querySelector(".glmap-canvas").__gsMap; m.rotateTo(m.getBearing() + d, { duration: 0 }, { originalEvent: new TouchEvent("touchmove") }); }, deg);

async function orientationSuite(kind, format) {
  const tag = kind === "cup" ? `cup ${format}` : kind;
  const startHole = kind === "cup" ? 8 : 1;
  const { ctx, pg, errs, msMeaningful } = await open(kind, { format, hole: startHole });
  if (kind === "cup") await waitOnline(pg);
  await pg.waitForTimeout(400);
  // (1) hole load
  let c = await cam(pg, startHole);
  playing(`${tag} hole ${startHole} on load`, c, startHole);
  if (SHOT && (kind === "cup" || kind === "everyday")) await pg.screenshot({ path: join(SHOTS, `orient_${SHOT_TAG}_${kind === "cup" ? format : kind}_390x844.jpg`), type: "jpeg", quality: 62 });
  // (2) every hole direction after hole changes (full sweep in everyday + cup singles; a sample elsewhere)
  const sweep = QUICK ? [2, 9] : (kind === "everyday" || format === "singles" && kind === "cup") ? [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18] : [2, 6, 9, 10];
  let cur = startHole;
  for (const n of sweep) {
    await goHole(pg, n); cur = n; await pg.waitForTimeout(350);
    playing(`${tag} hole ${n} after hole change`, await cam(pg, n), n);
  }
  // back to a diagonal long hole (NE, hole 2) for the interaction checks
  await goHole(pg, 2); cur = 2; await pg.waitForTimeout(400);
  const home = await cam(pg, 2);
  playing(`${tag} hole 2 (NE) back again`, home, 2);
  // (3) score entry: tap the dock number (records par) — the camera does not move
  const num = pg.locator(".glmap-dock .gdk-num").first();
  if (await num.count()) {
    await num.click().catch(() => {}); await pg.waitForTimeout(900);
    const after = await cam(pg, 2);
    ok(camSame(home, after), `${tag}: score entry leaves the camera alone`);
    playing(`${tag} hole 2 after a score entry`, after, 2);
    ok((await pg.locator(".editwrap, .sheet .sed, [role=dialog].sed").count()) === 0, `${tag}: dock tap never opens the editor`);
    await pg.locator(".glmap-dock button[aria-label='score up']").click().catch(() => {}); await pg.waitForTimeout(700);
    ok(camSame(home, await cam(pg, 2)), `${tag}: score + leaves the camera alone`);
  } else ok(false, `${tag}: dock number present`);
  // (4) GPS on + simulated walking fixes — no camera reset
  await setGps(pg, ctx, true);
  const tee2 = holes[1].tee;
  for (let i = 1; i <= 4; i++) { await ctx.setGeolocation({ latitude: tee2[0] + i * 0.00012, longitude: tee2[1] + i * 0.00012, accuracy: 5 }); await pg.waitForTimeout(450); }
  const gpsCam = await cam(pg, 2);
  ok(camSame(home, gpsCam), `${tag}: GPS updates leave the camera alone`);
  ok((await pg.locator(".glmap-canvas .gl-me").count()) === 1, `${tag}: the golfer dot follows GPS`);
  // (5) the golfer's own camera survives score entry + GPS: pan + rotate, then score and move
  await dragPan(pg, 40, 60); await userRotate(pg, 35);
  const mine = await cam(pg, 2);
  ok(!camSame(home, mine), `${tag}: manual pan/rotate moves the camera`);
  await pg.locator(".glmap-dock button[aria-label='score up']").click().catch(() => {}); await pg.waitForTimeout(600);
  await ctx.setGeolocation({ latitude: tee2[0] + 0.0006, longitude: tee2[1] + 0.0006, accuracy: 5 }); await pg.waitForTimeout(500);
  ok(camSame(mine, await cam(pg, 2)), `${tag}: the golfer's manual camera survives score entry and GPS updates`);
  // (6) Recenter restores the playing orientation
  await recenter(pg);
  const rc = await cam(pg, 2);
  playing(`${tag} hole 2 after manual rotate + Recenter`, rc, 2);
  ok(Math.abs(rc.zoom - home.zoom) < 0.05 && Math.abs(((rc.bearing - home.bearing + 540) % 360) - 180) < 0.5, `${tag}: Recenter returns to the same playing camera`);
  // (7) a hole change after manual moves resets to the playing view
  await dragPan(pg, -50, 30); await userRotate(pg, -70);
  await goHole(pg, 3); await pg.waitForTimeout(400);
  playing(`${tag} hole 3 after manual moves on hole 2`, await cam(pg, 3), 3);
  // (8) the map box changes size (rotate the phone / larger text reflow) while untouched: still the playing view
  await pg.setViewportSize({ width: 430, height: 932 }); await pg.waitForTimeout(700);
  playing(`${tag} hole 3 after resize 430x932`, await cam(pg, 3), 3);
  await pg.setViewportSize({ width: 375, height: 667 }); await pg.waitForTimeout(700);
  playing(`${tag} hole 3 after resize 375x667`, await cam(pg, 3), 3, { minUse: 0.45 });
  ok(errs.length === 0, `${tag}: no page errors (${errs.slice(0, 2).join(" | ")})`);
  await ctx.close();
  return msMeaningful;
}

// ======================= O5-01 overlap probe =======================
// Every visible text run (clipped to its clipping containers), icon, swatch and control inside the Cup playing
// surface; any two that are not nested may not intersect. Cards may not intersect each other; atoms may not escape
// their card or the viewport; clipped text must end in an ellipsis (never cut mid-glyph).
const overlaps = (pg) => pg.evaluate(() => {
  const CARDS = [".oc-head .mark", ".oc-head .topbar-right", ".oc-nav", ".hx-mstat", ".oc-seg", ".glmap-top", ".glmap-panel", ".glmap-tot", ".glmap-dock", ".glmap-gear", ".glmap-attrib", ".oc-head .live", ".frame.hx-cup .cup-conn", ".frame.hx-cup .cup-saveerr"];
  const vw = document.documentElement.clientWidth, vh = innerHeight;
  const vis = (el) => { if (!(el instanceof Element)) return false; const cs = getComputedStyle(el); if (cs.display === "none" || cs.visibility === "hidden" || +cs.opacity === 0) return false; const r = el.getBoundingClientRect(); return r.width > 0.5 && r.height > 0.5; };
  const nm = (el) => (el.tagName || "").toLowerCase() + (typeof el.className === "string" && el.className ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : el.className && el.className.baseVal ? "." + el.className.baseVal.split(/\s+/)[0] : "");
  const clipTo = (r, el, stop) => {
    let R = { l: r.left, t: r.top, r: r.right, b: r.bottom };
    for (let a = el; a && a !== document.body; a = a.parentElement) {
      const cs = getComputedStyle(a);
      if (cs.overflowX !== "visible" || cs.overflowY !== "visible") { const ar = a.getBoundingClientRect(); R = { l: Math.max(R.l, ar.left), t: Math.max(R.t, ar.top), r: Math.min(R.r, ar.right), b: Math.min(R.b, ar.bottom) }; }
      if (a === stop) break;
    }
    return R.r - R.l > 0.5 && R.b - R.t > 0.5 ? R : null;
  };
  const cards = CARDS.flatMap((s) => [...document.querySelectorAll(s)]).filter(vis);
  const atoms = [], bad = [];
  for (const card of cards) {
    const cb = card.getBoundingClientRect();
    const tw = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
    for (let n = tw.nextNode(); n; n = tw.nextNode()) {
      if (!n.textContent.trim() || !vis(n.parentElement)) continue;
      const rg = document.createRange(); rg.selectNodeContents(n);
      // a text run's box is its em box (font-size tall, centred on the line), not the font's ascent+descent content
      // area, which overhangs tight line-heights (a 10px label over a 32px number) without any ink touching
      if (n.parentElement.closest(".sr-only")) continue; // OWNER5B — visually-hidden screen-reader text draws nothing
      const fs = parseFloat(getComputedStyle(n.parentElement).fontSize) || 12;
      for (const r0 of rg.getClientRects()) {
        const cy = (r0.top + r0.bottom) / 2, hh = Math.min(r0.height, fs) / 2;
        const r = { left: r0.left, right: r0.right, top: cy - hh, bottom: cy + hh };
        const R = clipTo(r, n.parentElement, card); if (R) atoms.push({ R, el: n.parentElement, card, what: `"${n.textContent.trim().slice(0, 22)}"` });
      }
    }
    card.querySelectorAll("svg, .hx-ms-sw, .gmt-sw, button, [role=button], .hx-ms-cupsc, .gm-hpop, .gmt-pop").forEach((el) => {
      if (!vis(el) || (el.tagName.toLowerCase() !== "svg" && el.closest("svg"))) return;
      const R = clipTo(el.getBoundingClientRect(), el.parentElement || el, card); if (R) atoms.push({ R, el, card, what: nm(el) });
    });
    // clipped text must be ellipsized, not cut
    card.querySelectorAll("*").forEach((el) => {
      if (!vis(el) || el.closest(".sr-only")) return; const cs = getComputedStyle(el); // OWNER5B — STATS-CI's sr-only action hint is clipped by design
      if ((cs.overflowX === "auto" || cs.overflowX === "scroll") && el.scrollWidth > el.clientWidth + 1) bad.push(`content scrolled out of view: ${nm(el)}`);
      if ((cs.overflowX === "hidden" || cs.overflowX === "clip") && el.scrollWidth > el.clientWidth + 1 && [...el.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()) && cs.textOverflow !== "ellipsis") bad.push(`text cut without ellipsis: ${nm(el)} "${el.textContent.trim().slice(0, 24)}"`);
    });
    for (const a of atoms.filter((x) => x.card === card)) {
      if (a.R.l < cb.left - 0.5 || a.R.r > cb.right + 0.5 || a.R.t < cb.top - 0.5 || a.R.b > cb.bottom + 0.5) bad.push(`${a.what} escapes its card ${nm(card)}`);
      if (a.R.l < -0.5 || a.R.r > vw + 0.5 || a.R.t < -0.5 || a.R.b > vh + 0.5) bad.push(`${a.what} off screen`);
    }
  }
  const hit = (A, B, tol = 0.5) => A.l < B.r - tol && B.l < A.r - tol && A.t < B.b - tol && B.t < A.b - tol;
  for (let i = 0; i < atoms.length; i++) for (let j = i + 1; j < atoms.length; j++) {
    const a = atoms[i], b = atoms[j];
    if (a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el)) continue;
    if (hit(a.R, b.R)) bad.push(`${a.what} overlaps ${b.what}`);
  }
  for (let i = 0; i < cards.length; i++) for (let j = i + 1; j < cards.length; j++) {
    const a = cards[i], b = cards[j]; if (a.contains(b) || b.contains(a)) continue;
    const A = a.getBoundingClientRect(), B = b.getBoundingClientRect();
    if (hit({ l: A.left, t: A.top, r: A.right, b: A.bottom }, { l: B.left, t: B.top, r: B.right, b: B.bottom })) bad.push(`card ${nm(a)} overlaps card ${nm(b)}`);
  }
  return [...new Set(bad)];
});
// Larger text. The app sizes type in px, so a root font-size change alone moves nothing; the gate applies BOTH the
// literal root scale and a text-only zoom of every computed font-size (what iOS Larger Text / browser text zoom do).
const setText = (pg, k) => pg.evaluate((k) => {
  document.documentElement.style.fontSize = k === 1 ? "" : `${k * 100}%`;
  let st = document.getElementById("__o5text"); if (!st) { st = document.createElement("style"); st.id = "__o5text"; document.head.appendChild(st); }
  document.querySelectorAll("[data-o5fs]").forEach((el) => { el.style.fontSize = ""; el.removeAttribute("data-o5fs"); });
  if (k === 1) return;
  const els = [...document.querySelectorAll(".frame *")];
  const sizes = els.map((el) => parseFloat(getComputedStyle(el).fontSize));
  els.forEach((el, i) => { el.setAttribute("data-o5fs", "1"); el.style.fontSize = `${(sizes[i] * k).toFixed(2)}px`; });
}, k);
const setInsets = (pg, ins) => pg.evaluate((ins) => {
  let st = document.getElementById("__o5sa"); if (!st) { st = document.createElement("style"); st.id = "__o5sa"; document.head.appendChild(st); }
  st.textContent = ins ? `:root{--sa-t:${ins.t}px !important;--sa-r:${ins.r}px !important;--sa-b:${ins.b}px !important;--sa-l:${ins.l}px !important}` : "";
}, ins);
async function shapeChecks(label, pg, { big = false } = {}) {
  const m = await pg.evaluate(() => {
    const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
    return { vw: document.documentElement.clientWidth, vh: innerHeight, sh: document.documentElement.scrollHeight, head: r(".hstd"), nav: r(".oc-nav"), top: r(".glmap-top"), tot: r(".glmap-tot"), canvas: r(".glmap-canvas"), attrib: r(".glmap-attrib"), dock: r(".glmap-dock"),
      editor: !!document.querySelector(".editwrap"), right: !!document.querySelector(".glmap-right, .gm-total") };
  });
  ok(m.sh <= m.vh + 1, `${label}: no page scroll (${m.sh}/${m.vh})`);
  ok(!!m.canvas && Math.abs(m.canvas.t) <= 1 && Math.abs(m.canvas.b - m.vh) <= 1 && !!m.attrib && m.attrib.b <= m.vh + 0.5 && !!m.nav && m.nav.b <= m.vh + 0.5, `${label}: the map is the whole screen, with the attribution and the navigation on it`); // P16 B-2
  ok(!!m.tot && m.tot.r >= m.vw - 64 && !!m.top && m.tot.t <= m.top.b + 16 && (m.tot.t >= m.top.b - 0.5 || m.tot.l >= m.top.r), `${label}: totals card top-right, under the hole panel or (on a phone on its side) beside it`);
  // P16 B-2: the match banner is gone from the hole; what is left of it is one line in the hole panel. It was held to
  // 150px at default text; the whole hole panel, line included, is held to 96 (64 on a phone on its side, where the line
  // stands beside the hole number and may take two).
  ok(!!m.head && !!m.top && (m.vh < 500 || m.head.h <= (big ? 60 : 24)) && m.top.h <= (big ? Math.max(120, m.vh * 0.32) : m.vh < 500 ? 64 : 96), `${label}: the match is one line in the hole panel (line ${Math.round(m.head?.h || 0)}px, panel ${Math.round(m.top?.h || 0)}px)`);
  ok(!m.right && !m.editor, `${label}: no side rail, no editor open`);
}
const MATRIX = QUICK ? [[390, 844], [320, 568]] : [[320, 568], [375, 667], [390, 844], [430, 932]];
async function bannerSuite(format, appearance) {
  const { ctx, pg, errs } = await open("cup", { format, appearance, width: 390, height: 844 });
  await waitOnline(pg); await pg.waitForTimeout(300);
  const fails = [];
  const check = async (label, { open = false, big = false } = {}) => {
    await pg.waitForTimeout(260);
    const bad = await overlaps(pg);
    ok(bad.length === 0, `${label}: no overlap (${bad.slice(0, 5).join(" | ")})`);
    if (bad.length) fails.push(label);
    if (!open) await shapeChecks(label, pg, { big });
  };
  for (const [w, h] of MATRIX) {
    await pg.setViewportSize({ width: w, height: h }); await pg.waitForTimeout(350);
    // 1.6x text on a 320x568 phone leaves no map at all (header + tabs + hole header + dock exceed the screen), so the
    // 1.6x step runs from 375 up; 320 is checked at 1.3x.
    for (const k of (appearance === "coastal" ? [1, 1.3, 1.6] : [1, 1.6]).filter((k) => !(k === 1.6 && w < 375))) {
      await setText(pg, k);
      await check(`banner ${format} ${appearance} ${w}x${h} text ${k}x`, { big: k > 1 });
      if (SHOT && appearance === "coastal" && k === 1 && (w === 390 || w === 320)) await pg.screenshot({ path: join(SHOTS, `banner_${SHOT_TAG}_${format}_${w}x${h}_signature.jpg`), type: "jpeg", quality: 62 });
      if (SHOT && w === 390 && k === 1 && appearance === "apex") await pg.screenshot({ path: join(SHOTS, `banner_${SHOT_TAG}_${format}_${w}x${h}_daylight.jpg`), type: "jpeg", quality: 62 });
      if (SHOT && ((w === 320 && k === 1.3) || (w === 375 && k === 1.6)) && appearance === "coastal") await pg.screenshot({ path: join(SHOTS, `banner_${SHOT_TAG}_${format}_${w}x${h}_text${Math.round(k * 100)}.jpg`), type: "jpeg", quality: 62 });
    }
    await setText(pg, 1);
  }
  // the match details disclosure, opened, still overlap-free
  await pg.setViewportSize({ width: 390, height: 844 }); await pg.waitForTimeout(250);
  await pg.locator(".oc-nav button", { hasText: "Scorecard" }).click(); // P16 B-2: the match's details are on the Scorecard
  await pg.click(".hx-ms-tap"); await check(`banner ${format} ${appearance} details open`, { open: true });
  await pg.click(".hx-ms-tap"); await pg.locator(".oc-nav button", { hasText: "Hole" }).click(); await pg.waitForTimeout(300);
  // notch safe areas: portrait (47 top, 34 home indicator) and landscape (47 sides, 21 bottom)
  await setInsets(pg, { t: 47, r: 0, b: 34, l: 0 }); await check(`banner ${format} ${appearance} 390x844 notch insets`);
  if (appearance === "coastal") {
    await pg.setViewportSize({ width: 844, height: 390 }); await setInsets(pg, { t: 0, r: 47, b: 21, l: 47 }); await pg.waitForTimeout(400);
    await check(`banner ${format} ${appearance} landscape 844x390 notch insets`);
    if (SHOT) await pg.screenshot({ path: join(SHOTS, `banner_${SHOT_TAG}_${format}_844x390_landscape.jpg`), type: "jpeg", quality: 62 });
    await setText(pg, 1.3); await check(`banner ${format} ${appearance} landscape 844x390 text 1.3x`, { big: true }); await setText(pg, 1);
    await setInsets(pg, null); for (const [w, h] of [[667, 375], [740, 360]]) { await pg.setViewportSize({ width: w, height: h }); await pg.waitForTimeout(300); await check(`banner ${format} ${appearance} landscape ${w}x${h}`); }   // smaller phones on their side
  }
  await setInsets(pg, null);
  // desktop 1280: the same surface, overlap-free
  await pg.setViewportSize({ width: 1280, height: 860 }); await pg.waitForTimeout(450);
  { const bad = await overlaps(pg); ok(bad.length === 0, `banner ${format} ${appearance} 1280x860: no overlap (${bad.slice(0, 5).join(" | ")})`); }
  if (SHOT && appearance !== "lowpower" && format === "fourball") await pg.screenshot({ path: join(SHOTS, `banner_${SHOT_TAG}_${format}_1280_${appearance}.jpg`), type: "jpeg", quality: 60 });
  // OWNER-4 dock rules still hold here: tapping the number records par for the selected ball, never opens the editor
  await pg.setViewportSize({ width: 390, height: 844 }); await pg.waitForTimeout(300);
  ok(errs.length === 0, `banner ${format} ${appearance}: no page errors (${errs.slice(0, 2).join(" | ")})`);
  await ctx.close();
  return fails;
}

// ---- run ----
const perf = {};
const ONLY = process.env.O5_ONLY || "";   // debugging: run a subset, e.g. O5_ONLY=orient:everyday or O5_ONLY=banner:singles
const want = (k) => !ONLY || ONLY.split(",").some((o) => k.startsWith(o));
for (const kind of ["everyday", "outing", "league", "tournament"]) if (want("orient:" + kind)) { log("orientation", kind); perf[kind] = await orientationSuite(kind); }
for (const f of FORMATS) if (want("orient:cup-" + f)) { log("orientation cup", f); perf["cup " + f] = await orientationSuite("cup", f); }
const bannerFails = [];
for (const f of FORMATS) for (const ap of ["coastal", "apex", "lowpower"]) if (want(`banner:${f}:${ap}`)) { log("banner", f, ap); bannerFails.push(...await bannerSuite(f, ap)); }
// OWNER-4 permanence in the Cup: dock tap records par for the viewer's ball (CupEvent DO), no editor
if (want("owner4")) {
  const { ctx, pg } = await open("cup", { format: "fourball" });
  await waitOnline(pg);
  await pg.locator(".glmap-dock .gdk-num").click().catch(() => {}); await pg.waitForTimeout(1200);
  const st = await cupState(CUPS.fourball.C); const mt = st.matches.find((m) => m.id === CUPS.fourball.mt.id);
  ok(mt?.scores?.[CUPS.fourball.ME]?.[7] === 4, `cup four-ball: dock tap recorded par 4 for the viewer's ball in the CupEvent DO (${mt?.scores?.[CUPS.fourball.ME]?.[7]})`);
  ok((await pg.locator(".editwrap").count()) === 0, "cup four-ball: dock tap did not open the editor");
  if (SHOT) await pg.screenshot({ path: join(SHOTS, `cup_fourball_scored_${SHOT_TAG}_390x844.jpg`), type: "jpeg", quality: 62 });
  await ctx.close();
}
// ======================= Premium-audit fixes in this slice =======================
// (a) an unknown Cup code ends in an honest not-found card with a way back (was an endless "Loading the Cup…")
if (want("audit")) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/cup/ZZZZZZ`, { waitUntil: "domcontentloaded" });
  const shown = await pg.waitForSelector(".cup-missing", { timeout: 12000 }).then(() => true).catch(() => false);
  const txt = shown ? (await pg.locator(".cup-missing").innerText()).replace(/\s+/g, " ") : "";
  ok(shown && /couldn.t find that Cup/i.test(txt) && /ZZZZZZ/.test(txt), `unknown Cup code: not-found card ("${txt.slice(0, 70)}")`);
  ok((await pg.locator(".cup-load").count()) === 0, "unknown Cup code: no endless spinner");
  const back = await pg.locator(".cup-missing-acts button", { hasText: "Back to Home" }).boundingBox();
  ok(!!back && back.height >= 44, "unknown Cup code: Back to Home is a full-size button");
  if (SHOT) await pg.screenshot({ path: join(SHOTS, "cup_not_found_390x844.jpg"), type: "jpeg", quality: 62 });
  await pg.locator(".cup-missing-acts button", { hasText: "Back to Home" }).click().catch(() => {});
  await pg.waitForTimeout(500);
  ok(await pg.evaluate(() => location.hash === "" || location.hash === "#" || location.hash === "#/"), "unknown Cup code: Back to Home leaves the Cup");
  await ctx.close();
}
// (b) the Cup hub's header actions are 44px targets that don't touch each other or the title
if (want("audit")) for (const w of [320, 390]) {
  const { ctx, pg } = await open("cup", { format: "singles", width: w });
  await pg.locator(".oc-nav button", { hasText: "Leave" }).click(); await pg.waitForSelector(".cupx .cup-head-btns", { timeout: 8000 }).catch(() => {}); await pg.waitForTimeout(400);
  const bs = await pg.evaluate(() => { const r = (e) => { const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
    return { btns: [...document.querySelectorAll(".cupx > .dash-head .cup-head-btns > button")].map(r), h2: (() => { const e = document.querySelector(".cupx > .dash-head > h2"); return e ? r(e) : null; })() }; });
  ok(bs.btns.length >= 2 && bs.btns.every((b) => b.w >= 44 && b.h >= 44), `${w}px Cup hub header actions are >= 44x44 (${bs.btns.map((b) => `${Math.round(b.w)}x${Math.round(b.h)}`).join(", ")})`);
  const hit = (a, b) => a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;
  ok(bs.btns.every((a, i) => bs.btns.every((b, j) => i === j || !hit(a, b))) && (!bs.h2 || bs.btns.every((b) => !hit(b, bs.h2))), `${w}px Cup hub header actions don't overlap each other or the title`);
  if (SHOT && w === 390) await pg.screenshot({ path: join(SHOTS, "cup_hub_header_390x844.jpg"), type: "jpeg", quality: 62, clip: { x: 0, y: 0, width: 390, height: 200 } });
  await ctx.close();
}
// (c) the round leaderboard leader card's sub-line, units and "You" tag read at >= 4.5:1 in every appearance
if (want("audit")) {
  const ws = (await mf.dispatchFetch(`${base}/api/round/${made.code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; ws.accept(); await sleep(60);
  for (const pid of ["p1", "p2"]) for (const c of card.slice(0, 6)) ws.send(JSON.stringify({ type: "score", playerId: pid, hole: c.num, strokes: c.par + (pid === "p2" ? 1 : 0) }));
  await sleep(500); try { ws.close(); } catch {}
  for (const ap of ["coastal", "apex", "lowpower"]) {
    const { ctx, pg } = await open("everyday", { appearance: ap, hole: 1 });
    await pg.locator(".oc-nav button", { hasText: "Scorecard" }).click(); await pg.locator(".oc-seg [data-sec=net]").click();
    await pg.waitForSelector(".row.lead", { timeout: 8000 }).catch(() => {}); await pg.waitForTimeout(400);
    const cr = await pg.evaluate(() => {
      const rgb = (s) => { const k = s.match(/color\(srgb ([^)]+)\)/); if (k) { const p = k[1].split(/[ /]+/).filter(Boolean).map(Number); return { r: p[0] * 255, g: p[1] * 255, b: p[2] * 255, a: p.length > 3 ? p[3] : 1 }; }
        const m = s.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
      const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
      const blend = (fg, bg) => ({ r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a) });
      const row = document.querySelector(".row.lead"); if (!row) return null;
      const cs = getComputedStyle(row);
      const stops = (cs.backgroundImage.match(/rgba?\([^)]+\)/g) || []).map(rgb); if (!stops.length) stops.push(rgb(cs.backgroundColor));
      const worst = (el) => { if (!el) return null; const fg = rgb(getComputedStyle(el).color); return Math.min(...stops.map((bg) => { const c = blend(fg, bg); const a = lum(c), b = lum(bg); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); })); };
      return { mt: worst(row.querySelector(".mt")), you: worst(row.querySelector(".nm em")) };
    });
    ok(!!cr && cr.mt >= 4.5, `${ap}: leader card sub-line contrast >= 4.5:1 (${cr?.mt?.toFixed(2)})`);
    if (cr && cr.you != null) ok(cr.you >= 4.5, `${ap}: leader card "You" tag contrast >= 4.5:1 (${cr.you.toFixed(2)})`);
    if (SHOT && ap !== "lowpower") await pg.screenshot({ path: join(SHOTS, `round_leader_${ap}_390x844.jpg`), type: "jpeg", quality: 62, clip: { x: 0, y: 0, width: 390, height: 420 } });
    await ctx.close();
  }
}
log("render (navigation -> framed hole view, ms):", JSON.stringify(perf));
await browser.close(); server.close(); await mf.dispose();
console.log(`\nOWNER5-HOLE app gate: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
