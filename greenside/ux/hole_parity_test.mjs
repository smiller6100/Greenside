// R-SHARED-1 / OWNER-3 PERMANENT HOLE-EXPERIENCE + SCORE-EDITOR PARITY GATE (running app, REAL backend).
//
// Everything runs against the real worker in miniflare — NO simulated Cup socket:
//   * Everyday round (GolfRound DO)            * Outing (GolfRound, groups)       * Tournament (Organization →
//     tournament → GolfRound, real credentials) * Ryder Cup Singles / Four-Ball (Nassau) / Foursomes (CupEvent DO,
//     real account seat binding through the authenticated route, admin socket seeding, real acks)
// (League play happens on an everyday round — the same Round.tsx adapter — so the everyday view covers it.)
//
// Owner-3 assertions, per format:
//   * the SAME shared surface: GL map, prominent hole header (big number, par · card yards · SI), F/C/B, origin
//     caption, club tip, dock, gear, attribution visible + unobstructed, identical positions across formats
//   * NOTHING below the map except the shared surface (no stats panel, no second putts control, no "n/a", no
//     Nassau row, no card-vs-map disclaimer); yardage diagnostics only behind the gear menu
//   * compact Cup header: height budget, Cup standing labelled "Cup", the match status shown once, the map not
//     pushed below the everyday map; Nassau segments open INSIDE the header
//   * the shared ScoreEditor from the dock AND from a Scorecard-tab cell; putts + fairway (left/hit/right) persist
//     in the authoritative store and appear on the card stats; par 3 hides fairway; team ball has no stats
//   * spectators read-only (no dock, no tappable cells); tournament other group visibly view-only
//   * no horizontal scroll at 375/390/820/1280 in all three appearances
// Screenshots (deviceScaleFactor 1) -> docs/review/hole/ (parity) and docs/review/owner3/ (owner evidence).
// Run (after `npx vite build` + the worker bundle): node ux/hole_parity_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { evidenceDir } from "./evidence_dir.mjs";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { tmpdir } from "node:os";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { blockProduction } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) { PASS++; } else { FAIL++; console.log("  FAIL:", m); } };
const _t0 = Date.now(); const log = (...a) => console.log("[" + ((Date.now() - _t0) / 1000).toFixed(1) + "s]", ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.HP_PORT), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "hole"); mkdirSync(SHOTS, { recursive: true });
const OWN3 = evidenceDir(ROOT, "owner3");   // OWNER-3 evidence set: regenerated only with OWNER3_SHOTS=1
const OWN4 = evidenceDir(ROOT, "owner4"); mkdirSync(OWN4, { recursive: true });
const SHOT = process.env.SHOTS !== "0";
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
let ipn = 30; const fip = () => `198.51.100.${(++ipn) % 250 + 1}`;
const auth = (a) => (a ? { "x-account-id": a.accountId, "x-account-secret": a.secret } : {});
const post = async (p, a, b) => J(await mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": fip(), ...auth(a) }, body: JSON.stringify(b || {}) }));
const get = async (p, a) => J(await mf.dispatchFetch(base + p, { headers: { "cf-connecting-ip": fip(), ...auth(a) } }));

// ---- One course + one hole map for EVERY format. Hole 8: card 343 yds; mapped tee->green ~409 yds. Hole 4 = par 3. ----
const LAT0 = 43.1700, LNG0 = -88.1450;
const PARS = [4, 5, 4, 3, 4, 4, 5, 4, 4, 4, 5, 4, 3, 4, 4, 5, 4, 4];
const SIS = [7, 3, 11, 1, 15, 5, 17, 9, 13, 8, 4, 12, 2, 16, 6, 18, 14, 10];
const card = PARS.map((par, i) => ({ num: i + 1, par, yards: i === 7 ? 343 : par === 3 ? 170 : 380, si: SIS[i] }));
const YD_PER_DEG_LAT = 111320 * 1.0936133;
const holes = card.map((c, i) => {
  const tee = [LAT0 + i * 0.006, LNG0];
  const yds = c.num === 8 ? 409 : c.yards - 10;
  const g = [tee[0] + yds / YD_PER_DEG_LAT, LNG0];
  const d = 14 / YD_PER_DEG_LAT, e = 0.00016;
  return { ref: c.num, par: c.par, tee, greenC: g, green: [[g[0] - d, g[1] - e], [g[0] - d, g[1] + e], [g[0] + d, g[1] + e], [g[0] + d, g[1] - e]], line: [tee, g], fairways: [], rough: [], tees: [], hazards: [], teeToGreenYds: yds };
});
const holemap = { available: true, counts: { holes: 18 }, holes };
const TEE8 = holes[7].tee;
const BAG = [
  { id: "c1", type: "driver", name: "Driver", carry: 250, order: 1, updatedAt: 1 }, { id: "c2", type: "wood", name: "3 Wood", carry: 225, order: 2, updatedAt: 1 },
  { id: "c3", type: "iron", name: "5 Iron", carry: 185, order: 3, updatedAt: 1 }, { id: "c4", type: "iron", name: "7 Iron", carry: 160, order: 4, updatedAt: 1 },
  { id: "c5", type: "wedge", name: "PW", carry: 115, order: 5, updatedAt: 1 },
];
const pre = (vals) => Array.from({ length: 18 }, (_, i) => (i < vals.length ? vals[i] : null));

// ---- accounts ----
const signup = async (username, name) => post("/api/account/signup", null, { username, password: "secret123", name });
const SAM = await signup("parsam", "Sam Miller");
const ALEX = await signup("paralex", "Alex Reed");
const BO = await signup("parbo", "Bo Larsen");
const CY = await signup("parcy", "Cy Moreau");
ok(SAM.ok && ALEX.ok && BO.ok && CY.ok, "setup: real accounts");
const accOf = (a, name, username) => ({ id: a.accountId, secret: a.secret, name, username });

// ---- everyday round (real DO) ----
const mkRound = async (body) => post("/api/round", null, body);
const made = await mkRound({ name: "Parity Round", courseName: "Parity GC", customCard: { reason: "test scorecard" }, lat: LAT0, lng: LNG0, teeName: "White", players: [{ id: "p1", name: "Sam Miller", hcp: 10 }, { id: "p2", name: "Alex Reed", hcp: 14 }], course: card, formats: { net: true } });
const code = made.code, adminToken = made.adminToken;
// ---- outing round (real DO, two groups) ----
const outing = await mkRound({ name: "Member Outing", courseName: "Parity GC", customCard: { reason: "test scorecard" }, lat: LAT0, lng: LNG0, teeName: "White", outing: true, teamMode: "individual", players: [{ id: "p1", name: "Sam Miller", hcp: 10, group: "1" }, { id: "p2", name: "Alex Reed", hcp: 14, group: "1" }, { id: "p3", name: "Bo Larsen", hcp: 4, group: "2" }, { id: "p4", name: "Cy Moreau", hcp: 8, group: "2" }], course: card, formats: { net: true } });
ok(!!code && !!outing.code, "setup: everyday + outing rounds");

// ---- tournament (Organization -> tournament -> GolfRound) ----
const ORG = (await post("/api/org/create", SAM, { name: "Parity Golf Club" })).orgId;
const startsAt = Date.now() + 2 * 3600000;
const TCOURSE = { customCard: { reason: "test scorecard" }, id: "par1", name: "Parity GC", where: "Test", teeName: "White", layout: "18", holeNums: card.map((h) => h.num), pars: PARS, si: SIS, yards: card.map((h) => h.yards), rating: 72.0, slope: 125, lat: LAT0, lng: LNG0 };
const tcr = await post(`/api/org/${ORG}/tournament`, SAM, { cfg: { name: "Parity Open", startsAt, tz: "America/Chicago" } });
const TCODE = tcr.code;
const tadmin = (b) => post(`/api/org/${ORG}/tournament/${TCODE}/admin`, SAM, b);
await tadmin({ action: "config", patch: { course: TCOURSE, capacity: 8, groupSize: 2 } });
await tadmin({ action: "publish" });
for (const [a, n, idx] of [[SAM, "Sam Miller", 10], [ALEX, "Alex Reed", 14], [BO, "Bo Larsen", 4], [CY, "Cy Moreau", 8]]) await post(`/api/tournament/${TCODE}/register`, a, { name: n, hcpIndex: idx });
await tadmin({ action: "drawGroups", order: "handicap" });
const tst = await tadmin({ action: "start" });
const tplay = await post(`/api/tournament/${TCODE}/play`, SAM, {});
ok(tst.ok && tplay.ok && tplay.sk, `setup: tournament started and Sam holds a scoring credential (${TCODE})`);

// ---- Ryder Cups (real CupEvent DO), one per format; Sam's seat is his ACCOUNT ----
async function cupSock(c) {
  const r = await mf.dispatchFetch(`${base}/api/cup/${c}`, { headers: { Upgrade: "websocket" } });
  const ws = r.webSocket; ws.accept(); const msgs = [];
  ws.addEventListener("message", (e) => { try { msgs.push(JSON.parse(e.data)); } catch {} });
  return { ws, msgs, send: (o) => ws.send(JSON.stringify(o)) };
}
const cupState = async (c) => get(`/api/cup/${c}`);
const CUPS = {};
for (const format of ["singles", "fourball", "foursomes"]) {
  const cup = await post("/api/cup/create", await creatorAcct(), { name: "Parity Cup", method: "low", teams: { A: { name: "Team USA", color: "#15392a" }, B: { name: "Europe", color: "#1e5fa8" } },
    course: { customCard: { reason: "test scorecard" }, name: "Parity GC", where: "", lat: LAT0, lng: LNG0, teeName: "White", holes: card } });
  const C = cup.code, ADM = cup.adminToken; const adm = await cupSock(C); const A = (o) => adm.send({ ...o, token: ADM });
  A({ type: "meta", statsOn: true, statEntryMode: "personal", ...(format === "fourball" ? { scoring: "nassau" } : {}) });
  A({ type: "rosterAdd", reqId: "seed", players: [
    { name: "Sam Miller", acctId: SAM.accountId, hcp: 10, team: "A" }, { name: "Alex Reed", hcp: 14, team: "A" },
    { name: "Bo Larsen", hcp: 4, team: "B" }, { name: "Cy Moreau", hcp: 8, team: "B" },
    { name: "Dee Dalton", hcp: 6, team: "A" }, { name: "Eve Ellis", hcp: 9, team: "B" }] });
  await sleep(300);
  let st = await cupState(C);
  const id = (first) => st.roster.find((p) => p.name.startsWith(first)).id;
  const ME = "acct_" + SAM.accountId;
  A({ type: "sessionAdd", name: format === "singles" ? "Sunday Singles" : format === "fourball" ? "Day 1 Four-Ball" : "Day 1 Foursomes", format }); await sleep(150);
  st = await cupState(C); const S = st.sessions[0].id;
  const sideA = format === "singles" ? [ME] : [ME, id("Alex")], sideB = format === "singles" ? [id("Bo")] : [id("Bo"), id("Cy")];
  A({ type: "matchAdd", sessionId: S, sideA, sideB });
  // a second, finished match in the session so the Cup standing has points (and the header must not repeat it)
  if (format === "singles") A({ type: "matchAdd", sessionId: S, sideA: [id("Dee")], sideB: [id("Eve")] });
  await sleep(250); st = await cupState(C);
  const mt = st.matches[0];
  const tb = format === "foursomes";
  const mine = [4, 3, 5, 3, 4, 4, 4], theirs = [4, 4, 5, 4, 5, 4, 5];
  for (let h = 0; h < 7; h++) {
    if (tb) { A({ type: "score", matchId: mt.id, slot: "A", hole: h, value: mine[h] }); A({ type: "score", matchId: mt.id, slot: "B", hole: h, value: theirs[h] }); }
    else { for (const p of sideA) A({ type: "score", matchId: mt.id, slot: p, hole: h, value: mine[h] }); for (const p of sideB) A({ type: "score", matchId: mt.id, slot: p, hole: h, value: theirs[h] }); }
  }
  if (format === "singles") { const m2 = st.matches[1]; for (let h = 0; h < 18; h++) { A({ type: "score", matchId: m2.id, slot: id("Dee"), hole: h, value: h < 5 ? 3 : 4 }); A({ type: "score", matchId: m2.id, slot: id("Eve"), hole: h, value: 4 }); } }
  await sleep(900);
  CUPS[format] = { C, ADM, ME, mt: (await cupState(C)).matches[0], id };
  adm.ws.close();
}
{ // a Cup whose course has NO coordinates (no satellite view possible) for the honest no-map fallback
  const cup = await post("/api/cup/create", await creatorAcct(), { name: "No-map Cup", method: "low", teams: { A: { name: "Team USA", color: "#15392a" }, B: { name: "Europe", color: "#1e5fa8" } }, course: { customCard: { reason: "test scorecard" }, name: "Unmapped Links", where: "", holes: card } });
  const adm = await cupSock(cup.code); const A = (o) => adm.send({ ...o, token: cup.adminToken });
  A({ type: "rosterAdd", reqId: "seed", players: [{ name: "Sam Miller", acctId: SAM.accountId, hcp: 10, team: "A" }, { name: "Alex Reed", hcp: 14, team: "A" }, { name: "Bo Larsen", hcp: 4, team: "B" }, { name: "Cy Moreau", hcp: 8, team: "B" }] });
  await sleep(250); let st = await cupState(cup.code); const id = (f) => st.roster.find((p) => p.name.startsWith(f)).id;
  A({ type: "sessionAdd", name: "Four-Ball", format: "fourball" }); await sleep(150); st = await cupState(cup.code);
  A({ type: "matchAdd", sessionId: st.sessions[0].id, sideA: ["acct_" + SAM.accountId, id("Alex")], sideB: [id("Bo"), id("Cy")] }); await sleep(250);
  CUPS.nomap = { C: cup.code, ME: "acct_" + SAM.accountId }; adm.ws.close();
}
ok(Object.keys(CUPS).length === 4 && CUPS.singles.mt.scores[CUPS.singles.ME]?.[6] === 4, "setup: three real Cups seeded through the admin socket (Sam's account seat)");
log("seeded", code, outing.code, TCODE, Object.values(CUPS).map((c) => c.C).join(","));

// ---- WS-A2: a real LEAGUE + this week's event (League DO) and a league round (GolfRound DO, roundType "league") on
// the same course/tee. Sam is a league member (his device holds the member token + the round's host token). Every
// hole but 8 is pre-scored so the card is complete once the dock records hole 8 from the hole view. ----
const TODAY_UTC = new Date().toISOString().slice(0, 10);
const lgc = await post("/api/league/create", SAM, { name: "Parity League", tz: "UTC" });
const LCODE = lgc.code, LADM = lgc.adminSecret; // P10-A: Sam creates (and commissions) the league; his account is signed in on the league pages
const ljn = await post(`/api/league/${LCODE}/join`, SAM, { name: "Sam Miller", hcp: 10 }); // P10-A2: joining a league needs a signed-in account
const ladmin = async (op, b) => J(await mf.dispatchFetch(`${base}/api/league/${LCODE}/admin`, { method: "POST", headers: { "content-type": "application/json", "x-league-admin": LADM, ...auth(SAM) }, body: JSON.stringify({ op, ...b }) }));
const lstate = async () => J(await mf.dispatchFetch(`${base}/api/league/${LCODE}/state`, { headers: { "x-league-admin": LADM, ...auth(SAM) } }));
await ladmin("season.save", { season: { name: "Parity Season", start: TODAY_UTC.slice(0, 8) + "01", end: TODAY_UTC.slice(0, 4) + "-12-31", format: "net", points: [10, 8, 6, 4], participation: 1, dropWorst: 0, flightMode: "none", subsCount: true } });
const LSEASON = (await lstate()).seasons?.[0]?.id;
await ladmin("event.save", { event: { seasonId: LSEASON, date: TODAY_UTC, name: "Week 1", holes: 18, course: { customCard: { reason: "test scorecard" }, name: "Parity GC", teeName: "White", holeNums: card.map((h) => h.num), pars: PARS, si: SIS } } });
const LEV = (await lstate()).events?.[0];
const lround = await mkRound({ name: "Parity GC · League", roundType: "league", courseName: "Parity GC", customCard: { reason: "test scorecard" }, lat: LAT0, lng: LNG0, teeName: "White", players: [{ id: "p1", name: "Sam Miller", hcp: 10 }, { id: "p2", name: "Alex Reed", hcp: 14 }], course: card, formats: { net: true } });
const LRC = lround.code, LRTOK = lround.adminToken;
{
  const ws = (await mf.dispatchFetch(`${base}/api/round/${LRC}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; ws.accept(); await sleep(40);
  for (const pid of ["p1", "p2"]) for (const c of card) if (c.num !== 8) ws.send(JSON.stringify({ type: "score", playerId: pid, hole: c.num, strokes: c.par }));
  await sleep(400); try { ws.close(); } catch {}
}
const LEAGUE_SEED = [{ code: LCODE, name: "Parity League", memberId: ljn.memberId, memberToken: ljn.memberToken, adminSecret: LADM }];
ok(!!LCODE && ljn.ok && !!LSEASON && LEV?.date === TODAY_UTC && !!LRC, `setup: real league (${LCODE}) with this week's event + a league round (${LRC})`);

const browser = await chromium.launch();
// The map's "Loading hole…" cover blocks taps until the camera is framed; wait it out (slow, shared CI machines).
const framed = (pg) => pg.waitForFunction(() => !document.querySelector(".glmap-framing"), null, { timeout: 25000 }).catch(() => {});
// OWNER5B (PREMIUM #10) — corrected assumption: reopening a round lands on the golfer's next unscored hole (the
// league round here is pre-scored except hole 8), so navigation starts from the hole actually shown, both ways.
async function goHoleFrom(pg, hole) {
  const cur = Number((await pg.locator(".gm-hn b").innerText().catch(() => "1")).trim()) || 1;
  for (let i = cur; i < hole; i++) { await pg.click(".gm-navbtn[aria-label='next hole']").catch(() => {}); await pg.waitForTimeout(50); }
  for (let i = cur; i > hole; i--) { await pg.click(".gm-navbtn[aria-label='previous hole']").catch(() => {}); await pg.waitForTimeout(50); }
}
async function open(kind, { width = 390, height = 844, appearance = "coastal", format = "singles", spectator = false, gpsAt = TEE8, noMap = false, hole = 8, tab = "hole", entry = "", dropAcks = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, timezoneId: "UTC", permissions: ["geolocation"], geolocation: { latitude: gpsAt[0], longitude: gpsAt[1], accuracy: 5 } });
  await blockProduction(ctx); // the production site is never contacted from a test: HTTP and the live-socket fallback (ux/p12_netguard.mjs)
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|services\.arcgis/, (r) => r.abort());
  await ctx.route(/\/api\/holemap/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(noMap ? { available: false } : holemap) }));
  await ctx.route(/\/api\/weather/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"ok":false}' }));
  await ctx.route(/\/api\/geocode/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ lat: LAT0, lng: LNG0 }) }));
  // WS-A2: hold a Cup write "in flight" for as long as the test needs by dropping the server's acks (the write
  // itself still reaches the CupEvent DO) — the same as an ack lost on a flaky course connection.
  if (dropAcks) await ctx.routeWebSocket(/\/api\/cup\//, (ws) => {
    const srv = ws.connectToServer();
    ws.onMessage((m) => srv.send(m));
    srv.onMessage((m) => { try { if (JSON.parse(String(m)).type === "ack") return; } catch {} ws.send(m); });
  });
  const rcode = kind === "outing" ? outing.code : kind === "tournament" ? TCODE : kind === "league" ? LRC : code;
  await ctx.addInitScript(([k, c, tok, b, ap, acc, tp, lg]) => {
    if (sessionStorage.getItem("__init")) return; sessionStorage.setItem("__init", "1");
    localStorage.setItem("gs:bag", JSON.stringify(b)); localStorage.setItem("gs:clubrec", "on");
    if (ap !== "coastal") localStorage.setItem("gs:appearance", ap);
    if (acc) { localStorage.setItem("gs:account", JSON.stringify(acc)); localStorage.setItem("gs:bag:" + acc.id, JSON.stringify(b)); }
    if (k === "tournament") { localStorage.setItem(`gs:me:${c}`, tp.pid); localStorage.setItem(`gs:claimed:${c}`, "1"); localStorage.setItem(`gs:sk:${c}:${tp.pid}`, tp.sk); }
    else if (k !== "cup") { localStorage.setItem(`gs:me:${c}`, "p1"); localStorage.setItem(`gs:claimed:${c}`, "1"); if (k === "everyday" || k === "league") { localStorage.setItem(`gs:creator:${c}`, "1"); localStorage.setItem(`gs:admin:${c}`, tok); } }
    if (k === "league") { localStorage.setItem("gs:leagues", JSON.stringify(lg)); localStorage.setItem("gs:lastRound", c); localStorage.setItem("gs:lastRoundName", "Parity GC · League"); }
  }, [kind, rcode, kind === "everyday" ? adminToken : kind === "league" ? LRTOK : "", BAG, appearance, (kind === "cup" && !spectator) || kind === "tournament" || kind === "league" ? accOf(SAM, "Sam Miller", "parsam") : null, { pid: tplay.pid, sk: tplay.sk }, LEAGUE_SEED]);
  const pg = await ctx.newPage();
  pg.setDefaultTimeout(12000);
  const errs = []; pg.on("pageerror", (e) => errs.push(String(e).slice(0, 160)));
  if (kind === "league" && entry === "league") {
    // WS-A2 — the league entry point: the league's page (this week's event), back to Home, "Resume your round"
    // (the league round), then the Scorecard tab — the same path a member takes on league night.
    await pg.goto(`${base}/#/leagues/${LCODE}`, { waitUntil: "domcontentloaded", timeout: 20000 });
    await pg.waitForSelector(".dash-head h2", { timeout: 10000 }).catch(() => {});
    await pg.waitForTimeout(600);
    await pg.locator(".dash-head .backbtn").first().click().catch(() => {});          // league -> Leagues
    await pg.waitForFunction(() => location.hash === "#/leagues", null, { timeout: 5000 }).catch(() => {});
    await pg.waitForTimeout(300);
    await pg.locator(".dash-head .backbtn").first().click().catch(() => {});          // Leagues -> Home
    await pg.waitForSelector(".resume", { timeout: 8000 }).catch(() => {});
    await pg.locator(".resume").click().catch(() => {});
    await pg.waitForFunction((c) => location.hash === `#/r/${c}`, rcode, { timeout: 8000 }).catch(() => {});
    await pg.waitForTimeout(900);
    await pg.locator("nav.tabs button", { hasText: "Hole" }).click().catch(() => {});
    await pg.waitForSelector(".glmap-top", { timeout: 15000 }).catch(() => {}); await framed(pg);
    await goHoleFrom(pg, hole); // OWNER5B — a reopened round now resumes on the golfer's next hole, not Hole 1
  } else if (kind !== "cup") {
    await pg.goto(`${base}/#/r/${rcode}`, { waitUntil: "domcontentloaded", timeout: 20000 });
    await pg.waitForTimeout(900);
    await pg.locator("nav.tabs button", { hasText: "Hole" }).click().catch(() => {});
    if (tab === "card") { await pg.locator(".oc-nav button", { hasText: "Scorecard" }).click().catch(() => {}); await pg.waitForTimeout(500); }
    else {
      await pg.waitForSelector(".glmap-top", { timeout: 15000 }).catch(() => {}); await framed(pg);
      await goHoleFrom(pg, hole); // OWNER5B — read the landing hole (resume) instead of assuming Hole 1
    }
  } else {
    const C = CUPS[format].C;
    await pg.goto(`${base}/#/cup/${C}`, { waitUntil: "domcontentloaded", timeout: 20000 });
    await pg.waitForSelector(".cuph", { timeout: 10000 }).catch(() => {});
    if (!spectator) await pg.waitForFunction((c) => !!localStorage.getItem("gs:cup:" + c + ":ptoken"), C, { timeout: 8000 }).catch(() => {});
    await pg.waitForTimeout(500);
    if (!spectator) await pg.click(".cuph-next").catch(() => {});
    else await pg.click(".cuph-matches .cx-match").catch(() => {});
    if (tab === "card") { await pg.waitForSelector(".oc-nav", { timeout: 8000 }).catch(() => {}); await pg.locator(".oc-nav button", { hasText: "Scorecard" }).click().catch(() => {}); await pg.waitForTimeout(400); }
    else {
      await pg.waitForSelector(noMap ? ".hx" : ".glmap-top", { timeout: 15000 }).catch(() => {}); if (!noMap) await framed(pg);
      // the match opens on the first open hole (8); move to the requested hole
      const cur = Number((await pg.locator(".gm-hn b").innerText().catch(() => "8")).trim()) || 8;
      for (let i = cur; i < hole; i++) { await pg.click(".gm-navbtn[aria-label='next hole']").catch(() => {}); await pg.waitForTimeout(50); }
      for (let i = cur; i > hole; i--) { await pg.click(".gm-navbtn[aria-label='previous hole']").catch(() => {}); await pg.waitForTimeout(50); }
    }
  }
  await pg.waitForTimeout(1200); // map style load + framing
  return { ctx, pg, errs };
}
const box = async (pg, sel) => { const l = pg.locator(sel).first(); return (await l.count()) ? await l.boundingBox() : null; };
const inter = (a, b) => !!a && !!b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const noHScroll = (pg) => pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
// Visible text content laid out BELOW the map canvas (document coordinates), excluding the bottom tab bar.
const belowMap = (pg) => pg.evaluate(() => {
  const cv = document.querySelector(".glmap-canvas"); if (!cv) return ["(no map)"];
  const bottom = cv.getBoundingClientRect().bottom + window.scrollY;
  const out = [];
  document.querySelectorAll(".frame *").forEach((el) => {
    if (!(el instanceof HTMLElement) || el.closest("nav.tabs") || el.closest(".editwrap") || el.closest(".glmap")) return;
    const direct = [...el.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
    if (!direct || !el.offsetParent) return;
    const r = el.getBoundingClientRect(); if (r.width === 0 || r.height === 0) return;
    if (r.top + window.scrollY >= bottom - 1) out.push((el.className || el.tagName) + ":" + el.textContent.trim().slice(0, 40));
  });
  return out;
});

// OWNER-4, re-stated for Package 16 B-2 (approved: the course is the whole screen and every control floats over it):
// no document scroll, no dead band. The map is as large as the window (beside the desktop menu), the header stands at the
// top and the three destinations at the bottom, both over the map, and the controls between them never touch either.
async function fillCheck(label, pg, { minMap = 280 } = {}) {
  const m = await pg.evaluate(() => {
    const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return b.width && b.height ? { top: b.top, bottom: b.bottom, left: b.left, right: b.right, h: b.height } : null; };
    return { vh: innerHeight, vw: document.documentElement.clientWidth, x0: document.querySelector(".dk-rail")?.getBoundingClientRect().right || 0, sh: document.documentElement.scrollHeight, bodySh: document.body.scrollHeight,
      mark: r(".oc-head .mark"), tools: r(".oc-head .topbar-right"), canvas: r(".glmap-canvas"), attrib: r(".glmap-attrib"), top: r(".glmap-top"),
      dock: r(".glmap-dock"), nav: r("nav.tabs.oc-nav"), old: document.querySelectorAll(".frame .hx-seg, .frame .hx-mstat, .frame .oc-seg").length };
  });
  const over = (a, b) => !!a && !!b && a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
  ok(m.sh <= m.vh + 1 && m.bodySh <= m.vh + 1, `${label}: page height == viewport, no scroll (${m.sh}/${m.vh})`);
  if (!m.canvas || !m.attrib) { ok(false, `${label}: map + attribution present for fill check`); return; }
  ok(Math.abs(m.canvas.top) <= 1 && Math.abs(m.canvas.bottom - m.vh) <= 1 && Math.abs(m.canvas.left - m.x0) <= 1 && Math.abs(m.canvas.right - m.vw) <= 1, `${label}: the map is the whole screen, no dead band (${Math.round(m.canvas.top)} to ${Math.round(m.canvas.bottom)} of ${m.vh})`);
  ok(m.nav && m.nav.bottom <= m.vh + 0.5 && m.vh - m.nav.bottom <= 60 && m.nav.top > m.vh / 2, `${label}: Leave, Scorecard and Hole float at the bottom (${m.nav && Math.round(m.nav.top)}-${m.nav && Math.round(m.nav.bottom)})`);
  ok(!over(m.dock, m.attrib) && !over(m.dock, m.nav) && !over(m.attrib, m.nav), `${label}: score bar, attribution and navigation are clear of each other`);
  ok(m.mark && m.tools && m.top && !over(m.mark, m.top) && !over(m.tools, m.top) && !over(m.mark, m.tools), `${label}: the header is clear of the hole panel`);
  ok(m.old === 0, `${label}: no second navigation and no banner over the hole (${m.old})`);
  ok(m.canvas.h >= minMap, `${label}: the map takes the remaining height (${Math.round(m.canvas.h)}px)`);
  const rims = await rimsClipped(pg);
  ok(rims.length === 0, `${label}: no ring/outline cut off by the screen edge or a clipping container (${rims.slice(0, 4).join(" | ")})`);
}
// Every hard ring (box-shadow with spread and no blur) and every outline — including keyboard focus rings on the
// header, tabs, map overlays and dock — must lie inside the viewport and inside every clipping ancestor.
async function rimsClipped(pg) {
  await pg.keyboard.press("Shift").catch(() => {});   // keyboard modality, so .focus() shows :focus-visible
  return pg.evaluate(() => {
    const bad = [];
    const vw = document.documentElement.clientWidth, vh = innerHeight;
    const name = (el) => el.tagName.toLowerCase() + (el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : "");
    const outer = (el) => {
      const cs = getComputedStyle(el); let ext = 0;
      if (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0) ext = Math.max(ext, parseFloat(cs.outlineOffset) + parseFloat(cs.outlineWidth));
      if (cs.boxShadow && cs.boxShadow !== "none") {
        for (const part of cs.boxShadow.split(/,(?![^(]*\))/)) {
          if (/inset/.test(part)) continue;
          const nums = (part.replace(/rgba?\([^)]*\)|color-mix\([^)]*\)|#[0-9a-f]+/gi, "").match(/-?[\d.]+px/g) || []).map(parseFloat);
          const [x = 0, y = 0, blur = 0, spread = 0] = nums;
          if (blur === 0 && spread > 0) ext = Math.max(ext, spread + Math.max(Math.abs(x), Math.abs(y)));
        }
      }
      return ext;
    };
    const check = (el, why) => {
      const ext = outer(el); if (ext <= 0) return;
      const r = el.getBoundingClientRect(); if (!r.width || !r.height || getComputedStyle(el).visibility === "hidden") return;
      const R = { l: r.left - ext, t: r.top - ext, r: r.right + ext, b: r.bottom + ext };
      if (R.l < -0.5 || R.t < -0.5 || R.r > vw + 0.5 || R.b > vh + 0.5) { bad.push(`${why}${name(el)} beyond viewport`); return; }
      // a position:fixed box is laid out against the viewport: an overflow ancestor does not clip it
      let fixed = getComputedStyle(el).position === "fixed";
      for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
        const cs = getComputedStyle(a);
        if (!fixed && (cs.overflowX !== "visible" || cs.overflowY !== "visible")) {
          const ar = a.getBoundingClientRect();
          if (R.l < ar.left - 0.5 || R.t < ar.top - 0.5 || R.r > ar.right + 0.5 || R.b > ar.bottom + 0.5) { bad.push(`${why}${name(el)} clipped by ${name(a)}`); return; }
        }
        if (cs.position === "fixed") fixed = true;
      }
    };
    const scope = document.querySelectorAll(".frame .oc-head .topbar *, .frame .oc-nav, .frame .oc-nav *, .frame .hx *");
    scope.forEach((el) => check(el, ""));
    // focus rings
    document.querySelectorAll(".frame .oc-head button, .frame .oc-nav button, .frame .hx button").forEach((el) => {
      if (!el.getBoundingClientRect().width) return;
      el.focus({ preventScroll: true }); check(el, "focus:");
    });
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    return bad;
  });
}

