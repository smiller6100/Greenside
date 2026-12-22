// LOAD9 (Package 9 §4) — real and perceived LOADING benchmark for GS2, extending PERF8's harness (ux/perf8_bench.mjs).
//
//   node ux/load9_bench.mjs --label=before   [PB_DIST=<dist dir> PB_WORKER=<worker bundle>]  -> docs/review/load9/bench_before.json
//   node ux/load9_bench.mjs --label=after                                                     -> docs/review/load9/bench_after.json
//   node ux/load9_bench.mjs --compare=before,after                                            -> docs/review/load9/BENCH_TABLES.md (tables; BENCH.md is the written report)
//   env: PB_RUNS (default 5), PB_PORT (default 8986), PB_ONLY=<id,id>, PB_PROFILES=none,cpu4,mobile
//
// What it adds to PERF8's bench:
//  - SATELLITE TILES ARE SIMULATED, not aborted. PERF8 aborted every tile request, so a map "loaded" as soon as its
//    tiles failed — the slowest real part of opening the hole view was never measured. Here every Esri World Imagery
//    request is answered by the harness with a valid 256 px image, after a delay from a simple link model: per-request
//    round trip + the nominal 20 kB tile over a SHARED link (so 12 tiles on slow 4G take ~1.3 s, as they would).
//    fast profiles: 20 ms RTT, 20 Mb/s; mobile: 150 ms RTT, 1.6 Mb/s (the same slow-4G numbers CDP uses for the app).
//    The tile server is the third-party CDN in production; these are representative, not measured, tile timings.
//  - FIRST USABLE MAP FRAME, not container presence. For the hole view it records, from navigation start:
//      content   — the round's hole screen is on screen (dock or hole header visible, no Loading/Connecting text)
//      mapUsable — the golfer can use the map: MapLibre style parsed, the hole geometry is in the map's source, the
//                  camera is framed (no "Loading hole" cover), and the dock is visible
//      mapIdle   — every satellite tile in view has arrived and been drawn (MapLibre loaded() && areTilesLoaded())
//  - tile requests made before mapIdle (a map built at a throw-away camera fetches a wave of tiles it never shows).
//  - the /api request waterfall of each load (path, start, end) so serial chains are visible.
// Everything else (gzip static server with immutable hashed assets, miniflare worker, realistic seed, CPU/network
// profiles, median + p95 over >= 5 runs, in-page tap timing) is PERF8's method, unchanged.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync, readdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { gzipSync, brotliCompressSync, deflateSync } from "node:zlib";
const ROOT = process.cwd(), DIST = process.env.PB_DIST || join(ROOT, "dist"), OUT = join(ROOT, "docs", "review", "load9");
mkdirSync(OUT, { recursive: true });
const arg = (k) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || "").slice(k.length + 3);

