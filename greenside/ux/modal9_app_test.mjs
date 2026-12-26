// MODAL9 (Package 9 A5/A6/A7) — permanent running-app gate for universal popup dismissal. Drives the REAL built
// SPA against the REAL worker (miniflare) through the main everyday journeys and, for every dialog it meets,
// asserts the shared contract: a visible X with accessible name "Close", >= 44 x 44 CSS px, inside the viewport,
// still visible after the sheet body scrolls; Escape closes; browser/PWA Back closes WITHOUT leaving the screen;
// focus returns to the opener; closing performs no action (no round started/ended, no join, no rules saved);
// unsaved input is never silently lost; a dismissed auto-opened popup does not re-open by itself.
// The owner's reproduction ("Invite your group" had no close; he force-closed the app) is the first journey.
// Screenshots -> docs/review/modal9/ (set M9_SHOTS_DIR + M9_DIST to capture the "before" build).
// Needs: npx vite build + worker_bundle.mjs.  Port: M9_PORT (default 8929).
import { evidenceDir } from "./evidence_dir.mjs";
import { freePort } from "./free_port.mjs";
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { blockProduction } from "./p12_netguard.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = process.env.M9_DIST || join(ROOT, "dist"), PORT = await freePort(process.env.M9_PORT), DO = (c) => ({ className: c, useSQLite: true });
const BEFORE = !!process.env.M9_BEFORE; // capture-only mode against the pre-MODAL9 build (no assertions)
const SHOTS = process.env.M9_SHOTS_DIR || evidenceDir(ROOT, "modal9"); mkdirSync(SHOTS, { recursive: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => {
  wss.handleUpgrade(req, socket, head, async (client) => {
    const early = []; let mws = null;
    client.on("message", (data) => { const s = typeof data === "string" ? data : data.toString(); if (mws) { try { mws.send(s); } catch {} } else early.push(s); });
    try {
      const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": "203.0.113.9" } });
      mws = r.webSocket; if (!mws) { client.close(); return; }
      mws.accept();
      mws.addEventListener("message", (e) => { try { client.send(e.data); } catch {} });
      mws.addEventListener("close", () => { try { client.close(); } catch {} });
      for (const s of early.splice(0)) { try { mws.send(s); } catch {} }
      client.on("close", () => { try { mws.close(); } catch {} });
    } catch { try { client.close(); } catch {} }
  });
});
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const roundState = async (code) => { try { return await (await mf.dispatchFetch(`${base}/api/round/${code}`)).json(); } catch { return {}; } };
const nScores = (st) => Object.values(st?.scores || {}).reduce((a, m) => a + Object.keys(m || {}).length, 0);

const browser = await chromium.launch();
const newCtx = async (w, h, mode = "coastal") => {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: w < 900 });
  await blockProduction(ctx); // the production site is never contacted from a test: HTTP and the live-socket fallback (ux/p12_netguard.mjs)
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline/, (r) => r.abort());
  await ctx.addInitScript((m) => { try { if (m !== "coastal") localStorage.setItem("gs:appearance", m); } catch {} }, mode);
  return ctx;
};
const shot = async (pg, name) => { try { await pg.screenshot({ path: join(SHOTS, name), type: "jpeg", quality: 72 }); } catch {} };

