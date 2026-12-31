// [DESK8] RUNNING-APP gate: desktop layout (#24), Course Management clean-up, outings (#28), one public status (#23)
// and contrast (#29), driven in the real SPA against the real Worker (miniflare).
//   1. Responsive golfer shell: >= 1024 px a persistent rail (the same golfer menu; Home's menu button hidden, so no
//      duplicated navigation) and screens that use the width (History list | review, Stats columns, wider hubs); below
//      1024 px nothing changes (no rail, the 440 px mobile column). The round / hole view is never wrapped.
//   2. Course Management: exactly ONE exit per layout (desktop sidebar / mobile top bar; Settings no longer a third),
//      the Compete switch fits at 390 and 320 px (no clipped "Ryder Cup"), every Overview summary opens its detail
//      view, "1 tournament" (not "1 tournaments"), ONE event-row component for outings, tournaments, leagues and Cups.
//   3. Outings: the CM builder's disabled Create reads as disabled and says why; creating an outing opens the CM Outings
//      detail (one management dashboard; the old cockpit is not shown); old #/outing links still land in the builder.
//   4. Club Ryder Cup: non-playing staff are NOT asked to "Join this Cup" on the board; nor in setup (P15-E: staff never play in what they run).
//   5. Statuses: the spectator board's pill and footer agree (never "Not started" over "Live, provisional"); the event
//      page chip says the same as the public board; empty cells use one dash glyph.
//   6. Contrast >= 4.5:1 for small text (role tags, Live Course helper text, empty states, rail) in all three
//      appearances; no horizontal overflow at 320/390/768/1280/1440 and at 1.3x text; screenshots + render timings.
// Run from greenside/ after building: npx vite build && npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node ux/desk8_app_test.mjs        (D8_PORT to pin the port; SHOTS=0 to skip screenshots)
import { seedCourse } from "../worker/_seed.mjs";
import { evidenceDir } from "./evidence_dir.mjs";
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.D8_PORT), DO = (c) => ({ className: c, useSQLite: true });
const EVID = evidenceDir(ROOT, "desk8"); const SHOT = process.env.SHOTS !== "0";
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
const NUMS = PARS.map((_, i) => i + 1);
const LAKE = { id: "lake1", name: "Lakeside Golf Club", where: "Lakeside, WI", lat: 43.1, lng: -88.1,
  holes: PARS.map((par, i) => ({ num: i + 1, par, si: SI[i], yards: 380 })),
  tees: [{ name: "Blue", rating: 72.3, slope: 131, total: 6840, holes: PARS.map((par, i) => ({ num: i + 1, par, si: SI[i], yards: 380 })) }], defaultTee: "Blue" };
