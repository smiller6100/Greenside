// PREM-GOLFER — the premium gate for the everyday golfer's journey, on the real running app (built dist/ + the
// real worker in miniflare; simulated satellite tiles; canned course catalog). Production is never contacted.
//
//   node ux/prem_golfer_app_test.mjs            the gate (every state below, at 390x844 in Coastal / Apex / Low power,
//                                               844x390 landscape, 820x1180 tablet, 1280x800 in Coastal and Apex)
//   node ux/prem_golfer_app_test.mjs --full     the audit matrix: + 1920x1080, Apex at every size, Match system,
//                                               contact sheets (PG_OUT, default /tmp/prem_golfer)
//   --only=id,id   run some states         --evidence   also write the named evidence shots (docs/review/p12/final/premium)
//
// Screens: Home (signed out, signed in with a round to resume, brand-new, Quick, Join), course search (suggestions,
// results, nothing found, search failing, offline), round setup (course picked, tee table, eight golfers), the hole
// view (mapped with imagery, imagery unavailable, no WebGL, course map held, one hole held, unmapped, map service
// slow), score entry (dock, par confirm, per-hole pad), scorecards (four golfers, eight golfers with three-digit
// totals, the cell editor), the live leaderboard, the round summary, the leave sheet, an unknown round and offline.
//
// Every state is driven the way a golfer reaches it, asserts what it must render (exact text / counts), and then
// runs the shared in-page audit (ux/premium_checks.mjs) with an emulated iPhone safe area. A state FAILS on:
// interactive overlap, page-level horizontal overflow, console/page errors, emoji, a popup without a visible
// "Close", a dead end, a number cut off by clipping or an ellipsis, a control or text inside the notch / home
// indicator / landscape side insets, a primary number under 4.5:1, small text under 4.5:1, a tap target under
// 44 px, clipped text, overlapping text, and a layout shift after the screen settles.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { evidenceDir } from "./evidence_dir.mjs";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync, copyFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { deflateSync } from "node:zlib";
import { blockProduction } from "./p12_netguard.mjs";
import { inPageAudit, isConsoleNoise, P0_KINDS, PREM_KINDS, SAFE_INSETS } from "./premium_checks.mjs";
import { freePort } from "./free_port.mjs";
const pw = (await import("playwright").catch(() => import("/opt/npm-tools/node_modules/playwright/index.js"))).default; const { chromium } = pw;
const wsm = await import("ws").catch(() => import("/opt/npm-tools/node_modules/ws/index.js")); const WebSocketServer = wsm.WebSocketServer || wsm.default.WebSocketServer;

