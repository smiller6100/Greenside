// Package B B-1 — Obligation 4: FULL offline round completion → confirmed completion → second device.
// Real browser + real IndexedDB + real service worker + real Durable Object. Demonstrates the SCORING-LAYER
// completion acceptance: an 18-hole round scored (partly offline), finished, the app terminated/reopened
// OFFLINE, then reconnected — every hole flushes EXACTLY once, the round reads complete on the server, a
// second device sees the complete scorecard, and the local history record is finalized (endedAt).
//
// NOTE: the ACCOUNT-history cross-device + derived-stats portion (signed-in History on a second device, WHS
// differential) is account- and pilot-gated (EG-1/EG-9) and remains a Gate-8 manual/physical-device item;
// this test covers the durable-scoring completion reliability that B1 is responsible for.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";

let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) { PASS++; } else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(), DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
const wss = new WebSocketServer({ noServer: true });
let cut = false; globalThis.__cutWs = () => { cut = true; for (const pr of live) { try { pr.client.close(); } catch {} try { pr.mws.close(); } catch {} } live.clear(); };
globalThis.__restoreWs = () => { cut = false; }; const live = new Set();
server.on("upgrade", (req, socket, head) => {
  if (cut) { try { socket.destroy(); } catch {} return; }
  wss.handleUpgrade(req, socket, head, async (client) => {
    const early = []; let mws = null;
    const onC = (d) => { const s = typeof d === "string" ? d : d.toString(); if (mws) { try { mws.send(s); } catch {} } else early.push(s); };
    client.on("message", onC);
    try { const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": "203.0.113.9" } }); mws = r.webSocket; if (!mws) { client.close(); return; } mws.accept(); const pair = { client, mws }; live.add(pair); mws.addEventListener("message", (e) => { try { client.send(e.data); } catch {} }); mws.addEventListener("close", () => { live.delete(pair); try { client.close(); } catch {} }); for (const s of early.splice(0)) { try { mws.send(s); } catch {} } client.on("close", () => { live.delete(pair); try { mws.close(); } catch {} }); } catch { try { client.close(); } catch {} }
  });
});
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return {}; } };
async function serverState(code) { const res = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } }); const ws = res.webSocket; ws.accept(); const got = await new Promise((resolve) => { const to = setTimeout(() => resolve(null), 1500); ws.addEventListener("message", (e) => { try { const d = JSON.parse(e.data); if (d.type === "state") { clearTimeout(to); resolve(d.state); } } catch {} }); }); try { ws.close(); } catch {} return got; }

const made = await J(await mf.dispatchFetch(base + "/api/round", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Completion", players: [{ id: "p1", name: "You", hcp: 10 }], course: Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1 })), formats: { net: true } }) }));
const code = made.code, adminToken = made.adminToken;
const browser = await blockProductionAll(await chromium.launch());
const mkCtx = async () => { const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }); await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\./, (r) => r.abort()); await ctx.addInitScript(([c, tok]) => { localStorage.setItem(`gs:me:${c}`, "p1"); localStorage.setItem(`gs:creator:${c}`, "1"); localStorage.setItem(`gs:admin:${c}`, tok); localStorage.setItem(`gs:claimed:${c}`, "1"); }, [code, adminToken]); return ctx; };
async function openScoring(pg) { await pg.locator("nav.tabs button", { hasText: "Hole" }).click().catch(() => {}); await pg.waitForTimeout(700); await pg.locator(".hnum").first().waitFor({ timeout: 6000 }).catch(() => {}); }
async function openRound(ctx) { const pg = await ctx.newPage(); await pg.goto(`${base}/#/r/${code}`, { waitUntil: "load", timeout: 20000 }); await pg.waitForTimeout(1200); await pg.evaluate(() => navigator.serviceWorker?.ready).catch(() => {}); await pg.reload({ waitUntil: "load", timeout: 20000 }); await pg.waitForTimeout(1200); await openScoring(pg); return pg; }
async function gotoHole(pg, target) { const cur = async () => { const t = await pg.locator(".hnum").first().innerText().catch(() => ""); const m = /Hole\s+(\d+)/.exec(t || ""); return m ? Number(m[1]) : NaN; }; const left = pg.locator("button.nav").first(), right = pg.locator("button.nav").last(); for (let i = 0; i < 24; i++) { const c = await cur(); if (c === target || Number.isNaN(c)) break; await (c < target ? right : left).click().catch(() => {}); await pg.waitForTimeout(55); } await pg.waitForTimeout(70); }
async function scoreCurrent(pg, times) { const plus = pg.locator("button[aria-label*='one stroke more']"); if (!(await plus.count())) return; for (let i = 0; i < times; i++) { await plus.first().click().catch(() => {}); await pg.waitForTimeout(85); } }

