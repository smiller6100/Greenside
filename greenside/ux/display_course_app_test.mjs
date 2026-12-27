// DISPLAY-B — the course is ALWAYS on the clubhouse displays, in the RUNNING app (built SPA + real worker in miniflare).
// Owner observation that this reproduces: the Clubhouse dashboard and TV mode showed only "No groups on the course
// right now" when nobody was playing. The course is permanent; golfers, groups and pace are overlays.
// Real OSM fixture + official scorecard (regression fixtures only), stubbed provider that can be emptied / switched off.
// Journeys: zero groups -> one group -> several groups (one never shares location) -> groups finishing (course stays)
// -> server unreachable and back (course stays) -> a tournament board beside the course over its socket, the socket
// dropped and reconnected -> the four layouts, remembered across reload and carried by the link -> unmapped course and
// provider outage fallbacks -> the test club's labelled synthetic course -> staff: choose the course, Live Course with
// nobody out, TV mode chooser. Screens: 1920x1080, 3840x2160 (geometry only), 1280 and 390.
// Run: npx vite build && npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs --log-level=error && node ux/display_course_app_test.mjs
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
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.DSPB_PORT), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "p12", "final"); mkdirSync(SHOTS, { recursive: true }); const SHOT = process.env.SHOTS !== "0";
const JF = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 10000, step = 80) => { const t = Date.now(); for (;;) { const v = await f(); if (v || Date.now() - t > ms) return v; await sleep(step); } };
console.log("DISPLAY-B course always displayed (running app)");

