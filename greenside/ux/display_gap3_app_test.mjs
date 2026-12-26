// GAP3 — course display completion, in the RUNNING app (built SPA + real worker in miniflare, real OSM fixture and
// official scorecard as regression fixtures, stubbed provider that can be switched off).
// Journeys:
//   1. every layout at 1920x1080 and 3840x2160 with ZERO groups (screenshots)
//   2. the first group of the day: the display is on its 5-minute quiet timer, yet the marker appears within seconds
//      because the club pushes "re-read now" on the display's socket; exactly ONE extra read is made. Hidden tab: the
//      socket is closed and NOTHING is read when another group goes out; shown again: one catch-up read
//   3. every layout at both sizes WITH groups on the course (screenshots); a golfer who has not shared location is
//      never on the map
//   4. a club with two courses: the screen chooses which one it shows; remembered; carried by the link
//   5. staff Live Course WITH rounds present: the permanent course drawing is the base, groups are an overlay (no
//      satellite map)
//   6. event branding: staff set a tournament's title banner and sponsor logo in the app; it shows on the TV, the
//      spectator page (with the course in the chosen layout) and a registration page, and never overlaps the
//      leaderboard, the map or the form (bounding boxes)
//   7. unmapped fallback in every layout at both sizes (screenshots)
//   8. provider outage, then recovery by itself once the (test-shortened) negative-cache window has passed
//   9. revocation: rotating the display link ends the display
// Run: npx vite build && npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs --log-level=error && node ux/display_gap3_app_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { evidenceDir } from "./evidence_dir.mjs";
import { blockProduction } from "./p12_netguard.mjs";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { tmpdir } from "node:os";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.GAP3_PORT), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "p12", "final"); mkdirSync(SHOTS, { recursive: true }); const SHOT = process.env.SHOTS !== "0";
const JF = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 10000, step = 80) => { const t = Date.now(); for (;;) { const v = await f(); if (v || Date.now() - t > ms) return v; await sleep(step); } };
console.log("GAP3 course display completion (running app)");

const cardJ = JF("worker/fixtures/corpus_p12/p12_legend_bristlecone_card.json");
const TEES = cardJ.tees.map((t) => ({ name: t.name, holes: t.yards.map((y, i) => ({ num: i + 1, par: cardJ.rows[t.parRow][i], si: cardJ.rows[t.siRow][i], yards: y })) }));
const HOLES = TEES.find((t) => t.name === "Blue").holes;
const OSM = JF("worker/fixtures/osm/legend_bristlecone.json");
const AT = { lat: 43.1141, lng: -88.3225 }, FAR = { lat: 44.5, lng: -90.1 }, FAR2 = { lat: 46.1, lng: -92.2 };
let down = false, osmCalls = 0;
const near = (la, ln, c) => Math.abs(la - c.lat) < 0.06 && Math.abs(ln - c.lng) < 0.08;
const PERSIST = mkdtempSync(join(tmpdir(), "gap3-"));
const mk = (extra = {}) => new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", durableObjectsPersist: PERSIST,
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1", DISPLAY_NEG_TTL_S: "2", ...extra },
  outboundService: async (req) => {
    const u = new URL(req.url);
    if (/overpass/.test(u.hostname)) { osmCalls++; if (down) return new Response("down", { status: 504 });
      const body = decodeURIComponent(await req.text().catch(() => "")); const m = /around:\d+,(-?[\d.]+),(-?[\d.]+)/.exec(body); const la = m ? Number(m[1]) : NaN, ln = m ? Number(m[2]) : NaN;
      const moved = () => OSM.elements.map((e) => ({ ...e, ...(e.lat != null ? { lat: e.lat - AT.lat + FAR2.lat, lon: e.lon - AT.lng + FAR2.lng } : {}), ...(e.geometry ? { geometry: e.geometry.map((p) => ({ lat: p.lat - AT.lat + FAR2.lat, lon: p.lon - AT.lng + FAR2.lng })) } : {}), ...(e.bounds ? { bounds: undefined } : {}) }));
      return new Response(JSON.stringify({ elements: near(la, ln, AT) ? OSM.elements : near(la, ln, FAR2) ? moved() : [] }), { headers: { "content-type": "application/json" } }); }
    if (u.hostname === "api.openstreetmap.org") { osmCalls++; return down ? new Response("down", { status: 503 }) : new Response(JSON.stringify({ elements: [] }), { headers: { "content-type": "application/json" } }); }
    return new Response("no network in test", { status: 599 });
  },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
let mf = mk(); await mf.ready;
const base = `http://127.0.0.1:${PORT}`; let ipn = 0; const fip = () => `198.51.${100 + Math.floor(ipn / 250) % 100}.${(++ipn) % 250 + 1}`;
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
const post = async (p, a, b, h = {}) => J(await mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": fip(), ...auth(a), ...h }, body: JSON.stringify(b || {}) }));
const get = async (p, a, h = {}) => J(await mf.dispatchFetch(base + p, { headers: { "cf-connecting-ip": fip(), ...auth(a), ...h } }));
const signup = async (u, n) => { const r = await post("/api/account/signup", null, { username: u, password: "secret123", name: n }); return { id: r.accountId, secret: r.secret, name: r.name, username: r.username, recovery: [] }; };
const OWNER = await signup("dspowner", "Sam Host");
await mf.dispose(); mf = mk({ PLATFORM_OWNERS: OWNER.id }); await mf.ready;
const cat = async (path, body) => { const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); return (await ns.get(ns.idFromName("global")).fetch(`https://do/${path}`, body ? { method: "POST", body: JSON.stringify(body) } : {})).json(); };
const up = (name, at) => cat("upsert", { name, where: "Hartland, WI", holes: HOLES, tees: TEES, defaultTee: "Blue", source: "provider", coordSrc: "provider", ...at });

