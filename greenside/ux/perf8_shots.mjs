// PERF8 — evidence screenshots for the new loading surfaces (needs dist/ + worker_bundle.mjs; port PS_PORT, default 8962):
//   route fallback (a slow screen chunk), chunk-error card (a screen chunk that can't load), and the round's
//   Hole -> Full Card -> Hole switch with the map kept (390x844 + 1280x800, signature + daylight + battery).
// Writes docs/review/perf8/shots/*.png. Also asserts the basics so it can't silently capture the wrong state.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
import { evidenceDir } from "./evidence_dir.mjs";
const pw = (await import("playwright").catch(() => import("/opt/npm-tools/node_modules/playwright/index.js"))).default; const { chromium } = pw;
const wsm = await import("ws").catch(() => import("/opt/npm-tools/node_modules/ws/index.js")); const WebSocketServer = wsm.WebSocketServer || wsm.default.WebSocketServer;
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.PS_PORT), OUT = evidenceDir(ROOT, "perf8", "shots");
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
    if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: { ...req.headers, "cf-connecting-ip": "198.51.100.7" }, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; }
    let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
    res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p));
  } catch (e) { res.statusCode = 500; res.end(String(e)); }
});
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => { wss.handleUpgrade(req, socket, head, async (client) => { const early = []; let mws = null; client.on("message", (d) => { const s = typeof d === "string" ? d : d.toString(); if (mws) { try { mws.send(s); } catch { /* */ } } else early.push(s); }); try { const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": "203.0.113.9" } }); mws = r.webSocket; if (!mws) { client.close(); return; } mws.accept(); mws.addEventListener("message", (e) => { try { client.send(e.data); } catch { /* */ } }); mws.addEventListener("close", () => { try { client.close(); } catch { /* */ } }); for (const s of early.splice(0)) { try { mws.send(s); } catch { /* */ } } client.on("close", () => { try { mws.close(); } catch { /* */ } }); } catch { try { client.close(); } catch { /* */ } } }); });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const LAT0 = 43.17, LNG0 = -88.145, YD = 111320 * 1.0936133;
const PAR = [4, 5, 4, 3, 4, 4, 5, 3, 4, 4, 4, 5, 3, 4, 4, 3, 5, 4];
const HOLES = PAR.map((par, i) => ({ num: i + 1, par, si: i + 1, yards: 380 }));
const offs = (p, b, y) => [p[0] + (y * Math.cos(b * Math.PI / 180)) / YD, p[1] + (y * Math.sin(b * Math.PI / 180)) / (YD * Math.cos(p[0] * Math.PI / 180))];
const HOLEMAP = { available: true, counts: { holes: 18 }, holes: HOLES.map((h, i) => { const tee = [LAT0 + (i % 6) * 0.009, LNG0 + Math.floor(i / 6) * 0.014], g = offs(tee, 30, 370); return { ref: h.num, par: h.par, tee, greenC: g, green: [offs(g, 30, -14), offs(g, 120, 11), offs(g, 30, 14), offs(g, -60, 11)], line: [tee, g], fairways: [], rough: [], tees: [], hazards: [], teeToGreenYds: 370 }; }) };
const r = await (await mf.dispatchFetch(base + "/api/round", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.9" }, body: JSON.stringify({ name: "Saturday Group", courseName: "Pinecrest Golf Club", lat: LAT0, lng: LNG0, players: [{ id: "p1", name: "Sam Rivera", hcp: 11 }, { id: "p2", name: "Bo Lee", hcp: 4 }], course: HOLES, formats: { net: true }, handicapMode: "full" }) })).json();
const browser = await blockProductionAll(await chromium.launch({ args: ["--enable-unsafe-swiftshader"] }));
async function page(w, h, ap, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: w < 1000 ? 2 : 1, serviceWorkers: "block" });
  await ctx.route(/fonts\.|openstreetmap|overpass|tile\.|arcgisonline|basemaps|nominatim|\/api\/weather/, (x) => x.abort());
  await ctx.route(/\/api\/holemap/, (x) => x.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(HOLEMAP) }));
  if (opts.slow) await ctx.route(opts.slow, async (x) => { await sleep(2500); await x.continue(); });
  if (opts.fail) await ctx.route(opts.fail, (x) => x.abort());
  await ctx.addInitScript(([c, t, a, os]) => { if (sessionStorage.getItem("__ps")) return; sessionStorage.setItem("__ps", "1"); localStorage.setItem(`gs:me:${c}`, "p1"); localStorage.setItem(`gs:claimed:${c}`, "1"); localStorage.setItem(`gs:creator:${c}`, "1"); localStorage.setItem(`gs:admin:${c}`, t); if (a !== "coastal") localStorage.setItem("gs:appearance", a); if (os) sessionStorage.setItem(`gs:openScore:${c}`, "1"); }, [r.code, r.adminToken, ap, !!opts.openScore]);
  const pg = await ctx.newPage(); return { ctx, pg };
}
for (const ap of ["coastal", "apex", "lowpower"]) for (const [w, h] of [[390, 844], [1280, 800]]) {
  const tag = `${w}_${ap}`;
  // route fallback: the Stats chunk takes 2.5 s
  { const { ctx, pg } = await page(w, h, ap, { slow: /\/assets\/Stats-[^/]+\.js$/ }); await pg.goto(base + "/#/stats"); await sleep(700);
    ok(await pg.locator(".perf8-fb .gsl.on").isVisible(), `fallback (LOAD9: the branded GsLoading replaced the skeleton) visible while the Stats chunk loads (${tag})`); await pg.screenshot({ path: join(OUT, `fallback_${tag}.png`) }); await ctx.close(); }
  // chunk error: the Cup chunk cannot load
  { const { ctx, pg } = await page(w, h, ap, { fail: /\/assets\/Cup-[^/]+\.js$/ }); await pg.goto(base + "/#/cup"); await pg.locator(".perf8-chunkerr").waitFor({ timeout: 8000 }).catch(() => {});
    ok(await pg.locator(".perf8-chunkerr").isVisible(), `chunk-error card when a screen can't load (${tag})`); await pg.screenshot({ path: join(OUT, `chunkerror_${tag}.png`) }); await ctx.close(); }
  if (ap === "lowpower") continue;
  // round: hole map -> Full Card -> hole map (same map instance)
  { const { ctx, pg } = await page(w, h, ap, { openScore: true }); await pg.goto(base + `/#/r/${r.code}`); await pg.locator(".glmap-dock").waitFor({ timeout: 15000 }).catch(() => {}); await sleep(1500);
    await pg.screenshot({ path: join(OUT, `round_hole_${tag}.png`) });
    const id0 = await pg.evaluate(() => { const m = document.querySelector(".maplibregl-map").__gsMap; m.__ps = "first"; return m.__ps; }).catch(() => null);
    await pg.locator(".oc-nav button", { hasText: "Scorecard" }).click(); await sleep(500);
    ok(await pg.locator(".scard").isVisible(), `Full Card shows (${tag})`); await pg.screenshot({ path: join(OUT, `round_card_${tag}.png`) });
    await pg.locator(".oc-nav button", { hasText: "Hole" }).click(); await sleep(700);
    const same = await pg.evaluate(() => document.querySelector(".maplibregl-map")?.__gsMap?.__ps === "first").catch(() => false);
    ok(id0 === "first" && same, `back to the hole: the SAME map instance (no rebuild) (${tag})`);
    const fill = await pg.evaluate(() => { const c = document.querySelector(".glmap-canvas"); const r = c.getBoundingClientRect(); return { h: Math.round(r.height), bottom: Math.round(r.bottom), vh: innerHeight, scroll: document.scrollingElement.scrollHeight - innerHeight }; });
    ok(fill.h > 300 && fill.scroll <= 1, `hole map fills the view after the switch, no page scroll (${tag}: canvas ${fill.h}px, overflow ${fill.scroll})`);
    await pg.screenshot({ path: join(OUT, `round_hole_after_${tag}.png`) }); await ctx.close(); }
}
await browser.close(); server.close(); await mf.dispose();
console.log(`${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0);
