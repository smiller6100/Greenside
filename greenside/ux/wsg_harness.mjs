// Workstream G — shared set-up for the running-app tests: the built SPA served from dist/, the real worker in
// miniflare behind the same origin (HTTP and WebSocket), and helpers. Nothing here reaches the network.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { evidenceDir } from "./evidence_dir.mjs";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { createRequire } from "node:module";
import pw from "/opt/npm-tools/node_modules/playwright/index.js";
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { blockProduction } from "./p12_netguard.mjs";
const require = createRequire(import.meta.url);
export const { chromium } = pw;
export const jsQR = require("jsqr"); export const { PNG } = require("pngjs"); export const QRCode = require("qrcode");

export async function startApp(port) {
  const ROOT = process.cwd(), DIST = join(ROOT, "dist"), DO = (c) => ({ className: c, useSQLite: true });
  const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
    outboundService: () => new Response("no network in test", { status: 599 }),
    durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
  await mf.ready;
  const base = `http://127.0.0.1:${port}`;
  const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
  let ipn = 0; const ip = () => `198.51.100.${(++ipn) % 250 + 1}`;
  const server = createServer(async (req, res) => {
    try {
      const u = new URL(req.url, base);
      if (u.pathname.startsWith("/api")) {
        const c = []; for await (const x of req) c.push(x); const body = Buffer.concat(c);
        const r = await mf.dispatchFetch(`${base}${req.url}`, { method: req.method, headers: { ...req.headers, "cf-connecting-ip": ip() }, body: (req.method === "GET" || req.method === "HEAD") ? undefined : body });
        const buf = Buffer.from(await r.arrayBuffer());
        res.statusCode = r.status; res.setHeader("content-type", r.headers.get("content-type") || "application/json"); res.end(buf); return;
      }
      let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
      res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p));
    } catch (e) { res.statusCode = 500; res.end(String(e)); }
  });
  const wss = new WebSocketServer({ noServer: true });
  server.on("upgrade", (req, socket, head) => { wss.handleUpgrade(req, socket, head, async (client) => {
    const early = []; let mws = null;
    client.on("message", (data) => { const t = typeof data === "string" ? data : data.toString(); if (mws) { try { mws.send(t); } catch {} } else early.push(t); });
    try { const r = await mf.dispatchFetch(`${base}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": ip() } });
      mws = r.webSocket; if (!mws) { client.close(); return; } mws.accept();
      mws.addEventListener("message", (e) => { try { client.send(e.data); } catch {} }); mws.addEventListener("close", () => { try { client.close(); } catch {} });
      for (const t of early.splice(0)) { try { mws.send(t); } catch {} } client.on("close", () => { try { mws.close(); } catch {} });
    } catch { try { client.close(); } catch {} } }); });
  await new Promise((r) => server.listen(port, "127.0.0.1", r));
  const J = async (r) => { const t = await r.text(); try { return { status: r.status, ...JSON.parse(t) }; } catch { return { status: r.status, _text: t }; } };
  const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
  const api = (p, a, b, method) => mf.dispatchFetch(base + p, { method: method || (b ? "POST" : "GET"), headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": ip() }, body: b ? JSON.stringify(b) : undefined }).then(J);
  const signup = async (username, name) => { const d = await api("/api/account/signup", null, { username, password: "secret123", name }); if (!d.ok) throw new Error("signup failed: " + username); await api("/api/account/name", { id: d.accountId, secret: d.secret }, { name }); return { id: d.accountId, secret: d.secret, name, username }; };
  // A browser context for one device: production blocked, no outside fonts or tiles, optional signed-in account.
  const newCtx = async (browser, w, h, { acc = null, mode = "coastal", storage = {}, extra = {} } = {}) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, acceptDownloads: true, ...extra });
    const net = await blockProduction(ctx);
    await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline/, (r) => r.abort());
    await ctx.addInitScript((a) => { try {
      if (a.acc) localStorage.setItem("gs:account", JSON.stringify(a.acc));
      if (a.mode && a.mode !== "coastal") localStorage.setItem("gs:appearance", a.mode);
      for (const [k, v] of Object.entries(a.storage)) if (localStorage.getItem(k) == null) localStorage.setItem(k, v);
    } catch {} }, { acc, mode, storage });
    ctx._net = net;
    return ctx;
  };
  const stop = async () => { await new Promise((r) => server.close(r)); wss.close(); await mf.dispose(); };
  return { mf, base, api, signup, newCtx, stop };
}
export const shotDir = () => { const d = evidenceDir(process.cwd(), "p12", "final"); mkdirSync(d, { recursive: true }); return d; };
export const until = async (f, ms = 8000) => { const t = Date.now(); for (;;) { const v = await f(); if (v || Date.now() - t > ms) return v; await new Promise((r) => setTimeout(r, 60)); } };
/** true when two DOMRect-like boxes share any area */
export const overlaps = (a, b) => !!a && !!b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** A Y4M video (the format Chromium's fake camera plays) showing one QR code on a white card. */
export function qrVideo(text, { w = 640, h = 480, frames = 6 } = {}) {
  const q = QRCode.create(text, { errorCorrectionLevel: "M" }); const n = q.modules.size, d = q.modules.data;
  const cell = Math.floor(Math.min(w, h) * 0.8 / (n + 8)), side = cell * n, ox = Math.floor((w - side) / 2), oy = Math.floor((h - side) / 2);
  const Y = Buffer.alloc(w * h, 235);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (d[r * n + c]) for (let y = 0; y < cell; y++) Y.fill(16, (oy + r * cell + y) * w + ox + c * cell, (oy + r * cell + y) * w + ox + (c + 1) * cell);
  const UV = Buffer.alloc((w / 2) * (h / 2) * 2, 128);
  const parts = [Buffer.from(`YUV4MPEG2 W${w} H${h} F10:1 Ip A1:1 C420jpeg\n`)];
  for (let i = 0; i < frames; i++) parts.push(Buffer.from("FRAME\n"), Y, UV);
  return Buffer.concat(parts);
}
export const decodePng = (buf) => { const png = PNG.sync.read(buf); const r = jsQR(new Uint8ClampedArray(png.data), png.width, png.height); return { text: r ? r.data : null, width: png.width, height: png.height }; };
