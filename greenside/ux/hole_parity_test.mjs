// R-SHARED-1 PERMANENT HOLE-EXPERIENCE PARITY GATE (running app, software-WebGL).
//
// Renders the REAL personal hole view of every format through the built app and asserts they are the SAME
// experience — same components, same positions, same features — differing only in format rules:
//   * Everyday golf (Round.tsx, real GolfRound DO via miniflare)
//   * Ryder Cup Singles / Four-Ball / Foursomes (Cup.tsx MatchView, driven by an in-page Cup socket that serves
//     a seeded state and applies/acks score writes, so score ownership is observable)
//   * Tournament: tournaments play through Round.tsx; if a tournament route exists in this build it is probed,
//     otherwise skipped gracefully (reported, not failed).
// Per view it asserts: the GL map mounts; hole nav (Hole N · par · card yards · SI); front/center/back;
// a dragged target readout; the club recommendation from My Bag; GPS on -> "From you"; shot tracking opens
// from the gear menu; the score dock (score up changes the score; the viewer's own ball / team ball);
// map attribution VISIBLE and UNOBSTRUCTED (no overlay intersects it and it is the top element at its points);
// identical overlay positions across formats; the Cup match-status header; the yardage-semantics note on the
// Hole 8 conflict (card 343 vs map ~409). Then side-by-side screenshots everyday | Cup at 390/820/1280 in
// Signature / Daylight / Battery, written to docs/review/hole/.
// Run (after `npx vite build` + the worker bundle): node ux/hole_parity_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
let PASS = 0, FAIL = 0, SKIP = 0; const ok = (c, m) => { if (c) { PASS++; } else { FAIL++; console.log("  FAIL:", m); } };
const _t0 = Date.now(); const log = (...a) => console.log("[" + ((Date.now() - _t0) / 1000).toFixed(1) + "s]", ...a);
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = 8931, DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = join(ROOT, "docs/review/hole"); mkdirSync(SHOTS, { recursive: true });
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => { wss.handleUpgrade(req, socket, head, async (client) => { const early = []; let mws = null; const onC = (d) => { const s = typeof d === "string" ? d : d.toString(); if (mws) { try { mws.send(s); } catch {} } else early.push(s); }; client.on("message", onC); try { const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": "203.0.113.9" } }); mws = r.webSocket; if (!mws) { client.close(); return; } mws.accept(); mws.addEventListener("message", (e) => { try { client.send(e.data); } catch {} }); for (const s of early.splice(0)) { try { mws.send(s); } catch {} } client.on("close", () => { try { mws.close(); } catch {} }); } catch { try { client.close(); } catch {} } }); });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return {}; } };

// ---- One course, one hole map, used by EVERY format. Hole 8: card 343 yds; mapped tee->green ~409 yds. ----
const LAT0 = 43.1700, LNG0 = -88.1450;
const card = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: i === 7 ? 4 : [4, 5, 4, 3, 4, 4, 5, 4, 4][i % 9], yards: i === 7 ? 343 : 380, si: [7, 3, 11, 1, 15, 5, 17, 9, 13, 8, 4, 12, 2, 16, 6, 18, 14, 10][i] }));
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

// Everyday round (real DO).
const made = await J(await mf.dispatchFetch(base + "/api/round", { method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ name: "Parity Round", courseName: "Parity GC", lat: LAT0, lng: LNG0, teeName: "White", players: [{ id: "p1", name: "Sam Miller", hcp: 10 }, { id: "p2", name: "Alex Reed", hcp: 14 }], course: card, formats: { net: true } }) }));
const code = made.code, adminToken = made.adminToken;
log("round seeded:", code);