const FULL = process.argv.includes("--full"), EVIDENCE = process.argv.includes("--evidence");
const ONLY = (process.argv.find((a) => a.startsWith("--only=")) || "").slice(7);
const TAG = (process.argv.find((a) => a.startsWith("--tag=")) || "").slice(6) || "after";
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.PG_PORT);
const OUT = process.env.PG_OUT || "/tmp/prem_golfer"; const SHOTS = join(OUT, "shots"), SHEETS = join(OUT, "sheets");
const EVID = evidenceDir(ROOT, "p12", "final", "premium");
for (const d of [SHOTS, SHEETS]) mkdirSync(d, { recursive: true }); if (EVIDENCE) mkdirSync(EVID, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL", m); } };

// ---- a valid 256 px PNG tile (so "imagery ok" is a real decoded image) ----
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
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
let ipn = 0;
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
    if (u.pathname.startsWith("/api")) {
      const c = []; for await (const x of req) c.push(x);
      const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: { ...req.headers, "cf-connecting-ip": `198.51.100.${(++ipn) % 250 + 1}` }, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) });
      res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); });
      res.end(Buffer.from(await r.arrayBuffer())); return;
    }
    let p = normalize(join(DIST, decodeURIComponent(u.pathname)));
    if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
    res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.setHeader("cache-control", "no-cache"); res.end(readFileSync(p));
  } catch (e) { res.statusCode = 500; res.end(String(e)); }
});
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => { wss.handleUpgrade(req, socket, head, async (client) => { const early = []; let mws = null; client.on("message", (d) => { const s = typeof d === "string" ? d : d.toString(); if (mws) { try { mws.send(s); } catch { /* */ } } else early.push(s); }); try { const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": "203.0.113.9" } }); mws = r.webSocket; if (!mws) { client.close(); return; } mws.accept(); mws.addEventListener("message", (e) => { try { client.send(e.data); } catch { /* */ } }); mws.addEventListener("close", (e) => { try { const c = Number(e.code); client.close(c >= 4000 && c < 5000 ? c : 1000, e.reason || undefined); } catch { /* */ } }); for (const s of early.splice(0)) { try { mws.send(s); } catch { /* */ } } client.on("close", () => { try { mws.close(); } catch { /* */ } }); } catch { try { client.close(); } catch { /* */ } } }); });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const authH = (a) => (a ? { "x-account-id": a.accountId || a.id, "x-account-secret": a.secret } : {});
const post = async (p, a, b) => J(await mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${(++ipn) % 250 + 1}`, ...authH(a) }, body: JSON.stringify(b || {}) }));

// ---- seed: realistic and awkward on purpose (long names, eight golfers, three-digit totals) ----
const PAR = [4, 5, 4, 3, 4, 4, 5, 3, 4, 4, 4, 5, 3, 4, 4, 3, 5, 4];
const SI = [7, 3, 11, 1, 15, 5, 17, 13, 9, 8, 4, 12, 2, 16, 6, 18, 14, 10];
const HOLES = PAR.map((par, i) => ({ num: i + 1, par, si: SI[i], yards: par === 3 ? 168 + i : par === 5 ? 521 + i : 389 + i }));
const LONGCOURSE = "The Legends at Merrill Hills Country Club and Golf Resort";
const SAM = await post("/api/account/signup", null, { username: "samrivera", password: "secret123", name: "Sam Rivera" });
const NEWB = await post("/api/account/signup", null, { username: "jordannew", password: "secret123", name: "Jordan Ellis" });
const accOf = (a) => ({ id: a.accountId, secret: a.secret, name: a.name, username: a.username });
const LAT0 = 43.17, LNG0 = -88.145, YD_LAT = 111320 * 1.0936133, ydLng = (lat) => YD_LAT * Math.cos(lat * Math.PI / 180);
const offs = (p, b, y) => [p[0] + (y * Math.cos(b * Math.PI / 180)) / YD_LAT, p[1] + (y * Math.sin(b * Math.PI / 180)) / ydLng(p[0])];
const HOLEMAP = { available: true, counts: { holes: 18 }, holes: HOLES.map((h, i) => { const tee = [LAT0 + (i % 6) * 0.009, LNG0 + Math.floor(i / 6) * 0.014], b = (i * 47) % 360, g = offs(tee, b, h.yards - 8); return { ref: h.num, par: h.par, tee, greenC: g, green: [offs(g, b, -14), offs(g, b + 90, 11), offs(g, b, 14), offs(g, b - 90, 11)], line: [tee, g], fairways: [[offs(tee, b, 60), offs(offs(tee, b, 60), b + 90, 20), offs(g, b + 180, 40), offs(offs(g, b + 180, 40), b - 90, 20)]], rough: [], tees: [], hazards: [], teeToGreenYds: h.yards - 8 }; }) };
async function roundWs(code) { const r = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } }); const ws = r.webSocket; ws.accept(); await sleep(30); return ws; }
async function seedScores(code, rows) { const ws = await roundWs(code); for (const [pid, arr] of rows) arr.forEach((v, i) => { if (v != null) ws.send(JSON.stringify({ type: "score", playerId: pid, hole: i + 1, strokes: v })); }); await sleep(500); try { ws.close(); } catch { /* */ } }
const P4 = [{ id: "p1", name: "Sam Rivera", hcp: 11 }, { id: "p2", name: "Alexandra Montgomery-Fitzgerald", hcp: 18 }, { id: "p3", name: "Bo Lee", hcp: 4 }, { id: "p4", name: "Christopher Duarte-Villanueva", hcp: 36 }];
const P8 = [...P4, { id: "p5", name: "Dee Moss", hcp: 22 }, { id: "p6", name: "Maximilian Featherstonehaugh", hcp: 28 }, { id: "p7", name: "Cy Park", hcp: 14 }, { id: "p8", name: "Wilhelmina Vanderbilt-Rothschild", hcp: 40 }];
const mk = (o) => post("/api/round", null, { name: "Saturday Group", courseName: "Pinecrest Golf Club", customCard: { reason: "test scorecard" }, lat: LAT0, lng: LNG0, teeName: "Blue", players: P4, course: HOLES, formats: { net: true }, handicapMode: "full", ...o });
const live = await mk({});
await seedScores(live.code, P4.map((p, k) => [p.id, PAR.map((v, i) => (i < 6 ? v + ((i + k) % 3 === 0 ? 1 : 0) : null))]));
const big = await mk({ name: "Member-Guest Shootout", courseName: LONGCOURSE, players: P8 });   // eight golfers, every total in three digits
await seedScores(big.code, P8.map((p, k) => [p.id, PAR.map((v, i) => v + 2 + ((i + k) % 4 === 0 ? 2 : 0) + (i === 7 ? 6 : 0))]));
const done = await mk({ name: "Finished Round", players: P4.slice(0, 2), teeName: "White", formats: { gross: true }, handicapMode: "gross" });
await seedScores(done.code, [["p1", PAR.map((v, i) => v + (i % 4 === 0 ? 1 : 0))], ["p2", PAR.map((v, i) => v + (i % 3 === 0 ? 1 : 0))]]);
const nomap = await mk({ lat: undefined, lng: undefined, name: "No Map Round" });   // a course the app has no location for
const day = 86400000, now = Date.now();
const mkRec = (code, course, daysAgo, scores, extra = {}) => ({ code, me: "p1", courseName: course, customCard: { reason: "test scorecard" }, name: course, players: [{ id: "p1", name: "Sam Rivera", hcp: 11 }], course: HOLES.slice(0, scores.length), scores: { p1: Object.fromEntries(scores.map((v, i) => [i + 1, v])) }, endedAt: now - daysAgo * day, savedAt: now - daysAgo * day, ...extra });
const ROUNDS = [
  mkRec(done.code, "Pinecrest Golf Club", 1, PAR.map((v, i) => v + (i % 4 === 0 ? 1 : 0))),
  mkRec("RHIST02", LONGCOURSE, 9, PAR.map((v) => v + 2)),
  { code: live.code, me: "p1", courseName: "Pinecrest Golf Club", customCard: { reason: "test scorecard" }, name: "Saturday Group", course: HOLES, players: P4, scores: { p1: { 1: 5, 2: 5, 3: 4, 4: 4, 5: 4, 6: 5 } }, savedAt: now - 3600000 },
];
// canned catalog (search / nearby / detail): the provider is not part of this gate, the picker's rendering is
const tee = (name, add, rating, slope) => { const holes = HOLES.map((h) => ({ ...h, yards: h.yards + add })); return { name, total: holes.reduce((s, h) => s + h.yards, 0), rating, slope, holes }; };
const CAT = {
  pin1: { id: "pin1", name: "Pinecrest Golf Club", where: "Menomonee Falls, WI", lat: LAT0, lng: LNG0, holes: HOLES, tees: [tee("Black", 40, 74.6, 141), tee("Blue", 0, 72.3, 131), tee("White", -30, 70.1, 124), tee("Gold", -70, 67.9, 117), tee("Red", -110, 70.4, 122)], defaultTee: "White" },
  leg1: { id: "leg1", name: LONGCOURSE, where: "Waukesha, Wisconsin, United States", lat: 43.01, lng: -88.31, holes: HOLES, tees: [tee("Championship", 60, 75.1, 145), tee("Member", 0, 71.9, 130)], defaultTee: "Member" },
};
const SEARCHABLE = [...Object.values(CAT), { id: "wan1", name: "Wanaki Golf Course", where: "Menomonee Falls, WI", lat: 43.1701, lng: -88.1702 }, { id: "bw1", name: "Blackwolf Run (River)", where: "Kohler, WI", lat: 43.74, lng: -87.78 }];
console.log("seed:", JSON.stringify({ live: live.code, big: big.code, done: done.code, nomap: nomap.code }));

const IDS = {
  out: { acct: null },
  in: { acct: accOf(SAM), rounds: ROUNDS, round: [[live.code, live.adminToken], [big.code, big.adminToken], [done.code, done.adminToken], [nomap.code, nomap.adminToken]] },
  new: { acct: accOf(NEWB) },
};

// ---- states ----
const S = [];
const add = (id, who, hash, o = {}) => S.push({ id, who, hash, ...o });
const T = (pg) => pg.evaluate(() => document.body.innerText);
const startTab = (pg) => pg.getByRole("button", { name: "Start", exact: true }).click();
const search = async (pg, q) => { await startTab(pg); await pg.locator(".cpi .searchbox input").click(); await pg.locator(".cpi .searchbox input").fill(q); };
const pick = async (pg, q, name) => { await search(pg, q); await pg.locator(".cpi button.srow", { hasText: name }).first().click(); await pg.waitForSelector(".coursecard"); };
const play = (pg) => pg.locator("nav.tabs button", { hasText: "Hole" }).click();
const card = async (pg) => { await play(pg); await pg.locator(".oc-nav button", { hasText: "Scorecard" }).click(); await pg.waitForSelector(".scard"); };
const has = (re) => async (pg) => { const t = await T(pg); return re.test(t) ? "" : `expected ${re} in: ${t.replace(/\s+/g, " ").slice(0, 160)}`; };
const count = (sel, n) => async (pg) => { const c = await pg.locator(sel).count(); return c === n ? "" : `expected ${n} x ${sel}, got ${c}`; };
const all = (...fs) => async (pg) => { for (const f of fs) { const m = await f(pg); if (m) return m; } return ""; };

// Home
add("home_out", "out", "#/", { expect: all(count(".seg.big .seg-btn", 3), has(/Start\s+Quick\s+Join/)) });
add("home_in", "in", "#/", { expect: all(has(/Resume round\s+Pinecrest Golf Club/), count(".seg.big .seg-btn", 3)) });
add("home_new", "new", "#/", { expect: count(".seg.big .seg-btn", 3) });
add("home_quick_denied", "in", "#/", { act: async (pg) => { await pg.getByRole("button", { name: "Quick", exact: true }).click(); await pg.waitForSelector(".qfallback"); }, expect: has(/Blank round/) });
add("home_join", "out", "#/", { act: async (pg) => { await pg.getByRole("button", { name: "Join", exact: true }).click(); }, expect: has(/Join round/) });
add("home_join_bad", "out", "#/", { expect4xx: true, act: async (pg) => { await pg.getByRole("button", { name: "Join", exact: true }).click(); await pg.locator(".code-in").fill("ZZZZ"); await pg.getByRole("button", { name: "Join round", exact: true }).click(); await pg.waitForFunction(() => /Round not found/.test(document.body.innerText)); }, expect: all(has(/Round not found/), async (pg) => ((await pg.locator("button:visible, a[href]:visible").count()) >= 1 ? "" : "an unknown code leaves no way back")) });
add("home_offline", "in", "#/", { offline: true, expect: count(".seg.big .seg-btn", 3) });
// Course search and picker
add("search_suggest", "in", "#/", { act: async (pg) => { await startTab(pg); await pg.locator(".cpi .searchbox input").click(); await pg.waitForSelector(".cpi .nearby"); }, geo: true, expect: has(/near you/i) });
add("search_results", "in", "#/", { act: async (pg) => { await search(pg, "golf"); await pg.waitForSelector(".cpi button.srow"); }, expect: count(".cpi button.srow", 3) });
add("search_none", "in", "#/", { act: async (pg) => { await search(pg, "zzzzqq"); await pg.waitForSelector(".cpi .cpi-msg"); }, expect: count(".cpi button.srow", 0) });
add("search_error", "in", "#/", { catalog: "fail", expect5xx: true, act: async (pg) => { await search(pg, "pine"); await pg.waitForSelector(".cpi .cpi-msg"); }, expect: count(".cpi .cpi-msg", 1) });
add("search_offline", "in", "#/", { offline: true, act: async (pg) => { await search(pg, "pine"); await pg.waitForSelector(".cpi .cpi-msg"); }, expect: count(".cpi .cpi-msg", 1) });
// Round setup
add("setup_course", "in", "#/", { act: async (pg) => { await pick(pg, "pine", "Pinecrest"); }, expect: has(/18 holes · Par 72 · White/) });
add("setup_longcourse", "in", "#/", { act: async (pg) => { await pick(pg, "legends", "Legends"); }, expect: has(/18 holes · Par 72 · Member/) });
add("setup_tees", "in", "#/", { act: async (pg) => { await pick(pg, "pine", "Pinecrest"); await pg.locator("button.addp", { hasText: /Tees and scorecard/ }).click(); await pg.waitForSelector(".cardgrid table.cg"); }, expect: count(".cardgrid th.cg-rl.tee", 10) });
add("setup_players8", "in", "#/", { act: async (pg) => { await pick(pg, "pine", "Pinecrest"); for (const p of P8.slice(1)) { await pg.locator("button.addgolfers").click(); await pg.locator(".ag-search input").fill(p.name); await pg.getByRole("button", { name: `Add \u201c${p.name}\u201d as a guest` }).click(); await pg.getByRole("button", { name: "Add 1", exact: true }).click(); await pg.waitForSelector(".ag-search", { state: "detached" }); } }, expect: count(".selp .selp-nm", 7) });
add("setup_addgolfers", "in", "#/", { act: async (pg) => { await pick(pg, "pine", "Pinecrest"); await pg.locator("button.addgolfers").click(); await pg.waitForSelector(".ag-search input"); }, expect: count(".ag-search input", 1) });
// the sheet with golfers already picked: the selected cards that take a golfer back out are controls like any other
add("setup_golferchips", "in", "#/", { act: async (pg) => { await pick(pg, "pine", "Pinecrest"); await pg.locator("button.addgolfers").click(); for (const p of P8.slice(1, 4)) { await pg.locator(".ag-search input").fill(p.name); await pg.getByRole("button", { name: `Add \u201c${p.name}\u201d as a guest` }).click(); } await pg.waitForSelector('.ag-row[aria-pressed="true"] >> nth=2'); }, expect: count('.ag-row[aria-pressed="true"]', 3) });
// Hole view
const HOLE = { openScore: true, ready: ".glmap-dock, [data-testid=no-distances], [data-testid=map-withheld], [data-testid=hole-withheld], .holemap-empty" };
add("hole_mapped", "in", "#/r/LIVE", { ...HOLE, tiles: "ok", img: "ok", expect: all(count(".glmap .gp-dist .dist-row b", 3), has(/Esri/)) });
add("hole_imagery_out", "in", "#/r/LIVE", { ...HOLE, tiles: "fail", img: "unavailable", expect: all(count(".glmap .gp-dist .dist-row b", 3), has(/Satellite view unavailable/)) });
add("hole_no_webgl", "in", "#/r/LIVE", { ...HOLE, tiles: "ok", noGl: true, ready: ".glmap-plain", expect: count(".glmap-plain .pl-green", 1) });
add("hole_course_held", "in", "#/r/LIVE", { ...HOLE, holemap: "withheld", expect: all(count("[data-testid=map-withheld]", 1), has(/No hole map for this course yet\. Scoring works as normal\./)) });
add("hole_unmapped", "in", "#/r/LIVE", { ...HOLE, holemap: "none", expect: all(count("[data-testid=no-distances]", 1), has(/Distances aren't available for this course yet\. Scoring works as normal\./)) });
add("hole_one_unmapped", "in", "#/r/LIVE", { ...HOLE, holemap: "partial", expect: has(/Distances aren't available for hole 7 yet\. Scoring works as normal\./) });
add("hole_map_slow", "in", "#/r/LIVE", { ...HOLE, holemap: "error", expect: has(/Couldn't load the hole map/) });
add("hole_no_location", "in", "#/r/NOMAP", { ...HOLE, holemap: "none", expect: has(/Scoring works as normal\./) });
add("hole_big8", "in", "#/r/BIG", { ...HOLE, tiles: "ok", img: "ok", expect: count(".glmap .gp-dist .dist-row b", 3) });
add("hole_pad", "in", "#/r/LIVE", { ...HOLE, fresh: true, tiles: "ok", img: "ok", act: async (pg) => { await pg.waitForSelector(".glmap-dock button.gdk-num", { timeout: 25000 }); await pg.locator(".glmap-dock button.gdk-num").first().click(); await pg.waitForSelector(".glmap-dock span.gdk-num"); }, expect: all(count(".glmap-dock span.gdk-num", 1), async (pg) => { const v = ((await pg.locator(".glmap-dock span.gdk-num b").textContent()) || "").trim(); return v === "5" ? "" : `recording par on hole 7 should show 5, shows ${v}`; }) });
// Scorecards and score entry
add("scorecard4", "in", "#/r/LIVE", { act: card, ready: ".scard", expect: has(/Alexandra Montgomery-Fitzgerald|A\. Montgomery/) });
add("scorecard8", "in", "#/r/BIG", { act: card, ready: ".scard", expect: has(/1\d\d/) });
add("score_editor", "in", "#/r/LIVE", { act: async (pg) => { await card(pg); await pg.locator(".scard-cell").nth(2).click(); await pg.waitForSelector(".cellcard"); }, ready: ".cellcard", expect: count(".cellcard", 1) });
add("score_editor_big", "in", "#/r/BIG", { act: async (pg) => { await card(pg); await pg.locator(".scard-cell").nth(7).click(); await pg.waitForSelector(".cellcard"); }, ready: ".cellcard", expect: count(".cellcard", 1) });
// Live leaderboard, summary, leave, errors
add("board4", "in", "#/r/LIVE", { act: async (pg) => { await pg.locator(".oc-nav button", { hasText: "Scorecard" }).click(); await pg.locator(".oc-seg [data-sec=net]").click(); }, expect: has(/Sam Rivera/) });
add("board8", "in", "#/r/BIG", { act: async (pg) => { await pg.locator(".oc-nav button", { hasText: "Scorecard" }).click(); await pg.locator(".oc-seg [data-sec=net]").click(); }, expect: has(/Wilhelmina Vanderbilt-Rothschild/) });
add("summary_done", "in", "#/r/DONE", { expect: has(/Sam Rivera/) });
add("leave_sheet", "in", "#/r/LIVE", { act: async (pg) => { await pg.locator("nav.tabs button", { hasText: "Leave" }).click(); await pg.waitForSelector("[data-testid=leave-sheet]"); }, expect: all(has(/Leave — keep it/), has(/End round/)) });
add("round_unknown", "out", "#/r/ZZZZZZ", { expect4xx: true, expect: count("button, a[href]", 1, true) });
// the round is still connecting (the socket never answers) and nothing is cached: Home is offered, never a dead end
add("round_opening", "new", "#/r/LIVE", { wsHang: true, settle: 3600, expect: all(has(/Opening round/), async (pg) => ((await pg.getByRole("button", { name: "Home", exact: true }).count()) === 1 ? "" : "no Home on a noticeable wait")) });
add("round_offline", "in", "#/r/LIVE", { offline: true, openScore: true, tiles: "ok", expect: has(/Sam Rivera|Hole/) });
S.find((s) => s.id === "round_unknown").expect = async (pg) => ((await pg.locator("button:visible, a[href]:visible").count()) >= 1 ? "" : "an unknown round offers no way back");
const fill = (h) => h.replace("LIVE", live.code).replace("BIG", big.code).replace("DONE", done.code).replace("NOMAP", nomap.code);
const STATES = S.filter((s) => !ONLY || ONLY.split(",").includes(s.id));

// ---- matrix ----
const V = { "390": [390, 844], "land": [844, 390], "820": [820, 1180], "1280": [1280, 800], "1920": [1920, 1080] };
const GATE_COMBOS = [["390", "coastal"], ["390", "apex"], ["390", "lowpower"], ["land", "coastal"], ["820", "coastal"], ["1280", "coastal"], ["1280", "apex"]];
const FULL_COMBOS = [...GATE_COMBOS, ["390", "system"], ["land", "apex"], ["land", "lowpower"], ["820", "apex"], ["820", "lowpower"], ["1280", "lowpower"], ["1920", "coastal"], ["1920", "apex"]];
const COMBOS = FULL ? FULL_COMBOS : GATE_COMBOS;
const cname = ([v, ap]) => `${v}-${ap}`;

// WebGL (the hole map) may run in software; ordinary drawing must NOT be moved onto that emulation. With
// --use-angle=swiftshader every blur and shadow was emulated: on a GitHub runner a sheet over a page stopped the browser
// drawing for 10 to 86 seconds and clicks timed out (docs/PROCESS_EFFICIENCY.md section 12).
// PG_PROBE=1 prints per cell the longest gap between drawn frames, the longest main-thread block and the WebGL contexts.
const PROBE = process.env.PG_PROBE === "1";
const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
// A step that timed out says why: Playwright's own call log, what the screen was showing, whether the page was still
// drawing frames, and the longest time this process (it is also the web server) stopped answering. Nothing here decides
// pass or fail; without it a job log only says "Timeout 8000ms exceeded".
let lagMax = 0, lagAt = Date.now(); setInterval(() => { const n = Date.now(); lagMax = Math.max(lagMax, n - lagAt - 250); lagAt = n; }, 250).unref();
async function describeStep(pg, e) {
  const log = String(e.message || e).replace(/\u001b\[[0-9;]*m/g, "").split("\n").map((l) => l.trim()).filter(Boolean).join(" / ");
  const page = await Promise.race([pg.evaluate(() => new Promise((res) => { const t = performance.now(); let f = -1; requestAnimationFrame(() => { f = Math.round(performance.now() - t); });
    setTimeout(() => res({ frameMs: f, dialogs: document.querySelectorAll("[role=dialog]").length, text: (document.body.innerText || "").replace(/\s+/g, " ").slice(0, 160) }), 1000); })).catch((x) => ({ gone: String(x).slice(0, 80) })), sleep(4000).then(() => ({ unresponsive: true }))]);
  return `${log.length > 560 ? log.slice(0, 280) + " ... " + log.slice(-280) : log} | page ${JSON.stringify(page)} | longest server stall ${lagMax} ms`;
}
async function openState(st, [vk, ap]) {
  const [w, h] = V[vk]; let id = IDS[st.who]; const phone = Math.min(w, h) < 500; let hash = fill(st.hash);
  // a state that WRITES a score gets its own round, so every cell starts from the same card (hole 7, par 5, unscored)
  if (st.fresh) { const r = await mk({}); await seedScores(r.code, P4.map((p, k) => [p.id, PAR.map((v, i) => (i < 6 ? v + ((i + k) % 3 === 0 ? 1 : 0) : null))])); id = { ...id, rounds: [], round: [[r.code, r.adminToken]] }; hash = `#/r/${r.code}`; }
  const ctx = await browser.newContext({ colorScheme: ap === "system" ? "dark" : "light", viewport: { width: w, height: h }, deviceScaleFactor: w >= 1000 ? 1 : 2, hasTouch: w < 1000, serviceWorkers: st.offline ? "allow" : "block", ...(st.geo ? { permissions: ["geolocation"], geolocation: { latitude: LAT0 + 0.01, longitude: LNG0, accuracy: 10 } } : {}) });
  await blockProduction(ctx);
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|nominatim|\/api\/weather|\/api\/geocode/, (r) => r.abort());
  await ctx.route(/\/api\/holemap/, (r) => { const m = st.offline ? "error" : st.holemap || "ok";
    if (m === "error") return r.abort("failed");
    const body = m === "none" ? { available: false } : m === "withheld" ? { available: true, guidance: "withheld", holes: [] } : m === "partial" ? { ...HOLEMAP, holes: HOLEMAP.holes.filter((x) => x.ref !== 7) } : HOLEMAP;
    return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) }); });
  await ctx.route(/server\.arcgisonline\.com/, async (r) => { await sleep(20); if (st.tiles === "ok") return r.fulfill({ status: 200, contentType: "image/png", headers: { "access-control-allow-origin": "*" }, body: TILE }).catch(() => {}); return r.fulfill({ status: 503, body: "no" }).catch(() => {}); });
  await ctx.route(/\/api\/courses\//, (r) => { const u = new URL(r.request().url()); const json = (o, s = 200) => r.fulfill({ status: s, contentType: "application/json", body: JSON.stringify(o) });
    if (st.offline) return r.abort("internetdisconnected");
    if (st.catalog === "fail") return json({ error: "unavailable" }, 503);
    if (u.pathname === "/api/courses/search") { const q = (u.searchParams.get("q") || "").toLowerCase(); return json({ courses: SEARCHABLE.filter((c) => c.name.toLowerCase().includes(q)).map(({ id, name, where, lat, lng }) => ({ id, name, where, lat, lng })) }); }
    if (u.pathname === "/api/courses/nearby") return json({ courses: SEARCHABLE.slice(0, 3).map(({ id, name, where, lat, lng }, i) => ({ id, name, where, lat, lng, distance: 900 + i * 2400 })) });
    const m = u.pathname.match(/^\/api\/courses\/([a-z0-9]+)$/); if (m && CAT[m[1]]) return json(CAT[m[1]]); if (m) return json({ error: "not found" }, 404);
    return r.fallback(); });
  if (st.wsHang) await ctx.routeWebSocket(/\/api\/round\//, () => { /* accepted by the browser, never connected to the server */ });
  if (st.noGl) await ctx.addInitScript(() => { const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...a) { return /webgl/i.test(String(t)) ? null : g.call(this, t, ...a); }; });
  await ctx.addInitScript(([seed, apx, os, hole]) => {
    if (sessionStorage.getItem("__pg_seeded")) return; sessionStorage.setItem("__pg_seeded", "1");
    try { localStorage.clear();
      if (seed.acct) localStorage.setItem("gs:account", JSON.stringify(seed.acct));
      if (apx !== "coastal") localStorage.setItem("gs:appearance", apx);
      if (seed.rounds) localStorage.setItem("gs:rounds", JSON.stringify(seed.rounds));
      for (const [c, t] of seed.round || []) { localStorage.setItem(`gs:me:${c}`, "p1"); localStorage.setItem(`gs:claimed:${c}`, "1"); localStorage.setItem(`gs:creator:${c}`, "1"); localStorage.setItem(`gs:admin:${c}`, t); if (os) sessionStorage.setItem(`gs:openScore:${c}`, "1"); }
    } catch { /* */ }
  }, [id, ap, !!st.openScore]);
  await ctx.addInitScript(() => { window.__pg = { cls: 0, shifts: [], armed: false }; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput && window.__pg.armed) { window.__pg.cls += e.value; window.__pg.shifts.push(Math.round(e.value * 1000) / 1000); } }).observe({ type: "layout-shift", buffered: true }); } catch { /* */ } });
  if (PROBE) await ctx.addInitScript(() => { const g = window.__g = { gap: 0, block: 0, gl: 0 }; let l = performance.now(), m = l; const f = () => { const n = performance.now(); g.gap = Math.max(g.gap, n - l); l = n; requestAnimationFrame(f); }; requestAnimationFrame(f);
    setInterval(() => { const n = performance.now(); g.block = Math.max(g.block, n - m - 50); m = n; }, 50); const o = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...a) { if (/webgl/.test(t)) g.gl++; return o.call(this, t, ...a); }; });
  const pg = await ctx.newPage(); pg.setDefaultTimeout(8000);
  // an iPhone's safe area (notch / home indicator / landscape sides): the app's env(safe-area-inset-*) must respond
  const safe = phone ? (w > h ? SAFE_INSETS.landscape : SAFE_INSETS.portrait) : null;
  if (safe) { const cdp = await ctx.newCDPSession(pg); await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: safe }); }
  const errs = [];
  pg.on("pageerror", (e) => errs.push({ kind: "page-error", text: String(e.message || e).slice(0, 200) }));
  pg.on("console", (m) => { if (m.type() !== "error") return; const loc = m.location()?.url || ""; const t = m.text(); if (isConsoleNoise(t, loc, st.expect4xx)) return; if (st.expect5xx && /status of 503/.test(t)) return; if (st.offline) return; errs.push({ kind: "console-error", text: (t + " @" + loc.replace(base, "")).slice(0, 220) }); });
  await pg.goto(base + "/" + hash, { waitUntil: "domcontentloaded", timeout: 20000 });
  await pg.waitForFunction(() => !document.getElementById("boot") && (document.body.innerText || "").trim().length > 20, null, { timeout: 15000 }).catch(() => {});
  if (st.offline) { await Promise.race([pg.evaluate(() => navigator.serviceWorker && navigator.serviceWorker.ready.then(() => true)).catch(() => {}), sleep(3000)]); await sleep(400); await ctx.setOffline(true); await sleep(600); }
  let actErr = "";
  if (st.act) { try { await st.act(pg); } catch (e) { actErr = await describeStep(pg, e); } }
  if (st.ready) await pg.waitForSelector(st.ready, { timeout: 25000 }).catch(() => { actErr = actErr || `never ready: ${st.ready}`; });
  if (st.img) await pg.waitForFunction((x) => [...document.querySelectorAll(".glmap")].some((e) => e.getBoundingClientRect().height > 0 && e.getAttribute("data-img") === x), st.img, { timeout: 15000 }).catch(() => { actErr = actErr || `imagery never ${st.img}`; });
  await pg.waitForFunction(() => ![...document.querySelectorAll("p,span,div,em,small")].some((e) => e.children.length === 0 && /^(Loading|Connecting|Fetching)\b/i.test((e.textContent || "").trim()) && e.getBoundingClientRect().height > 0), null, { timeout: 8000 }).catch(() => {});
  await sleep(st.settle || 500);
  // settled: from here nothing may move (layout shift on a screen the golfer is already reading)
  await pg.evaluate(() => { window.__pg.armed = true; }); await sleep(900);
  return { ctx, pg, errs, actErr, safe };
}