await seedCourse(mf, { ...LAKE });
const TCOURSE = { customCard: { reason: "test scorecard" }, id: "lake1", name: LAKE.name, where: LAKE.where, teeName: "Blue", layout: "18", holeNums: NUMS, pars: PARS, si: SI, yards: PARS.map(() => 380), rating: 72.3, slope: 131 };
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".webmanifest": "application/manifest+json", ".ico": "image/x-icon" };
let ipn = 0;
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
    if (u.pathname === "/api/courses/search") { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ courses: /lake/i.test(u.searchParams.get("q") || "") ? [{ id: LAKE.id, name: LAKE.name, where: LAKE.where, lat: LAKE.lat, lng: LAKE.lng }] : [] })); return; }
    if (u.pathname === "/api/courses/lake1") { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(LAKE)); return; }
    if (u.pathname.startsWith("/api")) {
      const c = []; for await (const x of req) c.push(x);
      const headers = { ...req.headers, "cf-connecting-ip": `203.0.113.${(++ipn) % 250 + 1}` };
      const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) });
      res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return;
    }
    let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
    res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p));
  } catch (e) { res.statusCode = 500; res.end(String(e)); }
});
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => { wss.handleUpgrade(req, socket, head, async (client) => { const early = []; let mws = null; client.on("message", (d) => { const s = typeof d === "string" ? d : d.toString(); if (mws) { try { mws.send(s); } catch { /* */ } } else early.push(s); }); try { const h = { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": "203.0.113.9" }; if (req.headers["sec-websocket-protocol"]) h["Sec-WebSocket-Protocol"] = req.headers["sec-websocket-protocol"]; const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: h }); mws = r.webSocket; if (!mws) { client.close(); return; } mws.accept(); mws.addEventListener("message", (e) => { try { client.send(e.data); } catch { /* */ } }); mws.addEventListener("close", () => { try { client.close(); } catch { /* */ } }); for (const s of early.splice(0)) { try { mws.send(s); } catch { /* */ } } client.on("close", () => { try { mws.close(); } catch { /* */ } }); } catch { try { client.close(); } catch { /* */ } } }); });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
const post = async (p, a, b, h = {}) => J(await mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${(++ipn) % 250 + 1}`, ...auth(a), ...h }, body: JSON.stringify(b || {}) }));
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret, name: n }; };

const CONTRAST_FN = (root) => {
  const parse = (c) => { const m = (c.match(/[\d.]+/g) || [0, 0, 0]).map(Number); if (/^color\(srgb/.test(c)) return { r: m[0] * 255, g: m[1] * 255, b: m[2] * 255, a: m[3] == null ? 1 : m[3] }; return { r: m[0], g: m[1], b: m[2], a: m[3] == null ? 1 : m[3] }; };
  const over = (f, b) => { const a = f.a + b.a * (1 - f.a); const mix = (x, y) => (x * f.a + y * b.a * (1 - f.a)) / (a || 1); return { r: mix(f.r, b.r), g: mix(f.g, b.g), b: mix(f.b, b.b), a }; };
  const chan = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const lum = (c) => 0.2126 * chan(c.r) + 0.7152 * chan(c.g) + 0.0722 * chan(c.b);
  // a gradient background counts as its darkest/lightest stop vs the text (worst case)
  const grad = (cs) => { const m = cs.backgroundImage.match(/rgba?\([^)]+\)/g); return m ? m.map(parse) : null; };
  const effBg = (el) => { const layers = []; let n = el; while (n) { const cs = getComputedStyle(n); const g = grad(cs); if (g && g.length) { layers.push(g); break; } const p = parse(cs.backgroundColor); if (p.a > 0) layers.push([p]); if (p.a >= 1) break; n = n.parentElement; } const outs = [[{ r: 255, g: 255, b: 255, a: 1 }]]; let res = [{ r: 255, g: 255, b: 255, a: 1 }]; for (let i = layers.length - 1; i >= 0; i--) { const nx = []; for (const b of res) for (const f of layers[i]) nx.push(over(f, b)); res = nx; } return res; };
  const ratioOf = (fg, bg) => { const f = over(fg, bg); const L1 = lum(f), L2 = lum(bg); return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05); };
  const bad = []; let n = 0;
  document.querySelectorAll(root).forEach((r0) => [r0, ...r0.querySelectorAll("*")].forEach((el) => {
    if (!(el instanceof HTMLElement) || el.closest("svg")) return;
    const direct = [...el.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
    if (!direct || !el.offsetParent) return;
    const cs = getComputedStyle(el); if (parseFloat(cs.fontSize) >= 24 || cs.visibility === "hidden") return;
    if (el.closest("button:disabled, [aria-disabled=true]")) return; // WCAG 1.4.3: inactive controls are exempt
    n++; const fg = parse(cs.color); const r = Math.min(...effBg(el).map((b) => ratioOf(fg, b))); if (r < 4.5) bad.push(`${(el.className && String(el.className)) || el.tagName}:"${el.textContent.trim().slice(0, 22)}" ${r.toFixed(2)}`);
  }));
  return { n, bad };
};

const browser = await blockProductionAll(await chromium.launch());
async function ctxFor(a, { w = 390, h = 844, ap = "coastal", init = {}, zoom = 1 } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: w < 720 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|services\.arcgis|nominatim|\/api\/holemap|\/api\/weather/, (r) => r.abort());
  await ctx.addInitScript(([ac, apx, ini, z]) => {
    if (!sessionStorage.getItem("__init")) { sessionStorage.setItem("__init", "1"); if (ac) localStorage.setItem("gs:account", JSON.stringify(ac)); localStorage.setItem("gs:appearance", apx); for (const [k, v] of Object.entries(ini)) localStorage.setItem(k, v); }
    if (z !== 1) document.addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = (z * 100) + "%"; document.body.style.zoom = String(z); });
  }, [a ? { id: a.id, secret: a.secret, name: a.name, username: "u" + a.id.slice(0, 6) } : null, ap, init, zoom]);
  const pg = await ctx.newPage(); pg.setDefaultTimeout(9000);
  const errs = []; pg.on("pageerror", (e) => errs.push(String(e)));
  return { ctx, pg, errs };
}
const shot = async (pg, name, full = false) => { if (SHOT) await pg.screenshot({ path: join(EVID, name + ".png"), fullPage: full }); };
const hOverflow = (pg) => pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const PERF = {};
const timeTo = async (pg, url, sel) => { const t0 = Date.now(); await pg.goto(url, { waitUntil: "domcontentloaded" }); await pg.waitForSelector(sel, { timeout: 15000 }); return Date.now() - t0; };

console.log("DESK8 running-app gate: desktop shell, Course Management, outings, statuses, contrast");

// ---------------------------------------------------------------- setup
const OWN = await acct("Olive Owner");
const ORG = (await post("/api/org/create", OWN, { name: "Lakeside GC" })).orgId;
ok(!!ORG, "setup: club created");
const startsAt = Date.now() + 3600000;
const adm = (code) => (b) => post(`/api/org/${ORG}/tournament/${code}/admin`, OWN, b);
const G = []; for (const n of ["Ava Reed", "Ben Cole", "Cal Diaz", "Dee Park"]) G.push(await acct(n));
// TP: published, entries open, nothing played.   TL: started (live), no scores yet.
let r = await post(`/api/org/${ORG}/tournament`, OWN, { cfg: { name: "Spring Medal", startsAt, course: TCOURSE, format: "net", groupSize: 4, checkin: "off" } });
const TP = r.code; await adm(TP)({ action: "publish" });
r = await post(`/api/org/${ORG}/tournament`, OWN, { cfg: { name: "Club Championship", startsAt, course: TCOURSE, format: "net", groupSize: 4, checkin: "off" } });
const TL = r.code; await adm(TL)({ action: "publish" });
for (let i = 0; i < 4; i++) await post(`/api/tournament/${TL}/register`, G[i], { name: G[i].name, hcpIndex: 6 + i });
await adm(TL)({ action: "drawGroups", order: "registration" });
r = await adm(TL)({ action: "start" }); ok(r.ok, "setup: Club Championship started");
const keyP = (await post(`/api/org/${ORG}/tournament/${TP}/share`, OWN, { action: "create" })).key;
const keyL = (await post(`/api/org/${ORG}/tournament/${TL}/share`, OWN, { action: "create" })).key;
ok(!!keyP && !!keyL, "setup: spectator links for both tournaments");
const lg = await post(`/api/org/${ORG}/league`, OWN, { name: "Tuesday League" });
const cup = await post(`/api/org/${ORG}/cup`, OWN, { cfg: { name: "Lakeside Member Cup" } });
ok(lg.ok && cup.ok && cup.code, "setup: club league and club Ryder Cup " + JSON.stringify({ lg: lg.error, cup: cup.error }));
const outPayload = { name: "Charity Scramble", date: new Date().toISOString().slice(0, 10), formats: { net: true }, games: {}, outing: true, roundType: "outing", groupCount: 4, handicapMode: "perhole", course: LAKE.holes, lat: LAKE.lat, lng: LAKE.lng, courseName: LAKE.name, customCard: { reason: "test scorecard" }, teeName: "Blue", tees: LAKE.tees, defaultTee: "Blue", players: [] };
const out = await post(`/api/org/${ORG}/outing`, OWN, outPayload);
ok(!!out.code, "setup: club outing");
// History: a few rounds stored on the device (the History list + review split).
const d0 = Date.now() - 86400000 * 3;
const ROUNDS = [
  { code: "RHIST1", me: "p1", courseName: "Lakeside Golf Club", customCard: { reason: "test scorecard" }, name: "Lakeside Golf Club", course: LAKE.holes.slice(0, 9).map((h) => ({ num: h.num, par: h.par })), scores: { p1: Object.fromEntries(NUMS.slice(0, 9).map((n) => [n, PARS[n - 1] + (n % 3 === 0 ? 1 : 0)])) }, endedAt: d0, savedAt: d0 },
  { code: "RHIST2", me: "p1", courseName: "Riverside Links", customCard: { reason: "test scorecard" }, name: "Riverside Links", course: LAKE.holes.slice(0, 9).map((h) => ({ num: h.num, par: h.par })), scores: { p1: Object.fromEntries(NUMS.slice(0, 9).map((n) => [n, PARS[n - 1]])) }, endedAt: d0 - 86400000, savedAt: d0 - 86400000 },
  { code: "RHIST3", me: "p1", courseName: "Maple Hills", customCard: { reason: "test scorecard" }, name: "Maple Hills", course: LAKE.holes.slice(0, 9).map((h) => ({ num: h.num, par: h.par })), scores: { p1: { 1: 5, 2: 5 } }, savedAt: d0 - 2 * 86400000 },
];
const INIT = { "gs:rounds": JSON.stringify(ROUNDS), "gs:club-member": "1" };

const GOLFER_SCREENS = [["home", "", ".gs2home"], ["history", "#/history", ".hist-list"], ["stats", "#/stats", ".dash-head"], ["cup", "#/cup", ".dash-head, .cupx, .cup-load"], ["tournaments", "#/tournaments", ".tn-hub, .tn-frame"], ["leagues", "#/leagues", ".lgx, .dash-head"], ["settings", "#/profile", ".dash-head, .pf"], ["bag", "#/bag", ".mybag"]];
const NAV_ID = { home: "everyday", history: "history", stats: "stats", cup: "cup", tournaments: "tournaments", leagues: "leagues", settings: "settings", bag: "bag" };

try {
  // ================================================================ 1. responsive golfer shell
  for (const w of [1280, 1440]) {
    const C = await ctxFor(OWN, { w, h: 900, init: INIT });
    for (const [id, hash, sel] of GOLFER_SCREENS) {
      const ms = await timeTo(C.pg, `${base}/${hash}`, sel); if (w === 1280) PERF[`golfer_${id}_1280`] = ms;
      await C.pg.waitForSelector(".dk-rail"); await sleep(250);
      const m = await C.pg.evaluate(() => {
        const rail = document.querySelector(".dk-rail").getBoundingClientRect(); const fr = document.querySelector(".dk-main .frame"); const f = fr ? fr.getBoundingClientRect() : { width: 0, left: 0 };
        const main = document.querySelector(".dk-main").getBoundingClientRect();
        const cur = document.querySelector(".dk-rail [aria-current=page]")?.getAttribute("data-nav") || null;
        const shellBg = getComputedStyle(document.querySelector(".dk-main > .gs") || document.body).backgroundImage;
        const menuBtn = document.querySelector(".gs-topbar-btn"); const menuVis = menuBtn ? (!!menuBtn.offsetParent && getComputedStyle(menuBtn).visibility !== "hidden") : false;
        return { rail: rail.width, frame: f.width, main: main.width, gutter: (main.width - f.width) / 2, cur, shellBg, menuVis };
      });
      ok(m.rail >= 230 && m.frame >= (id === "home" ? 620 : 700), `${w} ${id}: persistent rail (${m.rail}px) and a content column that uses the width (${Math.round(m.frame)}px, was a 440 px phone column)`);
      ok(m.gutter <= 300, `${w} ${id}: no huge empty gutters (${Math.round(m.gutter)} px each side)`);
      ok(m.cur === NAV_ID[id], `${w} ${id}: the rail marks the current screen (${m.cur})`);
      ok(m.shellBg === "none", `${w} ${id}: page surface, not the green phone-frame field`);
      ok(!m.menuVis, `${w} ${id}: no second menu button beside the rail (one golfer menu)`);
      ok(await hOverflow(C.pg) <= 0, `${w} ${id}: no horizontal overflow`);
      if (SHOT && (w === 1280 || id === "history" || id === "stats")) await shot(C.pg, `golfer_${id}_${w}_signature`);
    }
    // History list | review: the review opens beside the list
    await C.pg.goto(`${base}/#/history`); await C.pg.waitForSelector(".hist-card");
    ok(await C.pg.locator(".hist-aside-empty").count() === 1, `${w} History: an empty review pane invites a selection`);
    await C.pg.locator(".hist-open").first().click(); await C.pg.waitForSelector(".hist-aside .rd-title");
    ok(await C.pg.locator(".hist-list").isVisible() && await C.pg.locator(".hist-card.on").count() === 1, `${w} History: the review opens BESIDE the list, the selected row is marked`);
    // [P9-INTEG] History moves focus in a setTimeout(0) after the review renders (History.tsx WS-H focus effect). Reading
    // activeElement immediately after the heading appears raced that timer under load (2 of 6 runs failed, both on this
    // check). Wait up to 2 s for the focus move: still fails if focus never reaches the heading.
    ok(await C.pg.waitForFunction(() => document.activeElement?.classList.contains("rd-title"), null, { timeout: 2000 }).then(() => true, () => false), `${w} History: focus moves to the review heading`);
    await shot(C.pg, `history_split_${w}_signature`);
    await C.pg.locator(".hist-aside-h button").click(); await sleep(150);
    ok(await C.pg.locator(".hist-aside-empty").count() === 1, `${w} History: Close returns the pane to its empty state`);
    // Course data admin lives in the rail for club members and still opens Home's sheet
    if (w === 1280) {
      await C.pg.goto(`${base}/#/stats`); await C.pg.waitForSelector(".dk-rail [data-nav=course-admin]");
      await C.pg.locator(".dk-rail [data-nav=course-admin]").click(); await C.pg.waitForSelector(".cda-authcard .admin-pw", { timeout: 6000 }).catch(() => {});
      ok(await C.pg.locator(".cda-authcard .admin-pw").count() === 1 && /#\/admin/.test(C.pg.url()), "rail: Course Data Admin opens the full-screen platform workspace sign-in (P12 §3; no functionality lost with the hamburger hidden)");
      // the round / hole view is never wrapped
      await C.pg.goto(`${base}/#/r/${out.code}`); await sleep(1500);
      ok(await C.pg.locator(".dk-rail").count() === 0, "the round view keeps its approved layout (no rail)");
      // Course Management keeps its own shell
      await C.pg.goto(`${base}/#/org`); await C.pg.waitForSelector(".cm-side");
      ok(await C.pg.locator(".dk-rail").count() === 0, "Course Management keeps its own shell (no second rail)");
    }
    ok(C.errs.length === 0, `${w}: no page errors ${C.errs.slice(0, 2).join(" | ")}`);
    await C.ctx.close();
  }
  for (const [w, h] of [[390, 844], [320, 700], [768, 1024]]) {
    const C = await ctxFor(OWN, { w, h, init: INIT });
    for (const [id, hash, sel] of GOLFER_SCREENS.slice(0, 4)) {
      await C.pg.goto(`${base}/${hash}`); await C.pg.waitForSelector(sel); await sleep(200);
      const m = await C.pg.evaluate(() => ({ rail: document.querySelectorAll(".dk-rail").length, frame: document.querySelector(".frame")?.getBoundingClientRect().width || 0 }));
      ok(m.rail === 0 && m.frame <= 440, `${w} ${id}: mobile-first layout unchanged (no rail, ${Math.round(m.frame)} px column)`);
      ok(await hOverflow(C.pg) <= 0, `${w} ${id}: no horizontal overflow`);
      if (w !== 390 || id === "history") await shot(C.pg, `golfer_${id}_${w}_signature`);
    }
    await C.pg.goto(`${base}/#/history`); await C.pg.waitForSelector(".hist-card"); await C.pg.locator(".hist-open").first().click();
    await C.pg.waitForSelector(".rd-title"); ok(await C.pg.locator(".hist-list").count() === 0, `${w} History: the review is full screen on a phone (unchanged)`);
    await C.ctx.close();
  }

  // ================================================================ 2. Course Management
  const exits = (pg) => pg.evaluate(() => [...document.querySelectorAll("button, a")].filter((e) => e.offsetParent && /GS2 Golf/.test(e.textContent || "") && getComputedStyle(e).visibility !== "hidden").length);
  {
    const D = await ctxFor(OWN, { w: 1280, h: 860 });
    PERF.cm_overview_1280 = await timeTo(D.pg, `${base}/#/org`, ".cm-hero");
    await D.pg.waitForSelector('[data-testid="cmd-card-tournaments"]'); await sleep(400);
    ok(await exits(D.pg) === 1 && await D.pg.locator(".cm-side .cm-backgolf").count() === 1, `desktop CM: exactly one exit (sidebar "Back to GS2 Golf"; the top-bar "GS2 Golf" duplicate is gone) — ${await exits(D.pg)}`);
    const stats = await D.pg.evaluate(() => [...document.querySelectorAll(".cmd-cards > *")].map((e) => e.tagName));
    ok(stats.length === 6 && stats.every((t) => t === "BUTTON"), `CM Overview: every summary opens its detail view (${stats.join(",")})`);
    const cardTxt = async (k) => (await D.pg.locator(`[data-testid="cmd-card-${k}"]`).innerText()).replace(/\s+/g, " ").trim(); // P13: one card per format
    const ctxt = [await cardTxt("tournaments"), await cardTxt("leagues"), await cardTxt("cups")].join(" | ");
    ok(/Tournaments 2\b/.test(ctxt) && /Leagues 1\b/.test(ctxt) && /Ryder Cup 1\b/.test(ctxt), `CM Overview: each format shows its own count (${ctxt.replace(/\s+/g, " ")})`);
    await shot(D.pg, "cm_overview_1280_signature");
    await D.pg.locator('[data-testid="cmd-card-outings"]').click(); await D.pg.waitForSelector(".od-row");
    ok(await D.pg.locator(".cm-top h1", { hasText: "Outings" }).count() === 1, "CM Overview: the Outings summary opens Outings");
    // one event row everywhere
    ok(await D.pg.locator(".od-row.ev-row").count() >= 1 && await D.pg.locator(".ev-wrap .ev-sec", { hasText: "Live Course" }).count() >= 1, "Outings: the shared event row, Live Course as its own button");
    await shot(D.pg, "cm_outings_1280_signature");
    await D.pg.locator(".cm-side .cm-nav button", { hasText: "Tournaments" }).click(); await D.pg.waitForSelector(".t5-orgtour-row");
    await D.pg.waitForFunction(() => document.querySelectorAll(".t5-orgtour-row .cc-chip").length >= 2, null, { timeout: 9000 }).catch(() => {});
    ok(await D.pg.locator(".t5-orgtour-row.ev-row").count() === 2, "Tournaments: the shared event row");
    const chips = await D.pg.locator(".t5-orgtour-row .cc-chip").allInnerTexts();
    ok(chips.includes("Live") && chips.some((c) => /Registration open|Scheduled/.test(c)), `Tournaments: rows use the shared public status words (${chips.join(" / ")})`);
    await shot(D.pg, "cm_tournaments_1280_signature");
    await D.pg.locator(".cm-side .cm-nav button", { hasText: "Leagues" }).click(); await D.pg.waitForSelector(".cc-row");
    ok(await D.pg.locator(".ev-row", { hasText: "Tuesday League" }).count() === 1, "Leagues: the shared event row");
    await D.pg.locator(".cm-side .cm-nav button", { hasText: "Ryder Cup" }).click(); await D.pg.waitForSelector(".ev-row");
    ok(await D.pg.locator(".ev-row", { hasText: "Lakeside Member Cup" }).count() === 1, "Ryder Cup: the shared event row");
    await shot(D.pg, "cm_cups_1280_signature");
    await D.pg.locator(".cm-side .cm-nav button", { hasText: "Settings" }).click(); await sleep(400);
    ok(await D.pg.locator(".cm-content", { hasText: "Back to GS2 Golf" }).count() === 0, "CM Settings: no third exit row");
    // club Ryder Cup: staff are not asked to join on the board
    await D.pg.locator(".cm-side .cm-nav button", { hasText: "Ryder Cup" }).click(); await D.pg.waitForSelector(".ev-row");
    await D.pg.locator(".ev-row", { hasText: "Lakeside Member Cup" }).click(); await D.pg.waitForURL(/#\/cup\//, { timeout: 9000 }); await D.pg.waitForSelector(".cuph, .cupx", { timeout: 12000 }); await sleep(900);
    ok(await D.pg.locator(".cup-join").count() === 0, "club Cup board: non-playing staff are not asked to \"Join this Cup — Playing too?\"");
    await shot(D.pg, "cup_board_staff_1280_signature");
    const setupBtn = D.pg.getByRole("button", { name: /^Set ?up|Setup|Manage/ }).first();
    if (await setupBtn.count()) { await setupBtn.click(); await sleep(600); }
    // P15-E: the club's staff run the Cup and never join it from Course Management (Package 8 offered "I'm playing too" here)
    ok(await D.pg.locator(".cup-panel").count() === 1 && await D.pg.locator(".d8-playtoo, .cup-join").count() === 0 && await D.pg.locator("text=/playing too/i").count() === 0, "club Cup setup: staff are never offered a seat");
    ok(D.errs.length === 0, "desktop CM: no page errors " + D.errs.slice(0, 2).join(" | "));
    await D.ctx.close();
  }
  for (const [w, h] of [[390, 844], [320, 700]]) {
    const M = await ctxFor(OWN, { w, h });
    PERF[`cm_overview_${w}`] = await timeTo(M.pg, `${base}/#/org`, ".cm-hero");
    await M.pg.waitForSelector('[data-testid="cmd-card-tournaments"]'); await sleep(300);
    ok(await exits(M.pg) === 1 && await M.pg.locator(".cm-top .cm-exit").count() === 1, `${w} CM: exactly one exit (top bar)`);
    await M.pg.locator(".cm-hamb").click(); await sleep(300);
    ok(await M.pg.locator(".cm-drawer-panel .cm-backgolf").count() === 0, `${w} CM: the drawer does not repeat the exit`);
    await M.pg.keyboard.press("Escape"); await sleep(250);
    const sub = await M.pg.evaluate(() => { const e = document.querySelector(".cm-top .sub"); return e ? e.getBoundingClientRect().height : 0; });
    ok(sub <= 18, `${w} CM: the title subtitle stays on one line (${sub}px)`);
    await M.pg.locator(".cm-botnav button", { hasText: "Events" }).click(); await M.pg.waitForSelector(".cc-switch");
    await M.pg.locator(".cc-switch button", { hasText: "Tournaments" }).click(); await M.pg.waitForFunction(() => document.querySelectorAll(".t5-orgtour-row .cc-chip").length >= 2, null, { timeout: 9000 }).catch(() => {});
    const nm = await M.pg.evaluate(() => [...document.querySelectorAll(".t5-orgtour-row .nm")].map((e) => e.scrollWidth <= e.clientWidth + 1));
    ok(nm.length === 2 && nm.every(Boolean), `${w} CM tournament rows: names are not squeezed by the status chip (${JSON.stringify(nm)})`);
    const sw = await M.pg.evaluate(() => { const s = document.querySelector(".cc-switch"); return { over: s.scrollWidth - s.clientWidth, clipped: [...s.querySelectorAll("button")].filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent) }; });
    ok(sw.over <= 0 && sw.clipped.length === 0, `${w} CM Compete switch: all four fit, none clipped (${JSON.stringify(sw)})`);
    ok(await hOverflow(M.pg) <= 0, `${w} CM: no horizontal overflow`);
    await shot(M.pg, `cm_compete_${w}_signature`);
    await M.pg.locator(".cc-switch button", { hasText: "Outings" }).click(); await M.pg.waitForSelector(".od-row");
    ok(await hOverflow(M.pg) <= 0, `${w} CM Outings: no horizontal overflow with the row + Live Course button`);
    await shot(M.pg, `cm_outings_${w}_signature`);
    await M.ctx.close();
  }

  // ================================================================ 3. outings: one dashboard, clear disabled state
  {
    const O = await ctxFor(OWN, { w: 390, h: 844 });
    await O.pg.goto(`${base}/#/outing`); await O.pg.waitForSelector(".inav-builder", { timeout: 12000 });
    ok(/#\/org\/new-outing$/.test(O.pg.url()), "old #/outing link still lands in the Course Management builder");
    await O.pg.waitForSelector(".d8-cta");
    const dis = await O.pg.evaluate(() => { const b = document.querySelector(".d8-cta"); const cs = getComputedStyle(b); return { disabled: b.disabled, opacity: cs.opacity, why: document.querySelector(".d8-why")?.textContent || "", desc: b.getAttribute("aria-describedby") }; });
    ok(dis.disabled && dis.opacity === "1" && /Pick a course/.test(dis.why) && dis.desc === "d8-why", `outing builder: disabled Create is clearly disabled, full opacity, with a concise reason (${JSON.stringify(dis)})`);
    await shot(O.pg, "outing_builder_disabled_390_signature");
    await O.pg.locator(".inav-builder .searchbox input").fill("Lake"); await O.pg.waitForSelector(".hit"); await O.pg.locator(".hit").first().click(); await O.pg.waitForSelector(".picked");
    ok(await O.pg.locator(".d8-why").count() === 0 && !(await O.pg.locator(".d8-cta").isDisabled()), "outing builder: once a course is picked the reason disappears and Create is enabled");
    await O.pg.locator(".inav-builder input[placeholder*='Charity']").fill("Member Guest");
    await O.pg.locator(".d8-cta").click(); await O.pg.waitForURL(/#\/org\/outing\//, { timeout: 12000 }).catch(() => {});
    ok(/#\/org\/outing\/[^/]+\/[A-Z0-9]+$/.test(O.pg.url()), `creating an outing opens its Course Management Outings detail (${O.pg.url().split("#")[1]})`);
    await O.pg.waitForSelector(".od-head", { timeout: 12000 }).catch(() => {});
    ok(await O.pg.locator(".od-head").count() === 1 && await O.pg.locator(".regcard").count() === 0, "one outing management dashboard: the CM detail, not the old cockpit");
    await shot(O.pg, "outing_created_detail_390_signature");
    await O.ctx.close();
    // a golfer WITHOUT a club: the old link opens a private outing, private by default (no organizer picker, no club)
    const SOLO = await acct("Sol Golfer");
    const P = await ctxFor(SOLO, { w: 390, h: 844 });
    await P.pg.goto(`${base}/#/outing`); await P.pg.waitForSelector(".d8-private", { timeout: 12000 }).catch(() => {});
    ok(await P.pg.locator(".d8-private").count() === 1 && await P.pg.locator(".inav-embed .field span", { hasText: "Organizer" }).count() === 0, "no club: a private outing by default, said in one line (no \"Just me\" picker)");
    await P.pg.waitForSelector(".d8-cta").catch(() => {});
    await P.pg.locator(".inav-embed .searchbox input").fill("Lake"); await P.pg.waitForSelector(".hit"); await P.pg.locator(".hit").first().click(); await P.pg.waitForSelector(".picked");
    await P.pg.locator(".d8-cta").click(); await P.pg.waitForSelector(".regcard", { timeout: 12000 }).catch(() => {});
    ok(await P.pg.locator(".regcard").count() === 1, "no club: the private outing is created and its sign-up card opens (no club event created)");
    await shot(P.pg, "outing_private_390_signature");
    await P.ctx.close();
  }

  // ================================================================ 4. statuses: one public status everywhere
  {
    const V = await ctxFor(null, { w: 390, h: 844 });
    for (const [code, key, want] of [[TP, keyP, /^(Registration open|Scheduled)$/], [TL, keyL, /^Live$/]]) {
      await V.pg.goto(`${base}/#/watch/${ORG}/${key}`); await V.pg.waitForSelector(".t5-pub-st", { timeout: 12000 }); await sleep(500);
      const s = await V.pg.evaluate(() => ({ pill: [...document.querySelector(".t5-pub-st").childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").trim(), st: document.querySelector(".t5-pub-st").getAttribute("data-status"), foot: document.querySelector(".t5-pub-foot").textContent, cells: [...document.querySelectorAll(".t5-pub-row:not(.th) span")].map((e) => e.textContent.trim()).filter((t) => /^[-–—]$/.test(t)) }));
      ok(want.test(s.pill), `spectator board ${code}: pill "${s.pill}"`);
      ok(s.st === "live" ? /Live, provisional/.test(s.foot) : !/live/i.test(s.foot), `spectator board ${code}: the footer agrees with the pill (${s.pill} / ${s.foot})`);
      ok(s.cells.every((c) => c === "–"), `spectator board ${code}: one dash glyph for empty cells (${[...new Set(s.cells)].join("")})`);
      await shot(V.pg, `watch_${s.st}_390_signature`);
    }
    await V.ctx.close();
    const E = await ctxFor(OWN, { w: 1280, h: 900 });
    await E.pg.goto(`${base}/#/t/${TL}`); await E.pg.waitForSelector(".tn-hero-top .tn-chip", { timeout: 12000 });
    const chip = (await E.pg.locator(".tn-hero-top .tn-chip").first().innerText()).trim();
    ok(/^Live/.test(chip), `event page says the same as the public board (${chip})`);
    await shot(E.pg, "tournament_event_1280_signature");
    await E.ctx.close();
  }

  // ================================================================ 5. contrast, all three appearances; 1.3x text
  for (const ap of ["coastal", "apex", "lowpower"]) {
    for (const [w, h] of [[390, 844], [1280, 860]]) {
      const C = await ctxFor(OWN, { w, h, ap, init: INIT });
      const sweep = async (label, url, ready, root) => {
        await C.pg.goto(`${base}/${url}`); await C.pg.waitForSelector(ready, { timeout: 12000 }).catch(() => {}); await sleep(500);
        const r = await C.pg.evaluate(CONTRAST_FN, root);
        ok(r.n > 0 && r.bad.length === 0, `${ap} ${w} ${label}: small text >= 4.5:1 (${r.n} checked) ${r.bad.slice(0, 4).join(" | ")}`);
      };
      await sweep("CM overview (role tag)", "#/org/overview", ".cm-hero", ".cm-main");
      await sweep("CM staff (role tags)", "#/org/staff", ".cm-content .cm-roster", ".cm-main");
      await sweep("CM Live Course (helper text)", "#/org/live", ".cm-content", ".cm-main");
      await sweep("CM clubhouse", "#/org/clubhouse", ".cm-content", ".cm-main");
      await sweep("CM leagues (empty + rows)", "#/org/leagues", ".cc-panel", ".cm-main");
      await sweep("CM outing builder", "#/org/new-outing", ".d8-cta", ".cm-main");
      if (w === 1280) { await sweep("desktop rail + History", "#/history", ".dk-rail", "body"); await sweep("desktop Stats", "#/stats", ".dk-rail", ".dk-main"); }
      if (w === 390 || ap !== "coastal") {
        await C.pg.goto(`${base}/#/org/overview`); await C.pg.waitForSelector(".cm-hero"); await sleep(400); await shot(C.pg, `cm_overview_${w}_${ap}`);
        await C.pg.goto(`${base}/#/org/staff`); await sleep(700); await shot(C.pg, `cm_staff_${w}_${ap}`);
        if (w === 1280) { await C.pg.goto(`${base}/#/history`); await C.pg.waitForSelector(".hist-card"); await C.pg.locator(".hist-open").first().click(); await sleep(400); await shot(C.pg, `history_split_${w}_${ap}`); await C.pg.goto(`${base}/`); await sleep(700); await shot(C.pg, `golfer_home_${w}_${ap}`); }
      }
      await C.ctx.close();
    }
  }
  for (const [w, h] of [[390, 844], [1280, 900]]) {
    const Z = await ctxFor(OWN, { w, h, init: INIT, zoom: 1.3 });
    for (const [lab, url, sel] of [["CM overview", "#/org/overview", ".cm-hero"], ["CM compete", "#/org/tournaments", ".t5-orgtour"], ["History", "#/history", ".hist-card"], ["Stats", "#/stats", ".dash-head"]]) {
      await Z.pg.goto(`${base}/${url}`); await Z.pg.waitForSelector(sel, { timeout: 12000 }); await sleep(400);
      ok(await hOverflow(Z.pg) <= 1, `1.3x text ${w} ${lab}: no horizontal overflow`);
      if (lab === "CM compete" && w === 390) { const c = await Z.pg.evaluate(() => [...document.querySelectorAll(".cc-switch button")].filter((b) => b.scrollWidth > b.clientWidth + 1).length); ok(c === 0, `1.3x text 390: the Compete switch still fits (${c} clipped)`); }
      await shot(Z.pg, `zoom130_${lab.toLowerCase().replace(/\s+/g, "_")}_${w}_signature`);
    }
    await Z.ctx.close();
  }
} catch (e) { FAIL++; console.log("  FAIL: exception", e && e.stack || e); }

writeFileSync(join(EVID, "render_timings.json"), JSON.stringify(PERF, null, 1));
console.log("render (navigation -> meaningful content, ms):", JSON.stringify(PERF));
await browser.close(); await mf.dispose(); server.close();
console.log(`\nDESK8 running-app gate: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
