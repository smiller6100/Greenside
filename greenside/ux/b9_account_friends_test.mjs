// Owner UX — Account redesign on the REAL app: a compact landing with focused subpages (Personal info,
// Handicap, Golf preferences, Security & devices, Privacy & data), NO redundant My Bag/History/Stats, and a
// dedicated Friends destination reached from the main menu. Screenshots at mobile width.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
import { evidenceDir } from "./evidence_dir.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.B9_PORT), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "b9");
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const acc = await (await mf.dispatchFetch(`${base}/api/account/signup`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "samacct", password: "secret123", name: "Sam" }) })).json();

const browser = await blockProductionAll(await chromium.launch());
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline/, (r) => r.abort());
await ctx.addInitScript((a) => { try { localStorage.setItem("gs:account", JSON.stringify(a)); } catch {} }, { id: acc.accountId, secret: acc.secret, name: acc.name, username: acc.username });
const pg = await ctx.newPage();

// ---- Account LANDING ----
await pg.goto(`${base}/#/profile`, { waitUntil: "load", timeout: 20000 });
await pg.waitForTimeout(1200);
ok(await pg.locator(".acct-hd").first().isVisible().catch(() => false), "account landing shows a compact identity header");
ok((await pg.locator(".acct-hd .acct-nm").first().textContent().catch(() => "") || "").includes("Sam"), "the header shows the golf display name");
ok((await pg.locator(".acct-un").first().textContent().catch(() => "") || "").includes("@samacct"), "the header shows the @username");
const rows = (await pg.locator(".acct-list .pf-link").allTextContents()).join(" | ");
for (const label of ["Personal information", "Handicap", "Golf preferences", "Security & devices", "Privacy & data"])
  ok(rows.includes(label), `landing lists a focused destination: ${label}`);
ok(!/My Bag|History|My stats/.test(rows), "landing has NO redundant My Bag / History / Stats destinations");
// Not an endless stacked settings page: subpage fields are hidden until a destination is opened.
ok((await pg.locator('.dash-pw[placeholder="e.g. Sam"]').count()) === 0, "the landing is not a long stacked form (display-name field hidden until Personal info)");
await pg.screenshot({ path: join(SHOTS, "01_account_landing.png") }).catch(() => {});

// ---- Personal information: edit + save display name ----
await pg.locator(".acct-list .pf-link", { hasText: "Personal information" }).click(); await pg.waitForTimeout(400);
const nameInput = pg.locator('.dash-pw[placeholder="e.g. Sam"]').first();
ok(await nameInput.isVisible().catch(() => false), "Personal information holds the golf display name editor");
await nameInput.fill("Sammy"); await pg.getByRole("button", { name: /^Save$/ }).first().click(); await pg.waitForTimeout(700);
const acctNow = await pg.evaluate(() => { try { return JSON.parse(localStorage.getItem("gs:account") || "{}"); } catch { return {}; } });
ok(acctNow.name === "Sammy" && acctNow.username === "samacct", "editing the display name saves it and leaves the username unchanged");
await pg.screenshot({ path: join(SHOTS, "02_personal_info.png") }).catch(() => {});

// Back to landing (header back), then Security & devices.
await pg.locator(".dash-head .backbtn").first().click(); await pg.waitForTimeout(300);
ok(await pg.locator(".acct-list").first().isVisible().catch(() => false), "the header back returns to the account landing");
await pg.locator(".acct-list .pf-link", { hasText: "Security & devices" }).click(); await pg.waitForTimeout(400);
ok(await pg.getByText(/link code/i).first().isVisible().catch(() => false), "Security & devices holds device-linking");
ok(await pg.getByText(/Sign out of this device/i).first().isVisible().catch(() => false), "Security & devices holds sign out");
await pg.locator(".dash-head .backbtn").first().click(); await pg.waitForTimeout(300);

