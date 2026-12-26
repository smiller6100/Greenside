// WS-SV — the putts/strokes FIX WORKFLOW in the running app (SPA + real worker: GolfRound / League / Organization /
// UserProfile DOs), in every journey that edits a hole: everyday round, league filing, tournament round and
// historical entry (the Ryder Cup is in ux/score_ops_integrity_test.mjs §4 / §4b). Asserts authoritative storage.
//   E everyday: lowering strokes below recorded putts is STAGED (never sent) with the fix prompt — set putts / clear
//     putts / keep strokes; a queued strokes change refused by the server (putts arrived meanwhile) shows the same
//     fix as actions; an already-invalid cell (pre-fix data) is flagged "putts exceed strokes — fix" on the card and
//     left out of the card's stats until fixed; a group scorer can't change the golfer's putts (only the strokes)
//   L league: filing a card with putts above strokes is refused with the hole; fixed on the card, it files
//   T tournament: the same staged fix and server-refusal fix on an official tournament card
//   H historical entry: the hole editor stages the fix; a typed grid value below the putts is flagged on the card
//     and Save is blocked with the hole named until fixed
// Screenshots (390x844 signature + daylight, 1280 signature) -> docs/review/scorevalid/.
// Run (after `npx vite build` + the worker bundle): node ux/score_validity_app_test.mjs   (SV_PORT to pin the port)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { evidenceDir } from "./evidence_dir.mjs";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const _t0 = Date.now(); const log = (...a) => console.log("[" + ((Date.now() - _t0) / 1000).toFixed(1) + "s]", ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.SV_PORT), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "scorevalid"); mkdirSync(SHOTS, { recursive: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY", TEST_MODE: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;

const PARS = [4, 5, 4, 3, 4, 4, 5, 4, 4, 4, 5, 4, 3, 4, 4, 5, 4, 4];
const card = PARS.map((par, i) => ({ num: i + 1, par, yards: par === 3 ? 170 : 380, si: i + 1 }));
const WANAKI = { id: "wanaki1", name: "Wanaki Golf Course", where: "Menomonee Falls, WI", lat: 43.17, lng: -88.17,
  holes: card.map((h) => ({ num: h.num, par: h.par, si: h.si, yards: h.yards })),
  tees: [{ name: "White", rating: 70.1, slope: 124, holes: card.map((h) => ({ num: h.num, yards: h.yards })) }], defaultTee: "White" };

// ---- proxy (static SPA + API + WebSocket pass-through, with an offline switch) ----
const INJ = { blockWs: false }; const clients = new Set();
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json" };
const server = createServer(async (req, res) => { try {
  const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
  if (u.pathname === "/api/courses/search") { const q = (u.searchParams.get("q") || "").toLowerCase(); res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ courses: WANAKI.name.toLowerCase().includes(q) ? [{ id: WANAKI.id, name: WANAKI.name, where: WANAKI.where, lat: WANAKI.lat, lng: WANAKI.lng }] : [] })); return; }
  if (u.pathname === "/api/courses/wanaki1") { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(WANAKI)); return; }
  if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; }
  let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p));
} catch (e) { res.statusCode = 500; res.end(String(e)); } });
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => {
  if (INJ.blockWs) { socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, async (client) => {
    clients.add(client); client.on("close", () => clients.delete(client));
    const early = []; let mws = null; client.on("message", (d) => { const s = typeof d === "string" ? d : d.toString(); if (mws) { try { mws.send(s); } catch {} } else early.push(s); });
    try {
      const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": "203.0.113.9" } }); mws = r.webSocket; if (!mws) { client.close(); return; } mws.accept();
      mws.addEventListener("message", (e) => { try { client.send(e.data); } catch {} });
      mws.addEventListener("close", () => { try { client.close(); } catch {} });
      for (const s of early.splice(0)) { try { mws.send(s); } catch {} }
      client.on("close", () => { try { mws.close(); } catch {} });
    } catch { try { client.close(); } catch {} }
  });
});
const killSockets = () => { for (const c of [...clients]) { try { c.terminate(); } catch {} } };
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
// P10-A: leagues and Ryder Cups can only be created by a signed-in GS2 account (server-enforced).
const creatorAcct = async (name = "Creator") => { const d = await (await mf.dispatchFetch(base + "/api/account/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) })).json(); return { id: d.accountId, accountId: d.accountId, secret: d.secret, name }; };
const creatorH = async (name) => { const a = await creatorAcct(name); return { "x-account-id": a.id, "x-account-secret": a.secret }; };
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status }; } };
let ipn = 40; const fip = () => `198.51.100.${(++ipn) % 250 + 1}`;
const post = async (p, b, h = {}) => J(await mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": fip(), ...h }, body: JSON.stringify(b || {}) }));
const get = async (p, h = {}) => J(await mf.dispatchFetch(base + p, { headers: { "cf-connecting-ip": fip(), ...h } }));
async function sock(code) {
  const ws = (await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; ws.accept();
  const inbox = []; ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch {} });
  const waitFor = async (pred, ms = 2000, from = 0) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const h = inbox.slice(from).find(pred); if (h) return h; await sleep(10); } return null; };
  const send = (o) => ws.send(JSON.stringify(o));
  let seq = 0; const op = async (o) => { const x = { opId: "sv-" + Math.random().toString(36).slice(2), scorer: "dev-x", seq: ++seq, basis: o.basis ?? 0, ...o }; const from = inbox.length; send({ type: "op", op: x }); return waitFor((m) => (m.type === "opAck" || m.type === "opConflict") && m.opId === x.opId, 2000, from); };
  const identify = async (pid, extra = {}) => { const from = inbox.length; send({ type: "identify", pid, rid: 1, ...extra }); return waitFor((m) => m.type === "identified", 2000, from); };
  return { ws, inbox, waitFor, send, op, identify, close: () => { try { ws.close(); } catch {} } };
}
// P7: TOUR7 projects GET /api/round for tournament rounds (statistics are staff/group-only); pass the organizer's headers there.
const rstate = async (code, h) => { const r = await get(`/api/round/${code}`, h); return r.state || r; };
const cellRev = (s, k) => s?.cellMeta?.[k]?.rev ?? 0;