// ---------------- compare mode (no browser) ----------------
if (arg("compare")) {
  const [a, b] = arg("compare").split(",");
  const A = JSON.parse(readFileSync(join(OUT, `bench_${a}.json`), "utf8")), B = JSON.parse(readFileSync(join(OUT, `bench_${b}.json`), "utf8"));
  const pct = (x, y) => (x && y != null ? `${y <= x ? "−" : "+"}${Math.abs(Math.round((1 - y / x) * 100))}%` : "");
  const L = [`# LOAD9 benchmark tables: ${a} vs ${b}`, "", `${a}: ${A.at} (${A.sha}, dist ${A.dist}) · ${b}: ${B.at} (${B.sha}, dist ${B.dist}) · ${B.runs} runs per cell · median / p95 in ms from navigation start`, ""];
  L.push("## Load: time to meaningful content", "", `| Scenario | Profile | Cache | ${a} med | ${a} p95 | ${b} med | ${b} p95 | Δ med | CLS (${a} → ${b}) | API (${a} → ${b}) | JS kB (${a} → ${b}) |`, "|---|---|---|---|---|---|---|---|---|---|---|");
  for (const r of B.load) {
    const o = A.load.find((x) => x.id === r.id && x.profile === r.profile && x.cache === r.cache); if (!o) continue;
    L.push(`| ${r.id} | ${r.profile} | ${r.cache} | ${o.ready.med} | ${o.ready.p95} | ${r.ready.med} | ${r.ready.p95} | ${pct(o.ready.med, r.ready.med)} | ${o.cls} → ${r.cls} | ${o.api} → ${r.api} | ${o.jsKB} → ${r.jsKB} |`);
  }
  L.push("", "## Hole view: first USABLE map frame and map idle (all tiles in view drawn)", "", `| Profile | Cache | usable ${a} med / p95 | usable ${b} med / p95 | Δ usable | idle ${a} med / p95 | idle ${b} med / p95 | Δ idle | tiles before idle (${a} → ${b}) |`, "|---|---|---|---|---|---|---|---|---|");
  for (const r of B.load.filter((x) => x.mapUsable)) {
    const o = A.load.find((x) => x.id === r.id && x.profile === r.profile && x.cache === r.cache); if (!o || !o.mapUsable) continue;
    L.push(`| ${r.profile} | ${r.cache} | ${o.mapUsable.med} / ${o.mapUsable.p95} | ${r.mapUsable.med} / ${r.mapUsable.p95} | ${pct(o.mapUsable.med, r.mapUsable.med)} | ${o.mapIdle.med} / ${o.mapIdle.p95} | ${r.mapIdle.med} / ${r.mapIdle.p95} | ${pct(o.mapIdle.med, r.mapIdle.med)} | ${o.tiles} → ${r.tiles} |`);
  }
  L.push("", "## Interaction (real tap -> visible feedback, in-page)", "", `| Interaction | Profile | ${a} med | ${a} p95 | ${b} med | ${b} p95 | Δ med | Notes (${b}) |`, "|---|---|---|---|---|---|---|---|");
  for (const r of B.interact) {
    const o = A.interact.find((x) => x.id === r.id && x.profile === r.profile); if (!o) continue;
    L.push(`| ${r.id} | ${r.profile} | ${o.ms.med} | ${o.ms.p95} | ${r.ms.med} | ${r.ms.p95} | ${pct(o.ms.med, r.ms.med)} | ${r.note || ""}${o.note ? ` (${a}: ${o.note})` : ""} |`);
  }
  L.push("", "## /api waterfall, cold, profile mobile (start → end ms; overlapping rows ran in parallel)", "");
  for (const r of B.load.filter((x) => x.profile === "mobile" && x.cache === "cold")) {
    const o = A.load.find((x) => x.id === r.id && x.profile === r.profile && x.cache === r.cache);
    const fmt = (w) => (w || []).map((x) => `${x.p} ${x.s}→${x.e}`).join("; ") || "none";
    L.push(`- **${r.id}** ${a}: ${fmt(o?.waterfall)}`, `  - ${b}: ${fmt(r.waterfall)}`);
  }
  L.push("", "## Chunks (compressed)", "", `| | ${a} | ${b} |`, "|---|---|---|");
  L.push(`| Entry JS (gzip kB) | ${A.bundle.entryGz} | ${B.bundle.entryGz} |`, `| Entry CSS (gzip kB) | ${A.bundle.cssGz} | ${B.bundle.cssGz} |`, `| JS chunks | ${A.bundle.chunks.length} | ${B.bundle.chunks.length} |`, `| All JS (gzip kB) | ${A.bundle.allJsGz} | ${B.bundle.allJsGz} |`);
  writeFileSync(join(OUT, "BENCH_TABLES.md"), L.join("\n") + "\n");
  console.log(L.join("\n")); process.exit(0);
}

const pw = (await import("playwright").catch(() => import("/opt/npm-tools/node_modules/playwright/index.js"))).default; const { chromium } = pw;
const wsm = await import("ws").catch(() => import("/opt/npm-tools/node_modules/ws/index.js")); const WebSocketServer = wsm.WebSocketServer || wsm.default.WebSocketServer;
const LABEL = arg("label") || "run", RUNS = Math.max(5, Number(process.env.PB_RUNS || 5)), PORT = Number(process.env.PB_PORT || 8986);
const ONLY = (process.env.PB_ONLY || "").split(",").filter(Boolean);
const PROFILES = (process.env.PB_PROFILES || "none,cpu4,mobile").split(",");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stat = (xs) => { const v = xs.filter((x) => x != null).sort((p, q) => p - q); if (!v.length) return { med: null, p95: null, n: 0 }; const q = (f) => v[Math.min(v.length - 1, Math.ceil(f * v.length) - 1)]; return { med: Math.round(q(0.5)), p95: Math.round(q(0.95)), min: Math.round(v[0]), n: v.length }; };
let sha = ""; try { sha = (await import("node:child_process")).execSync("git rev-parse --short HEAD").toString().trim(); } catch { /* */ }

