// WS-G (P3b) — tee-specific geometry + scorecard confirmation on the REAL built SPA against the REAL worker
// (miniflare; every outbound request blocked; only /api/scorecard/scan is canned because Workers AI is not
// available locally — its reply is the corpus read for the uploaded corpus image).
//   A. Golfer, before: White tee, hole 8 (card 343, mapped line ≈409) -> "≈ mapped tee" (association uncertain).
//   B. Admin course QA: tee-box table proposes the ≈343 box for White on hole 8 (probable); admin confirms it.
//   C. Golfer, after: hole 8 measures from the confirmed White box -> "From White tee"; offline cache is scoped.
//   D. Scorecard import: ambiguous name (two Fox Hollow courses) and a 27-hole facility card both require the
//      golfer to choose; nothing is attached or saved before that.
// Screenshots -> docs/review/p3b/ (390x844 and 1280). Needs: npx vite build + worker_bundle.mjs.
import { seedCourse } from "../worker/_seed.mjs";
import { evidenceDir } from "./evidence_dir.mjs";
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { CATALOG, CARDS, simulatedRead } from "./fixtures/scorecards/corpus.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.P3B_PORT), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "p3b");
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  outboundService: () => new Response("blocked in tests", { status: 503 }),
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
console.log("P3b tee geometry + scorecard confirmation — running app");
let scanReply = null;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
    if (u.pathname === "/api/scorecard/scan") { for await (const _ of req) { /* drain */ } res.setHeader("content-type", "application/json"); res.end(JSON.stringify(scanReply)); return; }
    if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: { ...req.headers, "cf-connecting-ip": "203.0.113.88" }, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; res.setHeader("content-type", r.headers.get("content-type") || "application/json"); res.end(Buffer.from(await r.arrayBuffer())); return; }
    let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
    res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p));
  } catch (e) { res.statusCode = 500; res.end(String(e)); }
});
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => {
  wss.handleUpgrade(req, socket, head, async (client) => {
    const early = []; let mws = null;
    client.on("message", (data) => { const s = typeof data === "string" ? data : data.toString(); if (mws) { try { mws.send(s); } catch {} } else early.push(s); });
    try {
      const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": "203.0.113.9" } });
      mws = r.webSocket; if (!mws) { client.close(); return; }
      mws.accept();
      mws.addEventListener("message", (e) => { try { client.send(e.data); } catch {} });
      mws.addEventListener("close", () => { try { client.close(); } catch {} });
      for (const s of early.splice(0)) { try { mws.send(s); } catch {} }
      client.on("close", () => { try { mws.close(); } catch {} });
    } catch { try { client.close(); } catch {} }
  });
});
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return {}; } };
let ip = 40;
const api = (p, b, h = {}) => mf.dispatchFetch(base + p, { method: b ? "POST" : "GET", headers: { "content-type": "application/json", "cf-connecting-ip": `203.0.113.${ip++}`, ...h }, body: b ? JSON.stringify(b) : undefined }).then(J);
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG");
const cat = ns.get(ns.idFromName("global"));
const doPost = async (p, b) => (await cat.fetch("https://do" + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) })).json();

