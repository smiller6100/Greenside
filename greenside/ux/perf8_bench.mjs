// PERF8 — reusable performance benchmark for GS2 (load + real interaction latency + bundle sizes).
//
//   node ux/perf8_bench.mjs --label=before        full run, writes docs/review/perf8/bench_before.json
//   node ux/perf8_bench.mjs --label=after         same, bench_after.json
//   node ux/perf8_bench.mjs --compare=before,after   writes docs/review/perf8/BENCH_COMPARE.md from two JSON files
//   env: PB_RUNS (default 5), PB_PORT (default 8951), PB_ONLY=<id,id> (scenarios), PB_PROFILES=none,cpu4,mobile
//
// Needs dist/ + worker_bundle.mjs (npx vite build; npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs).
//
// What it measures, and how it differs from the premium audit's timing pass:
//  - LOAD: navigation start -> the route's meaningful content (route selector visible, no boot splash, no
//    visible "Loading/Connecting"), plus FCP, long tasks, CLS, JS/CSS bytes actually transferred (compressed:
//    the static server serves gzip like the CDN does) and /api request count. COLD = fresh browser context
//    (empty HTTP cache). WARM = the same context reloaded (immutable hashed assets come from the HTTP cache;
//    index.html revalidates). Service workers are blocked so the numbers are about the app, not the SW cache.
//  - INTERACTION: REAL tap -> visible feedback, measured IN THE PAGE: the pointerdown event's timestamp to the
//    first animation frame in which the expected UI is on screen. No scripted waits are inside the number
//    (Playwright's actionability checks happen before the pointerdown and are excluded).
//  - Profiles: "none" (desktop-class CPU, no network throttle), "cpu4" (4x CPU slowdown = mid-range phone, the
//    Lighthouse mobile CPU profile), "mobile" (4x CPU + slow-4G network: 150 ms RTT, 1.6 Mb/s down).
//  - Every number is reported as median and p95 over PB_RUNS runs (>= 5).
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync, readdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { gzipSync, brotliCompressSync } from "node:zlib";
const ROOT = process.cwd(), DIST = process.env.PB_DIST || join(ROOT, "dist"), OUT = join(ROOT, "docs", "review", "perf8");
mkdirSync(OUT, { recursive: true });
const arg = (k) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || "").slice(k.length + 3);

// ---------------- compare mode (no browser) ----------------
if (arg("compare")) {
  const [a, b] = arg("compare").split(",");
  const A = JSON.parse(readFileSync(join(OUT, `bench_${a}.json`), "utf8")), B = JSON.parse(readFileSync(join(OUT, `bench_${b}.json`), "utf8"));
  const L = [`# PERF8 benchmark: ${a} vs ${b}`, "", `${a}: ${A.at} (${A.sha}) · ${b}: ${B.at} (${B.sha}) · ${B.runs} runs per cell · median / p95 in ms`, ""];
  const pct = (x, y) => (x && y != null ? `${y <= x ? "−" : "+"}${Math.abs(Math.round((1 - y / x) * 100))}%` : "");
  L.push("## Load (navigation -> meaningful content)", "", `| Scenario | Profile | Cache | ${a} med | ${a} p95 | ${b} med | ${b} p95 | Δ med | JS kB (${a} → ${b}, compressed) | CLS (${a} → ${b}) | API (${a} → ${b}) |`, "|---|---|---|---|---|---|---|---|---|---|---|");
  for (const r of B.load) {
    const o = A.load.find((x) => x.id === r.id && x.profile === r.profile && x.cache === r.cache); if (!o) continue;
    L.push(`| ${r.id} | ${r.profile} | ${r.cache} | ${o.ready.med} | ${o.ready.p95} | ${r.ready.med} | ${r.ready.p95} | ${pct(o.ready.med, r.ready.med)} | ${o.jsKB} → ${r.jsKB} | ${o.cls} → ${r.cls} | ${o.api} → ${r.api} |`);
  }
  L.push("", "## Interaction (real tap -> visible feedback, in-page)", "", `| Interaction | Profile | ${a} med | ${a} p95 | ${b} med | ${b} p95 | Δ med | Notes (${b}) |`, "|---|---|---|---|---|---|---|---|");
  for (const r of B.interact) {
    const o = A.interact.find((x) => x.id === r.id && x.profile === r.profile); if (!o) continue;
    L.push(`| ${r.id} | ${r.profile} | ${o.ms.med} | ${o.ms.p95} | ${r.ms.med} | ${r.ms.p95} | ${pct(o.ms.med, r.ms.med)} | ${r.note || ""}${o.note ? ` (${a}: ${o.note})` : ""} |`);
  }
  L.push("", "## Chunks (compressed)", "", `| | ${a} | ${b} |`, "|---|---|---|");
  L.push(`| Entry JS (gzip kB) | ${A.bundle.entryGz} | ${B.bundle.entryGz} |`, `| Entry JS (brotli kB) | ${A.bundle.entryBr} | ${B.bundle.entryBr} |`, `| Entry CSS (gzip kB) | ${A.bundle.cssGz} | ${B.bundle.cssGz} |`, `| JS chunks | ${A.bundle.chunks.length} | ${B.bundle.chunks.length} |`, `| All JS (gzip kB) | ${A.bundle.allJsGz} | ${B.bundle.allJsGz} |`);
  L.push("", `### ${b} chunk list`, "", "| Chunk | raw kB | gzip kB | brotli kB |", "|---|---|---|---|");
  for (const c of B.bundle.chunks) L.push(`| ${c.name} | ${c.raw} | ${c.gz} | ${c.br} |`);
  writeFileSync(join(OUT, "BENCH_COMPARE.md"), L.join("\n") + "\n");
  console.log(L.join("\n")); process.exit(0);
}

