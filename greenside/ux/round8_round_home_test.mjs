// ROUND8 — running-app gate for the golfer's round and Home flow (REAL backend: miniflare Worker + GolfRound / tournament).
// #11  The primary round tab reads "Play" in every Round.tsx format (everyday, outing organizer, league card, tournament);
//      inside Play the segment reads "Hole | Scorecard" (no "Full Card" anywhere); a Scorecard cell opens the editor; a
//      quick-score tap records the score with NO editor (OWNER-3/4 kept). The first tab reads "Leave" and opens the leave
//      sheet with the leave choices first. Ryder Cup keeps its own "Hole | Matches | Scorecard" control.
// #27  Home offers a prominent "Resume round" for a legitimate incomplete round from the device's rounds AND the
//      account's synced history; several -> a chooser (course, format, date, thru N); resume opens the EXISTING code
//      on the next hole (or Hole 1 / the start hole for a round not started); a complete unfiled league card opens on its
//      results with "Submit to league"; finished / ended rounds are never offered; no round is created by resuming.
// §8   Home "Scan course scorecard" (reads a course) is distinct from History "Add a past round"; no "demo Par 72" for
//      signed-in golfers; a tournament round has ONE way back to its event (top of the Scorecard).
// Layout: 390x844, 320x568, 844x390 landscape, 1280x900, 1.3x text, in signature / daylight / battery: no sideways
// scroll, 44 px targets, primary action fully visible. Screenshots -> docs/review/round8/.
// Run (after `npx vite build` + the worker bundle): node ux/round8_round_home_test.mjs   (port: R8_PORT, default 8977)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { evidenceDir } from "./evidence_dir.mjs";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { blockProduction } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) { PASS++; } else { FAIL++; console.log("  FAIL:", m); } };
const _t0 = Date.now(); const log = (...a) => console.log("[" + ((Date.now() - _t0) / 1000).toFixed(1) + "s]", ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.R8_PORT), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "round8"); mkdirSync(SHOTS, { recursive: true });
const SHOT = process.env.SHOTS !== "0";
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => { wss.handleUpgrade(req, socket, head, async (client) => { const early = []; let mws = null; const onC = (d) => { const s = typeof d === "string" ? d : d.toString(); if (mws) { try { mws.send(s); } catch {} } else early.push(s); }; client.on("message", onC); try { const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": "203.0.113.9" } }); mws = r.webSocket; if (!mws) { client.close(); return; } mws.accept(); mws.addEventListener("message", (e) => { try { client.send(e.data); } catch {} }); mws.addEventListener("close", () => { try { client.close(); } catch {} }); for (const s of early.splice(0)) { try { mws.send(s); } catch {} } client.on("close", () => { try { mws.close(); } catch {} }); } catch { try { client.close(); } catch {} } }); });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status }; } };
let ipn = 60; const fip = () => `198.51.100.${(++ipn) % 250 + 1}`;
const auth = (a) => (a ? { "x-account-id": a.accountId, "x-account-secret": a.secret } : {});
const post = async (p, a, b) => J(await mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": fip(), ...auth(a) }, body: JSON.stringify(b || {}) }));
const get = async (p, a) => J(await mf.dispatchFetch(base + p, { headers: { "cf-connecting-ip": fip(), ...auth(a) } }));

// ---- seed ----
const PARS = [4, 4, 4, 3, 4, 4, 5, 4, 4, 4, 4, 4, 3, 4, 4, 5, 4, 4];
const SIS = [7, 3, 11, 1, 15, 5, 17, 9, 13, 8, 4, 12, 2, 16, 6, 18, 14, 10];
const card = PARS.map((par, i) => ({ num: i + 1, par, yards: 390, si: SIS[i] }));
const LAT0 = 43.17, LNG0 = -88.145;
const mkRound = (name, extra = {}) => post("/api/round", null, { name, courseName: extra.courseName || "Compass GC", lat: LAT0, lng: LNG0, teeName: "White", players: [{ id: "p1", name: "Sam Rivera", hcp: 10 }, { id: "p2", name: "Alex Reed", hcp: 0 }], course: card, formats: { net: true }, ...extra });
async function scoreRound(code, holes) {
  const ws = (await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; ws.accept(); await sleep(60);
  for (const n of holes) ws.send(JSON.stringify({ type: "score", playerId: "p1", hole: n, strokes: PARS[n - 1] }));
  await sleep(450); try { ws.close(); } catch {}
}
const R = {
  thru6: await mkRound("Thru Six", { courseName: "Compass GC" }), fresh: await mkRound("Not Started", { courseName: "Maple Ridge" }),
  gap: await mkRound("Gap Round", { courseName: "Lakeside Links" }), full: await mkRound("Full Card", { courseName: "Pinecrest GC" }),
  ended: await mkRound("Ended", { courseName: "Old Mill" }), synced: await mkRound("Synced", { courseName: "Cedar Hollow" }),
  taps: await mkRound("Taps", { courseName: "Compass GC" }),
  outing: await post("/api/round", null, { name: "Member Outing", courseName: "Compass GC", customCard: { reason: "test scorecard" }, outing: true, groupCount: 4, players: [], course: card, formats: { net: true } }),
};
await scoreRound(R.thru6.code, [1, 2, 3, 4, 5, 6]);
await scoreRound(R.gap.code, [1, 2, 3]);
await scoreRound(R.full.code, card.map((c) => c.num));
await scoreRound(R.ended.code, [1, 2]);
await scoreRound(R.synced.code, [1, 2, 3, 4]);
await scoreRound(R.taps.code, [1, 2]);
ok(Object.values(R).every((r) => r.code), "setup: rounds created");
const signup = async (username, name) => post("/api/account/signup", null, { username, password: "secret123", name });
const SAM = await signup("r8sam", "Sam Rivera"), ALEX = await signup("r8alex", "Alex Reed");
const SAMACC = { id: SAM.accountId, secret: SAM.secret, name: "Sam Rivera", username: "r8sam" };
const ORG = (await post("/api/org/create", SAM, { name: "Compass Golf Club" })).orgId;
const TCOURSE = { customCard: { reason: "test scorecard" }, id: "cmp1", name: "Compass GC", where: "Test", teeName: "White", layout: "18", holeNums: card.map((h) => h.num), pars: PARS, si: SIS, yards: card.map((h) => h.yards), rating: 72.0, slope: 125, lat: LAT0, lng: LNG0 };
const TCODE = (await post(`/api/org/${ORG}/tournament`, SAM, { cfg: { name: "Compass Open", startsAt: Date.now() + 2 * 3600000, tz: "America/Chicago" } })).code;
const tadmin = (b) => post(`/api/org/${ORG}/tournament/${TCODE}/admin`, SAM, b);
await tadmin({ action: "config", patch: { course: TCOURSE, capacity: 8, groupSize: 2 } });
await tadmin({ action: "publish" });
for (const [a, n, idx] of [[SAM, "Sam Rivera", 10], [ALEX, "Alex Reed", 14]]) await post(`/api/tournament/${TCODE}/register`, a, { name: n, hcpIndex: idx });
await tadmin({ action: "drawGroups", order: "handicap" });
ok((await tadmin({ action: "start" })).ok, `setup: tournament started (${TCODE})`);
// the account's synced history holds a round in progress that is NOT on this device (played on another phone)
const now = Date.now();
const snap = (code, name, courseName, thru, o = {}) => ({ code, savedAt: o.savedAt || now, me: "p1", name, courseName, course: card, players: [{ id: "p1", name: "Sam Rivera", hcp: 10 }], scores: { p1: Object.fromEntries(card.slice(0, thru).map((h) => [h.num, h.par])) }, stats: {}, formats: { net: true }, handicapMode: "perHole", endedAt: o.endedAt || 0, source: "casual", outing: false, teamMode: null, env: "prod", eventId: "-", acct: SAM.accountId });
const put = await J(await mf.dispatchFetch(base + "/api/account/round", { method: "PUT", headers: { "content-type": "application/json", "cf-connecting-ip": fip(), ...auth(SAM) }, body: JSON.stringify(snap(R.synced.code, "Synced", "Cedar Hollow", 4)) }));
ok(put.s === 200, `setup: a round in progress saved to the account's cloud history (${put.s})`);
log("seeded", Object.values(R).map((r) => r.code).join(","), TCODE);

const browser = await chromium.launch();
const TIMES = { home: [], resume: [] }; const med = (a) => a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : null;
const shot = async (pg, name) => { if (SHOT) await pg.screenshot({ path: join(SHOTS, name), type: "jpeg", quality: 62 }); };
async function ctxFor({ width = 390, height = 844, appearance = "coastal", scale = 1, init = {} } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, timezoneId: "UTC" });
  await blockProduction(ctx); // the production site is never contacted from a test: HTTP and the live-socket fallback (ux/p12_netguard.mjs)
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|services\.arcgis/, (r) => r.abort());
  await ctx.route(/\/api\/holemap/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"available":false}' }));
  await ctx.route(/\/api\/weather/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"ok":false}' }));
  await ctx.addInitScript(([ap, kv, sc]) => {
    if (sc !== 1) { const z = () => { document.documentElement.style.zoom = String(sc); }; if (document.documentElement) z(); document.addEventListener("DOMContentLoaded", z); } // same 1.3x method as premium_audit
    if (sessionStorage.getItem("__init")) return; sessionStorage.setItem("__init", "1");
    if (ap !== "coastal") localStorage.setItem("gs:appearance", ap);
    for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, v);
  }, [appearance, init, scale]);
  const pg = await ctx.newPage(); pg.setDefaultTimeout(10000);
  const errs = []; pg.on("pageerror", (e) => errs.push(String(e).slice(0, 160)));
  return { ctx, pg, errs };
}
const claim = (c) => ({ [`gs:me:${c}`]: "p1", [`gs:claimed:${c}`]: "1" });
const local = (code, name, courseName, thru, o) => snap(code, name, courseName, thru, o);
const noHScroll = (pg) => pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const tabs = (pg) => pg.evaluate(() => [...document.querySelectorAll("nav.tabs button")].map((b) => (b.textContent || "").trim()));
const landing = (pg) => pg.evaluate(() => ({ tab: (document.querySelector("nav.tabs button.on")?.textContent || "").trim(), hole: (document.querySelector(".holehead .hnum")?.textContent || "").trim(), editor: !!document.querySelector(".score-editor"), hash: location.hash }));

// =============== #11 — Play / Hole | Scorecard in every Round.tsx format ===============
async function openRound(code, o = {}) {
  const c = await ctxFor({ ...o, init: { ...(o.who === "p1" ? claim(code) : o.who === "spectator" ? { [`gs:claimed:${code}`]: "1" } : {}), ...(o.init || {}) } });
  await c.pg.goto(`${base}/#/r/${code}`, { waitUntil: "domcontentloaded" }); await c.pg.waitForSelector("nav.tabs", { timeout: 15000 }).catch(() => {}); await c.pg.waitForTimeout(600);
  return c;
}
for (const [label, code, o] of [["everyday", R.taps.code, { who: "p1" }], ["outing organizer", R.outing.code, { init: { [`gs:creator:${R.outing.code}`]: "1", [`gs:admin:${R.outing.code}`]: R.outing.adminToken, [`gs:claimed:${R.outing.code}`]: "1" } }],
  ["league member card", R.gap.code, { who: "p1", init: { "gs:leagues": JSON.stringify([{ code: "LGTEST", name: "Tuesday League" }]) } }], ["tournament (spectator)", TCODE, { who: "spectator" }]]) {
  const { ctx, pg, errs } = await openRound(code, o);
  const t = await tabs(pg);
  ok(JSON.stringify(t) === JSON.stringify(["Leave", "Scorecard", "Hole"]), `#11 ${label}: bottom tabs read Leave · Scorecard · Hole (${t.join(" · ")})`);
  await pg.locator("nav.tabs button", { hasText: "Hole" }).click(); await pg.waitForTimeout(400);
  // P16 B-2: the hole has no tabs of its own; the sections stand on the Scorecard, the card first
  ok(await pg.locator("main.body .seg.wrap").count() === 0, `#11 ${label}: no second row of tabs on the hole`);
  await pg.locator(".oc-nav button", { hasText: "Scorecard" }).click(); await pg.waitForTimeout(300); const s = await pg.locator(".oc-seg .seg-btn").allInnerTexts();
  ok(!s.length || s[0] === "Scorecard" && s.every((x) => ["Scorecard", "Net", "Gross", "Games"].includes(x)), `#11 ${label}: the Scorecard's sections (${s.join(" | ")})`);
  await pg.locator(".oc-nav button", { hasText: "Hole" }).click(); await pg.waitForTimeout(300);
  ok(!(await pg.evaluate(() => /Full Card/i.test(document.body.innerText))), `#11 ${label}: no "Full Card" text anywhere`);
  const th = await pg.evaluate(() => Math.min(...[...document.querySelectorAll("nav.tabs button")].map((b) => b.getBoundingClientRect().height)));
  ok(th >= 44, `#11 ${label}: bottom tabs >= 44 px tall (${th})`);
  if (label === "everyday") {
    await shot(pg, "round_play_hole_signature_390x844.jpg");
    // quick score on the hole view records it with NO editor (OWNER-3/4)
    await pg.waitForSelector(".pcard .sp-q", { timeout: 6000 }).catch(() => {});
    await pg.locator(".pcard").first().locator(".sp-q", { hasText: /^4$/ }).evaluate((b) => b.click()).catch(() => {}); await pg.waitForTimeout(500);
    const q = await pg.evaluate(() => ({ v: (document.querySelector(".pcard .sp-num .sp-val")?.textContent || "").trim(), ed: !!document.querySelector(".score-editor") }));
    ok(q.v === "4" && !q.ed, `#11 everyday: a quick-score tap records the score, no editor (${JSON.stringify(q)})`);
    await pg.locator(".oc-nav button", { hasText: "Scorecard" }).click(); await pg.waitForSelector(".scard-tap", { timeout: 6000 }).catch(() => {});
    ok(!(await landing(pg)).editor, "#11 everyday: opening the Scorecard opens no editor");
    await shot(pg, "round_play_scorecard_signature_390x844.jpg");
    await pg.locator(".scard-tap").first().click(); await pg.waitForSelector(".score-editor", { timeout: 5000 }).catch(() => {});
    ok(await pg.locator(".score-editor").count() === 1, "#11 everyday: a Scorecard cell opens the editor (editing stays directly reachable)");
    await pg.keyboard.press("Escape").catch(() => {});
  }
  ok(!errs.length, `#11 ${label}: no page errors (${errs.join(" | ")})`);
  await ctx.close();
}
// the dock: with the satellite map the dock tap records par and never opens the editor — re-asserted by hole_parity and
// owner5_hole_app (unchanged code path); here only the labels changed.

// =============== Leave sheet: leave choices first; tournament round: one return path to the event ===============
for (const ap of ["coastal", "apex", "lowpower"]) {
  const { ctx, pg } = await openRound(R.taps.code, { who: "p1", appearance: ap });
  await pg.locator("nav.tabs button", { hasText: "Leave" }).click(); await pg.waitForSelector(".modal .sheet .dangerbtn", { timeout: 5000 }).catch(() => {});
  const o = await pg.evaluate(() => { const sh = document.querySelector(".modal .sheet"); const els = [...sh.querySelectorAll("button, .rd-qr")]; const idx = (f) => els.findIndex(f);
    const r = (sel) => sh.querySelector(sel)?.getBoundingClientRect(); const vh = window.innerHeight;
    return { leave: idx((b) => /Leave — keep it/.test(b.textContent || "")), end: idx((b) => (b.textContent || "").trim() === "End round"), stay: idx((b) => (b.textContent || "").trim() === "Stay"), code: idx((b) => b.classList.contains("sheetcode")), qr: idx((b) => b.classList.contains("rd-qr")),
      endVisible: (r(".dangerbtn")?.bottom || 1e9) <= vh, tour: /Tournament leaderboard/.test(sh.textContent || "") }; });
  ok(o.leave >= 0 && o.leave < o.end && o.end < o.stay && o.stay < o.code && o.code < o.qr, `leave sheet ${ap}: Leave / End round / Stay come before the share code and QR (${JSON.stringify(o)})`);
  ok(o.endVisible, `leave sheet ${ap}: End round visible without scrolling at 390x844`);
  await shot(pg, `round_leave_sheet_${ap}_390x844.jpg`);
  await ctx.close();
}
{
  const { ctx, pg, errs } = await openRound(TCODE, { who: "spectator" });
  const tl = await pg.evaluate(() => { const a = document.querySelector(".r8-tourlink"); return a ? { href: a.getAttribute("href"), h: a.getBoundingClientRect().height, txt: (a.textContent || "").trim(), first: a.parentElement?.firstElementChild === a } : null; });
  ok(!!tl && tl.href === `#/t/${TCODE}` && tl.h >= 44 && /Event leaderboard/.test(tl.txt) && /Compass Open/.test(tl.txt) && tl.first, `tournament round: one "Event leaderboard" link at the top of the Scorecard (${JSON.stringify(tl)})`);
  await shot(pg, "round_tour_eventlink_signature_390x844.jpg");
  await pg.locator("nav.tabs button", { hasText: "Leave" }).click(); await pg.waitForTimeout(300);
  ok(!(await pg.evaluate(() => /Tournament leaderboard/.test(document.querySelector(".modal .sheet")?.textContent || ""))), "tournament round: the Leave sheet no longer duplicates the event link");
  await pg.locator(".modal .ghostbtn", { hasText: "Stay" }).click(); await pg.waitForTimeout(200);
  await pg.locator(".r8-tourlink").click(); await pg.waitForTimeout(800);
  ok(pg.url().endsWith(`#/t/${TCODE}`), `tournament round: the link opens the event (${pg.url().split("#")[1]})`);
  ok(!errs.length, `tournament round: no page errors (${errs.join(" | ")})`);
  await ctx.close();
}
{
  const { ctx, pg } = await openRound(R.taps.code, { who: "p1" });
  ok(await pg.locator(".r8-tourlink").count() === 0, "everyday round: no tournament link");
  await ctx.close();
}

// =============== #27 — Home resume ===============
async function home(o = {}) {
  const c = await ctxFor(o);
  const t0 = Date.now();
  await c.pg.goto(`${base}/`, { waitUntil: "domcontentloaded" });
  await c.pg.waitForSelector(o.expect === false ? ".seg.big" : '.r8-resume, [data-testid="late-golf"]', { timeout: 10000 }).catch(() => {});
  // The account answered after the page was drawn (a slow machine): the round is in the bar at the foot, and in its place on the next visit (src/lib/homeArrivals.ts).
  if (o.expect !== false && !(await c.pg.locator(".r8-resume").count()) && await c.pg.locator('[data-testid="late-golf"]').count()) { await c.pg.reload({ waitUntil: "domcontentloaded" }); await c.pg.waitForSelector(".r8-resume", { timeout: 10000 }).catch(() => {}); }
  TIMES.home.push(Date.now() - t0);
  await c.pg.waitForTimeout(300);
  return c;
}
const items = (pg) => pg.evaluate(() => ({ primary: (document.querySelector(".r8-res-primary")?.textContent || "").trim(), primaryCode: document.querySelector(".r8-res-primary")?.getAttribute("data-code"),
  rows: [...document.querySelectorAll(".r8-res-row")].map((b) => ({ code: b.getAttribute("data-code"), txt: (b.textContent || "").trim() })), legacy: !!document.querySelector(".resume-wrap") }));

// 1. single round in progress on this device
{
  const init = { "gs:rounds": JSON.stringify([local(R.thru6.code, "Compass GC · Dec 17 · Casual", "Compass GC", 6)]), "gs:lastRound": R.thru6.code, "gs:lastRoundName": "Compass GC · Dec 17 · Casual", ...claim(R.thru6.code) };
  const { ctx, pg, errs } = await home({ init });
  const it = await items(pg);
  ok(/^Resume round/.test(it.primary) && /Compass GC/.test(it.primary) && /Casual/.test(it.primary) && /Thru 6/.test(it.primary) && it.rows.length === 0 && !it.legacy, `#27 single: prominent "Resume round" with course, format, thru (${it.primary})`);
  const bb = await pg.locator(".r8-res-primary").boundingBox();
  ok(bb && bb.height >= 56 && bb.y < 300, `#27 single: the action is prominent and above the fold (${JSON.stringify(bb)})`);
  ok(await pg.locator(".resume-edit").count() === 1, "#27 single: 'Edit round settings' kept for the round last opened here");
  for (const ap of ["coastal"]) await shot(pg, `home_resume_single_${ap}_390x844.jpg`);
  const posts = []; pg.on("request", (r) => { if (r.method() === "POST" && /\/api\/round(\?|$)/.test(r.url())) posts.push(r.url()); });
  const t0 = Date.now();
  await pg.locator(".r8-res-primary").click();
  await pg.waitForFunction(() => /^Hole \d+$/.test(document.querySelector(".holehead .hnum")?.textContent || ""), null, { timeout: 10000 }).catch(() => {});
  TIMES.resume.push(Date.now() - t0);
  const L = await landing(pg);
  ok(L.hash === `#/r/${R.thru6.code}` && L.tab === "Hole" && L.hole === "Hole 7" && !L.editor, `#27 single: resume opens the existing round on the next hole, the Hole, no editor (${JSON.stringify(L)})`);
  ok(posts.length === 0, `#27 single: resuming creates no round (${posts.length} POST /api/round)`);
  ok(!errs.length, `#27 single: no page errors (${errs.join(" | ")})`);
  await ctx.close();
}
// 2. several: local in-progress rounds + an ended one + a complete card (no league) -> chooser; ended/finished not offered
const multiInit = (extra = {}) => ({
  "gs:rounds": JSON.stringify([
    local(R.thru6.code, "Compass GC · Casual", "Compass GC", 6, { savedAt: now - 60e3 }),
    local(R.fresh.code, "Maple Ridge · Casual", "Maple Ridge", 0, { savedAt: now - 3600e3 }),
    local(R.gap.code, "Lakeside Links · Casual", "Lakeside Links", 3, { savedAt: now - 7200e3 }),
    local(R.full.code, "Pinecrest GC · Casual", "Pinecrest GC", 18, { savedAt: now - 1800e3 }),
    local(R.ended.code, "Old Mill · Casual", "Old Mill", 2, { savedAt: now - 600e3, endedAt: now - 500e3 }),
  ]),
  "gs:lastRound": R.thru6.code, ...claim(R.thru6.code), ...claim(R.fresh.code), ...claim(R.gap.code), ...claim(R.full.code), ...extra,
});
{
  const { ctx, pg, errs } = await home({ init: multiInit() });
  const it = await items(pg);
  ok(it.primaryCode === R.thru6.code && JSON.stringify(it.rows.map((r) => r.code)) === JSON.stringify([R.fresh.code, R.gap.code]), `#27 several: last-opened first, then a chooser of the others, newest first (${it.primaryCode} + ${it.rows.map((r) => r.code).join(",")})`);
  ok(it.rows.every((r) => /Casual/.test(r.txt)) && /Maple Ridge.*Not started/.test(it.rows[0].txt) && /Lakeside Links.*Thru 3/.test(it.rows[1].txt), `#27 several: each row shows course, format, date, progress (${it.rows.map((r) => r.txt).join(" / ")})`);
  ok(!JSON.stringify(it).includes(R.ended.code) && !JSON.stringify(it).includes(R.full.code), "#27 several: an ended round and a finished card are not offered");
  ok(await pg.locator(".resume-edit").count() === 0, "#27 several: no stray 'Edit round settings' beside a chooser");
  const rowsH = await pg.evaluate(() => Math.min(...[...document.querySelectorAll(".r8-res-row")].map((b) => b.getBoundingClientRect().height)));
  ok(rowsH >= 44, `#27 several: chooser rows >= 44 px (${rowsH})`);
  await pg.locator(`.r8-res-row[data-code="${R.fresh.code}"]`).click();
  await pg.waitForFunction(() => /^Hole \d+$/.test(document.querySelector(".holehead .hnum")?.textContent || ""), null, { timeout: 10000 }).catch(() => {});
  const L = await landing(pg);
  ok(L.hash === `#/r/${R.fresh.code}` && L.tab === "Hole" && L.hole === "Hole 1", `#27 several: a round not started resumes on its starting hole, the Hole (${JSON.stringify(L)})`);
  ok(!errs.length, `#27 several: no page errors (${errs.join(" | ")})`);
  await ctx.close();
}
// 3. complete, unfiled league card -> "Submit to league", opens on the results with the Submit to league action
{
  const init = { "gs:rounds": JSON.stringify([local(R.full.code, "Pinecrest GC · League", "Pinecrest GC", 18)]), ...claim(R.full.code), "gs:leagues": JSON.stringify([{ code: "LGTEST", name: "Tuesday League" }]) };
  const { ctx, pg, errs } = await home({ init });
  const it = await items(pg);
  ok(/^Submit to league/.test(it.primary) && /Pinecrest GC/.test(it.primary) && /Card complete/.test(it.primary), `#27 league: a complete, unfiled league card is offered as Submit to league (${it.primary})`);
  await shot(pg, "home_resume_league_submit_signature_390x844.jpg");
  await pg.locator(".r8-res-primary").click(); await pg.waitForSelector(".leaguesubmit", { timeout: 10000 }).catch(() => {});
  const L = await landing(pg);
  ok(L.hash === `#/r/${R.full.code}` && L.tab === "Scorecard" && (await pg.locator(".leaguesubmit").count()) === 1, `#27 league: opens on the results with "Submit to league" (${JSON.stringify(L)}, ${await pg.locator(".leaguesubmit").count()})`);
  ok(!errs.length, `#27 league: no page errors (${errs.join(" | ")})`);
  await ctx.close();
  const c2 = await home({ init: { ...init, [`gs:leagueFiled:${R.full.code}`]: "1" }, expect: false });
  ok(await c2.pg.locator(".r8-resume").count() === 0, "#27 league: once filed, the card is no longer offered");
  await c2.ctx.close();
}
// 4. the account's synced history (round played on another phone) -> offered after sign-in sync
{
  const { ctx, pg, errs } = await home({ init: { "gs:account": JSON.stringify(SAMACC) } });
  const it = await items(pg);
  ok(it.primaryCode === R.synced.code && /Cedar Hollow/.test(it.primary) && /Thru 4/.test(it.primary), `#27 synced: a round in progress from the account's history is offered (${it.primaryCode} ${it.primary})`);
  const txt = await pg.evaluate(() => document.body.innerText);
  ok(!/demo Par 72/i.test(txt), "§8 signed in: no 'demo Par 72' hint");
  ok(!(await pg.locator(".scanbtn").count()) && !/scan (the |its )?course|scan the scorecard/i.test(txt), "§8 Home: starting a round asks nobody to photograph a course's scorecard (a finished card is added from History)");
  await shot(pg, "home_resume_synced_signedin_signature_390x844.jpg");
  ok(!errs.length, `#27 synced: no page errors (${errs.join(" | ")})`);
  await ctx.close();
}
// 5. nothing to resume: no card at all (finished + ended only)
{
  const init = { "gs:rounds": JSON.stringify([local(R.full.code, "Pinecrest GC", "Pinecrest GC", 18), local(R.ended.code, "Old Mill", "Old Mill", 2, { endedAt: now })]) };
  const { ctx, pg } = await home({ init, expect: false });
  ok(await pg.locator(".r8-resume").count() === 0, "#27 none: finished / ended rounds give no Resume");
  ok(await pg.evaluate(() => !/\bdemo\b|Course not listed\?/i.test(document.body.innerText)) && await pg.getByRole("button", { name: /Scan (its|the|course)/ }).count() === 0, "§8 guest: no 'demo', no explaining line and no course-scorecard scan under the course search");
  await ctx.close();
}
// 6. History keeps the one import entry point, worded as a completed round
{
  const { ctx, pg } = await ctxFor({});
  await pg.goto(`${base}/#/history`, { waitUntil: "domcontentloaded" }); await pg.waitForSelector(".hist-import", { timeout: 8000 }).catch(() => {});
  ok((await pg.locator(".hist-import").textContent().catch(() => "")).trim() === "Add a past round", "§8 History: one button, 'Add a past round' (P15: no explanation on it)");
  await pg.locator(".hist-import").click(); await pg.waitForTimeout(500);
  ok(await pg.getByText("Scan your finished card").count() === 1, "§8 Import: the scan option reads 'Scan your finished card' (not the course scan)");
  await ctx.close();
}

// =============== layout matrix (Home chooser + round the Hole) ===============
const MATRIX = [[390, 844, 1], [320, 568, 1], [844, 390, 1], [1280, 900, 1], [390, 844, 1.3]];
for (const ap of ["coastal", "apex", "lowpower"]) for (const [w, h, sc] of MATRIX) {
  const tag = `${ap}_${w}x${h}${sc !== 1 ? "_x13" : ""}`;
  const { ctx, pg, errs } = await home({ width: w, height: h, appearance: ap, scale: sc, init: multiInit() });
  const m = await pg.evaluate(() => { const p = document.querySelector(".r8-res-primary"); const r = p?.getBoundingClientRect(); const rows = [...document.querySelectorAll(".r8-res-row")].map((b) => b.getBoundingClientRect());
    const clipped = [...document.querySelectorAll(".r8-res-txt b")].some((b) => b.scrollWidth > b.clientWidth + 1);
    const cs = p ? getComputedStyle(p) : null; return { h: r?.height || 0, w: r?.width || 0, right: r?.right || 0, vw: window.innerWidth, rows: rows.length, minRow: Math.min(...rows.map((x) => x.height)), clipped, bg: cs?.backgroundColor, fg: cs?.color }; });
  ok(m.h >= 56 && m.right <= m.vw && m.rows === 2 && m.minRow >= 44 && !m.clipped, `layout ${tag}: Resume primary + chooser fit, 44 px rows, label not clipped (${JSON.stringify(m)})`);
  ok(await noHScroll(pg), `layout ${tag}: Home has no sideways scroll`);
  // text on the lime action meets 4.5:1
  const lum = (c) => { const v = (c.match(/[\d.]+/g) || []).slice(0, 3).map(Number).map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  const cr = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const ratio = m.bg && m.fg ? cr(m.bg, m.fg) : 0;
  ok(ratio >= 4.5, `layout ${tag}: Resume text contrast ${ratio.toFixed(2)}:1 >= 4.5`);
  const meta = await pg.evaluate(() => { const r = document.querySelector(".r8-res-row"); const t = r?.querySelector(".r8-res-meta"); if (!r || !t) return null; let el = r; let bg = "rgba(0, 0, 0, 0)"; while (el && /rgba\(0, 0, 0, 0\)|transparent/.test(bg)) { bg = getComputedStyle(el).backgroundColor; el = el.parentElement; } return { fg: getComputedStyle(t).color, bg, img: getComputedStyle(r).backgroundImage }; });
  ok(!!meta, `layout ${tag}: chooser meta line present`);
  if (w === 390 && sc === 1 || w === 320 || w === 1280 || w === 844 || sc !== 1) await shot(pg, `home_resume_multi_${tag}.jpg`);
  ok(!errs.length, `layout ${tag}: no page errors (${errs.join(" | ")})`);
  await ctx.close();
  // round the Hole in the same combination
  const r = await openRound(R.taps.code, { who: "p1", width: w, height: h, appearance: ap, scale: sc });
  await r.pg.locator("nav.tabs button", { hasText: "Hole" }).click(); await r.pg.waitForTimeout(350);
  const t = await r.pg.evaluate(() => [...document.querySelectorAll("nav.tabs button")].map((b) => { const q = b.getBoundingClientRect(); const s = b.querySelector("span"); return { h: q.height, right: q.right, clip: s ? s.scrollWidth > s.clientWidth + 1 : false }; }));
  ok(t.length === 3 && t.every((x) => x.h >= 44 && !x.clip), `layout ${tag}: round tabs 44 px, labels not clipped (${JSON.stringify(t)})`);
  ok(await noHScroll(r.pg), `layout ${tag}: round the Hole has no sideways scroll`);
  if (w === 390 && sc === 1) await shot(r.pg, `round_play_${tag}.jpg`);
  if (w === 1280 || w === 844 || w === 320 || sc !== 1) await shot(r.pg, `round_play_${tag}.jpg`);
  await r.ctx.close();
}

log(`timing (median ms, warm local build, no CPU throttle): Home -> Resume visible ${med(TIMES.home)} (n=${TIMES.home.length}); Resume tap -> hole shown ${med(TIMES.resume)}`);
await browser.close(); server.close(); await mf.dispose();
console.log(`\nROUND8 round + Home gate: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
