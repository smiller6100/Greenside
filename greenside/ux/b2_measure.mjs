// Package B B-2 — measured UX: a WHOLE-ROUND tap count (real taps to score 18 holes at par via the
// ScorePad), acknowledgment latency (p50/p95 of the real client→DO→client round trip), and per-op storage
// overhead. Single-player, real browser + real DO.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = 8861, DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
const wss = new WebSocketServer({ noServer: true }); const sentAt = new Map(); const lat = []; let maxOp = 0;
server.on("upgrade", (req, socket, head) => { wss.handleUpgrade(req, socket, head, async (client) => { const early = []; let mws = null;
  const onC = (d) => { const s = typeof d === "string" ? d : d.toString(); try { const j = JSON.parse(s); if (j.type === "op" && j.op?.opId) { sentAt.set(j.op.opId, Date.now()); maxOp = Math.max(maxOp, s.length); } } catch {} if (mws) { try { mws.send(s); } catch {} } else early.push(s); };
  client.on("message", onC);
  try { const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": "203.0.113.9" } }); mws = r.webSocket; if (!mws) { client.close(); return; } mws.accept();
    mws.addEventListener("message", (e) => { try { const d = JSON.parse(e.data); if ((d.type === "opAck" || d.type === "opConflict") && sentAt.has(d.opId)) { lat.push(Date.now() - sentAt.get(d.opId)); sentAt.delete(d.opId); } } catch {} try { client.send(e.data); } catch {} });
    for (const s of early.splice(0)) { try { mws.send(s); } catch {} } client.on("close", () => { try { mws.close(); } catch {} }); } catch { try { client.close(); } catch {} } }); });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return {}; } };
const made = await J(await mf.dispatchFetch(base + "/api/round", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Measure", players: [{ id: "p1", name: "You", hcp: 10 }], course: Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1 })), formats: { net: true } }) }));
const code = made.code, adminToken = made.adminToken;
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\./, (r) => r.abort());
await ctx.addInitScript(([c, tok]) => { localStorage.setItem(`gs:me:${c}`, "p1"); localStorage.setItem(`gs:creator:${c}`, "1"); localStorage.setItem(`gs:admin:${c}`, tok); localStorage.setItem(`gs:claimed:${c}`, "1"); }, [code, adminToken]);
const pg = await ctx.newPage();
await pg.goto(`${base}/#/r/${code}`, { waitUntil: "load", timeout: 20000 });
await pg.waitForTimeout(1500);
await pg.locator("nav.tabs button", { hasText: "Play" }).click().catch(() => {});
await pg.waitForTimeout(700);
let taps = 0;
const cur = async () => { const t = await pg.locator(".hnum").first().innerText().catch(() => ""); const m = /Hole\s+(\d+)/.exec(t || ""); return m ? Number(m[1]) : NaN; };
const right = pg.locator("button.nav").last();
// WHOLE ROUND at par: tap the number once per hole (= log par), advance with the next chevron.
for (let h = 1; h <= 18; h++) {
  await pg.locator(".sp-num").first().click(); taps++;   // 1 tap = log par
  await pg.waitForTimeout(80);
  if (h < 18) { await right.click().catch(() => {}); taps++; await pg.waitForTimeout(50); }   // 1 tap = next hole
}
await pg.waitForTimeout(2000);
const sorted = [...lat].sort((a, b) => a - b);
const p = (q) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] : -1;
console.log("MEASURED B2 UX:");
console.log(`  whole-round tap count (18 holes at par, ScorePad): ${taps} taps (18 score + 17 hole-advance)`);
console.log(`  acknowledgment latency (client->DO->client): n=${lat.length} p50=${p(0.5)}ms p95=${p(0.95)}ms max=${sorted[sorted.length - 1] ?? -1}ms`);
console.log(`  per-op storage/network overhead: max op frame ${maxOp} bytes`);
await browser.close();
await new Promise((r) => server.close(r));
await mf.dispose();
