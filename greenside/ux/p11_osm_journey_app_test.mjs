// P11 §7 — the owner's Brandybrook report, end to end in the RUNNING app (built SPA + REAL worker in miniflare). The
// catalog holds the record exactly as production has it (checked read-only on greensidestrokes.com): "The Legends of
// Brandybrook", Wales WI, the official 2026 tees, and NO location. OSM answers come from REAL data captured from
// api.openstreetmap.org and nominatim.openstreetmap.org (worker/fixtures/osm_brandybrook_api.json,
// nominatim_legend_brandybrook.json; (c) OpenStreetMap contributors, ODbL); the Overpass mirrors answer with an error
// page, as they did from this environment. Journey: Home search -> the saved record -> Blue tee -> Create round ->
// hole 1 shows the playable hole view (not "couldn't find") -> the record banks the location and the map -> a second
// round at the course gets its hole view from the saved map with no OSM call. Also: OSM down = "Try again" outage.
// Run: npx vite build && (bundles) && node ux/p11_osm_journey_app_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { evidenceDir } from "./evidence_dir.mjs";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.P11O_PORT), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "p11"); mkdirSync(SHOTS, { recursive: true }); const SHOT = process.env.SHOTS !== "0";
const OSM = readFileSync(join(ROOT, "worker/fixtures/osm_brandybrook_api.json"), "utf8");
const NOMI = readFileSync(join(ROOT, "worker/fixtures/nominatim_legend_brandybrook.json"), "utf8");
let osmDown = false, osmCalls = 0;
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  outboundService: async (req) => {
    const u = new URL(req.url);
    if (/overpass/.test(u.hostname)) { osmCalls++; return new Response("<html>busy</html>", { status: osmDown ? 504 : 200, headers: { "content-type": "text/html" } }); }
    if (u.hostname === "nominatim.openstreetmap.org") return new Response(/legend brandybrook/i.test(u.searchParams.get("q") || "") ? NOMI : "[]", { headers: { "content-type": "application/json" } });
    if (u.hostname === "api.openstreetmap.org") { osmCalls++; return osmDown ? new Response("down", { status: 503 }) : new Response(OSM, { headers: { "content-type": "application/json" } }); }
    return new Response("no network in test", { status: 599 });
  },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
await mf.ready;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const OFF = JSON.parse(readFileSync(join(ROOT, "worker/fixtures/corpus/legend_brandybrook_2026.json"), "utf8"));
const rowOf = (k) => OFF.rows[k].holes;
const catOf = (t) => t.category || (t.par === "parLadies" ? "ladies" : "men");
const teeCardOf = (C) => (t) => ({ name: t.name, rating: t.rating?.[catOf(t)]?.[0] ?? null, slope: t.rating?.[catOf(t)]?.[1] ?? null,
  holes: t.yards.map((y, i) => ({ num: i + 1, par: C.rows[t.par].holes[i], si: C.rows[t.si].holes[i], yards: y })) });
const teeCard = teeCardOf(OFF);
const TEES = OFF.tees.map(teeCard);
const api = (p, b) => mf.dispatchFetch(`http://127.0.0.1:${PORT}${p}`, { method: b ? "POST" : "GET", headers: { "content-type": "application/json" }, body: b ? JSON.stringify(b) : undefined });
const created = [];
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
    if (u.pathname.startsWith("/api")) {
      const c = []; for await (const x of req) c.push(x);
      const body = Buffer.concat(c);
      if (u.pathname === "/api/round" && req.method === "POST") { try { created.push(JSON.parse(body.toString())); } catch {} }
      const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : body });
      res.statusCode = r.status; res.setHeader("content-type", r.headers.get("content-type") || "application/json"); res.end(Buffer.from(await r.arrayBuffer())); return;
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
const browser = await blockProductionAll(await chromium.launch()); // the production site is never contacted from a test
async function newPage() {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps/, (r) => r.abort());
  await ctx.addInitScript((a) => { try { if (sessionStorage.getItem("__s")) return; sessionStorage.setItem("__s", "1"); localStorage.clear(); localStorage.setItem("gs:account", JSON.stringify(a)); } catch {} }, ACCOUNT);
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