// ---- seed: "Fixture Legends" (Black / White; hole 8 Black 410, White 343) + a SAVED map under the legacy key ----
const LAT = 42.9838, LNG = -88.2923, LKEY = "42.9838,-88.2923";
const PAR = [4, 5, 4, 3, 4, 4, 5, 4, 3, 4, 4, 3, 5, 4, 4, 3, 5, 4];
const SI = [8, 4, 6, 18, 14, 10, 2, 12, 16, 5, 9, 15, 3, 11, 13, 17, 1, 7];
const BLACK = PAR.map((p, i) => (i === 7 ? 410 : p === 3 ? 185 : p === 5 ? 520 : 395));
const WHITE = PAR.map((p, i) => (i === 7 ? 343 : p === 3 ? 150 : p === 5 ? 470 : 350));
const mkTee = (name, ys, rating, slope) => ({ name, rating, slope, holes: ys.map((y, i) => ({ num: i + 1, par: PAR[i], si: SI[i], yards: y })) });
const TEES = [mkTee("Black", BLACK, 73.2, 134), mkTee("White", WHITE, 69.1, 124)];
await seedCourse(mf, { name: "Fixture Legends", where: "Testville, WI", lat: LAT, lng: LNG, holes: TEES[1].holes, tees: TEES, defaultTee: "White" });
const made = await api("/api/round", { name: "Saturday", courseName: "Fixture Legends", courseWhere: "Testville, WI", lat: LAT, lng: LNG, course: TEES[1].holes, tees: TEES, teeName: "White", players: [{ id: "p1", name: "Pat" }], formats: { gross: true } });
const CID = (await api("/api/courses/search?q=fixture legends")).courses?.[0]?.id;
ok(!!made.code && !!CID, "seed: round + catalog course");
const at = (o, northM, eastM = 0) => [o[0] + northM / 110540, o[1] + eastM / (111320 * Math.cos((o[0] * Math.PI) / 180))];
const box = (c, r = 7) => [at(c, r, -r), at(c, r, r), at(c, -r, r), at(c, -r, -r)];
const holes = PAR.map((par, i) => {
  const start = at([LAT, LNG], i * 520 - 4000, (i % 3) * 160);
  const backY = i === 7 ? 409 : BLACK[i] - 4;
  const green = at(start, backY / 1.09361);
  const tees = [box(start)];
  if (i === 7) tees.push(box(at(green, -343 / 1.09361, 3)));          // White box ≈343 on hole 8 only
  return { ref: i + 1, par, line: [start, at(start, 120, 2), green], tee: start, greenC: green, green: box(green, 14), fairways: [], rough: [], hazards: [], tees, teeToGreenYds: backY };
});
await doPost("/savemap", { coordkey: LKEY, name: "osm", map: { available: true, holes, counts: { found: 18, courses: 1 } } });
// corpus catalog (for the import confirmation flows)
for (const c of CATALOG) await doPost("/upsert", { name: c.name, where: c.where, holes: c.holes, tees: c.tees, defaultTee: c.tees[0].name, source: "provider" });

const acc = await api("/api/account/signup", { username: "p3bgolfer", password: "secret123", name: "Sam" });
const accLs = { "gs:account": JSON.stringify({ id: acc.accountId, secret: acc.secret, name: "Sam", username: "p3bgolfer" }), "gs:rounds": "[]" };
// P7 (INTEL-NAV O5-21): "Course data admin" is in the menu only for club members, so this admin owns a club.
await mf.dispatchFetch(base + "/api/org/create", { method: "POST", headers: { "x-account-id": acc.accountId, "x-account-secret": acc.secret, "content-type": "application/json" }, body: JSON.stringify({ name: "P7 Admin Club" }) });
const browser = await blockProductionAll(await chromium.launch());
async function ctxPage(w, h, ls0 = {}) {
  const ls = { "gs:account": accLs["gs:account"], ...ls0 };
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|services\.arcgis|nominatim/, (r) => r.abort());
  await ctx.route(/\/api\/weather/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"ok":false}' }));
  await ctx.addInitScript((a) => { if (sessionStorage.getItem("__i")) return; sessionStorage.setItem("__i", "1"); for (const [k, v] of Object.entries(a)) localStorage.setItem(k, v); }, ls);
  const pg = await ctx.newPage(); pg.setDefaultTimeout(8000);
  const errs = []; pg.on("pageerror", (e) => errs.push(String(e).slice(0, 160)));
  return { ctx, pg, errs };
}
async function holeView(w, h, shot) {
  const c = made.code;
  const { ctx, pg, errs } = await ctxPage(w, h, { [`gs:me:${c}`]: "p1", [`gs:claimed:${c}`]: "1", [`gs:creator:${c}`]: "1", [`gs:admin:${c}`]: made.adminToken });
  await pg.goto(`${base}/#/r/${c}`, { waitUntil: "domcontentloaded" }); await pg.waitForTimeout(900);
  await pg.locator("nav.tabs button", { hasText: "Hole" }).click().catch(() => {});
  await pg.waitForSelector(".glmap-top", { timeout: 15000 }).catch(() => {});
  const holeNo = async () => Number(((await pg.locator(".glmap-top .gm-navmid").innerText().catch(() => "")).match(/hole\s*(\d+)/i) || [])[1] || 0);
  for (let i = 0; i < 20 && (await holeNo()) !== 8; i++) { await pg.click(`.gm-navbtn[aria-label='${(await holeNo()) > 8 ? "previous" : "next"} hole']`).catch(() => {}); await pg.waitForTimeout(150); }
  await pg.waitForTimeout(700);
  const nav = (await pg.locator(".glmap-top .gm-navmid").innerText().catch(() => "")).replace(/\s+/g, " ");
  const cap = (await pg.locator(".glmap-panel .dist-cap").innerText().catch(() => "")).trim();
  const center = Number((await pg.locator(".glmap-panel .dist-row.hi b").innerText().catch(() => "0")).trim());
  if (shot) await pg.screenshot({ path: join(SHOTS, shot) });
  const keys = await pg.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("gs:holemap:")));
  return { ctx, pg, errs, nav, cap, center, keys };
}

