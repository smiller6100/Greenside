// R-SHARED-3 — ONE shared CoursePicker for everyday Home AND historical import, validated on the REAL running
// app (built SPA + miniflare worker). Catalog endpoints (search / detail / nearby) are served canned so the
// test is deterministic; round creation goes through the REAL /api/round worker route and the stored round
// state is read back from the GolfRound DO. Asserts OUTCOMES (the started round's course snapshot: hole
// numbers, par, SI, yards, tee, rating/slope, courseId, lat/lng, nines), not just control presence; plus
// favorites/recents/nearby/guest-migration/no-scorecard paths, import through the same component, WCAG
// contrast of small text in Signature/Daylight/Battery, and screenshots at 390/820/1280 (DPR 2).
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { evidenceDir } from "./evidence_dir.mjs";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "coursepicker"); try { mkdirSync(SHOTS, { recursive: true }); } catch {}
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;

// ---- canned catalog ----
const PARS18 = [4,4,3,5,4,4,3,5,4, 5,4,3,4,4,5,3,4,4];
const SI18 = [7,3,15,1,11,9,17,5,13, 8,4,16,2,12,10,18,6,14];
const WANAKI = { id: "wanaki1", name: "Wanaki Golf Course", where: "Menomonee Falls, WI", lat: 43.1701, lng: -88.1702,
  holes: Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: PARS18[i], si: SI18[i], yards: 340 + i })),
  tees: [{ name: "White", total: 0, rating: 70.1, slope: 124, holes: Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: PARS18[i], si: SI18[i], yards: 340 + i })) },
         { name: "Blue", total: 0, rating: 72.3, slope: 131, holes: Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: PARS18[i], si: SI18[i], yards: 370 + i })) }], defaultTee: "White" };
WANAKI.tees.forEach((t) => { t.total = t.holes.reduce((s, h) => s + h.yards, 0); });
const NINE_PARS = { Red: [4,4,3,5,4,4,3,5,4], White: [5,4,4,3,4,5,4,3,4], Blue: [4,3,5,4,4,4,3,5,4] };
const NINE_SI = { Red: [3,5,9,1,7,4,8,2,6], White: [1,6,4,9,5,2,7,8,3], Blue: [5,9,1,3,7,2,8,4,6] };
const TRIPLE_HOLES = []; for (const n of ["Red", "White", "Blue"]) for (let k = 0; k < 9; k++) TRIPLE_HOLES.push({ num: k + 1, par: NINE_PARS[n][k], si: NINE_SI[n][k], yards: 0, nine: n });
const TRIPLE = { id: "triple1", name: "Three Nines Club", where: "Delafield, WI", lat: 43.06, lng: -88.40, holes: TRIPLE_HOLES,
  tees: ["Gold", "Silver"].map((tn, ti) => ({ name: tn, holes: TRIPLE_HOLES.map((h, i) => ({ ...h, yards: 300 + ti * 30 + (i % 9) })) })), defaultTee: "Gold" };
const NINE = { id: "nine1", name: "Pine Nine", where: "Hartland, WI", lat: 43.105, lng: -88.342,
  holes: Array.from({ length: 9 }, (_, i) => ({ num: i + 1, par: [4,3,5,4,4,3,5,4,4][i], si: i + 1, yards: 300 + i })),
  tees: [{ name: "White", rating: 35.0, slope: 118, holes: Array.from({ length: 9 }, (_, i) => ({ num: i + 1, par: [4,3,5,4,4,3,5,4,4][i], si: i + 1, yards: 300 + i })) }], defaultTee: "White" };
const CATALOG = { wanaki1: WANAKI, triple1: TRIPLE, nine1: NINE };
const SEARCHABLE = [...Object.values(CATALOG), { id: "nocard1", name: "Nocard Links", where: "Oconomowoc, WI", lat: 43.11, lng: -88.49 }];

