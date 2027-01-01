// PERF8 (#32) — running-app PWA gate: manifest + icons served, install metadata, and the SAFE update experience.
//
//   node ux/perf8_pwa_test.mjs        (needs dist/ + worker_bundle.mjs; PP_PORT pins the port)
//
// The static server can publish a "new version" of the service worker at any time (same file, bumped cache
// VERSION), exactly like a deploy. Checks:
//   1. /manifest.webmanifest: GS2 name/short_name, standalone, start_url/scope "/", theme/background colours,
//      192 + 512 "any" and "maskable" PNG icons that are served as real PNGs of the declared size; index.html
//      links the manifest + apple-touch-icon (180 px PNG) + the apple-mobile-web-app meta tags.
//   2. A new version WAITS (it never takes over or reloads the page by itself).
//   3. Idle on Home, online, nothing queued -> the calm "Update available" prompt is shown.
//   4. While a round is open (scoring) -> no prompt; offline -> no prompt; an unsent queued score -> no prompt.
//      The page is never reloaded behind the golfer's back (a marker on window survives every step).
//   5. A queued score survives the update: the update is applied with the op still queued, the app reloads
//      under the new worker, the op is still in the durable outbox, and it reaches the server once the
//      connection returns.
//   6. With the queue drained the prompt comes back; tapping Update activates the new worker and reloads once
//      (the old gss- cache is gone, the new one is present: the gss- scope is kept).
//   7. Reopened with NO signal, against the hosting's real behaviour (/index.html redirects to "/"; a script a deploy
//      removed is answered with the app's page): after the very first visit, and after a deploy picked up in a round.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { freePort } from "./free_port.mjs";
import { evidenceDir } from "./evidence_dir.mjs";
import { blockProduction } from "./p12_netguard.mjs";
import { mkdirSync } from "node:fs";
const pw = (await import("playwright").catch(() => import("/opt/npm-tools/node_modules/playwright/index.js"))).default; const { chromium } = pw;
const wsm = await import("ws").catch(() => import("/opt/npm-tools/node_modules/ws/index.js")); const WebSocketServer = wsm.WebSocketServer || wsm.default.WebSocketServer;
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.PP_PORT);
const SHOTS = evidenceDir(ROOT, "perf8"); mkdirSync(SHOTS, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) { PASS++; console.log("  ok  ", m); } else { FAIL++; console.log("  FAIL", m); } };