const cardJ = JF("worker/fixtures/corpus_p12/p12_legend_bristlecone_card.json");
const TEES = cardJ.tees.map((t) => ({ name: t.name, holes: t.yards.map((y, i) => ({ num: i + 1, par: cardJ.rows[t.parRow][i], si: cardJ.rows[t.siRow][i], yards: y })) }));
const HOLES = TEES.find((t) => t.name === "Blue").holes;
const OSM = JF("worker/fixtures/osm/legend_bristlecone.json");
const AT = { lat: 43.1141, lng: -88.3225 }, FAR = { lat: 44.5, lng: -90.1 }, FAR2 = { lat: 46.1, lng: -92.2 };
let down = false, osmCalls = 0;
const near = (la, ln, c) => Math.abs(la - c.lat) < 0.06 && Math.abs(ln - c.lng) < 0.08;
const PERSIST = mkdtempSync(join(tmpdir(), "dspb-"));
const mk = (extra = {}) => new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", durableObjectsPersist: PERSIST,
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1", ...extra },
  outboundService: async (req) => {
    const u = new URL(req.url);
    if (/overpass/.test(u.hostname)) { osmCalls++; if (down) return new Response("down", { status: 504 });
      const body = decodeURIComponent(await req.text().catch(() => "")); const m = /around:\d+,(-?[\d.]+),(-?[\d.]+)/.exec(body); const la = m ? Number(m[1]) : NaN, ln = m ? Number(m[2]) : NaN;
      return new Response(JSON.stringify({ elements: near(la, ln, AT) ? OSM.elements : [] }), { headers: { "content-type": "application/json" } }); }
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
const HOME = await up("Riverside Links", AT), BARE = await up("Unmapped Meadows", FAR), DOWNC = await up("Outage Valley", FAR2);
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
  const pg = await ctx.newPage(); const errs = [];
  pg.on("pageerror", (e) => { errs.push(String(e)); console.log("  PAGEERR", String(e).slice(0, 200)); });
  return { ctx, pg, errs };
}
// the display's own "shown again" catch-up; resolves once the live overlay it asked for has arrived and been drawn
const refresh = async (pg) => { const got = pg.waitForResponse((r) => /\/display$/.test(new URL(r.url()).pathname), { timeout: 10000 }).catch(() => null); await pg.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await got; await pg.waitForTimeout(200); };
// What is actually drawn: geometry of the rendered SVG, read from the live DOM.
const drawn = (pg) => pg.evaluate(() => {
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

// =========================================================== 1. ZERO GROUPS (the defect)
// before any course is set: the board explains, the pace list is there
{
  const { ctx, pg } = await ctxFor(1920, 1080);
  await pg.goto(`${base}/#/tv/${org}/${key}`, { waitUntil: "load" }); await pg.waitForSelector('.pz-tv.dsp[data-course-state="unset"]', { timeout: 15000 });
  // the course answer and the pace list are two requests: wait until the list has answered as well
  await pg.waitForFunction(() => { const t = document.querySelector(".pz-tv-empty")?.textContent || ""; return t && !/Loading/.test(t); }, null, { timeout: 15000 });
  const d = await drawn(pg);
  ok(d.layout === "board" && /No course is set for this display yet/.test(d.why) && /No groups on the course right now/.test(d.empty) && !d.svg, `no course chosen: explained, pace list shown, nothing drawn (${d.why.slice(0, 60)})`);
  await ctx.close();
}
ok((await post(`/api/org/${org}/display-course`, OWNER, { courseId: HOME.id })).ok, "staff set the club's course");
const TV = await ctxFor(1920, 1080); const tv = TV.pg;
await tv.goto(`${base}/#/tv/${org}/${key}`, { waitUntil: "load" });
await tv.waitForSelector(".dsp-map g.dsp-hn", { timeout: 15000 });
let d = await drawn(tv);
ok(d.rows.length === 0 && /No groups on the course right now/.test(d.empty) && d.tot.groups === 0 && d.tot.onpace === 0 && d.tot.behind === 0, `ZERO groups: totals 0 / 0 / 0 and the empty pace list (${JSON.stringify(d.tot)})`);
wholeCourse(d, "ZERO groups 1920x1080");
ok(d.layout === "right" && d.box.r <= d.board.x + 1 && d.box.w >= d.vw * 0.6 && d.box.h >= d.vh * 0.72, `default layout: course left (${Math.round(d.box.w)}x${Math.round(d.box.h)}), leaderboard right; the map takes most of a 1080p screen`);
ok(!d.hscroll && !d.vscroll && d.root.h <= d.vh + 1, "1080p: the board fits the screen exactly (no scrolling, nothing cut off)");
ok(d.mk.length === 0, "ZERO groups: no marker");
ok(d.hn[0].fs >= 18 && d.tableFs === 0 && d.orgFs >= 34, `1080p: hole numbers ${d.hn[0].fs.toFixed(1)}px, club name ${d.orgFs.toFixed(1)}px (readable from a distance)`);
{ // real pixels: the centre of green 1 is green; the centre of the hole-1 badge is the card colour, not the map background
  const g1 = d.greens.find((g) => g.n === 1), bg = await pixel(tv, d.box.x + 6, d.box.b - 6), fairPx = await pixel(tv, g1.cx + g1.w * 0.3, g1.cy);
  ok(fairPx[1] > fairPx[0] + 25 && fairPx[1] > fairPx[2] + 25, `pixel: green 1 is painted green (${fairPx})`);
  ok(Math.abs(fairPx[1] - bg[1]) + Math.abs(fairPx[0] - bg[0]) > 40, `pixel: it differs from the map background (${bg})`);
}
if (SHOT) await tv.screenshot({ path: join(SHOTS, "dspb_tv_1920x1080_zero_groups.png") });
ok(!(await tv.evaluate(() => localStorage.getItem("gs:account"))), "the display holds no staff account");

// =========================================================== 2. ONE GROUP
const o1 = await mkOuting(org, "Member Day", HOME, AT, 12);
const amy = await golfer(o1, { id: "pAmy", name: "Amy Lee", group: "1" });
await amy.score(1, 4); await amy.share(2);
ok(!!(await until(async () => { const x = await disp(); return x.markers?.length === 1 ? x : null; })), "server: one group out, sharing location");
await refresh(tv); await tv.waitForSelector(".dsp-map g.dsp-mk", { timeout: 10000 });
d = await drawn(tv);
ok(d.mk.length === 1 && d.rows.length === 1 && d.mk[0].text === d.rows[0].no && /^\d{3}$/.test(d.mk[0].text), `ONE group: one marker, labelled with its tracking number (${d.mk[0]?.text})`);
{ const m = d.mk[0], t2 = d.hn.find((h) => h.n === 2), g2 = d.greens.find((g) => g.n === 2), pad = m.w;
  ok(m.hole === 2 && d.rows[0].hole === "2" && m.cx >= Math.min(t2.cx, g2.cx) - pad && m.cx <= Math.max(t2.cx, g2.cx) + pad && m.cy >= Math.min(t2.cy, g2.cy) - pad && m.cy <= Math.max(t2.cy, g2.cy) + pad, `the marker is drawn on hole 2, between its tee and green (${Math.round(m.cx)},${Math.round(m.cy)})`);
  ok(m.status === d.rows[0].status && m.w >= 36 && m.fs >= 14, `the marker carries the list's pace status (${m.status}) and is large enough to read (${Math.round(m.w)}px, text ${m.fs.toFixed(1)}px)`);
  const px = await pixel(tv, m.cx, m.cy - m.h * 0.3), bodyRgb = m.fill.match(/\d+/g).map(Number);
  ok(Math.abs(px[0] - bodyRgb[0]) + Math.abs(px[1] - bodyRgb[1]) + Math.abs(px[2] - bodyRgb[2]) < 40, `pixel: the marker is painted in its pace colour (${px} ~ ${bodyRgb})`); }
ok(d.tot.groups === 1 && d.hn.length === 18, "ONE group: total 1; the course is unchanged");

// =========================================================== 3. SEVERAL GROUPS (one never shares location; one well behind)
const bo = await golfer(o1, { id: "pBo", name: "Bo Park", group: "2" }); await bo.score(1, 5);
const cy = await golfer(o1, { id: "pCy", name: "Cy Young", group: "3" }); await cy.score(1, 4); await cy.share(2);
const o2 = await mkOuting(org, "Late Starters", HOME, AT, 200);
const dee = await golfer(o2, { id: "pDee", name: "Dee Ruiz", group: "1" }); await dee.score(1, 6); await dee.share(2);
const sv = await until(async () => { const x = await disp(); return x.rows?.length === 4 && x.markers?.length === 3 ? x : null; });
ok(!!sv, `server: four groups out, three sharing location (${JSON.stringify({ r: sv?.rows?.length, m: sv?.markers })})`);
await refresh(tv); await tv.waitForFunction(() => document.querySelectorAll(".dsp-map g.dsp-mk").length === 3, null, { timeout: 10000 }).catch(() => {});
d = await drawn(tv);
ok(d.mk.length === 3 && d.rows.length === 4, `SEVERAL groups: 4 on the list, 3 markers (${d.mk.length}/${d.rows.length})`);
const unshared = d.rows.filter((r) => !d.mk.some((m) => m.text === r.no));
ok(unshared.length === 1 && sv && !sv.markers.includes(Number(unshared[0].no)), `the group that has not shared location is listed (no. ${unshared[0]?.no}) and NOT drawn`);
ok(d.mk.every((m) => m.status === d.rows.find((r) => r.no === m.text)?.status), "every marker's pace matches its row");
{ const shapes = new Set(d.mk.map((m) => m.shape)), fills = new Set(d.mk.map((m) => m.fill)), behind = d.mk.filter((m) => m.status === "wellbehind" || m.status === "behind"), fine = d.mk.filter((m) => m.status === "onpace" || m.status === "ahead");
  ok(behind.length >= 1 && fine.length >= 1, `pace differs across the groups (${d.mk.map((m) => m.status)})`);
  ok(shapes.size >= 2 && fills.size >= 2 && fine.every((m) => m.shape === "circle") && behind.every((m) => m.shape === "diamond" || m.shape === "alert"), `pace is shown by colour AND by shape (${[...shapes]} / ${[...fills].length} colours)`);
  const same = d.mk.filter((m) => m.hole === 2); const sep = same.every((a, i) => same.every((b, j) => i === j || Math.hypot(a.cx - b.cx, a.cy - b.cy) >= a.w * 0.9));
  ok(same.length === 3 && sep, "groups on the same hole do not hide one another"); }
ok(d.tot.groups === 4 && d.tot.behind >= 1 && d.tot.onpace + d.tot.behind <= 4, `totals: ${d.tot.groups} groups out, ${d.tot.onpace} on pace, ${d.tot.behind} behind`);
ok(await tv.locator('[data-testid="dsp-legend"] .dsp-lg').count() === 4 && /On pace/.test(d.text) && /Well behind/.test(d.text), "legend names the four pace cues");
ok(!NAMES.some((n) => d.text.includes(n)) && !d.text.includes(o1) && !d.text.includes(o2), "PRIVACY: no golfer name, event name or round code anywhere on the display");
ok(d.tableFs >= 22, `1080p: pace list text ${d.tableFs.toFixed(1)}px`);
if (SHOT) await tv.screenshot({ path: join(SHOTS, "dspb_tv_1920x1080_groups_map_right.png") });

// =========================================================== 4. the four layouts, remembered
const pick = async (pg, l, label) => { await pg.locator(".dsp-opt").click(); await pg.locator('[data-testid="dsp-layout-dialog"]').waitFor({ timeout: 5000 }); await pg.locator(`.dsp-choice[data-layout="${l}"]`).click(); await pg.locator('[data-testid="dsp-start"]', { hasText: label }).click(); await pg.waitForSelector(`.pz-tv.dsp[data-layout-chosen="${l}"]`, { timeout: 5000 }); await pg.waitForTimeout(250); return drawn(pg); };
await tv.locator(".dsp-opt").click();
{ const dlg = tv.locator('[data-testid="dsp-layout-dialog"]'); await dlg.waitFor({ timeout: 5000 });
  ok(await tv.locator(".dsp-choice").count() === 4, "the chooser offers exactly four layouts");
  const labels = await tv.locator(".dsp-choice b").allInnerTexts();
  ok(labels.join("|") === "Full-screen course map|Map with leaderboard on the left|Map with leaderboard on the right|Leaderboard only", `the four choices (${labels.join(" | ")})`);
  const x = tv.getByRole("button", { name: "Close", exact: true }); const xb = await x.boundingBox();
  ok(xb && xb.width >= 44 && xb.height >= 44, "the chooser has a visible 44px X named Close");
  const small = await tv.locator(".dsp-choice").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height)); ok(small.every((h) => h >= 44), `each choice is at least 44px tall (${small.map(Math.round)})`);
  if (SHOT) await tv.screenshot({ path: join(SHOTS, "dspb_tv_1920x1080_layout_chooser.png") });
  await x.click(); await dlg.waitFor({ state: "detached", timeout: 5000 });
  ok((await drawn(tv)).chosen === "right", "closing the chooser without choosing changes nothing"); }
{ // RV2: on a display that is already showing, a choice applies as it is made and is kept when the chooser is closed
  // with X (it used to apply only through "Show full screen": pick, Close, and nothing had changed or been stored)
  await tv.locator(".dsp-opt").click(); const dlg = tv.locator('[data-testid="dsp-layout-dialog"]'); await dlg.waitFor({ timeout: 5000 });
  await tv.locator('.dsp-choice[data-layout="board"]').click();
  ok(await tv.locator('.dsp-choice[data-layout="board"]').getAttribute("aria-checked") === "true", "the picked layout is the checked one");
  await tv.getByRole("button", { name: "Close", exact: true }).click(); await dlg.waitFor({ state: "detached", timeout: 5000 });
  await tv.waitForTimeout(250); const c = await drawn(tv);
  ok(c.chosen === "board" && c.layout === "board" && !c.svg, `pick "Leaderboard only", then Close: the display is leaderboard only (${c.chosen}/${c.layout})`);
  ok(await tv.evaluate((o) => localStorage.getItem(`gs:tvlayout:${o}`), org) === "board", "and the choice is remembered on this screen");
  await tv.reload({ waitUntil: "load" }); await tv.waitForSelector('.pz-tv.dsp[data-layout-chosen="board"]', { timeout: 15000 });
  ok((await drawn(tv)).chosen === "board", "it survives a reload");
  await tv.locator(".dsp-opt").click(); await dlg.waitFor({ timeout: 5000 }); await tv.locator('.dsp-choice[data-layout="right"]').click();
  await tv.getByRole("button", { name: "Close", exact: true }).click(); await dlg.waitFor({ state: "detached", timeout: 5000 });
  await tv.waitForSelector(".dsp-map g.dsp-hn", { timeout: 15000 }); await tv.waitForTimeout(250);
  ok((await drawn(tv)).chosen === "right", "back to the map with the leaderboard on the right the same way"); }
