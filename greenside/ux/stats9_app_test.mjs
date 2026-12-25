// STATS9 — running-app gate (REAL backend: miniflare Worker + GolfRound / UserProfile DOs; built dist).
//   npx vite build && npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node ux/stats9_app_test.mjs            (port: S9_PORT, default 8981; SHOTS=1 writes docs/review/stats9/after_*.png)
// 1  The owner's sequence through ORDINARY UI actions on one signed-in device: holes 1-3 while the hole map is not
//    available (the card strip — the control that used to offer only hit / miss), holes 4-8 on the map dock; a missed
//    LEFT on hole 2 and a missed RIGHT on hole 5; reload; Scorecard editor putts + score edits on those holes; offline
//    putts then reconnect; a second device of the same account views the live round; End round (8 holes).
//    Server state, local History and the account copy keep both directions at every step.
// 2  My Stats on the playing device AND on a fresh device of the same account: Missed left 1, Missed right 1,
//    Hit 4, Miss direction not tracked 0; the 8-hole round is labelled partial and is NEVER the best round; no
//    per-round figure is extrapolated.
// 3  Seeded history: the left-out entry is named (hole + reason) and "Open round" opens it in History; the methodology
//    sheet has a visible 44x44 X ("Close"), Escape closes it and focus returns to the info control; every Stats
//    control is >= 44 px; no horizontal overflow at 320 / 390 / 1280.
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { evidenceDir } from "./evidence_dir.mjs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { seedRounds } from "./stats9_seed.mjs";
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
process.on("unhandledRejection", (e) => { FAIL++; console.log("  FAIL: unhandled", String(e).slice(0, 300)); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.S9_PORT), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = process.env.SHOTS ? evidenceDir(ROOT, "stats9") : null; if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => { wss.handleUpgrade(req, socket, head, async (client) => { const early = []; let mws = null; const onC = (d) => { const s = typeof d === "string" ? d : d.toString(); if (mws) { try { mws.send(s); } catch {} } else early.push(s); }; client.on("message", onC); try { const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": "203.0.113.9" } }); mws = r.webSocket; if (!mws) { client.close(); return; } mws.accept(); mws.addEventListener("message", (e) => { try { client.send(e.data); } catch {} }); mws.addEventListener("close", () => { try { client.close(); } catch {} }); for (const s of early.splice(0)) { try { mws.send(s); } catch {} } client.on("close", () => { try { mws.close(); } catch {} }); } catch { try { client.close(); } catch {} } }); });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status }; } };
let ipn = 60; const fip = () => `198.51.100.${(++ipn) % 250 + 1}`;
const auth = (a) => (a ? { "x-account-id": a.accountId, "x-account-secret": a.secret } : {});
const post = async (p, a, b) => J(await mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": fip(), ...auth(a) }, body: JSON.stringify(b || {}) }));
const get = async (p, a) => J(await mf.dispatchFetch(base + p, { headers: { "cf-connecting-ip": fip(), ...auth(a) } }));

// ---- setup: an account and an everyday round (the golfer's own round; scoring below is all UI) ----
const LAT0 = 43.17, LNG0 = -88.145;
const PARS = [4, 4, 3, 4, 5, 4, 3, 4, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4];
const card = PARS.map((par, i) => ({ num: i + 1, par, yards: par === 3 ? 165 : par === 5 ? 510 : 390, si: i + 1 }));
const YD = 111320 * 1.0936133, off = (p, b, y) => [p[0] + (y * Math.cos(b * Math.PI / 180)) / YD, p[1] + (y * Math.sin(b * Math.PI / 180)) / (YD * Math.cos(p[0] * Math.PI / 180))];
const holemap = { available: true, counts: { holes: 18 }, holes: card.map((c, i) => { const tee = [LAT0 + (i % 6) * 0.009, LNG0 + Math.floor(i / 6) * 0.014]; const g = off(tee, (i * 37) % 360, c.yards - 10); return { ref: c.num, par: c.par, tee, greenC: g, green: [off(g, 0, -14), off(g, 90, 11), off(g, 0, 14), off(g, -90, 11)], line: [tee, g], fairways: [], rough: [], tees: [], hazards: [], teeToGreenYds: c.yards - 10 }; }) };
const SAM = await post("/api/account/signup", null, { username: "stats9sam", password: "secret123", name: "Sam Rivera" });
const acc = { id: SAM.accountId, secret: SAM.secret, name: "Sam Rivera", username: "stats9sam" };
const R = await post("/api/round", null, { name: "Wanaki Golf Course", courseName: "Wanaki Golf Course", lat: LAT0, lng: LNG0, teeName: "White", players: [{ id: "p1", name: "Sam Rivera", hcp: 10 }, { id: "p2", name: "Alex Reed", hcp: 14 }], course: card, formats: { net: true } });
const code = R.code;
ok(!!code && SAM.ok, "setup: account + everyday round");
const browser = await blockProductionAll(await chromium.launch()); // the production site is never contacted from a test
const mapMode = { on: false };
async function device({ round = true, w = 390, h = 844, appearance = "coastal", rounds = null, signedIn = true } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, permissions: ["geolocation"], geolocation: { latitude: LAT0, longitude: LNG0, accuracy: 5 } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|services\.arcgis/, (r) => r.abort());
  await ctx.route(/\/api\/holemap/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: mapMode.on ? JSON.stringify(holemap) : '{"available":false}' }));
  await ctx.route(/\/api\/weather/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"ok":false}' }));
  await ctx.addInitScript(([c, tok, a, round, ap, rs]) => { if (sessionStorage.getItem("__s9")) return; sessionStorage.setItem("__s9", "1");
    if (a) localStorage.setItem("gs:account", JSON.stringify(a)); if (ap !== "coastal") localStorage.setItem("gs:appearance", ap); if (rs) localStorage.setItem("gs:rounds", JSON.stringify(rs));
    if (round) { localStorage.setItem(`gs:me:${c}`, "p1"); localStorage.setItem(`gs:claimed:${c}`, "1"); localStorage.setItem(`gs:creator:${c}`, "1"); localStorage.setItem(`gs:admin:${c}`, tok); } }, [code, R.adminToken, signedIn ? acc : null, round, appearance, rounds]);
  const pg = await ctx.newPage(); pg.setDefaultTimeout(9000);
  const errs = []; pg.on("pageerror", (e) => errs.push(String(e).slice(0, 160)));
  return { ctx, pg, errs };
}
const srvStats = async () => (await get(`/api/round/${code}`)).stats?.p1 || {};
const localStats = (pg) => pg.evaluate((c) => (JSON.parse(localStorage.getItem("gs:rounds") || "[]").find((r) => r.code === c) || {}).stats?.p1 || null, code);
const dirs = (st) => `${st?.[2]?.fwMiss || "-"}${st?.[5]?.fwMiss || "-"}`;
let taps = 0; const tap = async (loc) => { await loc.click(); taps++; await sleep(220); };

// ---- 1. the owner's sequence ----
const A = await device(); const pg = A.pg;
await pg.goto(`${base}/#/r/${code}`, { waitUntil: "domcontentloaded" }); await sleep(1200);
await pg.locator("nav.tabs button", { hasText: "Play" }).click(); await sleep(900);
const me = () => pg.locator(".cards .pcard", { hasText: "Sam Rivera" }).first();
ok(await pg.locator(".glmap-dock").count() === 0 && await me().count() === 1, "1: with no hole map, the hole view shows the card strip");
ok(await me().locator(".s9-fwpick button").count() === 3, "1: the card strip offers Left · Hit · Right (was hit / miss only)");
{ const sz = await me().locator(".s9-fwpick button").evaluateAll((b) => b.map((x) => { const r = x.getBoundingClientRect(); return Math.min(r.width, r.height); }));
  ok(sz.every((v) => v >= 44), `1: strip fairway buttons are >= 44 px (${sz.join(",")})`); }
if (SHOTS) await pg.screenshot({ path: join(SHOTS, "after_hole_strip_390_signature.png") });
const stripHole = async (strokes, fw) => { await tap(me().locator(`button[aria-label='set score ${strokes}']`).first()); if (fw) await tap(me().locator(`.s9-fwpick button[aria-label='${fw}']`)); await tap(pg.locator(".holehead button[aria-label='Next hole']")); };
await stripHole(4, "fairway hit");          // 1
await stripHole(5, "fairway missed left");  // 2  ← the owner's missed-left
ok(await me().locator(".s9-fwpick").count() === 0, "1: no fairway control on a par 3 (hole 3)");
await stripHole(3, null);                   // 3 (par 3)
await sleep(800);
let st = await srvStats();
ok(st[2]?.fir === false && st[2]?.fwMiss === "L", `1: hole 2 missed LEFT reached the server from the strip (${JSON.stringify(st[2])})`);
// the map arrives: holes 4-8 on the dock
mapMode.on = true; await pg.reload({ waitUntil: "domcontentloaded" }); await sleep(1500);
await pg.locator("nav.tabs button", { hasText: "Play" }).click().catch(() => {});
await pg.waitForSelector(".glmap-dock", { timeout: 15000 }).catch(() => {});
await pg.waitForFunction(() => !document.querySelector(".glmap-framing"), null, { timeout: 15000 }).catch(() => {});
ok(await pg.locator(".glmap-dock").count() === 1, "1: the map dock is up after the reload");
const holeNow = async () => Number((await pg.locator(".gm-hn b").innerText().catch(() => "0")).trim());
while ((await holeNow()) < 4 && (await holeNow()) > 0) await pg.click(".gm-navbtn[aria-label='next hole']");
ok(await holeNow() === 4, "1: resumed on hole 4");
const fwBtn = (f) => pg.locator(`.glmap-dock button[aria-label='${f === "hit" ? "fairway hit" : "fairway missed " + f}']`);
const dockHole = async (fw) => { await tap(pg.locator(".glmap-dock .gdk-num").first()); if (fw) await tap(fwBtn(fw)); await tap(pg.locator(".gm-navbtn[aria-label='next hole']")); };
await dockHole("hit");    // 4
await dockHole("right");  // 5  ← the owner's missed-right
await dockHole("hit");    // 6
await dockHole(null);     // 7 (par 3)
await tap(pg.locator(".glmap-dock .gdk-num").first()); await tap(fwBtn("hit"));   // 8
await sleep(900);
st = await srvStats();
ok(dirs(st) === "LR", `1: server keeps left on 2 and right on 5 (${dirs(st)})`);
ok(dirs(await localStats(pg)) === "LR", "1: local History copy keeps both directions");
// reload, then Scorecard editor edits on the two missed holes
await pg.reload({ waitUntil: "domcontentloaded" }); await sleep(1500);
ok(dirs(await localStats(pg)) === "LR", "1: after reload, both directions are still there");
await pg.locator("nav.tabs button", { hasText: "Play" }).click().catch(() => {}); await sleep(500);
await pg.locator(".seg button, .seg-btn", { hasText: "Scorecard" }).first().click(); await sleep(700);
const editCell = async (cell, fn) => { await pg.locator(`[data-cell='${cell}']`).first().click(); await pg.waitForSelector(".score-editor"); await sleep(250); await fn(); await sleep(500); await pg.locator(".score-editor button[aria-label='Close']").click(); await sleep(350); };
await editCell("0:1", async () => {
  ok(await pg.locator(".score-editor .se-fw button[aria-label='missed left']").getAttribute("aria-pressed") === "true", "1: the editor shows hole 2 as missed left");
  await pg.locator(".score-editor button[aria-label='1 putts']").click(); await sleep(300);
  await pg.locator(".score-editor button[aria-label='set score 6']").first().click().catch(() => {});
});
await editCell("0:4", async () => { await pg.locator(".score-editor button[aria-label='2 putts']").click(); await sleep(300); await pg.locator(".score-editor button[aria-label='set score 6']").first().click().catch(() => {}); });
await sleep(800);
st = await srvStats();
ok(dirs(st) === "LR" && st[2]?.putts === 1 && st[5]?.putts === 2, `1: score + putts edits keep both directions (${JSON.stringify([st[2], st[5]])})`);
// offline: change putts on hole 8, then reconnect
await pg.locator(".seg button, .seg-btn", { hasText: "Hole" }).first().click(); await sleep(600);
await pg.waitForSelector(".glmap-dock", { timeout: 15000 }).catch(() => {});
for (let i = 0; i < 18 && (await holeNow()) !== 8; i++) await pg.click(await holeNow() > 8 ? ".gm-navbtn[aria-label='previous hole']" : ".gm-navbtn[aria-label='next hole']").catch(() => {});
ok(await holeNow() === 8, `1: back on hole 8 in the hole view (${await holeNow()})`);
await A.ctx.setOffline(true); await sleep(700);
await pg.locator(".glmap-dock button[aria-label='putts plus']").click().catch(() => {}); await pg.locator(".glmap-dock button[aria-label='putts plus']").click().catch(() => {}); await sleep(400);
ok((await localStats(pg))?.[8]?.putts === 2, `1: offline putts show at once on this device (${JSON.stringify((await localStats(pg))?.[8])})`);
await A.ctx.setOffline(false);
await pg.waitForFunction(() => true); await sleep(5000);
st = await srvStats();
ok(st[8]?.putts === 2 && st[8]?.fir === true && dirs(st) === "LR", `1: offline putts replay on reconnect; directions untouched (${JSON.stringify(st[8])})`);
// a second device of the same account views the live round (it uploads its own, newer snapshot)
const Bdev = await device(); await Bdev.pg.goto(`${base}/#/r/${code}`, { waitUntil: "domcontentloaded" }); await sleep(2500);
ok(dirs(await localStats(Bdev.pg)) === "LR", "1: the other device sees both directions");
await sleep(22000);   // let its throttled account upload happen (20 s), as a real second phone would
await Bdev.pg.reload({ waitUntil: "domcontentloaded" }); await sleep(1500); await Bdev.ctx.close();
// End round on the playing device
await pg.locator("button[aria-label='Leave round']").click(); await sleep(300);
await pg.locator(".sheet .dangerbtn", { hasText: "End round" }).click(); await sleep(2500);
ok((await pg.evaluate((c) => (JSON.parse(localStorage.getItem("gs:rounds") || "[]").find((r) => r.code === c) || {}).endedAt || 0, code)) > 0, "1: the round stays finished on this device after the sync that follows End round");
const cloud = ((await get("/api/account/me", SAM)).rounds || []).find((r) => r.code === code);
ok(cloud && cloud.endedAt > 0 && dirs(cloud.stats?.p1) === "LR", `1: the account copy is finished and keeps both directions (endedAt ${cloud?.endedAt}, ${dirs(cloud?.stats?.p1)})`);
console.log(`  taps to score 8 holes with fairways (strip + dock): ${taps}`);

// ---- 2. My Stats ----
const statsCheck = async (p, label) => {
  await p.goto(`${base}/#/stats`, { waitUntil: "domcontentloaded" });
  await p.waitForSelector(".st-fw-row", { timeout: 12000 }).catch(() => {}); await sleep(500);
  const c = async (k) => Number(((await p.locator(`.st-fw-row.fwr-${k} .st-fw-c`).first().textContent().catch(() => "")) || "NaN").trim());
  const L = await c("left"), Rr = await c("right"), Hh = await c("hit"), U = await c("miss");
  ok(L === 1 && Rr === 1, `2 ${label}: My Stats shows Missed left 1, Missed right 1 (got left ${L}, right ${Rr})`);
  ok(Hh === 4 && U === 0, `2 ${label}: Hit 4, Miss direction not tracked 0 (got ${Hh}, ${U})`);
  const tiles = ((await p.locator(".st-tiles").textContent()) || "").replace(/\s+/g, " ");
  ok(/best round/i.test(tiles) && /finish 9 or 18 holes/.test(tiles), `2 ${label}: the 8-hole round is not a best round (${tiles})`);
  ok(/vs par per hole/i.test(tiles) && !/putts \/ round/.test(tiles), `2 ${label}: no per-round extrapolation; per-hole figures, putts per hole with a labelled estimate (${tiles})`);
  ok(/Partial round/.test(await p.locator(".s9-partial").textContent().catch(() => "")) && /8 holes/.test(await p.locator(".s9-partial").textContent().catch(() => "")), `2 ${label}: the round is labelled partial (8 holes)`);
  ok(/Miss direction not tracked/.test(await p.locator(".st-fw-unk").textContent().catch(() => "")), `2 ${label}: wording 'Miss direction not tracked'`);
};
await statsCheck(pg, "playing device");
if (SHOTS) await pg.screenshot({ path: join(SHOTS, "after_owner_round_stats_390_signature.png"), fullPage: true });
await A.ctx.close();
const C = await device({ round: false }); await C.pg.goto(`${base}/`, { waitUntil: "domcontentloaded" }); await sleep(2500);
await statsCheck(C.pg, "fresh device (account sync)"); await C.ctx.close();

// ---- 3. seeded history: left-out entry, methodology sheet, targets, overflow, screenshots ----
for (const [w, h] of [[390, 844], [320, 568], [1280, 900]]) for (const ap of ["coastal", "apex", "lowpower"]) {
  if (w === 320 && ap !== "coastal") continue;
  const D = await device({ round: false, signedIn: false, w, h, appearance: ap, rounds: seedRounds() });
  const p = D.pg; await p.goto(`${base}/#/stats`, { waitUntil: "domcontentloaded" }); await p.waitForSelector(".st-fw-row"); await sleep(400);
  const tag = `${w} ${ap}`;
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `3 ${tag}: no horizontal overflow`);
  const tiles = ((await p.locator(".st-tiles").textContent()) || "").replace(/\s+/g, " ");
  ok(/best 18/.test(tiles) && /\+8/.test(tiles), `3 ${tag}: best 18 is an actual 18-hole round (${tiles})`);
  const small = await p.evaluate(() => [...document.querySelectorAll(".s9-stats button, .s9-stats select")].filter((e) => e.offsetParent).map((e) => { const r = e.getBoundingClientRect(); return { t: (e.getAttribute("aria-label") || e.textContent || "").trim().slice(0, 24), h: Math.round(r.height), w: Math.round(r.width) }; }).filter((x) => x.h < 44 || x.w < 44));
  ok(small.length === 0, `3 ${tag}: every Stats control >= 44 px (${JSON.stringify(small)})`);
  if (SHOTS) await p.screenshot({ path: join(SHOTS, `after_stats_${w}_${ap}.png`), fullPage: true });
  if (w === 390 && ap === "coastal") {
    await p.locator(".s9-excl-btn").click(); await sleep(200);
    const li = ((await p.locator(".s9-excl-list li").first().textContent()) || "").replace(/\s+/g, " ");
    ok(/Hole 7/.test(li) && /more putts than strokes/.test(li), `3: the left-out entry is named — hole and reason (${li})`);
    if (SHOTS) await p.locator(".s9-excl").screenshot({ path: join(SHOTS, "after_excluded_entry_390_signature.png") });
    await p.locator(".s9-excl-open").first().click(); await sleep(900);
    ok(await p.locator(".rd-title").count() === 1 && /#\/history/.test(p.url()), "3: 'Open round' opens that round in History (the correction path)");
    if (SHOTS) await p.screenshot({ path: join(SHOTS, "after_excluded_entry_history_390_signature.png") });
    await p.goto(`${base}/#/stats`); await p.waitForSelector(".s9-info-btn"); await sleep(300);
    const info = p.locator(".s9-info-btn"); await info.focus(); await p.keyboard.press("Enter"); await p.waitForSelector(".s9-sheet .s9-close", { timeout: 5000 }).catch(() => {}); await sleep(150);
    // The sheet slides up for 350 ms. Measured part-way through, the X is 44px placed at a fractional offset and the browser
    // reports 43.99999 or 44.00001 depending on the frame (seen in a font where the sheet's height is not a whole pixel).
    // So measure it at rest: wait (bounded) for the sheet's entrance animation to end. The assertion is unchanged.
    await p.waitForFunction(() => { const s = document.querySelector(".s9-sheet"); return !!s && s.getAnimations().every((a) => a.playState === "finished" || !Number.isFinite(a.effect?.getComputedTiming().endTime)); }, null, { timeout: 4000 }).catch(() => {});
    const x = await p.locator(".s9-sheet .s9-close").boundingBox();
    ok(await p.locator(".s9-sheet[role='dialog']").count() === 1 && x && x.width >= 44 && x.height >= 44 && await p.locator(".s9-close").getAttribute("aria-label") === "Close", "3: methodology sheet opens with a visible 44x44 X labelled Close");
    if (SHOTS) await p.screenshot({ path: join(SHOTS, "after_method_sheet_390_signature.png") });
    await p.keyboard.press("Escape"); await p.waitForSelector(".s9-sheet", { state: "detached", timeout: 5000 }).catch(() => {}); await sleep(100);
    ok(await p.locator(".s9-sheet").count() === 0 && await p.evaluate(() => document.activeElement?.classList.contains("s9-info-btn")), "3: Escape closes it and focus returns to the info control");
    await info.click(); await sleep(200); await p.locator(".s9-close").click(); await sleep(200);
    ok(await p.locator(".s9-sheet").count() === 0 && /#\/stats/.test(p.url()), "3: the X closes it with no other action");
  }
  ok(!D.errs.length, `3 ${tag}: no page errors ${D.errs[0] || ""}`);
  await D.ctx.close();
}
console.log(`\nSTATS9 app: ${PASS} passed, ${FAIL} failed`);
await browser.close(); server.close(); await mf.dispose();
process.exit(FAIL ? 1 : 0);
