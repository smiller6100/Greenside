// FINAL §J — running app: how many sync reports a phone sends while scoring online (real browser, real IndexedDB
// outbox, real GolfRound object in miniflare). A sync report tells the round which scores the phone still holds; the
// league will not file a card while a phone that scored has not checked in clean (worker/roundSync.ts).
// Before: TWO reports per score (one when the score was queued, one when it was acknowledged a moment later). The first
// one told the round nothing it did not learn from the score itself arriving on the same socket, and cost a socket
// message, two storage reads and a storage write in the round object. Now a held-score report is sent only if the
// score is STILL held after 1.5 s (or at once on a reconnect, as before); the clean check-in after the
// acknowledgement is unchanged. One report per score, and the round still ends knowing this phone is clean.
//   1  six holes scored online, one at a time: exactly six reports, all of them the clean check-in
//   2  the round's own record: this phone is known and clean, nothing pending, all six scores stored
//   3  a score that stays held (socket cut while the phone is offline) is still reported on reconnect, then cleared
// Run: node ux/final_sync_report_count_test.mjs (after `npx vite build` and the worker bundle). Port: FINAL_SYNC_PORT (18977).
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import { blockProduction } from "./p12_netguard.mjs";
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { freePort } from "./free_port.mjs";

let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.FINAL_SYNC_PORT), DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
const wss = new WebSocketServer({ noServer: true });
let cut = false; const live = new Set();
const cutWs = () => { cut = true; for (const pr of live) { try { pr.client.close(); } catch {} try { pr.mws.close(); } catch {} } live.clear(); };
server.on("upgrade", (req, socket, head) => {
  if (cut) { try { socket.destroy(); } catch {} return; }
  wss.handleUpgrade(req, socket, head, async (client) => {
    const early = []; let mws = null;
    client.on("message", (d) => { const s = typeof d === "string" ? d : d.toString(); if (mws) { try { mws.send(s); } catch {} } else early.push(s); });
    try { const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade" } }); mws = r.webSocket; if (!mws) { client.close(); return; } mws.accept(); const pair = { client, mws }; live.add(pair); mws.addEventListener("message", (e) => { try { client.send(e.data); } catch {} }); mws.addEventListener("close", () => { live.delete(pair); try { client.close(); } catch {} }); for (const s of early.splice(0)) { try { mws.send(s); } catch {} } client.on("close", () => { live.delete(pair); try { mws.close(); } catch {} }); } catch { try { client.close(); } catch {} }
  });
});
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return {}; } };
const ns = await mf.getDurableObjectNamespace("GOLF_ROUND");
const verify = async (code, dev = "") => J(await ns.get(ns.idFromName(code)).fetch("https://do/league-verify", { method: "POST", body: JSON.stringify({ dev }) }));
const until = async (fn, pred, n = 500) => { for (let i = 0; i < n; i++) { const v = await fn(); if (pred(v)) return v; await sleep(20); } return null; };