const pw = (await import("playwright").catch(() => import("/opt/npm-tools/node_modules/playwright/index.js"))).default; const { chromium } = pw;
const wsm = await import("ws").catch(() => import("/opt/npm-tools/node_modules/ws/index.js")); const WebSocketServer = wsm.WebSocketServer || wsm.default.WebSocketServer;
const LABEL = arg("label") || "run", RUNS = Math.max(5, Number(process.env.PB_RUNS || 5)), PORT = Number(process.env.PB_PORT || 8951);
const ONLY = (process.env.PB_ONLY || "").split(",").filter(Boolean);
const PROFILES = (process.env.PB_PROFILES || "none,cpu4,mobile").split(",");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stat = (xs) => { const v = xs.filter((x) => x != null).sort((p, q) => p - q); if (!v.length) return { med: null, p95: null, n: 0 }; const q = (f) => v[Math.min(v.length - 1, Math.ceil(f * v.length) - 1)]; return { med: Math.round(q(0.5)), p95: Math.round(q(0.95)), min: Math.round(v[0]), n: v.length }; };
let sha = ""; try { sha = (await import("node:child_process")).execSync("git rev-parse --short HEAD").toString().trim(); } catch { /* */ }

// ---------------- bundle sizes ----------------
const bundle = (() => {
  const dir = join(DIST, "assets"); const files = readdirSync(dir).filter((f) => /\.(js|css)$/.test(f));
  const html = readFileSync(join(DIST, "index.html"), "utf8");
  const chunks = files.map((f) => { const b = readFileSync(join(dir, f)); return { name: f, raw: Math.round(b.length / 1024), gz: Math.round(gzipSync(b, { level: 9 }).length / 1024), br: Math.round(brotliCompressSync(b).length / 1024), entry: html.includes(`/assets/${f}`) }; }).sort((a, b) => b.gz - a.gz);
  const ent = chunks.filter((c) => c.entry && c.name.endsWith(".js")), css = chunks.filter((c) => c.entry && c.name.endsWith(".css"));
  return { chunks, entryGz: ent.reduce((s, c) => s + c.gz, 0), entryBr: ent.reduce((s, c) => s + c.br, 0), cssGz: css.reduce((s, c) => s + c.gz, 0), allJsGz: chunks.filter((c) => c.name.endsWith(".js")).reduce((s, c) => s + c.gz, 0) };
})();
console.log(`bundle: entry JS ${bundle.entryGz} kB gzip · CSS ${bundle.cssGz} kB gzip · ${bundle.chunks.length} files`);

