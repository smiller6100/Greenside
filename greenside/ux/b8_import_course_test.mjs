// Owner priority + data-integrity audit — manual import course association on the REAL screen, validating
// OUTCOMES (stored hole identities, par eligibility), not just control presence. Catalog endpoints are
// served canned so the test is deterministic across several courses/layouts.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
import { evidenceDir } from "./evidence_dir.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "b8");
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;

const PARS18 = [4,4,3,5,4,4,3,5,4, 4,4,3,5,4,4,3,5,4];
const mk18 = (id, name, pars) => ({ id, name, where: "Menomonee Falls, WI", lat: 43.17, lng: -88.17,
  holes: Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: pars[i], si: i + 1, yards: 350 })),
  tees: [{ name: "White", rating: 70.1, slope: 124, holes: Array.from({ length: 18 }, (_, i) => ({ num: i + 1, yards: 350 })) },
         { name: "Blue", rating: 72.3, slope: 131, holes: Array.from({ length: 18 }, (_, i) => ({ num: i + 1, yards: 375 })) }], defaultTee: "White" });
const WANAKI = mk18("wanaki1", "Wanaki Golf Course", PARS18);
const PARTIAL = mk18("partial1", "Partial Par GC", PARS18.map((p, i) => (i < 15 ? p : null))); // last 3 holes missing par
const NINE = { id: "nine1", name: "Pine Nine", where: "Hartland, WI", lat: 43.1, lng: -88.3,
  holes: Array.from({ length: 9 }, (_, i) => ({ num: i + 1, par: [4,3,5,4,4,3,5,4,4][i], si: i + 1, yards: 300 })),
  tees: [{ name: "White", rating: 35.0, slope: 118, holes: Array.from({ length: 9 }, (_, i) => ({ num: i + 1, yards: 300 })) }], defaultTee: "White" };
const CATALOG = { wanaki1: WANAKI, partial1: PARTIAL, nine1: NINE };

const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2" };
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
    if (u.pathname === "/api/courses/search") {
      const q = (u.searchParams.get("q") || "").toLowerCase();
      const courses = Object.values(CATALOG).filter((c) => c.name.toLowerCase().includes(q)).map((c) => ({ id: c.id, name: c.name, where: c.where, lat: c.lat, lng: c.lng }));
      res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ courses })); return;
    }
    const cm = u.pathname.match(/^\/api\/courses\/([a-z0-9]+)$/);
    if (cm && CATALOG[cm[1]]) { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(CATALOG[cm[1]])); return; }
    if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; res.end(Buffer.from(await r.arrayBuffer())); return; }
    let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
    res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p));
  } catch (e) { res.statusCode = 500; res.end(String(e)); }
});
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const acc = await (await mf.dispatchFetch(`${base}/api/account/signup`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "parimport", password: "secret123", name: "Pat" }) })).json();

