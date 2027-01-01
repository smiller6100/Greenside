// WSF — shared running-app harness for the workstream F journeys (league season, Ryder Cup, shotgun tournament):
// the real worker bundle in miniflare (every Durable Object on SQLite), the built SPA from dist/, an /api + WebSocket
// proxy on one local port, and browser contexts that can never reach production (p12_netguard on every context).
// Nothing here answers for the server: the course catalog, the competition course gate, accounts, leagues, Cups and
// tournaments are the real ones. Build first: npx vite build; npx esbuild worker/index.ts ... worker_bundle.mjs
import { seedCourse } from "../worker/_seed.mjs";
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { evidenceDir } from "./evidence_dir.mjs";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { blockProduction } from "./p12_netguard.mjs";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
export const SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
export const NUMS = PARS.map((_, i) => i + 1);
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".webmanifest": "application/manifest+json", ".ico": "image/x-icon", ".woff2": "font/woff2" };
const DO = (c) => ({ className: c, useSQLite: true });

export async function startApp(ROOT, PORT) {
  const DIST = join(ROOT, "dist");
  const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
    bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1" },
    durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
  await mf.ready;
  let ipn = 0;
  const server = createServer(async (req, res) => {
    try {
      const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
      if (u.pathname.startsWith("/api")) {
        const c = []; for await (const x of req) c.push(x);
        const headers = { ...req.headers, "cf-connecting-ip": `203.0.113.${(++ipn) % 250 + 1}` }; // spread per-IP limits across the test devices
        const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) });
        res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return;
      }
      let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
      res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p));
    } catch (e) { res.statusCode = 500; res.end(String(e)); }
  });
  const wss = new WebSocketServer({ noServer: true, handleProtocols: (protocols) => [...protocols][0] || false });
  server.on("upgrade", (req, socket, head) => {
    wss.handleUpgrade(req, socket, head, async (client) => {
      const early = []; let mws = null;
      client.on("message", (d) => { const s = typeof d === "string" ? d : d.toString(); if (mws) { try { mws.send(s); } catch { /* */ } } else early.push(s); });
      try {
        const h = { Upgrade: "websocket", Connection: "Upgrade" }; if (req.headers["sec-websocket-protocol"]) h["Sec-WebSocket-Protocol"] = req.headers["sec-websocket-protocol"];
        const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: h }); mws = r.webSocket; if (!mws) { client.close(); return; }
        mws.accept(); mws.addEventListener("message", (e) => { try { client.send(e.data); } catch { /* */ } }); mws.addEventListener("close", (e) => { try { if (e && e.code >= 3000 && e.code < 5000) client.close(e.code, String(e.reason || "").slice(0, 60)); else client.close(); } catch { /* */ } }); // app close codes (4404 round not found) reach the browser as they do in production
        for (const s of early.splice(0)) { try { mws.send(s); } catch { /* */ } }
        client.on("close", () => { try { mws.close(); } catch { /* */ } });
      } catch { try { client.close(); } catch { /* */ } }
    });
  });
  await new Promise((r, j) => { server.once("error", j); server.listen(PORT, "127.0.0.1", r); });
  const base = `http://127.0.0.1:${PORT}`;
  const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
  const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
  const ip = () => `198.51.100.${(++ipn) % 250 + 1}`;
  const post = async (p, a, b, h = {}) => J(await mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": ip(), ...auth(a), ...h }, body: JSON.stringify(b || {}) }));
  const get = async (p, a, h = {}) => J(await mf.dispatchFetch(base + p, { headers: { "cf-connecting-ip": ip(), ...auth(a), ...h } }));
  const acct = async (n) => { const d = await post("/api/account/create", null, { name: n }); return { id: d.accountId, secret: d.secret, name: n }; };
  // A golfer's own socket to a round (their seat key): the same protocol the Round screen speaks.
  async function scorer(code, pid, sk) {
    const ws = (await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; const inbox = [];
    ws.accept(); ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
    const waitFor = async (pred, ms = 3000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const i = inbox.findIndex(pred); if (i >= 0) return inbox.splice(i, 1)[0]; await sleep(5); } return null; };
    await sleep(20); ws.send(JSON.stringify({ type: "identify", pid, sk, rid: 1 })); await waitFor((m) => m.type === "identified");
    const score = async (player, hole, value) => { const op = { opId: "op_" + Math.random().toString(36).slice(2, 14), kind: "score", player, hole, value, scorer: "dev", seq: 1, basis: 0 }; ws.send(JSON.stringify({ type: "op", op })); return waitFor((m) => (m.type === "opAck" || m.type === "opConflict") && m.opId === op.opId); };
    return { score, close: () => { try { ws.close(); } catch { /* */ } } };
  }
  // A Cup socket (the protocol the Cup screen speaks). `token` = the commissioner credential when acting as staff.
  async function cupSock(code, token) {
    const ws = (await mf.dispatchFetch(`${base}/api/cup/${code}`, { headers: { Upgrade: "websocket" } })).webSocket; const msgs = []; let rq = 0;
    ws.accept(); ws.addEventListener("message", (e) => { try { msgs.push(JSON.parse(e.data)); } catch { /* */ } });
    const waitFor = async (pred, ms = 4000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const m = msgs.find(pred); if (m) return m; await sleep(10); } return null; };
    const send = (o) => ws.send(JSON.stringify({ ...o, ...(token ? { token } : {}) }));
    const ack = async (o) => { const reqId = "w" + rq++; send({ ...o, reqId }); return waitFor((m) => m.type === "ack" && m.reqId === reqId); };
    return { send, ack, msgs, waitFor, close: () => { try { ws.close(); } catch { /* */ } } };
  }
  // Put a course into the REAL shared catalog (a golfer's round never does), so the course
  // picker finds it and the competition gate can judge events played on it.
  async function bankCourse(o = {}) {
    const name = o.name || "Kestrel Ridge Golf Club", where = o.where || "Madison, WI";
    const holes = PARS.map((par, i) => ({ num: i + 1, par, si: SI[i], yards: par === 3 ? 165 + i : par === 5 ? 520 + i : 385 + i }));
    const tees = [{ name: "Blue", rating: 72.3, slope: 131, holes }, { name: "White", rating: 70.1, slope: 124, holes: holes.map((h) => ({ ...h, yards: h.yards - 25 })) }];
    await seedCourse(mf, { name, where, lat: 43.07, lng: -89.4, holes, tees, defaultTee: "Blue" });
    const r = await post("/api/round", null, { name: "Casual", courseName: name, courseWhere: where, lat: 43.07, lng: -89.4, players: [{ name: "A" }], formats: { gross: true }, course: holes, tees, teeName: "Blue" });
    const found = ((await get(`/api/courses/search?q=${encodeURIComponent(name.split(" ")[0])}`)).courses || []).find((c) => c.name === name) || null;
    return { name, where, holes, tees, created: r.s, id: found?.id || null };
  }
  async function ctxFor(browser, acctX, o = {}) {
    const w = o.w || 390, h = o.h || (w === 390 ? 844 : w >= 1900 ? 1080 : 860);
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: o.dsf || 1, hasTouch: w < 800, ...(o.tz ? { timezoneId: o.tz } : {}) });
    const net = await blockProduction(ctx);
    await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|services\.arcgis|nominatim|\/api\/holemap|\/api\/weather/, (x) => x.abort());
    await ctx.addInitScript(([a, ap]) => { if (!sessionStorage.getItem("__init")) { sessionStorage.setItem("__init", "1"); if (a) localStorage.setItem("gs:account", JSON.stringify(a)); localStorage.setItem("gs:appearance", ap); } }, [acctX ? { id: acctX.id, secret: acctX.secret, name: acctX.name, username: "u" + acctX.id.slice(0, 6) } : null, o.appearance || "coastal"]);
    const pg = await ctx.newPage(); pg.setDefaultTimeout(o.timeout || 10000);
    const errs = [], dialogs = [];
    pg.on("pageerror", (e) => errs.push(String(e)));
    pg.on("dialog", (d) => { dialogs.push(`${d.type()}: ${d.message()}`); d.dismiss().catch(() => {}); }); // a native box is a defect: recorded, never accepted
    return { ctx, pg, errs, dialogs, net };
  }
  const close = async () => { try { server.close(); } catch { /* */ } try { await mf.dispose(); } catch { /* */ } };
  return { mf, base, post, get, acct, scorer, cupSock, bankCourse, ctxFor, close };
}