// ---------------- backend + static server (gzip + immutable asset caching, like the CDN) ----------------
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.env.PB_WORKER || join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".webmanifest": "application/manifest+json" };
const gzCache = new Map(); let ipn = 0;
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
    const ext = extname(p); res.setHeader("content-type", CT[ext] || "application/octet-stream");
    res.setHeader("cache-control", u.pathname.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache");
    let body = readFileSync(p);
    if (/\.(js|css|html|svg|json|webmanifest)$/.test(ext) && /gzip/.test(req.headers["accept-encoding"] || "")) {
      if (!gzCache.has(p)) gzCache.set(p, gzipSync(body, { level: 9 })); body = gzCache.get(p); res.setHeader("content-encoding", "gzip");
    }
    res.end(body);
  } catch (e) { res.statusCode = 500; res.end(String(e)); }
});
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => { wss.handleUpgrade(req, socket, head, async (client) => { const early = []; let mws = null; client.on("message", (d) => { const s = typeof d === "string" ? d : d.toString(); if (mws) { try { mws.send(s); } catch { /* */ } } else early.push(s); }); try { const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": "203.0.113.9" } }); mws = r.webSocket; if (!mws) { client.close(); return; } mws.accept(); mws.addEventListener("message", (e) => { try { client.send(e.data); } catch { /* */ } }); mws.addEventListener("close", () => { try { client.close(); } catch { /* */ } }); for (const s of early.splice(0)) { try { mws.send(s); } catch { /* */ } } client.on("close", () => { try { mws.close(); } catch { /* */ } }); } catch { try { client.close(); } catch { /* */ } } }); });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
// P10-A: leagues and Ryder Cups can only be created by a signed-in GS2 account (server-enforced).
const creatorAcct = async (name = "Creator") => { const d = await (await mf.dispatchFetch(base + "/api/account/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) })).json(); return { id: d.accountId, accountId: d.accountId, secret: d.secret, name }; };
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const authH = (a) => (a ? { "x-account-id": a.accountId || a.id, "x-account-secret": a.secret } : {});
const post = async (p, a, b, h = {}) => J(await mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${(++ipn) % 250 + 1}`, ...authH(a), ...h }, body: JSON.stringify(b || {}) }));
const get = async (p, a, h = {}) => J(await mf.dispatchFetch(base + p, { headers: { "cf-connecting-ip": `198.51.100.${(++ipn) % 250 + 1}`, ...authH(a), ...h } }));

// ---------------- seed (the same realistic shape as the premium audit) ----------------
const PAR = [4, 5, 4, 3, 4, 4, 5, 3, 4, 4, 4, 5, 3, 4, 4, 3, 5, 4];
const SI = [7, 3, 11, 1, 15, 5, 17, 13, 9, 8, 4, 12, 2, 16, 6, 18, 14, 10];
const YDS = PAR.map((p, i) => (p === 3 ? 165 + i * 3 : p === 5 ? 520 + i * 2 : 385 + i * 2));
const HOLES = PAR.map((par, i) => ({ num: i + 1, par, si: SI[i], yards: YDS[i] }));
const SAM = await post("/api/account/signup", null, { username: "samrivera", password: "secret123", name: "Sam Rivera" });
const ALEX = await post("/api/account/signup", null, { username: "alexkim", password: "secret123", name: "Alex Kim" });
const ORG = (await post("/api/org/create", SAM, { name: "Pinecrest Golf Club" })).orgId;
const tvKey = (await post(`/api/org/${ORG}/tv-key`, SAM, {})).key;
async function seedScores(code, rows) { const r = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } }); const ws = r.webSocket; ws.accept(); await sleep(30); for (const [pid, arr] of rows) arr.forEach((v, i) => { if (v != null) ws.send(JSON.stringify({ type: "score", playerId: pid, hole: i + 1, strokes: v })); }); await sleep(400); try { ws.close(); } catch { /* */ } }
const PLAYERS = [{ id: "p1", name: "Sam Rivera", hcp: 11 }, { id: "p2", name: "Alexandra Montgomery-Fitzgerald", hcp: 18 }, { id: "p3", name: "Bo Lee", hcp: 4 }, { id: "p4", name: "Chris Duarte", hcp: 9 }];
// A mapped course (synthetic hole geometry served for /api/holemap, as owner5_hole_app_test does) so the GL hole
// map really mounts and its construction cost is part of the numbers.
const LAT0 = 43.17, LNG0 = -88.145, YD_LAT = 111320 * 1.0936133, ydLng = (lat) => YD_LAT * Math.cos(lat * Math.PI / 180);
const offs = (p, b, y) => [p[0] + (y * Math.cos(b * Math.PI / 180)) / YD_LAT, p[1] + (y * Math.sin(b * Math.PI / 180)) / ydLng(p[0])];
const HOLEMAP = { available: true, counts: { holes: 18 }, holes: HOLES.map((h, i) => { const tee = [LAT0 + (i % 6) * 0.009, LNG0 + Math.floor(i / 6) * 0.014], b = (i * 47) % 360, g = offs(tee, b, h.yards - 8); return { ref: h.num, par: h.par, tee, greenC: g, green: [offs(g, b, -14), offs(g, b + 90, 11), offs(g, b, 14), offs(g, b - 90, 11)], line: [tee, g], fairways: [], rough: [], tees: [], hazards: [], teeToGreenYds: h.yards - 8 }; }) };
const live = await post("/api/round", null, { name: "Saturday Group", courseName: "Pinecrest Golf Club", customCard: { reason: "test scorecard" }, lat: LAT0, lng: LNG0, teeName: "Blue", players: PLAYERS, course: HOLES, formats: { net: true }, handicapMode: "full" });
await seedScores(live.code, PLAYERS.map((p, k) => [p.id, PAR.map((v, i) => (i < 6 ? v + ((i + k) % 3 === 0 ? 1 : 0) : null))]));
const done = await post("/api/round", null, { name: "Finished Round", courseName: "Pinecrest Golf Club", customCard: { reason: "test scorecard" }, teeName: "White", players: PLAYERS.slice(0, 2), course: HOLES, formats: { gross: true }, handicapMode: "gross" });
await seedScores(done.code, [["p1", PAR.map((v, i) => v + (i % 4 === 0 ? 1 : 0))], ["p2", PAR.map((v, i) => v + (i % 3 === 0 ? 1 : 0))]]);
const day = 86400000, now = Date.now();
const mkRec = (code, course, daysAgo, scores) => ({ code, me: "p1", courseName: course, name: course, players: [{ id: "p1", name: "Sam Rivera", hcp: 11 }], course: HOLES.slice(0, scores.length), scores: { p1: Object.fromEntries(scores.map((v, i) => [i + 1, v])) }, endedAt: now - daysAgo * day, savedAt: now - daysAgo * day });
const ROUNDS = [mkRec(done.code, "Pinecrest Golf Club", 1, PAR.map((v, i) => v + (i % 4 === 0 ? 1 : 0))), mkRec("RHIST02", "The Legends At Merrill Hills", 9, PAR.map((v, i) => v + (i % 3 === 0 ? 1 : 0))), mkRec("RHIST03", "Wanaki Golf Course", 16, PAR.slice(0, 9).map((v, i) => v + (i % 2))), mkRec("RHIST04", "Blackwolf Run (River)", 30, PAR.map((v, i) => v + (i % 2))),
  { code: live.code, me: "p1", courseName: "Pinecrest Golf Club", customCard: { reason: "test scorecard" }, name: "Pinecrest Golf Club", course: HOLES, scores: { p1: { 1: 5, 2: 5, 3: 4, 4: 4, 5: 4, 6: 5 } }, savedAt: now - 3600000 }];
const cup = await post("/api/cup/create", await creatorAcct(), { name: "Blue Ridge Cup", method: "gross", teams: { A: { name: "Eagles", color: "#15392a" }, B: { name: "Hawks", color: "#9a2b2b" } }, course: { customCard: { reason: "test scorecard" }, name: "Pine Ridge GC", where: "Asheville, NC", catalogCourseId: "pr1", holes: HOLES } });
{
  const r = await mf.dispatchFetch(`${base}/api/cup/${cup.code}`, { headers: { Upgrade: "websocket" } }); const ws = r.webSocket; ws.accept();
  const A = (o) => ws.send(JSON.stringify({ ...o, token: cup.adminToken }));
  A({ type: "rosterAdd", reqId: "seed", players: [{ name: "Sam Rivera", acctId: SAM.accountId, hcp: 11, team: "A" }, { name: "Ann Able", hcp: 4, team: "A" }, { name: "Cal Carter", hcp: 6, team: "B" }, { name: "Dee Dalton", hcp: 10, team: "B" }] });
  await sleep(300); A({ type: "sessionAdd", name: "Sunday Singles", format: "singles" }); await sleep(200);
  const st = await get(`/api/cup/${cup.code}`); const id = (f) => (st.roster || []).find((p) => p.name.startsWith(f))?.id; const S = (st.sessions || [])[0]?.id;
  if (S) { A({ type: "matchAdd", sessionId: S, sideA: [id("Sam")], sideB: [id("Cal")] }); A({ type: "matchAdd", sessionId: S, sideA: [id("Ann")], sideB: [id("Dee")] }); await sleep(300); }
  const st2 = await get(`/api/cup/${cup.code}`); const m = (st2.matches || [])[0];
  if (m) [..."AHHBHA"].forEach((c, h) => { for (const p of m.sideA) A({ type: "score", matchId: m.id, slot: p, hole: h, value: c === "A" ? 3 : 4 }); for (const p of m.sideB) A({ type: "score", matchId: m.id, slot: p, hole: h, value: c === "B" ? 3 : 4 }); });
  await sleep(600); try { ws.close(); } catch { /* */ }
}
const league = await post("/api/league/create", SAM, { name: "Tuesday Night League", tz: "America/Chicago" });
const TCOURSE = { customCard: { reason: "test scorecard" }, id: "pin1", name: "Pinecrest Golf Club", where: "Madison, WI", teeName: "Blue", layout: "18", holeNums: HOLES.map((h) => h.num), pars: PAR, si: SI, yards: YDS, rating: 71.8, slope: 129 };
const TCODE = (await post(`/api/org/${ORG}/tournament`, SAM, { cfg: { name: "Club Championship", startsAt: now + 3600000, course: TCOURSE, checkin: "off", format: "gross" }, lat: 43.07, lng: -89.4 })).code;
if (TCODE) { await post(`/api/org/${ORG}/tournament/${TCODE}/admin`, SAM, { action: "publish" }); for (const [a, n] of [[SAM, "Sam Rivera"], [ALEX, "Alex Kim"]]) await post(`/api/tournament/${TCODE}/register`, a, { name: n, hcpIndex: 10 }); }
const share = TCODE ? await post(`/api/org/${ORG}/tournament/${TCODE}/share`, SAM, { action: "create" }) : {};
const SEED = { acct: { id: SAM.accountId, secret: SAM.secret, name: "Sam Rivera", username: "samrivera" }, rounds: ROUNDS, leagues: [{ code: league.code, name: "Tuesday Night League", memberId: "", adminSecret: league.adminSecret }], cups: [{ code: cup.code, name: "Blue Ridge Cup", ts: now }], cupTok: { [cup.code]: cup.adminToken }, round: [live.code, live.adminToken] };
console.log("seed:", JSON.stringify({ live: live.code, cup: cup.code, org: ORG, tour: TCODE, watch: !!share.key, tv: !!tvKey }));

// ---------------- scenarios ----------------
// ready selectors are stable classes (not tab text, which ROUND8 renames).
const LOADS = [
  { id: "home", hash: "#/", ready: ".gs-topbar-btn" },
  { id: "round_open", hash: `#/r/${live.code}`, ready: "nav.tabs" },
  { id: "round_hole", hash: `#/r/${live.code}`, openScore: true, ready: ".glmap-dock, .holehead" },
  { id: "history", hash: "#/history", ready: ".hist-card" },
  { id: "stats", hash: "#/stats" },
  { id: "cup", hash: `#/cup/${cup.code}` },
  { id: "leagues", hash: "#/leagues" },
  { id: "course_mgmt", hash: `#/org/${ORG}` },
  { id: "tour_watch", hash: `#/watch/${share.key || "none"}`, signedOut: true },
  { id: "club_tv", hash: `#/tv/${tvKey || "none"}`, signedOut: true },
].filter((s) => !ONLY.length || ONLY.includes(s.id));

const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader", "--ignore-gpu-blocklist"] });
const OBS = () => {
  window.__pb = { lt: [], cls: 0, readyAt: null, ev: [] };
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__pb.lt.push(Math.round(e.duration)); }).observe({ type: "longtask", buffered: true }); } catch { /* */ }
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) { window.__pb.cls += e.value; if (e.value > 0.005) (window.__pb.shifts ||= []).push({ v: Math.round(e.value * 1000) / 1000, t: Math.round(e.startTime), src: (e.sources || []).map((x) => x.node && x.node.nodeType === 1 ? (x.node.className && String(x.node.className).split(" ")[0]) || x.node.tagName : "#text").slice(0, 3).join(",") }); } }).observe({ type: "layout-shift", buffered: true }); } catch { /* */ }
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__pb.ev.push({ name: e.name, dur: Math.round(e.duration), start: e.startTime }); }).observe({ type: "event", buffered: true, durationThreshold: 16 }); } catch { /* */ }
  // REAL tap timestamp: the pointerdown the browser dispatches for the tap (scripted waits happen before it).
  addEventListener("pointerdown", (e) => { if (window.__pm && window.__pm.tap == null) window.__pm.tap = e.timeStamp; }, true);
};
async function newCtx(profile, signedOut, openScore) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: "block" });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|services\.arcgis|nominatim|\/api\/weather|\/api\/geocode/, (r) => r.abort());
  await ctx.route(/\/api\/holemap/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(HOLEMAP) }));
  await ctx.addInitScript(([seed, so, os]) => {
    if (sessionStorage.getItem("__pb_seeded")) return; sessionStorage.setItem("__pb_seeded", "1");
    try {
      localStorage.clear(); if (so) return;
      localStorage.setItem("gs:account", JSON.stringify(seed.acct)); localStorage.setItem("gs:rounds", JSON.stringify(seed.rounds));
      localStorage.setItem("gs:leagues", JSON.stringify(seed.leagues)); localStorage.setItem("gs:cups", JSON.stringify(seed.cups));
      for (const [c, t] of Object.entries(seed.cupTok)) localStorage.setItem("gs:cup:" + c + ":token", t);
      const [c, t] = seed.round; localStorage.setItem(`gs:me:${c}`, "p1"); localStorage.setItem(`gs:claimed:${c}`, "1"); localStorage.setItem(`gs:creator:${c}`, "1"); localStorage.setItem(`gs:admin:${c}`, t);
      if (os) sessionStorage.setItem(`gs:openScore:${c}`, "1");
    } catch { /* */ }
  }, [SEED, !!signedOut, !!openScore]);
  await ctx.addInitScript(OBS);
  const pg = await ctx.newPage(); pg.setDefaultTimeout(20000);
  const cdp = await ctx.newCDPSession(pg);
  if (profile !== "none") await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  if (profile === "mobile") { await cdp.send("Network.enable"); await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: 1.6 * 1024 * 1024 / 8, uploadThroughput: 750 * 1024 / 8 }); }
  return { ctx, pg };
}
async function waitReady(pg, sel) {
  return pg.waitForFunction((s) => {
    const vis = (e) => { if (!e) return false; const r = e.getBoundingClientRect(); const c = getComputedStyle(e); return r.width > 0 && r.height > 0 && c.visibility !== "hidden" && c.display !== "none"; };
    if (document.getElementById("boot")) return false;
    if ((document.body.innerText || "").trim().length < 20) return false;
    if (s) { if (![...document.querySelectorAll(s)].some(vis)) return false; }
    for (const e of document.querySelectorAll("p,span,div,h1,h2,h3,em,small")) { if (e.children.length === 0 && /^(Loading|Connecting|Fetching)\b/i.test((e.textContent || "").trim()) && vis(e)) return false; }
    window.__pb.readyAt = Math.round(performance.now()); return true;
  }, sel || null, { timeout: 25000, polling: "raf" }).then(() => true).catch(() => false);
}
async function sample(pg) {
  await sleep(400);
  return pg.evaluate(() => {
    const res = performance.getEntriesByType("resource"); const fcp = performance.getEntriesByName("first-contentful-paint")[0];
    const sum = (re) => res.filter((r) => re.test(r.name)).reduce((s, r) => s + (r.transferSize || 0), 0);
    return { ready: window.__pb.readyAt, fcp: fcp ? Math.round(fcp.startTime) : null, lt: window.__pb.lt.length, ltMax: window.__pb.lt.length ? Math.max(...window.__pb.lt) : 0, cls: window.__pb.cls, shifts: window.__pb.shifts || [], js: sum(/\.js(\?|$)/), css: sum(/\.css(\?|$)/), api: res.filter((r) => r.name.includes("/api/")).length, apiPaths: res.filter((r) => r.name.includes("/api/")).map((r) => r.name.replace(location.origin, "").replace(/[A-Z0-9]{4,}|o_[A-Z0-9]+/g, ":id")), chunks: res.filter((r) => /\/assets\/.*\.js/.test(r.name)).map((r) => r.name.split("/").pop()) };
  });
}
const load = [];
for (const sc of LOADS) for (const profile of PROFILES) {
  const cold = [], warm = [];
  for (let i = 0; i < RUNS; i++) {
    const { ctx, pg } = await newCtx(profile, sc.signedOut, sc.openScore);
    try {
      await pg.goto(base + "/" + sc.hash, { waitUntil: "commit" }); await waitReady(pg, sc.ready); cold.push(await sample(pg));
      // warm: the same context reloaded (HTTP cache populated); the same state reopens
      if (sc.openScore) await pg.evaluate((c) => sessionStorage.setItem(`gs:openScore:${c}`, "1"), live.code);
      await pg.reload({ waitUntil: "commit" }); await waitReady(pg, sc.ready); warm.push(await sample(pg));
    } catch (e) { console.log("  ", sc.id, profile, "run", i, "error", String(e).slice(0, 120)); } finally { await ctx.close(); }
  }
  for (const [cache, rs] of [["cold", cold], ["warm", warm]]) {
    const row = { id: sc.id, profile, cache, ready: stat(rs.map((r) => r.ready)), fcp: stat(rs.map((r) => r.fcp)), longTasks: stat(rs.map((r) => r.lt)).med, longestTask: stat(rs.map((r) => r.ltMax)).med, cls: Math.round(Math.max(0, ...rs.map((r) => r.cls || 0)) * 1000) / 1000, shifts: (rs.slice().sort((p, q) => (q.cls || 0) - (p.cls || 0))[0] || {}).shifts || [], jsKB: Math.round((rs[0]?.js || 0) / 1024), cssKB: Math.round((rs[0]?.css || 0) / 1024), api: rs[0]?.api ?? null, apiPaths: rs[0]?.apiPaths || [], chunks: rs[0]?.chunks || [], failed: RUNS - rs.filter((r) => r.ready != null).length };
    load.push(row); console.log(`load ${sc.id.padEnd(12)} ${profile.padEnd(6)} ${cache} ready med ${row.ready.med} p95 ${row.ready.p95} · fcp ${row.fcp.med} · CLS ${row.cls} · JS ${row.jsKB} kB · api ${row.api}${row.failed ? ` · ${row.failed} failed` : ""}`);
  }
}

