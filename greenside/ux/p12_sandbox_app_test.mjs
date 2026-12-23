// P12 §4 — the searchable GS2 Test Golf Club in the RUNNING app (built SPA + real worker in miniflare).
// Journey (platform owner, phone): Home search "GS2 Test" -> the labeled test course -> tee -> Create round -> the
// round is a test round (server-decided) -> the hole view draws the synthetic hole with no outside map provider ->
// the labeled test-only simulated position gives distances from the tee, mid-hole and near the green.
// An ordinary golfer's search never offers the course.
// Run: npx vite build && (bundles) && node ux/p12_sandbox_app_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = Number(process.env.P12S_PORT) || 8964, DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = join(ROOT, "docs", "review", "p12"); mkdirSync(SHOTS, { recursive: true }); const SHOT = process.env.SHOTS !== "0";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
const PERSIST = mkdtempSync(join(tmpdir(), "p12sbx-"));
const mk = (extra = {}) => new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", durableObjectsPersist: PERSIST,
  bindings: { COURSE_MGMT: "pilot", ADMIN_KEY: "K", ...extra }, outboundService: async () => new Response("no network in test", { status: 599 }),
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
let mf = mk(); await mf.ready;
const signup = async (u, n) => { const r = await (await mf.dispatchFetch(`http://127.0.0.1:${PORT}/api/account/signup`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: u, password: "secret123", name: n }) })).json(); return { id: r.accountId, secret: r.secret, name: r.name, username: r.username }; };
const OWNER = await signup("p12owner", "Sam"), GOLFER = await signup("p12golfer", "Gail");
await mf.dispose(); mf = mk({ PLATFORM_OWNERS: OWNER.id }); await mf.ready;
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
let ACCOUNT = OWNER;
const browser = await chromium.launch();
async function newPage(plant = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps/, (r) => r.abort());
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
  // P12R §3 — a test-course round answers only with the pass the server gave this tester's device.
  const pass = code ? await pg.evaluate((c) => localStorage.getItem(`gs:sbx:${c.toUpperCase()}`), code) : null;
  const bare = code ? (await mf.dispatchFetch(`${base}/api/round/${code}`)).status : 0;
  const st = code ? await (await mf.dispatchFetch(`${base}/api/round/${code}?sbx=${pass || ""}`)).json() : null;
  return { payload: created[created.length - 1], st, code, pass, bare };
}


const goHole = async (pg, n) => { for (let i = 1; i < n; i++) { await pg.getByRole("button", { name: "Next hole" }).click(); await pg.waitForTimeout(120); } await pg.waitForTimeout(500); };
const holeText = (pg) => pg.evaluate(() => document.body.innerText.replace(/\s+/g, " "));
const diagram = async (pg) => { const play = pg.getByRole("button", { name: /^Play$/ }).last(); await play.waitFor({ timeout: 10000 }).catch(() => {}); await play.click().catch(() => {}); await pg.waitForTimeout(600);
  const sw = pg.getByRole("button", { name: /Diagram/i }).first(); if (await sw.isVisible().catch(() => false)) await sw.click(); };


const prov = await (await mf.dispatchFetch(`${base}/api/org/test-club`, { method: "POST", headers: { "content-type": "application/json", "x-account-id": OWNER.id, "x-account-secret": OWNER.secret }, body: "{}" })).json();
ok(prov.ok && prov.course?.id, "setup: the platform owner has provisioned the test club and its course");

// 1. an ordinary golfer never sees it
{ ACCOUNT = GOLFER; const { ctx, pg } = await newPage();
  await pg.locator(".cpi .searchbox input").fill("GS2 Test"); await pg.waitForTimeout(1500);
  ok((await pg.locator(".cpi button.srow", { hasText: "GS2 Test Golf Club" }).count()) === 0, "an ordinary golfer's search does not offer the test course");
  await ctx.close(); }

