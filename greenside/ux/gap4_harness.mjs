// GAP STREAM 4 — shared set-up for its running-app tests: the built SPA from dist/, the real worker in miniflare behind
// the same origin (HTTP and WebSocket), a platform owner (so the GS2 Test Golf Club exists), and helpers.
// Nothing here reaches the network; every browser context blocks production (ux/p12_netguard.mjs).
import { seedCourse } from "../worker/_seed.mjs";
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { evidenceDir } from "./evidence_dir.mjs";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { tmpdir } from "node:os";
import pw from "/opt/npm-tools/node_modules/playwright/index.js";
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { blockProduction } from "./p12_netguard.mjs";
import { withAi } from "./ai_stub.mjs";
export const { chromium } = pw;

export async function startApp(port, { bindings = {}, dist = null, fixedIp = null, outbound = null, ai = null } = {}) {
  const ROOT = process.cwd(), DIST = dist || join(ROOT, "dist"), DO = (c) => ({ className: c, useSQLite: true });
  const PERSIST = mkdtempSync(join(tmpdir(), "gap4app-"));
  const aiSeen = [];
  const boot = (o) => { if (!ai) return new Miniflare(o); const w = withAi(o, ai); aiSeen.push(w.seen); return new Miniflare(w.options); };
  const mk = (extra) => boot({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", durableObjectsPersist: PERSIST,
    bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", ...bindings, ...extra }, outboundService: outbound || (() => new Response("no network in test", { status: 599 })),
    durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
  let mf = mk({}); await mf.ready;
  const base = `http://127.0.0.1:${port}`;
  let ipn = 0; const ip = () => fixedIp || `198.51.100.${(++ipn) % 250 + 1}`;
  const J = async (r) => { const t = await r.text(); try { return { status: r.status, ...JSON.parse(t) }; } catch { return { status: r.status, _text: t }; } };
  const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
  const api = (p, a, b, method, h = {}) => mf.dispatchFetch(base + p, { method: method || (b ? "POST" : "GET"), headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": ip(), ...h }, body: b ? JSON.stringify(b) : undefined }).then(J);
  const signup = async (username, name) => { const d = await api("/api/account/signup", null, { username, password: "secret123", name }); if (!d.ok) throw new Error("signup failed: " + username); return { id: d.accountId, secret: d.secret, name, username }; };
  /** one of the worker's own objects, for facts no public address sets up */
  const object = async (ns, name) => { const n = await mf.getDurableObjectNamespace(ns); return n.get(n.idFromName(name)); };
  /** restart the worker on the same storage with this account as the platform owner */
  const makeOwner = async (a) => { await mf.dispose(); mf = mk({ PLATFORM_OWNERS: a.id }); await mf.ready; };
  const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
  const server = createServer(async (req, res) => {
    try {
      const u = new URL(req.url, base);
      if (u.pathname.startsWith("/api")) {
        const c = []; for await (const x of req) c.push(x); const body = Buffer.concat(c);
        const r = await mf.dispatchFetch(`${base}${req.url}`, { method: req.method, headers: { ...req.headers, "cf-connecting-ip": ip() }, body: (req.method === "GET" || req.method === "HEAD") ? undefined : body });
        const buf = Buffer.from(await r.arrayBuffer());
        res.statusCode = r.status; res.setHeader("content-type", r.headers.get("content-type") || "application/json");
        const cd = r.headers.get("content-disposition"); if (cd) res.setHeader("content-disposition", cd);
        res.end(buf); return;
      }
      let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
      res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p));
    } catch (e) { res.statusCode = 500; res.end(String(e)); }
  });
  const wss = new WebSocketServer({ noServer: true });
  // The worker answers the upgrade FIRST: when it refuses (a missing round, a test-club round without its ticket) the
  // browser's handshake fails with that status, exactly as it does against the deployed worker. Only an accepted
  // socket is bridged.
  server.on("upgrade", async (req, socket, head) => {
    let r = null; try { r = await mf.dispatchFetch(`${base}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": ip() } }); } catch { r = null; }
    const mws = r && r.webSocket;
    if (!mws) { try { socket.write(`HTTP/1.1 ${r ? r.status : 502} Refused\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); socket.destroy(); } catch {} return; }
    const pending = []; let client = null; mws.accept();
    mws.addEventListener("message", (e) => { if (client) { try { client.send(e.data); } catch {} } else pending.push(e.data); });
    mws.addEventListener("close", (e) => { const go = () => { try { client.close(e.code >= 4000 ? e.code : 1000); } catch {} }; if (client) go(); else pending.push({ close: go }); });
    wss.handleUpgrade(req, socket, head, (c) => {
      client = c;
      c.on("message", (data) => { try { mws.send(typeof data === "string" ? data : data.toString()); } catch {} });
      c.on("close", () => { try { mws.close(); } catch {} });
      for (const x of pending.splice(0)) { if (x && x.close) x.close(); else { try { c.send(x); } catch {} } }
    });
  });
  await new Promise((r) => server.listen(port, "127.0.0.1", r));
  /** A browser context for one device: production blocked, no outside fonts / tiles, optional signed-in account. */
  const newCtx = async (browser, w, h, { acc = null, mode = "coastal", storage = {}, extra = {} } = {}) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, acceptDownloads: true, hasTouch: w < 720, ...extra });
    ctx._net = await blockProduction(ctx);
    await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|services\.arcgis/, (r) => r.abort());
    await ctx.addInitScript((a) => { try {
      if (sessionStorage.getItem("__g4")) return; sessionStorage.setItem("__g4", "1");
      if (a.acc) localStorage.setItem("gs:account", JSON.stringify(a.acc));
      if (a.mode && a.mode !== "coastal") localStorage.setItem("gs:appearance", a.mode);
      for (const [k, v] of Object.entries(a.storage)) localStorage.setItem(k, v);
    } catch {} }, { acc, mode, storage });
    ctx._dialogs = [];
    ctx.on("page", (pg) => { pg.on("dialog", (d) => { ctx._dialogs.push(d.type() + ": " + d.message()); d.dismiss().catch(() => {}); }); pg.on("pageerror", (e) => console.log("  PAGEERR", String(e).slice(0, 200))); pg.setDefaultTimeout(10000); });
    return ctx;
  };
  const stop = async () => { await new Promise((r) => server.close(r)); wss.close(); await mf.dispose(); try { rmSync(PERSIST, { recursive: true, force: true }); } catch {} };
  /** the course catalog directly: to store a record exactly as an old one is stored, which no request can do */
  const catalog = async (p, body) => { const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const r = await ns.get(ns.idFromName("global")).fetch("https://do/" + p, body ? { method: "POST", body: JSON.stringify(body) } : {}); return r.json(); };
  return { seed: (c) => seedCourse(mf, c), base, api, signup, makeOwner, object, newCtx, stop, catalog, aiCalls: () => aiSeen.flat() };
}
export const shotDir = () => { const d = evidenceDir(process.cwd(), "p12", "final"); mkdirSync(d, { recursive: true }); return d; };
export const until = async (f, ms = 8000) => { const t = Date.now(); for (;;) { const v = await f(); if (v || Date.now() - t > ms) return v; await new Promise((r) => setTimeout(r, 60)); } };
export const T = (id) => `[data-testid="${id}"]`;
// The box of an element once it is on screen and has stopped moving. Measuring in the instant a sheet opens read it
// mid-slide (a 44px Close button measured 43.99999 during the transform), and measuring a control while its panel
// re-rendered returned no box at all; both failed only on a busy machine. Wait for the state, then measure.
export const settledBox = async (loc, ms = 8000) => {
  await loc.waitFor({ state: "visible", timeout: ms });
  const t = Date.now(); let prev = null;
  for (;;) {
    const b = await loc.boundingBox().catch(() => null);
    if (b && prev && b.x === prev.x && b.y === prev.y && b.width === prev.width && b.height === prev.height) return b;
    if (Date.now() - t > ms) return b;
    prev = b; await new Promise((r) => setTimeout(r, 80));
  }
};
// (a page that is being loaded again has no body for an instant: wait for it, do not stop)
export const text = async (pg) => { for (let i = 0; ; i++) { const t = await pg.evaluate(() => (document.body ? document.body.innerText.replace(/\s+/g, " ") : null)); if (t !== null) return t; if (i > 100) throw new Error("the page has no body after 5 s"); await new Promise((r) => setTimeout(r, 50)); } };
export const noHScroll = (pg) => pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