// ---- rendered-output helpers ----
export const noHScroll = (pg) => pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
/** Visible, enabled buttons / links / inputs inside `sel` smaller than 44px in either direction (hit area = own box or its label). */
export const smallTargets = (pg, sel) => pg.evaluate((s) => {
  const out = [];
  document.querySelectorAll(`${s} button, ${s} a[href], ${s} select, ${s} input:not([type=hidden])`).forEach((el) => {
    if (!(el instanceof HTMLElement) || !el.offsetParent || el.disabled) return;
    let r = el.getBoundingClientRect(); const lab = el.closest("label"); if (lab) { const lr = lab.getBoundingClientRect(); if (lr.width * lr.height > r.width * r.height) r = lr; }
    if (r.width < 1 || r.height < 1) return;
    if (r.width < 43.5 || r.height < 43.5) out.push(`${el.tagName.toLowerCase()}.${String(el.className).split(" ")[0]} "${(el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 24)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
  });
  return out;
}, sel);
/** Small text under 4.5:1 inside `sel` (same measurement as the established gates). */
export const lowContrast = (pg, sel) => pg.evaluate((s) => {
  const parse = (c) => { const m = (c.match(/[\d.]+/g) || [0, 0, 0]).map(Number); const k = /^color\(srgb/.test(c) ? 255 : 1; return { r: m[0] * k, g: m[1] * k, b: m[2] * k, a: m[3] == null ? 1 : m[3] }; };
  const chan = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const lum = (c) => 0.2126 * chan(c.r) + 0.7152 * chan(c.g) + 0.0722 * chan(c.b);
  const bgOf = (el) => { let n = el; while (n) { const cs = getComputedStyle(n); const p = parse(cs.backgroundColor); if (p.a > 0.5) return p; if (cs.backgroundImage && cs.backgroundImage !== "none") { const m = cs.backgroundImage.match(/rgba?\([^)]+\)/); if (m) return parse(m[0]); } n = n.parentElement; } return { r: 0, g: 0, b: 0, a: 1 }; };
  const bad = [];
  document.querySelectorAll(s + " *").forEach((el) => {
    if (!(el instanceof HTMLElement) || el.closest("svg") || !el.offsetParent) return;
    if (![...el.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim())) return;
    const cs = getComputedStyle(el); if (parseFloat(cs.fontSize) >= 24 || el.closest("button:disabled") || parseFloat(cs.opacity) < 1) return;
    const f = parse(cs.color), b = bgOf(el); const L1 = lum(f), L2 = lum(b); const r = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    if (r < 4.5) bad.push(`${el.className || el.tagName}:"${el.textContent.trim().slice(0, 16)}" ${r.toFixed(2)}`);
  });
  return bad;
}, sel);
/** Evidence screenshots go only under docs/review/p12/final/ and only when SHOTS is not "0". */
export function shooter(ROOT) {
  const on = process.env.SHOTS !== "0"; const dir = evidenceDir(ROOT, "p12", "final"); if (on) mkdirSync(dir, { recursive: true });
  return async (pg, name, full = false) => { if (on) await pg.screenshot({ path: join(dir, name + ".png"), fullPage: full }); };
}
