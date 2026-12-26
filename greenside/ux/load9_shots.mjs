// LOAD9 — screenshots of every loading state at 390 and 1280 in each appearance (signature, daylight, battery):
//   node ux/load9_shots.mjs   -> docs/review/load9/shots/   (needs dist/ + worker_bundle.mjs; port LOAD9S_PORT, default 8988)
// States: route loader (slow chunk), round opening (no signal, nothing cached), the honest slow state, offline, the hole
// map's framing cover, the hole usable while imagery arrives, imagery unavailable chip, Course Management opening.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { deflateSync } from "node:zlib";
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
import { evidenceDir } from "./evidence_dir.mjs";
const pw = (await import("playwright").catch(() => import("/opt/npm-tools/node_modules/playwright/index.js"))).default; const { chromium } = pw;
const wsm = await import("ws").catch(() => import("/opt/npm-tools/node_modules/ws/index.js")); const WebSocketServer = wsm.WebSocketServer || wsm.default.WebSocketServer;
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.LOAD9S_PORT);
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


const browser = await blockProductionAll(await chromium.launch({ args: ["--enable-unsafe-swiftshader"] }));
async function page({ w, h, ap, acct = null, round = null, openScore = false, tiles = "ok" }) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, serviceWorkers: "block" });
  const T = { mode: tiles };
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|nominatim|\/api\/weather|\/api\/geocode/, (r) => r.abort());
  await ctx.route(/\/api\/holemap/, async (r) => { if (T.holeDelay) await sleep(T.holeDelay); return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(HOLEMAP) }); });
  await ctx.route(/server\.arcgisonline\.com/, async (r) => { const m = T.mode; if (m === "stall") return; if (m === "fail") return r.fulfill({ status: 503, body: "no" }).catch(() => {}); await sleep(m === "slow" ? 4000 : 20); return r.fulfill({ status: 200, contentType: "image/png", headers: { "access-control-allow-origin": "*" }, body: TILE }).catch(() => {}); });
  await ctx.addInitScript(([a, rd, os, appear]) => { if (sessionStorage.getItem("__l9")) return; sessionStorage.setItem("__l9", "1"); localStorage.clear(); if (appear !== "coastal") localStorage.setItem("gs:appearance", appear); if (a) localStorage.setItem("gs:account", JSON.stringify(a)); if (rd) { localStorage.setItem(`gs:me:${rd[0]}`, "p1"); localStorage.setItem(`gs:claimed:${rd[0]}`, "1"); localStorage.setItem(`gs:creator:${rd[0]}`, "1"); localStorage.setItem(`gs:admin:${rd[0]}`, rd[1]); if (os) sessionStorage.setItem(`gs:openScore:${rd[0]}`, "1"); } }, [acct, round, openScore, ap]);
  const pg = await ctx.newPage(); pg.setDefaultTimeout(15000); return { ctx, pg, T };
}
const SAMA = acctOf(SAM, "Sam Rivera");
const R = await mkRound();
for (const ap of ["coastal", "apex", "lowpower"]) for (const [w, h] of [[390, 844], [1280, 800]]) {
  const tag = `${w}_${ap}`;
  { slowAsset.re = /\/assets\/Stats-[^/]+\.js$/; slowAsset.ms = 3000; const { ctx, pg } = await page({ w, h, ap, acct: SAMA }); await pg.goto(base + "/#/stats"); await pg.locator(".gsl.on").waitFor({ timeout: 4000 }).catch(() => {}); await sleep(500); ok(await pg.locator(".gsl.on").isVisible(), `route loader ${tag}`); await pg.screenshot({ path: join(SHOTS, `route_loader_${tag}.png`) }); slowAsset.re = null; await ctx.close(); }
  { wsMode = "refuse"; const { ctx, pg } = await page({ w, h, ap, acct: SAMA, round: [R.code, R.adminToken] }); await pg.goto(base + `/#/r/${R.code}`); await pg.locator(".gsl.on").waitFor({ timeout: 4000 }).catch(() => {}); await sleep(700); ok(await pg.locator(".gsl.on").isVisible(), `round opening ${tag}`); await pg.screenshot({ path: join(SHOTS, `round_opening_${tag}.png`) });
    if (w === 390 || ap === "coastal") { await pg.getByText("This is taking longer than usual").waitFor({ timeout: 15000 }).catch(() => {}); ok(await pg.getByText("This is taking longer than usual").isVisible(), `slow state ${tag}`); await pg.screenshot({ path: join(SHOTS, `round_slow_${tag}.png`) }); await ctx.setOffline(true); await sleep(300); ok(await pg.getByText("You're offline").isVisible(), `offline state ${tag}`); await pg.screenshot({ path: join(SHOTS, `round_offline_${tag}.png`) }); }
    wsMode = "ok"; await ctx.close(); }
  { const { ctx, pg, T } = await page({ w, h, ap, acct: SAMA, round: [R.code, R.adminToken], openScore: true, tiles: "slow" }); T.holeDelay = 2000; await pg.goto(base + `/#/r/${R.code}`); await pg.locator(".gsl-holewait .gsl.on, .glmap-framing .gsl.on").first().waitFor({ timeout: 8000 }).catch(() => {}); ok(await pg.locator(".gsl-holewait .gsl.on, .glmap-framing .gsl.on").first().isVisible().catch(() => false), `hole loading frame ${tag}`); await pg.screenshot({ path: join(SHOTS, `hole_loading_${tag}.png`) });
    await pg.locator(".glmap-dock").waitFor({ timeout: 10000 }).catch(() => {}); await sleep(500); await pg.screenshot({ path: join(SHOTS, `hole_usable_tiles_arriving_${tag}.png`) }); await ctx.close(); }
  { const { ctx, pg } = await page({ w, h, ap, acct: SAMA, round: [R.code, R.adminToken], openScore: true, tiles: "fail" }); await pg.goto(base + `/#/r/${R.code}`); await pg.locator(".gsl-imgchip.bad").waitFor({ timeout: 10000 }).catch(() => {}); ok(await pg.locator(".gsl-imgchip.bad").isVisible(), `imagery unavailable chip ${tag}`); await pg.screenshot({ path: join(SHOTS, `hole_imagery_unavailable_${tag}.png`) }); await ctx.close(); }
  { slowAsset.re = /^\/api\/org\/.*\/(get|board)$/; slowAsset.ms = 0; const { ctx, pg } = await page({ w, h, ap, acct: SAMA }); await ctx.route(/\/api\/org\/[^/]+\/get/, async (r) => { await sleep(2500); return r.continue(); }); await pg.goto(base + "/#/org"); await pg.locator(".gsl.on").waitFor({ timeout: 5000 }).catch(() => {}); await sleep(300); ok(await pg.locator(".gsl.on").isVisible(), `Course Management opening ${tag}`); await pg.screenshot({ path: join(SHOTS, `cm_opening_${tag}.png`) }); slowAsset.re = null; await ctx.close(); }
}
await browser.close(); server.close(); await mf.dispose();
console.log(`\nload9_shots: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
