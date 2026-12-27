// CTX9 — RUNNING-APP gate (real SPA + real Worker/Organization/League/CupEvent under miniflare). Reproduces the owner's
// sequence: a staff member creates a league in Course Management; My leagues does NOT show it; they join as a golfer and
// it appears in both contexts (golfer view from My leagues, organizer view from Course Management); account switching
// (stale storage, forged management context, guest mode, two tabs on a club Cup) never hands over authority; demotion;
// the one-time migration of a Package 7/8 phone; an ordinary participant; the Tournaments hub; widths x appearances.
// Run from greenside/ after building: npx vite build && npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node ux/ctx9_app_test.mjs   (CTX9_PORT to pin the port; SHOTS=0 to skip screenshots)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { autoAnswerAsk } from "./m9_ask.mjs";
import { evidenceDir } from "./evidence_dir.mjs";
import { blockProduction } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 9000) => { const t0 = Date.now(); for (;;) { let v = false; try { v = await f(); } catch { /* the page is moving on */ } if (v || Date.now() - t0 > ms) return v; await sleep(40); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.CTX9_PORT), DO = (c) => ({ className: c, useSQLite: true });
const EVID = evidenceDir(ROOT, "ctx9"); const SHOT = process.env.SHOTS !== "0";
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
const NUMS = PARS.map((_, i) => i + 1);
const LAKE = { id: "lake1", name: "Lakeside Golf Club", where: "Lakeside, WI", lat: 43.1, lng: -88.1,
  holes: PARS.map((par, i) => ({ num: i + 1, par, si: SI[i] })),
  tees: [{ name: "Blue", rating: 72.3, slope: 131, holes: PARS.map((_, i) => ({ num: i + 1, yards: 380 })) }], defaultTee: "Blue" };
const TCOURSE = { id: "lake1", name: LAKE.name, where: LAKE.where, teeName: "Blue", layout: "18", holeNums: NUMS, pars: PARS, si: SI, yards: PARS.map(() => 380), rating: 72.3, slope: 131 };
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
  await blockProduction(ctx);
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|services\.arcgis|\/api\/holemap|\/api\/weather/, (r) => r.abort());
  await ctx.addInitScript(([ac, apx, ini]) => { if (!sessionStorage.getItem("__init")) { sessionStorage.setItem("__init", "1"); if (ac) localStorage.setItem("gs:account", JSON.stringify(ac)); localStorage.setItem("gs:appearance", apx); for (const [k, v] of Object.entries(ini)) localStorage.setItem(k, v); } },
    [a ? { id: a.id, secret: a.secret, name: a.name, username: "u" + a.id.slice(0, 6) } : null, ap, init]);
  const pg = await ctx.newPage(); pg.setDefaultTimeout(9000);
  pg.on("dialog", (d) => (d.type() === "prompt" ? d.accept("Committee correction") : d.accept()));
  await autoAnswerAsk(pg, "Committee correction"); // MODAL9: league reason / confirm prompts are in-app dialogs now
  const errs = []; pg.on("pageerror", (e) => errs.push(String(e)));
  return { ctx, pg, errs };
}

const shot = async (pg, name, full = false) => { if (SHOT) await pg.screenshot({ path: join(EVID, name + ".png"), fullPage: full }); };
const staffTok = (pg, a, kind, code) => pg.evaluate(([id, k, c]) => { try { return (JSON.parse(localStorage.getItem("gs:staff9:" + id) || "{}")[k] || {})[c]?.grant || ""; } catch { return ""; } }, [a.id, kind, code]);
const myLeagueNames = async (pg) => { await pg.goto(`${base}/#/leagues`, { waitUntil: "domcontentloaded" }); await pg.waitForSelector(".lgx-sec"); await pg.waitForTimeout(250); return pg.locator(".lg-item").allInnerTexts(); };
const bodyHas = (pg, t) => until(async () => (await pg.locator("body").innerText()).includes(t)); // the page has settled on its answer: only then does "no controls" mean anything
const isAdminView = async (pg) => (await pg.locator("button:has-text('Set up season'), button[aria-label='Edit season'], button:has-text('Add members')").count()) > 0;
// switch the signed-in account the way the app stores it, WITHOUT the app's logout clean-up (stale storage injection)
const rawSwitch = (pg, a) => pg.evaluate((ac) => { if (ac) localStorage.setItem("gs:account", JSON.stringify(ac)); else localStorage.removeItem("gs:account"); localStorage.setItem("gs:sessionGen", String(Number(localStorage.getItem("gs:sessionGen") || 0) + 1)); window.dispatchEvent(new Event("gs-account")); }, a ? { id: a.id, secret: a.secret, name: a.name } : null);
const TAPS = {};

