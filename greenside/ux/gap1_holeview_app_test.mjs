// GAP 1(a) — the golfer's hole view under failing, slow and absent satellite imagery, and with no WebGL at all.
// Real worker (miniflare), the built dist/, simulated tiles. Run: node ux/gap1_holeview_app_test.mjs
// (needs dist/ + worker_bundle.mjs; port GAP1_PORT, default 18991). Production is never contacted (blockProduction).
//
//  1 imagery lost mid-round   tiles arrive on hole 1, then every request fails: the next hole still draws its geometry
//                             and says the satellite view is unavailable (it used to say nothing); Retry brings it back
//  2 imagery absent           404 tiles: the same honest state; the attribution credits no imagery that is not on screen
//  3 imagery slow             held tiles: "loading" first, the slow chip after 8 s, clears when the tiles arrive
//  4 no WebGL                 the map cannot be built: the hole is drawn as a plain outline, scoring works, hole changes work
//  5 WebGL context lost       the same plain outline with Retry; restoring the context returns the map
//  6 the score row          on 375 and 390 px phones, par 4 and par 3: no label is cut short or drawn over a button
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { evidenceDir } from "./evidence_dir.mjs";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { deflateSync } from "node:zlib";
import { blockProduction } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
const pw = (await import("playwright").catch(() => import("/opt/npm-tools/node_modules/playwright/index.js"))).default; const { chromium } = pw;
const wsm = await import("ws").catch(() => import("/opt/npm-tools/node_modules/ws/index.js")); const WebSocketServer = wsm.WebSocketServer || wsm.default.WebSocketServer;
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.GAP1_PORT);
const SHOTS = evidenceDir(ROOT, "p12", "final"); mkdirSync(SHOTS, { recursive: true });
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
/** tiles: "ok" | "hold" (held until the mode changes) | "fail" (503) | "absent" (404) | "abort" */
async function page({ w = 390, h = 844, acct = null, round = null, openScore = false, tiles = "ok", sw = false, extra = null, noGl = false, dark = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, serviceWorkers: sw ? "allow" : "block" });
  await blockProduction(ctx); // the production site is never contacted from a test: HTTP and the live-socket fallback (ux/p12_netguard.mjs)
  const T = { mode: tiles, n: 0 }; if (dark) extra = { ...(extra || {}), "gs:appearance": "apex" };
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|nominatim|\/api\/weather|\/api\/geocode/, (r) => r.abort());
  await ctx.route(/\/api\/holemap/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(HOLEMAP) }));
  await ctx.route(/server\.arcgisonline\.com/, async (r) => { T.n++; let m = T.mode; if (m === "hold") { while (T.mode === "hold") await sleep(100); m = T.mode; } if (m === "abort") return r.abort("failed"); await sleep(30); if (m === "fail") return r.fulfill({ status: 503, body: "no" }).catch(() => {}); if (m === "absent") return r.fulfill({ status: 404, body: "" }).catch(() => {}); return r.fulfill({ status: 200, contentType: "image/png", headers: { "access-control-allow-origin": "*" }, body: TILE }).catch(() => {}); });
  if (noGl) await ctx.addInitScript(() => { const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...a) { return /webgl/i.test(String(t)) ? null : g.call(this, t, ...a); }; });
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

const st = (pg) => pg.evaluate(() => { const g = [...document.querySelectorAll(".glmap")].find((e) => e.getBoundingClientRect().height > 0); if (!g) return null; const a = g.querySelector(".glmap-attrib"); const pl = g.querySelector(".glmap-plain"); const chip = g.querySelector(".gsl-imgchip");
  return { img: g.getAttribute("data-img"), gl: g.getAttribute("data-gl"), chip: chip ? chip.textContent : "", attrib: a ? a.textContent : "", fail: !!g.querySelector(".glmap-fail"),
    plain: pl ? { line: (pl.querySelector(".pl-center")?.getAttribute("points") || ""), green: pl.querySelectorAll(".pl-green").length, fairway: pl.querySelectorAll(".pl-fairway").length, tee: pl.querySelectorAll(".pl-teept").length, box: (() => { const r = pl.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })() } : null,
    hole: (g.querySelector(".gm-hn b")?.textContent || "").trim(), dist: [...g.querySelectorAll(".gp-dist .dist-row b")].map((b) => b.textContent.trim()) }; });
