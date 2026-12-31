// SV2 — the putts/strokes CORRECTION workflow in the running app (SPA + real worker), both directions, every format.
// Asserts authoritative storage after each step (GolfRound state, CupEvent state, tournament card).
//   E everyday (shared editor from the Full Card): raising putts above the strokes is capped and explained inline;
//     raising both; lowering both in one save (staged strokes + "Set putts to N"); clearing putts keeps strokes;
//     an OFFLINE correction (putts + strokes queued "On this device", nothing sent) replays in order on reconnect;
//     a queued change refused on replay is surfaced (review bar + editor issue), never dropped
//   N "Save & next" never moves on as though saved: with the round's answer held back, it waits ("Saving…"); the
//     refusal (putts arrived from another device) keeps the editor on the hole with the fix; fixed, it moves on
//   D hole-view dock (OWNER-4, never opens the editor): putts + stops at the strokes with an inline reason; a score
//     below the recorded putts is not sent, with an inline reason; nothing reaches storage either way
//   C Ryder Cup, finalized: the commissioner's correction (reason required) lowers strokes below the putts —
//     staged, then "Set putts to N" sends both with the reason; storage + audit
//   T tournament committee correction form: the Putts field; a strokes-below-putts refusal shows both values and
//     offers "Set putts to N"; the corrected card and the audit line carry the putts
// Screenshots (390x844 signature + daylight; 1280 for the form) -> docs/review/scorevalid2/.
// Run (after `npx vite build` + the worker bundle): node ux/sv2_correction_app_test.mjs   (SV2_PORT pins the port)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
import { evidenceDir } from "./evidence_dir.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const _t0 = Date.now(); const log = (...a) => console.log("[" + ((Date.now() - _t0) / 1000).toFixed(1) + "s]", ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.SV2_PORT), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "scorevalid2"); mkdirSync(SHOTS, { recursive: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY", TEST_MODE: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;

const PARS = [4, 5, 4, 3, 4, 4, 5, 4, 4, 4, 5, 4, 3, 4, 4, 5, 4, 4];
const card = PARS.map((par, i) => ({ num: i + 1, par, yards: par === 3 ? 170 : 380, si: i + 1 }));
// A mapped course for the dock (same stub shape as ux/hole_parity_test.mjs).
const LAT0 = 43.17, LNG0 = -88.145, YD = 111320 * 1.0936133;
const holemap = { available: true, counts: { holes: 18 }, holes: card.map((c, i) => { const tee = [LAT0 + i * 0.006, LNG0]; const g = [tee[0] + (c.yards - 10) / YD, LNG0]; const d = 14 / YD, e = 0.00016;
  return { ref: c.num, par: c.par, tee, greenC: g, green: [[g[0] - d, g[1] - e], [g[0] - d, g[1] + e], [g[0] + d, g[1] + e], [g[0] + d, g[1] - e]], line: [tee, g], fairways: [], rough: [], tees: [], hazards: [], teeToGreenYds: c.yards - 10 }; }) };

// ---- proxy (static SPA + API + WebSocket pass-through, with an offline switch) ----
const INJ = { blockWs: false }; const clients = new Set();
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json" };
const server = createServer(async (req, res) => { try {
  const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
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
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status }; } };
let ipn = 60; const fip = () => `198.51.100.${(++ipn) % 250 + 1}`;
const post = async (p, b, h = {}) => J(await mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": fip(), ...h }, body: JSON.stringify(b || {}) }));
const get = async (p, h = {}) => J(await mf.dispatchFetch(base + p, { headers: { "cf-connecting-ip": fip(), ...h } }));
async function sock(code) {
  const ws = (await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; ws.accept();
  const inbox = []; ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch {} });
  const waitFor = async (pred, ms = 2000, from = 0) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const h = inbox.slice(from).find(pred); if (h) return h; await sleep(10); } return null; };
  const send = (o) => ws.send(JSON.stringify(o));
  let seq = 0; const op = async (o) => { const x = { opId: "sv2-" + Math.random().toString(36).slice(2), scorer: "dev-x", seq: ++seq, basis: o.basis ?? 0, ...o }; const from = inbox.length; send({ type: "op", op: x }); return waitFor((m) => (m.type === "opAck" || m.type === "opConflict") && m.opId === x.opId, 2000, from); };
  const identify = async (pid, extra = {}) => { const from = inbox.length; send({ type: "identify", pid, rid: 1, ...extra }); return waitFor((m) => m.type === "identified", 2000, from); };
  return { op, identify, send, waitFor, close: () => { try { ws.close(); } catch {} } };
}
// P7: TOUR7 projects GET /api/round for tournament rounds (statistics are staff/group-only); pass the organizer's headers there.
const rstate = async (code, h) => { const r = await get(`/api/round/${code}`, h); return r.state || r; };
const rcell = async (code, pid, h, hd) => { const s = await rstate(code, hd); return { s: s.scores?.[pid]?.[h] ?? null, p: s.stats?.[pid]?.[h]?.putts ?? null }; };