// 2. the platform owner's journey
{ ACCOUNT = OWNER; const { ctx, pg } = await newPage();
  await pg.locator(".cpi .searchbox input").fill("GS2 Test");
  const row = pg.locator(".cpi button.srow", { hasText: "GS2 Test Golf Club" }).first(); await row.waitFor({ timeout: 8000 });
  ok(/Test course/.test(await row.textContent()), `the search result is labeled as the test course ("${(await row.textContent()).trim().slice(0, 90)}")`);
  if (SHOT) await pg.screenshot({ path: join(SHOTS, "sandbox_search_390.png") });
  await row.click(); await pg.locator(".coursecard").waitFor({ timeout: 8000 });
  await homeTee(pg, "White");
  const { payload, st, code: rcode, pass, bare } = await startRound(pg);
  ok(!!pass && bare === 403, `the round can be read only with this tester's pass (pass stored: ${!!pass}; a bare read answers ${bare})`);
  ok(st && st.env === "test" && st.courseId === prov.course.id && payload && payload.env !== "test", `the round is a test round by the server's decision, not the client's (state env ${st?.env}; client sent ${payload?.env || "none"})`);
  await diagram(pg);
  const bar = pg.locator('[data-testid="sim-bar"]'); await bar.waitFor({ timeout: 15000 });
  ok(/Test round/.test(await bar.textContent()), "the play screen says this is a test round");
  for (let i = 0; i < 80 && !maps.length; i++) await pg.waitForTimeout(100);
  const served = maps[maps.length - 1];
  ok(served && served.available && served.holes.length === 18 && !served.guidance, "the hole view is served the test course's full hole map");
  const before = await holeText(pg);
  await bar.getByRole("button", { name: "Tee" }).click(); await pg.waitForTimeout(900);
  const atTee = await holeText(pg);
  ok(/simulated position/.test(await bar.textContent()) && atTee !== before, "choosing Tee turns on the labeled simulated position");
  const num = (t) => { const m = t.match(/\bC\s+(\d{1,3})\b/); return m ? Number(m[1]) : null; }; // the centre-of-green distance in the B / C / F panel
  const dTee = num(atTee);
  if (SHOT) await pg.screenshot({ path: join(SHOTS, "sandbox_round_tee_390.png") });
  await bar.getByRole("button", { name: "Green" }).click(); await pg.waitForTimeout(900);
  const atGreen = await holeText(pg); const dGreen = num(atGreen);
  ok(dTee != null && dGreen != null && dTee >= 330 && dTee <= 372 && dGreen < 60 && /From you/.test(atGreen), `distances to the green follow the simulated position: ${dTee} from the tee of the 372-yard dogleg 1st (straight line), ${dGreen} near the green`);
  if (SHOT) await pg.screenshot({ path: join(SHOTS, "sandbox_round_green_390.png") });
  await bar.getByRole("button", { name: "Off" }).click(); await pg.waitForTimeout(400);
  ok(!/simulated position/.test(await bar.textContent()), "Off returns to the device's own position");
  ok(await pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "390: no horizontal overflow on the test round");
  // the device's record of the round is a sandbox record: History and Stats never list it
  await pg.goto(`${base}/#/history`, { waitUntil: "load" }); await pg.waitForTimeout(1200);
  ok((await pg.locator(".hist-card", { hasText: "GS2 Test Golf Club" }).count()) === 0, "the test round does not appear in History");
  // 3. the same activity, seen in the sandbox Course Management dashboard
  await pg.goto(`${base}/#/org/settings`, { waitUntil: "load" }); await pg.waitForTimeout(2500);
  const act = pg.locator('[data-testid="cm-testactivity"]');
  const seen = await act.waitFor({ timeout: 8000 }).then(() => true).catch(() => false);
  if (seen) { await act.scrollIntoViewIfNeeded(); await pg.locator('[data-testid="cm-testrounds"]').waitFor({ timeout: 8000 }).catch(() => {}); }
  ok(seen && /in progress|finished/.test(await act.textContent()) && (await pg.locator('[data-testid="cm-testrounds"] .cm-roster').count()) >= 1, `the test club's Course Management shows the test round under Test activity (${seen ? (await act.textContent()).replace(/\s+/g, " ").slice(0, 120) : "panel not found"})`);
  if (SHOT && seen) await pg.screenshot({ path: join(SHOTS, "sandbox_cm_activity_390.png"), fullPage: false });
  await ctx.close(); }

// 4. an ordinary golfer who is handed the test round's link cannot open it
{ ACCOUNT = GOLFER; const { ctx, pg } = await newPage();
  const code = created.length ? (await mf.dispatchFetch(`${base}/api/org/test-club/activity`, { headers: { "x-account-id": OWNER.id, "x-account-secret": OWNER.secret } }).then((r) => r.json())).rounds?.[0]?.code : null;
  const denied = await mf.dispatchFetch(`${base}/api/round/${code}/sandbox-pass`, { method: "POST", headers: { "x-account-id": GOLFER.id, "x-account-secret": GOLFER.secret } });
  await pg.goto(`${base}/#/r/${code}`, { waitUntil: "load" }); await pg.waitForTimeout(3500);
  const got = await pg.evaluate((c) => localStorage.getItem(`gs:sbx:${String(c).toUpperCase()}`), code);
  ok(code && denied.status === 403 && !got && (await pg.locator('[data-testid="sim-bar"]').count()) === 0, `an ordinary golfer given the round's link gets no pass and no round (${denied.status})`);
  await ctx.close(); }

await browser.close(); server.close(); await mf.dispose(); try { rmSync(PERSIST, { recursive: true, force: true }); } catch { /* */ }
console.log(`P12 sandbox journey (running app): ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