const browser = await blockProductionAll(await chromium.launch());
async function newPage(holes = 18) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline/, (r) => r.abort());
  await ctx.addInitScript((a) => { try { localStorage.setItem("gs:account", JSON.stringify(a)); localStorage.removeItem("gs:rounds"); } catch {} }, { id: acc.accountId, secret: acc.secret, name: acc.name, username: acc.username });
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/import`, { waitUntil: "load", timeout: 20000 }); await pg.waitForTimeout(800);
  if (holes === 9) await pg.locator(".imp-holes button", { hasText: "9" }).first().click();
  await pg.getByText("Enter it by hand").first().click(); await pg.waitForTimeout(500);
  return { ctx, pg };
}
async function pick(pg, name, layout, tee) {
  await pg.locator(".imp-course").first().click(); await pg.waitForTimeout(300);
  await pg.locator(".cp-sheet .ag-search input").fill(name); await pg.waitForTimeout(600);
  await pg.locator(".ag-row", { hasText: name }).first().click(); await pg.waitForTimeout(700);
  if (layout) await pg.locator(".cp-seg button", { hasText: layout }).first().click();
  if (tee) await pg.locator(".cp-tees button", { hasText: tee }).first().click();
  await pg.locator(".cp-foot .ag-done").click(); await pg.waitForTimeout(500);
}
async function fillAndSave(pg) {
  const cells = pg.locator(".scard[data-editable=\"1\"] .scard-cell input"); const n = await cells.count();
  for (let i = 0; i < n; i++) await cells.nth(i).fill(String(4 + (i % 2)));
  await pg.waitForTimeout(200); await pg.locator(".imp-save").click(); await pg.waitForTimeout(1200);
  return n;
}
const rounds = (pg) => pg.evaluate(() => { try { return JSON.parse(localStorage.getItem("gs:rounds") || "[]"); } catch { return []; } });

// ---- A: Full 18 — self-entry UX + association + hole numbers 1..18 ----
{
  const { ctx, pg } = await newPage(18);
  ok((await pg.locator("input.imp-pname").count()) === 0, "A §2 self-entry has NO player-name field");
  ok((await pg.locator(".imp-merow").count()) === 0, "A §2 self-entry has NO 'This is me' checkbox");
  const dateVal = await pg.locator('.imp-field input[type="date"]').first().inputValue().catch(() => "");
  const localToday = await pg.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; });
  ok(dateVal === localToday, `A date defaults to the local calendar date (${dateVal})`);
  await pick(pg, "Wanaki", "Full 18", "Blue");
  await pg.screenshot({ path: join(SHOTS, "01_import_full18.png") }).catch(() => {});
  // No HORIZONTAL scrolling on mobile: the hole-entry list fits the viewport width.
  const scroll = await pg.locator(".ihe").first().evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth })).catch(() => null);
  ok(scroll && scroll.sw <= scroll.cw + 1, `A hole entry has no horizontal scroll (scrollWidth ${scroll ? scroll.sw : "?"} ≤ clientWidth ${scroll ? scroll.cw : "?"})`);
  await fillAndSave(pg);
  const r = (await rounds(pg)).find((x) => x.source === "import");
  ok(r && r.courseId === "wanaki1", "A round associated with the catalog course id");
  ok(r && r.parKnown === true, "A full-par round is parKnown (counts in stats)");
  ok(r && r.course.length === 18 && r.course[0].num === 1 && r.course[17].num === 18, "A full-18 stores hole numbers 1..18");
  ok(r && r.teeName === "Blue" && r.teeRating === 72.3, "A tee + rating/slope metadata stored");
  ok(r && typeof r.course[0].yards === "number", "A tee yardages stored per hole");
  await ctx.close();
}

// ---- B: BACK NINE — must store holes 10..18 (the headline integrity bug) ----
{
  const { ctx, pg } = await newPage(18);
  await pick(pg, "Wanaki", "Back 9");
  const n = await fillAndSave(pg);
  ok(n === 9, "B back nine shows 9 hole cells");
  const r = (await rounds(pg)).find((x) => x.source === "import");
  const nums = r ? r.course.map((h) => h.num) : [];
  ok(JSON.stringify(nums) === JSON.stringify([10,11,12,13,14,15,16,17,18]), `B back nine stores ORIGINAL hole numbers 10..18 (got ${JSON.stringify(nums)})`);
  const meScores = r ? r.scores[r.me] : {};
  ok(meScores && meScores["10"] != null && meScores["18"] != null && meScores["1"] == null, "B scores stored under holes 10..18, not 1..9");
  ok(r && r.courseLayout === "back9", "B layout recorded as back9");
  ok(r && r.parKnown === true, "B back nine (full par) is parKnown");
  ok(r && (r.teeRating === undefined || r.teeRating === null), "B back nine does NOT claim the 18-hole rating/slope as a nine-hole rating");
  await ctx.close();
}

// ---- G: changing to a DIFFERENT course (same hole numbers) requires confirmation ----
{
  const { ctx, pg } = await newPage(18);
  await pick(pg, "Wanaki", "Full 18");
  await pg.locator(".scard[data-editable=\"1\"] .scard-cell input").first().fill("4"); await pg.waitForTimeout(150);
  await pick(pg, "Partial", "Full 18"); // different course, same 1..18 numbers
  ok(await pg.locator(".imp-confirm").first().isVisible().catch(() => false), "G changing to a different course asks for confirmation (no silent reassociation)");
  await pg.locator(".imp-confirm button", { hasText: "Use this course" }).first().click(); await pg.waitForTimeout(200);
  const r = (await rounds(pg)) ;
  await ctx.close();
}

// ---- C: native NINE-hole course — no layout selector, holes 1..9 ----
{
  const { ctx, pg } = await newPage(9);
  await pg.locator(".imp-course").first().click(); await pg.waitForTimeout(300);
  await pg.locator(".cp-sheet .ag-search input").fill("Pine"); await pg.waitForTimeout(600);
  await pg.locator(".ag-row", { hasText: "Pine Nine" }).first().click(); await pg.waitForTimeout(700);
  ok((await pg.locator(".cp-seg").count()) === 0, "C a native 9-hole course offers no Full/Front/Back selector");
  await pg.locator(".cp-foot .ag-done").click(); await pg.waitForTimeout(500);
  const n = await fillAndSave(pg);
  ok(n === 9, "C nine-hole course shows 9 cells");
  const r = (await rounds(pg)).find((x) => x.source === "import");
  ok(r && r.course.length === 9 && r.course[0].num === 1 && r.course[8].num === 9, "C stores hole numbers 1..9");
  ok(r && r.parKnown === true, "C nine-hole round is parKnown");
  await ctx.close();
}

// ---- D: UNMATCHED nine-hole round keeps 9 holes (not forced to 18) ----
{
  const { ctx, pg } = await newPage(9);
  await pg.locator(".imp-course").first().click(); await pg.waitForTimeout(300);
  await pg.locator(".cp-sheet .ag-search input").fill("Backyard Links"); await pg.waitForTimeout(500);
  await pg.locator(".ag-guest", { hasText: "unmatched course" }).first().click(); await pg.waitForTimeout(400);
  const n = await fillAndSave(pg);
  ok(n === 9, `D unmatched 9-hole round keeps 9 cells (got ${n})`);
  const r = (await rounds(pg)).find((x) => x.source === "import");
  ok(r && r.course.length === 9, "D unmatched round stored with 9 holes, not 18");
  ok(r && r.parKnown === false && !r.courseId, "D unmatched round has no par eligibility and no course id");
  await ctx.close();
}

// ---- E: PARTIAL par — some pars missing → NOT par-eligible (never fabricated) ----
{
  const { ctx, pg } = await newPage(18);
  await pick(pg, "Partial", "Full 18");
  ok(await pg.locator(".imp-course-hint").first().isVisible().catch(() => false), "E a partial-par course warns it won't count toward par stats");
  await fillAndSave(pg);
  const r = (await rounds(pg)).find((x) => x.source === "import");
  ok(r && r.parKnown === false, "E partial par coverage is NOT treated as complete (parKnown false)");
  ok(r && r.course.some((h) => typeof h.par === "number") && r.course.some((h) => h.par == null), "E real pars kept where known, null where unknown (not fabricated)");
  await ctx.close();
}

// ---- F: layout change AFTER scores entered → confirmation before dropping scores ----
{
  const { ctx, pg } = await newPage(18);
  await pick(pg, "Wanaki", "Full 18");
  const cells = pg.locator(".scard[data-editable=\"1\"] .scard-cell input"); for (let i = 0; i < 18; i++) await cells.nth(i).fill("4");
  await pg.waitForTimeout(200);
  await pick(pg, "Wanaki", "Back 9"); // would drop holes 1..9
  ok(await pg.locator(".imp-confirm").first().isVisible().catch(() => false), "F changing to a layout that drops entered scores asks for confirmation (no silent loss)");
  await pg.locator(".imp-confirm button", { hasText: "Keep my scores" }).first().click(); await pg.waitForTimeout(200);
  ok((await pg.locator(".scard[data-editable=\"1\"] .scard-cell input").count()) === 18, "F declining keeps the full 18-hole entry intact");
  await ctx.close();
}

await browser.close();
await mf.dispose(); server.close();
console.log(`\nImport course-association integrity: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