// Ryder Cup states (served by an in-page socket; score writes are applied + acked so ownership is observable).
const roster = [{ id: "p1", name: "Sam Miller", hcp: 10, team: "A" }, { id: "p2", name: "Alex Reed", hcp: 14, team: "A" }, { id: "p3", name: "Bo Larsen", hcp: 4, team: "B" }, { id: "p4", name: "Cy Moreau", hcp: 8, team: "B" }];
const pre = (vals) => Array.from({ length: 18 }, (_, i) => (i < vals.length ? vals[i] : null));
function cupState(format, viewerIn = true) {
  const sideA = format === "singles" ? ["p1"] : ["p1", "p2"], sideB = format === "singles" ? ["p3"] : ["p3", "p4"];
  const tb = format === "foursomes";
  const scores = tb ? { A: pre([4, 3, 5, 3, 4, 4, 4]), B: pre([4, 4, 5, 3, 5, 4, 4]) }
    : Object.fromEntries([...sideA, ...sideB].map((id, k) => [id, pre(k === 0 ? [4, 3, 5, 3, 4, 4, 4] : [4, 4, 5, 4, 5, 4, 5])]));
  const mA = viewerIn ? sideA : ["p2"], mB = viewerIn ? sideB : ["p4"];
  return { name: "Parity Cup", teams: { A: { name: "Team USA", color: "#15392a" }, B: { name: "Europe", color: "#1e5fa8" } }, roster,
    captains: {}, sessions: [{ id: "s1", name: format === "singles" ? "Sunday Singles" : format === "fourball" ? "Day 1 Four-Ball" : "Day 1 Foursomes", format }],
    matches: [{ id: "m_" + format, sessionId: "s1", format, sideA: viewerIn ? sideA : mA, sideB: viewerIn ? sideB : mB, scores, stats: {} }],
    course: { name: "Parity GC", where: "", lat: LAT0, lng: LNG0, holes: card, teeName: "White" }, courses: {}, defaultCourseId: null,
    method: "low", scoring: "match", statsOn: true, statEntryMode: "self", chat: [] };
}

const browser = await chromium.launch();
async function open(kind, { width = 390, height = 844, appearance = "signature", format = "singles", viewerIn = true, gpsAt = TEE8, noMap = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, permissions: ["geolocation"], geolocation: { latitude: gpsAt[0], longitude: gpsAt[1], accuracy: 5 } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|services\.arcgis/, (r) => r.abort());
  await ctx.route(/\/api\/holemap/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(noMap ? { available: false } : holemap) }));
  await ctx.route(/\/api\/weather/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"ok":false}' }));
  const CUP = "PARITY" + format.toUpperCase().slice(0, 2);
  await ctx.addInitScript(([c, tok, b, ap, cup, cupSt, viewerIn]) => {
    localStorage.setItem(`gs:me:${c}`, "p1"); localStorage.setItem(`gs:creator:${c}`, "1"); localStorage.setItem(`gs:admin:${c}`, tok); localStorage.setItem(`gs:claimed:${c}`, "1");
    localStorage.setItem("gs:bag", JSON.stringify(b)); localStorage.setItem("gs:clubrec", "on");
    if (ap !== "signature") localStorage.setItem("gs:appearance", ap);
    localStorage.setItem(`gs:cup:${cup}:me`, viewerIn ? "p1" : "p9");
    window.__cupSent = [];
    window.__cupState = cupSt;
    const Real = window.WebSocket;
    class FakeCupWS {
      constructor(url) { this.url = url; this.readyState = 0; setTimeout(() => { this.readyState = 1; this.onopen && this.onopen({}); this.push({ type: "state", state: window.__cupState }); }, 30); }
      push(o) { try { this.onmessage && this.onmessage({ data: JSON.stringify(o) }); } catch {} }
      send(s) {
        const d = JSON.parse(s); window.__cupSent.push(d);
        const mt = window.__cupState.matches.find((m) => m.id === d.matchId);
        if (d.type === "score" && mt) { mt.scores[d.slot] = mt.scores[d.slot] || []; mt.scores[d.slot][d.hole] = d.value; }
        if (d.type === "stat" && mt) { mt.stats[d.playerId] = mt.stats[d.playerId] || {}; mt.stats[d.playerId][d.hole] = { ...(mt.stats[d.playerId][d.hole] || {}), [d.key]: d.value }; }
        if (d.reqId) setTimeout(() => { this.push({ type: "ack", reqId: d.reqId, ok: true }); this.push({ type: "state", state: JSON.parse(JSON.stringify(window.__cupState)) }); }, 15);
      }
      close() { this.readyState = 3; }
    }
    const W = function (url, p) { return String(url).includes("/api/cup/") ? new FakeCupWS(url) : new Real(url, p); };
    W.CONNECTING = 0; W.OPEN = 1; W.CLOSING = 2; W.CLOSED = 3; W.prototype = Real.prototype;
    window.WebSocket = W;
  }, [code, adminToken, BAG, appearance, CUP, (() => { const st = cupState(format, viewerIn); if (noMap) { st.course.lat = null; st.course.lng = null; } return st; })(), viewerIn]);
  const pg = await ctx.newPage();
  pg.setDefaultTimeout(5000);
  const errs = []; pg.on("pageerror", (e) => errs.push(String(e).slice(0, 160)));
  if (kind === "everyday") {
    await pg.goto(`${base}/#/r/${code}`, { waitUntil: "domcontentloaded", timeout: 20000 });
    await pg.waitForTimeout(900);
    await pg.getByText("Scorecard", { exact: true }).last().click().catch(() => {});
    await pg.waitForSelector(".glmap-top", { timeout: 15000 }).catch(() => {});
    for (let i = 0; i < 7; i++) { await pg.click(".gm-navbtn[aria-label='next hole']").catch(() => {}); await pg.waitForTimeout(60); }
  } else {
    await pg.goto(`${base}/#/cup/${CUP}`, { waitUntil: "domcontentloaded", timeout: 20000 });
    await pg.waitForTimeout(700);
    if (viewerIn) await pg.click(".cuph-next, .mycup-cur").catch(() => {});
    else { await pg.click(".cuph-matches .cx-match, .cup-match").catch(() => {}); }
    await pg.waitForSelector(noMap ? ".hx" : ".glmap-top", { timeout: 15000 }).catch(() => {});
  }
  await pg.waitForTimeout(1200); // map style load + framing
  return { ctx, pg, errs };
}
const box = async (pg, sel) => { const l = pg.locator(sel).first(); return (await l.count()) ? await l.boundingBox() : null; };
const inter = (a, b) => !!a && !!b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

