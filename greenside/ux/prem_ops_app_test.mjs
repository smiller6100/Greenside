// PREMIUM (operations) — the premium-experience audit of the club and platform OPERATIONS surfaces, in the RUNNING app
// (built SPA + real worker in miniflare; real OpenStreetMap geometry and an official scorecard as regression fixtures).
// Area: Course Management (every section, incl. Live Course, pace reports, settings, staff, the sandbox section),
// the Clubhouse dashboard and TV mode in every layout, the shared display link, Course Data Admin (every section),
// the Mapping Center and the mapping workspace.
//
//   node ux/prem_ops_app_test.mjs           the permanent gate: every state at 390x844 (Coastal + Apex), 844x390,
//                                           820x1180 and 1280x800; the display link at 1920x1080 and 3840x2160
//   node ux/prem_ops_app_test.mjs --full    the audit matrix: every state x 390 / 844x390 / 820x1180 / 1280x800 /
//                                           1920x1080, in Coastal, Apex, Apex low-power and system-dark; screenshots
//                                           and contact sheets under $PO_OUT (default ux/premium_shots/ops)
//   --only=id,id   run only those states          --shots=dir   also save gate screenshots there
//
// Every state is checked with the shared rules of ux/premium_checks.mjs (interactive overlap, page overflow, clipped
// or truncated text, tap targets, contrast, emoji, console errors) plus the operations rules below:
//   - SAFE AREA: the phone is emulated WITH its notch and home indicator (Emulation.setSafeAreaInsetsOverride:
//     47/34 portrait, 47 left+right / 21 bottom landscape). No control may sit under the notch, the home indicator or
//     a landscape side inset.
//   - CLOSE: every open popup (dialog, sheet, drawer) has a visible control named "Close".
//   - DEAD END: every screen has at least one enabled control.
//   - NUMBERS: a truncated text that contains a digit is a failure (a number must never hide behind an ellipsis).
//   - NO RAW IDS: no visible text shows an internal account id.
// The gate fails on those and on the shared P0 kinds. Everything else is reported in the JSON for the human register
// (docs/review/p12/final/PREMIUM_PREM_OPS.md). Production is never contacted (ux/p12_netguard.mjs).
// Needs dist/ + worker_bundle.mjs. Port: PO_PORT (default 8991).
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { blockProduction } from "./p12_netguard.mjs";
import { inPageAudit, isConsoleNoise, P0_KINDS } from "./premium_checks.mjs";
import { opsAudit, OPS_FAIL_KINDS } from "./prem_ops_checks.mjs";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { tmpdir } from "node:os";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { freePort } from "./free_port.mjs";

const FULL = process.argv.includes("--full");
const ONLY = (process.argv.find((a) => a.startsWith("--only=")) || "").slice(7);
const COMBO_ONLY = (process.argv.find((a) => a.startsWith("--combos=")) || "").slice(9);
const SHOTDIR = (process.argv.find((a) => a.startsWith("--shots=")) || "").slice(8);
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.PO_PORT), DO = (c) => ({ className: c, useSQLite: true });
const OUT = process.env.PO_OUT || join(ROOT, "ux", "premium_shots", "ops");
if (FULL) mkdirSync(join(OUT, "sheets"), { recursive: true }); if (SHOTDIR) mkdirSync(SHOTDIR, { recursive: true });
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 10000, step = 80) => { const t = Date.now(); for (;;) { const v = await f(); if (v || Date.now() - t > ms) return v; await sleep(step); } };
const JF = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
console.log(`PREMIUM operations audit (${FULL ? "full matrix" : "gate"})`);

// ---------------- backend ----------------
const cardJ = JF("worker/fixtures/corpus_p12/p12_legend_bristlecone_card.json");
const TEES = cardJ.tees.map((t) => ({ name: t.name, holes: t.yards.map((y, i) => ({ num: i + 1, par: cardJ.rows[t.parRow][i], si: cardJ.rows[t.siRow][i], yards: y })) }));
const HOLES = TEES.find((t) => t.name === "Blue").holes;
const OSM = JF("worker/fixtures/osm/legend_bristlecone.json");
const AT = { lat: 43.1141, lng: -88.3225 }, FAR = { lat: 44.5, lng: -90.1 };
const near = (la, ln, c) => Math.abs(la - c.lat) < 0.06 && Math.abs(ln - c.lng) < 0.08;
const PERSIST = mkdtempSync(join(tmpdir(), "premops-"));
const mk = (extra = {}) => new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", durableObjectsPersist: PERSIST,
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1", ...extra },
  outboundService: async (req) => {
    const u = new URL(req.url);
    if (/overpass/.test(u.hostname)) { const body = decodeURIComponent(u.search + (await req.text().catch(() => ""))); const m = /around:\d+,(-?[\d.]+),(-?[\d.]+)/.exec(body); const la = m ? Number(m[1]) : NaN, ln = m ? Number(m[2]) : NaN;
      return new Response(JSON.stringify({ elements: near(la, ln, AT) ? OSM.elements : [] }), { headers: { "content-type": "application/json" } }); }
    if (u.hostname === "api.openstreetmap.org") return new Response(JSON.stringify({ elements: [] }), { headers: { "content-type": "application/json" } });
    return new Response("no network in test", { status: 599 });
  },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