console.log("CTX9 running-app gate: Course Management vs personal competitions, account switching, migration");
const OWN = await acct("Olive Owner");
const ORG = (await post("/api/org/create", OWN, { name: "Lakeside GC" })).orgId;
const MGR = await member(ORG, OWN, "manager", "Sam Staff");
const OTHER = await acct("Oscar Other");
const GOLF = await acct("Gail Golfer");
const LNAME = "Owner Test League";
try {
  // ================================================================ 1. the owner's sequence: create a league in Course Management
  const M = await ctxFor(MGR); const pg = M.pg;
  await pg.goto(`${base}/#/org`, { waitUntil: "domcontentloaded" }); await pg.waitForSelector(".cm-hero");
  let taps = 0;
  await pg.locator(".cm-botnav button", { hasText: "Events" }).click(); taps++; await pg.waitForSelector(".cc-switch");
  await pg.locator(".cc-switch button", { hasText: "Leagues" }).click(); taps++;
  await pg.getByRole("button", { name: "New league" }).click(); taps++;
  await pg.getByPlaceholder(/Tuesday Men/).fill(LNAME);
  await pg.getByRole("button", { name: "Create and set up" }).click(); taps++;
  await pg.waitForURL(/#\/leagues\/[A-Z0-9]+/);
  TAPS.createClubLeague = taps;
  const LCODE = pg.url().split("#/leagues/")[1].split("?")[0];
  await pg.waitForSelector(".ctx9-chip");
  ok(await isAdminView(pg), "1: the new club league opens in Course Management context with organizer controls");
  ok((await pg.locator(".ctx9-chip").innerText()).includes("Course Management"), "1: the screen says which context it is (Course Management)");
  // P15-E: Course Management runs the league and never plays in it (Package 9 offered "I'm playing too" here).
  ok(await pg.locator("text=/playing too/i").count() === 0, "1: Course Management never offers its staff a place in the league they run");
  await shot(pg, "league_mgmt_390_signature");
  ok(!!(await staffTok(pg, MGR, "league", LCODE)), "1: the staff grant is kept in the account-scoped staff store");
  ok(!(JSON.parse(await pg.evaluate(() => localStorage.getItem("gs:leagues") || "[]"))).some((l) => l.code === LCODE), "1: nothing written to the personal league list");
  // ---- the owner's report: open My Leagues
  let names = await myLeagueNames(pg);
  ok(!names.some((n) => n.includes(LNAME)), "2: OWNER REPRO — My leagues does NOT show the club league the staff member only manages " + JSON.stringify(names));
  await shot(pg, "my_leagues_not_listed_390_signature");
  // direct link outside Course Management = golfer context: no admin, not even the staff lane via the account
  { const np = await M.ctx.newPage(); await np.goto(`${base}/#/leagues/${LCODE}`, { waitUntil: "domcontentloaded" }); await bodyHas(np, LNAME);
    ok(!(await isAdminView(np)), "2: the league link opened in a new tab (outside Course Management) carries no organizer power"); await np.close(); }
  // Course Management still lists it
  await pg.goto(`${base}/#/org`, { waitUntil: "domcontentloaded" }); await pg.waitForSelector(".cm-hero");
  await pg.locator(".cm-botnav button", { hasText: "Events" }).click(); await pg.waitForSelector(".cc-switch");
  await pg.locator(".cc-switch button", { hasText: "Leagues" }).click(); await pg.waitForSelector("button.cc-row");
  ok(await pg.locator("button.cc-row", { hasText: LNAME }).count() === 1, "2: Course Management lists the club league");
  // ================================================================ 3. the staff member joins with their personal account, from their own Leagues page -> both contexts
  await pg.locator("button.cc-row", { hasText: LNAME }).click(); await pg.waitForSelector(".ctx9-chip");
  await pg.getByRole("tab", { name: "Roster" }).click();
  ok(await pg.locator('[data-testid="league-membership"]').count() === 0 && !/Your membership|Remove from my leagues/.test(await pg.locator(".lgx-panel").innerText()), "3: no personal membership card in the management view");
  await pg.goto(`${base}/#/leagues`, { waitUntil: "domcontentloaded" }); await pg.waitForSelector(".lgx-sec");
  await pg.locator("#lgx-join").fill(LCODE); await pg.getByRole("button", { name: /^Join/ }).click();
  await pg.waitForSelector(".lgx-tabs");
  ok(!(await isAdminView(pg)), "3: joined from My leagues: the golfer view, no organizer controls");
  await pg.goto(`${base}/#/org`, { waitUntil: "domcontentloaded" }); await pg.waitForSelector(".cm-hero");
  await pg.locator(".cm-botnav button", { hasText: "Events" }).click(); await pg.waitForSelector(".cc-switch");
  await pg.locator(".cc-switch button", { hasText: "Leagues" }).click(); await pg.locator("button.cc-row", { hasText: LNAME }).click();
  await pg.waitForSelector(".ctx9-note", { timeout: 8000 }).catch(() => {});
  ok(await pg.locator(".ctx9-note").count() === 1 && await isAdminView(pg), "3: after joining, the management view stays admin and says it is also in My leagues");
  await shot(pg, "league_mgmt_playing_390_signature");
  names = await myLeagueNames(pg);
  ok(names.some((n) => n.includes(LNAME) && !/Admin/.test(n)), "3: the league now appears in My leagues, as a golfer (no Admin tag) " + JSON.stringify(names));
  await shot(pg, "my_leagues_playing_390_signature");
  await pg.locator(".lg-item", { hasText: LNAME }).click(); await pg.waitForSelector(".lgx-tabs");
  await bodyHas(pg, LNAME);
  ok(!(await isAdminView(pg)) && await pg.locator(".ctx9-chip").count() === 0, "3: opened from My leagues it is the golfer view: no organizer controls, no Course Management chip");
  await pg.getByRole("tab", { name: "Roster" }).click().catch(() => {});
  ok((await pg.locator(".lgx-panel").innerText()).includes("Sam Staff"), "3: the staff member is on the roster as a golfer");
  await shot(pg, "league_golfer_view_390_signature");
  // ================================================================ 4. account switch (stale storage, no logout clean-up)
  const mgrLeagues = await pg.evaluate(() => localStorage.getItem("gs:leagues") || "[]"); // this device's personal list (for section 6)
  await rawSwitch(pg, OTHER);
  await until(async () => !(await isAdminView(pg)));
  ok(!(await isAdminView(pg)), "4: account switch while the league is open: the other account gets no organizer power");
  names = await myLeagueNames(pg);
  ok(!names.some((n) => n.includes(LNAME)), "4: the other account's My leagues does not show the previous account's league " + JSON.stringify(names));
  // P13: the Course Management address itself, a stale management context for the same tab + the previous account's grant copied into the new account's store (worst case)
  await pg.evaluate(([code, prev, cur]) => { const g = JSON.parse(localStorage.getItem("gs:staff9:" + prev) || "{}"); localStorage.setItem("gs:staff9:" + cur, JSON.stringify(g)); sessionStorage.setItem("gs:ctx9:mgmt:league:" + code, cur); }, [LCODE, MGR.id, OTHER.id]);
  await pg.goto(`${base}/#/leagues/${LCODE}?cm=${ORG}`, { waitUntil: "domcontentloaded" }); await until(async () => /different account|Course Management/.test(await pg.locator("body").innerText()));
  ok(!(await isAdminView(pg)), "4: even a copied grant + forged management context gives the other account nothing (server binds the grant)");
  ok((await pg.locator(".lgx-card[role='alert']").innerText().catch(() => "")).includes("different account") || (await pg.locator("body").innerText()).includes("Course Management"), "4: the screen says the access belongs to another account / reopen from Course Management");
  await shot(pg, "league_other_account_390_signature");
  // guest mode (signed out) with the stale store still on the device
  await rawSwitch(pg, null);
  await pg.goto(`${base}/#/leagues/${LCODE}?cm=${ORG}`, { waitUntil: "domcontentloaded" }); await pg.reload({ waitUntil: "domcontentloaded" }); await until(async () => /Course Management|Sign in/i.test(await pg.locator("body").innerText()));
  ok(!(await isAdminView(pg)), "4: guest mode on the same device: no organizer power");
  ok((await post(`/api/league/${LCODE}/state`, null, {}, { "x-league-admin": await pg.evaluate((id) => JSON.parse(localStorage.getItem("gs:staff9:" + id) || "{}").league ? Object.values(JSON.parse(localStorage.getItem("gs:staff9:" + id)).league)[0].grant : "", MGR.id) })).role !== "admin", "4: the stale grant sent signed out is refused by the server");
  await M.ctx.close();

  // ================================================================ 5. two tabs: tab A runs the club Cup, tab B switches account
  const T = await ctxFor(MGR); const ta = T.pg;
  await ta.goto(`${base}/#/org`, { waitUntil: "domcontentloaded" }); await ta.waitForSelector(".cm-hero");
  await ta.locator(".cm-botnav button", { hasText: "Events" }).click(); await ta.waitForSelector(".cc-switch");
  await ta.locator(".cc-switch button", { hasText: "Ryder Cup" }).click();
  await ta.getByRole("link", { name: /New Ryder Cup/ }).click(); await ta.waitForSelector("h2:has-text('New club Ryder Cup')");
  await ta.getByPlaceholder(/Fall Classic/).fill("Staff Cup");
  await ta.getByRole("button", { name: /Create/ }).last().click();
  await ta.waitForURL(/#\/cup\/[A-Z0-9]+/);
  const CCODE = ta.url().split("#/cup/")[1].replace(/\?.*/, "");
  await ta.waitForSelector("button[aria-label='Setup']");
  ok(await ta.locator("button[aria-label='Setup']").count() === 1, "5: tab A (manager, Course Management) runs the club Cup");
  ok(!(JSON.parse(await ta.evaluate(() => localStorage.getItem("gs:cups") || "[]"))).some((c) => c.code === CCODE), "5: the club Cup is not in My cups");
  await ta.goto(`${base}/#/cup`, { waitUntil: "domcontentloaded" }); await ta.waitForSelector(".cuphome, .cuphome-item, button:has-text('Create'), a:has-text('Create')");
  ok(await ta.locator(".cuphome-item", { hasText: "Staff Cup" }).count() === 0, "5: Ryder Cup home (My cups) does not list it");
  await shot(ta, "my_cups_not_listed_390_signature");
  await ta.goBack(); await ta.waitForSelector("button[aria-label='Setup']");
  const tb = await T.ctx.newPage(); tb.setDefaultTimeout(9000);
  await tb.goto(`${base}/#/`, { waitUntil: "domcontentloaded" });
  await rawSwitch(tb, OTHER); // the other tab signs in as someone else (shared device storage)
  await until(async () => (await ta.locator("button[aria-label='Setup']").count()) === 0, 3000);
  ok(await ta.locator("button[aria-label='Setup']").count() === 0, "5: tab A drops organizer controls within ~1 s of the account switch in tab B");
  await shot(ta, "cup_after_switch_390_signature");
  await rawSwitch(tb, MGR); await until(async () => (await ta.locator("button[aria-label='Setup']").count()) === 1);
  ok(await ta.locator("button[aria-label='Setup']").count() === 1, "5: switching back restores the manager's own access (their grant was kept for them)");
  await T.ctx.close();

  // ================================================================ 6. revocation: stale grant on the device
  const R = await ctxFor(MGR, { init: { "gs:leagues": mgrLeagues } }); const rp = R.pg; // same device storage as section 1-3
  await rp.goto(`${base}/#/org`, { waitUntil: "domcontentloaded" }); await rp.waitForSelector(".cm-hero");
  await rp.locator(".cm-botnav button", { hasText: "Events" }).click(); await rp.waitForSelector(".cc-switch");
  await rp.locator(".cc-switch button", { hasText: "Leagues" }).click(); await rp.waitForSelector("button.cc-row");
  await rp.locator("button.cc-row", { hasText: LNAME }).click(); await rp.waitForSelector(".ctx9-chip");
  await post(`/api/org/${ORG}/setrole`, OWN, { accountId: MGR.id, newRole: "viewer" });
  await rp.reload({ waitUntil: "domcontentloaded" }); await bodyHas(rp, "Course Management");
  ok(!(await isAdminView(rp)) && (await rp.locator("body").innerText()).includes("Course Management"), "6: after demotion the stored grant is refused; the screen points back to Course Management");
  await shot(rp, "league_revoked_390_signature");
  names = await myLeagueNames(rp);
  ok(names.some((n) => n.includes(LNAME)), "6: the demoted staff member keeps their golfer membership in My leagues (participation is not authority)");
  await post(`/api/org/${ORG}/setrole`, OWN, { accountId: MGR.id, newRole: "manager" });
  await R.ctx.close();

  // ================================================================ 7. migration of a Package 7/8 phone
  const L2 = await post(`/api/org/${ORG}/league`, MGR, { name: "Legacy Club League" });
  const C2 = await post(`/api/org/${ORG}/cup`, MGR, { cfg: { name: "Legacy Club Cup", course: { name: LAKE.name, holes: LAKE.holes.map((h) => ({ ...h, yards: 380 })) } } });
  const PRIV = await post("/api/league/create", MGR, { name: "My Private Skins", creatorName: "Sam" });
  const pj = await post(`/api/league/${PRIV.code}/join`, MGR, { name: "Sam", hcp: 8 });
  const legacy = {
    "gs:leagues": JSON.stringify([{ code: L2.code, name: "Legacy Club League", memberId: "", adminSecret: L2.adminSecret }, { code: PRIV.code, name: "My Private Skins", memberId: pj.memberId, memberToken: pj.memberToken, adminSecret: PRIV.adminSecret }, { code: LCODE, name: LNAME, memberId: "x", memberToken: "y", adminSecret: L2.adminSecret }]),
    "gs:cups": JSON.stringify([{ code: C2.code, name: "Legacy Club Cup", ts: Date.now() }]),
    ["gs:cup:" + C2.code + ":token"]: C2.adminToken,
  };
  const G7 = await ctxFor(MGR, { init: legacy }); const gp = G7.pg;
  names = await myLeagueNames(gp);
  ok(!names.some((n) => n.includes("Legacy Club League")), "7: migration: the staff-only club league left My leagues " + JSON.stringify(names));
  ok(names.some((n) => n.includes("My Private Skins") && /Admin/.test(n)), "7: migration: the private league the golfer organizes stays, with its commissioner role");
  ok(names.some((n) => n.includes(LNAME)), "7: migration: a club league with a real roster spot stays (participation kept, the grant moved out)");
  const st7 = JSON.parse(await gp.evaluate((id) => localStorage.getItem("gs:staff9:" + id) || "{}", MGR.id));
  ok(st7.league?.[L2.code]?.grant === L2.adminSecret, "7: migration: the misfiled grant moved to this account's staff store (admin access retained)");
  const raw7 = JSON.parse(await gp.evaluate(() => localStorage.getItem("gs:leagues") || "[]"));
  ok(raw7.every((l) => !String(l.adminSecret || "").startsWith("fsg_")) && raw7.find((l) => l.code === PRIV.code)?.adminSecret === PRIV.adminSecret, "7: migration: no grant left in the personal list; the private admin secret untouched");
  await gp.goto(`${base}/#/cup`, { waitUntil: "domcontentloaded" }); await gp.waitForTimeout(900);
  ok(await gp.locator(".cuphome-item", { hasText: "Legacy Club Cup" }).count() === 0, "7: migration: the staff-only club Cup left My cups");
  const st7c = JSON.parse(await gp.evaluate((id) => localStorage.getItem("gs:staff9:" + id) || "{}", MGR.id));
  ok(st7c.cup?.[C2.code]?.grant === C2.adminToken && !(await gp.evaluate((c) => localStorage.getItem("gs:cup:" + c + ":token"), C2.code)), "7: migration: the Cup grant moved from the commissioner slot to the staff store");
  // idempotent: run again
  names = await myLeagueNames(gp);
  ok(names.filter((n) => n.includes(LNAME)).length === 1 && names.some((n) => n.includes("My Private Skins")), "7: migration is idempotent (second pass changes nothing)");
  // the moved grant still opens the league from Course Management
  await gp.goto(`${base}/#/org`, { waitUntil: "domcontentloaded" }); await gp.waitForSelector(".cm-hero");
  await gp.locator(".cm-botnav button", { hasText: "Events" }).click(); await gp.waitForSelector(".cc-switch");
  await gp.locator(".cc-switch button", { hasText: "Leagues" }).click(); await gp.waitForSelector("button.cc-row");
  await gp.locator("button.cc-row", { hasText: "Legacy Club League" }).click(); await gp.waitForSelector(".ctx9-chip");
  ok(await isAdminView(gp), "7: after migration the staff member still runs the club league from Course Management");
  ok(G7.errs.length === 0, "7: no page errors " + G7.errs.join(" | "));
  await G7.ctx.close();

  // ================================================================ 8. ordinary participant of a club league
  const GJ = await post(`/api/league/${LCODE}/join`, GOLF, { name: "Gail", hcp: 14 });
  const Gc = await ctxFor(GOLF, { init: { "gs:leagues": JSON.stringify([{ code: LCODE, name: LNAME, memberId: GJ.memberId, memberToken: GJ.memberToken, acct: GOLF.id }]) } });
  names = await myLeagueNames(Gc.pg);
  ok(names.some((n) => n.includes(LNAME)), "8: an ordinary participant sees the club league in My leagues");
  await Gc.pg.locator(".lg-item", { hasText: LNAME }).click(); await Gc.pg.waitForSelector(".lgx-tabs");
  ok(!(await isAdminView(Gc.pg)), "8: ...without organizer controls");
  await Gc.ctx.close();

  // ================================================================ 9. Tournaments hub: a golfer's own, whoever is signed in (P13)
  const TV = await ctxFor(MGR); await TV.pg.goto(`${base}/#/tournaments`, { waitUntil: "domcontentloaded" }); await TV.pg.waitForSelector(".tn-hub");
  // P13 correction: this asserted the owner's defect (a club manager's personal Tournaments led into Course Management).
  await until(() => TV.pg.evaluate(() => document.readyState === "complete")); await bodyHas(TV.pg, "My tournaments");
  ok(await TV.pg.locator(".ctx9-cmlink, .tn-hub a[href*='#/org'], .tn-hub a[href*='cm=']").count() === 0 && !/Lakeside GC|Course Management/i.test(await TV.pg.locator(".tn-hub").innerText()), "9: Tournaments hub: club staff see a golfer's page: no club, no way into Course Management");
  await shot(TV.pg, "tournaments_hub_staff_390_signature");
  await TV.ctx.close();

  // ================================================================ 10. screenshots: widths x appearances, premium checks
  for (const [w, h, ap] of [[320, 700, "coastal"], [390, 844, "apex"], [1280, 860, "coastal"], [1280, 860, "apex"]]) {
    const V = await ctxFor(MGR, { w, h, ap }); const p = V.pg;
    await p.goto(`${base}/#/org`, { waitUntil: "domcontentloaded" }); await p.waitForSelector(".cm-hero");
    if (await p.locator(".cm-side").count()) { await p.locator(".cm-side .cm-nav button", { hasText: "Leagues" }).first().click(); }
    else { await p.locator(".cm-botnav button", { hasText: "Events" }).click(); await p.waitForSelector(".cc-switch"); await p.locator(".cc-switch button", { hasText: "Leagues" }).click(); }
    await p.waitForSelector("button.cc-row");
    await p.locator("button.cc-row", { hasText: LNAME }).click(); await p.waitForSelector(".ctx9-chip");
    const sw = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    ok(sw <= 1, `10: ${w} ${ap}: no horizontal scroll (${sw})`);
    const bb = await p.locator(".ctx9-chip").boundingBox();
    ok(bb && bb.width > 0, `10: ${w} ${ap}: context chip visible`);
    const c = await p.evaluate(CONTRAST_FN, ".ctx9-bar"); ok(c.bad.length === 0, `10: ${w} ${ap}: context bar text >= 4.5:1 ${c.bad.join(" | ")}`);
    await shot(p, `league_mgmt_${w}_${ap}`);
    ok(V.errs.length === 0, `10: ${w} ${ap}: no page errors ${V.errs[0] || ""}`);
    await V.ctx.close();
  }
  ok(M.errs.length === 0, "manager: no page errors " + M.errs.join(" | "));
} catch (e) { if (SHOT) { for (const c of browser.contexts()) for (const pp of c.pages()) await pp.screenshot({ path: join(process.env.TMPDIR || "/tmp", "ctx9_fail_" + Math.random().toString(36).slice(2, 6) + ".png") }).catch(() => {}); } FAIL++; console.log("  FAIL: exception", e && e.stack ? e.stack.split("\n").slice(0, 4).join(" ") : e); }
console.log("taps:", JSON.stringify(TAPS));
console.log(`CTX9 app: ${PASS} passed, ${FAIL} failed`);
await browser.close(); server.close(); await mf.dispose();
process.exit(FAIL ? 1 : 0);