d = await pick(tv, "map", "Show full screen");
ok(d.layout === "map" && !d.board && !d.table && d.box.w >= d.vw * 0.94 && d.box.h >= d.vh * 0.74 && d.mk.length === 3, `full-screen course map: the map is ${Math.round(d.box.w)}x${Math.round(d.box.h)} of ${d.vw}x${d.vh}, no list, markers kept`);
wholeCourse(d, "layout map");
if (SHOT) await tv.screenshot({ path: join(SHOTS, "dspb_tv_1920x1080_layout_map_only.png") });
d = await pick(tv, "left", "Show full screen");
ok(d.layout === "left" && d.board.r <= d.box.x + 1 && d.board.x < d.vw * 0.05 && d.rows.length === 4, `leaderboard LEFT of the map (board ends ${Math.round(d.board.r)}, map starts ${Math.round(d.box.x)})`);
wholeCourse(d, "layout left");
if (SHOT) await tv.screenshot({ path: join(SHOTS, "dspb_tv_1920x1080_layout_left.png") });
d = await pick(tv, "board", "Show full screen");
ok(d.layout === "board" && !d.svg && d.table.w >= d.vw * 0.9 && d.rows.length === 4 && d.why === "", `leaderboard only: no map, the list spans the screen (${Math.round(d.table.w)}px), no fallback notice`);
if (SHOT) await tv.screenshot({ path: join(SHOTS, "dspb_tv_1920x1080_layout_board_only.png") });
d = await pick(tv, "left", "Show full screen");
await tv.reload({ waitUntil: "load" }); await tv.waitForSelector(".dsp-map g.dsp-hn", { timeout: 15000 });
d = await drawn(tv);
ok(d.chosen === "left" && d.layout === "left" && d.board.r <= d.box.x + 1, "the layout is remembered across a reload on this display");
{ // the link carries a layout for a display that has never chosen; a display's own choice wins over the link
  const A = await ctxFor(1920, 1080); await A.pg.goto(`${base}/#/tv/${org}/${key}?v=map`, { waitUntil: "load" }); await A.pg.waitForSelector(".dsp-map g.dsp-hn", { timeout: 15000 });
  const a = await drawn(A.pg); ok(a.chosen === "map" && a.layout === "map" && !a.board, "a link with ?v=map opens as the full-screen map on a new display");
  await A.ctx.close();
  const B = await ctxFor(1920, 1080, { plant: { [`gs:tvlayout:${org}`]: "board" } }); await B.pg.goto(`${base}/#/tv/${org}/${key}?v=map`, { waitUntil: "load" }); await B.pg.waitForSelector(".pz-tv-table", { timeout: 15000 });
  const b = await drawn(B.pg); ok(b.chosen === "board" && !b.svg, "the display's own remembered choice wins over the link");
  await B.ctx.close(); }
