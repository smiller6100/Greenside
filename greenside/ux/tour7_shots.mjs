// TOUR7 — screenshots + render timing for the TOUR7 slice (foursomes setup/bracket, live-round privacy).
// Derived from the T6 running-app gate for the T6 tournament slice: name privacy on the event page, golfer concessions from the phone,
// the live match status in the Round totals card, four-ball pairs, multi-round team snapshots, spectator series
// standings + revocation, and the Course management journey. Screenshots: docs/review/tournament4 (3 appearances).
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
import { evidenceDir } from "./evidence_dir.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.T7_PORT), DO = (c) => ({ className: c, useSQLite: true });
const EVID = evidenceDir(ROOT, "tournament7"); mkdirSync(EVID, { recursive: true });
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


console.log("TOUR7 shots: foursomes setup + bracket, spectator pairs, live round as entrant vs visitor (running app)");
const OWN = await acct("Sam Host");
const ORG = (await post("/api/org/create", OWN, { name: "Lakeside Golf Club" })).orgId;
const NAMES = ["Ava Reed", "Ben Cole", "Cal Diaz", "Dee Park", "Eve Lund", "Fay Moss", "Gus Hill", "Hal Ruiz"];
const G = []; for (const n of NAMES) G.push(await acct(n));
const startsAt = Date.now() + 3600000;
const view = (code, a = OWN) => get(`/api/tournament/${code}`, a);
const adm = (code) => (b) => post(`/api/org/${ORG}/tournament/${code}/admin`, OWN, b);
const mk = async (cfg) => { const r = await post(`/api/org/${ORG}/tournament`, OWN, { cfg: { startsAt, course: COURSE, checkin: "off", ...cfg }, lat: LAT0, lng: LNG0 }); await adm(r.code)({ action: "publish" }); return r.code; };
// FS0: foursomes knockout, published, not started (setup sheet)
const FS0 = await mk({ name: "Foursomes Knockout", match: { kind: "foursomes" } });
// FS: foursomes knockout, started, pairs seeded, some holes played
const FS = await mk({ name: "Club Foursomes", match: { kind: "foursomes" } });
const pf = []; for (let i = 0; i < 8; i++) pf[i] = (await post(`/api/tournament/${FS}/register`, G[i], { name: NAMES[i], hcpIndex: 4 + i * 3 })).pid;
ok((await adm(FS)({ action: "pairTeams", mode: "manual", pairs: [[pf[0], pf[1]], [pf[2], pf[3]], [pf[4], pf[5]], [pf[6], pf[7]]] })).ok, "foursomes pairs formed");
ok((await adm(FS)({ action: "seedBracket", mode: "entry" })).ok, "foursomes bracket seeded");
ok((await adm(FS)({ action: "start" })).ok, "foursomes started");
for (const i of [0, 2]) await playCard(FS, G[i], pf[i], (h) => (h <= 6 ? PARS[h - 1] + (i === 0 && h === 2 ? -1 : 0) : null));
const spec = await post(`/api/org/${ORG}/tournament/${FS}/share`, OWN, { action: "create" });
ok(spec.ok && spec.key, "spectator link");
// SP: stroke play (consent default) for the live-round privacy shots
const SP = await mk({ name: "Midweek Medal", format: "gross" });
const ps = []; for (let i = 0; i < 4; i++) ps[i] = (await post(`/api/tournament/${SP}/register`, G[i], { name: NAMES[i], hcpIndex: 8 })).pid;
await adm(SP)({ action: "drawGroups", order: "registration" }); await adm(SP)({ action: "start" });
for (let i = 0; i < 2; i++) await playCard(SP, G[i], ps[i], (h) => (h <= 5 ? PARS[h - 1] + (h === 4 ? 1 : 0) : null));
const browser = await blockProductionAll(await chromium.launch());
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
const evPage = async (pg, code) => { await pg.goto(`${base}/#/t/${code}`, { waitUntil: "domcontentloaded" }); await pg.waitForSelector(".tn-hero, .tn-tabs, [role=tab]"); await settle(pg, 400); };

