// Package B B-3 — account-synchronized courses on the CLIENT: a golfer's favorite/recent courses follow them
// to another device; a different account on the same device does NOT see them (no leak); and a guest's
// courses migrate into the account on sign-in. Exercised through the running app + real account DOs.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) { PASS++; } else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(), DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY", TEST_MODE: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return {}; } };
const ip = (n) => ({ "cf-connecting-ip": n });
const post = (p, body, h = {}) => mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json", ...h }, body: JSON.stringify(body) });
const put = (p, body, h = {}) => mf.dispatchFetch(base + p, { method: "PUT", headers: { "content-type": "application/json", ...h }, body: JSON.stringify(body) });

// Two accounts. Ann has a favorite course stored server-side; Bo has nothing.
const A = await J(await post("/api/account/signup", { username: "sync_ann", password: "pw123456", name: "Ann" }, ip("203.0.113.5")));
const B = await J(await post("/api/account/signup", { username: "sync_bo", password: "pw123456", name: "Bo" }, ip("203.0.113.6")));
const authA = { "x-account-id": A.accountId, "x-account-secret": A.secret };
await put("/api/account/prefs", { courses: [{ id: "c_bloss", name: "Blossom GC", where: "Verona, WI", fav: true, played: 500 }] }, authA);

const browser = await blockProductionAll(await chromium.launch());
async function openPicker(pg) { await pg.locator(".searchbox input").first().click().catch(() => {}); await pg.waitForTimeout(600); }

// 1) CROSS-DEVICE — Ann on a fresh device sees her favorite after syncDown.
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\./, (r) => r.abort());
  await ctx.addInitScript((a) => localStorage.setItem("gs:account", JSON.stringify(a)), { id: A.accountId, secret: A.secret, name: "Ann", username: "sync_ann" });
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/`, { waitUntil: "load", timeout: 20000 });
  await pg.waitForTimeout(3000); // Home mount runs syncDown, which applies the account's courses
  await openPicker(pg);
  ok(await pg.getByText("Blossom GC", { exact: false }).first().isVisible().catch(() => false), "B3: a golfer's favorite course follows them to a new device (synced from the account)");
  await ctx.close();
}

// 2) NO LEAK — Bo on the SAME kind of device does NOT see Ann's course.
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\./, (r) => r.abort());
  await ctx.addInitScript((b) => localStorage.setItem("gs:account", JSON.stringify(b)), { id: B.accountId, secret: B.secret, name: "Bo", username: "sync_bo" });
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/`, { waitUntil: "load", timeout: 20000 });
  await pg.waitForTimeout(3000);
  await openPicker(pg);
  ok(!(await pg.getByText("Blossom GC", { exact: false }).first().isVisible().catch(() => false)), "B3: a different account does NOT see the first golfer's courses (no cross-account leak)");
  const bBucket = await pg.evaluate((id) => localStorage.getItem(`gs:courses:${id}`), B.accountId);
  ok(!bBucket || !/Blossom/.test(bBucket), "B3: the second account's local course bucket is clean");
  await ctx.close();
}

// 3) MIGRATION — a guest's course folds into the account on real sign-in, and is pushed up.
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\./, (r) => r.abort());
  await ctx.addInitScript(() => localStorage.setItem("gs:courses", JSON.stringify([{ id: "c_guest", name: "Guest Links", where: "Madison, WI", fav: true, played: 100 }])));
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/profile`, { waitUntil: "load", timeout: 20000 });
  await pg.waitForTimeout(1200);
  await pg.locator('input[placeholder="username"]').first().fill("sync_ann");
  await pg.locator('input[type="password"]').first().fill("pw123456");
  await pg.locator("button.primary", { hasText: "Sign in" }).first().click().catch(() => {});  // the submit, not the tab
  await pg.waitForTimeout(4000);
  // Migration is NOT automatic (no silent cross-pollination). The account bucket must NOT yet contain the
  // guest course until the golfer explicitly consents.
  const beforeConsent = await pg.evaluate((id) => localStorage.getItem(`gs:courses:${id}`) || "", A.accountId);
  ok(!/Guest Links/.test(beforeConsent), "B3: a guest's courses are NOT auto-migrated on sign-in (no silent cross-pollination)");
  // The course picker shows a one-tap consent prompt; confirm it.
  await pg.goto(`${base}/#/?nomap=1`, { waitUntil: "load", timeout: 20000 }); await pg.waitForTimeout(1500);
  await pg.locator(".searchbox input").first().click(); await pg.waitForTimeout(500);
  const promptVisible = await pg.getByText(/saved before signing in/i).first().isVisible().catch(() => false);
  ok(promptVisible, "B3: an explicit guest→account migration CONSENT prompt is shown");
  await pg.getByText("Add them", { exact: true }).first().click().catch(() => {});
  await pg.waitForTimeout(800);
  const acctBucket = await pg.evaluate((id) => localStorage.getItem(`gs:courses:${id}`), A.accountId);
  ok(acctBucket && /Guest Links/.test(acctBucket), "B3: on CONSENT, the guest course migrates into the account bucket");
  await pg.waitForTimeout(1500);
  const me = await J(await mf.dispatchFetch(base + "/api/account/me", { headers: authA }));
  ok((me.prefs?.courses || []).some((c) => c.name === "Guest Links"), "B3: the migrated guest course is pushed to the account (reaches other devices)");
  await ctx.close();
}