d = await pick(tv, "right", "Show full screen");

// =========================================================== 5. server unreachable, then back: the course stays
apiDown = true; await refresh(tv);
await tv.waitForFunction(() => /Can't reach the server/.test(document.body.innerText), null, { timeout: 10000 }).catch(() => {});
d = await drawn(tv);
ok(/Can't reach the server right now/.test(d.text), "server unreachable: the board says so");
wholeCourse(d, "server unreachable");
ok(d.mk.length === 3 && d.rows.length === 4, "server unreachable: the last known groups stay on screen");
apiDown = false; await refresh(tv);
await tv.waitForFunction(() => !/Can't reach the server/.test(document.body.innerText), null, { timeout: 10000 }).catch(() => {});
d = await drawn(tv);
ok(!/Can't reach the server/.test(d.text) && d.hn.length === 18 && d.mk.length === 3, "server back: the notice clears by itself, course and groups intact");

// =========================================================== 6. ACTIVE COMPETITION beside the course; its socket drops and reconnects
const PARS = HOLES.map((h) => h.par), TCOURSE = { customCard: { reason: "test scorecard" }, id: "riv1", name: "Riverside Links", where: "Hartland, WI", teeName: "Blue", layout: "18", holeNums: PARS.map((_, i) => i + 1), pars: PARS, si: HOLES.map((h) => h.si), yards: HOLES.map((h) => h.yards), rating: 72.3, slope: 131 };
const tr = await post(`/api/org/${org}/tournament`, OWNER, { cfg: { name: "Club Championship", startsAt: Date.now() + 3600000, course: TCOURSE, format: "gross", groupSize: 4, checkin: "off" } });
const TG = []; for (const n of ["Eve Lund", "Fay Moss", "Gus Hill", "Hal Roth"]) { const r = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); TG.push({ id: r.accountId, secret: r.secret, name: n }); }
await post(`/api/org/${org}/tournament/${tr.code}/admin`, OWNER, { action: "publish" });
const tp = []; for (const g of TG) tp.push((await post(`/api/tournament/${tr.code}/register`, g, { name: g.name, hcpIndex: 8 })).pid);
const adm = (b) => post(`/api/org/${org}/tournament/${tr.code}/admin`, OWNER, b);
await adm({ action: "drawGroups", order: "registration" }); const st = await adm({ action: "start" });
await post(`/api/org/${org}/tournament/${tr.code}/share`, OWNER, { action: "settings", display: true });
const play = await post(`/api/tournament/${tr.code}/play`, TG[0], {});
ok(!!tr.code && !!play.code && (st.ok !== false), `a live tournament is put on the clubhouse display (${JSON.stringify({ tr, st, play }).slice(0, 400)})`);
const tws = (await mf.dispatchFetch(`${base}/api/round/${play.code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; const tin = []; tws.accept(); tws.addEventListener("message", (e) => { try { tin.push(JSON.parse(e.data)); } catch { /* */ } });
await sleep(30); tws.send(JSON.stringify({ type: "identify", pid: tp[0], sk: play.sk, rid: 1 })); await until(() => tin.find((m) => m.type === "identified"), 4000, 10);
const tscore = async (hole, v) => { const opId = "t" + hole + Math.random().toString(36).slice(2, 8); tws.send(JSON.stringify({ type: "op", op: { opId, kind: "score", player: tp[0], hole, value: v, scorer: "dev", seq: 1, basis: 0 } })); return until(() => tin.find((m) => (m.type === "opAck" || m.type === "opConflict") && m.opId === opId), 4000, 10); };
await tscore(1, 3);
const C = await ctxFor(1920, 1080); const ctv = C.pg;
await ctv.addInitScript(() => { window.__GS2_SPECT_TIMING__ = { hiddenGraceMs: 500 }; });
const u0 = upgrades.length;
await ctv.goto(`${base}/#/tv/${org}/${key}`, { waitUntil: "load" }); await ctv.waitForSelector(".dsp-map g.dsp-hn", { timeout: 15000 });
ok(!!(await until(() => upgrades.slice(u0).some((u) => u.path.endsWith("/tv-live") && u.status === 101), 10000)), "the tournament board connects over the display socket");
await ctv.waitForSelector(".dsp-boardcol .t5-tvslide", { timeout: 30000 }).catch(() => {}); // the leaderboard column rotates every 20 s
d = await drawn(ctv);
const slideTxt = await ctv.locator(".dsp-boardcol .t5-tvslide").innerText().catch(() => "");
ok(/Club Championship/.test(slideTxt), `ACTIVE competition: the tournament leaderboard is shown in the leaderboard column (${slideTxt.slice(0, 40).replace(/\n/g, " ")})`);
wholeCourse(d, "tournament board showing");
ok(d.mk.length === 3 && d.box.r <= d.board.x + 1, "the course and its live groups stay on screen beside the tournament board");
if (SHOT) await ctv.screenshot({ path: join(SHOTS, "dspb_tv_1920x1080_tournament_beside_course.png") });
// cut every socket the display holds; it must reconnect by itself and a later score must still arrive without a reload
const u1 = upgrades.length; for (const c of [...socks]) { try { c.terminate(); } catch { /* */ } }
ok(!!(await until(() => upgrades.slice(u1).some((u) => u.path.endsWith("/tv-live") && u.status === 101), 30000, 200)), "socket dropped: the display reconnects by itself");
d = await drawn(ctv); ok(d.hn.length === 18 && d.mk.length === 3, "socket dropped: the course and groups never left the screen");
const a0 = apiLog.length; await tscore(2, 2);
const live = await until(async () => { await ctv.waitForSelector(".dsp-boardcol .t5-tvslide", { timeout: 25000 }).catch(() => {}); const t = await ctv.locator(".dsp-boardcol .t5-tvslide .t5-pub-row").nth(1).innerText().catch(() => ""); return /\b2\b/.test(t.split("\n").pop() || "") ? t : null; }, 45000, 500);
ok(!!live, `after reconnecting, the new score reaches the screen without a reload (${String(live).replace(/\n/g, " ").slice(0, 50)})`);
ok(!apiLog.slice(a0).some((x) => x.key && /tv-tour$/.test(x.path)), "delivered by the socket (the display made no tv-tour read)");
await C.ctx.close();
await post(`/api/org/${org}/tournament/${tr.code}/share`, OWNER, { action: "settings", display: false });

// =========================================================== 7. GROUPS FINISH: the last group leaves, the course remains
for (const g of [amy, cy, dee]) g.stop();
for (let h = 3; h <= 18; h++) await tscore(h, 4); // the tournament group plays in too
for (let h = 2; h <= 18; h++) { await amy.score(h, 4); await bo.score(h, 4); await cy.score(h, 4); await dee.score(h, 4); }
ok(!!(await until(async () => { const x = await disp(); return x.markers?.length === 0 && x.groups === 0 ? x : null; })), "server: every group has finished");
await refresh(tv); await tv.waitForFunction(() => document.querySelectorAll(".dsp-map g.dsp-mk").length === 0, null, { timeout: 10000 }).catch(() => {});
d = await drawn(tv);
ok(d.mk.length === 0 && d.tot.groups === 0, `GROUPS FINISHED: every marker has gone, 0 groups out (${d.mk.length} markers, ${JSON.stringify(d.tot)}, ${JSON.stringify(d.rows)})`);
wholeCourse(d, "after the last group finished");
if (SHOT) await tv.screenshot({ path: join(SHOTS, "dspb_tv_1920x1080_last_group_finished.png") });
// what the display asked the server for, over the whole journey
{ const mine = apiLog.filter((x) => x.key); const paths = [...new Set(mine.map((x) => x.path.replace(org, ":org")))];
  ok(paths.every((p) => ["/api/org/:org/display", "/api/org/:org/course-map", "/api/org/:org/tv-tour", "/api/org/:org/tv-brand", "/api/org/:org/display-live"].includes(p)), `the display reads only its public endpoints: overlay, course, tournament boards and their branding, and its push socket (${paths.join(", ")})`);
  ok(mine.filter((x) => /course-map$/.test(x.path)).length <= 14, `the course is read rarely, not with every refresh (${mine.filter((x) => /course-map$/.test(x.path)).length} reads in the whole journey)`); }
ok(TV.errs.length === 0, `no page errors on the display (${TV.errs.length})`);
await TV.ctx.close();

// =========================================================== 8. 4K, dark appearance, phone
{ const K = await ctxFor(3840, 2160); await K.pg.goto(`${base}/#/tv/${org}/${key}`, { waitUntil: "load" }); await K.pg.waitForSelector(".dsp-map g.dsp-hn", { timeout: 15000 });
  const k = await drawn(K.pg); wholeCourse(k, "3840x2160");
  ok(k.box.w >= k.vw * 0.6 && k.box.h >= k.vh * 0.72 && !k.hscroll && !k.vscroll, `4K: the map is ${Math.round(k.box.w)}x${Math.round(k.box.h)}, no scrolling`);
  ok(k.hn[0].fs >= 36 && k.orgFs >= 68, `4K: type scales with the screen (hole numbers ${k.hn[0].fs.toFixed(0)}px, club name ${k.orgFs.toFixed(0)}px)`);
  await K.ctx.close(); }
{ const D = await ctxFor(1920, 1080, { appearance: "apex" }); await D.pg.goto(`${base}/#/tv/${org}/${key}`, { waitUntil: "load" }); await D.pg.waitForSelector(".dsp-map g.dsp-hn", { timeout: 15000 });
  const k = await drawn(D.pg); wholeCourse(k, "dark appearance");
  const g1 = k.greens.find((g) => g.n === 1), px = await pixel(D.pg, g1.cx + g1.w * 0.3, g1.cy), bg = await pixel(D.pg, k.box.x + 6, k.box.b - 6);
  ok(px[1] > px[0] + 25 && bg[0] + bg[1] + bg[2] < 300, `dark appearance: greens are green on a dark map (${px} on ${bg})`);
  if (SHOT) await D.pg.screenshot({ path: join(SHOTS, "dspb_tv_1920x1080_dark_zero_groups.png") });
  await D.ctx.close(); }
{ const Ph = await ctxFor(390, 844); await Ph.pg.goto(`${base}/#/tv/${org}/${key}`, { waitUntil: "load" }); await Ph.pg.waitForSelector(".dsp-map g.dsp-hn", { timeout: 15000 });
  const k = await drawn(Ph.pg); wholeCourse(k, "phone 390");
  ok(!k.hscroll && k.box.w >= 360 && k.board.y >= k.box.b - 1 && k.box.y < 200, `phone: the course is first (${Math.round(k.box.w)}x${Math.round(k.box.h)} at y ${Math.round(k.box.y)}), the pace list below it (${Math.round(k.board.y)} >= ${Math.round(k.box.b)}), no sideways scroll`);
  const ob = await Ph.pg.locator(".dsp-opt").boundingBox(); ok(ob.width >= 44 && ob.height >= 44, "phone: the layout control is a 44px target");
  if (SHOT) await Ph.pg.screenshot({ path: join(SHOTS, "dspb_display_390_zero_groups.png") });
  await Ph.ctx.close(); }

// =========================================================== 9. unmapped course / provider outage: explained, list still shown, task filed
const org2 = (await post("/api/org/create", OWNER, { name: "Meadows Club" })).orgId; await post(`/api/org/${org2}/display-course`, OWNER, { courseId: BARE.id });
const key2 = (await post(`/api/org/${org2}/tv-key`, OWNER, { action: "create" })).key;
const o3 = await mkOuting(org2, "Meadows Day", BARE, FAR, 15); const ed = await golfer(o3, { id: "pEd", name: "Ed Stone", group: "1" }); await ed.score(1, 4);
{ const U = await ctxFor(1920, 1080); await U.pg.goto(`${base}/#/tv/${org2}/${key2}`, { waitUntil: "load" }); await U.pg.waitForSelector('.pz-tv.dsp[data-course-state="unmapped"]', { timeout: 15000 }); await U.pg.waitForSelector(".pz-tv-table tbody tr", { timeout: 10000 });
  const k = await drawn(U.pg);
  ok(/Unmapped Meadows has not been mapped yet/.test(k.why) && /nothing is needed from you/.test(k.why), `UNMAPPED: the board explains (${k.why.slice(0, 70)})`);
  ok(!k.svg && k.layout === "board" && k.chosen === "right" && k.rows.length === 1 && k.table.w >= k.vw * 0.9, "UNMAPPED: no made-up map; the pace list takes the screen and still lists the group");
  if (SHOT) await U.pg.screenshot({ path: join(SHOTS, "dspb_tv_1920x1080_unmapped_fallback.png") });
  const tk = await until(async () => { const r = await J(await mf.dispatchFetch(`${base}/api/admin/courses/mapcenter?status=active&id=${BARE.id}&limit=50`, { headers: { "x-admin-key": "K", "cf-connecting-ip": fip() } })); const t = (r.courses || []).flatMap((c) => c.layouts.flatMap((l) => l.holes.flatMap((h) => h.tasks))); return t.length ? t : null; });
  ok(tk && tk.filter((t) => t.code === "map-missing").length === 1, `UNMAPPED: the display filed one Mapping Center task by itself (${JSON.stringify((tk || []).map((t) => t.code))})`);
  const c0 = osmCalls; await refresh(U.pg); await sleep(600); await refresh(U.pg); await sleep(600);
  ok(osmCalls === c0, "UNMAPPED: later refreshes ask the map provider nothing more");
  await U.ctx.close(); }
down = true;
const org3 = (await post("/api/org/create", OWNER, { name: "Valley Club" })).orgId; await post(`/api/org/${org3}/display-course`, OWNER, { courseId: DOWNC.id });
const key3 = (await post(`/api/org/${org3}/tv-key`, OWNER, { action: "create" })).key;
{ const U = await ctxFor(1920, 1080); await U.pg.goto(`${base}/#/tv/${org3}/${key3}`, { waitUntil: "load" }); await U.pg.waitForSelector('.pz-tv.dsp[data-course-state="unavailable"]', { timeout: 20000 });
  const k = await drawn(U.pg);
  ok(/could not be loaded just now/.test(k.why) && !/not been mapped/.test(k.why) && !k.svg && /No groups on the course right now/.test(k.empty), `PROVIDER OUTAGE: said to be temporary, never "unmapped"; the list is shown (${k.why.slice(0, 60)})`);
  await U.ctx.close(); }
down = false;

// =========================================================== 10. the test club: synthetic geometry, labelled
const tc = await post("/api/org/test-club", OWNER, {});
const tkey = (await post(`/api/org/gss-test-club/tv-key`, OWNER, { action: "create" })).key;
ok(tc.ok && !!tkey, "the test club and its display link");
{ const T = await ctxFor(1920, 1080); const c0 = osmCalls; await T.pg.goto(`${base}/#/tv/gss-test-club/${tkey}`, { waitUntil: "load" }); await T.pg.waitForSelector(".dsp-map g.dsp-hn", { timeout: 15000 });
  const k = await drawn(T.pg); wholeCourse(k, "test club");
  const lb = await T.pg.locator('[data-testid="dsp-test-label"]').boundingBox();
  ok(/Test geometry: a synthetic course, not a real golf course/.test(k.test) && lb && lb.x >= k.box.x && lb.y >= k.box.y && lb.x + lb.width <= k.box.r && lb.height >= 20, `TEST CLUB: the map carries a visible "test geometry" label (${k.test})`);
  ok(/GS2 Test Golf Club/.test(k.text) && osmCalls === c0, "TEST CLUB: named as the test club; no map provider asked");
  if (SHOT) await T.pg.screenshot({ path: join(SHOTS, "dspb_tv_1920x1080_test_club_labelled.png") });
  await T.ctx.close(); }

// =========================================================== 11. STAFF: choose the course, Live Course with nobody out, TV mode chooser
const org4 = (await post("/api/org/create", OWNER, { name: "Fresh Club" })).orgId;
for (const [w, h, tag] of [[1280, 800, "1280"], [390, 844, "390"]]) {
  const S = await ctxFor(w, h, { account: OWNER }); const pg = S.pg;
  const o = w === 1280 ? org4 : org; // desktop: a club with nothing set yet; phone: the club whose groups have all finished
  await pg.goto(`${base}/#/org`, { waitUntil: "load" });
  await pg.waitForSelector(".cm-side, .cm-botnav", { timeout: 15000 });
  // PREMIUM (operations): on a phone the club switcher is in the menu (in the top bar it pushed the title and the exit off the screen)
  if (w < 720) { await pg.locator(".cm-hamb").click(); }
  const sel = pg.locator('select[aria-label="Club"]'); await sel.waitFor({ timeout: 10000 }); await sel.selectOption(o); await pg.waitForTimeout(600);
  const openSec = async (name) => { if (w < 720 && name === "Clubhouse") { await pg.locator(".cm-hamb").click(); await pg.waitForTimeout(250); } const b = w >= 720 ? pg.locator(".cm-side button, .cm-side a", { hasText: name }).first() : name === "Clubhouse" ? pg.locator(".navdrawer button, .nd-item, [role=dialog] button", { hasText: name }).first() : pg.locator(".cm-botnav button", { hasText: "Live" }); await b.click(); await pg.waitForTimeout(500); };
  if (w === 1280) {
    await openSec("Live Course");
    await pg.waitForSelector('[data-testid="lc-nocourse"]', { timeout: 10000 });
    ok(/No course is set for this club yet/.test(await pg.locator('[data-testid="lc-nocourse"]').innerText()), "staff Live Course, nothing set: says how to set it (no \"wait for a group\")");
    await openSec("Clubhouse"); await pg.waitForSelector('[data-testid="dsp-fallback"]', { timeout: 10000 });
    ok(/No course is set for your displays yet/.test(await pg.locator('[data-testid="dsp-fallback"]').innerText()), "staff Clubhouse, nothing set: the board says where to choose the course");
    { const cb = await pg.locator('[data-testid="dsp-coursepanel"] button', { hasText: "Choose course" }).boundingBox(); ok(cb.height >= 44 && cb.width <= 260, `the Choose course control is a normal 44px button, not a banner (${Math.round(cb.width)}x${Math.round(cb.height)})`); }
    await pg.locator('[data-testid="dsp-coursepanel"] button', { hasText: "Choose course" }).click();
    const dlg = pg.locator('[data-testid="dsp-course-dialog"]'); await dlg.waitFor({ timeout: 5000 });
    const xb = await pg.getByRole("button", { name: "Close", exact: true }).boundingBox(); ok(xb && xb.width >= 44 && xb.height >= 44, "course chooser: visible 44px X named Close");
    await dlg.locator("input").fill("Riverside"); await dlg.locator(`.dsp-hit[data-cid="${HOME.id}"]`).click({ timeout: 8000 });
    await pg.waitForSelector(".dsp-map g.dsp-hn", { timeout: 15000 });
    let k = await drawn(pg); wholeCourse(k, "staff Clubhouse 1280, course just chosen, zero groups");
    ok(/Riverside Links/.test(await pg.locator('[data-testid="dsp-coursepanel"]').innerText()) && k.rows.length === 0 && /No groups on the course right now/.test(k.empty), "staff Clubhouse: the course is named and drawn with nobody playing");
    if (SHOT) await pg.screenshot({ path: join(SHOTS, "dspb_staff_1280_clubhouse_zero_groups.png") });
    await openSec("Live Course"); await pg.waitForSelector('[data-testid="lc-course"] g.dsp-hn', { timeout: 10000 });
    const n = await pg.locator('[data-testid="lc-course"] g.dsp-hn').count(), lb = await pg.locator('[data-testid="lc-course"]').boundingBox();
    ok(n === 18 && lb.width >= 400 && lb.height >= 280, `staff Live Course with NOBODY out: the whole course is drawn (${n} holes, ${Math.round(lb.width)}x${Math.round(lb.height)})`);
    if (SHOT) await pg.screenshot({ path: join(SHOTS, "dspb_staff_1280_live_course_zero_groups.png") });
    await openSec("Clubhouse"); await pg.waitForSelector(".dsp-map g.dsp-hn", { timeout: 10000 });
    // TV mode: the layout is asked BEFORE the board goes full screen
    await pg.locator(".pz-tv-btn").click(); await pg.locator('[data-testid="dsp-layout-dialog"]').waitFor({ timeout: 5000 });
    ok(await pg.evaluate(() => getComputedStyle(document.querySelector(".pz-tv")).position !== "fixed"), "TV mode asks for the layout first (the board is not full screen yet)");
    await pg.locator('.dsp-choice[data-layout="map"]').click(); await pg.locator('[data-testid="dsp-start"]', { hasText: "Start TV mode" }).click(); await pg.waitForTimeout(400);
    k = await drawn(pg);
    ok(await pg.evaluate(() => getComputedStyle(document.querySelector(".pz-tv")).position === "fixed") && k.layout === "map" && k.box.w >= k.vw * 0.92 && k.hn.length === 18, `TV mode: full screen in the chosen layout (map ${Math.round(k.box.w)}px of ${k.vw})`);
    if (SHOT) await pg.screenshot({ path: join(SHOTS, "dspb_staff_1280_tv_mode_map.png") });
    await pg.getByRole("button", { name: "Close", exact: true }).click(); await pg.waitForTimeout(300);
    ok(await pg.evaluate(() => getComputedStyle(document.querySelector(".pz-tv")).position !== "fixed"), "the X leaves TV mode");
    await pg.locator(".pz-tv-btn").click(); await pg.locator('[data-testid="dsp-layout-dialog"]').waitFor({ timeout: 5000 });
    ok(await pg.locator('.dsp-choice[data-layout="map"]').getAttribute("aria-checked") === "true", "the staff choice is remembered the next time");
    await pg.getByRole("button", { name: "Close", exact: true }).click();
    // the link staff create carries that layout
    await pg.locator(".pz-tvlink button", { hasText: "Create display link" }).click(); await pg.waitForSelector(".pz-tvlink-out code", { timeout: 5000 });
    ok(/#\/tv\/[A-Za-z0-9_-]+\/[A-Za-z0-9]{20,}\?v=map$/.test((await pg.locator(".pz-tvlink-out code").innerText()).trim()), "the display link carries the chosen layout");
  } else {
    await openSec("Live Course");
    // every group of this club finished long ago in this run; the staff map must not depend on them either way
    await pg.waitForSelector('.cm-mapwrap', { timeout: 10000 });
    await openSec("Clubhouse"); await pg.waitForSelector(".dsp-map g.dsp-hn", { timeout: 15000 });
    const k = await drawn(pg); wholeCourse(k, "staff Clubhouse 390");
    ok(!k.hscroll && k.mk.length === 0, "staff Clubhouse on a phone: course drawn, no sideways scroll");
    if (SHOT) await pg.screenshot({ path: join(SHOTS, "dspb_staff_390_clubhouse.png") });
  }
  ok(S.errs.length === 0, `staff ${tag}: no page errors`);
  await S.ctx.close();
}

await browser.close(); server.close(); await mf.dispose(); try { rmSync(PERSIST, { recursive: true, force: true }); } catch { /* */ }
console.log(`${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
