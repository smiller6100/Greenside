// P12 round 3 — the MAPPING CENTER, end to end in the RUNNING app (built SPA + real worker in miniflare; REAL
// OpenStreetMap geometry for Legend at Bristlecone and its official scorecard). The course's published map has one
// broken hole: its tee point sits 30% of the way to the green, so the hole measures far short of its scorecard row.
// At 390 and at 1280:
//   1. a golfer plays the course: scoring works, the bad hole shows one discreet line and no distance, nothing asks the
//      golfer to map anything;
//   2. a task has appeared in the Mapping Center by itself, with the dashboard counts;
//   3. a second golfer meeting the same problem only raises the frequency;
//   4. the administrator clicks the task and lands in the mapping editor on that course and hole, the issue highlighted,
//      the scorecard row and the measurement beside it;
//   5. corrects the tee, previews, publishes;
//   6. the task resolves by itself;
//   7. a later golfer (fresh device) gets the corrected hole with distances, and the first golfer's device gets it on its
//      next load; nobody reported anything.
// Run: npx vite build && npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs --log-level=error && node ux/p12r3_mapcenter_app_test.mjs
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
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.P12R3_PORT), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "p12"); mkdirSync(SHOTS, { recursive: true }); const SHOT = process.env.SHOTS !== "0";
const OSM = JSON.parse(readFileSync(join(ROOT, "worker/fixtures/osm/legend_bristlecone.json"), "utf8"));
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  outboundService: async (req) => {
    const u = new URL(req.url);
    if (/overpass/.test(u.hostname)) return new Response(JSON.stringify({ elements: OSM.elements }), { headers: { "content-type": "application/json" } });
    if (u.hostname === "api.openstreetmap.org") return new Response("down", { status: 503 });
    return new Response("no network in test", { status: 599 });
  },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const until = async (f, ms = 10000) => { const t = Date.now(); for (;;) { const v = await f(); if (v || Date.now() - t > ms) return v; await new Promise((r) => setTimeout(r, 60)); } };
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
const account = async (u, name) => { const a = await (await api("/api/account/signup", { username: u, password: "secret123", name })).json(); return { id: a.accountId, secret: a.secret, name: a.name, username: a.username }; };
const browser = await chromium.launch();
const BLOCK = /fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|workers\.dev/; // never the production site, never a real provider
async function golferPage(acc, W, Hh) {
  const ctx = await browser.newContext({ viewport: { width: W, height: Hh }, deviceScaleFactor: 1 });
  await ctx.route(BLOCK, (r) => r.abort());
  await blockProduction(ctx); // the production site: HTTP and WebSocket (ux/p12_netguard.mjs)
  await ctx.addInitScript((a) => { try { if (sessionStorage.getItem("__s")) return; sessionStorage.setItem("__s", "1"); localStorage.clear(); localStorage.setItem("gs:account", JSON.stringify(a)); } catch {} }, acc);
  const pg = await ctx.newPage(); const dialogs = [];
  pg.on("pageerror", (e) => { FAIL++; console.log("  PAGEERR", String(e).slice(0, 200)); }); pg.on("dialog", (d) => { dialogs.push(d.message()); d.dismiss().catch(() => {}); });
  await pg.goto(`${base}/#/`, { waitUntil: "load", timeout: 20000 });
  await pg.locator(".cpi .searchbox input").waitFor({ timeout: 10000 });
  return { ctx, pg, dialogs };
}
const homePick = async (pg, term, name) => { await pg.locator(".cpi .searchbox input").fill(term); const row = pg.locator(".cpi button.srow", { hasText: name }).first(); await row.waitFor({ timeout: 8000 }); await row.click(); await pg.locator(".coursecard").waitFor({ timeout: 8000 }); };
const homeTee = async (pg, tee) => { if (!(await pg.locator(".cardgrid").count())) await pg.locator("button.addp", { hasText: /Tees and scorecard/ }).click(); const th = pg.locator("th.cg-rl.tee", { hasText: new RegExp(`^${tee}$`) }).first(); await th.waitFor({ timeout: 5000 }); await th.click(); await pg.waitForFunction((t) => (document.querySelector(".coursecard .cc-meta")?.textContent || "").includes(t), tee, { timeout: 5000 }); };
async function startRound(pg) {
  const before = created.length;
  await pg.locator("button.primary", { hasText: /Create round/ }).click();
  await pg.waitForFunction(() => /#\/r\//.test(location.hash), null, { timeout: 10000 }).catch(() => {});
  await until(() => created.length > before, 6000);
  return pg.evaluate(() => (location.hash.match(/#\/r\/([A-Za-z0-9]+)/) || [])[1] || "");
}
const roundState = async (code) => (await mf.dispatchFetch(`${base}/api/round/${code}`)).json();
const diagram = async (pg) => { const play = pg.getByRole("button", { name: /^Hole$/ }).last(); await play.waitFor({ timeout: 10000 }).catch(() => {}); await play.click().catch(() => {}); await pg.locator(".holehead, .glmap-top, .holemap-empty").first().waitFor({ timeout: 10000 }).catch(() => {});
  const sw = pg.getByRole("button", { name: /Diagram/i }).first(); if (await sw.isVisible().catch(() => false)) await sw.click(); };
const waitMap = async (pg, from) => { await until(() => maps.length > from, 20000); await pg.waitForFunction(() => document.querySelector('.holemap-legend, .holemap-empty') || /From mapped tee|From the tee/.test(document.body.innerText), null, { timeout: 20000 }).catch(() => {}); };
// the hole on screen: the diagram header, or the satellite map's own header
const holeNo = (pg) => pg.evaluate(() => Number(((document.querySelector(".holehead .hnum")?.textContent || "").match(/Hole\s*(\d+)/) || (document.querySelector(".glmap-top")?.getAttribute("aria-label") || "").match(/Hole\s*(\d+)/) || [])[1]) || 0);
const goHole = async (pg, n) => { for (let i = 0; i < 40; i++) { const at = await holeNo(pg); if (at === n) return true; if (!at) { await pg.waitForTimeout(150); continue; }
  const b = pg.locator(`button[aria-label="${at < n ? "Next hole" : "Previous hole"}" i]:not([disabled])`).first(); if (!(await b.count())) { await pg.waitForTimeout(150); continue; }
  await b.click({ timeout: 3000 }).catch(() => {}); await until(async () => (await holeNo(pg)) !== at, 3000); } return false; };
const holeView = (pg) => pg.evaluate(() => ({ held: !!document.querySelector('[data-testid="hole-withheld"]'), heldText: (document.querySelector('[data-testid="hole-withheld"]')?.textContent || "").trim(), all: !!document.querySelector('[data-testid="map-withheld"]'), nodist: !!document.querySelector('[data-testid="no-distances"]'),
  capture: !!document.querySelector(".cap-ui, .cap-save, .cap-seg"), mapAsk: [...document.querySelectorAll("button, a")].filter((b) => /map this hole|place the (tee|green)|save hole|pin|report/i.test(b.textContent || "")).map((b) => (b.textContent || "").trim()), modal: !!document.querySelector('[role="dialog"], .m9-sheet, .m9-ask'),
  // distances on screen: the satellite view's front / centre / back panel, or the diagram's legend
  dist: [...document.querySelectorAll(".glmap-panel .dist-row")].map((e) => Number(((e.textContent || "").match(/\d{2,3}/) || [])[0]) || 0).filter(Boolean), drawn: !!document.querySelector(".glmap-panel .dist-row, .holemap-legend"), text: (document.querySelector(".hx")?.textContent || "").replace(/\s+/g, " ").slice(0, 300) }));

const CARDJ = JSON.parse(readFileSync(join(ROOT, "worker/fixtures/corpus_p12/p12_legend_bristlecone_card.json"), "utf8"));
const tees = CARDJ.tees.map((t) => ({ name: t.name, holes: t.yards.map((y, i) => ({ num: i + 1, par: CARDJ.rows[t.parRow][i], si: CARDJ.rows[t.siRow][i], yards: y })) }));
const BLUE = tees.find((t) => t.name === "Blue").holes;
const AT = { lat: 43.1141, lng: -88.3225 };
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
const cat = async (path, b) => (await CAT.fetch(`https://do/${path}`, b ? { method: "POST", body: JSON.stringify(b) } : {})).json();
const adm = async (p, b) => (await mf.dispatchFetch(`${base}${p}`, { method: b ? "POST" : "GET", headers: { "content-type": "application/json", "x-admin-key": "K" }, body: b ? JSON.stringify(b) : undefined })).json();
const yds = (a, b) => { const R = 6371000, t = Math.PI / 180, dLa = (b[0] - a[0]) * t, dLn = (b[1] - a[1]) * t; const x = Math.sin(dLa / 2) ** 2 + Math.cos(a[0] * t) * Math.cos(b[0] * t) * Math.sin(dLn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)) * 1.0936133; };
const wx = (lng) => ((lng + 180) / 360) * 256, wy = (lat) => { const s = Math.sin(lat * Math.PI / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256; };
const tasks = async (id, status = "active") => { const l = await adm(`/api/admin/courses/mapcenter?status=${status}&id=${id}`); return (l.courses || []).flatMap((c) => c.layouts.flatMap((x) => x.holes.flatMap((h) => h.tasks))); };
const yes = async (pg, re) => { const d = pg.locator('[data-testid="m9-ask-confirm"]').last(); await d.waitFor({ timeout: 10000 }); const t = (await d.innerText()).replace(/\s+/g, " "); if (re && !re.test(t)) { FAIL++; console.log("  FAIL: the question reads: " + t); } await d.locator("button.primary, button.dangerbtn").click(); await d.waitFor({ state: "detached", timeout: 6000 }).catch(() => {}); return t; }; // P13: one plain question, nothing to write
const typing = (pg) => pg.locator('[data-testid="m9-ask-text"]').count(); // P13: no course-administration action asks for text
const shot = async (pg, name) => { if (SHOT) await pg.screenshot({ path: join(SHOTS, name + ".png") }); };
const overflowX = (pg) => pg.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);

// The real geometry, built once through the golfer path of a healthy course; the hole to break is a par 4 whose
// straight tee-to-green length is close to its scorecard yardage (so the corrected tee point fits the card).
const REF = await cat("upsert", { name: "Reference Pines Golf Club", where: "Hartland, WI", holes: BLUE, tees, defaultTee: "Blue", source: "provider", coordSrc: "provider", ...AT });
const REAL = await (await api(`/api/holemap?lat=${AT.lat}&lng=${AT.lng}&holes=18&hv=1&cid=${REF.id}`)).json();
const K = [2, 3, 4, 5, 6].find((n) => { const h = REAL.holes.find((x) => x.ref === n), c = BLUE.find((x) => x.num === n); return h && c.par === 4 && Math.abs(yds(h.tee, h.greenC) / c.yards - 1) < 0.07; });
ok(REAL.available && REAL.holes.length === 18 && !!K, `setup: real geometry, 18 holes; the hole to break is hole ${K}`);
const TRUE_TEE = REAL.holes.find((h) => h.ref === K).tee, GREEN = REAL.holes.find((h) => h.ref === K).greenC, CARD_K = BLUE.find((h) => h.num === K);
const BAD_TEE = [GREEN[0] + (TRUE_TEE[0] - GREEN[0]) * 0.3, GREEN[1] + (TRUE_TEE[1] - GREEN[1]) * 0.3];
const broken = () => JSON.parse(JSON.stringify(REAL.holes)).map((h) => (h.ref === K ? { ...h, tee: BAD_TEE, line: [BAD_TEE, GREEN], tees: [] } : h));

let seq = 0;
for (const [W, Hh] of [[390, 844], [1280, 800]]) {
  const tag = String(W), NAME = `Mapping Pines ${tag} Golf Club`; seq++;
  const C = await cat("upsert", { name: NAME, where: "Hartland, WI", holes: BLUE, tees, defaultTee: "Blue", source: "provider", coordSrc: "provider", ...AT });
  await cat("savemap", { coordkey: `cid:${C.id}`, name: "admin", provenance: "admin", force: true, map: { available: true, holes: broken(), osmName: REAL.osmName } });
  ok((await tasks(C.id)).length === 0, `${tag}: setup: nothing is in the Mapping Center for this course before a golfer plays it`);

  // ---- 1. golfer one plays the course
  const G1 = await account(`mcg1x${tag}`, "Gail"); const g1 = await golferPage(G1, W, Hh); let m0 = maps.length;
  await homePick(g1.pg, `mapping pines ${tag}`, NAME); await homeTee(g1.pg, "Blue");
  const code1 = await startRound(g1.pg); const st1 = await roundState(code1);
  ok(!!code1 && st1.courseId === C.id, `${tag}: golfer one starts a round on the catalog course`);
  await diagram(g1.pg); await waitMap(g1.pg, m0);
  const served1 = maps[maps.length - 1];
  ok(served1 && served1.available && JSON.stringify(served1.holdHoles) === `[${K}]` && served1.guidance !== "withheld", `${tag}: the app is served the map with hole ${K} held and the other holes shown (${JSON.stringify(served1?.holdHoles)})`);
  const v1 = await holeView(g1.pg);
  ok((await holeNo(g1.pg)) === 1 && !v1.held && !v1.all && !v1.nodist && v1.drawn && v1.dist.length >= 1, `${tag}: hole 1 shows its map and distances (${v1.dist.join("/")})`);
  ok(await goHole(g1.pg, K), `${tag}: the golfer walks to hole ${K}`);
  const vK = await holeView(g1.pg);
  ok(vK.held && new RegExp(`hole ${K} is being checked`).test(vK.heldText) && /Scoring works as normal/.test(vK.heldText) && vK.heldText.length < 140, `${tag}: hole ${K} shows one discreet line ("${vK.heldText}")`);
  ok(!vK.dist.length && !vK.drawn, `${tag}: no distance and no map is shown for the bad hole (never a fabricated one)`);
  ok(!vK.capture && vK.mapAsk.length === 0 && !vK.modal && g1.dialogs.length === 0, `${tag}: nothing asks the golfer to map, pin or report anything (${vK.mapAsk.join("|") || "no such control"})`);
  // scoring on the bad hole
  const par = g1.pg.getByRole("button", { name: /tap to log par/ }).first(); await par.waitFor({ timeout: 6000 }); await par.click();
  const scored = await until(async () => { const s = await roundState(code1); const pid = s.players?.[0]?.id; return s.scores?.[pid]?.[K] === CARD_K.par ? s : null; });
  ok(!!scored, `${tag}: scoring works on the bad hole (par ${CARD_K.par} recorded on the server)`);
  await shot(g1.pg, `mapcenter_golfer_hole_held_${tag}`);
  ok(!(await overflowX(g1.pg)), `${tag}: the golfer's hole view does not scroll sideways`);

  // ---- 2. the task appeared by itself
  const t1 = await until(async () => (await tasks(C.id)).find((t) => t.code === "hole-fails-card" && t.hole === K) || null);
  ok(t1 && t1.status === "open" && t1.severity === "block" && t1.n >= 1 && (await tasks(C.id)).length === 1, `${tag}: one task was filed automatically for hole ${K} (met ${t1?.n} time(s)); the golfer reported nothing`);

  // ---- 3. a second golfer meets the same problem
  const G2 = await account(`mcg2x${tag}`, "Hank"); const g2 = await golferPage(G2, W, Hh); m0 = maps.length;
  await homePick(g2.pg, `mapping pines ${tag}`, NAME); await homeTee(g2.pg, "Blue"); await startRound(g2.pg); await diagram(g2.pg); await waitMap(g2.pg, m0);
  const t2 = await until(async () => { const x = (await tasks(C.id)).find((t) => t.id === t1.id); return x && x.n > t1.n ? x : null; });
  ok(t2 && t2.n > t1.n && t2.firstAt === t1.firstAt && t2.lastAt >= t1.lastAt && (await tasks(C.id)).length === 1, `${tag}: the second golfer only raises the frequency (${t1.n} -> ${t2?.n}); still one task, first seen unchanged`);
  await g2.ctx.close();

  // ---- 4. the administrator: Mapping Center -> the task -> the editor
  const actx = await browser.newContext({ viewport: { width: W, height: Hh }, deviceScaleFactor: 1, hasTouch: W < 800 });
  await actx.route(BLOCK, (r) => r.abort());
  await blockProduction(actx); // the production site: HTTP and WebSocket (ux/p12_netguard.mjs)
  const ap = await actx.newPage(); ap.on("pageerror", (e) => { FAIL++; console.log("  PAGEERR", String(e).slice(0, 300)); });
  await ap.goto(`${base}/#/admin`, { waitUntil: "load" });
  await ap.locator(".cda-authcard").waitFor({ timeout: 8000 }); await ap.locator(".admin-pw").fill("K"); await ap.getByRole("button", { name: "Log in" }).click();
  await ap.locator(".cda-nav button", { hasText: "Needs Review" }).click();
  await ap.locator('[data-testid="mc-counts"]').waitFor({ timeout: 10000 });
  ok(/#\/admin\/review/.test(await ap.evaluate(() => location.hash)) && await ap.locator('[data-testid="course-data-admin"] [data-testid="mapping-center"]').count() === 1, `${tag}: the review queue is a section inside Course Data Admin`);
  const cnt = async (k) => Number(await ap.locator(`[data-testid="mc-counts"] [data-count="${k}"] b`).textContent());
  const all0 = await adm("/api/admin/courses/mapcenter");
  // the queue also lists what a course's own record lacks (no location, no scorecard): each is one more line to do, and a course with only such lines is one more course
  const own = () => ap.evaluate(() => ({ lines: document.querySelectorAll(".mc-lack").length, courses: [...document.querySelectorAll(".mc-course[data-course]")].filter((e) => !e.querySelector(".mc-task[data-task]")).length }));
  const own0 = await own();
  ok(await cnt("courses") === all0.counts.affectedCourses + own0.courses && await cnt("holes") === all0.counts.affectedHoles && await cnt("outstanding") === all0.counts.outstanding + own0.lines && await cnt("completed") === all0.counts.completed && all0.counts.outstanding >= 1, `${tag}: dashboard counts: ${await cnt("courses")} course(s), ${await cnt("holes")} hole(s), ${await cnt("outstanding")} outstanding, ${await cnt("completed")} completed`);
  const row = ap.locator(`.mc-course[data-course="${C.id}"] .mc-task[data-code="hole-fails-card"][data-hole="${K}"]`);
  await row.waitFor({ timeout: 8000 });
  { const tx = (await row.textContent()).replace(/\s+/g, " "); const head = (await ap.locator(`.mc-course[data-course="${C.id}"] .mc-course-h`).textContent()).replace(/\s+/g, " ");
    ok(/Hole does not fit the scorecard/.test(tx) && /Distances withheld/.test(tx) && new RegExp(`Met ${t2.n} times`).test(tx) && /first .* last /.test(tx), `${tag}: the task row: what is wrong, its severity, how often it was met, first and last (${tx.slice(0, 120)})`);
    ok(head.includes(NAME) && /1 task/.test(head) && /1 hole/.test(head) && /met by \d+ golfer requests?/.test(head) && (await ap.locator(`.mc-course[data-course="${C.id}"] .mc-hole-h`).textContent()) === `Hole ${K}`, `${tag}: grouped under the course and the hole, with golfer demand (${head.slice(0, 110)})`); }
  await row.locator(".mc-more").click(); await ap.locator('[data-testid="mc-facts"]').waitFor({ timeout: 8000 });
  { const f = (await ap.locator('[data-testid="mc-facts"]').textContent()).replace(/\s+/g, " "); const brokenYds = Math.round(yds(BAD_TEE, GREEN));
    ok(/Official scorecard/.test(f) && new RegExp(`hole ${K}: par ${CARD_K.par}`).test(f) && /\d{3}.*yds/.test(f) && /Published map: 18 holes · not verified · version 1/.test(f) && new RegExp(`${brokenYds} yds along the mapped line`).test(f) && /tee mapped · green mapped/.test(f), `${tag}: the task shows the official scorecard row, the published map and the estimated measurement side by side (${f.slice(0, 200)})`);
    const h = (await ap.locator('[data-testid="mc-history"]').textContent()); ok(/Detected/.test(h) && /automatic/.test(h), `${tag}: and its history (detected automatically)`); }
  await row.scrollIntoViewIfNeeded(); await shot(ap, `mapcenter_dashboard_${tag}`);
  ok(!(await overflowX(ap)), `${tag}: the Mapping Center does not scroll sideways`);
  // assign + start from the UI
  await row.locator('[data-testid="mc-more"] > summary').click(); // P13: history and assignment are one tap away
  await row.getByRole("button", { name: "Assign to me" }).click();
  await ap.locator(`.mc-task[data-task="${t1.id}"] [data-testid="mc-task-meta"]`, { hasText: "assigned to you" }).waitFor({ timeout: 8000 });
  await row.getByRole("button", { name: "Start work" }).click();
  await ap.locator(`.mc-task[data-task="${t1.id}"][data-status="in-progress"]`).waitFor({ timeout: 8000 });
  { const t = (await tasks(C.id)).find((x) => x.id === t1.id); ok(t.status === "in-progress" && /^admin-key:/.test(t.assignee), `${tag}: assigned to the signed-in administrator and in progress (${t.assignee})`); }
  await row.locator(".mc-task-main").click();
  await ap.locator('[data-testid="mw-issue"]').waitFor({ timeout: 12000 });
  await ap.waitForFunction((k) => new RegExp(`Hole ${k} map editor`).test(document.querySelector(".mw-svg")?.getAttribute("aria-label") || ""), K, { timeout: 8000 }).catch(() => {});
  { const hash = await ap.evaluate(() => location.hash), it = (await ap.locator('[data-testid="mw-issue"]').textContent()).replace(/\s+/g, " ");
    ok(hash.startsWith(`#/admin/course/${C.id}/map?`) && new RegExp(`hole=${K}&`).test(hash) && /issue=hole-fails-card/.test(hash) && (await ap.locator(".cws-name h1").textContent()) === NAME && new RegExp(`Hole ${K} map editor`).test(await ap.locator(".mw-svg").getAttribute("aria-label")), `${tag}: clicking the task opens the mapping editor on that course and hole (${hash.slice(0, 70)})`);
    ok(new RegExp(`Hole ${K}`).test(it) && !/hole-fails-card/.test(it) && await ap.locator('[data-testid="mw-issue"]').getAttribute("data-code") === "hole-fails-card" && /Hole does not fit the scorecard/.test(it) && await ap.locator(".mw-hbtn.issue.on").textContent() === String(K) && await ap.locator('[data-testid="mw-issue-ring"]').count() === 1 && await ap.locator(".mw-table tbody tr.issue").count() === 1, `${tag}: the issue is highlighted: banner, hole strip, map ring, scorecard row (${it.slice(0, 100)})`);
    const hc = (await ap.locator('[data-testid="mw-holecard"]').textContent()).replace(/\s+/g, " ");
    ok(new RegExp(`Hole ${K}`).test(hc) && new RegExp(`Par ${CARD_K.par}`).test(hc) && /Stroke index \d+/.test(hc) && new RegExp(`${CARD_K.yards} yds`).test(hc) && new RegExp(`Mapped: ${Math.round(yds(BAD_TEE, GREEN))} yds`).test(hc) && /Does not fit/.test(hc), `${tag}: the scorecard and the measurement sit beside the map (${hc.slice(0, 130)})`);
    const is = (await ap.locator('[data-testid="mw-issues"]').textContent()).replace(/\s+/g, " "); ok(new RegExp(`Hole ${K}`).test(is), `${tag}: the workspace lists the open problems of the published map`); }
  // (review) opened from the Mapping Center, the editor's back control leads back there, and the nav says so
  { const back = ap.locator('[data-testid="cda-back-mapping"]');
    ok(/[?&]from=mapping(&|$)/.test(await ap.evaluate(() => location.hash)) && await back.count() === 1 && /Needs Review/.test(await back.textContent()) && await ap.locator(".cda-back", { hasText: /^\s*Courses\s*$/ }).count() === 0 && /Needs Review/.test(await ap.locator(".cda-nav button.on").textContent()), `${tag}: the editor opened from a task offers "Needs Review" as its way back (not "Course Database")`); }
  await ap.locator('[data-testid="mw-issue"]').scrollIntoViewIfNeeded(); await shot(ap, `mapcenter_editor_${tag}`);

  // ---- 5. correct the tee, preview, publish
  let target = null;
  for (let i = 0; i < 6 && !target; i++) {
    await ap.evaluate(() => document.querySelector(".mw-canvas").scrollIntoView({ block: "center" }));
    const g = await ap.evaluate(() => { const c = (sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }; const s = document.querySelector(".mw-svg").getBoundingClientRect(); return { tee: c(".mw-handle.tee"), pin: c(".mw-handle.pin"), box: [s.x, s.y, s.width, s.height] }; });
    // the map is a rotated, scaled Web-Mercator view: two known points (the mis-placed tee and the flag) give the transform
    const w1 = [wx(BAD_TEE[1]), wy(BAD_TEE[0])], w2 = [wx(GREEN[1]), wy(GREEN[0])], wt = [wx(TRUE_TEE[1]), wy(TRUE_TEE[0])];
    const dz = [g.tee[0] - g.pin[0], g.tee[1] - g.pin[1]], dw = [w1[0] - w2[0], w1[1] - w2[1]], den = dw[0] ** 2 + dw[1] ** 2;
    const a = [(dz[0] * dw[0] + dz[1] * dw[1]) / den, (dz[1] * dw[0] - dz[0] * dw[1]) / den], d = [wt[0] - w2[0], wt[1] - w2[1]];
    const p = [g.pin[0] + a[0] * d[0] - a[1] * d[1], g.pin[1] + a[1] * d[0] + a[0] * d[1]];
    if (p[0] > g.box[0] + 12 && p[0] < g.box[0] + g.box[2] - 12 && p[1] > g.box[1] + 12 && p[1] < g.box[1] + g.box[3] - 12 && p[1] > 60 && p[1] < Hh - 12) target = p;
    else await ap.getByRole("button", { name: "Zoom out" }).click();
  }
  ok(!!target, `${tag}: the real tee position is on the editor's map`);
  await ap.getByRole("button", { name: /^Tee$/ }).click();
  if (target) await ap.mouse.click(target[0], target[1]);
  await ap.locator('[data-testid="mw-draft"]').waitFor({ timeout: 6000 });
  await ap.locator('[data-testid="mw-draft"][data-state="saved"]').waitFor({ timeout: 8000 });
  const dv = await until(async () => { const v = await adm(`/api/admin/courses/mapview?id=${C.id}`); return v.draft ? v : null; });
  const draftTee = dv?.draft?.holes.find((h) => h.ref === K)?.tee;
  ok(draftTee && yds(draftTee, TRUE_TEE) < 12 && dv.saved.version === 1, `${tag}: the tee is placed in the draft, ${draftTee ? Math.round(yds(draftTee, TRUE_TEE)) : "?"} yds from where OpenStreetMap has it; nothing is published yet`);
  { const hc = (await ap.locator('[data-testid="mw-holecard"]').textContent()).replace(/\s+/g, " "); const mapped = Number(/Mapped: (\d+) yds/.exec(hc)?.[1]);
    ok(Math.abs(mapped / CARD_K.yards - 1) < 0.1 && !/Does not fit/.test(hc), `${tag}: the hole now measures ${mapped} yds against the card's ${CARD_K.yards} and no longer fails`); }
  ok(JSON.stringify((await (await api(`/api/holemap?lat=${AT.lat}&lng=${AT.lng}&holes=18&hv=1&cid=${C.id}`)).json()).holdHoles) === `[${K}]` && (await tasks(C.id)).length === 1, `${tag}: a draft changes nothing for golfers and resolves nothing`);
  const pre = await until(async () => { const x = (await tasks(C.id)).find((t) => t.id === t1.id); return x && x.n > t2.n ? x : null; }); // (the check just above was itself a request)
  await ap.getByRole("button", { name: "Preview" }).click();
  await ap.locator('[data-testid="mw-review"]').waitFor({ timeout: 8000 });
  { const tx = (await ap.locator('[data-testid="mw-review"]').textContent()).replace(/\s+/g, " "); const st = await ap.locator('[data-testid="mw-pv-state"]').getAttribute("data-geo");
    ok(new RegExp(`Hole ${K}: tee moved`).test(tx) && /Nothing is published yet/.test(tx) && st === "plausible" && await ap.locator(".mw-pv-hole.held").count() === 0 && await ap.locator('[data-testid="mw-pv-holes"] .mw-pv-hole').count() === 18, `${tag}: the preview shows the change and that golfers would get a distance on all 18 holes (${st})`); }
  await ap.locator('[data-testid="mw-review"]').scrollIntoViewIfNeeded(); await shot(ap, `mapcenter_preview_${tag}`);
  await ap.getByRole("button", { name: "Close preview" }).click();
  await ap.getByRole("button", { name: /^Publish$/ }).click(); await yes(ap, /no satellite picture or map/); // P12F: imagery is blocked in this browser, so the publish asks once
  await ap.locator(".mw-msg", { hasText: /^Published\./ }).waitFor({ timeout: 10000 });

  // ---- 6. the task resolved by itself
  const done = (await tasks(C.id, "resolved")).find((t) => t.id === t1.id);
  ok(done && done.status === "resolved" && done.resolvedBy === "system" && (await tasks(C.id)).length === 0, `${tag}: publishing resolved the task automatically (${done?.resolution})`);
  ok(!(await ap.locator('[data-testid="mw-issues"]').count()), `${tag}: the workspace no longer lists a problem`);
  await ap.locator('[data-testid="cda-back-mapping"]').click();
  await ap.locator('[data-testid="mc-counts"]').waitFor({ timeout: 10000 });
  const all1 = await adm("/api/admin/courses/mapcenter");
  const own1 = await own();
  ok(await cnt("outstanding") === all1.counts.outstanding + own1.lines && await cnt("completed") === all0.counts.completed + 1 && all1.counts.affectedCourses === all0.counts.affectedCourses - 1 && await cnt("courses") === all1.counts.affectedCourses + own1.courses && all1.counts.outstanding === all0.counts.outstanding - 1 && !(await ap.locator(`.mc-course[data-course="${C.id}"]`).count()), `${tag}: the counts moved: ${await cnt("outstanding")} outstanding, ${await cnt("completed")} completed; the course left the outstanding list`);
  await ap.locator('[data-testid="mc-menu"] > button').click(); await ap.locator('[data-testid="mc-view-resolved"]').click();
  const drow = ap.locator(`.mc-course[data-course="${C.id}"] .mc-task[data-task="${t1.id}"][data-status="resolved"]`); await drow.waitFor({ timeout: 8000 });
  await drow.locator(".mc-more").click(); await drow.locator('[data-testid="mc-more"] > summary').click(); await ap.locator('[data-testid="mc-history"] li').first().waitFor({ timeout: 8000 });
  { const h = (await ap.locator('[data-testid="mc-history"]').textContent()).replace(/\s+/g, " ");
    ok(/Resolved automatically/.test(h) && /Work started/.test(h) && /Assigned/.test(h) && /Detected/.test(h), `${tag}: the completed task keeps its whole history (${h.slice(0, 140)})`); }
  await drow.scrollIntoViewIfNeeded(); await shot(ap, `mapcenter_resolved_${tag}`);
  // (review) back from the editor returns to the SAME Mapping Center view (here: Completed), not to Courses
  await drow.locator(".mc-task-main").click(); await ap.locator('[data-testid="cda-back-mapping"]').waitFor({ timeout: 10000 });
  ok(/from=mapping\.resolved/.test(await ap.evaluate(() => location.hash)), `${tag}: the link from the Completed view remembers that view`);
  await ap.locator('[data-testid="cda-back-mapping"]').click(); await ap.locator('[data-testid="mc-counts"]').waitFor({ timeout: 10000 });
  await ap.locator(`.mc-course[data-course="${C.id}"] .mc-task[data-task="${t1.id}"][data-status="resolved"]`).waitFor({ timeout: 8000 });
  ok(/^#\/admin\/review\?view=resolved$/.test(await ap.evaluate(() => location.hash)) && await ap.locator('.cda-filters button[aria-pressed="true"]').textContent().then((t) => /Completed/.test(t)), `${tag}: Back returns to the Mapping Center with the Completed view still selected (${await ap.evaluate(() => location.hash)})`);
  // (review) a provider outage is not something to map: its row opens its own details, with "check again" and no editor / work actions
  { const rp = await (await CAT.fetch("https://do/mc", { method: "POST", body: JSON.stringify({ op: "report", report: { cid: C.id, layout: null, src: "system", basis: { map: false, outage: true, none: false, card: true, cardState: "authoritative", verified: false, refs: [] }, issues: [{ code: "provider-outage", hole: 0, severity: "info", detail: "no geometry source could be reached; this says nothing about the course" }] } }) })).json();
    // (review) the outage note and its "Show" control; every view filter and that control are full-size touch targets
    await ap.locator('[data-testid="mc-menu"] > button').click(); await ap.locator('[data-testid="mc-view-dismissed"]').click(); // any other view: the list is read again
    const note = ap.locator('[data-testid="mc-outage-note"]'); await note.waitFor({ timeout: 8000 });
    const sizes = await ap.evaluate(() => ({ filters: [...document.querySelectorAll(".cda-filters button")].map((b) => [b.textContent.trim().replace(/\s*\d+$/, ""), Math.round(b.getBoundingClientRect().height)]), show: (() => { const r = document.querySelector('[data-testid="mc-outage-note"] button').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })(), over: document.documentElement.scrollWidth - window.innerWidth }));
    ok(sizes.filters.length >= 5 && sizes.filters.every(([, h]) => h >= 44) && sizes.show[0] >= 44 && sizes.show[1] >= 44 && sizes.over <= 0, `${tag}: the view filters and the outage note's "Show" are at least 44px to touch (${sizes.filters.map((f) => f.join(" ")).join(", ")}; Show ${sizes.show.join("x")})`);
    ok(/when this list is opened, or when a golfer next opens that course\. Nothing runs in between/.test(await note.innerText()), `${tag}: the note says exactly what triggers a re-check, and that nothing runs in between`);
    await note.getByRole("button", { name: "Show" }).click();
    const orow = ap.locator(`.mc-course[data-course="${C.id}"] .mc-task[data-code="provider-outage"]`); await orow.waitFor({ timeout: 8000 });
    const h0 = await ap.evaluate(() => location.hash); await orow.locator(".mc-task-main").click(); await ap.locator('[data-testid="mc-detail"]').waitFor({ timeout: 8000 });
    const dt = (await ap.locator('[data-testid="mc-detail"]').textContent()).replace(/\s+/g, " ");
    ok(rp.ok && rp.created === 1 && await ap.evaluate(() => location.hash) === h0 && /view=outage/.test(h0) && await ap.locator('[data-testid="mw-issue"]').count() === 0, `${tag}: clicking a provider-outage row opens its details in place; it does not open the mapping editor (${h0})`);
    ok(await orow.getByRole("button", { name: "Check again now" }).count() === 1 && await orow.getByRole("button", { name: "Start work" }).count() === 0 && await orow.getByRole("button", { name: /Assign to me/ }).count() === 0 && await orow.getByRole("button", { name: /Open in the mapping editor/ }).count() === 0 && await orow.locator("select.mc-assign").count() === 0, `${tag}: an outage offers "Check again now" and none of the mapping-work actions`);
    ok(/Next automatic check: the first time this list is opened, or a golfer opens this course, after/.test(dt) && /0 of \d+ automatic checks used/.test(dt) && /Nothing checks in between/.test(dt) && !/provider-outage/.test(dt), `${tag}: it says honestly when the next automatic check can happen (${dt.slice(0, 200)})`);
    await orow.getByRole("button", { name: "Check again now" }).click();
    const gone = await until(async () => (await tasks(C.id, "outage")).length === 0, 10000);
    ok(gone === true, `${tag}: "Check again now" with the provider reachable clears the outage`); }
  // (review) a catalog course with no saved location: a golfer's round files a course-level task; it opens the COURSE
  // page (where the location is set), not the map editor, and closes when the location is saved
  { const NLN = `Nowhere Yet ${tag} Golf Club`; const NL = await cat("upsert", { name: NLN, where: "Hartland, WI", holes: BLUE, tees, defaultTee: "Blue", source: "provider" });
    const rr = await (await api("/api/round", { name: "No location", courseName: NLN, courseId: NL.id, course: BLUE, teeName: "Blue", players: [{ id: "p1", name: "Gail", hcp: 10 }] })).json();
    const t = await until(async () => (await tasks(NL.id)).find((x) => x.code === "location-missing"), 8000);
    ok(rr.code && t && t.severity === "block" && !t.hole, `${tag}: a round at a catalog course with no saved location files one course-level task (${t && t.detail})`);
    await ap.locator(".cda-filters button", { hasText: "Outstanding" }).click();
    const lrow = ap.locator(`.mc-course[data-course="${NL.id}"] .mc-task[data-code="location-missing"]`); await lrow.waitFor({ timeout: 8000 }); await lrow.scrollIntoViewIfNeeded();
    const lt = (await lrow.innerText()).replace(/\s+/g, " ");
    ok(/No saved location/i.test(lt) && !/location-missing/.test(lt), `${tag}: the row names the problem in words, not by its internal code (${lt.slice(0, 110)})`);
    await shot(ap, `mapcenter_no_location_${tag}`);
    await lrow.locator(".mc-task-main").click();
    await ap.waitForFunction((id) => decodeURIComponent(location.hash).includes(`#/admin/course/${id}`), NL.id, { timeout: 8000 });
    const tabs = ap.locator(".cda-tabs button"); await tabs.first().waitFor({ timeout: 10000 });
    const page = await ap.evaluate(() => ({ hash: decodeURIComponent(location.hash), editor: !!document.querySelector('[data-testid="mw-issue"], [data-testid="map-workspace"]'), tabs: [...document.querySelectorAll(".cda-tabs button")].map((b) => [b.textContent.trim(), Math.round(b.getBoundingClientRect().height)]), over: document.documentElement.scrollWidth - window.innerWidth }));
    const place = ap.locator('[data-testid="mw-noloc"]'); await place.waitFor({ timeout: 8000 }).catch(() => {});
    ok(await place.isVisible() && await ap.locator('[data-testid="mw-loc-find"]').isVisible() && page.tabs.length >= 3 && page.tabs.every(([, h]) => h >= 44) && page.over <= 0, `${tag}: it opens that course where its location is set, and the tabs are at least 44px to touch (${page.tabs.map((x) => x.join(" ")).join(", ")})`);
    const raw = await cat(`getraw?id=${NL.id}`);
    const fix = await adm("/api/admin/courses/location", { id: NL.id, lat: AT.lat + 0.03, lng: AT.lng, reason: "location from the club's site", evidence: "club website contact page, checked on the map", expect: null, baseVersion: raw.version });
    const closed = await until(async () => (await tasks(NL.id)).length === 0, 8000);
    ok(fix.ok && closed === true, `${tag}: saving the course's location closes the task by itself (${fix.error || "closed"})`);
    await ap.goBack(); await ap.locator(".cda-filters button").first().waitFor({ timeout: 10000 }); }
  { const act = (await adm(`/api/admin/courses/activity?id=${C.id}`)).activity.map((x) => x.op); ok(act.includes("admin-publish") && act.includes("task-assigned") && act.includes("task-started"), `${tag}: the course's audit trail has the publish and the task changes (${act.slice(0, 5).join(", ")})`); }
  await actx.close();

  // ---- 7. a later golfer on a fresh device, then the first golfer's own device
  const G3 = await account(`mcg3x${tag}`, "Ines"); const g3 = await golferPage(G3, W, Hh); m0 = maps.length;
  await homePick(g3.pg, `mapping pines ${tag}`, NAME); await homeTee(g3.pg, "Blue"); await startRound(g3.pg); await diagram(g3.pg); await waitMap(g3.pg, m0);
  const served3 = maps[maps.length - 1]; const s3tee = served3?.holes?.find((h) => h.ref === K)?.tee;
  ok(served3 && served3.available && !served3.holdHoles && served3.geoState === "plausible" && s3tee && yds(s3tee, TRUE_TEE) < 12, `${tag}: a later golfer on a fresh device is served the corrected map: no hole held (${served3?.geoState})`);
  ok(await goHole(g3.pg, K), `${tag}: that golfer walks to hole ${K}`);
  const v3 = await holeView(g3.pg);
  ok(!v3.held && !v3.all && !v3.nodist && v3.drawn && v3.dist.some((d) => Math.abs(d / CARD_K.yards - 1) < 0.12) && !v3.capture && g3.dialogs.length === 0, `${tag}: hole ${K} now shows its map and real distances (${v3.dist.join("/")} against the card's ${CARD_K.yards}), with no prompt of any kind`);
  await shot(g3.pg, `mapcenter_golfer_hole_fixed_${tag}`);
  await g3.ctx.close();
  m0 = maps.length; await g1.pg.reload({ waitUntil: "load", timeout: 20000 }); await diagram(g1.pg); await waitMap(g1.pg, m0); await goHole(g1.pg, K);
  const v1b = await holeView(g1.pg);
  ok(!maps[maps.length - 1].holdHoles && !v1b.held && v1b.drawn && v1b.dist.length >= 1, `${tag}: the first golfer's own device gets the correction on its next load (no stale copy keeps the hole hidden)`);
  await g1.ctx.close();
  const end = (await tasks(C.id, "resolved")).find((t) => t.id === t1.id);
  ok(end && pre && end.status === "resolved" && end.n === pre.n && (await tasks(C.id)).length === 0, `${tag}: the later golfers reported nothing and re-opened nothing (frequency still ${end?.n})`);
}
// ---- a hole that is not mapped at all: one quiet line, an OPTIONAL personal pin, never the pin-placing screen by default
{ const NAME = "Seventeen Mapped Golf Club";
  const C = await cat("upsert", { name: NAME, where: "Hartland, WI", holes: BLUE, tees, defaultTee: "Blue", source: "provider", coordSrc: "provider", ...AT });
  await cat("savemap", { coordkey: `cid:${C.id}`, name: "admin", provenance: "admin", force: true, map: { available: true, holes: JSON.parse(JSON.stringify(REAL.holes)).filter((h) => h.ref !== 7), osmName: REAL.osmName } });
  const G = await account("mcg4x", "Jo"); const g = await golferPage(G, 390, 844); const m0 = maps.length;
  await homePick(g.pg, "seventeen mapped", NAME); await homeTee(g.pg, "Blue"); const code = await startRound(g.pg); await diagram(g.pg); await waitMap(g.pg, m0);
  ok(await goHole(g.pg, 7), "unmapped hole: the golfer walks to hole 7");
  const v = await holeView(g.pg); const tx = await g.pg.locator('[data-testid="no-distances"]').textContent().catch(() => "");
  ok(v.nodist && /Distances aren't available for hole 7 yet/.test(tx) && /Scoring works as normal/.test(tx) && !v.dist.length, `unmapped hole: one discreet line and no distance ("${(tx || "").replace(/\s+/g, " ").slice(0, 110)}")`);
  ok(!v.capture && !v.modal && g.dialogs.length === 0 && await g.pg.locator(".hm-pinlink").count() === 1 && /optional/i.test(await g.pg.locator(".hm-pinlink").textContent()), "unmapped hole: the pin-placing screen is not shown; a personal pin is offered as optional");
  const par = g.pg.getByRole("button", { name: /tap to log par/ }).first(); await par.click();
  ok(!!(await until(async () => { const st = await roundState(code); return st.scores?.[st.players?.[0]?.id]?.[7] === BLUE[6].par; })), "unmapped hole: scoring works");
  const t = await until(async () => (await tasks(C.id)).find((x) => x.code === "hole-missing" && x.hole === 7) || null);
  ok(!!t && (await tasks(C.id)).length === 1, "unmapped hole: the Mapping Center has the task; the golfer did nothing");
  await shot(g.pg, "mapcenter_golfer_hole_unmapped_390");
  await g.pg.locator(".hm-pinlink").click(); await g.pg.locator(".cap-ui").waitFor({ timeout: 6000 }).catch(() => {});
  ok(await g.pg.locator(".cap-ui").count() === 1, "unmapped hole: a golfer who wants a personal pin can still add one");
  await g.ctx.close(); }
// ---- (review) a course whose scorecard is in METRES: the hole view converts the card length, in either unit preference
{ const NAME = "Metric Pines Golf Club"; const M2Y = 1.0936133;
  const teesM = tees.map((t) => ({ name: t.name, unit: "m", holes: t.holes.map((h) => ({ ...h, yards: Math.round(h.yards / M2Y) })) })); const BLUE_M = teesM.find((t) => t.name === "Blue").holes;
  const C = await cat("upsert", { name: NAME, where: "Hartland, WI", holes: BLUE_M, tees: teesM, defaultTee: "Blue", source: "provider", coordSrc: "provider", ...AT });
  await cat("savemap", { coordkey: `cid:${C.id}`, name: "admin", provenance: "admin", force: true, map: { available: true, holes: JSON.parse(JSON.stringify(REAL.holes)), osmName: REAL.osmName } });
  const G = await account("mcg5x", "Kim"); const g = await golferPage(G, 390, 844); let m0 = maps.length;
  await homePick(g.pg, "metric pines", NAME); await homeTee(g.pg, "Blue"); const code = await startRound(g.pg); await diagram(g.pg); await waitMap(g.pg, m0);
  const served = maps[maps.length - 1]; const st = await roundState(code);
  ok(served && served.available && served.assoc && served.assoc.unit === "m" && served.assoc.unitSource === "declared" && !served.holdHoles && st.course?.[0]?.yards === BLUE_M[0].yards, `metric card: the round carries the card's own numbers (hole 1: ${st.course?.[0]?.yards}) and the map answer says they are metres, declared (${served?.assoc?.unit}/${served?.assoc?.unitSource})`);
  const cardText = async (pg) => { await pg.getByRole("button", { name: "Settings" }).first().click(); await pg.getByRole("button", { name: /About distances and shots/ }).first().click(); const el = pg.locator('[data-testid="hx-card-dist"]'); await el.waitFor({ timeout: 8000 }); const t = (await el.textContent()).replace(/\s+/g, " "); await pg.locator(".hx-info").getByRole("button", { name: "Close" }).click(); return t; };
  const v = await holeView(g.pg); const t1 = await cardText(g.pg); const n1 = Number(/Card (\d+) yds/.exec(t1)?.[1]);
  ok(!v.held && !v.all && v.drawn && Math.abs(n1 - BLUE_M[0].yards * M2Y) <= 1.5 && n1 !== BLUE_M[0].yards, `metric card, golfer set to yards: hole 1's card length ${BLUE_M[0].yards} m is shown as ${t1} (not as ${BLUE_M[0].yards} yds), and the hole is not held`);
  await g.pg.evaluate(() => localStorage.setItem("gs:bagunit", "m")); // the golfer's distance-unit preference (src/lib/prefs.ts)
  m0 = maps.length; await g.pg.reload({ waitUntil: "load", timeout: 20000 }); await diagram(g.pg); await waitMap(g.pg, m0);
  const t2 = await cardText(g.pg); const n2 = Number(/Card (\d+) m\b/.exec(t2)?.[1]); const v2 = await holeView(g.pg);
  ok(Math.abs(n2 - BLUE_M[0].yards) <= 1 && !v2.held && v2.drawn, `metric card, golfer set to metres: the card length is shown as the card prints it (${t2}; the card says ${BLUE_M[0].yards} m), not shrunk a second time`);
    await g.ctx.close(); }
// ---- (review 3) a task raised on a LIVE OpenStreetMap build that was never banked (the most common automatic task: the
// build fails the scorecard, so nothing is stored). The click-through must still open that hole with the geometry
// golfers are served, the official card and the measurement beside it; and looking must not create a draft.
// ---- (P13) a build with ONE doubtful hole is saved by itself: golfers keep 17 holes, and an administrator has nothing to publish
{ const NAME = "One Doubt Golf Club", tag = "one doubtful hole"; const ot = tees.map((t) => ({ name: t.name, holes: t.holes.map((h) => (h.num === 3 ? { ...h, par: 3, yards: 140 } : h)) }));
  const C = await cat("upsert", { name: NAME, where: "Hartland, WI", holes: ot.find((t) => t.name === "Blue").holes, tees: ot, defaultTee: "Blue", source: "provider", coordSrc: "provider", ...AT });
  const served = await (await api(`/api/holemap?lat=${AT.lat}&lng=${AT.lng}&holes=18&hv=1&cid=${C.id}`)).json(); const v = await adm(`/api/admin/courses/mapview?id=${C.id}`);
  ok(served.available && !served.guidance && JSON.stringify(served.holdHoles) === "[3]" && served.validation?.banked === true && v.saved?.map.holes.length === 18 && !v.live, `${tag}: the map is saved and served, with only hole 3 held (${JSON.stringify(served.holdHoles)}, version ${v.saved?.version})`); }
{ const NAME = "Live Build Golf Club", L = 3, BADH = [3, 7, 11, 15], tag = "live build";
  const lt = tees.map((t) => ({ name: t.name, holes: t.holes.map((h) => (BADH.includes(h.num) ? (h.num === L ? { ...h, par: 3, yards: 140 } : h.par === 3 ? { ...h, par: 5, yards: 560 } : { ...h, par: 3, yards: 140 }) : h)) })); const LB = lt.find((t) => t.name === "Blue").holes;
  const C = await cat("upsert", { name: NAME, where: "Hartland, WI", holes: LB, tees: lt, defaultTee: "Blue", source: "provider", coordSrc: "provider", ...AT });
  const served = await (await api(`/api/holemap?lat=${AT.lat}&lng=${AT.lng}&holes=18&hv=1&cid=${C.id}`)).json();
  const t1 = await until(async () => (await tasks(C.id)).find((t) => t.code === "hole-fails-card" && t.hole === L) || null);
  const v0 = await adm(`/api/admin/courses/mapview?id=${C.id}`); const mappedYds = Math.round(yds(REAL.holes.find((h) => h.ref === L).tee, REAL.holes.find((h) => h.ref === L).greenC));
  ok(served.available && served.holes.length === 18 && JSON.stringify(served.holdHoles) === JSON.stringify(BADH) && served.guidance === "withheld" && served.validation?.banked === false && !!t1 && v0.saved === null && v0.draft === null, `${tag}: (setup) golfers are served the OpenStreetMap build with hole ${L} held; it is not banked, and the task is filed (hold ${JSON.stringify(served.holdHoles)}, saved ${v0.saved})`);
  ok(v0.liveState === "served" && v0.live && v0.live.holes.length === 18 && JSON.stringify(v0.live.hold) === JSON.stringify(BADH) && v0.issues.some((x) => x.code === "hole-fails-card" && x.hole === L) && !v0.issues.some((x) => x.code === "map-missing"), `${tag}: the administrator's view of the course carries that same build and its problems, not "no map for this course" (${v0.liveState}, issues ${v0.issues.map((x) => x.code + (x.hole ? "#" + x.hole : "")).join(" ")})`);
  const actx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true });
  await actx.route(BLOCK, (r) => r.abort()); await blockProduction(actx);
  const ap = await actx.newPage(); ap.on("pageerror", (e) => { FAIL++; console.log("  PAGEERR", String(e).slice(0, 300)); });
  await ap.goto(`${base}/#/admin`, { waitUntil: "load" });
  await ap.locator(".cda-authcard").waitFor({ timeout: 8000 }); await ap.locator(".admin-pw").fill("K"); await ap.getByRole("button", { name: "Log in" }).click();
  await ap.locator(".cda-nav button", { hasText: "Needs Review" }).click(); await ap.locator('[data-testid="mc-counts"]').waitFor({ timeout: 10000 });
  const row = ap.locator(`.mc-course[data-course="${C.id}"] .mc-task[data-code="hole-fails-card"][data-hole="${L}"]`); await row.waitFor({ timeout: 8000 });
  await row.locator(".mc-more").click(); await ap.locator('[data-testid="mc-facts"]').waitFor({ timeout: 8000 });
  { const f = (await ap.locator('[data-testid="mc-facts"]').textContent()).replace(/\s+/g, " ");
    ok(/Official scorecard/.test(f) && new RegExp(`hole ${L}: par 3`).test(f) && /No published map\. Golfers are served the OpenStreetMap build made at the time/.test(f) && /18 holes, all distances withheld/.test(f) && /It is not saved/.test(f) && !/Nothing published to measure/.test(f) && /\d{3} yds along the mapped line/.test(f) && /tee mapped · green mapped/.test(f) && /OpenStreetMap build golfers are served (partly fits|does not match)/.test(f),
      `${tag}: the task shows the official row, the OpenStreetMap build golfers are served and its measurement (${f.slice(0, 260)})`); }
  await row.locator(".mc-task-main").click();
  await ap.locator('[data-testid="mw-issue"]').waitFor({ timeout: 12000 }); await ap.locator('[data-testid="mw-live"]').waitFor({ timeout: 12000 });
  await ap.waitForFunction((k) => new RegExp(`Hole ${k} map editor`).test(document.querySelector(".mw-svg")?.getAttribute("aria-label") || ""), L, { timeout: 8000 }).catch(() => {});
  { const it = (await ap.locator('[data-testid="mw-issue"]').textContent()).replace(/\s+/g, " "), lv = (await ap.locator('[data-testid="mw-live"]').textContent()).replace(/\s+/g, " ");
    ok(new RegExp(`Hole ${L}`).test(it) && /Hole does not fit the scorecard/.test(it) && !/not mapped yet/.test(it), `${tag}: the banner names the hole and does not claim it is unmapped (${it.slice(0, 120)})`);
    ok(await ap.locator('[data-testid="mw-live"]').getAttribute("data-state") === "served" && /OpenStreetMap build golfers are served now, not saved/.test(lv) && /18 holes, all distances withheld/.test(lv), `${tag}: the editor says what is on screen: the build golfers are served, not saved (${lv.slice(0, 160)})`);
    ok(new RegExp(`Hole ${L} map editor`).test(await ap.locator(".mw-svg").getAttribute("aria-label")) && await ap.locator(".mw-hbtn.issue.on").textContent() === String(L) && await ap.locator('[data-testid="mw-issue-ring"]').count() === 1 && await ap.locator(".mw-table tbody tr.issue").count() === 1 && await ap.locator(".mw-handle.tee").count() >= 1 && await ap.locator(".mw-handle.pin").count() >= 1, `${tag}: that hole is opened and highlighted on its OpenStreetMap geometry: hole strip, map ring, scorecard row, tee and flag`);
    const hc = (await ap.locator('[data-testid="mw-holecard"]').textContent()).replace(/\s+/g, " "); const mp = Number(/Mapped: (\d+) yds/.exec(hc)?.[1]);
    ok(new RegExp(`Hole ${L}`).test(hc) && /Par 3/.test(hc) && /140 yds/.test(hc) && Math.abs(mp - mappedYds) <= 30 && /Does not fit/.test(hc), `${tag}: the official card and the estimate sit beside it (card 140 yds, mapped ${mp} yds; ${hc.slice(0, 120)})`);
    const is = (await ap.locator('[data-testid="mw-issues"]').textContent()).replace(/\s+/g, " ");
    ok(/Open problems with the map golfers are served \(OpenStreetMap build, not saved\)/.test(is) && new RegExp(`Hole ${L}`).test(is) && !/no map for this course/.test(is), `${tag}: the problem list is the served build's, and does not say the course has no map (${is.slice(0, 140)})`); }
  await ap.waitForTimeout(1600); // longer than the draft autosave delay
  { const v = await adm(`/api/admin/courses/mapview?id=${C.id}`);
    ok(v.draft === null && v.saved === null && await ap.locator('[data-testid="mw-draft"]').count() === 0, `${tag}: looking at the build creates no draft and publishes nothing`); }
  await ap.locator('[data-testid="mw-live"]').scrollIntoViewIfNeeded(); await shot(ap, "mapcenter_live_build_390");
  // the administrator's remedy works from here: preview what golfers would get, then publish it as this course's map
  await ap.getByRole("button", { name: "Preview" }).click(); await ap.locator('[data-testid="mw-review"]').waitFor({ timeout: 8000 });
  ok(await ap.locator('[data-testid="mw-pv-holes"] .mw-pv-hole').count() === 18 && await ap.locator(".mw-pv-hole.held").count() >= BADH.length, `${tag}: the preview of the build shows 18 holes with the doubtful ones held (${await ap.locator(".mw-pv-hole.held").count()})`);
  await ap.getByRole("button", { name: "Close preview" }).click();
  await ap.getByRole("button", { name: /^Publish$/ }).click(); 
  const ovr = ap.locator('[data-testid="m9-ask-confirm"]', { hasText: /not match the scorecard/ }).last();
  const which = await Promise.race([ovr.waitFor({ timeout: 10000 }).then(() => "override"), ap.locator(".mw-msg", { hasText: /^Published\./ }).first().waitFor({ timeout: 10000 }).then(() => "published")]).catch(() => "neither");
  if (which === "override") await yes(ap);
  await ap.locator(".mw-msg", { hasText: /^Published\./ }).first().waitFor({ timeout: 10000 }).catch(() => {});
  { const v = await until(async () => { const x = await adm(`/api/admin/courses/mapview?id=${C.id}`); return x.saved ? x : null; });
    ok(which !== "neither" && v && v.saved.map.holes.length === 18 && v.draft === null && !v.live && await ap.locator('[data-testid="mw-live"]').count() === 0, `${tag}: published from the editor, the build is now this course's saved map of 18 holes (${which}; version ${v?.saved?.version})`); }
  await actx.close(); }
await browser.close(); server.close(); await mf.dispose();
console.log(`P12R3 Mapping Center (running app): ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