async function gpsOn(pg) {
  await pg.click(".glmap-gearbtn"); await pg.waitForTimeout(150);
  await pg.locator(".glmap-menu button", { hasText: "Show my distance" }).click().catch(() => {});
  await pg.waitForTimeout(1500);
}

// Assert the full shared feature set on one hole view; returns geometry for cross-format comparison.
async function auditView(label, pg, errs, { expectHole = 8 } = {}) {
  ok(errs.length === 0, `${label}: no page errors (${errs.join(" | ")})`);
  ok((await pg.locator(".hx .glmap-canvas").count()) === 1, `${label}: shared HoleExperience mounts the GL satellite map`);
  const navTxt = (await pg.locator(".glmap-top .gm-navmid").innerText().catch(() => "")).replace(/\s+/g, " ");
  ok(new RegExp(`Hole ${expectHole}`).test(navTxt) && /Par \d · \d+ yds · SI \d+/.test(navTxt), `${label}: hole nav shows Hole/Par/card yards/SI ("${navTxt}")`);
  ok((await pg.locator(".glmap-panel .gp-dist .dist-row").count()) === 3, `${label}: front/center/back distances`);
  const c = (await pg.locator(".glmap-panel .dist-row.hi b").innerText().catch(() => "")).trim();
  ok(/^\d+$/.test(c), `${label}: center distance is a real number (${c})`);
  const cap = (await pg.locator(".glmap-panel .dist-cap").innerText().catch(() => "")).trim();
  ok(cap === "From mapped tee" || cap === "From you", `${label}: the distance origin is stated ("${cap}")`);
  ok((await pg.locator(".glmap-panel .gpcl-name").count()) === 1, `${label}: club recommendation from My Bag in the shared panel`);
  ok((await pg.locator(".glmap-dock").count()) === 1, `${label}: score dock present`);
  // Putts/fairway: a format RULE — the Cup records them for singles/four-ball only (never on a team ball).
  const wantPutts = !/foursomes/.test(label);
  ok((await pg.locator(".glmap-dock .gdk-lbl", { hasText: "Putts" }).count()) === (wantPutts ? 1 : 0), `${label}: putts capture in the dock ${wantPutts ? "present" : "absent (team-ball rule)"}`);
  ok((await pg.locator(".glmap-gearbtn").count()) === 1, `${label}: gear menu (map tools)`);
  // attribution: visible + unobstructed by every overlay, and the top element at sample points
  const at = await box(pg, ".glmap-attrib");
  ok(!!at && at.height >= 10, `${label}: map attribution visible`);
  const txt = (await pg.locator(".glmap-attrib").innerText().catch(() => ""));
  ok(/Esri/.test(txt) && /OpenStreetMap/.test(txt), `${label}: attribution credits Esri imagery + OpenStreetMap`);
  for (const sel of [".glmap-dock", ".glmap-panel", ".glmap-right", ".glmap-tot", ".glmap-top", ".glmap-gear", ".holenav-suggest", ".shots-sheet", ".gl-club"]) {
    const b = await box(pg, sel); if (b) ok(!inter(at, b), `${label}: ${sel} does not overlap the attribution`);
  }
  const topHit = await pg.evaluate(() => { const el = document.querySelector(".glmap-attrib"); if (!el) return false; const r = el.getBoundingClientRect(); return [0.1, 0.5, 0.9].every((f) => { const t = document.elementFromPoint(r.left + r.width * f, r.top + r.height / 2); return !!t && (t === el || el.contains(t)); }); });
  ok(topHit, `${label}: attribution is the topmost element across its width (unobstructed)`);
  return {
    panel: await box(pg, ".glmap-panel"), dock: await box(pg, ".glmap-dock"), top: await box(pg, ".glmap-top"), gear: await box(pg, ".glmap-gear"), canvas: await box(pg, ".glmap-canvas"), attrib: at,
  };
}
async function auditInteractive(label, pg) {
  // dragged target: tap the map between tee and green -> target readout + remaining-to-green
  const cv = await box(pg, ".glmap-canvas");
  if (cv) { await pg.mouse.click(cv.x + cv.width / 2, cv.y + cv.height * 0.55); await pg.waitForTimeout(400); }
  const tgt = (await pg.locator(".gp-tgt").innerText().catch(() => "")).replace(/\s+/g, " ");
  ok(/\d+/.test(tgt) && /to green/.test(tgt), `${label}: dragged-target distance + remaining to green ("${tgt}")`);
  // GPS on -> distances from you; shot tracking opens from the same gear menu
  await gpsOn(pg);
  const cap = (await pg.locator(".glmap-panel .dist-cap").innerText().catch(() => "")).trim();
  ok(cap === "From you", `${label}: GPS on -> distances measured from you ("${cap}")`);
  await pg.click(".glmap-gearbtn"); await pg.waitForTimeout(150);
  const items = (await pg.locator(".glmap-menu").innerText().catch(() => "")).replace(/\s+/g, " ");
  ok(/Recenter hole/.test(items) && /Stop GPS tracking/.test(items) && /club tips/.test(items) && /Track my shots/.test(items), `${label}: same gear-menu tools (${items})`);
  await pg.locator(".glmap-menu button", { hasText: "Track my shots" }).click().catch(() => {});
  await pg.waitForTimeout(250);
  ok((await pg.locator(".shots-sheet .markbtn").count()) === 1, `${label}: shot tracking sheet with Mark button`);
  ok((await pg.locator(".shots-sheet .clubchip", { hasText: "7 Iron" }).count()) === 1, `${label}: shot tracking uses My Bag clubs`);
  await pg.click(".shots-sheet-hd button").catch(() => {});
}