const waitImg = (pg, v, t = 12000) => pg.waitForFunction((x) => [...document.querySelectorAll(".glmap")].some((e) => e.getBoundingClientRect().height > 0 && e.getAttribute("data-img") === x), v, { timeout: t }).then(() => true).catch(() => false);
const scoreUp = async (pg) => { const num = pg.locator(".glmap-dock .gdk-num b").first(); const before = ((await num.textContent().catch(() => "")) || "").trim(); await pg.locator(".glmap-dock button[aria-label='score up']").first().click(); await sleep(500); return [before, ((await num.textContent().catch(() => "")) || "").trim()]; };
const open = async (opt) => { const R = await mkRound(); const x = await page({ acct: acctOf(SAM, "Sam Rivera"), round: [R.code, R.adminToken], openScore: true, ...opt }); await x.pg.goto(base + `/#/r/${R.code}`); return { ...x, R }; };
const serverScore = async (R, hole) => { const r = await J(await mf.dispatchFetch(base + `/api/round/${R.code}`)); const s = r.scores || r.round?.scores || {}; return (s.p1 || {})[hole] ?? (s.p1 || {})[String(hole)] ?? null; };

console.log("1. imagery lost mid-round");
{
  const { ctx, pg, T, R } = await open({ tiles: "ok" });
  ok(await usable(pg), "hole 1 opens usable");
  ok(await waitImg(pg, "ok"), "hole 1: imagery state is ok once the tiles are in");
  let s = await st(pg);
  ok(s.chip === "" && /Esri/.test(s.attrib), `hole 1: no chip, imagery credited ("${s.attrib}")`);
  T.mode = "fail"; const n0 = T.n;
  await pg.locator(".glmap-top button[aria-label='next hole']").click();
  ok(await waitImg(pg, "unavailable"), "hole 2 with every tile failing: imagery state is unavailable");
  s = await st(pg); const mi = await mapInfo(pg);
  ok(T.n > n0, `hole 2 asked for new tiles (${T.n - n0})`);
  ok(s.hole === "2" && mi.feats >= 3 && !mi.fail, `hole 2 geometry is still drawn (${mi.feats} features), no full cover`);
  ok(s.chip.startsWith("Satellite view unavailable"), `the chip says so ("${s.chip}")`);
  ok(s.dist.length === 3 && s.dist.every((d) => /^\d+$/.test(d)), `distances still shown from the geometry (${s.dist.join("/")})`);
  const [b, a] = await scoreUp(pg);
  ok(b !== a && /^\d+$/.test(a), `scoring works without imagery (${b || "-"} -> ${a})`);
  ok(String(await serverScore(R, 2)) === a, `…and the server holds that score for hole 2 (${a})`);
  await pg.screenshot({ path: join(SHOTS, "gap1_holeview_imagery_lost_390.png") });
  T.mode = "ok"; await pg.locator(".gsl-imgchip button").click();
  ok(await waitImg(pg, "ok"), "Retry with imagery back: state returns to ok");
  s = await st(pg); ok(s.chip === "" && /Esri/.test(s.attrib), "…chip gone, imagery credited again");
  await ctx.close();
}