// ---- run ----
const findings = []; const cells = [];
const GRID_CELL = /^(button\.scard-tap|input\.dim|input)$/;
const FAIL_KINDS = new Set([...P0_KINDS, ...PREM_KINDS, "low-contrast", "tap-target", "clipped-text", "text-overlap", "flow-step-failed", "expectation"]);
async function auditOne(st, combo) {
  const cn = cname(combo); const F = (kind, sig, detail) => findings.push({ state: st.id, combo: cn, kind, sig, detail });
  let o; try { o = await openState(st, combo); } catch (e) { F("page-error", "harness", { text: String(e).slice(0, 200) }); return; }
  const { ctx, pg, errs, actErr, safe } = o;
  if (PROBE) { const g = await Promise.race([pg.evaluate(() => window.__g).catch(() => null), sleep(4000).then(() => null)]); console.log(`PROBE ${new Date().toISOString()} ${st.id} ${cn} ${g ? `frame-gap ${Math.round(g.gap)} main-block ${Math.round(g.block)} webgl ${g.gl}` : "no answer"}${actErr ? " STEP-FAILED" : ""}`); }
  try {
    if (actErr) F("flow-step-failed", "act", { text: actErr });
    if (st.expect && !actErr) { const m = await st.expect(pg).catch((e) => String(e).slice(0, 160)); if (m) F("expectation", "expect", { text: m }); }
    const a = await pg.evaluate(inPageAudit, { safe }).catch((e) => ({ error: String(e).slice(0, 200) }));
    const cls = await pg.evaluate(() => window.__pg).catch(() => ({ cls: 0, shifts: [] }));
    const file = `${st.id}__${cn}.png`; await pg.screenshot({ path: join(SHOTS, file) }).catch(() => {});
    if (a.error) F("page-error", "audit", { text: a.error });
    else {
      if (a.overflow) F("h-overflow", a.overflow.culprits[0] || "page", a.overflow);
      for (const x of a.overlapI) F("overlap-interactive", x.sig, x);
      for (const x of a.overlapT) F("text-overlap", x.sig, x);
      for (const x of a.clipped) F("clipped-text", x.sig, x);
      for (const x of a.truncated) F(x.num ? "truncated-number" : "truncated", x.sig, x);
      // Grid cells (a scorecard cell, a tee-table number) are as wide as their column: nine holes and a total cannot
      // each be 44 pt wide on a phone. They must still be 44 pt TALL, and each opens a full-size editor or a keypad.
      for (const x of a.small) { if (GRID_CELL.test(x.sig) && x.h >= 43.5) continue; F("tap-target", x.sig, x); }
      for (const x of a.contrast) F(x.number ? "low-contrast-number" : "low-contrast", x.sig, x);
      for (const x of a.emoji) F("emoji", x.sig, x);
      for (const x of a.noClose) F("popup-no-close", x.sig, x);
      if (a.deadEnd) F("dead-end", "screen", a.deadEnd);
      for (const x of a.safeArea) { if (/^canvas\.maplibregl-canvas@/.test(x.sig)) continue; /* the map itself is full-bleed by design; its controls are not */ F("safe-area", x.sig, x); }
      for (const x of a.dupes) F("duplicate-control", x.sig, x);
      for (const x of a.nested || []) F("nested-action", x.sig, x);
      if (cls.cls > 0.05) F("layout-shift", "cls", { cls: Math.round(cls.cls * 1000) / 1000, shifts: cls.shifts.slice(0, 6) });
    }
    for (const e of errs) F(e.kind, e.text.slice(0, 60), e);
    cells.push({ state: st.id, combo: cn, shot: file });
  } finally { await ctx.close().catch(() => {}); }
}
const jobs = []; for (const s of STATES) for (const c of COMBOS) jobs.push([s, c]);
const CONC = Number(process.env.PG_CONC || 4); let ji = 0; const t0 = Date.now();
await Promise.all(Array.from({ length: CONC }, async () => { while (ji < jobs.length) { const [s, c] = jobs[ji++]; await auditOne(s, c); } }));
console.log(`matrix: ${jobs.length} cells (${STATES.length} states x ${COMBOS.length} viewport/appearance combos) in ${Math.round((Date.now() - t0) / 1000)} s`);

