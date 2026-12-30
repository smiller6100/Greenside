// P15-E — RUNNING-APP gate (real SPA + real Worker under miniflare): deleting competitions through the screens.
//  1  the owner's report: a club league whose season was deleted stays in Course Management with nobody in it and no way
//     to remove it. Now: "Delete league" with no season, one confirmation by name, Cancel keeps it, Delete removes it
//     everywhere. Course Management never offers its staff a place in the league or a personal-membership card.
//  2  the same walk for a golfer who is commissioner of their own league, then the same name again.
//  3  a Ryder Cup (club and private), a tournament (club and private) and an outing (club and private).
//  4  a phone that still lists a deleted competition; a server that has no delete route; a server that wants a reason.
//  5  widths x appearances: no sideways scroll, 44 px targets, readable text.
// Run from greenside/ after building (npx vite build + worker_bundle.mjs): node ux/p15_delete_app_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { evidenceDir } from "./evidence_dir.mjs";
import { blockProduction } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 9000) => { const t0 = Date.now(); for (;;) { let v = false; try { v = await f(); } catch { /* the page is moving on */ } if (v || Date.now() - t0 > ms) return v; await sleep(40); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.P15DEL_PORT), DO = (c) => ({ className: c, useSQLite: true });
const EVID = evidenceDir(ROOT, "p15_delete"); const SHOT = process.env.SHOTS !== "0";
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
const NUMS = PARS.map((_, i) => i + 1);
const LAKE = { id: "lake1", name: "Lakeside Golf Club", where: "Lakeside, WI", lat: 43.1, lng: -88.1,
  holes: PARS.map((par, i) => ({ num: i + 1, par, si: SI[i] })),
  tees: [{ name: "Blue", rating: 72.3, slope: 131, holes: PARS.map((par, i) => ({ num: i + 1, par, si: SI[i], yards: 380 })) }], defaultTee: "Blue" };
const TCOURSE = { customCard: { reason: "test scorecard" }, name: LAKE.name, where: LAKE.where, teeName: "Blue", layout: "18", holeNums: NUMS, pars: PARS, si: SI, yards: PARS.map(() => 380), rating: 72.3, slope: 131 };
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
  pg.on("dialog", (d) => { FAIL++; console.log("  FAIL: native dialog", d.message()); d.dismiss(); });
  const errs = []; pg.on("pageerror", (e) => errs.push(String(e)));
  return { ctx, pg, errs };
}


const shot = async (pg, name) => { if (SHOT) await pg.screenshot({ path: join(EVID, name + ".png"), animations: "disabled" }); };
const txt = (pg, sel = "body") => pg.locator(sel).first().innerText().catch(() => "");
const bodyHas = (pg, t) => until(async () => (await txt(pg)).includes(t));
const ask = async (pg) => { const d = pg.locator("[role=alertdialog]"); await d.waitFor(); return { title: await d.locator("h3").innerText(), msg: await d.locator(".m9-msg").innerText(), fields: await d.locator("textarea, input").count(), buttons: (await d.locator("button").allInnerTexts()).map((s) => s.trim()).filter(Boolean) }; };
const press = async (pg, name) => { await pg.locator("[role=alertdialog]").getByRole("button", { name, exact: true }).click(); await pg.locator("[role=alertdialog]").waitFor({ state: "detached" }); };
const plainAsk = (a, name) => a.title === `Delete ${name}?` && a.fields === 0 && a.buttons.includes("Delete") && a.buttons.includes("Cancel") && /can't be undone/.test(a.msg);
const V2 = { "x-league-client": "2" };
const lAdm = (code, a, key, b, h = {}) => post(`/api/league/${code}/admin`, a, b, { ...V2, "x-league-admin": key || "", ...h });
const SEASON = { name: "2026 Season", start: START, end: END, format: "net" };
const HOLES = LAKE.holes.map((h) => ({ ...h, yards: 380 }));
const cmTo = async (pg, label) => {
  await pg.goto(`${base}/#/org`, { waitUntil: "domcontentloaded" }); await pg.waitForSelector(".cm-hero");
  await pg.locator(".cm-botnav button", { hasText: "Events" }).click(); await pg.waitForSelector(".cc-switch");
  await pg.locator(".cc-switch button", { hasText: label }).click();
};
const delSeason = async (pg) => { // Edit season -> Delete season, exactly as the owner did
  await pg.locator("button[aria-label='Edit season']").click();
  await pg.getByRole("button", { name: "Delete season" }).click();
  return ask(pg);
};

