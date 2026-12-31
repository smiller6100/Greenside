// P11-3 — tee/layout scoring data end to end on the RUNNING app (built SPA + REAL miniflare worker and catalog).
// The catalog holds the OFFICIAL 2026 Legend at Brandybrook card (worker/fixtures/corpus/legend_brandybrook_2026.json:
// Black plays par 71 with hole 9 a par 3; Red uses the ladies' par row (hole 8 par 5) and the ladies' handicap row),
// and a facility with two physical layouts of different hole counts. Expected values come from the printed card,
// not from GS2 code. Journeys:
//   A  Everyday Home: pick the course, choose Red, create the round -> the round's holes carry Red's par/SI/yards.
//   B  Everyday Home: choose Black -> par 71, hole 9 par 3, men's SI.
//   C  Historical import (shared sheet picker): Red vs Black give each tee's own par/SI.
//   D  Sheet picker: a 9-hole layout tee gives 9 holes with that layout's par/SI (not the 18-hole default's).
//   E  Home par edit on one tee keeps a tee whose par differs on that hole.
//   F  Every tee of the other official Legend Clubs cards (Merrill Hills 2026, Bristlecone 2026, Bergamont 2025, from
//      the PDFs' text layer): Home round creation carries that tee's printed par, handicap row and yardages.
// Run: npx vite build && (bundles) && node ux/p11_tee_flow_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
import { seedCourse } from "../worker/_seed.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.P11T_PORT), DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" }, outboundService: () => new Response("no network in test", { status: 599 }),
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const OFF = JSON.parse(readFileSync(join(ROOT, "worker/fixtures/corpus/legend_brandybrook_2026.json"), "utf8"));
const rowOf = (k) => OFF.rows[k].holes;
const catOf = (t) => t.category || (t.par === "parLadies" ? "ladies" : "men");
const teeCardOf = (C) => (t) => ({ name: t.name, rating: t.rating?.[catOf(t)]?.[0] ?? null, slope: t.rating?.[catOf(t)]?.[1] ?? null,
  holes: t.yards.map((y, i) => ({ num: i + 1, par: C.rows[t.par].holes[i], si: C.rows[t.si].holes[i], yards: y })) });
const teeCard = teeCardOf(OFF);
const MORE = ["legend_merrillhills_2026.json", "legend_bristlecone_2026.json", "legend_bergamont_2025.json"].map((f) => JSON.parse(readFileSync(join(ROOT, "worker/fixtures/corpus", f), "utf8")));
const TEES = OFF.tees.map(teeCard);
const BLUE = TEES.find((t) => t.name === "Blue"), RED = TEES.find((t) => t.name === "Red"), BLACK = TEES.find((t) => t.name === "Black");

// The shared cards are on record first: a golfer's round never puts one there.
const seed = (b) => seedCourse(mf, { name: b.courseName, where: b.courseWhere, lat: b.lat, lng: b.lng, holes: b.course, tees: b.tees, defaultTee: b.teeName });
const api = (p, b) => mf.dispatchFetch(`http://127.0.0.1:${PORT}${p}`, { method: b ? "POST" : "GET", headers: { "content-type": "application/json" }, body: b ? JSON.stringify(b) : undefined });
await seed({ name: "seed", courseName: OFF.course, courseWhere: OFF.where, lat: 43.0066, lng: -88.3545, course: BLUE.holes, tees: TEES, teeName: "Blue", players: [{ name: "Seed" }], formats: { gross: true } });
const L18 = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: [4,4,3,5,4,4,3,5,4, 5,4,3,4,4,5,3,4,4][i], si: [7,3,15,1,11,9,17,5,13, 8,4,16,2,12,10,18,6,14][i], yards: 360 + i }));
const L9 = Array.from({ length: 9 }, (_, i) => ({ num: i + 1, par: [3,3,4,3,3,4,3,3,3][i], si: [5,9,1,7,3,2,8,6,4][i], yards: 130 + i * 10 }));
await seed({ name: "seed2", courseName: "Twin Pines Golf Club", courseWhere: "Twin, WI", lat: 44.2, lng: -89.1, course: L18,
  tees: [{ name: "Championship · Blue", holes: L18 }, { name: "Par-3 Short · Gold", holes: L9 }], teeName: "Championship · Blue", players: [{ name: "Seed" }], formats: { gross: true } });

for (const C of MORE) { const T = C.tees.map(teeCardOf(C)); const def = T.find((t) => t.name === "Blue");
  await seed({ name: "seed", courseName: C.course, courseWhere: C.where, lat: null, lng: null, course: def.holes, tees: T, teeName: "Blue", players: [{ name: "Seed" }], formats: { gross: true } }); }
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
console.log("P11-3 tee/layout data flow (running app, official Brandybrook card)");

// A / B — everyday Home
for (const [tee, want] of [["Red", RED], ["Black", BLACK]]) {
  const { ctx, pg } = await newPage();
  await homePick(pg, "brandybrook", "Brandybrook");
  await homeTee(pg, tee);
  const meta = await pg.locator(".coursecard .cc-meta").first().innerText();
  const parTot = want.holes.reduce((a, h) => a + h.par, 0);
  ok(new RegExp(`Par ${parTot}`).test(meta), `${tee}: course card shows Par ${parTot} (${meta})`);
  const { st, payload } = await startRound(pg);
  const c = st?.course || [];
  ok(same(c.map((h) => h.par), want.holes.map((h) => h.par)), `${tee}: round pars = the card's ${tee} par row (${c.map((h) => h.par)})`);
  ok(same(c.map((h) => h.si), want.holes.map((h) => h.si)), `${tee}: round SI = the card's ${tee} handicap row`);
  ok(same(c.map((h) => h.yards), want.holes.map((h) => h.yards)), `${tee}: round yards = ${tee} yardages`);
  ok(payload?.teeName === tee && payload?.rating === want.rating && payload?.slope === want.slope, `${tee}: rating/slope travel with the tee (${payload?.rating}/${payload?.slope})`);
  await ctx.close();
}