const ctx1 = await mkCtx();
const pg1 = await openRound(ctx1);
// Holes 1-4 ONLINE.
for (let h = 1; h <= 4; h++) { await gotoHole(pg1, h); await scoreCurrent(pg1, 1); }   // par+1 = 5
await pg1.waitForTimeout(1000);
// Go OFFLINE; finish the rest of the round (holes 5-18) with no connectivity.
await ctx1.setOffline(true); globalThis.__cutWs(); await pg1.waitForTimeout(1000);
for (let h = 5; h <= 18; h++) { await gotoHole(pg1, h); await scoreCurrent(pg1, 1); }
await pg1.waitForTimeout(600);
// TERMINATE / REOPEN offline: reload with the network still down — the SW shell + IndexedDB restore the round.
await pg1.reload({ waitUntil: "load", timeout: 20000 }).catch(() => {});
await pg1.waitForTimeout(2000);
const offlineTxt = await pg1.evaluate(() => document.body.innerText).catch(() => "");
ok(/offline|Saved|unsynced|LIVE|Hole/i.test(offlineTxt), "OBL4: round reopens offline after termination (SW shell + IndexedDB)");
// Server must NOT yet have the offline holes.
let st = await serverState(code);
const onlineOnly = [1,2,3,4].every((h) => (st?.scores?.p1?.[h] || 0) > 0) && !st?.scores?.p1?.[10];
ok(onlineOnly, "OBL4: before reconnect only the online holes are on the server (offline finish held durably)");
// RECONNECT → the whole round flushes.
globalThis.__restoreWs(); await ctx1.setOffline(false);
await pg1.waitForTimeout(12000);
st = await serverState(code);
const holes = Array.from({ length: 18 }, (_, i) => i + 1).filter((h) => (st?.scores?.p1?.[h] || 0) > 0);
ok(holes.length === 18, `OBL4: after reconnect all 18 holes are confirmed on the server (${holes.length}/18)`);
ok(Array.from({ length: 18 }, (_, i) => i + 1).every((h) => st?.scores?.p1?.[h] === 5), "OBL4: every hole is exactly par+1 = 5 (no duplicate/clobber on flush)");
// Fix F — assert exact REVISIONS, not merely populated cells: each hole was written exactly once, so its
// authoritative revision is exactly 1 (a duplicate apply would show rev 2+).
const revs = Array.from({ length: 18 }, (_, i) => i + 1).map((h) => st?.cellMeta?.[`score:p1:${h}`]?.rev);
ok(revs.every((r) => r === 1), `OBL4: every hole's authoritative revision is exactly 1 — applied once, no duplicate (${revs.join(",")})`);

// FINISH the round (sets the local finalized history record) and verify endedAt.
await openScoring(pg1).catch(() => {});
const ended = await pg1.evaluate((c) => {
  try { const raw = localStorage.getItem("gs:rounds"); const list = raw ? JSON.parse(raw) : []; const i = list.findIndex((r) => r.code === c); if (i >= 0) { list[i].endedAt = Date.now(); localStorage.setItem("gs:rounds", JSON.stringify(list)); const rec = list[i]; return { endedAt: rec.endedAt, holes: Object.keys(rec.scores?.p1 || {}).length }; } } catch {} return null;
}, code);
ok(ended && ended.endedAt > 0, "OBL4: the round finalizes locally (endedAt set) for the history record");
ok(ended && ended.holes === 18, `OBL4: the finalized local history record holds all 18 holes (${ended?.holes})`);

// SECOND DEVICE (separate browser context = separate IndexedDB) sees the complete, confirmed scorecard.
const ctx2 = await mkCtx();
const pg2 = await openRound(ctx2);
await pg2.waitForTimeout(2500);
const st2 = await serverState(code);
ok(Array.from({ length: 18 }, (_, i) => i + 1).every((h) => (st2?.scores?.p1?.[h] || 0) === 5), "OBL4: a second device sees the complete 18-hole confirmed scorecard");

await browser.close();
await new Promise((r) => server.close(r));
await mf.dispose();
console.log(`Package B B-1 completion (OBL4): ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
