// T6 — running-app gate for the T6 tournament slice: name privacy on the event page, golfer concessions from the phone,
// the live match status in the Round totals card, four-ball pairs, multi-round team snapshots, spectator series
// standings + revocation, and the Course management journey. Screenshots: docs/review/tournament4 (3 appearances).
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { evidenceDir } from "./evidence_dir.mjs";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.T6_PORT), DO = (c) => ({ className: c, useSQLite: true });
const EVID = evidenceDir(ROOT, "tournament4"); mkdirSync(EVID, { recursive: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
const NUMS = PARS.map((_, i) => i + 1);
const COURSE = { customCard: { reason: "test scorecard" }, id: "wan1", name: "Wanaki Golf Course", where: "Menomonee Falls, WI", teeName: "Blue", layout: "18", holeNums: NUMS, pars: PARS, si: SI, yards: PARS.map(() => 380), rating: 72.3, slope: 131 };
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".webmanifest": "application/manifest+json", ".ico": "image/x-icon" };
let ipn = 0;
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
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
async function scorer(code, pid, sk) {
  const ws = (await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; const inbox = [];
  ws.accept(); ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  const waitFor = async (pred, ms = 3000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const i = inbox.findIndex(pred); if (i >= 0) return inbox.splice(i, 1)[0]; await sleep(5); } return null; };
  await sleep(20); ws.send(JSON.stringify({ type: "identify", pid, sk, rid: 1 })); await waitFor((m) => m.type === "identified");
  const score = async (player, hole, value) => { const op = { opId: "op_" + rnd(12), kind: "score", player, hole, value, scorer: "dev", seq: 1, basis: 0 }; ws.send(JSON.stringify({ type: "op", op })); return waitFor((m) => (m.type === "opAck" || m.type === "opConflict") && m.opId === op.opId); };
  return { score, close: () => { try { ws.close(); } catch { /* */ } } };
}
async function playCard(code, g, pid, values) {
  const x = await post(`/api/tournament/${code}/play`, g, {});
  const c = await scorer(x.code, pid, x.sk); let acks = 0;
  for (const h of NUMS) { const v = values(h); if (v == null) continue; const a = await c.score(pid, h, v); if (a?.type === "opAck") acks++; }
  c.close(); return acks;
}
// ---- a synthetic hole map at the event's course, so the Round screen shows the satellite view + totals card
const LAT0 = 43.17, LNG0 = -88.145, YD = 111320 * 1.0936133;
const HOLEMAP = { available: true, counts: { holes: 18 }, holes: PARS.map((par, i) => { const tee = [LAT0 + i * 0.006, LNG0]; const g = [tee[0] + 370 / YD, LNG0]; const d = 14 / YD, e = 0.00016;
  return { ref: i + 1, par, tee, greenC: g, green: [[g[0] - d, g[1] - e], [g[0] - d, g[1] + e], [g[0] + d, g[1] + e], [g[0] + d, g[1] - e]], line: [tee, g], fairways: [], rough: [], tees: [], hazards: [], teeToGreenYds: 370 }; }) };

console.log("T6 tournaments: privacy, golfer concession, live match in the Round header, pairs knockout, team rounds, spectator series, Course management journey (running app)");
const OWN = await acct("Sam Host");
const ORG = (await post("/api/org/create", OWN, { name: "Lakeside Golf Club" })).orgId;
ok(!!ORG, "club created");
const NAMES = ["Ava Reed", "Ben Cole", "Cal Diaz", "Dee Park", "Eve Lund", "Fay Moss", "Gus Hill", "Hal Ruiz"];
const G = []; for (const n of NAMES) G.push(await acct(n));
const startsAt = Date.now() + 3600000;
const view = (code, a = OWN) => get(`/api/tournament/${code}`, a);
const adm = (code) => (b) => post(`/api/org/${ORG}/tournament/${code}/admin`, OWN, b);
const mk = async (cfg) => { const r = await post(`/api/org/${ORG}/tournament`, OWN, { cfg: { startsAt, course: COURSE, checkin: "off", ...cfg }, lat: LAT0, lng: LNG0 }); await adm(r.code)({ action: "publish" }); return r.code; };

// KO: singles knockout, 4 golfers, started (concession + live match in the Round header)
const KO = await mk({ name: "Club Knockout", match: { seeding: "entry" } });
const pk = []; for (let i = 0; i < 4; i++) pk[i] = (await post(`/api/tournament/${KO}/register`, G[i], { name: NAMES[i], hcpIndex: 10 })).pid;
await adm(KO)({ action: "seedBracket", mode: "entry" });
ok((await adm(KO)({ action: "start" })).ok, "knockout started");
let kv = await view(KO);
const km = kv.match.bracket.matches[0].find((m) => m.a === pk[0] || m.b === pk[0]);
const kOpp = km.a === pk[0] ? km.b : km.a; const kOi = pk.indexOf(kOpp);
// Ava wins holes 1 and 2, opponent wins 3; halve 4..7 -> Ava 1 UP thru 7
await playCard(KO, G[0], pk[0], (h) => (h <= 7 ? PARS[h - 1] + (h <= 2 ? -1 : h === 3 ? 1 : 0) : null));
await playCard(KO, G[kOi], kOpp, (h) => (h <= 7 ? PARS[h - 1] : null));
// FB: four-ball knockout, 8 golfers, pairs not formed yet (organizer journey)
const FB = await mk({ name: "Better-Ball Knockout", match: { kind: "fourball" } });
for (let i = 0; i < 8; i++) await post(`/api/tournament/${FB}/register`, G[i], { name: NAMES[i], hcpIndex: 2 + i * 2 });
// TM: two-round better-ball team event, round 1 closed (official snapshot), round 2 live
const TM = await mk({ name: "Two-Day Better Ball", team: { kind: "fourball" }, format: "gross", groupSize: 4, rounds: 2 });
const pt = []; for (let i = 0; i < 8; i++) pt[i] = (await post(`/api/tournament/${TM}/register`, G[i], { name: NAMES[i], hcpIndex: 10 })).pid;
await adm(TM)({ action: "drawGroups", order: "registration" });
await adm(TM)({ action: "start" });
for (let i = 0; i < 8; i++) await playCard(TM, G[i], pt[i], (h) => PARS[h - 1] + (i === 0 && h === 2 ? -1 : 0) + (i >= 4 && h === 3 ? 1 : 0));
ok((await adm(TM)({ action: "completeRound" })).ok, "team round 1 complete");
ok((await adm(TM)({ action: "startRound" })).ok, "team round 2 started");
for (let i = 0; i < 4; i++) await playCard(TM, G[i], pt[i], (h) => (h <= 9 ? PARS[h - 1] : null));
// SR: a series: event 1 official, event 2 live with a spectator link
const SER = "Winter Series";
const S1 = await mk({ name: "Series Day 1", format: "gross", series: SER });
const ps1 = []; for (let i = 0; i < 4; i++) ps1[i] = (await post(`/api/tournament/${S1}/register`, G[i], { name: NAMES[i], hcpIndex: 5 })).pid;
await post(`/api/tournament/${S1}/x/consent`, G[0], { on: true });
await adm(S1)({ action: "drawGroups", order: "registration" }); await adm(S1)({ action: "start" });
for (let i = 0; i < 4; i++) await playCard(S1, G[i], ps1[i], (h) => PARS[h - 1] + (h === 1 ? i : 0));
ok((await adm(S1)({ action: "finalize" })).ok, "series event 1 official");
const S2 = await mk({ name: "Series Day 2", format: "gross", series: SER });
const ps2 = []; for (let i = 0; i < 4; i++) ps2[i] = (await post(`/api/tournament/${S2}/register`, G[i], { name: NAMES[i], hcpIndex: 5 })).pid;
await post(`/api/tournament/${S2}/x/consent`, G[0], { on: true });
await adm(S2)({ action: "drawGroups", order: "registration" }); await adm(S2)({ action: "start" });
for (let i = 0; i < 2; i++) await playCard(S2, G[i], ps2[i], (h) => (h <= 6 ? PARS[h - 1] : null));
const spec = await post(`/api/org/${ORG}/tournament/${S2}/share`, OWN, { action: "create" });
ok(spec.ok && spec.key, "spectator link for the live series event");

const browser = await blockProductionAll(await chromium.launch()); // the production site is never contacted from a test
async function ctxFor(acctX, w = 390, appearance = "coastal") {
  const h = w === 390 ? 844 : 900;
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: w < 800 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|services\.arcgis|nominatim|\/api\/weather/, (x) => x.abort());
  await ctx.route(/\/api\/holemap/, (x) => x.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(HOLEMAP) }));
  await ctx.route(/\/api\/geocode/, (x) => x.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ lat: LAT0, lng: LNG0 }) }));
  await ctx.addInitScript(([a, ap]) => { if (!sessionStorage.getItem("__init")) { sessionStorage.setItem("__init", "1"); if (a) localStorage.setItem("gs:account", JSON.stringify(a)); localStorage.setItem("gs:appearance", ap); } }, [acctX ? { id: acctX.id, secret: acctX.secret, name: acctX.name, username: "u" + acctX.id.slice(0, 6) } : null, appearance]);
  const pg = await ctx.newPage(); pg.setDefaultTimeout(9000); pg.on("dialog", (d) => d.accept());
  const errs = []; pg.on("pageerror", (e) => errs.push(String(e)));
  return { ctx, pg, errs };
}
const noHScroll = async (pg) => pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const lowContrast = (pg, sel) => pg.evaluate((s) => {
  // color-mix() computes to "color(srgb r g b / a)" with 0..1 channels: scale those to 0..255
  const parse = (c) => { const m = (c.match(/[\d.]+/g) || [0, 0, 0]).map(Number); const k = /^color\(srgb/.test(c) ? 255 : 1; return { r: m[0] * k, g: m[1] * k, b: m[2] * k, a: m[3] == null ? 1 : m[3] }; };
  const chan = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const lum = (c) => 0.2126 * chan(c.r) + 0.7152 * chan(c.g) + 0.0722 * chan(c.b);
  const bgOf = (el) => { let n = el; while (n) { const cs = getComputedStyle(n); const p = parse(cs.backgroundColor); if (p.a > 0.5) return p; if (cs.backgroundImage && cs.backgroundImage !== "none") { const m = cs.backgroundImage.match(/rgba?\([^)]+\)/); if (m) return parse(m[0]); } n = n.parentElement; } return { r: 0, g: 0, b: 0, a: 1 }; };
  const bad = [];
  document.querySelectorAll(s + " *").forEach((el) => {
    if (!(el instanceof HTMLElement) || el.closest("svg") || !el.offsetParent) return;
    if (![...el.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim())) return;
    const cs = getComputedStyle(el); if (parseFloat(cs.fontSize) >= 24 || el.closest("button:disabled") || parseFloat(cs.opacity) < 1) return;
    const f = parse(cs.color), b = bgOf(el); const L1 = lum(f), L2 = lum(b); const r = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    if (r < 4.5) bad.push(`${el.className || el.tagName}:"${el.textContent.trim().slice(0, 16)}" ${r.toFixed(2)}`);
  });
  return bad;
}, sel);
const shot = (pg, name, full = true) => pg.screenshot({ path: join(EVID, name + ".png"), fullPage: full });
const tab = (pg, name) => pg.getByRole("tab", { name }).click();
const settle = (pg, ms = 500) => pg.waitForTimeout(ms);
const checkSurface = async (pg, sel, label) => {
  ok(await noHScroll(pg), `${label}: no horizontal scroll`);
  const bad = await lowContrast(pg, sel); ok(bad.length === 0, `${label}: small text >= 4.5:1 ${bad.slice(0, 4).join(" | ")}`);
};
const AP = ["coastal", "apex", "lowpower"];
const evPage = async (pg, code, staff) => { await pg.goto(`${base}/#/t/${code}${staff ? "?cm=" + ORG : ""}`, { waitUntil: "domcontentloaded" }); await pg.waitForSelector(".tn-hero, .tn-tabs, [role=tab]"); await settle(pg, 400); };
const watchUrl = `${base}/#/watch/${ORG}/${spec.key}`;
try {
  const ONLY = process.env.T6_ONLY || "";
  // ======================================================== 1. privacy on the event page (consent default)
  if (!ONLY || ONLY === "privacy") {
    const X = await acct("Una Code");
    const P = await ctxFor(X, 390); const pg = P.pg;
    await evPage(pg, S2); await tab(pg, "Leaderboard"); await pg.waitForSelector(".tn-lb-item"); await settle(pg);
    const txt = await pg.locator(".tn-board, .tn-lb").first().innerText();
    ok(txt.includes("Ava Reed"), "code holder: a golfer who opted in shows by full name");
    ok(!txt.includes("Ben Cole") && !txt.includes("Cal Diaz") && txt.includes("B.C."), "code holder: everyone else shows by initials (consent default)");
    const rv = await get(`/api/tournament/${S2}`, X);
    ok(rv.privacy && rv.privacy.names === "consent" && !JSON.stringify(rv).includes("Ben Cole"), "the event API applies the same policy (no full name in the payload)");
    // the round API (scorecard of a group) is masked the same way for a code holder
    const rc = rv.groups?.[0]?.code || rv.me?.code;
    if (rc) { const rr = await get(`/api/round/${rc}`, X); ok(!JSON.stringify(rr).includes("Ben Cole"), "round API: no full name for a code holder who is not in the group"); }
    // the golfer's own group sees full names
    const A = await get(`/api/tournament/${S2}`, G[1]);
    ok(JSON.stringify(A).includes("Ben Cole") && JSON.stringify(A).includes("Cal Diaz"), "an entered golfer sees full names in their own group");
    await shot(pg, "t6_privacy_codeholder_390");
    ok(P.errs.length === 0, "privacy page: no errors " + P.errs.join(" | "));
    await P.ctx.close();
  }
  // ======================================================== 2. golfer: live match in the Round header, concession from the phone
  if (!ONLY || ONLY === "golfer") {
    for (const ap of AP) for (const w of [390, 1280]) {
      const sfx = `${w}_${ap}`;
      const P = await ctxFor(G[0], w, ap); const pg = P.pg;
      await evPage(pg, KO); await pg.waitForSelector(".t5-mymatch");
      ok(/1 UP/.test(await pg.locator(".t5-mymatch").innerText()), `my match line: 1 UP (${sfx})`);
      ok(await pg.locator(".t6-concede-btn").count() === 1, `concede control offered to the golfer (${sfx})`);
      await checkSurface(pg, "#root", `event home ${sfx}`);
      await shot(pg, `t6_event_mymatch_${sfx}`);
      // Round screen: the hole selector carries the live match status, once (P15; it was in the totals card)
      await pg.getByRole("button", { name: /Resume round|Start round|Open my scorecard/ }).first().click();
      await pg.waitForURL(/#\/r\//, { timeout: 9000 }).catch(() => {});
      await pg.waitForSelector(".glmap-top .hstd", { timeout: 12000 }).catch(() => {});
      const head = (await pg.locator(".hstd-l").innerText().catch(() => "")).replace(/\s+/g, " ").trim();
      ok(/^Match · You 1 up · thru 7$/.test(head) && await pg.locator(".hstd.t-up").count() === 1, `Round hole selector: "Match · You 1 up · thru 7" (${sfx}) got "${head}"`);
      ok(await pg.locator(".glmap-top .hstd").count() === 1 && await pg.locator(".hstd, .gmt-match").count() === 1, `match status sits inside the hole selector, and nowhere else (${sfx})`);
      await checkSurface(pg, ".glmap-tot", `totals card ${sfx}`); await checkSurface(pg, ".glmap-top", `hole selector ${sfx}`);
      await shot(pg, `t6_round_match_${sfx}`, false);
      ok(P.errs.length === 0, `golfer ${sfx}: no errors ${P.errs.join(" | ")}`);
      await P.ctx.close();
    }
    // concede, then withdraw within the window (390, signature)
    const P = await ctxFor(G[0], 390); const pg = P.pg;
    await evPage(pg, KO); await pg.waitForSelector(".t6-concede-btn");
    await pg.locator(".t6-concede-btn").click();
    await pg.waitForSelector("text=Concede your match?");
    await shot(pg, "t6_concede_sheet_390", false);
    await pg.getByRole("button", { name: "Keep playing" }).click();
    ok(await pg.locator("text=Concede your match?").count() === 0, "Keep playing closes the sheet without recording anything");
    ok(!(await view(KO)).audit.some((a) => a.action === "golfer-conceded"), "nothing recorded before the golfer confirms");
    await pg.locator(".t6-concede-btn").click();
    await pg.getByRole("button", { name: /^Concede$/ }).click();
    await pg.waitForSelector(".t6-concede");
    let kv2 = await view(KO);
    const dec = kv2.match.bracket.matches[0].find((m) => m.id === km.id);
    ok(dec.winner === kOpp && kv2.audit.some((a) => a.action === "golfer-conceded"), "golfer concession recorded for the opponent and audited");
    await checkSurface(pg, "#root", "conceded banner");
    await shot(pg, "t6_conceded_withdraw_390");
    await pg.getByRole("button", { name: "Withdraw concession" }).click();
    await pg.waitForSelector(".t6-concede-btn");
    kv2 = await view(KO);
    ok(!kv2.match.bracket.matches[0].find((m) => m.id === km.id).winner && kv2.audit.some((a) => a.action === "concession-withdrawn"), "withdrawn inside the window: match live again, audited");
    // an opponent cannot concede for Ava, a code holder cannot concede at all
    const other = await post(`/api/tournament/${KO}/x/concede`, G[2], { matchId: km.id, confirm: true });
    ok(other.s === 403, "a golfer outside the match cannot concede it");
    ok(P.errs.length === 0, "concession journey: no errors " + P.errs.join(" | "));
    await P.ctx.close();
  }
  // ======================================================== 3. organizer: pairs, seeding, golfer concessions setting
  if (!ONLY || ONLY === "org") {
    const O = await ctxFor(OWN, 390); const pg = O.pg;
    await evPage(pg, FB, true); await tab(pg, "Manage"); await pg.waitForSelector(".t6-pairs");
    await pg.getByRole("button", { name: /Form pairs/ }).click();
    await pg.waitForFunction(() => document.querySelectorAll(".t6-pairlist li").length === 4);
    let fv = await view(FB);
    ok(Object.keys(fv.match?.pairs || {}).length === 4 && fv.audit.some((a) => a.action === "pairs-formed"), "Form pairs: 4 pairs saved and audited");
    const a1 = (await pg.locator(".t6-pairlist li").nth(0).locator(".t6-pairg").nth(0).innerText()).trim();
    const b1 = (await pg.locator(".t6-pairlist li").nth(1).locator(".t6-pairg").nth(0).innerText()).trim();
    await pg.locator(".t6-pairlist li").nth(0).locator(".t6-pairg").nth(0).click();
    await pg.locator(".t6-pairlist li").nth(1).locator(".t6-pairg").nth(0).click();
    ok((await pg.locator(".t6-pairlist li").nth(0).innerText()).includes(b1), "tap, tap swaps two golfers between pairs");
    await checkSurface(pg, ".t6-pairs", "pairs card");
    await shot(pg, "t6_pairs_manage_390");
    await pg.getByRole("button", { name: /Save pairs/ }).click();
    await settle(pg, 800);
    fv = await view(FB);
    ok(fv.match.pairMode === "manual" && Object.values(fv.match.pairs).some((p) => p.length === 2), "edited pairs saved (manual)");
    await pg.getByRole("button", { name: /Seed bracket/ }).click();
    await settle(pg, 800);
    fv = await view(FB);
    ok(fv.match?.seeded && fv.match.bracket.rounds === 2, "pairs seeded as units (4 pairs, 2 rounds)");
    ok(/ \/ /.test(JSON.stringify(fv.match.bracket.matches[0][0])) || fv.match.bracket.matches[0].length === 2, "bracket rows are pairs");
    await shot(pg, "t6_pairs_seeded_390");
    // golfer concessions toggle on the singles knockout
    await evPage(pg, KO, true); await tab(pg, "Manage"); await pg.waitForSelector(".t6-selfc");
    ok(await pg.locator(".t6-selfc input").isChecked(), "golfer concessions are on by default");
    ok(a1 !== b1, "pair names distinct");
    ok(O.errs.length === 0, "organizer pages: no errors " + O.errs.join(" | "));
    await O.ctx.close();
  }
  // ======================================================== 4. multi-round team event: totals and official round snapshot
  if (!ONLY || ONLY === "team") {
    for (const ap of AP) for (const w of [390, 1280]) {
      const sfx = `${w}_${ap}`;
      const P = await ctxFor(G[0], w, ap); const pg = P.pg;
      await evPage(pg, TM); await tab(pg, "Leaderboard").catch(() => {}); await pg.waitForSelector(".t5-team"); await settle(pg);
      ok(await pg.getByRole("radio", { name: "R1" }).count() === 1, `team board offers Total / R1 / R2 (${sfx})`);
      await pg.getByRole("radio", { name: "R1" }).click();
      await pg.waitForSelector(".t6-snap");
      ok(/Round 1: official team result/.test(await pg.locator(".t6-snap").innerText()), `round 1 shows its official snapshot (${sfx})`);
      await checkSurface(pg, ".t5-team", `team board ${sfx}`);
      await shot(pg, `t6_team_r1_${sfx}`);
      await pg.getByRole("radio", { name: "Total" }).click(); await settle(pg, 300);
      ok(/R1 /.test(await pg.locator(".t5-team").innerText()), `event total shows the per-round breakdown (${sfx})`);
      ok(P.errs.length === 0, `team ${sfx}: no errors ${P.errs.join(" | ")}`);
      await P.ctx.close();
    }
  }
  // ======================================================== 5. Course management journey
  if (!ONLY || ONLY === "cm") {
    for (const w of [390, 1280]) {
      const O = await ctxFor(OWN, w); const pg = O.pg;
      await pg.goto(`${base}/#/org`, { waitUntil: "domcontentloaded" });
      await pg.locator('[data-testid="cmd-card-tournaments"]').click(); // P13: its own card on the Course Management overview
      await pg.waitForSelector(".t5-orgtour");
      await pg.waitForFunction(() => document.querySelectorAll(".t6-next").length >= 1, null, { timeout: 9000 }).catch(() => {});
      ok(await pg.locator(".t6-next").count() >= 1, `Tournaments panel shows each event's next step (${w})`);
      await checkSurface(pg, ".t5-orgtour", `CM tournaments panel ${w}`);
      await shot(pg, `t6_cm_panel_${w}`);
      await pg.locator(".t5-orgtour-row", { hasText: "Two-Day Better Ball" }).click();
      await pg.waitForURL(/#\/t\//);
      await pg.getByRole("button", { name: "Back to Course management" }).click();
      await pg.waitForURL(/#\/org/);
      await pg.waitForSelector(".t5-orgtour", { timeout: 9000 }).catch(() => {});
      ok(await pg.locator(".t5-orgtour").count() === 1, `Back returns to Course management on the Tournaments section (${w})`);
      ok(O.errs.length === 0, `CM ${w}: no errors ${O.errs.join(" | ")}`);
      await O.ctx.close();
    }
  }
  // ======================================================== 6. spectator: series standings, masked names, revocation
  if (!ONLY || ONLY === "watch") {
    for (const ap of AP) for (const w of [390, 1280]) {
      const sfx = `${w}_${ap}`;
      const V = await ctxFor(null, w, ap); const pg = V.pg;
      await pg.goto(watchUrl, { waitUntil: "domcontentloaded" }); await pg.waitForSelector(".t5-pub"); await settle(pg);
      await pg.waitForSelector(".t6-series", { timeout: 6000 }).catch(() => {});
      const s = await pg.locator(".t6-series").innerText().catch(() => "");
      ok(s.includes(SER) && /1 official event/i.test(s), `spectator page shows the series standings (${sfx}) got "${s.slice(0, 80).replace(/\n/g, " ")}"`);
      ok(s.includes("Ava Reed") && !s.includes("Ben Cole") && s.includes("B.C."), `series names follow each golfer's setting (${sfx})`);
      const all = await pg.locator(".t5-watch").innerText();
      ok(!all.includes("Ben Cole") && !all.includes("Cal Diaz"), `no full names without consent on the spectator page (${sfx})`);
      await checkSurface(pg, ".t5-watch", `spectator ${sfx}`);
      await shot(pg, `t6_watch_series_${sfx}`);
      ok(V.errs.length === 0, `spectator ${sfx}: no errors ${V.errs.join(" | ")}`);
      await V.ctx.close();
    }
    ok((await post(`/api/org/${ORG}/tournament/${S2}/share`, OWN, { action: "revoke" })).ok, "organizer turns the spectator link off");
    const V = await ctxFor(null, 390); const pg = V.pg;
    await pg.goto(watchUrl, { waitUntil: "domcontentloaded" });
    await pg.waitForFunction(() => /no longer active/.test(document.querySelector(".t5-watch-msg")?.textContent || ""), null, { timeout: 8000 }).catch(() => {});
    ok(/no longer active/.test(await pg.locator(".t5-watch-msg").innerText().catch(() => "")), "revoked link says so, and shows no names");
    ok(!(await pg.locator("body").innerText()).includes("Ava Reed"), "revoked page carries no event data");
    const wr = await get(`/api/tournament/watch/${ORG}`, null, { "x-watch-key": spec.key });
    ok(wr.s >= 400 && !JSON.stringify(wr).includes("Reed"), "revoked link: the API refuses too");
    await shot(pg, "t6_watch_revoked_390", false);
    await V.ctx.close();
  }
} catch (e) { FAIL++; console.log("  EXCEPTION:", e?.stack || e); }
await browser.close(); server.close(); await mf.dispose();
console.log(`T6 tournaments running-app gate: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