const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".webmanifest": "application/manifest+json" };
let swVersion = 0, wsBlocked = false, ipn = 0, dead = false, nextPage = false; const live = new Set();
const blockSockets = () => { wsBlocked = true; for (const c of live) { try { c.terminate(); } catch { /* */ } } live.clear(); };
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
    if (dead) { req.socket.destroy(); return; }   // no signal
    if (u.pathname.startsWith("/api")) {
      const c = []; for await (const x of req) c.push(x);
      const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: { ...req.headers, "cf-connecting-ip": `198.51.100.${(++ipn) % 250 + 1}` }, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) });
      res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); });
      res.end(Buffer.from(await r.arrayBuffer())); return;
    }
    if (u.pathname === "/sw.js") {   // a "deploy" = the same worker with a bumped cache VERSION
      let src = readFileSync(join(DIST, "sw.js"), "utf8"); if (swVersion) src = src.replace(/const VERSION = "([^"]+)"/, (_m, v) => `const VERSION = "${v}-t${swVersion}"`);
      if (nextPage) src += "\n// next release";
      res.setHeader("content-type", "text/javascript"); res.setHeader("cache-control", "no-cache"); res.end(src); return;
    }
    if (u.pathname === "/index.html") { res.statusCode = 307; res.setHeader("location", "/"); res.end(); return; }   // as the hosting does
    if (nextPage) {   // the next release: the page names another entry script, and the previous one is no longer there
      const page = () => { res.setHeader("content-type", "text/html"); res.end(readFileSync(join(DIST, "index.html"), "utf8").replaceAll(ENTRY, ENTRY.replace(".js", ".next.js"))); };
      if (u.pathname === "/" || u.pathname === ENTRY) { page(); return; }
      if (u.pathname === ENTRY.replace(".js", ".next.js")) { res.setHeader("content-type", "text/javascript"); res.end(readFileSync(join(DIST, ENTRY))); return; }
    }
    let p = normalize(join(DIST, decodeURIComponent(u.pathname)));
    if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
    res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p));
  } catch (e) { res.statusCode = 500; res.end(String(e)); }
});
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => {
  if (wsBlocked) { socket.destroy(); return; }   // "no signal": the round cannot sync, its scores stay queued
  wss.handleUpgrade(req, socket, head, async (client) => { live.add(client); client.on("close", () => live.delete(client)); const early = []; let mws = null; client.on("message", (d) => { const s = typeof d === "string" ? d : d.toString(); if (mws) { try { mws.send(s); } catch { /* */ } } else early.push(s); }); try { const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": "203.0.113.9" } }); mws = r.webSocket; if (!mws) { client.close(); return; } mws.accept(); mws.addEventListener("message", (e) => { try { client.send(e.data); } catch { /* */ } }); mws.addEventListener("close", () => { try { client.close(); } catch { /* */ } }); for (const s of early.splice(0)) { try { mws.send(s); } catch { /* */ } } client.on("close", () => { try { mws.close(); } catch { /* */ } }); } catch { try { client.close(); } catch { /* */ } } });
});
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const ENTRY = (readFileSync(join(DIST, "index.html"), "utf8").match(/<script type="module"[^>]*src="([^"]+\.js)"/) || [])[1];
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
async function serverScores(code) { const r = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } }); const ws = r.webSocket; ws.accept(); const st = await new Promise((res) => { const to = setTimeout(() => res(null), 2000); ws.addEventListener("message", (e) => { try { const d = JSON.parse(e.data); if (d.type === "state") { clearTimeout(to); res(d.state); } } catch { /* */ } }); }); try { ws.close(); } catch { /* */ } return st?.scores || {}; }