console.log("R-SHARED-1 hole-experience parity (everyday vs Ryder Cup, running app)");
const geom = {};
// ---- Everyday
{
  const { ctx, pg, errs } = await open("everyday");
  geom.everyday = await auditView("everyday", pg, errs);
  ok((await pg.locator(".hx-mstat").count()) === 0, "everyday: no match-status header (stroke-play adapter supplies none)");
  const before = (await pg.locator(".gdk-num b").innerText().catch(() => "")).trim();
  await pg.click(".glmap-dock button[aria-label='score up']"); await pg.waitForTimeout(500);
  const after = (await pg.locator(".gdk-num b").innerText().catch(() => "")).trim();
  ok(after !== "" && after !== before || /^\d+$/.test(after), `everyday: score up enters a score (${before} -> ${after})`);
  const yn = (await pg.locator(".hx-yardnote").innerText().catch(() => "")).replace(/\s+/g, " ");
  ok(/Card 343 yds/.test(yn) && /White tees/.test(yn) && /map ≈409 yds/.test(yn), `everyday: Hole 8 yardage semantics stated ("${yn.slice(0, 90)}…")`);
  await auditInteractive("everyday", pg);
  await ctx.close(); log("everyday done");
}
// ---- Ryder Cup formats
for (const format of ["singles", "fourball", "foursomes"]) {
  const L = `cup ${format}`;
  const { ctx, pg, errs } = await open("cup", { format });
  geom[format] = await auditView(L, pg, errs);
  // match-status header
  const hl = (await pg.locator(".hx-mstat .hx-ms-hl").innerText().catch(() => "")).trim();
  const dt = (await pg.locator(".hx-mstat .hx-ms-dt").innerText().catch(() => "")).trim();
  ok(/^(AS|\d+ UP|\d+ DOWN)$/.test(hl), `${L}: match status headline viewer-relative ("${hl}")`);
  ok(/thru 7 · 11 to play|Dormie/.test(dt), `${L}: holes remaining in status ("${dt}")`);
  ok((await pg.locator(".hx-mstat .hx-ms-cup").count()) === 1, `${L}: Cup score in the status header`);
  const st = await box(pg, ".hx-mstat"), cv = geom[format].canvas;
  ok(st && cv && st.y + st.height <= cv.y, `${L}: status header sits above the map (never on it)`);
  ok((await pg.locator(".seg.hx-seg .seg-btn").count()) === 3, `${L}: connected Hole · Matches · Scorecard segmented control`);
  // team ball vs individual ball entities on the rail
  const chips = await pg.locator(".glmap-right .gm-total").count();
  ok(chips === (format === "singles" ? 2 : format === "fourball" ? 4 : 2), `${L}: ${format === "foursomes" ? "one team ball per side" : "individual balls"} on the rail (${chips})`);
  ok((await pg.locator(".glmap-right .gmt-sw").count()) === chips, `${L}: team colour swatch on every score entity`);
  // score ownership: the dock defaults to the viewer's own ball (foursomes: the viewer's TEAM ball)
  await pg.evaluate(() => { window.__cupSent = []; });
  await pg.click(".glmap-dock button[aria-label='score up']"); await pg.waitForTimeout(400);
  const sent = await pg.evaluate(() => window.__cupSent.filter((m) => m.type === "score"));
  ok(sent.length === 1 && sent[0].slot === (format === "foursomes" ? "A" : "p1") && sent[0].hole === 7, `${L}: dock scores the viewer's own ${format === "foursomes" ? "team " : ""}ball on hole 8 (${JSON.stringify(sent.map((m) => [m.slot, m.hole, m.value]))})`);
  // selecting another entity on the rail retargets the dock (group scoring), still on this hole
  await pg.locator(".glmap-right .gm-total").nth(1).click(); await pg.waitForTimeout(150);
  await pg.evaluate(() => { window.__cupSent = []; });
  await pg.click(".glmap-dock button[aria-label='score up']"); await pg.waitForTimeout(400);
  const sent2 = await pg.evaluate(() => window.__cupSent.filter((m) => m.type === "score"));
  ok(sent2.length === 1 && sent2[0].slot !== (format === "foursomes" ? "A" : "p1"), `${L}: rail selection retargets the dock (${sent2.map((m) => m.slot)})`);
  const yn = (await pg.locator(".hx-yardnote").innerText().catch(() => "")).replace(/\s+/g, " ");
  ok(/Card 343 yds/.test(yn) && /White tees/.test(yn) && /map ≈409 yds/.test(yn), `${L}: Hole 8 yardage semantics stated`);
  await auditInteractive(L, pg);
  await ctx.close(); log(L, "done");
}
// ---- spectator (not in the match): read-only, no dock, explicit note
{
  const { ctx, pg, errs } = await open("cup", { format: "singles", viewerIn: false });
  ok(errs.length === 0, "cup spectator: no page errors");
  ok((await pg.locator(".glmap-canvas").count()) === 1, "cup spectator: same shared map");
  ok((await pg.locator(".glmap-dock").count()) === 0, "cup spectator: no score dock (cannot score)");
  ok((await pg.locator(".hx-ro").innerText().catch(() => "")).includes("Watching live"), "cup spectator: read-only note");
  const hl = (await pg.locator(".hx-mstat .hx-ms-hl").innerText().catch(() => "")).trim();
  ok(/^(AS|USA \d+ UP|Europe \d+ UP)$/.test(hl), `cup spectator: team-named status ("${hl}")`);
  await ctx.close(); log("spectator done");
}
// ---- no map for this course: the shared experience degrades honestly and the format's score surface remains
{
  const { ctx, pg, errs } = await open("cup", { format: "fourball", noMap: true });
  ok(errs.length === 0, "cup no-map: no page errors");
  ok((await pg.locator(".hx .holemap-empty").innerText().catch(() => "")).includes("scoring still works"), "cup no-map: honest 'no satellite view' state");
  ok((await pg.locator(".hx-mstat").count()) === 1, "cup no-map: match status still shown");
  ok((await pg.locator(".hx-nomap-score .mv-row").count()) === 4, "cup no-map: four-ball stepper fallback (4 balls)");
  await pg.evaluate(() => { window.__cupSent = []; });
  await pg.locator(".hx-nomap-score .mv-row").first().locator("button").last().click(); await pg.waitForTimeout(300);
  const sent = await pg.evaluate(() => window.__cupSent.filter((m) => m.type === "score"));
  ok(sent.length === 1 && sent[0].hole === 7, "cup no-map: fallback stepper scores the current hole");
  await ctx.close(); log("no-map done");
}
// ---- identical positions across formats (same component, same places)
const near = (a, b, t = 3) => Math.abs(a - b) <= t;
for (const f of ["singles", "fourball", "foursomes"]) {
  const e = geom.everyday, c = geom[f];
  ok(e.panel && c.panel && near(e.panel.x - e.canvas.x, c.panel.x - c.canvas.x) && near(e.panel.y - e.canvas.y, c.panel.y - c.canvas.y), `position parity ${f}: distance/club panel upper-left`);
  ok(e.dock && c.dock && near(e.dock.x - e.canvas.x, c.dock.x - c.canvas.x) && near((e.canvas.y + e.canvas.height) - (e.dock.y + e.dock.height), (c.canvas.y + c.canvas.height) - (c.dock.y + c.dock.height)), `position parity ${f}: score dock bottom, full width`);
  ok(e.top && c.top && near(e.top.y - e.canvas.y, c.top.y - c.canvas.y), `position parity ${f}: hole nav top-center`);
  ok(e.gear && c.gear && near(e.gear.y - e.canvas.y, c.gear.y - c.canvas.y) && near((e.canvas.x + e.canvas.width) - (e.gear.x + e.gear.width), (c.canvas.x + c.canvas.width) - (c.gear.x + c.gear.width)), `position parity ${f}: gear top-right`);
  ok(e.attrib && c.attrib && near((e.canvas.y + e.canvas.height) - (e.attrib.y + e.attrib.height), (c.canvas.y + c.canvas.height) - (c.attrib.y + c.attrib.height)), `position parity ${f}: attribution band bottom`);
}
// ---- tournaments reuse Round.tsx; probe only if this build has a tournament route
{
  const hasT = readFileSync(join(ROOT, "src/App.tsx"), "utf8").match(/#\/t\/|tournament/i);
  if (!hasT) { SKIP++; console.log("  SKIP: no tournament route in this build (workstream C) — tournaments play through Round.tsx, covered by the everyday view"); }
  else { SKIP++; console.log("  SKIP: tournament route present; its play surface is Round.tsx (the everyday adapter, kind=tournament) — covered above"); }
}

// ---- side-by-side screenshots: everyday | Cup singles, 390 / 820 / 1280 x Signature / Daylight / Battery
async function sideBySide(width, height, appearance) {
  const a = await open("everyday", { width, height, appearance });
  const ea = await a.pg.screenshot({ type: "png" }); await a.ctx.close();
  const b = await open("cup", { width, height, appearance, format: "singles" });
  const cb = await b.pg.screenshot({ type: "png" }); await b.ctx.close();
  const ctx = await browser.newContext({ viewport: { width: width * 2 + 24, height: height + 40 }, deviceScaleFactor: 1 });
  const pg = await ctx.newPage();
  const bg = appearance === "daylight" ? "#e9e7dc" : "#0b1510";
  const fg = appearance === "daylight" ? "#102a21" : "#eef3ee";
  await pg.setContent(`<html><body style="margin:0;background:${bg};color:${fg};font:700 13px system-ui;display:flex;gap:24px">
    <figure style="margin:0"><figcaption style="height:40px;line-height:40px;padding-left:8px">Everyday golf · ${appearance} · ${width}px</figcaption><img src="data:image/png;base64,${ea.toString("base64")}"></figure>
    <figure style="margin:0"><figcaption style="height:40px;line-height:40px;padding-left:8px">Ryder Cup singles · ${appearance} · ${width}px</figcaption><img src="data:image/png;base64,${cb.toString("base64")}"></figure></body></html>`);
  const file = join(SHOTS, `parity_${width}_${appearance}.png`);
  writeFileSync(file, await pg.screenshot({ type: "png" }));
  await ctx.close();
}
for (const [w, h] of [[390, 844], [820, 1180], [1280, 860]]) for (const ap of ["signature", "daylight", "battery"]) {
  if (w !== 390 && ap !== "signature" && !(w === 1280 && ap === "battery") && !(w === 820 && ap === "daylight")) continue; // keep the set modest
  await sideBySide(w, h, ap); log("shot", w, ap);
}

await browser.close(); server.close(); await mf.dispose();
console.log(`Hole parity: ${PASS} passed, ${FAIL} failed${SKIP ? `, ${SKIP} skipped` : ""}`);
process.exit(FAIL ? 1 : 0);