// ---------------- interactions (real latency) ----------------
// arm(): start an in-page rAF watcher for `cond`; the tap's pointerdown timestamp starts the clock; the first
// animation frame in which cond() holds stops it (that frame is the one that paints the feedback).
async function measureTap(pg, cond, arg, tap) {
  await pg.evaluate(([src, a]) => {
    window.__pm = { tap: null, done: null }; const f = new Function("a", `return (${src})(a)`);
    const tick = () => { if (window.__pm.tap != null) { let ok = false; try { ok = !!f(a); } catch { /* */ } if (ok) { window.__pm.done = performance.now(); return; } } requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }, [cond.toString(), arg ?? null]);
  await tap();
  const ok = await pg.waitForFunction(() => window.__pm && window.__pm.done != null, null, { timeout: 20000 }).then(() => true).catch(() => false);
  const m = await pg.evaluate(() => window.__pm);
  return ok && m.tap != null ? m.done - m.tap : null;
}
const visible = (sel) => { const e = document.querySelector(sel); if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden"; };
const segBtn = (pg, which) => pg.locator(`main.body .seg [data-scview="${which}"]`).count().then((n) => n ? pg.locator(`main.body .seg [data-scview="${which}"]`).first() : pg.locator("main.body .seg .seg-btn").nth(which === "hole" ? 0 : 1));
const scoreTab = (pg) => pg.locator("nav.tabs button").nth(2);
const mapState = () => { const w = [...document.querySelectorAll(".maplibregl-map")].map((e) => e.__gsMap).find(Boolean); if (!w) return null; return { id: w.__pbId || (w.__pbId = Math.random().toString(36).slice(2)), c: w.getCenter(), loaded: w.isStyleLoaded() }; };
const interact = [];
const IR = {}; const note = {};
const push = (id, profile, v) => { (IR[`${id}|${profile}`] ||= []).push(v); };
for (const profile of PROFILES.filter((p) => p !== "mobile")) {
  if (ONLY.length && !ONLY.includes("interact")) break;
  for (let i = 0; i < RUNS; i++) {
    const { ctx, pg } = await newCtx(profile, false, true);
    try {
      await pg.goto(base + `/#/r/${live.code}`, { waitUntil: "commit" }); await waitReady(pg, ".glmap-dock, .holehead");
      await pg.waitForFunction(() => { const w = [...document.querySelectorAll(".maplibregl-map")].find((e) => e.__gsMap); return !!w && w.__gsMap.isStyleLoaded(); }, null, { timeout: 20000 }).catch(() => {});
      await sleep(300);
      // pan the map like a golfer (a real drag), so a rebuilt map would visibly lose the position
      const box = await pg.locator(".maplibregl-canvas").first().boundingBox().catch(() => null);
      if (box) { await pg.mouse.move(box.x + box.width / 2, box.y + box.height / 3); await pg.mouse.down(); await pg.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 3 + 40, { steps: 6 }); await pg.mouse.up(); await sleep(400); }
      const m0 = await pg.evaluate(mapState);
      // Hole -> Full Card
      push("hole_to_card", profile, await measureTap(pg, (s) => { const e = document.querySelector(s); return e && e.getBoundingClientRect().height > 0; }, ".scard", async () => (await segBtn(pg, "card")).click()));
      await sleep(250);
      // score cell tap -> editor visible
      const cell = pg.locator('.scard-tap[data-cell="0:7"]').first();
      push("cell_to_editor", profile, await measureTap(pg, visible, ".cellcard", () => cell.click()));
      await sleep(250);
      // quick score tap -> the editor shows the new value
      const want = String(PAR[7] + (i % 2) + 1);
      push("editor_score", profile, await measureTap(pg, (v) => [...document.querySelectorAll(".cellcard .sp-val")].some((e) => e.textContent.trim() === v), want, () => pg.locator(`.cellcard .sp-q[aria-label="set score ${want}"]`).first().click()));
      await sleep(250);
      // Done -> editor closed and the card cell shows the value
      push("editor_done_to_cell", profile, await measureTap(pg, (v) => !document.querySelector(".cellcard") && (document.querySelector('.scard-tap[data-cell="0:7"] .scard-v')?.textContent || "").trim() === v, want, () => pg.locator(".cellcard .se-done").first().click()));
      await sleep(250);
      // Full Card -> Hole: dock interactive AND the map's first frame (style loaded, canvas on screen)
      push("card_to_hole", profile, await measureTap(pg, () => { const d = document.querySelector(".glmap-dock, .holehead"); if (!d || d.getBoundingClientRect().height === 0) return false; const host = [...document.querySelectorAll(".maplibregl-map")].find((e) => e.__gsMap && e.getBoundingClientRect().height > 0); return !!host && host.__gsMap.isStyleLoaded(); }, null, async () => (await segBtn(pg, "hole")).click()));
      await sleep(300);
      const m1 = await pg.evaluate(mapState);
      if (m0 && m1) { (note.mapRebuilt ||= []).push(m0.id !== m1.id); (note.centerKept ||= []).push(Math.abs(m0.c.lng - m1.c.lng) < 1e-6 && Math.abs(m0.c.lat - m1.c.lat) < 1e-6); }
      // Leaderboard -> Scorecard tab
      await pg.locator("nav.tabs button").nth(1).click(); await sleep(250);
      push("board_to_play", profile, await measureTap(pg, () => !!document.querySelector(".glmap-dock, .scard, .holehead"), null, () => scoreTab(pg).click()));
    } catch (e) { console.log("  interact run", i, profile, "error", String(e).slice(0, 160)); } finally { await ctx.close(); }
    // History -> Cup record detail
    const h = await newCtx(profile, false, false);
    try {
      await h.pg.goto(base + "/#/history", { waitUntil: "commit" }); await waitReady(h.pg, ".hist-card"); await sleep(300);
      push("history_open_cup", profile, await measureTap(h.pg, visible, ".hist-detail-acts", () => h.pg.locator(".hist-card").first().locator(".hist-open").click()));
      await sleep(200);
    } catch (e) { console.log("  history run", i, "error", String(e).slice(0, 160)); } finally { await h.ctx.close(); }
    // Home -> Ryder Cup live (menu-free deep tap: the cup card on Home if present, else hash nav)
    const c = await newCtx(profile, false, false);
    try {
      await c.pg.goto(base + "/#/", { waitUntil: "commit" }); await waitReady(c.pg, ".gs-topbar-btn"); await sleep(300);
      push("home_to_round", profile, await measureTap(c.pg, () => !!document.querySelector("nav.tabs") && !document.getElementById("boot"), null, async () => { await c.pg.evaluate((code) => { addEventListener("pointerdown", () => { location.hash = `#/r/${code}`; }, { once: true, capture: true }); }, live.code); await c.pg.mouse.click(5, 400); }));
    } catch (e) { console.log("  home run", i, "error", String(e).slice(0, 160)); } finally { await c.ctx.close(); }
  }
  for (const [k, v] of Object.entries(IR)) { const [id, p] = k.split("|"); if (p !== profile) continue; const row = { id, profile, ms: stat(v), runs: v.map((x) => (x == null ? null : Math.round(x))) };
    if (id === "card_to_hole" && note.mapRebuilt) row.note = `map rebuilt ${note.mapRebuilt.filter(Boolean).length}/${note.mapRebuilt.length}; pan kept ${note.centerKept.filter(Boolean).length}/${note.centerKept.length}`;
    interact.push(row); console.log(`tap  ${id.padEnd(20)} ${profile.padEnd(6)} med ${row.ms.med} p95 ${row.ms.p95} (${row.runs.join(",")})${row.note ? " · " + row.note : ""}`); }
  note.mapRebuilt = []; note.centerKept = [];
}
await browser.close(); server.close(); await mf.dispose();
const out = { label: LABEL, sha, at: new Date().toISOString(), runs: RUNS, profiles: PROFILES, method: "see header of ux/perf8_bench.mjs", bundle, load, interact };
writeFileSync(join(OUT, `bench_${LABEL}.json`), JSON.stringify(out, null, 1));
console.log(`wrote docs/review/perf8/bench_${LABEL}.json`);
process.exit(0);
