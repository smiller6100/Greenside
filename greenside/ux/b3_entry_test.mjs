// Package B B-3 — golfer-entry journey. Covers the gaps closed this phase: favorite + recent courses at the
// point of selection (one-tap re-pick), the star toggle, an unambiguous default scoring format (Net on, Gross
// a one-tap add), creating a round, and the casual-round join QR on the share sheet. Also measures the taps to
// start an everyday round.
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

const browser = await blockProductionAll(await chromium.launch());
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\./, (r) => r.abort());
// Seed a returning golfer's courses: one favorite, one recent (not favorite).
await ctx.addInitScript(() => {
  localStorage.setItem("gs:courses", JSON.stringify([
    { id: "c_fav", name: "Pine Valley GC", where: "Clementon, NJ", fav: true, played: 2000 },
    { id: "c_rec", name: "Harbor Links", where: "Port Washington, NY", played: 1000 },
  ]));
  // A returning golfer with a handicap — so the intelligent default is Net (first-timers without a handicap
  // default to Gross; that path is covered in b3_selection_test).
  localStorage.setItem("gs:hcpSeed", JSON.stringify({ index: 12, enteredAt: Date.now(), source: "entered" }));
});
const pg = await ctx.newPage();
await pg.goto(`${base}/#/`, { waitUntil: "load", timeout: 20000 }); await pg.waitForTimeout(1200);

// --- Course picker: P11 owner preference — one "Recently searched" list; Favorites removed (stored stars kept) ---
await pg.locator(".searchbox input").first().click().catch(() => {});
await pg.waitForTimeout(600);
const favHdr = await pg.getByText("Favorites", { exact: true }).count();
const recHdr = await pg.getByText("Recently searched", { exact: true }).first().isVisible().catch(() => false);
ok(favHdr === 0 && (await pg.locator(".srow-star").count()) === 0, "P11: the course picker shows no Favorites section and no star buttons");
ok(recHdr, "P11: the course picker shows a Recently searched section");
ok(await pg.getByText("Pine Valley GC", { exact: false }).first().isVisible().catch(() => false), "P11: a previously starred course still appears (under Recently searched) for one-tap re-selection");
ok(await pg.getByText("Harbor Links", { exact: false }).first().isVisible().catch(() => false), "B3: a recently-played course appears for one-tap re-selection");
const favKept = await pg.evaluate(() => { try { return JSON.parse(localStorage.getItem("gs:courses") || "[]").find((c) => c.name === "Pine Valley GC")?.fav === true; } catch { return false; } });
ok(favKept, "P11: the stored favorite flag is preserved (data kept, UI hidden)");

// --- Unambiguous default scoring: Net on, Gross off ---
const netOn = await pg.locator(".chip", { hasText: "Net" }).first().evaluate((el) => el.classList.contains("on")).catch(() => false);
const grossOn = await pg.locator(".chip", { hasText: "Gross" }).first().evaluate((el) => el.classList.contains("on")).catch(() => false);
ok(netOn && !grossOn, `B3: default scoring is unambiguous — Net on, Gross a one-tap add (net=${netOn}, gross=${grossOn})`);

// --- Start an everyday round (blank course = demo), measuring taps ---
let taps = 0;
await pg.locator(".self-chip input.sc-inp").first().fill("You"); // returning golfers have this remembered; counts as entry, not a tap
const createBtn = pg.getByText("Create round", { exact: true }).first();
await createBtn.click(); taps++;
await pg.waitForURL(/#\/r\//, { timeout: 15000 }).catch(() => {});
const startedUrl = pg.url();
ok(/#\/r\/[A-Za-z0-9]+/.test(startedUrl), `B3: an everyday round starts and lands on the scorecard (${taps} tap from a ready form)`);

// --- Casual-round join QR on the share sheet ---
await pg.waitForTimeout(1500);
await pg.locator("nav.tabs button", { hasText: "Leave" }).click().catch(() => {});
await pg.waitForTimeout(700);
const code = (startedUrl.match(/#\/r\/([A-Za-z0-9]+)/) || [])[1] || "";
const qr = pg.locator(".rd-qr svg").first();
const qrVisible = await qr.isVisible().catch(() => false);
ok(qrVisible, "B3: the share sheet shows a join QR for the casual round");

// --- Invite-at-setup: "Start & invite" opens the invite sheet on the new round ---
{
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx2.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\./, (r) => r.abort());
  const pg2 = await ctx2.newPage();
  await pg2.goto(`${base}/#/?nomap=1`, { waitUntil: "load", timeout: 20000 }); await pg2.waitForTimeout(1200);
  await pg2.locator(".self-chip input.sc-inp").first().fill("Host");
  await pg2.getByText("Start & invite", { exact: false }).first().click().catch(() => {});
  await pg2.waitForURL(/#\/r\//, { timeout: 15000 }).catch(() => {});
  await pg2.waitForTimeout(1800);
  const invHeading = await pg2.getByText("Invite your group", { exact: true }).first().isVisible().catch(() => false);
  const invQr = await pg2.locator(".rd-qr[data-join-url] svg").first().isVisible().catch(() => false);
  ok(invHeading && invQr, "B3: starting with \"Start & invite\" opens the invite sheet (QR + code) on the new round");
  await ctx2.close();
}

await browser.close();
console.log(`Package B B-3 golfer-entry journey: ${PASS} passed, ${FAIL} failed`);
await new Promise((r) => server.close(r)); await mf.dispose();
process.exit(FAIL ? 1 : 0);