// ---------------- 1. manifest, icons, install metadata ----------------
console.log("manifest + icons");
const pngSize = (b) => (b.length > 24 && b.readUInt32BE(0) === 0x89504e47 ? [b.readUInt32BE(16), b.readUInt32BE(20)] : null);
const mres = await fetch(base + "/manifest.webmanifest"); const man = await mres.json().catch(() => ({}));
ok(mres.status === 200 && /manifest\+json/.test(mres.headers.get("content-type") || ""), "manifest served as application/manifest+json");
ok(/GS2/.test(man.name || "") && man.short_name === "GS2", "manifest: name contains GS2, short_name GS2");
ok(man.display === "standalone" && man.start_url === "/" && man.scope === "/", "manifest: standalone, start_url and scope '/'");
ok(/^#[0-9a-f]{6}$/i.test(man.theme_color || "") && /^#[0-9a-f]{6}$/i.test(man.background_color || ""), `manifest: theme ${man.theme_color} / background ${man.background_color}`);
for (const purpose of ["any", "maskable"]) for (const size of [192, 512]) {
  const ic = (man.icons || []).find((i) => i.purpose === purpose && i.sizes === `${size}x${size}`);
  const b = ic ? Buffer.from(await (await fetch(base + ic.src)).arrayBuffer()) : Buffer.alloc(0); const d = pngSize(b);
  ok(!!ic && d && d[0] === size && d[1] === size, `icon ${purpose} ${size}: ${ic ? ic.src : "missing"} is a ${d ? d.join("x") : "non-PNG"} PNG`);
}
const html = await (await fetch(base + "/")).text();
ok(/<link rel="manifest" href="\/manifest\.webmanifest"/.test(html), "index.html links the manifest");
const at = html.match(/rel="apple-touch-icon" href="([^"]+)"/); const atb = at ? Buffer.from(await (await fetch(base + at[1])).arrayBuffer()) : Buffer.alloc(0);
ok(!!at && (pngSize(atb) || [])[0] === 180, "apple-touch-icon is a 180 px PNG");
ok(/apple-mobile-web-app-capable" content="yes"/.test(html) && /apple-mobile-web-app-title" content="GS2"/.test(html) && /name="theme-color"/.test(html), "apple-mobile-web-app meta + theme-color present");
const swSrc = readFileSync(join(DIST, "sw.js"), "utf8");
ok(/const CACHE = "gss-/.test(swSrc) && !/\.then\(\(\) => self\.skipWaiting\(\)\)/.test(swSrc) && /SKIP_WAITING/.test(swSrc), "sw.js keeps the gss- cache scope and only skips waiting on request");

// ---------------- seed a round ----------------
const PAR = [4, 5, 4, 3, 4, 4, 5, 3, 4, 4, 4, 5, 3, 4, 4, 3, 5, 4];
const HOLES = PAR.map((par, i) => ({ num: i + 1, par, si: i + 1, yards: 380 }));
const round = await J(await mf.dispatchFetch(base + "/api/round", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.200" }, body: JSON.stringify({ name: "PWA Round", courseName: "Update GC", players: [{ id: "p1", name: "Sam Rivera", hcp: 10 }], course: HOLES, formats: { gross: true }, handicapMode: "gross" }) }));
const CODE = round.code;

// ---------------- 2-6. update experience ----------------
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "allow" });
await blockProduction(ctx);
await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|nominatim|\/api\/weather|\/api\/holemap/, (r) => r.abort());
await ctx.addInitScript(([c, t]) => { if (localStorage.getItem("__pp")) return; localStorage.setItem("__pp", "1"); localStorage.setItem(`gs:me:${c}`, "p1"); localStorage.setItem(`gs:claimed:${c}`, "1"); localStorage.setItem(`gs:creator:${c}`, "1"); localStorage.setItem(`gs:admin:${c}`, t); }, [CODE, round.adminToken]);
const pg = await ctx.newPage(); pg.setDefaultTimeout(15000);
const errs = []; pg.on("pageerror", (e) => errs.push(String(e).slice(0, 160)));
await pg.goto(base + "/#/", { waitUntil: "load" });
await pg.evaluate(() => navigator.serviceWorker.ready); await sleep(500);
const ctl = await pg.evaluate(() => !!navigator.serviceWorker.controller);
ok(ctl, "first install: the service worker activates and controls the app (no prompt for a first install)");
ok(!(await pg.locator(".perf8-update").count()), "no update prompt without a new version");
const mark = async () => pg.evaluate(() => { window.__noReload = "kept"; });
const kept = async () => pg.evaluate(() => window.__noReload === "kept").catch(() => false);
const upd = async () => pg.evaluate(() => window.__gsUpdate || null);
const deploy = async () => { swVersion++; await pg.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r && r.update())); await pg.waitForFunction(() => window.__gsUpdate && window.__gsUpdate.waiting, null, { timeout: 15000 }).catch(() => {}); await sleep(300); };
await mark();
await deploy();
const regState = await pg.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); return { waiting: !!r.waiting, active: r.active && r.active.state }; });
ok(regState.waiting && regState.active === "activated", "a new version installs and WAITS (the running worker stays in control)");
await pg.locator(".perf8-update").waitFor({ timeout: 8000 }).catch(() => {});
ok(await pg.locator(".perf8-update").isVisible().catch(() => false), "idle on Home, online, nothing queued: 'Update available' prompt shown");
const box = await pg.locator(".perf8-update-go").boundingBox().catch(() => null);
ok(!!box && box.height >= 44 && box.width >= 44, "Update button is a >=44 px tap target");
await pg.screenshot({ path: join(SHOTS, "pwa_update_prompt_390_signature.png") });
await pg.evaluate(() => localStorage.setItem("gs:appearance", "apex")); await pg.evaluate(() => document.documentElement.setAttribute("data-appearance", "apex")); await sleep(150);
await pg.screenshot({ path: join(SHOTS, "pwa_update_prompt_390_daylight.png") });
await pg.evaluate(() => document.documentElement.setAttribute("data-appearance", "lowpower")); await sleep(150);
await pg.screenshot({ path: join(SHOTS, "pwa_update_prompt_390_battery.png") });
await pg.evaluate(() => { localStorage.removeItem("gs:appearance"); document.documentElement.removeAttribute("data-appearance"); });

