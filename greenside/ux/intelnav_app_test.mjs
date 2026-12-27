// [INTEL-NAV] Running-app gate: golfer menu contents, legacy deep links, Course Management dashboards and parity of
// the clubhouse view across formats. Real worker (miniflare) + real built SPA (dist/) + Chromium.
// Seeds, through the real routes: a club outing (scored), a private outing shared by its organizer, a multi-round
// tournament (round 2 in its own object), a Ryder Cup shared by its commissioner, and an everyday round of the SAME
// Cup golfers shared by its signed-in host (must count once). Then, as golfer and as staff:
//   * the golfer menu is exactly Everyday golf, Ryder Cup, Tournaments, Leagues, History, Stats, My Bag, Settings
//     (no Outing dashboard / Clubhouse board / Course management for a non-member); members also get Course management;
//   * #/clubhouse and #/outing land inside Course Management; golfer links (#/r, #/tv display link, #/pace-share)
//     still work; a non-member landing on a dashboard link sees no club data;
//   * Live Course carries the unified summary (every format, counted once, measured vs score-entry vs estimate);
//   * the clubhouse board shows every format once, with no names or codes; contrast >= 4.5:1 for small text in all
//     three appearances; 44 px tap targets; no horizontal overflow at 320; render timings recorded.
// Build first (from greenside/):  npx vite build && npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
// Run:                            node ux/intelnav_app_test.mjs        (INTELNAV_PORT to change the port)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
import { evidenceDir } from "./evidence_dir.mjs";

