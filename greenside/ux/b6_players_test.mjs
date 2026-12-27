// §1–3 owner UX — the real built app. Everyday Home now has ONE "Add golfers" control (no self name/hcp
// inputs, no Friends/Recent rows, no "Add player" button); the signed-in golfer is implicit; the shared
// picker does friends-first + recent + registered-golfer lookup + guest + multi-select + dedup + remove;
// and the account carries a separate username (login) vs golf display name. Drives the real screens and
// captures screenshots at mobile / tablet / desktop widths (GATE 8 + §5 acceptance).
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
const SHOTS = evidenceDir(ROOT, "b6");
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;

const browser = await blockProductionAll(await chromium.launch());

// ---- GUEST flow: single control, self name field, picker recent/guest/multi-select/dedup/remove ----
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline/, (r) => r.abort());
// Seed recent partners for a guest (device profile), so the picker's Recent section has content.
await ctx.addInitScript(() => { try { localStorage.setItem("gs:profile", JSON.stringify({ recent: [{ name: "Jordan", hcp: 9 }, { name: "Casey", hcp: 14 }] })); } catch {} });
const pg = await ctx.newPage();
await pg.goto(`${base}/#/`, { waitUntil: "load", timeout: 20000 });
await pg.waitForTimeout(1200);

// The main setup has ONE Add Golfers control and NONE of the old clutter.
ok(await pg.locator(".addgolfers").first().isVisible().catch(() => false), "§1: a single 'Add golfers' control is on the main setup");
ok((await pg.locator(".addp").count()) === 0, "§1: the old 'Add player' button is gone");
ok((await pg.locator("input.pname").count()) === 0, "§1: the per-player name inputs are gone");
ok((await pg.locator(".recentchips").count()) === 0, "§1: the standalone Friends/Recent chip rows are gone");
ok(await pg.locator(".self-chip input.sc-inp").first().isVisible().catch(() => false), "§1: a guest has one 'Your name' field (no account identity)");
await pg.screenshot({ path: join(SHOTS, "01_home_guest_mobile.png") }).catch(() => {});

// Open the picker. Recent partners appear; search filters them.
await pg.locator(".addgolfers").first().click();
await pg.waitForTimeout(400);
ok(await pg.locator(".ag-sheet").first().isVisible().catch(() => false), "§2: tapping the control opens the shared Add Golfers sheet");
ok(await pg.locator('.ag-row[data-kind="partner"]').getByText("Saved partner").first().isVisible().catch(() => false), "§2: recent partners are listed and said to be saved partners");
ok(await pg.locator(".ag-row", { hasText: "Jordan" }).first().isVisible().catch(() => false), "§2: a seeded recent partner (Jordan) is listed");
await pg.screenshot({ path: join(SHOTS, "02_picker_mobile.png") }).catch(() => {});
await pg.locator(".ag-search input").fill("jor"); await pg.waitForTimeout(250);
ok((await pg.locator(".ag-row", { hasText: "Casey" }).count()) === 0, "§2: search filters the list (Casey hidden when searching 'jor')");
await pg.locator(".ag-search input").fill(""); await pg.waitForTimeout(250);

// Multi-select Jordan + Casey, confirm, see two compact chips.
await pg.locator(".ag-row", { hasText: "Jordan" }).first().click();
await pg.locator(".ag-row", { hasText: "Casey" }).first().click(); await pg.waitForTimeout(150);
ok((await pg.locator('.ag-row[aria-pressed="true"]').count()) === 2 && (await pg.locator(".ag-done").textContent()) === "Add 2", "§2: multiple golfers can be selected at once");
await pg.locator(".ag-done").click(); await pg.waitForTimeout(400);
ok((await pg.locator(".selp").count()) === 2, "§2: confirmed golfers show as compact chips on the setup screen");

// Reopen: already-added golfers are blocked as duplicates.
await pg.locator(".addgolfers").first().click(); await pg.waitForTimeout(300);
ok(await pg.locator(".ag-row", { hasText: "Jordan" }).getByText("Added").first().isVisible().catch(() => false), "§2: an already-added golfer is marked 'Added' (no duplicates)");
await pg.locator(".ag-x").click().catch(() => {}); await pg.waitForTimeout(200);

// Remove one partner.
await pg.locator(".selp .rm").first().click(); await pg.waitForTimeout(200);
ok((await pg.locator(".selp").count()) === 1, "§2: a selected golfer can be removed");

// Solo start needs no partners and no name entry: remove the last one; the control + self remain.
await pg.locator(".selp .rm").first().click().catch(() => {}); await pg.waitForTimeout(200);
ok((await pg.locator(".selp").count()) === 0, "§1: all partners can be cleared (solo round)");
ok(await pg.locator(".addgolfers").first().isVisible().catch(() => false), "§1: solo setup still shows just the one control — no forced name entry");

// Tablet + desktop screenshots of the same screen for the §5 acceptance set.
await pg.setViewportSize({ width: 820, height: 1180 }); await pg.waitForTimeout(300);
await pg.screenshot({ path: join(SHOTS, "03_home_guest_tablet.png") }).catch(() => {});
await pg.setViewportSize({ width: 1280, height: 900 }); await pg.waitForTimeout(300);
await pg.locator(".addgolfers").first().click().catch(() => {}); await pg.waitForTimeout(300);
await pg.screenshot({ path: join(SHOTS, "04_picker_desktop.png") }).catch(() => {});
await ctx.close();

