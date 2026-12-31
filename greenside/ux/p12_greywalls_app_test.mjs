// P12 §2 — the owner's Greywalls report in the RUNNING app (built SPA + REAL worker in miniflare, REAL OpenStreetMap
// data for Marquette Golf Club: worker/fixtures/osm/marquette_gc.json, (c) OpenStreetMap contributors, ODbL).
// Production state reproduced: the catalog course "Marquette Gc — Greywalls" sits on the shared clubhouse coordinate,
// the SERVER holds a saved automatic map made of Heritage's holes, and the PHONE holds the same wrong map in its
// offline cache. Journey: Home search -> Greywalls -> tee -> Create round -> walk to hole 7 -> the hole view is
// Greywalls' hole 7 (a long par 4), never Heritage's 130-yard par 3; hole 13 likewise. Then: no reliable geometry at
// all (provider down, only the wrong map saved) -> distances are withheld and scoring still works.
// The card is the owner's two official rows (7, 13) plus par; it is not an official fixture (see p12_assoc_test).
// Run: npx vite build && (bundles) && node ux/p12_greywalls_app_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { evidenceDir } from "./evidence_dir.mjs";
import { blockProduction } from "./p12_netguard.mjs";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.P12G_PORT), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "p12"); mkdirSync(SHOTS, { recursive: true }); const SHOT = process.env.SHOTS !== "0";
const OSM = JSON.parse(readFileSync(join(ROOT, "worker/fixtures/osm/marquette_gc.json"), "utf8"));
let osmDown = false, osmCalls = 0;
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  outboundService: async (req) => {
    const u = new URL(req.url);
    if (/overpass/.test(u.hostname)) { osmCalls++; return osmDown ? new Response("down", { status: 504 }) : new Response(JSON.stringify({ elements: OSM.elements }), { headers: { "content-type": "application/json" } }); }
    if (u.hostname === "api.openstreetmap.org") return new Response("down", { status: 503 });
    return new Response("no network in test", { status: 599 });
  },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