async function gpsOn(pg) {
  await pg.click(".glmap-gearbtn"); await pg.waitForTimeout(150);
  await pg.locator(".glmap-menu button", { hasText: "Show my distance" }).click().catch(() => {});
  await pg.waitForTimeout(1500);
}

// Assert the full shared feature set on one hole view; returns geometry for cross-format comparison.
async function auditView(label, pg, errs, { expectHole = 8, wantPutts = true, canScore = true } = {}) {
  ok(errs.length === 0, `${label}: no page errors (${errs.join(" | ")})`);
  ok((await pg.locator(".hx .glmap-canvas").count()) === 1, `${label}: shared HoleExperience mounts the GL satellite map`);
  const navTxt = (await pg.locator(".glmap-top .gm-navmid").innerText().catch(() => "")).replace(/\s+/g, " ");
  ok(new RegExp(`Hole ${expectHole}\\b`, "i").test(navTxt) && /Par \d · \d+ yds/.test(navTxt) && /SI \d+/.test(navTxt), `${label}: hole header shows Hole/Par/card yards/SI ("${navTxt}")`);
  const hn = await pg.locator(".glmap-top .gm-hn b").evaluate((el) => ({ fs: parseFloat(getComputedStyle(el).fontSize), t: el.textContent })).catch(() => ({ fs: 0 }));
  ok(hn.fs >= 26 && hn.t === String(expectHole), `${label}: PROMINENT hole number (${hn.fs}px)`);
  const nb = await box(pg, ".glmap-top .gm-navbtn");
  ok(nb && nb.width >= 44 && nb.height >= 44, `${label}: prev/next hole targets >= 44px (${nb && nb.width}x${nb && nb.height})`);
  ok((await pg.locator(".glmap-panel .gp-dist .dist-row").count()) === 3, `${label}: front/center/back distances`);
  const c = (await pg.locator(".glmap-panel .dist-row.hi b").innerText().catch(() => "")).trim();
  ok(/^\d+$/.test(c), `${label}: center distance is a real number (${c})`);
  const cap = (await pg.locator(".glmap-panel .dist-cap").innerText().catch(() => "")).trim();
  ok(/^(From mapped tee|From you|≈ mapped tee)$/.test(cap), `${label}: concise distance origin ("${cap}")`);
  const capOne = await pg.locator(".glmap-panel .dist-cap").evaluate((el) => el.getBoundingClientRect().height <= parseFloat(getComputedStyle(el).lineHeight || "12") * 1.5 + 2).catch(() => false);
  ok(capOne, `${label}: distance origin caption on ONE line`);
  // OWNER-4: one compact totals card at the top right in EVERY format; the mid-right "Tap to score" rail is gone
  ok((await pg.locator(".glmap-right, .gm-total, .gm-ttl-hdr").count()) === 0, `${label}: no mid-right score rail`);
  // P15 — where a match or side game is on, its standing is one more line (at most 20px) in the hole header, and the cards start below it
  const lineH = (await pg.locator(".glmap-top .hstd").count()) ? (await box(pg, ".glmap-top .hstd")).height : 0;
  const tot = await box(pg, ".glmap-tot"), cvb = await box(pg, ".glmap-canvas"), topb = await box(pg, ".glmap-top"); // P16 B-2: the map starts at the top of the screen, so the card is measured from the hole panel above it
  ok(!!tot && !!cvb && !!topb && tot.x + tot.width >= cvb.x + cvb.width - 14 && tot.y - topb.y - topb.height >= 2 && tot.y - topb.y - topb.height <= 16 && lineH <= 20, `${label}: totals card top-right under the hole panel (${tot && Math.round(tot.x + tot.width - cvb.x)}, ${tot && topb && Math.round(tot.y - topb.y - topb.height)}px below, standing ${Math.round(lineH)}px)`);
  ok(!/tap to score/i.test(await pg.locator(".glmap").innerText().catch(() => "")), `${label}: no "Tap to score" label`);
  const noAdvice = /tournament|league/i.test(label); // P13 I: a competition keeps distances and loses advice (Rule 4.3a); a round started as a league round is one, unless the league allows suggestions (p13_compete_app_test)
  ok((await pg.locator(".glmap-panel .gpcl-name").count()) === (noAdvice ? 0 : 1) && (!noAdvice || (await pg.locator(".gpcl-plays").count()) === 0), `${label}: ${noAdvice ? "no club or plays-like number in a competition" : "a club from My Bag in the shared panel"}`);
  ok((await pg.locator(".glmap-dock").count()) === (canScore ? 1 : 0), `${label}: score dock ${canScore ? "present" : "absent (read only)"}`);
  if (canScore) ok((await pg.locator(".glmap-dock .gdk-lbl", { hasText: "Putts" }).count()) === (wantPutts ? 1 : 0), `${label}: putts in the dock ${wantPutts ? "present" : "absent (team-ball rule)"}`);
  ok((await pg.locator(".glmap-gearbtn").count()) === 1, `${label}: the map's Settings button`);
  // OWNER-3: nothing legacy below the map; no disclaimer anywhere on the playing surface
  for (const sel of [".hx-yardnote", ".hm-conflict", ".mv-stat", ".mvst-na", ".hx-nassau", ".mv-nassaubtn", ".mv-statoff"]) ok((await pg.locator(sel).count()) === 0, `${label}: no ${sel} on the playing surface`);
  const below = await belowMap(pg);
  const allowed = below.filter((t) => !/hx-ro|kbd-hint/.test(t));
  ok(allowed.length === 0, `${label}: no content below the map (${allowed.slice(0, 4).join(" | ")})`);
  // attribution: visible + unobstructed by every overlay, and the top element at sample points
  const at = await box(pg, ".glmap-attrib");
  ok(!!at && at.height >= 10, `${label}: map attribution visible`);
  const txt = (await pg.locator(".glmap-attrib").innerText().catch(() => ""));
  // This harness aborts the satellite tile host, so no imagery is on screen: the strip credits the map data and
  // nothing it is not showing. (The Esri credit with imagery drawn is asserted in ux/prem_golfer_app_test.mjs
  // "hole_mapped" and ux/gap1_holeview_app_test.mjs.)
  ok(txt.trim() === "© OpenStreetMap", `${label}: attribution credits OpenStreetMap and no imagery that is not shown ("${txt.trim()}")`);
  for (const sel of [".glmap-dock", ".glmap-panel", ".glmap-tot", ".glmap-top", ".glmap-gear", ".holenav-suggest", ".glmap-shot"]) {
    const b = await box(pg, sel); if (b) ok(!inter(at, b), `${label}: ${sel} does not overlap the attribution`);
  }
  const topHit = await pg.evaluate(() => { const el = document.querySelector(".glmap-attrib"); if (!el) return false; const r = el.getBoundingClientRect(); return [0.1, 0.5, 0.9].every((f) => { const t = document.elementFromPoint(r.left + r.width * f, r.top + r.height / 2); return !!t && (t === el || el.contains(t)); }); });
  ok(topHit, `${label}: attribution is the topmost element across its width (unobstructed)`);
  // hole header never collides with the gear or the distance panel
  ok(!inter(await box(pg, ".glmap-top"), await box(pg, ".glmap-gear")) && !inter(await box(pg, ".glmap-top"), await box(pg, ".glmap-panel")), `${label}: hole header clear of gear + distance panel`);
  await fillCheck(label, pg);
  return { tot, line: lineH, panel: await box(pg, ".glmap-panel"), dock: await box(pg, ".glmap-dock"), top: await box(pg, ".glmap-top"), gear: await box(pg, ".glmap-gear"), canvas: await box(pg, ".glmap-canvas"), attrib: at };
}
async function auditInteractive(label, pg) {
  const cv = await box(pg, ".glmap-canvas");
  if (cv) { await pg.mouse.click(cv.x + cv.width / 2, cv.y + cv.height * 0.55); await pg.waitForTimeout(400); }
  const tgt = (await pg.locator(".gp-tgt").innerText().catch(() => "")).replace(/\s+/g, " ");
  ok(/\d+/.test(tgt) && /to green/.test(tgt), `${label}: dragged-target distance + remaining to green ("${tgt}")`);
  // yardage diagnostics live behind the gear menu (Hole 8: card 343 vs map ~409)
  await pg.click(".glmap-gearbtn"); await pg.waitForTimeout(150);
  await pg.locator(".glmap-menu button", { hasText: "About distances and shots" }).click().catch(() => {});
  await pg.waitForTimeout(200);
  const info = (await pg.locator(".hx-info").innerText().catch(() => "")).replace(/\s+/g, " ");
  ok(/Card 343 yds/.test(info) && /White tees/.test(info) && /≈409 yds/.test(info), `${label}: card-vs-map diagnostics behind the gear menu ("${info.slice(0, 70)}…")`);
  await pg.click(".hx-info-hd button").catch(() => {});
  await gpsOn(pg);
  const cap = (await pg.locator(".glmap-panel .dist-cap").innerText().catch(() => "")).trim();
  ok(cap === "From you", `${label}: GPS on -> distances measured from you ("${cap}")`);
  await pg.click(".glmap-gearbtn"); await pg.waitForTimeout(150);
  const items = (await pg.locator(".glmap-menu").innerText().catch(() => "")).replace(/\s+/g, " ");
  ok(/Recenter hole/.test(items) && /Stop GPS tracking/.test(items) && (/tournament/i.test(label) ? /Club suggestions are off/ : /Smart Caddie/).test(items) && /Track my shots/.test(items) && /About distances and shots/.test(items), `${label}: same gear-menu tools (${items})`);
  await pg.locator(".glmap-menu button", { hasText: "Track my shots" }).click().catch(() => {});
  await pg.waitForTimeout(250);
  ok((await pg.locator(".glmap-shot [data-testid=shot-mark]").count()) === 1 && (await pg.locator(".glmap-shot [role=option]").count()) === 0, `${label}: Track Shot with one Mark button, and no list of clubs until asked`);
  await pg.click("[data-testid=shot-club]"); await pg.locator("[data-testid=club-wheel]").waitFor();
  ok((await pg.locator(".glmap-shot [role=option]", { hasText: "7 Iron" }).count()) === 1, `${label}: shot tracking uses My Bag clubs`);
  await pg.keyboard.press("Escape"); await pg.locator("[data-testid=club-wheel]").waitFor({ state: "detached" });
  await pg.click('[aria-label="Close Track Shot"]');
}
// Use the shared editor: putts + fairway; returns what the editor showed.
async function editorStats(label, pg, { putts = 2, fw = "missed left", par3 = false, team = false } = {}) {
  const ed = pg.locator(".score-editor");
  ok(await ed.isVisible().catch(() => false), `${label}: the shared ScoreEditor opens`);
  const hn = await ed.locator(".se-hole b").evaluate((el) => parseFloat(getComputedStyle(el).fontSize)).catch(() => 0);
  ok(hn >= 30, `${label}: editor shows a prominent hole number (${hn}px)`);
  ok(/Par \d/.test(await ed.locator(".se-facts").innerText().catch(() => "")), `${label}: editor shows par / hole meta`);
  const stepH = await ed.locator(".sp-step").first().boundingBox();
  ok(stepH && stepH.height >= 44 && stepH.width >= 44, `${label}: large strokes -/+ (${stepH && stepH.width}px)`);
  ok((await ed.locator(".sp-q").count()) >= 5, `${label}: quick-score choices`);
  if (team) {
    ok((await ed.locator(".se-putts").count()) === 0 && /Team ball/.test(await ed.locator(".se-note").innerText().catch(() => "")), `${label}: team ball — no individual putts/fairway, explained`);
    return;
  }
  ok((await ed.locator(".se-putts").count()) === 1, `${label}: putts control`);
  ok((await ed.locator(".se-fw").count()) === (par3 ? 0 : 1), `${label}: fairway ${par3 ? "hidden on a par 3" : "Left / Hit / Right"}`);
  await ed.locator(".se-pq button", { hasText: String(putts) }).first().click(); await pg.waitForTimeout(250);
  if (!par3) { await ed.locator(`.se-fw button[aria-label="${fw}"]`).click(); await pg.waitForTimeout(250); }
}

