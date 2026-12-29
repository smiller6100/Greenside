// P15 (item 9) — Pull to refresh in the RUNNING app (built SPA + real worker, real touch events, production blocked).
//   A  one pull from the top of a screen reads that screen's data once, without reloading the app, and new data shows
//   B  what must not refresh: a short or sideways pull, a list that is scrolled down, a field, an open dialog
//   C  what must survive: typed text, filters, a form being edited, a round's stored scores
//   D  offline and a failing server: said plainly, nothing on screen is lost, nothing is asked twice
//   E  keyboard and screen reader: the same action without a gesture
//   F  scoring and Hole View never refresh; Live Course does, and a club setting being typed is left alone
//      (a drag on the course map itself is checked in p15_live_app_test.mjs, where a mapped course is on screen)
// Run: npx vite build && (bundles) && node ux/p15_refresh_app_test.mjs
import { startApp, chromium, until } from "./wsg_harness.mjs";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
console.log("P15: pull to refresh (running app)");
const app = await startApp(await freePort(process.env.P15R_PORT)), { base, api } = app, T = (id) => `[data-testid="${id}"]`;
const ANA = await app.signup("ana_golf", "Ana Ruiz"), BEN = await app.signup("ben_golf", "Benedict Ross"), CAL = await app.signup("cal_golf", "Cal Moore");
const holes = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1 })), T0 = Date.parse("2026-06-14T15:00:00Z");
const past = (k, acc = ANA) => api("/api/account/round", acc, { code: "ANAR" + k, me: "p1", savedAt: T0 + k * 864e5, endedAt: T0 + k * 864e5, courseName: "Course " + String.fromCharCode(65 + k), course: holes, players: [{ id: "p1", name: "Ana", hcp: 10 }], scores: { p1: Object.fromEntries(holes.map((h) => [h.num, 5])) }, source: "casual", ...(k ? {} : { league: { code: "LEAG01" } }) }, "PUT");
for (let k = 0; k < 9; k++) await past(k);
const wait = (l) => l.waitFor({ timeout: 10000 });
const browser = await chromium.launch(), errors = [];
const device = async (acc, w = 390, h = 844, storage = {}) => {
  const ctx = await app.newCtx(browser, w, h, { acc, storage, extra: { hasTouch: true, isMobile: true } }), pg = await ctx.newPage(), cdp = await ctx.newCDPSession(pg), asked = []; ctx.setDefaultTimeout(8000);
  pg.on("pageerror", (e) => errors.push(e.message)); pg.on("request", (r) => { const u = new URL(r.url()); if (u.pathname.startsWith("/api")) asked.push(`${r.method()} ${u.pathname}`); });
  const go = async (hash) => { await pg.goto("about:blank"); await pg.goto(`${base}/${hash}`, { waitUntil: "load" }); await pg.evaluate(() => { window.__same = 1; }); };
  const touch = (type, x, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  /** A finger down at (x, y), moved by (dx, dy), lifted. */
  const drag = async (x, y, dx, dy, lift = true) => { await touch("touchStart", x, y); for (let i = 1; i <= 8; i++) await touch("touchMove", x + (dx * i) / 8, y + (dy * i) / 8); if (lift) await touch("touchEnd"); };
  const state = () => pg.locator(T("ptr")).getAttribute("data-state");
  const said = () => pg.locator(".ptr-say").textContent();
  const quiet = async () => { let n = -1; await until(async () => { const same = n === asked.length; n = asked.length; if (same) return true; await pg.waitForTimeout(350); return false; }, 6000); asked.length = 0; };
  const rest = () => until(async () => (await state()) === "" && !(await pg.locator(T("ptr")).getAttribute("data-on")), 5000);
  /** One full pull; the outcome it announced and what it asked the server for. */
  const pull = async (x = 195, y = 130, dy = 260) => { await rest(); asked.length = 0; await drag(x, y, 0, dy); let out = ""; await until(async () => { const s = await state(); if (s && s !== "busy") out = s; return !!out; }, 4000); await rest(); return { out, asked: [...asked] }; };
  return { ctx, pg, go, drag, touch, pull, state, said, quiet, rest, asked, q: (s, o) => pg.locator(s, o), same: () => pg.evaluate(() => window.__same === 1) };
};
const once = (list, path) => list.filter((x) => x === "GET " + path).length;

// ---- A. Friends: one pull, one read, no reload ----
const A = await device(ANA); await A.go("#/friends"); await A.q(T("fr-search")).waitFor(); await A.quiet();
await A.touch("touchStart", 195, 130); for (let i = 1; i <= 8; i++) await A.touch("touchMove", 195, 130 + i * 30);
ok((await A.q(T("ptr")).getAttribute("data-ready")) === "1" && (await A.q(T("ptr")).boundingBox()).height <= 60, "A: a small indicator follows the finger and shows when letting go will refresh"); ok(A.asked.length === 0, "A: nothing is asked before the finger lifts");
await api("/api/friends/request", CAL, { code: ANA.id }); await A.touch("touchEnd");
ok(await until(async () => /Cal Moore/.test(await A.q("body").innerText())), "A: the request that arrived meanwhile is on screen after one pull"); ok(once(A.asked, "/api/friends") === 1, `A: the list was read once (${A.asked.join(", ")})`); ok(await A.same(), "A: the app was not reloaded"); await A.rest();
{ await A.quiet(); await A.drag(195, 130, 0, 260); await A.drag(195, 130, 0, 260); await A.rest(); ok(once(A.asked, "/api/friends") === 1, `A: a second pull while one is running adds no second read (${once(A.asked, "/api/friends")})`); }

// ---- B. what is not a refresh ----
const none = async (what, f) => { await A.quiet(); await f(); await A.pg.waitForTimeout(350); ok((await A.state()) === "" && !A.asked.some((x) => x === "GET /api/friends"), `B: ${what} does not refresh (${A.asked.join(", ")})`); };
await none("a short pull", () => A.drag(195, 130, 0, 60)); await none("a sideways drag", () => A.drag(60, 130, 260, 90)); await none("a pull that is taken back up", async () => { await A.drag(195, 130, 0, 260, false); await A.touch("touchMove", 195, 140); await A.touch("touchEnd"); });
{ const b = await A.q(T("fr-search")).boundingBox(); await none("a drag that starts in the search field", () => A.drag(b.x + b.width / 2, b.y + b.height / 2, 0, 260)); }
await A.q(T("fr-gear")).click(); await A.q(T("fr-settings")).waitFor(); await none("a pull while a sheet is open", () => A.drag(195, 60, 0, 300)); await A.pg.keyboard.press("Escape");

// ---- C. History: scrolled content, filters; Friends and Profile: typed text ----
await A.q(T("fr-search")).fill("zz"); { const r = await A.pull(); ok(r.out === "done" && (await A.q(T("fr-search")).inputValue()) === "zz", `C: the search being typed is still there after a refresh (${r.out})`); }
const H = await device(ANA); await H.go("#/history"); await wait(H.q("text=Course I").first()); const chip = H.q(".hist-chip").nth(1); await chip.click(); const press = async () => H.pg.evaluate(() => [...document.querySelectorAll('.hist-chip[aria-pressed="true"]')].map((x) => x.textContent.trim()).join("|")); const was = await press();
await H.quiet(); { const r = await H.pull(); ok(r.out === "done" && (await press()) === was && was.length > 0, `C: the filter chosen in History stays (${was})`); }
await H.go("#/history"); await wait(H.q("text=Course I").first()); await past(9); await H.quiet(); { const r = await H.pull(); ok(r.out === "done" && (await until(async () => /Course J/.test(await H.q("body").innerText()))), `C: a round saved on another device arrives with one pull (${r.out}; ${r.asked.join(", ")})`); }
await H.pg.evaluate(() => window.scrollTo(0, 400)); await H.pg.waitForTimeout(150); { const y = await H.pg.evaluate(() => window.scrollY); await H.quiet(); await H.drag(195, 300, 0, 200); await H.pg.waitForTimeout(500); ok(y > 200 && (await H.state()) === "" && !H.asked.length && (await H.pg.evaluate(() => window.scrollY)) < y, `C: further down the page the same drag scrolls and refreshes nothing (${y})`); }

// ---- D. offline, and a server that fails ----
await H.pg.evaluate(() => window.scrollTo(0, 0)); await H.pg.waitForTimeout(200); await H.ctx.setOffline(true); { const r = await H.pull(); ok(r.out === "offline" && !r.asked.length && /Course J/.test(await H.q("body").innerText()), `D: offline it says so, asks nothing and keeps the list (${r.out}, ${r.asked.length})`); } await H.ctx.setOffline(false);
await A.q(T("fr-search")).fill(""); await A.ctx.route(/\/api\/friends$/, (r) => r.fulfill({ status: 503, body: "{}" })); { const r = await A.pull(); ok(r.out === "failed" && /Cal Moore/.test(await A.q("body").innerText()), `D: a failing server is said and the list stays (${r.out})`); } await A.ctx.unroute(/\/api\/friends$/);

// ---- E. without a gesture ----
await A.quiet(); { const k = A.q(T("refresh-key")); ok((await k.count()) === 1 && (await k.evaluate((e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.bottom <= 0 || s.opacity === "0" || r.width <= 1; })), "E: the Refresh control takes no room until it has focus");
  await k.focus(); await A.pg.waitForTimeout(200); const b = await k.boundingBox(); ok(b && b.y >= 0 && b.height >= 44 && b.x >= 0, `E: with focus it is a visible 44 px control (${JSON.stringify(b)})`); await A.pg.keyboard.press("Enter"); ok(await until(async () => (await A.said()) === "Up to date"), "E: Enter refreshes and the result is announced"); ok(once(A.asked, "/api/friends") === 1, "E: with one read"); await A.rest(); }

// ---- F. scoring, Hole View, Live Course ----
const r0 = await api("/api/round", ANA, { courseName: "Compass Golf Club", customCard: { reason: "test scorecard" }, teeName: "White", course: holes, formats: { net: true }, handicapMode: "full", players: [{ id: "p1", name: "Ana", hcp: 10 }] });
ok(!!r0.code, `F: a round is open (${JSON.stringify(r0).slice(0, 120)})`);
const R = await device(ANA, 390, 844, r0.code ? { ["gs:me:" + r0.code]: "p1", ["gs:claimed:" + r0.code]: "1", ["gs:creator:" + r0.code]: "1", ["gs:admin:" + r0.code]: r0.adminToken } : {}); await R.go("#/r/" + r0.code); await R.q("nav.tabs button").first().waitFor();
for (const name of ["Hole", "Scorecard"]) { const b = R.q(".oc-nav button", { hasText: name }); ok(await b.count() === 1, `F: ${name} is in the navigation`); await b.first().click(); await R.pg.waitForTimeout(500); await R.drag(195, 130, 0, 300); await R.pg.waitForTimeout(300); ok((await R.state()) === "" && (await R.q(T("refresh-key")).count()) === 0 && (await R.same()), `F: ${name}: a pull during a round does nothing`); }
{ const club = await api("/api/org/create", BEN, { name: "Harbor Club" }), id = club.orgId || club.org?.id || club.org?.orgId; ok(!!id, `F: a club (${JSON.stringify(club).slice(0, 120)})`);
  const L = await device(BEN); await L.go("#/org/live"); await wait(L.q(T("live-course"))); await L.quiet(); const board = `/api/org/${id}/board`;
  { const r = await L.pull(195, 90, 260); ok(r.out === "done" && once(r.asked, board) === 1 && once(r.asked, `/api/org/${id}/get`) === 1 && r.asked.length === 3, `F: Live Course reads the board, the club and its events once each (${r.out}; ${r.asked.join(", ")})`); }
  await L.go("#/org/settings"); const f = L.q('input[id^="pz-"]').first(); await f.waitFor({ timeout: 15000 }); await f.fill("77"); await L.pg.evaluate(() => window.scrollTo(0, 0)); { const r = await L.pull(195, 60, 260); ok(r.out === "done" && (await f.inputValue()) === "77", `F: a setting being typed is not overwritten (${r.out}, ${await f.inputValue()})`); } }
ok(!errors.length, `no script errors (${errors.slice(0, 2).join(" | ")})`);
console.log(`P15 pull to refresh: ${PASS} passed, ${FAIL} failed`);
await browser.close(); await app.stop(); process.exit(FAIL ? 1 : 0);