// ---------------- a valid 256x256 PNG tile (muted green-grey noise), built once ----------------
export function tilePng(seed = 1) {
  const W = 256, H = 256, raw = Buffer.alloc((W * 3 + 1) * H); let s = seed;
  for (let y = 0; y < H; y++) { raw[y * (W * 3 + 1)] = 0; for (let x = 0; x < W; x++) { s = (s * 1103515245 + 12345) & 0x7fffffff; const n = (s >> 16) & 15; const o = y * (W * 3 + 1) + 1 + x * 3; raw[o] = 52 + n; raw[o + 1] = 84 + n; raw[o + 2] = 50 + n; } }
  const crc = (b) => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } let r = 0xffffffff; for (const x of b) r = t[(r ^ x) & 0xff] ^ (r >>> 8); return (r ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const TILE = tilePng();
const TILE_BYTES = 20 * 1024;   // nominal satellite JPEG tile used for the link model (the real PNG above is smaller)
const LINK = { none: { rtt: 20, bps: 20e6 }, cpu4: { rtt: 20, bps: 20e6 }, mobile: { rtt: 150, bps: 1.6e6 } };
/** Route Esri World Imagery tiles to the simulated CDN. mode: ok | fail (HTTP 503) | abort (network error) | stall (never answers). */
export async function routeTiles(ctx, profile, counter, mode = () => "ok") {
  const link = LINK[profile] || LINK.none; let free = 0;
  await ctx.route(/server\.arcgisonline\.com\/ArcGIS\/rest\/services\/World_Imagery/, async (r) => {
    counter.n++; const m = mode();
    if (m === "abort") return r.abort("failed");
    if (m === "stall") return;   // never fulfilled (the page's request stays pending)
    const now = Date.now(); const start = Math.max(now + link.rtt / 2, free); free = start + (TILE_BYTES * 8 / link.bps) * 1000; const wait = free + link.rtt / 2 - now;
    await sleep(Math.max(0, wait));
    if (m === "fail") return r.fulfill({ status: 503, body: "unavailable" }).catch(() => {});
    return r.fulfill({ status: 200, contentType: "image/png", headers: { "access-control-allow-origin": "*", "cache-control": "max-age=86400" }, body: TILE }).catch(() => {});
  });
}

// ---------------- bundle sizes ----------------
const bundle = (() => {
  const dir = join(DIST, "assets"); const files = readdirSync(dir).filter((f) => /\.(js|css)$/.test(f));
  // LOAD9 — the inline route-preload map names chunks too; only real <script>/<link> tags make a file part of the entry
  const html = readFileSync(join(DIST, "index.html"), "utf8").replace(/<script>[\s\S]*?<\/script>/g, "");
  const chunks = files.map((f) => { const b = readFileSync(join(dir, f)); return { name: f, raw: Math.round(b.length / 1024), gz: Math.round(gzipSync(b, { level: 9 }).length / 1024), br: Math.round(brotliCompressSync(b).length / 1024), entry: html.includes(`/assets/${f}`) }; }).sort((a, b) => b.gz - a.gz);
  const ent = chunks.filter((c) => c.entry && c.name.endsWith(".js")), css = chunks.filter((c) => c.entry && c.name.endsWith(".css"));
  return { chunks, entryGz: ent.reduce((s, c) => s + c.gz, 0), entryBr: ent.reduce((s, c) => s + c.br, 0), cssGz: css.reduce((s, c) => s + c.gz, 0), allJsGz: chunks.filter((c) => c.name.endsWith(".js")).reduce((s, c) => s + c.gz, 0) };
})();
console.log(`bundle (${DIST}): entry JS ${bundle.entryGz} kB gzip · CSS ${bundle.cssGz} kB gzip · ${bundle.chunks.length} files`);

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
// WebSocket proxy. Like the CDN, a socket the worker refuses (HTTP status, no webSocket) fails the handshake; a socket
// the worker accepts and then closes passes the close CODE through (LOAD9: GolfRound's 4404 "round not found").
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => { wss.handleUpgrade(req, socket, head, async (client) => { const early = []; let mws = null; client.on("message", (d) => { const s = typeof d === "string" ? d : d.toString(); if (mws) { try { mws.send(s); } catch { /* */ } } else early.push(s); }); try { const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": "203.0.113.9" } }); mws = r.webSocket; if (!mws) { client.close(); return; } mws.accept(); mws.addEventListener("message", (e) => { try { client.send(e.data); } catch { /* */ } }); mws.addEventListener("close", (e) => { try { const c = Number(e.code); client.close(c >= 4000 && c < 5000 ? c : 1000, e.reason || undefined); } catch { /* */ } }); for (const s of early.splice(0)) { try { mws.send(s); } catch { /* */ } } client.on("close", () => { try { mws.close(); } catch { /* */ } }); } catch { try { client.close(); } catch { /* */ } } }); });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
// P10-A: leagues and Ryder Cups can only be created by a signed-in GS2 account (server-enforced).
const creatorAcct = async (name = "Creator") => { const d = await (await mf.dispatchFetch(base + "/api/account/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) })).json(); return { id: d.accountId, accountId: d.accountId, secret: d.secret, name }; };
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const authH = (a) => (a ? { "x-account-id": a.accountId || a.id, "x-account-secret": a.secret } : {});
const post = async (p, a, b, h = {}) => J(await mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${(++ipn) % 250 + 1}`, ...authH(a), ...h }, body: JSON.stringify(b || {}) }));
const get = async (p, a, h = {}) => J(await mf.dispatchFetch(base + p, { headers: { "cf-connecting-ip": `198.51.100.${(++ipn) % 250 + 1}`, ...authH(a), ...h } }));

// ---------------- seed (PERF8's realistic shape) ----------------
const PAR = [4, 5, 4, 3, 4, 4, 5, 3, 4, 4, 4, 5, 3, 4, 4, 3, 5, 4];
const SI = [7, 3, 11, 1, 15, 5, 17, 13, 9, 8, 4, 12, 2, 16, 6, 18, 14, 10];
const YDS = PAR.map((p, i) => (p === 3 ? 165 + i * 3 : p === 5 ? 520 + i * 2 : 385 + i * 2));
const HOLES = PAR.map((par, i) => ({ num: i + 1, par, si: SI[i], yards: YDS[i] }));
const SAM = await post("/api/account/signup", null, { username: "samrivera", password: "secret123", name: "Sam Rivera" });
const ORG = (await post("/api/org/create", SAM, { name: "Pinecrest Golf Club" })).orgId;
async function seedScores(code, rows) { const r = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } }); const ws = r.webSocket; ws.accept(); await sleep(30); for (const [pid, arr] of rows) arr.forEach((v, i) => { if (v != null) ws.send(JSON.stringify({ type: "score", playerId: pid, hole: i + 1, strokes: v })); }); await sleep(400); try { ws.close(); } catch { /* */ } }
const PLAYERS = [{ id: "p1", name: "Sam Rivera", hcp: 11 }, { id: "p2", name: "Alexandra Montgomery-Fitzgerald", hcp: 18 }, { id: "p3", name: "Bo Lee", hcp: 4 }, { id: "p4", name: "Chris Duarte", hcp: 9 }];
const LAT0 = 43.17, LNG0 = -88.145, YD_LAT = 111320 * 1.0936133, ydLng = (lat) => YD_LAT * Math.cos(lat * Math.PI / 180);
const offs = (p, b, y) => [p[0] + (y * Math.cos(b * Math.PI / 180)) / YD_LAT, p[1] + (y * Math.sin(b * Math.PI / 180)) / ydLng(p[0])];
const HOLEMAP = { available: true, counts: { holes: 18 }, holes: HOLES.map((h, i) => { const tee = [LAT0 + (i % 6) * 0.009, LNG0 + Math.floor(i / 6) * 0.014], b = (i * 47) % 360, g = offs(tee, b, h.yards - 8); return { ref: h.num, par: h.par, tee, greenC: g, green: [offs(g, b, -14), offs(g, b + 90, 11), offs(g, b, 14), offs(g, b - 90, 11)], line: [tee, g], fairways: [[offs(tee, b, 60), offs(offs(tee, b, 60), b + 90, 20), offs(g, b + 180, 40), offs(offs(g, b + 180, 40), b - 90, 20)]], rough: [], tees: [], hazards: [], teeToGreenYds: h.yards - 8 }; }) };
const live = await post("/api/round", null, { name: "Saturday Group", courseName: "Pinecrest Golf Club", customCard: { reason: "test scorecard" }, lat: LAT0, lng: LNG0, teeName: "Blue", players: PLAYERS, course: HOLES, formats: { net: true }, handicapMode: "full" });
await seedScores(live.code, PLAYERS.map((p, k) => [p.id, PAR.map((v, i) => (i < 6 ? v + ((i + k) % 3 === 0 ? 1 : 0) : null))]));
const day = 86400000, now = Date.now();
const mkRec = (code, course, daysAgo, scores) => ({ code, me: "p1", courseName: course, name: course, players: [{ id: "p1", name: "Sam Rivera", hcp: 11 }], course: HOLES.slice(0, scores.length), scores: { p1: Object.fromEntries(scores.map((v, i) => [i + 1, v])) }, endedAt: now - daysAgo * day, savedAt: now - daysAgo * day });
const ROUNDS = [mkRec("RHIST02", "The Legends At Merrill Hills", 9, PAR.map((v, i) => v + (i % 3 === 0 ? 1 : 0))), mkRec("RHIST03", "Wanaki Golf Course", 16, PAR.slice(0, 9).map((v, i) => v + (i % 2))),
  { code: live.code, me: "p1", courseName: "Pinecrest Golf Club", customCard: { reason: "test scorecard" }, name: "Pinecrest Golf Club", course: HOLES, scores: { p1: { 1: 5, 2: 5, 3: 4, 4: 4, 5: 4, 6: 5 } }, savedAt: now - 3600000 }];
const cup = await post("/api/cup/create", await creatorAcct(), { name: "Blue Ridge Cup", method: "gross", teams: { A: { name: "Eagles", color: "#15392a" }, B: { name: "Hawks", color: "#9a2b2b" } }, course: { customCard: { reason: "test scorecard" }, name: "Pine Ridge GC", where: "Asheville, NC", catalogCourseId: "pr1", holes: HOLES } });
const league = await post("/api/league/create", SAM, { name: "Tuesday Night League", tz: "America/Chicago" });
const SEED = { acct: { id: SAM.accountId, secret: SAM.secret, name: "Sam Rivera", username: "samrivera" }, rounds: ROUNDS, leagues: [{ code: league.code, name: "Tuesday Night League", memberId: "", adminSecret: league.adminSecret }], cups: [{ code: cup.code, name: "Blue Ridge Cup", ts: now }], cupTok: { [cup.code]: cup.adminToken }, round: [live.code, live.adminToken] };
console.log("seed:", JSON.stringify({ live: live.code, cup: cup.code, org: ORG }));

// ---------------- scenarios ----------------
const LOADS = [
  { id: "home", hash: "#/", ready: ".gs-topbar-btn" },
  { id: "round_open", hash: `#/r/${live.code}`, ready: "nav.tabs" },
  { id: "round_hole", hash: `#/r/${live.code}`, openScore: true, ready: ".glmap-dock, .holehead", map: true },
  { id: "cup", hash: `#/cup/${cup.code}` },
  { id: "leagues", hash: "#/leagues" },
  { id: "course_mgmt", hash: `#/org/${ORG}`, ready: ".cm-hero .cm-tag.role:not(:empty)" /* the club has loaded (its role is known) */ },
].filter((s) => !ONLY.length || ONLY.includes(s.id));

const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader", "--ignore-gpu-blocklist"] });
const OBS = () => {
  window.__pb = { lt: [], cls: 0, readyAt: null, ev: [] };
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__pb.lt.push(Math.round(e.duration)); }).observe({ type: "longtask", buffered: true }); } catch { /* */ }
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) { window.__pb.cls += e.value; if (e.value > 0.005) (window.__pb.shifts ||= []).push({ v: Math.round(e.value * 1000) / 1000, t: Math.round(e.startTime), src: (e.sources || []).map((x) => x.node && x.node.nodeType === 1 ? (x.node.className && String(x.node.className).split(" ")[0]) || x.node.tagName : "#text").slice(0, 3).join(",") }); } }).observe({ type: "layout-shift", buffered: true }); } catch { /* */ }
  addEventListener("pointerdown", (e) => { if (window.__pm && window.__pm.tap == null) window.__pm.tap = e.timeStamp; }, true);
};
async function newCtx(profile, signedOut, openScore, tileMode) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: "block" });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|nominatim|\/api\/weather|\/api\/geocode/, (r) => r.abort());
  await ctx.route(/\/api\/holemap/, async (r) => { await sleep(profile === "mobile" ? 150 : 10); return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(HOLEMAP) }); });
  const tiles = { n: 0 }; await routeTiles(ctx, profile, tiles, tileMode);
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
  return { ctx, pg, tiles };
}
async function waitReady(pg, sel) {
  return pg.waitForFunction((s) => {
    const vis = (e) => { if (!e) return false; const r = e.getBoundingClientRect(); const c = getComputedStyle(e); return r.width > 0 && r.height > 0 && c.visibility !== "hidden" && c.display !== "none" && Number(c.opacity) > 0.05; };
    if (document.getElementById("boot")) return false;
    if ((document.body.innerText || "").trim().length < 20) return false;
    if (document.querySelector(".gsl-scrim:not(.gsl-done), .gsl:not(.gsl-inline)")) return false;   // LOAD9 branded loader still covering
    if (s) { if (![...document.querySelectorAll(s)].some(vis)) return false; }
    for (const e of document.querySelectorAll("p,span,div,h1,h2,h3,em,small")) { if (e.children.length === 0 && /^(Loading|Connecting|Fetching|Opening)\b/i.test((e.textContent || "").trim()) && vis(e)) return false; }
    window.__pb.readyAt = Math.round(performance.now()); return true;
  }, sel || null, { timeout: 25000, polling: "raf" }).then(() => true).catch(() => false);
}
// The golfer can USE the hole map: style loaded, this hole's geometry in the source, framed (no loading cover), dock up.
const MAP_USABLE = () => {
  const host = [...document.querySelectorAll(".maplibregl-map")].find((e) => e.__gsMap && e.getBoundingClientRect().height > 0); if (!host) return false;
  const m = host.__gsMap; if (!(m.style && m.style._loaded)) return false;   // style parsed (isStyleLoaded() would also wait for every tile)
  const src = m.getSource("hole"); const feats = src && (src._data?.features || src._data?.geojson?.features); if (!feats || !feats.length) return false;
  if (document.querySelector(".glmap-framing, .glmap-fail")) return false;
  const d = document.querySelector(".glmap-dock"); if (!d || d.getBoundingClientRect().height === 0) return false;
  return true;
};
const MAP_IDLE = () => { const host = [...document.querySelectorAll(".maplibregl-map")].find((e) => e.__gsMap && e.getBoundingClientRect().height > 0); if (!host) return false; const m = host.__gsMap; return m.loaded() && m.areTilesLoaded() && !document.querySelector(".glmap-framing"); };
async function waitMark(pg, fn, key) {
  return pg.waitForFunction(([src, k]) => { const f = new Function(`return (${src})()`); if (f()) { window.__pb[k] = Math.round(performance.now()); return true; } return false; }, [fn.toString(), key], { timeout: 25000, polling: "raf" }).then(() => true).catch(() => false);
}
async function sample(pg, tiles) {
  await sleep(400);
  const s = await pg.evaluate(() => {
    const res = performance.getEntriesByType("resource"); const fcp = performance.getEntriesByName("first-contentful-paint")[0];
    const sum = (re) => res.filter((r) => re.test(r.name)).reduce((s, r) => s + (r.transferSize || 0), 0);
    const api = res.filter((r) => r.name.includes("/api/"));
    return { ready: window.__pb.readyAt, mapUsable: window.__pb.mapUsable ?? null, mapIdle: window.__pb.mapIdle ?? null, fcp: fcp ? Math.round(fcp.startTime) : null, lt: window.__pb.lt.length, ltMax: window.__pb.lt.length ? Math.max(...window.__pb.lt) : 0, cls: window.__pb.cls, shifts: window.__pb.shifts || [], js: sum(/\.js(\?|$)/), css: sum(/\.css(\?|$)/), api: api.length, waterfall: api.map((r) => ({ p: r.name.replace(location.origin, "").replace(/[A-Z0-9]{4,}|o_[A-Z0-9]+/g, ":id").replace(/\?.*$/, ""), s: Math.round(r.startTime), e: Math.round(r.responseEnd) })) };
  });
  s.tiles = tiles.n; return s;
}
const load = [];
for (const sc of LOADS) for (const profile of PROFILES) {
  const cold = [], warm = [];
  for (let i = 0; i < RUNS; i++) {
    const { ctx, pg, tiles } = await newCtx(profile, sc.signedOut, sc.openScore);
    try {
      await pg.goto(base + "/" + sc.hash, { waitUntil: "commit" });
      if (!(await waitReady(pg, sc.ready)) && process.env.PB_SHOT) { await pg.screenshot({ path: `${process.env.PB_SHOT}/fail_${sc.id}_${profile}.png` }); console.log("  not ready:", (await pg.evaluate(() => [...document.querySelectorAll(".gsl")].map((e) => e.className).join(";") + " :: " + (document.body.innerText.match(/(Loading|Connecting|Opening|Fetching)[^\n]*/g) || []).join(" / "))).replace(/\n/g, " | ")); }
      if (sc.map) { await waitMark(pg, MAP_USABLE, "mapUsable"); await waitMark(pg, MAP_IDLE, "mapIdle"); }
      cold.push(await sample(pg, tiles));
      if (sc.openScore) await pg.evaluate((c) => sessionStorage.setItem(`gs:openScore:${c}`, "1"), live.code);
      tiles.n = 0;
      await pg.reload({ waitUntil: "commit" }); await waitReady(pg, sc.ready);
      if (sc.map) { await waitMark(pg, MAP_USABLE, "mapUsable"); await waitMark(pg, MAP_IDLE, "mapIdle"); }
      warm.push(await sample(pg, tiles));
    } catch (e) { console.log("  ", sc.id, profile, "run", i, "error", String(e).slice(0, 120)); } finally { await ctx.close(); }
  }
  for (const [cache, rs] of [["cold", cold], ["warm", warm]]) {
    const row = { id: sc.id, profile, cache, ready: stat(rs.map((r) => r.ready)), fcp: stat(rs.map((r) => r.fcp)), longTasks: stat(rs.map((r) => r.lt)).med, longestTask: stat(rs.map((r) => r.ltMax)).med, cls: Math.round(Math.max(0, ...rs.map((r) => r.cls || 0)) * 1000) / 1000, shifts: (rs.slice().sort((p, q) => (q.cls || 0) - (p.cls || 0))[0] || {}).shifts || [], jsKB: Math.round((rs[0]?.js || 0) / 1024), cssKB: Math.round((rs[0]?.css || 0) / 1024), api: rs[0]?.api ?? null, waterfall: rs[0]?.waterfall || [], failed: RUNS - rs.filter((r) => r.ready != null).length };
    if (sc.map) { row.mapUsable = stat(rs.map((r) => r.mapUsable)); row.mapIdle = stat(rs.map((r) => r.mapIdle)); row.tiles = stat(rs.map((r) => r.tiles)).med; }
    load.push(row); console.log(`load ${sc.id.padEnd(12)} ${profile.padEnd(6)} ${cache} ready med ${row.ready.med} p95 ${row.ready.p95}${sc.map ? ` · usable ${row.mapUsable.med}/${row.mapUsable.p95} · idle ${row.mapIdle.med}/${row.mapIdle.p95} · tiles ${row.tiles}` : ""} · CLS ${row.cls} · api ${row.api}${row.failed ? ` · ${row.failed} failed` : ""}`);
  }
}

