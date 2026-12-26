// Package B B-2 / Correction 1 — CONFLICT handling after offline completion. A golfer finishes a round
// offline; meanwhile ANOTHER device makes an authoritative edit to one of those holes. When the finishing
// device reconnects, the app-level reconciler flushes its durable outbox — and the stale op for the contested
// hole must CONFLICT (surfaced for the golfer), never silently overwrite the newer authoritative edit, while
// the uncontested offline holes reconcile cleanly.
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
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY", PLATFORM_OWNERS: "P" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
const wss = new WebSocketServer({ noServer: true }); let cut = false; const live = new Set();
globalThis.__cutWs = () => { cut = true; for (const pr of live) { try { pr.client.close(); } catch {} try { pr.mws.close(); } catch {} } live.clear(); };
globalThis.__restoreWs = () => { cut = false; };
server.on("upgrade", (req, socket, head) => { if (cut) { try { socket.destroy(); } catch {}; return; } wss.handleUpgrade(req, socket, head, async (client) => { const early = []; let mws = null; const onC = (d) => { const s = typeof d === "string" ? d : d.toString(); if (mws) { try { mws.send(s); } catch {} } else early.push(s); }; client.on("message", onC); try { const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": "203.0.113.9" } }); mws = r.webSocket; if (!mws) { client.close(); return; } mws.accept(); const pair = { client, mws }; live.add(pair); mws.addEventListener("message", (e) => { try { client.send(e.data); } catch {} }); for (const s of early.splice(0)) { try { mws.send(s); } catch {} } client.on("close", () => { live.delete(pair); try { mws.close(); } catch {} }); } catch { try { client.close(); } catch {} } }); });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return {}; } };
const course = Array.from({ length: 9 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1 }));
const rnd = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Buffer.from(b).toString("hex"); };

// Send ONE authoritative op straight to the DO (a different device/scorer), bypassing the browser.
async function serverOp(code, op) {
  const res = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; ws.accept();
  const done = new Promise((resolve) => { const to = setTimeout(() => resolve(null), 1500); ws.addEventListener("message", (e) => { try { const d = JSON.parse(e.data); if ((d.type === "opAck" || d.type === "opConflict") && d.opId === op.opId) { clearTimeout(to); resolve(d); } } catch {} }); });
  await new Promise((r) => setTimeout(r, 60));
  ws.send(JSON.stringify({ type: "op", op }));
  const r = await done; try { ws.close(); } catch {} return r;
}
async function serverState(code) { const res = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } }); const ws = res.webSocket; ws.accept(); const got = await new Promise((resolve) => { const to = setTimeout(() => resolve(null), 1500); ws.addEventListener("message", (e) => { try { const d = JSON.parse(e.data); if (d.type === "state") { clearTimeout(to); resolve(d.state); } } catch {} }); }); try { ws.close(); } catch {} return got; }