let mf = mk(); await mf.ready;
const base = `http://127.0.0.1:${PORT}`; let ipn = 0; const fip = () => `198.51.${100 + Math.floor(ipn / 250) % 100}.${(++ipn) % 250 + 1}`;
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
const post = async (p, a, b, h = {}) => J(await mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": fip(), ...auth(a), ...h }, body: JSON.stringify(b || {}) }));
const get = async (p, a, h = {}) => J(await mf.dispatchFetch(base + p, { headers: { "cf-connecting-ip": fip(), ...auth(a), ...h } }));
const adm = (p, b) => (b ? post(p, null, b, { "x-admin-key": "K" }) : get(p, null, { "x-admin-key": "K" }));
const signup = async (u, n) => { const r = await post("/api/account/signup", null, { username: u, password: "secret123", name: n }); if (!r.accountId) throw new Error("signup failed " + u + " " + JSON.stringify(r)); return { id: r.accountId, secret: r.secret, name: r.name, username: r.username, recovery: [] }; };
const OWNER = await signup("opsowner", "Maximilian Featherstonehaugh-Wolstenholme");
await mf.dispose(); mf = mk({ PLATFORM_OWNERS: OWNER.id }); await mf.ready;
const NEWB = await signup("opsnew", "Jordan Ellis");
const VIEWER = await signup("opsviewer", "Priya Raghunathan-Venkataraman");
const cat = async (path, body) => { const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); return (await ns.get(ns.idFromName("global")).fetch(`https://do/${path}`, body ? { method: "POST", body: JSON.stringify(body) } : {})).json(); };
const up = (name, at, extra = {}) => cat("upsert", { name, where: "Hartland, WI", holes: HOLES, tees: TEES, defaultTee: "Blue", source: "provider", coordSrc: "provider", ...at, ...extra });

