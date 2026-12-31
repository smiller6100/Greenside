// COURSE-COMP — RUNNING-APP gate. Course Management as one console for club competitions, driven in the real SPA
// against the real Worker + Organization / League / CupEvent / GolfRound objects (miniflare):
//   1. Overview: no "Planned" placeholder; Competitions stat; the nav groups Events (Outings, Tournaments, Leagues,
//      Ryder Cup) / On the course / Club; render time to meaningful content
//   2. TOURNAMENT — staff create it from Course Management > Tournaments (its own section, not under Outings) through
//      the shared setup, publish, Back returns to the Tournaments section; entries, groups, start, scores, and the
//      staff leaderboard; official result; correction
//   3. LEAGUE — staff create it from Course Management > Leagues (inline create), land in the SAME Leagues screen as
//      its admin; season, weekly event, roster, cards filed; the weekly leaderboard; Back returns to Leagues
//   4. RYDER CUP — staff create it from Course Management > Ryder Cup through the SAME Cup create screen (club mode);
//      roster, session, match, scores over the real socket; the Cup board shows the score; Back returns to Ryder Cup
//   5. PRIVATE events (a golfer's tournament, league and Cup at this course) appear in NO course-managed list, and the
//      club's manager has no Manage on the private tournament; the golfer sees "Private · you organize"
//   8. FACSEC8 — staff revocation: a manager's per-staff grant (opened from Course Management) stops working the moment the
//      owner removes them in Staff; their open Cup / league screens say so and point back to Course Management
//   6. a viewer sees status rows read-only (no create, no console); premium checks: no horizontal scroll at 320/390,
//      tap targets >= 44 px, small text >= 4.5:1 in Signature / Daylight / Battery, screenshots 390 + 1280
// Run from greenside/ after building: npx vite build && npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node ux/coursecomp_app_test.mjs        (CC_PORT to pin the port; SHOTS=0 to skip screenshots)
import { seedCourse } from "../worker/_seed.mjs";
import { blockProduction } from "./p12_netguard.mjs";
import { evidenceDir } from "./evidence_dir.mjs";
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { autoAnswerAsk } from "./m9_ask.mjs";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.CC_PORT), DO = (c) => ({ className: c, useSQLite: true });
const EVID = evidenceDir(ROOT, "coursecomp"); const SHOT = process.env.SHOTS !== "0"; mkdirSync(EVID, { recursive: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
const NUMS = PARS.map((_, i) => i + 1);
const LAKE = { customCard: { reason: "test scorecard" }, id: "lake1", name: "Lakeside Golf Club", where: "Lakeside, WI", lat: 43.1, lng: -88.1,
  holes: PARS.map((par, i) => ({ num: i + 1, par, si: SI[i] })),
  tees: [{ name: "Blue", rating: 72.3, slope: 131, holes: PARS.map((_, i) => ({ num: i + 1, yards: 380 })) }], defaultTee: "Blue" };
await seedCourse(mf, { name: LAKE.name, where: LAKE.where, lat: LAKE.lat, lng: LAKE.lng, holes: LAKE.holes.map((h) => ({ ...h, yards: 380 })), tees: LAKE.tees.map((t) => ({ ...t, holes: LAKE.holes.map((h) => ({ ...h, yards: 380 })) })), defaultTee: "Blue" });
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
server.on("upgrade", (req, socket, head) => { wss.handleUpgrade(req, socket, head, async (client) => { const early = []; let mws = null; client.on("message", (d) => { const s = typeof d === "string" ? d : d.toString(); if (mws) { try { mws.send(s); } catch { /* */ } } else early.push(s); }); try { const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": "203.0.113.9" } }); mws = r.webSocket; if (!mws) { client.close(); return; } mws.accept(); mws.addEventListener("message", (e) => { try { client.send(e.data); } catch { /* */ } }); mws.addEventListener("close", () => { try { client.close(); } catch { /* */ } }); for (const s of early.splice(0)) { try { mws.send(s); } catch { /* */ } } client.on("close", () => { try { mws.close(); } catch { /* */ } }); } catch { try { client.close(); } catch { /* */ } } }); });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
const post = async (p, a, b, h = {}) => J(await mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${(++ipn) % 250 + 1}`, ...auth(a), ...h }, body: JSON.stringify(b || {}) }));
const get = async (p, a, h = {}) => J(await mf.dispatchFetch(base + p, { headers: { "cf-connecting-ip": `198.51.100.${(++ipn) % 250 + 1}`, ...auth(a), ...h } }));
const rnd = (n = 10) => Math.random().toString(36).slice(2, 2 + n);
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret, name: n }; };
async function member(org, A, role, name) { const m = await acct(name || role); const inv = await post(`/api/org/${org}/invite`, A, { role }); await post(`/api/org/${org}/accept`, m, { code: inv.code }); return m; }
const iso = (d) => { const p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const TODAY = iso(new Date()), START = iso(new Date(Date.now() - 20 * 86400000)), END = iso(new Date(Date.now() + 80 * 86400000));

const CONTRAST_FN = (root) => {
  const parse = (c) => { const m = (c.match(/[\d.]+/g) || [0, 0, 0]).map(Number); if (/^color\(srgb/.test(c)) return { r: m[0] * 255, g: m[1] * 255, b: m[2] * 255, a: m[3] == null ? 1 : m[3] }; return { r: m[0], g: m[1], b: m[2], a: m[3] == null ? 1 : m[3] }; };
  const over = (f, b) => { const a = f.a + b.a * (1 - f.a); const mix = (x, y) => (x * f.a + y * b.a * (1 - f.a)) / (a || 1); return { r: mix(f.r, b.r), g: mix(f.g, b.g), b: mix(f.b, b.b), a }; };
  const chan = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const lum = (c) => 0.2126 * chan(c.r) + 0.7152 * chan(c.g) + 0.0722 * chan(c.b);
  const effBg = (el) => { const layers = []; let n = el; while (n) { const cs = getComputedStyle(n); const p = parse(cs.backgroundColor); if (p.a > 0) layers.push(p); n = n.parentElement; } let b = { r: 0, g: 0, b: 0, a: 1 }; for (let i = layers.length - 1; i >= 0; i--) b = over(layers[i], b); return b; };
  const ratio = (el) => { const fg = parse(getComputedStyle(el).color); const bg = effBg(el); const f = over(fg, bg); const L1 = lum(f), L2 = lum(bg); return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05); };
  const bad = []; let n = 0;
  document.querySelectorAll(root).forEach((r0) => r0.querySelectorAll("*").forEach((el) => {
    if (!(el instanceof HTMLElement) || el.closest("svg")) return;
    const direct = [...el.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
    if (!direct || !el.offsetParent) return;
    if (parseFloat(getComputedStyle(el).fontSize) >= 24) return;
    n++; const r = ratio(el); if (r < 4.5) bad.push(`${el.className || el.tagName}:"${el.textContent.trim().slice(0, 18)}" ${r.toFixed(2)}`);
  }));
  return { n, bad };
};

const browser = await chromium.launch();
async function ctxFor(a, { w = 390, h = 844, ap = "coastal", init = {} } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: SHOT ? 2 : 1, hasTouch: w < 720 });
  await blockProduction(ctx); // the production site is never contacted from a test (this gate had no guard)
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|services\.arcgis|\/api\/holemap|\/api\/weather/, (r) => r.abort());
  await ctx.addInitScript(([ac, apx, ini]) => { if (!sessionStorage.getItem("__init")) { sessionStorage.setItem("__init", "1"); if (ac) localStorage.setItem("gs:account", JSON.stringify(ac)); localStorage.setItem("gs:appearance", apx); for (const [k, v] of Object.entries(ini)) localStorage.setItem(k, v); } },
    [a ? { id: a.id, secret: a.secret, name: a.name, username: "u" + a.id.slice(0, 6) } : null, ap, init]);
  const pg = await ctx.newPage(); pg.setDefaultTimeout(9000);
  pg.on("dialog", (d) => (d.type() === "prompt" ? d.accept("Committee correction") : d.accept()));
  await autoAnswerAsk(pg, "Committee correction"); // MODAL9: league reason / confirm prompts are in-app dialogs now
  const errs = []; pg.on("pageerror", (e) => errs.push(String(e)));
  return { ctx, pg, errs };
}
const shot = async (pg, name, full = true) => { if (SHOT) await pg.screenshot({ path: join(name.startsWith("facsec8_") ? EVID8 : EVID, name + ".png"), fullPage: full }); };
const EVID8 = evidenceDir(ROOT, "facsec8"); mkdirSync(EVID8, { recursive: true }); // FACSEC8 evidence
const timeTo = async (pg, url, sel) => { const t0 = Date.now(); await pg.goto(url, { waitUntil: "domcontentloaded" }); await pg.waitForSelector(sel); return Date.now() - t0; };
const navTo = async (pg, label) => {
  if (await pg.locator(".cm-side").count()) { await pg.locator(".cm-side .cm-nav button", { hasText: label }).first().click(); return; }
  await pg.locator(".cm-hamb").click(); await pg.waitForTimeout(250); await pg.locator(".cm-drawer-panel .cm-nav button", { hasText: label }).first().click(); await pg.waitForTimeout(250);
};
const PERF = {};
// CTX9 — the signed-in account's club staff grant for one event (src/lib/compContext.ts store)
const staffTok = (pg, a, kind, code) => pg.evaluate(([id, k, c]) => { try { return (JSON.parse(localStorage.getItem("gs:staff9:" + id) || "{}")[k] || {})[c]?.grant || ""; } catch { return ""; } }, [a.id, kind, code]);

console.log("COURSE-COMP running-app gate: Course Management competitions (tournament, league, Ryder Cup) + private-event exclusion");

// ---------------------------------------------------------------- setup
const OWN = await acct("Olive Owner");
const ORG = (await post("/api/org/create", OWN, { name: "Lakeside GC" })).orgId;
const MGR = await member(ORG, OWN, "manager", "Mia Manager");
const VIEW = await member(ORG, OWN, "viewer", "Vic Viewer");
const GOLF = await acct("Gail Golfer");
const players = []; for (const n of ["Ava Reed", "Ben Cole", "Cal Diaz", "Dee Park"]) players.push(await acct(n));
// The golfer's PRIVATE events, all played at Lakeside's course.
const pTour = await post("/api/tournaments/private", GOLF, { cfg: { name: "Buddies Open", startsAt: Date.now() + 86400000, course: TCOURSE, checkin: "off" }, lat: LAKE.lat, lng: LAKE.lng });
const pLeague = await post("/api/league/create", GOLF, { name: "Friday Skins" });
const pCup = await J(await mf.dispatchFetch(`${base}/api/cup/create`, { method: "POST", headers: { "content-type": "application/json", ...auth(GOLF) }, body: JSON.stringify({ name: "Lads Cup", course: { customCard: { reason: "test scorecard" }, name: LAKE.name, holes: LAKE.holes.map((h) => ({ ...h, yards: 380 })) } }) }));
ok(pTour.ok && pLeague.ok && pCup.code, "setup: golfer's private tournament, league and Cup at Lakeside");
const PRIV_NAMES = ["Buddies Open", "Friday Skins", "Lads Cup"];

try {
  // ================================================================ 1. overview + nav
  const M = await ctxFor(MGR);
  const pg = M.pg;
  PERF.overview = await timeTo(pg, `${base}/#/org`, ".cm-hero");
  await pg.waitForSelector('[data-testid="cmd-card-tournaments"]');
  ok(await pg.locator("text=/Planned/").count() === 0, "overview: no 'Planned' placeholder anywhere");
  ok((await pg.locator(".cmd-card .t").allInnerTexts()).join() === "Outings,Tournaments,Leagues,Ryder Cup,Live Course,Reports", "overview: P13 one equal card per area, every format among them; a manager, who cannot change staff, gets Reports in that place");
  ok(await pg.getByText(/Get started|Run a competition/).count() === 0, "overview: P13 no Get started section");
  await shot(pg, "overview_390_signature");
  await pg.locator(".cm-hamb").click(); await pg.waitForTimeout(300);
  const navTxt = (await pg.locator(".cm-drawer-panel .cm-nav").innerText()).replace(/\s+/g, " ");
  ok(/Events Outings Tournaments Leagues Ryder Cup/i.test(navTxt), "nav: Events group holds Outings, Tournaments, Leagues, Ryder Cup " + navTxt);
  ok(/On the course Live Course Clubhouse Reports/i.test(navTxt) && !/Planned/i.test(navTxt), "nav: On the course group; no Planned tag");
  await shot(pg, "nav_drawer_390_signature", false);
  await pg.keyboard.press("Escape"); await pg.waitForTimeout(250);
  if (await pg.locator(".cm-drawer-panel").isVisible().catch(() => false)) { await pg.mouse.click(380, 400); await pg.waitForTimeout(250); }

  // ================================================================ 2. tournament
  await pg.locator(".cm-botnav button", { hasText: "Events" }).click();
  await pg.waitForSelector(".cc-switch");
  ok(await pg.locator(".cc-switch button").count() === 4, "P13: Events holds all four formats side by side"); await pg.locator(".cc-switch button", { hasText: "Tournaments" }).click(); await pg.waitForSelector(".t5-orgtour");
  ok(await pg.locator(".cc-switch button.on", { hasText: "Tournaments" }).count() === 1, "Tournaments is its own section");
  ok(await pg.locator(".t5-orgtour").count() === 1, "Tournaments section renders the club tournaments panel");
  ok(await pg.locator(".cc-scope").count() === 1, "boundary note: private events never appear here");
  await navTo(pg, "Outings"); await pg.waitForTimeout(200);
  ok(await pg.locator(".t5-orgtour").count() === 0, "Outings no longer carries the tournaments panel");
  await pg.locator(".cm-botnav button", { hasText: "Events" }).click(); await pg.waitForSelector(".cc-switch"); await pg.locator(".cc-switch button", { hasText: "Tournaments" }).click(); await pg.waitForSelector(".t5-orgtour");
  await shot(pg, "tournaments_empty_390_signature");
  await pg.getByRole("link", { name: /New tournament/ }).click();
  await pg.waitForSelector(".tn-setup");
  await pg.getByLabel("Tournament name").fill("Lakeside Club Medal");
  await pg.getByRole("button", { name: /Choose course/ }).click();
  await pg.locator(".cp-sheet input").fill("Lakeside"); await pg.locator(".cp-sheet .ag-row", { hasText: "Lakeside Golf Club" }).click();
  await pg.locator(".cp-tees button", { hasText: "Blue" }).click().catch(() => {}); await pg.locator(".cp-sheet .ag-done").click();
  await pg.getByRole("button", { name: "Publish and open registration" }).click();
  await pg.waitForURL(/#\/t\/[A-Z0-9]+/);
  const TCODE = pg.url().split("#/t/")[1].split("?")[0];
  await pg.waitForSelector(".tn-hero .cx-title");
  ok(await pg.getByRole("tab", { name: "Manage" }).getAttribute("aria-selected") === "true", "tournament: staff land on Manage after publishing");
  ok(await pg.locator(".cc-own-chip").count() === 0, "club tournament carries no private chip");
  await pg.locator(".tn-head .backbtn").click();
  await pg.waitForSelector(".cc-switch");
  ok(await pg.locator(".cc-switch button.on", { hasText: "Tournaments" }).count() === 1, "Back from the tournament returns to Course management > Tournaments");
  await pg.waitForSelector(".t5-orgtour-row");
  ok((await pg.locator(".t5-orgtour").innerText()).includes("Lakeside Club Medal"), "the new tournament is listed with its next step");
  // entries, groups, start (the same organizer endpoints the Manage tab uses), scores over the real round socket
  for (const [i, g] of players.entries()) ok((await post(`/api/tournament/${TCODE}/register`, g, { name: g.name, hcpIndex: 6 + i * 3 })).ok, `${g.name} entered`);
  ok((await post(`/api/org/${ORG}/tournament/${TCODE}/admin`, MGR, { action: "drawGroups", order: "registration" })).ok, "staff draw groups");
  ok((await post(`/api/org/${ORG}/tournament/${TCODE}/admin`, MGR, { action: "start" })).ok, "staff start the tournament");
  for (const [i, g] of players.entries()) {
    const x = await post(`/api/tournament/${TCODE}/play`, g, {});
    const ws = (await mf.dispatchFetch(`${base}/api/round/${x.code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; ws.accept();
    const inbox = []; ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
    await sleep(20); ws.send(JSON.stringify({ type: "identify", pid: x.pid, sk: x.sk, rid: 1 }));
    for (let t = 0; t < 200 && !inbox.some((m) => m.type === "identified"); t++) await sleep(10);
    for (const h of NUMS) { const op = { opId: "op_" + rnd(12), kind: "score", player: x.pid, hole: h, value: PARS[h - 1] + (i % 3), scorer: "dev", seq: 1, basis: 0 }; ws.send(JSON.stringify({ type: "op", op })); for (let t = 0; t < 300 && !inbox.some((m) => (m.type === "opAck" || m.type === "opConflict") && m.opId === op.opId); t++) await sleep(5); }
    try { ws.close(); } catch { /* */ }
  }
  await pg.locator(".t5-orgtour-row", { hasText: "Lakeside Club Medal" }).click();
  await pg.waitForSelector(".tn-hero .cx-title");
  await pg.getByRole("tab", { name: /Leaderboard|Board/ }).first().click().catch(() => {});
  await pg.waitForSelector(".tn-lb-item", { timeout: 9000 }).catch(() => {});
  ok(await pg.locator(".tn-lb-item").count() >= 4, "tournament: staff see the live leaderboard (4 golfers)");
  await shot(pg, "tournament_leaderboard_390_signature");
  const fin = await post(`/api/org/${ORG}/tournament/${TCODE}/admin`, MGR, { action: "finalize" });
  ok(fin.ok && ["finalized", "corrected"].includes(fin.status), "tournament: results made official");
  await pg.reload({ waitUntil: "domcontentloaded" }); await pg.waitForSelector(".tn-hero");
  ok((await pg.locator(".tn-hero").innerText()).match(/Official|Final/i), "tournament: official status shown");
  await pg.locator(".tn-head .backbtn").click(); await pg.waitForSelector(".cc-switch");

  // ================================================================ 3. league
  await pg.locator(".cc-switch button", { hasText: "Leagues" }).click();
  await pg.waitForSelector(".cc-panel h3:has-text('Club leagues')");
  await pg.waitForSelector(".cc-empty");
  ok((await pg.locator(".cc-empty").innerText()).includes("No club leagues yet"), "Leagues: empty state (no planned placeholder)");
  await shot(pg, "leagues_empty_390_signature");
  await pg.getByRole("button", { name: "New league" }).click();
  await pg.getByPlaceholder(/Tuesday Men/).fill("Tuesday Men's League");
  await shot(pg, "leagues_create_390_signature");
  await pg.getByRole("button", { name: "Create and set up" }).click();
  await pg.waitForURL(/#\/leagues\/[A-Z0-9]+/);
  const LCODE = pg.url().split("#/leagues/")[1].split("?")[0];
  // CTX9 correction: this asserted the defect (the club grant stored in the golfer's personal list gs:leagues, which is
  // what put the club league in the manager's "My leagues"). The grant is staff authority: account-scoped store, and it
  // is presented with its own account.
  const LS = JSON.parse(await pg.evaluate(() => localStorage.getItem("gs:leagues") || "[]"));
  ok(!LS.some((l) => l.code === LCODE), "CTX9: the club league is NOT written into the manager's personal league list");
  const SECRET = await staffTok(pg, MGR, "league", LCODE);
  await pg.waitForSelector(".ctx9-chip", { timeout: 6000 }).catch(() => {});
  ok(!!SECRET && (await pg.locator(".ctx9-chip").count()) === 1, "league: the club league opens in the shared Leagues screen as its admin, marked Course Management");
  const ladm = (b) => post(`/api/league/${LCODE}/admin`, MGR, b, { "x-league-admin": SECRET });
  ok((await ladm({ op: "season.save", season: { name: "Summer Season", start: START, end: END, format: "net" } })).ok, "league: season set up");
  let lst = await get(`/api/league/${LCODE}/state`, MGR, { "x-league-admin": SECRET });
  const SID = lst.seasons[0].id;
  ok((await ladm({ op: "event.save", event: { seasonId: SID, date: TODAY, holes: 18, name: "Week 1" } })).ok, "league: weekly event scheduled");
  for (const [i, n] of ["Al Hart", "Bea Cole", "Cy Park"].entries()) ok((await ladm({ op: "member.save", member: { name: n, hcp: 5 + i * 4 } })).ok, `league: ${n} on the roster`);
  lst = await get(`/api/league/${LCODE}/state`, MGR, { "x-league-admin": SECRET });
  const MID = Object.fromEntries(lst.members.map((m) => [m.name, m.id])); const EV = lst.events[0].id;
  // a round played that day, scored over the real socket, filed by the admin with explicit assignments
  const course = PARS.map((par, i) => ({ num: i + 1, par, yards: 380, si: SI[i] }));
  const rr = await post("/api/round", null, { noClubAssist: true, name: "League night", courseName: LAKE.name, customCard: { reason: "test scorecard" }, teeName: "Blue", lat: LAKE.lat, lng: LAKE.lng, players: [{ id: "a", name: "Al Hart", hcp: 5 }, { id: "b", name: "Bea Cole", hcp: 9 }, { id: "c", name: "Cy Park", hcp: 13 }], course, formats: { net: true }, handicapMode: "perHole" });
  { const ws = (await mf.dispatchFetch(`${base}/api/round/${rr.code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; ws.accept(); await sleep(30);
    ["a", "b", "c"].forEach((pid, k) => PARS.forEach((par, i) => ws.send(JSON.stringify({ type: "score", playerId: pid, hole: i + 1, strokes: par + k }))));
    for (let i = 0; i < 300; i++) { const s = await get(`/api/round/${rr.code}`); if (Object.values(s.scores || {}).reduce((n, c) => n + Object.keys(c || {}).length, 0) >= 54) break; await sleep(20); }
    try { ws.close(); } catch { /* */ } }
  const sub = await post(`/api/league/${LCODE}/submit`, MGR, { roundCode: rr.code, eventId: EV, localDate: TODAY, reason: "Filed by the club (test)", override: ["date"], assign: { a: "m:" + MID["Al Hart"], b: "m:" + MID["Bea Cole"], c: "m:" + MID["Cy Park"] } }, { "x-league-admin": SECRET }); // CTX9: filed by the manager's own account
  ok(sub.ok && sub.matched === 3, "league: cards filed by the club admin " + JSON.stringify(sub).slice(0, 160));
  await pg.reload({ waitUntil: "domcontentloaded" }); await pg.waitForSelector(".lgx-season-nm");
  await pg.getByRole("tab", { name: "Schedule" }).click().catch(() => {});
  await pg.locator(".lgx-ev", { hasText: "Week 1" }).click(); await pg.waitForSelector(".lgx-board");
  const lbRows = await pg.locator(".lgx-board .lgx-tr.wk:not(.lgx-th)").count();
  ok(lbRows === 3, "league: weekly leaderboard shows the three cards");
  await shot(pg, "league_leaderboard_390_signature");
  await pg.getByRole("button", { name: "Back to season" }).click().catch(() => {});
  await pg.locator(".dash-head .backbtn").first().click();
  await pg.waitForSelector(".cc-switch");
  ok(await pg.locator(".cc-switch button.on", { hasText: "Leagues" }).count() === 1, "Back from the league returns to Course management > Leagues");
  await pg.waitForSelector(".cc-row");
  const lrow = (await pg.locator(".cc-row", { hasText: "Tuesday Men's League" }).innerText()).replace(/\s+/g, " ");
  ok(/Summer Season/.test(lrow) && /3 members/.test(lrow) && /In season/.test(lrow), "league row: season, members and status " + lrow);
  await shot(pg, "leagues_list_390_signature");

  // ================================================================ 4. Ryder Cup
  await pg.locator(".cc-switch button", { hasText: "Ryder Cup" }).click();
  await pg.waitForSelector(".cc-panel h3:has-text('Club Ryder Cups')");
  await pg.getByRole("link", { name: /New Ryder Cup/ }).click();
  await pg.waitForSelector("h2:has-text('New club Ryder Cup')");
  ok(/#\/cup-club\//.test(pg.url()) && (await pg.getByPlaceholder(/Fall Classic/).count()) === 1 && (await pg.locator(".cup-intro").count()) === 0, "Cup create: the shared create screen in club mode, its title says so and nothing else explains it (P15)");
  await shot(pg, "cup_create_390_signature");
  await pg.getByPlaceholder(/Fall Classic/).fill("Lakeside Member Cup");
  await pg.getByRole("button", { name: /Create/ }).last().click();
  await pg.waitForURL(/#\/cup\/[A-Z0-9]+/);
  const CCODE = pg.url().split("#/cup/")[1].replace(/\?.*/, "");
  // CTX9 correction: the club grant is staff authority (account-scoped store), not this device's private-Cup commissioner
  // slot or "My cups"; a CTX9 grant is honoured on a socket only after the grant's account proves itself.
  const CTOKEN = await staffTok(pg, MGR, "cup", CCODE);
  ok(!!CTOKEN && !(await pg.evaluate((c) => localStorage.getItem("gs:cup:" + c + ":token"), CCODE)), "Cup: staff hold their organizer grant in the staff store, not the commissioner slot");
  ok(!(JSON.parse(await pg.evaluate(() => localStorage.getItem("gs:cups") || "[]"))).some((c) => c.code === CCODE), "CTX9: the club Cup is not in the manager's personal Cup list");
  // roster, teams, a session and two singles matches — commissioner socket with the console credential
  const csock = (await mf.dispatchFetch(`${base}/api/cup/${CCODE}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; csock.accept(); await sleep(30);
  const S = (o) => csock.send(JSON.stringify({ token: CTOKEN, ...o }));
  S({ type: "staffHello", acctId: MGR.id, acctSecret: MGR.secret }); await sleep(120); // CTX9 account proof
  S({ type: "rosterAdd", reqId: "r1", players: [{ name: "Ann A", hcp: 5, team: "A" }, { name: "Bob A", hcp: 9, team: "A" }, { name: "Cat B", hcp: 6, team: "B" }, { name: "Dan B", hcp: 10, team: "B" }] }); await sleep(250);
  let cs = await get(`/api/cup/${CCODE}`);
  const rid = (n) => cs.roster.find((p) => p.name === n).id;
  for (const p of cs.roster) S({ type: "rosterUpdate", id: p.id, team: p.name.endsWith(" A") ? "A" : "B" }); await sleep(200);
  S({ type: "sessionAdd", name: "Singles", format: "singles" }); await sleep(200);
  cs = await get(`/api/cup/${CCODE}`); const SESS = cs.sessions[0].id;
  S({ type: "matchAdd", sessionId: SESS, sideA: [rid("Ann A")], sideB: [rid("Cat B")] }); await sleep(150);
  S({ type: "matchAdd", sessionId: SESS, sideA: [rid("Bob A")], sideB: [rid("Dan B")] }); await sleep(200);
  S({ type: "sessionStart", id: SESS }); await sleep(150);
  cs = await get(`/api/cup/${CCODE}`);
  ok(cs.matches.length === 2, "Cup: two singles matches paired");
  const [m1, m2] = cs.matches;
  let seq = 0;
  for (let h = 0; h < 18; h++) {
    for (const [mt, aV, bV] of [[m1, 3, 4], [m2, 4, 4]]) {
      for (const [slot, v] of [[mt.sideA[0], aV], [mt.sideB[0], bV]]) { const op = "c_" + rnd(10); S({ type: "score", matchId: mt.id, slot, hole: h, value: v, opId: op, reqId: op, scorer: "staffdev", seq: ++seq, basis: 0 }); }
    }
  }
  await sleep(900);
  try { csock.close(); } catch { /* */ }
  await pg.reload({ waitUntil: "domcontentloaded" });
  await pg.waitForSelector(".frame", { timeout: 9000 });
  await pg.waitForTimeout(800);
  const board = (await pg.locator("body").innerText()).replace(/\s+/g, " ");
  ok(/Lakeside Member Cup/.test(board) && /Team USA/i.test(board) && /Team Europe/i.test(board) && (/tied 1.1/i.test(board) || (/The Cup is tied/i.test(board) && /\b1\s+TIED\s+[^0-9]*\b1\b/i.test(board))), "Cup board: the Cup with both teams " /* P8: CLEAN8 shows the result once ("The Cup is tied" + big numbers) */ + board.slice(0, 140));
  const cfin = await get(`/api/cup/${CCODE}`);
  ok(cfin.matches.every((m) => Object.keys(m.scores || {}).length === 2), "Cup: every match scored through the commissioner socket");
  await shot(pg, "cup_board_390_signature");
  await pg.locator(".dash-head .backbtn").first().click();
  await pg.waitForSelector(".cc-switch");
  ok(await pg.locator(".cc-switch button.on", { hasText: "Ryder Cup" }).count() === 1, "Back from the Cup returns to Course management > Ryder Cup");
  await pg.waitForSelector(".cc-row");
  const crow = (await pg.locator(".cc-row", { hasText: "Lakeside Member Cup" }).innerText()).replace(/\s+/g, " ");
  ok(/Team USA 1 – 1 Team Europe/.test(crow) && /Tied/.test(crow), "Cup row: teams, points (handicap strokes decide match 2) and the final status " + crow);
  await shot(pg, "cups_list_390_signature");

  // ================================================================ 5. private events excluded
  for (const sec of ["Tournaments", "Leagues", "Ryder Cup"]) {
    await pg.locator(".cc-switch button", { hasText: sec }).click(); await pg.waitForTimeout(400);
    const txt = await pg.locator(".cm-content").innerText();
    ok(!PRIV_NAMES.some((n) => txt.includes(n)), `${sec}: no private event in the course-managed list`);
  }
  const lakeComps = await get(`/api/org/${ORG}/competitions`, MGR);
  ok(lakeComps.ok && lakeComps.competitions.length === 2 && !lakeComps.competitions.some((c) => [pLeague.code, pCup.code].includes(c.code)), "API: the club's list holds only its own league + Cup");
  await pg.goto(`${base}/#/t/${pTour.code}`, { waitUntil: "domcontentloaded" }); await pg.waitForSelector(".tn-hero");
  ok(await pg.getByRole("tab", { name: "Manage" }).count() === 0, "the club's manager has no Manage on the golfer's private tournament");
  ok(await pg.locator(".cc-own-chip", { hasText: "Private event" }).count() === 1, "private tournament is labelled Private for everyone else");
  const G = await ctxFor(GOLF);
  await G.pg.goto(`${base}/#/t/${pTour.code}`, { waitUntil: "domcontentloaded" }); await G.pg.waitForSelector(".tn-hero");
  ok(await G.pg.locator(".cc-own-chip", { hasText: "you organize" }).count() === 1 && await G.pg.getByRole("tab", { name: "Manage" }).count() === 1, "the golfer organizes their private tournament (Manage tab)");
  ok(await G.pg.locator(".tn-share-card, .t5-share").count() === 0, "private tournament: no club spectator/display card");
  await shot(G.pg, "private_tournament_390_signature");
  await G.pg.goto(`${base}/#/tournaments`, { waitUntil: "domcontentloaded" }); await G.pg.waitForSelector(".tn-hub");
  await G.pg.waitForSelector(".cc-priv-card", { timeout: 6000 }).catch(() => {});
  ok(await G.pg.locator(".cc-priv-card").count() === 1, "Tournaments hub: 'Organize for friends' for a golfer");
  await shot(G.pg, "tournaments_hub_private_390_signature");
  ok(G.errs.length === 0, "golfer: no page errors " + G.errs.join(" | "));
  await G.ctx.close();

  // ================================================================ 6. viewer: read-only status
  const V = await ctxFor(VIEW);
  await V.pg.goto(`${base}/#/org`, { waitUntil: "domcontentloaded" }); await V.pg.waitForSelector(".cm-hero");
  await V.pg.locator(".cm-botnav button", { hasText: "Events" }).click(); await V.pg.waitForSelector(".cc-switch");
  await V.pg.locator(".cc-switch button", { hasText: "Leagues" }).click(); await V.pg.waitForSelector(".cc-row");
  ok(await V.pg.locator(".cc-row.ro").count() === 1 && await V.pg.locator("button.cc-row").count() === 0, "viewer: league row is read-only");
  ok(await V.pg.getByRole("button", { name: "New league" }).count() === 0, "viewer: no New league");
  ok((await V.pg.locator(".cc-panel").innerText()).includes("Event managers"), "viewer: told who runs club competitions");
  ok(V.errs.length === 0, "viewer: no page errors");
  await V.ctx.close();
  ok(M.errs.length === 0, "manager: no page errors " + M.errs.join(" | "));

  // ================================================================ 7. premium checks: widths x appearances
  for (const ap of ["coastal", "apex", "lowpower"]) {
    for (const w of [320, 390, 1280]) {
      const C = await ctxFor(MGR, { w, h: w > 800 ? 860 : 780, ap });
      const p = C.pg;
      const ms = await timeTo(p, `${base}/#/org`, ".cm-hero");
      if (ap === "coastal") PERF[`overview_${w}`] = ms;
      for (const sec of ["Tournaments", "Leagues", "Ryder Cup"]) {
        const t0 = Date.now();
        if (w > 800) await p.locator(".cm-side .cm-nav button", { hasText: sec }).click();
        else { await p.locator(".cm-botnav button", { hasText: "Events" }).click(); await p.waitForSelector(".cc-switch"); await p.locator(".cc-switch button", { hasText: sec }).click(); }
        await p.waitForSelector(sec === "Tournaments" ? ".t5-orgtour-row" : ".cc-row");
        if (ap === "coastal") PERF[`${sec}_${w}`] = Date.now() - t0;
        if (sec === "Tournaments") await p.waitForSelector(".t5-orgtour-row .cc-chip"); // the row opens with its name; date, status and next step arrive with its own answer
        await p.waitForTimeout(150);
        const noH = await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
        ok(noH, `${ap} ${w} ${sec}: no horizontal scroll`);
        const small = await p.evaluate(() => [...document.querySelectorAll(".cc-switch button, .cc-row, .cc-head .cm-btn")].filter((e) => e.offsetParent).map((e) => { const r = e.getBoundingClientRect(); return { h: r.height, t: e.textContent.trim().slice(0, 18) }; }).filter((r) => r.h < 40));
        ok(small.length === 0, `${ap} ${w} ${sec}: tap targets >= 40-44 px ${JSON.stringify(small).slice(0, 120)}`);
        const clip = await p.evaluate(() => [...document.querySelectorAll(".cc-switch button, .cc-chip, .cc-head h3")].filter((e) => e.offsetParent && e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent.trim().slice(0, 20)));
        ok(clip.length === 0, `${ap} ${w} ${sec}: no clipped labels ${clip.join(",")}`);
        const cr = await p.evaluate(CONTRAST_FN, ".cm-content");
        ok(cr.n > 6 && cr.bad.length === 0, `${ap} ${w} ${sec}: small text >= 4.5:1 (${cr.n}) ${cr.bad.slice(0, 4).join(" | ")}`);
        const tag = sec === "Ryder Cup" ? "cups" : sec.toLowerCase();
        if ((w === 390 && ap !== "coastal") || (w === 1280 && ap !== "lowpower") || (w === 320 && ap === "coastal")) await shot(p, `${tag}_${w}_${ap}`);
      }
      ok(C.errs.length === 0, `${ap} ${w}: no page errors ${C.errs[0] || ""}`);
      await C.ctx.close();
    }
  }
  // larger accessibility text (browser zoom 130%) at 390: nothing clipped, no horizontal scroll
  { const C = await ctxFor(MGR, { w: 390, h: 844 }); const p = C.pg;
    await p.goto(`${base}/#/org`, { waitUntil: "domcontentloaded" }); await p.waitForSelector(".cm-hero");
    await p.evaluate(() => { document.documentElement.style.zoom = "1.3"; });
    await p.locator(".cm-botnav button", { hasText: "Events" }).click(); await p.waitForSelector(".cc-switch"); await p.locator(".cc-switch button", { hasText: "Leagues" }).click(); await p.waitForSelector(".cc-row"); await p.waitForTimeout(200);
    const clip = await p.evaluate(() => [...document.querySelectorAll(".cc-switch button, .cc-chip, .cc-head h3, .cc-head .cm-btn")].filter((e) => e.offsetParent && e.scrollWidth > e.clientWidth + 1).length);
    ok(clip === 0, "zoom 130%: no clipped switch / chip / header");
    await shot(p, "leagues_390_signature_zoom130");
    await C.ctx.close(); }
  await M.ctx.close();

  // ================================================================ 8. FACSEC8 — staff revocation in the running app
  // A manager opens the club Cup and the club league FROM Course Management (own per-staff grant), the owner removes
  // them in Staff, and the manager's open screens lose organizer access with a clear way back — never silently.
  {
    const R = await member(ORG, OWN, "manager", "Rae Revoked");
    const RM = await ctxFor(R);
    const rp = RM.pg;
    await rp.goto(`${base}/#/org`, { waitUntil: "domcontentloaded" }); await rp.waitForSelector(".cm-hero");
    await rp.locator(".cm-botnav button", { hasText: "Events" }).click(); await rp.waitForSelector(".cc-switch");
    await rp.locator(".cc-switch button", { hasText: "Ryder Cup" }).click(); await rp.waitForSelector("button.cc-row");
    await rp.locator("button.cc-row", { hasText: "Lakeside Member Cup" }).click();
    await rp.waitForURL(/#\/cup\/[A-Z0-9]+/); await rp.waitForSelector(".frame");
    const rcode = rp.url().split("#/cup/")[1].replace(/\?.*/, "");
    const rtok = await staffTok(rp, R, "cup", rcode); // CTX9: the staff store
    ok(rtok.startsWith("fsg_") && rtok !== CTOKEN, "FACSEC8 app: opening the club Cup from Course Management gives THIS manager their own grant (not the creator's)");
    await rp.waitForSelector("button[aria-label='Setup']");
    ok(await rp.locator("button[aria-label='Setup']").count() === 1, "FACSEC8 app: the manager sees the organizer Setup control");
    // second tab on the club league, opened the same way
    const lp = await RM.ctx.newPage(); lp.setDefaultTimeout(9000);
    await lp.goto(`${base}/#/org`, { waitUntil: "domcontentloaded" }); await lp.waitForSelector(".cm-hero");
    await lp.locator(".cm-botnav button", { hasText: "Events" }).click(); await lp.waitForSelector(".cc-switch");
    await lp.locator(".cc-switch button", { hasText: "Leagues" }).click(); await lp.waitForSelector("button.cc-row");
    await lp.locator("button.cc-row", { hasText: "Tuesday Men's League" }).click();
    await lp.waitForURL(/#\/leagues\/[A-Z0-9]+/); await lp.waitForSelector(".lgx-season-nm");
    // the owner removes them in Course Management > Staff
    const O = await ctxFor(OWN);
    await O.pg.goto(`${base}/#/org`, { waitUntil: "domcontentloaded" }); await O.pg.waitForSelector(".cm-hero");
    await navTo(O.pg, "Staff"); await O.pg.waitForSelector(".cm-roster");
    // PREMIUM (operations): the roster shows the person's NAME (it showed the first ten characters of the account id,
    // which this test used to pin), and removing someone is confirmed first (this gate answers confirmations through ux/m9_ask.mjs).
    ok((await O.pg.locator(".cm-roster", { hasText: R.id.slice(0, 10) }).count()) === 0, "staff roster: no account id is shown");
    const row = O.pg.locator(".cm-roster", { hasText: "Rae Revoked" });
    const t0 = Date.now();
    await row.getByRole("button", { name: "Remove Rae Revoked" }).click();
    await O.pg.waitForSelector(".cm-msg:has-text('Access removed')");
    PERF.revokeToMsg = Date.now() - t0;
    const msgTxt = await O.pg.locator(".cm-msg").innerText();
    ok(/ended immediately/.test(msgTxt) && /open event sessions are closed/.test(msgTxt), "FACSEC8 app: the owner is told the revocation is complete (every event acknowledged) " + msgTxt);
    ok(await O.pg.locator(".cm-roster", { hasText: R.id.slice(0, 10) }).count() === 0, "FACSEC8 app: the removed manager left the staff roster");
    await shot(O.pg, "facsec8_staff_revoked_390_signature", false);
    // the manager's open Cup screen: told, credential dropped, organizer controls gone
    await rp.waitForSelector(".cup-saveerr:has-text('Course Management')", { timeout: 6000 }).catch(() => {});
    const t1 = Date.now();
    ok(await rp.locator(".cup-saveerr", { hasText: /Course Management|club access/ }).count() >= 1, "FACSEC8 app: the revoked manager's open Cup screen says access changed");
    ok(!(await staffTok(rp, R, "cup", rcode)) && !(await rp.evaluate((c) => localStorage.getItem("gs:cup:" + c + ":token"), rcode)), "FACSEC8 app: the revoked grant was dropped from the device");
    await rp.waitForTimeout(300);
    ok(await rp.locator("button[aria-label='Setup']").count() === 0, "FACSEC8 app: organizer Setup control is gone (now a viewer of the board) " + (Date.now() - t1));
    await shot(rp, "facsec8_cup_revoked_390_signature", false);
    // the league tab: next load refuses with a clear way back to Course Management
    await lp.reload({ waitUntil: "domcontentloaded" });
    await lp.waitForSelector(".lgx-card[role='alert']");
    ok(await lp.getByRole("button", { name: "Open Course Management" }).count() === 1 && /club access changed|Course Management/.test(await lp.locator(".lgx-card[role='alert']").innerText()), "FACSEC8 app: the revoked manager's league screen explains and offers Course Management (no silent admin, no member fallback)");
    await shot(lp, "facsec8_league_revoked_390_signature", false);
    // a remaining manager still runs the league from Course Management
    await pg_reopen_check();
    async function pg_reopen_check() {
      const M2 = await ctxFor(MGR); const p2 = M2.pg;
      await p2.goto(`${base}/#/org`, { waitUntil: "domcontentloaded" }); await p2.waitForSelector(".cm-hero");
      await p2.locator(".cm-botnav button", { hasText: "Events" }).click(); await p2.waitForSelector(".cc-switch");
      await p2.locator(".cc-switch button", { hasText: "Leagues" }).click(); await p2.waitForSelector("button.cc-row");
      await p2.locator("button.cc-row", { hasText: "Tuesday Men's League" }).click();
      await p2.waitForURL(/#\/leagues\/[A-Z0-9]+/); await p2.waitForSelector(".lgx-season-nm");
      ok(true, "FACSEC8 app: the remaining manager reopens the league normally");
      ok(M2.errs.length === 0, "FACSEC8 app: remaining manager no page errors " + M2.errs.join(" | "));
      await M2.ctx.close();
    }
    // daylight + desktop views of the owner's confirmation
    for (const [w, ap] of [[390, "apex"], [1280, "coastal"], [1280, "apex"]]) {
      const X = await member(ORG, OWN, "manager", "Xan Extra"); await post(`/api/org/${ORG}/league/${LCODE}/console`, X, {});
      const OC = await ctxFor(OWN, { w, h: w > 800 ? 860 : 844, ap });
      await OC.pg.goto(`${base}/#/org`, { waitUntil: "domcontentloaded" }); await OC.pg.waitForSelector(".cm-hero");
      await navTo(OC.pg, "Staff"); await OC.pg.waitForSelector(".cm-roster");
      await OC.pg.locator(".cm-roster", { hasText: "Xan Extra" }).getByRole("button", { name: "Remove Xan Extra" }).click();
      await OC.pg.waitForSelector(".cm-msg:has-text('Access removed')");
      const cr = await OC.pg.evaluate(CONTRAST_FN, ".cm-msg");
      ok(cr.bad.length === 0, `FACSEC8 app ${ap} ${w}: revocation message >= 4.5:1 ${cr.bad.join(" | ")}`);
      ok(await OC.pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `FACSEC8 app ${ap} ${w}: no horizontal scroll`);
      await shot(OC.pg, `facsec8_staff_revoked_${w}_${ap}`, false);
      ok(OC.errs.length === 0, `FACSEC8 app ${ap} ${w}: no page errors`);
      await OC.ctx.close();
    }
    ok(O.errs.length === 0 && RM.errs.length === 0, "FACSEC8 app: no page errors " + [...O.errs, ...RM.errs].join(" | "));
    await O.ctx.close(); await RM.ctx.close();
  }
} catch (e) { FAIL++; console.log("  FAIL: exception", e && e.stack ? e.stack.split("\n").slice(0, 4).join(" | ") : e); }

console.log("  render ms (warm local build, navigation -> meaningful content):", JSON.stringify(PERF));
await browser.close(); server.close(); await mf.dispose();
console.log(`\n${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