const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.INTELNAV_PORT), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "intelnav"); mkdirSync(SHOTS, { recursive: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; res.setHeader("content-type", r.headers.get("content-type") || "application/json"); res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
// P10-A: leagues and Ryder Cups can only be created by a signed-in GS2 account (server-enforced).
const creatorAcct = async (name = "Creator") => { const d = await (await mf.dispatchFetch(base + "/api/account/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) })).json(); return { id: d.accountId, accountId: d.accountId, secret: d.secret, name }; };

const SUM = '[data-testid="lc-sum"]';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const signup = async (u, n) => J(await mf.dispatchFetch(`${base}/api/account/signup`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: u, password: "secret123", name: n }) }));
const H = (a) => ({ "x-account-id": a.accountId, "x-account-secret": a.secret, "content-type": "application/json" });
const post = async (p, a, b) => J(await mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: a ? H(a) : { "content-type": "application/json" }, body: JSON.stringify(b || {}) }));
const get = async (p, a) => J(await mf.dispatchFetch(`${base}${p}`, { headers: a ? H(a) : {} }));
async function sock(path) {
  const res = await mf.dispatchFetch(`${base}${path}`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; const inbox = []; ws.accept();
  ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  const waitFor = async (pred, ms = 3000) => { const t = Date.now(); while (Date.now() - t < ms) { const m = inbox.find(pred); if (m) return m; await sleep(15); } return null; };
  return { ws, inbox, waitFor, last: () => [...inbox].reverse().find((m) => m.type === "state")?.state };
}

// ---------------- seed ----------------
const owner = await signup("inavowner", "Sam");
const golfer = await signup("inavgolfer", "Gail");
const hal = await signup("inavhal", "Hal"), kim = await signup("inavkim", "Kim");
const orgId = (await post("/api/org/create", owner, { name: "Meadowbrook Golf Club" })).orgId;
await post(`/api/org/${orgId}/pace-settings`, owner, { acceptShared: true, targetMin18: 255 });
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 4, 5, 4, 4, 3, 4, 5];
const LAT = 43.0731, LNG = -89.4012;
const course = PARS.map((par, i) => ({ num: i + 1, par, si: i + 1 }));
const LOC = { courseName: "Meadowbrook", customCard: { reason: "test scorecard" }, lat: LAT, lng: LNG };
// club outing, one group scored through the real socket
const oc = (await post(`/api/org/${orgId}/outing`, owner, { name: "Member-Guest", ...LOC, course, players: [], formats: { gross: true }, handicapMode: "gross" })).code;
await post(`/api/org/${orgId}/outing/${oc}/schedule`, owner, { startsAt: Date.now() - 80 * 60000, tz: "America/Chicago" });
{ const s = await sock(`/api/round/${oc}/connect`); s.ws.send(JSON.stringify({ type: "addPlayer", id: "pAmy", name: "Amy Lee", hcp: 10, group: "1" })); const sess = await s.waitFor((m) => m.type === "session" && m.pid === "pAmy"); s.ws.send(JSON.stringify({ type: "identify", pid: "pAmy", sk: sess?.sk, rid: 1 })); await s.waitFor((m) => m.type === "identified"); for (let h = 1; h <= 4; h++) s.ws.send(JSON.stringify({ type: "score", playerId: "pAmy", hole: h, strokes: PARS[h - 1] })); await sleep(200); try { s.ws.close(); } catch { /* */ } }
// private outing shared by its organizer
const pv = await post("/api/round", null, { name: "Smith family outing", ...LOC, course, outing: true, groupCount: 1, players: [{ id: "v1", name: "Vera Smith", hcp: 9, group: "1" }] });
ok((await post(`/api/round/${pv.code}/pace-share`, null, { orgId, token: pv.adminToken })).ok, "organizer shares the private outing");
{ const s = await sock(`/api/round/${pv.code}/connect`); s.ws.send(JSON.stringify({ type: "identify", pid: "v1", token: pv.adminToken, rid: 1 })); await s.waitFor((m) => m.type === "identified" || m.type === "state"); for (let h = 1; h <= 3; h++) s.ws.send(JSON.stringify({ type: "score", playerId: "v1", hole: h, strokes: 4 })); await sleep(200); try { s.ws.close(); } catch { /* */ } }
// multi-round tournament (parent + round-2 object), registered as the club's tournament
const GR = await mf.getDurableObjectNamespace("GOLF_ROUND"), ORGNS = await mf.getDurableObjectNamespace("ORG");
const TP = "TPAR9", now = Date.now();
await GR.get(GR.idFromName(TP)).fetch("https://do/init", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: TP, name: "Club Championship", ...LOC, course, outing: true, tournament: true, tourRounds: 2, orgId, env: "prod", adminToken: "t".repeat(20), players: [{ id: "c1", name: "Cara Chu", hcp: 3, group: "1" }] }) });
await GR.get(GR.idFromName(TP + "R2")).fetch("https://do/init", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: TP + "R2", name: "Club Championship · Round 2", ...LOC, course, outing: true, tournament: true, tourParent: TP, tourRound: 2, orgId, env: "prod", adminToken: "u".repeat(20), players: [{ id: "c1", name: "Cara Chu", hcp: 3, group: "1" }] }) });
await ORGNS.get(ORGNS.idFromName(orgId)).fetch("https://do/event-add", { method: "POST", headers: { "x-actor": owner.accountId, "content-type": "application/json" }, body: JSON.stringify({ type: "tournament", code: TP, name: "Club Championship" }) });
{ const s = await sock(`/api/round/${TP}R2/connect`); s.ws.send(JSON.stringify({ type: "__test_prog", groups: { "1": { h: { "1": { s: now - 40 * 60000, c: now - 36 * 60000 }, "2": { s: now - 24 * 60000, c: now - 21 * 60000 } }, first: now - 40 * 60000, upd: now - 21 * 60000 } } })); await s.waitFor((m) => m.type === "__test_prog_ok"); try { s.ws.close(); } catch { /* */ } }
// Ryder Cup (account seats) shared by the commissioner + an everyday round of the same golfers shared by Hal
const cc = await post("/api/cup/create", await creatorAcct(), { name: "Members Cup", course: { customCard: { reason: "test scorecard" }, name: "Meadowbrook", lat: LAT, lng: LNG, holes: course }, roster: [{ id: "acct_" + hal.accountId, name: "Hal Hunt", hcp: 5, team: "A" }, { id: "acct_" + kim.accountId, name: "Kim Kerr", hcp: 6, team: "B" }] });
const cws = await sock(`/api/cup/${cc.code}/connect`); await sleep(120);
cws.ws.send(JSON.stringify({ type: "sessionAdd", token: cc.adminToken, name: "Singles", format: "singles" })); await sleep(150);
cws.ws.send(JSON.stringify({ type: "matchAdd", token: cc.adminToken, sessionId: cws.last()?.sessions?.[0]?.id, sideA: ["acct_" + hal.accountId], sideB: ["acct_" + kim.accountId] })); await sleep(150);
const mid = cws.last()?.matches?.[0]?.id;
await post(`/api/cup/${cc.code}/pace-share`, null, { orgId, token: cc.adminToken });
for (let i = 0; i < 3; i++) { cws.ws.send(JSON.stringify({ type: "score", token: cc.adminToken, matchId: mid, slot: "acct_" + hal.accountId, hole: i, value: 4, reqId: "a" + i })); cws.ws.send(JSON.stringify({ type: "score", token: cc.adminToken, matchId: mid, slot: "acct_" + kim.accountId, hole: i, value: 5, reqId: "b" + i })); }
await sleep(250);
const ev = await post("/api/round", null, { name: "Hal & Kim", ...LOC, course, players: [{ id: "p1", name: "Hal Hunt", hcp: 5 }, { id: "p2", name: "Kim Kerr", hcp: 6 }] });
ok((await post(`/api/round/${ev.code}/pace-share`, hal, { orgId, token: ev.adminToken })).ok, "Hal shares the everyday round signed in");
{ const s = await sock(`/api/round/${ev.code}/connect`); s.ws.send(JSON.stringify({ type: "identify", pid: "p1", token: ev.adminToken, rid: 1 })); await s.waitFor((m) => m.type === "identified" || m.type === "state"); for (let h = 1; h <= 3; h++) { s.ws.send(JSON.stringify({ type: "score", playerId: "p1", hole: h, strokes: 4 })); s.ws.send(JSON.stringify({ type: "score", playerId: "p2", hole: h, strokes: 5 })); } await sleep(200); /* [INTEL8] three aligned holes prove the Cup/everyday duplicate (one hole is only "uncertain") */ try { s.ws.close(); } catch { /* */ } }
const b0 = await get(`/api/org/${orgId}/board`, owner);
ok(b0.ok && b0.intel?.dedup?.groups === 1, `seeded field: the Cup / everyday overlap is folded once (${JSON.stringify(b0.intel?.dedup)})`);
const tvKey = (await post(`/api/org/${orgId}/tv-key`, owner, {})).key;

