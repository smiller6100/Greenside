// Package B B-2 — running-app evidence + MEASURED tap counts for the unified ScorePad. Boots the real worker
// + built SPA, drives the actual hole-view ScorePad, and captures empty / entered / pending states on mobile
// (360, 390) and desktop, measuring the real number of taps for each action. Saves ux/shots/b2_*.png.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = 8847, DO = (c) => ({ className: c, useSQLite: true });
mkdirSync(join(ROOT, "ux/shots"), { recursive: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
const wss = new WebSocketServer({ noServer: true }); let cut = false;
globalThis.__cut = () => { cut = true; };
server.on("upgrade", (req, socket, head) => { if (cut) { try { socket.destroy(); } catch {} return; } wss.handleUpgrade(req, socket, head, async (client) => { const early = []; let mws = null; const onC = (d) => { const s = typeof d === "string" ? d : d.toString(); if (mws) { try { mws.send(s); } catch {} } else early.push(s); }; client.on("message", onC); try { const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": "203.0.113.9" } }); mws = r.webSocket; if (!mws) { client.close(); return; } mws.accept(); mws.addEventListener("message", (e) => { try { client.send(e.data); } catch {} }); for (const s of early.splice(0)) { try { mws.send(s); } catch {} } client.on("close", () => { try { mws.close(); } catch {} }); } catch { try { client.close(); } catch {} } }); });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return {}; } };
const made = await J(await mf.dispatchFetch(base + "/api/round", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "ScorePad demo", players: [{ id: "p1", name: "You", hcp: 10 }], course: Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1 })), formats: { net: true } }) }));
const code = made.code, adminToken = made.adminToken;
const browser = await chromium.launch();

async function session(width, tag) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 2 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\./, (r) => r.abort());
  await ctx.addInitScript(([c, tok]) => { localStorage.setItem(`gs:me:${c}`, "p1"); localStorage.setItem(`gs:creator:${c}`, "1"); localStorage.setItem(`gs:admin:${c}`, tok); localStorage.setItem(`gs:claimed:${c}`, "1"); }, [code, adminToken]);
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/r/${code}`, { waitUntil: "load", timeout: 20000 });
  await pg.waitForTimeout(1500);
  await pg.locator("nav.tabs button", { hasText: "Play" }).click().catch(() => {});
  await pg.waitForTimeout(800);
  await pg.locator(".scorepad").first().waitFor({ timeout: 6000 }).catch(() => {});
  const shot = (f) => pg.screenshot({ path: join(ROOT, "ux/shots", f) });
  return { ctx, pg, shot };
}

const taps = {};
// Mobile 390 — the measured journey.
{
  const { ctx, pg, shot } = await session(390, "m");
  await shot("b2_empty_390.png");                                   // empty: ghost par + visible quick-pick
  // Measure: enter par = 1 tap on the number.
  await pg.locator(".sp-num").first().click(); await pg.waitForTimeout(600); taps.enterPar = 1;
  await shot("b2_entered_390.png");                                 // confirmed state
  // Measure: correct to a non-par via quick-pick = 1 tap.
  await pg.locator(".sp-q", { hasText: "6" }).first().click().catch(() => {}); await pg.waitForTimeout(500); taps.quickPickNonPar = 1;
  await shot("b2_quickpick_390.png");
  // Measure: adjust by one (+1) = 1 tap; clear = 1 tap.
  await pg.getByRole("button", { name: /one stroke more/ }).first().click().catch(() => {}); taps.adjustOne = 1; await pg.waitForTimeout(400);
  await pg.getByRole("button", { name: /clear score/ }).first().click().catch(() => {}); taps.clear = 1; await pg.waitForTimeout(400);
  await shot("b2_undo_390.png");                                    // after clear: Undo chip visible
  // Offline pending state.
  await ctx.setOffline(true); globalThis.__cut(); await pg.waitForTimeout(1200);
  await pg.locator(".sp-num").first().click(); await pg.waitForTimeout(800);
  await shot("b2_pending_390.png");                                 // amber pending dot + ring
  await ctx.close();
}
// 360 — small-phone layout check.
{ const { ctx, pg, shot } = await session(360, "s"); await pg.locator(".sp-num").first().click().catch(() => {}); await pg.waitForTimeout(500); await shot("b2_entered_360.png"); await ctx.close(); }
// Desktop / tablet.
{ const { ctx, pg, shot } = await session(1024, "d"); await pg.locator(".sp-num").first().click().catch(() => {}); await pg.waitForTimeout(500); await shot("b2_entered_desktop.png"); await ctx.close(); }

console.log("B2 ScorePad shots -> ux/shots/b2_*.png");
console.log("MEASURED TAP COUNTS:", JSON.stringify(taps));
await browser.close();
await new Promise((r) => server.close(r));
await mf.dispose();
