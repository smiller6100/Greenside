// WHS8 — running-app gate + screenshots: allowance labels in tournament setup ("WHS recommended" / "Custom allowance" /
// "GS2 custom format"), the 95% default for organized net stroke play, the lock once scoring began, and the foursomes
// team-ball conflict (committee bracket + Resolve sheet, the pair's own match line). 390 / 320 / 1280, three appearances.
// Harness derived from ux/tour7_shots.mjs. Run from greenside/ after both builds: node ux/whs8_shots.mjs (WHS8_PORT optional).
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
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.WHS8_PORT), DO = (c) => ({ className: c, useSQLite: true });
const EVID = evidenceDir(ROOT, "whs8"); mkdirSync(EVID, { recursive: true });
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

const browser = await blockProductionAll(await chromium.launch());
async function ctxFor(acctX, w = 390, appearance = "coastal") {
  const h = w === 390 ? 844 : w === 320 ? 640 : 900; // WHS8: 320 x 640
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

console.log("WHS8 shots: allowance labels in setup, 95% default, locked allowance, foursomes conflict (running app)");
const OWN = await acct("Sam Host");
const ORG = (await post("/api/org/create", OWN, { name: "Lakeside Golf Club" })).orgId;
const NAMES = ["Ava Reed", "Ben Cole", "Cal Diaz", "Dee Park", "Eve Lund", "Fay Moss", "Gus Hill", "Hal Ruiz"];
const G = []; for (const n of NAMES) G.push(await acct(n));
const startsAt = Date.now() + 3600000;
const adm = (code) => (b) => post(`/api/org/${ORG}/tournament/${code}/admin`, OWN, b);
const mk = async (cfg) => { const r = await post(`/api/org/${ORG}/tournament`, OWN, { cfg: { startsAt, course: COURSE, checkin: "off", ...cfg }, lat: LAT0, lng: LNG0 }); await adm(r.code)({ action: "publish" }); return r.code; };
// FS: foursomes knockout, started; pair 1's cards disagree on hole 2
const FS = await mk({ name: "Club Foursomes", match: { kind: "foursomes" } });
const pf = []; for (let i = 0; i < 8; i++) pf[i] = (await post(`/api/tournament/${FS}/register`, G[i], { name: NAMES[i], hcpIndex: 4 + i * 3 })).pid;
await adm(FS)({ action: "pairTeams", mode: "manual", pairs: [[pf[0], pf[1]], [pf[2], pf[3]], [pf[4], pf[5]], [pf[6], pf[7]]] });
await adm(FS)({ action: "seedBracket", mode: "entry" });
ok((await adm(FS)({ action: "start" })).ok, "foursomes started");
await playCard(FS, G[0], pf[0], (h) => (h <= 4 ? PARS[h - 1] : null));
await playCard(FS, G[1], pf[1], (h) => (h === 2 ? PARS[1] + 1 : null));
await playCard(FS, G[2], pf[2], (h) => (h <= 4 ? PARS[h - 1] + 1 : null));
const fv = await get(`/api/tournament/${FS}`, OWN);
const fsHasConflict = fv.match.bracket.matches[0].some((c) => c.conflicts?.length);
ok(fsHasConflict, "the committee's bracket carries the conflict");
// SP: an individual net event, started at the 95% default (the hero says the allowance is locked)
const SP = await mk({ name: "Spring Medal" });
const ps = []; for (let i = 0; i < 4; i++) ps[i] = (await post(`/api/tournament/${SP}/register`, G[i], { name: NAMES[i], hcpIndex: 8 })).pid;
await adm(SP)({ action: "drawGroups", order: "registration" }); ok((await adm(SP)({ action: "start" })).ok, "medal started");

const tagText = async (pg) => (await pg.locator(".whs8-tag").allInnerTexts()).join(" | ");
try {
  for (const ap of AP) for (const w of [390, 320, 1280]) {
    const sfx = `${w}_${ap}`;
    // 1. organizer creates a tournament: net stroke play defaults to 95%, "WHS recommended", with the one-line why
    { const P = await ctxFor(OWN, w, ap); const pg = P.pg;
      await timed(`new tournament setup (${sfx})`, async () => { await pg.goto(`${base}/#/tournaments/new/${ORG}`, { waitUntil: "domcontentloaded" }); await pg.waitForSelector(".whs8-tag"); });
      await settle(pg, 300);
      let body = await pg.locator(".tn-setup").innerText();
      ok(/Net stroke play at 95% of course handicap/.test(body) && /The WHS allowance for organized net stroke play; everyday rounds stay at 100%/.test(body), `95% default with the one-line explanation (${sfx})`);
      ok(await pg.locator('.whs8-tag[data-allowance="whs"]').count() === 1, `individual net stroke play labelled "WHS recommended" (${sfx}: ${await tagText(pg)})`);
      const tagBox = await pg.locator(".whs8-tag").first().boundingBox();
      ok(tagBox && tagBox.x >= 0 && tagBox.x + tagBox.width <= w + 0.5, `label fits the width (${sfx})`);
      await checkSurface(pg, ".tn-setup", `setup stroke ${sfx}`);
      await pg.locator(".whs8-tag").first().scrollIntoViewIfNeeded();
      await shot(pg, `whs8_setup_stroke_${sfx}`, false);
      // a committee change to 100% says so (More options -> Handicaps)
      await pg.getByRole("button", { name: /More options/ }).click();
      await pg.locator("label.tn-field", { hasText: "Allowance" }).locator("select").selectOption("100");
      await settle(pg, 150);
      ok(/Custom allowance · WHS 95%/.test(await tagText(pg)), `100% is labelled a custom allowance against WHS 95% (${sfx})`);
      await pg.getByRole("button", { name: /More options/ }).click();
      // team formats: four-ball stroke play WHS; two-person aggregate is a GS2 custom format
      await pg.getByRole("radiogroup", { name: "Format" }).getByRole("radio", { name: "Team" }).click(); await settle(pg, 150);
      ok(/WHS recommended/.test(await tagText(pg)), `better ball (four-ball stroke play) 85% labelled WHS recommended (${sfx})`);
      await pg.getByRole("radiogroup", { name: "Team format" }).getByRole("radio", { name: "Aggregate" }).click(); await settle(pg, 150);
      ok(/GS2 custom format · not in WHS Appendix C/.test(await tagText(pg)), `two-person aggregate labelled GS2 custom format (${sfx})`);
      await checkSurface(pg, ".tn-setup", `setup team ${sfx}`);
      await pg.locator(".whs8-tag").first().scrollIntoViewIfNeeded();
      await shot(pg, `whs8_setup_custom_format_${sfx}`, false);
      await pg.getByRole("radiogroup", { name: "Team format" }).getByRole("radio", { name: "Scramble" }).click(); await settle(pg, 150);
      ok(/WHS recommended/.test(await tagText(pg)), `scramble 35/15 labelled WHS recommended (${sfx})`);
      // match play foursomes: 50% WHS
      await pg.getByRole("radiogroup", { name: "Format" }).getByRole("radio", { name: /Match play/ }).click(); await settle(pg, 150);
      await pg.getByRole("radiogroup", { name: "Match format" }).getByRole("radio", { name: /Foursomes/ }).click(); await settle(pg, 150);
      ok(/WHS recommended/.test(await tagText(pg)) && /50% of combined/.test(await pg.locator(".tn-setup").innerText()), `foursomes 50% labelled WHS recommended (${sfx})`);
      // back to stroke play: the organized default (95%), not the match play record's 100%
      await pg.getByRole("radiogroup", { name: "Format" }).getByRole("radio", { name: "Stroke play" }).click(); await settle(pg, 150);
      body = await pg.locator(".tn-setup").innerText();
      ok(/Net stroke play at 95%/.test(body) && await pg.locator('.whs8-tag[data-allowance="whs"]').count() === 1, `switching back to stroke play restores 95% (${sfx})`);
      ok(P.errs.length === 0, `setup ${sfx}: no errors ${P.errs.join(" | ")}`); await P.ctx.close(); }
    // 2. a started event: the hero says the allowance is locked
    { const P = await ctxFor(OWN, w, ap); const pg = P.pg;
      await timed(`started event (${sfx})`, async () => { await evOpen(pg, SP, true); await pg.waitForSelector(".tn-hero-facts"); }); await settle(pg, 300);
      ok(/Net stroke play · 95% handicap, locked/.test(await pg.locator(".tn-hero-facts").innerText()), `started event: "95% handicap, locked" (${sfx})`);
      if (w !== 320) await shot(pg, `whs8_locked_${sfx}`, false);
      ok(P.errs.length === 0, `locked ${sfx}: no errors ${P.errs.join(" | ")}`); await P.ctx.close(); }
    // 3. committee: the bracket flags the foursomes conflict; Resolve opens the sheet with both cards
    { const P = await ctxFor(OWN, w, ap); const pg = P.pg;
      await timed(`bracket with conflict (${sfx})`, async () => { await evOpen(pg, FS, true); await tab(pg, "Leaderboard"); await pg.waitForSelector(".whs8-conflict"); }); await settle(pg, 300);
      const t = await pg.locator(".whs8-conflict").first().innerText();
      ok(/Cards differ: .* hole 2/.test(t), `bracket: "Cards differ … hole 2" (${sfx}: ${t.replace(/\n/g, " ")})`);
      const rb = await pg.locator(".whs8-conflict .tn-link").first().boundingBox();
      ok(rb && rb.height >= 44, `Resolve is a 44px target (${sfx})`);
      await checkSurface(pg, ".t5-bracket", `bracket ${sfx}`);
      await pg.locator(".whs8-conflict").first().scrollIntoViewIfNeeded();
      await shot(pg, `whs8_bracket_conflict_${sfx}`, false);
      await pg.locator(".whs8-conflict .tn-link").first().click();
      await pg.waitForSelector("text=one ball per pair"); await settle(pg, 600); // the sheet's entrance transition
      const sheet = await pg.locator("[role=dialog]").last().innerText();
      ok(/Ben Cole 6/.test(sheet) && /Ava Reed 5/.test(sheet) && /Record 5/.test(sheet), `Resolve sheet shows both cards and records the chosen score (${sfx})`);
      await checkSurface(pg, "[role=dialog]", `resolve sheet ${sfx}`);
      await shot(pg, `whs8_resolve_sheet_${sfx}`, false);
      ok(P.errs.length === 0, `bracket ${sfx}: no errors ${P.errs.join(" | ")}`); await P.ctx.close(); }
    // 4. the pair: their own match line says the cards differ
    { const P = await ctxFor(G[1], w, ap); const pg = P.pg;
      await timed(`pair event page (${sfx})`, async () => { await evOpen(pg, FS); await pg.waitForSelector(".whs8-mine"); }); await settle(pg, 300);
      const t = await pg.locator(".whs8-mine").innerText();
      ok(/Your cards differ/.test(t) && /hole 2/.test(t) && /doesn't count until/.test(t), `the pair is told (${sfx}: ${t.replace(/\n/g, " ")})`);
      await checkSurface(pg, ".tn-me", `pair card ${sfx}`);
      await pg.locator(".whs8-mine").scrollIntoViewIfNeeded();
      await shot(pg, `whs8_pair_conflict_${sfx}`, false);
      ok(P.errs.length === 0, `pair ${sfx}: no errors ${P.errs.join(" | ")}`); await P.ctx.close(); }
    // 5. golfers of another pair see no conflict detail
    if (w === 390) { const P = await ctxFor(G[2], w, ap); const pg = P.pg;
      await evOpen(pg, FS); await settle(pg, 600);
      ok(await pg.locator(".whs8-conflict, .whs8-mine").count() === 0, `golfers of another pair see no conflict detail (${sfx})`);
      await P.ctx.close(); }
  }
  // resolving through the sheet (signature, 390): the flag clears
  { const P = await ctxFor(OWN, 390, "coastal"); const pg = P.pg;
    await evOpen(pg, FS, true); await tab(pg, "Leaderboard"); await pg.waitForSelector(".whs8-conflict");
    await pg.locator(".whs8-conflict .tn-link").first().click(); await pg.waitForSelector("text=one ball per pair");
    await pg.getByRole("button", { name: "Record 5" }).click();
    await pg.waitForSelector(".whs8-conflict", { state: "detached" }).catch(() => {});
    ok(await pg.locator(".whs8-conflict").count() === 0, "resolved from the sheet: the flag clears");
    const v2 = await get(`/api/tournament/${FS}`, OWN);
    ok(v2.audit.some((a) => a.action === "teamball-resolved"), "the resolution is in the event history");
    await shot(pg, "whs8_bracket_resolved_390_signature", false);
    ok(P.errs.length === 0, `resolve: no errors ${P.errs.join(" | ")}`); await P.ctx.close(); }
} finally {
  console.log("render times (ms):"); for (const [l, ms] of TIMES) console.log(`  ${l}: ${ms}`);
  await browser.close(); server.close(); await mf.dispose();
}
console.log(`${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