// ---------------- interactions (real latency, in-page) ----------------
async function measureTap(pg, cond, a, tap) {
  await pg.evaluate(([src, x]) => {
    window.__pm = { tap: null, done: null }; const f = new Function("a", `return (${src})(a)`);
    const tick = () => { if (window.__pm.tap != null) { let ok = false; try { ok = !!f(x); } catch { /* */ } if (ok) { window.__pm.done = performance.now(); return; } } requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }, [cond.toString(), a ?? null]);
  await tap();
  const ok = await pg.waitForFunction(() => window.__pm && window.__pm.done != null, null, { timeout: 20000 }).then(() => true).catch(() => false);
  const m = await pg.evaluate(() => window.__pm);
  return ok && m.tap != null ? m.done - m.tap : null;
}
const mapState = () => { const w = [...document.querySelectorAll(".maplibregl-map")].map((e) => e.__gsMap).find(Boolean); if (!w) return null; return { id: w.__pbId || (w.__pbId = Math.random().toString(36).slice(2)), c: w.getCenter() }; };
const interact = []; const IR = {}; const note = {};
const push = (id, profile, v) => { (IR[`${id}|${profile}`] ||= []).push(v); };
for (const profile of PROFILES) {
  if (ONLY.length && !ONLY.includes("interact")) break;
  for (let i = 0; i < RUNS; i++) {
    const { ctx, pg } = await newCtx(profile, false, true);
    try {
      await pg.goto(base + `/#/r/${live.code}`, { waitUntil: "commit" }); await waitReady(pg, ".glmap-dock, .holehead");
      await waitMark(pg, MAP_IDLE, "mapIdle"); await sleep(300);
      const box = await pg.locator(".maplibregl-canvas").first().boundingBox().catch(() => null);
      if (box) { await pg.mouse.move(box.x + box.width / 2, box.y + box.height / 3); await pg.mouse.down(); await pg.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 3 + 40, { steps: 6 }); await pg.mouse.up(); await sleep(400); }
      const m0 = await pg.evaluate(mapState);
      // Leaderboard -> Play: the hole map usable again (PERF8 rebuilt the map on this switch)
      await pg.locator("nav.tabs button").nth(1).click(); await sleep(300);
      push("board_to_play_map", profile, await measureTap(pg, MAP_USABLE, null, () => pg.locator("nav.tabs button").nth(2).click()));
      await sleep(300);
      const m1 = await pg.evaluate(mapState);
      if (m0 && m1) { (note.rebuilt ||= []).push(m0.id !== m1.id); (note.kept ||= []).push(Math.abs(m0.c.lng - m1.c.lng) < 1e-6 && Math.abs(m0.c.lat - m1.c.lat) < 1e-6); }
      // next hole: the next hole's header shown, the camera settled on it and the map usable
      const h0 = await pg.evaluate(() => document.querySelector(".glmap-top")?.getAttribute("aria-label") || "");
      push("next_hole_map", profile, await measureTap(pg, (src) => { const t = document.querySelector(".glmap-top"); if (!t || t.getAttribute("aria-label") === src.h0) return false; const host = [...document.querySelectorAll(".maplibregl-map")].find((e) => e.__gsMap && e.getBoundingClientRect().height > 0); return !!host && !!host.__gsMap.style && host.__gsMap.style._loaded && !document.querySelector(".glmap-framing"); }, { h0 }, () => pg.locator(".glmap button[aria-label='next hole']").first().click()));
    } catch (e) { console.log("  interact run", i, profile, "error", String(e).slice(0, 160)); } finally { await ctx.close(); }
  }
  for (const [k, v] of Object.entries(IR)) { const [id, p] = k.split("|"); if (p !== profile) continue; const row = { id, profile, ms: stat(v), runs: v.map((x) => (x == null ? null : Math.round(x))) };
    if (id === "board_to_play_map" && note.rebuilt) row.note = `map rebuilt ${note.rebuilt.filter(Boolean).length}/${note.rebuilt.length}; pan kept ${note.kept.filter(Boolean).length}/${note.kept.length}`;
    interact.push(row); console.log(`tap  ${id.padEnd(20)} ${profile.padEnd(6)} med ${row.ms.med} p95 ${row.ms.p95} (${row.runs.join(",")})${row.note ? " · " + row.note : ""}`); }
  note.rebuilt = []; note.kept = [];
}
await browser.close(); server.close(); await mf.dispose();
const out = { label: LABEL, sha, dist: DIST.replace(ROOT, "."), at: new Date().toISOString(), runs: RUNS, profiles: PROFILES, method: "see header of ux/load9_bench.mjs", bundle, load, interact };
writeFileSync(join(OUT, `bench_${LABEL}.json`), JSON.stringify(out, null, 1));
console.log(`wrote docs/review/load9/bench_${LABEL}.json`);
process.exit(0);