const browser = await blockProductionAll(await chromium.launch()); // the production site is never contacted from a test
async function page({ acct = null, init = {}, width = 390 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 1 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|services\.arcgis/, (r) => r.abort());
  await ctx.route(/\/api\/(holemap|weather|geocode)/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"available":false}' }));
  await ctx.addInitScript(([a, extra]) => { if (sessionStorage.getItem("__init")) return; sessionStorage.setItem("__init", "1"); if (a) localStorage.setItem("gs:account", JSON.stringify(a)); for (const [k, v] of Object.entries(extra || {})) localStorage.setItem(k, v); }, [acct, init]);
  const pg = await ctx.newPage(); pg.setDefaultTimeout(6000);
  const errs = []; pg.on("pageerror", (e) => errs.push(String(e).slice(0, 160)));
  return { ctx, pg, errs };
}
async function openCard(pg, code) {
  await pg.goto(`${base}/#/r/${code}`, { waitUntil: "domcontentloaded", timeout: 20000 }); await pg.waitForTimeout(1500);
  await pg.locator("nav.tabs button", { hasText: "Play" }).click().catch(() => {});
  await pg.locator(".seg-btn", { hasText: "Scorecard" }).click().catch(() => {}); await pg.waitForTimeout(700);
}
const ED = ".score-editor";
// A one-golfer card omits the name from the cell label ("Edit Hole 6, 4"), so `who` is optional.
const cellBtn = (pg, h, who) => pg.locator(`button.scard-tap[aria-label^="Edit Hole ${h},${who ? " " + who : ""}"]`).first();
const cellTd = (pg, h, who) => pg.locator(`td:has(> button.scard-tap[aria-label^="Edit Hole ${h},${who ? " " + who : ""}"])`).first();
const chip = (pg, what) => pg.locator(`${ED} .se-op[aria-label^="${what}:"]`).first().getAttribute("data-op").catch(() => null);
const goOffline = async (ctx) => { INJ.blockWs = true; await ctx.setOffline(true); killSockets(); await sleep(600); };
const goOnline = async (ctx) => { INJ.blockWs = false; await ctx.setOffline(false); };
async function shot(pg, name, wide = false) {
  for (const ap of ["coastal", "apex"]) {
    await pg.evaluate((a) => document.documentElement.setAttribute("data-appearance", a), ap); await pg.waitForTimeout(150);
    await pg.screenshot({ path: join(SHOTS, `${name}_${ap}${wide ? "_1280" : ""}.png`) });
  }
  await pg.evaluate(() => document.documentElement.setAttribute("data-appearance", "coastal"));
}
// Small-text contrast of the fix prompt in the current appearance (>= 4.5:1).
const fixContrast = (pg) => pg.evaluate(() => {
  const lum = (c) => { const unit = /^color\(srgb/.test(c); const m = c.replace(/^color\(srgb/, "").match(/[\d.]+/g); if (!m) return 1; const [r, g, b] = m.slice(0, 3).map((x) => { const v = unit ? Number(x) : Number(x) / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const bgOf = (el) => { while (el) { const c = getComputedStyle(el).backgroundColor; if (c && !/rgba\(0, 0, 0, 0\)|transparent/.test(c)) return c; el = el.parentElement; } return "rgb(255,255,255)"; };
  let worst = 99; for (const el of document.querySelectorAll(".se-fix p, .se-fix .sv-lock-note")) { const a = lum(getComputedStyle(el).color), b = lum(bgOf(el)); const r = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); worst = Math.min(worst, r); } return worst;
});
const statsRow = (pg, name) => pg.evaluate((n) => { const t = [...document.querySelectorAll("table")].find((x) => /Round statistics/.test(x.querySelector("caption")?.textContent || "")); const tr = t && [...t.querySelectorAll("tbody tr")].find((r) => r.textContent.includes(n)); return tr ? [...tr.querySelectorAll("td")].map((d) => d.textContent.trim()) : null; }, name);

// ===================================== E. everyday round =====================================
{
  const made = await post("/api/round", { name: "Everyday SV", courseName: "SV GC", customCard: { reason: "test scorecard" }, players: [{ id: "p1", name: "Sam Miller", hcp: 10 }, { id: "p2", name: "Alex Reed", hcp: 14 }], course: card, formats: { net: true } });
  const code = made.code;
  const { ctx, pg, errs } = await page({ init: { [`gs:me:${code}`]: "p1", [`gs:claimed:${code}`]: "1", [`gs:creator:${code}`]: "1", [`gs:admin:${code}`]: made.adminToken } });
  await openCard(pg, code);
  // E1 — staged strokes
  await cellBtn(pg, 1, "Sam").click(); await pg.waitForTimeout(300);
  await pg.locator(`${ED} button[aria-label='set score 5']`).click(); await pg.waitForTimeout(300);
  await pg.locator(`${ED} .se-pq button[aria-label='3 putts']`).click(); await pg.waitForTimeout(700);
  await pg.locator(`${ED} button[aria-label='set score 2']`).click(); await pg.waitForTimeout(500);
  let s = await rstate(code);
  ok(await pg.locator(`${ED} .se-fix.sv-staged`).isVisible().catch(() => false), "E1: 2 strokes below 3 putts opens the fix prompt");
  ok(s.scores.p1[1] === 5 && s.stats.p1[1].putts === 3, "E1: the staged 2 strokes were NOT sent (storage 5 / 3)");
  ok(await chip(pg, "Strokes") === "held" && !(await pg.locator(`${ED} .se-next`).isEnabled().catch(() => false)), "E1: strokes chip 'Not saved — fix putts'; Save & next disabled");
  ok(await pg.locator(`${ED} .se-fix button`, { hasText: "Set putts to 2" }).count() === 1 && await pg.locator(`${ED} .se-fix button`, { hasText: "Clear putts" }).count() === 1 && await pg.locator(`${ED} .se-fix button`, { hasText: "Keep 5 strokes" }).count() === 1, "E1: fix: Set putts to 2 / Clear putts / Keep 5 strokes");
  ok(await fixContrast(pg) >= 4.5, `E1: fix prompt text >= 4.5:1 in Signature (${(await fixContrast(pg)).toFixed(2)})`);
  await shot(pg, "everyday_staged_fix");
  await pg.evaluate(() => document.documentElement.setAttribute("data-appearance", "apex"));
  ok(await fixContrast(pg) >= 4.5, `E1: fix prompt text >= 4.5:1 in Daylight (${(await fixContrast(pg)).toFixed(2)})`);
  await pg.evaluate(() => document.documentElement.setAttribute("data-appearance", "coastal"));
  // correct the putts with the putts control: 2 putts fits -> the staged strokes go
  await pg.locator(`${ED} .se-pq button[aria-label='2 putts']`).click(); await pg.waitForTimeout(1200);
  s = await rstate(code);
  ok(s.scores.p1[1] === 2 && s.stats.p1[1].putts === 2 && await pg.locator(`${ED} .se-fix`).count() === 0, "E1: correcting the putts (2) releases the staged strokes: storage 2 / 2");
  await pg.locator(`${ED} .cell-done`).click(); await pg.waitForTimeout(200);
  // E2 — server refusal while queued (putts arrived meanwhile)
  await goOffline(ctx);
  await cellBtn(pg, 3, "Sam").click(); await pg.waitForTimeout(300);
  await pg.locator(`${ED} button[aria-label='set score 3']`).click(); await pg.waitForTimeout(300);
  await pg.locator(`${ED} .cell-done`).click(); await pg.waitForTimeout(200);
  const other = await sock(code); await other.identify("p1");
  const a = await other.op({ kind: "stat", key: "putts", player: "p1", hole: 3, value: 4 });
  ok(a?.applied === true, "E2: another device records 4 putts on hole 3 (strokes not yet on the server)");
  other.close();
  await goOnline(ctx); await pg.waitForTimeout(5000);
  s = await rstate(code);
  ok(s.scores.p1[3] == null && s.stats.p1[3].putts === 4, "E2: the queued 3 strokes were refused (never 3 strokes with 4 putts)");
  await cellBtn(pg, 3, "Sam").click(); await pg.waitForTimeout(500);
  const it = (await pg.locator(`${ED} .se-issue`).innerText().catch(() => "")).replace(/\s+/g, " ");
  ok(/4 putts is more than 3 strokes/.test(it), `E2: the refusal reads as the fix prompt ("${it.slice(0, 120)}")`);
  await shot(pg, "everyday_refused_fix");
  await pg.locator(`${ED} .se-issue button`, { hasText: "Clear putts" }).click(); await pg.waitForTimeout(1500);
  s = await rstate(code);
  ok(s.scores.p1[3] === 3 && s.stats.p1[3]?.putts == null && await pg.locator(`${ED} .se-issue`).count() === 0, "E2: 'Clear putts' clears them (unknown, not 0) and saves the 3 strokes");
  await pg.locator(`${ED} .cell-done`).click(); await pg.waitForTimeout(200);
  // E3 — already-invalid data (pre-fix build): explicit unresolved state, excluded from the card's stats
  const seed = await sock(code); seed.send({ type: "__test_legacy_cell", pid: "p1", hole: 5, strokes: 3, putts: 4 }); await seed.waitFor((m) => m.type === "__test_legacy_ok"); seed.close();
  await pg.waitForTimeout(800);
  const td5 = cellTd(pg, 5, "Sam");
  ok(/sv-fix/.test(await td5.getAttribute("class") || ""), "E3: the invalid cell is flagged on the card");
  ok(/putts exceed strokes — fix/.test(await cellBtn(pg, 5, "Sam").getAttribute("aria-label") || ""), "E3: its accessible name says 'putts exceed strokes — fix'");
  let row = await statsRow(pg, "Sam");
  ok(row && row[2] === "2", `E3: card putts total leaves the impossible hole out (2, not 6: ${JSON.stringify(row)})`);
  ok(row && row[1] === "1/1", `E3: GIR leaves it out (1/1 — the impossible 3-4 'GIR' is not counted: ${JSON.stringify(row)})`);
  await shot(pg, "everyday_card_flag");
  await cellBtn(pg, 5, "Sam").click(); await pg.waitForTimeout(400);
  ok(await pg.locator(`${ED} .se-fix.sv-unresolved`).isVisible().catch(() => false) && /left out of your stats/.test(await pg.locator(`${ED} .se-fix`).innerText()), "E3: the editor explains it and offers the fix");
  await shot(pg, "everyday_unresolved_editor");
  await pg.locator(`${ED} .se-fix button`, { hasText: "Set putts to 3" }).click(); await pg.waitForTimeout(1200);
  await pg.locator(`${ED} .cell-done`).click(); await pg.waitForTimeout(300);
  s = await rstate(code); row = await statsRow(pg, "Sam");
  ok(s.stats.p1[5].putts === 3 && !/sv-fix/.test(await td5.getAttribute("class") || "") && row && row[2] === "5", `E3: fixed — flag gone, the hole counts again (putts 5: ${JSON.stringify(row)})`);
  // E4 — a group scorer can't change the golfer's putts (score permission != stat permission)
  const g = await page({ init: { [`gs:me:${code}`]: "p2", [`gs:claimed:${code}`]: "1" } });
  await openCard(g.pg, code);
  await cellBtn(g.pg, 1, "Sam").click(); await g.pg.waitForTimeout(400);
  await g.pg.locator(`${ED} button[aria-label='set score 1']`).click().catch(() => {}); await g.pg.waitForTimeout(500);
  if (!(await g.pg.locator(`${ED} .se-fix.sv-staged`).isVisible().catch(() => false))) { await g.pg.locator(`${ED} .sp-step`).first().click(); await g.pg.waitForTimeout(400); }
  const lockTxt = await g.pg.locator(`${ED} .se-fix`).innerText().catch(() => "");
  ok(/only Sam or an organizer can change them/.test(lockTxt) && await g.pg.locator(`${ED} .se-fix button`, { hasText: "Set putts" }).count() === 0, `E4: Alex (group scorer) is told the putts are Sam's and gets no putts fix ("${lockTxt.replace(/\s+/g, " ").slice(0, 120)}")`);
  await shot(g.pg, "everyday_scorer_locked");
  s = await rstate(code);
  ok(s.scores.p1[1] === 2 && s.stats.p1[1].putts === 2, "E4: nothing was sent");
  await g.pg.locator(`${ED} .se-fix button`, { hasText: "Keep 2 strokes" }).click(); await g.pg.waitForTimeout(200);
  await g.pg.locator(`${ED} button[aria-label='set score 4']`).click(); await g.pg.waitForTimeout(1200);
  s = await rstate(code);
  ok(s.scores.p1[1] === 4 && s.stats.p1[1].putts === 2, "E4: the scorer still corrects the golfer's strokes (group scoring preserved)");
  ok(errs.length === 0 && g.errs.length === 0, `E: no page errors (${[...errs, ...g.errs].join("|")})`);
  // desktop
  const w = await page({ init: { [`gs:me:${code}`]: "p1", [`gs:claimed:${code}`]: "1", [`gs:creator:${code}`]: "1", [`gs:admin:${code}`]: made.adminToken }, width: 1280 });
  await openCard(w.pg, code); await cellBtn(w.pg, 1, "Sam").click(); await w.pg.waitForTimeout(300);
  await w.pg.locator(`${ED} button[aria-label='set score 2']`).click(); await w.pg.waitForTimeout(400);
  await w.pg.locator(`${ED} .sp-step`).first().click(); await w.pg.waitForTimeout(400);   // 1 stroke, below 2 putts
  ok(await w.pg.locator(`${ED} .se-fix.sv-staged`).isVisible().catch(() => false), "E: the staged fix prompt at 1280");
  await shot(w.pg, "everyday_staged_fix", true);
  await w.ctx.close(); await g.ctx.close(); await ctx.close(); log("E done");
}

// ===================================== L. league filing =====================================
{
  const today = new Date().toISOString().slice(0, 10); const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
  const LCH = await creatorH("League Commissioner"); // P10-A: the league is created by (and commissioned to) a signed-in account
  const lc = await post("/api/league/create", { name: "Tuesday League", tz: "UTC" }, LCH); const LA = { "x-league-admin": lc.adminSecret, ...LCH };
  const sid = (await post(`/api/league/${lc.code}/admin`, { op: "season.save", season: { name: "S", start: addDays(today, -40), end: addDays(today, 40), format: "net", points: [10, 8, 6, 5], participation: 1, dropWorst: 0, flightMode: "none", bands: [{ name: "A", max: null }], subsCount: true } }, LA)).seasons[0].id;
  await post(`/api/league/${lc.code}/admin`, { op: "event.save", event: { seasonId: sid, date: today, holes: 18 } }, LA);
  // P10-A2: leagues use GS2 accounts — a guest join is refused; Ann joins signed in.
  { const g = await mf.dispatchFetch(`${base}/api/league/${lc.code}/join`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Gus Guest" }) });
    ok(g.status === 401, "L: a guest (no account) cannot join the league"); }
  const ANNA = await creatorAcct("Ann Fox");
  const ann = await post(`/api/league/${lc.code}/join`, { name: "Ann Fox" }, { "x-account-id": ANNA.id, "x-account-secret": ANNA.secret });
  ok(!!ann.memberId, "L: Ann joins the league with her account");
  const made = await post("/api/round", { noClubAssist: true, name: "League night", courseName: "SV GC", customCard: { reason: "test scorecard" }, players: [], course: card, formats: { net: true }, handicapMode: "perHole" });
  const code = made.code;
  const c = await sock(code); let from = c.inbox.length;
  c.send({ type: "addPlayer", id: "a1", name: "Ann Fox", hcp: 0 });
  const ses = await c.waitFor((m) => m.type === "session" && m.pid === "a1", 2000, from); await c.identify("a1", { sk: ses?.sk });
  for (let h = 1; h <= 18; h++) await c.op({ kind: "score", player: "a1", hole: h, value: 4 });
  from = c.inbox.length; c.send({ type: "__test_legacy_cell", pid: "a1", hole: 6, strokes: 3, putts: 4 }); await c.waitFor((m) => m.type === "__test_legacy_ok", 2000, from);
  // LGCID integration — this scripted "phone" scored the round, so it is an expected device; like the real app it checks
  // in with its (empty) outbox before leaving, otherwise filing is rightly held as "a phone hasn't checked in".
  c.send({ type: "syncReport", dev: "dev-x", pend: {} }); await sleep(300); c.close();
  const { ctx, pg, errs } = await page({ init: { [`gs:me:${code}`]: "a1", [`gs:claimed:${code}`]: "1", [`gs:sk:${code}:a1`]: ses?.sk || "", "gs:account": JSON.stringify(ANNA), "gs:leagues": JSON.stringify([{ code: lc.code, name: "Tuesday League", memberId: ann.memberId, memberToken: ann.memberToken }]) } });
  await openCard(pg, code);
  ok(/sv-fix/.test(await cellTd(pg, 6).getAttribute("class") || ""), "L: the league card shows the hole to fix");
  await pg.locator("nav.tabs button", { hasText: "Leaderboard" }).click(); await pg.waitForTimeout(500);
  await pg.locator(".leaguesubmit").click(); await pg.waitForTimeout(300);
  await pg.locator(".sheet .sharebig", { hasText: "Tuesday League" }).click(); await pg.waitForTimeout(1800);
  const msg = (await pg.locator(".sheet .hint").innerText().catch(() => "")).trim();
  ok(/4 putts is more than 3 strokes on hole 6/.test(msg) && /Fix the putts or strokes/.test(msg), `L: filing refused with the hole to fix ("${msg.slice(0, 140)}")`);
  await shot(pg, "league_filing_refused");
  await pg.keyboard.press("Escape").catch(() => {}); await pg.mouse.click(5, 5).catch(() => {}); await pg.waitForTimeout(300);
  await openCard(pg, code);
  await cellBtn(pg, 6).click(); await pg.waitForTimeout(400);
  await pg.locator(`${ED} .se-fix button`, { hasText: "Set putts to 3" }).click(); await pg.waitForTimeout(1200);
  await pg.locator(`${ED} .cell-done`).click(); await pg.waitForTimeout(300);
  ok((await rstate(code)).stats.a1[6].putts === 3, "L: fixed on the card (3 / 3)");
  await pg.locator("nav.tabs button", { hasText: "Leaderboard" }).click(); await pg.waitForTimeout(500);
  await pg.locator(".leaguesubmit").click(); await pg.waitForTimeout(300);
  await pg.locator(".sheet .sharebig", { hasText: "Tuesday League" }).click(); await pg.waitForTimeout(2200);
  const msg2 = (await pg.locator(".sheet .hint").innerText().catch(() => "")).trim();
  const st = await get(`/api/league/${lc.code}/state`, LA);
  const filed = Object.values(st.events?.[0]?.results || {}).some((r) => r.roundCode === code);
  ok(filed, `L: once fixed, the card files ("${msg2.slice(0, 100)}")`);
  ok(errs.length === 0, `L: no page errors (${errs.join("|")})`);
  await ctx.close(); log("L done");
}

// ===================================== T. tournament =====================================
{
  const auth = (a) => ({ "x-account-id": a.accountId || a.id, "x-account-secret": a.secret });
  const OWN = await post("/api/account/signup", { username: "svowner", password: "secret123", name: "Sam Owner" });
  const P1 = await post("/api/account/signup", { username: "svava", password: "secret123", name: "Ava Reed" });
  const org = (await post("/api/org/create", { name: "SV Club" }, auth(OWN))).orgId;
  const cr = await post(`/api/org/${org}/tournament`, { cfg: { name: "SV Championship", startsAt: Date.now() + 3600000, tz: "UTC" } }, auth(OWN));
  const CODE = cr.code; const adm = (b) => post(`/api/org/${org}/tournament/${CODE}/admin`, b, auth(OWN));
  const COURSE = { customCard: { reason: "test scorecard" }, id: "svc", name: "SV GC", where: "", teeName: "White", layout: "18", holeNums: PARS.map((_, i) => i + 1), pars: PARS, si: PARS.map((_, i) => i + 1), yards: PARS.map(() => 380), rating: 70, slope: 120 };
  await adm({ action: "config", patch: { course: COURSE, capacity: 8 } }); await adm({ action: "publish" });
  const reg = await post(`/api/tournament/${CODE}/register`, { name: "Ava Reed", hcpIndex: 10 }, auth(P1));
  const pid = reg.pid; const sk = (await post(`/api/tournament/${CODE}/play`, {}, auth(P1))).sk;
  await adm({ action: "drawGroups", order: "handicap" }); await adm({ action: "checkin", pid }); const started = await adm({ action: "start" });
  ok(started.ok && pid && sk, `T: tournament live with a credentialed golfer (${started.status})`);
  const acct = { id: P1.accountId, secret: P1.secret, name: "Ava Reed", username: "svava" };
  const { ctx, pg, errs } = await page({ acct, init: { [`gs:me:${CODE}`]: pid, [`gs:claimed:${CODE}`]: "1", [`gs:sk:${CODE}:${pid}`]: sk } });
  await openCard(pg, CODE);
  await cellBtn(pg, 1).click(); await pg.waitForTimeout(400);
  await pg.locator(`${ED} button[aria-label='set score 4']`).click(); await pg.waitForTimeout(500);
  await pg.locator(`${ED} .se-pq button[aria-label='2 putts']`).click(); await pg.waitForTimeout(800);
  await pg.locator(`${ED} button[aria-label='set score 2']`).click().catch(() => {}); await pg.waitForTimeout(300);
  await pg.locator(`${ED} .sp-step`).first().click(); await pg.waitForTimeout(500);   // 2 -> 1 (below 2 putts)
  let s = await rstate(CODE, auth(OWN));
  ok(await pg.locator(`${ED} .se-fix.sv-staged`).isVisible().catch(() => false) && s.scores[pid][1] === 2 && s.stats[pid][1].putts === 2, `T: 1 stroke below 2 putts is staged on the tournament card (storage ${s.scores?.[pid]?.[1]} / ${s.stats?.[pid]?.[1]?.putts})`);
  await shot(pg, "tournament_staged_fix");
  await pg.locator(`${ED} .se-fix button`, { hasText: "Set putts to 1" }).click(); await pg.waitForTimeout(1500);
  s = await rstate(CODE, auth(OWN));
  ok(s.scores[pid][1] === 1 && s.stats[pid][1].putts === 1, "T: 'Set putts to 1' sends the putts, then the strokes: 1 / 1");
  await pg.locator(`${ED} .cell-done`).click(); await pg.waitForTimeout(200);
  // server refusal while queued
  await goOffline(ctx);
  await cellBtn(pg, 2).click(); await pg.waitForTimeout(300);
  await pg.locator(`${ED} button[aria-label='set score 3']`).click(); await pg.waitForTimeout(300);
  await pg.locator(`${ED} .cell-done`).click(); await pg.waitForTimeout(200);
  const other = await sock(CODE); await other.identify(pid, { sk });
  const a = await other.op({ kind: "stat", key: "putts", player: pid, hole: 2, value: 4 });
  other.close();
  await goOnline(ctx); await pg.waitForTimeout(5000);
  s = await rstate(CODE, auth(OWN));
  ok(a?.applied === true && s.scores[pid][2] == null && s.stats[pid][2].putts === 4, "T: the queued 3 strokes were refused (4 putts arrived first)");
  await cellBtn(pg, 2).click(); await pg.waitForTimeout(500);
  await pg.locator(`${ED} .se-issue button`, { hasText: "Set putts to 3" }).click(); await pg.waitForTimeout(1500);
  s = await rstate(CODE, auth(OWN));
  ok(s.scores[pid][2] === 3 && s.stats[pid][2].putts === 3, "T: the fix action resolves it on the official card (3 / 3)");
  ok(errs.length === 0, `T: no page errors (${errs.join("|")})`);
  await ctx.close(); log("T done");
}

// ===================================== H. historical entry =====================================
{
  const acc = await post("/api/account/signup", { username: "svhist", password: "secret123", name: "Pat Hist" });
  const { ctx, pg, errs } = await page({ acct: { id: acc.accountId, secret: acc.secret, name: "Pat Hist", username: "svhist" } });
  await pg.goto(`${base}/#/import`, { waitUntil: "load", timeout: 20000 }); await pg.waitForTimeout(800);
  await pg.getByText("Enter it by hand").first().click(); await pg.waitForTimeout(500);
  await pg.locator(".imp-course").first().click(); await pg.waitForTimeout(300);
  await pg.locator(".cp-sheet .ag-search input").fill("Wanaki"); await pg.waitForTimeout(600);
  await pg.locator(".ag-row", { hasText: "Wanaki" }).first().click(); await pg.waitForTimeout(700);
  await pg.locator(".cp-foot .ag-done").click(); await pg.waitForTimeout(500);
  const inputs = pg.locator('.scard[data-editable="1"] .scard-cell input');
  for (let i = 0; i < 18; i++) await inputs.nth(i).fill("4");
  await pg.waitForTimeout(200);
  // the hole editor (strokes, putts & fairway) for hole 1
  await pg.locator(".ihe-holebyhole").click(); await pg.waitForTimeout(300);   // opens the first empty hole; go to hole 1 via the card
  if (await pg.locator(ED).count()) await pg.locator(`${ED} .cell-done`).click().catch(() => {});
  await pg.locator(".scard-holebtn").nth(0).click(); await pg.locator(ED).waitFor({ timeout: 8000 }).catch(() => {}); // the hole number is the 44 px way into that hole's editor; wait for it to open (the wait here had been swallowed by this comment)
  ok(await pg.locator(ED).count() === 1, "H: the shared editor opens for hole 1");
  await pg.locator(`${ED} .se-pq button[aria-label='3 putts']`).click(); await pg.waitForTimeout(200);
  await pg.locator(`${ED} button[aria-label='set score 2']`).click(); await pg.waitForTimeout(300);
  ok(await pg.locator(`${ED} .se-fix.sv-staged`).isVisible().catch(() => false), "H: 2 strokes below 3 putts is staged in historical entry");
  ok(await inputs.nth(0).inputValue() === "4", "H: the card still holds 4 (nothing applied)");
  await shot(pg, "historical_staged_fix");
  await pg.locator(`${ED} .se-fix button`, { hasText: "Keep 4 strokes" }).click(); await pg.waitForTimeout(200);
  await pg.locator(`${ED} .cell-done`).click(); await pg.waitForTimeout(200);
  // typing directly in the grid: an explicit unresolved draft state, Save blocked
  await inputs.nth(0).fill("2"); await pg.waitForTimeout(300);
  const tdc = await pg.locator('.scard[data-editable="1"] td:has(input)').first().getAttribute("class");
  ok(/sv-fix/.test(tdc || ""), "H: a typed 2 below the 3 putts is flagged on the card");
  ok(await pg.locator(".imp-save").isDisabled() && /Putts are more than strokes on hole 1/.test(await pg.locator(".imp-gate").innerText().catch(() => "")), "H: Save is blocked and names the hole");
  await shot(pg, "historical_draft_flag");
  await pg.locator(".scard-holebtn").nth(0).click(); await pg.locator(ED).waitFor({ timeout: 8000 }).catch(() => {}); // the hole number is the 44 px way into that hole's editor; wait for it to open (the wait here had been swallowed by this comment)
  await pg.locator(`${ED} .se-fix button`, { hasText: "Set putts to 2" }).click(); await pg.waitForTimeout(300);
  await pg.locator(`${ED} .cell-done`).click(); await pg.waitForTimeout(300);
  ok(!(await pg.locator(".imp-save").isDisabled()), "H: fixed — Save available");
  await pg.locator(".imp-save").click(); await pg.waitForTimeout(1500);
  const recs = await pg.evaluate(() => JSON.parse(localStorage.getItem("gs:rounds") || "[]"));
  const r = recs.find((x) => x.source === "import");
  ok(r && r.scores[r.me][1] === 2 && r.stats?.[r.me]?.[1]?.putts === 2, `H: saved 2 strokes / 2 putts (${JSON.stringify(r?.stats?.[r?.me]?.[1])})`);
  await sleep(1200);
  const me = await get("/api/account/me", { "x-account-id": acc.accountId, "x-account-secret": acc.secret });
  ok((me.rounds || []).some((x) => x.code === r?.code), "H: the account accepted the valid imported record");
  ok(errs.length === 0, `H: no page errors (${errs.join("|")})`);
  await ctx.close(); log("H done");
}

await browser.close(); server.close(); await mf.dispose();
console.log(`\nWS-SV score validity (running app): ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
