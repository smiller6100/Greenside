// P12 round 3 — a VERIFIED map with one hole the official scorecard contradicts, in the RUNNING app (built SPA + real
// worker in miniflare; REAL OpenStreetMap geometry for Legend at Bristlecone and its official card, with hole 3 changed
// on the scorecard to a 140-yard par 3 to create the contradiction). Journey: Home search -> course -> tee -> Create
// round -> hole view. Hole 3 says its map is being checked and shows no distances; holes 2 and 4 show theirs. After
// an administrator resolves the conflict (reason + evidence), a fresh visit shows hole 3 again.
// Run: npx vite build && (bundles) && node ux/p12r3_conflict_app_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = Number(process.env.P12R3_PORT) || 8967, DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = join(ROOT, "docs", "review", "p12"); mkdirSync(SHOTS, { recursive: true }); const SHOT = process.env.SHOTS !== "0";
const OSM = JSON.parse(readFileSync(join(ROOT, "worker/fixtures/osm/legend_bristlecone.json"), "utf8"));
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
const acc = await (await api("/api/account/signup", { username: "conflictflow", password: "secret123", name: "Tess" })).json();
const ACCOUNT = { id: acc.accountId, secret: acc.secret, name: acc.name, username: acc.username };
const browser = await chromium.launch();
async function newPage(plant = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|workers\.dev/, (r) => r.abort());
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

const CARDJ = JSON.parse(readFileSync(join(ROOT, "worker/fixtures/corpus_p12/p12_legend_bristlecone_card.json"), "utf8"));
const K = 3, alt = (hs) => hs.map((h) => (h.num === K ? { ...h, par: 3, yards: 140 } : h));
const tees = CARDJ.tees.map((t) => ({ name: t.name, holes: alt(t.yards.map((y, i) => ({ num: i + 1, par: CARDJ.rows[t.parRow][i], si: CARDJ.rows[t.siRow][i], yards: y }))) }));
const AT = { lat: 43.1141, lng: -88.3225 };
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
const cat = async (path, b) => (await CAT.fetch(`https://do/${path}`, b ? { method: "POST", body: JSON.stringify(b) } : {})).json();
const adm = async (p, b) => (await mf.dispatchFetch(`${base}${p}`, { method: b ? "POST" : "GET", headers: { "content-type": "application/json", "x-admin-key": "K" }, body: b ? JSON.stringify(b) : undefined })).json();
const C = await cat("upsert", { name: "Conflict Pines Golf Club", where: "Hartland, WI", holes: tees.find((t) => t.name === "Blue").holes, tees, defaultTee: "Blue", source: "provider", coordSrc: "provider", ...AT });
// The map a person verified: the real geometry (seeded as the verified admin map; `force` is test seeding only).
const live = await (await api(`/api/holemap?lat=${AT.lat}&lng=${AT.lng}&holes=18&cid=${C.id}&course=x`)).json();
ok(live.available && live.holes.length === 18 && JSON.stringify(live.holdHoles) === `[${K}]` && live.validation?.banked === false, `setup: the live build fails hole ${K} against the card and is not banked (${JSON.stringify(live.holdHoles)})`);
await cat("savemap", { coordkey: `cid:${C.id}`, name: "admin", provenance: "admin", verified: true, force: true, map: { available: true, holes: live.holes, counts: live.counts, osmName: live.osmName } });
const goHole = async (pg, n) => { for (let i = 1; i < n; i++) { await pg.getByRole("button", { name: "Next hole" }).click(); await pg.waitForTimeout(120); } await pg.waitForTimeout(500); };
const prevHole = async (pg) => { await pg.getByRole("button", { name: /Previous hole|Prev/ }).first().click(); await pg.waitForTimeout(600); };
const diagram = async (pg) => { const play = pg.getByRole("button", { name: /^Play$/ }).last(); await play.waitFor({ timeout: 10000 }).catch(() => {}); await play.click().catch(() => {}); await pg.waitForTimeout(600);
  const sw = pg.getByRole("button", { name: /Diagram/i }).first(); if (await sw.isVisible().catch(() => false)) await sw.click(); };
