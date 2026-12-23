// Package B B-1 — running-app evidence for the durable-scoring sync states. Boots the real worker + built
// frontend, drives the actual scoring screen, scores holes ONLINE and OFFLINE, and captures the subtle sync
// indicator in each state (LIVE/saving, saved-on-device offline, reconnect). Saves to ux/shots/b1_*.png.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = 8826, DO = (c) => ({ className: c, useSQLite: true });
mkdirSync(join(ROOT, "ux/shots"), { recursive: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
// Bridge browser WebSocket upgrades to the miniflare worker so live scoring connects. `cut` lets the test
// sever connectivity (Playwright's setOffline doesn't drop an already-open localhost socket).
const wss = new WebSocketServer({ noServer: true });
let cut = false; const live = new Set();
globalThis.__cutWs = () => { cut = true; for (const { client, mws } of live) { try { client.close(); } catch { /* */ } try { mws.close(); } catch { /* */ } } live.clear(); };
globalThis.__restoreWs = () => { cut = false; };
server.on("upgrade", (req, socket, head) => {
  if (cut) { try { socket.destroy(); } catch { /* */ } return; }
  wss.handleUpgrade(req, socket, head, async (client) => {
    // Buffer the browser's early frames (identify/claim fire before dispatchFetch resolves) and flush once
    // the worker socket is ready, so no client->server frame is dropped during the async gap.
    const early = []; let mws = null;
    const onClient = (data) => { const s = typeof data === "string" ? data : data.toString(); if (mws) { try { mws.send(s); } catch { /* */ } } else early.push(s); };
    client.on("message", onClient);
    try {
      const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": "203.0.113.9" } });
      mws = r.webSocket; if (!mws) { client.close(); return; }
      mws.accept();
      const pair = { client, mws }; live.add(pair);
      mws.addEventListener("message", (e) => { try { client.send(e.data); } catch { /* */ } });
      mws.addEventListener("close", () => { live.delete(pair); try { client.close(); } catch { /* */ } });
      for (const s of early.splice(0)) { try { mws.send(s); } catch { /* */ } }
      client.on("close", () => { live.delete(pair); try { mws.close(); } catch { /* */ } });
    } catch { try { client.close(); } catch { /* */ } }
  });
});
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return {}; } };

// Create a casual round (creator device) with two players.
// Single-player casual round — the per-hole stepper surface renders deterministically headless (the
// multi-player map entry surface needs a live tile renderer; see the manual Gate-8 walk for that).
const made = await J(await mf.dispatchFetch(base + "/api/round", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Saturday at Pinecrest", players: [{ id: "p1", name: "You", hcp: 12 }], course: Array.from({ length: 9 }, (_, i) => ({ num: i + 1, par: [4,3,5,4,4,3,5,4,4][i], si: i + 1 })), formats: { net: true } }) }));
const code = made.code, adminToken = made.adminToken;

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\./, (r) => r.abort());
await ctx.addInitScript(([c, tok]) => { localStorage.setItem(`gs:me:${c}`, "p1"); localStorage.setItem(`gs:creator:${c}`, "1"); localStorage.setItem(`gs:admin:${c}`, tok); localStorage.setItem(`gs:claimed:${c}`, "1"); }, [code, adminToken]);
const pg = await ctx.newPage();
const shot = (f) => pg.screenshot({ path: join(ROOT, "ux/shots", f) });

await pg.goto(`${base}/#/r/${code}`, { waitUntil: "load", timeout: 20000 });
// Let the service worker install + cache the shell/assets (needed for a true offline reload), then reload
// once online so runtime-cached assets are populated.
await pg.waitForTimeout(1200);
await pg.evaluate(() => navigator.serviceWorker?.ready).catch(() => {});
await pg.reload({ waitUntil: "load", timeout: 20000 });
await pg.waitForTimeout(1500);
// Go to the Scorecard tab where the per-hole score steppers live.
await pg.locator("nav.tabs button", { hasText: "Play" }).click().catch(() => {});
await pg.waitForTimeout(600);
const plus = pg.locator("button[aria-label*='one stroke more']");
// Online: score a hole — it acknowledges and stays LIVE.
if (await plus.count()) { await plus.first().click().catch(() => {}); await plus.first().click().catch(() => {}); }
await pg.waitForTimeout(700);
await shot("b1_online_scored.png");

// Offline: sever connectivity (close the open socket + block reconnects), score again — the indicator must
// show the score is saved on this device and waiting to sync.
await ctx.setOffline(true);
globalThis.__cutWs();
await pg.waitForTimeout(1200);   // let the socket close register
if (await plus.count()) { await plus.first().click().catch(() => {}); await plus.first().click().catch(() => {}); }
await pg.waitForTimeout(900);
await shot("b1_offline_saved.png");

// REAL offline reload (B1-C09/C10): with the network still DISABLED, reload the page. The service worker
// serves the cached app shell, and the round reopens from the identity-scoped state cache + outbox overlay —
// the unsynced offline scores are still shown. (No reconnect has happened.)
await pg.reload({ waitUntil: "load", timeout: 20000 }).catch(() => {});
await pg.waitForTimeout(2000);
await pg.locator("nav.tabs button", { hasText: "Play" }).click().catch(() => {});
await pg.waitForTimeout(1500);
await shot("b1_offline_reload.png");

// Reconnect: the outbox replays, scores flush, the indicator returns to LIVE.
globalThis.__restoreWs();
await ctx.setOffline(false);
await pg.waitForTimeout(9000);
await pg.locator("nav.tabs button", { hasText: "Play" }).click().catch(() => {});
await pg.waitForTimeout(1000);
await shot("b1_reconnected.png");

await browser.close();
await new Promise((r) => server.close(r));
await mf.dispose();
console.log("Package B B-1 sync shots -> ux/shots/b1_*.png");