// ================= A. golfer before confirmation =================
{
  const v = await holeView(390, 844, "hole8_before_390.png");
  ok(/Hole 8/i.test(v.nav) && /343 yds/.test(v.nav), `hole 8, White card 343 ("${v.nav}")`);
  ok(v.cap === "≈ mapped tee", `uncertain association keeps the concise label ("${v.cap}")`);
  ok(v.center >= 400 && v.center <= 420, `distances still measured from the mapped line start ≈409 (${v.center})`);
  ok(v.keys.includes(`gs:holemap:${LKEY}:18:fixturelegends`), `offline cache key is course-scoped (${v.keys.join(",")})`);
  ok(v.errs.length === 0, "no page errors (A): " + v.errs.join(" | "));
  await v.ctx.close();
}
// ================= B. admin course QA: tee-box association =================
async function adminQA(w, h) {
  const { ctx, pg, errs } = await ctxPage(w, h);
  await pg.goto(`${base}/#/`, { waitUntil: "load" }); await pg.waitForTimeout(900);
  // DESK8: at >=1024 px the golfer drawer is the persistent desktop rail (no hamburger); open the menu only when it is shown.
  if (await pg.locator('button[aria-label="Menu"]').first().isVisible().catch(() => false)) { await pg.locator('button[aria-label="Menu"]').first().click(); await pg.waitForTimeout(300); }
  await pg.getByRole("button", { name: /Course data admin/i }).first().click(); // P7: INTEL-NAV label await pg.waitForTimeout(300);
  await pg.locator(".admin-pw").first().fill("K"); await pg.getByRole("button", { name: "Log in" }).click(); await pg.waitForTimeout(900);
  await pg.locator(".cda-nav button", { hasText: "Course Database" }).click(); await pg.locator('[data-testid="cda-courses"] .cda-search input').fill("Fixture Legends"); await pg.locator(".cda-row", { hasText: "Fixture Legends" }).first().click(); // P12 §3: the full-screen workspace (database -> course -> Scorecard tab)
  await pg.getByRole("tab", { name: "Scorecard" }).click(); await pg.locator('[data-testid="course-qa"]').waitFor({ timeout: 6000 }).catch(() => {});
  await pg.locator('[data-testid="course-advanced"] > summary').click(); // P13: the technical parts are one tap away
  await pg.locator(".cqa-tees button", { hasText: "White" }).click(); await pg.waitForTimeout(900);
  return { ctx, pg, errs };
}
{
  const { ctx, pg, errs } = await adminQA(1280, 900);
  const ta = pg.locator('[data-testid="tee-assoc"]');
  ok(await ta.count() === 1 && /Tee boxes · White tee/.test(await ta.locator(".cqa-h").textContent()), "QA shows the tee-box association for the selected tee");
  const r8 = ta.locator('.wsg-ta-row[data-hole="8"]');
  const t8 = await r8.textContent().catch(() => "");
  ok(/probable \d+%/.test(t8) && /343/.test(t8), `hole 8 White: probable, card 343, ≈343 box proposed ("${t8.slice(0, 160)}")`);
  const sel = await r8.locator("select").inputValue().catch(() => "");
  const opts = await r8.locator("select option").allTextContents();
  ok(opts.length === 2 && opts.some((o) => /line start/.test(o)) && sel !== "", `hole 8 lists both mapped boxes (${opts.join(" | ")})`);
  const t1 = await ta.locator('.wsg-ta-row[data-hole="1"]').textContent().catch(() => "");
  ok(/uncertain/.test(t1), `hole 1 (no White box mapped) stays uncertain ("${t1.slice(0, 80)}")`);
  await r8.scrollIntoViewIfNeeded().catch(() => {}); await pg.waitForTimeout(200);
  await pg.screenshot({ path: join(SHOTS, "admin_tee_assoc_before_1280.png") });
  await r8.getByRole("button", { name: "Confirm" }).click(); await pg.waitForTimeout(1000);
  const t8b = await ta.locator('.wsg-ta-row[data-hole="8"]').textContent().catch(() => "");
  ok(/confirmed/.test(t8b), `after Confirm: hole 8 White confirmed ("${t8b.slice(0, 80)}")`);
  await pg.screenshot({ path: join(SHOTS, "admin_tee_assoc_confirmed_1280.png") });
  const sw = await r8.locator("select").evaluate((e) => e.getBoundingClientRect().width >= 110).catch(() => false);
  ok(sw, "1280: tee-box select is not clipped");
  ok(errs.length === 0, "no page errors (B 1280): " + errs.join(" | "));
  await ctx.close();
}
{
  const { ctx, pg, errs } = await adminQA(390, 844);
  const ta = pg.locator('[data-testid="tee-assoc"]');
  await ta.scrollIntoViewIfNeeded().catch(() => {});
  ok(/confirmed/.test(await ta.locator('.wsg-ta-row[data-hole="8"]').textContent().catch(() => "")), "390: confirmation visible");
  ok(await pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "390: no horizontal overflow");
  await ta.locator('.wsg-ta-row[data-hole="8"]').scrollIntoViewIfNeeded().catch(() => {});
  await pg.screenshot({ path: join(SHOTS, "admin_tee_assoc_390.png") });
  ok(errs.length === 0, "no page errors (B 390): " + errs.join(" | "));
  await ctx.close();
}
// ================= C. golfer after confirmation =================
for (const [w, h] of [[390, 844], [1280, 900]]) {
  const v = await holeView(w, h, `hole8_confirmed_${w}.png`);
  ok(v.cap === "From White tee", `${w}: confirmed tee box -> "From White tee" ("${v.cap}")`);
  ok(Math.abs(v.center - 343) <= 6, `${w}: center distance now measured from the White box ≈343 (${v.center})`);
  if (w === 390) {
    await v.pg.click(".glmap-gearbtn"); await v.pg.waitForTimeout(150);
    await v.pg.locator(".glmap-menu button", { hasText: "About distances and shots" }).click().catch(() => {});
    const info = await v.pg.locator(".hx-info").textContent().catch(() => "");
    ok(/White tee box/.test(info) && /confirmed/.test(info), `about-yardages explains the confirmed origin ("${info.slice(0, 140)}")`);
  }
  ok(v.errs.length === 0, `no page errors (C ${w}): ` + v.errs.join(" | "));
  await v.ctx.close();
}
// ================= D. scorecard import: golfer confirmation required =================
for (const [cid, label] of [["b01_ambiguous", "ambiguous"], ["c01_27hole", "27hole"]]) {
  const c = CARDS.find((x) => x.id === cid);
  scanReply = { ...simulatedRead(c), holes: c.holes };
  for (const [w, h] of [[390, 844], [1280, 900]]) {
    const { ctx, pg, errs } = await ctxPage(w, h, accLs);
    await pg.goto(`${base}/#/import`, { waitUntil: "load" }); await pg.waitForTimeout(600);
    await pg.setInputFiles('input[type="file"]', { name: `${cid}.jpg`, mimeType: "image/jpeg", buffer: readFileSync(join(ROOT, "ux/fixtures/scorecards/img", `${cid}.jpg`)) });
    await pg.locator(".imp-ident-h").waitFor({ timeout: 8000 }).catch(() => {});
    await pg.waitForTimeout(500);
    const head = await pg.locator(".imp-ident-h").textContent().catch(() => "");
    const rows = await pg.locator(".imp-ident-row").allTextContents();
    const note = await pg.locator(".imp-ident-note").textContent().catch(() => "");
    ok(!/Matched from your card/.test(head) && rows.length >= 1 && /confirm/i.test(note), `${label} ${w}: not auto-matched; golfer chooses ("${head}" · ${rows.length} option(s))`);
    if (label === "ambiguous") ok(rows.length >= 2 && rows.some((r) => /Fox Hollow Golf Club/.test(r)) && rows.some((r) => /Fox Hollow Pines/.test(r)), `${w}: both Fox Hollow courses offered`);
    if (label === "27hole") ok(rows.some((r) => /Brookside/.test(r) && /nines/.test(r)), `${w}: the facility is offered with "choose the nines" evidence (${rows[0]?.slice(0, 120)})`);
    ok(await pg.evaluate(() => JSON.parse(localStorage.getItem("gs:rounds") || "[]").length) === 0, `${label} ${w}: nothing saved or attached before confirmation`);
    await pg.screenshot({ path: join(SHOTS, `import_confirm_${label}_${w}.png`) });
    ok(errs.length === 0, `no page errors (D ${label} ${w}): ` + errs.join(" | "));
    await ctx.close();
  }
}

await browser.close(); server.close(); await mf.dispose();
console.log(`${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
