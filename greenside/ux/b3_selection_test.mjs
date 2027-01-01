// Package B B-3 — intelligent scoring defaults + front/back/full-18 selection.
//  (A) A first-time golfer with no usable handicap defaults to GROSS; a golfer with a handicap defaults to NET.
//  (B) On a loaded 18-hole course the golfer can choose Full 18 / Front 9 / Back 9, and the round is built
//      from exactly those holes (keeping their real hole numbers).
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
async function serverState(code) { const res = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } }); const ws = res.webSocket; ws.accept(); const got = await new Promise((resolve) => { const to = setTimeout(() => resolve(null), 1500); ws.addEventListener("message", (e) => { try { const d = JSON.parse(e.data); if (d.type === "state") { clearTimeout(to); resolve(d.state); } } catch {} }); }); try { ws.close(); } catch {} return got; }

// Seed a real 18-hole course by creating a round with it (the create endpoint saves the course to the catalog).
const holes18 = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: i % 3 === 0 ? 5 : 4, si: i + 1, yards: 350 + i * 5 }));
await seedCourse(mf, { name: "Harbor Dunes", where: "Kohler, WI", holes: holes18, tees: [{ name: "White", total: 6200, rating: 72.1, slope: 131, holes: holes18 }], defaultTee: "White" });
await J(await mf.dispatchFetch(base + "/api/round", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "seed", players: [{ id: "p1", name: "Seed", hcp: 0 }], course: holes18, courseName: "Harbor Dunes", courseWhere: "Kohler, WI", tees: [{ name: "White", total: 6200, rating: 72.1, slope: 131, holes: holes18 }], defaultTee: "White" }) }));

const browser = await blockProductionAll(await chromium.launch());
function chip(pg, label) { return pg.locator(".chip", { hasText: new RegExp("^" + label + "$") }).first(); }

// ---------- (A) Intelligent default ----------
// First-timer: no profile, no history, no seed -> GROSS default.
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\./, (r) => r.abort());
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/`, { waitUntil: "load", timeout: 20000 }); await pg.waitForTimeout(1500);
  const netOn = await chip(pg, "Net").evaluate((el) => el.classList.contains("on")).catch(() => false);
  const grossOn = await chip(pg, "Gross").evaluate((el) => el.classList.contains("on")).catch(() => false);
  ok(!netOn && grossOn, `B3: a first-timer with no usable handicap defaults to Gross (net=${netOn}, gross=${grossOn})`);
  await ctx.close();
}
// Golfer with a handicap seed -> NET default.
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\./, (r) => r.abort());
  await ctx.addInitScript(() => localStorage.setItem("gs:hcpSeed", JSON.stringify({ index: 14, enteredAt: Date.now(), source: "entered" })));
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/`, { waitUntil: "load", timeout: 20000 }); await pg.waitForTimeout(1500);
  const netOn = await chip(pg, "Net").evaluate((el) => el.classList.contains("on")).catch(() => false);
  const grossOn = await chip(pg, "Gross").evaluate((el) => el.classList.contains("on")).catch(() => false);
  ok(netOn && !grossOn, `B3: a golfer with a usable handicap defaults to Net (net=${netOn}, gross=${grossOn})`);
  await ctx.close();
}

// ---------- (B) Front/back/full-18 ----------
{
  // Resolve the saved catalog id server-side so the pick is deterministic (the search UI can surface
  // external look-alikes); seed it as a Recent course and pick it from the picker.
  const srch = await J(await mf.dispatchFetch(base + "/api/courses/search?q=Harbor%20Dunes"));
  const saved = (srch.courses || []).find((c) => c.saved && c.name === "Harbor Dunes") || (srch.courses || [])[0];
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\./, (r) => r.abort());
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/`, { waitUntil: "load", timeout: 20000 }); await pg.waitForTimeout(1200);
  // Search by name; the external providers are key-gated off here, so the saved catalog course is the result.
  await pg.locator(".searchbox input").first().fill("Harbor Dunes");
  await pg.waitForTimeout(1600);
  await pg.getByText("Harbor Dunes", { exact: false }).first().click().catch(() => {});
  // Poll for the loaded course card (a local catalog load).
  await pg.locator(".coursecard").first().waitFor({ timeout: 10000 }).catch(() => {});
  const segVisible = await pg.locator(".holeseg").first().isVisible().catch(() => false);
  ok(segVisible, "B3: the Full-18 / Front-9 / Back-9 selector appears on a loaded 18-hole course");
  // Rating/slope is surfaced for the selected tee.
  const rsText = await pg.locator(".cc-rs").first().innerText().catch(() => "");
  ok(/CR\s*72\.1/.test(rsText) && /Slope\s*131/.test(rsText), `B3: the course rating/slope is surfaced (${rsText.replace(/\n/g, " ")})`);
  ok(!/playing 9/i.test(rsText), "B3: at Full 18, no nine-hole caveat is shown");
  // Choose Back 9: the round is built from holes 10–18, and the rating/slope is honestly labeled as 18-hole.
  await pg.getByText("Back 9", { exact: true }).first().click().catch(() => {});
  await pg.waitForTimeout(400);
  const rsText9 = await pg.locator(".cc-rs").first().innerText().catch(() => "");
  ok(/playing 9/i.test(rsText9), "B3: for a Back-9 round the rating/slope is labeled 18-hole (playing 9) — never a fabricated 9-hole rating");
  await pg.locator(".self-chip input.sc-inp").first().fill("You");
  await pg.getByText("Create round", { exact: true }).first().click().catch(() => {});
  await pg.waitForURL(/#\/r\//, { timeout: 15000 }).catch(() => {});
  const code = (pg.url().match(/#\/r\/([A-Za-z0-9]+)/) || [])[1] || "";
  await pg.waitForTimeout(1500);
  const st = await serverState(code);
  const nums = (st?.course || []).map((h) => h.num);
  ok(st && st.course && st.course.length === 9, `B3: a Back-9 round is built from 9 holes (got ${st?.course?.length})`);
  ok(nums.length === 9 && nums[0] === 10 && nums[8] === 18, `B3: the Back-9 round keeps the real hole numbers 10–18 (first=${nums[0]}, last=${nums[8]})`);
  await ctx.close();
}

await browser.close();
console.log(`Package B B-3 selection (defaults + front/back/18): ${PASS} passed, ${FAIL} failed`);
await new Promise((r) => server.close(r)); await mf.dispose();
process.exit(FAIL ? 1 : 0);