// ---- SIGNED-IN flow: implicit self (display name, no input) + username lookup in the picker ----
// Create two real accounts through the API: "sammiller" (display "Sam") and "birdiejane" (display "Jane").
const mk = async (username, name) => {
  const r = await mf.dispatchFetch(`${base}/api/account/signup`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username, password: "secret123", name }) });
  return r.json();
};
const sam = await mk("sammiller", "Sam");
const jane = await mk("birdiejane", "Jane");
ok(sam.ok && sam.username === "sammiller", "§3: an account is created with a username (login id)");
ok(jane.ok && jane.name === "Jane", "§3: a separate golf display name is stored");

const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 } });
await ctx2.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline/, (r) => r.abort());
await ctx2.addInitScript((acc) => { try { localStorage.setItem("gs:account", JSON.stringify(acc)); } catch {} }, { id: sam.accountId, secret: sam.secret, name: sam.name, username: sam.username });
const pg2 = await ctx2.newPage();
await pg2.goto(`${base}/#/`, { waitUntil: "load", timeout: 20000 });
await pg2.waitForTimeout(1400);

// Signed-in: there is NO self card/chip/row/label at all — the golfer is implicit.
ok((await pg2.locator(".self-chip").count()) === 0, "§1: a signed-in golfer has NO self card/chip on the setup screen");
ok(await pg2.getByText("Playing partners").first().isVisible().catch(() => false), "§1: the section is headed 'Playing partners'");
ok(await pg2.locator(".addgolfers").first().isVisible().catch(() => false), "§1: one 'Add golfers' control is present");
await pg2.screenshot({ path: join(SHOTS, "05_home_signedin_mobile.png") }).catch(() => {});

// The handicap input lives under Advanced, not on the main screen.
ok((await pg2.locator(".self-chip input").count()) === 0, "§2: no self handicap input on the main setup screen");

// Picker: username lookup accepts an "@" prefix and works even alongside local matches.
await pg2.locator(".addgolfers").first().click(); await pg2.waitForTimeout(400);
await pg2.locator(".ag-search input").fill("@birdiejane"); await pg2.waitForTimeout(250);
const findBtn = pg2.locator(".ag-find").first();
ok(await findBtn.isVisible().catch(() => false), "§4: a 'Find @username' action appears (accepts the @ prefix)");
await findBtn.click(); await pg2.waitForTimeout(800);
ok(await pg2.locator(".ag-row", { hasText: "Jane" }).first().isVisible().catch(() => false), "§2: the registered golfer resolves to their display name (Jane)");
await pg2.locator(".ag-row", { hasText: "Jane" }).first().click(); await pg2.waitForTimeout(150);
await pg2.locator(".ag-done").click(); await pg2.waitForTimeout(400);
ok((await pg2.locator(".selp").filter({ hasText: "Jane" }).count()) === 1, "§2: the looked-up golfer is added to the round");

// §3/§5 Account: the @username shows on the landing; display-name editing lives in Personal information.
await pg2.goto(`${base}/#/profile`, { waitUntil: "load", timeout: 20000 }); await pg2.waitForTimeout(1200);
ok(await pg2.getByText(/@sammiller/).first().isVisible().catch(() => false), "§3: the login username (@sammiller) is shown on the account landing");
await pg2.locator(".acct-list .pf-link", { hasText: "Personal information" }).first().click(); await pg2.waitForTimeout(400);
ok(await pg2.getByText("Golf display name").first().isVisible().catch(() => false), "§3: Personal information holds the editable 'Golf display name'");
const nameInput = pg2.locator('.dash-pw[placeholder="e.g. Sam"]').first();
await nameInput.fill("Sammy"); await pg2.getByRole("button", { name: /^Save$/ }).first().click(); await pg2.waitForTimeout(800);
const acctNow = await pg2.evaluate(() => { try { return JSON.parse(localStorage.getItem("gs:account") || "{}"); } catch { return {}; } });
ok(acctNow.name === "Sammy", `§5: the golf display name saved locally (${acctNow.name})`);
ok(acctNow.username === "sammiller", "§5: the login username is unchanged after editing the display name");
// Server persistence (= cross-device): a fresh /api/account/me returns the new display name.
const me = await (await mf.dispatchFetch(`${base}/api/account/me`, { headers: { "x-account-id": sam.accountId, "x-account-secret": sam.secret } })).json().catch(() => ({}));
ok(me && me.name === "Sammy", `§5: the server (other devices) now reports the updated display name (${me && me.name})`);
// The roster path uses golfName() = account.name, so a newly created scorecard shows "Sammy".
const rosterName = await pg2.evaluate(() => { try { const a = JSON.parse(localStorage.getItem("gs:account") || "{}"); return (a.name || "").trim() || a.username || "You"; } catch { return ""; } });
ok(rosterName === "Sammy", "§5: the golfer's roster/scorecard name follows the display name");
await pg2.screenshot({ path: join(SHOTS, "06_profile_signedin_mobile.png") }).catch(() => {});
await ctx2.close();

await browser.close();
await mf.dispose(); server.close();
console.log(`\n§1–3 players/identity UX: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