// ---- the running app: static SPA + API relay (can be switched "unreachable") + socket relay (can be cut) ----
let apiDown = false; const apiLog = []; const socks = new Set();
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, base);
    if (u.pathname.startsWith("/api")) {
      apiLog.push({ path: u.pathname, key: !!req.headers["x-tv-key"], acct: !!req.headers["x-account-id"] });
      if (apiDown) { res.statusCode = 503; res.end("unreachable"); return; }
      const c = []; for await (const x of req) c.push(x); const body = Buffer.concat(c);
      const r = await mf.dispatchFetch(base + req.url, { method: req.method, headers: { ...req.headers, "cf-connecting-ip": fip() }, body: (req.method === "GET" || req.method === "HEAD") ? undefined : body });
      const buf = Buffer.from(await r.arrayBuffer());
      res.statusCode = r.status; res.setHeader("content-type", r.headers.get("content-type") || "application/json"); res.end(buf); return;
    }
    let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
    res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p));
  } catch (e) { res.statusCode = 500; res.end(String(e)); }
});
const wss = new WebSocketServer({ noServer: true, handleProtocols: (set) => (set.has("gs2-spect.1") ? "gs2-spect.1" : false) }); const upgrades = [];
server.on("upgrade", async (req, socket, head) => {
  let r = null;
  try { r = await mf.dispatchFetch(base + req.url, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": fip(), ...(req.headers["sec-websocket-protocol"] ? { "Sec-WebSocket-Protocol": req.headers["sec-websocket-protocol"] } : {}) } }); } catch (e) { console.log("  relay", String(e).slice(0, 120)); }
  const mws = r && r.webSocket; upgrades.push({ path: new URL(req.url, base).pathname, status: r ? r.status : 0 }); if (process.env.DSPB_DEBUG) console.log("  upgrade", req.url.slice(0, 80), r && r.status);
  if (!mws) { try { socket.write(`HTTP/1.1 ${r ? r.status : 502} Refused\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); socket.destroy(); } catch { /* */ } return; }
  mws.accept(); const early = []; let client = null;
  mws.addEventListener("message", (e) => { if (client) { try { client.send(e.data); } catch { /* */ } } else early.push(e.data); });
  mws.addEventListener("close", (e) => { try { if (client) client.close(e.code >= 3000 && e.code < 5000 ? e.code : 1000, e.reason || ""); else socket.destroy(); } catch { /* */ } });
  wss.handleUpgrade(req, socket, head, (c) => {
    client = c; socks.add(c); for (const t of early.splice(0)) { try { c.send(t); } catch { /* */ } }
    c.on("message", (data) => { try { mws.send(typeof data === "string" ? data : data.toString()); } catch { /* */ } });
    c.on("close", () => { socks.delete(c); try { mws.close(); } catch { /* */ } });
  });
});
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));

// ---- fixtures ----
const HOME = await up("Riverside Links", AT), SECOND = await up("Riverside Short Course", { lat: AT.lat + 0.0002, lng: AT.lng }), BARE = await up("Unmapped Meadows", FAR), DOWNC = await up("Outage Valley", FAR2);
const org = (await post("/api/org/create", OWNER, { name: "Riverside Club" })).orgId;
ok(!!org && !!HOME.id, "setup: a club and its catalog course");
const key = (await post(`/api/org/${org}/tv-key`, OWNER, { action: "create" })).key;
const mkOuting = async (o, name, c, at, minsAgo) => { const r = await post(`/api/org/${o}/outing`, OWNER, { name, courseName: c.name, courseId: c.id, lat: at.lat, lng: at.lng, course: HOLES.map((h) => ({ num: h.num, par: h.par, si: h.si })), teeName: "Blue", players: [] }); await post(`/api/org/${o}/outing/${r.code}/schedule`, OWNER, { startsAt: Date.now() - minsAgo * 60000, tz: "America/Chicago" }); return r.code; };
async function golfer(code, p) {
  const ws = (await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; const inbox = []; ws.accept(); ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  const waitFor = (pred, ms = 4000) => until(() => inbox.find(pred) || null, ms, 10);
  ws.send(JSON.stringify({ type: "addPlayer", id: p.id, name: p.name, hcp: 10, group: p.group }));
  const sess = await waitFor((m) => m.type === "session" && m.pid === p.id);
  ws.send(JSON.stringify({ type: "identify", pid: p.id, sk: sess?.sk, rid: 1 })); await waitFor((m) => m.type === "identified");
  let n = 0;
  const score = async (hole, v) => { const opId = `${p.id}-${hole}-${++n}`; ws.send(JSON.stringify({ type: "op", op: { opId, kind: "score", player: p.id, hole, value: v, seq: n, basis: 0 } })); return waitFor((m) => m.type === "opAck" && m.opId === opId); };
  // a phone that shares location keeps reporting (the server treats a fix older than 45 s as no position at all)
  let gen = null, at = 0, timer = null;
  const ping = () => { try { ws.send(JSON.stringify({ type: "pos", id: p.id, lat: AT.lat + 0.001, lng: AT.lng + 0.001, acc: 6, hole: at, gen, age: 1000 })); } catch { /* */ } };
  const share = async (hole) => { ws.send(JSON.stringify({ type: "shareStart", id: p.id, op: "s" + (++n) })); const ack = await waitFor((m) => m.type === "shareAck"); gen = ack?.gen; at = hole; ping(); clearInterval(timer); timer = setInterval(ping, 10000); };
  const stop = () => clearInterval(timer);
  return { score, share, stop };
}
const disp = (o = org, k = key) => get(`/api/org/${o}/display`, null, { "x-tv-key": k });

const browser = await chromium.launch();
const NAMES = ["Amy Lee", "Bo Park", "Cy Young", "Dee Ruiz", "Amy", "Park", "Young", "Ruiz", "Member Day", "Late Starters"];
async function ctxFor(w, h, { account = null, appearance = null, plant = {} } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps/, (r) => r.abort());
  await blockProduction(ctx);
  await ctx.addInitScript((a) => { try { if (sessionStorage.getItem("__s")) return; sessionStorage.setItem("__s", "1"); if (a.account) localStorage.setItem("gs:account", JSON.stringify(a.account)); if (a.appearance) localStorage.setItem("gs:appearance", a.appearance); for (const [k, v] of Object.entries(a.plant || {})) localStorage.setItem(k, v); } catch { /* */ } }, { account, appearance, plant });
  await ctx.addInitScript(() => { window.__hidden = false; Object.defineProperty(Document.prototype, "visibilityState", { configurable: true, get() { return window.__hidden ? "hidden" : "visible"; } }); Object.defineProperty(Document.prototype, "hidden", { configurable: true, get() { return !!window.__hidden; } }); window.__GS2_SPECT_TIMING__ = { hiddenGraceMs: 400 }; });
  const pg = await ctx.newPage(); const errs = [];
  pg.on("pageerror", (e) => { errs.push(String(e)); console.log("  PAGEERR", String(e).slice(0, 200)); });
  return { ctx, pg, errs };
}
// the display's own "shown again" catch-up; resolves once the live overlay it asked for has arrived and been drawn
const refresh = async (pg) => { const got = pg.waitForResponse((r) => /\/display$/.test(new URL(r.url()).pathname), { timeout: 10000 }).catch(() => null); await pg.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await got; await pg.waitForTimeout(200); };
// What is actually drawn: geometry of the rendered SVG, read from the live DOM.
// The map area can change by a few per cent when the live groups arrive, and the drawing follows one frame later (seen
// frame by frame at 3840x2160: 1784 px drawn in a 1657 px area, then 1657). Read once the two agree; a drawing that never
// follows is still read, and fails the checks below.
const settled = (pg) => pg.waitForFunction(() => { const b = document.querySelector(".dsp-map")?.getBoundingClientRect(), s = document.querySelector(".dsp-map svg")?.getBoundingClientRect(); return !b || !s || (Math.abs(b.width - s.width) < 2 && Math.abs(b.height - s.height) < 2); }, null, { timeout: 4000 }).catch(() => {});
const drawn = async (pg) => { await settled(pg); return read(pg); };
const read = (pg) => pg.evaluate(() => {
  const root = document.querySelector(".pz-tv.dsp"); if (!root) return null;
  const R = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom, cx: b.x + b.width / 2, cy: b.y + b.height / 2 }; };
  const box = document.querySelector(".dsp-mapbox"), svg = document.querySelector(".dsp-map svg");
  const hn = [...document.querySelectorAll(".dsp-map g.dsp-hn")].map((g) => ({ n: Number(g.getAttribute("data-hole")), t: g.querySelector("text")?.textContent, fs: parseFloat(getComputedStyle(g.querySelector("text")).fontSize), ...R(g) }));
  const greens = [...document.querySelectorAll(".dsp-map g.dsp-green")].map((g) => ({ n: Number(g.getAttribute("data-green")), ...R(g) }));
  const mk = [...document.querySelectorAll(".dsp-map g.dsp-mk")].map((g) => ({ no: g.getAttribute("data-marker"), hole: Number(g.getAttribute("data-hole")), status: g.getAttribute("data-status"), shape: g.getAttribute("data-shape"), text: g.querySelector("text")?.textContent, fill: getComputedStyle(g.querySelector(".dsp-mk-body")).fill, fs: parseFloat(getComputedStyle(g.querySelector("text")).fontSize), ...R(g) }));
  const rows = [...document.querySelectorAll(".pz-tv-table tbody tr")].map((tr) => ({ no: tr.getAttribute("data-tvno"), hole: tr.children[tr.children.length - 3].textContent.trim(), status: [...tr.querySelector(".pz-chip").classList].find((c) => c.startsWith("pz-") && c !== "pz-chip").slice(3) }));
  const tot = Object.fromEntries([...document.querySelectorAll(".pz-tv-sum [data-total]")].map((s) => [s.getAttribute("data-total"), Number(s.querySelector("b").textContent)]));
  return { layout: root.getAttribute("data-layout"), chosen: root.getAttribute("data-layout-chosen"), state: root.getAttribute("data-course-state"), vw: innerWidth, vh: innerHeight, root: R(root),
    box: R(box), svg: R(svg), board: R(document.querySelector(".dsp-boardcol")), table: R(document.querySelector(".pz-tv-table")), hn, greens, mk, rows, tot,
    fw: document.querySelectorAll(".dsp-fw path").length, bunkers: document.querySelectorAll(".dsp-bunker path").length,
    empty: document.querySelector(".pz-tv-empty")?.textContent || "", why: document.querySelector('[data-testid="dsp-fallback"]')?.textContent || "", test: document.querySelector('[data-testid="dsp-test-label"]')?.textContent || "",
    tableFs: document.querySelector(".pz-tv-table td") ? parseFloat(getComputedStyle(document.querySelector(".pz-tv-table td")).fontSize) : 0, orgFs: parseFloat(getComputedStyle(document.querySelector(".pz-tv-org")).fontSize),
    hscroll: document.documentElement.scrollWidth > innerWidth + 1, vscroll: document.documentElement.scrollHeight > innerHeight + 1, text: document.body.innerText };
});
// A real pixel of the rendered page (screenshot of a 3x3 clip, decoded in the browser).
async function pixel(pg, x, y) {
  const png = (await pg.screenshot({ clip: { x: Math.round(x) - 1, y: Math.round(y) - 1, width: 3, height: 3 } })).toString("base64");
  return pg.evaluate(async (b64) => { const img = new Image(); img.src = "data:image/png;base64," + b64; await img.decode(); const c = document.createElement("canvas"); c.width = 3; c.height = 3; const g = c.getContext("2d"); g.drawImage(img, 0, 0); const d = g.getImageData(1, 1, 1, 1).data; return [d[0], d[1], d[2]]; }, png);
}
const wholeCourse = (d, tag) => {
  ok(d.state === "mapped" && d.hn.length === 18 && d.hn.map((h) => h.t).join() === Array.from({ length: 18 }, (_, i) => String(i + 1)).join(), `${tag}: all 18 hole numbers are drawn (${d.state}, ${d.hn.length})`);
  ok(d.greens.length === 18 && d.fw > 10 && d.bunkers > 10, `${tag}: greens, fairways and bunkers are drawn (${d.greens.length} greens, ${d.fw} fairways, ${d.bunkers} bunkers)`);
  const xs = d.hn.concat(d.greens).map((h) => h.cx), ys = d.hn.concat(d.greens).map((h) => h.cy);
  const sw = (Math.max(...xs) - Math.min(...xs)) / d.box.w, sh = (Math.max(...ys) - Math.min(...ys)) / d.box.h;
  ok(d.hn.concat(d.greens).every((h) => h.x >= d.box.x - 1 && h.r <= d.box.r + 1 && h.y >= d.box.y - 1 && h.b <= d.box.b + 1), `${tag}: every hole is inside the map (nothing clipped)`);
  ok(Math.max(sw, sh) >= 0.8 && Math.min(sw, sh) >= 0.45, `${tag}: the course is framed to the space (spans ${(sw * 100).toFixed(0)}% x ${(sh * 100).toFixed(0)}% of the map)`);
};


const LAYOUTS = ["map", "left", "right", "board"], SIZES = [[1920, 1080], [3840, 2160]];
const shot = async (pg, name) => { if (SHOT) await pg.screenshot({ path: join(SHOTS, name) }); };
const RB = (pg, sel) => pg.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, r: b.right, b: b.bottom, w: b.width, h: b.height }; }, sel);
const apart = (a, b) => !!a && !!b && (a.r <= b.x + 1 || b.r <= a.x + 1 || a.b <= b.y + 1 || b.b <= a.y + 1); // two boxes that do not overlap
const reads = (re, from = 0) => apiLog.slice(from).filter((x) => re.test(x.path)).length;
const setHidden = async (pg, h) => { await pg.evaluate((v) => { window.__hidden = v; document.dispatchEvent(new Event("visibilitychange")); }, h); };

await post(`/api/org/${org}/display-course`, OWNER, { courseId: HOME.id });
const org2 = (await post("/api/org/create", OWNER, { name: "Meadows Club" })).orgId; await post(`/api/org/${org2}/display-course`, OWNER, { courseId: BARE.id });
const key2 = (await post(`/api/org/${org2}/tv-key`, OWNER, { action: "create" })).key;

// =========================================================== 1. ZERO GROUPS, every layout, 1080p and 4K
for (const [w, h] of SIZES) for (const l of LAYOUTS) {
  const { ctx, pg, errs } = await ctxFor(w, h);
  await pg.goto(`${base}/#/tv/${org}/${key}?v=${l}`, { waitUntil: "load" });
  await pg.waitForSelector(l === "board" ? '[data-testid="dsp-totals"]' : ".dsp-map g.dsp-hn", { timeout: 20000 }); await pg.waitForSelector('[data-testid="dsp-totals"]', { timeout: 10000 });
  const d = await drawn(pg);
  ok(d.layout === l && d.tot.groups === 0 && d.mk.length === 0 && !d.hscroll && !d.vscroll, `zero groups ${w}x${h} ${l}: layout applied, 0 groups out, no markers, no scrolling (${d.layout}, ${JSON.stringify(d.tot)})`);
  if (l === "board") ok(!d.box && /No groups on the course right now/.test(d.empty), `zero groups ${w}x${h} board: no map, the list says nobody is out`);
  else { wholeCourse(d, `zero groups ${w}x${h} ${l}`);
    if (l === "map") ok(d.box.w >= d.vw * 0.9 && !d.board, `zero groups ${w}x${h} map: the course fills the screen`);
    if (l === "left") ok(d.board && d.board.r <= d.box.x + 1, `zero groups ${w}x${h} left: leaderboard column left of the course`);
    if (l === "right") ok(d.board && d.box.r <= d.board.x + 1, `zero groups ${w}x${h} right: leaderboard column right of the course`); }
  await shot(pg, `gap3_tv_${w}x${h}_${l}_zero_groups.png`);
  ok(errs.length === 0, `zero groups ${w}x${h} ${l}: no page errors`);
  await ctx.close();
}

// =========================================================== 2. THE FIRST GROUP OF THE DAY: push, not a faster poll
const T = await ctxFor(1920, 1080); const tv = T.pg;
const u0 = upgrades.length;
await tv.goto(`${base}/#/tv/${org}/${key}`, { waitUntil: "load" }); await tv.waitForSelector(".dsp-map g.dsp-hn", { timeout: 20000 });
ok(!!(await until(() => upgrades.slice(u0).some((u) => u.path.endsWith("/display-live") && u.status === 101), 10000)) && !!(await tv.waitForSelector('.pz-tvscreen[data-push="live"]', { timeout: 10000 }).catch(() => null)), "the display holds its push socket (display-live, 101)");
await sleep(1500);
const a0 = apiLog.length;
ok(reads(/\/display$/) >= 1 && (await drawn(tv)).tot.groups === 0, "the quiet display has read the overlay and shows 0 groups (its next timed read is 5 minutes away)");
const code = await mkOuting(org, "Member Day", HOME, AT, 20);
const amy = await golfer(code, { id: "pAmy", name: "Amy Lee", group: "1" }), bo = await golfer(code, { id: "pBo", name: "Bo Park", group: "2" });
await sleep(700);
ok(reads(/\/display$/, a0) === 0, `setting up the outing and joining it causes no read (${reads(/\/display$/, a0)})`);
const t0 = Date.now(); await amy.score(1, 4); await amy.share(2);
const mkEl = await tv.waitForSelector(".dsp-map g.dsp-mk", { timeout: 15000 }).catch(() => null);
const tMarker = Date.now() - t0;
ok(!!mkEl && tMarker < 12000, `FIRST GROUP OF THE DAY: its marker is on the display ${tMarker} ms after it went out (the quiet timer is 300000 ms)`);
let d = await drawn(tv);
ok(d.mk.length === 1 && d.mk[0].hole === 2 && d.tot.groups === 1, `the marker is on hole 2, 1 group out (${JSON.stringify(d.mk.map((m) => [m.no, m.hole]))})`);
const pushReads = reads(/\/display$/, a0);
ok(pushReads >= 1 && pushReads <= 2, `the push caused ${pushReads} overlay read(s) (one per nudge: first score, first shared location), not a poll loop`);
ok(reads(/\/course-map$/, a0) === 0, "the course drawing was not re-read for it");
// hidden tab: no reads at all, even when a group goes out; the socket is closed
await setHidden(tv, true);
ok(!!(await tv.waitForFunction(() => document.querySelector(".pz-tvscreen")?.getAttribute("data-push") !== "live", null, { timeout: 8000 }).catch(() => null)), "HIDDEN: the push socket is closed after the short grace period");
const h0 = apiLog.length;
await bo.score(1, 5); await bo.share(2); await sleep(4000);
ok(apiLog.length === h0, `HIDDEN: a second group going out causes NO request of any kind from the hidden display (${apiLog.slice(h0).map((x) => x.path).join(", ")})`);
ok((await drawn(tv)).mk.length === 1, "HIDDEN: nothing is drawn meanwhile");
await setHidden(tv, false);
await tv.waitForFunction(() => document.querySelectorAll(".dsp-map g.dsp-mk").length === 2, null, { timeout: 15000 }).catch(() => {});
d = await drawn(tv);
ok(d.mk.length === 2 && d.tot.groups === 2, `SHOWN AGAIN: the display catches up at once (${d.mk.length} markers)`);
ok(reads(/\/display$/, h0) >= 1 && reads(/\/display$/, h0) <= 3, `SHOWN AGAIN: by ${reads(/\/display$/, h0)} read(s)`);
await T.ctx.close();

// =========================================================== 3. WITH GROUPS, every layout, 1080p and 4K; consent
const cy = await golfer(code, { id: "pCy", name: "Cy Young", group: "3" }); await cy.score(1, 4); // never shares location
await until(async () => (await disp()).rows?.length === 3, 8000);
for (const [w, h] of SIZES) for (const l of LAYOUTS) {
  const { ctx, pg, errs } = await ctxFor(w, h);
  await pg.goto(`${base}/#/tv/${org}/${key}?v=${l}`, { waitUntil: "load" });
  await pg.waitForSelector(l === "board" ? ".pz-tv-table tbody tr" : ".dsp-map g.dsp-mk", { timeout: 20000 });
  if (l !== "map") await pg.waitForSelector(".pz-tv-table tbody tr", { timeout: 10000 });
  const g = await drawn(pg);
  ok(g.layout === l && g.tot.groups === 3 && !g.hscroll && !g.vscroll, `groups ${w}x${h} ${l}: 3 groups out, no scrolling (${JSON.stringify(g.tot)})`);
  if (l !== "board") { wholeCourse(g, `groups ${w}x${h} ${l}`);
    ok(g.mk.length === 2 && g.mk.every((m) => m.hole === 2 && m.x >= g.box.x && m.r <= g.box.r && m.y >= g.box.y && m.b <= g.box.b), `groups ${w}x${h} ${l}: the two groups sharing location are drawn inside the map (${g.mk.length})`);
    ok(g.mk.every((m) => m.fs >= (w >= 3840 ? 26 : 13)), `groups ${w}x${h} ${l}: marker numbers are legible at this size (${g.mk.map((m) => Math.round(m.fs)).join(",")} px)`); }
  if (l !== "map") { ok(g.rows.length === 3, `groups ${w}x${h} ${l}: all three groups are on the pace list`);
    const listed = g.rows.map((r) => r.no), marked = g.mk.map((m) => m.no);
    if (l !== "board") ok(listed.filter((n) => !marked.includes(n)).length === 1, `groups ${w}x${h} ${l}: CONSENT: the group that never shared location is listed and NOT on the map`); }
  ok(NAMES.every((n) => !g.text.includes(n)) && !g.text.includes(code), `groups ${w}x${h} ${l}: no golfer name, event name or round code on the screen`);
  await shot(pg, `gap3_tv_${w}x${h}_${l}_groups.png`);
  ok(errs.length === 0, `groups ${w}x${h} ${l}: no page errors`);
  await ctx.close();
}

// =========================================================== 4. TWO COURSES: the screen chooses which it shows
ok((await post(`/api/org/${org}/display-course`, OWNER, { courseId: SECOND.id, add: true })).ok, "setup: the club lists a second course");
{
  const { ctx, pg, errs } = await ctxFor(1920, 1080);
  await pg.goto(`${base}/#/tv/${org}/${key}`, { waitUntil: "load" }); await pg.waitForSelector(".dsp-map g.dsp-mk", { timeout: 20000 });
  ok(/Riverside Links/.test(await pg.locator(".pz-tv-sub").innerText()), "two courses: the display opens on the club's default course");
  await pg.locator(".dsp-opt").click(); const dlg = pg.locator('[data-testid="dsp-layout-dialog"]'); await dlg.waitFor({ timeout: 5000 });
  const pick = pg.locator('[data-testid="dsp-coursepick"]');
  ok((await pick.locator("option").allInnerTexts()).join("|") === "Riverside Links|Riverside Short Course", `the layout dialog offers the club's courses (${(await pick.locator("option").allInnerTexts()).join("|")})`);
  const pb = await pick.boundingBox(); ok(pb.height >= 44, `the course control is a 44px target (${Math.round(pb.height)})`);
  const xb = await pg.getByRole("button", { name: "Close", exact: true }).boundingBox(); ok(xb && xb.width >= 44 && xb.height >= 44, "the dialog has a visible 44px X named Close");
  await pick.selectOption(SECOND.id); await pg.locator('[data-testid="dsp-start"]').click();
  await pg.waitForFunction(() => /Riverside Short Course/.test(document.querySelector(".pz-tv-sub")?.textContent || ""), null, { timeout: 15000 });
  await pg.waitForFunction(() => document.querySelectorAll(".dsp-map g.dsp-mk").length === 0 && document.querySelectorAll(".dsp-map g.dsp-hn").length === 18, null, { timeout: 15000 }).catch(() => {});
  const s2 = await drawn(pg);
  ok(s2.hn.length === 18 && s2.mk.length === 0 && s2.rows.length === 3, `set to the second course: that course is drawn; the groups playing the OTHER course are listed but not drawn on it (${s2.mk.length} markers, ${s2.rows.length} rows)`);
  await pg.reload({ waitUntil: "load" }); await pg.waitForSelector(".dsp-map g.dsp-hn", { timeout: 20000 });
  ok(/Riverside Short Course/.test(await pg.locator(".pz-tv-sub").innerText()), "the screen's course is remembered across a reload");
  ok(errs.length === 0, "two courses: no page errors"); await ctx.close();
  const L = await ctxFor(1920, 1080); await L.pg.goto(`${base}/#/tv/${org}/${key}?c=${SECOND.id}`, { waitUntil: "load" }); await L.pg.waitForSelector(".dsp-map g.dsp-hn", { timeout: 20000 });
  ok(/Riverside Short Course/.test(await L.pg.locator(".pz-tv-sub").innerText()), "a link carrying ?c= opens a fresh screen on that course");
  await L.ctx.close();
  const B = await ctxFor(1920, 1080); await B.pg.goto(`${base}/#/tv/${org}/${key}?c=${BARE.id}`, { waitUntil: "load" }); await B.pg.waitForSelector(".dsp-map g.dsp-hn", { timeout: 20000 });
  ok(/Riverside Links/.test(await B.pg.locator(".pz-tv-sub").innerText()), "a link naming a course the club has NOT listed shows the club's default, never that course");
  await B.ctx.close();
}

// =========================================================== 5. STAFF Live Course WITH rounds present
{
  const S = await ctxFor(1440, 900, { account: OWNER, plant: { "gs:org": org } }); const pg = S.pg;
  await pg.goto(`${base}/#/org`, { waitUntil: "load" }); await pg.waitForSelector(".cm-side, .cm-botnav", { timeout: 20000 });
  const sel = pg.locator('select[aria-label="Club"]'); await sel.waitFor({ timeout: 10000 }); await sel.selectOption(org); await pg.waitForTimeout(600);
  await pg.locator(".cm-side button, .cm-side a", { hasText: "Live Course" }).first().click();
  await pg.waitForSelector('[data-testid="lc-course"] g.dsp-dot', { timeout: 20000 });
  const lc = await pg.evaluate(() => { const w = document.querySelector('[data-testid="lc-course"]'); const b = w.getBoundingClientRect();
    const dots = [...w.querySelectorAll("g.dsp-dot")].map((g) => { const r = g.getBoundingClientRect(); return { state: g.getAttribute("data-state"), label: g.querySelector("text").textContent, in: r.x >= b.x && r.right <= b.right && r.y >= b.y && r.bottom <= b.bottom }; });
    return { holes: w.querySelectorAll("g.dsp-hn").length, dots, groups: Number(w.getAttribute("data-groups")), sat: !!document.querySelector('[data-testid="lc-satellite"], .maplibregl-canvas'), tag: w.querySelector(".dsp-staffmap-tag").textContent, w: b.width, h: b.height }; });
  ok(lc.holes === 18 && !lc.sat, `staff Live Course with rounds present: the permanent course drawing is the base (18 holes), no satellite map (${lc.holes}, satellite ${lc.sat})`);
  ok(lc.dots.length === lc.groups && lc.dots.length >= 2 && lc.dots.every((x) => x.in), `the groups are an overlay on it, inside the map (${JSON.stringify(lc.dots.map((x) => x.state))})`);
  ok(lc.dots.filter((x) => x.state === "live").length === 2, `the two groups sharing location are at their measured positions (${lc.dots.filter((x) => x.state === "live").length} live)`);
  ok(/Riverside Links/.test(lc.tag) && !/no groups out/.test(lc.tag) && lc.w >= 400 && lc.h >= 280, `the map names the course being played (${lc.tag})`);
  await shot(pg, "gap3_staff_1440_live_course_with_groups.png");
  // staff: the course list, and the layout dialog's course control
  await pg.locator(".cm-side button, .cm-side a", { hasText: "Clubhouse" }).first().click();
  await pg.waitForSelector('[data-testid="dsp-courselist"] li', { timeout: 15000 });
  const rows = await pg.locator('[data-testid="dsp-courselist"] li').count(); const rb = await pg.locator('[data-testid="dsp-courselist"] .dsp-courserow').first().boundingBox(), rmb = await pg.locator('[data-testid="dsp-courselist"] .dsp-courserm').first().boundingBox();
  ok(rows === 2 && rb.height >= 44 && rmb.height >= 44, `staff Clubhouse lists both courses with 44px controls (${rows} rows, ${Math.round(rb.height)} / ${Math.round(rmb.height)})`);
  await pg.locator(`[data-testid="dsp-courselist"] li[data-course="${SECOND.id}"] .dsp-courserow`).click();
  await pg.waitForFunction(() => /Riverside Short Course/.test(document.querySelector(".pz-tv-sub")?.textContent || ""), null, { timeout: 15000 }).catch(() => {});
  ok(/Riverside Short Course/.test(await pg.locator(".pz-tv-sub").innerText()), "staff preview switches to the second course");
  await pg.locator(".pz-tvlink button", { hasText: /Create (new|display) link/ }).click(); await pg.waitForSelector(".pz-tvlink-out code", { timeout: 8000 });
  const link = (await pg.locator(".pz-tvlink-out code").innerText()).trim();
  ok(new RegExp(`#/tv/[A-Za-z0-9_-]+/[A-Za-z0-9]{20,}\\?c=${SECOND.id}$`).test(link), `the display link staff create carries the previewed course (${link.replace(/\/[A-Za-z0-9]{20,}/, "/<key>")})`);
  await shot(pg, "gap3_staff_1440_clubhouse_two_courses.png");
  ok(S.errs.length === 0, "staff: no page errors"); await S.ctx.close();
}
const keyB = (await post(`/api/org/${org}/tv-key`, OWNER, { action: "create" })).key; // (the staff journey rotated the link)

// =========================================================== 6. EVENT BRANDING: set by staff in the app; TV, spectator page, registration page
const PARS = HOLES.map((h) => h.par), TCOURSE = { id: HOME.id, name: "Riverside Links", where: "Hartland, WI", teeName: "Blue", layout: "18", holeNums: PARS.map((_, i) => i + 1), pars: PARS, si: HOLES.map((h) => h.si), yards: HOLES.map((h) => h.yards), rating: 72.3, slope: 131 };
const tr = await post(`/api/org/${org}/tournament`, OWNER, { cfg: { name: "Club Championship", startsAt: Date.now() + 3600000, course: TCOURSE, format: "gross", groupSize: 4, checkin: "off" } });
ok(!!tr.code, `setup: a tournament on the club's catalog course (${JSON.stringify(tr).slice(0, 200)})`);
const TG = []; for (const n of ["Eve Lund", "Fay Moss", "Gus Hill", "Hal Roth"]) { const r = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); TG.push({ id: r.accountId, secret: r.secret, name: n }); }
await post(`/api/org/${org}/tournament/${tr.code}/admin`, OWNER, { action: "publish" });
const tp = []; for (const g of TG) tp.push((await post(`/api/tournament/${tr.code}/register`, g, { name: g.name, hcpIndex: 8 })).pid);
const adm = (b) => post(`/api/org/${org}/tournament/${tr.code}/admin`, OWNER, b);
await adm({ action: "drawGroups", order: "registration" }); await adm({ action: "start" });
await post(`/api/org/${org}/tournament/${tr.code}/share`, OWNER, { action: "settings", display: true, names: "full" });
const wkey = (await post(`/api/org/${org}/tournament/${tr.code}/share`, OWNER, { action: "create" })).key;
const play = await post(`/api/tournament/${tr.code}/play`, TG[0], {});
const tws = (await mf.dispatchFetch(`${base}/api/round/${play.code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; const tin = []; tws.accept(); tws.addEventListener("message", (e) => { try { tin.push(JSON.parse(e.data)); } catch { /* */ } });
await sleep(30); tws.send(JSON.stringify({ type: "identify", pid: tp[0], sk: play.sk, rid: 1 })); await until(() => tin.find((m) => m.type === "identified"), 4000, 10);
{ const opId = "t1" + Math.random().toString(36).slice(2, 8); tws.send(JSON.stringify({ type: "op", op: { opId, kind: "score", player: tp[0], hole: 1, value: 3, scorer: "dev", seq: 1, basis: 0 } })); await until(() => tin.find((m) => (m.type === "opAck" || m.type === "opConflict") && m.opId === opId), 4000, 10); }
ok(!!wkey && !!play.code, "setup: the tournament is live, on the display, with a spectator link");
// a real PNG logo (64x32, drawn in the browser that uploads it)
{
  const S = await ctxFor(1280, 900, { account: OWNER }); const pg = S.pg;
  await pg.goto(`${base}/#/t/${tr.code}?cm=${org}`, { waitUntil: "load" });
  await pg.getByRole("tab", { name: /Manage/ }).click({ timeout: 20000 });
  const open = pg.locator('[data-testid="evb-open"]'); await open.scrollIntoViewIfNeeded({ timeout: 15000 });
  const ob = await open.boundingBox(); ok(ob.height >= 44, `tournament Manage: the branding control is a 44px target (${Math.round(ob.height)})`);
  await open.click(); await pg.locator('[data-testid="evb-sheet"]').waitFor({ timeout: 8000 });
  const xb = await pg.getByRole("button", { name: "Close", exact: true }).boundingBox(); ok(xb && xb.width >= 44 && xb.height >= 44, "branding sheet: a visible 44px X named Close");
  await pg.waitForFunction(() => !document.querySelector('[data-testid="evb-save"]').disabled, null, { timeout: 8000 });
  // refused: an SVG is not a logo
  await pg.locator('[data-testid="evb-file"]').setInputFiles({ name: "logo.svg", mimeType: "image/svg+xml", buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>') });
  await pg.waitForFunction(() => /PNG, JPEG or WebP/.test(document.querySelector('[data-testid="evb-err"]').textContent), null, { timeout: 5000 }).catch(() => {});
  ok(/PNG, JPEG or WebP/.test(await pg.locator('[data-testid="evb-err"]').innerText()) && (await pg.locator('[data-testid="evb-prev"]').count()) === 0, "branding sheet: an SVG is refused on screen and not previewed");
  const png = Buffer.from(await pg.evaluate(async () => { const c = document.createElement("canvas"); c.width = 64; c.height = 32; const g = c.getContext("2d"); g.fillStyle = "#c2410c"; g.fillRect(0, 0, 64, 32); g.fillStyle = "#fff"; g.fillRect(8, 8, 48, 16); return c.toDataURL("image/png").split(",")[1]; }), "base64");
  await pg.locator('[data-testid="evb-file"]').setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: png });
  await pg.locator('[data-testid="evb-prev"]').waitFor({ timeout: 8000 });
  await pg.locator('[data-testid="evb-title-in"]').fill("Members Charity Classic"); await pg.locator('[data-testid="evb-name-in"]').fill("Lakeside Motors");
  await pg.locator('[data-testid="evb-save"]').click(); await pg.locator('[data-testid="evb-sheet"]').waitFor({ state: "detached", timeout: 8000 });
  const stored = await get(`/api/round/${tr.code}/sponsors`, null);
  ok(stored.title === "Members Charity Classic" && stored.banner?.name === "Lakeside Motors" && /^data:image\/png;base64,/.test(stored.banner?.img || ""), `staff saved the title banner and the sponsor logo in the app (${stored.title} / ${stored.banner?.name})`);
  ok(S.errs.length === 0, "branding sheet: no page errors"); await S.ctx.close();
}
// TV: beside the course, and leaderboard-only; 1080p and 4K
for (const [w, h] of SIZES) for (const l of ["right", "board"]) {
  const C = await ctxFor(w, h); const pg = C.pg;
  await pg.addInitScript(() => { window.__GS2_TV_TIMING__ = { rotate: 2500 }; });
  await pg.goto(`${base}/#/tv/${org}/${keyB}?v=${l}`, { waitUntil: "load" });
  await pg.waitForSelector('.t5-tvslide [data-testid="evb-sponsor"] img', { timeout: 30000 });
  await pg.addStyleTag({ content: "*{animation:none!important;transition:none!important}" });
  const m = await pg.evaluate(() => { const R = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
    const img = document.querySelector('.t5-tvslide [data-testid="evb-sponsor"] img');
    return { evb: R('.t5-tvslide [data-testid="evb"]'), title: R('.t5-tvslide [data-testid="evb-title"]'), lb: R(".t5-tvslide .t5-pub-lb"), head: R(".t5-tvslide .t5-pub-h"), map: R(".dsp-mapbox"), totals: R('[data-testid="dsp-totals"]'), foot: R(".t5-tvslide .t5-pub-foot"), imgOk: img.complete && img.naturalWidth === 64, rows: document.querySelectorAll(".t5-tvslide .t5-pub-row:not(.th)").length,
      text: document.querySelector('.t5-tvslide [data-testid="evb"]').textContent, vw: innerWidth, vh: innerHeight, hs: document.documentElement.scrollWidth > innerWidth + 1 }; });
  ok(/Members Charity Classic/.test(m.text) && /Lakeside Motors/.test(m.text) && m.imgOk, `TV ${w}x${h} ${l}: the event title banner and the sponsor logo are on the tournament board (${m.text})`);
  ok(m.rows >= 1 && apart(m.evb, m.lb) && apart(m.evb, m.head) && m.evb.b <= m.lb.y + 1, `TV ${w}x${h} ${l}: the branding sits above the leaderboard and overlaps no score row or the event heading`);
  ok(m.evb.x >= 0 && m.evb.r <= m.vw + 1 && m.evb.y >= 0 && m.lb.b <= m.vh + 1 && !m.hs, `TV ${w}x${h} ${l}: branding and leaderboard are inside the screen`);
  if (l === "right") ok(!!m.map && apart(m.evb, m.map) && apart(m.evb, m.totals), `TV ${w}x${h} ${l}: the branding does not touch the course map or the group totals`);
  await shot(pg, `gap3_tv_${w}x${h}_${l}_tournament_branding.png`);
  ok(C.errs.length === 0, `TV branding ${w}x${h} ${l}: no page errors`); await C.ctx.close();
}
// spectator page: branding + the course in the chosen layout
for (const [w, h, tag] of [[1440, 900, "1440"], [390, 844, "390"]]) {
  const W = await ctxFor(w, h); const pg = W.pg;
  await pg.goto(`${base}/#/watch/${org}/${wkey}`, { waitUntil: "load" });
  await pg.waitForSelector('.t5-watch [data-testid="evb-sponsor"] img', { timeout: 20000 });
  let m = await pg.evaluate(() => { const R = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, r: b.right, b: b.bottom, w: b.width, h: b.height }; }; return { evb: R('[data-testid="evb"]'), lb: R(".t5-pub-lb"), head: R(".t5-pub-h"), layout: document.querySelector(".t5-watch").getAttribute("data-layout"), state: document.querySelector(".t5-watch").getAttribute("data-course-state"), text: document.body.innerText, hs: document.documentElement.scrollWidth > innerWidth + 1 }; });
  ok(/Members Charity Classic/.test(m.text) && /Lakeside Motors/.test(m.text) && /Eve Lund/.test(m.text), `spectator ${tag}: title banner, sponsor and the leaderboard are shown`);
  ok(apart(m.evb, m.lb) && apart(m.evb, m.head) && m.evb.b <= m.head.y + 1 && !m.hs, `spectator ${tag}: the branding is above the board and overlaps nothing; no sideways scroll`);
  ok(m.layout === "board" && m.state === "mapped", `spectator ${tag}: opens leaderboard-only; the course is available (${m.layout}, ${m.state})`);
  const ob = await pg.locator(".t5-watch-opt").boundingBox(); ok(ob.width >= 44 && ob.height >= 44, `spectator ${tag}: the layout control is a 44px target`);
  for (const l of ["right", "left", "map"]) {
    await pg.locator(".t5-watch-opt").click(); await pg.locator('[data-testid="dsp-layout-dialog"]').waitFor({ timeout: 5000 });
    await pg.locator(`.dsp-choice[data-layout="${l}"]`).click(); await pg.locator('[data-testid="dsp-start"]').click();
    await pg.waitForSelector(`.t5-watch[data-layout="${l}"] [data-testid="watch-map"] g.dsp-hn`, { timeout: 10000 });
    await pg.waitForTimeout(250);
    const q = await pg.evaluate(() => { const R = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, r: b.right, b: b.bottom, w: b.width, h: b.height }; }; return { map: R(".t5-watch-map .dsp-mapbox"), board: R(".t5-watch-board"), evb: R('[data-testid="evb"]'), holes: document.querySelectorAll('[data-testid="watch-map"] g.dsp-hn').length, mk: document.querySelectorAll('[data-testid="watch-map"] g.dsp-mk, [data-testid="watch-map"] g.dsp-dot').length, hs: document.documentElement.scrollWidth > innerWidth + 1, wide: [...document.querySelectorAll('.t5-watch *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).slice(0, 4).map((e) => e.tagName + '.' + String(e.className.baseVal ?? e.className).slice(0, 30) + ':' + Math.round(e.getBoundingClientRect().right)).join(' ') }; });
    ok(q.holes === 18 && q.mk === 0 && !q.hs, `spectator ${tag} ${l}: the course is drawn (18 holes) with NO golfer on it; no sideways scroll (${q.holes} holes, ${q.mk} markers, wide ${q.wide})`);
    if (l === "map") ok(!q.board && !q.evb, `spectator ${tag} map: the course only`);
    else { ok(apart(q.map, q.board) && apart(q.map, q.evb), `spectator ${tag} ${l}: the map, the board and the branding do not overlap`);
      if (w >= 900) ok(l === "right" ? q.map.r <= q.board.x + 1 : q.board.r <= q.map.x + 1, `spectator ${tag} ${l}: the leaderboard is on the ${l}`); }
    if (l === "right") await shot(pg, `gap3_spectator_${tag}_right_branding_course.png`);
  }
  await pg.reload({ waitUntil: "load" }); await pg.waitForSelector('.t5-watch [data-testid="watch-map"] g.dsp-hn', { timeout: 20000 }).catch(() => {});
  ok((await pg.locator(".t5-watch").getAttribute("data-layout")) === "map" && (await pg.locator('[data-testid="watch-map"] g.dsp-hn').count()) === 18, `spectator ${tag}: the chosen layout is remembered across a reload`);
  ok(W.errs.length === 0, `spectator ${tag}: no page errors`); await W.ctx.close();
}
// registration page of an outing with branding (set through the staff route)
{
  const oc = await mkOuting(org, "Charity Scramble", HOME, AT, -600);
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const sb = await post(`/api/org/${org}/event-brand/${oc}`, OWNER, { title: "Charity Scramble for the Food Bank", banner: { name: "Harbor Bank", img: "data:image/png;base64," + png } });
  const link = (await post(`/api/org/${org}/outing/${oc}/registration`, OWNER, { rotate: true, patch: { mode: "individual", capacity: 10, collectEmail: "off" } })).regLinkId;
  ok(sb.ok && !!link, `setup: an outing with branding and an open registration link (${JSON.stringify(sb).slice(0, 120)})`);
  for (const [w, h, tag] of [[390, 844, "390"], [1280, 800, "1280"]]) {
    const R = await ctxFor(w, h); const pg = R.pg;
    await pg.goto(`${base}/#/signup/${link}`, { waitUntil: "load" });
    await pg.waitForSelector('[data-testid="evb-sponsor"] img', { timeout: 20000 });
    const m = await pg.evaluate(() => { const RR = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
      return { evb: RR(document.querySelector('[data-testid="evb"]')), title: RR(document.querySelector(".ps-title")), inputs: [...document.querySelectorAll(".ps-card input, .ps-card button, .ps-wrap input, .ps-wrap button")].map(RR), text: document.body.innerText, hs: document.documentElement.scrollWidth > innerWidth + 1, vw: innerWidth }; });
    ok(/Charity Scramble for the Food Bank/.test(m.text) && /Harbor Bank/.test(m.text), `registration ${tag}: the event title banner and sponsor are shown`);
    ok(apart(m.evb, m.title) && m.inputs.length >= 1 && m.inputs.every((b) => apart(m.evb, b)) && m.evb.x >= 0 && m.evb.r <= m.vw + 1 && !m.hs, `registration ${tag}: the branding overlaps neither the event name nor any form control (${m.inputs.length} controls); no sideways scroll`);
    await shot(pg, `gap3_registration_${tag}_branding.png`);
    ok(R.errs.length === 0, `registration ${tag}: no page errors`); await R.ctx.close();
  }
}
await post(`/api/org/${org}/tournament/${tr.code}/share`, OWNER, { action: "settings", display: false });

// =========================================================== 7. UNMAPPED fallback, every layout, 1080p and 4K
{ const c2 = await mkOuting(org2, "Meadows Day", BARE, FAR, 20); const dee = await golfer(c2, { id: "pDee", name: "Dee Ruiz", group: "1" }); await dee.score(1, 4); await dee.share(2);
  await until(async () => (await disp(org2, key2)).rows?.length === 1, 8000); }
for (const [w, h] of SIZES) for (const l of LAYOUTS) {
  const { ctx, pg, errs } = await ctxFor(w, h);
  await pg.goto(`${base}/#/tv/${org2}/${key2}?v=${l}`, { waitUntil: "load" });
  await pg.waitForSelector('.pz-tv.dsp[data-course-state="unmapped"]', { timeout: 20000 }); await pg.waitForSelector(".pz-tv-table tbody tr", { timeout: 10000 });
  const u = await drawn(pg);
  ok(u.chosen === l && u.layout === "board" && !u.box && u.hn.length === 0 && u.rows.length === 1, `unmapped ${w}x${h} ${l}: no map is invented; the pace list takes the screen and lists the group (${u.layout}, ${u.rows.length})`);
  if (l !== "board") ok(/has not been mapped yet/.test(u.why) && /nothing is needed from you/.test(u.why), `unmapped ${w}x${h} ${l}: the screen says why, and that nothing is needed (${u.why.slice(0, 60)})`);
  ok(!u.hscroll && !u.vscroll, `unmapped ${w}x${h} ${l}: no scrolling`);
  await shot(pg, `gap3_tv_${w}x${h}_${l}_unmapped.png`);
  ok(errs.length === 0, `unmapped ${w}x${h} ${l}: no page errors`); await ctx.close();
}

// =========================================================== 8. PROVIDER OUTAGE, then RECOVERY by itself
{
  const org3 = (await post("/api/org/create", OWNER, { name: "Valley Club" })).orgId; await post(`/api/org/${org3}/display-course`, OWNER, { courseId: DOWNC.id });
  const key3 = (await post(`/api/org/${org3}/tv-key`, OWNER, { action: "create" })).key;
  down = true;
  const U = await ctxFor(1920, 1080); const pg = U.pg;
  await pg.goto(`${base}/#/tv/${org3}/${key3}`, { waitUntil: "load" }); await pg.waitForSelector('.pz-tv.dsp[data-course-state="unavailable"]', { timeout: 20000 });
  let u = await drawn(pg);
  ok(/could not be loaded just now/.test(u.why) && /appear by itself/.test(u.why) && !/not been mapped/.test(u.why) && u.hn.length === 0, `OUTAGE: the display says the map is temporarily unavailable, never "unmapped" (${u.why.slice(0, 70)})`);
  await shot(pg, "gap3_tv_1920x1080_provider_outage.png");
  const c0 = osmCalls; down = false;
  await pg.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); // the display's own re-read
  await pg.waitForResponse((r) => /\/course-map/.test(r.url()), { timeout: 8000 }).catch(() => null); await sleep(300);
  u = await drawn(pg);
  ok(u.state === "unavailable" && osmCalls === c0, `provider back, inside the window: the display's re-read does NOT ask the provider again (${osmCalls - c0} calls, ${u.state})`);
  await sleep(2600);
  await pg.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await pg.waitForSelector(".dsp-map g.dsp-hn", { timeout: 20000 }).catch(() => {});
  u = await drawn(pg);
  ok(u.state === "mapped" && u.hn.length === 18 && osmCalls > c0, `RECOVERY: after the window the same display draws the course by itself, without a reload (${u.state}, ${u.hn.length} holes)`);
  ok(u.why === "" && !/could not be loaded/.test(u.text), "RECOVERY: the outage notice is gone");
  await shot(pg, "gap3_tv_1920x1080_provider_recovered.png");
  // =========================================================== 9. REVOCATION
  const a1 = apiLog.length;
  await post(`/api/org/${org3}/tv-key`, OWNER, { action: "create" });
  await pg.waitForFunction(() => /no longer active/.test(document.body.innerText), null, { timeout: 15000 }).catch(() => {});
  u = await drawn(pg);
  ok(/This display link is no longer active/.test(u.text) && u.hn.length === 0 && u.rows.length === 0, "REVOKED: rotating the link ends the display at once (pushed on its socket): no course, no groups, a plain notice");
  ok(U.errs.length === 0, "outage / recovery / revocation: no page errors"); await U.ctx.close();
}

amy.stop(); bo.stop();
await browser.close(); server.close(); await mf.dispose(); try { rmSync(PERSIST, { recursive: true, force: true }); } catch { /* */ }
console.log(`${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
