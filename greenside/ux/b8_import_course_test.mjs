// Owner priority — manual scorecard import now associates with a catalog course (reusing the course-search
// architecture) so the round gets real pars and counts in stats; and the signed-in self-entry drops the
// name field / "You?" checkbox. Drives the REAL screen; the catalog endpoints are served canned so the test
// is deterministic. Screenshots at mobile width.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = 8895, DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = join(ROOT, "ux", "b8_shots"); try { mkdirSync(SHOTS, { recursive: true }); } catch {}
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;

// Canned catalog course (18 holes with par + SI, two tees).
const WANAKI = { id: "wanaki1", name: "Wanaki Golf Course", where: "Menomonee Falls, WI", lat: 43.17, lng: -88.17,
  holes: Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: [4,4,3,5,4,4,3,5,4,4,4,3,5,4,4,3,5,4][i], si: i + 1, yards: 350 })),
  tees: [{ name: "White", rating: 70.1, slope: 124, holes: [] }, { name: "Blue", rating: 72.3, slope: 131, holes: [] }], defaultTee: "White" };

const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2" };
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
    // Serve the catalog endpoints canned (deterministic), everything else → miniflare.
    if (u.pathname === "/api/courses/search") { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ courses: /wanaki/i.test(u.searchParams.get("q") || "") ? [{ id: WANAKI.id, name: WANAKI.name, where: WANAKI.where, lat: WANAKI.lat, lng: WANAKI.lng }] : [] })); return; }
    if (u.pathname === "/api/courses/wanaki1") { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(WANAKI)); return; }
    if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; res.end(Buffer.from(await r.arrayBuffer())); return; }
    let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
    res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p));
  } catch (e) { res.statusCode = 500; res.end(String(e)); }
});
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;

const signup = await (await mf.dispatchFetch(`${base}/api/account/signup`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "parimport", password: "secret123", name: "Pat" }) })).json();

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline/, (r) => r.abort());
await ctx.addInitScript((acc) => { try { localStorage.setItem("gs:account", JSON.stringify(acc)); } catch {} }, { id: signup.accountId, secret: signup.secret, name: signup.name, username: signup.username });
const pg = await ctx.newPage();

await pg.goto(`${base}/#/import`, { waitUntil: "load", timeout: 20000 });
await pg.waitForTimeout(1000);
await pg.getByText("Enter it by hand").first().click();
await pg.waitForTimeout(600);
ok(await pg.locator(".imp-course").first().isVisible().catch(() => false), "manual entry shows a course SEARCH control (not a plain text box)");

// Signed-in self-entry: no name field, no "You?" column, no repeated account info.
ok((await pg.locator("input.imp-pname").count()) === 0, "§2: signed-in self-entry has NO player-name field (implicit account owner)");
ok((await pg.locator(".imp-merow").count()) === 0, "§2: signed-in self-entry has NO 'This is me' checkbox");
ok(!(await pg.locator(".imp-grid thead").first().textContent().catch(() => "") || "").includes("You?"), "§2: the grid has no 'You?' column for self-entry");

// Date defaults to the LOCAL calendar date (not a UTC date).
const dateVal = await pg.locator('.imp-field input[type="date"]').first().inputValue().catch(() => "");
const localToday = await pg.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; });
ok(dateVal === localToday, `the date defaults to the local calendar date (${dateVal} === ${localToday})`);
await pg.screenshot({ path: join(SHOTS, "01_import_selfentry.png") }).catch(() => {});

// Associate a real course via search → pick → confirm.
await pg.locator(".imp-course").first().click(); await pg.waitForTimeout(400);
ok(await pg.locator(".cp-sheet").first().isVisible().catch(() => false), "the course picker opens");
await pg.locator(".cp-sheet .ag-search input").fill("wanaki"); await pg.waitForTimeout(600);
await pg.locator(".ag-row", { hasText: "Wanaki" }).first().click(); await pg.waitForTimeout(600);
ok(await pg.getByText("Confirm course").first().isVisible().catch(() => false), "picking a course shows the confirm step with layout/tees");
ok(await pg.locator(".cp-seg button", { hasText: "Front 9" }).first().isVisible().catch(() => false), "an 18-hole course offers Full 18 / Front 9 / Back 9");
ok(await pg.locator(".cp-tees button", { hasText: "Blue" }).first().isVisible().catch(() => false), "multiple tees are offered");
await pg.screenshot({ path: join(SHOTS, "02_course_confirm.png") }).catch(() => {});
await pg.locator(".cp-foot .ag-done").click(); await pg.waitForTimeout(500);
ok((await pg.locator(".imp-course-nm").first().textContent().catch(() => "") || "").includes("Wanaki"), "the selected course name shows on the import screen");

// Enter 18 scores and save.
const cells = pg.locator(".imp-cell");
const n = await cells.count();
ok(n === 18, `the grid has 18 hole cells (${n})`);
for (let i = 0; i < n; i++) await cells.nth(i).fill("4");
await pg.waitForTimeout(300);
await pg.screenshot({ path: join(SHOTS, "03_scores_entered.png") }).catch(() => {});
await pg.locator(".imp-save").click();
await pg.waitForTimeout(1300);

// The saved round is associated with the course and carries real pars (counts in stats).
const saved = await pg.evaluate(() => { try { return JSON.parse(localStorage.getItem("gs:rounds") || "[]"); } catch { return []; } });
const round = saved.find((r) => r.source === "import");
ok(!!round, "the imported round was saved");
ok(round && round.courseId === "wanaki1", `the round is associated with the catalog course id (${round && round.courseId})`);
ok(round && round.parKnown === true, "the round has reliable par (parKnown) — it will count toward par stats");
ok(round && Array.isArray(round.course) && typeof round.course[0]?.par === "number", "hole pars were populated from the catalog");
ok(round && round.name === "Wanaki Golf Course", "the round is named for the associated course");

await browser.close();
await mf.dispose(); server.close();
console.log(`\nImport course-association UX: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
