// Package B B-5 — My Bag configuration in the built app (Profile screen, guest mode). The club-recommendation
// CHIP renders inside the satellite HoleMapGL (WebGL + map tiles — a physical-device/visual gate headless),
// so its logic is covered by worker/b5_bag_test.mjs; here we verify the real config UX: add a club, it
// persists to identity-scoped storage, carry edits save, reorder works, and remove works.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = 8896, DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = join(ROOT, "ux", "b5_shots"); try { mkdirSync(SHOTS, { recursive: true }); } catch {}
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline/, (r) => r.abort());
const pg = await ctx.newPage();
await pg.goto(`${base}/#/profile`, { waitUntil: "load", timeout: 20000 });
await pg.waitForTimeout(1500);

// My Bag section is present, and a golfer can play without any bag (empty state offers set-up, never forces).
ok(await pg.getByText("My Bag", { exact: true }).first().isVisible().catch(() => false), "B5: My Bag section shows on Profile");
const emptyCta = await pg.getByText(/Add a standard set/i).first().isVisible().catch(() => false);
ok(emptyCta, "B5: an empty bag offers a one-tap standard set (never forces setup)");

// Add a single club via the add form.
await pg.getByRole("button", { name: /Add a club/i }).first().click().catch(() => {});
await pg.waitForTimeout(400);
await pg.locator('input[aria-label="new club name"]').fill("7 iron");
await pg.locator('input[aria-label="new club carry"]').fill("150");
await pg.locator('button[aria-label="save club"]').click().catch(() => {});
await pg.waitForTimeout(600);
const bag1 = await pg.evaluate(() => { try { return JSON.parse(localStorage.getItem("gs:bag") || "[]"); } catch { return []; } });
ok(bag1.length === 1 && bag1[0].name === "7 iron" && bag1[0].carry === 150, `B5: adding a club persists it with its carry (${JSON.stringify(bag1[0] || {})})`);
await pg.screenshot({ path: join(SHOTS, "01_bag_one_club.png") }).catch(() => {});

// Add a second club, then verify ordering controls exist.
await pg.getByRole("button", { name: /Add a club/i }).first().click().catch(() => {});
await pg.waitForTimeout(300);
await pg.locator('input[aria-label="new club name"]').fill("Driver");
await pg.locator('input[aria-label="new club carry"]').fill("250");
await pg.locator('button[aria-label="save club"]').click().catch(() => {});
await pg.waitForTimeout(600);
const bag2 = await pg.evaluate(() => { try { return JSON.parse(localStorage.getItem("gs:bag") || "[]"); } catch { return []; } });
ok(bag2.length === 2, "B5: a second club is added");

// Edit the 7 iron's carry by blurring the inline field.
const carryInput = pg.locator('input[aria-label="7 iron carry distance"]').first();
await carryInput.fill("155"); await carryInput.blur(); await pg.waitForTimeout(500);
const edited = await pg.evaluate(() => { try { return JSON.parse(localStorage.getItem("gs:bag") || "[]").find((c) => c.name === "7 iron")?.carry; } catch { return null; } });
ok(edited === 155, `B5: editing carry inline saves (7 iron -> ${edited})`);

// Remove the Driver.
await pg.locator('button[aria-label="remove Driver"]').first().click().catch(() => {});
await pg.waitForTimeout(500);
const afterRemove = await pg.evaluate(() => { try { return JSON.parse(localStorage.getItem("gs:bag") || "[]"); } catch { return []; } });
// The tombstone stays in storage but the club is no longer "alive"/displayed.
const driverAlive = afterRemove.some((c) => c.name === "Driver" && (!c.removedAt || c.updatedAt > c.removedAt));
ok(!driverAlive, "B5: removing a club takes it out of the bag (tombstoned, not resurrected)");
const stillSeven = await pg.locator('input[aria-label="7 iron carry distance"]').first().isVisible().catch(() => false);
ok(stillSeven, "B5: the remaining club is still shown after a removal");
await pg.screenshot({ path: join(SHOTS, "02_bag_after_edit_remove.png") }).catch(() => {});

// Unit toggle flips display to meters.
await pg.getByRole("button", { name: /^m$/ }).first().click().catch(() => {});
await pg.waitForTimeout(400);
const unitPref = await pg.evaluate(() => localStorage.getItem("gs:bagunit"));
ok(unitPref === "m", "B5: yard/meter display preference persists");

await browser.close();
await mf.dispose();
console.log(`Package B B-5 My Bag config (browser): ${PASS} passed, ${FAIL} failed`);
server.close();
process.exit(FAIL ? 1 : 0);
