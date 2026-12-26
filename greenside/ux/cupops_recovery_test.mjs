// P0-CUP — Ryder Cup operation RECOVERY, running app + REAL backend, with failure injection.
//
// The SPA (dist/) talks to the real worker (miniflare CupEvent DO) through a local proxy that LOGS every client
// frame (so "never transmitted under another identity" is asserted on the wire) and can drop all sockets / refuse
// upgrades. A browser init script instruments IndexedDB: it can HOLD a transaction's commit notification (an
// unfinished transaction), make put() throw QuotaExceededError, or make IndexedDB unavailable. Every assertion
// about saved data reads AUTHORITATIVE storage (GET /api/cup/:code). Submit/retry outcomes are read from the
// app's "gs-cupop" event (durable | sent | held | acked | rejected | failed-storage | failed-send).
//   A account switch while the op's IndexedDB transaction is still open -> held for Sam, never sent as Alex, sent
//     once Sam is back
//   B storage unavailable: online -> failed-storage (sent live, honest error); offline -> failed-send (nothing kept,
//     not shown as saved)
//   C quota failure: same outcomes; the outbox is untouched
//   D superseded (another device wrote the cell since): listed with the stored value + Try again / Discard
//   E failed retry — storage AND send failing: outcome failed-send, the ORIGINAL refusal is still listed and still
//     in IndexedDB, and survives a refresh; retry with storage failing but the socket up -> acked, original resolved
//   F revoked seat (credential rotated while the op was queued): refused credential-revoked, kept; after the golfer
//     signs in again, Try again saves it
//   G credential changed BEFORE the op was sent: held (never sent with the new credential on its own), listed;
//     Try again (explicit) sends it as the golfer now
//   H app-level indicator: a Cup op queued offline is listed on Home (Cup + match), one tap opens that match's
//     Scorecard; back on Home, reconnecting sends it from there (Cup not open) and the indicator clears
//   I multiple tabs (shared IndexedDB): both tabs' offline edits of one cell replay; the later edit wins, no
//     false "superseded"
// CUP3 additions (second Cup, C2):
//   J account switch: the Cup screen immediately rebinds (seat, credentials, permissions); the previous account's
//     durable AND live-only (in-memory) pending ops never display for the new account; a live-only op awaiting its
//     ack is never shown as saved; switching back restores the same credential and sends them
//   K stale UI callbacks: Keep mine / Use saved clicked with a closure captured before an account switch -> outcome
//     identity-mismatch; the op is untouched (still Sam's, still refused) and nothing is sent
//   L a refusal that can't be written to storage stays listed for the session, is not resent, and lands in storage
//     once storage recovers
//   M protocol upgrade: a simulated OLDER client (no basis): first-time write works; its delayed op can't overwrite
//     the newer protected score (upgrade-required, "Update the app" notice, op kept); after the reload the updated
//     client replays it WITH a basis -> superseded with both values -> Keep mine
//   N commissioner "Correct a result" goes through the durable queue (offline: kept + honest status; online: sent
//     with the commissioner context + basis, applied and audited)
// Screenshots (390x844 + 1280, signature + daylight) -> docs/review/cupops3/.
// Run (after `npx vite build` + the worker bundle): CR_PORT=8963 node ux/cupops_recovery_test.mjs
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
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.CR_PORT), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "cupops3");   // CUP3 (was cupops2) mkdirSync(SHOTS, { recursive: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;

