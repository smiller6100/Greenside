// LOAD9 (Package 9 §4) — running-app gate for loading: real worker (miniflare), the built dist/, a WebSocket proxy that
// can refuse sockets ("no signal") and pass close codes through, and simulated satellite tiles that can be slow,
// failing or stalled. Run: node ux/load9_app_test.mjs   (needs dist/ + worker_bundle.mjs; port LOAD9_PORT, default 8987)
//
//  1 initial launch     Home cold: content, no branded loader flash on a fast load, no route preload on Home
//  2 route splitting    deep links preload their chunk in parallel with the entry (modulepreload in <head> before the
//                       entry ran); a slow chunk shows the branded GsLoading, then the screen with the hand-off
//  3 course map load    the hole map is USABLE (geometry, framed, dock) while tiles are still in flight; built at the
//                       playing view (no throw-away tile wave); no "Loading" header/cards that vanish (CLS)
//  4 unavailable tiles  tile errors and stalls never blank the hole: geometry + dock stay, a small chip says the
//                       satellite view is unavailable, Retry brings it back; scoring works throughout
//  5 Scorecard<->Hole the same map instance (no rebuild), the golfer's pan kept
//  6 missing round      the socket's 4404 says "Round not found" with NO existence GET; a server that refuses the upgrade
//                       (pre-4404) still ends on "Round not found" through the one-time fallback check
//  7 intermittent/reconnect  a cold open with no signal shows the branded loader, then the honest slow state with
//                       Retry; signal back -> the round opens; a queued score reaches the server after a drop
//  8 standalone/offline launch  installed shell: Home and a round reopen offline from the device (no endless loader)
//  9 account switch     Course Management's speculative "last club" is account-scoped and re-verified: another
//                       account never sees the previous account's club; the durable-push skip is per account
// 10 durable push skip  re-opening an unchanged round sends no account push; a new score does
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { deflateSync } from "node:zlib";
import { blockProduction } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
import { evidenceDir } from "./evidence_dir.mjs";
const pw = (await import("playwright").catch(() => import("/opt/npm-tools/node_modules/playwright/index.js"))).default; const { chromium } = pw;
const wsm = await import("ws").catch(() => import("/opt/npm-tools/node_modules/ws/index.js")); const WebSocketServer = wsm.WebSocketServer || wsm.default.WebSocketServer;
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.LOAD9_PORT);
const SHOTS = evidenceDir(ROOT, "load9", "shots"); mkdirSync(SHOTS, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) { PASS++; console.log("  ok  ", m); } else { FAIL++; console.log("  FAIL", m); } };

// ---- a valid 256 px PNG tile ----
function tilePng() { const W = 256, H = 256, raw = Buffer.alloc((W * 3 + 1) * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = y * (W * 3 + 1) + 1 + x * 3; raw[o] = 60 + ((x ^ y) & 15); raw[o + 1] = 92; raw[o + 2] = 56; }
  const crcT = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; }
  const crc = (b) => { let r = 0xffffffff; for (const x of b) r = crcT[(r ^ x) & 0xff] ^ (r >>> 8); return (r ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(W, 0); ih.writeUInt32BE(H, 4); ih[8] = 8; ih[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ih), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]); }
const TILE = tilePng();