console.log("2. imagery absent (404)");
for (const [w, h, dark] of [[390, 844, false], [1280, 800, false], [390, 844, true]]) {
  const { ctx, pg } = await open({ tiles: "absent", w, h, dark });
  ok(await usable(pg), `${w}${dark ? " dark" : ""}: the hole is usable with no imagery at all`);
  ok(await waitImg(pg, "unavailable"), `${w}${dark ? " dark" : ""}: imagery state is unavailable`);
  const s = await st(pg), mi = await mapInfo(pg);
  ok(mi.feats >= 3 && !mi.fail && !mi.framing, `${w}: geometry drawn on the plain background (${mi.feats} features)`);
  ok(s.chip.startsWith("Satellite view unavailable"), `${w}: chip "${s.chip}"`);
  ok(!/Esri|Imagery/.test(s.attrib) && /OpenStreetMap/.test(s.attrib), `${w}: no imagery is credited while none is on screen ("${s.attrib}")`);
  const rb = await pg.locator(".gsl-imgchip button").boundingBox();
  ok(rb && rb.width >= 44 && rb.height >= 44, `${w}: Retry is a 44 px target`);
  const over = await pg.evaluate(() => { const c = document.querySelector(".gsl-imgchip").getBoundingClientRect(); return [".glmap-dock", ".glmap-top", ".glmap-panel", ".glmap-tot", ".glmap-attrib"].filter((q) => { const e = [...document.querySelectorAll(q)].find((x) => x.getBoundingClientRect().height > 0); if (!e) return false; const r = e.getBoundingClientRect(); return !(c.right <= r.left || c.left >= r.right || c.bottom <= r.top || c.top >= r.bottom); }); });
  ok(over.length === 0, `${w}: the chip overlaps no control (${over.join(",") || "none"})`);
  ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${w}: no sideways scroll`);
  await pg.screenshot({ path: join(SHOTS, `gap1_holeview_imagery_absent_${w}${dark ? "_dark" : ""}.png`) });
  await ctx.close();
}

console.log("3. imagery slow");
{
  const { ctx, pg, T } = await open({ tiles: "hold" });
  ok(await usable(pg), "the hole is usable while every tile is still in flight");
  let s = await st(pg);
  ok(s.img === "loading" && s.chip === "", `first seconds: state loading, no chip yet (${s.img})`);
  ok(!/Esri|Imagery/.test(s.attrib), "no imagery credited before any has arrived");
  ok(await waitImg(pg, "slow", 12000), "after 8 s still waiting: state slow");
  s = await st(pg); ok(s.chip === "Satellite view loading…", `the chip says it is loading ("${s.chip}")`);
  const [b, a] = await scoreUp(pg); ok(b !== a, `scoring works while imagery is slow (${b || "-"} -> ${a})`);
  T.mode = "ok";
  ok(await waitImg(pg, "ok", 12000), "tiles arrive: state ok");
  s = await st(pg); ok(s.chip === "" && /Esri/.test(s.attrib), "…chip gone, imagery credited");
  await ctx.close();
}

console.log("4. no WebGL");
for (const [w, h] of [[390, 844], [1280, 800]]) {
  const e0 = pageErrors.length;
  const { ctx, pg, T, R } = await open({ tiles: "ok", noGl: true, w, h });
  await pg.locator(".glmap-plain").first().waitFor({ timeout: 15000 }).catch(() => {});
  let s = await st(pg);
  ok(!!s && s.gl === "none", `${w}: the hole view reports that the map cannot be drawn (data-gl=${s && s.gl})`);
  ok(!!s && !!s.plain && s.plain.line.split(" ").length >= 2 && s.plain.green === 1 && s.plain.fairway === 1 && s.plain.tee === 1, `${w}: the hole is drawn as a plain outline (centre line, green, fairway, tee)`);
  ok(!!s && !!s.plain && s.plain.box[0] >= 200 && s.plain.box[1] >= 200, `${w}: the outline has real size (${s && s.plain && s.plain.box.join("x")})`);
  ok(await pg.locator(".glmap-fail").getByText("Satellite map unavailable on this device").isVisible(), `${w}: it says why`);
  ok(pageErrors.length === e0, `${w}: no uncaught error (${pageErrors.slice(e0).join(" | ") || "none"})`);
  ok(T.n === 0, `${w}: no tile is requested for a map that cannot draw (${T.n})`);
  ok(!!s && s.dist.length === 3 && s.dist.every((d) => /^\d+$/.test(d)), `${w}: distances shown (${s && s.dist.join("/")})`);
  const [b, a] = await scoreUp(pg);
  ok(b !== a && String(await serverScore(R, 1)) === a, `${w}: scoring works and reaches the server (${b || "-"} -> ${a})`);
  const l1 = s.plain.line;
  await pg.screenshot({ path: join(SHOTS, `gap1_holeview_nowebgl_${w}.png`) });
  await pg.locator(".glmap-top button[aria-label='next hole']").click(); await sleep(400);
  s = await st(pg);
  ok(s.hole === "2" && !!s.plain && s.plain.line !== l1 && s.plain.green === 1, `${w}: the next hole draws its own outline`);
  ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${w}: no sideways scroll`);
  await ctx.close();
}