// ---- failure-injecting, frame-logging proxy ----
const INJ = { blockWs: false, frames: [], swallow: false };   // CUP3 swallow: score/stat frames are logged but never reach the server (no ack)
const clients = new Set();
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => {
  if (INJ.blockWs) { socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, async (client) => {
    clients.add(client); client.on("close", () => clients.delete(client));
    const early = []; let mws = null;
    const onC = (d) => { const s = typeof d === "string" ? d : d.toString(); let m = null; try { m = JSON.parse(s); INJ.frames.push({ t: Date.now(), m }); } catch {} if (INJ.swallow && m && (m.type === "score" || m.type === "stat")) return; if (mws) { try { mws.send(s); } catch {} } else early.push(s); };
    client.on("message", onC);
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
let ipn = 60; const fip = () => `198.51.100.${(++ipn) % 250 + 1}`;
const post = async (p, b, h = {}) => J(await mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": fip(), ...h }, body: JSON.stringify(b || {}) }));
const get = async (p) => J(await mf.dispatchFetch(base + p, { headers: { "cf-connecting-ip": fip() } }));

// ---- seed: accounts; one Singles Cup (Sam's ACCOUNT seat vs Bo) ----
const PARS = [4, 5, 4, 3, 4, 4, 5, 4, 4, 4, 5, 4, 3, 4, 4, 5, 4, 4];
const card = PARS.map((par, i) => ({ num: i + 1, par, yards: par === 3 ? 170 : 380, si: i + 1 }));
const signup = async (username, name) => post("/api/account/signup", { username, password: "secret123", name });
const SAM = await signup("rcsam", "Sam Miller"), ALEX = await signup("rcalex", "Alex Reed");
ok(SAM.ok && ALEX.ok, "setup: real accounts");
const accOf = (a, name, username) => ({ id: a.accountId, secret: a.secret, name, username });
const SAMACC = accOf(SAM, "Sam Miller", "rcsam"), ALEXACC = accOf(ALEX, "Alex Reed", "rcalex");
async function cupSock(c) {
  const r = await mf.dispatchFetch(`${base}/api/cup/${c}`, { headers: { Upgrade: "websocket" } });
  const ws = r.webSocket; ws.accept(); const msgs = [];
  ws.addEventListener("message", (e) => { try { msgs.push(JSON.parse(e.data)); } catch {} });
  return { ws, msgs, send: (o) => ws.send(JSON.stringify(o)) };
}
const cup = await post("/api/cup/create", { name: "Recovery Cup", method: "low", teams: { A: { name: "Team USA", color: "#15392a" }, B: { name: "Europe", color: "#1e5fa8" } }, course: { customCard: { reason: "test scorecard" }, name: "Recovery GC", where: "", holes: card } }, await creatorH());
const C = cup.code, ADM = cup.adminToken;
const adm = await cupSock(C); const A = (o) => adm.send({ ...o, token: ADM });
A({ type: "rosterAdd", reqId: "seed", players: [{ name: "Sam Miller", acctId: SAM.accountId, hcp: 10, team: "A" }, { name: "Bo Larsen", hcp: 4, team: "B" }] });
await sleep(300);
let cst = await get(`/api/cup/${C}`);
const ME = "acct_" + SAM.accountId, BO = cst.roster.find((p) => p.name.startsWith("Bo")).id;
A({ type: "sessionAdd", name: "Sunday Singles", format: "singles" }); await sleep(150);
cst = await get(`/api/cup/${C}`);
A({ type: "matchAdd", sessionId: cst.sessions[0].id, sideA: [ME], sideB: [BO] }); await sleep(150);
cst = await get(`/api/cup/${C}`); const MID = cst.matches[0].id;
A({ type: "score", matchId: MID, slot: ME, hole: 0, value: 4 }); await sleep(200);
const cupScore = async (h) => (await get(`/api/cup/${C}`)).matches[0].scores[ME]?.[h - 1] ?? null;
const matchRev = async () => (await get(`/api/cup/${C}`)).matches[0].rev || 0;
// frames that carried a score for hole h (1-based) since t
const framesFor = (h, since = 0) => INJ.frames.filter((f) => f.t >= since && f.m.type === "score" && f.m.hole === h - 1 && f.m.slot === ME);
log("seeded cup", C);

const INIT = ([acc, noIdb]) => {
  if (!sessionStorage.getItem("__init")) { sessionStorage.setItem("__init", "1"); if (acc) localStorage.setItem("gs:account", JSON.stringify(acc)); }
  // --- IndexedDB instrumentation ---
  window.__outcomes = []; addEventListener("gs-cupop", (e) => window.__outcomes.push(e.detail));
  window.__idbHold = false; window.__idbQueue = [];
  const d = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, "oncomplete");
  Object.defineProperty(IDBTransaction.prototype, "oncomplete", { configurable: true, get() { return d.get.call(this); },
    set(h) { const self = this; d.set.call(this, typeof h === "function" ? function (ev) { if (window.__idbHold && self.mode === "readwrite") window.__idbQueue.push(() => h.call(self, ev)); else h.call(self, ev); } : h); } });
  window.__idbRelease = () => { window.__idbHold = false; const q = window.__idbQueue.splice(0); q.forEach((f) => f()); return q.length; };
  window.__quota = false;
  const put = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function (...a) { if (window.__quota) throw new DOMException("The quota has been exceeded.", "QuotaExceededError"); return put.apply(this, a); };
  // CUP3 — simulated OLDER client: while sessionStorage.__legacy is "1", score/stat frames go out WITHOUT basis.
  const osend = WebSocket.prototype.send;
  WebSocket.prototype.send = function (d) { if (sessionStorage.getItem("__legacy") === "1" && typeof d === "string") { try { const m = JSON.parse(d); if ((m.type === "score" || m.type === "stat") && "basis" in m) { delete m.basis; d = JSON.stringify(m); } } catch {} } return osend.call(this, d); };
  if (noIdb) { try { Object.defineProperty(IDBFactory.prototype, "open", { configurable: true, value: function () { throw new DOMException("IndexedDB unavailable", "InvalidStateError"); } }); } catch {} }
  window.__outboxDump = () => new Promise((res) => { setTimeout(() => res([]), 4000); try { const r = indexedDB.open("gss-outbox", 1); r.onsuccess = () => { const db = r.result; try { const q = db.transaction("kv", "readonly").objectStore("kv").getAll(); q.onsuccess = () => { db.close(); res(q.result.filter((v) => v && v.opId)); }; q.onerror = () => res([]); } catch { res([]); } }; r.onerror = () => res([]); } catch { res([]); } });
};

const browser = await blockProductionAll(await chromium.launch());
async function newCtx(acc = SAMACC, { noIdb = false, w = 390, h = 844 } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|services\.arcgis/, (r) => r.abort());
  await ctx.route(/\/api\/(holemap|weather|geocode|courses)/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"available":false}' }));
  await ctx.addInitScript(INIT, [acc, noIdb]);
  return ctx;
}
async function newPage(ctx) { const pg = await ctx.newPage(); pg.setDefaultTimeout(6000); pg.errs = []; pg.on("pageerror", (e) => pg.errs.push(String(e).slice(0, 160))); return pg; }
async function gotoCard(pg, reload = false, code = C) {
  await pg.goto(`${base}/#/cup/${code}`, { waitUntil: "domcontentloaded", timeout: 20000 });
  if (reload) await pg.reload({ waitUntil: "domcontentloaded", timeout: 20000 });
  await pg.waitForSelector(".cuph", { timeout: 10000 }).catch(() => {});
  await pg.waitForFunction((c) => !!localStorage.getItem("gs:cup:" + c + ":ptoken"), code, { timeout: 8000 }).catch(() => {});
  await pg.waitForTimeout(400);
  await pg.click(".cuph-next").catch(() => {});
  await pg.waitForSelector(".hx-seg", { timeout: 8000 }).catch(() => {});
  await pg.locator(".hx-seg .seg-btn", { hasText: "Scorecard" }).click().catch(() => {});
  await pg.waitForTimeout(500);
}
const ED = ".score-editor";
const cellBtn = (pg, h, who = "Sam") => pg.locator(`button.scard-tap[aria-label^="Edit Hole ${h}, ${who}"]`).first();
const cellTd = (pg, h, who = "Sam") => pg.locator(`td:has(> button.scard-tap[aria-label^="Edit Hole ${h}, ${who}"])`).first();
async function enter(pg, h, v) { await cellBtn(pg, h).click(); await pg.waitForTimeout(250); await pg.locator(`${ED} button[aria-label='set score ${v}']`).click(); await pg.waitForTimeout(300); await pg.locator(`${ED} .cell-done`).click().catch(() => {}); await pg.waitForTimeout(200); }
const outcomes = (pg) => pg.evaluate(() => window.__outcomes.slice());
const lastOutcome = async (pg, kind) => { const o = (await outcomes(pg)).filter((x) => !kind || x.kind === kind); return o.length ? o[o.length - 1].outcome : null; };
const waitOutcome = async (pg, kind, n, ms = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if ((await outcomes(pg)).filter((x) => x.kind === kind).length >= n) return true; await sleep(50); } return false; };
async function goOffline(ctx, pg) { INJ.blockWs = true; await ctx.setOffline(true); killSockets(); if (pg) { await pg.waitForSelector(".cup-conn", { timeout: 6000 }).catch(() => {}); await pg.waitForTimeout(300); } }
async function goOnline(ctx) { INJ.blockWs = false; await ctx.setOffline(false); }
async function shot(pg, name) {
  for (const ap of ["coastal", "apex"]) {
    await pg.evaluate((a) => { document.documentElement.setAttribute("data-appearance", a); }, ap);
    await pg.waitForTimeout(150);
    await pg.screenshot({ path: join(SHOTS, `${name}_${ap}.png`) });
  }
  await pg.evaluate(() => document.documentElement.setAttribute("data-appearance", "coastal"));
}
const contrast = (pg, sel) => pg.evaluate((sel) => {
  const lum = (c) => { const unit = /^color\(srgb/.test(c); const m = c.replace(/^color\(srgb/, "").match(/[\d.]+/g); if (!m) return 1; const [r, g, b] = m.slice(0, 3).map((x) => { const v = unit ? Number(x) : Number(x) / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const bgOf = (el) => { while (el) { const c = getComputedStyle(el).backgroundColor; if (c && !/rgba\(0, 0, 0, 0\)|transparent/.test(c) && !/rgba\([^)]*, 0\)$/.test(c)) return c; el = el.parentElement; } return "rgb(255,255,255)"; };
  let worst = 99, which = "";
  document.querySelectorAll(sel).forEach((el) => { if (!el.offsetParent) return; const cs = getComputedStyle(el); const a = lum(cs.color), b = lum(bgOf(el)); const r = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); if (r < worst) { worst = r; which = el.className + " " + cs.color + " on " + bgOf(el); } });
  return { worst, which };
}, sel);
const opsbar = (pg) => pg.locator(".cup-opsbar").innerText().catch(() => "");

console.log("P0-CUP Cup operation recovery (running app, real backend, failure injection)");

const ONLY = (process.env.CR_ONLY || "").split(",").filter(Boolean); const run = (k) => !ONLY.length || ONLY.includes(k);   // debug aid: CR_ONLY=J,K
// ===== A. account switch during an unfinished IndexedDB transaction =====
if (run("A")) {
  const ctx = await newCtx(); const pg = await newPage(ctx);
  await gotoCard(pg);
  const t0 = Date.now();
  await pg.evaluate(() => { window.__idbHold = true; });
  await cellBtn(pg, 5).click(); await pg.waitForTimeout(250);
  await pg.locator(`${ED} button[aria-label='set score 4']`).click(); await pg.waitForTimeout(500);
  const held = await pg.evaluate(() => window.__idbQueue.length);
  ok(held >= 1, `A: the op's IndexedDB transaction is held open (${held})`);
  ok(framesFor(5, t0).length === 0 && await cupScore(5) == null, "A: nothing is sent before the op is durable");
  // account switch on this device while the transaction is still open
  await pg.evaluate((a) => localStorage.setItem("gs:account", JSON.stringify(a)), ALEXACC);
  await pg.evaluate(() => window.__idbRelease()); await pg.waitForTimeout(1800);
  ok(await lastOutcome(pg, "submit") === "held", `A: submit outcome is 'held' (${await lastOutcome(pg, "submit")})`);
  ok(framesFor(5, t0).length === 0, "A: the op was NOT transmitted after the switch (wire log)");
  ok(await cupScore(5) == null, "A: nothing stored under Alex");
  const dump = await pg.evaluate(() => window.__outboxDump());
  const e5 = dump.find((e) => e.code === "cup:" + C && e.hole === 4);
  ok(e5 && e5.ctx && e5.ctx.acct === SAM.accountId && e5.ctx.seat === ME && e5.ctx.cred && !e5.acked, "A: the op is kept in IndexedDB with Sam's exact context (account, seat, credential fingerprint)");
  ok(!JSON.stringify(dump).includes((await pg.evaluate((c) => localStorage.getItem("gs:cup:" + c + ":ptoken"), C)) || "@@none"), "A: no credential secret is stored in the outbox");
  // Alex reloads: still held
  await gotoCard(pg, true); await pg.waitForTimeout(2000);
  ok(framesFor(5, t0).length === 0 && await cupScore(5) == null, "A: after a reload under Alex it is still never sent");
  // Sam comes back
  await pg.evaluate((a) => localStorage.setItem("gs:account", JSON.stringify(a)), SAMACC);
  await gotoCard(pg, true); await pg.waitForTimeout(2500);
  ok(await cupScore(5) === 4, "A: once Sam is signed in again it is sent and stored (4)");
  const f = framesFor(5, t0); ok(f.length >= 1 && f.every((x) => x.m.ptoken && typeof x.m.basis === "number"), "A: sent with Sam's seat credential and a basis revision");
  ok(pg.errs.length === 0, `A: no page errors (${pg.errs.join("|")})`);
  await ctx.close(); log("A done");
}

// ===== B. storage unavailable =====
if (run("B")) {
  const ctx = await newCtx(SAMACC, { noIdb: true }); const pg = await newPage(ctx);
  await gotoCard(pg);
  await enter(pg, 15, 4); await waitOutcome(pg, "submit", 1);
  ok(await lastOutcome(pg, "submit") === "failed-storage", `B: online with no IndexedDB -> 'failed-storage' (${await lastOutcome(pg, "submit")})`);
  await pg.waitForTimeout(800);
  ok(await cupScore(15) === 4, "B: ... sent live and stored by the server");
  ok(await pg.locator(".cup-saveerr").count() >= 1, "B: the golfer is told this device couldn't store it");
  await goOffline(ctx, pg);
  ok(/can't store scores offline/.test(await pg.locator(".cup-conn").first().innerText().catch(() => "")), "B: offline copy is honest: this device can't store scores offline");
  await enter(pg, 16, 5); await waitOutcome(pg, "submit", 2);
  ok(await lastOutcome(pg, "submit") === "failed-send", `B: offline with no IndexedDB -> 'failed-send' (${await lastOutcome(pg, "submit")})`);
  ok(!/\bpend\b/.test(await cellTd(pg, 16).getAttribute("class") || "") && !/5/.test(await cellTd(pg, 16).innerText()), "B: nothing is presented as saved for hole 16");
  await goOnline(ctx); await pg.waitForTimeout(2500);
  ok(await cupScore(16) == null, "B: and nothing phantom is stored later");
  await ctx.close(); log("B done");
}

// ===== C. quota failure =====
if (run("C")) {
  const ctx = await newCtx(); const pg = await newPage(ctx);
  await gotoCard(pg);
  const before = (await pg.evaluate(() => window.__outboxDump())).length;
  await pg.evaluate(() => { window.__quota = true; });
  await enter(pg, 17, 5); await waitOutcome(pg, "submit", 1);
  ok(await lastOutcome(pg, "submit") === "failed-storage", `C: quota exceeded online -> 'failed-storage' (${await lastOutcome(pg, "submit")})`);
  await pg.waitForTimeout(800);
  ok(await cupScore(17) === 5, "C: ... sent live, stored by the server");
  await goOffline(ctx, pg);
  await enter(pg, 18, 6); await waitOutcome(pg, "submit", 2);
  ok(await lastOutcome(pg, "submit") === "failed-send", `C: quota exceeded offline -> 'failed-send' (${await lastOutcome(pg, "submit")})`);
  await pg.evaluate(() => { window.__quota = false; });
  ok((await pg.evaluate(() => window.__outboxDump())).length === before, "C: the outbox was not partially written");
  await goOnline(ctx); await pg.waitForTimeout(2000);
  ok(await cupScore(18) == null, "C: the unstored offline change never appears later");
  await ctx.close(); log("C done");
}

// ===== D + E. superseded; failed retry (storage AND send failing); refresh =====
if (run("D")) {
  const ctx = await newCtx(); const pg = await newPage(ctx);
  await gotoCard(pg);
  await goOffline(ctx, pg);
  await enter(pg, 9, 5);
  ok(await lastOutcome(pg, "submit") === "durable", `D: offline submit -> 'durable' (${await lastOutcome(pg, "submit")})`);
  // another device (the commissioner's) records hole 9 meanwhile
  const r = await matchRev(); const oc = "cup:other:" + Date.now();
  A({ type: "score", matchId: MID, slot: ME, hole: 8, value: 3, opId: oc, reqId: oc, scorer: "commish-tablet", seq: 1, basis: r }); await sleep(300);
  await goOnline(ctx); await pg.waitForTimeout(4000);
  ok(await cupScore(9) === 3, "D: the stale offline op did NOT overwrite the newer accepted value (3)");
  const bar = await opsbar(pg);
  // CUP3 — CORRECTED copy: superseded now shows BOTH values with Keep mine / Use saved (was "tried 5 · Changed on
  // another device ... Try again / Discard").
  ok(/You entered 5 · Saved on another phone: 3/.test(bar) && /Keep mine/.test(bar) && /Use saved/.test(bar), `D: the refusal shows both values with Keep mine / Use saved ("${bar.replace(/\s+/g, " ").slice(0, 140)}")`);
  ok(/\battn\b/.test(await cellTd(pg, 9).getAttribute("class") || ""), "D: the card cell needs attention");
  await shot(pg, "superseded_choice_390");
  const cs = await contrast(pg, ".cup-opsbar .conflictbar-h, .cup-opsbar .conflict-vals, .cup-opsbar .conflict-what, .cup-opsbar button");
  ok(cs.worst >= 4.5, `D: refusal text contrast >= 4.5:1 (${cs.worst.toFixed(2)} ${cs.which})`);
  // E1: retry with storage AND send failing
  await pg.evaluate(() => { window.__quota = true; }); await goOffline(ctx, pg);
  const nr = (await outcomes(pg)).filter((x) => x.kind === "retry").length;
  await pg.locator(".cup-opsbar .cf-keep").first().click(); await waitOutcome(pg, "retry", nr + 1);
  ok(await lastOutcome(pg, "retry") === "failed-send", `E: retry with storage + send failing -> 'failed-send' (${await lastOutcome(pg, "retry")})`);
  ok(/You entered 5/.test(await opsbar(pg)), "E: the ORIGINAL refusal is still listed");
  const d1 = await pg.evaluate(() => window.__outboxDump());
  ok(d1.some((e) => e.hole === 8 && e.rejected === "superseded" && e.value === 5), "E: ... and still in IndexedDB");
  ok(!d1.some((e) => e.hole === 8 && !e.rejected), "E: no half-made replacement was stored");
  // refresh (storage healthy again after reload; still offline)
  await pg.evaluate(() => { window.__quota = false; });
  await goOnline(ctx); await gotoCard(pg, true); await pg.waitForTimeout(1500);
  ok(/You entered 5/.test(await opsbar(pg)), "E: after a refresh the original refusal is still there");
  // E2: retry with storage failing but the socket up -> acked; original resolved
  await pg.evaluate(() => { window.__quota = true; });
  await pg.locator(".cup-opsbar .cf-keep").first().click(); await waitOutcome(pg, "retry", 1, 10000);
  ok(await lastOutcome(pg, "retry") === "acked", `E: retry with storage failing but connected -> 'acked' (${await lastOutcome(pg, "retry")})`);
  ok(await cupScore(9) === 5, "E: Try again kept mine (5) with a fresh basis");
  await pg.evaluate(() => { window.__quota = false; }); await pg.waitForTimeout(500);
  ok(!(await pg.evaluate(() => window.__outboxDump())).some((e) => e.hole === 8), "E: the original refusal was removed only after the authoritative ack");
  ok(await pg.locator(".cup-opsbar").count() === 0, "E: banner cleared");
  ok(pg.errs.length === 0, `D/E: no page errors (${pg.errs.join("|")})`);
  await ctx.close(); log("D/E done");
}

// ===== F. revoked seat: credential rotated while the op was queued =====
if (run("F")) {
  const ctx = await newCtx(); const pg = await newPage(ctx);
  await gotoCard(pg);
  await goOffline(ctx, pg);
  await enter(pg, 6, 5);
  A({ type: "seatRotate", id: ME }); await sleep(300);
  await goOnline(ctx); await pg.waitForTimeout(4000);
  ok(await cupScore(6) == null, "F: the op sent with the rotated-out credential was not stored");
  ok(/seat link was replaced/.test(await opsbar(pg)), `F: refused with a clear reason, kept and listed ("${(await opsbar(pg)).replace(/\s+/g, " ").slice(0, 120)}")`);
  // the golfer signs in again on this device (account seat -> authenticated re-bind gives the new credential)
  await pg.evaluate((c) => localStorage.removeItem("gs:cup:" + c + ":ptoken"), C);
  await gotoCard(pg, true); await pg.waitForTimeout(1500);
  ok(/seat link was replaced/.test(await opsbar(pg)), "F: still listed after the re-bind");
  await pg.locator(".cup-opsbar .cf-keep").first().click(); await pg.waitForTimeout(2000);
  ok(await cupScore(6) === 5, "F: Try again under the new credential saves it");
  await ctx.close(); log("F done");
}

// ===== G. credential changed before the op was sent: held, never sent on its own =====
if (run("G")) {
  const ctx = await newCtx(); const pg = await newPage(ctx);
  await gotoCard(pg);
  await goOffline(ctx, pg);
  const t0 = Date.now();
  await enter(pg, 7, 4);
  A({ type: "seatRotate", id: ME }); await sleep(300);
  await pg.evaluate((c) => localStorage.removeItem("gs:cup:" + c + ":ptoken"), C);   // this device re-links its seat
  await goOnline(ctx); await gotoCard(pg, true); await pg.waitForTimeout(3000);
  ok(await pg.evaluate((c) => !!localStorage.getItem("gs:cup:" + c + ":ptoken"), C), "G: the device holds the NEW seat credential");
  ok(framesFor(7, t0).length === 0 && await cupScore(7) == null, "G: the op made under the old credential was NOT sent with the new one (wire log)");
  const bar = await opsbar(pg);
  ok(/seat link changed/.test(bar) && /tried 4/.test(bar), `G: it is listed as held, with what was tried ("${bar.replace(/\s+/g, " ").slice(0, 120)}")`);
  await shot(pg, "held_390");
  await pg.locator(".cup-opsbar .cf-keep").first().click(); await pg.waitForTimeout(2000);
  ok(await lastOutcome(pg, "retry") === "sent" && await cupScore(7) === 4, "G: Try again (explicit) sends it as the golfer now");
  ok(pg.errs.length === 0, `F/G: no page errors (${pg.errs.join("|")})`);
  await ctx.close(); log("G done");
}

// ===== H. app-level indicator + send from anywhere =====
if (run("H")) {
  const ctx = await newCtx(); const pg = await newPage(ctx);
  await gotoCard(pg);
  await goOffline(ctx, pg);
  await enter(pg, 11, 5);
  await pg.evaluate(() => { location.hash = ""; }); await pg.waitForTimeout(1500);
  const ind = pg.locator(".cupops-ind");
  ok(await ind.isVisible().catch(() => false), "H: Home shows the unsaved Ryder Cup changes indicator");
  const txt = await ind.innerText().catch(() => "");
  ok(/Recovery Cup/.test(txt) && /Sam v Bo/.test(txt) && /1 change waiting to send/.test(txt), `H: it names the Cup and the match ("${txt.replace(/\s+/g, " ")}")`);
  await shot(pg, "home_indicator_390");
  const ci = await contrast(pg, ".cupops-ind .cupops-h, .cupops-ind b, .cupops-ind em");
  ok(ci.worst >= 4.5, `H: indicator text contrast >= 4.5:1 (${ci.worst.toFixed(2)} ${ci.which})`);
  await pg.evaluate(() => document.documentElement.setAttribute("data-appearance", "apex"));
  const cid = await contrast(pg, ".cupops-ind .cupops-h, .cupops-ind b, .cupops-ind em");
  ok(cid.worst >= 4.5, `H: indicator contrast >= 4.5:1 in daylight (${cid.worst.toFixed(2)})`);
  await pg.evaluate(() => document.documentElement.setAttribute("data-appearance", "lowpower"));
  const cib = await contrast(pg, ".cupops-ind .cupops-h, .cupops-ind b, .cupops-ind em");
  ok(cib.worst >= 4.5, `H: indicator contrast >= 4.5:1 in battery saver (${cib.worst.toFixed(2)})`);
  await pg.evaluate(() => document.documentElement.setAttribute("data-appearance", "coastal"));
  const rowBox = await pg.locator(".cupops-row").first().boundingBox();
  ok(rowBox && rowBox.height >= 44, "H: the row is a >= 44px touch target");
  ok(await pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "H: no horizontal overflow at 390");
  // back online on Home -> sent from Home (the Cup isn't open)
  const t0 = Date.now();
  await goOnline(ctx); await pg.waitForTimeout(5000);
  ok(await cupScore(11) === 5, "H: reconnecting sends the queued op from Home (the Cup isn't open)");
  ok(framesFor(11, t0).length >= 1, "H: ... over a background connection");
  await pg.waitForTimeout(800);
  ok(await pg.locator(".cupops-ind").count() === 0, "H: the indicator clears once everything is saved");
  // a refusal discovered by the background send is surfaced on Home; one tap opens that match's Scorecard
  await gotoCard(pg); await goOffline(ctx, pg);
  await enter(pg, 13, 5);
  const r = await matchRev(); const oc = "cup:other13:" + Date.now();
  A({ type: "score", matchId: MID, slot: ME, hole: 12, value: 3, opId: oc, reqId: oc, scorer: "commish-tablet", seq: 1, basis: r }); await sleep(300);
  await pg.evaluate(() => { location.hash = ""; }); await pg.waitForTimeout(600);
  await goOnline(ctx); await pg.waitForTimeout(5000);
  const t2 = await pg.locator(".cupops-ind").innerText().catch(() => "");
  ok(await cupScore(13) === 3 && /1 change not accepted/.test(t2), `H: the background send's refusal shows on Home ("${t2.replace(/\s+/g, " ")}")`);
  ok(await pg.locator(".cupops-ind.attn").count() === 1, "H: shown as needing attention");
  await shot(pg, "home_indicator_attn_390");
  await pg.locator(".cupops-row").first().click(); await pg.waitForTimeout(2500);
  ok(/#\/cup\//.test(await pg.evaluate(() => location.hash)), "H: tap opens the Cup");
  ok(/\battn\b/.test(await cellTd(pg, 13).getAttribute("class").catch(() => "") || "") && /You entered 5/.test(await opsbar(pg)), "H: ... straight on that match's Scorecard, with the refusal and Keep mine / Use saved");
  await pg.locator(".cup-opsbar .cf-use").first().click(); await pg.waitForTimeout(800);
  ok(await pg.locator(".cup-opsbar").count() === 0, "H: Discard (keep theirs) resolves it");
  // desktop screenshot of the indicator
  await pg.setViewportSize({ width: 1280, height: 860 });
  await gotoCard(pg); await goOffline(ctx, pg); await enter(pg, 14, 4);
  await pg.evaluate(() => { location.hash = ""; }); await pg.waitForTimeout(1500);
  ok(await pg.locator(".cupops-ind").isVisible().catch(() => false), "H: (1280) indicator visible on Home");
  await shot(pg, "home_indicator_1280");
  await goOnline(ctx); await pg.waitForTimeout(5000);
  ok(await cupScore(14) === 4, "H: (1280) sent from Home on reconnect");
  ok(pg.errs.length === 0, `H: no page errors (${pg.errs.join("|")})`);
  await ctx.close(); log("H done");
}

// ===== I. multiple tabs (shared IndexedDB + device tag) =====
if (run("I")) {
  const ctx = await newCtx(); const p1 = await newPage(ctx);
  await gotoCard(p1);
  const p2 = await newPage(ctx); await gotoCard(p2);
  await goOffline(ctx, p1); await p2.waitForTimeout(500);
  await enter(p1, 10, 4); await p1.waitForTimeout(300);
  await enter(p2, 10, 6); await p2.waitForTimeout(300);
  const d = (await p1.evaluate(() => window.__outboxDump())).filter((e) => e.hole === 9 && !e.acked);
  ok(d.length === 2 && new Set(d.map((e) => e.seq)).size === 2, "I: both tabs' edits are queued with distinct per-cell sequence numbers");
  await goOnline(ctx); await p1.waitForTimeout(5000);
  ok(await cupScore(10) === 6, `I: the later edit (6) wins after both tabs replay (${await cupScore(10)})`);
  ok(await p1.locator(".cup-opsbar").count() === 0 && await p2.locator(".cup-opsbar").count() === 0, "I: no false 'superseded' refusal in either tab");
  ok(!(await p1.evaluate(() => window.__outboxDump())).some((e) => e.hole === 9 && (!e.acked || e.rejected)), "I: the shared outbox is clean");
  ok(p1.errs.length === 0 && p2.errs.length === 0, "I: no page errors");
  await ctx.close(); log("I done");
}

// ===================== CUP3 — second Cup for the review corrections =====================
// P10-A: a Cup is created by a signed-in account, which is its commissioner. A non-playing commissioner account runs
// this Cup (N); Alex is neither in its match nor its commissioner, so J still sees it read-only.
const CUPC = await creatorAcct("Cup Commissioner"), COMMACC = accOf(CUPC, "Cup Commissioner", "");
const cup2 = await post("/api/cup/create", { name: "Upgrade Cup", method: "low", teams: { A: { name: "Team USA", color: "#15392a" }, B: { name: "Europe", color: "#1e5fa8" } }, course: { customCard: { reason: "test scorecard" }, name: "Upgrade GC", where: "", holes: card } }, { "x-account-id": CUPC.id, "x-account-secret": CUPC.secret });
const C2 = cup2.code, ADM2 = cup2.adminToken;
const adm2 = await cupSock(C2); const A2 = (o) => adm2.send({ ...o, token: ADM2 });
A2({ type: "rosterAdd", reqId: "seed2", players: [{ name: "Sam Miller", acctId: SAM.accountId, hcp: 10, team: "A" }, { name: "Bo Larsen", hcp: 4, team: "B" }] });
await sleep(300);
let c2st = await get(`/api/cup/${C2}`);
const BO2 = c2st.roster.find((p) => p.name.startsWith("Bo")).id;
A2({ type: "sessionAdd", name: "Sunday Singles", format: "singles" }); await sleep(150);
c2st = await get(`/api/cup/${C2}`);
A2({ type: "matchAdd", sessionId: c2st.sessions[0].id, sideA: [ME], sideB: [BO2] }); await sleep(150);
c2st = await get(`/api/cup/${C2}`); const MID2 = c2st.matches[0].id;
A2({ type: "score", matchId: MID2, slot: ME, hole: 0, value: 4, basis: 0 }); await sleep(200);
const score2 = async (h) => (await get(`/api/cup/${C2}`)).matches[0].scores[ME]?.[h - 1] ?? null;
const rev2 = async () => (await get(`/api/cup/${C2}`)).matches[0].rev || 0;
const frames2 = (h, since = 0) => INJ.frames.filter((f) => f.t >= since && f.m.type === "score" && f.m.matchId === MID2 && f.m.hole === h - 1);
const commish2 = async (h, v) => { const r = await rev2(); const oc = "cup:c2other:" + h + ":" + Date.now(); A2({ type: "score", matchId: MID2, slot: ME, hole: h - 1, value: v, opId: oc, reqId: oc, scorer: "commish-tablet", seq: Date.now() % 1e6, basis: r }); await sleep(300); };
const switchTo = (pg, acc) => pg.evaluate((a) => { localStorage.setItem("gs:account", JSON.stringify(a)); dispatchEvent(new Event("gs-account")); }, acc);
const lsGet = (pg, k) => pg.evaluate((k) => localStorage.getItem(k), k);
const cellTxt = (pg, h) => pg.evaluate((h) => { const t = [...document.querySelectorAll("table tr")].find((r) => /Sam/.test(r.querySelector("th,td")?.textContent || "")); if (!t) return null; const tds = [...t.querySelectorAll("td")]; return tds.map((x) => x.textContent.trim() + "|" + x.className).join(";;"); }, h);
async function shot2(pg, name) { await shot(pg, name + "_390"); await pg.setViewportSize({ width: 1280, height: 860 }); await pg.waitForTimeout(400); await shot(pg, name + "_1280"); await pg.setViewportSize({ width: 390, height: 844 }); await pg.waitForTimeout(300); }
log("seeded cup 2", C2);

// ===== J. account switch: immediate rebind; previous account's durable + live-only pending ops never shown =====
if (run("J")) {
  const ctx = await newCtx(); const pg = await newPage(ctx);
  await gotoCard(pg, false, C2);
  const samTok = await lsGet(pg, `gs:cup:${C2}:ptoken`);
  ok(!!samTok, "J: Sam holds his seat credential for the Cup");
  const t0 = Date.now();
  INJ.swallow = true;                                         // sent but never acknowledged
  await enter(pg, 2, 6);
  ok(await lastOutcome(pg, "submit") === "sent", `J: a durable op awaiting its ack ('${await lastOutcome(pg, "submit")}')`);
  await pg.evaluate(() => { window.__quota = true; });
  await enter(pg, 3, 7); await waitOutcome(pg, "submit", 2);
  ok(await lastOutcome(pg, "submit") === "failed-storage", `J: a live-only (not stored) op awaiting its ack ('${await lastOutcome(pg, "submit")}')`);
  await pg.evaluate(() => { window.__quota = false; });
  // CUP3 item 6 — the live-only op awaiting its ack is shown pending, never as saved
  const c3 = (await cellTd(pg, 3).getAttribute("class")) || "", v3 = await cellTd(pg, 3).innerText();
  ok(/\bpend\b/.test(c3) && !/\b7\b/.test(v3), `J: the live-only change awaiting its ack is shown pending, its value never presented as saved (${c3} / ${v3})`);
  await cellBtn(pg, 3).click(); await pg.waitForTimeout(300);
  const chip = await pg.locator(`${ED}`).innerText().catch(() => "");
  ok(!/\bSaved\b/.test(chip.replace(/Saved on this device/g, "")), `J: the editor never calls it saved ("${chip.replace(/\s+/g, " ").slice(0, 90)}")`);
  await pg.locator(`${ED} .cell-done`).click().catch(() => {}); await pg.waitForTimeout(200);
  ok(/\bpend\b/.test(await cellTd(pg, 2).getAttribute("class") || ""), "J: the durable op awaiting its ack is pending");
  // --- account switch to Alex while both are unacknowledged ---
  await switchTo(pg, ALEXACC); await pg.waitForTimeout(1500);
  ok(await lsGet(pg, `gs:cup:${C2}:ptoken`) !== samTok, "J: Sam's seat credential is no longer the active credential for the Cup");
  ok(JSON.parse(await lsGet(pg, `gs:cupseat:${SAM.accountId}:${C2}`) || "{}").ptoken === samTok, "J: ... it is kept for Sam (per-account stash), not deleted");
  await pg.locator(".hx-seg .seg-btn", { hasText: "Scorecard" }).click().catch(() => {}); await pg.waitForTimeout(400);   // the match view remounted for Alex
  const note = await pg.locator(".mv-cardnote").first().innerText().catch(() => "");
  ok(/Watching live/.test(note), `J: the screen rebinds at once: Alex isn't in this match, so it is read-only ("${note}")`);
  ok(await pg.locator("button.scard-tap").count() === 0 && await pg.locator(ED).count() === 0, "J: no score editor or editable cell for Alex");
  const row = (await cellTxt(pg)) || "";
  ok(!/\bpend\b/.test(row) && !/(^|;)6\|/.test(row) && !/(^|;)7\|/.test(row), "J: Sam's pending values (durable 6, live-only 7) are NOT displayed to Alex");
  ok(await pg.locator(".cup-opsbar").count() === 0 && await pg.locator(".cup-saving").count() === 0, "J: no 'Saving…' or refusal list of Sam's ops for Alex");
  await shot2(pg, "account_switch_rebind");
  ok(frames2(2, t0).length === 1 && frames2(3, t0).length === 1, "J: nothing re-sent under Alex (wire log)");
  // --- Sam comes back: same credential restored, both ops shown again and delivered ---
  INJ.swallow = false;
  await switchTo(pg, SAMACC); await pg.waitForTimeout(3000);
  ok(await lsGet(pg, `gs:cup:${C2}:ptoken`) === samTok, "J: switching back restores Sam's SAME seat credential");
  ok(await score2(2) === 6, `J: Sam's durable op is delivered once he's back (${await score2(2)})`);
  ok(await score2(3) === 7, `J: ... and his live-only op (kept for the session) too (${await score2(3)})`);
  ok(frames2(2, t0).every((f) => f.m.ptoken === samTok), "J: every frame of Sam's op carried Sam's credential");
  ok(pg.errs.length === 0, `J: no page errors (${pg.errs.join("|")})`);
  await ctx.close(); log("J done");
}

// ===== K. stale UI callbacks after an account switch =====
if (run("K")) {
  const ctx = await newCtx(); const pg = await newPage(ctx);
  await gotoCard(pg, false, C2);
  await goOffline(ctx, pg); await enter(pg, 4, 5);
  await commish2(4, 3);
  await goOnline(ctx); await pg.waitForTimeout(4000);
  ok(/You entered 5 · Saved on another phone: 3/.test(await opsbar(pg)), "K: superseded refusal listed with both values");
  const t0 = Date.now();
  const nr = (await outcomes(pg)).length;
  // Alex signs in and, before the screen re-renders, the old buttons (closures captured for Sam) are activated
  await pg.evaluate((a) => { localStorage.setItem("gs:account", JSON.stringify(a)); document.querySelector(".cup-opsbar .cf-keep").click(); document.querySelector(".cup-opsbar .cf-use").click(); }, ALEXACC);
  await pg.waitForTimeout(1500);
  const oc = (await outcomes(pg)).slice(nr);
  ok(oc.some((o) => o.kind === "retry" && o.outcome === "identity-mismatch"), `K: stale Keep mine -> identity-mismatch (${JSON.stringify(oc)})`);
  ok(oc.some((o) => o.kind === "discard" && o.outcome === "identity-mismatch"), "K: stale Use saved -> identity-mismatch");
  const d = (await pg.evaluate(() => window.__outboxDump())).filter((e) => e.code === "cup:" + C2 && e.hole === 3);
  ok(d.length === 1 && d[0].rejected === "superseded" && d[0].ctx.acct === SAM.accountId, "K: the op is untouched: still Sam's, still refused (not moved to Alex, not discarded)");
  ok(frames2(4, t0).length === 0 && await score2(4) === 3, "K: nothing was sent");
  await switchTo(pg, SAMACC); await pg.waitForTimeout(1500);
  ok(/You entered 5 · Saved on another phone: 3/.test(await opsbar(pg)), "K: back as Sam, the choice is offered again");
  await shot2(pg, "superseded_choice");
  const cs = await contrast(pg, ".cup-opsbar .conflictbar-h, .cup-opsbar .conflict-vals, .cup-opsbar .conflict-what, .cup-opsbar button");
  ok(cs.worst >= 4.5, `K: choice text contrast >= 4.5:1 (${cs.worst.toFixed(2)} ${cs.which})`);
  await pg.locator(".cup-opsbar .cf-keep").first().click(); await pg.waitForTimeout(2000);
  ok(await score2(4) === 5, "K: Keep mine (by Sam) saves 5");
  ok(pg.errs.length === 0, `K: no page errors (${pg.errs.join("|")})`);
  await ctx.close(); log("K done");
}

// ===== L. a refusal that can't be stored stays visible for the session and is retried to storage =====
if (run("L")) {
  const ctx = await newCtx(); const pg = await newPage(ctx);
  await gotoCard(pg, false, C2);
  await goOffline(ctx, pg); await enter(pg, 5, 5);
  await commish2(5, 4);
  await pg.evaluate(() => { window.__quota = true; });
  const t0 = Date.now();
  await goOnline(ctx); await pg.waitForTimeout(4000);
  const bar = await opsbar(pg);
  ok(/You entered 5 · Saved on another phone: 4/.test(bar), `L: the refusal is listed although storage refused to record it ("${bar.replace(/\s+/g, " ").slice(0, 100)}")`);
  const d1 = (await pg.evaluate(() => window.__outboxDump())).filter((e) => e.code === "cup:" + C2 && e.hole === 4);
  ok(d1.length === 1 && !d1[0].rejected && !d1[0].acked, "L: (storage still holds it as un-sent: the refusal is only in memory)");
  await pg.waitForTimeout(3000);
  ok(frames2(5, t0).length === 1, `L: the refused op is NOT resent while its refusal is only in memory (${frames2(5, t0).length})`);
  await pg.evaluate(() => { window.__quota = false; }); await pg.waitForTimeout(5500);
  const d2 = (await pg.evaluate(() => window.__outboxDump())).filter((e) => e.code === "cup:" + C2 && e.hole === 4);
  ok(d2.length === 1 && d2[0].rejected === "superseded" && d2[0].serverValue === 4, "L: once storage recovers the refusal is written (rejected superseded, stored value 4)");
  await pg.locator(".cup-opsbar .cf-use").first().click(); await pg.waitForTimeout(800);
  ok(await pg.locator(".cup-opsbar").count() === 0 && !(await pg.evaluate(() => window.__outboxDump())).some((e) => e.code === "cup:" + C2 && e.hole === 4), "L: Use saved resolves it");
  ok(pg.errs.length === 0, `L: no page errors (${pg.errs.join("|")})`);
  await ctx.close(); log("L done");
}

// ===== M. protocol upgrade: a simulated OLDER client (no basis) =====
if (run("M")) {
  const ctx = await newCtx(); const pg = await newPage(ctx);
  await gotoCard(pg, false, C2);
  await pg.evaluate(() => sessionStorage.setItem("__legacy", "1"));
  const t0 = Date.now();
  await enter(pg, 6, 5); await pg.waitForTimeout(1500);
  ok(frames2(6, t0).length >= 1 && frames2(6, t0).every((f) => !("basis" in f.m)), "M: the simulated old client sends no basis (wire log)");
  ok(await score2(6) === 5, "M: an old client's first-time write still works (5)");
  await goOffline(ctx, pg); await enter(pg, 6, 6);           // queued by the old client
  await commish2(6, 4);                                       // a newer protected score from another device
  await goOnline(ctx); await pg.waitForTimeout(4000);
  ok(await score2(6) === 4, `M: the old client's delayed op did NOT overwrite the newer protected score (${await score2(6)})`);
  const up = await pg.locator(".cup-upgrade").first().innerText().catch(() => "");
  ok(/Update the app to send these scores/.test(up) && /Reload to update/.test(up), `M: the app shows the update requirement ("${up.replace(/\s+/g, " ")}")`);
  const d1 = (await pg.evaluate(() => window.__outboxDump())).filter((e) => e.code === "cup:" + C2 && e.hole === 5 && e.value === 6);
  ok(d1.length === 1 && d1[0].rejected === "upgrade-required", "M: the queued score is kept on the device (refused upgrade-required)");
  await pg.waitForTimeout(2500);
  ok(frames2(6, t0).filter((f) => f.m.value === 6).length === 1, "M: not resent in a loop by the same (old) page");
  await shot2(pg, "upgrade_required");
  const cu = await contrast(pg, ".cup-upgrade b, .cup-upgrade em, .cup-upgrade button");
  ok(cu.worst >= 4.5, `M: notice contrast >= 4.5:1 (${cu.worst.toFixed(2)} ${cu.which})`);
  await pg.evaluate(() => document.documentElement.setAttribute("data-appearance", "apex"));
  const cud = await contrast(pg, ".cup-upgrade b, .cup-upgrade em, .cup-upgrade button");
  await pg.evaluate(() => document.documentElement.setAttribute("data-appearance", "coastal"));
  ok(cud.worst >= 4.5, `M: notice contrast >= 4.5:1 in daylight (${cud.worst.toFixed(2)})`);
  // Home indicator explains it too
  await pg.evaluate(() => { location.hash = ""; }); await pg.waitForTimeout(1500);
  ok(/need the app update/.test(await pg.locator(".cupops-ind").innerText().catch(() => "")), "M: Home lists it as needing the app update");
  await shot(pg, "upgrade_required_home_390");
  // the update: the new client (basis on the wire) loads; the queued score is replayed WITH a basis
  await pg.evaluate(() => sessionStorage.removeItem("__legacy"));
  const t1 = Date.now();
  await gotoCard(pg, true, C2); await pg.waitForTimeout(3500);
  const rf = frames2(6, t1).filter((f) => f.m.value === 6);
  ok(rf.length >= 1 && rf.every((f) => typeof f.m.basis === "number"), "M: after the reload the queued score is replayed with a basis");
  ok(await score2(6) === 4, "M: ... through the revision gate: still no silent overwrite");
  ok(/You entered 6 · Saved on another phone: 4/.test(await opsbar(pg)), "M: the golfer chooses: both values shown");
  await pg.locator(".cup-opsbar .cf-keep").first().click(); await pg.waitForTimeout(2000);
  ok(await score2(6) === 6, "M: Keep mine sends 6 with a fresh basis");
  ok(pg.errs.length === 0, `M: no page errors (${pg.errs.join("|")})`);
  await ctx.close(); log("M done");
}

// ===== N. commissioner "Correct a result" goes through the durable queue =====
if (run("N")) {
  const ctx = await newCtx(COMMACC); const pg = await newPage(ctx);   // the commissioner (account + token), not a player
  await ctx.addInitScript(([c, t]) => { if (!localStorage.getItem("gs:cup:" + c + ":token")) localStorage.setItem("gs:cup:" + c + ":token", t); }, [C2, ADM2]);
  await pg.goto(`${base}/#/cup/${C2}`, { waitUntil: "domcontentloaded" }); await pg.waitForTimeout(2500);
  await pg.locator('button[aria-label="Setup"]').click(); await pg.waitForTimeout(400);
  if (!(await pg.locator(".cupl-final").count())) { await pg.locator(".cuc-head", { hasText: "Finalize the Cup" }).click(); await pg.waitForTimeout(300); }
  const fill = async (v, why) => {
    if (!(await pg.locator(".cupl-corr select").count())) { await pg.locator(".cupl-corr .linkbtn", { hasText: "Correct a result" }).click(); await pg.waitForTimeout(200); }
    const opt = await pg.locator(".cupl-corr select").first().locator("option").nth(1).getAttribute("value");
    await pg.locator(".cupl-corr select").first().selectOption(opt); await pg.waitForTimeout(100);
    await pg.locator(".cupl-corr-row select").first().selectOption(ME);
    await pg.locator(".cupl-corr-row select").nth(1).selectOption("0");
    await pg.locator(".cupl-corr-row input").fill(String(v));
    await pg.locator('.cupl-corr input[placeholder^="Reason"]').fill(why);
    await pg.locator(".cupl-corr .primary").click();
  };
  await goOffline(ctx, pg);
  const t0 = Date.now();
  await fill(3, "Card check offline"); await pg.waitForTimeout(800);
  ok(await lastOutcome(pg, "submit") === "durable", `N: an offline correction is kept in the durable queue ('${await lastOutcome(pg, "submit")}')`);
  ok(/Saved on this device/.test(await pg.locator(".cupl-corr-st").innerText().catch(() => "")), "N: ... with an honest status");
  const d = (await pg.evaluate(() => window.__outboxDump())).filter((e) => e.code === "cup:" + C2 && e.hole === 0 && e.value === 3);
  ok(d.length === 1 && d[0].extra?.reason === "Card check offline" && d[0].ctx?.adm, "N: queued with its reason and the commissioner identity context (token fingerprint)");
  await goOnline(ctx); await pg.waitForTimeout(4000);
  const st2 = await get(`/api/cup/${C2}`);
  ok(st2.matches[0].scores[ME][0] === 3 && (st2.audit || []).some((a) => a.reason === "Card check offline" && a.to === 3), `N: delivered on reconnect, applied and audited (${st2.matches[0].scores[ME][0]} ${JSON.stringify(st2.audit)} ${JSON.stringify(await outcomes(pg))} ${JSON.stringify((await pg.evaluate(() => window.__outboxDump())).filter((e) => e.hole === 0))})`);
  const f = INJ.frames.filter((x) => x.t >= t0 && x.m.type === "score" && x.m.matchId === MID2 && x.m.hole === 0);
  ok(f.length >= 1 && f.every((x) => x.m.token === ADM2 && typeof x.m.basis === "number" && x.m.reason === "Card check offline"), "N: sent with the commissioner credential, a basis and the reason");
  ok(/Saved and recorded/.test(await pg.locator(".cupl-corr-st").innerText().catch(() => "")), "N: status turns to saved after the ack");
  ok(pg.errs.length === 0, `N: no page errors (${pg.errs.join("|")})`);
  await ctx.close(); log("N done");
}
adm2.ws.close();

adm.ws.close();
await browser.close(); server.close(); await mf.dispose();
console.log(`\nP0-CUP Cup ops recovery (running app): ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