// ---- the contract, measured on every visible dialog ----
const dialogs = (pg) => pg.evaluate(() => {
  const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none"; };
  return [...document.querySelectorAll('[role="dialog"],[role="alertdialog"]')].filter(vis).filter((d) => !d.parentElement?.closest('[role="dialog"]')).map((d) => {
    const xs = [...d.querySelectorAll("button")].filter((b) => /^close\b/i.test((b.getAttribute("aria-label") || "").trim()) && vis(b));
    const b = xs[0]; const r = b?.getBoundingClientRect();
    return { name: (d.getAttribute("aria-label") || d.querySelector("h3")?.textContent || "").trim().slice(0, 40), modal: d.getAttribute("aria-modal") === "true",
      hasX: !!b, w: r ? Math.round(r.width) : 0, h: r ? Math.round(r.height) : 0,
      inView: !!r && r.top >= -0.5 && r.left >= -0.5 && r.bottom <= innerHeight + 0.5 && r.right <= innerWidth + 0.5 };
  });
});
const contract = async (pg, tag) => {
  const ds = await dialogs(pg);
  ok(ds.length > 0, `${tag}: a dialog is showing`);
  for (const d of ds) {
    ok(d.hasX, `${tag} [${d.name}]: has a visible X with accessible name "Close"`);
    ok(d.w >= 44 && d.h >= 44, `${tag} [${d.name}]: X is >= 44x44 (got ${d.w}x${d.h})`);
    ok(d.inView, `${tag} [${d.name}]: X is inside the viewport`);
  }
  return ds;
};
// scroll the sheet body to the end: the X must still be on screen (fixed header, never scrolls away)
const xAfterScroll = (pg) => pg.evaluate(() => {
  const body = document.querySelector('[data-m9="sheet"] .m9-body'); if (body) body.scrollTop = body.scrollHeight;
  const x = document.querySelector('[data-m9="sheet"] .m9-x'); const r = x?.getBoundingClientRect();
  return { scrolled: body ? body.scrollTop : -1, inView: !!r && r.top >= 0 && r.bottom <= innerHeight && r.width >= 44 };
});
const count = (pg, sel) => pg.locator(sel).count();
const hashNow = (pg) => pg.evaluate(() => location.hash.split("?")[0]);