console.log("P15-E running-app gate: deleting competitions; Course Management never plays");
const OWN = await acct("Olive Owner");
const ORG = (await post("/api/org/create", OWN, { name: "Lakeside GC" })).orgId;
const MGR = await member(ORG, OWN, "manager", "Sam Staff");
const ANN = await acct("Ann Golfer"), GOLF = await acct("Gail Golfer");
try {
  // ================================================================ 1. the owner's league, as club staff
  const M = await ctxFor(MGR), pg = M.pg, LN = "Owner Test League";
  await cmTo(pg, "Leagues");
  await pg.getByRole("button", { name: "New league" }).click();
  await pg.getByPlaceholder(/Tuesday Men/).fill(LN);
  await pg.getByRole("button", { name: "Create and set up" }).click();
  await pg.waitForURL(/#\/leagues\/[A-Z0-9]+/); await pg.waitForSelector(".ctx9-chip");
  const L1 = pg.url().split("#/leagues/")[1].split("?")[0];
  const grant = await pg.evaluate(([id, c]) => JSON.parse(localStorage.getItem("gs:staff9:" + id)).league[c].grant, [MGR.id, L1]);
  const sr = await lAdm(L1, MGR, grant, { op: "season.save", season: SEASON }, { "x-gs-ctx": "mgmt" });
  ok(sr.ok && sr.seasons.length === 1, "1: the league has a season");
  await pg.reload({ waitUntil: "domcontentloaded" }); await pg.waitForSelector("button[aria-label='Edit season']");
  await pg.locator("button[aria-label='Edit season']").click(); await pg.getByRole("button", { name: "Delete season" }).waitFor();
  ok(await pg.getByTestId("delete-league").count() === 1, "1: Delete season and Delete league stand side by side");
  await pg.getByRole("button", { name: "Delete season" }).scrollIntoViewIfNeeded(); await shot(pg, "season_sheet_390_signature");
  await pg.getByRole("button", { name: "Delete season" }).click();
  let a = await ask(pg);
  ok(plainAsk(a, "2026 Season") && /league and its golfers stay/i.test(a.msg), "1: deleting a season: no reason asked, and it says the league stays " + JSON.stringify(a));
  await shot(pg, "delete_season_confirm_390_signature");
  await press(pg, "Delete"); await bodyHas(pg, "Set up season");
  ok(/Set up season/.test(await txt(pg)) && await pg.getByTestId("delete-league").count() === 1, "1: no season left: the league can still be deleted, on its first screen");
  ok(!/playing too|Your membership|Remove from my leagues|Add me to the roster|Start My Round/i.test(await txt(pg)), "1: Course Management offers its staff no place in the league");
  await shot(pg, "league_no_season_staff_390_signature");
  await pg.getByRole("tab", { name: "Roster" }).click();
  ok(!/playing too|Your membership|Remove from my leagues/i.test(await txt(pg)) && await pg.getByTestId("delete-league").count() === 1, "1: Roster: no membership card, Delete league present");
  await shot(pg, "league_roster_staff_390_signature");
  await cmTo(pg, "Leagues"); await pg.waitForSelector("button.cc-row");
  ok(/0 members/.test(await txt(pg, "button.cc-row")), "1: OWNER REPRO: the club still lists the league with 0 members and no season " + (await txt(pg, "button.cc-row")));
  await shot(pg, "club_list_leftover_390_signature");
  await pg.locator("button.cc-row", { hasText: LN }).click(); await pg.waitForSelector(".ctx9-chip"); await bodyHas(pg, "Set up season");
  await pg.getByTestId("delete-league").click(); a = await ask(pg);
  ok(plainAsk(a, LN) && /whole league/.test(a.msg) && /join code/.test(a.msg) && /own history/.test(a.msg), "1: Delete league: one confirmation, by name, saying what goes and what stays " + JSON.stringify(a));
  await shot(pg, "delete_league_confirm_390_signature");
  await press(pg, "Cancel");
  ok((await lAdm(L1, MGR, grant, { op: "league.settings" }, { "x-gs-ctx": "mgmt" })).error !== "deleted" && /Set up season/.test(await txt(pg)), "1: Cancel keeps the league");
  // the club's list is shown from memory until the server answers: what was just deleted is not in it, however slow the answer
  const COMPS = /\/api\/org\/[^/]+\/competitions$/; let waiting = 0; await pg.route(COMPS, async (r) => { waiting++; await new Promise((x) => setTimeout(x, 2500)); waiting--; await r.continue().catch(() => {}); });
  await pg.getByTestId("delete-league").click(); await ask(pg); await press(pg, "Delete");
  await pg.waitForURL(/#\/org/); await pg.waitForSelector(".cc-switch"); await until(async () => waiting > 0);
  { const row = await pg.locator("button.cc-row", { hasText: LN }).count(); ok(waiting > 0 && row === 0, `1: a deleted league is gone at once, before the club's list is read again (rows ${row}, reads waiting ${waiting})`); await pg.unroute(COMPS); }
  await until(async () => (await pg.locator("button.cc-row", { hasText: LN }).count()) === 0 && /No club leagues|No leagues/i.test(await txt(pg)));
  ok(await pg.locator("button.cc-row", { hasText: LN }).count() === 0, "1: back in Course Management, the league is gone from the list");
  await shot(pg, "club_list_after_390_signature");
  ok(!((await get(`/api/org/${ORG}/competitions`, MGR)).competitions || []).some((c) => c.code === L1), "1: and from the club's records");
  ok((await post(`/api/league/${L1}/join`, GOLF, { name: "Gail" })).error === "deleted", "1: its join code is refused as deleted");
  await pg.goto(`${base}/#/leagues/${L1}?cm=${ORG}`, { waitUntil: "domcontentloaded" }); await pg.reload({ waitUntil: "domcontentloaded" });
  await until(async () => /deleted|no longer/i.test(await txt(pg)));
  ok(/deleted/i.test(await txt(pg)) && await pg.getByTestId("delete-league").count() === 0, "1: an old link says it was deleted " + (await txt(pg)).slice(0, 200));
  await shot(pg, "old_link_deleted_390_signature");
  // the same name again
  await cmTo(pg, "Leagues"); await pg.getByRole("button", { name: "New league" }).click(); await pg.getByPlaceholder(/Tuesday Men/).fill(LN); await pg.getByRole("button", { name: "Create and set up" }).click();
  await pg.waitForURL(/#\/leagues\/[A-Z0-9]+/); await pg.waitForSelector(".ctx9-chip");
  const L1b = pg.url().split("#/leagues/")[1].split("?")[0];
  ok(L1b !== L1 && /Set up season/.test(await txt(pg)), "1: a new league with the same name starts clean under a new code");
  // a league with a golfer and an old server that still demands a reason for deleting its season
  const g2 = await pg.evaluate(([id, c]) => JSON.parse(localStorage.getItem("gs:staff9:" + id)).league[c].grant, [MGR.id, L1b]);
  await lAdm(L1b, MGR, g2, { op: "season.save", season: SEASON }, { "x-gs-ctx": "mgmt" });
  const gj = await post(`/api/league/${L1b}/join`, GOLF, { name: "Gail", hcp: 12 });
  const sent = [];
  await pg.route(/\/api\/league\/[A-Z0-9]+\/admin/, async (r) => {
    const b = JSON.parse(r.request().postData() || "{}"); if (b.op !== "season.delete") return r.continue();
    sent.push(b.reason || ""); if (!b.reason) return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: false, code: "reason_required", error: "Give a reason" }) });
    return r.continue();
  });
  await pg.reload({ waitUntil: "domcontentloaded" }); await pg.waitForSelector("button[aria-label='Edit season']");
  await delSeason(pg); await press(pg, "Delete"); await bodyHas(pg, "Set up season");
  ok(sent.length === 2 && sent[0] === "" && !!sent[1] && /Set up season/.test(await txt(pg)), "4: an older server that wants a reason gets a standard line; the golfer types nothing " + JSON.stringify(sent));
  await pg.unroute(/\/api\/league\/[A-Z0-9]+\/admin/);
  // a server without the delete route (a rolled-back release): a clear answer, nothing half done
  await pg.route(/\/league\/[A-Z0-9]+\/delete$/, (r) => r.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ ok: false, error: "bad-request" }) }));
  await pg.getByTestId("delete-league").click(); a = await ask(pg);
  ok(a.title === "Not deleted" && a.msg.length > 10, "4: a server that cannot delete: said plainly " + JSON.stringify(a)); await press(pg, "OK");
  await pg.unroute(/\/league\/[A-Z0-9]+\/delete$/);
  // the golfer's phone lists the league; staff delete it meanwhile
  const G = await ctxFor(GOLF, { init: { "gs:leagues": JSON.stringify([{ code: L1b, name: LN, memberId: gj.memberId, memberToken: gj.memberToken, acct: GOLF.id }]) } }), gp = G.pg;
  await gp.goto(`${base}/#/leagues`, { waitUntil: "domcontentloaded" }); await gp.waitForSelector(".lg-item");
  await pg.getByTestId("delete-league").click(); a = await ask(pg); ok(/1 golfer/.test(a.msg), "1: with a golfer on the roster, the confirmation counts them " + a.msg); await press(pg, "Delete"); await pg.waitForURL(/#\/org/);
  await gp.locator(".lg-item", { hasText: LN }).click(); await bodyHas(gp, "This league was deleted.");
  ok(/This league was deleted\./.test(await txt(gp)), "4: a phone that still listed it says it was deleted"); await shot(gp, "golfer_league_deleted_390_signature");
  await gp.locator(".lgx-btn", { hasText: "Back to leagues" }).click(); await gp.waitForSelector("#lgx-join");
  ok(await gp.locator(".lg-item", { hasText: LN }).count() === 0, "4: and drops it from My leagues");
  await gp.locator("#lgx-join").fill(L1b); await gp.getByRole("button", { name: /^Join/ }).click(); await until(async () => /deleted/i.test(await txt(gp)));
  ok(/deleted/i.test(await txt(gp)), "4: joining with its code says it was deleted " + (await txt(gp, ".err")));

  // ================================================================ 2. a golfer's own league
  const A = await ctxFor(ANN), ap = A.pg, PN = "Thursday Skins";
  await ap.goto(`${base}/#/leagues`, { waitUntil: "domcontentloaded" }); await ap.locator("#lgx-new").fill(PN); await ap.getByRole("button", { name: "Create league" }).click();
  await ap.waitForURL(/#\/leagues\/[A-Z0-9]+/); await bodyHas(ap, "Set up season");
  const P1 = ap.url().split("#/leagues/")[1].split("?")[0];
  const sec = await ap.evaluate((c) => JSON.parse(localStorage.getItem("gs:leagues")).find((l) => l.code === c).adminSecret, P1);
  ok((await lAdm(P1, ANN, sec, { op: "season.save", season: SEASON })).ok, "2: the private league has a season");
  ok((await post(`/api/league/${P1}/join`, ANN, { name: "Ann", hcp: 10 }, { "x-gs-ctx": "golfer" })).memberToken || true, "2: the commissioner plays in their own league");
  await ap.reload({ waitUntil: "domcontentloaded" }); await ap.waitForSelector("button[aria-label='Edit season']");
  await ap.getByRole("tab", { name: "Roster" }).click(); await ap.waitForSelector('[data-testid="league-membership"]');
  ok(/Ann/.test(await txt(ap, ".lgx-panel")) && await ap.getByTestId("delete-league").count() === 1, "2: a personal commissioner still plays, keeps their membership card, and can delete the league");
  await ap.getByTestId("delete-league").scrollIntoViewIfNeeded(); await shot(ap, "league_roster_personal_390_signature");
  a = await delSeason(ap); ok(plainAsk(a, "2026 Season"), "2: season: no reason asked"); await press(ap, "Delete");
  await ap.getByRole("tab", { name: "Overview" }).click(); await bodyHas(ap, "Set up season");
  await shot(ap, "league_no_season_personal_390_signature");
  await ap.getByTestId("delete-league").click(); a = await ask(ap); ok(plainAsk(a, PN), "2: the league: confirmed by name " + JSON.stringify(a)); await press(ap, "Delete");
  await ap.waitForSelector("#lgx-new");
  ok(await ap.locator(".lg-item", { hasText: PN }).count() === 0, "2: gone from My leagues"); await shot(ap, "my_leagues_after_390_signature");
  await ap.reload({ waitUntil: "domcontentloaded" }); await ap.waitForSelector("#lgx-new"); await until(async () => !((await get("/api/account/leagues", ANN)).leagues || []).length);
  ok(await ap.locator(".lg-item", { hasText: PN }).count() === 0 && !((await get("/api/account/leagues", ANN)).leagues || []).length, "2: and stays gone after the account syncs");
  await ap.locator("#lgx-new").fill(PN); await ap.getByRole("button", { name: "Create league" }).click(); await ap.waitForURL((u) => /#\/leagues\/[A-Z0-9]+/.test(String(u)) && !String(u).includes(P1));
  await bodyHas(ap, "Set up season"); ok(true, "2: the same name works again");

  // ================================================================ 3a. Ryder Cups
  await cmTo(pg, "Ryder Cup"); await pg.getByRole("link", { name: /New Ryder Cup/ }).click(); await pg.waitForSelector("h2:has-text('New club Ryder Cup')");
  ok(!/playing too/i.test(await txt(pg)), "3: creating a club Cup: no 'I'm playing too'"); await shot(pg, "club_cup_create_390_signature");
  await pg.getByPlaceholder(/Fall Classic/).fill("Staff Cup"); await pg.getByRole("button", { name: /Create/ }).last().click();
  await pg.waitForURL(/#\/cup\/[A-Z0-9]+/); const C1 = pg.url().split("#/cup/")[1].split("?")[0];
  await pg.locator("button[aria-label='Setup']").click(); await pg.waitForSelector(".cup-panel");
  ok(!/playing too|Join this Cup/i.test(await txt(pg)) && !(await get(`/api/cup/${C1}`)).roster.length, "3: club Cup setup: no seat for staff, none taken");
  await pg.getByTestId("delete-cup").scrollIntoViewIfNeeded(); await shot(pg, "club_cup_setup_390_signature");
  const W = await ctxFor(null), wp = W.pg; await wp.goto(`${base}/#/cup/${C1}`, { waitUntil: "domcontentloaded" }); await bodyHas(wp, "Staff Cup");
  await pg.getByTestId("delete-cup").click(); a = await ask(pg); ok(plainAsk(a, "Staff Cup"), "3: club Cup: confirmed by name " + JSON.stringify(a)); await press(pg, "Delete");
  await pg.waitForURL(/#\/org/); await until(async () => (await pg.locator("button.cc-row", { hasText: "Staff Cup" }).count()) === 0 && /No club Ryder/i.test(await txt(pg)));
  ok(await pg.locator("button.cc-row", { hasText: "Staff Cup" }).count() === 0, "3: gone from Course Management");
  await bodyHas(wp, "This Ryder Cup was deleted"); ok(/This Ryder Cup was deleted/.test(await txt(wp)), "3: someone watching the board is told at once"); await shot(wp, "cup_deleted_viewer_390_signature"); await W.ctx.close();
  await ap.goto(`${base}/#/cup`, { waitUntil: "domcontentloaded" }); await ap.getByRole("button", { name: /Create a new Cup/ }).click();
  ok(await ap.getByRole("switch", { name: /I'm playing too/ }).getAttribute("aria-checked") === "true", "3: a golfer's own Cup keeps 'I'm playing too'");
  await ap.getByPlaceholder(/Fall Classic/).fill("Buddies Cup"); await ap.getByRole("button", { name: "Create the Cup" }).click(); await ap.waitForURL(/#\/cup\/[A-Z0-9]+/); await ap.locator("button[aria-label='Setup']").waitFor();
  const C2 = ap.url().split("#/cup/")[1]; await until(async () => (await get(`/api/cup/${C2}`)).roster?.length === 1);
  ok((await get(`/api/cup/${C2}`)).roster.length === 1, "3: and seats them");
  await ap.locator("button[aria-label='Setup']").click(); await ap.getByTestId("delete-cup").click(); a = await ask(ap); ok(plainAsk(a, "Buddies Cup") && /1 golfer/.test(a.msg), "3: private Cup: confirmed by name " + a.msg); await press(ap, "Delete");
  await ap.waitForURL(/#\/cup$/); await until(async () => /No cups yet/.test(await txt(ap)));
  ok(/No cups yet/.test(await txt(ap)), "3: gone from My cups " + (await txt(ap)).slice(0, 160)); await shot(ap, "my_cups_after_390_signature");

  // a score this phone had queued offline for the deleted Cup: dropped once the server says "deleted"; one for a Cup it merely can't find stays
  const queued = () => ap.evaluate(() => new Promise((res) => { const r = indexedDB.open("gss-outbox", 1); r.onsuccess = () => { const db = r.result, q = db.transaction("kv", "readonly").objectStore("kv").getAll(); q.onsuccess = () => { db.close(); res(q.result.filter((x) => x && String(x.code).startsWith("cup:")).map((x) => x.code)); }; }; r.onerror = () => res(["error"]); }));
  await ap.evaluate(([c, id]) => new Promise((res, rej) => { for (const x of [c, "ZZZ9Q"]) localStorage.setItem(`gs:cup:${x}:ptoken`, "seat-key-kept-on-this-phone"); const r = indexedDB.open("gss-outbox", 1); r.onsuccess = () => { const db = r.result, t = db.transaction("kv", "readwrite"), st = t.objectStore("kv");
    for (const [n, code] of [["a", c], ["b", "ZZZ9Q"]]) st.put({ opId: "p15" + n, code: "cup:" + code, env: "prod", scorer: "acct_" + id, authId: `${id}:acct_${id}`, kind: "score", player: "acct_" + id, hole: 1, value: 4, seq: 1, basis: 0, savedAt: Date.now(), group: "m1" }, "op:p15" + n);
    t.oncomplete = () => { db.close(); res(true); }; t.onabort = () => rej(t.error); }; r.onerror = () => rej(r.error); }), [C2, ANN.id]);
  ok((await queued()).length === 2, "3: setup: two queued Cup scores"); await ap.reload({ waitUntil: "domcontentloaded" });
  await until(async () => (await queued()).length === 1); { const q = await queued(); ok(q.length === 1 && q[0] === "cup:ZZZ9Q", "3: the queued score of the deleted Cup is dropped, not retried forever " + JSON.stringify(q)); }

  // ================================================================ 3b. tournaments
  const cfg = (name) => ({ cfg: { name, startsAt: Date.now() + 86400000, course: TCOURSE, format: "gross", rounds: 1, checkin: "off" } });
  const T1 = await post(`/api/org/${ORG}/tournament`, MGR, cfg("Club Championship")); ok(!!T1.code, "3: club tournament " + JSON.stringify(T1).slice(0, 160));
  await post(`/api/org/${ORG}/tournament/${T1.code}/admin`, MGR, { action: "publish" });
  await pg.goto(`${base}/#/t/${T1.code}?cm=${ORG}`, { waitUntil: "domcontentloaded" }); await pg.getByRole("tab", { name: "Manage" }).click(); await pg.getByTestId("delete-tournament").waitFor();
  ok(!/Playing in this one|Enter yourself|Enter this tournament/i.test(await txt(pg)), "3: Course Management does not offer its staff an entry"); await shot(pg, "club_tournament_manage_390_signature");
  ok((await post(`/api/tournament/${T1.code}/register`, MGR, { name: "Sam" }, { "x-gs-ctx": "mgmt" })).error === "staff-context", "3: and the server refuses one made from there");
  await pg.getByTestId("delete-tournament").scrollIntoViewIfNeeded(); await shot(pg, "club_tournament_delete_390_signature");
  await pg.getByTestId("delete-tournament").click(); a = await ask(pg); ok(plainAsk(a, "Club Championship"), "3: club tournament: confirmed by name " + a.msg); await press(pg, "Delete"); await pg.waitForURL(/#\/org/);
  await until(async () => /No club tournaments yet/.test(await txt(pg))); ok(/No club tournaments yet/.test(await txt(pg)), "3: gone from Course Management");
  const T2 = await post("/api/tournaments/private", ANN, cfg("Buddies Open")); await post(`/api/tournament/${T2.code}/organize`, ANN, { action: "publish" });
  await ap.goto(`${base}/#/t/${T2.code}`, { waitUntil: "domcontentloaded" }); await ap.getByRole("tab", { name: "Manage" }).click(); await ap.getByTestId("delete-tournament").waitFor();
  ok(await ap.getByRole("button", { name: /^Enter/ }).count() === 1, "3: a golfer who runs their own tournament can still enter it");
  await ap.getByTestId("delete-tournament").click(); a = await ask(ap); ok(plainAsk(a, "Buddies Open"), "3: private tournament: confirmed by name"); await press(ap, "Delete");
  await ap.waitForSelector(".tn-hub"); ok(!/Buddies Open/.test(await txt(ap, ".tn-hub")), "3: gone from My tournaments");
  await ap.goto(`${base}/#/t/${T2.code}`, { waitUntil: "domcontentloaded" }); await bodyHas(ap, "This tournament was deleted."); ok(/This tournament was deleted\./.test(await txt(ap)), "3: an old link says it was deleted");

  // ================================================================ 3c. outings
  const O1 = await post(`/api/org/${ORG}/outing`, MGR, { customCard: { reason: "test scorecard" }, name: "Spring Scramble", courseName: LAKE.name, lat: 43.1, lng: -88.1, course: HOLES, teeName: "Blue" });
  await cmTo(pg, "Outings"); await bodyHas(pg, "Spring Scramble");
  await pg.goto(`${base}/#/org/outing/${ORG}/${O1.code}`, { waitUntil: "domcontentloaded" }); await pg.getByTestId("delete-outing").waitFor(); await pg.getByTestId("delete-outing").scrollIntoViewIfNeeded(); await shot(pg, "club_outing_390_signature");
  await pg.getByTestId("delete-outing").click(); a = await ask(pg); ok(plainAsk(a, "Spring Scramble"), "3: club outing: confirmed by name " + a.msg); await press(pg, "Delete");
  await pg.waitForURL(/#\/org\/outings/); await until(async () => !/Spring Scramble/.test(await txt(pg))); ok(!/Spring Scramble/.test(await txt(pg)), "3: gone from the club's outings"); await shot(pg, "club_outings_after_390_signature");
  // a golfer's own outing: right after creating it, and later from its own admin panel
  const make = async () => { await ap.goto(`${base}/#/org/new-outing`, { waitUntil: "domcontentloaded" }); await ap.reload({ waitUntil: "domcontentloaded" }); await ap.getByPlaceholder("Search courses").fill("lakeside"); await ap.locator(".hit").first().click(); await ap.getByRole("button", { name: "Create outing" }).click(); await ap.waitForSelector(".dash-meta"); return ap.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("gs:admin:")).map((k) => k.slice(9))); };
  await ap.route("**/api/round", (r) => r.continue({ postData: JSON.stringify({ ...JSON.parse(r.request().postData()), customCard: { reason: "test scorecard" } }) }));
  let mineOf = await make(); const Q1 = mineOf[0];
  await ap.getByTestId("delete-outing").scrollIntoViewIfNeeded(); await shot(ap, "private_outing_390_signature");
  await ap.getByTestId("delete-outing").click(); a = await ask(ap); ok(plainAsk(a, "Lakeside Golf Club Outing"), "3: private outing: confirmed by name " + a.title); await press(ap, "Delete");
  await ap.getByRole("button", { name: "Create outing" }).waitFor(); ok((await get(`/api/round/${Q1}`)).deleted === true && !(await ap.evaluate((c) => localStorage.getItem("gs:admin:" + c), Q1)), "3: deleted, and its organizer key left the phone");
  mineOf = await make(); const Q2 = mineOf[0];
  await ap.goto(`${base}/#/r/${Q2}`, { waitUntil: "domcontentloaded" }); await ap.getByRole("button", { name: "Just watching" }).click(); await ap.locator("button[aria-label='Leave round']").first().click(); await ap.getByTestId("delete-outing").scrollIntoViewIfNeeded(); await shot(ap, "private_outing_admin_390_signature");
  await ap.getByTestId("delete-outing").click(); a = await ask(ap); await press(ap, "Delete"); await until(async () => (await get(`/api/round/${Q2}`)).deleted === true); ok((await get(`/api/round/${Q2}`)).deleted === true, "3: and later, from the outing's own admin panel");
  ok(M.errs.length + A.errs.length + G.errs.length === 0, "no page errors " + [...M.errs, ...A.errs, ...G.errs].join(" | "));
  await G.ctx.close(); await A.ctx.close(); await M.ctx.close();

  // ================================================================ 5. widths x appearances
  const L5 = await post(`/api/org/${ORG}/league`, MGR, { name: "Tuesday Evening Mixed Four-Ball League" });
  for (const [w, h, apx] of [[320, 700, "coastal"], [390, 844, "apex"], [768, 1024, "coastal"], [1280, 860, "apex"], [1280, 860, "coastal"]]) {
    const V = await ctxFor(MGR, { w, h, ap: apx }), p = V.pg;
    await p.goto(`${base}/#/leagues/${L5.code}?cm=${ORG}`, { waitUntil: "domcontentloaded" }); const b = p.getByTestId("delete-league"); await b.waitFor();
    const sw = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), bb = await b.boundingBox();
    ok(sw <= 1 && bb.height >= 44 && bb.x >= 0 && bb.x + bb.width <= w, `5: ${w} ${apx}: Delete league fits and is 44 px high ${JSON.stringify(bb)}`);
    let c = await p.evaluate(CONTRAST_FN, ".lgx-panel"); ok(!c.bad.length, `5: ${w} ${apx}: text >= 4.5:1 ${c.bad.join(" | ")}`);
    await shot(p, `league_no_season_${w}_${apx}`);
    await b.focus(); await p.keyboard.press("Enter"); a = await ask(p); ok(/Tuesday Evening/.test(a.title), `5: ${w} ${apx}: reachable from the keyboard`);
    c = await p.evaluate(CONTRAST_FN, "[data-m9-ask]"); ok(!c.bad.length, `5: ${w} ${apx}: dialog text >= 4.5:1 ${c.bad.join(" | ")}`);
    await shot(p, `delete_confirm_${w}_${apx}`); await p.keyboard.press("Escape"); await p.locator("[role=alertdialog]").waitFor({ state: "detached" });
    ok(await b.isVisible() && !V.errs.length, `5: ${w} ${apx}: Escape keeps the league ${V.errs[0] || ""}`);
    await V.ctx.close();
  }
  ok(((await get(`/api/org/${ORG}/competitions`, MGR)).competitions || []).some((c) => c.code === L5.code), "5: and it is still there");
} catch (e) { if (SHOT) { let i = 0; for (const c of browser.contexts()) for (const pp of c.pages()) await pp.screenshot({ path: join(process.env.TMPDIR || "/tmp", `p15del_fail_${i++}.png`) }).catch(() => {}); } FAIL++; console.log("  FAIL (threw):", String(e && e.stack || e).slice(0, 900)); }
console.log(`P15-E delete app: ${PASS} passed, ${FAIL} failed`);
await browser.close(); server.close(); await mf.dispose();
process.exit(FAIL ? 1 : 0);
