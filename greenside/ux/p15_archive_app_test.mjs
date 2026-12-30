// Package 15 review — RUNNING-APP gate (real SPA + real Worker under miniflare): what has final results is archived, what
// is unused is deleted, and the app never says "nothing was deleted" when it does not know.
//  1  a club league and a golfer's own with a final week, a club outing with finished cards: Archive, the Archived fold, Restore
//  2  the answer to a deletion is lost on the way back; the connection is down; a deletion that is still finishing
//  3  "Accept shared rounds" turned off with rounds shared: asked first, then off the board
//  4  widths x appearances
// Run from greenside/ after building (npx vite build + worker_bundle.mjs): node ux/p15_archive_app_test.mjs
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
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.P15ARC_PORT), DO = (c) => ({ className: c, useSQLite: true });
const EVID = evidenceDir(ROOT, "p15_archive"); const SHOT = process.env.SHOTS !== "0";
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
const V2 = { "x-league-client": "2" }, HOLES = LAKE.holes.map((h) => ({ ...h, yards: 380 }));
const cmTo = async (pg, label) => { await pg.goto(`${base}/#/org`, { waitUntil: "domcontentloaded" }); await pg.waitForSelector(".cm-hero"); await pg.locator(".cm-botnav button", { hasText: "Events" }).click(); await pg.waitForSelector(".cc-switch"); await pg.locator(".cc-switch button", { hasText: label }).click(); };
/** Delete / Archive / Restore sits under the roster of a league that has a season. */
const toBtn = async (pg) => { await pg.getByRole("tab", { name: "Roster" }).click(); await pg.getByTestId("delete-league").waitFor(); };
const fold = (pg) => pg.getByTestId("archived");
/** A league with one final week, over the API. */
const finalLeague = async (a, club, name) => {
  const c = await post(club ? `/api/org/${ORG}/league` : "/api/league/create", a, { name, creatorName: a.name, tz: "UTC" }), H = { ...V2, "x-league-admin": c.adminSecret, ...(club ? { "x-gs-ctx": "mgmt" } : {}) }, adm = (b) => post(`/api/league/${c.code}/admin`, a, b, H);
  const sid = (await adm({ op: "season.save", season: { name: "2026 Season", start: START, end: END, format: "net" } })).seasons[0].id, ev = (await adm({ op: "event.save", event: { seasonId: sid, date: TODAY, holes: 18, name: "Week 1", course: TCOURSE } })).events[0];
  const f = await adm({ op: "event.finalize", eventId: ev.id, ifRev: ev.rev, reason: "Rained out, no cards" }); if (!f.ok) console.log("  FAIL: setup finalize " + JSON.stringify(f).slice(0, 200)), FAIL++; return c;
};
console.log("P15 running-app gate: archive, honest answers, sharing off");
const OWN = await acct("Olive Owner"), ORG = (await post("/api/org/create", OWN, { name: "Lakeside GC" })).orgId, MGR = await member(ORG, OWN, "manager", "Sam Staff"), ANN = await acct("Ann Golfer"), BEN = await acct("Ben Golfer");
try {
  // ================================================================ 1. archive and restore
  const M = await ctxFor(MGR), pg = M.pg, LN = "Tuesday League", lg = await finalLeague(MGR, true, LN);
  await cmTo(pg, "Leagues"); await pg.locator("button.cc-row", { hasText: LN }).click(); await pg.waitForSelector(".ctx9-chip"); const btn = pg.getByTestId("delete-league"); await toBtn(pg);
  ok(/Archive league/.test(await btn.innerText()), "1: a league with a final week offers Archive, not Delete (" + (await btn.innerText()) + ")"); await btn.scrollIntoViewIfNeeded(); await shot(pg, "league_final_390_signature");
  await btn.click(); let a = await ask(pg);
  ok(a.title === `Archive ${LN}?` && a.fields === 0 && a.buttons.sort().join() === "Archive,Cancel" && /stay as they are/.test(a.msg) && /restore it any time/.test(a.msg), "1: one question, by name, saying what stays " + JSON.stringify(a)); await shot(pg, "archive_confirm_390_signature");
  await press(pg, "Archive"); await pg.waitForURL(/#\/org/); await fold(pg).waitFor();
  ok(await pg.locator("button.cc-row:visible", { hasText: LN }).count() === 0 && /Archived \(1\)/.test(await fold(pg).innerText()), "1: it leaves the club's list for a closed Archived section"); await shot(pg, "club_list_archived_390_signature");
  ok(!(await pg.locator(".cc-switch button", { hasText: "Leagues" }).innerText()).includes("1"), "1: and is not counted among the club's leagues");
  await fold(pg).locator("summary").click(); await pg.locator("button.cc-row:visible", { hasText: LN }).click(); await pg.waitForSelector(".ctx9-chip"); await pg.getByRole("tab", { name: "Schedule" }).click(); const wk = await bodyHas(pg, "Week 1"); await toBtn(pg);
  ok(wk && /Restore league/.test(await btn.innerText()), "1: it opens with everything it had, and offers Restore"); await btn.scrollIntoViewIfNeeded(); await shot(pg, "league_archived_open_390_signature");
  await btn.click(); await until(async () => /Archive league/.test(await btn.innerText())); await cmTo(pg, "Leagues"); await until(async () => (await pg.locator("button.cc-row:visible", { hasText: LN }).count()) === 1);
  ok(await fold(pg).count() === 0 && await pg.locator("button.cc-row:visible", { hasText: LN }).count() === 1, "1: Restore puts it back in the list, with one tap");
  // another member of staff, another phone: the same list
  await btn.count(); await post(`/api/org/${ORG}/league/${lg.code}/delete`, MGR, { archive: true }); const O = await ctxFor(OWN); await cmTo(O.pg, "Leagues"); await fold(O.pg).waitFor(); ok(await O.pg.locator("button.cc-row:visible").count() === 0, "1: every staff phone shows it archived"); await O.ctx.close();
  // a golfer's own league
  const PN = "Thursday Skins", pl = await finalLeague(ANN, false, PN), pj = await post(`/api/league/${pl.code}/join`, ANN, { name: "Ann", hcp: 10 }, { "x-gs-ctx": "golfer" });
  const A = await ctxFor(ANN, { init: { "gs:leagues": JSON.stringify([{ code: pl.code, name: PN, adminSecret: pl.adminSecret, memberId: pj.memberId, memberToken: pj.memberToken, acct: ANN.id }]) } }), ap = A.pg; await ap.goto(`${base}/#/leagues`, { waitUntil: "domcontentloaded" }); await ap.locator(".lg-item", { hasText: PN }).click(); await toBtn(ap); await ap.getByTestId("delete-league").click(); a = await ask(ap); ok(a.title === `Archive ${PN}?`, "1: a golfer's own league: the same question " + a.title); await press(ap, "Archive");
  await fold(ap).waitFor(); ok(await ap.locator(".lg-item:visible", { hasText: PN }).count() === 0, "1: folded away in My leagues"); await shot(ap, "my_leagues_archived_390_signature");
  await until(async () => (await get("/api/account/leagues", ANN)).leagues?.[0]?.archived); const A2 = await ctxFor(ANN); await A2.pg.goto(`${base}/#/leagues`, { waitUntil: "domcontentloaded" }); ok(await until(async () => (await fold(A2.pg).count()) === 1 && (await A2.pg.locator(".lg-item:visible").count()) === 0), "1: and on their other phone after it syncs"); await A2.ctx.close();
  // a club outing with a finished card
  const oc = (await post(`/api/org/${ORG}/outing`, MGR, { name: "Member Guest", customCard: { reason: "test scorecard" }, courseName: LAKE.name, lat: 43.1, lng: -88.1, course: HOLES, players: [] })).code;
  { const r = await mf.dispatchFetch(`${base}/api/round/${oc}/connect`, { headers: { Upgrade: "websocket" } }), ws = r.webSocket, box = []; ws.accept(); ws.addEventListener("message", (e) => box.push(JSON.parse(e.data))); ws.send(JSON.stringify({ type: "addPlayer", id: "o1", name: "Ona", hcp: 9, group: "1" })); const k = await until(async () => box.find((m) => m.type === "session")); ws.send(JSON.stringify({ type: "identify", pid: "o1", sk: k.sk, rid: 1 })); await until(async () => box.find((m) => m.type === "identified")); for (let h = 1; h <= 18; h++) ws.send(JSON.stringify({ type: "score", playerId: "o1", hole: h, strokes: 5 })); await until(async () => Object.keys((await get(`/api/round/${oc}`)).scores?.o1 || {}).length === 18); }
  await pg.reload({ waitUntil: "domcontentloaded" }); await cmTo(pg, "Outings"); await pg.locator(".od-row", { hasText: "Member Guest" }).click(); await pg.getByTestId("delete-outing").click(); a = await ask(pg); ok(a.title === "Archive Member Guest?" && /leaderboard/.test(a.msg), "1: an outing with a finished card is archived, not deleted " + JSON.stringify(a)); await press(pg, "Archive"); await fold(pg).waitFor(); ok(await pg.locator(".od-row:visible", { hasText: "Member Guest" }).count() === 0, "1: folded away in Outings"); await shot(pg, "outings_archived_390_signature");
  // a scramble: one score per team and nobody with a card of their own
  const sc = (await post(`/api/org/${ORG}/outing`, MGR, { name: "Two Man Scramble", customCard: { reason: "test scorecard" }, courseName: LAKE.name, lat: 43.1, lng: -88.1, course: HOLES, players: [] })).code; await post(`/api/org/${ORG}/outing/${sc}/scoring/set-team-mode`, MGR, { mode: "scramble" });
  { const r = await mf.dispatchFetch(`${base}/api/round/${sc}/connect`, { headers: { Upgrade: "websocket" } }), ws = r.webSocket, box = []; ws.accept(); ws.addEventListener("message", (e) => box.push(JSON.parse(e.data))); ws.send(JSON.stringify({ type: "addPlayer", id: "s1", name: "Sky", hcp: 9, group: "1" })); const k = await until(async () => box.find((m) => m.type === "session")); ws.send(JSON.stringify({ type: "identify", pid: "s1", sk: k.sk, rid: 1 })); await until(async () => box.find((m) => m.type === "identified")); for (let h = 1; h <= 18; h++) ws.send(JSON.stringify({ type: "teamScore", group: "1", hole: h, strokes: 4 })); await until(async () => Object.keys((await get(`/api/round/${sc}`)).teamScores?.["1"] || {}).length === 18); }
  await pg.reload({ waitUntil: "domcontentloaded" }); await cmTo(pg, "Outings"); await pg.locator(".od-row", { hasText: "Two Man Scramble" }).click(); const od = pg.getByTestId("delete-outing"); await od.waitFor(); const said = await until(async () => (/Archive/.test(await od.innerText()) ? od.innerText() : null), 3000); await od.click(); a = await ask(pg); ok(/Archive outing/.test(said || "") && a.title === "Archive Two Man Scramble?", `1: a finished scramble offers Archive, not Delete (${said}; ${a.title})`); await shot(pg, "scramble_archive_390_signature");
  // the club's list is shown from memory until the server answers: what was just archived is not among the open ones, however slow the answer
  const SLOW = /\/api\/org\/[^/]+\/(get|competitions)$/, slow = async () => { let n = 0; await pg.route(SLOW, async (r) => { n++; await new Promise((x) => setTimeout(x, 2500)); await r.continue().catch(() => {}); }); return () => n; };
  { const n = await slow(); await press(pg, "Archive"); await fold(pg).waitFor(); ok(await pg.locator(".od-row:visible", { hasText: "Two Man Scramble" }).count() === 0 && /Archived \(2\)/.test(await fold(pg).innerText()), `1: an archived outing is folded away at once, before the club's list is read again (${await fold(pg).innerText()}; ${n()} reads waiting)`); await pg.unroute(SLOW); }
  // a week made final and opened again to correct it
  const RN = "Correction League", rl = await finalLeague(MGR, true, RN), rh = { ...V2, "x-league-admin": rl.adminSecret, "x-gs-ctx": "mgmt" }, radm = (b) => post(`/api/league/${rl.code}/admin`, MGR, b, rh); { const mem = await post(`/api/league/${rl.code}/join`, BEN, { name: "Ben", hcp: 9 }, { "x-gs-ctx": "golfer" }); const w = (await get(`/api/league/${rl.code}/state`, MGR, rh)).events[0]; await radm({ op: "event.reopen", eventId: w.id, ifRev: w.rev, reason: "Rain stopped" }); const rd = (await post("/api/round", BEN, { formats: { net: true }, players: [{ id: "p1", name: "Ben", hcp: 9 }], course: HOLES, courseName: LAKE.name, customCard: { reason: "test scorecard" } })).code, ws = (await mf.dispatchFetch(`${base}/api/round/${rd}/connect`, { headers: { Upgrade: "websocket" } })).webSocket, box = []; ws.accept(); ws.addEventListener("message", (e) => box.push(JSON.parse(e.data))); ws.send(JSON.stringify({ type: "addPlayer", id: "b1", name: "Ben", hcp: 9 })); const k = await until(async () => box.find((m) => m.type === "session")); ws.send(JSON.stringify({ type: "identify", pid: "b1", sk: k.sk, rid: 1 })); await until(async () => box.find((m) => m.type === "identified")); for (let h = 1; h <= 18; h++) ws.send(JSON.stringify({ type: "score", playerId: "b1", hole: h, strokes: 5 })); await until(async () => Object.keys((await get(`/api/round/${rd}`)).scores?.b1 || {}).length === 18);
    const at = async () => (await get(`/api/league/${rl.code}/state`, MGR, rh)).events[0]; let e = await at(); await post(`/api/league/${rl.code}/submit`, MGR, { roundCode: rd, eventId: e.id, ifRev: e.rev, assign: { b1: "m:" + mem.memberId }, override: ["date"], reason: "Filed by the committee" }, rh); e = await at(); if (Object.keys(e.pending || {}).length) await radm({ op: "result.confirm", eventId: e.id, memberId: mem.memberId, ifRev: e.rev, reason: "Checked" }); const w2 = (await get(`/api/league/${rl.code}/state`, MGR, rh)).events[0], f = await radm({ op: "event.finalize", eventId: w2.id, ifRev: w2.rev }), o = await radm({ op: "event.reopen", eventId: w2.id, ifRev: f.events?.[0]?.rev, reason: "A wrong score" }); ok(f.ok && o.ok && !o.events[0].finalizedAt && Object.keys(o.events[0].results || {}).length === 1, "1: setup: a week with a card, final and opened again " + JSON.stringify([f.error, o.error])); }
  await cmTo(pg, "Leagues"); await pg.reload({ waitUntil: "domcontentloaded" }); await cmTo(pg, "Leagues"); await pg.locator("button.cc-row:visible", { hasText: RN }).click(); await pg.waitForSelector(".ctx9-chip"); await toBtn(pg); ok(/Archive league/.test(await btn.innerText()), "1: a league whose final week was reopened still offers Archive, not Delete " + (await btn.innerText()));
  // the answer to Archive is lost: nothing is claimed, and pressing it again archives. It never restores
  const AR = /\/league\/[A-Z0-9]+\/delete$/, arch = async () => (await get(`/api/org/${ORG}/get`, MGR)).events?.find((e) => e.code === rl.code)?.archivedAt; let lost = false; await pg.route(AR, async (r) => { if (lost) return r.abort(); if (JSON.parse(r.request().postData() || "{}").archive !== undefined) { lost = true; await r.fetch(); return r.abort(); } return r.continue(); }); // it reached the server; then the connection is gone
  await btn.click(); await ask(pg); await press(pg, "Archive"); a = await until(async () => { const x = await ask(pg); return x.title === "Not confirmed" ? x : null; }); ok(a && !/[Nn]othing (was|is)/.test(a.msg) && !!(await arch()), "1: archived, but the answer was lost: it says so, and does not say nothing changed " + JSON.stringify(a)); await shot(pg, "archive_not_confirmed_390_signature"); await press(pg, "OK"); await pg.unroute(AR);
  await slow(); await btn.click(); await fold(pg).waitFor(); { const on = !!(await arch()), row = await pg.locator("button.cc-row:visible", { hasText: RN }).count(); ok(on && row === 0, `1: pressing Archive again archives; it does not bring it back, and the list does not show it while it is read again (archived ${on}, rows ${row})`); } await pg.unroute(SLOW);
  await pg.goto(`${base}/#/org/dashboard`, { waitUntil: "domcontentloaded" }).catch(() => null);

  // ================================================================ 2. honest answers
  const mk = async (name) => { const c = await post("/api/league/create", ANN, { name, creatorName: "Ann" }); await ap.evaluate(([l, id]) => { const s = JSON.parse(localStorage.getItem("gs:leagues") || "[]"); s.unshift({ code: l.code, name: l.name, adminSecret: l.adminSecret, acct: id }); localStorage.setItem("gs:leagues", JSON.stringify(s)); }, [{ ...c, name }, ANN.id]); await ap.goto(`${base}/#/`, { waitUntil: "domcontentloaded" }); await ap.goto(`${base}/#/leagues`, { waitUntil: "domcontentloaded" }); await ap.reload({ waitUntil: "domcontentloaded" }); await ap.locator(".lg-item:visible", { hasText: name }).click(); await ap.getByTestId("delete-league").waitFor(); return c; };
  const RT = /\/api\/comp\/league\/[A-Z0-9]+\/delete$/; let conf = 0;
  await mk("Lost Answer"); await ap.route(RT, async (r) => { const b = JSON.parse(r.request().postData() || "{}"); if (b.confirm && conf++ === 0) { await r.fetch(); return r.abort(); } return r.continue(); });
  await ap.getByTestId("delete-league").click(); a = await ask(ap); await press(ap, "Delete"); await ap.waitForSelector("#lgx-new"); ok(conf === 2 && await ap.locator(".lg-item:visible", { hasText: "Lost Answer" }).count() === 0, `2: the answer was lost on the way back: the app asks again by itself and the league is gone (${conf})`); await ap.unroute(RT);
  const D = await mk("Dead Zone"); await ap.route(RT, (r) => (JSON.parse(r.request().postData() || "{}").confirm ? r.abort() : r.continue()));
  await ap.getByTestId("delete-league").click(); await ask(ap); await press(ap, "Delete"); a = await until(async () => { const x = await ask(ap); return x.title === "Not confirmed" ? x : null; });
  ok(a && /couldn't confirm/.test(a.msg) && /safe/.test(a.msg) && !/[Nn]othing was deleted/.test(a.msg), "2: no connection: it says it does not know, and that pressing Delete again is safe " + JSON.stringify(a)); await shot(ap, "not_confirmed_390_signature"); await press(ap, "OK"); await ap.unroute(RT);
  await ap.getByTestId("delete-league").click(); a = await ask(ap); ok(a.title === "Delete Dead Zone?", "2: connection back: it still exists, so it asks again " + a.title); await press(ap, "Delete"); await ap.waitForSelector("#lgx-new"); ok((await get(`/api/league/${D.code}/info`)).error === "deleted", "2: and now it is deleted");
  const F = await mk("Half Way"); await post(`/api/comp/league/${F.code}/delete`, ANN, { confirm: true, crash: "tomb", alarmMs: 600000 }); await ap.getByTestId("delete-league").click(); await ap.waitForSelector("#lgx-new"); ok(await ap.locator("[role=alertdialog]").count() === 0 && (await post(`/api/comp/league/${F.code}/delete`, ANN, {})).finishing === false, "2: one that was interrupted half way: pressing Delete finishes it, with no second question");

  // ================================================================ 3. sharing off
  await post(`/api/org/${ORG}/pace-settings`, OWN, { acceptShared: true }); const rd = await post("/api/round", ANN, { name: "Dawn patrol", courseName: LAKE.name, lat: 43.1, lng: -88.1, course: HOLES, players: [{ id: "z1", name: "Zara", hcp: 4, group: "1" }] }); ok((await post(`/api/round/${rd.code}/pace-share`, ANN, { orgId: ORG, token: rd.adminToken })).ok, "3: setup: a round is shared");
  await pg.goto(`${base}/#/org/settings`, { waitUntil: "domcontentloaded" }); await pg.reload({ waitUntil: "domcontentloaded" }); const box = pg.locator(".pz-accept input"); await box.waitFor(); await until(async () => /Shared with this club \(1\)/i.test(await txt(pg)));
  await box.uncheck(); await pg.getByRole("button", { name: "Save pace settings" }).click(); a = await ask(pg); ok(a.title === "Stop accepting shared rounds?" && /1 shared round leaves/.test(a.msg), "3: turning it off says what leaves " + JSON.stringify(a)); await shot(pg, "sharing_off_confirm_390_signature");
  await press(pg, "Cancel"); ok((await get(`/api/org/${ORG}/get`, OWN)).paceLinks.length === 1, "3: Cancel changes nothing");
  await pg.getByRole("button", { name: "Save pace settings" }).click(); await ask(pg); await press(pg, "Stop accepting"); await until(async () => (await get(`/api/org/${ORG}/get`, OWN)).paceOpen === false); await until(async () => !/Shared with this club/i.test(await txt(pg)));
  ok(!/Shared with this club/i.test(await txt(pg)) && !(await get(`/api/org/${ORG}/board`, OWN)).rounds.some((r) => r.paceOnly), "3: the shared round has left the club"); await shot(pg, "sharing_off_390_signature");

  // ================================================================ 3b. a round the handicap estimate leaves out says so
  const card5 = (to) => Object.fromEntries(Array.from({ length: to }, (_, i) => [i + 1, 5])), past = (code, to, course, ago) => ({ code, me: "p1", src: "casual", acct: ANN.id, savedAt: Date.now() - ago, endedAt: Date.now() - ago, courseName: code, course, players: [{ id: "p1", name: "Ann", hcp: 9 }], scores: { p1: card5(to) } });
  const REAL = PARS.map((par, i) => ({ num: i + 1, par, si: SI[i], yards: { 3: 170, 4: 390, 5: 520 }[par] })), H = await ctxFor(ANN, { init: { "gs:rounds": JSON.stringify([past("Whole", 18, REAL, 9e6), past("Thirteen", 13, REAL, 8e6), past("Doubt", 18, REAL.map((h) => (h.num === 3 ? { ...h, par: 5 } : h)), 7e6)]) } });
  const openRound = async (n) => { await H.pg.goto(`${base}/#/history`, { waitUntil: "domcontentloaded" }); await H.pg.reload({ waitUntil: "domcontentloaded" }); await H.pg.locator(`[data-rid="${n}:p1"]`).click(); await H.pg.locator(".hist-detail-acts").waitFor(); return (await H.pg.getByTestId("hist-nohcp").count()) ? H.pg.getByTestId("hist-nohcp").innerText() : ""; };
  const why = [await openRound("Whole"), await openRound("Thirteen"), await openRound("Doubt")]; ok(why[0] === "" && /full nine or eighteen/.test(why[1]) && /par of hole 3 looks wrong/.test(why[2]), "3b: History keeps all three rounds and says in one line why two are not in the estimate " + JSON.stringify(why)); await shot(H.pg, "history_not_counted_390_signature");

  // ================================================================ 4. widths and appearances
  for (const [w, h, apx] of [[320, 640, "coastal"], [390, 844, "highcontrast"], [768, 1024, "ember"], [1280, 800, "forest"]]) {
    const X = await ctxFor(MGR, { w, h, ap: apx }); if (w < 700) await cmTo(X.pg, "Leagues"); else { await X.pg.goto(`${base}/#/org/leagues`, { waitUntil: "domcontentloaded" }); }
    await fold(X.pg).waitFor(); await fold(X.pg).locator("summary").click(); await X.pg.locator("button.cc-row:visible").first().waitFor(); const m = await X.pg.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, h: document.querySelector(".arch-fold summary").getBoundingClientRect().height })), c = await X.pg.evaluate(CONTRAST_FN, ".arch-fold");
    ok(m.over <= 0 && m.h >= 44 && c.n > 0 && !c.bad.length, `4: ${w} ${apx}: fits, a full touch target, readable ${JSON.stringify([m, c.bad.slice(0, 3)])}`); await shot(X.pg, `archived_${w}_${apx}`); await X.ctx.close();
  }
  ok(!M.errs.length && !A.errs.length, "no page errors " + JSON.stringify([...M.errs, ...A.errs].slice(0, 3)));
} catch (e) { if (process.env.DBG) for (const c of browser.contexts()) for (const p of c.pages()) console.log("DBG", p.url(), (await txt(p)).replace(/\s+/g, " ").slice(0, 500)); FAIL++; console.log("  FAIL: stopped", String(e).slice(0, 600)); }
console.log(`P15 archive app: ${PASS} passed, ${FAIL} failed`);
await browser.close(); server.close(); await mf.dispose(); process.exit(FAIL ? 1 : 0);
