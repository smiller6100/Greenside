// Package B B-5 — My Bag configuration in the built app (#/bag screen, guest mode). The club-recommendation
// CHIP renders inside the satellite HoleMapGL (WebGL + map tiles — a physical-device/visual gate headless),
// so its logic is covered by worker/b5_bag_test.mjs; here we verify the real config UX: add a club, it
// persists to identity-scoped storage, carry edits (via the Edit sheet) save, reorder works, and remove works.
// The full drag/edit acceptance suite is ux/mybag_dnd_edit_test.mjs.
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
const SHOTS = evidenceDir(ROOT, "b5");
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;

const browser = await blockProductionAll(await chromium.launch());
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline/, (r) => r.abort());
const pg = await ctx.newPage();
await pg.goto(`${base}/#/bag`, { waitUntil: "load", timeout: 20000 });
await pg.waitForTimeout(1500);
const stored = () => pg.evaluate(() => { try { return JSON.parse(localStorage.getItem("gs:bag") || "[]"); } catch { return []; } });
// Add/edit share ONE form (the club sheet); fill it by field name.
async function fillForm(v) { for (const [k, val] of Object.entries(v)) { const f = pg.locator(`.bagsheet [name="${k}"]`); if (k === "type") await f.selectOption(val); else await f.fill(val); } }

// My Bag screen is present, and a golfer can play without any bag (empty state offers set-up, never forces).
ok(await pg.getByText("My Bag", { exact: true }).first().isVisible().catch(() => false), "B5: My Bag screen shows (#/bag)");
const emptyCta = await pg.getByText(/Add a standard set/i).first().isVisible().catch(() => false);
ok(emptyCta, "B5: an empty bag offers a one-tap standard set (never forces setup)");

// Add a single club via the add form.
await pg.getByRole("button", { name: /Add a club/i }).first().click().catch(() => {});
await pg.waitForTimeout(400);
await fillForm({ name: "7 iron", carry: "150" });
await pg.getByRole("button", { name: "Add club", exact: true }).click().catch(() => {});
await pg.waitForTimeout(600);
const bag1 = await stored();
ok(bag1.length === 1 && bag1[0].name === "7 iron" && bag1[0].carry === 150, `B5: adding a club persists it with its carry (${JSON.stringify(bag1[0] || {})})`);
await pg.screenshot({ path: join(SHOTS, "01_bag_one_club.png") }).catch(() => {});

// Add a second club.
await pg.getByRole("button", { name: /Add a club/i }).first().click().catch(() => {});
await pg.waitForTimeout(300);
await fillForm({ name: "Driver", type: "driver", carry: "250" });
await pg.getByRole("button", { name: "Add club", exact: true }).click().catch(() => {});
await pg.waitForTimeout(600);
const bag2 = await stored();
ok(bag2.length === 2, "B5: a second club is added");
ok(await pg.locator(".bagrow .bagrow-grip").count() === 2, "B5: each club has a reorder handle");

// Edit the 7 iron's carry through its Edit button (same id kept).
const id7 = bag2.find((c) => c.name === "7 iron")?.id;
await pg.getByRole("button", { name: "Edit 7 iron", exact: true }).click().catch(() => {});
await fillForm({ carry: "155" });
await pg.getByRole("button", { name: "Save changes" }).click().catch(() => {});
await pg.waitForTimeout(500);
const e7 = (await stored()).find((c) => c.id === id7);
ok(e7?.carry === 155, `B5: editing carry saves on the same club (7 iron -> ${e7?.carry})`);

// Reorder from the keyboard: Driver up above 7 iron.
await pg.locator(".bagrow", { hasText: "Driver" }).locator(".bagrow-grip").focus();
await pg.keyboard.press("Space"); await pg.keyboard.press("ArrowUp"); await pg.keyboard.press("Space");
await pg.waitForTimeout(300);
const ord = (await stored()).sort((a, b) => a.order - b.order).map((c) => c.name);
ok(ord[0] === "Driver", `B5: reorder works (${ord.join(", ")})`);

// Remove the Driver (inside the edit sheet, behind confirmation).
await pg.getByRole("button", { name: "Edit Driver", exact: true }).click().catch(() => {});
await pg.getByRole("button", { name: "Remove from bag" }).click().catch(() => {});
await pg.getByRole("button", { name: "Remove Driver" }).click().catch(() => {});
await pg.waitForTimeout(500);
const afterRemove = await stored();
// The tombstone stays in storage but the club is no longer "alive"/displayed.
const driverAlive = afterRemove.some((c) => c.name === "Driver" && (!c.removedAt || c.updatedAt > c.removedAt));
ok(!driverAlive, "B5: removing a club takes it out of the bag (tombstoned, not resurrected)");
const stillSeven = await pg.getByRole("button", { name: "Edit 7 iron", exact: true }).isVisible().catch(() => false);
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