// a round is open -> scoring -> deferred
await pg.evaluate((c) => { sessionStorage.setItem(`gs:openScore:${c}`, "1"); location.hash = `#/r/${c}`; }, CODE);
await pg.locator("nav.tabs").waitFor(); await sleep(1200);
let u = await upd();
ok(!(await pg.locator(".perf8-update").isVisible().catch(() => false)) && u?.waiting && u?.reason === "scoring", `round open: prompt deferred (reason ${u?.reason})`);
// the course loses signal: the round's connection drops and can't come back, so what the golfer scores stays queued
blockSockets();
await ctx.setOffline(true); await sleep(400);
u = await upd(); ok(u?.waiting && !u?.safe, `offline during the round: still deferred (reason ${u?.reason})`);
const plus = pg.locator("button[aria-label*='one stroke more']").first();
await plus.click().catch(() => {}); await sleep(150); await plus.click().catch(() => {}); await sleep(500);
const queued = async () => pg.evaluate(() => new Promise((res) => { const rq = indexedDB.open("gss-outbox", 1); rq.onsuccess = () => { const db = rq.result; const t = db.transaction("kv", "readonly"); const s = t.objectStore("kv"); const all = s.getAll(); const keys = s.getAllKeys(); t.oncomplete = () => { const out = keys.result.map((k, i) => [k, all.result[i]]).filter(([k, v]) => String(k).startsWith("op:") && v && !v.acked && !v.conflict && v.rejected == null).map(([, v]) => ({ hole: v.hole, value: v.value, kind: v.kind })); res(out); }; }; rq.onerror = () => res(null); }));
const q1 = await queued();
ok(Array.isArray(q1) && q1.length >= 1, `a score entered with no connection is queued in the outbox (${q1 ? q1.length : "?"} op)`);
// leave the round (Home), come back online — the socket is still unavailable, so the op stays unsent
await pg.evaluate(() => { location.hash = "#/"; }); await sleep(600);
u = await upd();
ok(!(await pg.locator(".perf8-update").isVisible().catch(() => false)) && u?.reason === "offline", `Home while offline: prompt deferred (reason ${u?.reason})`);
await ctx.setOffline(false); await sleep(1500);
u = await upd();
ok(!(await pg.locator(".perf8-update").isVisible().catch(() => false)) && u?.reason === "queued", `Home, online, unsent queued score: prompt deferred (reason ${u?.reason})`);
ok(await kept(), "the app was never reloaded by the update while scoring / offline / queued");
// the op must survive an update applied while it is queued (e.g. the browser activates the worker after all tabs close)
await pg.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.waiting && r.waiting.postMessage({ type: "SKIP_WAITING" })));
await pg.waitForFunction(() => navigator.serviceWorker.getRegistration().then((r) => !r.waiting), null, { timeout: 10000 }).catch(() => {});
await pg.reload({ waitUntil: "load" }); await sleep(800);
const q2 = await queued();
const cacheNames = await pg.evaluate(() => caches.keys());
ok(Array.isArray(q2) && q2.length === q1.length && JSON.stringify(q2) === JSON.stringify(q1), `queued score survives the update + reload (${q2 ? q2.length : "?"} op, same content)`);
ok(cacheNames.some((k) => /^gss-shell-.*-t1$/.test(k)) && !cacheNames.some((k) => k === "gss-shell-gss-gs2-v3"), `new worker active, old gss- cache removed (${cacheNames.join(", ")})`);
// connection returns -> the queued score reaches the server (the app-level reconciler flushes it)
wsBlocked = false;
let sc = {}; for (let i = 0; i < 30; i++) { sc = await serverScores(CODE); if (sc.p1 && Object.keys(sc.p1).length) break; await sleep(500); }
const want = q1.filter((o) => o.kind === "score").pop();   // the last value the golfer set
ok(!!(sc.p1 && want && Number(sc.p1[want.hole]) === Number(want.value)), `the queued score reached the server after the update (hole ${want?.hole} = ${sc.p1?.[want?.hole]})`);
for (let i = 0; i < 20 && ((await queued()) || []).length; i++) await sleep(300);
ok(((await queued()) || []).length === 0, "outbox drained after reconnect");
// a further deploy with everything settled -> prompt -> tap Update -> one reload under the new worker
await mark(); await deploy();
await pg.locator(".perf8-update").waitFor({ timeout: 10000 }).catch(() => {});
ok(await pg.locator(".perf8-update").isVisible().catch(() => false), "queue drained, idle on Home: prompt shown again");
// "Later" hides it for the session
await pg.locator(".perf8-update-x").click(); await sleep(200);
ok(!(await pg.locator(".perf8-update").count()), "'Later' dismisses the prompt");
await pg.evaluate(() => sessionStorage.removeItem("gs:updateLater")); await pg.reload({ waitUntil: "load" }); await sleep(800);
await pg.locator(".perf8-update").waitFor({ timeout: 8000 }).catch(() => {});
ok(await pg.locator(".perf8-update").isVisible().catch(() => false), "after a relaunch the waiting version is offered again");
await mark();
const nav = pg.waitForEvent("framenavigated", { timeout: 15000 }).catch(() => null);
await pg.locator(".perf8-update-go").click();
await nav; await pg.waitForLoadState("load"); await sleep(800);
const after = await pg.evaluate(async () => ({ marker: window.__noReload || null, waiting: !!(await navigator.serviceWorker.getRegistration()).waiting, caches: await caches.keys() }));
ok(after.marker === null && !after.waiting && after.caches.some((k) => /-t2$/.test(k)), `Update: new worker active and the app reloaded once (${after.caches.join(", ")})`);
ok(!(await pg.locator(".perf8-update").count()), "no prompt after updating");
ok(errs.length === 0, `no page errors (${errs.join(" | ")})`);