// Seed: the production record (no location), through the catalog exactly as stored.
const BLUE = TEES.find((t) => t.name === "Blue");
{ const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const C = ns.get(ns.idFromName("global"));
  await C.fetch("https://do/upsert", { method: "POST", body: JSON.stringify({ name: "The Legends of Brandybrook", where: "Wales WI", holes: BLUE.holes, tees: TEES, defaultTee: "Blue", source: "scan-user", coordSrc: "user" }) }); }
const search = async () => ((await (await api("/api/courses/search?q=brandybrook")).json()).courses || []).find((c) => c.saved);
const rec0 = await search();
ok(rec0 && rec0.lat == null, "seed: the saved record has no location (as on the live site)");

const playable = async (pg) => {
  // Playable = the hole's green distances are drawn from the map (satellite view: "From mapped tee" panel; diagram
  // view: its legend). Not playable = the empty-map message.
  await pg.waitForFunction(() => /From mapped tee|From the tee/.test(document.body.innerText) || document.querySelector(".holemap-legend, .holemap-empty"), null, { timeout: 20000 }).catch(() => {});
  const txt = await pg.evaluate(() => document.body.innerText);
  return { legend: (await pg.locator(".holemap-legend").count()) + (/From mapped tee|From the tee/.test(txt) ? 1 : 0), empty: ((await pg.locator(".holemap-empty").first().textContent().catch(() => "")) || "").trim() };
};
const diagram = async (pg) => { // open Play, then the diagram view (it renders without WebGL) if a switch is offered
  const play = pg.getByRole("button", { name: /^Hole$/ }).last(); await play.waitFor({ timeout: 10000 }).catch(() => {}); await play.click().catch(() => {}); await pg.waitForTimeout(600);
  const sw = pg.getByRole("button", { name: /Diagram/i }).first(); if (await sw.isVisible().catch(() => false)) await sw.click();
};
// 1. first round at the course
{ const { ctx, pg } = await newPage();
  await homePick(pg, "brandybrook", "The Legends of Brandybrook");
  await homeTee(pg, "Blue");
  const { st } = await startRound(pg);
  ok(st && Math.abs(st.lat - 43.0068) < 0.002, `the round found the course location although the record had none (${st?.lat}, ${st?.lng})`);
  await diagram(pg);
  const v = await playable(pg);
  ok(v.legend > 0 && !v.empty, `hole 1 shows the playable hole view (${v.empty || "map shown"})`);
  if (SHOT) await pg.screenshot({ path: join(SHOTS, "osm_brandybrook_hole1_390.png") });
  const rec1 = await search();
  ok(rec1 && Math.abs(rec1.lat - 43.0068) < 0.002, `the saved record now carries the location (${rec1?.lat})`);
  await ctx.close(); }
// 2. a second round reuses the saved map (no OSM call)
{ const calls = osmCalls; const { ctx, pg } = await newPage();
  await homePick(pg, "brandybrook", "The Legends of Brandybrook"); await homeTee(pg, "Blue"); await startRound(pg);
  await diagram(pg); const v = await playable(pg);
  ok(v.legend > 0 && osmCalls === calls, `the next round's hole view comes from the saved map (OSM calls ${osmCalls - calls})`);
  await ctx.close(); }
// 3. OSM down for a course with no saved map: an outage with Try again, not "not on the map"
{ osmDown = true;
  const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const C = ns.get(ns.idFromName("global"));
  await C.fetch("https://do/upsert", { method: "POST", body: JSON.stringify({ name: "Outage Test Links", where: "Wales WI", holes: BLUE.holes, tees: TEES, defaultTee: "Blue", source: "provider", coordSrc: "provider", lat: 43.2, lng: -88.6 }) });
  const { ctx, pg } = await newPage();
  await homePick(pg, "outage", "Outage Test Links"); await homeTee(pg, "Blue"); await startRound(pg);
  await diagram(pg); const v = await playable(pg);
  ok(/map service is slow/i.test(v.empty) && (await pg.getByRole("button", { name: /Try again/ }).count()) > 0, `an OSM outage reads as a retryable outage ("${v.empty.slice(0, 90)}")`);
  await ctx.close(); osmDown = false; }
await browser.close(); server.close(); await mf.dispose();
console.log(`\nP11 OSM journey (running app): ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