console.log("R-SHARED-1 / OWNER-3 hole-experience parity (everyday · outing · tournament · Ryder Cup, REAL backend)");
const geom = {};
// ================= Everyday =================
{
  const { ctx, pg, errs } = await open("everyday");
  geom.everyday = await auditView("everyday", pg, errs);
  ok((await pg.locator(".hx-mstat").count()) === 0, "everyday: no match-status header (stroke-play adapter supplies none)");
  // OWNER-4: tapping the (empty) dock number RECORDS the shown par suggestion — it never opens the editor
  ok((await pg.locator(".gdk-num b.ghost").innerText().catch(() => "")).trim() === "4", "everyday: empty dock shows the par suggestion (4) greyed");
  // P14 F: no instruction under the bar. The dashed number is the suggestion, and says what a tap does to a screen reader.
  ok((await pg.locator(".gdk-cap").count()) === 0 && !/tap the number|to change/i.test(await pg.locator(".glmap-dock").innerText()), "everyday: the score bar carries no instruction text");
  ok((await pg.locator(".glmap-dock .gdk-num").getAttribute("aria-label")) === "record par 4" && (await pg.locator(".glmap-dock .gdk-num").evaluate((e) => getComputedStyle(e, "::before").borderTopStyle)) === "dashed", "everyday: the suggested par is dashed and named 'record par 4'");
  await pg.click(".glmap-dock .gdk-num"); await pg.waitForTimeout(900);
  ok((await pg.locator(".score-editor").count()) === 0, "everyday: tapping the dock number does NOT open the score editor");
  { const r0 = await get(`/api/round/${code}`); const s0 = r0.state || r0;
    ok((s0.scores?.p1?.[8] ?? s0.scores?.p1?.["8"]) === 4, `everyday: dock tap recorded par 4 in the GolfRound DO (${s0.scores?.p1?.[8] ?? s0.scores?.p1?.["8"]})`); }
  ok((await pg.locator(".gdk-num b.ghost").count()) === 0 && (await pg.locator(".gdk-num b").innerText()).trim() === "4", "everyday: dock shows the recorded 4 (no longer a suggestion)");
  await pg.click(".glmap-dock .gdk-num").catch(() => {}); await pg.waitForTimeout(400);
  ok((await pg.locator(".score-editor").count()) === 0 && (await pg.locator(".gdk-num b").innerText()).trim() === "4", "everyday: tapping a recorded number is harmless (no editor, no change)");
  await pg.click(".glmap-dock button[aria-label='score up']"); await pg.waitForTimeout(500);
  ok((await pg.locator(".gdk-num b").innerText().catch(() => "")).trim() === "5", "everyday: dock + changes the recorded score");
  await pg.click(".glmap-dock button[aria-label='score down']"); await pg.waitForTimeout(500);
  // the full editor opens ONLY from Scorecard cells: putts + fairway on hole 8 from the Full Card
  await pg.locator(".oc-nav button", { hasText: "Scorecard" }).click(); await pg.waitForTimeout(400);
  await pg.locator(".scard-nine").nth(0).locator("tbody tr").nth(0).locator(".scard-tap").nth(7).click(); await pg.waitForTimeout(300);
  await editorStats("everyday card (hole 8)", pg, { putts: 2, fw: "missed left" });
  await pg.locator(".score-editor .cell-done").click(); await pg.waitForTimeout(900);
  await pg.locator(".oc-nav button", { hasText: "Hole" }).click(); await pg.waitForTimeout(900);
  const rs = (await get(`/api/round/${code}`)); const st = rs.state || rs;
  const c8 = st.stats?.p1?.[8] || st.stats?.p1?.["8"] || {};
  ok(c8.putts === 2 && c8.fir === false && c8.fwMiss === "L", `everyday: putts + fairway (missed left) persisted in the GolfRound DO (${JSON.stringify(c8)})`);
  const dockFw = await pg.locator(".gdk-fir button[aria-label='fairway missed left']").getAttribute("aria-pressed").catch(() => "");
  ok(dockFw === "true", "everyday: the dock reflects the editor's fairway (missed left)");
  await auditInteractive("everyday", pg);
  await ctx.close(); log("everyday done");
}
// Everyday Full Card: cell tap -> shared editor (par 3 hides fairway), stats on the card
{
  const { ctx, pg, errs } = await open("everyday", { tab: "card" });
  await pg.locator(".scard-nine").nth(0).locator("tbody tr").nth(0).locator(".scard-tap").nth(3).click(); await pg.waitForTimeout(300); // Sam, hole 4 (par 3)
  await editorStats("everyday card par 3", pg, { putts: 1, par3: true });
  await pg.locator(".score-editor button[aria-label='set score 3']").click(); await pg.waitForTimeout(300);
  const nextBtn = await pg.locator(".score-editor .se-next").count();
  ok(nextBtn === 1, "everyday card: own unscored hole offers Save & next hole");
  if (SHOT) await pg.screenshot({ path: join(tmpdir(), "_editor_par3_everyday.png") });
  await pg.locator(".score-editor .se-next").click(); await pg.waitForTimeout(300);
  ok(/5/.test(await pg.locator(".score-editor .se-hole b").innerText()), "Save & next moves the editor to hole 5");
  await pg.locator(".score-editor button[aria-label='set score 3']").click(); await pg.waitForTimeout(250);
  await pg.locator(".score-editor .se-pq button", { hasText: "0" }).first().click(); await pg.waitForTimeout(400);
  await pg.locator(".score-editor .cell-done").click(); await pg.waitForTimeout(900);
  { const r0 = await get(`/api/round/${code}`); const s0 = r0.state || r0; const c5 = s0.stats?.p1?.[5] || s0.stats?.p1?.["5"] || {};
    ok(c5.putts === 0, `0 putts is a valid recorded value (chip-in) — persisted as 0 (${JSON.stringify(c5)})`); }
  const cell = (await pg.locator(".scard-nine").nth(0).locator("tbody tr").nth(0).locator(".scard-cell").nth(3).innerText()).trim();
  ok(cell === "3", `everyday card: strokes from the editor shown on the card (${cell})`);
  const stats = (await pg.locator(".scard-totals").last().innerText().catch(() => "")).replace(/\s+/g, " ");
  ok(/Putts/.test(stats) && /\b3\b/.test(stats), `everyday card: putts appear in the card stats ("${stats.slice(0, 80)}")`);
  // correcting strokes preserves stats
  await pg.locator(".scard-nine").nth(0).locator("tbody tr").nth(0).locator(".scard-tap").nth(3).click(); await pg.waitForTimeout(300);
  ok((await pg.locator(".score-editor .se-next").count()) === 0, "a correction (already scored) offers plain Done, no auto-advance");
  await pg.locator(".score-editor button[aria-label*='one stroke more']").click(); await pg.waitForTimeout(500);
  await pg.locator(".score-editor .cell-done").click(); await pg.waitForTimeout(900);
  const rs = (await get(`/api/round/${code}`)); const st = rs.state || rs;
  ok((st.scores?.p1?.[4] ?? st.scores?.p1?.["4"]) === 4 && (st.stats?.p1?.[4]?.putts ?? st.stats?.p1?.["4"]?.putts) === 1, "correcting strokes keeps the hole's putts");
  ok(errs.length === 0, `everyday card: no page errors (${errs.join("|")})`);
  await ctx.close(); log("everyday card done");
}
// ================= Outing (groups) =================
{
  const { ctx, pg, errs } = await open("outing");
  geom.outing = await auditView("outing", pg, errs);
  ok((await pg.locator(".contest").count()) === 0, "outing: no contest card under the map");
  await pg.locator(".glmap-gearbtn").click(); await pg.waitForTimeout(150);
  await pg.locator(".glmap-menu button", { hasText: /Long drive|Closest to the pin/ }).click(); await pg.waitForTimeout(200);
  ok(await pg.locator(".contest-sheet[role=dialog]").isVisible().catch(() => false), "outing: Long drive / CTP entry opens as a sheet from the gear menu");
  await pg.locator(".contest-sheet .contest-in").fill("281"); await pg.locator(".contest-sheet .contest-post").click(); await pg.waitForTimeout(700);
  const orr = await get(`/api/round/${outing.code}`); const ost = orr.state || orr;
  ok(JSON.stringify(ost.contests || {}).includes("281"), "outing: posted long drive reaches the server");
  ok((await pg.locator(".contest-sheet").count()) === 0, "outing: sheet closes after posting");
  await pg.locator(".glmap-gearbtn").click(); await pg.locator(".glmap-menu .oc-grp select").selectOption("2"); await pg.waitForTimeout(500); // P16 B-2: the group is chosen in Settings, not in a row above the map
  ok(await pg.locator(".oc-viewonly").isVisible().catch(() => false) && /View only/.test(await pg.locator(".oc-viewonly").innerText()), "outing: another group's hole is visibly view-only");
  ok((await pg.locator(".glmap-dock").count()) === 0, "outing: no score dock on another group's hole");
  await ctx.close(); log("outing done");
}
// ================= Tournament =================
{
  const { ctx, pg, errs } = await open("tournament");
  geom.tournament = await auditView("tournament", pg, errs);
  ok((await pg.locator(".hx").getAttribute("data-format")) === "tournament", "tournament: the shared adapter kind=tournament");
  await pg.click(".glmap-dock .gdk-num"); await pg.waitForTimeout(600);
  ok((await pg.locator(".score-editor").count()) === 0, "tournament: dock number tap records par, no editor");
  await pg.click(".gdk-putts button[aria-label='putts plus']"); await pg.waitForTimeout(250);
  await pg.click(".gdk-putts button[aria-label='putts plus']"); await pg.waitForTimeout(250);
  await pg.click(".gdk-fir button[aria-label='fairway hit']"); await pg.waitForTimeout(900);
  // OWNER5-HOLE merge fix — TOUR7 projects GET /api/round for tournament rounds (statistics are staff/group-only), so an
  // anonymous read no longer returns them. Read as Sam (the organizer, and this golfer), as TOUR7 did in its own suites.
  const rs = await get(`/api/round/${TCODE}`, SAM); const st = rs.state || rs;
  const c8 = st.stats?.[tplay.pid]?.[8] || st.stats?.[tplay.pid]?.["8"] || {};
  ok((st.scores?.[tplay.pid]?.[8] ?? st.scores?.[tplay.pid]?.["8"]) === 4 && c8.putts === 2 && c8.fir === true, `tournament: score + putts + fairway hit persisted through the credentialed socket (${JSON.stringify(c8)})`);
  // other group: obviously view-only
  await pg.locator(".glmap-gearbtn").click(); const pick = pg.locator(".glmap-menu .oc-grp select"), other = await pick.locator("option").evaluateAll((l) => l.find((o) => !/you/i.test(o.textContent))?.value);
  if (other) {
    await pick.selectOption(other); await pg.waitForTimeout(500);
    ok(await pg.locator(".oc-viewonly").isVisible().catch(() => false) && /view only/i.test(await pg.locator(".oc-viewonly").innerText()), "tournament: another group's card says 'view only'");
    ok((await pg.locator(".glmap-dock").count()) === 0, "tournament: no score dock for another group");
    if (SHOT) await pg.screenshot({ path: join(tmpdir(), "_tournament_other_group.png") });
  } else ok(false, "tournament: groups drawn (the group choice is in Settings)");
  await ctx.close(); log("tournament done");
}
{
  const { ctx, pg } = await open("tournament", { tab: "card" });
  const rows = pg.locator(".scard-nine").nth(0).locator("tbody tr.scard-prow");
  const n = await rows.count(); let mineTap = 0, otherTap = 0;
  const groupOf = {}; const rs = await get(`/api/round/${TCODE}`); const st = rs.state || rs; for (const p of st.players) groupOf[p.name] = p.group;
  const myG = groupOf["Sam Miller"];
  for (let i = 0; i < n; i++) { const nm = (await rows.nth(i).locator(".scard-nm").innerText()).trim(); const t = await rows.nth(i).locator(".scard-tap").count(); if (groupOf[nm] === myG) mineTap += t; else otherTap += t; }
  ok(mineTap > 0 && otherTap === 0, `tournament card: my group's cells open the editor; other groups' cells are read-only (${mineTap}/${otherTap})`);
  await ctx.close();
}
// ================= Ryder Cup formats =================
for (const format of ["singles", "fourball", "foursomes"]) {
  const L = `cup ${format}`; const K = CUPS[format];
  const { ctx, pg, errs } = await open("cup", { format });
  geom[format] = await auditView(L, pg, errs, { wantPutts: format !== "foursomes" });
  const hsLine = (await pg.locator(".glmap-top .hstd-l").innerText().catch(() => "")).replace(/\s+/g, " ").trim(), hsTone = await pg.locator(".glmap-top .hstd").getAttribute("class").catch(() => "");
  ok((await pg.locator(".hx-mstat").count()) === 0, `${L}: no match banner over the hole: its one line carries the match`); // P16 B-2
  await pg.locator(".oc-nav button", { hasText: "Scorecard" }).click(); await pg.waitForSelector(".hx-mstat"); await pg.waitForTimeout(250); // the full match status opens the Scorecard
  const hl = (await pg.locator(".hx-mstat .hx-ms-hl").innerText().catch(() => "")).trim();
  const dt = (await pg.locator(".hx-mstat .hx-ms-dt").innerText().catch(() => "")).trim();
  if (format === "fourball") ok(/^Nassau \d/.test(hl), `${L}: Nassau match points headline ("${hl}")`);
  else ok(/^(AS|\d+ UP|\d+ DOWN)$/.test(hl), `${L}: match status headline viewer-relative ("${hl}")`);
  ok(/thru 7 · 11 (to play|left)|Dormie/.test(dt), `${L}: holes played/remaining beside the status ("${dt}")`);
  const dtFit = await pg.locator(".hx-mstat .hx-ms-dt").evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= el.closest(".hx-ms-head").getBoundingClientRect().right + 1).catch(() => false);
  ok(dtFit, `${L}: "thru … left" is never truncated`);
  const cupTxt = (await pg.locator(".hx-mstat .hx-ms-cup").innerText().catch(() => "")).replace(/\s+/g, " ");
  ok(/^Cup\b/i.test(cupTxt), `${L}: overall Cup standing clearly labelled ("${cupTxt}")`);
  const head = (await pg.locator(".hx-mstat").innerText()).replace(/\s+/g, " ");
  ok(head.split(hl).length === 2, `${L}: match status appears exactly once in the header`);
  ok(/Sam/.test(head) && /Bo/.test(head) && (await pg.locator(".hx-mstat .hx-ms-sides .hx-ms-sw").count()) === 2, `${L}: both sides (team colour + golfers) in the header`);
  // P15 — the same match in the hole selector, in words: the Nassau match this hole (8) is in, or the match itself
  const hs = hsLine, tone = format === "fourball" ? (/ (up|won)/.test(hs) ? "up" : / (down|lost)/.test(hs) ? "down" : "even") : / UP/.test(hl) ? "up" : /DOWN/.test(hl) ? "down" : "even";
  ok(format === "fourball" ? /^Nassau · Front 9 · (Sam\S*\/\S+ ((won|lost) )?\d (up|down)|All square)$/.test(hs) : new RegExp(`^(Singles|Foursomes|Alternate Shot) · (${tone === "even" ? "All square" : `(You|Sam\\S*/\\S+) ${hl.toLowerCase()}`}) · thru 7$`, "i").test(hs) && new RegExp(`\\bt-${tone}\\b`).test(hsTone), `${L}: the hole selector says the same match ("${hs}")`);
  const st = await box(pg, ".hx-mstat"), cv = geom[format].canvas, segb = await box(pg, ".oc-seg");
  ok(st && st.height <= 80, `${L}: compact header height budget (${st && Math.round(st.height)}px <= 80)`);
  ok(st && segb && st.y + st.height <= segb.y + 0.5, `${L}: the match status stands above the sections, on the Scorecard only`);
  ok(cv && geom.everyday.canvas && cv.y <= geom.everyday.canvas.y + 12, `${L}: map not pushed down vs everyday (${cv && Math.round(cv.y)} vs ${Math.round(geom.everyday.canvas.y)})`);
  ok((await pg.locator(".dash-head").count()) === 0, `${L}: no separate page heading above the header`);
  ok(JSON.stringify(await pg.locator(".oc-seg .seg-btn").allInnerTexts()) === '["Scorecard","Games"]', `${L}: a match has Scorecard and Games, and no net or gross table`);
  await pg.locator(".hx-ms-tap").click(); await pg.waitForTimeout(200);
  const more = (await pg.locator(".hx-ms-more").innerText().catch(() => "")).replace(/\s+/g, " ");
  ok(/Team USA/.test(more) && /Europe/.test(more) && /Parity GC/.test(more) && /White tees/.test(more) && /thru 7 · 11 to play/.test(more), `${L}: tapping the status reveals teams + session/course ("${more.slice(0, 80)}")`);
  await pg.locator(".hx-ms-tap").click(); await pg.waitForTimeout(150);
  if (format === "fourball") {
    await pg.locator(".hx-ms-tap").click(); await pg.waitForTimeout(200);
    ok((await pg.locator(".hx-mstat .hx-ms-seg").count()) === 3, `${L}: Nassau segments open INSIDE the header (tap the status)`);
    if (SHOT) await pg.screenshot({ path: join(tmpdir(), "_cup_nassau_open.png") });
    await pg.locator(".hx-ms-tap").click(); await pg.waitForTimeout(150);
  }
  await pg.locator(".oc-nav button", { hasText: "Hole" }).click(); await pg.waitForSelector(".glmap-tot"); await pg.waitForTimeout(400);
  // OWNER-4: the score entities live in the SAME top-right totals card as everyday (same place, same size class)
  const rows = pg.locator(".glmap-tot .gmt-row.tap");
  const chips = await rows.count();
  ok(chips === (format === "singles" ? 2 : format === "fourball" ? 4 : 2), `${L}: ${format === "foursomes" ? "one team ball per side" : "individual balls"} in the top-right totals card (${chips})`);
  const ct = geom[format].tot, et = geom.everyday.tot;
  ok(ct && et && Math.abs((ct.x + ct.width) - (et.x + et.width)) <= 2 && Math.abs(ct.y - geom[format].line - et.y - (geom[format].canvas.y - geom.everyday.canvas.y)) <= 2, `${L}: totals card anchored exactly where everyday's is (right ${ct && Math.round(ct.x + ct.width)} vs ${et && Math.round(et.x + et.width)})`);
  ok(ct && ct.width <= 180, `${L}: totals card stays compact (${ct && Math.round(ct.width)}px wide)`);
  ok((await rows.first().getAttribute("aria-pressed")) === "true", `${L}: the viewer's own ball is selected by default`);
  const selShadow = await pg.locator(".glmap-tot .gmt-row.sel").evaluate((el) => getComputedStyle(el).boxShadow).catch(() => "");
  ok(!selShadow || selShadow === "none" || selShadow.split(/,(?![^(]*\))/).every((p) => /inset/.test(p)), `${L}: selected row highlight is in-bounds (inset only: "${selShadow}")`);
  // dock number: empty -> one tap records par (4) for the selected ball, real persistence through the CupEvent DO
  const slot = format === "foursomes" ? "A" : K.ME;
  ok((await pg.locator(".gdk-num b.ghost").innerText().catch(() => "")).trim() === "4", `${L}: dock shows par 4 as a greyed suggestion`);
  await pg.click(".glmap-dock .gdk-num"); await pg.waitForTimeout(900);
  ok((await pg.locator(".score-editor").count()) === 0, `${L}: tapping the dock number does NOT open the editor`);
  ok((await cupState(K.C)).matches[0].scores[slot]?.[7] === 4, `${L}: dock tap recorded par 4 for the viewer's ${format === "foursomes" ? "team " : ""}ball in the CupEvent DO`);
  await pg.click(".glmap-dock .gdk-num").catch(() => {}); await pg.waitForTimeout(400);
  ok((await pg.locator(".score-editor").count()) === 0 && (await cupState(K.C)).matches[0].scores[slot]?.[7] === 4, `${L}: tapping a recorded number is harmless`);
  await pg.click(".glmap-dock button[aria-label='score up']"); await pg.waitForTimeout(700);
  if (format !== "foursomes") {
    await pg.click(".gdk-putts button[aria-label='putts plus']"); await pg.waitForTimeout(300);
    await pg.click(".gdk-putts button[aria-label='putts plus']"); await pg.waitForTimeout(300);
    await pg.click(".gdk-fir button[aria-label='fairway missed right']"); await pg.waitForTimeout(900);
  } else ok((await pg.locator(".gdk-putts").count()) === 0, `${L}: team ball — no putts/fairway in the dock`);
  // pick another ball in the top-right card, and the dock scores THAT ball
  await rows.nth(1).click(); await pg.waitForTimeout(300);
  ok((await rows.nth(1).getAttribute("aria-pressed")) === "true" && (await rows.first().getAttribute("aria-pressed")) === "false", `${L}: tapping a row in the totals card selects it`);
  const lbl = ((await pg.locator(".gdk-scoregrp .gdk-lbl").textContent().catch(() => "")) || "").trim();
  ok(format === "foursomes" ? lbl.length > 0 : /Alex|Bo/.test(lbl), `${L}: dock label names the selected ball ("${lbl}")`);
  await pg.click(".glmap-dock .gdk-num"); await pg.waitForTimeout(900);
  const slot2 = format === "foursomes" ? "B" : K.id(lbl);
  ok((await cupState(K.C)).matches[0].scores[slot2]?.[7] === 4 && (await pg.locator(".score-editor").count()) === 0, `${L}: dock tap recorded par for the SELECTED ball (${(await cupState(K.C)).matches[0].scores[slot2]?.[7]})`);
  await rows.first().click(); await pg.waitForTimeout(200);
  const cs = await cupState(K.C); const m = cs.matches[0];
  ok(m.scores[slot]?.[7] === 5, `${L}: score saved in the CupEvent DO (${m.scores[slot]?.[7]})`);
  if (format !== "foursomes") ok(m.stats?.[K.ME]?.[7]?.putts === 2 && m.stats?.[K.ME]?.[7]?.fir === false && m.stats?.[K.ME]?.[7]?.fwMiss === "R", `${L}: putts + missed-right persisted (${JSON.stringify(m.stats?.[K.ME]?.[7])})`);
  else ok(!m.stats || Object.keys(m.stats).length === 0, `${L}: team ball records NO individual stats`);
  // Scorecard tab: direct editing opens the same editor
  await pg.locator(".oc-nav button", { hasText: "Scorecard" }).click(); await pg.waitForTimeout(400);
  const myRow = pg.locator(".scard-nine").nth(0).locator("tbody tr.scard-prow").nth(0);
  ok((await myRow.locator(".scard-tap").count()) === 9, `${L}: Scorecard tab — the viewer's row is directly editable`);
  await myRow.locator(".scard-tap").nth(8).click(); await pg.waitForTimeout(300);   // hole 9 (par 4)
  if (format !== "foursomes") {
    await editorStats(`${L} card`, pg, { putts: 1, fw: "fairway hit" });
    await pg.locator(".score-editor button[aria-label='set score 4']").click(); await pg.waitForTimeout(600);
  } else { await pg.locator(".score-editor button[aria-label='set score 4']").click(); await pg.waitForTimeout(600); }
  if (SHOT && format === "singles") await pg.screenshot({ path: join(tmpdir(), "_editor_card_cup.png") });
  await pg.locator(".score-editor .cell-done").click(); await pg.waitForTimeout(900);
  const cs2 = await cupState(K.C); const m2 = cs2.matches[0];
  ok(m2.scores[slot]?.[8] === 4, `${L}: Scorecard-tab edit saved to the CupEvent DO (${m2.scores[slot]?.[8]})`);
  const cellTxt = (await myRow.locator(".scard-cell").nth(8).innerText()).trim();
  ok(cellTxt === "4", `${L}: the card shows the edit (${cellTxt})`);
  if (format === "singles") {
    ok(m2.stats?.[K.ME]?.[8]?.putts === 1 && m2.stats?.[K.ME]?.[8]?.fir === true, `${L}: card-editor stats persisted`);
    const statTxt = (await pg.locator(".cup-panel .scard-totals").last().innerText().catch(() => "")).replace(/\s+/g, " ");
    ok(/Putts/.test(statTxt) && /\b3\b/.test(statTxt) && /1\/2/.test(statTxt), `${L}: putts (3) + fairways (1/2) on the card stats ("${statTxt.slice(0, 90)}")`);
  }
  ok(await noHScroll(pg), `${L}: no horizontal scroll (Scorecard tab)`);
  ok(errs.length === 0, `${L}: no page errors after editing (${errs.join("|")})`);
  await ctx.close(); log(L, "done");
}
// ---- spectator (no seat): read-only everywhere ----
{
  const { ctx, pg, errs } = await open("cup", { format: "singles", spectator: true });
  ok(errs.length === 0, "cup spectator: no page errors");
  ok((await pg.locator(".glmap-canvas").count()) === 1, "cup spectator: same shared map");
  ok((await pg.locator(".glmap-dock").count()) === 0, "cup spectator: no score dock (cannot score)");
  ok((await pg.locator(".hx-ro").innerText().catch(() => "")).includes("Watching live"), "cup spectator: one-line read-only note");
  await pg.locator(".oc-nav button", { hasText: "Scorecard" }).click(); await pg.waitForTimeout(300);
  const hl = (await pg.locator(".hx-mstat .hx-ms-hl").innerText().catch(() => "")).trim();
  ok(/^(AS|USA \d+ UP|Europe \d+ UP|Dee|Eve|.+ won .+)/.test(hl), `cup spectator: team-named status ("${hl}")`);
  ok((await pg.locator(".scard-tap").count()) === 0, "cup spectator: Scorecard tab is read-only (no editable cells)");
  ok(/read only/i.test(await pg.locator(".mv-cardnote").innerText().catch(() => "")), "cup spectator: card says read only");
  if (SHOT) await pg.screenshot({ path: join(tmpdir(), "_cup_spectator_card.png") });
  await ctx.close(); log("spectator done");
}
// ---- no map: honest degraded state, the format's score surface, the same editor ----
{
  const { ctx, pg, errs } = await open("cup", { format: "nomap", noMap: true });
  ok(errs.length === 0, "cup no-map: no page errors");
  ok(/Distances aren.t available[^.]*\. Scoring works as normal/i.test(await pg.locator(".hx .holemap-empty").innerText().catch(() => "")), "cup no-map: one discreet line (no distances; scoring works)");
  ok((await pg.locator(".hx-nomap-score .mv-row").count()) === 4, "cup no-map: four-ball fallback (4 balls)");
  // P11 — minus on an UNRECORDED hole records par-1 straight away (hole 8 is a par 4: minus records 3). It used to do nothing.
  { const rows = pg.locator(".hx-nomap-score .mv-row");
    let idx = -1; for (let i = 0; i < await rows.count(); i++) if (await rows.nth(i).locator(".mv-num.empty:not([disabled])").count()) { idx = i; break; }
    const row = rows.nth(Math.max(0, idx)), had = idx >= 0; // pinned by index: once scored it no longer matches ".empty"
    if (had) { await row.locator("button[aria-label$='score down']").click();
      let v = ""; for (let i = 0; i < 40 && !/^\d+$/.test(v); i++) { await pg.waitForTimeout(100); v = ((((await row.locator(".mv-num").innerText().catch(() => "")) || "").match(/^\s*(\d+)/) || [])[1]) || ""; }
      ok(v === "3", `cup no-map: minus on an unrecorded par 4 records 3 (got "${v}")`); }
    else ok(false, `cup no-map: an editable unrecorded ball exists to test minus (rows: ${JSON.stringify(await pg.locator(".hx-nomap-score .mv-row").allInnerTexts())})`); }
  await pg.locator(".hx-nomap-score .mv-row").first().locator(".mv-num").click(); await pg.waitForTimeout(300);
  ok(await pg.locator(".score-editor").isVisible().catch(() => false), "cup no-map: tapping a ball opens the shared editor");
  await ctx.close(); log("no-map done");
}
const FINAL = [];
// ---- finalized Cup: players locked out of the card; the commissioner corrects from the SAME editor with a reason ----
{
  const cup = await post("/api/cup/create", CY, /* P10-A: Cy, a non-playing commissioner account, creates and runs it */ { name: "Final Cup", method: "low", teams: { A: { name: "Team USA", color: "#15392a" }, B: { name: "Europe", color: "#1e5fa8" } }, course: { customCard: { reason: "test scorecard" }, name: "Parity GC", where: "", lat: LAT0, lng: LNG0, teeName: "White", holes: card } });
  const C = cup.code, ADM = cup.adminToken; const adm = await cupSock(C); const A = (o) => adm.send({ ...o, token: ADM });
  A({ type: "rosterAdd", reqId: "seed", players: [{ name: "Sam Miller", acctId: SAM.accountId, hcp: 10, team: "A" }, { name: "Bo Larsen", hcp: 10, team: "B" }] });
  await sleep(250); let st = await cupState(C); const ME = "acct_" + SAM.accountId; const BO = st.roster.find((p) => p.name.startsWith("Bo")).id;
  A({ type: "sessionAdd", name: "Singles", format: "singles" }); await sleep(150); st = await cupState(C);
  A({ type: "matchAdd", sessionId: st.sessions[0].id, sideA: [ME], sideB: [BO] }); await sleep(250); st = await cupState(C);
  const mt = st.matches[0];
  for (let h = 0; h < 18; h++) { A({ type: "score", matchId: mt.id, slot: ME, hole: h, value: h < 2 ? 3 : 4 }); A({ type: "score", matchId: mt.id, slot: BO, hole: h, value: 4 }); }
  await sleep(600); A({ type: "cupFinalize", reason: "All matches in" }); await sleep(300);
  ok(!!(await cupState(C)).finalizedAt, "finalized cup: setup finalized through the admin socket");
  adm.ws.close();
  const openFinal = async (asAdmin) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true });
    await blockProduction(ctx); // the production site is never contacted from a test: HTTP and the live-socket fallback (ux/p12_netguard.mjs)
    await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps/, (r) => r.abort());
    await ctx.route(/\/api\/holemap/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(holemap) }));
    await ctx.route(/\/api\/weather/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"ok":false}' }));
    await ctx.addInitScript(([c, tok, acc]) => { if (sessionStorage.getItem("__init")) return; sessionStorage.setItem("__init", "1"); localStorage.setItem("gs:account", JSON.stringify(acc)); if (tok) localStorage.setItem("gs:cup:" + c + ":token", tok); }, [C, asAdmin ? ADM : "", asAdmin ? accOf(CY, "Cy Moreau", "parcy") : accOf(SAM, "Sam Miller", "parsam")]);
    const pg = await ctx.newPage(); pg.setDefaultTimeout(6000);
    const errs = []; pg.on("pageerror", (e) => errs.push(String(e).slice(0, 160)));
    await pg.goto(`${base}/#/cup/${C}`, { waitUntil: "domcontentloaded", timeout: 20000 }); await pg.waitForTimeout(1200);
    await pg.locator(".cuph-matches .cx-match, .cx-match").first().click().catch(() => {}); await pg.waitForTimeout(700);
    await pg.locator(".oc-nav button", { hasText: "Scorecard" }).click().catch(() => {}); await pg.waitForTimeout(400);
    return { ctx, pg, errs };
  };
  { // Sam (a player in the match) — the finalized card is locked
    const { ctx, pg, errs } = await openFinal(false);
    ok(/Finalized/i.test(await pg.locator(".mv-cardnote").innerText().catch(() => "")), "finalized cup: the player's card says it is locked");
    ok((await pg.locator(".scard-tap").count()) === 0, "finalized cup: no editable cells for a player");
    ok(errs.length === 0, `finalized cup (player): no page errors (${errs.join("|")})`);
    await ctx.close();
  }
  { // the commissioner corrects Sam's hole 3 with a reason; the audit trail records it
    const { ctx, pg, errs } = await openFinal(true);
    ok(/reason/i.test(await pg.locator(".mv-cardnote").innerText().catch(() => "")), "finalized cup: commissioner sees 'corrections need a reason'");
    await pg.locator(".scard-nine").nth(0).locator("tbody tr.scard-prow").nth(0).locator(".scard-tap").nth(2).click(); await pg.waitForTimeout(300);
    const ed = pg.locator(".score-editor");
    ok(await ed.locator(".se-reason input").isVisible().catch(() => false), "finalized cup: the shared editor asks for a correction reason");
    await ed.getByRole("button", { name: "set score 6" }).click(); await pg.waitForTimeout(500);
    ok((await cupState(C)).matches[0].scores[ME][2] === 4, "finalized cup: no reason → nothing sent (score unchanged)");
    ok(/reason/i.test(await ed.innerText()), "finalized cup: the editor explains a reason is needed");
    await ed.locator(".se-reason input").fill("Card signed with 6 on 3"); await ed.getByRole("button", { name: "set score 6" }).click(); await pg.waitForTimeout(800);
    const fs = await cupState(C);
    ok(fs.matches[0].scores[ME][2] === 6, "finalized cup: the commissioner's correction lands on the server");
    ok((fs.audit || []).some((a) => a.reason === "Card signed with 6 on 3" && a.to === 6 && a.from === 4), "finalized cup: correction is audited with its reason");
    if (SHOT) FINAL.push({ cap: "Finalized Cup · commissioner correction", png: await pg.screenshot({ type: "png" }) });
    ok(errs.length === 0, `finalized cup (commissioner): no page errors (${errs.join("|")})`);
    await ctx.close();
  }
  log("finalized done");
}
const HIST = [];
// ---- historical entry: the SAME editor (strokes, putts, fairway) from the past-round card ----
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true });
  await blockProduction(ctx); // the production site is never contacted from a test: HTTP and the live-socket fallback (ux/p12_netguard.mjs)
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps/, (r) => r.abort());
  const pg = await ctx.newPage(); pg.setDefaultTimeout(6000);
  const errs = []; pg.on("pageerror", (e) => errs.push(String(e).slice(0, 160)));
  await pg.goto(`${base}/#/import`, { waitUntil: "load", timeout: 20000 }); await pg.waitForTimeout(800);
  await pg.getByText("Enter it by hand").first().click(); await pg.waitForTimeout(500);
  ok(await pg.locator(".ihe-holebyhole").isVisible().catch(() => false), "historical: 'Enter hole by hole — strokes, putts & fairway' offered on the entry card");
  if (SHOT) HIST.push({ cap: "Historical entry · card", png: await pg.screenshot({ type: "png" }) });
  await pg.locator(".ihe-holebyhole").click(); await pg.waitForTimeout(300);
  const ed = pg.locator(".score-editor");
  ok(await ed.isVisible().catch(() => false), "historical: hole-by-hole opens the shared editor");
  ok(/Hole\s*1\b/i.test((await ed.locator(".se-hole").innerText().catch(() => "")).replace(/\n/g, " ")), "historical: editor starts on hole 1");
  ok((await ed.locator(".sp-dot").count()) === 0, "historical: no live-sync dot on local-only entry");
  await ed.getByRole("button", { name: "set score 5" }).click(); await pg.waitForTimeout(100);
  await ed.getByRole("button", { name: "2 putts" }).click(); await pg.waitForTimeout(100);
  if (await ed.locator(".se-fw").count()) await ed.locator('.se-fw button[aria-label="fairway hit"]').click();
  ok(/Kept on this page/.test(await ed.locator(".se-save, .se-note, .se-foot").first().innerText().catch(() => "") + await ed.innerText()), "historical: honest local-save note");
  if (SHOT) HIST.push({ cap: "Historical entry · hole-by-hole editor", png: await pg.screenshot({ type: "png" }) });
  await ed.locator(".se-next").click(); await pg.waitForTimeout(250);
  ok(/Hole\s*2\b/i.test((await ed.locator(".se-hole").innerText().catch(() => "")).replace(/\n/g, " ")), "historical: Save & next moves to hole 2");
  await ed.locator(".cell-done").click(); await pg.waitForTimeout(250);
  const c1 = await pg.locator(".scard[data-editable=\"1\"] .scard-cell input").first().inputValue().catch(() => "");
  ok(c1 === "5", `historical: hole 1 strokes land on the card ("${c1}")`);
  ok(errs.length === 0, `historical: no page errors (${errs.join("|")})`);
  await ctx.close(); log("historical done");
}
// ---- identical positions across formats (same component, same places) ----
const near = (a, b, t = 3) => Math.abs(a - b) <= t;
for (const f of ["outing", "tournament", "singles", "fourball", "foursomes"]) {
  const e = geom.everyday, c = geom[f]; if (!c) { ok(false, `position parity ${f}: geometry`); continue; }
  ok(e.panel && c.panel && near(e.panel.x - e.canvas.x, c.panel.x - c.canvas.x) && near(e.panel.y - e.canvas.y, c.panel.y - c.canvas.y - c.line), `position parity ${f}: distance/club panel upper-left`);
  if (c.dock) ok(e.dock && near(e.dock.x - e.canvas.x, c.dock.x - c.canvas.x) && near((e.canvas.y + e.canvas.height) - (e.dock.y + e.dock.height), (c.canvas.y + c.canvas.height) - (c.dock.y + c.dock.height)), `position parity ${f}: score dock bottom, full width`);
  ok(e.top && c.top && near(e.top.y - e.canvas.y, c.top.y - c.canvas.y) && near(e.top.height, c.top.height - c.line), `position parity ${f}: hole header top`);
  ok(e.gear && c.gear && near(e.gear.y - e.canvas.y, c.gear.y - c.canvas.y), `position parity ${f}: gear top-right`);
  ok(e.attrib && c.attrib && near((e.canvas.y + e.canvas.height) - (e.attrib.y + e.attrib.height), (c.canvas.y + c.canvas.height) - (c.attrib.y + c.attrib.height)), `position parity ${f}: attribution band bottom`);
}
// ---- no horizontal scroll: 375 / 390 / 820 / 1280 x Signature / Daylight / Battery (hole view) ----
for (const w of [375, 390, 820, 1280]) for (const ap of ["coastal", "apex", "lowpower"]) {
  for (const kind of ["everyday", "cup"]) {
    const { ctx, pg, errs } = await open(kind, { width: w, height: w < 800 ? 812 : 900, appearance: ap, format: "singles" });
    ok(await noHScroll(pg), `no horizontal scroll: ${kind} ${w}px ${ap}`);
    const hb = await box(pg, ".glmap-top"); const gb = await box(pg, ".glmap-gear");
    ok(hb && gb && !inter(hb, gb), `hole header clear of gear: ${kind} ${w}px ${ap}`);
    ok(errs.length === 0, `no page errors: ${kind} ${w}px ${ap}`);
    const dk = await box(pg, ".glmap-dock"); const lastBtn = await pg.locator(".glmap-dock .gdk-row button").last().boundingBox().catch(() => null);
    ok(!dk || (lastBtn && lastBtn.x + lastBtn.width <= dk.x + dk.width - 4), `dock controls not clipped: ${kind} ${w}px ${ap}`);
    await ctx.close();
  }
}
log("viewport sweep done");
// OWNER-4 — fill sweep: every format at iPhone SE / 14 / Pro Max, tablet and desktop: the playing view is exactly
// the viewport (no dead band, no stray gaps) and nothing has a cut-off ring.
for (const [w, h] of [[375, 667], [390, 844], [430, 932], [820, 1180], [1280, 860]]) {
  for (const [kind, format] of [["everyday"], ["outing"], ["tournament"], ["cup", "singles"], ["cup", "fourball"], ["cup", "foursomes"]]) {
    const L = `fill ${kind}${format ? " " + format : ""} ${w}x${h}`;
    const { ctx, pg, errs } = await open(kind, { width: w, height: h, ...(format ? { format } : {}) });
    await fillCheck(L, pg);
    ok(await noHScroll(pg), `${L}: no horizontal scroll`);
    ok(errs.length === 0, `${L}: no page errors (${errs.join("|")})`);
    await ctx.close();
  }
}
log("fill sweep done");