// Handicap destination.
await pg.locator(".acct-list .pf-link", { hasText: "Handicap" }).click(); await pg.waitForTimeout(400);
ok(await pg.getByText(/handicap index/i).first().isVisible().catch(() => false), "Handicap destination shows the handicap index");
// Starting index: a reveal button opens the validated input (same pattern as Stats), then Save persists.
await pg.getByRole("button", { name: /enter your index|update index/i }).first().click().catch(() => {});
await pg.waitForTimeout(250);
const seedIn = pg.locator('.pf-coderow input[inputmode="decimal"]').first();
ok(await seedIn.isVisible().catch(() => false), "Handicap destination lets you set a starting index");
// A blank/invalid entry must NOT silently save a 0 — it shows a validation error instead.
await seedIn.fill(""); await pg.getByRole("button", { name: /^save$/i }).first().click().catch(() => {}); await pg.waitForTimeout(250);
ok(await pg.getByText(/enter your index/i).first().isVisible().catch(() => false), "blank starting index is rejected (never a silent 0)");
await seedIn.fill("12.4"); await pg.getByRole("button", { name: /^save$/i }).first().click().catch(() => {}); await pg.waitForTimeout(400);
ok(await pg.getByText(/entered\s+12\.4/i).first().isVisible().catch(() => false), "a valid starting index saves and shows as entered");
// Removal: a Remove control appears once a seed exists, asks to confirm, then clears the seed (never a silent 0).
await pg.getByRole("button", { name: /^remove$/i }).first().click().catch(() => {}); await pg.waitForTimeout(200);
ok(await pg.getByText(/remove your starting index\?/i).first().isVisible().catch(() => false), "Remove asks for confirmation before clearing the starting index");
await pg.getByRole("button", { name: /^keep$/i }).first().click().catch(() => {}); await pg.waitForTimeout(200);
ok(await pg.getByText(/entered\s+12\.4/i).first().isVisible().catch(() => false), "declining the confirm keeps the starting index intact");
await pg.getByRole("button", { name: /^remove$/i }).first().click().catch(() => {}); await pg.waitForTimeout(200);
await pg.locator(".pf-coderow button", { hasText: /^Remove$/ }).first().click().catch(() => {}); await pg.waitForTimeout(500);
ok(await pg.getByText(/no starting index set/i).first().isVisible().catch(() => false), "confirming Remove clears the starting index back to none");
await pg.locator(".dash-head .backbtn").first().click(); await pg.waitForTimeout(300);

// ---- Friends is its OWN destination ----
// P13 (owner: "I do not see Friends in the menu"): Friends is an entry of the golfer menu again, under My golf. It had
// been moved into Settings when the menu was reduced; the owner's Package 13 asks for it in the menu.
await pg.goto(`${base}/#/`, { waitUntil: "load", timeout: 20000 }); await pg.waitForTimeout(800);
await pg.locator(".gs-topbar-btn").first().click(); await pg.waitForTimeout(300);
await pg.locator(".drawer-nav button", { hasText: "Friends" }).first().waitFor();
ok(await pg.locator(".drawer-nav button", { hasText: "Friends" }).count() === 1, "the menu has one Friends destination");
await pg.locator(".drawer-nav button", { hasText: "Friends" }).first().click(); await pg.waitForTimeout(700);
ok(/#\/friends/.test(pg.url()), `Friends opens its own route (${pg.url().split("#")[1] || ""})`);
// P14-B: the search box adds a friend; the code is behind the gear.
ok(await pg.locator('[data-testid="fr-search"]').isVisible().catch(() => false), "the Friends page lets you add a friend: one search box");
await pg.locator('[data-testid="fr-gear"]').click();
ok(await pg.getByText("Your friend code").first().waitFor({ timeout: 5000 }).then(() => true, () => false), "Friend settings shows your friend code");
await pg.screenshot({ path: join(SHOTS, "03_friends.png") }).catch(() => {});

await browser.close();
await mf.dispose(); server.close();
console.log(`\nAccount + Friends UX: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