const TIMES = [];
// TOUR7b: timings stop at the first meaningful content (no fixed settle inside the measured span; the earlier
// numbers included evPage's 400 ms settle).
// The club's own address (?cm=) opens the club's controls; the plain address is the golfer's page (P13 G, 737d2b7).
const evOpen = async (pg, code, club = false) => { await pg.goto(`${base}/#/t/${code}${club ? `?cm=${ORG}` : ""}`, { waitUntil: "domcontentloaded" }); await pg.waitForSelector(".tn-hero, .tn-tabs, [role=tab]"); };
const timed = async (label, fn) => { const t0 = Date.now(); await fn(); const ms = Date.now() - t0; TIMES.push([label, ms]); return ms; };
try {
  for (const ap of AP) for (const w of [390, 1280]) {
    const sfx = `${w}_${ap}`;
    // 1. organizer: setup sheet with Foursomes selected
    { const P = await ctxFor(OWN, w, ap); const pg = P.pg;
      await timed(`event manage (${sfx})`, async () => { await evOpen(pg, FS0, true); await tab(pg, "Manage"); await pg.getByRole("button", { name: /Edit details/ }).first().waitFor(); }); await settle(pg, 300);
      await pg.getByRole("button", { name: /Edit details/ }).first().click();
      const seg = pg.getByText("Handicaps and seeding").first(); await seg.waitFor(); await seg.scrollIntoViewIfNeeded(); await settle(pg, 300);
      const body = await pg.locator("body").innerText();
      ok(/Foursomes/.test(body) && /alternate shot/i.test(body), `setup offers Foursomes (alternate shot) (${sfx})`);
      ok(/50% of combined/.test(body), `foursomes allowance shows 50% of combined (${sfx})`);
      await checkSurface(pg, "#root", `setup ${sfx}`);
      await shot(pg, `t7_setup_foursomes_${sfx}`, false);
      ok(P.errs.length === 0, `setup ${sfx}: no errors ${P.errs.join(" | ")}`); await P.ctx.close(); }
    // 2. golfer: foursomes bracket on the Leaderboard
    { const P = await ctxFor(G[0], w, ap); const pg = P.pg;
      await timed(`bracket (${sfx})`, async () => { await evOpen(pg, FS); await pg.waitForSelector(".t5-bracket"); });
      await settle(pg, 300);
      const t = await pg.locator(".t5-bracket").innerText();
      ok(/Reed \/ Cole/.test(t) && / \/ /.test(t), `bracket rows are foursomes pairs (${sfx})`);
      ok(/Foursomes knockout/.test(t) && /combined handicap/.test(t) && !/each golfer's own card/.test(t), `bracket explainer states the foursomes rule (${sfx})`);
      await checkSurface(pg, ".t5-bracket", `bracket ${sfx}`);
      // TOUR7b: the live entry card is compact (details one tap away) and the bracket starts above the fold
      ok(await pg.locator(".tn-me-more").count() === 1 && await pg.locator(".t5-consent").count() === 0, `entry card compact: Details disclosure, consent behind it (${sfx})`);
      const by = (await pg.locator(".t5-bracket").boundingBox())?.y ?? 9999;
      if (w === 390) ok(by < 844, `bracket starts above the fold at 390 (y=${Math.round(by)}) (${sfx})`);
      await shot(pg, `t7_bracket_foursomes_${sfx}`);
      ok(P.errs.length === 0, `bracket ${sfx}: no errors ${P.errs.join(" | ")}`); await P.ctx.close(); }
    // 3. spectator: pairs bracket shows side names (was "—")
    { const P = await ctxFor(null, w, ap); const pg = P.pg;
      await timed(`spectator (${sfx})`, async () => { await pg.goto(`${base}/#/watch/${ORG}/${spec.key}`, { waitUntil: "domcontentloaded" }); await pg.waitForSelector(".t5-pub"); });
      await settle(pg, 400);
      const t = await pg.locator("#root").innerText();
      ok(!/—\s*v\s*—/.test(t) && /\//.test(t), `spectator pairs bracket shows pair names (${sfx})`);
      ok(!t.includes("Ben Cole"), `spectator: no full names under the consent default (${sfx})`);
      await checkSurface(pg, "#root", `spectator ${sfx}`);
      await shot(pg, `t7_spectator_pairs_${sfx}`);
      ok(P.errs.length === 0, `spectator ${sfx}: no errors ${P.errs.join(" | ")}`); await P.ctx.close(); }
  }
  // 4. live round: the entrant's own scorecard (full names in the group) vs a code holder (initials only)
  const rc = (await post(`/api/tournament/${SP}/play`, G[0], {})).code;
  ok(!!rc, "round code for the entrant");
  for (const ap of ["coastal", "apex"]) for (const w of [390, 1280]) {
    const sfx = `${w}_${ap}`;
    { const P = await ctxFor(G[0], w, ap); const pg = P.pg;
      await timed(`event home entrant (${sfx})`, async () => { await evOpen(pg, SP); await pg.waitForSelector(".tn-me"); }); await settle(pg, 400);
      await pg.getByRole("button", { name: /Resume round|Start round|Open my scorecard/ }).first().click();
      await timed(`round entrant (${sfx})`, async () => { await pg.waitForURL(/#\/r\//, { timeout: 9000 }).catch(() => {}); await pg.waitForSelector(".glmap-tot, .sc, .scorecard, main", { timeout: 12000 }); });
      await settle(pg, 800);
      await shot(pg, `t7_round_entrant_${sfx}`, false);
      ok(await pg.locator(".chatbtn").count() === 1, `entrant: group chat button (${sfx})`);
      ok(P.errs.length === 0, `entrant round ${sfx}: no errors ${P.errs.join(" | ")}`); await P.ctx.close(); }
    { const X = await acct("Una Code"); const P = await ctxFor(X, w, ap); const pg = P.pg;
      await timed(`round visitor (${sfx})`, async () => { await pg.goto(`${base}/#/r/${rc}`, { waitUntil: "domcontentloaded" }); await pg.waitForSelector("main, #root > *:not(.ptr):not(.ptr-key)", { timeout: 12000 }); });
      await settle(pg, 1200);
      const t = await pg.locator("#root").innerText();
      ok(!t.includes("Ben Cole") && !t.includes("Ava Reed"), `visitor on the round code sees no full names (${sfx})`);
      const watch = pg.getByRole("button", { name: /Just watching/ });
      ok(await pg.locator(".chatbtn").count() === 0, `visitor: no chat button (${sfx})`); if (await watch.count()) { await watch.first().click(); await settle(pg, 600); }
      const t2 = await pg.locator("#root").innerText();
      ok(!t2.includes("Ben Cole") && !t2.includes("Ava Reed") && /A\.R\.|B\.C\./.test(t2), `visitor view: initials only (${sfx})`);
      const order = await pg.locator(".board .row .nm").allInnerTexts();
      const iStarted = order.findIndex((x) => /A\.R\.|B\.C\./.test(x)), iNot = order.findIndex((x) => /C\.D\.|D\.P\./.test(x));
      ok(iStarted >= 0 && iNot > iStarted, `leaderboard: golfers who have started list above those on Thru 0 (${order.join(", ")}) (${sfx})`);
      await shot(pg, `t7_round_visitor_${sfx}`, false);
      await P.ctx.close(); }
  }
  // 5. narrow phones, landscape and large text (bracket + setup sheet): no horizontal scroll, contrast holds
  for (const [lbl, w, h, big, zoom] of [["320", 320, 640, false, 1], ["375", 375, 667, false, 1], ["landscape", 844, 390, false, 1], ["390_largetext", 390, 844, true, 1], ["390_zoom130", 390, 844, false, 1.3], ["320_organizer", 320, 640, false, 1]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: true });
    await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|services\.arcgis|nominatim|\/api\/weather/, (x) => x.abort());
    await ctx.addInitScript(([a, big]) => { if (!sessionStorage.getItem("__init")) { sessionStorage.setItem("__init", "1"); localStorage.setItem("gs:account", JSON.stringify(a)); localStorage.setItem("gs:appearance", "coastal"); } if (big) document.addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = "125%"; }); }, (() => { const A = lbl.includes("organizer") || zoom !== 1 ? OWN : G[0]; return [{ id: A.id, secret: A.secret, name: A.name, username: "u" + A.id.slice(0, 6) }, big]; })());
    if (zoom !== 1) await ctx.addInitScript((z) => { const f = () => { document.documentElement.style.zoom = String(z); }; if (document.documentElement) f(); document.addEventListener("DOMContentLoaded", f); }, zoom);
    const pg = await ctx.newPage(); pg.setDefaultTimeout(9000); const errs = []; pg.on("pageerror", (e) => errs.push(String(e)));
    await evPage(pg, FS); await tab(pg, "Leaderboard"); await pg.waitForSelector(".t5-bracket"); await settle(pg, 300);
    // TOUR7b (PREMIUM_AUDIT #6): every tab fits inside the strip
    const tabsFit = await pg.evaluate(() => { const strip = document.querySelector(".tn-tabs"); if (!strip) return false; const r = strip.getBoundingClientRect(); return [...strip.querySelectorAll("button")].every((b) => { const q = b.getBoundingClientRect(); return q.left >= r.left - 1 && q.right <= r.right + 1 && b.scrollWidth <= b.clientWidth + 1; }) && document.documentElement.scrollWidth <= window.innerWidth + 1; });
    ok(tabsFit, `tab strip fits (${lbl})`);
    await checkSurface(pg, "#root", `bracket ${lbl}`);
    await shot(pg, `t7_bracket_foursomes_${lbl}`, false);
    ok(errs.length === 0, `bracket ${lbl}: no errors ${errs.join(" | ")}`); await ctx.close();
  }
} finally {
  console.log("render times (ms):"); for (const [l, ms] of TIMES) console.log(`  ${l}: ${ms}`);
  await browser.close(); server.close(); await mf.dispose();
}
console.log(`${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