const state = (pg) => pg.evaluate(() => ({ held: !!document.querySelector('[data-testid="hole-withheld"]'), all: !!document.querySelector('[data-testid="map-withheld"]'), text: document.body.innerText.replace(/\s+/g, " "), drawn: !!document.querySelector(".holemap-legend, .holemap svg, svg.holemap, .hole-diagram svg") }));
const waitMap = async (pg) => { await pg.waitForFunction(() => document.querySelector('.holemap-legend, .holemap-empty') || /From mapped tee|From the tee/.test(document.body.innerText), null, { timeout: 20000 }).catch(() => {}); for (let i = 0; i < 80 && !maps.length; i++) await pg.waitForTimeout(100); };

let code = ""; const { ctx, pg } = await newPage();
{
  await homePick(pg, "conflict pines", "Conflict Pines Golf Club"); await homeTee(pg, "Blue");
  const { st } = await startRound(pg); code = await pg.evaluate(() => (location.hash.match(/#\/r\/([A-Za-z0-9]+)/) || [])[1] || "");
  ok(st && st.courseId === C.id, "the round is on the catalog course");
  await diagram(pg); await waitMap(pg);
  const served = maps[maps.length - 1];
  ok(served && served.available && served.trusted === true && served.geoState === "verified" && JSON.stringify(served.conflict) === `[${K}]` && JSON.stringify(served.holdHoles) === `[${K}]`, `the app was served the verified map with hole ${K} flagged and held (conflict ${JSON.stringify(served?.conflict)}, hold ${JSON.stringify(served?.holdHoles)})`);
  const s1 = await state(pg);
  ok(!s1.held && !s1.all, "hole 1 (unaffected) shows its map");
  await goHole(pg, 2); const s2 = await state(pg);
  await goHole(pg, 2); const s3 = await state(pg); // -> hole 3
  ok(!s2.held && !s2.all, "hole 2 (unaffected) shows its map");
  ok(s3.held && !s3.all && new RegExp(`map for hole ${K} is being checked`).test(s3.text), `hole ${K}: "The map for hole ${K} is being checked", distances hidden, scoring still offered`);
  // Found while writing this test: in the satellite view a held hole had no hole selector and no scoring at all (the
  // on-map controls were its only ones). The header and the scoring cards now render for a held hole.
  const nav3 = await pg.evaluate(() => ({ next: !!document.querySelector('button[aria-label="Next hole"]:not([disabled])'), prev: !!document.querySelector('button[aria-label="Previous hole"]:not([disabled])'), head: (document.querySelector(".holehead .hnum")?.textContent || ""), cards: document.querySelectorAll(".hole-body .cards > *, .hole-body .pcard, .hole-body [class*=card]").length }));
  ok(nav3.next && nav3.prev && /Hole 3/.test(nav3.head) && nav3.cards > 0, `on the held hole the golfer can still change hole and score (next ${nav3.next}, prev ${nav3.prev}, "${nav3.head}", scoring cards ${nav3.cards})`);
  if (SHOT) await pg.screenshot({ path: join(SHOTS, "r3_verified_conflict_hole_held_390.png") });
  await goHole(pg, 2); const s4 = await state(pg); // -> hole 4
  ok(!s4.held && !s4.all, "hole 4 (unaffected) shows its map again");
}
// The administrator reviews and resolves the conflict; a fresh load of the round shows hole 3.
{ const mv = await adm(`/api/admin/courses/mapview?id=${C.id}`);
  const rs = await adm("/api/admin/courses/mapresolve", { id: C.id, holes: [K], reason: "hole 3 plays from the forward tee this season; map checked", evidence: "superintendent note 2026-12-20 (test)", cardRev: mv.integrity.cardRev, geoSig: mv.integrity.geoSig });
  ok(rs.ok && JSON.stringify(rs.integrity.hold) === "[]", "the administrator's resolution is accepted");
  maps.length = 0; await pg.reload({ waitUntil: "load", timeout: 20000 }); await pg.waitForTimeout(800); // the same golfer, the same device, a fresh load of the round
  await diagram(pg); await waitMap(pg); await goHole(pg, K);
  const served = maps[maps.length - 1]; const s = await state(pg);
  ok(served && !served.holdHoles && JSON.stringify(served.resolvedHoles) === `[${K}]` && !s.held && !s.all, `after the resolution hole ${K} shows its map again (resolved ${JSON.stringify(served?.resolvedHoles)})`);
  if (SHOT) await pg.screenshot({ path: join(SHOTS, "r3_verified_conflict_resolved_390.png") });
  await ctx.close();
}
await browser.close(); server.close(); await mf.dispose();
console.log(`P12R3 verified-map conflict (running app): ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
