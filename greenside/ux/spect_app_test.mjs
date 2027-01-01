// SPECT — running-app gate: spectator boards stay fresh over a socket (no polling), pause when hidden, recover after a
// dropped connection or going offline, and a revoked link closes the board. Real SPA build (dist/) + real Worker and
// Durable Objects (miniflare) behind a local server whose WebSocket proxy forwards the subprotocol like Cloudflare.
//   S1 spectator link (#/watch/…) at 390x844 and a 1280x720 clubhouse-size screen: live dot, a score appears without a
//      reload, no HTTP board reads while connected
//   S2 hidden page: the socket closes after the grace period, nothing is read while hidden, showing it again
//      reconnects and catches up with the scores made meanwhile
//   S3 dropped connection (server side) and offline/online: reconnects with backoff and catches up
//   S4 the event page (#/t/<code>) as a signed-out visitor: live, fresh, no polling
//   S5 revoke: the open watch page says the link is no longer active; finished event: no socket at all
//   + render time, horizontal overflow, contrast of the live chip, screenshots (signature / daylight / battery)
// Build first: npx vite build; npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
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
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.SPECT_PORT), DO = (c) => ({ className: c, useSQLite: true });
const EVID = evidenceDir(ROOT, "spectator"); mkdirSync(EVID, { recursive: true });
const SHOTS = process.env.SPECT_SHOTS !== "0";
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1", SPECT_GAP_MS: "500" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const NUMS = PARS.map((_, i) => i + 1);
const COURSE = { customCard: { reason: "test scorecard" }, id: "wan1", name: "Wanaki Golf Course", where: "Menomonee Falls, WI", teeName: "Blue", layout: "18", holeNums: NUMS, pars: PARS, si: PARS.map((_, i) => ((i * 7) % 18) + 1), yards: PARS.map(() => 380), rating: 72.3, slope: 131 };
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".webmanifest": "application/manifest+json", ".ico": "image/x-icon" };
let ipn = 0;
const apiLog = [];                          // every /api request the browser makes: { t, path }
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
    if (u.pathname.startsWith("/api")) {
      apiLog.push({ t: Date.now(), path: u.pathname, inm: !!req.headers["if-none-match"] });
      const c = []; for await (const x of req) c.push(x);
      const headers = { ...req.headers, "cf-connecting-ip": `203.0.113.${(++ipn) % 250 + 1}` };
      const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) });
      res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return;
    }
    let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
    res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p));
  } catch (e) { res.statusCode = 500; res.end(String(e)); }
});
// WebSocket proxy: forwards the subprotocol header, answers with the protocol the Worker selected, refuses the
// upgrade with the Worker's status when it does not answer 101 (as Cloudflare would).
const wss = new WebSocketServer({ noServer: true, handleProtocols: (set) => (set.has("gs2-spect.1") ? "gs2-spect.1" : false) });
const liveSockets = new Set();              // { path, client, mws }
let connects = 0;
server.on("upgrade", async (req, socket, head) => {
  const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
  let r;
  try { r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": `203.0.113.${(++ipn) % 250 + 1}`, ...(req.headers["sec-websocket-protocol"] ? { "Sec-WebSocket-Protocol": req.headers["sec-websocket-protocol"] } : {}) } }); }
  catch { socket.destroy(); return; }
  if (process.env.SPECT_DEBUG) console.log("UPGRADE", u.pathname, r.status, r.webSocket ? "ws" : await r.clone().text().catch(() => ""));
  if (!r.webSocket) { socket.write(`HTTP/1.1 ${r.status} Refused\r\nConnection: close\r\n\r\n`); socket.destroy(); return; }
  connects++;
  const mws = r.webSocket; mws.accept();
  wss.handleUpgrade(req, socket, head, (client) => {
    const rec = { path: u.pathname, client, mws }; liveSockets.add(rec);
    mws.addEventListener("message", (e) => { try { client.send(String(e.data)); } catch { /* */ } });
    mws.addEventListener("close", () => { try { client.close(); } catch { /* */ } liveSockets.delete(rec); });
    client.on("message", (d) => { try { mws.send(d.toString()); } catch { /* */ } });
    client.on("close", () => { liveSockets.delete(rec); try { mws.close(); } catch { /* */ } });
  });
});
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
const post = async (p, a, b) => J(await mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${(++ipn) % 250 + 1}`, ...auth(a) }, body: JSON.stringify(b || {}) }));
const rnd = (n = 10) => Math.random().toString(36).slice(2, 2 + n);
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret, name: n }; };

// ---- event: 8 golfers, 2 groups, live, names shown in full (a public board for a club day) ----
const OWN = await acct("Owner Spect");
const org = (await post("/api/org/create", OWN, { name: "Spectator Club" })).orgId;
const CODE = (await post(`/api/org/${org}/tournament`, OWN, { cfg: { name: "Members Medal", startsAt: Date.now() + 3600000, course: COURSE, format: "both", start: { type: "shotgun" }, groupSize: 4, checkin: "off" } })).code;
const adm = (b) => post(`/api/org/${org}/tournament/${CODE}/admin`, OWN, b);
await adm({ action: "publish" });
const lead = await acct("Ava Lead");
const pids = [(await post(`/api/tournament/${CODE}/register`, lead, { name: "Ava Lindqvist", hcpIndex: 8 })).pid];
for (const [i, n] of ["Ben Okafor", "Cara Silva", "Dev Mehta", "Eli Novak", "Fay Duarte", "Gus Moreau", "Hana Ito"].entries()) pids.push((await adm({ action: "addPlayer", name: n, hcpIndex: 4 + i * 2, opId: "sp" + i })).pid);
await adm({ action: "drawGroups", order: "registration" });
await adm({ action: "shareSettings", names: "full" });
ok((await adm({ action: "start" })).ok, "setup: event live");
const key = (await post(`/api/org/${org}/tournament/${CODE}/share`, OWN, { action: "create" })).key;
const play = await post(`/api/tournament/${CODE}/play`, lead, {});
const sws = (await mf.dispatchFetch(`${base}/api/round/${CODE}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; sws.accept();
const inbox = []; sws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
sws.send(JSON.stringify({ type: "identify", pid: play.pid, sk: play.sk, rid: 1 })); await sleep(200);
const scored = {};
async function score(pid, hole, value) {
  const op = { opId: "op_" + rnd(12), kind: "score", player: pid, hole, value, scorer: "dev", seq: 1, basis: 0 };
  sws.send(JSON.stringify({ type: "op", op }));
  for (let i = 0; i < 300; i++) { if (inbox.some((m) => m.opId === op.opId)) break; await sleep(10); }
  scored[pid] = (scored[pid] || 0) + 1;
}
// warm-up scores so the board has an order
for (let k = 0; k < 4; k++) await score(pids[k], 1, PARS[0] + (k % 2));

const browser = await blockProductionAll(await chromium.launch()); // the production site is never contacted from a test
async function ctxFor(w, h, appearance = "coastal", acctX = null) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: w < 800 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|nominatim|\/api\/weather/, (x) => x.abort());
  await ctx.addInitScript(([a, ap]) => {
    window.__GS2_SPECT_TIMING__ = { hiddenGraceMs: 1500, heartbeatMs: 4000, pongWaitMs: 3000, healthyMs: 5000, retrySocketMs: 4000 };
    if (!sessionStorage.getItem("__init")) { sessionStorage.setItem("__init", "1"); if (a) localStorage.setItem("gs:account", JSON.stringify(a)); localStorage.setItem("gs:appearance", ap); }
  }, [acctX ? { id: acctX.id, secret: acctX.secret, name: acctX.name, username: "u" + acctX.id.slice(0, 6) } : null, appearance]);
  const pg = await ctx.newPage(); pg.setDefaultTimeout(9000); if (process.env.SPECT_DEBUG) pg.on("console", (m) => { if (m.text().includes("SPDBG")) console.log(w, m.text()); });
  const errs = []; pg.on("pageerror", (e) => errs.push(String(e)));
  return { ctx, pg, errs };
}
const shot = (pg, name, full = true) => (SHOTS ? pg.screenshot({ path: join(EVID, name + ".png"), fullPage: full }) : null);
const noHScroll = (pg) => pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
// the Thru cell of a golfer's row on the public board ("" when absent)
const thruOf = (pg, name) => pg.evaluate((n) => { const row = [...document.querySelectorAll(".t5-pub [role=row]")].find((r) => r.querySelector(".n")?.textContent === n); return row ? row.querySelector(".t")?.textContent || "" : ""; }, name);
const waitThru = (pg, name, want, ms = 5000) => pg.waitForFunction(([n, w]) => { const row = [...document.querySelectorAll(".t5-pub [role=row]")].find((r) => r.querySelector(".n")?.textContent === n); return row?.querySelector(".t")?.textContent === w; }, [name, want], { timeout: ms }).then(() => true).catch(() => false);
const boardText = (pg) => pg.evaluate(() => document.querySelector(".t5-pub")?.textContent || "");
const chip = (pg) => pg.evaluate(() => document.querySelector(".spect-live")?.textContent || "");
const setHidden = (pg, hidden) => pg.evaluate((h) => { Object.defineProperty(document, "visibilityState", { value: h ? "hidden" : "visible", configurable: true }); Object.defineProperty(document, "hidden", { value: h, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); }, hidden);
const watchSockets = () => [...liveSockets].filter((s) => s.path.includes("/watch/")).length;
const reads = (since, re) => apiLog.filter((x) => x.t >= since && re.test(x.path)).length;
const contrast = (pg, sel) => pg.evaluate((s) => {
  const el = document.querySelector(s); if (!el) return null;
  const parse = (c) => { const m = c.match(/[\d.]+/g); if (!m) return null; let [r, g, b, a] = m.map(Number); if (c.startsWith("color(")) { r *= 255; g *= 255; b *= 255; } return [r, g, b, a ?? 1]; };
  const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  let bg = null, n = el; while (n && !bg) { const c = parse(getComputedStyle(n).backgroundColor); if (c && c[3] > 0.95) bg = c; n = n.parentElement; }
  bg = bg || [255, 255, 255, 1];
  // blend a translucent chip background over the page background
  const own = parse(getComputedStyle(el).backgroundColor); if (own && own[3] < 0.95) { const pb = (() => { let p = el.parentElement, c = null; while (p && !c) { const x = parse(getComputedStyle(p).backgroundColor); if (x && x[3] > 0.95) c = x; p = p.parentElement; } return c || [255, 255, 255, 1]; })(); bg = [0, 1, 2].map((i) => own[i] * own[3] + pb[i] * (1 - own[3])); }
  const fg = parse(getComputedStyle(el).color); const L1 = lum(fg), L2 = lum(bg); return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
}, sel);

// ================================================================ S1 spectator link, phone + clubhouse screen
console.log("S1 spectator link stays fresh");
const W = await ctxFor(390, 844);
let t0 = Date.now();
await W.pg.goto(`${base}/#/watch/${org}/${key}`);
await W.pg.waitForSelector(".t5-pub");
const watchRender = Date.now() - t0;
await W.pg.waitForFunction(() => /Live/.test(document.querySelector(".spect-live")?.textContent || ""), null, { timeout: 8000 }).catch(() => null);
ok(/Live/.test(await chip(W.pg)), `S1.1 the watch page shows the Live state (${await chip(W.pg)})`);
ok(watchSockets() === 1, "S1.2 one socket for the board");
const since1 = Date.now();
ok(await thruOf(W.pg, "Ava Lindqvist") === "1", "S1.3a before: Ava is through 1");
await score(pids[0], 2, 4);
const tFresh = Date.now();
const fresh1 = await waitThru(W.pg, "Ava Lindqvist", "2");
const freshMs = Date.now() - tFresh;
ok(fresh1 && freshMs < 3000, `S1.3 a new score appears without a reload (${freshMs} ms after the ack)`);
await sleep(2500);
ok(reads(since1, /\/api\/tournament\/watch\//) === 0, `S1.4 no HTTP board reads while connected (${reads(since1, /\/api\/tournament\/watch\//)})`);
ok(await noHScroll(W.pg), "S1.5 no horizontal overflow at 390");
const cr = await contrast(W.pg, ".spect-live");
ok(cr != null && cr >= 4.5, `S1.6 live chip text contrast ≥ 4.5:1 (${cr?.toFixed(2)})`);
ok(W.errs.length === 0, "S1.7 no page errors: " + W.errs.join(" | "));
const watchInd = await W.pg.evaluate(() => ({ brand: document.querySelectorAll(".t5-watch-brand .spect-live").length, pill: document.querySelectorAll(".t5-pub-st .spect-live").length, all: document.querySelectorAll(".spect-live").length }));
ok(watchInd.brand === 0 && watchInd.pill === 1 && watchInd.all === 1, `S1.7b one live indicator on the watch page: the board's Live pill carries the connection state (${JSON.stringify(watchInd)})`);
await shot(W.pg, "spect_watch_live_390_signature");
const TV = await ctxFor(1280, 720, "coastal");
t0 = Date.now(); await TV.pg.goto(`${base}/#/watch/${org}/${key}`); await TV.pg.waitForSelector(".t5-pub"); const tvRender = Date.now() - t0;
await TV.pg.waitForFunction(() => /Live/.test(document.querySelector(".spect-live")?.textContent || ""), null, { timeout: 8000 }).catch(() => null);
await score(pids[1], 2, 5);
ok(await waitThru(TV.pg, "Ben Okafor", "2"), "S1.8 the 1280 clubhouse-size board updates live too");
ok(await noHScroll(TV.pg), "S1.9 no horizontal overflow at 1280");
await shot(TV.pg, "spect_watch_live_1280_signature", false);
for (const ap of ["apex", "lowpower"]) {
  const X = await ctxFor(390, 844, ap); await X.pg.goto(`${base}/#/watch/${org}/${key}`); await X.pg.waitForSelector(".t5-pub");
  await X.pg.waitForFunction(() => /Live/.test(document.querySelector(".spect-live")?.textContent || ""), null, { timeout: 8000 }).catch(() => null);
  const c2 = await contrast(X.pg, ".spect-live"); ok(c2 != null && c2 >= 4.5, `S1.10 live chip contrast in ${ap} (${c2?.toFixed(2)})`);
  await shot(X.pg, `spect_watch_live_390_${ap}`);
  if (ap === "apex") { const Y = await ctxFor(1280, 720, ap); await Y.pg.goto(`${base}/#/watch/${org}/${key}`); await Y.pg.waitForSelector(".t5-pub"); await sleep(600); await shot(Y.pg, "spect_watch_live_1280_daylight", false); await Y.ctx.close(); }
  await X.ctx.close();
}
await TV.ctx.close();

// ================================================================ S2 hidden page pauses, shown page catches up
console.log("S2 pause when hidden");
await setHidden(W.pg, true);
await sleep(2200);
ok(watchSockets() === 0, "S2.1 the hidden page closed its socket after the grace period");
ok(/Paused/.test(await chip(W.pg)), `S2.2 the chip says Paused (${await chip(W.pg)})`);
const since2 = Date.now();
await score(pids[2], 2, 4);                // Cara scores while the page is hidden
await sleep(2500);
ok(reads(since2, /\/api\/tournament\/watch/) === 0 && connects >= 1 && watchSockets() === 0, "S2.3 nothing is read while hidden");
await shot(W.pg, "spect_watch_paused_390_signature");
await setHidden(W.pg, false);
ok(await thruOf(W.pg, "Cara Silva") === "1", "S2.4a the hidden page did not change");
ok(await waitThru(W.pg, "Cara Silva", "2", 6000) && watchSockets() === 1, "S2.4 showing the page reconnects and catches up");

// ================================================================ S3 dropped connection, offline
console.log("S3 recovery");
for (const s of liveSockets) if (s.path.includes("/watch/")) { try { s.client.terminate(); } catch { /* */ } }
await sleep(300);
ok(/Reconnecting|Connecting/.test(await chip(W.pg)) || watchSockets() === 1, `S3.1 a dropped socket shows Reconnecting, or is already back (${await chip(W.pg)})`);
await shot(W.pg, "spect_watch_reconnecting_390_signature");
await W.pg.waitForFunction(() => /Live/.test(document.querySelector(".spect-live")?.textContent || ""), null, { timeout: 8000 }).catch(() => null);
ok(watchSockets() === 1, "S3.2 it reconnects by itself");
await score(pids[2], 3, 4);
ok(await waitThru(W.pg, "Cara Silva", "3"), "S3.3 and keeps updating");
await W.ctx.setOffline(true);
await W.pg.evaluate(() => window.dispatchEvent(new Event("offline")));
await sleep(500);
ok(/Reconnecting/.test(await chip(W.pg)), `S3.4 offline shows Reconnecting (${await chip(W.pg)})`);
await score(pids[3], 2, 4);
await W.ctx.setOffline(false);
await W.pg.evaluate(() => window.dispatchEvent(new Event("online")));
await W.pg.waitForFunction(() => /Live/.test(document.querySelector(".spect-live")?.textContent || ""), null, { timeout: 8000 }).catch(() => null);
ok(await waitThru(W.pg, "Dev Mehta", "2"), "S3.5 back online it catches up with the score made while offline");
ok(W.errs.length === 0, "S3.6 no page errors: " + W.errs.join(" | "));

// ================================================================ S4 event page, signed-out visitor
console.log("S4 event page");
const E = await ctxFor(390, 844);
t0 = Date.now(); await E.pg.goto(`${base}/#/t/${CODE}`); await E.pg.waitForSelector(".tn-event"); const eventRender = Date.now() - t0;
await E.pg.waitForFunction(() => /Live/.test(document.querySelector(".spect-live")?.textContent || ""), null, { timeout: 8000 }).catch(() => null);
ok(/Live/.test(await chip(E.pg)), `S4.1 the event page is live (${await chip(E.pg)})`);
const since4 = Date.now();
const evBefore = await E.pg.evaluate(() => document.querySelector(".tn-event")?.textContent || "");
await score(pids[1], 3, 6);
const evChanged = await E.pg.waitForFunction((b) => (document.querySelector(".tn-event")?.textContent || "") !== b, evBefore, { timeout: 5000 }).then(() => true).catch(() => false);
ok(evChanged, "S4.2 the event board changes when a score is entered, without a reload");
const evReads = reads(since4, new RegExp(`/api/tournament/${CODE}$`));
ok(evReads === 0, `S4.3 no polling of the event view while live (${evReads})`);
ok(await noHScroll(E.pg), "S4.4 no horizontal overflow");
const evInd = await E.pg.evaluate(() => ({ chips: document.querySelectorAll(".tn-event .spect-live").length, inStatus: document.querySelectorAll(".tn-hero-top .tn-chip-live .spect-live").length, band: document.querySelector(".tn-board-state")?.textContent || "", badges: document.querySelectorAll(".tn-board-state .lv, .tn-board-state [class*=live-status], .tn-board-state [class*=lstatus]").length }));
ok(evInd.chips === 1 && evInd.inStatus === 1 && !/\bLive\b/i.test(evInd.band) && /provisional/.test(evInd.band), `S4.4b one live indicator on the event page: the status chip carries the connection state; the board band says provisional, not live (${JSON.stringify(evInd)})`);
const regCard = await E.pg.evaluate(() => [...document.querySelectorAll(".tn-me h3")].some((h) => /Registration/.test(h.textContent || "")));
ok(!regCard, "S4.4c a visitor during play gets no closed-registration card");
await shot(E.pg, "spect_event_live_390_signature", false);
const E2 = await ctxFor(1280, 900, "apex"); await E2.pg.goto(`${base}/#/t/${CODE}`); await E2.pg.waitForSelector(".tn-event"); await sleep(800); await shot(E2.pg, "spect_event_live_1280_daylight", false); await E2.ctx.close();
ok(E.errs.length === 0, "S4.5 no page errors: " + E.errs.join(" | "));
// premium bar: narrow phones and larger text, every appearance — the live chip stays whole and nothing scrolls sideways
const chipInView = (pg) => pg.evaluate(() => { const c = document.querySelector(".spect-live"); if (!c) return false; const r = c.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.right <= window.innerWidth + 0.5 && c.scrollWidth <= c.clientWidth + 1; });
for (const [w, ap, page, big] of [[320, "lowpower", "event", false], [320, "coastal", "watch", false], [375, "apex", "watch", false], [375, "coastal", "event", false], [390, "coastal", "watch", true], [390, "apex", "event", true]]) {
  const Z = await ctxFor(w, 844, ap);
  if (big) await Z.ctx.addInitScript(() => { document.addEventListener("DOMContentLoaded", () => { document.documentElement.style.zoom = "1.25"; }); }); // type is set in px, so a root font-size has no effect; zoom models a larger system text size
  await Z.pg.goto(page === "watch" ? `${base}/#/watch/${org}/${key}` : `${base}/#/t/${CODE}`); await Z.pg.waitForSelector(page === "watch" ? ".t5-pub" : ".tn-event");
  await Z.pg.waitForFunction(() => /Live/.test(document.querySelector(".spect-live")?.textContent || ""), null, { timeout: 8000 }).catch(() => null);
  const tag = `${page} ${w} ${ap}${big ? " larger text" : ""}`;
  ok(await chipInView(Z.pg), `S4.6 live chip whole and on screen (${tag})`);
  ok(await noHScroll(Z.pg), `S4.7 no horizontal overflow (${tag})`);
  if (page === "event") { const cut = await Z.pg.evaluate(() => [...document.querySelectorAll(".tn-lb .tn-nm")].filter((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1).map((e) => e.textContent)); ok(cut.length === 0, `S4.7b golfer names shown in full, wrapping if needed (${tag}) [${cut.join(", ")}]`); }
  const c3 = await contrast(Z.pg, ".spect-live"); ok(c3 != null && c3 >= 4.5, `S4.8 live chip contrast (${tag}: ${c3?.toFixed(2)})`);
  await shot(Z.pg, `spect_${page}_live_${w}_${ap}${big ? "_largetext" : ""}`, false);
  ok(Z.errs.length === 0, `S4.9 no page errors (${tag}) ${Z.errs.join(" | ")}`);
  await Z.ctx.close();
}

// ================================================================ S5 revoke + finished
console.log("S5 revoke and finish");
await post(`/api/org/${org}/tournament/${CODE}/share`, OWN, { action: "revoke" });
await W.pg.waitForFunction(() => /no longer active/.test(document.body.textContent || ""), null, { timeout: 4000 }).catch(() => null);
ok((await W.pg.evaluate(() => document.body.textContent || "")).includes("no longer active"), "S5.1 an open watch page says the link is no longer active");
// The page closes its socket before it shows the words (useSpectLive, "bye"); this server hears of the closing over the network, a moment later on a busy machine.
for (const t = Date.now(); watchSockets() && Date.now() - t < 3000;) await sleep(20);
ok(watchSockets() === 0, "S5.2 and holds no socket");
const since5 = Date.now(); await sleep(2000);
ok(reads(since5, /\/api\/tournament\/watch/) === 0, "S5.3 and makes no further requests");
await shot(W.pg, "spect_watch_revoked_390_signature");
// finish the event: the event page stops its socket and makes no further requests
const evSocks = () => [...liveSockets].filter((s) => s.path === `/api/tournament/${CODE}/live`).length;
ok(evSocks() === 1, "S5.4 the event page holds one socket while live");
let fin = await adm({ action: "finalize", ncIncomplete: true, reason: "SPECT test close" });
if (!fin.ok) fin = await adm({ action: "cancel", reason: "SPECT test close" });
ok(fin.ok, `S5.5 the event is closed (${fin.status || fin.error})`);
await E.pg.waitForFunction(() => /Official|Final|Cancelled/i.test(document.querySelector(".tn-hero")?.textContent || ""), null, { timeout: 6000 }).catch(() => null);
await sleep(800);
ok(evSocks() === 0, "S5.6 the finished board closes its socket");
ok(!(await chip(E.pg)), "S5.7 and shows no live state");
const since6 = Date.now(); await sleep(2500);
ok(reads(since6, new RegExp(`/api/tournament/${CODE}`)) === 0, "S5.8 a finished board makes no requests");
await shot(E.pg, "spect_event_final_390_signature", false);
await E.ctx.close();

console.log(`\nrender: watch 390 ${watchRender} ms, watch 1280 ${tvRender} ms, event 390 ${eventRender} ms`);
await browser.close(); try { sws.close(); } catch { /* */ } server.close(); await mf.dispose();
console.log(`\n${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