console.log("5. WebGL context lost");
{
  const { ctx, pg } = await open({ tiles: "ok" });
  ok(await usable(pg), "the hole opens on the map");
  let s = await st(pg); ok(s.gl === "ok" && !s.plain, "map drawing: no plain outline");
  await pg.evaluate(() => { const m = [...document.querySelectorAll(".maplibregl-map")].find((e) => e.__gsMap).__gsMap; const c = m.getCanvas(); const gl = c.getContext("webgl2") || c.getContext("webgl"); window.__lose = gl.getExtension("WEBGL_lose_context"); window.__lose.loseContext(); });
  await pg.locator(".glmap-plain").first().waitFor({ timeout: 5000 }).catch(() => {});
  s = await st(pg);
  ok(s.gl === "lost" && !!s.plain && s.plain.green === 1 && s.plain.line.split(" ").length >= 2, "context lost: the hole is still drawn, as a plain outline");
  ok(await pg.locator(".glmap-fail button", { hasText: "Retry" }).isVisible(), "…with Retry");
  const [b, a] = await scoreUp(pg); ok(b !== a, `…and scoring works (${b || "-"} -> ${a})`);
  await pg.evaluate(() => window.__lose.restoreContext());
  await pg.waitForFunction(() => !document.querySelector(".glmap-plain"), null, { timeout: 8000 }).catch(() => {});
  s = await st(pg); ok(s.gl === "ok" && !s.plain && !s.fail, "context restored: the map is back");
  await ctx.close();
}

console.log("6. the score row on 375 and 390 px phones");
for (const w of [375, 390]) {
  const { ctx, pg } = await open({ w, tiles: "ok" }); await usable(pg);
  for (const par of [4, 3]) {
    if (par === 3) { for (let i = 0; i < 3; i++) { await pg.locator('.glmap-top button[aria-label*="ext"]').click(); await sleep(250); } await pg.locator('.gdk-num[aria-label="record par 3"]').waitFor(); await sleep(400); }
    const bad = await pg.evaluate(() => { const out = [], dock = document.querySelector(".glmap-dock"), btn = [...dock.querySelectorAll("button")].map((b) => b.getBoundingClientRect()); if (!dock.querySelector(".gdk-putts")) out.push("no putts row");
      for (const e of dock.querySelectorAll(".gdk-lbl")) { const r = e.getBoundingClientRect(); if (r.width < 2) continue; if (e.scrollWidth > e.clientWidth) out.push(`${e.textContent} cut to ${e.clientWidth} of ${e.scrollWidth}`); if (btn.some((b) => r.left < b.right - 2 && b.left < r.right - 2 && r.top < b.bottom && b.top < r.bottom)) out.push(`${e.textContent} over a button`); }
      return out; });
    ok(!bad.length, `${w} px, par ${par}: every label is whole and beside its buttons (${bad.join("; ")})`);
  }
  await ctx.close();
}

ok(pageErrors.length === 0, `no uncaught page errors (${pageErrors.join(" | ") || "none"})`);
await browser.close(); server.close(); await mf.dispose();
console.log(`\ngap1_holeview_app_test: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
