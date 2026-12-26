// Package B B-3 — the REAL QR join journey (not just the presence of a QR image). The host's share sheet
// carries a join URL (what the QR encodes); a guest opens that exact URL on a fresh device, joins WITHOUT a
// sign-in, scores a hole, and that score is attributed to the GUEST's own player on the authoritative round.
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
server.on("upgrade", (req, socket, head) => { wss.handleUpgrade(req, socket, head, async (client) => { const early = []; let mws = null; const onC = (d) => { const s = typeof d === "string" ? d : d.toString(); if (mws) { try { mws.send(s); } catch {} } else early.push(s); }; client.on("message", onC); try { const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": "203.0.113.9" } }); mws = r.webSocket; if (!mws) { client.close(); return; } mws.accept(); mws.addEventListener("message", (e) => { try { client.send(e.data); } catch {} }); for (const s of early.splice(0)) { try { mws.send(s); } catch {} } client.on("close", () => { try { mws.close(); } catch {} }); } catch { try { client.close(); } catch {} } }); });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return {}; } };
async function serverState(code) { const res = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } }); const ws = res.webSocket; ws.accept(); const got = await new Promise((resolve) => { const to = setTimeout(() => resolve(null), 1500); ws.addEventListener("message", (e) => { try { const d = JSON.parse(e.data); if (d.type === "state") { clearTimeout(to); resolve(d.state); } } catch {} }); }); try { ws.close(); } catch {} return got; }

const course = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1 }));
const made = await J(await mf.dispatchFetch(base + "/api/round", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "QR Round", players: [{ id: "p1", name: "Host", hcp: 10 }], course, formats: { net: true } }) }));
const code = made.code, adminToken = made.adminToken;

const browser = await blockProductionAll(await chromium.launch());

// Host opens the round and the share sheet; read the exact join URL the QR encodes.
const hctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
await hctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\./, (r) => r.abort());
await hctx.addInitScript(([c, tok]) => { localStorage.setItem(`gs:me:${c}`, "p1"); localStorage.setItem(`gs:creator:${c}`, "1"); localStorage.setItem(`gs:admin:${c}`, tok); localStorage.setItem(`gs:claimed:${c}`, "1"); }, [code, adminToken]);
const host = await hctx.newPage();
await host.goto(`${base}/#/r/${code}?nomap=1`, { waitUntil: "load", timeout: 20000 }); await host.waitForTimeout(1500);
await host.locator("nav.tabs button", { hasText: "Leave" }).click().catch(() => {}); await host.waitForTimeout(700);
const joinUrl = await host.locator(".rd-qr").first().getAttribute("data-join-url").catch(() => null);
ok(!!joinUrl && joinUrl === `${base}/#/r/${code}`, `B3: the QR encodes the round's join URL (${joinUrl})`);
await host.getByText("Stay", { exact: true }).first().click().catch(() => {});

// Guest opens that EXACT URL on a clean device — no account, nothing stored — and joins.
const gctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
await gctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\./, (r) => r.abort());
const guest = await gctx.newPage();
await guest.goto(`${joinUrl}?nomap=1`, { waitUntil: "load", timeout: 20000 }); await guest.waitForTimeout(1600);
const hadAccount = await guest.evaluate(() => !!localStorage.getItem("gs:account"));
ok(!hadAccount, "B3: the guest reaches the round with no sign-in / no account");
// The join prompt appears; enter a name and join (no account required).
await guest.locator('input[placeholder="Your name"]').first().fill("Dana Guest").catch(() => {});
await guest.getByRole("button", { name: /Add me/ }).first().click().catch(() => {});
await guest.waitForTimeout(1800);
const meId = await guest.evaluate((c) => localStorage.getItem(`gs:me:${c}`), code);
ok(!!meId && /^u/.test(meId), `B3: the guest joins as their OWN new player (${meId})`);

// Guest scores hole 1 for themselves.
await guest.locator("nav.tabs button", { hasText: "Play" }).click().catch(() => {}); await guest.waitForTimeout(700);
// Score the GUEST's OWN card (.pcard.self), to verify ownership — not whichever card is first.
const selfInc = guest.locator(".pcard.self button[aria-label*='one stroke more']").first();
await selfInc.click().catch(async () => { await guest.locator("button[aria-label*='one stroke more']").first().click().catch(() => {}); });
await guest.waitForTimeout(1300);

// Authoritative round: the guest is a player, and the score is attributed to the GUEST's id (ownership).
const st = await serverState(code);
const names = (st?.players || []).map((p) => p.name);
ok(names.includes("Dana Guest"), "B3: the guest appears as a player on the shared scorecard");
ok(names.includes("Host"), "B3: the host's player is preserved (no duplicate/overwrite)");
const guestScore = st?.scores?.[meId]?.[1];
ok(typeof guestScore === "number" && guestScore > 0, `B3: the guest's hole-1 score is attributed to the guest's own player (score=${guestScore})`);
ok(!(st?.scores?.p1?.[1]), "B3: the guest's score did NOT land on the host's player (correct ownership)");

await browser.close();
console.log(`Package B B-3 QR join journey: ${PASS} passed, ${FAIL} failed`);
await new Promise((r) => server.close(r)); await mf.dispose();
process.exit(FAIL ? 1 : 0);