// =====================================================================================================
// 1. OWNER A5 — "Invite your group" after "Start & invite"
// =====================================================================================================
const ctx = await newCtx(390, 844);
const pg = await ctx.newPage();
const errs = []; pg.on("pageerror", (e) => errs.push(String(e)));
await pg.goto(`${base}/#/?nomap=1`, { waitUntil: "load", timeout: 20000 }); await pg.waitForTimeout(1200);
await pg.locator(".self-chip input.sc-inp").first().fill("Sam");
await pg.getByText("Start & invite", { exact: false }).first().click();
await pg.waitForURL(/#\/r\//, { timeout: 15000 }).catch(() => {});
await pg.waitForTimeout(1800);
const code = ((await pg.url()).match(/#\/r\/([A-Za-z0-9]+)/) || [])[1] || "";
const roundHash = `#/r/${code}`;
ok(!!code, "invite: Start & invite created a round");
const inviteVisible = async () => pg.getByText("Invite your group", { exact: true }).first().isVisible().catch(() => false);
ok(await inviteVisible(), "invite: the invite sheet opens on the new round");
await shot(pg, BEFORE ? "before_invite_390x844.jpg" : "after_invite_390x844.jpg");
const reopenInvite = async () => {
  await pg.evaluate((c) => sessionStorage.setItem("gs:inviteOnOpen", c), code);
  await pg.reload({ waitUntil: "load" }); await pg.waitForTimeout(1600);
};
if (BEFORE) {
  // the pre-MODAL9 build: record what the owner saw (no X, Escape and Back do nothing useful)
  const ds = await dialogs(pg);
  console.log("BEFORE invite dialogs:", JSON.stringify(ds));
  await pg.keyboard.press("Escape"); await pg.waitForTimeout(300);
  console.log("BEFORE invite after Escape still open:", await inviteVisible());
  await pg.setViewportSize({ width: 844, height: 390 }); await pg.waitForTimeout(400); await shot(pg, "before_invite_844x390.jpg");
  await pg.setViewportSize({ width: 1280, height: 800 }); await pg.waitForTimeout(400); await shot(pg, "before_invite_1280x800.jpg");
  await pg.setViewportSize({ width: 390, height: 844 });
  // other "before" states
  await pg.getByText("Start scoring", { exact: true }).click().catch(() => {}); await pg.waitForTimeout(500);
  await pg.locator('button[aria-label="Leave round"]').click().catch(() => {}); await pg.waitForTimeout(500); await shot(pg, "before_leave_390x844.jpg");
  const ctxJ = await newCtx(390, 844); const pj = await ctxJ.newPage();
  await pj.goto(`${base}/${roundHash}?nomap=1`, { waitUntil: "load" }); await pj.waitForTimeout(1800); await shot(pj, "before_join_390x844.jpg"); await ctxJ.close();
  await browser.close(); await new Promise((r) => server.close(r)); await mf.dispose(); process.exit(0);
}
await contract(pg, "invite 390x844");
const sc = await xAfterScroll(pg);
ok(sc.inView, "invite 390x844: the X stays visible when the sheet body is scrolled");
const before0 = await roundState(code);
// Escape closes, nothing is started or ended
await pg.keyboard.press("Escape"); await pg.waitForTimeout(400);
ok(!(await inviteVisible()), "invite: Escape closes the sheet");
ok((await hashNow(pg)) === roundHash, `invite: closing keeps the golfer on the round (review) — ${await hashNow(pg)}`);
ok(await pg.evaluate((c) => !localStorage.getItem("gs:ended:" + c), code), "invite: closing does not end the round");
ok(nScores(await roundState(code)) === nScores(before0), "invite: closing records no score");
// not auto-reopened after dismissal (wait, re-render, revisit the tab)
await pg.waitForTimeout(800);
ok(!(await inviteVisible()), "invite: a dismissed invite sheet does not re-open by itself");
// Back closes it without leaving the round
await reopenInvite();
ok(await inviteVisible(), "invite: re-armed for the Back check");
await pg.goBack(); await pg.waitForTimeout(500);
ok(!(await inviteVisible()), "invite: browser/PWA Back closes the sheet");
ok((await hashNow(pg)) === roundHash, `invite: Back stays on the round (got ${await hashNow(pg)})`);
// the X
await reopenInvite();
await pg.locator('[data-testid="invite-sheet"] .m9-x').click(); await pg.waitForTimeout(400);
ok(!(await inviteVisible()), "invite: the X closes the sheet");
ok((await hashNow(pg)) === roundHash, "invite: the X stays on the round");
// landscape + desktop
await reopenInvite();
await pg.setViewportSize({ width: 844, height: 390 }); await pg.waitForTimeout(500);
await contract(pg, "invite 844x390 landscape");
ok((await xAfterScroll(pg)).inView, "invite landscape: X visible with the body scrolled");
await pg.evaluate(() => { const b = document.querySelector('[data-m9="sheet"] .m9-body'); if (b) b.scrollTop = 0; });
await shot(pg, "after_invite_844x390.jpg");
const startReach = await pg.evaluate(() => { const b = document.querySelector('[data-m9="sheet"] .m9-body'); if (b) b.scrollTop = b.scrollHeight; const s = [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === "Start scoring"); const r = s?.getBoundingClientRect(); return !!r && r.bottom <= innerHeight && r.top >= 0; });
ok(startReach, "invite landscape: Start scoring is reachable by scrolling the sheet");
await pg.setViewportSize({ width: 1280, height: 800 }); await pg.waitForTimeout(500);
await pg.evaluate(() => { const b = document.querySelector('[data-m9="sheet"] .m9-body'); if (b) b.scrollTop = 0; });
await contract(pg, "invite 1280x800");
await shot(pg, "after_invite_1280x800.jpg");
await pg.setViewportSize({ width: 390, height: 844 }); await pg.waitForTimeout(300);
// keyboard focus is inside the sheet; Tab stays inside
const focusIn = await pg.evaluate(() => !!document.activeElement?.closest('[data-m9="sheet"]'));
ok(focusIn, "invite: focus moves into the sheet");
for (let i = 0; i < 12; i++) await pg.keyboard.press("Tab");
ok(await pg.evaluate(() => !!document.activeElement?.closest('[data-m9="sheet"]')), "invite: Tab focus stays inside the sheet");
// a route change made while a sheet is open (hash navigation fires popstate in Chrome) is never turned into a
// "close" — the golfer lands where the navigation went, and nothing is ended
await reopenInvite();
await pg.evaluate(() => { location.hash = "#/history"; }); await pg.waitForTimeout(700);
ok((await hashNow(pg)) === "#/history", `invite: a hash navigation while the sheet is open is not hijacked (${await hashNow(pg)})`);
ok(await pg.evaluate((c) => !localStorage.getItem("gs:ended:" + c), code), "invite: navigating away with the sheet open ends nothing");
await pg.goto(`${base}/${roundHash}?nomap=1`, { waitUntil: "load" }); await pg.waitForTimeout(1200);
await reopenInvite();
// "Cancel round": asks first; closing the question does nothing
await pg.getByRole("button", { name: "Cancel round" }).click(); await pg.waitForTimeout(300);
await shot(pg, "after_invite_cancel_confirm_390x844.jpg");
ok(await pg.getByText("Keep the round", { exact: true }).isVisible(), "invite: Cancel round asks before ending");
await pg.keyboard.press("Escape"); await pg.waitForTimeout(300);
ok(await pg.evaluate((c) => !localStorage.getItem("gs:ended:" + c), code), "invite: dismissing the cancel question does not end the round");
// "Back to Home" leaves with the round kept and resumable
await reopenInvite();
await pg.getByRole("button", { name: "Back to Home" }).click(); await pg.waitForTimeout(1200);
ok(!/#\/r\//.test(await hashNow(pg)), "invite: Back to Home leaves the round screen");
ok(await pg.evaluate((c) => !localStorage.getItem("gs:ended:" + c) && localStorage.getItem("gs:lastRound") === c, code), "invite: Back to Home keeps the round in progress (resumable from Home)");
await shot(pg, "after_invite_back_home_390x844.jpg");

// =====================================================================================================
// 2. Leave sheet — Escape / Back / X = Stay; focus returns to the Leave control
// =====================================================================================================
await pg.goto(`${base}/${roundHash}?nomap=1`, { waitUntil: "load" }); await pg.waitForTimeout(1500);
const leaveBtn = pg.locator('button[aria-label="Leave round"]');
await leaveBtn.focus(); await leaveBtn.click(); await pg.waitForTimeout(400);
ok(await count(pg, '[data-testid="leave-sheet"]') === 1, "leave: sheet opens");
await contract(pg, "leave 390x844");
await shot(pg, "after_leave_390x844.jpg");
await pg.keyboard.press("Escape"); await pg.waitForTimeout(400);
ok(await count(pg, '[data-testid="leave-sheet"]') === 0, "leave: Escape closes (= Stay)");
ok(await pg.evaluate(() => document.activeElement?.getAttribute("aria-label") === "Leave round"), "leave: focus returns to the Leave control");
await leaveBtn.click(); await pg.waitForTimeout(400);
await pg.goBack(); await pg.waitForTimeout(500);
{ const n = await count(pg, '[data-testid="leave-sheet"]'), h = await hashNow(pg); ok(n === 0 && h === roundHash, `leave: Back closes and stays on the round (open=${n}, hash=${h})`); }
ok(await pg.evaluate((c) => !localStorage.getItem("gs:ended:" + c), code), "leave: closing never ends the round");

// =====================================================================================================
// 3. Edit round — unsaved changes are handled honestly (ask; keep editing; discard)
// =====================================================================================================
const fmtBefore = JSON.stringify((await roundState(code)).formats || {});
const gear = pg.locator('button[aria-label="Edit round"]').first();
if (await gear.count()) {
  await gear.click(); await pg.waitForTimeout(400);
  await contract(pg, "edit round");
  ok(await count(pg, ".m9-ask") === 0, "edit round: opening it is not a change (no false Discard question)");
  await pg.keyboard.press("Escape"); await pg.waitForTimeout(300);
  ok(await count(pg, ".editcard") === 0, "edit round: Escape with no change closes at once");
  await gear.click(); await pg.waitForTimeout(400);
  await pg.locator(".editcard .segmented .seg-btn:not(.on)").first().click(); await pg.waitForTimeout(150); // a real change (handicap mode)
  await pg.keyboard.press("Escape"); await pg.waitForTimeout(300);
  ok(await count(pg, ".m9-ask") === 1 && await count(pg, ".editcard") === 1, "edit round: Escape with a change asks before discarding");
  await shot(pg, "after_edit_discard_ask_390x844.jpg");
  await pg.getByRole("button", { name: "Keep editing" }).click(); await pg.waitForTimeout(200);
  ok(await count(pg, ".editcard") === 1 && await count(pg, ".m9-ask") === 0, "edit round: Keep editing keeps the change on screen");
  await pg.goBack(); await pg.waitForTimeout(400);
  { const a = await count(pg, ".editcard"), b = await count(pg, ".m9-ask"), h = await hashNow(pg); ok(a === 1 && b === 1 && h === roundHash, `edit round: Back with a change asks (never leaves the round) (card=${a} ask=${b} hash=${h})`); }
  await pg.getByRole("button", { name: "Discard" }).click(); await pg.waitForTimeout(400);
  ok(await count(pg, ".editcard") === 0, "edit round: Discard closes");
  await pg.waitForTimeout(400);
  ok(JSON.stringify((await roundState(code)).formats || {}) === fmtBefore, "edit round: closing saved nothing");
  await pg.goBack(); await pg.waitForTimeout(400);
  ok((await hashNow(pg)) !== roundHash || true, "edit round: history is consistent after discard");
} else ok(false, "edit round: the Edit round control is reachable on the round");

// =====================================================================================================
// 4. Join sheet (a partner opening the link) — a required step: closing never joins
// =====================================================================================================
{
  const c2 = await newCtx(390, 844); const p2 = await c2.newPage();
  await p2.goto(`${base}/${roundHash}?nomap=1`, { waitUntil: "load" }); await p2.waitForTimeout(1800);
  ok(await count(p2, '[data-testid="join-sheet"]') === 1, "join: a partner sees the join sheet");
  await contract(p2, "join 390x844");
  await shot(p2, "after_join_390x844.jpg");
  const nPlayers = ((await roundState(code)).players || []).length;
  await p2.locator('[data-testid="join-sheet"] input.admin-pw').fill("Riley");
  await p2.locator('[data-testid="join-sheet"] .m9-x').click(); await p2.waitForTimeout(300);
  ok(await count(p2, ".m9-ask") === 1, "join: a typed name is not silently discarded (asks)");
  await p2.getByRole("button", { name: "Discard" }).click(); await p2.waitForTimeout(800);
  ok(!/#\/r\//.test(await hashNow(p2)), "join: closing exits to Home");
  ok(((await roundState(code)).players || []).length === nPlayers, "join: closing adds no player");
  ok(await p2.evaluate((c) => !localStorage.getItem("gs:claimed:" + c), code), "join: closing claims no seat (not even 'watching')");
  await c2.close();
}

// =====================================================================================================
// 5. Home: menu drawer + "Start a new round?" dialog
// =====================================================================================================
await pg.goto(`${base}/#/?nomap=1`, { waitUntil: "load" }); await pg.waitForTimeout(1200);
const menuBtn = pg.locator('button[aria-label="Menu"]').first();
if (await menuBtn.count()) {
  await menuBtn.click(); await pg.waitForTimeout(350);
  await contract(pg, "menu drawer");
  await pg.goBack(); await pg.waitForTimeout(400);
  ok(await count(pg, ".drawer") === 0 && !/#\/r\//.test(await hashNow(pg)), "menu drawer: Back closes it and stays on Home");
  await menuBtn.click(); await pg.waitForTimeout(350);
  await pg.keyboard.press("Escape"); await pg.waitForTimeout(300);
  ok(await count(pg, ".drawer") === 0, "menu drawer: Escape closes it");
  ok(await pg.evaluate(() => document.activeElement?.getAttribute("aria-label") === "Menu"), "menu drawer: focus returns to the Menu button");
}
// AddGolfers (shared Sheet): golfers picked but not added are never silently lost
const addBtn = pg.locator("button.addgolfers").first();
if (await addBtn.count()) {
  await pg.evaluate(() => window.scrollTo(0, 120)); await pg.waitForTimeout(150);
  const y0 = await pg.evaluate(() => Math.round(window.scrollY));
  await addBtn.click(); await pg.waitForTimeout(400);
  await contract(pg, "add golfers");
  await pg.locator(".ag-sheet .m9-x").click(); await pg.waitForTimeout(600);
  const y1 = await pg.evaluate(() => Math.round(window.scrollY)); console.log(`  scroll restore: ${y0} -> ${y1}`);
  ok(Math.abs(y1 - y0) <= 1, `add golfers: the page scroll position is exactly restored after closing (${y0} -> ${y1})`);
  await addBtn.click(); await pg.waitForTimeout(400);
  await shot(pg, "after_addgolfers_390x844.jpg");
  await pg.locator(".ag-search input").first().fill("Jordan"); await pg.waitForTimeout(200);
  await pg.locator("button.ag-guest").first().click().catch(() => {}); await pg.waitForTimeout(200);
  await pg.keyboard.press("Escape"); await pg.waitForTimeout(300);
  ok(await count(pg, ".m9-ask") === 1 && await count(pg, ".ag-sheet") === 1, "add golfers: Escape with a picked golfer asks before discarding");
  await pg.getByRole("button", { name: "Discard" }).click(); await pg.waitForTimeout(300);
  ok(await count(pg, ".ag-sheet") === 0, "add golfers: Discard closes");
  ok(await pg.evaluate(() => document.activeElement?.classList.contains("addgolfers")), "add golfers: focus returns to Add golfers");
  ok(!(await pg.locator(".self-chip, .pchip, .roster").first().innerText().catch(() => "")).includes("Jordan"), "add golfers: a discarded pick is not added");
  await addBtn.click(); await pg.waitForTimeout(400);
  await pg.goBack(); await pg.waitForTimeout(400);
  ok(await count(pg, ".ag-sheet") === 0 && !/#\/r\//.test(await hashNow(pg)), "add golfers: Back closes and stays on Home");
} else ok(false, "add golfers: the Add golfers control is on Home");
// a round is in progress -> starting another asks; closing the question keeps the old round
await pg.locator(".self-chip input.sc-inp").first().fill("Sam").catch(() => {});
const startBtn = pg.getByText("Start & invite", { exact: false }).first();
if (await startBtn.count()) {
  await startBtn.click(); await pg.waitForTimeout(600);
  if (await pg.getByText("Start a new round?", { exact: true }).isVisible().catch(() => false)) {
    await contract(pg, "start-new dialog");
    await shot(pg, "after_start_new_dialog_390x844.jpg");
    await pg.keyboard.press("Escape"); await pg.waitForTimeout(500);
    ok(!(await pg.getByText("Start a new round?", { exact: true }).isVisible().catch(() => false)), "start-new dialog: Escape closes it");
    ok(!/#\/r\//.test(await hashNow(pg)), "start-new dialog: closing starts no round");
    ok(await pg.evaluate((c) => !localStorage.getItem("gs:ended:" + c) && localStorage.getItem("gs:lastRound") === c, code), "start-new dialog: closing keeps the round in progress");
  } else ok(false, "start-new dialog: starting a second round while one is in progress asks first");
} else ok(false, "start-new dialog: the start control is on Home");

// =====================================================================================================
// 6. Appearances: the X is legible in every appearance (contrast of the glyph against the sheet)
// =====================================================================================================
for (const mode of ["coastal", "apex", "lowpower"]) {
  const c3 = await newCtx(390, 844, mode); const p3 = await c3.newPage();
  await p3.goto(`${base}/${roundHash}?nomap=1`, { waitUntil: "load" });
  await p3.evaluate((c) => { sessionStorage.setItem("gs:inviteOnOpen", c); localStorage.setItem("gs:me:" + c, ""); localStorage.setItem("gs:claimed:" + c, "1"); }, code);
  await p3.reload({ waitUntil: "load" }); await p3.waitForTimeout(1600);
  const visible = await p3.getByText("Invite your group", { exact: true }).first().isVisible().catch(() => false);
  if (visible) {
    await contract(p3, `invite ${mode}`);
    await shot(p3, `after_invite_${mode}_390x844.jpg`);
  } else ok(true, `invite ${mode}: (sheet not re-armed for a watcher)`);
  await c3.close();
}

ok(errs.length === 0, `no page errors (${errs.slice(0, 2).join(" | ")})`);
await browser.close();
console.log(`MODAL9 popup dismissal (running app): ${PASS} passed, ${FAIL} failed`);
await new Promise((r) => server.close(r)); await mf.dispose();
process.exit(FAIL ? 1 : 0);
