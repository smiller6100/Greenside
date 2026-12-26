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

const browser = await blockProductionAll(await chromium.launch());
async function gotoHole(pg, target) { const cur = async () => { const t = await pg.locator(".hnum").first().innerText().catch(() => ""); const m = /Hole\s+(\d+)/.exec(t || ""); return m ? Number(m[1]) : NaN; }; const left = pg.locator("button.nav").first(), right = pg.locator("button.nav").last(); for (let i = 0; i < 24; i++) { const c = await cur(); if (c === target || Number.isNaN(c)) break; await (c < target ? right : left).click().catch(() => {}); await pg.waitForTimeout(55); } await pg.waitForTimeout(70); }
async function scoreCurrent(pg, times) { const plus = pg.locator("button[aria-label*='one stroke more']"); if (!(await plus.count())) return; for (let i = 0; i < times; i++) { await plus.first().click().catch(() => {}); await pg.waitForTimeout(80); } }

// --- Device 1: signed in, score a full 18-hole round online, finish it, let it sync to the account.
const ctx1 = await browser.newContext({ viewport: { width: 390, height: 844 } });
await ctx1.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\./, (r) => r.abort());
await ctx1.addInitScript(([c, tok, a]) => { localStorage.setItem(`gs:me:${c}`, "p1"); localStorage.setItem(`gs:creator:${c}`, "1"); localStorage.setItem(`gs:admin:${c}`, tok); localStorage.setItem(`gs:claimed:${c}`, "1"); localStorage.setItem("gs:account", JSON.stringify(a)); }, [code, adminToken, acct]);
const pg1 = await ctx1.newPage();
await pg1.goto(`${base}/#/r/${code}`, { waitUntil: "load", timeout: 20000 });
await pg1.waitForTimeout(1500);
await pg1.locator("nav.tabs button", { hasText: "Play" }).click().catch(() => {});
await pg1.waitForTimeout(700);
// Holes 1-9 ONLINE.
for (let h = 1; h <= 9; h++) { await gotoHole(pg1, h); await scoreCurrent(pg1, 1); }
await pg1.waitForTimeout(800);
// Go OFFLINE and FINISH the round (holes 10-18) with no connectivity — the combined offline-finish path.
await ctx1.setOffline(true); globalThis.__cutWs(); await pg1.waitForTimeout(1000);
for (let h = 10; h <= 18; h++) { await gotoHole(pg1, h); await scoreCurrent(pg1, 1); }
await pg1.waitForTimeout(600);
let st = await serverState(code);
ok([1, 9].every((h) => st?.scores?.p1?.[h] === 5) && !st?.scores?.p1?.[18], "2F: before finish, only the online holes are on the server (offline scores held durably)");
// REAL golfer-facing FINISH while OFFLINE: round-nav Home → the leave modal → End round. (No synthetic
// endedAt mutation.)
await pg1.locator("nav.tabs button", { hasText: "Leave" }).click().catch(() => {});
await pg1.waitForTimeout(600);
await pg1.getByText("End round", { exact: true }).click().catch(() => {});
await pg1.waitForTimeout(1800);
// The completed round is preserved locally even though offline (endedAt + all 18 holes).
const local = await pg1.evaluate((c) => { try { const l = JSON.parse(localStorage.getItem("gs:rounds") || "[]"); const r = l.find((x) => x.code === c); return r ? { endedAt: r.endedAt || 0, holes: Object.keys(r.scores?.p1 || {}).length } : null; } catch { return null; } }, code);
ok(local && local.endedAt > 0 && local.holes === 18, `2F: the completed round is preserved locally while offline (endedAt set, ${local?.holes}/18 holes)`);
// Offline scores are NOT prematurely represented as confirmed on the live server.
st = await serverState(code);
ok(!st?.scores?.p1?.[18], "2F: pending offline scores are not prematurely confirmed on the server");
// RECONNECT: the completed record (the full local scorecard — all 18 holes, finalized) AUTO-SYNCHRONIZES to
// the account on the next online History visit (bidirectional syncDown). The finished round's authoritative
// record is the account History, populated from the complete local snapshot — exact scores, exact totals.
globalThis.__restoreWs(); await ctx1.setOffline(false);
// Return the way a real golfer does after finishing: the app lands on Home, whose mount runs syncDown
// (Home.tsx) and pushes the finalized round to the account; then the golfer opens History. Force a clean
// document load (about:blank first) so the screen actually re-mounts after the in-app End-round navigation.
await pg1.goto("about:blank");
await pg1.goto(`${base}/#/`, { waitUntil: "load", timeout: 20000 });
await pg1.waitForTimeout(4000);   // Home's mount syncDown pushes the completed record to the account
await pg1.goto("about:blank");
await pg1.goto(`${base}/#/history`, { waitUntil: "load", timeout: 20000 });
await pg1.waitForTimeout(4000);
// Correction 1 — the offline-scored holes (10–18) must AUTO-reconcile to the AUTHORITATIVE GolfRound via the
// app-level reconciler, with no manual reopen, so personal History can't diverge from the shared scorecard.
// Poll the DO until all 18 holes are present.
let srv = null; const all18 = Array.from({ length: 18 }, (_, k) => k + 1);
for (let i = 0; i < 15; i++) { srv = await serverState(code); if (srv && all18.every((h) => srv.scores?.p1?.[h] === 5)) break; await pg1.waitForTimeout(1000); }
ok(srv && all18.every((h) => srv.scores?.p1?.[h] === 5), "2F: offline-scored holes auto-reconciled to the authoritative GolfRound (all 18 on the server, no manual reopen)");
ok(srv && srv.cellMeta && all18.every((h) => Number(srv.cellMeta?.[`score:p1:${h}`]?.rev) > 0), "2F: every reconciled hole carries a positive authoritative server revision");
// Device 1's durable outbox is EMPTY after reconciliation (nothing left un-sent).
const pend1 = await pg1.evaluate(async () => new Promise((resolve) => { try { const req = indexedDB.open("gss-outbox", 1); req.onsuccess = () => { const db = req.result; const g = db.transaction("kv", "readonly").objectStore("kv").getAll(); g.onsuccess = () => resolve((g.result || []).filter((v) => v && v.code && !v.acked && !v.conflict && !v.rejected).length); g.onerror = () => resolve(-1); }; req.onerror = () => resolve(-1); } catch { resolve(-1); } }));
ok(pend1 === 0, `2F: device 1's durable outbox is empty after reconciliation (un-sent pending=${pend1})`);
const me1 = await J(await mf.dispatchFetch(base + "/api/account/me", { headers: { "x-account-id": acct.id, "x-account-secret": acct.secret } }));
const own = (me1.rounds || me1.history || []).find((r) => r.code === code);
ok(own && Array.from({ length: 18 }, (_, i) => i + 1).every((h) => (own.scores?.p1 || {})[h] === 5), "2F: the completed record (all 18 EXACT scores) auto-synchronized to the account after reconnect");
ok(own && own.endedAt > 0, "2F: the synchronized record is finalized (endedAt)");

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
// EXACT derived value: 18 holes × 5 = gross 90, par 72 → +18 to par. Assert the exact number, not a broad match.
ok(/\+18\b/.test(statsText) || /\b90\b/.test(statsText), `2F: Stats shows the EXACT derived value (+18 to par / 90 gross) for the finalized round`);

await browser.close();
await new Promise((r) => server.close(r));
await mf.dispose();
console.log(`Package B B-2 / 2F signed-in History journey: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