// 4) CONCURRENT cross-device change — two devices favorite different courses; both survive the merge (last
// write doesn't clobber the other's favorite).
{
  const authAx = { "x-account-id": A.accountId, "x-account-secret": A.secret };
  // Device A1 pushes a favorite; device A2 (stale base) pushes a different favorite. syncDown merges by union.
  await put("/api/account/prefs", { courses: [{ id: "x1", name: "Alpha GC", fav: true, played: 10 }] }, authAx);
  await put("/api/account/prefs", { courses: [{ id: "x1", name: "Alpha GC", fav: true, played: 10 }, { id: "x2", name: "Beta GC", fav: true, played: 20 }] }, authAx);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\./, (r) => r.abort());
  await ctx.addInitScript((a) => { localStorage.setItem("gs:account", JSON.stringify(a)); localStorage.setItem(`gs:courses:${a.id}`, JSON.stringify([{ id: "x3", name: "Gamma GC", fav: true, played: 30 }])); }, { id: A.accountId, secret: A.secret, name: "Ann", username: "sync_ann" });
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/?nomap=1`, { waitUntil: "load", timeout: 20000 }); await pg.waitForTimeout(3000);
  const merged = await pg.evaluate((id) => localStorage.getItem(`gs:courses:${id}`) || "", A.accountId);
  ok(/Alpha GC/.test(merged) && /Beta GC/.test(merged) && /Gamma GC/.test(merged), "B3: concurrent cross-device favorite changes MERGE by union (no clobber)");
  await ctx.close();
}

// 5) VERSIONED removal — a stale device that still has fav:true must NOT resurrect a favorite the golfer
// removed on a newer device. The account bucket has the course REMOVED (fav:false, newer favAt); the server
// still has it favorited (older favAt). After syncDown the merge keeps it removed.
{
  await put("/api/account/prefs", { courses: [{ id: "r1", name: "Removed GC", fav: true, favAt: 100, played: 50 }] }, { "x-account-id": A.accountId, "x-account-secret": A.secret });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\./, (r) => r.abort());
  await ctx.addInitScript((a) => { localStorage.setItem("gs:account", JSON.stringify(a)); localStorage.setItem(`gs:courses:${a.id}`, JSON.stringify([{ id: "r1", name: "Removed GC", fav: false, favAt: 9999, played: 50 }])); }, { id: A.accountId, secret: A.secret, name: "Ann", username: "sync_ann" });
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/?nomap=1`, { waitUntil: "load", timeout: 20000 }); await pg.waitForTimeout(3000);
  const favNow = await pg.evaluate((id) => { try { return JSON.parse(localStorage.getItem(`gs:courses:${id}`) || "[]").find((c) => c.id === "r1")?.fav; } catch { return null; } }, A.accountId);
  ok(favNow === false, "B3: a stale device does NOT resurrect a removed favorite (versioned fav wins by favAt)");
  await ctx.close();
}

await browser.close();
console.log(`Package B B-3 account course sync: ${PASS} passed, ${FAIL} failed`);
await new Promise((r) => server.close(r)); await mf.dispose();
process.exit(FAIL ? 1 : 0);