// ---- screenshots ----
async function grab(kind, opts, action) {
  const o = await open(kind, opts);
  if (action) await action(o.pg);
  const png = await o.pg.screenshot({ type: "png" }); await o.ctx.close(); return png;
}
async function sideBySide(file, width, height, appearance, panes) {
  const ctx = await browser.newContext({ viewport: { width: width * panes.length + 24 * (panes.length - 1), height: height + 40 }, deviceScaleFactor: 1 });
  await blockProduction(ctx); // the production site is never contacted from a test: HTTP and the live-socket fallback (ux/p12_netguard.mjs)
  const pg = await ctx.newPage();
  const bg = appearance === "coastal" ? "#e9e7dc" : "#0b1510", fg = appearance === "coastal" ? "#102a21" : "#eef3ee";
  await pg.setContent(`<html><body style="margin:0;background:${bg};color:${fg};font:700 13px system-ui;display:flex;gap:24px">${panes.map((p) => `<figure style="margin:0"><figcaption style="height:40px;line-height:40px;padding-left:8px">${p.cap}</figcaption><img src="data:image/png;base64,${p.png.toString("base64")}"></figure>`).join("")}</body></html>`);
  await pg.screenshot({ path: file, type: file.endsWith(".jpg") ? "jpeg" : "png", ...(file.endsWith(".jpg") ? { quality: 80 } : {}) });
  await ctx.close();
}

