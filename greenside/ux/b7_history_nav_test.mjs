// Owner UX round 2 — on the REAL running app. History redesign (compact status pill vs numeric score, no
// clipped actions, clean title, PLAY date not the sync revision) and distinct destinations (My Bag and the
// account/profile are different screens). Captures screenshots at mobile + desktop widths (directive §7).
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
const SHOTS = evidenceDir(ROOT, "b7");
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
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
  // A gross-only IMPORT (no reliable par): must show the gross but NO fabricated to-par.
  { code: "Rimport", me: "p1", courseName: "Blackwolf Run", name: "Blackwolf Run",
    source: "casual", course: [{ num: 1, par: null }, { num: 2, par: null }, { num: 3, par: null }], scores: { p1: { 1: 5, 2: 6, 3: 4 } }, endedAt: dec13, savedAt: dec13 },
];

const browser = await blockProductionAll(await chromium.launch());
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline/, (r) => r.abort());
await ctx.addInitScript((rs) => { try { localStorage.setItem("gs:rounds", JSON.stringify(rs)); } catch {} }, rounds);
const pg = await ctx.newPage();

// ---- History redesign ----
await pg.goto(`${base}/#/history`, { waitUntil: "load", timeout: 20000 });
await pg.waitForTimeout(1200);
ok((await pg.locator(".hist-card").count()) >= 3, "History lists the seeded rounds as unified cards");
await pg.screenshot({ path: join(SHOTS, "01_history_mobile.png") }).catch(() => {});

const legends = pg.locator(".hist-card", { hasText: "Merrill Hills" }).first();
ok(await legends.locator(".hist-score").first().isVisible().catch(() => false), "a finished round shows a numeric score");
const scoreB = (await legends.locator(".hist-score b").first().textContent().catch(() => "")) || "";
ok(scoreB.trim() === "13", `the gross score is correct (${scoreB.trim()} = 5+4+4)`);
const toParTxt = (await legends.locator(".hist-score em").first().textContent().catch(() => "")) || "";
ok(toParTxt.trim() === "+2", `to-par is shown when par is valid (${toParTxt.trim()})`);
const dateTxt = (await legends.locator(".hist-date").first().textContent().catch(() => "")) || "";
ok(/Nov\s*3/.test(dateTxt), `the row shows the PLAY date Nov 3, not the Dec 13 sync revision (got "${dateTxt.trim()}")`);
const nameTxt = (await legends.locator(".hist-name").first().textContent().catch(() => "")) || "";
ok(!nameTxt.includes("·"), `the title is the clean course name, no duplicated "· date · type" (got "${nameTxt.trim()}")`);
ok(await legends.locator(".hist-holes-meta").first().isVisible().catch(() => false), "the card shows the hole count in its meta");

// P0 — a gross-only import shows the gross but NEVER a fabricated to-par.
const imp = pg.locator(".hist-card", { hasText: "Blackwolf" }).first();
const impB = (await imp.locator(".hist-score b").first().textContent().catch(() => "")) || "";
ok(impB.trim() === "15", `the gross-only import shows its gross (${impB.trim()} = 5+6+4)`);
ok((await imp.locator(".hist-score em").count()) === 0, "the gross-only import shows NO to-par (par unreliable — not fabricated)");

const prog = pg.locator(".hist-card", { hasText: "Wanaki" }).first();
ok(await prog.locator(".hist-status.st-live").first().isVisible().catch(() => false), "an unfinished round shows a compact 'In progress' status pill");
ok((await prog.locator(".hist-score").count()) === 0, "the in-progress row has no numeric score");
ok(await prog.locator(".hist-holes").first().isVisible().catch(() => false), "the in-progress round shows recorded progress (holes played), not merely 'In progress'");

// The hide action must be fully on-screen (not clipped at the right edge).
const vw = pg.viewportSize().width;
const hideBox = await prog.locator(".hist-act").first().boundingBox().catch(() => null);
ok(hideBox && hideBox.x + hideBox.width <= vw + 1, `the delete action is not clipped (right edge ${hideBox ? Math.round(hideBox.x + hideBox.width) : "?"} ≤ ${vw})`);
const rowBox = await prog.boundingBox().catch(() => null);
ok(rowBox && rowBox.width <= vw + 1, "the card fits within the viewport width (no overflow)");

// Desktop width screenshot.
await pg.setViewportSize({ width: 1280, height: 900 }); await pg.waitForTimeout(300);
await pg.screenshot({ path: join(SHOTS, "02_history_desktop.png") }).catch(() => {});
await pg.setViewportSize({ width: 390, height: 844 }); await pg.waitForTimeout(200);

// ---- Distinct destinations: My Bag vs account/profile ----
await pg.goto(`${base}/#/`, { waitUntil: "load", timeout: 20000 }); await pg.waitForTimeout(1000);
await pg.locator(".gs-topbar-btn").first().click(); await pg.waitForTimeout(300);
ok(await pg.locator(".drawer").first().isVisible().catch(() => false), "the menu opens");
await pg.locator(".drawer-nav button", { hasText: "My Bag" }).first().click(); await pg.waitForTimeout(800);
ok(/#\/bag/.test(pg.url()), `My Bag opens its own route (${pg.url().split("#")[1] || ""})`);
ok(await pg.locator(".mybag.scr").first().isVisible().catch(() => false), "My Bag is its own screen with a back header");
await pg.screenshot({ path: join(SHOTS, "03_mybag_screen_mobile.png") }).catch(() => {});

await pg.goto(`${base}/#/`, { waitUntil: "load", timeout: 20000 }); await pg.waitForTimeout(800);
await pg.locator(".gs-topbar-btn").first().click(); await pg.waitForTimeout(300);
await pg.locator(".drawer-nav button", { hasText: "Settings" }).first().click(); await pg.waitForTimeout(800); // [INTEL-NAV] the account row became "Settings" (last item), no longer the first item
ok(/#\/profile/.test(pg.url()), `the username/account opens the profile route, a DIFFERENT destination (${pg.url().split("#")[1] || ""})`);
ok((await pg.locator(".mybag.scr").count()) === 0, "the account screen is not the My Bag screen (destinations are distinct)");
// Account is for managing the account — it must NOT carry redundant My Bag / History / Stats nav cards
// (those live in the main menu).
ok((await pg.locator(".pf-links").count()) === 0, "the account screen has no redundant My Bag/History/Stats nav cards");
await pg.screenshot({ path: join(SHOTS, "04_profile_mobile.png") }).catch(() => {});

await browser.close();
await mf.dispose(); server.close();
console.log(`\nHistory + navigation UX: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
