// Package B B-3 — measured COMPLETE journeys: from opening GSS through entering the FIRST score. Reports the
// tap count and elapsed time for each persona, and confirms the journey actually reaches a recorded first
// score. (Typing a remembered name is not counted as a tap.)
import { seedCourse } from "../worker/_seed.mjs";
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

const browser = await blockProductionAll(await chromium.launch());
const results = [];
// A tap-counting wrapper: every tap() is one counted interaction.
function tapper(pg) { let n = 0; return { get n() { return n; }, async tap(loc) { n++; await (typeof loc === "function" ? loc() : loc.click()); } }; }
async function firstScoreShowing(pg) { // a non-ghost self score indicates a recorded first score
  return await pg.locator(".pcard.self .scorepad .sp-num").first().evaluate((el) => !el.classList.contains("sp-ghost")).catch(() => false);
}
async function scoreSelf(pg, t) {
  await t.tap(() => pg.locator("nav.tabs button", { hasText: "Hole" }).click());
  await pg.waitForTimeout(500);
  await t.tap(() => pg.locator(".pcard.self button[aria-label*='one stroke more']").first().click().catch(() => pg.locator("button[aria-label*='one stroke more']").first().click()));
  await pg.waitForTimeout(900);
}

// ---------- 1) First-time solo (no account, no history) — demo course ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\./, (r) => r.abort());
  const pg = await ctx.newPage(); const t = tapper(pg); const t0 = Date.now();
  await pg.goto(`${base}/#/?nomap=1`, { waitUntil: "load", timeout: 20000 }); await pg.waitForTimeout(1000);
  await pg.locator(".self-chip input.sc-inp").first().fill("Alex");   // a first-timer types their name (not counted as a tap)
  await t.tap(() => pg.getByText("Create round", { exact: true }).first().click());
  await pg.waitForURL(/#\/r\//, { timeout: 15000 }).catch(() => {}); await pg.waitForTimeout(1200);
  await scoreSelf(pg, t);
  const okScore = await firstScoreShowing(pg);
  results.push({ persona: "First-time solo", taps: t.n, secs: ((Date.now() - t0) / 1000).toFixed(1), reached: okScore });
  ok(okScore, `measure: first-time solo reaches a first score (${t.n} taps)`);
  await ctx.close();
}

// ---------- 2) Returning solo (name/handicap/format remembered) — demo course ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\./, (r) => r.abort());
  await ctx.addInitScript(() => { localStorage.setItem("gs:profile", JSON.stringify({ recent: [{ name: "Alex", hcp: 12 }], formats: { net: true }, hcpMode: "perHole" })); localStorage.setItem("gs:hcpSeed", JSON.stringify({ index: 12, enteredAt: Date.now(), source: "entered" })); });
  const pg = await ctx.newPage(); const t = tapper(pg); const t0 = Date.now();
  await pg.goto(`${base}/#/?nomap=1`, { waitUntil: "load", timeout: 20000 }); await pg.waitForTimeout(1000);
  await t.tap(() => pg.getByText("Create round", { exact: true }).first().click());  // name already filled
  await pg.waitForURL(/#\/r\//, { timeout: 15000 }).catch(() => {}); await pg.waitForTimeout(1200);
  await scoreSelf(pg, t);
  const okScore = await firstScoreShowing(pg);
  results.push({ persona: "Returning solo", taps: t.n, secs: ((Date.now() - t0) / 1000).toFixed(1), reached: okScore });
  ok(okScore, `measure: returning solo reaches a first score (${t.n} taps)`);
  await ctx.close();
}

// ---------- 3) Resume an existing round ----------
{
  const made = await J(await mf.dispatchFetch(base + "/api/round", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Yesterday", players: [{ id: "p1", name: "Alex", hcp: 12 }], course: Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1 })), formats: { net: true } }) }));
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\./, (r) => r.abort());
  await ctx.addInitScript(([c, tok]) => { localStorage.setItem("gs:lastRound", c); localStorage.setItem("gs:lastRoundName", "Yesterday"); localStorage.setItem(`gs:me:${c}`, "p1"); localStorage.setItem(`gs:admin:${c}`, tok); localStorage.setItem(`gs:claimed:${c}`, "1"); }, [made.code, made.adminToken]);
  const pg = await ctx.newPage(); const t = tapper(pg); const t0 = Date.now();
  await pg.goto(`${base}/#/?nomap=1`, { waitUntil: "load", timeout: 20000 }); await pg.waitForTimeout(1000);
  await t.tap(() => pg.locator(".resume").first().click());  // Resume banner
  await pg.waitForURL(/#\/r\//, { timeout: 15000 }).catch(() => {}); await pg.waitForTimeout(1200);
  await scoreSelf(pg, t);
  const okScore = await firstScoreShowing(pg);
  results.push({ persona: "Resume round", taps: t.n, secs: ((Date.now() - t0) / 1000).toFixed(1), reached: okScore });
  ok(okScore, `measure: resume reaches a first score (${t.n} taps)`);
  await ctx.close();
}

// ---------- 4) Guest joining via QR link ----------
{
  const made = await J(await mf.dispatchFetch(base + "/api/round", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "QR", players: [{ id: "p1", name: "Host", hcp: 10 }], course: Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1 })), formats: { net: true } }) }));
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\./, (r) => r.abort());
  const pg = await ctx.newPage(); const t = tapper(pg); const t0 = Date.now();
  await pg.goto(`${base}/#/r/${made.code}?nomap=1`, { waitUntil: "load", timeout: 20000 }); await pg.waitForTimeout(1400);
  await pg.locator('input[placeholder="Your name"]').first().fill("Dana");  // typing a name (not a tap)
  await t.tap(() => pg.getByRole("button", { name: /Add me/ }).first().click());
  await pg.waitForTimeout(1500);
  await scoreSelf(pg, t);
  const okScore = await firstScoreShowing(pg);
  results.push({ persona: "Guest via QR", taps: t.n, secs: ((Date.now() - t0) / 1000).toFixed(1), reached: okScore });
  ok(okScore, `measure: guest-via-QR reaches a first score (${t.n} taps)`);
  await ctx.close();
}