// what the test can switch on the wire: a slow API (loading states) and an unreachable API (error states), per context
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, base);
    if (u.pathname.startsWith("/api")) {
      const c = []; for await (const x of req) c.push(x); const body = Buffer.concat(c);
      const r = await mf.dispatchFetch(base + req.url, { method: req.method, headers: { ...req.headers, "cf-connecting-ip": fip() }, body: (req.method === "GET" || req.method === "HEAD") ? undefined : body });
      const buf = Buffer.from(await r.arrayBuffer());
      res.statusCode = r.status; res.setHeader("content-type", r.headers.get("content-type") || "application/json"); res.end(buf); return;
    }
    let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
    res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p));
  } catch (e) { res.statusCode = 500; res.end(String(e)); }
});
const wss = new WebSocketServer({ noServer: true, handleProtocols: (set) => (set.has("gs2-spect.1") ? "gs2-spect.1" : false) });
server.on("upgrade", async (req, socket, head) => {
  let r = null;
  try { r = await mf.dispatchFetch(base + req.url, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": fip(), ...(req.headers["sec-websocket-protocol"] ? { "Sec-WebSocket-Protocol": req.headers["sec-websocket-protocol"] } : {}) } }); } catch { /* refused below */ }
  const mws = r && r.webSocket;
  if (!mws) { try { socket.write(`HTTP/1.1 ${r ? r.status : 502} Refused\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); socket.destroy(); } catch { /* */ } return; }
  mws.accept(); const early = []; let client = null;
  mws.addEventListener("message", (e) => { if (client) { try { client.send(e.data); } catch { /* */ } } else early.push(e.data); });
  mws.addEventListener("close", () => { try { if (client) client.close(); else socket.destroy(); } catch { /* */ } });
  wss.handleUpgrade(req, socket, head, (c) => { client = c; for (const t of early.splice(0)) { try { c.send(t); } catch { /* */ } } c.on("message", (d) => { try { mws.send(typeof d === "string" ? d : d.toString()); } catch { /* */ } }); c.on("close", () => { try { mws.close(); } catch { /* */ } }); });
});
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));

// ---------------- realistic seed ----------------
const LONGCLUB = "Riverside Country Club & Championship Golf Links";
const HOME = await up("Riverside Championship Links", AT), SECOND = await up("Riverside Short Course", { lat: AT.lat + 0.0002, lng: AT.lng }), BARE = await up("Unmapped Meadows Golf & Country Club", FAR);
const NOLOC = await up("No Location Municipal Golf Course", {});
const LONGC = await up("The Royal and Ancient Championship Links at Saint Bartholomew-on-the-Water (Old Course)", { lat: 41.2, lng: -87.9 });
for (let i = 0; i < 14; i++) await up(["Blackwolf Run (River)", "Erin Hills", "Wanaki Golf Course", "Brown Deer Park", "Naga-Waukee War Memorial", "Ironwood (Birch/Callow)", "Morningstar", "Broadlands", "Kettle Hills (Ponds/Woods)", "Hawks View", "The Bog", "Fire Ridge", "Washington County", "Missing Links"][i], { lat: 42.5 + i * 0.11, lng: -88.9 + i * 0.07 });
const org = (await post("/api/org/create", OWNER, { name: LONGCLUB })).orgId;
const orgEmpty = (await post("/api/org/create", OWNER, { name: "Meadows Club" })).orgId;
const key = (await post(`/api/org/${org}/tv-key`, OWNER, { action: "create" })).key;
const keyEmpty = (await post(`/api/org/${orgEmpty}/tv-key`, OWNER, { action: "create" })).key;
await post(`/api/org/${org}/display-course`, OWNER, { courseId: HOME.id });
await post(`/api/org/${org}/display-course`, OWNER, { courseId: SECOND.id, add: true });
await post(`/api/org/${orgEmpty}/display-course`, OWNER, { courseId: BARE.id });
// staff: five people with real names, one of each role the club can give
const STAFF = [];
for (const [u, n, role] of [["opspro", "Alexandra Montgomery-Fitzgerald", "admin"], ["opsmgr", "Bo Lee", "manager"], ["opsshop", "Christopher Vandenberghe-O'Shaughnessy", "proshop"], ["opsview2", "Dee Moss", "viewer"]]) {
  const a = await signup(u, n); STAFF.push(a); const inv = await post(`/api/org/${org}/invite`, OWNER, { role }); if (inv.code) await post(`/api/org/${org}/accept`, a, { code: inv.code });
}
{ const inv = await post(`/api/org/${org}/invite`, OWNER, { role: "viewer" }); if (inv.code) await post(`/api/org/${org}/accept`, VIEWER, { code: inv.code }); }
const mkOuting = async (o, name, c, minsAgo) => { const r = await post(`/api/org/${o}/outing`, OWNER, { name, courseName: c.name, courseId: c.id, lat: AT.lat, lng: AT.lng, course: HOLES.map((h) => ({ num: h.num, par: h.par, si: h.si })), teeName: "Blue", players: [] }); await post(`/api/org/${o}/outing/${r.code}/schedule`, OWNER, { startsAt: Date.now() - minsAgo * 60000, tz: "America/Chicago" }); return r.code; };
const golfers = [];
async function golfer(code, p) {
  const ws = (await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; const inbox = []; ws.accept(); ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  const waitFor = (pred, ms = 4000) => until(() => inbox.find(pred) || null, ms, 10);
  ws.send(JSON.stringify({ type: "addPlayer", id: p.id, name: p.name, hcp: p.hcp ?? 10, group: p.group }));
  const sess = await waitFor((m) => m.type === "session" && m.pid === p.id);
  ws.send(JSON.stringify({ type: "identify", pid: p.id, sk: sess?.sk, rid: 1 })); await waitFor((m) => m.type === "identified");
  let n = 0, gen = null, at = 0, timer = null;
  const score = async (hole, v) => { const opId = `${p.id}-${hole}-${++n}`; ws.send(JSON.stringify({ type: "op", op: { opId, kind: "score", player: p.id, hole, value: v, seq: n, basis: 0 } })); return waitFor((m) => m.type === "opAck" && m.opId === opId); };
  const ping = () => { try { ws.send(JSON.stringify({ type: "pos", id: p.id, lat: AT.lat + 0.001, lng: AT.lng + 0.001, acc: 6, hole: at, gen, age: 1000 })); } catch { /* */ } };
  const share = async (hole) => { ws.send(JSON.stringify({ type: "shareStart", id: p.id, op: "s" + (++n) })); const ack = await waitFor((m) => m.type === "shareAck"); gen = ack?.gen; at = hole; ping(); clearInterval(timer); timer = setInterval(ping, 10000); };
  const g = { score, share, stop: () => clearInterval(timer) }; golfers.push(g); return g;
}
// A full tee sheet: twelve groups across the course, long names, one golfer on a three-digit pace (8s and 9s).
const EV = await mkOuting(org, "The 47th Annual Riverside Member-Guest Invitational Championship", HOME, 150);
const LONGN = ["Alexandra Montgomery-Fitzgerald", "Bartholomew Featherstonehaugh", "Christopher Vandenberghe", "Dee Moss", "Evangeline Papadopoulos-Schwarzenegger", "Bo Lee", "Guillermo Santiago de la Cruz", "Hiroshi Yamamoto", "Isabella Fitzwilliam-Harrington", "Jo Wu", "Konstantinos Papageorgiou", "Li Na"];
for (let g = 0; g < 12; g++) {
  const thru = Math.max(1, 17 - g); const p = await golfer(EV, { id: `pg${g}`, name: LONGN[g], group: String(g + 1) });
  for (let h = 1; h <= thru; h++) await p.score(h, g === 0 ? (h % 2 ? 8 : 9) : HOLES[h - 1].par + ((g + h) % 3 === 0 ? 1 : 0));
  if (g % 4 !== 3) await p.share(Math.min(18, thru + 1)); // every fourth group never shares its location
}
await mkOuting(org, "Thursday Twilight Nine", SECOND, -2880); // upcoming
const TCOURSE = { id: HOME.id, name: HOME.name || "Riverside Championship Links", where: "Hartland, WI", teeName: "Blue", layout: "18", holeNums: HOLES.map((h) => h.num), pars: HOLES.map((h) => h.par), si: HOLES.map((h) => h.si), yards: HOLES.map((h) => h.yards), rating: 71.8, slope: 129, customCard: { reason: "test scorecard" } };
const tcreate = await post(`/api/org/${org}/tournament`, OWNER, { cfg: { name: "Club Championship (Flighted, 36 Holes)", startsAt: Date.now() + 3 * 86400000, course: TCOURSE, checkin: "off", format: "gross" }, lat: AT.lat, lng: AT.lng });
if (tcreate.code) await post(`/api/org/${org}/tournament/${tcreate.code}/admin`, OWNER, { action: "publish" });
// the GS2 Test Golf Club (sandbox section, simulated groups)
const tc = await post("/api/org/test-club", OWNER, {}); const TEST = "gss-test-club";
await post(`/api/org/${TEST}/outing`, OWNER, { name: "Friday Test Scramble", lat: 43, lng: -88 });
const testKey = (await post(`/api/org/${TEST}/tv-key`, OWNER, { action: "create" })).key;
// Course Data Admin: a real stored map, one with a hole missing, tasks filed by the stored-maps check
const REAL = await (await mf.dispatchFetch(`${base}/api/holemap?lat=${AT.lat}&lng=${AT.lng}&holes=18&cid=${HOME.id}`)).json();
const copyHoles = () => JSON.parse(JSON.stringify(REAL.holes || []));
const MISS = await up("Missing Seventh Golf Club", { lat: 45.2, lng: -89.4 });
if (REAL.holes) await cat("savemap", { coordkey: `cid:${MISS.id}`, name: "admin", provenance: "admin", force: true, map: { available: true, holes: copyHoles().filter((h) => h.ref !== 7), osmName: REAL.osmName } });
{ let cursor = ""; for (let i = 0; i < 20; i++) { const j = await adm("/api/admin/courses/mapcenter/audit", { cursor }); if (!j.ok || j.done || !j.cursor) break; cursor = j.cursor; } }
const seedLog = { org: !!org, orgEmpty: !!orgEmpty, key: !!key, home: !!HOME.id, ev: EV, tour: tcreate.code || null, test: !!tc.ok, testKey: !!testKey, map: (REAL.holes || []).length, miss: !!MISS.id };
console.log("seed:", JSON.stringify(seedLog));
ok(!!org && !!key && !!HOME.id && !!EV && (REAL.holes || []).length === 18 && !!tc.ok, `setup: club, display key, catalog course with its 18 mapped holes, a field of 12 groups, the test club (${JSON.stringify(seedLog)})`);

// ---------------- states ----------------
// who: owner (platform owner + club owner), viewer (club staff with the viewer role), new (no club), out (signed out)
const WHO = { owner: OWNER, viewer: VIEWER, new: NEWB, out: null };
const S = [];
const add = (id, group, who, hash, o = {}) => S.push({ id, group, who, hash, ...o });
const cm = (id, sec, o = {}) => add("cm_" + id, "Course Management", o.who || "owner", `#/org/${sec}`, { org: o.org === undefined ? org : o.org, ready: o.ready || ".cm-content", ...o });
const T = (id) => `[data-testid="${id}"]`;
cm("overview", "overview", { expect: async (p, vk) => p.evaluate((phone) => { const h = document.querySelector(".cm-top h1"), x = document.querySelector(phone ? ".cm-top .cm-exit" : ".cm-backgolf"); if (!h || !x) return "no title or no exit"; const r = x.getBoundingClientRect();
  return h.scrollWidth > h.clientWidth + 1 ? `the screen title is cut (${h.clientWidth}/${h.scrollWidth})` : r.right > innerWidth || r.left < 0 ? "the exit is off the screen" : null; }, vk === "390" || vk === "land") });
cm("overview_empty_club", "overview", { org: orgEmpty });
cm("overview_no_club", "overview", { who: "new", org: null });
add("cm_signed_out", "Course Management", "out", "#/org", { ready: "main, .gs, .panel" });
cm("menu", "overview", { phoneOnly: true, expect: async (p) => ((await p.locator('.cm-drawer-panel select[aria-label="Club"]').count()) === 1 ? null : "the club switcher is not in the menu"), act: async (p) => { await p.locator(".cm-hamb").click(); }, ready: ".cm-drawer-panel" });
cm("outings", "outings");
cm("outings_empty", "outings", { org: orgEmpty });
cm("outing_builder", "new-outing");
add("cm_outing_detail", "Course Management", "owner", `#/org/outing/ORG/EV`, { org, ready: ".od-top h2", expect: async (p) => p.evaluate(() => { const h = document.querySelector(".od-top h2"), q = document.querySelector(".od-top .od-qr"); if (!h || !q) return "no outing header"; const a = h.getBoundingClientRect(), b = q.getBoundingClientRect();
  const lines = Math.round(a.height / (parseFloat(getComputedStyle(h).fontSize) * 1.2)); if (h.scrollWidth > h.clientWidth + 1) return `the event name overflows its column (${h.clientWidth}/${h.scrollWidth})`; const hit = a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
  return hit ? "the event name runs under the join code" : lines > 4 ? `the event name is squeezed onto ${lines} lines` : null; }) });
cm("tournaments", "tournaments");
cm("leagues", "leagues");
cm("cups", "cups");
cm("live", "live", { ready: T("lc-course"), expect: async (p) => { await p.waitForFunction(() => Number(document.querySelector('[data-testid="lc-course"]')?.getAttribute("data-groups")) > 0, null, { timeout: 8000 }).catch(() => {}); return p.evaluate(() => { const n = Number(document.querySelector('[data-testid="lc-course"]')?.getAttribute("data-groups")), lc = document.querySelector('[data-testid="live-course"]'), tag = document.querySelector(".lc-legend")?.textContent || ""; return n === 12 && lc.dataset.groups === "12" && !/no groups out/i.test(tag) ? null : `the map opened without its 12 groups (${n} markers; ${lc.dataset.groups} counted; "${tag}")`; }); } });
cm("live_map_full_screen", "live", { preReady: T("lc-course"), act: async (p) => { await p.locator('.cm-maptools button[aria-label="Full screen"]').click(); }, ready: ".cm-mapwrap.fsmap" });
cm("live_zero_groups", "live", { org: orgEmpty });
cm("clubhouse", "clubhouse", { ready: ".pz-tv" });
cm("clubhouse_empty", "clubhouse", { org: orgEmpty, ready: ".pz-tv" });
cm("clubhouse_layout_dialog", "clubhouse", { preReady: ".pz-tv", act: async (p) => { await p.locator(".pz-tv-btn").click(); }, ready: '[role="dialog"]' });
cm("clubhouse_course_dialog", "clubhouse", { preReady: T("dsp-coursepanel"), act: async (p) => { await p.locator(T("dsp-addcourse")).click(); }, ready: '[role="dialog"]' });
cm("clubhouse_tv_mode", "clubhouse", { preReady: ".pz-tv", act: async (p) => { await p.locator(".pz-tv-btn").click(); await p.locator(T("dsp-start")).click(); }, ready: ".pz-tv.full" });
cm("reports", "reports");
cm("reports_empty", "reports", { org: orgEmpty });
cm("staff", "staff", { expect: async (p) => { const t = await p.locator(".cm-content").innerText(); return ["Alexandra Montgomery-Fitzgerald", "Bo Lee", "Christopher Vandenberghe-O'Shaughnessy", "Dee Moss"].every((n) => t.includes(n)) ? null : "the roster does not show each staff member by name"; } });
cm("staff_remove_from_menu", "overview", { phoneOnly: true, preReady: ".cm-hamb", act: async (p) => { await p.locator(".cm-hamb").click(); await p.waitForTimeout(250); await p.locator(".cm-drawer-panel .cm-nav button", { hasText: "Staff" }).first().click(); await p.waitForTimeout(250); await p.getByRole("button", { name: "Remove Bo Lee" }).click(); await p.waitForTimeout(1500); }, ready: ".cm", expect: async (p) => ((await p.locator('[data-m9-ask] [role="alertdialog"]').count()) === 1 ? null : "the confirmation closed by itself after the menu was used") });
cm("staff_remove_confirm", "staff", { preReady: T("cm-staffrow"), act: async (p) => { await p.getByRole("button", { name: "Remove Bo Lee" }).click(); }, ready: '[role="alertdialog"], [role="dialog"]', expect: async (p) => ((await p.locator(T("cm-staffrow")).count()) === 6 ? null : "a staff member was removed before the confirmation was answered") });
cm("staff_viewer", "staff", { who: "viewer" });
cm("settings", "settings");
cm("sandbox", "settings", { org: TEST, ready: T("cm-sim") });
cm("sandbox_sim_running", "live", { org: TEST, sim: true });
cm("sandbox_reset_confirm", "settings", { org: TEST, preReady: T("cm-testreset-btn"), act: async (p) => { await p.locator(T("cm-testreset-btn")).click(); }, ready: '[role="dialog"], [role="alertdialog"]' });
cm("loading", "overview", { slow: /\/api\/org\//, ready: ".cm" });
cm("error", "overview", { fail: /\/api\/org\//, ready: T("cm-fail"), expect4xx: true, expect: async (p) => { const t = await p.locator(".cm-content").innerText(); return /could not be loaded/.test(t) && !/Groups out|Get started/.test(t) && (await p.getByRole("button", { name: "Try again" }).count()) === 1 ? null : "the unreachable club is shown as a dashboard"; } });
cm("error_membership", "overview", { org: null, fail: /\/api\/(org\/|account\/me)/, ready: T("cm-fail"), expect4xx: true, expect: async (p) => (/not in a course organization/.test(await p.locator(".cm-content").innerText()) ? "an unreachable server is reported as not being in a club" : null) });
cm("offline", "live", { offline: true, preReady: T("lc-course"), ready: ".cm-content", expect4xx: true });
// the shared display link (no sign-in)
for (const l of ["right", "left", "map", "board"]) add("tv_" + l, "Display link", "out", `#/tv/ORG/KEY?v=${l}`, { ready: ".pz-tv.dsp", tv: true });
add("tv_zero_groups_unmapped", "Display link", "out", `#/tv/EORG/EKEY`, { ready: ".pz-tv.dsp", tv: true });
add("tv_test_club", "Display link", "out", `#/tv/${TEST}/TKEY`, { ready: ".pz-tv.dsp", tv: true });
add("tv_bad_key", "Display link", "out", `#/tv/ORG/notakey00000`, { ready: ".pz-tvscreen, .tv-shell, body", tv: true, expect4xx: true });
add("pace_share", "Pace share", "owner", `#/pace-share/ORG`, { ready: ".gs, .panel" });
add("tv_options", "Display link", "out", `#/tv/ORG/KEY`, { preReady: ".pz-tv.dsp", act: async (p) => { await p.mouse.move(200, 200); await p.locator(".dsp-opt").click(); }, ready: '[role="dialog"]', tv: true });
add("tv_unreachable", "Display link", "out", `#/tv/ORG/KEY`, { fail: /\/api\/org\//, ready: "body", tv: true, expect4xx: true });
// Course Data Admin (platform admin password, typed in the app)
const admin = (id, path, o = {}) => add("admin_" + id, "Course Data Admin", "owner", "#/admin", { admin: path, ready: o.ready || ".cda-main", ...o });
add("admin_sign_in", "Course Data Admin", "out", "#/admin", { ready: T("cda-auth") });
admin("dashboard", "");
admin("courses", "courses");
admin("courses_filtered_empty", "courses", { act: async (p) => { await p.locator(".cda-main input").first().fill("zzzz no such course"); } });
admin("course_scorecard", "course/HOME");
admin("course_long_name", "course/LONG");
admin("course_history", "course/HOME/history");
admin("course_map", "course/HOME/map", { ready: T("mw-stage") });
admin("course_map_no_location", "course/NOLOC/map", { ready: T("mw-stage") });
admin("mapping", "mapping");
admin("mapping_audit", "mapping?view=audit");
admin("mapping_uncatalogued", "mapping?view=uncat");
admin("review", "review");
admin("duplicates", "duplicates");
admin("imports", "imports");
admin("imports_prepared", "imports", { act: async (p) => { const l = p.locator('[data-testid="pkg"]'); await l.locator("summary").first().click(); await l.locator(".pkg-c > summary").nth(5).click(); await l.locator(".pkg-c > summary").last().scrollIntoViewIfNeeded(); } });
admin("activity", "activity");
admin("loading", "courses", { slow: /\/api\/admin\/courses\/(list|dashboard)/ });
admin("error", "courses", { fail: /\/api\/admin\/courses\/(list|dashboard)/, expect4xx: true });
// one pass: a value put in (a random key or code) is never scanned again for another placeholder
const FILL = { EORG: orgEmpty, EKEY: keyEmpty, TKEY: testKey, ORG: org, KEY: key, EV, HOME: HOME.id, LONG: LONGC.id, NOLOC: NOLOC.id };
const fill = (h) => h.replace(/EORG|EKEY|TKEY|NOLOC|ORG|KEY|EV|HOME|LONG/g, (m) => FILL[m]);
const STATES = S.filter((r) => !ONLY || ONLY.split(",").some((o) => r.id === o || (o.endsWith("*") && r.id.startsWith(o.slice(0, -1)))));

// ---------------- matrix ----------------
const V = { "390": [390, 844], "land": [844, 390], "820": [820, 1180], "1280": [1280, 800], "1920": [1920, 1080], "4k": [3840, 2160] };
const INSETS = { "390": { top: 47, bottom: 34, left: 0, right: 0 }, "land": { top: 0, bottom: 21, left: 47, right: 47 }, "820": { top: 24, bottom: 20, left: 0, right: 0 } };
let COMBOS = FULL
  ? [["390", "coastal"], ["390", "apex"], ["390", "lowpower"], ["390", "system"], ["land", "coastal"], ["land", "apex"], ["820", "coastal"], ["820", "apex"], ["1280", "coastal"], ["1280", "apex"], ["1920", "coastal"], ["1920", "apex"]]
  : [["390", "coastal"], ["390", "apex"], ["land", "coastal"], ["820", "coastal"], ["1280", "coastal"]];
if (COMBO_ONLY) COMBOS = COMBO_ONLY.split(",").map((c) => c.split("-"));
const TVCOMBOS = [["1920", "coastal"], ["4k", "coastal"]];
const cname = ([v, ap]) => `${v}-${ap}`;
const combosFor = (st) => { let c = COMBOS.slice(); if (st.phoneOnly) c = c.filter(([v]) => v === "390" || v === "land"); if (st.tv && !COMBO_ONLY) c = c.concat(TVCOMBOS.filter((t) => !c.some((x) => cname(x) === cname(t)))); return c; };

const browser = await chromium.launch();
let simOn = false;
async function openState(st, [vk, ap]) {
  const [w, h] = V[vk]; const acct = WHO[st.who];
  const ctx = await browser.newContext({ colorScheme: ap === "system" ? "dark" : "light", viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: w < 1000 && vk !== "820" ? true : vk === "820", serviceWorkers: st.offline ? "allow" : "block" });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|services\.arcgis|nominatim/, (r) => r.abort());
  const net = await blockProduction(ctx);
  if (st.slow) await ctx.route(st.slow, async (r) => { await sleep(60000); r.abort().catch(() => {}); });
  if (st.fail) await ctx.route(st.fail, (r) => r.fulfill({ status: 503, contentType: "text/plain", body: "unreachable" }));
  await ctx.addInitScript((a) => { try { if (sessionStorage.getItem("__po")) return; sessionStorage.setItem("__po", "1"); localStorage.clear();
    if (a.acct) { localStorage.setItem("gs:account", JSON.stringify(a.acct)); if (a.org) localStorage.setItem(`gs:cm:lastOrg:${a.acct.id}`, a.org); }
    if (a.ap !== "coastal") localStorage.setItem("gs:appearance", a.ap); } catch { /* */ }
    window.__po = { cls: 0 }; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__po.cls += e.value; }).observe({ type: "layout-shift", buffered: true }); } catch { /* */ }
  }, { acct, org: st.org || "", ap });
  const pg = await ctx.newPage(); pg.setDefaultTimeout(8000);
  const inset = INSETS[vk] || null;
  if (inset) { const cdp = await ctx.newCDPSession(pg); await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: inset }); }
  const errs = [];
  pg.on("pageerror", (e) => errs.push({ kind: "page-error", text: String(e.message || e).slice(0, 200) }));
  pg.on("console", (m) => { if (m.type() !== "error") return; const loc = m.location()?.url || ""; if (isConsoleNoise(m.text(), loc, st.expect4xx || !!st.slow)) return; if ((st.fail || st.offline) && /status of 503|ERR_INTERNET_DISCONNECTED|Failed to fetch/.test(m.text())) return; if (st.expect4xx && /WebSocket connection .* (401|403|404)/.test(m.text())) return; /* the outage this state stages */ errs.push({ kind: "console-error", text: (m.text() + " @" + loc.replace(base, "")).slice(0, 220) }); });
  pg.on("dialog", (d) => { errs.push({ kind: "native-dialog", text: d.type() + ": " + d.message().slice(0, 80) }); d.dismiss().catch(() => {}); });
  let actErr = null; const vis = (sel, ms = 12000) => pg.waitForSelector(sel, { state: "visible", timeout: ms }).then(() => true).catch(() => false);
  await pg.goto(base + "/" + fill(st.hash), { waitUntil: "domcontentloaded", timeout: 20000 });
  if (st.admin != null) { // the platform admin password is typed in the app, exactly as the administrator does
    try { await pg.locator(".admin-pw").fill("K", { timeout: 12000 }); await pg.getByRole("button", { name: "Log in" }).click(); await pg.waitForSelector(T("course-data-admin"), { timeout: 12000 });
      if (st.admin) { await pg.evaluate((hh) => { location.hash = "#/admin/" + hh; }, fill(st.admin)); } } catch (e) { actErr = "admin sign-in: " + String(e.message || e).split("\n")[0].slice(0, 120); }
  }
  if (st.act || st.offline) { if (!(await vis(st.preReady || ".cm-content, .pz-tv, .cda-main"))) actErr = actErr || "pre-ready never appeared: " + (st.preReady || "default"); }
  if (st.offline) { await Promise.race([pg.evaluate(() => navigator.serviceWorker && navigator.serviceWorker.ready.then(() => true)).catch(() => {}), sleep(3000)]); await ctx.setOffline(true); await pg.evaluate(() => { location.hash = "#/org/clubhouse"; }); await sleep(1200); await pg.evaluate(() => { location.hash = "#/org/live"; }); }
  if (st.act && !actErr) { try { await st.act(pg); } catch (e) { actErr = String(e.message || e).split("\n")[0].slice(0, 160); } }
  const ready = await vis(st.ready, 15000);
  if (!ready) actErr = actErr || "ready selector never appeared: " + st.ready;
  // settle: no visible spinner / "Loading" left (unless the state IS the loading state)
  if (!st.slow) await pg.waitForFunction(() => { const v = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; }; return ![...document.querySelectorAll(".spin, .gsl")].some(v); }, null, { timeout: 8000 }).catch(() => {});
  await sleep(st.slow ? 1500 : 600);
  return { ctx, pg, errs, actErr, net, inset };
}

const findings = []; const perState = [];
// a text that is mostly a number (a score, a yardage, a count, a time): it must never hide behind an ellipsis
const numeric = (t) => { const s = String(t || "").replace(/\s/g, ""); const d = (s.match(/\d/g) || []).length; return d > 0 && d / s.length >= 0.4; };
const addF = (st, cn, kind, sig, detail) => findings.push({ state: st.id, group: st.group, combo: cn, kind, sig, detail });
async function auditOne(st, combo) {
  const cn = cname(combo); let o;
  if (st.sim && !simOn) { const r = await post(`/api/org/${TEST}/sim`, OWNER, { action: "start", groups: 8, speed: 60 }); simOn = !!r.ok; await sleep(800); }
  try { o = await openState(st, combo); } catch (e) { addF(st, cn, "page-error", "harness", { text: "could not open: " + String(e).slice(0, 160) }); return; }
  const { ctx, pg, errs, actErr, net, inset } = o;
  try {
    if (actErr) addF(st, cn, "flow-step-failed", "act", { text: actErr });
    else if (st.expect) { const why = await st.expect(pg, combo[0]).catch((e) => "expectation threw: " + String(e.message || e).split("\n")[0].slice(0, 140)); if (why) addF(st, cn, "expectation", "expect", { text: why }); }
    const a = await pg.evaluate(inPageAudit, { safe: inset }).catch((e) => ({ error: String(e).slice(0, 200) }));
    const b = await pg.evaluate(opsAudit, { inset, kiosk: !!st.tv, ids: [OWNER.id, VIEWER.id, NEWB.id, org, orgEmpty, ...STAFF.map((x) => x.id)] }).catch((e) => ({ error: String(e).slice(0, 200) }));
    if (process.env.PO_EVAL) console.log(`  eval ${st.id} ${cn}:`, JSON.stringify(await pg.evaluate(process.env.PO_EVAL).catch((e) => String(e).slice(0, 200))));
    const file = `${st.id}__${cn}.png`;
    if (FULL) await pg.screenshot({ path: join(OUT, file), fullPage: false }).catch(() => {});
    if (SHOTDIR) await pg.screenshot({ path: join(SHOTDIR, file), fullPage: false }).catch(() => {});
    if (a.error) addF(st, cn, "page-error", "audit", { text: "audit failed: " + a.error });
    else {
      if (a.overflow) addF(st, cn, "h-overflow", a.overflow.culprits[0] || "page", a.overflow);
      for (const x of a.overlapI) addF(st, cn, "overlap-interactive", x.sig, x);
      for (const x of a.nested || []) addF(st, cn, "nested-action", x.sig, x);
      for (const x of a.overlapT) addF(st, cn, "text-overlap", x.sig, x);
      for (const x of a.clipped) addF(st, cn, "clipped-text", x.sig, x);
      for (const x of a.truncated) addF(st, cn, numeric(x.text) ? "truncated-number" : "truncated", x.sig, x);
      // the shared premium rules (one definition for every area, ux/premium_checks.mjs), beside the operations ones
      for (const x of a.noClose) addF(st, cn, "popup-no-close", x.sig, x);
      for (const x of a.scrim) addF(st, cn, "popup-scrim", x.sig, x);
      for (const x of a.safeArea) addF(st, cn, "safe-area", x.sig, x);
      if (a.deadEnd && !st.tv) addF(st, cn, "dead-end", "screen", a.deadEnd);
      for (const x of a.small) addF(st, cn, "tap-target", x.sig, { ...x, min: Math.min(x.w, x.h) });
      for (const x of a.contrast) addF(st, cn, "low-contrast", x.sig, x);
      for (const x of a.emoji) addF(st, cn, "emoji", x.sig, x);
    }
    if (b.error) addF(st, cn, "page-error", "ops-audit", { text: "ops audit failed: " + b.error });
    else for (const x of b.findings) addF(st, cn, x.kind, x.sig, x);
    for (const e of errs) addF(st, cn, e.kind, e.text.slice(0, 60), e);
    if (net.attempts().length) addF(st, cn, "production-contact", "net", { text: net.attempts().join("; ").slice(0, 200) });
    perState.push({ state: st.id, combo: cn, shot: file, cls: b.cls, inter: b.inter, text: a.textCount });
  } finally { await ctx.close().catch(() => {}); }
}
const jobs = []; for (const st of STATES) for (const c of combosFor(st)) jobs.push([st, c]);
// states that change shared server state (the simulation) run last and alone
jobs.sort((x, y) => Number(!!x[0].sim) - Number(!!y[0].sim));
const CONC = Number(process.env.PO_CONC || 4); let ji = 0; const t0 = Date.now();
await Promise.all(Array.from({ length: CONC }, async () => { while (ji < jobs.length) { const [st, c] = jobs[ji++]; await auditOne(st, c); } }));
console.log(`matrix: ${jobs.length} cells (${STATES.length} states) in ${Math.round((Date.now() - t0) / 1000)} s`);
if (simOn) await post(`/api/org/${TEST}/sim`, OWNER, { action: "stop" });

// ---------------- contact sheets (full mode) ----------------
if (FULL) {
  const sc = await browser.newContext({ viewport: { width: 1900, height: 900 } }); await blockProduction(sc); const sp = await sc.newPage();
  for (const st of STATES) {
    const cells = combosFor(st).map((c) => { const f = join(OUT, `${st.id}__${cname(c)}.png`); const [w, h] = V[c[0]]; return existsSync(f) ? `<figure><img src="data:image/png;base64,${readFileSync(f).toString("base64")}" style="height:${h > w ? 520 : w >= 1280 ? 300 : 240}px"><figcaption>${cname(c)}</figcaption></figure>` : ""; }).join("");
    await sp.setContent(`<html><body style="margin:0;background:#1d1f1e;font:13px system-ui;color:#eee"><h3 style="margin:8px 12px">${st.id} (${st.group})</h3><div style="display:flex;flex-wrap:wrap;gap:8px;padding:0 12px 12px;align-items:flex-start">${cells}</div><style>figure{margin:0}img{display:block;border:1px solid #444}figcaption{padding:2px 0}</style></body></html>`);
    await sp.screenshot({ path: join(OUT, "sheets", `${st.id}.jpg`), type: "jpeg", quality: 70, fullPage: true }).catch(() => {});
  }
  await sc.close();
}
await browser.close(); for (const g of golfers) g.stop(); server.close(); wss.close(); await mf.dispose(); try { rmSync(PERSIST, { recursive: true, force: true }); } catch { /* */ }

// ---------------- results ----------------
// A control under 44 px fails this gate on every viewport, like the other premium rules (it used to be counted in
// the tally only, so the gate could not fail on one).
const FAIL_KINDS = new Set([...P0_KINDS, ...OPS_FAIL_KINDS, "flow-step-failed", "expectation", "native-dialog", "production-contact", "truncated-number", "tap-target"]);
const byKind = {}; for (const f of findings) { const k = `${f.kind}|${f.state}|${f.sig}`; (byKind[k] = byKind[k] || { kind: f.kind, state: f.state, sig: f.sig, combos: [], detail: f.detail }).combos.push(f.combo); }
const grouped = Object.values(byKind).sort((a, b) => Number(FAIL_KINDS.has(b.kind)) - Number(FAIL_KINDS.has(a.kind)) || a.kind.localeCompare(b.kind) || a.state.localeCompare(b.state));
if (FULL || process.env.PO_JSON) writeFileSync(process.env.PO_JSON || join(OUT, "ops_audit_results.json"), JSON.stringify({ at: new Date().toISOString(), mode: FULL ? "full" : "gate", seed: seedLog, cells: perState, findings: grouped }, null, 1));
const tally = {}; for (const g of grouped) tally[g.kind] = (tally[g.kind] || 0) + 1;
console.log("findings (grouped by state + element):", JSON.stringify(tally));
// One assertion per (state x combo) x failing rule, so a regression names its screen, viewport and theme.
for (const [st, c] of jobs) { const cn = cname(c);
  for (const k of FAIL_KINDS) { const hit = findings.filter((f) => f.state === st.id && f.combo === cn && f.kind === k);
    ok(!hit.length, `${st.id} ${cn} ${k}: ${hit.length ? hit[0].sig + " " + JSON.stringify(hit[0].detail).slice(0, 220) : ""}`); } }
ok(perState.length === jobs.length, `every cell was opened and audited (${perState.length}/${jobs.length})`);
console.log(`\nPremium operations audit (${FULL ? "full" : "gate"}): ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