const created = []; // every /api/round POST body, in order
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
    const json = (o, st = 200) => { res.statusCode = st; res.setHeader("content-type", "application/json"); res.end(JSON.stringify(o)); };
    if (u.pathname === "/api/courses/search") {
      const q = (u.searchParams.get("q") || "").toLowerCase();
      return json({ courses: SEARCHABLE.filter((c) => c.name.toLowerCase().includes(q)).map((c) => ({ id: c.id, name: c.name, where: c.where, lat: c.lat, lng: c.lng })) });
    }
    if (u.pathname === "/api/courses/nearby") return json({ courses: [{ id: "nine1", name: NINE.name, where: NINE.where, lat: NINE.lat, lng: NINE.lng, distance: 2414 }] });
    const cm = u.pathname.match(/^\/api\/courses\/([a-z0-9]*)$/);
    if (cm) { if (CATALOG[cm[1]]) return json(CATALOG[cm[1]]); return json({ error: "not found", status: 404 }, 404); }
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
const acc = await (await mf.dispatchFetch(`${base}/api/account/signup`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "pickertest", password: "secret123", name: "Pat" }) })).json();
const ACCOUNT = { id: acc.accountId, secret: acc.secret, name: acc.name, username: acc.username };

const browser = await blockProductionAll(await chromium.launch()); // the production site is never contacted from a test
async function newPage({ w = 390, h = 844, appearance = "coastal", seed = null, geo = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2,
    ...(geo ? { permissions: ["geolocation"], geolocation: { latitude: 43.10, longitude: -88.34, accuracy: 10 } } : {}) });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps/, (r) => r.abort());
  await ctx.addInitScript(([a, ap, sd]) => {
    try {
      if (sessionStorage.getItem("__seeded")) return;          // seed ONCE per tab, not on every navigation
      sessionStorage.setItem("__seeded", "1");
      localStorage.clear();
      localStorage.setItem("gs:account", JSON.stringify(a));
      localStorage.setItem("gs:appearance", ap);
      if (sd) for (const [k, v] of Object.entries(sd)) localStorage.setItem(k, v);
    } catch {}
  }, [ACCOUNT, appearance, seed]);
  const pg = await ctx.newPage();
  pg.on("pageerror", (e) => console.log("  PAGEERR", String(e).slice(0, 160)));
  await pg.goto(`${base}/#/`, { waitUntil: "load", timeout: 20000 }); await pg.waitForTimeout(700);
  return { ctx, pg };
}
const homeSearch = async (pg, term, name) => {
  await pg.locator(".cpi .searchbox input").click();
  await pg.locator(".cpi .searchbox input").fill(term); await pg.waitForTimeout(700);
  await pg.locator(".cpi button.srow", { hasText: name }).first().click(); await pg.waitForTimeout(700);
};
async function startRound(pg) {
  const before = created.length;
  await pg.locator("button.primary", { hasText: /Create round/ }).click();
  for (let i = 0; i < 40 && created.length === before; i++) await pg.waitForTimeout(100);
  await pg.waitForFunction(() => /#\/r\//.test(location.hash), null, { timeout: 8000 }).catch(() => {});
  const code = await pg.evaluate(() => (location.hash.match(/#\/r\/([A-Za-z0-9]+)/) || [])[1] || "");
  const payload = created[created.length - 1];
  let state = null;
  if (code) { const r = await mf.dispatchFetch(`${base}/api/round/${code}`); state = r.ok ? await r.json() : null; }
  return { payload, state, code };
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

console.log("R-SHARED-3 shared CoursePicker — Home + import on the running app");

// ---- A: Home → search → Back 9 + Blue tee → start; course snapshot is authoritative ----
{
  const { ctx, pg } = await newPage();
  ok(await pg.locator(".panel .field .cpi").count() === 1, "A Home Start renders the shared CoursePicker (inline) in the Course field");
  await homeSearch(pg, "Wan", "Wanaki");
  ok(await pg.locator(".coursecard").isVisible(), "A picking a search result loads Home's course card");
  const meta = await pg.locator(".coursecard .cc-meta").first().innerText();
  ok(/18 holes/.test(meta) && /Par 72/.test(meta) && /White/.test(meta), `A card shows 18 holes / Par 72 / default tee White (${meta})`);
  await pg.locator(".holesel .seg-btn", { hasText: "Back 9" }).click();
  await pg.locator("button.addp", { hasText: /Select Tee/ }).click(); await pg.waitForTimeout(200);
  await pg.locator("th.cg-rl.tee", { hasText: "Blue" }).first().click(); await pg.waitForTimeout(200);
  await pg.screenshot({ path: join(SHOTS, "home-loaded-back9-mobile-signature.png") });
  const { payload, state, code } = await startRound(pg);
  ok(!!code, `A round started and opened (${code})`);
  for (const [label, snap] of [["payload", payload], ["stored round", state]]) {
    ok(snap && snap.courseId === "wanaki1", `A ${label}: courseId is the stable catalog id (${snap && snap.courseId})`);
    ok(snap && snap.courseName === "Wanaki Golf Course" && snap.courseWhere === "Menomonee Falls, WI", `A ${label}: course name/where`);
    ok(snap && same(snap.course.map((h) => h.num), [10,11,12,13,14,15,16,17,18]), `A ${label}: back nine keeps ORIGINAL hole numbers 10..18`);
    ok(snap && same(snap.course.map((h) => h.par), PARS18.slice(9)), `A ${label}: par per hole from the catalog`);
    ok(snap && same(snap.course.map((h) => h.si), SI18.slice(9)), `A ${label}: SI per hole from the catalog`);
    ok(snap && same(snap.course.map((h) => h.yards), Array.from({ length: 9 }, (_, i) => 370 + 9 + i)), `A ${label}: Blue-tee yardages`);
    ok(snap && snap.teeName === "Blue" && snap.defaultTee === "Blue", `A ${label}: tee Blue`);
    ok(snap && snap.rating == null && snap.slope == null, `A ${label}: a back nine never borrows the 18-hole rating/slope`);
    ok(snap && snap.lat === 43.1701 && snap.lng === -88.1702, `A ${label}: lat/lng from the catalog`);
    ok(snap && snap.courseLayout === "back9" && snap.holesPlayed === 9, `A ${label}: layout back9, 9 holes played`);
    ok(snap && Array.isArray(snap.tees) && snap.tees.length === 2 && snap.tees.every((t) => t.holes.length === 9 && t.holes[0].num === 10), `A ${label}: per-tee snapshots sliced to the back nine`);
  }
  await ctx.close();
}

// ---- B: Full 18, default tee → full-18 rating/slope travels ----
{
  const { ctx, pg } = await newPage();
  await homeSearch(pg, "Wanaki", "Wanaki");
  const { payload, state } = await startRound(pg);
  ok(state && state.courseId === "wanaki1" && state.course.length === 18 && state.course[0].num === 1 && state.course[17].num === 18, "B full 18 stored with holes 1..18 + courseId");
  ok(state && state.teeName === "White" && state.rating === 70.1 && state.slope === 124, "B full-18 White tee carries rating/slope 70.1/124");
  ok(state && same(state.course.map((h) => h.yards), Array.from({ length: 18 }, (_, i) => 340 + i)), "B White yardages");
  ok(payload && payload.courseLayout === "18", "B layout 18");
  await ctx.close();
}

// ---- C: 27-hole (three nines) via composeNines/ninesFromHoles; choose White → Blue ----
{
  const { ctx, pg } = await newPage();
  await homeSearch(pg, "Three", "Three Nines");
  ok(await pg.locator(".ninepick .ninechip").count() === 3, "C a three-nines course shows the shared nine chooser with 3 nines");
  ok(await pg.locator(".holesel").count() === 0, "C no Full/Front/Back selector on a multi-nine course");
  await pg.locator(".ninechip", { hasText: "Red" }).click(); await pg.waitForTimeout(100);   // [White]
  await pg.locator(".ninechip", { hasText: "Blue" }).click(); await pg.waitForTimeout(150);  // [White, Blue]
  const order = await pg.locator(".ninechip.on").allInnerTexts();
  ok(order.length === 2, `C two nines selected (${order.join(" | ")})`);
  await pg.screenshot({ path: join(SHOTS, "home-loaded-27hole-mobile-signature.png") });
  const { payload, state } = await startRound(pg);
  ok(state && state.courseId === "triple1", "C courseId stored for a multi-nine course");
  ok(state && state.course.length === 18 && same(state.course.map((h) => h.num), Array.from({ length: 18 }, (_, i) => i + 1)), "C composed round numbered 1..18");
  ok(state && same(state.course.map((h) => h.par), [...NINE_PARS.White, ...NINE_PARS.Blue]), "C pars = White nine then Blue nine");
  ok(state && same(state.course.map((h) => h.nine), [...Array(9).fill("White"), ...Array(9).fill("Blue")]), "C each hole labeled with its nine in play order");
  ok(state && same([...state.course.map((h) => h.si)].sort((a, b) => a - b), Array.from({ length: 18 }, (_, i) => i + 1)), "C composed SI is a complete 1..18 set");
  ok(state && state.teeName === "Gold" && same(state.course.slice(0, 3).map((h) => h.yards), [300, 301, 302]), "C Gold-tee yardages composed per nine");
  ok(payload && same(payload.nines, ["White", "Blue"]) && payload.courseLayout === "nines", "C nines recorded in play order");
  ok(payload && Array.isArray(payload.catalogHoles) && payload.catalogHoles.length === 27, "C all 27 holes still saved to the catalog (not sliced)");
  await ctx.close();
}

// ---- D: favorites/recents (star toggle), GPS nearby, no-scorecard fallback, guest migration ----
{
  const recent = [{ id: "wanaki1", name: "Wanaki Golf Course", where: "Menomonee Falls, WI", lat: 43.1701, lng: -88.1702, played: Date.now() }];
  const guest = [{ id: "guest::x", name: "Old Guest Course", where: "Somewhere, WI", played: Date.now() - 1000 }];
  const { ctx, pg } = await newPage({ geo: true, seed: { [`gs:courses:${ACCOUNT.id}`]: JSON.stringify(recent), "gs:courses": JSON.stringify(guest) } });
  await pg.locator(".cpi .searchbox input").click(); await pg.waitForTimeout(900);
  ok(await pg.locator(".cpi .migbanner").isVisible().catch(() => false), "D guest→account course migration is offered (explicit consent)");
  ok(await pg.locator(".cpi .nearby-h", { hasText: "Recently searched" }).count() === 1, "D Recently searched lists the last course (P11)");
  ok(await pg.locator(".cpi .nearby-h", { hasText: "Near you" }).count() === 1 && /1\.5 mi/.test(await pg.locator(".cpi .nearby").innerText()), "D GPS 'Near you' list with distance");
  await pg.screenshot({ path: join(SHOTS, "home-search-lists-mobile-signature.png") });
  await pg.locator(".cpi .migno").click(); await pg.waitForTimeout(150);
  ok(await pg.locator(".cpi .migbanner").count() === 0, "D declining the migration removes the banner");
  // P11 — Favorites removed from the picker (owner preference): no Favorites section and no star toggles anywhere.
  ok(await pg.locator(".cpi .nearby-h", { hasText: "Favorites" }).count() === 0 && await pg.locator(".cpi .srow-star").count() === 0, "D no Favorites section or star buttons (P11)");
  // Nearby pick (native 9-hole course)
  await pg.locator(".cpi .srowx", { hasText: "Pine Nine" }).locator(".srow-main").click(); await pg.waitForTimeout(700);
  ok(/9 holes/.test(await pg.locator(".coursecard .cc-meta").first().innerText()), "D nearby pick loads a 9-hole course");
  ok(await pg.locator(".holesel").count() === 0, "D a native 9-hole course has no Front/Back selector");
  const { state } = await startRound(pg);
  ok(state && state.courseId === "nine1" && state.course.length === 9 && state.rating === 35 && state.lat === 43.105, "D 9-hole round stored with id, 9 holes, its own rating, location");
  await ctx.close();
}
{
  const { ctx, pg } = await newPage();
  await homeSearch(pg, "Nocard", "Nocard Links");
  const msg = await pg.locator(".cpi .cpi-msg").innerText().catch(() => "");
  ok(/No scorecard on file for "Nocard Links"/.test(msg), `E no-scorecard course explains itself (${msg.slice(0, 60)})`);
  ok(await pg.locator(".cpi .cpi-scannow").isVisible(), "E offers 'Scan the scorecard now' as the next action");
  // PREM-GOLFER — this used to require the standing "Scan course scorecard" button to stay visible BESIDE the
  // message's own scan button: two controls (and a hint) for one action, which is the defect. Scanning stays
  // available through exactly one visible control here; the standing button returns when the message goes.
  ok(!(await pg.locator(".cpi .scanbtn").isVisible()) && await pg.locator(".cpi button:visible", { hasText: /scan/i }).count() === 1, "E scanning stays available through exactly one visible scan control (no duplicate)");
  await pg.locator(".cpi .cpi-scannow").click(); await pg.waitForTimeout(150);
  ok(await pg.locator(".cpi .scanchoose").isVisible(), "E scan entry opens the 9/18/27 card chooser");
  const { state } = await startRound(pg);
  ok(state && state.courseName === "" && state.courseId == null && state.lat === 43.11, "E starting anyway keeps the course LOCATION (hole map) without inventing a scorecard/courseId");
  await ctx.close();
}

// ---- F: historical import through the SAME picker (sheet variant) ----
{
  const { ctx, pg } = await newPage();
  await pg.goto(`${base}/#/import`, { waitUntil: "load" }); await pg.waitForTimeout(700);
  await pg.getByText("Enter it by hand").first().click(); await pg.waitForTimeout(400);
  await pg.locator(".imp-course").first().click(); await pg.waitForTimeout(300);
  await pg.locator(".cp-sheet .ag-search input").fill("Wanaki"); await pg.waitForTimeout(700);
  await pg.locator(".cp-sheet .ag-row", { hasText: "Wanaki" }).first().click(); await pg.waitForTimeout(700);
  await pg.locator(".cp-seg button", { hasText: "Back 9" }).click();
  await pg.locator(".cp-tees button", { hasText: "Blue" }).click();
  await pg.screenshot({ path: join(SHOTS, "import-sheet-confirm-mobile-signature.png") });
  await pg.locator(".cp-foot .ag-done").click(); await pg.waitForTimeout(500);
  const cells = pg.locator("td.scard-cell input"); const n = await cells.count();
  for (let i = 0; i < n; i++) await cells.nth(i).fill(String(4 + (i % 2)));
  await pg.locator(".imp-save").click(); await pg.waitForTimeout(1200);
  const r = (await pg.evaluate(() => JSON.parse(localStorage.getItem("gs:rounds") || "[]"))).find((x) => x.source === "import");
  ok(n === 9, `F import back nine shows 9 cells (${n})`);
  ok(r && r.courseId === "wanaki1" && same(r.course.map((h) => h.num), [10,11,12,13,14,15,16,17,18]), "F import stores courseId + ORIGINAL holes 10..18");
  ok(r && same(r.course.map((h) => h.par), PARS18.slice(9)) && r.teeName === "Blue", "F import pars + tee from the shared picker");
  await ctx.close();
}
{
  // Import of a three-nines course now composes nines (previously duplicate hole numbers were dropped).
  const { ctx, pg } = await newPage();
  await pg.goto(`${base}/#/import`, { waitUntil: "load" }); await pg.waitForTimeout(700);
  await pg.getByText("Enter it by hand").first().click(); await pg.waitForTimeout(400);
  await pg.locator(".imp-course").first().click(); await pg.waitForTimeout(300);
  await pg.locator(".cp-sheet .ag-search input").fill("Three"); await pg.waitForTimeout(700);
  await pg.locator(".cp-sheet .ag-row", { hasText: "Three" }).first().click(); await pg.waitForTimeout(700);
  ok(await pg.locator(".cp-sheet .ninechip").count() === 3, "F2 import sheet offers the shared nine chooser for a 27-hole course");
  await pg.locator(".cp-sheet .ninechip", { hasText: "Red" }).click();
  await pg.locator(".cp-sheet .ninechip", { hasText: "Blue" }).click();
  await pg.screenshot({ path: join(SHOTS, "import-sheet-27hole-mobile-signature.png") });
  await pg.locator(".cp-foot .ag-done").click(); await pg.waitForTimeout(500);
  const cells = pg.locator("td.scard-cell input"); const n = await cells.count();
  for (let i = 0; i < n; i++) await cells.nth(i).fill("4");
  await pg.locator(".imp-save").click(); await pg.waitForTimeout(1200);
  const r = (await pg.evaluate(() => JSON.parse(localStorage.getItem("gs:rounds") || "[]"))).find((x) => x.source === "import");
  ok(n === 18, `F2 composed nines give 18 entry cells (${n})`);
  ok(r && r.courseId === "triple1" && same(r.course.map((h) => h.par), [...NINE_PARS.White, ...NINE_PARS.Blue]), "F2 import stores the composed White+Blue pars");
  ok(r && r.teeRating == null, "F2 a composed nine combo never claims a rating/slope");
  await ctx.close();
}

// ---- G: contrast (small text) in all appearances + screenshots at 390 / 820 / 1280 ----
const CONTRAST = () => {
  const parse = (s) => { const m = String(s).match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p[3] === undefined ? 1 : p[3]]; };
  const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const L = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  const ratio = (a, b) => { const x = L(a), y = L(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const over = (top, bot) => [0, 1, 2].map((i) => top[i] * top[3] + bot[i] * (1 - top[3]));
  // Effective background: composite translucent layers up the ancestor chain; a gradient contributes its first stop.
  const bgOf = (el) => {
    const layers = []; let n = el;
    while (n && n.nodeType === 1) {
      const cs = getComputedStyle(n);
      if (cs.backgroundImage && /gradient/.test(cs.backgroundImage)) { const c = parse(cs.backgroundImage); if (c) { layers.push(c); if (c[3] >= 1) break; } }
      const c = parse(cs.backgroundColor); if (c && c[3] > 0) { layers.push(c); if (c[3] >= 1) break; }
      n = n.parentElement;
    }
    let acc = [255, 255, 255];
    for (let i = layers.length - 1; i >= 0; i--) acc = over(layers[i], acc);
    return acc;
  };
  const out = [];
  const roots = document.querySelectorAll(".cpi, .coursecard, .ninepick, .holesel, .cp-sheet");
  for (const root of roots) {
    for (const el of root.querySelectorAll("*")) {
      const own = [...el.childNodes].some((t) => t.nodeType === 3 && t.textContent.trim());
      if (!own) continue;
      const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
      const cs = getComputedStyle(el); if (cs.visibility === "hidden" || Number(cs.opacity) === 0) continue;
      const size = parseFloat(cs.fontSize), bold = Number(cs.fontWeight) >= 700;
      const large = size >= 24 || (bold && size >= 18.66);
      if (large) continue;   // small text only (≥ 4.5:1)
      const fg = parse(cs.color); if (!fg) continue;
      const bg = bgOf(el);
      const cr = ratio(over(fg, bg), bg);
      const txt = [...el.childNodes].filter((t) => t.nodeType === 3).map((t) => t.textContent.trim()).join(" ").slice(0, 40);
      out.push({ txt, cls: (el.className && el.className.baseVal === undefined ? el.className : "") || el.tagName, cr: Math.round(cr * 100) / 100, size });
    }
  }
  return out;
};
const VIEWS = [["mobile", 390, 844], ["tablet", 820, 1180], ["desktop", 1280, 900]];
for (const ap of ["coastal", "apex", "lowpower"]) {
  const lows = []; let sampled = 0;
  for (const [vn, w, h] of VIEWS) {
    const shoot = ap === "coastal" || vn === "mobile";
    const recent = [{ id: "wanaki1", name: "Wanaki Golf Course", where: "Menomonee Falls, WI", lat: 43.17, lng: -88.17, played: Date.now(), fav: true, favAt: 1 },
                    { id: "triple1", name: "Three Nines Club", where: "Delafield, WI", played: Date.now() - 5 }];
    const guest = [{ id: "g::1", name: "Old Guest Course", where: "Somewhere, WI", played: 1 }];
    const { ctx, pg } = await newPage({ w, h, appearance: ap, geo: true, seed: { [`gs:courses:${ACCOUNT.id}`]: JSON.stringify(recent), "gs:courses": JSON.stringify(guest) } });
    const appAttr = await pg.evaluate(() => document.documentElement.getAttribute("data-appearance") || "coastal");
    ok(appAttr === ({ coastal: "coastal", apex: "apex", lowpower: "apex-low" }[ap] || ap), `G ${ap}/${vn}: appearance applied (${appAttr})`); // DESIGN9: low-power renders as data-appearance="apex-low"
    // 1) search open: migration banner, favorites, recents, nearby
    await pg.locator(".cpi .searchbox input").click(); await pg.waitForTimeout(900);
    let res = await pg.evaluate(CONTRAST); sampled += res.length; lows.push(...res.filter((x) => x.cr < 4.5).map((x) => ({ ...x, at: `${vn}/lists` })));
    if (shoot) await pg.screenshot({ fullPage: true, path: join(SHOTS, `home-search-lists-${vn}-${ap}.png`) });
    // 2) search results + no-scorecard message
    await pg.locator(".cpi .searchbox input").fill("N"); await pg.locator(".cpi .searchbox input").fill("No"); await pg.waitForTimeout(700);
    res = await pg.evaluate(CONTRAST); sampled += res.length; lows.push(...res.filter((x) => x.cr < 4.5).map((x) => ({ ...x, at: `${vn}/results` })));
    await pg.locator(".cpi button.srow", { hasText: "Nocard" }).click(); await pg.waitForTimeout(700);
    res = await pg.evaluate(CONTRAST); sampled += res.length; lows.push(...res.filter((x) => x.cr < 4.5).map((x) => ({ ...x, at: `${vn}/nocard` })));
    if (shoot) await pg.screenshot({ fullPage: true, path: join(SHOTS, `home-nocard-${vn}-${ap}.png`) });
    // 3) loaded multi-nine course card
    await homeSearch(pg, "Three", "Three Nines");
    res = await pg.evaluate(CONTRAST); sampled += res.length; lows.push(...res.filter((x) => x.cr < 4.5).map((x) => ({ ...x, at: `${vn}/27card` })));
    if (shoot) await pg.screenshot({ path: join(SHOTS, `home-loaded-27hole-${vn}-${ap}.png`) });
    // 4) loaded 18 with Full/Front/Back
    await pg.locator(".coursecard .rm").click(); await pg.waitForTimeout(200);
    await homeSearch(pg, "Wanaki", "Wanaki");
    await pg.locator(".holesel .seg-btn", { hasText: "Front 9" }).click();
    res = await pg.evaluate(CONTRAST); sampled += res.length; lows.push(...res.filter((x) => x.cr < 4.5).map((x) => ({ ...x, at: `${vn}/18card` })));
    if (shoot) await pg.screenshot({ path: join(SHOTS, `home-loaded-18-${vn}-${ap}.png`) });
    // horizontal overflow check on the setup panel
    const ov = await pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    ok(ov <= 1, `G ${ap}/${vn}: no horizontal overflow on Home setup (${ov}px)`);
    // 5) import sheet (same picker): list + confirm
    await pg.goto(`${base}/#/import`, { waitUntil: "load" }); await pg.waitForTimeout(600);
    await pg.getByText("Enter it by hand").first().click(); await pg.waitForTimeout(400);
    await pg.locator(".imp-course").first().click(); await pg.waitForTimeout(400);
    res = await pg.evaluate(CONTRAST); sampled += res.length; lows.push(...res.filter((x) => x.cr < 4.5).map((x) => ({ ...x, at: `${vn}/import-list` })));
    if (shoot) await pg.screenshot({ path: join(SHOTS, `import-sheet-list-${vn}-${ap}.png`) });
    await pg.locator(".cp-sheet .ag-search input").fill("Three"); await pg.waitForTimeout(700);
    await pg.locator(".cp-sheet .ag-row", { hasText: "Three" }).first().click(); await pg.waitForTimeout(700);
    res = await pg.evaluate(CONTRAST); sampled += res.length; lows.push(...res.filter((x) => x.cr < 4.5).map((x) => ({ ...x, at: `${vn}/import-27` })));
    if (shoot) await pg.screenshot({ path: join(SHOTS, `import-sheet-27hole-${vn}-${ap}.png`) });
    await ctx.close();
  }
  ok(sampled > 50, `G ${ap}: sampled ${sampled} small-text elements across the picker surfaces`);
  const uniq = [...new Map(lows.map((x) => [x.cls + "|" + x.txt, x])).values()];
  ok(uniq.length === 0, `G ${ap}: all small text in the picker surfaces ≥ 4.5:1` + (uniq.length ? " — " + uniq.slice(0, 8).map((x) => `[${x.at}] .${x.cls} "${x.txt}" ${x.cr}`).join("; ") : ""));
}

await browser.close(); server.close(); await mf.dispose();
console.log(`\n${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