// ---------- 5) Returning group with a friend/partner — demo course + one-tap partner add ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\./, (r) => r.abort());
  await ctx.addInitScript(() => { localStorage.setItem("gs:profile", JSON.stringify({ recent: [{ name: "Alex", hcp: 12 }, { name: "Jordan", hcp: 8 }], formats: { net: true } })); localStorage.setItem("gs:hcpSeed", JSON.stringify({ index: 12, enteredAt: Date.now(), source: "entered" })); });
  const pg = await ctx.newPage(); const t = tapper(pg); const t0 = Date.now();
  await pg.goto(`${base}/#/?nomap=1`, { waitUntil: "load", timeout: 20000 }); await pg.waitForTimeout(1000);
  // the partner chips became the Add golfers list (6cc7786): open it, pick the recent partner, confirm
  await t.tap(() => pg.locator(".addgolfers").first().click());
  await t.tap(() => pg.locator(".ag-row", { hasText: "Jordan" }).first().click());
  await t.tap(() => pg.locator(".ag-done").click());
  await t.tap(() => pg.getByText("Create round", { exact: true }).first().click());
  await pg.waitForURL(/#\/r\//, { timeout: 15000 }).catch(() => {}); await pg.waitForTimeout(1200);
  await scoreSelf(pg, t);
  const okScore = await firstScoreShowing(pg);
  results.push({ persona: "Returning group", taps: t.n, secs: ((Date.now() - t0) / 1000).toFixed(1), reached: okScore });
  ok(okScore, `measure: returning group (recent partner) reaches a first score (${t.n} taps)`);
  ok(/Jordan/.test(await pg.evaluate(() => document.body.innerText)), "measure: and the partner is in the round");
  await ctx.close();
}

// ---------- 6) Course with incomplete mapping — real scorecard, no GPS map; journey still reaches a score ----------
{
  // Deterministic fixture: a saved catalog course (scorecard present) played with the map off (nomap).
  const holes18 = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1, yards: 350 }));
  await seedCourse(mf, { name: "Unmapped Links", where: "Nowhere, WI", holes: holes18, tees: [{ name: "White", total: 6300, holes: holes18 }], defaultTee: "White" });
  await mf.dispatchFetch(base + "/api/round", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "seed", players: [{ id: "p1", name: "S", hcp: 0 }], course: holes18, courseName: "Unmapped Links", courseWhere: "Nowhere, WI", tees: [{ name: "White", total: 6300, holes: holes18 }], defaultTee: "White" }) });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\./, (r) => r.abort());
  const pg = await ctx.newPage(); const t = tapper(pg); const t0 = Date.now();
  await pg.goto(`${base}/#/?nomap=1`, { waitUntil: "load", timeout: 20000 }); await pg.waitForTimeout(1000);
  await pg.locator(".searchbox input").first().fill("Unmapped Links"); await pg.waitForTimeout(1600);
  await t.tap(() => pg.getByText("Unmapped Links", { exact: false }).first().click());
  await pg.locator(".coursecard").first().waitFor({ timeout: 10000 }).catch(() => {});
  await pg.locator(".self-chip input.sc-inp").first().fill("Alex");
  await t.tap(() => pg.getByText("Create round", { exact: true }).first().click());
  await pg.waitForURL(/#\/r\//, { timeout: 15000 }).catch(() => {}); await pg.waitForTimeout(1200);
  await scoreSelf(pg, t);
  const okScore = await firstScoreShowing(pg);
  results.push({ persona: "Incomplete-mapping", taps: t.n, secs: ((Date.now() - t0) / 1000).toFixed(1), reached: okScore });
  ok(okScore, `measure: incomplete-mapping course still reaches a first score (${t.n} taps)`);
  await ctx.close();
}

await browser.close();
console.log("\n  Journey measurements (open GSS -> first score):");
for (const r of results) console.log(`   - ${r.persona.padEnd(18)} ${String(r.taps).padStart(2)} taps   ${r.secs}s   ${r.reached ? "reached" : "NOT reached"}`);
console.log(`\nPackage B B-3 journey measurements: ${PASS} passed, ${FAIL} failed`);
await new Promise((r) => server.close(r)); await mf.dispose();
process.exit(FAIL ? 1 : 0);