// ---- contact sheets (full mode) + evidence ----
if (FULL || process.env.PG_SHEETS) {
  const sc = await browser.newContext({ viewport: { width: 1800, height: 900 } }); await blockProduction(sc); const sp = await sc.newPage();
  for (const s of STATES) {
    const html = COMBOS.map((c) => { const f = join(SHOTS, `${s.id}__${cname(c)}.png`); return existsSync(f) ? `<figure><img src="data:image/png;base64,${readFileSync(f).toString("base64")}" style="height:${V[c[0]][1] > V[c[0]][0] ? 520 : 300}px"><figcaption>${cname(c)}</figcaption></figure>` : ""; }).join("");
    await sp.setContent(`<html><body style="margin:0;background:#1d1f1e;font:13px system-ui;color:#eee"><h3 style="margin:8px 12px">${s.id}</h3><div style="display:flex;flex-wrap:wrap;gap:8px;padding:0 12px 12px;align-items:flex-start">${html}</div><style>figure{margin:0}img{display:block;border:1px solid #444}figcaption{padding:2px 0}</style></body></html>`);
    await sp.screenshot({ path: join(SHEETS, `${s.id}.jpg`), type: "jpeg", quality: 70, fullPage: true }).catch(() => {});
  }
  await sc.close();
}
if (EVIDENCE) for (const c of cells) { const [v, ap] = c.combo.split("-"); if ((v === "390" && (ap === "coastal" || ap === "apex")) || (v === "land" && ap === "coastal") || (v === "1280" && ap === "coastal") || (v === "820" && ap === "coastal")) copyFileSync(join(SHOTS, c.shot), join(EVID, `golfer_${TAG}_${c.shot}`)); }
await browser.close(); server.close(); await mf.dispose();