const browser = await blockProductionAll(await chromium.launch());
async function page({ acct = null, init = {}, width = 390, map = false, hold = null } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 1, timezoneId: "UTC" });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|services\.arcgis/, (r) => r.abort());
  await ctx.route(/\/api\/holemap/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(map ? holemap : { available: false }) }));
  await ctx.route(/\/api\/(weather|geocode)/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"ok":false}' }));
  // N: hold the round's answers (acks + state) back from the page while `hold.on`; flushed in order on release.
  if (hold) await ctx.routeWebSocket(/\/api\/round\//, (ws) => {
    const srv = ws.connectToServer(); hold.flush = () => { for (const m of hold.q.splice(0)) ws.send(m); };
    ws.onMessage((m) => srv.send(m)); srv.onMessage((m) => { if (hold.on) hold.q.push(m); else ws.send(m); });
  });
  await ctx.addInitScript(([a, extra]) => { if (sessionStorage.getItem("__init")) return; sessionStorage.setItem("__init", "1"); if (a) localStorage.setItem("gs:account", JSON.stringify(a)); for (const [k, v] of Object.entries(extra || {})) localStorage.setItem(k, v); }, [acct, init]);
  const pg = await ctx.newPage(); pg.setDefaultTimeout(8000);
  const errs = []; pg.on("pageerror", (e) => errs.push(String(e).slice(0, 160)));
  return { ctx, pg, errs };
}
async function openCard(pg, code) {
  await pg.goto(`${base}/#/r/${code}`, { waitUntil: "domcontentloaded", timeout: 20000 }); await pg.waitForTimeout(1500);
  await pg.locator("nav.tabs button", { hasText: "Hole" }).click().catch(() => {});
  await pg.locator(".oc-nav button", { hasText: "Scorecard" }).click().catch(() => {}); await pg.waitForTimeout(700);
}
const ED = ".score-editor";
const cellBtn = (pg, h, who) => pg.locator(`button.scard-tap[aria-label^="Edit Hole ${h},${who ? " " + who : ""}"]`).first();
const chip = (pg, what) => pg.locator(`${ED} .se-op[aria-label^="${what}:"]`).first().getAttribute("data-op").catch(() => null);
const edHole = (pg) => pg.locator(`${ED} .se-hole b`).innerText().catch(() => "");
const goOffline = async (ctx) => { INJ.blockWs = true; await ctx.setOffline(true); killSockets(); await sleep(700); };
const goOnline = async (ctx) => { INJ.blockWs = false; await ctx.setOffline(false); };
async function shot(pg, name, wide = false) {
  for (const ap of ["coastal", "apex"]) {
    await pg.evaluate((a) => document.documentElement.setAttribute("data-appearance", a), ap); await pg.waitForTimeout(150);
    await pg.screenshot({ path: join(SHOTS, `${name}_${ap}${wide ? "_1280" : ""}.png`) });
  }
  await pg.evaluate(() => document.documentElement.setAttribute("data-appearance", "coastal"));
}
// Contrast of the given selector's text against its painted background (>= 4.5:1 for small text).
const contrastOf = (pg, sel) => pg.evaluate((s) => {
  const lum = (c) => { const unit = /^color\(srgb/.test(c); const m = c.replace(/^color\(srgb/, "").match(/[\d.]+/g); if (!m) return 1; const [r, g, b] = m.slice(0, 3).map((x) => { const v = unit ? Number(x) : Number(x) / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const bgOf = (el) => { while (el) { const c = getComputedStyle(el).backgroundColor; if (c && !/rgba\(0, 0, 0, 0\)|transparent/.test(c)) { const a = c.match(/rgba\([^)]*,\s*([\d.]+)\)/); if (!a || Number(a[1]) > 0.6) return c; } el = el.parentElement; } return "rgb(255,255,255)"; };
  let worst = 99; for (const el of document.querySelectorAll(s)) { const a = lum(getComputedStyle(el).color), b = lum(bgOf(el)); worst = Math.min(worst, (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)); } return worst;
}, sel);

{
// ===================================== E + N. everyday round, the shared editor =====================================
{
  const made = await post("/api/round", { name: "Everyday SV2", courseName: "SV2 GC", customCard: { reason: "test scorecard" }, players: [{ id: "p1", name: "Sam Miller", hcp: 10 }, { id: "p2", name: "Alex Reed", hcp: 14 }], course: card, formats: { net: true } });
  const code = made.code;
  const init = { [`gs:me:${code}`]: "p1", [`gs:claimed:${code}`]: "1", [`gs:creator:${code}`]: "1", [`gs:admin:${code}`]: made.adminToken };
  const { ctx, pg, errs } = await page({ init });
  // A clock that moves once a second: two values saved by one tap always share their time, as they now and then do on a phone.
  await ctx.addInitScript(() => { const n = Date.now.bind(Date); Date.now = () => Math.floor(n() / 1000) * 1000; });
  await openCard(pg, code);
  // E1 — raising putts above strokes: capped, explained inline, nothing sent
  await cellBtn(pg, 1, "Sam").click(); await pg.waitForTimeout(300);
  await pg.locator(`${ED} button[aria-label='set score 3']`).click(); await pg.waitForTimeout(400);
  await pg.locator(`${ED} .se-pq button[aria-label='3 putts']`).click(); await pg.waitForTimeout(700);
  await pg.locator(`${ED} button[aria-label='putts plus']`).click({ force: true }); await pg.waitForTimeout(500);   // aria-disabled: a real tap still lands
  let v = await rcell(code, "p1", 1);
  const capTxt = (await pg.locator(`${ED} .sv2-cap-note`).innerText().catch(() => "")).trim();
  ok(/Putts can't be more than strokes \(3\)/.test(capTxt) && v.s === 3 && v.p === 3, `E1: putts + at 3 strokes is capped with an inline reason; storage 3 / 3 ("${capTxt}")`);
  ok(await contrastOf(pg, `${ED} .sv2-cap-note`) >= 4.5, "E1: cap note text >= 4.5:1 (Signature)");
  await shot(pg, "editor_putts_cap");
  await pg.evaluate(() => document.documentElement.setAttribute("data-appearance", "apex"));
  ok(await contrastOf(pg, `${ED} .sv2-cap-note`) >= 4.5, "E1: cap note text >= 4.5:1 (Daylight)");
  await pg.evaluate(() => document.documentElement.setAttribute("data-appearance", "coastal"));
  // E2 — raise both: strokes first, then the putts control allows more
  await pg.locator(`${ED} button[aria-label='set score 6']`).click(); await pg.waitForTimeout(400);
  await pg.locator(`${ED} button[aria-label='putts plus']`).click(); await pg.waitForTimeout(800);
  v = await rcell(code, "p1", 1);
  ok(v.s === 6 && v.p === 4 && await pg.locator(`${ED} .sv2-cap-note`).count() === 0, `E2: raising strokes (6) then putts (4) saves both (${v.s} / ${v.p})`);
  // E3 — lower both in one save: the staged strokes + "Set putts to 2"
  await pg.locator(`${ED} button[aria-label='set score 2']`).click(); await pg.waitForTimeout(400);
  v = await rcell(code, "p1", 1);
  ok(await pg.locator(`${ED} .se-fix.sv-staged`).isVisible().catch(() => false) && v.s === 6 && v.p === 4, "E3: 2 strokes below 4 putts is staged, nothing sent");
  await pg.locator(`${ED} .se-fix button`, { hasText: "Set putts to 2" }).click(); await pg.waitForTimeout(1200);
  v = await rcell(code, "p1", 1);
  ok(v.s === 2 && v.p === 2 && await chip(pg, "Strokes") === "saved" && await chip(pg, "Putts") === "saved", `E3: one action saves both (2 / 2), both chips Saved (${v.s} / ${v.p})`);
  // E4 — clear the putts only
  await pg.locator(`${ED} .se-pq button[aria-label='2 putts']`).click(); await pg.waitForTimeout(900);
  v = await rcell(code, "p1", 1);
  ok(v.s === 2 && v.p == null && /putts not recorded/.test(await pg.locator(`${ED} .se-pn`).getAttribute("aria-label") || ""), "E4: clearing the putts keeps the strokes (2 / unknown, shown as not recorded)");
  await pg.locator(`${ED} .cell-done`).click(); await pg.waitForTimeout(200);
  // E5 — offline correction then reconnect
  await cellBtn(pg, 2, "Sam").click(); await pg.waitForTimeout(300);
  await pg.locator(`${ED} button[aria-label='set score 6']`).click(); await pg.waitForTimeout(400);
  await pg.locator(`${ED} .se-pq button[aria-label='3 putts']`).click(); await pg.waitForTimeout(500);
  await pg.locator(`${ED} button[aria-label='putts plus']`).click(); await pg.waitForTimeout(800);   // 4 putts
  await pg.locator(`${ED} .cell-done`).click(); await pg.waitForTimeout(200);
  await goOffline(ctx);
  await cellBtn(pg, 2, "Sam").click(); await pg.waitForTimeout(300);
  await pg.locator(`${ED} button[aria-label='set score 3']`).click(); await pg.waitForTimeout(300);
  await pg.locator(`${ED} .se-fix button`, { hasText: "Set putts to 3" }).click(); await pg.waitForTimeout(800);
  v = await rcell(code, "p1", 2);
  const offS = await chip(pg, "Strokes"), offP = await chip(pg, "Putts");
  ok(v.s === 6 && v.p === 4 && offS === "offline" && offP === "offline", `E5: offline correction kept on this device for both values, nothing sent yet (chips ${offS}/${offP}; storage ${v.s} / ${v.p})`);
  await shot(pg, "offline_correction");
  await pg.locator(`${ED} .cell-done`).click(); await pg.waitForTimeout(200);
  // Wait for the replay to land (poll the server cell) instead of a fixed 5 s sleep: reconnect + replay can take longer
  // under CPU load. The assertion itself (final 3 / 3, applied in order) is unchanged.
  await goOnline(ctx);
  const tRe = Date.now(); for (;;) { v = await rcell(code, "p1", 2); if ((v.s === 3 && v.p === 3) || Date.now() - tRe > 20000) break; await pg.waitForTimeout(150); }
  ok(v.s === 3 && v.p === 3, `E5: on reconnect the queue replays in order (putts, then strokes): 3 / 3 (${v.s} / ${v.p})`);
  // E6 — a queued change refused on replay is surfaced, not dropped
  await goOffline(ctx);
  await cellBtn(pg, 3, "Sam").click(); await pg.waitForTimeout(300);
  await pg.locator(`${ED} button[aria-label='set score 3']`).click(); await pg.waitForTimeout(300);
  await pg.locator(`${ED} .cell-done`).click(); await pg.waitForTimeout(200);
  const other = await sock(code); await other.identify("p1");
  await other.op({ kind: "stat", key: "putts", player: "p1", hole: 3, value: 4 }); other.close();
  await goOnline(ctx); await pg.waitForTimeout(5000);
  v = await rcell(code, "p1", 3);
  const bar = (await pg.locator(".conflictbar").innerText().catch(() => "")).replace(/\s+/g, " ");
  ok(v.s == null && v.p === 4 && /couldn't accept/.test(bar) && /Hole 3/.test(bar), `E6: the refused replay stays listed in the review bar ("${bar.slice(0, 120)}")`);
  await cellBtn(pg, 3, "Sam").click(); await pg.waitForTimeout(400);
  ok(/4 putts is more than 3 strokes/.test(await pg.locator(`${ED} .se-issue`).innerText().catch(() => "")), "E6: …and in the editor with the fix");
  await pg.locator(`${ED} .se-issue button`, { hasText: "Set putts to 3" }).click(); await pg.waitForTimeout(1500);
  v = await rcell(code, "p1", 3);
  ok(v.s === 3 && v.p === 3 && await pg.locator(".conflictbar").count() === 0, "E6: fixed: 3 / 3, review bar cleared");
  await pg.locator(`${ED} .cell-done`).click(); await pg.waitForTimeout(200);
  ok(errs.length === 0, `E: no page errors (${errs.join("|")})`);
  await ctx.close(); log("E done");

  // N — Save & next with the round's answer held back
  const hold = { on: false, q: [], flush: () => {} };
  const n = await page({ init, hold });
  await openCard(n.pg, code);
  await cellBtn(n.pg, 7, "Sam").click(); await n.pg.waitForTimeout(400);
  ok(await n.pg.locator(`${ED} .se-next`).count() === 1, "N: an unscored own hole opens for sequential entry (Save & next)");
  hold.on = true;
  const o2 = await sock(code); await o2.identify("p1");
  await o2.op({ kind: "stat", key: "putts", player: "p1", hole: 7, value: 4 }); o2.close();   // another device; this page doesn't see it
  await n.pg.locator(`${ED} button[aria-label='set score 3']`).click(); await n.pg.waitForTimeout(200);
  await n.pg.locator(`${ED} .se-next`).click(); await n.pg.waitForTimeout(900);
  const nextTxt = (await n.pg.locator(`${ED} .se-next`).innerText().catch(() => "")).trim();
  ok(await edHole(n.pg) === "7" && /Saving/.test(nextTxt), `N: while the change is unanswered Save & next waits on hole 7 ("${nextTxt}")`);
  await shot(n.pg, "save_next_waiting");
  hold.on = false; hold.flush(); await n.pg.waitForTimeout(1500);
  v = await rcell(code, "p1", 7);
  const iss = (await n.pg.locator(`${ED} .se-issue`).innerText().catch(() => "")).replace(/\s+/g, " ");
  ok(await edHole(n.pg) === "7" && v.s == null && v.p === 4 && /4 putts is more than 3 strokes/.test(iss), `N: refused — the editor stays on hole 7 with the fix ("${iss.slice(0, 100)}")`);
  ok(await chip(n.pg, "Strokes") !== "saved" && !(await n.pg.locator(`${ED} .se-next`).isEnabled()), "N: the strokes are not shown as saved and Save & next is disabled");
  await shot(n.pg, "save_next_refused");
  await n.pg.locator(`${ED} .se-issue button`, { hasText: "Set putts to 3" }).click(); await n.pg.waitForTimeout(1500);
  v = await rcell(code, "p1", 7);
  ok(v.s === 3 && v.p === 3, "N: the fix saves 3 / 3");
  await n.pg.locator(`${ED} .se-next`).click(); await n.pg.waitForTimeout(1200);
  ok(await edHole(n.pg) === "8", "N: once saved, Save & next moves to hole 8");
  ok(n.errs.length === 0, `N: no page errors (${n.errs.join("|")})`);
  await n.ctx.close(); log("N done");
}

// ===================================== D. hole-view dock =====================================
{
  const made = await post("/api/round", { name: "Dock SV2", courseName: "SV2 GC", customCard: { reason: "test scorecard" }, lat: LAT0, lng: LNG0, teeName: "White", players: [{ id: "p1", name: "Sam Miller", hcp: 10 }], course: card, formats: { net: true } });
  const code = made.code;
  const { ctx, pg, errs } = await page({ map: true, init: { [`gs:me:${code}`]: "p1", [`gs:claimed:${code}`]: "1", [`gs:creator:${code}`]: "1", [`gs:admin:${code}`]: made.adminToken } });
  await pg.goto(`${base}/#/r/${code}`, { waitUntil: "domcontentloaded", timeout: 20000 }); await pg.waitForTimeout(1200);
  await pg.locator("nav.tabs button", { hasText: "Hole" }).click().catch(() => {});
  await pg.waitForSelector(".glmap-dock", { timeout: 20000 }).catch(() => {});
  await pg.waitForFunction(() => !document.querySelector(".glmap-framing"), null, { timeout: 25000 }).catch(() => {});
  ok(await pg.locator(".glmap-dock").count() === 1, "D: the hole-view dock is shown");
  await pg.click(".glmap-dock .gdk-num"); await pg.waitForTimeout(700);
  for (let i = 0; i < 4; i++) { await pg.click(".gdk-putts button[aria-label='putts plus']"); await pg.waitForTimeout(350); }
  await pg.waitForTimeout(600);
  let v = await rcell(code, "p1", 1);
  ok(v.s === 4 && v.p === 4, `D: par recorded from the dock, putts up to the strokes (${v.s} / ${v.p})`);
  await pg.click(".gdk-putts button[aria-label='putts plus']", { force: true }); await pg.waitForTimeout(700);
  v = await rcell(code, "p1", 1);
  let note = (await pg.locator(".glmap-dock .sv2-dock-note").innerText().catch(() => "")).trim();
  ok(v.p === 4 && /Putts can't be more than strokes \(4\)/.test(note) && await pg.locator(".score-editor").count() === 0, `D: putts + at the strokes is not sent; the reason shows inline; no editor (OWNER-4) ("${note}")`);
  ok(await pg.locator(".gdk-putts button[aria-label='putts plus']").getAttribute("aria-disabled") === "true", "D: the capped putts + is marked aria-disabled");
  ok(await contrastOf(pg, ".glmap-dock .sv2-dock-note") >= 4.5, "D: the dock note text >= 4.5:1 on the dock");
  await shot(pg, "dock_putts_cap");
  await pg.click(".gdk-score button[aria-label='score down']"); await pg.waitForTimeout(700);
  v = await rcell(code, "p1", 1);
  note = (await pg.locator(".glmap-dock .sv2-dock-note").innerText().catch(() => "")).trim();
  ok(v.s === 4 && /4 putts recorded — 3 strokes would be fewer\. Lower the putts first\./.test(note) && await pg.locator(".score-editor").count() === 0, `D: score − below the putts is not sent; inline reason; no editor ("${note}")`);
  ok(/score 4/.test(await pg.locator(".glmap-dock .gdk-num").getAttribute("aria-label") || ""), "D: the dock still shows the recorded 4 (never the refused 3)");
  await shot(pg, "dock_strokes_block");
  await pg.click(".gdk-putts button[aria-label='putts minus']"); await pg.waitForTimeout(500);
  await pg.click(".gdk-score button[aria-label='score down']"); await pg.waitForTimeout(900);
  v = await rcell(code, "p1", 1);
  ok(v.s === 3 && v.p === 3 && await pg.locator(".glmap-dock .sv2-dock-note").count() === 0, `D: putts lowered first, then the score: 3 / 3 from the dock (${v.s} / ${v.p})`);
  ok(errs.length === 0, `D: no page errors (${errs.join("|")})`);
  await ctx.close(); log("D done");
}

}
// ===================================== C. Ryder Cup finalized correction =====================================
{
  const SAM = await post("/api/account/signup", { username: "sv2sam", password: "secret123", name: "Sam Miller" });
  const cupSock = async (c) => { const r = await mf.dispatchFetch(`${base}/api/cup/${c}`, { headers: { Upgrade: "websocket" } }); const ws = r.webSocket; ws.accept(); return { send: (o) => ws.send(JSON.stringify(o)), close: () => { try { ws.close(); } catch {} } }; };
  const cup = await post("/api/cup/create", { name: "SV2 Cup", method: "low", teams: { A: { name: "Team USA", color: "#15392a" }, B: { name: "Europe", color: "#1e5fa8" } }, course: { customCard: { reason: "test scorecard" }, name: "SV2 GC", where: "", holes: card } }, { "x-account-id": SAM.accountId, "x-account-secret": SAM.secret }); // P10-A: Sam (the commissioner signed in below) creates it
  const C = cup.code, ADM = cup.adminToken;
  const adm = await cupSock(C); const A = (o) => adm.send({ ...o, token: ADM });
  A({ type: "meta", statsOn: true, statEntryMode: "personal" });
  A({ type: "rosterAdd", reqId: "seed", players: [{ name: "Sam Miller", acctId: SAM.accountId, hcp: 10, team: "A" }, { name: "Bo Larsen", hcp: 4, team: "B" }] });
  await sleep(300);
  let cst = await get(`/api/cup/${C}`);
  const ME = "acct_" + SAM.accountId, BO = cst.roster.find((p) => p.name.startsWith("Bo")).id;
  A({ type: "sessionAdd", name: "Singles", format: "singles" }); await sleep(150);
  cst = await get(`/api/cup/${C}`);
  A({ type: "matchAdd", sessionId: cst.sessions[0].id, sideA: [ME], sideB: [BO] }); await sleep(200);
  const MID = (await get(`/api/cup/${C}`)).matches[0].id;
  for (let h = 0; h < 18; h++) { A({ type: "score", matchId: MID, slot: ME, hole: h, value: 4 }); A({ type: "score", matchId: MID, slot: BO, hole: h, value: 5 }); }
  await sleep(300);
  // [COMMISH O5-04] a commissioner may not record a golfer's stats during play: Sam's putts go in with his own seat
  // credential (the path his signed-in device uses). P7 test-setup fix; no assertion changed.
  const samSeat = await (await mf.dispatchFetch(`${base}/api/cup/${C}/account`, { method: "POST", headers: { "x-account-id": SAM.accountId, "x-account-secret": SAM.secret, "content-type": "application/json" }, body: JSON.stringify({ action: "claim" }) })).json();
  adm.send({ type: "stat", matchId: MID, playerId: ME, hole: 4, key: "putts", value: 3, ptoken: samSeat.token }); await sleep(200);
  A({ type: "cupFinalize", reason: "Done" }); await sleep(300);
  const cupCell = async (h) => { const m = (await get(`/api/cup/${C}`)).matches[0]; return { s: m.scores[ME]?.[h - 1] ?? null, p: m.stats?.[ME]?.[h - 1]?.putts ?? null, audit: (await get(`/api/cup/${C}`)).audit || [] }; };
  let v = await cupCell(5);
  ok(v.s === 4 && v.p === 3, `C: finalized Cup; hole 5 is 4 / 3 (${v.s} / ${v.p})`);
  const { ctx, pg, errs } = await page({ acct: { id: SAM.accountId, secret: SAM.secret, name: "Sam Miller", username: "sv2sam" }, init: { [`gs:cup:${C}:token`]: ADM } });
  await pg.goto(`${base}/#/cup/${C}`, { waitUntil: "domcontentloaded", timeout: 20000 });
  await pg.waitForSelector(".cuph", { timeout: 10000 }).catch(() => {}); await pg.waitForTimeout(800);
  await pg.locator(`[data-testid="cupmatch-${MID}"]`).first().click().catch(() => {});   // the finished match on the board
  await pg.waitForSelector(".hx-seg", { timeout: 8000 }).catch(() => {});
  await pg.locator(".oc-nav button", { hasText: "Scorecard" }).click().catch(() => {}); await pg.waitForTimeout(600);
  await cellBtn(pg, 5, "Sam").click(); await pg.waitForTimeout(500);
  ok(await pg.locator(`${ED} .se-reason input`).count() === 1, "C: the commissioner's correction asks for a reason");
  await pg.locator(`${ED} .se-reason input`).fill("Card signed with 2 on 5");
  await pg.locator(`${ED} button[aria-label='set score 2']`).click(); await pg.waitForTimeout(500);
  v = await cupCell(5);
  ok(await pg.locator(`${ED} .se-fix.sv-staged`).isVisible().catch(() => false) && v.s === 4 && v.p === 3, "C: 2 strokes below the 3 putts is staged (nothing sent)");
  await shot(pg, "cup_final_correction_staged");
  await pg.locator(`${ED} .se-fix button`, { hasText: "Set putts to 2" }).click(); await pg.waitForTimeout(1800);
  v = await cupCell(5);
  const au = v.audit.filter((x) => x.hole === 4);
  ok(v.s === 2 && v.p === 2, `C: "Set putts to 2" corrects both on the finalized card: 2 / 2 (${v.s} / ${v.p})`);
  ok(au.some((x) => x.key === "putts" && x.from === 3 && x.to === 2 && /Card signed/.test(x.reason)) && au.some((x) => !x.key && x.from === 4 && x.to === 2), "C: both corrections audited with the reason");
  await pg.locator(`${ED} button[aria-label='putts plus']`).click({ force: true }); await pg.waitForTimeout(400);
  ok(/Putts can't be more than strokes \(2\)/.test(await pg.locator(`${ED} .sv2-cap-note`).innerText().catch(() => "")), "C: the commissioner's putts control is capped at the strokes too");
  await shot(pg, "cup_final_correction_done");
  ok(errs.length === 0, `C: no page errors (${errs.join("|")})`);
  adm.close(); await ctx.close(); log("C done");
}

// ===================================== T. tournament committee correction form =====================================
{
  const auth = (a) => ({ "x-account-id": a.accountId || a.id, "x-account-secret": a.secret });
  const OWN = await post("/api/account/signup", { username: "sv2own", password: "secret123", name: "Sam Owner" });
  const P1 = await post("/api/account/signup", { username: "sv2ava", password: "secret123", name: "Ava Reed" });
  const org = (await post("/api/org/create", { name: "SV2 Club" }, auth(OWN))).orgId;
  const cr = await post(`/api/org/${org}/tournament`, { cfg: { name: "SV2 Championship", startsAt: Date.now() + 3600000, tz: "UTC" } }, auth(OWN));
  const CODE = cr.code; const adm = (b) => post(`/api/org/${org}/tournament/${CODE}/admin`, b, auth(OWN));
  const COURSE = { customCard: { reason: "test scorecard" }, id: "sv2c", name: "SV2 GC", where: "", teeName: "White", layout: "18", holeNums: PARS.map((_, i) => i + 1), pars: PARS, si: PARS.map((_, i) => i + 1), yards: PARS.map(() => 380), rating: 70, slope: 120 };
  await adm({ action: "config", patch: { course: COURSE, capacity: 8 } }); await adm({ action: "publish" });
  const pid = (await post(`/api/tournament/${CODE}/register`, { name: "Ava Reed", hcpIndex: 10 }, auth(P1))).pid;
  const sk = (await post(`/api/tournament/${CODE}/play`, {}, auth(P1))).sk;
  await adm({ action: "drawGroups", order: "handicap" }); await adm({ action: "checkin", pid }); await adm({ action: "start" });
  const c = await sock(CODE); await c.identify(pid, { sk });
  for (let h = 1; h <= 18; h++) await c.op({ kind: "score", player: pid, hole: h, value: 4 });
  await c.op({ kind: "stat", key: "putts", player: pid, hole: 4, value: 3 }); c.close();
  const fin = await adm({ action: "finalize" });
  ok(fin.ok, `T: official (${fin.status})`);
  for (const width of [390, 1280]) {
    const { ctx, pg, errs } = await page({ acct: { id: OWN.accountId, secret: OWN.secret, name: "Sam Owner", username: "sv2own" }, width });
    await pg.goto(`${base}/#/t/${CODE}?cm=${org}`, { waitUntil: "domcontentloaded", timeout: 20000 });
    await pg.getByRole("tab", { name: "Manage" }).click(); await pg.waitForTimeout(600);
    await pg.locator(".tn-rgroups .eg-tog").first().click(); // P14-J: the field is listed by group, collapsed
    await pg.locator(".tn-ro-main", { hasText: "Ava Reed" }).click(); await pg.waitForTimeout(300);
    await pg.locator(".tn-menu button", { hasText: "Correct a score" }).click(); await pg.waitForTimeout(300);
    ok(await pg.locator("select[aria-label='Putts']").count() === 1, `T ${width}: the correction form has a Putts field`);
    if (width === 1280) { await shot(pg, "tournament_correct_form", true); await ctx.close(); continue; }
    await pg.locator(".tn-field", { hasText: "Hole" }).locator("select").selectOption("4");
    await pg.locator(".tn-field", { hasText: "Strokes" }).locator("input").fill("2");
    await pg.locator(".tn-field textarea").fill("Card check on 4");
    await pg.locator(".tn-sheet-acts .tn-btn.primary").click(); await pg.waitForTimeout(1200);
    let v = await rcell(CODE, pid, 4, auth(OWN));
    const err = (await pg.locator(".tn-err", { hasText: "putts" }).last().innerText().catch(() => "")).trim();
    ok(v.s === 4 && v.p === 3 && /3 putts is more than 2 strokes/.test(err) && await pg.locator(".sv2-tn-fix button", { hasText: "Set putts to 2" }).count() === 1, `T: the refusal shows both values and offers the fix; nothing written ("${err.slice(0, 120)}")`);
    ok(await contrastOf(pg, ".tn-err, .sv2-tn-fix span") >= 4.5, "T: refusal text >= 4.5:1");
    await shot(pg, "tournament_correct_refused");
    await pg.locator(".sv2-tn-fix button", { hasText: "Set putts to 2" }).click(); await pg.waitForTimeout(200);
    ok(await pg.locator("select[aria-label='Putts']").inputValue() === "2", "T: 'Set putts to 2' fills the Putts field");
    await pg.locator(".tn-sheet-acts .tn-btn.primary").click(); await pg.waitForTimeout(1800);
    v = await rcell(CODE, pid, 4, auth(OWN));
    ok(v.s === 2 && v.p === 2, `T: published: 2 strokes / 2 putts on the official card (${v.s} / ${v.p})`);
    await pg.getByRole("button", { name: /history/i }).first().click().catch(() => {}); await pg.waitForTimeout(500);
    const hist = await pg.locator("body").innerText();
    ok(/hole 4: 4 → 2, putts 3 → 2/.test(hist), "T: the event history line shows the putts change");
    // clear putts only (strokes restated)
    await pg.locator(".tn-ro-main", { hasText: "Ava Reed" }).click().catch(() => {}); await pg.waitForTimeout(300);
    await pg.locator(".tn-menu button", { hasText: "Correct a score" }).click(); await pg.waitForTimeout(300);
    await pg.locator(".tn-field", { hasText: "Hole" }).locator("select").selectOption("4");
    await pg.locator(".tn-field", { hasText: "Strokes" }).locator("input").fill("2");
    await pg.locator("select[aria-label='Putts']").selectOption("clear");
    await pg.locator(".tn-field textarea").fill("Putts not kept");
    await pg.locator(".tn-sheet-acts .tn-btn.primary").click(); await pg.waitForTimeout(1800);
    v = await rcell(CODE, pid, 4, auth(OWN));
    ok(v.s === 2 && v.p == null, `T: a correction can clear the putts and keep the strokes (${v.s} / ${v.p})`);
    ok(errs.length === 0, `T: no page errors (${errs.join("|")})`);
    await ctx.close();
  }
  log("T done");
}

await browser.close(); server.close(); await mf.dispose();
console.log(`\nSV2 corrections (running app): ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