// ---- backend + static + WS proxy ----
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".webmanifest": "application/manifest+json" };
let wsMode = "ok"; let ipn = 0; const live = new Set(); const slowAsset = { re: null, ms: 0 };
const apiLog = [];
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
    if (u.pathname.startsWith("/api")) {
      apiLog.push(`${req.method} ${u.pathname}`);
      const c = []; for await (const x of req) c.push(x);
      const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: { ...req.headers, "cf-connecting-ip": `198.51.100.${(++ipn) % 250 + 1}` }, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) });
      res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); });
      res.end(Buffer.from(await r.arrayBuffer())); return;
    }
    if (slowAsset.re && slowAsset.re.test(u.pathname)) await sleep(slowAsset.ms);
    let p = normalize(join(DIST, decodeURIComponent(u.pathname)));
    if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
    res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.setHeader("cache-control", "no-cache"); res.end(readFileSync(p));
  } catch (e) { res.statusCode = 500; res.end(String(e)); }
});
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => {
  if (wsMode === "refuse") { socket.destroy(); return; }   // no signal
  if (wsMode === "http404") { socket.end("HTTP/1.1 404 Not Found\r\ncontent-length: 0\r\n\r\n"); return; }   // a pre-4404 server refusing the upgrade
  wss.handleUpgrade(req, socket, head, async (client) => { live.add(client); client.on("close", () => live.delete(client)); const early = []; let mws = null; client.on("message", (d) => { const s = typeof d === "string" ? d : d.toString(); if (mws) { try { mws.send(s); } catch { /* */ } } else early.push(s); });
    try { apiLog.push(`WS ${req.url.split("?")[0]}`); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": "203.0.113.9" } }); mws = r.webSocket; if (!mws) { client.close(); return; } mws.accept(); mws.addEventListener("message", (e) => { try { client.send(e.data); } catch { /* */ } }); mws.addEventListener("close", (e) => { try { const c = Number(e.code); client.close(c >= 4000 && c < 5000 ? c : 1000, e.reason || undefined); } catch { /* */ } }); for (const s of early.splice(0)) { try { mws.send(s); } catch { /* */ } } client.on("close", () => { try { mws.close(); } catch { /* */ } }); } catch { try { client.close(); } catch { /* */ } } }); });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const authH = (a) => (a ? { "x-account-id": a.accountId || a.id, "x-account-secret": a.secret } : {});
const post = async (p, a, b) => J(await mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${(++ipn) % 250 + 1}`, ...authH(a) }, body: JSON.stringify(b || {}) }));

// ---- seed ----
const PAR = [4, 5, 4, 3, 4, 4, 5, 3, 4, 4, 4, 5, 3, 4, 4, 3, 5, 4];
const HOLES = PAR.map((par, i) => ({ num: i + 1, par, si: i + 1, yards: par === 3 ? 170 : par === 5 ? 520 : 390 }));
const SAM = await post("/api/account/signup", null, { username: "samrivera", password: "secret123", name: "Sam Rivera" });
const ALEX = await post("/api/account/signup", null, { username: "alexkim", password: "secret123", name: "Alex Kim" });
const ORG = (await post("/api/org/create", SAM, { name: "Pinecrest Golf Club" })).orgId;
const LAT0 = 43.17, LNG0 = -88.145, YD_LAT = 111320 * 1.0936133, ydLng = (lat) => YD_LAT * Math.cos(lat * Math.PI / 180);
const offs = (p, b, y) => [p[0] + (y * Math.cos(b * Math.PI / 180)) / YD_LAT, p[1] + (y * Math.sin(b * Math.PI / 180)) / ydLng(p[0])];
const HOLEMAP = { available: true, counts: { holes: 18 }, holes: HOLES.map((h, i) => { const tee = [LAT0 + (i % 6) * 0.009, LNG0 + Math.floor(i / 6) * 0.014], b = (i * 47) % 360, g = offs(tee, b, h.yards - 8); return { ref: h.num, par: h.par, tee, greenC: g, green: [offs(g, b, -14), offs(g, b + 90, 11), offs(g, b, 14), offs(g, b - 90, 11)], line: [tee, g], fairways: [[offs(tee, b, 60), offs(offs(tee, b, 60), b + 90, 20), offs(g, b + 180, 40), offs(offs(g, b + 180, 40), b - 90, 20)]], rough: [], tees: [], hazards: [], teeToGreenYds: h.yards - 8 }; }) };
const PLAYERS = [{ id: "p1", name: "Sam Rivera", hcp: 11 }, { id: "p2", name: "Bo Lee", hcp: 4 }];
const mkRound = async () => post("/api/round", null, { name: "Saturday Group", courseName: "Pinecrest Golf Club", lat: LAT0, lng: LNG0, teeName: "Blue", players: PLAYERS, course: HOLES, formats: { net: true }, handicapMode: "full" });
const acctOf = (a, name) => ({ id: a.accountId, secret: a.secret, name, username: name.toLowerCase().replace(/ /g, "") });

const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
const pageErrors = [];
const until = async (f, ms) => { for (const t = Date.now(); Date.now() - t < ms; ) { if (await f().catch(() => false)) return true; await sleep(60); } return false; };
/** tiles: "ok" | "slow" (1.5 s each) | "fail" (503) | "abort" | "stall" | "far" (only the overview, zoom 15 and out, answers) */
async function page({ w = 390, h = 844, acct = null, round = null, openScore = false, tiles = "ok", sw = false, extra = null } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, serviceWorkers: sw ? "allow" : "block" });
  await blockProduction(ctx); // the production site is never contacted from a test: HTTP and the live-socket fallback (ux/p12_netguard.mjs)
  const T = { mode: tiles, n: 0, far: 0 }, zoomOf = (r) => Number(/tile\/(\d+)\//.exec(r.request().url())?.[1]);
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|nominatim|\/api\/weather|\/api\/geocode/, (r) => r.abort());
  await ctx.route(/\/api\/holemap/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(HOLEMAP) }));
  await ctx.route(/server\.arcgisonline\.com/, async (r) => { if (zoomOf(r) <= 15) T.far++; else T.n++; const m = T.mode; if (m === "stall" || (m === "far" && zoomOf(r) > 15)) return; if (m === "abort") return r.abort("failed"); if (m === "slow") await sleep(1500); else await sleep(30); if (m === "fail") return r.fulfill({ status: 503, body: "no" }).catch(() => {}); return r.fulfill({ status: 200, contentType: "image/png", headers: { "access-control-allow-origin": "*" }, body: TILE }).catch(() => {}); });
  await ctx.addInitScript(([a, rd, os, ex]) => {
    if (sessionStorage.getItem("__l9")) return; sessionStorage.setItem("__l9", "1");
    try { localStorage.clear(); if (a) localStorage.setItem("gs:account", JSON.stringify(a));
      if (rd) { localStorage.setItem(`gs:me:${rd[0]}`, "p1"); localStorage.setItem(`gs:claimed:${rd[0]}`, "1"); localStorage.setItem(`gs:creator:${rd[0]}`, "1"); localStorage.setItem(`gs:admin:${rd[0]}`, rd[1]); if (os) sessionStorage.setItem(`gs:openScore:${rd[0]}`, "1"); }
      if (ex) for (const [k, v] of Object.entries(ex)) localStorage.setItem(k, v);
    } catch { /* */ }
  }, [acct, round, openScore, extra]);
  // record every branded loader that became visible, and every text node ever shown (account-switch leak check)
  await ctx.addInitScript(() => {
    window.__l9 = { gslShown: 0, texts: "" };
    const mo = new MutationObserver(() => { if (document.querySelector(".gsl.on")) window.__l9.gslShown++; window.__l9.texts += " " + (document.body?.innerText || "").slice(0, 4000); if (window.__l9.texts.length > 200000) window.__l9.texts = window.__l9.texts.slice(-100000); });
    addEventListener("DOMContentLoaded", () => mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["class"] }));
  });
  const pg = await ctx.newPage(); pg.setDefaultTimeout(15000);
  pg.on("pageerror", (e) => pageErrors.push(String(e).slice(0, 200)));
  return { ctx, pg, T };
}
const mapInfo = (pg) => pg.evaluate(() => { const host = [...document.querySelectorAll(".maplibregl-map")].find((e) => e.__gsMap && e.getBoundingClientRect().height > 0); if (!host) return null; const m = host.__gsMap; const src = m.getSource("hole"); const f = src && (src._data?.features || src._data?.geojson?.features); return { id: m.__l9id || (m.__l9id = Math.random().toString(36).slice(2)), style: !!(m.style && m.style._loaded), feats: f ? f.length : 0, tilesDone: m.areTilesLoaded(), framing: !!document.querySelector(".glmap-framing"), fail: !!document.querySelector(".glmap-fail"), dock: !!document.querySelector(".glmap-dock") && document.querySelector(".glmap-dock").getBoundingClientRect().height > 0, c: m.getCenter(), z: m.getZoom() }; });
const usable = (pg, t = 15000) => pg.waitForFunction(() => { const host = [...document.querySelectorAll(".maplibregl-map")].find((e) => e.__gsMap && e.getBoundingClientRect().height > 0); if (!host) return false; const m = host.__gsMap; const src = m.getSource("hole"); const f = src && (src._data?.features || src._data?.geojson?.features); return !!(m.style && m.style._loaded) && !!f && f.length > 0 && !document.querySelector(".glmap-framing") && !!document.querySelector(".glmap-dock"); }, null, { timeout: t }).then(() => true).catch(() => false);
const text = (pg) => pg.evaluate(() => document.body.innerText);

console.log("1. initial launch");
{
  const { ctx, pg } = await page({ acct: acctOf(SAM, "Sam Rivera") });
  await pg.goto(base + "/"); await pg.locator(".gs-topbar-btn").first().waitFor();
  await sleep(500);
  ok(!(await pg.locator("#boot").count()), "boot splash replaced by Home");
  ok((await pg.evaluate(() => window.__l9.gslShown)) === 0, "no branded loader flash on a fast Home launch (invisible for the first 150 ms)");
  ok(!(await pg.evaluate(() => [...document.querySelectorAll('link[rel="modulepreload"]')].some((l) => /\/assets\/(Stats|CourseMgmt|Cup|Leagues|Tournament|Profile|HoleMapGL|maplibre)-/.test(l.getAttribute("href") || "")))), "Home preloads no route chunk (only PERF8's idle-time round warm-up, by design)");
  await ctx.close();
}

console.log("2. route splitting + branded route loader");
{
  const { ctx, pg } = await page({ acct: acctOf(SAM, "Sam Rivera") });
  slowAsset.re = /\/assets\/Stats-[^/]+\.js$/; slowAsset.ms = 2200;
  await pg.goto(base + "/#/stats");
  const pre = await pg.evaluate(() => [...document.querySelectorAll('link[rel="modulepreload"]')].map((l) => l.getAttribute("href")));
  ok(pre.some((h) => /\/assets\/Stats-/.test(h)), "a #/stats deep link preloads the Stats chunk from <head> (in parallel with the entry)");
  await pg.locator(".perf8-fb .gsl.on").waitFor({ timeout: 4000 }).catch(() => {});
  ok(await pg.locator(".perf8-fb .gsl.on").isVisible(), "a slow route chunk shows the branded GS2 loader");
  ok(await pg.locator(".perf8-fb .gsl .gsl-mark svg").isVisible(), "the loader uses the GS2 G-mark");
  ok((await pg.locator(".perf8-fb .gsl").getAttribute("role")) === "status", "the loader is a screen-reader status");
  await pg.screenshot({ path: join(SHOTS, "route_loader_390.png") });
  await pg.waitForFunction(() => !document.querySelector(".perf8-fb"), null, { timeout: 8000 }).catch(() => {});
  const handed = await pg.evaluate(() => document.documentElement.classList.contains("gsl-reveal"));
  ok(!(await pg.locator(".perf8-fb").count()), "the Stats screen replaces the loader");
  ok(handed, "a loader that was seen hands off with the reveal transition");
  slowAsset.re = null;
  // reduced motion: no animation on the mark, no reveal
  const rm = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce", serviceWorkers: "block" });
  await blockProduction(rm); // the production site is never contacted from a test: HTTP and the live-socket fallback (ux/p12_netguard.mjs)
  await rm.addInitScript((a) => { if (!sessionStorage.getItem("x")) { sessionStorage.setItem("x", "1"); localStorage.setItem("gs:account", JSON.stringify(a)); } }, acctOf(SAM, "Sam Rivera"));
  const rp = await rm.newPage(); slowAsset.re = /\/assets\/Profile-[^/]+\.js$/; slowAsset.ms = 1500;
  await rp.goto(base + "/#/profile"); await rp.locator(".perf8-fb .gsl.on").waitFor({ timeout: 4000 }).catch(() => {});
  const anim = await rp.evaluate(() => { const g = document.querySelector(".gsl-g"); return g ? getComputedStyle(g).animationName : "missing"; });
  ok(anim === "none", `prefers-reduced-motion: the mark is static (animation ${anim})`);
  slowAsset.re = null; await rm.close();
  await ctx.close();
}

console.log("3. course map load (slow tiles)");
const R1 = await mkRound();
{
  const { ctx, pg, T } = await page({ acct: acctOf(SAM, "Sam Rivera"), round: [R1.code, R1.adminToken], openScore: true, tiles: "slow" });
  await ctx.addInitScript(() => { window.__l9cls = 0; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__l9cls += e.value; }).observe({ type: "layout-shift", buffered: true }); } catch { /* */ } });
  await pg.goto(base + `/#/r/${R1.code}`);
  const pre = await pg.evaluate(() => [...document.querySelectorAll('link[rel="modulepreload"]')].map((l) => [l.getAttribute("href"), l.getAttribute("fetchpriority")]));
  ok(pre.some(([h]) => /\/assets\/Round-/.test(h)), "a round deep link preloads the Round chunk");
  ok(pre.some(([h, p]) => /\/assets\/(HoleMapGL|maplibre)/.test(h) && p === "low"), "…and the hole map's chunks at LOW priority");
  const u = await usable(pg, 15000);
  const mi = await mapInfo(pg);
  ok(u, "the hole map becomes usable (style, geometry, framed, dock)");
  ok(mi && !mi.tilesDone, "…while satellite tiles are still arriving (usable no longer waits for imagery)");
  ok(mi && mi.feats > 0, `hole geometry drawn before the imagery (${mi && mi.feats} features)`);
  ok(mi && mi.z > 16, `the map was built at the playing view (zoom ${mi && mi.z.toFixed(1)}), not a throw-away 15.5 start`);
  ok(await pg.evaluate(() => { const l = [...document.querySelectorAll(".maplibregl-map")].find((e) => e.__gsMap)?.__gsMap; return !!l && !!l.getLayer("gsl-bg"); }), "a plain background layer sits under the imagery");
  await pg.screenshot({ path: join(SHOTS, "hole_usable_tiles_arriving_390.png") });
  await pg.waitForFunction(() => { const m = [...document.querySelectorAll(".maplibregl-map")].find((e) => e.__gsMap)?.__gsMap; return m && m.loaded() && m.areTilesLoaded(); }, null, { timeout: 30000 }).catch(() => {});
  ok(T.n > 0 && T.n <= 16, `sharp tiles requested for one view only (${T.n})`); ok(T.far > 0 && T.far <= 4, `and at most four of the overview under it (${T.far})`);
  ok(!(await pg.locator(".holehead").isVisible().catch(() => false)), "no diagram header flashed in satellite view");
  const cls = await pg.evaluate(() => window.__l9cls);
  ok(cls < 0.03, `round open layout shift ${cls.toFixed(3)} (< 0.03; PERF8 measured ~0.08)`);
  ok(!(await pg.locator(".gsl-imgchip").isVisible().catch(() => false)), "no imagery chip once the tiles are in");
  // 5. Scorecard <-> Hole keeps the same map + pan
  const box = await pg.locator(".maplibregl-canvas").first().boundingBox();
  await pg.mouse.move(box.x + box.width / 2, box.y + box.height / 3); await pg.mouse.down(); await pg.mouse.move(box.x + box.width / 2 + 70, box.y + box.height / 3 + 40, { steps: 6 }); await pg.mouse.up(); await sleep(500);
  const m0 = await mapInfo(pg);
  await pg.locator("nav.tabs button").nth(1).click(); await sleep(400);
  ok(await pg.locator(".scard").isVisible(), "the Scorecard shows");
  ok(!(await pg.locator(".glmap").isVisible()), "the parked map is not visible under the Scorecard");
  await pg.locator("nav.tabs button").nth(2).click();
  const back = await usable(pg, 5000); const m1 = await mapInfo(pg);
  ok(back && m0 && m1 && m0.id === m1.id, "Hole again: the SAME map instance (no rebuild)");
  ok(m0 && m1 && Math.abs(m0.c.lng - m1.c.lng) < 1e-7 && Math.abs(m0.c.lat - m1.c.lat) < 1e-7, "…and the golfer's pan is kept");
  await ctx.close();
}
{
  // A round opened on the Scorecard (no gs:openScore): the hole map is downloaded at idle, low priority, never evaluated.
  const { ctx, pg } = await page({ acct: acctOf(SAM, "Sam Rivera"), round: [R1.code, R1.adminToken] });
  await pg.goto(base + `/#/r/${R1.code}`);
  const boot = await pg.evaluate(() => [...document.querySelectorAll('link[rel="modulepreload"]')].map((l) => l.getAttribute("href")));
  ok(!boot.some((h) => /\/assets\/(HoleMapGL|maplibre)/.test(h)), "Scorecard-first round open: no hole-map preload competing with it at boot");
  await pg.waitForSelector(".scard", { timeout: 15000 });
  await pg.waitForFunction(() => [...document.querySelectorAll('link[rel="modulepreload"]')].some((l) => /\/assets\/maplibre/.test(l.getAttribute("href") || "") && l.getAttribute("fetchpriority") === "low"), null, { timeout: 8000 }).catch(() => {});
  const idle = await pg.evaluate(() => [...document.querySelectorAll('link[rel="modulepreload"]')].filter((l) => /\/assets\/(HoleMapGL|maplibre)/.test(l.getAttribute("href") || "")).map((l) => l.getAttribute("fetchpriority")));
  ok(idle.length > 0 && idle.every((p) => p === "low"), `…its code is downloaded at idle time, low priority (${JSON.stringify(idle)})`);
  ok(await pg.evaluate(() => !document.querySelector(".maplibregl-map")), "…and no map is built under the Scorecard");
  await ctx.close();
}

{ // the sharp tiles have not come yet: the overview is the picture, on this hole and at once on the next
  const { ctx, pg, T } = await page({ acct: acctOf(SAM, "Sam Rivera"), round: [R1.code, R1.adminToken], openScore: true, tiles: "far" }); await pg.goto(base + `/#/r/${R1.code}`); ok(await usable(pg, 12000), "sharp tiles still on their way: the hole is usable");
  const pic = () => pg.evaluate(() => { const m = [...document.querySelectorAll(".maplibregl-map")].find((e) => e.__gsMap).__gsMap; const c = m.style.sourceCaches, st = (id) => Object.values(c[id]?._tiles || {}).filter((t) => t.state === "loaded").length; return { far: st("esri-far"), whole: !!m.getSource("esri-far") && m.isSourceLoaded("esri-far"), sharp: st("esri"), credit: /Esri/.test(document.querySelector(".glmap-attrib")?.textContent || ""), order: m.getStyle().layers.map((l) => l.id).filter((x) => /^(esri|gsl)/.test(x)) }; });
  await until(async () => (await pic()).credit, 5000); const a = await pic(); ok(a.far > 0 && a.whole && a.sharp === 0 && a.credit, `the overview fills the view and is credited (${JSON.stringify(a)})`); ok(JSON.stringify(a.order) === '["gsl-bg","esri-far","esri"]', "it lies under the sharp picture");
  const n = T.far; await pg.locator(".gm-navbtn[aria-label='next hole']").first().click(); await sleep(250); const b = await pic(); ok(b.whole && b.credit, `the next hole has its picture a quarter second after the tap (${T.far - n} more overview tiles)`);
  T.mode = "ok"; await pg.locator(".gm-navbtn[aria-label='next hole']").first().click(); ok(await until(async () => (await pic()).sharp > 0, 8000), "and the sharp picture takes over when it comes"); await ctx.close(); }

console.log("4. unavailable tiles");
for (const mode of ["fail", "abort", "stall"]) {
  const { ctx, pg, T } = await page({ acct: acctOf(SAM, "Sam Rivera"), round: [R1.code, R1.adminToken], openScore: true, tiles: mode });
  await pg.goto(base + `/#/r/${R1.code}`);
  ok(await usable(pg, 12000), `${mode}: the hole stays usable (geometry + dock) without imagery`);
  if (mode === "stall") await sleep(9000); else await sleep(1500);
  const mi = await mapInfo(pg);
  ok(mi && !mi.fail && !mi.framing, `${mode}: no full-map failure cover`);
  const chip = await pg.locator(".gsl-imgchip").textContent().catch(() => "");
  ok(mode === "stall" ? /loading/i.test(chip) : /unavailable/i.test(chip), `${mode}: the imagery chip says so ("${chip}")`);
  if (mode === "fail") {
    await pg.screenshot({ path: join(SHOTS, "hole_imagery_unavailable_390.png") });
    const num = pg.locator(".glmap-dock .gdk-num").first(); const before = (await num.textContent().catch(() => "")) || "";
    await pg.locator(".glmap-dock button[aria-label='score up']").first().click().catch(() => {}); await sleep(600);
    const after = (await num.textContent().catch(() => "")) || "";
    ok(after !== before, `fail: scoring still works on the dock (${before.trim() || "–"} -> ${after.trim()})`);
    const rb = pg.locator(".gsl-imgchip button");
    const tb = await rb.boundingBox().catch(() => null);
    ok(!!tb && tb.width >= 44 && tb.height >= 44, "Retry is a 44 px target");
    T.mode = "ok"; await rb.click().catch(() => {});
    await pg.waitForFunction(() => !document.querySelector(".gsl-imgchip"), null, { timeout: 8000 }).catch(() => {});
    ok(!(await pg.locator(".gsl-imgchip").count()), "Retry with the imagery back: the chip clears");
  }
  await ctx.close();
}

console.log("6. missing round");
{
  apiLog.length = 0;
  const { ctx, pg } = await page({});
  await pg.goto(base + "/#/r/ZZZZ9"); await pg.getByText("Round not found").waitFor({ timeout: 8000 }).catch(() => {});
  ok(await pg.getByText("Round not found").isVisible(), "a missing round says so (socket 4404)");
  ok(!apiLog.some((x) => /^GET \/api\/round\/ZZZZ9$/.test(x)), "…with no separate existence GET before the socket");
  await ctx.close();
  wsMode = "http404"; apiLog.length = 0;
  const b = await page({});
  await b.pg.goto(base + "/#/r/ZZZZ8"); await b.pg.getByText("Round not found").waitFor({ timeout: 10000 }).catch(() => {});
  ok(await b.pg.getByText("Round not found").isVisible(), "a server without 4404 (upgrade refused): the one-time fallback check still ends on Round not found");
  ok(apiLog.filter((x) => /^GET \/api\/round\/ZZZZ8$/.test(x)).length === 1, "…the fallback existence check ran exactly once");
  wsMode = "ok"; await b.ctx.close();
}

console.log("7. intermittent network / reconnect");
{
  const R2 = await mkRound();
  wsMode = "refuse";
  const { ctx, pg } = await page({ acct: acctOf(SAM, "Sam Rivera"), round: [R2.code, R2.adminToken] });
  await pg.goto(base + `/#/r/${R2.code}`);
  await pg.locator(".gsl.on").waitFor({ timeout: 4000 }).catch(() => {});
  ok(await pg.locator(".gsl.on .gsl-label").isVisible(), "no signal, nothing cached: the branded 'Opening round' loader");
  await pg.screenshot({ path: join(SHOTS, "round_opening_390.png") });
  await pg.getByText("This is taking longer than usual").waitFor({ timeout: 15000 }).catch(() => {});
  ok(await pg.getByText("This is taking longer than usual").isVisible(), "after 12 s: an honest slow state");
  ok(await pg.locator(".gsl-acts button.primary").isVisible() && await pg.locator(".gsl-acts .ghostbtn").isVisible(), "…with Retry and Home");
  await pg.screenshot({ path: join(SHOTS, "round_slow_state_390.png") });
  await ctx.setOffline(true); await sleep(300);
  ok(await pg.getByText("You're offline").isVisible(), "offline: the loader says so plainly");
  await pg.screenshot({ path: join(SHOTS, "round_offline_state_390.png") });
  await ctx.setOffline(false); wsMode = "ok";
  await pg.locator(".gsl-acts button.primary").click().catch(() => {});
  await pg.locator("nav.tabs").waitFor({ timeout: 12000 }).catch(() => {});
  ok(await pg.locator("nav.tabs").isVisible(), "signal back + Retry: the round opens");
  // a drop mid-round: score queued, then delivered
  await pg.locator("nav.tabs button").nth(2).click(); await usable(pg, 10000);
  const toolsBefore = await pg.evaluate(() => document.querySelector(".oc-head .topbar-right").getBoundingClientRect().right);
  wsMode = "refuse"; for (const c of live) { try { c.terminate(); } catch { /* */ } }
  await sleep(800);
  await pg.locator(".glmap-dock button[aria-label='score up']").first().click().catch(() => {}); await sleep(500);
  ok(/offline|Saving|unsynced/i.test(await pg.locator(".oc-head .live").textContent({ timeout: 6000 }).catch(() => "")), "dropped: the score is held on the device (sync pill says so)");
  wsMode = "ok";
  await pg.waitForFunction(() => document.querySelector(".oc-head .topbar")?.dataset.sync === "live", null, { timeout: 15000 }).catch(() => {});
  ok(await pg.locator(".oc-head .topbar").getAttribute("data-sync") === "live" && await pg.locator(".oc-head .live").count() === 0, "reconnected: the queue drained, and there is nothing left to say");
  const st = await J(await mf.dispatchFetch(`${base}/api/round/${R2.code}`));
  ok(st.scores && st.scores.p1 && st.scores.p1[1] != null, "the score reached the server");
  // P16 B-2: there is no label while the round is in order, so the header must not move when one comes or goes
  const tools = await pg.evaluate(() => document.querySelector(".oc-head .topbar-right").getBoundingClientRect().right);
  ok(Math.abs(tools - toolsBefore) < 1, `Share, Chat and Settings stay where they are when a status comes and goes (${Math.round(toolsBefore)} to ${Math.round(tools)})`);
  await ctx.close();
}

console.log("8. installed / standalone launch, offline");
{
  const R3 = await mkRound();
  const { ctx, pg } = await page({ acct: acctOf(SAM, "Sam Rivera"), round: [R3.code, R3.adminToken], openScore: true, sw: true });
  await pg.goto(base + "/"); await pg.evaluate(() => navigator.serviceWorker.ready.then(() => true)).catch(() => {});
  // the installed app: reload so the worker controls the page and caches what it serves (as after a first visit)
  await pg.reload(); await pg.locator(".gs-topbar-btn").first().waitFor({ timeout: 10000 }).catch(() => {});
  await pg.evaluate((c) => { sessionStorage.setItem(`gs:openScore:${c}`, "1"); location.hash = `#/r/${c}`; }, R3.code); await pg.reload(); await usable(pg, 15000); await sleep(800);
  await pg.evaluate(() => { location.hash = "#/"; }); await sleep(600);
  await ctx.setOffline(true);
  await pg.reload().catch(() => {}); await pg.locator(".gs-topbar-btn").first().waitFor({ timeout: 10000 }).catch(() => {});
  ok(await pg.locator(".gs-topbar-btn").first().isVisible(), "offline relaunch (installed shell): Home opens");
  await pg.evaluate((c) => { location.hash = `#/r/${c}`; }, R3.code); await pg.reload().catch(() => {}); await pg.locator("nav.tabs").waitFor({ timeout: 10000 }).catch(() => {});
  ok(await pg.locator("nav.tabs").isVisible(), "offline relaunch of a round: it opens from the device (no endless loader)");
  ok(!(await pg.locator(".gsl.on:not(.gsl-inline)").count()), "…no full-screen loader stuck on screen");
  await ctx.close();
}

console.log("9. account switch");
{
  // Sam opens Course Management: his club is remembered for HIS account
  const s = await page({ acct: acctOf(SAM, "Sam Rivera") });
  await s.pg.goto(base + "/#/org"); await s.pg.locator(".cm-hero .cm-tag.role:not(:empty)").waitFor({ timeout: 10000 }).catch(() => {});
  ok(await s.pg.getByText("Pinecrest Golf Club").first().isVisible(), "Sam's Course Management opens his club");
  const k = await s.pg.evaluate((id) => localStorage.getItem(`gs:cm:lastOrg:${id}`), SAM.accountId);
  ok(k === ORG, "the last-opened club is stored under Sam's account id");
  // the same device switches to Alex; plant Sam's club under Alex's key too (stale / forged)
  apiLog.length = 0;
  const a = await page({ acct: acctOf(ALEX, "Alex Kim"), extra: { [`gs:cm:lastOrg:${SAM.accountId}`]: ORG, [`gs:cm:lastOrg:${ALEX.accountId}`]: ORG } });
  await a.pg.goto(base + "/#/org"); await a.pg.getByText("not in a course organization").waitFor({ timeout: 10000 }).catch(() => {});
  await sleep(600);
  ok(await a.pg.getByText("not in a course organization").isVisible(), "Alex (not a member) lands on the no-club state");
  const seen = await a.pg.evaluate(() => window.__l9.texts);
  ok(!/Pinecrest Golf Club/.test(seen), "Sam's club name never appeared for Alex (not even transiently)");
  ok(!(await a.pg.evaluate((id) => localStorage.getItem(`gs:cm:lastOrg:${id}`), ALEX.accountId)), "the forged speculative club is dropped from Alex's key");
  await s.ctx.close(); await a.ctx.close();
}

console.log("10. durable push skip");
{
  const R4 = await mkRound();
  apiLog.length = 0;
  const { ctx, pg } = await page({ acct: acctOf(SAM, "Sam Rivera"), round: [R4.code, R4.adminToken] });
  await pg.goto(base + `/#/r/${R4.code}`); await pg.locator("nav.tabs").waitFor(); await sleep(1500);
  const n1 = apiLog.filter((x) => x === "PUT /api/account/round").length;
  ok(n1 === 1, `first open pushes the round to the account (${n1})`);
  ok(!!(await pg.evaluate(([id, c]) => localStorage.getItem(`gs:pushsig:${id}:${c}`), [SAM.accountId, R4.code])), "the confirmed push is recorded for this account");
  apiLog.length = 0; await pg.reload(); await pg.locator("nav.tabs").waitFor(); await sleep(1500);
  ok(apiLog.filter((x) => x === "PUT /api/account/round").length === 0, "re-open of the unchanged round: no push (durability established)");
  await pg.locator("nav.tabs button").nth(2).click(); await usable(pg, 10000);
  await pg.locator(".glmap-dock button[aria-label='score up']").first().click().catch(() => {}); await sleep(1500);
  ok(apiLog.filter((x) => x === "PUT /api/account/round").length >= 1, "a new score pushes again");
  await ctx.close();
  // another account on the same device: its own signature key, so it pushes
  apiLog.length = 0;
  const b = await page({ acct: acctOf(ALEX, "Alex Kim"), round: [R4.code, R4.adminToken], extra: { [`gs:pushsig:${SAM.accountId}:${R4.code}`]: "x" } });
  await b.pg.goto(base + `/#/r/${R4.code}`); await b.pg.locator("nav.tabs").waitFor(); await sleep(1500);
  ok(apiLog.filter((x) => x === "PUT /api/account/round").length === 1, "another account pushes under its own signature (never skipped on Sam's)");
  await b.ctx.close();
}

ok(pageErrors.length === 0, `no page errors${pageErrors.length ? ": " + pageErrors.slice(0, 3).join(" | ") : ""}`);
await browser.close(); server.close(); await mf.dispose();
console.log(`\nload9_app_test: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
