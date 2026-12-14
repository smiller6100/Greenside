// Owner UX round 2 — on the REAL running app. History redesign (compact status pill vs numeric score, no
// clipped actions, clean title, PLAY date not the sync revision) and distinct destinations (My Bag and the
// account/profile are different screens). Captures screenshots at mobile + desktop widths (directive §7).
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = 8896, DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = join(ROOT, "ux", "b7_shots"); try { mkdirSync(SHOTS, { recursive: true }); } catch {}
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;

const nov3 = new Date("2026-11-03T15:00:00Z").getTime();
const dec13 = new Date("2026-12-13T20:00:00Z").getTime();
const dec14 = new Date("2026-12-14T18:00:00Z").getTime();
// A finished, scored round PLAYED Nov 3 but last SYNCED Dec 13 (rev). The row must show the play date.
const rounds = [
  { code: "RfinScore", me: "p1", courseName: "The Legends At Merrill Hills", name: "The Legends At Merrill Hills · Nov 3 · Casual",
    course: [{ num: 1, par: 4 }, { num: 2, par: 4 }, { num: 3, par: 3 }], scores: { p1: { 1: 5, 2: 4, 3: 4 } }, endedAt: nov3, savedAt: nov3, rev: dec13 },
  { code: "Rprog", me: "p1", courseName: "Wanaki Golf Course", name: "Wanaki Golf Course · Dec 14 · Casual",
    course: [{ num: 1, par: 4 }, { num: 2, par: 4 }], scores: { p1: { 1: 4 } }, savedAt: dec14 },
];

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline/, (r) => r.abort());
await ctx.addInitScript((rs) => { try { localStorage.setItem("gs:rounds", JSON.stringify(rs)); } catch {} }, rounds);
const pg = await ctx.newPage();

// ---- History redesign ----
await pg.goto(`${base}/#/history`, { waitUntil: "load", timeout: 20000 });
await pg.waitForTimeout(1200);
ok((await pg.locator(".hist-row").count()) >= 2, "History lists the seeded rounds");
await pg.screenshot({ path: join(SHOTS, "01_history_mobile.png") }).catch(() => {});

const legends = pg.locator(".hist-row", { hasText: "Merrill Hills" }).first();
ok(await legends.locator(".hist-score").first().isVisible().catch(() => false), "a finished round shows a numeric score (not a status pill)");
const scoreB = (await legends.locator(".hist-score b").first().textContent().catch(() => "")) || "";
ok(scoreB.trim() === "13", `the gross score is correct (${scoreB.trim()} = 5+4+4)`);
const dateTxt = (await legends.locator(".hist-date").first().textContent().catch(() => "")) || "";
ok(/Nov\s*3/.test(dateTxt), `the row shows the PLAY date Nov 3, not the Dec 13 sync revision (got "${dateTxt.trim()}")`);
const nameTxt = (await legends.locator(".hist-name").first().textContent().catch(() => "")) || "";
ok(!nameTxt.includes("·"), `the title is the clean course name, no duplicated "· date · type" (got "${nameTxt.trim()}")`);

const prog = pg.locator(".hist-row", { hasText: "Wanaki" }).first();
ok(await prog.locator(".hist-status.st-live").first().isVisible().catch(() => false), "an unfinished round shows a compact 'In progress' status pill");
ok((await prog.locator(".hist-score").count()) === 0, "the in-progress row has no numeric score");

// The hide action must be fully on-screen (not clipped at the right edge).
const vw = pg.viewportSize().width;
const hideBox = await prog.locator(".hist-hide").first().boundingBox().catch(() => null);
ok(hideBox && hideBox.x + hideBox.width <= vw + 1, `the hide action is not clipped (right edge ${hideBox ? Math.round(hideBox.x + hideBox.width) : "?"} ≤ ${vw})`);
// No row overflows its card horizontally.
const rowBox = await prog.boundingBox().catch(() => null);
ok(rowBox && rowBox.width <= vw + 1, "the row fits within the viewport width (no overflow)");

// Desktop width screenshot.
await pg.setViewportSize({ width: 1280, height: 900 }); await pg.waitForTimeout(300);
await pg.screenshot({ path: join(SHOTS, "02_history_desktop.png") }).catch(() => {});
await pg.setViewportSize({ width: 390, height: 844 }); await pg.waitForTimeout(200);

// ---- Distinct destinations: My Bag vs account/profile ----
await pg.goto(`${base}/#/`, { waitUntil: "load", timeout: 20000 }); await pg.waitForTimeout(1000);
await pg.locator(".menubtn").first().click(); await pg.waitForTimeout(300);
ok(await pg.locator(".drawer").first().isVisible().catch(() => false), "the menu opens");
await pg.locator(".drawer-nav button", { hasText: "My Bag" }).first().click(); await pg.waitForTimeout(800);
ok(/#\/bag/.test(pg.url()), `My Bag opens its own route (${pg.url().split("#")[1] || ""})`);
ok(await pg.locator(".mybag.scr").first().isVisible().catch(() => false), "My Bag is its own screen with a back header");
await pg.screenshot({ path: join(SHOTS, "03_mybag_screen_mobile.png") }).catch(() => {});

await pg.goto(`${base}/#/`, { waitUntil: "load", timeout: 20000 }); await pg.waitForTimeout(800);
await pg.locator(".menubtn").first().click(); await pg.waitForTimeout(300);
await pg.locator(".drawer-nav button").first().click(); await pg.waitForTimeout(800); // first item = account/profile
ok(/#\/profile/.test(pg.url()), `the username/account opens the profile route, a DIFFERENT destination (${pg.url().split("#")[1] || ""})`);
ok((await pg.locator(".mybag.scr").count()) === 0, "the account screen is not the My Bag screen (destinations are distinct)");
ok(await pg.locator(".pf-links .pf-link", { hasText: "My Bag" }).first().isVisible().catch(() => false), "the account screen links OUT to My Bag (not embeds it)");
await pg.screenshot({ path: join(SHOTS, "04_profile_mobile.png") }).catch(() => {});

await browser.close();
await mf.dispose(); server.close();
console.log(`\nHistory + navigation UX: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
