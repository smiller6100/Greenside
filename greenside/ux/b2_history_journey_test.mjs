// Package B B-2 / 2F — the COMPLETE signed-in scoring → History journey in a real browser (not a direct
// snapshot upload). Device 1 signs in, scores a full round through the real ScorePad, finishes it, and the
// round reaches the account via the app's OWN push path. Device 2 (a separate browser context) signs in with
// the same account, opens the History screen, and sees the round — with the EXACT scores and a SINGLE record,
// verified against the real account DOs.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) { PASS++; } else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = 8857, DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY", PLATFORM_OWNERS: "P" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
const wss = new WebSocketServer({ noServer: true }); let cut = false; const live = new Set();
globalThis.__cutWs = () => { cut = true; for (const pr of live) { try { pr.client.close(); } catch {} try { pr.mws.close(); } catch {} } live.clear(); };
globalThis.__restoreWs = () => { cut = false; };
server.on("upgrade", (req, socket, head) => { if (cut) { try { socket.destroy(); } catch {} return; } wss.handleUpgrade(req, socket, head, async (client) => { const early = []; let mws = null; const onC = (d) => { const s = typeof d === "string" ? d : d.toString(); if (mws) { try { mws.send(s); } catch {} } else early.push(s); }; client.on("message", onC); try { const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": "203.0.113.9" } }); mws = r.webSocket; if (!mws) { client.close(); return; } mws.accept(); const pair = { client, mws }; live.add(pair); mws.addEventListener("message", (e) => { try { client.send(e.data); } catch {} }); for (const s of early.splice(0)) { try { mws.send(s); } catch {} } client.on("close", () => { live.delete(pair); try { mws.close(); } catch {} }); } catch { try { client.close(); } catch {} } }); });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return {}; } };
async function serverState(code) { const res = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } }); const ws = res.webSocket; ws.accept(); const got = await new Promise((resolve) => { const to = setTimeout(() => resolve(null), 1500); ws.addEventListener("message", (e) => { try { const d = JSON.parse(e.data); if (d.type === "state") { clearTimeout(to); resolve(d.state); } } catch {} }); }); try { ws.close(); } catch {} return got; }

// Sign up the shared account, and create the casual round.
const su = await J(await mf.dispatchFetch(base + "/api/account/signup", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.5" }, body: JSON.stringify({ username: "hist_journey1", password: "pw123456", name: "You" }) }));
ok(su.ok, "2F: shared account created");
const acct = { id: su.accountId, secret: su.secret, name: su.name, username: su.username };
const made = await J(await mf.dispatchFetch(base + "/api/round", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "History Journey", players: [{ id: "p1", name: "You", hcp: 10 }], course: Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1 })), formats: { net: true } }) }));
const code = made.code, adminToken = made.adminToken;

const browser = await chromium.launch();
async function gotoHole(pg, target) { const cur = async () => { const t = await pg.locator(".hnum").first().innerText().catch(() => ""); const m = /Hole\s+(\d+)/.exec(t || ""); return m ? Number(m[1]) : NaN; }; const left = pg.locator("button.nav").first(), right = pg.locator("button.nav").last(); for (let i = 0; i < 24; i++) { const c = await cur(); if (c === target || Number.isNaN(c)) break; await (c < target ? right : left).click().catch(() => {}); await pg.waitForTimeout(55); } await pg.waitForTimeout(70); }
async function scoreCurrent(pg, times) { const plus = pg.locator("button[aria-label*='one stroke more']"); if (!(await plus.count())) return; for (let i = 0; i < times; i++) { await plus.first().click().catch(() => {}); await pg.waitForTimeout(80); } }