const su = await J(await mf.dispatchFetch(base + "/api/account/signup", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.5" }, body: JSON.stringify({ username: "conf_user", password: "pw123456", name: "You" }) }));
const acct = { id: su.accountId, secret: su.secret, name: su.name, username: su.username };
const made = await J(await mf.dispatchFetch(base + "/api/round", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Offline Conflict", players: [{ id: "p1", name: "You", hcp: 10 }], course, formats: { net: true } }) }));
const code = made.code, adminToken = made.adminToken;

const browser = await blockProductionAll(await chromium.launch());
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\./, (r) => r.abort());
await ctx.addInitScript(([c, tok, a]) => { localStorage.setItem(`gs:me:${c}`, "p1"); localStorage.setItem(`gs:creator:${c}`, "1"); localStorage.setItem(`gs:admin:${c}`, tok); localStorage.setItem(`gs:claimed:${c}`, "1"); localStorage.setItem("gs:account", JSON.stringify(a)); }, [code, adminToken, acct]);
const pg = await ctx.newPage();
async function gotoHole(p, t) { const cur = async () => { const x = await p.locator(".hnum").first().innerText().catch(() => ""); const m = /Hole\s+(\d+)/.exec(x || ""); return m ? Number(m[1]) : NaN; }; const r = p.locator("button.nav").last(), l = p.locator("button.nav").first(); for (let i = 0; i < 18; i++) { const c = await cur(); if (c === t || Number.isNaN(c)) break; await (c < t ? r : l).click().catch(() => {}); await p.waitForTimeout(55); } await p.waitForTimeout(60); }
await pg.goto(`${base}/#/r/${code}?nomap=1`, { waitUntil: "load", timeout: 20000 }); await pg.waitForTimeout(1500);
await pg.locator("nav.tabs button", { hasText: "Play" }).click().catch(() => {}); await pg.waitForTimeout(700);
// Score holes 1–3 ONLINE (reach the server), then go offline and score 4–6, then finish offline.
for (let h = 1; h <= 3; h++) { await gotoHole(pg, h); await pg.locator("button[aria-label*='one stroke more']").first().click().catch(() => {}); await pg.waitForTimeout(80); }
await pg.waitForTimeout(700);
await ctx.setOffline(true); globalThis.__cutWs(); await pg.waitForTimeout(800);
for (let h = 4; h <= 6; h++) { await gotoHole(pg, h); await pg.locator("button[aria-label*='one stroke more']").first().click().catch(() => {}); await pg.waitForTimeout(80); } // each = 5
await pg.waitForTimeout(400);
await pg.locator("nav.tabs button", { hasText: "Leave" }).click().catch(() => {});
await pg.waitForTimeout(500);
await pg.getByText("End round", { exact: true }).click().catch(() => {}); await pg.waitForTimeout(1500);
// Meanwhile ANOTHER device makes an authoritative edit to hole 5 (value 8) — while our golfer is offline.
const staffAck = await serverOp(code, { opId: rnd(8), kind: "score", player: "p1", hole: 5, value: 8, scorer: "staffDevice", seq: 1, basis: 0 });
ok(staffAck && staffAck.type === "opAck" && staffAck.applied, "conflict: a competing authoritative edit to hole 5 (=8) lands while the golfer is offline");

// Reconnect: the reconciler flushes. Hole 5's stale op must CONFLICT (not overwrite 8); 4 and 6 reconcile.
globalThis.__restoreWs(); await ctx.setOffline(false);
await pg.goto("about:blank"); await pg.goto(`${base}/#/`, { waitUntil: "load", timeout: 20000 }); await pg.waitForTimeout(5000);
let srv = null;
for (let i = 0; i < 15; i++) { srv = await serverState(code); if (srv && srv.scores?.p1?.[4] === 5 && srv.scores?.p1?.[6] === 5) break; await pg.waitForTimeout(1000); }
ok(srv && srv.scores?.p1?.[4] === 5 && srv.scores?.p1?.[6] === 5, "conflict: the UNCONTESTED offline holes (4,6) reconciled cleanly to the authoritative GolfRound");
ok(srv && srv.scores?.p1?.[5] === 8, "conflict: the contested hole (5) keeps the NEWER authoritative edit (8) — the stale offline op did NOT overwrite it");
// The stale op is surfaced as a conflict in the golfer's outbox — never silently dropped, never silently applied.
const confCount = await pg.evaluate(async () => new Promise((resolve) => { try { const req = indexedDB.open("gss-outbox", 1); req.onsuccess = () => { const db = req.result; const g = db.transaction("kv", "readonly").objectStore("kv").getAll(); g.onsuccess = () => resolve((g.result || []).filter((v) => v && v.code && v.conflict).length); g.onerror = () => resolve(-1); }; req.onerror = () => resolve(-1); } catch { resolve(-1); } }));
ok(confCount >= 1, `conflict: the stale hole-5 op is surfaced as a conflict for recovery (count=${confCount})`);
// And nothing un-sent/non-conflicting is left silently stuck.
const unsent = await pg.evaluate(async () => new Promise((resolve) => { try { const req = indexedDB.open("gss-outbox", 1); req.onsuccess = () => { const db = req.result; const g = db.transaction("kv", "readonly").objectStore("kv").getAll(); g.onsuccess = () => resolve((g.result || []).filter((v) => v && v.code && !v.acked && !v.conflict && !v.rejected).length); g.onerror = () => resolve(-1); }; req.onerror = () => resolve(-1); } catch { resolve(-1); } }));
ok(unsent === 0, `conflict: no un-sent ops remain stuck after reconciliation (un-sent=${unsent})`);
// Completion integrity (ChatGPT item 1) — a round with an UNRESOLVED conflict is reported UNSETTLED, so it is
// held out of eligible statistics / handicap until the golfer resolves it (never promoted as confirmed).
const unsettled = await pg.evaluate(async () => new Promise((resolve) => { try { const req = indexedDB.open("gss-outbox", 1); req.onsuccess = () => { const db = req.result; const g = db.transaction("kv", "readonly").objectStore("kv").getAll(); g.onsuccess = () => { const codes = [...new Set((g.result || []).filter((v) => v && v.code && (!v.acked || v.conflict || v.rejected != null)).map((v) => String(v.code)))]; resolve(codes); }; g.onerror = () => resolve([]); }; req.onerror = () => resolve([]); } catch { resolve([]); } }));
ok(Array.isArray(unsettled) && unsettled.includes(code), `conflict: the round with the unresolved conflict is reported UNSETTLED (held out of stats/handicap)`);

await browser.close();
console.log(`Package B B-2 / Correction 1 offline-completion conflict: ${PASS} passed, ${FAIL} failed`);
await new Promise((r) => server.close(r)); await mf.dispose();
process.exit(FAIL ? 1 : 0);