// ---------------- browser ----------------
const browser = await blockProductionAll(await chromium.launch());
const ctxFor = async (acc, width, height, mode = "coastal") => {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|maptiler|mapbox/, (r) => r.abort());
  await ctx.addInitScript((a) => { try { if (a.acc) localStorage.setItem("gs:account", JSON.stringify(a.acc)); if (a.mode && a.mode !== "coastal") localStorage.setItem("gs:appearance", a.mode); else localStorage.removeItem("gs:appearance"); } catch { /* */ } }, { acc: acc ? { id: acc.accountId, secret: acc.secret, name: acc.name || "Golfer", username: acc.username } : null, mode });
  return ctx;
};
const CONTRAST = (sels) => {
  const parse = (s) => { s = String(s || ""); let m = s.match(/rgba?\(([^)]+)\)/); if (m) { const p = m[1].split(/[ ,/]+/).filter(Boolean).map(parseFloat); return [p[0], p[1], p[2], p[3] === undefined ? 1 : p[3]]; } m = s.match(/color\(srgb ([^)]+)\)/); if (m) { const p = m[1].split(/[ /]+/).filter(Boolean).map(parseFloat); return [p[0] * 255, p[1] * 255, p[2] * 255, p[3] === undefined ? 1 : p[3]]; } return null; };
  const over = (t, b) => { const a = t[3]; return [t[0] * a + b[0] * (1 - a), t[1] * a + b[1] * (1 - a), t[2] * a + b[2] * (1 - a), 1]; };
  const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const L = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  const ratio = (a, b) => { const x = L(a), y = L(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const out = [];
  for (const sel of sels) for (const el of Array.from(document.querySelectorAll(sel)).slice(0, 8)) {
    if (!el.textContent.trim() || el.getBoundingClientRect().width === 0) continue;
    const layers = []; let n = el; let op = 1;
    while (n && n.nodeType === 1) { const cs = getComputedStyle(n); op *= parseFloat(cs.opacity || "1"); let c = parse(cs.backgroundColor); if ((!c || c[3] === 0) && /gradient/.test(cs.backgroundImage || "")) c = parse(cs.backgroundImage); if (c && c[3] > 0) { layers.push(c); if (c[3] >= 0.999) break; } n = n.parentElement; }
    let bg = [255, 255, 255, 1]; for (let i = layers.length - 1; i >= 0; i--) bg = over(layers[i], bg);
    let fg = parse(getComputedStyle(el).color) || [0, 0, 0, 1]; fg = over([fg[0], fg[1], fg[2], fg[3] * op], bg);
    out.push({ sel, text: el.textContent.trim().slice(0, 30), r: Math.round(ratio(fg, bg) * 100) / 100 });
  }
  return out;
};
const timings = {};
const timed = async (label, pg, hash, sel) => {
  const t0 = Date.now();
  await pg.goto(`${base}/${hash}`, { waitUntil: "domcontentloaded", timeout: 30000 });
  await pg.waitForSelector(sel, { timeout: 15000 }).catch(() => null);
  const ms = Date.now() - t0;
  const lt = await pg.evaluate(() => (performance.getEntriesByType("longtask") || []).length).catch(() => 0);
  timings[label] = { ms, longTasks: lt };
  return ms;
};
const menuLabels = async (pg) => pg.$$eval(".drawer-nav button", (bs) => bs.map((b) => b.textContent.replace(/\s+/g, " ").trim().replace(/\s*\d+$/, "")));
const openMenu = async (pg) => { await pg.locator(".gs-topbar-btn").first().click(); await pg.waitForSelector(".drawer-nav button", { timeout: 5000 }); await pg.waitForTimeout(250); };
const GOLFER_MENU = ["Everyday golf", "Ryder Cup", "Tournaments", "Leagues", "History", "Stats", "My Bag", "Friends", "Settings"]; // P13: + Friends (owner)

// ===== 1. Golfer menu (signed in, no club) in three appearances =====
for (const mode of ["coastal", "apex", "lowpower"]) {
  const ctx = await ctxFor(golfer, 390, 844, mode); const pg = await ctx.newPage();
  await timed(`home_${mode}`, pg, "#/", ".gs-topbar-btn");
  await sleep(600);
  await openMenu(pg);
  await sleep(500); // membership answer arrives
  const labels = await menuLabels(pg);
  ok(JSON.stringify(labels) === JSON.stringify(GOLFER_MENU), `[${mode}] golfer menu is exactly the nine golf destinations (${labels.join(" | ")})`);
  ok(!labels.some((l) => /Outing dashboard|Clubhouse|Course management|Admin|Import/.test(l)), `[${mode}] no facility dashboards or management items for an ordinary golfer`);
  const seps = await pg.$$eval(".drawer-sep", (xs) => xs.map((x) => x.textContent.trim()));
  ok(JSON.stringify(seps) === JSON.stringify(["Play", "My golf"]), `[${mode}] two groups: Play, My golf (${seps})`);
  const hs = await pg.$$eval(".drawer-nav button", (bs) => bs.map((b) => Math.round(b.getBoundingClientRect().height)));
  ok(hs.every((h) => h >= 44), `[${mode}] every menu row is a 44 px tap target (${Math.min(...hs)})`);
  const xb = await pg.locator(".drawer-head .xbtn").boundingBox();
  ok(!!xb && xb.width >= 44 && xb.height >= 44, `[${mode}] the drawer close button is a 44 px target (${xb ? Math.round(xb.width) + "x" + Math.round(xb.height) : "none"}; PREMIUM_AUDIT #25)`);
  const cr = await pg.evaluate(CONTRAST, [".drawer-nav button", ".drawer-sep", ".drawer-ver"]);
  const bad = cr.filter((x) => x.r < 4.5);
  ok(cr.length >= 8 && !bad.length, `[${mode}] menu text contrast >= 4.5:1 (${bad.map((x) => x.text + " " + x.r).join("; ") || "min " + Math.min(...cr.map((x) => x.r))})`);
  await pg.screenshot({ path: join(SHOTS, `mobile_390_${mode}_golfer_menu.png`) });
  if (mode === "coastal") {
    await pg.locator(".drawer-nav button", { hasText: "Settings" }).click(); await sleep(500);
    ok(/#\/profile/.test(pg.url()), "Settings opens the account settings");
    ok(await pg.locator(".pf-link", { hasText: "Friends" }).count() === 0, "Friends is in the menu, so Settings does not list it a second time (P13)");
    await pg.goto(`${base}/#/history`, { waitUntil: "load" }); await sleep(500);
    ok(await pg.locator(".hist-import").count() === 1, "Import a scorecard lives in History (not lost)");
  }
  await ctx.close();
}
// signed out: same nine, account-only ones locked
{
  const ctx = await ctxFor(null, 320, 700); const pg = await ctx.newPage();
  await pg.goto(`${base}/#/`, { waitUntil: "load" }); await sleep(500); await openMenu(pg);
  const labels = await menuLabels(pg);
  ok(JSON.stringify(labels) === JSON.stringify(GOLFER_MENU), `signed out (320 px): the same nine items (${labels.join(" | ")})`);
  ok(await pg.locator(".drawer-nav button.locked").count() === 4, "signed out: Ryder Cup, Leagues, Stats and Friends show a lock");
  { const cr = await pg.evaluate(CONTRAST, [".drawer-nav button.locked"]); const bad = cr.filter((x) => x.r < 4.5);
    ok(cr.length === 4 && !bad.length, `signed out: locked rows read at >= 4.5:1 (${bad.map((x) => x.text + " " + x.r).join("; ") || "min " + Math.min(...cr.map((x) => x.r))}; PREMIUM_AUDIT #25)`); }
  ok(await pg.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), "320 px: no horizontal overflow with the menu open");
  await ctx.close();
}

// ===== 2. Club member menu =====
{
  const ctx = await ctxFor(owner, 390, 844); const pg = await ctx.newPage();
  await pg.goto(`${base}/#/`, { waitUntil: "load" }); await sleep(700); await openMenu(pg); await sleep(500);
  const labels = await menuLabels(pg);
  ok(JSON.stringify(labels) === JSON.stringify([...GOLFER_MENU, "Course management", "Course Data Admin"]), `club member: golf menu + Club group (${labels.join(" | ")})`);
  await pg.screenshot({ path: join(SHOTS, "mobile_390_signature_member_menu.png") });
  await pg.locator(".drawer-nav button", { hasText: "Course management" }).click(); await pg.waitForSelector(".cm-main", { timeout: 10000 });
  ok(/#\/org/.test(pg.url()), "Course management opens from the menu");
  await ctx.close();
}

// ===== 3. Legacy deep links + preserved golfer links =====
{
  const ctx = await ctxFor(owner, 1280, 860); const pg = await ctx.newPage();
  await timed("legacy_clubhouse_to_live", pg, "#/clubhouse", SUM);
  ok(/#\/org\/live$/.test(pg.url()), `#/clubhouse lands on Course Management Live Course (${pg.url().split("#")[1]})`);
  ok(await pg.locator(".cm-top h1", { hasText: "Live Course" }).count() === 1, "Live Course is open");
  await timed("legacy_outing_to_builder", pg, "#/outing", ".inav-builder");
  ok(/#\/org\/new-outing$/.test(pg.url()), `#/outing lands on the outing builder inside Course Management (${pg.url().split("#")[1]})`);
  await pg.locator(".inav-embed .field span", { hasText: "Outing name" }).waitFor({ timeout: 8000 }).catch(() => {}); // lazy chunk
  ok(await pg.locator(".cm-top h1", { hasText: "New outing" }).count() === 1 && await pg.locator(".inav-embed .field span", { hasText: "Outing name" }).count() === 1, "builder renders inside the Course Management shell");
  if (process.env.INAV_DEBUG) console.log("  debug builder:", (await pg.locator(".cm-top h1").allInnerTexts()).join("/"), (await pg.locator(".inav-builder").innerText()).slice(0, 600).replace(/\n+/g, " | "));
  ok(await pg.locator(".inav-embed .seg-btn", { hasText: "Open by code" }).count() === 0 && await pg.locator(".inav-embed .field span", { hasText: "Organizer" }).count() === 0, "builder is scoped to this club (no 'open any code', no organizer switch)");
  await pg.screenshot({ path: join(SHOTS, "desktop_1280_signature_builder.png") });
  await pg.locator(".inav-back").click(); await sleep(500);
  ok(await pg.locator(".cm-top h1", { hasText: "Outings" }).count() === 1 && !/new-outing/.test(pg.url()), "back from the builder returns to Outings");
  await pg.locator(".cm-btn", { hasText: "Create outing" }).first().click(); await sleep(600);
  ok(/#\/org\/new-outing$/.test(pg.url()) && await pg.locator(".inav-builder").count() === 1, "Outings > Create outing opens the builder inside Course Management");
  await pg.goto(`${base}/#/clubhouse/tv`, { waitUntil: "load" }); await sleep(1500);
  ok(/#\/org\/clubhouse$/.test(pg.url()) && await pg.locator(".cm-top h1", { hasText: "Clubhouse" }).count() === 1, "#/clubhouse/tv lands on the clubhouse TV board");
  // golfer-facing links untouched
  await pg.goto(`${base}/#/r/${ev.code}`, { waitUntil: "load" }); await sleep(1500);
  ok(/#\/r\//.test(pg.url()) && await pg.locator(".cm-main").count() === 0, "scorecard link #/r/<code> still opens the round");
  await pg.goto(`${base}/#/pace-share/${orgId}`, { waitUntil: "load" }); await sleep(1200);
  ok(await pg.locator("h2", { hasText: "Share pace" }).count() === 1, "#/pace-share/<club> still opens");
  await ctx.close();
}
{ // the revocable clubhouse display link, no sign-in
  const ctx = await ctxFor(null, 1920, 1080); const pg = await ctx.newPage();
  await timed("tv_display_link", pg, `#/tv/${orgId}/${tvKey}`, ".pz-tv-table td, .pz-tv-empty");
  await pg.locator(".pz-tv-table tbody tr").first().waitFor({ timeout: 8000 }).catch(() => {}); // first poll may still be in flight
  const rows = await pg.$$eval(".pz-tv-table tbody tr", (xs) => xs.map((x) => x.textContent));
  if (process.env.INAV_DEBUG) console.log("  debug tv:", (await pg.locator("body").innerText()).slice(0, 500).replace(/\n+/g, " | "));
  ok(rows.length >= 4, `display link renders the board without sign-in (${rows.length} rows)`);
  const txt = await pg.evaluate(() => document.body.innerText);
  ok(!/Vera|Hal|Kim|Amy|Cara|Smith|Championship|Members Cup/.test(txt.replace(/Meadowbrook Golf Club/g, "")) && !txt.includes(cc.code) && !txt.includes(pv.code), "display link: no names, event names or codes");
  await pg.screenshot({ path: join(SHOTS, "tv_1920_signature_display_link.png") });
  await ctx.close();
}
{ // a non-member who follows an old dashboard link sees no club data
  const ctx = await ctxFor(golfer, 390, 844); const pg = await ctx.newPage();
  await pg.goto(`${base}/#/clubhouse`, { waitUntil: "load" }); await sleep(1500);
  ok(/#\/org\/live$/.test(pg.url()), "golfer's old #/clubhouse link redirects too");
  const t = await pg.evaluate(() => document.body.innerText);
  ok(!/Amy|Cara|Vera|Member-Guest|Club Championship|groups out/i.test(t) && await pg.locator(SUM).count() === 0, "…but shows no club data (the server refuses the board; the page offers create / join)");
  await pg.screenshot({ path: join(SHOTS, "mobile_390_signature_golfer_old_clubhouse_link.png") });
  await ctx.close();
}

// ===== 4. Course Management dashboards: unified summary + clubhouse parity across formats =====
const EXPECT_KINDS = { Outing: 2, Tournament: 2, "Ryder Cup": 1 };
for (const [w, h] of [[1280, 860], [390, 844]]) for (const mode of ["coastal", "apex", "lowpower"]) {
  if (w === 390 && mode === "lowpower") continue;
  const ctx = await ctxFor(owner, w, h, mode); const pg = await ctx.newPage();
  await timed(`live_${w}_${mode}`, pg, "#/org/live", SUM);
  await sleep(600);
  const kpi = (await pg.locator(SUM).innerText()).replace(/\s+/g, " ").trim();
  if (mode === "coastal" && w === 1280) {
    ok(/^\d+ groups? \d+ golfers? \d+ events?/.test(kpi), `summary: groups / golfers / events (${kpi})`);
    await pg.getByRole("button", { name: "Groups and pace" }).click();
    const src = await pg.$$eval(".cm-gtable [data-src]", (xs) => xs.map((x) => x.getAttribute("data-src"))); const lc = await pg.locator('[data-testid="live-course"]').getAttribute("data-groups");
    ok(src.filter((x) => x === "cup").length === 1 && !src.includes("everyday") && src.includes("outing") && src.length === Number(lc), `groups list: the Cup match once, its everyday duplicate not listed, and as many rows as the summary says (${src}; ${lc})`);
    ok(!(await pg.locator(".inav-unsure").count()), "a proven duplicate needs no note: the group is simply there once");
    await pg.locator(".lc-namebtn").first().click(); ok(await pg.locator('[data-testid="lc-detail"] .pv-tag[data-prov]').count() === 1, "a group's panel says what its pace is based on");
    ok(!(await pg.evaluate(() => document.body.innerText)).includes(cc.code) && !(await pg.evaluate(() => document.body.innerText)).includes(pv.code), "Live Course: no shared code on screen");
  }
  const cr = await pg.evaluate(CONTRAST, [".lc-sum b", ".lc-sum span", ".lc-upd", ".lc-tabs button", ".lc-legend b", ".lc-legend span"]);
  const bad = cr.filter((x) => x.r < 4.5);
  ok(cr.length >= 5 && !bad.length, `[${w}/${mode}] summary text contrast >= 4.5:1 (${bad.map((x) => x.text + " " + x.r).join("; ") || "min " + Math.min(...cr.map((x) => x.r))})`);
  ok(await pg.evaluate(() => { const s = document.querySelector('[data-testid="lc-sum"]'); return !!s && s.scrollWidth <= s.clientWidth + 1; }), `[${w}/${mode}] summary does not overflow`);
  await pg.locator(SUM).screenshot({ path: join(SHOTS, `${w === 1280 ? "desktop_1280" : "mobile_390"}_${mode}_live_summary.png`) }).catch(() => {});
  await pg.screenshot({ path: join(SHOTS, `${w === 1280 ? "desktop_1280" : "mobile_390"}_${mode}_live.png`) });
  // clubhouse board (the TV payload) — every format once, generic labels only
  if (w === 1280) {
    await timed(`clubhouse_${mode}`, pg, "#/org/clubhouse", ".pz-tv-table td, .pz-tv-empty");
    await sleep(800);
    const kinds = await pg.$$eval(".pz-tv-table tbody tr", (xs) => xs.map((x) => x.textContent));
    const count = (k) => kinds.filter((t) => t.includes(k)).length;
    if (mode === "coastal") {
      ok(Object.entries(EXPECT_KINDS).every(([k, n]) => count(k) === n) && count("Everyday") === 0, `clubhouse parity: Outing ${count("Outing")}, Tournament ${count("Tournament")}, Ryder Cup ${count("Ryder Cup")}, Everyday ${count("Everyday")} (the Cup's everyday duplicate is not a second row)`);
      const t = await pg.evaluate(() => document.querySelector(".cm-content")?.innerText || "");
      ok(!/Vera|Hal Hunt|Kim Kerr|Amy Lee|Cara Chu/.test(t), "clubhouse board: no golfer names in any format");
    }
    await pg.screenshot({ path: join(SHOTS, `desktop_1280_${mode}_clubhouse.png`) });
  }
  await ctx.close();
}
// 320 px Live Course and large accessibility text
{
  const ctx = await ctxFor(owner, 320, 700); const pg = await ctx.newPage();
  await pg.goto(`${base}/#/org/live`, { waitUntil: "load" }); await pg.waitForSelector(SUM, { timeout: 15000 }); await sleep(500);
  ok(await pg.evaluate(() => { const s = document.querySelector('[data-testid="lc-sum"]'); return !!s && s.getBoundingClientRect().right <= window.innerWidth + 1 && s.scrollWidth <= s.clientWidth + 1; }), "320 px: the summary fits");
  // Every text at exactly twice its own size (WCAG 1.4.4). A percentage on every nested element multiplied up instead,
  // to about three times at the innermost ones, so the result depended on which evidence chip was on the board.
  await pg.evaluate(() => { const els = [...document.querySelectorAll(".lc-top, .lc-top *")]; const px = els.map((e) => parseFloat(getComputedStyle(e).fontSize)); els.forEach((e, i) => e.style.setProperty("font-size", px[i] * 2 + "px", "important")); }); await sleep(200);
  ok(await pg.evaluate(() => { const s = document.querySelector('[data-testid="lc-sum"]'); return !!s && s.scrollWidth <= s.clientWidth + 1; }), "320 px + larger text: the summary wraps instead of clipping");
  await pg.locator(SUM).screenshot({ path: join(SHOTS, "mobile_320_signature_live_summary_largetext.png") }).catch(() => {});
  await ctx.close();
}
// builder at 390 (daylight)
{
  const ctx = await ctxFor(owner, 390, 844, "apex"); const pg = await ctx.newPage();
  await pg.goto(`${base}/#/org/new-outing`, { waitUntil: "load" }); await pg.waitForSelector(".inav-builder", { timeout: 15000 }); await sleep(800);
  ok(await pg.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), "390 builder: no horizontal overflow");
  const bh = await pg.locator(".inav-back").evaluate((b) => b.getBoundingClientRect().height);
  ok(bh >= 44, `390 builder: back control is a 44 px target (${bh})`);
  await pg.locator(".inav-embed .field > span").first().waitFor({ timeout: 8000 }).catch(() => {});
  { const cr = await pg.evaluate(CONTRAST, [".inav-embed .field > span", ".inav-back"]); const bad = cr.filter((x) => x.r < 4.5);
    ok(cr.length >= 4 && !bad.length, `390 daylight builder: label contrast >= 4.5:1 (${bad.map((x) => x.text + " " + x.r).join("; ") || "min " + Math.min(...cr.map((x) => x.r))})`); }
  await pg.screenshot({ path: join(SHOTS, "mobile_390_daylight_builder.png") });
  await pg.reload({ waitUntil: "load" }); await pg.waitForSelector(".inav-builder", { timeout: 15000 });
  ok(await pg.locator(".inav-builder").count() === 1, "builder deep link survives a refresh");
  await ctx.close();
}

// ===== PREMIUM_AUDIT fixes in the files this slice owns =====
{ // #9 (P0): the side menu in a short window (844x520, the shortest that shows it): no side-nav row under "Back to GS2 Golf".
  // A phone on its side (844x390) has kept the phone layout since 2e87474; its own way out is checked right after this.
  const ctx = await ctxFor(owner, 844, 520); const pg = await ctx.newPage();
  await pg.goto(`${base}/#/org/staff`, { waitUntil: "load" }); await pg.waitForSelector(".cm-side .cm-backgolf", { timeout: 15000 }); await sleep(900);
  const ov = await pg.evaluate(() => { const bg = document.querySelector(".cm-side .cm-backgolf").getBoundingClientRect();
    return [...document.querySelectorAll(".cm-side .cm-nav button")].filter((b) => { const r = b.getBoundingClientRect(); return r.left < bg.right && bg.left < r.right && r.top < bg.bottom - 0.5 && bg.top < r.bottom - 0.5; }).map((b) => b.textContent.trim()); });
  ok(ov.length === 0, `short window 844x520: no Course Management nav row overlaps "Back to GS2 Golf" (${ov.join(", ") || "none"})`);
  await pg.locator(".cm-side").evaluate((e) => { e.scrollTop = e.scrollHeight; }); await sleep(200);
  const hit = await pg.evaluate(() => { const b = document.querySelector(".cm-side .cm-backgolf"); const r = b.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!e && b.contains(e); });
  ok(hit, "short window: scrolled to the end, \"Back to GS2 Golf\" is the element under its own centre");
  const cr = await pg.evaluate(CONTRAST, [".cm-brand .bm", ".cm-whoami .rl", ".cm-navlbl"]); const bad = cr.filter((x) => x.r < 4.5);
  ok(cr.length >= 3 && !bad.length, `CM side labels >= 4.5:1 (${bad.map((x) => x.text + " " + x.r).join("; ") || "min " + Math.min(...cr.map((x) => x.r))})`);
  await ctx.close();
}
{ // #9 on a phone held sideways (844x390): the phone layout, one way out in the top bar, nothing over it; the menu opens over the page
  const ctx = await ctxFor(owner, 844, 390); const pg = await ctx.newPage();
  await pg.goto(`${base}/#/org/staff`, { waitUntil: "load" }); await pg.waitForSelector(".cm-top .cm-exit", { timeout: 15000 }); await sleep(900);
  ok(await pg.locator(".cm-side").count() === 0 && await pg.locator('button[aria-label="Back to GS2 Golf"]').count() === 1, "landscape 844x390: phone layout, one \"Back to GS2 Golf\"");
  const hit = await pg.evaluate(() => { const b = document.querySelector(".cm-top .cm-exit"); const r = b.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { on: !!e && b.contains(e), h: r.height, inView: r.left >= 0 && r.right <= window.innerWidth }; });
  ok(hit.on && hit.inView && hit.h >= 44, `landscape 844x390: "Back to GS2 Golf" is on screen, 44 px and under its own centre (${JSON.stringify(hit)})`);
  await pg.screenshot({ path: join(SHOTS, "landscape_844x390_signature_cm_staff.png") });
  await pg.locator(".cm-hamb").click(); await pg.waitForSelector(".cm-drawer-panel .cm-nav button", { timeout: 5000 }); await sleep(400);
  const last = pg.locator(".cm-drawer-panel .cm-nav button").last(); await last.scrollIntoViewIfNeeded(); await sleep(150);
  ok(await last.evaluate((b) => { const r = b.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!e && b.contains(e); }), "landscape 844x390: the menu's last row can be reached and nothing covers it");
  const cr = await pg.evaluate(CONTRAST, [".cm-brand .bm", ".cm-whoami .rl", ".cm-navlbl"]); const bad = cr.filter((x) => x.r < 4.5);
  ok(cr.length >= 3 && !bad.length, `landscape menu labels >= 4.5:1 (${bad.map((x) => x.text + " " + x.r).join("; ") || "min " + Math.min(...cr.map((x) => x.r))})`);
  await pg.locator('.cm-drawer-panel button[aria-label^="Close"]').first().click(); await sleep(400);
  await pg.locator(".cm-top .cm-exit").click(); await sleep(600);
  ok(!/#\/org/.test(pg.url()), "landscape 844x390: \"Back to GS2 Golf\" leaves Course Management");
  await ctx.close();
}
for (const mode of ["coastal", "apex"]) { // #29 / #4: Overview text contrast; redundancy #2: the actions appear once
  const ctx = await ctxFor(owner, 390, 844, mode); const pg = await ctx.newPage();
  await pg.goto(`${base}/#/org/overview`, { waitUntil: "load" }); await pg.waitForSelector(".cm-hero", { timeout: 15000 }); await sleep(900);
  ok(await pg.locator(".cm-hero button").count() === 0 && await pg.locator('[data-testid="cmd-card-live"]').count() === 1 && await pg.locator('[data-testid="cmd-card-staff"]').count() === 1, `[${mode}] Overview: Live Course / Invite staff offered once (cards), not again in the header`);
  const cr = await pg.evaluate(CONTRAST, [".cm-tag.role", ".cmd-card .s", ".cmd-num .lab", ".cmd-num .h"]); const bad = cr.filter((x) => x.r < 4.5);
  ok(cr.length >= 2 && !bad.length, `[${mode}] Overview role tag / helper text >= 4.5:1 (${bad.map((x) => x.text + " " + x.r).join("; ") || "min " + Math.min(...cr.map((x) => x.r))})`);
  const tiny = await pg.$$eval(".cm-hamb, .cm-top .cm-btn.ghost, .cm-botnav button, .cm-panel h3 .r", (bs) => bs.filter((b) => b.getBoundingClientRect().height > 0 && b.getBoundingClientRect().height < 44).map((b) => (b.textContent || b.className).trim().slice(0, 20) + " " + Math.round(b.getBoundingClientRect().height)));
  ok(tiny.length === 0, `[${mode}] Course Management header / tab / panel actions are 44 px targets (${tiny.join(", ") || "all"})`);
  if (mode === "apex") await pg.screenshot({ path: join(SHOTS, "mobile_390_daylight_cm_overview.png") });
  await ctx.close();
}
{ // #8: the Home landscape art never shows through the Handicaps control
  const ctx = await ctxFor(golfer, 390, 844); const pg = await ctx.newPage();
  await pg.goto(`${base}/#/`, { waitUntil: "load" }); await pg.waitForSelector(".gs2home .seg.sub", { timeout: 10000 }); await sleep(500);
  // DESIGN9: the intent is an OPAQUE paint (gradient or solid). The Coastal/Apex system paints the track with a
  // solid --seg-track colour, so a gradient-only check would validate an implementation detail, not the intent.
  const paint = await pg.locator(".gs2home .seg.sub").last().evaluate((e) => { const cs = getComputedStyle(e); const m = cs.backgroundColor.match(/rgba?\(([^)]+)\)/); const a = m ? (m[1].split(",")[3] === undefined ? 1 : Number(m[1].split(",")[3])) : 0; return { img: cs.backgroundImage, alpha: a }; });
  ok(/linear-gradient/.test(paint.img) || paint.alpha >= 0.99, `Home: the Handicaps segmented control paints an opaque background over the landscape art (alpha ${paint.alpha})`);
  await pg.screenshot({ path: join(SHOTS, "mobile_390_signature_home_handicaps.png") });
  await ctx.close();
}

writeFileSync(join(SHOTS, "render_timings.json"), JSON.stringify(timings, null, 2));
console.log("render timings (ms, navigation to meaningful content):", JSON.stringify(timings));
await browser.close(); server.close(); await mf.dispose();
console.log(`INTEL-NAV running app: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