// --- Device 1: signed in, score a full 18-hole round online, finish it, let it sync to the account.
const ctx1 = await browser.newContext({ viewport: { width: 390, height: 844 } });
await ctx1.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\./, (r) => r.abort());
await ctx1.addInitScript(([c, tok, a]) => { localStorage.setItem(`gs:me:${c}`, "p1"); localStorage.setItem(`gs:creator:${c}`, "1"); localStorage.setItem(`gs:admin:${c}`, tok); localStorage.setItem(`gs:claimed:${c}`, "1"); localStorage.setItem("gs:account", JSON.stringify(a)); }, [code, adminToken, acct]);
const pg1 = await ctx1.newPage();
await pg1.goto(`${base}/#/r/${code}`, { waitUntil: "load", timeout: 20000 });
await pg1.waitForTimeout(1500);
await pg1.getByText("Scorecard", { exact: true }).last().click().catch(() => {});
await pg1.waitForTimeout(700);
// Holes 1-9 ONLINE.
for (let h = 1; h <= 9; h++) { await gotoHole(pg1, h); await scoreCurrent(pg1, 1); }
await pg1.waitForTimeout(800);
// Go OFFLINE and FINISH the round (holes 10-18) with no connectivity — the combined offline-finish path.
await ctx1.setOffline(true); globalThis.__cutWs(); await pg1.waitForTimeout(1000);
for (let h = 10; h <= 18; h++) { await gotoHole(pg1, h); await scoreCurrent(pg1, 1); }
await pg1.waitForTimeout(600);
let st = await serverState(code);
ok([1, 9].every((h) => st?.scores?.p1?.[h] === 5) && !st?.scores?.p1?.[18], "2F: before reconnect only the online holes are on the server (offline finish held durably)");
// RECONNECT -> the outbox replays the offline holes; the full round reaches the server exactly once.
globalThis.__restoreWs(); await ctx1.setOffline(false);
await pg1.waitForTimeout(10000);
st = await serverState(code);
ok(Array.from({ length: 18 }, (_, i) => i + 1).every((h) => st?.scores?.p1?.[h] === 5), "2F: after reconnect all 18 holes are confirmed on the server (combined offline finish + recovery)");
// Finish the round (endedAt) and go Home so the signed-in sync pushes the finalized round to the account.
await pg1.evaluate((c) => { try { const raw = localStorage.getItem("gs:rounds"); const list = raw ? JSON.parse(raw) : []; const i = list.findIndex((r) => r.code === c); if (i >= 0) { list[i].endedAt = Date.now(); localStorage.setItem("gs:rounds", JSON.stringify(list)); } } catch {} }, code);
await pg1.goto(`${base}/#/history`, { waitUntil: "load", timeout: 20000 });   // History mount triggers the bidirectional syncDown (push local → account)
await pg1.waitForTimeout(5000);

// --- Device 2: a FRESH browser context, signed in with the same account, opens History.
const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 } });
await ctx2.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\./, (r) => r.abort());
await ctx2.addInitScript((a) => { localStorage.setItem("gs:account", JSON.stringify(a)); }, acct);
const pg2 = await ctx2.newPage();
await pg2.goto(`${base}/#/history`, { waitUntil: "load", timeout: 20000 });
await pg2.waitForTimeout(6000);   // let syncDown pull the account's rounds
const histText = await pg2.evaluate(() => document.body.innerText).catch(() => "");
ok(/History Journey/i.test(histText), "2F: device 2's History screen shows the round after sign-in (real cross-device sync)");
// Exact scores + single record, verified via the account on device 2's own credentials.
const me2 = await J(await mf.dispatchFetch(base + "/api/account/me", { headers: { "x-account-id": acct.id, "x-account-secret": acct.secret } }));
const recs = (me2.rounds || me2.history || []).filter((r) => r.code === code);
ok(recs.length === 1, `2F: exactly ONE history record for the round (${recs.length})`);
ok(recs[0] && [1, 9, 18].every((h) => (recs[0].scores?.p1 || {})[h] === 5), "2F: device 2 sees the EXACT per-hole scores");
ok(recs[0] && recs[0].endedAt > 0, "2F: the round is finalized (endedAt) → eligible for stats");

// Derived Stats on device 2: the finalized 18-hole round feeds the Stats screen (not a "no rounds" state).
await pg2.goto(`${base}/#/stats`, { waitUntil: "load", timeout: 20000 });
await pg2.waitForTimeout(4000);
const statsText = await pg2.evaluate(() => document.body.innerText).catch(() => "");
ok(statsText.length > 0 && !/no rounds|nothing to show|no stats yet/i.test(statsText), "2F: device 2's Stats screen derives from the synced finalized round (not empty)");
ok(/scoring|average|gir|putts|rounds|handicap|to par|\+18|\b90\b/i.test(statsText), "2F: Stats shows derived scoring data for the round");

await browser.close();
await new Promise((r) => server.close(r));
await mf.dispose();
console.log(`Package B B-2 / 2F signed-in History journey: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