// ======================= WS-A2 — physical readiness of the shared personal hole experience =======================
const HOLE2 = evidenceDir(ROOT, "hole2"); mkdirSync(HOLE2, { recursive: true });
// (1) Totals-card rows are >=44x44 one-tap targets whose hit zones don't overlap: every sampled point across a
// row's box resolves (elementFromPoint) to that row, and no two rows' boxes intersect.
async function hitTargets(label, pg) {
  const r = await pg.evaluate(() => {
    const rows = [...document.querySelectorAll(".glmap-tot .gmt-row.tap")];
    return rows.map((el, i) => {
      const b = el.getBoundingClientRect(); let miss = 0, n = 0;
      for (let fx = 0.04; fx <= 0.97; fx += 0.155) for (let fy = 0.06; fy <= 0.95; fy += 0.17) {
        n++; const hit = document.elementFromPoint(b.left + b.width * fx, b.top + b.height * fy);
        if (!hit || hit.closest(".gmt-row") !== el) miss++;
      }
      const overlap = rows.some((o, j) => { if (j === i) return false; const c = o.getBoundingClientRect(); return b.left < c.right - 0.5 && c.left < b.right - 0.5 && b.top < c.bottom - 0.5 && c.top < b.bottom - 0.5; });
      return { w: b.width, h: b.height, miss, n, overlap, inView: b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight };
    });
  });
  ok(r.length > 0, `${label}: totals card rows present`);
  r.forEach((x, i) => ok(x.w >= 44 && x.h >= 44 && x.miss === 0 && !x.overlap && x.inView, `${label}: row ${i + 1} is a >=44x44 hit target with its own zone (${Math.round(x.w)}x${Math.round(x.h)}, misses ${x.miss}/${x.n}, overlap ${x.overlap}, in view ${x.inView})`));
  return r;
}
// Overlays on the map never cover each other, stay inside the map, and the full attribution is shown.
async function overlaysClear(label, pg, sa = { l: 0, r: 0 }) {
  const m = await pg.evaluate(() => {
    const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom }; };
    const at = document.querySelector(".glmap-attrib");
    return { cv: r(".glmap-canvas"), panel: r(".glmap-panel"), tot: r(".glmap-tot"), dock: r(".glmap-dock"), top: r(".glmap-top"), gear: r(".glmap-gear"), attrib: r(".glmap-attrib"), vw: document.documentElement.clientWidth,
      attFull: !!at && at.scrollWidth <= at.clientWidth + 1 };
  });
  const names = ["panel", "tot", "dock", "top", "gear"].filter((k) => m[k]);
  const hit = (a, b) => a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;
  for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) ok(!hit(m[names[i]], m[names[j]]), `${label}: ${names[i]} and ${names[j]} don't overlap`);
  for (const k of names) ok(m[k].t >= m.cv.t - 0.5 && m[k].b <= m.cv.b + 0.5 && !hit(m[k], m.attrib) && m[k].l >= Math.max(m.cv.l, 0) + sa.l - 0.5 && m[k].r <= Math.min(m.cv.r, m.vw) - sa.r + 0.5, `${label}: ${k} inside the map, clear of the attribution and of the side safe areas`);
  ok(m.attFull, `${label}: the full map attribution is visible (not truncated)`);
}
const SA = (pg, { t = 0, r = 0, b = 0, l = 0 }) => pg.addStyleTag({ content: `html:root{--sa-t:${t}px;--sa-r:${r}px;--sa-b:${b}px;--sa-l:${l}px}` });

