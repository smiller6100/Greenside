// DESIGN9 — Coastal / Apex appearance system: running-app checks + evidence screenshots.
//   1. Preference resolution: default (nothing stored) -> Coastal; "apex" -> Apex; "system" follows the device's
//      prefers-color-scheme (light -> Coastal, dark -> Apex, and LIVE when the device flips); "lowpower" -> apex-low.
//   2. Migration of values written by older builds: signature/daylight -> Coastal, battery -> low power (and the
//      stored value is rewritten); a legacy value set directly on <html> is normalized (battery -> apex-low).
//   3. Rendered tokens: page background, text and theme-color meta match the approved palette per appearance;
//      low power has no box-shadows/backdrop blur on the hole-view overlays.
//   4. Settings > Appearance: four radio choices with aria-checked, >= 44 px, choosing one re-skins at once.
//   5. Hole view (map + dock + totals card) and the Full Card in Coastal / Apex at 390x844, 320x568 and 1280x800:
//      the map still fills the view (OWNER-3/4/5) — evidence screenshots in docs/review/design9/shots/.
// Needs dist/ + worker_bundle.mjs. Port D9_PORT (default 8987).
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
import { evidenceDir } from "./evidence_dir.mjs";
const pw = (await import("playwright").catch(() => import("/opt/npm-tools/node_modules/playwright/index.js"))).default; const { chromium } = pw;
const wsm = await import("ws").catch(() => import("/opt/npm-tools/node_modules/ws/index.js")); const WebSocketServer = wsm.WebSocketServer || wsm.default.WebSocketServer;
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.D9_PORT), OUT = process.env.D9_OUT || evidenceDir(ROOT, "design9", "shots");
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
    if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: { ...req.headers, "cf-connecting-ip": "198.51.100.7" }, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; }
    let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
    res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p));
  } catch (e) { res.statusCode = 500; res.end(String(e)); }
});
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => { wss.handleUpgrade(req, socket, head, async (client) => { const early = []; let mws = null; client.on("message", (d) => { const s = typeof d === "string" ? d : d.toString(); if (mws) { try { mws.send(s); } catch { /* */ } } else early.push(s); }); try { const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": "203.0.113.9" } }); mws = r.webSocket; if (!mws) { client.close(); return; } mws.accept(); mws.addEventListener("message", (e) => { try { client.send(e.data); } catch { /* */ } }); mws.addEventListener("close", () => { try { client.close(); } catch { /* */ } }); for (const s of early.splice(0)) { try { mws.send(s); } catch { /* */ } } client.on("close", () => { try { mws.close(); } catch { /* */ } }); } catch { try { client.close(); } catch { /* */ } } }); });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const LAT0 = 43.17, LNG0 = -88.145, YD = 111320 * 1.0936133;
const PAR = [4, 5, 4, 3, 4, 4, 5, 3, 4, 4, 4, 5, 3, 4, 4, 3, 5, 4];
const HOLES = PAR.map((par, i) => ({ num: i + 1, par, si: i + 1, yards: 380 }));
const offs = (p, b, y) => [p[0] + (y * Math.cos(b * Math.PI / 180)) / YD, p[1] + (y * Math.sin(b * Math.PI / 180)) / (YD * Math.cos(p[0] * Math.PI / 180))];
const HOLEMAP = { available: true, counts: { holes: 18 }, holes: HOLES.map((h, i) => { const tee = [LAT0 + (i % 6) * 0.009, LNG0 + Math.floor(i / 6) * 0.014], g = offs(tee, 30, 370); return { ref: h.num, par: h.par, tee, greenC: g, green: [offs(g, 30, -14), offs(g, 120, 11), offs(g, 30, 14), offs(g, -60, 11)], line: [tee, g], fairways: [], rough: [], tees: [], hazards: [], teeToGreenYds: 370 }; }) };
const r = await (await mf.dispatchFetch(base + "/api/round", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.9" }, body: JSON.stringify({ name: "Saturday Group", courseName: "Pinecrest Golf Club", lat: LAT0, lng: LNG0, players: [{ id: "p1", name: "Sam Rivera", hcp: 11 }, { id: "p2", name: "Bo Lee", hcp: 4 }], course: HOLES, formats: { net: true }, handicapMode: "full" }) })).json();

const browser = await blockProductionAll(await chromium.launch({ args: ["--enable-unsafe-swiftshader"] }));
const COAST = { bg: "rgb(245, 246, 249)", ink: "rgb(20, 38, 64)", meta: "#F5F6F9" };
const APEX = { bg: "rgb(16, 22, 36)", ink: "rgb(255, 255, 255)", meta: "#101624" };
async function page(w, h, stored, { scheme = "light", openScore = false, attr = null } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: w < 1000 ? 2 : 1, serviceWorkers: "block", colorScheme: scheme });
  await ctx.route(/fonts\.|openstreetmap|overpass|tile\.|arcgisonline|basemaps|nominatim|\/api\/weather/, (x) => x.abort());
  await ctx.route(/\/api\/holemap/, (x) => x.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(HOLEMAP) }));
  await ctx.addInitScript(([c, t, a, os]) => { if (sessionStorage.getItem("__d9")) return; sessionStorage.setItem("__d9", "1"); localStorage.setItem(`gs:me:${c}`, "p1"); localStorage.setItem(`gs:claimed:${c}`, "1"); localStorage.setItem(`gs:creator:${c}`, "1"); localStorage.setItem(`gs:admin:${c}`, t); if (a != null) localStorage.setItem("gs:appearance", a); if (os) sessionStorage.setItem(`gs:openScore:${c}`, "1"); }, [r.code, r.adminToken, stored, openScore]);
  const pg = await ctx.newPage(); return { ctx, pg };
}
const look = (pg) => pg.evaluate(() => { const cs = getComputedStyle(document.querySelector(".frame") || document.body); return { attr: document.documentElement.getAttribute("data-appearance"), bg: cs.backgroundColor, ink: getComputedStyle(document.body.querySelector(".gs") || document.body).color, meta: document.querySelector('meta[name="theme-color"]')?.getAttribute("content"), stored: localStorage.getItem("gs:appearance") }; });

// ---- 1 + 2 + 3: resolution, migration, rendered tokens ----
for (const [label, stored, scheme, want, attr, storedAfter] of [
  ["default (nothing stored)", null, "light", COAST, "coastal", null],
  ["default on a dark device stays Coastal", null, "dark", COAST, "coastal", null],
  ["apex", "apex", "light", APEX, "apex", "apex"],
  ["system on a light device", "system", "light", COAST, "coastal", "system"],
  ["system on a dark device", "system", "dark", APEX, "apex", "system"],
  ["low power", "lowpower", "light", { bg: "rgb(0, 0, 0)", ink: APEX.ink, meta: "#000000" }, "apex-low", "lowpower"],
  ["legacy signature -> coastal", "signature", "dark", COAST, "coastal", "coastal"],
  ["legacy daylight -> coastal", "daylight", "light", COAST, "coastal", "coastal"],
  ["legacy battery -> low power", "battery", "light", { bg: "rgb(0, 0, 0)", ink: APEX.ink, meta: "#000000" }, "apex-low", "lowpower"],
]) {
  const { ctx, pg } = await page(390, 844, stored, { scheme }); await pg.goto(base + "/#/history"); await sleep(900);
  const L = await look(pg);
  ok(L.attr === attr, `${label}: data-appearance=${attr} (got ${L.attr})`);
  ok(L.bg === want.bg, `${label}: page background ${want.bg} (got ${L.bg})`);
  ok(L.ink === want.ink, `${label}: text colour ${want.ink} (got ${L.ink})`);
  ok((L.meta || "").toLowerCase() === want.meta.toLowerCase(), `${label}: theme-color ${want.meta} (got ${L.meta})`);
  ok(L.stored === storedAfter, `${label}: stored value ${storedAfter} (got ${L.stored})`);
  await ctx.close();
}
// system follows the device LIVE
{ const { ctx, pg } = await page(390, 844, "system", { scheme: "light" }); await pg.goto(base + "/#/history"); await sleep(700);
  const a0 = (await look(pg)).attr; await pg.emulateMedia({ colorScheme: "dark" }); await sleep(300); const a1 = (await look(pg)).attr;
  ok(a0 === "coastal" && a1 === "apex", `system: flips Coastal -> Apex live when the device turns dark (${a0} -> ${a1})`);
  // a legacy attribute value set directly on <html> is normalized
  await pg.evaluate(() => document.documentElement.setAttribute("data-appearance", "battery")); await sleep(100);
  ok((await look(pg)).attr === "apex-low", "legacy data-appearance=battery set on <html> renders as apex-low");
  await ctx.close(); }

// ---- 4: Settings > Appearance picker ----
for (const ap of ["coastal", "apex"]) {
  const { ctx, pg } = await page(390, 844, ap === "coastal" ? null : ap); await pg.goto(base + "/#/profile"); await sleep(900);
  const radios = pg.locator('.pf-appr [role="radio"]');
  ok(await radios.count() === 4, `[${ap}] appearance picker offers 4 choices (Normal, Dark, Match system, Low power)`);
  const names = (await radios.allInnerTexts()).map((t) => t.split("\n")[0]).join("|");
  ok(/Normal/.test(names) && /Dark/.test(names) && /Match system/.test(names) && /Low power/.test(names), `[${ap}] picker labels (${names})`);
  const boxes = await radios.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
  ok(boxes.every((hh) => hh >= 44), `[${ap}] every choice is >= 44 px tall (${boxes.map(Math.round).join(",")})`);
  ok(await pg.locator('.pf-appr [role="radio"][aria-checked="true"]').count() === 1, `[${ap}] exactly one choice is checked`);
  await pg.screenshot({ path: join(OUT, `settings_appearance_390_${ap}.png`) });
  if (ap === "coastal") { await radios.nth(1).click(); await sleep(250); const L = await look(pg); ok(L.attr === "apex" && L.bg === APEX.bg && L.stored === "apex", `choosing Dark re-skins immediately and is saved (${L.attr}, ${L.bg})`);
    await radios.nth(3).click(); await sleep(250); ok((await look(pg)).attr === "apex-low", "choosing Low power renders apex-low"); await radios.nth(0).click(); await sleep(250); ok((await look(pg)).attr === "coastal", "choosing Normal returns to Coastal"); }
  await ctx.close();
}

// ---- 5: hole view + Full Card ----
for (const ap of ["coastal", "apex", "lowpower"]) for (const [w, h] of [[390, 844], [320, 568], [1280, 800]]) {
  if (ap === "lowpower" && w !== 390) continue;
  const tag = `${w}x${h}_${ap}`;
  const { ctx, pg } = await page(w, h, ap === "coastal" ? null : ap, { openScore: true }); await pg.goto(base + `/#/r/${r.code}`);
  await pg.locator(".glmap-dock").waitFor({ timeout: 15000 }).catch(() => {}); await pg.locator(".glmap-tot, .gmt").first().waitFor({ timeout: 15000 }).catch(() => {}); await sleep(1200);
  const fill = await pg.evaluate(() => { const c = document.querySelector(".glmap-canvas"); if (!c) return null; const b = c.getBoundingClientRect(); const nav = document.querySelector("nav.tabs")?.getBoundingClientRect(); return { h: Math.round(b.height), bottom: Math.round(b.bottom), navTop: nav ? Math.round(nav.top) : innerHeight, scroll: document.scrollingElement.scrollHeight - innerHeight }; });
  ok(!!fill && fill.h > (h < 600 ? 220 : 300) && fill.scroll <= 1, `${tag}: hole map fills the view, no page scroll (${JSON.stringify(fill)})`);
  ok(!!fill && fill.bottom === h && fill.h === h, `${tag}: the map is the whole screen, under the floating navigation (map ${fill && fill.h} to ${fill && fill.bottom}, nav ${fill && fill.navTop})`); // P16 B-2
  const tot = await pg.locator(".glmap-tot, .gmt").first().isVisible().catch(() => false);
  ok(tot, `${tag}: totals card visible on the map`);
  if (ap === "lowpower") { const fx = await pg.evaluate(() => [...document.querySelectorAll(".glmap-dock, .glmap-tot, .gmt, .oc-nav, .oc-head .mark, .oc-head .topbar-right")].map((e) => { const cs = getComputedStyle(e); return (cs.backdropFilter || cs.webkitBackdropFilter || "none"); })); ok(fx.every((f) => !f || f === "none"), `${tag}: no backdrop blur on map overlays in low power (${fx.join(",")})`); }
  await pg.screenshot({ path: join(OUT, `hole_${tag}.png`) });
  await pg.locator(".oc-nav button", { hasText: "Scorecard" }).click(); await sleep(600);
  ok(await pg.locator(".scard").isVisible().catch(() => false), `${tag}: Full Card shows`);
  await pg.screenshot({ path: join(OUT, `scorecard_${tag}.png`) });
  await ctx.close();
}
await browser.close(); server.close(); await mf.dispose();
console.log(`${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0);
