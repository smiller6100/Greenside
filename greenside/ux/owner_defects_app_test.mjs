// OWNER DEFECTS — the six defects the owner reported on his phone, each driven in the RUNNING app (built SPA + the
// real worker in miniflare; production blocked on every context by blockProduction). Chromium only: no WebKit engine
// is installed here, so nothing in this file is an iPhone result.
//   1  Course Data Admin map: imagery is painted, or the editor says why it is not (never a silent dark canvas), with
//      the service worker installed and controlling the page, a blocked tile host, tiles that load and cannot be
//      decoded, a zero-size first layout, reduced-data mode; and the app sends no header that blocks the tile hosts
//   2  Clubhouse and TV mode with no groups out: the course map is on screen, not only "No groups on the course"
//   3  History > Edit round on a casual round: scores, putts and fairways open on the round's card; the course and
//      the tee are changed in the sheet; a competition round's card is refused
//   4  History list and round detail: every button does what it says (open, edit, delete with undo, share, resume,
//      view scorecard)
//   5  Stats charts at 320 / 390 / 430 and with large text: no value or label is cut by its chart
//   6  Recently searched: a course picked or played before loads its catalog scorecard directly (no "scan it"),
//      one row per course, no Favorites section
// The same steps run against another build for comparison:
//   OWNER_BUILD=/path/to/old/greenside OWNER_PHASE=before node ux/owner_defects_app_test.mjs
// "before" records what that build does (a defect is REPRODUCED when a check fails) and never fails the run.
// Run: npx vite build && npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs --log-level=error && node ux/owner_defects_app_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { evidenceDir } from "./evidence_dir.mjs";
import { blockProduction } from "./p12_netguard.mjs";
import { decodePng, regionStats, syntheticTile } from "./p12f_boot.mjs";
import { clipProbe, largeText } from "./_p12e_clip.mjs";
import { seedRounds, course as W18 } from "./stats9_seed.mjs";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { tmpdir } from "node:os";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { freePort } from "./free_port.mjs";

