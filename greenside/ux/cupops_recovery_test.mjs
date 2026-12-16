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
// Screenshots (390x844 + 1280, signature + daylight) -> docs/review/cupops2/.
// Run (after `npx vite build` + the worker bundle): CR_PORT=8963 node ux/cupops_recovery_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) { PASS++; } else { FAIL++; console.log("  FAIL:", m); } };
const _t0 = Date.now(); const log = (...a) => console.log("[" + ((Date.now() - _t0) / 1000).toFixed(1) + "s]", ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = Number(process.env.CR_PORT || 8963), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = join(ROOT, "docs/review/cupops2"); mkdirSync(SHOTS, { recursive: true });
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;

// ---- failure-injecting, frame-logging proxy ----
const INJ = { blockWs: false, frames: [] };
const clients = new Set();
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => {
  if (INJ.blockWs) { socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, async (client) => {
    clients.add(client); client.on("close", () => clients.delete(client));
    const early = []; let mws = null;
    const onC = (d) => { const s = typeof d === "string" ? d : d.toString(); try { INJ.frames.push({ t: Date.now(), m: JSON.parse(s) }); } catch {} if (mws) { try { mws.send(s); } catch {} } else early.push(s); };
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
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status }; } };
let ipn = 60; const fip = () => `198.51.100.${(++ipn) % 250 + 1}`;
const post = async (p, b) => J(await mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": fip() }, body: JSON.stringify(b || {}) }));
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
const cup = await post("/api/cup/create", { name: "Recovery Cup", method: "low", teams: { A: { name: "Team USA", color: "#15392a" }, B: { name: "Europe", color: "#1e5fa8" } }, course: { name: "Recovery GC", where: "", holes: card } });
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
  if (noIdb) { try { Object.defineProperty(IDBFactory.prototype, "open", { configurable: true, value: function () { throw new DOMException("IndexedDB unavailable", "InvalidStateError"); } }); } catch {} }
  window.__outboxDump = () => new Promise((res) => { setTimeout(() => res([]), 4000); try { const r = indexedDB.open("gss-outbox", 1); r.onsuccess = () => { const db = r.result; try { const q = db.transaction("kv", "readonly").objectStore("kv").getAll(); q.onsuccess = () => { db.close(); res(q.result.filter((v) => v && v.opId)); }; q.onerror = () => res([]); } catch { res([]); } }; r.onerror = () => res([]); } catch { res([]); } });
};

const browser = await chromium.launch();
async function newCtx(acc = SAMACC, { noIdb = false, w = 390, h = 844 } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|services\.arcgis/, (r) => r.abort());
  await ctx.route(/\/api\/(holemap|weather|geocode|courses)/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"available":false}' }));
  await ctx.addInitScript(INIT, [acc, noIdb]);
  return ctx;
}
async function newPage(ctx) { const pg = await ctx.newPage(); pg.setDefaultTimeout(6000); pg.errs = []; pg.on("pageerror", (e) => pg.errs.push(String(e).slice(0, 160))); return pg; }
async function gotoCard(pg, reload = false) {
  await pg.goto(`${base}/#/cup/${C}`, { waitUntil: "domcontentloaded", timeout: 20000 });
  if (reload) await pg.reload({ waitUntil: "domcontentloaded", timeout: 20000 });
  await pg.waitForSelector(".cuph", { timeout: 10000 }).catch(() => {});
  await pg.waitForFunction((c) => !!localStorage.getItem("gs:cup:" + c + ":ptoken"), C, { timeout: 8000 }).catch(() => {});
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
  for (const ap of ["signature", "daylight"]) {
    await pg.evaluate((a) => { document.documentElement.setAttribute("data-appearance", a); }, ap);
    await pg.waitForTimeout(150);
    await pg.screenshot({ path: join(SHOTS, `${name}_${ap}.png`) });
  }
  await pg.evaluate(() => document.documentElement.setAttribute("data-appearance", "signature"));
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

// ===== A. account switch during an unfinished IndexedDB transaction =====
{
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
{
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
{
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
{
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
  ok(/Changed on another device/.test(bar) && /tried 5/.test(bar), `D: the refusal is listed as superseded with what was tried ("${bar.replace(/\s+/g, " ").slice(0, 120)}")`);
  ok(/\battn\b/.test(await cellTd(pg, 9).getAttribute("class") || ""), "D: the card cell needs attention");
  await shot(pg, "superseded_390");
  const cs = await contrast(pg, ".cup-opsbar .conflictbar-h, .cup-opsbar .conflict-vals, .cup-opsbar .conflict-what, .cup-opsbar button");
  ok(cs.worst >= 4.5, `D: refusal text contrast >= 4.5:1 (${cs.worst.toFixed(2)} ${cs.which})`);
  // E1: retry with storage AND send failing
  await pg.evaluate(() => { window.__quota = true; }); await goOffline(ctx, pg);
  const nr = (await outcomes(pg)).filter((x) => x.kind === "retry").length;
  await pg.locator(".cup-opsbar .cf-keep").first().click(); await waitOutcome(pg, "retry", nr + 1);
  ok(await lastOutcome(pg, "retry") === "failed-send", `E: retry with storage + send failing -> 'failed-send' (${await lastOutcome(pg, "retry")})`);
  ok(/tried 5/.test(await opsbar(pg)), "E: the ORIGINAL refusal is still listed");
  const d1 = await pg.evaluate(() => window.__outboxDump());
  ok(d1.some((e) => e.hole === 8 && e.rejected === "superseded" && e.value === 5), "E: ... and still in IndexedDB");
  ok(!d1.some((e) => e.hole === 8 && !e.rejected), "E: no half-made replacement was stored");
  // refresh (storage healthy again after reload; still offline)
  await pg.evaluate(() => { window.__quota = false; });
  await goOnline(ctx); await gotoCard(pg, true); await pg.waitForTimeout(1500);
  ok(/tried 5/.test(await opsbar(pg)), "E: after a refresh the original refusal is still there");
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
{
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
{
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
{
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
  await pg.evaluate(() => document.documentElement.setAttribute("data-appearance", "daylight"));
  const cid = await contrast(pg, ".cupops-ind .cupops-h, .cupops-ind b, .cupops-ind em");
  ok(cid.worst >= 4.5, `H: indicator contrast >= 4.5:1 in daylight (${cid.worst.toFixed(2)})`);
  await pg.evaluate(() => document.documentElement.setAttribute("data-appearance", "battery"));
  const cib = await contrast(pg, ".cupops-ind .cupops-h, .cupops-ind b, .cupops-ind em");
  ok(cib.worst >= 4.5, `H: indicator contrast >= 4.5:1 in battery saver (${cib.worst.toFixed(2)})`);
  await pg.evaluate(() => document.documentElement.setAttribute("data-appearance", "signature"));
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
  ok(/\battn\b/.test(await cellTd(pg, 13).getAttribute("class").catch(() => "") || "") && /tried 5/.test(await opsbar(pg)), "H: ... straight on that match's Scorecard, with the refusal and Try again / Discard");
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
{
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

adm.ws.close();
await browser.close(); server.close(); await mf.dispose();
console.log(`\nP0-CUP Cup ops recovery (running app): ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