// (1)+(2) Cup four-ball at 375x667: all four balls usable, identity visible, no accidental switch while saving.
{
  const L = "WS-A2 cup fourball 375x667"; const K = CUPS.fourball;
  const { ctx, pg, errs } = await open("cup", { width: 375, height: 667, format: "fourball", hole: 10 });
  await hitTargets(L, pg);
  const tot = await box(pg, ".glmap-tot");
  ok(tot && tot.width <= 140 && tot.height <= 110, `${L}: the 2-column totals card stays compact (${tot && Math.round(tot.width)}x${tot && Math.round(tot.height)})`);
  const rows = pg.locator(".glmap-tot .gmt-row.tap");
  const names = (await rows.allInnerTexts()).map((t) => t.split(/\s+/)[0]);
  ok(names.join(",") === "You,Alex,Bo,Cy", `${L}: my side on the top row, the other side below (${names.join(",")})`);
  for (let i = 0; i < 4; i++) {
    await rows.nth(i).click(); await pg.waitForTimeout(150);
    const who = ((await pg.locator(".gdk-scoregrp .gdk-lbl").textContent()) || "").trim();
    ok((await rows.nth(i).getAttribute("aria-pressed")) === "true" && who === names[i], `${L}: tapping ${names[i]} selects it and the dock names it ("${who}")`);
    ok((await pg.locator(".gdk-scoregrp").getAttribute("aria-label")) === (i === 0 ? "Score for you" : `Score for ${["", "Alex Reed", "Bo Larsen", "Cy Moreau"][i]}`), `${L}: the dock's score group is labelled for ${names[i]}`);
  }
  await ctx.close();
}
{
  // (2) A scoring op is in flight (its ack withheld): one tap on another row does NOT switch the golfer; the dock
  // says why; a deliberate second tap switches (never a dead lock when an ack is lost).
  const L = "WS-A2 cup fourball pending"; const K = CUPS.fourball;
  const { ctx, pg, errs } = await open("cup", { width: 375, height: 667, format: "fourball", hole: 10, dropAcks: true });
  const rows = pg.locator(".glmap-tot .gmt-row.tap");
  await rows.nth(3).waitFor({ timeout: 20000 }).catch(() => {});
  ok((await rows.nth(0).getAttribute("aria-pressed")) === "true", `${L}: the viewer's ball is selected`);
  await pg.click(".glmap-dock .gdk-num"); await pg.waitForTimeout(400);
  if ((await rows.count()) < 4) { await pg.screenshot({ path: join(tmpdir(), "_ws_a2_pending_fail.png") }); log(L, "rows after tap:", await rows.count(), await pg.evaluate(() => location.hash)); }
  ok((await pg.locator(".glmap-tot .gmt-row.tap.locked").count()) === 3 && /Saving$/.test(await rows.nth(2).getAttribute("aria-label")), `${L}: the other rows are marked busy (and announced "Saving") while the save is in flight`);
  await rows.nth(2).click(); await pg.waitForTimeout(200);
  const cap = (await pg.locator(".gdk-cap").innerText().catch(() => "")).trim();
  ok((await rows.nth(0).getAttribute("aria-pressed")) === "true" && (await rows.nth(2).getAttribute("aria-pressed")) === "false", `${L}: a single tap on Bo does NOT switch the golfer while saving`);
  ok(/Saving your score · tap Bo again to switch/.test(cap), `${L}: the dock explains it ("${cap}")`);
  ok(((await pg.locator(".gdk-scoregrp .gdk-lbl").textContent()) || "").trim() === "You", `${L}: the dock still names You`);
  ok((await cupState(K.C)).matches[0].scores[K.ME]?.[9] === 4, `${L}: the par went to the viewer's ball`);
  await rows.nth(2).click(); await pg.waitForTimeout(200);
  ok((await rows.nth(2).getAttribute("aria-pressed")) === "true" && ((await pg.locator(".gdk-scoregrp .gdk-lbl").textContent()) || "").trim() === "Bo", `${L}: a deliberate second tap switches to Bo`);
  // Selected-golfer identity survives the Hole -> Scorecard -> Hole round trip.
  await pg.locator(".oc-nav button", { hasText: "Scorecard" }).click(); await pg.waitForTimeout(300);
  await pg.locator(".oc-nav button", { hasText: "Hole" }).click(); await pg.waitForSelector(".glmap-tot", { timeout: 20000 }); await framed(pg); await pg.waitForTimeout(300);
  ok((await pg.locator(".glmap-tot .gmt-row.tap").nth(2).getAttribute("aria-pressed")) === "true" && ((await pg.locator(".gdk-scoregrp .gdk-lbl").textContent()) || "").trim() === "Bo", `${L}: the selected golfer (Bo) is kept after visiting the Scorecard tab`);
  if (SHOT) await pg.screenshot({ path: join(tmpdir(), "_ws_a2_fourball_sel.png") });
  await overlaysClear(L, pg);
  ok(errs.length === 0, `${L}: no page errors (${errs.join("|")})`);
  await ctx.close(); log(L, "done");
}
for (const format of ["singles", "foursomes"]) {
  const { ctx, pg } = await open("cup", { width: 375, height: 667, format, hole: 11 });
  await hitTargets(`WS-A2 cup ${format} 375x667`, pg);
  await ctx.close();
}
// (3) Safe areas, rotation, toolbar, keyboard, small screens.
const FORMS = [["everyday"], ["league"], ["outing"], ["tournament"], ["cup", "singles"], ["cup", "fourball"], ["cup", "foursomes"]];
for (const [w, h] of [[320, 568], [844, 390], [667, 375], [932, 430]]) {
  for (const [kind, format] of FORMS) {
    const L = `WS-A2 fill ${kind}${format ? " " + format : ""} ${w}x${h}`;
    const { ctx, pg, errs } = await open(kind, { width: w, height: h, ...(format ? { format } : {}) });
    await fillCheck(L, pg, { minMap: h < 400 ? 180 : h < 500 ? 200 : 280 });
    await overlaysClear(L, pg);
    if (kind === "cup" && format !== "foursomes") await hitTargets(L, pg);
    ok(await noHScroll(pg), `${L}: no horizontal scroll`);
    ok(errs.length === 0, `${L}: no page errors (${errs.join("|")})`);
    await ctx.close();
  }
}
// Injected iPhone safe-area insets (Chromium reports 0 for env(): the CSS reads --sa-* which default to env()).
for (const [kind, format] of [["everyday"], ["cup", "fourball"]]) {
  const P = { t: 47, r: 0, b: 34, l: 0 }, LS = { t: 0, r: 47, b: 21, l: 47 };
  { // portrait, standalone-like: status bar + home indicator
    const L = `WS-A2 safe-area portrait ${kind}${format ? " " + format : ""} 390x844`;
    const { ctx, pg } = await open(kind, { width: 390, height: 844, ...(format ? { format } : {}) });
    await SA(pg, P); await pg.waitForTimeout(400);
    const m = await pg.evaluate(() => { const q = (s) => document.querySelector(s)?.getBoundingClientRect(); const hd = q(".oc-head .mark"); return { nav: q(".oc-nav")?.bottom, navT: q(".oc-nav")?.top, hdTop: hd?.top ?? -1, dockB: q(".glmap-dock")?.bottom, attB: q(".glmap-attrib")?.bottom, attPadB: parseFloat(getComputedStyle(document.querySelector(".glmap-attrib")).paddingBottom), navPadB: document.querySelector("nav.tabs") ? parseFloat(getComputedStyle(document.querySelector("nav.tabs")).paddingBottom) : null }; });
    ok(m.hdTop >= 47, `${L}: the header clears the status bar / Dynamic Island (top ${Math.round(m.hdTop)} >= 47)`);
    ok(m.nav <= 844 - 34 + 1 && m.attB <= 844 - 34 + 1 && m.dockB <= m.navT + 0.5, `${L}: navigation and attribution clear the home indicator, the score bar above them (nav ${Math.round(m.nav)}, attribution ${Math.round(m.attB)}, score bar ${Math.round(m.dockB)})`); // P16 B-2: they float, so they are placed clear of it instead of padded
    await fillCheck(L, pg); await overlaysClear(L, pg);
    await ctx.close();
  }
  { // landscape: notch on the left or right + home indicator
    const L = `WS-A2 safe-area landscape ${kind}${format ? " " + format : ""} 844x390`;
    const { ctx, pg } = await open(kind, { width: 844, height: 390, ...(format ? { format } : {}) });
    await SA(pg, LS); await pg.waitForTimeout(400);
    const cv = await box(pg, ".glmap-canvas");
    ok(cv && cv.x <= 0.5 && cv.x + cv.width >= 843.5, `${L}: the map stays full-bleed under the notch`);
    await fillCheck(L, pg, { minMap: 200 }); await overlaysClear(L, pg, { l: 47, r: 47 });
    if (kind === "cup") await hitTargets(L, pg);
    if (SHOT) await pg.screenshot({ path: join(tmpdir(), `_ws_a2_sa_${kind}.png`) });
    await ctx.close();
  }
}
// Rotation + browser toolbar show/hide mid-session: the frame follows 100dvh every time, the dock and attribution
// stay on screen, no dead band appears and the score target survives.
for (const [kind, format] of [["everyday"], ["cup", "fourball"]]) {
  const L = `WS-A2 resize ${kind}${format ? " " + format : ""}`;
  const { ctx, pg, errs } = await open(kind, { width: 390, height: 844, ...(format ? { format } : {}) });
  if (kind === "cup") { await pg.locator(".glmap-tot .gmt-row.tap").nth(1).click(); await pg.waitForTimeout(200); }
  for (const [w, h, tag] of [[390, 760, "toolbar shown"], [390, 844, "toolbar hidden"], [844, 390, "landscape"], [390, 844, "back to portrait"], [320, 568, "small screen"], [390, 844, "restored"]]) {
    await pg.setViewportSize({ width: w, height: h }); await pg.waitForTimeout(500);
    await fillCheck(`${L} ${tag} ${w}x${h}`, pg, { minMap: h < 500 ? 200 : 280 });
    await overlaysClear(`${L} ${tag} ${w}x${h}`, pg);
  }
  if (kind === "cup") ok((await pg.locator(".glmap-tot .gmt-row.tap").nth(1).getAttribute("aria-pressed")) === "true", `${L}: the selected golfer is unchanged after rotating and resizing`);
  ok(errs.length === 0, `${L}: no page errors (${errs.join("|")})`);
  await ctx.close();
}
// On-screen keyboard: typing in an input opened over the hole view (outing contest sheet, group chat). The input
// keeps focus while typing; the keyboard is emulated by shrinking the viewport; after dismissal nothing is left
// scrolled and the playing view fills the screen again. Focus returns to the control that opened the sheet.
{
  const L = "WS-A2 keyboard outing contest";
  const { ctx, pg, errs } = await open("outing", { width: 390, height: 844, hole: 9 });
  await pg.locator(".glmap-gearbtn").click(); await pg.waitForTimeout(150);
  await pg.locator(".glmap-menu button", { hasText: /Long drive|Closest to the pin/ }).click(); await pg.waitForTimeout(200);
  await pg.locator(".contest-sheet .contest-in").click();
  await pg.setViewportSize({ width: 390, height: 844 - 336 }); await pg.waitForTimeout(300);   // keyboard up
  await pg.keyboard.type("265", { delay: 60 });
  const st = await pg.evaluate(() => ({ v: document.querySelector(".contest-in")?.value, f: document.activeElement?.classList.contains("contest-in") }));
  ok(st.v === "265" && st.f, `${L}: typing keeps focus in the field (value "${st.v}", focused ${st.f})`);
  const sh = await box(pg, ".contest-sheet");
  ok(sh && sh.y >= 0 && sh.y + sh.height <= 844 - 336 + 1, `${L}: the sheet stays above the keyboard`);
  // iOS can leave the layout viewport scrolled after the keyboard closes: simulate the stray offset.
  await pg.evaluate(() => { const f = document.querySelector(".frame"); f.scrollTop = 120; document.querySelector(".gs").scrollTop = 60; });
  await pg.locator(".contest-sheet .contest-x").click(); await pg.waitForTimeout(100);
  await pg.setViewportSize({ width: 390, height: 844 }); await pg.waitForTimeout(600);  // keyboard down
  const sc = await pg.evaluate(() => ({ w: scrollY, f: document.querySelector(".frame").scrollTop, g: document.querySelector(".gs").scrollTop, a: document.activeElement?.className || "" }));
  ok(sc.w === 0 && sc.f === 0 && sc.g === 0, `${L}: no stray scroll offset after the keyboard closes (window ${sc.w}, frame ${sc.f}, shell ${sc.g})`);
  ok(/glmap-gearbtn/.test(sc.a), `${L}: closing the sheet returns focus to the gear button that opened it ("${sc.a}")`);
  await fillCheck(L + " after", pg);
  ok(errs.length === 0, `${L}: no page errors (${errs.join("|")})`);
  await ctx.close();
}
{
  const L = "WS-A2 keyboard chat";
  const { ctx, pg, errs } = await open("everyday", { width: 375, height: 667 });
  await pg.locator(".chatbtn").focus(); await pg.keyboard.press("Enter"); await pg.waitForTimeout(250);
  await pg.locator(".chatinput input").click();
  await pg.setViewportSize({ width: 375, height: 667 - 300 }); await pg.waitForTimeout(300);
  await pg.keyboard.type("On the 8th tee", { delay: 20 });
  ok((await pg.locator(".chatinput input").inputValue()) === "On the 8th tee", `${L}: typing works with the keyboard up`);
  await pg.keyboard.press("Enter"); await pg.waitForTimeout(400);
  await pg.locator(".chathead .xbtn").click(); await pg.waitForTimeout(100);
  await pg.setViewportSize({ width: 375, height: 667 }); await pg.waitForTimeout(600);
  const a = await pg.evaluate(() => document.activeElement?.getAttribute("aria-label") || "");
  ok(a === "Group chat", `${L}: closing chat returns focus to the chat button ("${a}")`);
  await fillCheck(L + " after", pg);
  ok(errs.length === 0, `${L}: no page errors (${errs.join("|")})`);
  await ctx.close();
}
// (5) Focus restoration for everything opened from the hole view.
for (const [kind, format] of [["everyday"], ["cup", "singles"]]) {
  const L = `WS-A2 focus ${kind}`;
  const { ctx, pg, errs } = await open(kind, { ...(format ? { format } : {}) });
  const act = () => pg.evaluate(() => { const a = document.activeElement; return a ? (a.getAttribute("aria-label") || a.className || a.tagName) : ""; });
  await pg.locator(".glmap-gearbtn").focus(); await pg.keyboard.press("Enter"); await pg.waitForTimeout(150);
  ok(await pg.locator(".glmap-menu").isVisible(), `${L}: gear menu opens from the keyboard`);
  await pg.locator(".glmap-menu .glmenu-item").focus(); await pg.keyboard.press("Escape"); await pg.waitForTimeout(150);
  ok((await pg.locator(".glmap-menu").count()) === 0 && (await act()) === "Settings", `${L}: Escape closes the menu and focus returns to the gear button ("${await act()}")`);
  await pg.locator(".glmap-gearbtn").click(); await pg.waitForTimeout(150);
  await pg.locator(".glmap-menu button", { hasText: "About distances and shots" }).click(); await pg.waitForTimeout(200);
  await pg.locator(".hx-info-hd button").click(); await pg.waitForTimeout(150);
  ok((await act()) === "Settings", `${L}: closing "About distances and shots" returns focus to the gear button ("${await act()}")`);
  await gpsOn(pg);
  await pg.locator(".glmap-gearbtn").click(); await pg.waitForTimeout(150);
  await pg.locator(".glmap-menu button", { hasText: "Track my shots" }).click(); await pg.waitForTimeout(200);
  await pg.locator('[aria-label="Close Track Shot"]').click(); await pg.waitForTimeout(150);
  ok((await pg.locator(".glmap-shot").count()) === 0 && (await act()) === "Settings", `${L}: closing shot tracking returns focus to the gear button ("${await act()}")`);
  if (kind === "cup") {
    await pg.locator(".oc-nav button", { hasText: "Scorecard" }).click(); await pg.locator(".hx-ms-tap").click(); await pg.waitForTimeout(150); await pg.locator(".hx-ms-tap").click(); await pg.waitForTimeout(150);
    // STATS-CI: the toggle's name is now its visible text + a visually hidden "Show/Hide match details" (axe
    // label-content-name-mismatch), so read the focused element's accessible text rather than its aria-label.
    ok(/match details/.test(await pg.evaluate(() => (document.activeElement && document.activeElement.textContent) || "")), `${L}: the match-details disclosure keeps focus on its toggle`);
  }
  ok(errs.length === 0, `${L}: no page errors (${errs.join("|")})`);
  await ctx.close();
}
// (4) League-linked personal hole journey: entered from the league (league page -> Home -> Resume your round ->
// Scorecard), the SAME shared hole experience, totals card, dock-tap par into the league round (GolfRound DO),
// then "Submit to league" files the card into this week's event (League DO) with that hole's par.
{
  const L = "WS-A2 league";
  const { ctx, pg, errs } = await open("league", { entry: "league" });
  ok(new RegExp(`#/r/${LRC}$`).test(await pg.evaluate(() => location.hash)), `${L}: entered from the league page via Home's "Resume your round" into the league round`);
  geom.league = await auditView(L, pg, errs);
  const tl = geom.league.tot, te = geom.everyday.tot;
  ok(tl && te && Math.abs((tl.x + tl.width) - (te.x + te.width)) <= 2 && Math.abs((tl.y - geom.league.canvas.y) - (te.y - geom.everyday.canvas.y)) <= 2, `${L}: totals card in the same top-right place as everyday`);
  ok(/You/.test(await pg.locator(".glmap-tot").innerText()) && /Alex/.test(await pg.locator(".glmap-tot").innerText()), `${L}: totals card lists the group (you first)`);
  ok((await pg.locator(".gdk-num b.ghost").innerText().catch(() => "")).trim() === "4", `${L}: empty dock shows the par suggestion (4)`);
  await pg.click(".glmap-dock .gdk-num"); await pg.waitForTimeout(900);
  ok((await pg.locator(".score-editor").count()) === 0, `${L}: tapping the dock number records par without opening the editor`);
  const r0 = await get(`/api/round/${LRC}`); const s0 = r0.state || r0;
  ok((s0.scores?.p1?.[8] ?? s0.scores?.p1?.["8"]) === 4, `${L}: par 4 landed in the league round's GolfRound DO (${s0.scores?.p1?.[8] ?? s0.scores?.p1?.["8"]})`);
  await fillCheck(L, pg); await overlaysClear(L, pg);
  if (SHOT) await pg.screenshot({ path: join(tmpdir(), "_ws_a2_league_hole.png") });
  await pg.locator(".oc-nav button", { hasText: "Scorecard" }).click(); await pg.locator(".oc-seg [data-sec=net]").click(); await pg.waitForTimeout(500);
  await pg.locator(".leaguesubmit").click(); await pg.waitForTimeout(200);
  await pg.locator(".sheet .sharebig", { hasText: "Parity League" }).click();
  await pg.waitForSelector("text=/Submitted/", { timeout: 8000 }).catch(() => {});
  const msg = (await pg.locator(".sheet .hint").innerText().catch(() => "")).trim();
  ok(/Submitted — 1 card recorded/.test(msg), `${L}: "Submit to league" files Sam's card ("${msg}")`);
  const ls = await lstate(); const ev = (ls.events || []).find((e) => e.id === LEV.id) || {};
  const res = ev.results?.[ljn.memberId];
  const i8 = res ? res.holeNums.indexOf(8) : -1;
  ok(res && res.roundCode === LRC && res.scores[i8] === 4 && res.complete, `${L}: the league week holds Sam's card from the league round with hole 8 = par 4 (${res ? res.scores[i8] : "none"})`);
  ok(errs.length === 0, `${L}: no page errors (${errs.join("|")})`);
  await ctx.close(); log(L, "done");
}
for (const k of ["league"]) {
  const e = geom.everyday, c = geom[k]; if (!c) { ok(false, `position parity ${k}: geometry`); continue; }
  ok(e.panel && c.panel && near(e.panel.x - e.canvas.x, c.panel.x - c.canvas.x) && near(e.panel.y - e.canvas.y, c.panel.y - c.canvas.y), `position parity ${k}: distance/club panel upper-left`);
  ok(e.dock && c.dock && near(e.dock.x - e.canvas.x, c.dock.x - c.canvas.x), `position parity ${k}: score dock`);
  ok(e.top && c.top && near(e.top.y - e.canvas.y, c.top.y - c.canvas.y), `position parity ${k}: hole header top`);
}
log("WS-A2 done");
if (SHOT) {
  // WS-A2 evidence (docs/review/hole2): everyday · league · Cup four-ball · Cup singles · tournament at iPhone sizes.
  const panes = async (sz) => [
    { cap: `Everyday · ${sz.appearance} · ${sz.width}×${sz.height}`, png: await grab("everyday", sz) },
    { cap: "League round", png: await grab("league", sz) },
    { cap: "Cup four-ball (Nassau)", png: await grab("cup", { ...sz, format: "fourball" }) },
    { cap: "Cup singles", png: await grab("cup", { ...sz, format: "singles" }) },
    { cap: "Tournament", png: await grab("tournament", sz) }];
  for (const [w, h] of [[375, 667], [390, 844], [430, 932], [844, 390], [320, 568]]) for (const ap of (w === 390 ? ["coastal", "apex", "lowpower"] : ["coastal"])) {
    const sz = { width: w, height: h, appearance: ap };
    await sideBySide(join(HOLE2, `hole_${w}x${h}_${ap}.jpg`), w, h, ap, await panes(sz));
    log("hole2 shot", w, h, ap);
  }
  // Score-target identity while saving, and injected safe areas (portrait status bar + home indicator; landscape notch).
  await sideBySide(join(HOLE2, "fourball_select_375x667.jpg"), 375, 667, "coastal", [
    { cap: "Four-ball: You selected", png: await grab("cup", { width: 375, height: 667, format: "fourball", hole: 12 }) },
    { cap: "Bo selected (dock names Bo)", png: await grab("cup", { width: 375, height: 667, format: "fourball", hole: 12 }, async (p) => { await p.locator(".glmap-tot .gmt-row.tap").nth(2).click(); await p.waitForTimeout(200); }) },
    { cap: "Saving: tap Cy again to switch", png: await grab("cup", { width: 375, height: 667, format: "fourball", hole: 12, dropAcks: true }, async (p) => { await p.click(".glmap-dock .gdk-num"); await p.waitForTimeout(300); await p.locator(".glmap-tot .gmt-row.tap").nth(3).click(); await p.waitForTimeout(200); }) }]);
  await sideBySide(join(HOLE2, "safe_area_portrait_390x844.jpg"), 390, 844, "coastal", [
    { cap: "Everyday · insets t47 b34", png: await grab("everyday", {}, async (p) => { await SA(p, { t: 47, b: 34 }); await p.waitForTimeout(400); }) },
    { cap: "Cup four-ball · insets t47 b34", png: await grab("cup", { format: "fourball" }, async (p) => { await SA(p, { t: 47, b: 34 }); await p.waitForTimeout(400); }) }]);
  await sideBySide(join(HOLE2, "safe_area_landscape_844x390.jpg"), 844, 390, "coastal", [
    { cap: "Everyday · landscape insets l47 r47 b21", png: await grab("everyday", { width: 844, height: 390 }, async (p) => { await SA(p, { l: 47, r: 47, b: 21 }); await p.waitForTimeout(400); }) },
    { cap: "Cup four-ball · landscape insets", png: await grab("cup", { width: 844, height: 390, format: "fourball" }, async (p) => { await SA(p, { l: 47, r: 47, b: 21 }); await p.waitForTimeout(400); }) }]);
}
if (SHOT) {
  // OWNER-4 evidence (docs/review/owner4): the playing view at iPhone sizes, every format, three appearances
  for (const [w, h] of [[390, 844], [375, 667], [430, 932]]) for (const ap of (w === 390 ? ["coastal", "apex", "lowpower"] : ["coastal"])) {
    const sz = { width: w, height: h, appearance: ap };
    await sideBySide(join(OWN4, `hole_${w}x${h}_${ap}.jpg`), w, h, ap, [
      { cap: `Everyday · ${ap} · ${w}×${h}`, png: await grab("everyday", sz) },
      { cap: `Cup singles`, png: await grab("cup", { ...sz, format: "singles" }) },
      { cap: `Cup four-ball (Nassau)`, png: await grab("cup", { ...sz, format: "fourball" }) },
      { cap: `Tournament`, png: await grab("tournament", sz) }]);
    log("owner4 shot", w, h, ap);
  }
  for (const [w, h] of [[820, 1180], [1280, 860]]) await sideBySide(join(OWN4, `hole_${w}_signature.jpg`), w, h, "coastal", [
    { cap: `Everyday · ${w}`, png: await grab("everyday", { width: w, height: h }) },
    { cap: `Cup singles · ${w}`, png: await grab("cup", { width: w, height: h, format: "singles" }) }]);
}
if (SHOT && process.env.OWNER3_SHOTS === "1") {
  if (FINAL.length === 1) await sideBySide(join(OWN3, "cup_finalized_correction_390.jpg"), 390, 844, "coastal", FINAL);
  if (HIST.length === 2) await sideBySide(join(OWN3, "historical_entry_390.jpg"), 390, 844, "coastal", HIST);
  const openEd = async (pg) => { await pg.locator(".oc-nav button", { hasText: "Scorecard" }).click().catch(() => {}); await pg.waitForTimeout(400); await pg.locator(".scard-nine").nth(1).locator("tbody tr.scard-prow").nth(0).locator(".scard-tap").nth(0).click().catch(() => {}); await pg.waitForTimeout(400); };
  const openCardEd = (hi, nine = 0) => async (pg) => { await pg.locator(".scard-nine").nth(nine).locator("tbody tr.scard-prow").nth(0).locator(".scard-tap").nth(hi).click().catch(() => {}); await pg.waitForTimeout(400); };
  for (const [w, h] of [[390, 844]]) for (const ap of ["coastal", "apex", "lowpower"]) {
    const sz = { width: w, height: h, appearance: ap };
    await sideBySide(join(OWN3, `hole_${w}_${ap}.jpg`), w, h, ap, [
      { cap: `Everyday · ${ap} · ${w}`, png: await grab("everyday", sz) },
      { cap: `Ryder Cup singles · ${ap} · ${w}`, png: await grab("cup", { ...sz, format: "singles" }) },
      { cap: `Tournament · ${ap} · ${w}`, png: await grab("tournament", sz) }]);
    log("shot hole", w, ap);
  }
  for (const ap of ["coastal", "apex"]) {
    const sz = { width: 390, height: 844, appearance: ap };
    await sideBySide(join(OWN3, `scorecard_390_${ap}.jpg`), 390, 844, ap, [
      { cap: `Everyday Full Card · ${ap}`, png: await grab("everyday", { ...sz, tab: "card" }) },
      { cap: `Ryder Cup Scorecard · ${ap}`, png: await grab("cup", { ...sz, format: "singles", tab: "card" }) },
      { cap: `Tournament Full Card · ${ap}`, png: await grab("tournament", { ...sz, tab: "card" }) }]);
    await sideBySide(join(OWN3, `editor_par4_390_${ap}.jpg`), 390, 844, ap, [
      { cap: `Everyday · editor · par 4`, png: await grab("everyday", { ...sz, hole: 9 }, openEd) },
      { cap: `Ryder Cup · editor · par 4`, png: await grab("cup", { ...sz, format: "singles", hole: 10 }, openEd) },
      { cap: `Tournament · editor · par 4`, png: await grab("tournament", { ...sz, hole: 9 }, openEd) }]);
    await sideBySide(join(OWN3, `editor_par3_390_${ap}.jpg`), 390, 844, ap, [
      { cap: `Everyday · card editor · par 3`, png: await grab("everyday", { ...sz, tab: "card" }, openCardEd(3, 1)) },
      { cap: `Ryder Cup · card editor · par 3`, png: await grab("cup", { ...sz, format: "singles", tab: "card" }, async (pg) => { await pg.locator(".scard-nine").nth(1).locator("tbody tr.scard-prow").nth(0).locator(".scard-tap").nth(3).click().catch(() => {}); await pg.waitForTimeout(400); }) },
      { cap: `Tournament · card editor · par 3`, png: await grab("tournament", { ...sz, tab: "card" }, openCardEd(3)) }]);
    log("shot card/editor", ap);
  }
  await sideBySide(join(OWN3, `readonly_competition_390.jpg`), 390, 844, "coastal", [
    { cap: "Ryder Cup spectator · Scorecard (read only)", png: await grab("cup", { format: "singles", spectator: true, tab: "card" }) },
    { cap: "Ryder Cup spectator · Hole", png: await grab("cup", { format: "singles", spectator: true }) },
    { cap: "Tournament · another group (view only)", png: await grab("tournament", {}, async (pg) => { await pg.locator(".glmap-gearbtn").click(); const pk = pg.locator(".glmap-menu .oc-grp select"), o = await pk.locator("option").evaluateAll((l) => l.find((x) => !/you/i.test(x.textContent))?.value); if (o) await pk.selectOption(o); await pg.waitForTimeout(600); }) }]);
  await sideBySide(join(OWN3, `cup_header_nassau_390.jpg`), 390, 844, "coastal", [
    { cap: "Cup four-ball (Nassau) · header", png: await grab("cup", { format: "fourball" }) },
    { cap: "Nassau segments (tap the status)", png: await grab("cup", { format: "fourball" }, async (pg) => { await pg.locator(".oc-nav button", { hasText: "Scorecard" }).click(); await pg.locator(".hx-ms-tap").click().catch(() => {}); await pg.waitForTimeout(300); }) },
    { cap: "Cup foursomes · team-ball editor", png: await grab("cup", { format: "foursomes" }, openEd) }]);
  for (const [w, h, ap] of [[820, 1180, "coastal"], [1280, 860, "lowpower"]]) {
    await sideBySide(join(OWN3, `hole_${w}_${ap}.jpg`), w, h, ap, [
      { cap: `Everyday · ${ap} · ${w}`, png: await grab("everyday", { width: w, height: h, appearance: ap }) },
      { cap: `Ryder Cup singles · ${ap} · ${w}`, png: await grab("cup", { width: w, height: h, appearance: ap, format: "singles" }) }]);
  }
}
if (SHOT) {
  // the permanent parity screenshots (docs/review/hole), everyday | Cup
  for (const [w, h, ap] of [[390, 844, "coastal"], [390, 844, "apex"], [390, 844, "lowpower"], [820, 1180, "coastal"], [1280, 860, "coastal"]]) {
    await sideBySide(join(SHOTS, `parity_${w}_${ap}.png`), w, h, ap, [
      { cap: `Everyday golf · ${ap} · ${w}px`, png: await grab("everyday", { width: w, height: h, appearance: ap }) },
      { cap: `Ryder Cup singles · ${ap} · ${w}px`, png: await grab("cup", { width: w, height: h, appearance: ap, format: "singles" }) }]);
  }
  log("screenshots done");
}

await browser.close(); server.close(); await mf.dispose();
console.log(`Hole parity: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