// ---------------- 7. reopened with no signal ----------------
async function phone() {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "allow" }); await blockProduction(c);
  await c.addInitScript(([k, t]) => { localStorage.setItem(`gs:me:${k}`, "p1"); localStorage.setItem(`gs:claimed:${k}`, "1"); localStorage.setItem(`gs:creator:${k}`, "1"); localStorage.setItem(`gs:admin:${k}`, t); }, [CODE, round.adminToken]);
  const p = await c.newPage(); await p.goto(`${base}/#/r/${CODE}`, { waitUntil: "load" }); await p.evaluate(() => navigator.serviceWorker.ready); await p.locator("nav.tabs").waitFor({ timeout: 15000 }); await sleep(2500);
  return { c, p };
}
async function reopen({ c, p }) {   // the app is closed, there is no signal, the golfer taps the icon
  blockSockets(); dead = true; await c.setOffline(true); await p.close(); const q = await c.newPage();
  const err = await q.goto(`${base}/#/r/${CODE}`, { waitUntil: "load", timeout: 15000 }).then(() => "", (e) => String(e.message).split("\n")[0]);
  const seen = await q.locator("nav.tabs").waitFor({ timeout: 10000 }).then(() => true, () => false);
  await c.close(); dead = false; wsBlocked = false; return { seen, err };
}
const first = await reopen(await phone());
ok(first.seen, `after the very first visit the app reopens with no signal and shows the round (${first.err})`);
const mid = await phone(); nextPage = true;
await mid.p.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r && r.update())); await mid.p.waitForFunction(() => window.__gsUpdate && window.__gsUpdate.waiting, null, { timeout: 15000 }).catch(() => {}); await sleep(500);
ok(await mid.p.evaluate(async () => !!(await navigator.serviceWorker.getRegistration()).waiting), "a deploy arrives while the round is open, and waits");
const after7 = await reopen(mid);
ok(after7.seen, `the app closed after that still reopens with no signal and shows the round (${after7.err})`);

await browser.close(); server.close(); await mf.dispose();
console.log(`\n${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