const HERE = process.cwd(), BUILD = process.env.OWNER_BUILD || HERE, PHASE = process.env.OWNER_PHASE === "before" ? "before" : "after";
const ONLY = (process.env.OWNER_ONLY || "1,2,3,4,5,6").split(",").map(Number);
const PORT = await freePort(process.env.OWNER_PORT), DIST = join(BUILD, "dist"), DO = (c) => ({ className: c, useSQLite: true });
const SHOT = process.env.SHOTS !== "0", SHOTS = evidenceDir(HERE, "p12", "accept"); mkdirSync(SHOTS, { recursive: true });
let PASS = 0, FAIL = 0; const seen = {};
// chk(n, held, what): "held" is the behaviour the owner asked for. After: an assertion. Before: an observation.
const chk = (n, c, m) => { (seen[n] ||= []).push({ ok: !!c, m }); if (c) { PASS++; if (process.env.V) console.log(`  ok   [${n}] ${m}`); } else { FAIL++; console.log(`  ${PHASE === "before" ? "SEEN" : "FAIL"} [${n}] ${m}`); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 10000, step = 100) => { const t = Date.now(); for (;;) { const v = await f().catch(() => null); if (v || Date.now() - t > ms) return v; await sleep(step); } };
const JF = (p) => JSON.parse(readFileSync(join(HERE, p), "utf8"));
console.log(`OWNER DEFECTS (${PHASE}; build ${BUILD === HERE ? "this checkout" : BUILD})`);

// ---- fixtures (reference fixtures only: a real OSM extract and an official card, used as test data) ----
const cardJ = JF("worker/fixtures/corpus_p12/p12_legend_bristlecone_card.json");
const TEES = cardJ.tees.map((t) => ({ name: t.name, holes: t.yards.map((y, i) => ({ num: i + 1, par: cardJ.rows[t.parRow][i], si: cardJ.rows[t.siRow][i], yards: y })) }));
const HOLES = TEES.find((t) => t.name === "Blue").holes;
const OSM = JF("worker/fixtures/osm/legend_bristlecone.json");
const AT = { lat: 43.1141, lng: -88.3225 };
const PERSIST = mkdtempSync(join(tmpdir(), "ownerdef-"));
const mk = (extra = {}) => new Miniflare({ modules: [{ type: "ESModule", path: "worker_bundle.mjs", contents: readFileSync(join(BUILD, "worker_bundle.mjs"), "utf8") }], compatibilityDate: "2026-05-21", durableObjectsPersist: PERSIST,
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", ...extra },
  outboundService: async (req) => {
    const u = new URL(req.url);
    if (/overpass/.test(u.hostname)) { const body = decodeURIComponent(u.search + (await req.text().catch(() => ""))); const m = /around:\d+,(-?[\d.]+),(-?[\d.]+)/.exec(body); const near = m ? Math.abs(Number(m[1]) - AT.lat) < 0.06 && Math.abs(Number(m[2]) - AT.lng) < 0.08 : /43\.1[0-9]/.test(body);
      return new Response(JSON.stringify({ elements: near ? OSM.elements : [] }), { headers: { "content-type": "application/json" } }); }
    if (u.hostname === "api.openstreetmap.org") return new Response(JSON.stringify({ elements: [] }), { headers: { "content-type": "application/json" } });
    return new Response("no network in test", { status: 599 });
  },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
let mf = mk(); await mf.ready;
const base = `http://127.0.0.1:${PORT}`; let ipn = 0; const fip = () => `198.51.${100 + Math.floor(ipn / 250) % 100}.${(++ipn) % 250 + 1}`;
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
const post = async (p, a, b, h = {}) => J(await mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": fip(), ...auth(a), ...h }, body: JSON.stringify(b || {}) }));
const get = async (p, a, h = {}) => J(await mf.dispatchFetch(base + p, { headers: { "cf-connecting-ip": fip(), ...auth(a), ...h } }));
const signup = async (u, n) => { const r = await post("/api/account/signup", null, { username: u, password: "secret123", name: n }); return { id: r.accountId, secret: r.secret, name: r.name, username: r.username, recovery: [] }; };
const OWNER = await signup("ownerdef", "Sam Host");
await mf.dispose(); mf = mk({ PLATFORM_OWNERS: OWNER.id }); await mf.ready;
const cat = async (path, body) => { const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); return (await ns.get(ns.idFromName("global")).fetch(`https://do/${path}`, body ? { method: "POST", body: JSON.stringify(body) } : {})).json(); };
const up = (name, at, extra = {}) => cat("upsert", { name, where: "Hartland, WI", holes: HOLES, tees: TEES, defaultTee: "Blue", source: "provider", coordSrc: "provider", ...at, ...extra });

// ---- the running app: the SPA exactly as built (service worker included), /api and sockets relayed to the worker ----
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json" };
const assetHeaders = [];
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, base);
    if (u.pathname.startsWith("/api")) {
      const c = []; for await (const x of req) c.push(x); const body = Buffer.concat(c);
      const r = await mf.dispatchFetch(base + req.url, { method: req.method, headers: { ...req.headers, "cf-connecting-ip": fip() }, body: (req.method === "GET" || req.method === "HEAD") ? undefined : body });
      const buf = Buffer.from(await r.arrayBuffer());
      r.headers.forEach((v, k) => { if (/content-security-policy|cross-origin|permissions-policy|x-frame/i.test(k)) assetHeaders.push(`${u.pathname}: ${k}: ${v}`); });
      res.statusCode = r.status; res.setHeader("content-type", r.headers.get("content-type") || "application/json"); res.end(buf); return;
    }
    let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
    res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p));
  } catch (e) { res.statusCode = 500; res.end(String(e)); }
});
const wss = new WebSocketServer({ noServer: true, handleProtocols: (set) => [...set][0] || false });
server.on("upgrade", async (req, socket, head) => {
  let r = null;
  try { r = await mf.dispatchFetch(base + req.url, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": fip(), ...(req.headers["sec-websocket-protocol"] ? { "Sec-WebSocket-Protocol": req.headers["sec-websocket-protocol"] } : {}) } }); } catch { /* */ }
  const mws = r && r.webSocket;
  if (!mws) { try { socket.write(`HTTP/1.1 ${r ? r.status : 502} Refused\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); socket.destroy(); } catch { /* */ } return; }
  mws.accept(); const early = []; let client = null;
  mws.addEventListener("message", (e) => { if (client) { try { client.send(e.data); } catch { /* */ } } else early.push(e.data); });
  mws.addEventListener("close", (e) => { try { if (client) client.close(e.code >= 3000 && e.code < 5000 ? e.code : 1000, e.reason || ""); else socket.destroy(); } catch { /* */ } });
  wss.handleUpgrade(req, socket, head, (c) => { client = c; for (const t of early.splice(0)) { try { c.send(t); } catch { /* */ } }
    c.on("message", (data) => { try { mws.send(typeof data === "string" ? data : data.toString()); } catch { /* */ } }); c.on("close", () => { try { mws.close(); } catch { /* */ } }); });
});
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));

const browser = await chromium.launch();
const VIEW = { phone: [390, 844], desktop: [1280, 860] };
// A device. tiles: "block" (every map host refused: most sections need no imagery) or a handler for the imagery host.
async function device(w, h, { account = null, plant = {}, tiles = "block", sw = "block", extra = {} } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: w < 800, isMobile: false, serviceWorkers: sw, ...extra });
  const net = await blockProduction(ctx);
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|overpass|basemaps|nominatim|services\.arcgis/, (r) => r.abort());
  if (tiles === "block") await ctx.route(/tile\.openstreetmap\.org|arcgisonline/, (r) => r.abort()); else await tiles(ctx);
  await ctx.addInitScript((a) => { try { if (sessionStorage.getItem("__s")) return; sessionStorage.setItem("__s", "1"); if (a.account) localStorage.setItem("gs:account", JSON.stringify(a.account)); for (const [k, v] of Object.entries(a.plant || {})) localStorage.setItem(k, v); } catch { /* */ } }, { account, plant });
  const pg = await ctx.newPage(); pg.setDefaultTimeout(10000); const errs = [], dialogs = [];
  pg.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  pg.on("dialog", (d) => { dialogs.push(`${d.type()}: ${d.message()}`); d.dismiss().catch(() => {}); });
  return { ctx, pg, errs, dialogs, net, w, h };
}
const shot = async (pg, n, vp, full = false) => { if (SHOT) await pg.screenshot({ path: join(SHOTS, `owner_${n}_${PHASE}_${vp}.png`), fullPage: full }); };
const txt = async (loc) => ((await loc.innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim();
const noHScroll = (pg) => pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const clean = (D, n, tag) => { chk(n, D.errs.length === 0 && D.dialogs.length === 0, `${tag}: no page errors and no native dialog (${[...D.errs, ...D.dialogs].join(" | ").slice(0, 200)})`); chk(n, D.net.attempts().length === 0, `${tag}: production was never contacted (${D.net.attempts().join(", ")})`); };

const HOME = await up("Riverside Links", AT);
if (!HOME.id) { console.log("setup failed: catalog", JSON.stringify(HOME).slice(0, 200)); process.exit(2); }

// ================= 6. Recently searched loads the catalog scorecard =================
if (ONLY.includes(6)) {
  const G = await signup("ownerrecent", "Robin Vale");
  for (const [vp, [w, h]] of Object.entries(VIEW)) {
    const D = await device(w, h, { account: vp === "phone" ? G : null }); const pg = D.pg; // phone: signed in; desktop: a guest
    await pg.goto(`${base}/#/`, { waitUntil: "load" }); const box = pg.locator(".cpi .searchbox input"); await box.waitFor();
    await box.fill("riverside");
    const rows = await until(async () => { const t = await pg.locator(".cpi button.srow .sr-name").allInnerTexts(); return t.length ? t : null; });
    const names = (rows || []).map((t) => t.replace(/\s+/g, " ").trim());
    chk(6, names.length === 1 && /^Riverside Links/.test(names[0]), `${vp}: search lists the course once, under one name (${JSON.stringify(names)})`);
    await pg.locator(".cpi button.srow", { hasText: "Riverside Links" }).first().click(); await pg.locator(".coursecard").waitFor();
    await pg.locator("button.primary", { hasText: /Create round/ }).click();
    await pg.waitForFunction(() => /#\/r\//.test(location.hash), null, { timeout: 15000 });
    await pg.getByRole("button", { name: "Leave round" }).click(); await pg.locator('[data-testid="leave-sheet"]').getByRole("button", { name: "End round" }).click();
    await pg.waitForFunction(() => !/#\/r\//.test(location.hash));
    // the golfer comes back another day: a fresh start of the app, then the recent course
    await pg.goto(`${base}/#/`, { waitUntil: "load" }); await pg.reload({ waitUntil: "load" }); await box.waitFor(); await box.click();
    const rec = pg.locator(".cpi .nearby"); await pg.locator(".cpi .nearby-h", { hasText: "Recently searched" }).waitFor().catch(() => {});
    const recRows = (await rec.locator(".srowx .sr-name").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim());
    chk(6, recRows.length === 1 && /^Riverside Links/.test(recRows[0]), `${vp}: Recently searched shows the course once (${JSON.stringify(recRows)})`);
    chk(6, !/Favou?rites/i.test(await txt(pg.locator(".cpi"))), `${vp}: there is no Favorites section`);
    await rec.locator(".srowx button.srow-main", { hasText: "Riverside Links" }).first().click();
    const loaded = await until(async () => (await pg.locator(".coursecard").count()) === 1 || (await pg.locator(".cpi .cpi-msg").count()) === 1, 8000);
    const msg = await txt(pg.locator(".cpi .cpi-msg")); const card = await txt(pg.locator(".coursecard"));
    await shot(pg, 6, vp);
    chk(6, !!loaded && (await pg.locator(".coursecard").count()) === 1 && /18 holes/.test(card) && /Par 71/.test(card), `${vp}: tapping the recent course loads its catalog scorecard (${card.slice(0, 60) || "no course card"})`);
    chk(6, !/scan|No scorecard on file/i.test(msg), `${vp}: it does not ask for a scorecard scan ("${msg.slice(0, 110)}")`);
    chk(6, await noHScroll(pg), `${vp}: no horizontal overflow`);
    clean(D, 6, vp); await D.ctx.close();
  }
  // a phone that already holds the course the old way (remembered from a round, with no catalog id)
  { const D = await device(390, 844, { plant: { "gs:courses": JSON.stringify([{ id: "riverside links::hartland, wi", name: "Riverside Links", where: "Hartland, WI", lat: AT.lat, lng: AT.lng, played: Date.now() - 86400000 }]) } }); const pg = D.pg;
    await pg.goto(`${base}/#/`, { waitUntil: "load" }); const box = pg.locator(".cpi .searchbox input"); await box.waitFor(); await box.click();
    await pg.locator(".cpi .nearby .srowx button.srow-main", { hasText: "Riverside Links" }).first().click();
    await until(async () => (await pg.locator(".coursecard").count()) === 1 || (await pg.locator(".cpi .cpi-msg").count()) === 1, 8000);
    const msg = await txt(pg.locator(".cpi .cpi-msg"));
    chk(6, (await pg.locator(".coursecard").count()) === 1 && !/scan/i.test(msg), `a course remembered before the fix (no catalog id) is found in the catalog by name and loads ("${msg.slice(0, 80)}")`);
    const kept = await pg.evaluate(() => JSON.parse(localStorage.getItem("gs:courses") || "[]").map((c) => c.id));
    chk(6, kept.length === 1 && !/::/.test(kept[0]), `and the phone now remembers it once, by its catalog id (${JSON.stringify(kept)})`);
    await D.ctx.close(); }
}

// ================= 3 + 4. History: every button, and editing a casual round =================
// One casual round on the catalog course (two players, Blue tees), scored through and ended on the device, as a golfer does.
const roundBody = (o = {}) => ({ name: "Saturday", courseName: "Riverside Links", courseWhere: "Hartland, WI", courseId: HOME.id, lat: AT.lat, lng: AT.lng, teeName: "Blue", course: HOLES, tees: TEES, formats: { gross: true }, players: [{ id: "p1", name: "Dana Fox", hcp: 9 }, { id: "p2", name: "Lou Park", hcp: 15 }], ...o });
async function scoreAll(code, pid, sk, n = 18) {
  const ws = (await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; const inbox = []; ws.accept(); ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  const waitFor = (pred) => until(async () => inbox.find(pred) || null, 4000, 10);
  if (sk) { ws.send(JSON.stringify({ type: "identify", pid, sk, rid: 1 })); await waitFor((m) => m.type === "identified"); }
  for (let h = 1; h <= n; h++) { const opId = `${pid}-${h}-${Math.random().toString(36).slice(2, 8)}`; ws.send(JSON.stringify({ type: "op", op: { opId, kind: "score", player: pid, hole: h, value: HOLES[h - 1].par + 1, seq: h, basis: 0 } })); await waitFor((m) => (m.type === "opAck" || m.type === "opConflict") && m.opId === opId); }
  try { ws.close(); } catch { /* */ }
}
const stateOf = async (code) => { const d = await get(`/api/round/${code}`); return d.state || d; };
// step(): one thing the golfer does and what must follow. A control that is missing or does nothing is a failed check,
// never a crashed run, so the same steps can be driven on the production build.
const step = async (n, m, fn) => { let r = false, why = ""; try { const v = await fn(); if (typeof v === "string") { why = v; r = false; } else r = !!v; } catch (e) { why = String(e).split("\n")[0].slice(0, 120); } chk(n, r, why ? `${m} (${why})` : m); return r; };
if (ONLY.includes(3) || ONLY.includes(4)) {
  const SECOND = await up("Cedar Run Golf Course", { lat: 44.5, lng: -90.1 }, { where: "Marshfield, WI" });
  for (const [vp, [w, h]] of Object.entries(VIEW)) {
    const G = await signup(`ownerhist${vp}`, "Dana Fox");
    const fin = await post("/api/round", G, roundBody()), live = await post("/api/round", G, roundBody({ name: "Sunday", courseName: "Cedar Run Golf Course", courseWhere: "Marshfield, WI", courseId: SECOND.id, lat: 44.5, lng: -90.1 }));
    const FC = fin.code, LC = live.code;
    await scoreAll(FC, "p1", null); await scoreAll(LC, "p1", null, 2);
    // a competition round in the golfer's history (an outing result): its card belongs to the organizer
    const outing = await post("/api/round", G, roundBody({ name: "Member Day", outing: true, roundType: "outing", groupCount: 2, players: [{ id: "p1", name: "Dana Fox", hcp: 9, group: "1" }] }));
    const when = Date.now() - 5 * 86400000;
    const compRec = { code: outing.code, me: "p1", players: [{ id: "p1", name: "Dana Fox" }], course: HOLES, holeNums: HOLES.map((x) => x.num), scores: { p1: Object.fromEntries(HOLES.map((x) => [x.num, x.par])) }, stats: {}, name: "Member Day", courseName: "Member Day Outing", endedAt: when, playedAt: when, savedAt: when, parKnown: true, source: "outing", outing: true, teamMode: "individual", env: "prod", eventId: "-", acct: G.id, formats: { gross: true }, handicapMode: "gross" };
    const plant = { "gs:rounds": JSON.stringify([compRec]) };
    for (const [c, r] of [[FC, fin], [LC, live]]) Object.assign(plant, { [`gs:me:${c}`]: "p1", [`gs:claimed:${c}`]: "1", [`gs:creator:${c}`]: "1", [`gs:admin:${c}`]: r.adminToken || "" });
    const D = await device(w, h, { account: G, plant }); const pg = D.pg; pg.setDefaultTimeout(6000);
    await D.ctx.addInitScript(() => { window.__shared = []; try { Object.defineProperty(Navigator.prototype, "share", { configurable: true, value: async (d) => { window.__shared.push(d); } }); } catch { /* */ } }); // the phone's own share sheet, recorded
    const onRound = (code) => until(async () => new RegExp(`#/r/${code}`).test(pg.url()) && (await pg.locator("nav.tabs button", { hasText: "Play" }).count()) === 1, 7000);
    const endRound = async () => { await pg.getByRole("button", { name: "Leave round" }).click(); await pg.locator('[data-testid="leave-sheet"]').getByRole("button", { name: "End round" }).click(); await pg.waitForFunction(() => !/#\/r\//.test(location.hash)); };
    const leaveRound = async () => { await pg.getByRole("button", { name: "Leave round" }).click(); const sh = pg.locator('[data-testid="leave-sheet"]'); await sh.waitFor(); await sh.locator("button", { hasText: /^(Leave|Back to home|Home|Leave for now|Exit)/ }).first().click().catch(async () => { await pg.goto(`${base}/#/`, { waitUntil: "load" }); }); };
    const openHist = async () => { await pg.goto(`${base}/#/history`, { waitUntil: "load" }); await pg.reload({ waitUntil: "load" }); await pg.locator(".hist-card").first().waitFor({ timeout: 10000 }); await sleep(500); };
    const row = (name) => pg.locator(".hist-card", { hasText: name }).first();
    const detailBtn = (name) => pg.locator(".hist-detail-acts button", { hasText: name }).first();
    const sheet = pg.locator('[data-testid="hist-edit"]'), ask = pg.locator('[data-testid="m9-ask-confirm"]');
    // the golfer plays: opens both rounds on this device, ends the first
    await pg.goto(`${base}/#/r/${LC}`, { waitUntil: "load" }); await onRound(LC); await sleep(800);
    await pg.goto(`${base}/#/r/${FC}`, { waitUntil: "load" }); await onRound(FC); await sleep(800); await endRound();
    await openHist();
    const total0 = await txt(row("Riverside Links").locator(".hist-score b"));

    // ---------- 4. every button in the list and in the round detail ----------
    if (ONLY.includes(4)) {
      await step(4, `${vp}: the round's row opens its review, with the scorecard on it`, async () => { await row("Riverside Links").locator(".hist-open").click(); await pg.locator(".rd-title").first().waitFor(); const t = await txt(pg.locator(".panel", { has: pg.locator(".hist-detail-acts") }).first()); return /Dana Fox/.test(t) && /PAR 4 4 5 3/.test(t) && new RegExp(`\\b${total0}\\b`).test(t) ? true : `review: ${t.slice(0, 80)}`; });
      await shot(pg, 4, vp, true);
      await step(4, `${vp}: "Open live view" on a round ended on this device opens that round`, async () => { await detailBtn("Open live view").click(); return (await onRound(FC)) ? true : `landed on ${pg.url().split("#")[1] || "/"}`; });
      await step(4, `${vp}: the round's "Share scorecard" hands the round's link to the phone's share sheet`, async () => { await pg.getByRole("button", { name: "Share scorecard" }).click(); const sent = await until(() => pg.evaluate(() => (window.__shared || [])[0] || null), 4000); return sent && new RegExp(`#/r/${FC}$`).test(sent.url || "") ? true : `shared: ${JSON.stringify(sent)}`; });
      if (/#\/r\//.test(pg.url())) await endRound().catch(() => {});
      await openHist();
      await step(4, `${vp}: the review's "Edit round" opens the edit sheet, and its X closes it`, async () => { await row("Riverside Links").locator(".hist-open").click(); await detailBtn("Edit round").click(); await sheet.waitFor(); await sheet.locator('button[aria-label="Close"]').first().click(); await sheet.waitFor({ state: "detached" }); return true; });
      await openHist();
      await step(4, `${vp}: the review's delete button asks first; Cancel keeps the round`, async () => { await row("Riverside Links").locator(".hist-open").click(); await pg.locator(".hist-detail-acts .hist-del").click(); await ask.waitFor(); await ask.getByRole("button", { name: "Cancel" }).click(); await ask.waitFor({ state: "detached" }); return true; });
      await openHist();
      await step(4, `${vp}: confirmed, the round leaves History and the screen offers Undo`, async () => { await row("Riverside Links").locator(".hist-open").click(); await pg.locator(".hist-detail-acts .hist-del").click(); await ask.waitFor(); await ask.locator("button", { hasText: /^(Delete|Remove|Discard)/ }).click(); await pg.locator(".hist-card", { hasText: "Riverside Links" }).waitFor({ state: "detached" }); return (await pg.locator('[data-testid="hist-undo"]').count()) === 1 ? true : `no Undo; the screen says "${await txt(pg.locator(".hist-note"))}"`; });
      await step(4, `${vp}: Undo puts the round back`, async () => { await pg.locator('[data-testid="hist-undo"]').click(); await row("Riverside Links").waitFor(); return (await txt(row("Riverside Links").locator(".hist-score b"))) === total0; });
      await openHist();
      if (!(await row("Riverside Links").count())) { const tr = pg.locator('[data-testid="hist-trash"]'); await tr.locator(".hist-trash-h").click().catch(() => {}); await tr.locator(".hist-trash-row", { hasText: "Riverside Links" }).getByRole("button", { name: "Restore" }).click().catch(() => {}); await openHist(); } // a build without Undo: restore it the long way so the next steps still have the round
      await step(4, `${vp}: the row's trash can deletes too, and "Recently deleted" restores it`, async () => { await row("Riverside Links").locator(".hist-acts button.hist-act").last().click(); await ask.waitFor(); await ask.locator("button", { hasText: /^(Delete|Remove|Discard)/ }).click(); await pg.locator(".hist-card", { hasText: "Riverside Links" }).waitFor({ state: "detached" });
        const tr = pg.locator('[data-testid="hist-trash"]'); await tr.locator(".hist-trash-h").click(); await tr.locator(".hist-trash-row", { hasText: "Riverside Links" }).getByRole("button", { name: "Restore" }).click(); await row("Riverside Links").waitFor(); return true; });
      await openHist();
      await step(4, `${vp}: a filter chip filters the list`, async () => { const chip = pg.locator(".hist-chip", { hasText: /^Outing/ }).first(); await chip.click(); await sleep(200); const n = await pg.locator(".hist-card").allInnerTexts(); await pg.locator(".hist-chip", { hasText: /^All/ }).first().click(); return n.length === 1 && /Member Day/.test(n[0]) ? true : `shows ${n.length}`; });
      await openHist();
      await step(4, `${vp}: an unfinished round's review offers "Resume scoring", and it opens the round`, async () => { await row("Cedar Run").locator(".hist-open").click(); await detailBtn("Resume scoring").click(); return (await onRound(LC)) ? true : `landed on ${pg.url().split("#")[1] || "/"}`; });
      await openHist();
      await step(4, `${vp}: "Enter a past round" opens the entry screen`, async () => { await pg.locator(".hist-import").click(); await pg.waitForFunction(() => /#\/import/.test(location.hash)); return true; });
      await openHist();
    }

    // ---------- 3. editing a casual round: scores, putts, fairways, tee, course; a competition's card is protected ----------
    if (ONLY.includes(3)) {
      await step(3, `${vp}: the pencil on a finished casual round opens Edit round`, async () => { await row("Riverside Links").locator('button[title="Edit round"]').click(); await sheet.waitFor(); return true; });
      await sleep(900); await shot(pg, 3, vp, true);
      const offered = await txt(sheet);
      chk(3, /Date played/.test(offered) && /Edit scores, putts and fairways/.test(offered) && /Course and tee/.test(offered) && (await sheet.locator('[data-testid="hist-fix-tee"]').count()) === 1 && (await sheet.locator('[data-testid="hist-fix-course"]').count()) === 1, `${vp}: the sheet offers the date, scores / putts / fairways, the tee and the course ("${offered.slice(0, 150)}")`);
      await step(3, `${vp}: "Edit scores, putts and fairways" opens the round's own scorecard`, async () => { await sheet.getByRole("button", { name: /Edit scores, putts and fairways/ }).click(); return (await onRound(FC)) ? true : `landed on ${pg.url().split("#")[1] || "/"}`; });
      await step(3, `${vp}: there a score, the putts and the fairway of hole 1 are changed and saved`, async () => {
        await pg.locator(".glmap-dock, .gdk-num").first().waitFor({ timeout: 15000 });
        for (let i = 0; i < 20 && (await txt(pg.locator(".gm-hn b"))) !== "1"; i++) { await pg.click(".gm-navbtn[aria-label='previous hole']"); await sleep(150); }
        await pg.getByRole("button", { name: "score down" }).click(); await pg.getByRole("button", { name: "fairway hit" }).click(); await pg.getByRole("button", { name: "putts plus" }).click();
        const st = await until(async () => { const x = await stateOf(FC); const sc = Number(x.scores?.p1?.[1]), stt = (x.stats?.p1 || {})[1] || {}; return sc === HOLES[0].par && stt.fir === true && Number(stt.putts) >= 1 ? x : null; }, 8000);
        return st ? true : `server has ${JSON.stringify({ s: (await stateOf(FC)).scores?.p1?.[1], st: ((await stateOf(FC)).stats?.p1 || {})[1] })}`; });
      if (/#\/r\//.test(pg.url())) await endRound().catch(() => {});
      await openHist();
      await step(3, `${vp}: History shows the corrected total (${total0} becomes ${Number(total0) - 1})`, async () => (await until(async () => (await txt(row("Riverside Links").locator(".hist-score b"))) === String(Number(total0) - 1), 6000)) ? true : await txt(row("Riverside Links").locator(".hist-score b")));
      await openHist();
      await step(3, `${vp}: the tee is changed in the sheet (Blue to White) and the round says so`, async () => { await row("Riverside Links").locator('button[title="Edit round"]').click(); await sheet.waitFor(); await sheet.locator('[data-testid="hist-fix-tee"]').selectOption("White"); await sheet.locator('[data-testid="hist-fix-save"]').click(); await sheet.waitFor({ state: "detached" });
        const st = await until(async () => { const x = await stateOf(FC); return x.teeName === "White" ? x : null; }, 6000); return st && /Tee changed to White/.test(await txt(pg.locator(".hist-note"))) ? true : `tee on the round: ${(await stateOf(FC)).teeName}`; });
      await openHist();
      await step(3, `${vp}: the date is changed in the sheet`, async () => { await row("Riverside Links").locator('button[title="Edit round"]').click(); await sheet.waitFor(); const d = new Date(Date.now() - 2 * 86400000); const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; await sheet.locator('input[type="date"]').fill(iso); await sheet.getByRole("button", { name: "Save date" }).click(); await sheet.waitFor({ state: "detached" }); return /Date updated/.test(await txt(pg.locator(".hist-note"))); });
      await openHist();
      await step(3, `${vp}: the course is changed in the sheet (to Cedar Run Golf Course)`, async () => { await row("Riverside Links").locator('button[title="Edit round"]').click(); await sheet.waitFor(); await sheet.locator('[data-testid="hist-fix-course"]').click();
        const q = pg.locator('input[placeholder*="earch"]').last(); await q.fill("cedar run"); await pg.locator("button.ag-row", { hasText: "Cedar Run Golf Course" }).first().click(); await pg.getByRole("button", { name: /Use this course/ }).click();
        const st = await until(async () => { const x = await stateOf(FC); return /Cedar Run/.test(x.courseName || "") ? x : null; }, 8000); await sleep(400);
        return st && Number(st.scores?.p1?.[1]) === HOLES[0].par ? true : `course on the round: ${(await stateOf(FC)).courseName}; ${await txt(pg.locator(".hist-fix-err"))}`; });
      await shot(pg, "3b", vp);
      // official results stay protected
      await openHist();
      chk(3, (await row("Member Day").count()) === 1 && (await row("Member Day").locator('button[title="Edit round"]').count()) === 0, `${vp}: a competition round offers no Edit`);
      const refused = await pg.evaluate(async ([code]) => { const a = JSON.parse(localStorage.getItem("gs:account")); const r = await fetch(`/api/round/${code}/card-correction`, { method: "POST", headers: { "content-type": "application/json", "x-account-id": a.id, "x-account-secret": a.secret }, body: JSON.stringify({ tee: "White", token: localStorage.getItem(`gs:admin:${code}`) || "" }) }); return { s: r.status, b: await r.json().catch(() => ({})) }; }, [outing.code]);
      chk(3, refused.s === 409 && refused.b.ok !== true, `${vp}: the server refuses a card change on the competition round (${refused.s} ${JSON.stringify(refused.b).slice(0, 80)})`);
      chk(3, (await stateOf(outing.code)).teeName === "Blue", `${vp}: and its card is unchanged`);
    }
    chk(ONLY.includes(4) ? 4 : 3, await noHScroll(pg), `${vp}: History has no horizontal overflow`);
    clean(D, ONLY.includes(4) ? 4 : 3, vp); await D.ctx.close();
  }
}

// ================= 5. no chart value or label is cut =================
if (ONLY.includes(5)) {
  const DAY = 86400000;
  const mkR = (code, add, ago, name = "Wanaki Golf Course") => ({ code, me: "p1", name, courseName: name, course: W18, players: [{ id: "p1", name: "Sam Rivera", hcp: 18 }], scores: { p1: Object.fromEntries(W18.map((x) => [x.num, x.par + add])) }, stats: { p1: {} }, formats: { net: true, gross: true }, source: "casual", env: "prod", eventId: "-", teamMode: null, endedAt: Date.now() - ago, savedAt: Date.now() - ago });
  // the latest round is the highest value on the chart (its label is drawn above the top point), then the lowest, then
  // a three-digit value against par
  const SETS = { "latest is the worst round": [...seedRounds(), mkR("HI1", 2, 3600000)], "latest is the best round": [...seedRounds(), mkR("LO1", 0, 3600000)], "three-digit values": [...seedRounds(), mkR("L1", 3, 2 * DAY, "The Royal and Ancient Northern Highlands Championship Links"), mkR("L2", 6, 3600000)] };
  for (const [w, h, f] of [[320, 640, 1], [390, 844, 1], [430, 932, 1], [320, 640, 1.3], [390, 844, 1.3], [430, 932, 1.3], [1280, 860, 1]]) {
    for (const [setName, rounds] of Object.entries(SETS)) {
      const tag = `${w}${f !== 1 ? " larger text" : ""}, ${setName}`;
      const D = await device(w, h, { plant: { "gs:rounds": JSON.stringify(rounds) } }); const pg = D.pg;
      await pg.goto(`${base}/#/stats`, { waitUntil: "load" }); const got = await pg.locator(".st-spark").first().waitFor({ timeout: 12000 }).then(() => true).catch(() => false); await sleep(500);
      if (f !== 1) { await pg.evaluate(largeText, f); await sleep(250); }
      if (!got) { chk(5, false, `${tag}: the Recent rounds chart is shown`); await D.ctx.close(); continue; }
      const st = await pg.evaluate(() => { const svgEl = document.querySelector(".st-spark"), svg = svgEl.getBoundingClientRect(); const T = [...svgEl.querySelectorAll("text")].map((t) => ({ s: t.textContent, r: t.getBoundingClientRect().toJSON(), last: t.classList.contains("s9-last") }));
        const dots = [...svgEl.querySelectorAll(".st-spark-dot")].map((d) => d.getBoundingClientRect().toJSON()); const out = T.filter((t) => t.r.left < svg.left - 0.5 || t.r.right > svg.right + 0.5 || t.r.top < svg.top - 0.5 || t.r.bottom > svg.bottom + 0.5);
        const hit = (a, b) => !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom); const last = T.find((t) => t.last), ld = dots[dots.length - 1];
        const fs = T.map((t) => t.r.height); const cs = getComputedStyle(svgEl);
        return { labels: T.map((t) => t.s), out: out.map((t) => t.s), last: last ? last.s : null, onDot: !!(last && ld && hit(last.r, ld)), overlap: T.some((a, i) => T.some((b, j) => j > i && hit(a.r, b.r))), minH: Math.min(...fs), clipped: cs.overflow, inPage: svg.left >= 0 && svg.right <= document.documentElement.clientWidth + 1 }; });
      chk(5, st.out.length === 0 && st.inPage, `${tag}: every value and label of the Recent rounds chart is inside the chart (${st.out.length ? "cut: " + JSON.stringify(st.out) : JSON.stringify(st.labels)})`);
      chk(5, !!st.last && !st.onDot && !st.overlap, `${tag}: the latest round's value is shown clear of its point and of the axis labels (${st.last}${st.onDot ? ", on its point" : ""}${st.overlap ? ", labels overlap" : ""})`);
      chk(5, st.minH >= 9, `${tag}: chart text is readable (smallest ${st.minH.toFixed(1)} px tall)`);
      const res = await pg.evaluate(clipProbe, "#root");
      chk(5, res.length === 0, `${tag}: nothing else on Stats is cut (${res.length}: ${res.slice(0, 3).map((r) => `${r.kind} ${r.el} by ${JSON.stringify(r.by)}`).join("; ")})`);
      chk(5, await noHScroll(pg), `${tag}: no horizontal overflow`);
      if (setName === "latest is the worst round" && f === 1 && (w === 390 || w === 1280 || w === 320)) { await pg.locator(".st-spark").scrollIntoViewIfNeeded(); await shot(pg, 5, w === 390 ? "phone" : w === 1280 ? "desktop" : "320"); }
      if (setName === "three-digit values" && f !== 1 && w === 390) { await pg.locator(".st-spark").scrollIntoViewIfNeeded(); await shot(pg, 5, "phone_larger_text"); }
      clean(D, 5, tag); await D.ctx.close();
    }
  }
}

// ================= 2. Clubhouse and TV mode show the course with nobody out =================
if (ONLY.includes(2)) {
  const org = (await post("/api/org/create", OWNER, { name: "Riverside Club" })).orgId;
  const o = await post(`/api/org/${org}/outing`, OWNER, { name: "Member Day", courseName: HOME.name || "Riverside Links", courseId: HOME.id, lat: AT.lat, lng: AT.lng, course: HOLES.map((x) => ({ num: x.num, par: x.par, si: x.si })), teeName: "Blue", players: [] });
  await post(`/api/org/${org}/outing/${o.code}/schedule`, OWNER, { startsAt: Date.now() + 3 * 3600000, tz: "America/Chicago" });
  const key = (await post(`/api/org/${org}/tv-key`, OWNER, { action: "create" })).key;
  const bare = (await post("/api/org/create", OWNER, { name: "Fresh Club" })).orgId, bareKey = (await post(`/api/org/${bare}/tv-key`, OWNER, { action: "create" })).key;
  chk(2, !!org && !!o.code && !!key, `setup: a club with an event on its course today, nobody out yet, and a display link (${org}, ${o.code})`);
  const drawn = (pg) => pg.evaluate(() => { const R = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom }; };
    const box = R(document.querySelector(".dsp-mapbox") || document.querySelector(".dsp-map")); const hn = [...document.querySelectorAll(".dsp-map g.dsp-hn")].map(R);
    return { box, holes: hn.length, greens: document.querySelectorAll(".dsp-map g.dsp-green").length, inside: !!box && hn.every((b) => b.x >= box.x - 1 && b.r <= box.r + 1 && b.y >= box.y - 1 && b.b <= box.b + 1), onScreen: !!box && box.y < innerHeight && box.b > 0 && box.w > 0,
      empty: document.querySelector(".pz-tv-empty")?.textContent || "", text: document.body.innerText.replace(/\s+/g, " ").slice(0, 400), vw: innerWidth, vh: innerHeight, anyMap: document.querySelectorAll(".dsp-map svg, .coursemap, .maplibregl-canvas").length }; });
  const judge = (d, tag) => {
    chk(2, d.holes === 18 && d.greens === 18 && d.inside, `${tag}: the course is drawn, all 18 holes, inside its panel (${d.holes} hole numbers, ${d.greens} greens${d.anyMap ? "" : "; no map of any kind on the screen"}; the screen reads "${d.text.slice(0, 110)}")`);
    chk(2, !!d.box && d.box.w * d.box.h >= 0.18 * d.vw * d.vh, `${tag}: the map is a real part of the screen (${d.box ? Math.round(100 * d.box.w * d.box.h / (d.vw * d.vh)) : 0}% of it)`);
  };
  // TV mode: the clubhouse television, and the same link opened on a phone
  for (const [vp, w, h] of [["tv", 1920, 1080], ["phone", 390, 844], ["desktop", 1280, 860]]) {
    const D = await device(w, h); const pg = D.pg;
    await pg.goto(`${base}/#/tv/${org}/${key}`, { waitUntil: "load" });
    await pg.waitForSelector(".dsp-map g.dsp-hn, .pz-tv-empty", { timeout: 20000 }).catch(() => {}); await pg.waitForSelector(".dsp-map g.dsp-hn", { timeout: 6000 }).catch(() => {}); await sleep(400);
    const d = await drawn(pg); judge(d, `TV mode ${w}x${h}, no groups out`);
    await shot(pg, `2_tv`, vp);
    chk(2, await noHScroll(pg), `TV mode ${w}x${h}: no horizontal overflow`); clean(D, 2, `TV mode ${w}x${h}`); await D.ctx.close();
  }
  // a club that has never set a course: the screen says so (it is not just "No groups")
  { const D = await device(1920, 1080); const pg = D.pg; await pg.goto(`${base}/#/tv/${bare}/${bareKey}`, { waitUntil: "load" }); await pg.waitForSelector(".pz-tv-empty, [data-testid='dsp-fallback']", { timeout: 20000 }).catch(() => {}); await sleep(600);
    const t = (await pg.evaluate(() => document.body.innerText)).replace(/\s+/g, " ");
    chk(2, /course/i.test(t.replace(/No groups on the course right now\.?/g, "")) && /(not|no course|choose|set)/i.test(t), `TV mode for a club with no course: the screen explains that no course is set ("${t.slice(0, 140)}")`);
    await shot(pg, "2_tv_nocourse", "tv"); await D.ctx.close(); }
  // staff: Course Management > Clubhouse
  for (const [vp, [w, h]] of Object.entries(VIEW)) {
    const D = await device(w, h, { account: OWNER }); const pg = D.pg;
    await pg.goto(`${base}/#/org`, { waitUntil: "load" }); await pg.waitForSelector(".cm-side, .cm-botnav", { timeout: 20000 });
    await step(2, `staff ${vp}: Clubhouse opens from Course Management`, async () => {
      // The owner has two clubs, so the picker always comes; it comes when the club list has been read. Waited for (it used to be
      // skipped when it was not there yet, and the check then judged the other club), in the top bar or in a phone's menu.
      const hamb = pg.locator(".cm-hamb"), sel = pg.locator('select[aria-label="Club"]:visible').first();
      if (await hamb.isVisible().catch(() => false)) { await hamb.click(); await sleep(300); }
      await sel.waitFor({ timeout: 10000 }); await sel.selectOption(org); await sleep(600);
      if (await hamb.isVisible().catch(() => false) && !(await pg.locator(".cm-nav button:visible, .cm-nav a:visible", { hasText: "Clubhouse" }).count())) { await hamb.click(); await sleep(300); }
      await pg.locator(".cm-nav button:visible, .cm-nav a:visible, .cm-side button:visible", { hasText: "Clubhouse" }).first().click();
      await pg.waitForSelector(".pz-tv-empty, .dsp-map, .pz-tv-table", { timeout: 15000 }); return true; });
    await pg.waitForSelector(".dsp-map g.dsp-hn", { timeout: 8000 }).catch(() => {}); await sleep(400);
    await pg.locator(".dsp-map, .pz-tv-empty").first().scrollIntoViewIfNeeded().catch(() => {});
    const d = await drawn(pg); judge(d, `staff Clubhouse ${vp}, no groups out`);
    await shot(pg, "2_clubhouse", vp);
    chk(2, await noHScroll(pg), `staff Clubhouse ${vp}: no horizontal overflow`); clean(D, 2, `staff Clubhouse ${vp}`); await D.ctx.close();
  }
}

// ================= 1. Course Data Admin map: imagery, or the reason there is none =================
if (ONLY.includes(1)) {
  const NOLOC = await cat("upsert", { name: "Nowhere Yet Links", where: "Gridtown, WI", holes: HOLES.slice(0, 9), tees: [{ name: "White", holes: HOLES.slice(0, 9) }], source: "user" });
  const BARE = await up("Unmapped Meadows", { lat: 44.5, lng: -90.1 }, { where: "Marshfield, WI" }); // located, nothing mapped there
  const IPHONE = { deviceScaleFactor: 3, isMobile: true, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1" }; // an iPhone's metrics and user agent on the Chromium engine: NOT WebKit
  const TILE = /^https:\/\/server\.arcgisonline\.com\/ArcGIS\/rest\/services\/World_Imagery\/MapServer\/tile\/(\d+)\/(\d+)\/(\d+)/;
  // what the imagery host does in each condition
  const HOSTS = {
    ok: (r, m) => r.fulfill({ status: 200, contentType: "image/png", body: syntheticTile(Number(m[1]), Number(m[3]), Number(m[2])) }),
    refused: (r) => r.abort("connectionrefused"),                       // content blocker, Private Relay, managed network
    blockpage: (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<html><body>Blocked by your network</body></html>" }), // an answer that is not a picture
    corrupt: (r) => r.fulfill({ status: 200, contentType: "image/jpeg", body: Buffer.from("not really a jpeg, 200 OK") }),            // arrives, cannot be decoded
    error503: (r) => r.fulfill({ status: 503, body: "down" }),
    hang: () => new Promise(() => {}),                                 // never answers (weak signal)
  };
  const CONDS = [
    // [name, host behaviour, must imagery be painted?, options]
    ["tile host reachable", "ok", true, {}],
    ["installed app: service worker controlling the page, standalone display mode", "ok", true, { sw: true, standalone: true }],
    ["reduced data mode (Save-Data, prefers-reduced-data)", "ok", true, { saveData: true }],
    ["no ResizeObserver in the browser", "ok", true, { noRO: true }],
    ["map box 0 px tall at first layout (viewport height not known yet)", "ok", true, { zeroFirst: true }],
    ["tile host refused (content blocker / Private Relay / managed network)", "refused", false, {}],
    ["tile host refused, course with nothing mapped yet (the reported picture)", "refused", false, { bare: true }],
    ["tile host answers with a page that is not a picture", "blockpage", false, {}],
    ["tiles arrive and cannot be decoded", "corrupt", false, {}],
    ["tile host answers 503", "error503", false, {}],
    ["tile host never answers", "hang", false, { wait: 14000 }],
    ["course with no stored location", "ok", false, { noloc: true }],
  ];
  const table = [];
  for (const [vp, w, h, extra] of [["phone", 390, 844, IPHONE], ["desktop", 1280, 860, {}]]) {
    for (const [cname, host, mustPaint, o] of CONDS) {
      if (vp === "desktop" && !["tile host reachable", "tile host refused (content blocker / Private Relay / managed network)", "tile host refused, course with nothing mapped yet (the reported picture)"].includes(cname)) continue;
      const tag = `${vp}: ${cname}`; const seenTiles = { n: 0, viaSw: 0 };
      const D = await device(w, h, { sw: o.sw ? "allow" : "block", extra: { ...extra, ...(o.saveData ? { extraHTTPHeaders: { "Save-Data": "on" } } : {}) },
        tiles: async (ctx) => { await ctx.route(/tile\.openstreetmap\.org/, (r) => r.abort()); await ctx.route(TILE, (r) => { seenTiles.n++; if (r.request().serviceWorker()) seenTiles.viaSw++; return HOSTS[host](r, TILE.exec(r.request().url())); }); } });
      const pg = D.pg; pg.setDefaultTimeout(12000);
      if (o.noRO) await D.ctx.addInitScript(() => { try { delete window.ResizeObserver; } catch { window.ResizeObserver = undefined; } });
      if (o.zeroFirst) await D.ctx.addInitScript(() => { const st = document.createElement("style"); st.textContent = ".mw-canvas{height:0!important;min-height:0!important}"; const add = () => { document.head.appendChild(st); const t = setInterval(() => { if (document.querySelector(".mw-canvas")) { clearInterval(t); setTimeout(() => st.remove(), 900); } }, 50); }; if (document.head) add(); else document.addEventListener("DOMContentLoaded", add); });
      if (o.standalone || o.saveData) { const cdp = await D.ctx.newCDPSession(pg); await cdp.send("Emulation.setEmulatedMedia", { features: [...(o.standalone ? [{ name: "display-mode", value: "standalone" }] : []), ...(o.saveData ? [{ name: "prefers-reduced-data", value: "reduce" }] : [])] }).catch(() => {}); }
      let opened = true, controlled = null, cached = null;
      try {
        await pg.goto(`${base}/#/admin`, { waitUntil: "load" });
        if (o.sw) { await pg.evaluate(() => navigator.serviceWorker.ready.then(() => true)); await pg.reload({ waitUntil: "load" }); controlled = await until(() => pg.evaluate(() => !!navigator.serviceWorker.controller), 8000); }
        await pg.locator(".cda-authcard").waitFor(); await pg.locator(".admin-pw").fill("K"); await pg.getByRole("button", { name: "Log in" }).click(); await pg.locator('[data-testid="cda-dashboard"], .cda-main').first().waitFor();
        await pg.evaluate((i) => { location.hash = `#/admin/course/${i}/map`; }, o.noloc ? NOLOC.id : o.bare ? BARE.id : HOME.id); await pg.locator(".mw-canvas").waitFor({ timeout: 15000 });
      } catch (e) { opened = false; chk(1, false, `${tag}: the mapping workspace opens (${String(e).split("\n")[0].slice(0, 100)}; page errors: ${D.errs.join(" | ").slice(0, 120)})`); }
      if (opened) {
        // let it settle: imagery painted, or the editor has made up its mind
        await until(() => pg.evaluate(() => { const c = document.querySelector(".mw-canvas"); const st = c.getAttribute("data-img"); if (st) return st !== "loading"; const im = [...c.querySelectorAll("image, img.mw-tile")]; return im.length > 0; }), o.wait || 9000); await sleep(o.wait ? 800 : 1500);
        await pg.evaluate(() => document.querySelector(".mw-canvas").scrollIntoView({ block: "center" })); await sleep(200);
        const b = await pg.locator(".mw-canvas").boundingBox(); const dsf = extra.deviceScaleFactor || 1;
        const img = b && b.width > 4 && b.height > 4 ? decodePng(await pg.screenshot({ clip: { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) } })) : null;
        // the middle of the map, away from the controls, scale and attribution at its edges
        // Imagery covers the map: hardly any pixel keeps one flat colour. A blank canvas, or a canvas with only vectors
        // or a grid drawn on it, is mostly its background colour.
        const rs = img ? regionStats(img, img.w * 0.25, img.h * 0.3, img.w * 0.75, img.h * 0.7, 2 * dsf) : { colours: 0, sd: 0 };
        let flat = 1; if (img) { const cnt = new Map(); let nPx = 0; for (let y = Math.round(img.h * 0.3); y < img.h * 0.7; y += 2 * dsf) for (let x = Math.round(img.w * 0.25); x < img.w * 0.75; x += 2 * dsf) { const [r, g, bl] = img.px(x, y); const k = (r >> 3) << 10 | (g >> 3) << 5 | (bl >> 3); cnt.set(k, (cnt.get(k) || 0) + 1); nPx++; } flat = Math.max(...cnt.values()) / nPx; }
        const painted = flat < 0.35 && rs.colours > 80; rs.flat = Math.round(flat * 100);
        const ui = await pg.evaluate(() => { const vis = (e) => e && e.getBoundingClientRect().width > 0 && getComputedStyle(e).visibility !== "hidden"; const T = (sel) => [...document.querySelectorAll(sel)].filter(vis).map((e) => e.textContent.replace(/\s+/g, " ").trim()).filter(Boolean);
          const c = document.querySelector(".mw-canvas"), r = c.getBoundingClientRect();
          return { state: c.getAttribute("data-img"), said: T('[data-testid="mw-imgbar"] span, [data-testid="mw-imgnote"], [data-testid="mw-empty-noloc"], [data-testid="mw-noloc"] p, .mw-msg'), grid: !!document.querySelector(".mw-canvas pattern, .mw-gridl"), controls: T(".mw-ctl button, .mw-ctl").length > 0 || document.querySelectorAll(".mw-ctl button").length > 0, scale: T(".mw-scale").join(""), attr: T(".mw-attr, .mw-credit").join(""), box: `${Math.round(r.width)} x ${Math.round(r.height)}`,
            tiles: c.querySelectorAll("img.mw-tile").length, svgImages: c.querySelectorAll("svg image").length, vectors: c.querySelectorAll("svg path.mw-line, svg .mw-tag").length }; });
        const explained = ui.said.some((t) => /could not be loaded|unavailable|taking a long time|Loading|No location|location/i.test(t));
        const verdict = painted ? "imagery painted" : explained ? `explained: "${ui.said[0].slice(0, 70)}"` : "SILENT BLANK CANVAS";
        table.push({ vp, cname, verdict, box: ui.box, colours: rs.colours, flat: rs.flat, vectors: ui.vectors, requested: seenTiles.n, tiles: ui.tiles || ui.svgImages });
        if (mustPaint) chk(1, painted, `${tag}: imagery is painted in the map (${verdict}; map ${ui.box}, ${rs.flat}% of its middle one flat colour, ${seenTiles.n} tiles requested)`);
        else chk(1, painted || explained, `${tag}: the editor says why there is no imagery, on the screen (${verdict}; controls ${ui.controls ? "shown" : "missing"}, scale "${ui.scale}", attribution "${ui.attr.slice(0, 40)}")`);
        if (!mustPaint && !o.noloc) chk(1, ui.grid || painted, `${tag}: a plain measured grid stands in for the imagery, so the map is not an empty colour`);
        if (o.sw) { cached = await pg.evaluate(async () => { const out = []; for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) if (!r.url.startsWith(location.origin)) out.push(r.url); return out; });
          chk(1, controlled === true, `${tag}: the service worker is installed and controls the page`);
          chk(1, seenTiles.n > 0 && cached.length === 0, `${tag}: with it in control the tile requests still go to the network (${seenTiles.n}) and no cross-origin response is kept in its cache (${cached.length})`); }
        if (o.bare) chk(1, ui.vectors === 0, `${tag}: (the course has no geometry, as in the report: ${ui.vectors} shapes)`);
        if (o.noRO) chk(1, D.errs.length === 0, `${tag}: no page error (${D.errs.join(" | ").slice(0, 140)})`);
        const slug = { "tile host refused, course with nothing mapped yet (the reported picture)": "1", "tile host reachable": "1_tiles_reachable", "tile host refused (content blocker / Private Relay / managed network)": "1_tiles_refused", "tiles arrive and cannot be decoded": "1_undecodable", "course with no stored location": "1_no_location", "tile host never answers": "1_no_answer" }[cname];
        if (slug) await shot(pg, slug, vp);
      }
      chk(1, D.net.attempts().length === 0 && D.dialogs.length === 0, `${tag}: production never contacted, no native dialog`);
      await D.ctx.close();
    }
  }
  console.log("  map conditions:"); for (const r of table) console.log(`    ${r.vp.padEnd(7)} | ${r.cname.padEnd(74)} | ${r.verdict} | box ${r.box} | ${r.requested} tiles requested | ${r.flat}% of the middle is one flat colour | ${r.vectors} vector shapes`);
  // ---- what the app itself sends or ships that could stop a tile host ----
  const html = readFileSync(join(DIST, "index.html"), "utf8"), sw = existsSync(join(DIST, "sw.js")) ? readFileSync(join(DIST, "sw.js"), "utf8") : "";
  chk(1, !/http-equiv=["']?Content-Security-Policy/i.test(html), "the page ships no Content-Security-Policy meta tag (nothing restricts img-src to the app's own host)");
  chk(1, !existsSync(join(DIST, "_headers")) && !existsSync(join(BUILD, "public", "_headers")), "the deployment has no _headers file adding a policy to the static pages");
  chk(1, !/"headers"\s*:/.test(readFileSync(join(BUILD, "wrangler.jsonc"), "utf8")), "wrangler.jsonc adds no response headers");
  chk(1, assetHeaders.length === 0, `the Worker's /api answers carry no Content-Security-Policy, Cross-Origin-* or Permissions-Policy header (${assetHeaders.slice(0, 2).join("; ")})`);
  chk(1, /url\.origin !== self\.location\.origin\) return/.test(sw), "the service worker leaves every cross-origin request alone (returns before respondWith)");
}

//@@SECTIONS@@

await browser.close(); server.close(); await mf.dispose(); try { rmSync(PERSIST, { recursive: true, force: true }); } catch { /* */ }
if (PHASE === "before") {
  console.log("\nproduction-build observations:");
  for (const n of Object.keys(seen)) { const bad = seen[n].filter((x) => !x.ok); console.log(`  defect ${n}: ${bad.length ? "REPRODUCED" : "NOT REPRODUCED"} (${bad.length} of ${seen[n].length} checks show it)`); }
  process.exit(0);
}
console.log(`\n${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0);