await mf.ready;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const api = (p, b) => mf.dispatchFetch(`http://127.0.0.1:${PORT}${p}`, { method: b ? "POST" : "GET", headers: { "content-type": "application/json" }, body: b ? JSON.stringify(b) : undefined });
const created = [], maps = [];
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
    if (u.pathname.startsWith("/api")) {
      const c = []; for await (const x of req) c.push(x);
      const body = Buffer.concat(c);
      if (u.pathname === "/api/round" && req.method === "POST") { try { created.push(JSON.parse(body.toString())); } catch {} }
      const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : body });
      const buf = Buffer.from(await r.arrayBuffer());
      if (u.pathname === "/api/holemap") { try { maps.push(JSON.parse(buf.toString())); } catch {} }
      res.statusCode = r.status; res.setHeader("content-type", r.headers.get("content-type") || "application/json"); res.end(buf); return;
    }
    let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
    res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p));
  } catch (e) { res.statusCode = 500; res.end(String(e)); }
});
const wss = new WebSocketServer({ noServer: true }); // the round screen's live connection, relayed to the worker
server.on("upgrade", (req, socket, head) => {
  wss.handleUpgrade(req, socket, head, async (client) => {
    const early = []; let mws = null;
    client.on("message", (data) => { const t = typeof data === "string" ? data : data.toString(); if (mws) { try { mws.send(t); } catch {} } else early.push(t); });
    try {
      const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade" } });
      mws = r.webSocket; if (!mws) { client.close(); return; }
      mws.accept();
      mws.addEventListener("message", (e) => { try { client.send(e.data); } catch {} });
      mws.addEventListener("close", () => { try { client.close(); } catch {} });
      for (const t of early.splice(0)) { try { mws.send(t); } catch {} }
      client.on("close", () => { try { mws.close(); } catch {} });
    } catch { try { client.close(); } catch {} }
  });
});
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const acc = await (await api("/api/account/signup", { username: "teeflow", password: "secret123", name: "Tess" })).json();
const ACCOUNT = { id: acc.accountId, secret: acc.secret, name: acc.name, username: acc.username };
const browser = await chromium.launch();
async function newPage(plant = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps/, (r) => r.abort());
  await blockProduction(ctx); // the production site: HTTP and WebSocket (ux/p12_netguard.mjs)
  await ctx.addInitScript((a) => { try { if (sessionStorage.getItem("__s")) return; sessionStorage.setItem("__s", "1"); localStorage.clear(); localStorage.setItem("gs:account", JSON.stringify(a.acc)); for (const [k, v] of Object.entries(a.plant || {})) localStorage.setItem(k, v); } catch {} }, { acc: ACCOUNT, plant });
  const pg = await ctx.newPage();
  pg.on("pageerror", (e) => console.log("  PAGEERR", String(e).slice(0, 160)));
  await pg.goto(`${base}/#/`, { waitUntil: "load", timeout: 20000 });
  await pg.locator(".cpi .searchbox input").waitFor({ timeout: 10000 });
  return { ctx, pg };
}
const homePick = async (pg, term, name) => {
  await pg.locator(".cpi .searchbox input").fill(term);
  const row = pg.locator(".cpi button.srow", { hasText: name }).first(); await row.waitFor({ timeout: 8000 }); await row.click();
  await pg.locator(".coursecard").waitFor({ timeout: 8000 });
};
const homeTee = async (pg, tee) => {
  if (!(await pg.locator(".cardgrid").count())) await pg.locator("button.addp", { hasText: /Tees and scorecard/ }).click();
  const th = pg.locator("th.cg-rl.tee", { hasText: new RegExp(`^${tee}$`) }).first(); await th.waitFor({ timeout: 5000 }); await th.click();
  await pg.waitForFunction((t) => (document.querySelector(".coursecard .cc-meta")?.textContent || "").includes(t), tee, { timeout: 5000 });
};
async function startRound(pg) {
  const before = created.length;
  await pg.locator("button.primary", { hasText: /Create round/ }).click();
  await pg.waitForFunction(() => /#\/r\//.test(location.hash), null, { timeout: 10000 }).catch(() => {});
  for (let i = 0; i < 50 && created.length === before; i++) await pg.waitForTimeout(100);
  const code = await pg.evaluate(() => (location.hash.match(/#\/r\/([A-Za-z0-9]+)/) || [])[1] || "");
  const st = code ? await (await mf.dispatchFetch(`${base}/api/round/${code}`)).json() : null;
  return { payload: created[created.length - 1], st };
}


const holeWays = OSM.elements.filter((e) => e.tags.golf === "hole");
const parOf = (ws) => { const o = {}; for (const w of ws) o[Number(w.tags.ref)] = Number(w.tags.par); return o; };
const GW_PAR = parOf(holeWays.filter((w) => w.geometry[0].lat < 46.5312)), HT_PAR = parOf(holeWays.filter((w) => w.geometry[0].lat >= 46.5312));
const SI = [9, 3, 17, 7, 15, 11, 5, 13, 1, 16, 10, 8, 4, 2, 6, 12, 18, 14];
const cardOf = (pars, yards = {}) => Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: pars[i + 1], si: SI[i], ...(yards[i + 1] ? { yards: yards[i + 1] } : {}) }));
const CLUB = { lat: 46.5336581, lng: -87.4238937 };
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
const up = async (b) => (await CAT.fetch("https://do/upsert", { method: "POST", body: JSON.stringify(b) })).json();
const GWH = cardOf(GW_PAR, { 7: 347, 13: 514 });
const GW = await up({ name: "Marquette Gc — Greywalls", where: "Marquette, MI", holes: GWH, tees: [{ name: "White", holes: GWH }], defaultTee: "White", source: "provider", coordSrc: "provider", ...CLUB });
const HT = await up({ name: "Marquette Gc — Heritage", where: "Marquette, MI", holes: cardOf(HT_PAR), source: "provider", coordSrc: "provider", ...CLUB });
// Heritage's own map (correct for Heritage), then the production fault: the same holes saved as Greywalls' map.
const htMap = await (await api(`/api/holemap?lat=${CLUB.lat}&lng=${CLUB.lng}&holes=18&hv=1&course=${encodeURIComponent("Marquette Gc — Heritage")}&cid=${HT.id}`)).json();
ok(htMap.available && htMap.holes.length === 18 && htMap.holes.every((h) => h.tee[0] >= 46.5312), "setup: Heritage's 18 holes (the northern course)");
const WRONG = { available: true, holes: htMap.holes, osmName: "Marquette Golf Club", cid: GW.id, layout: null };
const plantServer = () => CAT.fetch("https://do/savemap", { method: "POST", body: JSON.stringify({ coordkey: `cid:${GW.id}`, name: "osm", map: WRONG, force: true }) });
await plantServer();
const PLANT = { [`gs:holemap:cid:${GW.id}:18`]: JSON.stringify(WRONG) }; // the phone's offline copy of the wrong map
const yds = (a, b) => { const R = 6371000, r = Math.PI / 180, x = Math.sin((b[0] - a[0]) * r / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin((b[1] - a[1]) * r / 2) ** 2; return Math.round(2 * R * Math.asin(Math.sqrt(x)) * 1.09361); };
const goHole = async (pg, n) => { for (let i = 1; i < n; i++) { await pg.getByRole("button", { name: "Next hole" }).click(); await pg.waitForTimeout(120); } await pg.waitForTimeout(500); };
const holeText = (pg) => pg.evaluate(() => document.body.innerText.replace(/\s+/g, " "));
const diagram = async (pg) => { const play = pg.getByRole("button", { name: /^Hole$/ }).last(); await play.waitFor({ timeout: 10000 }).catch(() => {}); await play.click().catch(() => {}); await pg.waitForTimeout(600);
  const sw = pg.getByRole("button", { name: /Diagram/i }).first(); if (await sw.isVisible().catch(() => false)) await sw.click(); };

// 1. the golfer's journey with the wrong map on the server AND on the phone
{ const { ctx, pg } = await newPage(PLANT);
  await homePick(pg, "greywalls", "Marquette Gc — Greywalls"); await homeTee(pg, "White");
  const { st } = await startRound(pg);
  ok(st && st.courseId === GW.id, "the round is on the catalog's Greywalls course");
  await diagram(pg);
  await pg.waitForFunction(() => document.querySelector(".holemap-legend, .holemap-empty") || /From mapped tee|From the tee/.test(document.body.innerText), null, { timeout: 20000 }).catch(() => {});
  for (let i = 0; i < 80 && !maps.length; i++) await pg.waitForTimeout(100);
  const served = maps[maps.length - 1];
  const h7 = served?.holes?.find((h) => h.ref === 7), h13 = served?.holes?.find((h) => h.ref === 13);
  ok(served && served.available && !served.guidance && served.osmName === "Marquette Golf Club Greywalls", `the app was served Greywalls' geometry (${served?.osmName}; ${served?.assoc?.status})`);
  ok(h7 && h7.tee[0] < 46.5312 && yds(h7.tee, h7.greenC) > 300, `hole 7 is Greywalls' par 4: ${h7 && yds(h7.tee, h7.greenC)} yds tee to green (the owner saw ~129)`);
  ok(h13 && h13.tee[0] < 46.5312 && yds(h13.tee, h13.greenC) > 440, `hole 13 is Greywalls' par 5: ${h13 && yds(h13.tee, h13.greenC)} yds (the owner saw ~316)`);
  await goHole(pg, 7);
  const t7 = await holeText(pg);
  const lab7 = (await pg.locator(".glmap-top").count()) ? await pg.locator(".glmap-top").first().getAttribute("aria-label") : (/hole\s*7/i.test(t7) && /par\s*4/i.test(t7) ? "Hole 7, par 4" : "");
  ok(lab7 === "Hole 7, par 4" && !(await pg.locator('[data-testid="map-withheld"]').count()) && !(await pg.locator(".holemap-empty").count()), `hole 7 opens its hole view (${lab7})`);
  if (SHOT) await pg.screenshot({ path: join(SHOTS, "greywalls_hole7_after_390.png") });
  const dev = await pg.evaluate((k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } }, `gs:holemap:cid:${GW.id}:18`);
  ok(dev && dev.holes.find((h) => h.ref === 7).tee[0] < 46.5312, "the phone's saved copy is now Greywalls' map (the wrong copy was not shown or kept)");
  const saved = await (await CAT.fetch(`https://do/getmap?key=${encodeURIComponent(`cid:${GW.id}`)}`)).json();
  ok(saved.found && saved.map.holes.find((h) => h.ref === 7).tee[0] < 46.5312, "the server's saved map was replaced by the validated one");
  await ctx.close(); }

// 2. no reliable geometry: provider down, only the wrong map saved (server and phone) -> withheld, scoring works
{ osmDown = true;
  const far = await up({ name: "Marquette Gc — Greywalls East", where: "Marquette, MI", holes: GWH, tees: [{ name: "White", holes: GWH }], defaultTee: "White", source: "provider", coordSrc: "provider", lat: CLUB.lat + 0.0004, lng: CLUB.lng });
  await CAT.fetch("https://do/savemap", { method: "POST", body: JSON.stringify({ coordkey: `cid:${far.id}`, name: "Marquette Gc — Greywalls East", map: { ...WRONG, cid: far.id }, force: true }) }); // hand-drawn: kept, never auto-replaced
  const { ctx, pg } = await newPage({ [`gs:holemap:cid:${far.id}:18`]: JSON.stringify({ ...WRONG, cid: far.id }) });
  await homePick(pg, "greywalls east", "Marquette Gc — Greywalls East"); await homeTee(pg, "White"); await startRound(pg);
  await diagram(pg);
  await pg.locator('[data-testid="map-withheld"]').waitFor({ timeout: 15000 }).catch(() => {});
  ok(await pg.locator('[data-testid="map-withheld"]').isVisible(), "a map that cannot be this scorecard is withheld: the golfer sees no hole distances");
  ok(!/From mapped tee|From the tee/.test(await holeText(pg)), "no tee-to-green guidance is shown");
  if (SHOT) await pg.screenshot({ path: join(SHOTS, "greywalls_withheld_390.png") });
  await pg.locator("button", { hasText: /^6$/ }).first().click(); // quick-pick a 6 on hole 1
  ok(!/\b0 yds/.test(await holeText(pg)), "a hole with no card yardage shows no '0 yds'");
  await pg.waitForTimeout(600);
  const code = await pg.evaluate(() => (location.hash.match(/#\/r\/([A-Za-z0-9]+)/) || [])[1] || "");
  const st = await (await mf.dispatchFetch(`${base}/api/round/${code}`)).json();
  ok(Object.values(st.scores || {}).some((row) => Object.values(row || {}).some((v) => v != null)), "scoring still works with the map withheld");
  ok(!(await pg.evaluate((k) => localStorage.getItem(k), `gs:holemap:cid:${far.id}:18`)), "the unreliable copy is removed from the phone");
  await ctx.close(); osmDown = false; }
await browser.close(); server.close(); await mf.dispose();
console.log(`\nP12 Greywalls journey (running app): ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