const made = await J(await mf.dispatchFetch(base + "/api/round", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Report count", players: [{ id: "p1", name: "You", hcp: 10 }], course: Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1 })), formats: { net: true } }) }));
const code = made.code, adminToken = made.adminToken;
const getState = async () => { const s = await J(await mf.dispatchFetch(`${base}/api/round/${code}`)); return s.state || s; };

const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const net = await blockProduction(ctx);
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|\/api\/holemap|\/api\/weather/, (r) => r.abort());
  await ctx.addInitScript(([c, tok]) => { localStorage.setItem(`gs:me:${c}`, "p1"); localStorage.setItem(`gs:creator:${c}`, "1"); localStorage.setItem(`gs:admin:${c}`, tok); localStorage.setItem(`gs:claimed:${c}`, "1"); }, [code, adminToken]);
  const pg = await ctx.newPage(); pg.setDefaultTimeout(8000);
  const errs = []; pg.on("pageerror", (e) => errs.push(String(e)));
  const reports = []; // every syncReport this phone sends, in order
  pg.on("websocket", (ws) => ws.on("framesent", (f) => { try { const d = JSON.parse(typeof f.payload === "string" ? f.payload : f.payload.toString()); if (d.type === "syncReport") reports.push(d); } catch {} }));
  await pg.goto(`${base}/#/r/${code}`, { waitUntil: "load", timeout: 20000 }); await pg.waitForTimeout(1200);
  await pg.locator("nav.tabs button", { hasText: "Play" }).click().catch(() => {}); await pg.waitForTimeout(700);
  await pg.locator(".hnum").first().waitFor({ timeout: 6000 }).catch(() => {});
  const dev = await pg.evaluate(() => localStorage.getItem("gs:deviceId"));
  const cur = async () => { const m = /Hole\s+(\d+)/.exec(await pg.locator(".hnum").first().innerText().catch(() => "")); return m ? Number(m[1]) : NaN; };
  const gotoHole = async (t) => { for (let i = 0; i < 24; i++) { const c = await cur(); if (c === t || Number.isNaN(c)) break; await pg.locator("button.nav").nth(c < t ? -1 : 0).click().catch(() => {}); await pg.waitForTimeout(60); } };
  const plus = async () => { await pg.locator("button[aria-label*='one stroke more']").first().click().catch(() => {}); await pg.waitForTimeout(90); };


  ok(!!dev && (await until(async () => reports, (r) => r.length > 0)) && reports[0].dev === dev && JSON.stringify(reports[0].pend) === "{}", "on identify the phone checks in (nothing held), tagged with its device id");
  await pg.waitForTimeout(400);
  const n0 = reports.length;

  // ---- 1. six holes, one at a time, online ----
  for (const h of [1, 2, 3, 4, 5, 6]) { await gotoHole(h); await plus(); await until(getState, (s) => s?.scores?.p1?.[h] === 5, 400); await until(async () => reports, (r) => r.length > n0 && JSON.stringify(r[r.length - 1].pend) === "{}" && r.length - n0 >= h, 150); }
  await pg.waitForTimeout(2200); // longer than the held-score delay: anything still to be sent has been sent
  const online = reports.slice(n0);
  ok(online.length === 6, `six scores entered online produce exactly six sync reports (${online.length}: ${online.map((r) => JSON.stringify(r.pend)).join(" ")}; before FINAL §J: 12)`);
  ok(online.every((r) => JSON.stringify(r.pend) === "{}" && r.dev === dev), "each one is the clean check-in after the score was acknowledged; no report for a score that was held for a moment");

  // ---- 2. the round's record ----
  const st = await getState();
  ok([1, 2, 3, 4, 5, 6].every((h) => st?.scores?.p1?.[h] === 5), "all six scores are in the round");
  const v = await verify(code);
  ok(!((v.devicePending || []).length) && (v.devices || []).length === 1 && v.devices[0].state === "clean" && JSON.stringify(v.devices[0].affects) === '["p1"]', `the round knows this phone and that it is clean (${JSON.stringify(v.devices)})`);

  // ---- 3. a held score is still reported ----
  await ctx.setOffline(true); cutWs(); await pg.waitForTimeout(800);
  for (const h of [7, 8]) { await gotoHole(h); await plus(); }
  await pg.waitForTimeout(400);
  const n1 = reports.length;
  cut = false; await ctx.setOffline(false);
  await until(getState, (s) => [7, 8].every((h) => s?.scores?.p1?.[h] === 5), 800);
  await until(async () => reports, (r) => r.length > n1 && JSON.stringify(r[r.length - 1].pend) === "{}", 400);
  await pg.waitForTimeout(2200);
  const after = reports.slice(n1);
  ok(after.length >= 2 && (after[0].pend?.p1 || 0) === 2, `on reconnect the phone reports the two scores it held, at once (${after.map((r) => JSON.stringify(r.pend)).join(" ")})`);
  ok(JSON.stringify(after[after.length - 1].pend) === "{}" && !((await verify(code)).devicePending || []).length, "and checks in clean once the round has them");
  ok(after.length === 2, `two reports for the whole reconnect (held, then clean), not one per acknowledgement (${after.length})`);
  ok(net.attempts().length === 0, `production was never contacted (${net.attempts().join(" ")})`);
  ok(errs.length === 0, `no page errors ${errs[0] || ""}`);
  await ctx.close();
} catch (e) { FAIL++; console.log("  FAIL: exception", e?.stack || e); }
await browser.close(); server.close(); await mf.dispose();
console.log(`FINAL sync report count (running app): ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
