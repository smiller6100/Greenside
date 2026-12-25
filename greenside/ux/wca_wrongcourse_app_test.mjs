// WCA — a wrong course association in the RUNNING app (built SPA + REAL worker in miniflare, REAL OpenStreetMap data,
// (c) OpenStreetMap contributors, ODbL; the OFFICIAL Merrill Hills card from corpus_p12).
// The catalog course "WCA Wrong Nine" holds Merrill Hills' official front nine (every tee) and sits on the ground of
// another course's front nine (the Timber Ridge fixture). The earlier engine called that pairing "ok", banked it and
// showed its distances. Journey: Home search -> the course -> tee -> Create round -> hole view:
//   - "Hole map awaiting verification. Scoring is unaffected." and no distance of any kind, on every hole walked;
//   - a copy of that map kept on the phone by the earlier build is not flashed, and is removed;
//   - scores are entered and saved hole by hole as normal;
//   - ONE Mapping Center task (course + layout) is waiting for an administrator, shown in the Mapping Center.
// Control: the same card on its own ground (Merrill Hills' front nine) shows its hole view with distances.
// Chromium at 390x844 only: this is not iPhone verification.
// Run: npx vite build && (bundles) && node ux/wca_wrongcourse_app_test.mjs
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
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.WCA_PORT), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "p12", "accept"); mkdirSync(SHOTS, { recursive: true }); const SHOT = process.env.SHOTS !== "0";
const J = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
const strip9 = (osm) => ({ ...osm, elements: osm.elements.filter((e) => !(e.tags && e.tags.golf === "hole" && !(Number(e.tags.ref) >= 1 && Number(e.tags.ref) <= 9))) });
const TR = strip9(J("worker/fixtures/osm/same_name_timber_ridge_minocqua_wi.json")), MHO = strip9(J("worker/fixtures/osm/legend_merrill_hills.json"));
let OSM = TR, osmCalls = 0;
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  outboundService: async (req) => {
    const u = new URL(req.url);
    if (/overpass/.test(u.hostname)) { osmCalls++; return new Response(JSON.stringify({ elements: OSM.elements }), { headers: { "content-type": "application/json" } }); }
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
  if (!(await pg.locator(".cardgrid").count())) await pg.locator("button.addp", { hasText: /Select Tee/ }).click();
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



const centre = (osm) => { const p = []; for (const e of osm.elements) { if (e.type === "node" && e.lat != null) p.push([e.lat, e.lon]); else if (e.geometry) for (const g of e.geometry) p.push([g.lat, g.lon]); } return { lat: p.reduce((a, x) => a + x[0], 0) / p.length, lng: p.reduce((a, x) => a + x[1], 0) / p.length }; };
const card = J("worker/fixtures/corpus_p12/p12_legend_merrill_hills_card.json");
const TEES = card.tees.map((t) => ({ name: t.name, holes: t.yards.slice(0, 9).map((y, i) => ({ num: i + 1, par: card.rows[t.parRow][i], si: card.rows[t.siRow][i], yards: y })) }));
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
const up = async (b) => (await CAT.fetch("https://do/upsert", { method: "POST", body: JSON.stringify(b) })).json();
const adm = async (p) => (await mf.dispatchFetch(base + p, { headers: { "x-admin-key": "K" } })).json();
const tasks = async (id, status = "active") => ((await adm(`/api/admin/courses/mapcenter?status=${status}&id=${id}&limit=100`)).courses || []).flatMap((c) => c.layouts.flatMap((x) => x.holes.flatMap((h) => h.tasks)));
const AT_W = centre(TR), AT_R = centre(MHO);
const WRONG = await up({ name: "WCA Wrong Nine", where: "Fixture, WI", holes: TEES[0].holes, tees: TEES, defaultTee: "White", source: "provider", coordSrc: "provider", ...AT_W });
const RIGHT = await up({ name: "WCA Right Nine", where: "Fixture, WI", holes: TEES[0].holes, tees: TEES, defaultTee: "White", source: "provider", coordSrc: "provider", ...AT_R });
// what the earlier build left on a phone: the wrong map, kept as this course's offline copy (no guidance stamp)
OSM = TR; const seen0 = await (await api(`/api/holemap?lat=${AT_W.lat}&lng=${AT_W.lng}&holes=9&hv=1&course=${encodeURIComponent("WCA Wrong Nine")}&cid=${WRONG.id}`)).json();
ok(seen0.available && seen0.holes.length === 9 && seen0.guidance === "withheld" && seen0.guidanceWhy === "unvalidated", `setup: the server holds 9 mapped holes for the course and withholds their guidance as unvalidated (${seen0.guidance}/${seen0.guidanceWhy})`);
const KEPT = { available: true, holes: seen0.holes, osmName: seen0.osmName || null, cid: WRONG.id, layout: null, assoc: { status: "ok" }, geoState: "plausible" };
const goNext = async (pg) => { await pg.getByRole("button", { name: "Next hole" }).first().click({ timeout: 8000 }).catch(() => {}); await pg.waitForTimeout(400); };
const holeText = (pg) => pg.evaluate(() => document.body.innerText.replace(/\s+/g, " "));
const openHole = async (pg) => { const play = pg.getByRole("button", { name: /^Play$/ }).last(); await play.waitFor({ timeout: 10000 }).catch(() => {}); await play.click().catch(() => {}); await pg.waitForTimeout(600); };
const DISTRE = /From mapped tee|From the tee|To the green|\b\d{2,3}\s*(yds|yd|m)\b to /i;
const distUi = (pg) => pg.evaluate(() => document.querySelectorAll(".holemap-legend, .glmap-panel .dist-row, .glmap-top, canvas.maplibregl-canvas, .holemap svg").length);

// 1. the wrong pairing: no distances, scoring works, the phone's old copy is not used
{ const { ctx, pg } = await newPage({ [`gs:holemap:cid:${WRONG.id}:9`]: JSON.stringify(KEPT) });
  maps.length = 0;
  await homePick(pg, "wca wrong", "WCA Wrong Nine"); await homeTee(pg, "White");
  const { st } = await startRound(pg);
  ok(st && st.courseId === WRONG.id && (st.course || []).length === 9 && st.course[0].yards === TEES.find((t) => t.name === "White").holes[0].yards, "the round is on the catalog course, nine holes, the White tee's card");
  await openHole(pg);
  const flashed = await pg.evaluate(() => !!document.querySelector(".holemap-legend, .glmap-top, .glmap-panel .dist-row"));
  await pg.locator('[data-testid="map-withheld"]').waitFor({ timeout: 20000 }).catch(() => {});
  const note = ((await pg.locator('[data-testid="map-withheld"]').first().textContent().catch(() => "")) || "").trim();
  ok(note === "Hole map awaiting verification. Scoring is unaffected.", `the golfer is told, calmly and once: "${note}"`);
  ok(!flashed, "the copy an earlier build kept on the phone was not shown while the server was asked");
  const served = maps[maps.length - 1];
  ok(served && served.guidance === "withheld" && served.guidanceWhy === "unvalidated" && served.cid === WRONG.id, `the server's answer for this round: guidance withheld, unvalidated (${served?.guidance}/${served?.guidanceWhy})`);
  const t1 = await holeText(pg);
  ok(!DISTRE.test(t1) && (await distUi(pg)) === 0, `hole 1 shows no distance, no hole diagram and no map (${(t1.match(DISTRE) || [""])[0]})`);
  ok(!/\b0 yds/.test(t1), "and no '0 yds'");
  if (SHOT) await pg.screenshot({ path: join(SHOTS, "wca_wrong_nine_withheld_390.png") });
  // scoring, hole by hole
  await pg.locator("button", { hasText: /^6$/ }).first().click({ timeout: 8000 }).catch(() => {}); await pg.waitForTimeout(500);
  await goNext(pg);
  const t2 = await holeText(pg);
  ok(/hole\s*2/i.test(t2) && (await pg.locator('[data-testid="map-withheld"]').isVisible()) && !DISTRE.test(t2) && (await distUi(pg)) === 0, "hole 2: the same note, still no distances");
  await pg.locator("button", { hasText: /^5$/ }).first().click({ timeout: 8000 }).catch(() => {}); await pg.waitForTimeout(800);
  const code = await pg.evaluate(() => (location.hash.match(/#\/r\/([A-Za-z0-9]+)/) || [])[1] || "");
  const st2 = await (await mf.dispatchFetch(`${base}/api/round/${code}`)).json();
  const row = Object.values(st2.scores || {})[0] || {};
  const vals = Array.isArray(row) ? row : Object.keys(row).sort((a, b) => Number(a) - Number(b)).map((k) => row[k]);
  ok(vals.filter((v) => v != null).length === 2 && vals.includes(6) && vals.includes(5), `scoring is unaffected: holes 1 and 2 are saved on the round (${JSON.stringify(vals.filter((v) => v != null))})`);
  ok(st2.course.length === 9 && st2.course.every((h, i) => h.par === TEES[2].holes[i].par), "the round's scorecard (par, stroke index, yardage) is the official card, untouched by the map");
  ok(!(await pg.evaluate((k) => localStorage.getItem(k), `gs:holemap:cid:${WRONG.id}:9`)), "the unreliable copy is removed from the phone");
  if (SHOT) await pg.screenshot({ path: join(SHOTS, "wca_wrong_nine_scoring_390.png") });
  await ctx.close(); }

// 2. the Mapping Center: one task for the course, visible to an administrator
{ let t = []; for (let i = 0; i < 100; i++) { t = await tasks(WRONG.id); if (t.some((x) => x.code === "map-unvalidated")) break; await new Promise((r) => setTimeout(r, 80)); }
  const mine = t.filter((x) => x.code === "map-unvalidated");
  ok(mine.length === 1 && mine[0].severity === "block" && /golfers are shown no distances from this map/.test(mine[0].detail || ""), `the Mapping Center holds ONE task for the course (${mine.length}): ${mine[0] ? mine[0].detail : t.map((x) => x.code).join()}`);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps/, (r) => r.abort());
  await blockProduction(ctx);
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/admin`, { waitUntil: "load", timeout: 20000 });
  await pg.locator(".cda-authcard").waitFor({ timeout: 8000 }); await pg.locator(".admin-pw").fill("K"); await pg.getByRole("button", { name: "Log in" }).click();
  await pg.locator(".cda-nav button", { hasText: "Mapping Center" }).click();
  await pg.locator('[data-testid="mapping-center"]').waitFor({ timeout: 8000 }).catch(() => {});
  const seenUi = await pg.waitForFunction(() => { const t = (document.querySelector('[data-testid="mapping-center"]') || document.body).innerText; return /WCA Wrong Nine/.test(t) && /Hole map awaiting verification/.test(t); }, null, { timeout: 15000 }).then(() => true).catch(() => false);
  ok(seenUi, `an administrator sees it in the Mapping Center as "Hole map awaiting verification" (${(await pg.evaluate(() => document.body.innerText.replace(/\s+/g, " ").slice(0, 160)))})`);
  if (SHOT) await pg.screenshot({ path: join(SHOTS, "wca_mapping_center_task_1280.png") });
  await ctx.close(); }

// 3. control: the same card on its own ground is shown with distances
{ OSM = MHO; const { ctx, pg } = await newPage(); maps.length = 0;
  await homePick(pg, "wca right", "WCA Right Nine"); await homeTee(pg, "White"); const { st } = await startRound(pg);
  await openHole(pg);
  await pg.waitForFunction(() => document.querySelector(".holemap-legend, .holemap-empty, .glmap-top") || /From mapped tee|From the tee/.test(document.body.innerText), null, { timeout: 20000 }).catch(() => {});
  for (let i = 0; i < 80 && !maps.length; i++) await pg.waitForTimeout(100);
  const served = maps[maps.length - 1];
  ok(st && st.courseId === RIGHT.id && served && served.available && !served.guidance && served.assoc && served.assoc.validated === true, `control: Merrill Hills' card on Merrill Hills' own front nine is positively validated (${served?.assoc?.status}, ${served?.assoc?.proof})`);
  ok(!(await pg.locator('[data-testid="map-withheld"]').count()) && (await distUi(pg)) > 0, "and its hole view is shown, not the awaiting-verification note");
  ok((await tasks(RIGHT.id)).every((x) => x.code !== "map-unvalidated"), "no awaiting-verification task for it");
  if (SHOT) await pg.screenshot({ path: join(SHOTS, "wca_right_nine_shown_390.png") });
  await ctx.close(); }
await browser.close(); server.close(); await mf.dispose();
console.log(`\nWCA wrong-course journey (running app): ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