// ---- results: one assertion per (state x combo x failing kind) ----
const kinds = [...FAIL_KINDS];
for (const s of STATES) for (const c of COMBOS) { const cn = cname(c);
  if (!cells.some((x) => x.state === s.id && x.combo === cn)) { FAIL++; console.log(`  FAIL ${s.id} ${cn}: state did not open`); continue; }
  for (const k of kinds) { const hit = findings.filter((f) => f.state === s.id && f.combo === cn && f.kind === k);
    ok(hit.length === 0, `${s.id} ${cn} ${k} x${hit.length}: ${hit.slice(0, 3).map((h) => h.sig + " " + JSON.stringify(h.detail).slice(0, k === "flow-step-failed" ? 1000 : 150)).join(" | ")}`); } }
const by = {}; for (const f of findings) by[f.kind] = (by[f.kind] || 0) + 1;
writeFileSync(join(OUT, "results.json"), JSON.stringify({ at: new Date().toISOString(), mode: FULL ? "full" : "gate", combos: COMBOS.map(cname), states: STATES.map((s) => s.id), cells: cells.length, byKind: by, findings }, null, 1));
console.log("findings by kind:", JSON.stringify(by), "(reported only: truncated, duplicate-control, nested-action)");
console.log(`\nPremium golfer gate (${FULL ? "full" : "gate"}): ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