// C / D — sheet picker (historical import)
async function importPick(term, name, tee) {
  const { ctx, pg } = await newPage();
  await pg.goto(`${base}/#/import`, { waitUntil: "load" });
  await pg.getByText("Enter it by hand").first().click();
  await pg.locator(".imp-course").first().click();
  await pg.locator(".cp-sheet .ag-search input").fill(term);
  const row = pg.locator(".cp-sheet .ag-row", { hasText: name }).first(); await row.waitFor({ timeout: 8000 }); await row.click();
  const tb = pg.locator(".cp-tees button", { hasText: tee }).first(); await tb.waitFor({ timeout: 8000 }); await tb.click();
  const teeMeta = await tb.innerText();
  await pg.locator(".cp-foot .ag-done").click();
  const cells = pg.locator("td.scard-cell input"); await cells.first().waitFor({ timeout: 8000 }); const n = await cells.count();
  for (let i = 0; i < n; i++) await cells.nth(i).fill("4");
  await pg.locator(".imp-save").click();
  await pg.waitForFunction(() => JSON.parse(localStorage.getItem("gs:rounds") || "[]").some((x) => x.source === "import"), null, { timeout: 8000 }).catch(() => {});
  const r = (await pg.evaluate(() => JSON.parse(localStorage.getItem("gs:rounds") || "[]"))).find((x) => x.source === "import");
  await ctx.close();
  return { r, n, teeMeta };
}
for (const [tee, want] of [["Red", RED], ["Black", BLACK]]) {
  const { r, n, teeMeta } = await importPick("brandybrook", "Brandybrook", tee);
  const parTot = want.holes.reduce((a, h) => a + h.par, 0);
  ok(n === 18 && new RegExp(`Par ${parTot}`).test(teeMeta), `import ${tee}: 18 cells, tee button shows Par ${parTot} (${teeMeta})`);
  ok(r && same(r.course.map((h) => h.par), want.holes.map((h) => h.par)), `import ${tee}: stored pars are ${tee}'s (${r?.course?.map((h) => h.par)})`);
  ok(r && same(r.course.map((h) => h.si), want.holes.map((h) => h.si)), `import ${tee}: stored SI is ${tee}'s`);
  ok(r && r.teeName === tee, `import ${tee}: tee name stored`);
}
{ const { r, n, teeMeta } = await importPick("twin pines", "Twin Pines", "Par-3 Short");
  ok(n === 9, `layout: the 9-hole layout gives 9 cells (${n})`);
  ok(/Par 29/.test(teeMeta), `layout: tee button shows the 9-hole layout's par 29 (${teeMeta})`);
  ok(r && same(r.course.map((h) => h.par), L9.map((h) => h.par)) && same(r.course.map((h) => h.si), L9.map((h) => h.si)), `layout: stored par/SI are the short layout's (${r?.course?.map((h) => h.par)})`); }

// E — Home editor: editing hole 8 par on Blue (to 3) keeps Red's different hole-8 par (5).
{ const { ctx, pg } = await newPage();
  await homePick(pg, "brandybrook", "Brandybrook");
  await homeTee(pg, "Blue");
  const parInputs = pg.locator(".cardgrid table.cg tbody tr:first-child input");
  const cnt = await parInputs.count();
  if (cnt >= 8) {
    await parInputs.nth(7).fill("3"); await parInputs.nth(7).blur();
    await homeTee(pg, "Red");
    const { st } = await startRound(pg);
    ok(st?.course?.[7]?.par === 5 && st?.course?.[8]?.par === 3, `editor: Red keeps its own hole 8/9 pars after editing Blue (${st?.course?.[7]?.par}/${st?.course?.[8]?.par})`);
  } else ok(false, `editor: par inputs not found (${cnt})`);
  await ctx.close(); }

// F — every tee of the other official cards through Home round creation.
for (const C of MORE) {
  const short = C.course.replace(/^The Legend at /, "");
  for (const t of C.tees.map(teeCardOf(C))) {
    const { ctx, pg } = await newPage();
    await homePick(pg, short.split(" ")[0].toLowerCase(), short);
    await homeTee(pg, t.name);
    const { st, payload } = await startRound(pg);
    const c = st?.course || [];
    ok(same(c.map((h) => h.par), t.holes.map((h) => h.par)) && same(c.map((h) => h.si), t.holes.map((h) => h.si)) && same(c.map((h) => h.yards), t.holes.map((h) => h.yards)),
      `${short} ${t.name}: round par / SI / yards = the printed ${t.name} rows (${c.map((h) => h.par).join("")})`);
    ok(payload?.teeName === t.name && (payload?.rating ?? null) === t.rating && (payload?.slope ?? null) === t.slope, `${short} ${t.name}: printed rating/slope (or unknown) travel with the tee (${payload?.rating}/${payload?.slope})`);
    await ctx.close();
  }
}

await browser.close(); server.close(); await mf.dispose();
console.log(`\nP11-3 tee flow (running app): ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
