// Audit walkthrough — EVERYDAY GOLF journey on the running app. Captures real screens + console/page errors
// for the home entry, round setup, and the round screen. Live WebSocket scoring is not exercisable in this
// local http-proxy harness (noted); those steps are assessed from code in the audit docs.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = 8821, DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" }, durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 880 }, deviceScaleFactor: 2 });
await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
const pg = await ctx.newPage();
const errs = [];
pg.on("pageerror", (e) => errs.push("pageerror: " + String(e.message || e).slice(0, 140)));
pg.on("console", (m) => { if (m.type() === "error") errs.push("console: " + m.text().slice(0, 140)); });
const shot = async (name) => { await pg.waitForTimeout(500); await pg.screenshot({ path: `ux/shots/ev_${name}.png`, fullPage: true }); };

// 1) Home — default (Start) mode
await pg.goto(`${base}/`, { waitUntil: "networkidle", timeout: 20000 }); await pg.waitForTimeout(800);
await shot("01_home_start");
// 2) Quick + Join modes
await pg.getByRole("button", { name: /^Quick$/ }).click().catch(() => {}); await pg.waitForTimeout(500); await shot("02_home_quick");
await pg.getByRole("button", { name: /^Join$/ }).click().catch(() => {}); await pg.waitForTimeout(400); await shot("03_home_join");
// 3) Start a casual round: back to Start, add a player, start
await pg.getByRole("button", { name: /^Start$/ }).click().catch(() => {}); await pg.waitForTimeout(400);
await pg.evaluate(() => { const i = document.querySelector('input[placeholder*="Name" i], input[placeholder*="name" i]'); if (i) { i.value = "Sam"; i.dispatchEvent(new Event("input", { bubbles: true })); } });
await pg.waitForTimeout(300); await shot("04_home_player");
// try to start
const startBtn = await pg.$('button:has-text("Start round"), button:has-text("Start Round"), button.primary');
if (startBtn) await startBtn.click().catch(() => {});
await pg.waitForTimeout(1800); await shot("05_round_or_error");
console.log("after start, hash =", await pg.evaluate(() => location.hash));

// 4) Profile / sign-in gate (history, stats live behind account)
await pg.goto(`${base}/#/profile`, { waitUntil: "networkidle", timeout: 20000 }); await pg.waitForTimeout(700); await shot("06_profile");
await pg.goto(`${base}/#/stats`, { waitUntil: "networkidle", timeout: 20000 }); await pg.waitForTimeout(700); await shot("07_stats");

console.log("\nconsole/page errors captured:", errs.length);
for (const e of errs.slice(0, 20)) console.log("  -", e);
await browser.close(); server.close(); await mf.dispose();
console.log("Everyday-golf audit screenshots saved to ux/shots/ev_*.png");
