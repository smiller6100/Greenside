// Integrity 3 — gate delivery lifecycle (pending vs confirmed) on the organizer Manage screen; see the block comment below.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
import { evidenceDir } from "./evidence_dir.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.TN_PORT), DO = (c) => ({ className: c, useSQLite: true });
const EVID = evidenceDir(ROOT, "integrity3"); const SHOT = process.env.SHOTS !== "0"; if (SHOT) mkdirSync(EVID, { recursive: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1", TOUR_RETRY_MS: "600000" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;

const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
const WANAKI = { id: "wanaki1", name: "Wanaki Golf Course", where: "Menomonee Falls, WI", lat: 43.17, lng: -88.17,
  holes: PARS.map((par, i) => ({ num: i + 1, par, si: SI[i] })),
  tees: [{ name: "White", rating: 70.1, slope: 124, holes: PARS.map(() => ({ yards: 350 })).map((h, i) => ({ num: i + 1, ...h })) },
         { name: "Blue", rating: 72.3, slope: 131, holes: PARS.map((_, i) => ({ num: i + 1, yards: 380 })) }], defaultTee: "White" };
// a second course for round 2 of the two-round event (per-round course snapshot)
const CEDAR = { id: "cedar1", name: "Cedar Ridge Golf Club", where: "Cedarburg, WI", lat: 43.3, lng: -87.98,
  holes: PARS.map((par, i) => ({ num: i + 1, par, si: SI[(i + 9) % 18] })),
  tees: [{ name: "Gold", rating: 71.4, slope: 128, holes: PARS.map((_, i) => ({ num: i + 1, yards: 370 })) }], defaultTee: "Gold" };
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".webmanifest": "application/manifest+json", ".ico": "image/x-icon" };
let ipn = 0;
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
    if (u.pathname === "/api/courses/search") { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ courses: [WANAKI, CEDAR].filter((c) => (u.searchParams.get("q") || "").length >= 3 && c.name.toLowerCase().includes((u.searchParams.get("q") || "").toLowerCase())).map((c) => ({ id: c.id, name: c.name, where: c.where, lat: c.lat, lng: c.lng })) })); return; }
    if (u.pathname === "/api/courses/wanaki1" || u.pathname === "/api/courses/cedar1") { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(u.pathname.endsWith("cedar1") ? CEDAR : WANAKI)); return; }
    if (u.pathname.startsWith("/api")) {
      const c = []; for await (const x of req) c.push(x);
      const headers = { ...req.headers, "cf-connecting-ip": `203.0.113.${(++ipn) % 250 + 1}` }; // spread per-IP limits across the many test devices
      const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) });
      res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return;
    }
    let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
    res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p));
  } catch (e) { res.statusCode = 500; res.end(String(e)); }
});
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => { wss.handleUpgrade(req, socket, head, async (client) => { const early = []; let mws = null; client.on("message", (d) => { const s = typeof d === "string" ? d : d.toString(); if (mws) { try { mws.send(s); } catch {} } else early.push(s); }); try { const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade" } }); mws = r.webSocket; if (!mws) { client.close(); return; } mws.accept(); mws.addEventListener("message", (e) => { try { client.send(e.data); } catch {} }); for (const s of early.splice(0)) { try { mws.send(s); } catch {} } client.on("close", () => { try { mws.close(); } catch {} }); } catch { try { client.close(); } catch {} } }); });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const auth = (a) => (a ? { "x-account-id": a.accountId, "x-account-secret": a.secret } : {});
const api = async (p, a, body, headers = {}) => { const r = await mf.dispatchFetch(base + p, body ? { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${(++ipn) % 250 + 1}`, ...auth(a), ...headers }, body: JSON.stringify(body) } : { headers: { "cf-connecting-ip": `198.51.100.${(++ipn) % 250 + 1}`, ...auth(a), ...headers } }); return { s: r.status, ...(await r.json().catch(() => ({}))) }; };
const rnd = (n = 10) => Math.random().toString(36).slice(2, 2 + n);

// Real socket scoring (the same protocol the Round screen uses).
async function scorer(code, pid, sk) {
  const ws = (await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; const inbox = [];
  ws.accept(); ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch {} });
  const waitFor = async (pred, ms = 1500) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const hit = inbox.find(pred); if (hit) return hit; await sleep(10); } return null; };
  await sleep(20); ws.send(JSON.stringify({ type: "identify", pid, sk, rid: 1 })); await waitFor((m) => m.type === "identified");
  const score = async (player, hole, value) => { const op = { opId: "op_" + rnd(12), kind: "score", player, hole, value, scorer: "dev", seq: 1, basis: 0 }; ws.send(JSON.stringify({ type: "op", op })); return waitFor((m) => (m.type === "opAck" || m.type === "opConflict") && m.opId === op.opId); };
  return { score, close: () => { try { ws.close(); } catch {} } };
}
// gross relative to par per hole, deterministic
const cardFor = (offsets) => PARS.map((p, i) => p + (offsets[i % offsets.length] || 0));

const signup = async (u, name) => { const d = await api("/api/account/signup", null, { username: u, password: "secret123", name }); return d; };
const shot = async (pg, name, full = true) => { if (SHOT) await pg.screenshot({ path: join(EVID, name + ".png"), fullPage: full }); };
const CONTRAST = (root) => {
  const parse = (c) => { const m = (c.match(/[\d.]+/g) || [0, 0, 0]).map(Number); if (/^color\(srgb/.test(c)) return { r: m[0] * 255, g: m[1] * 255, b: m[2] * 255, a: m[3] == null ? 1 : m[3] }; return { r: m[0], g: m[1], b: m[2], a: m[3] == null ? 1 : m[3] }; };
  const over = (f, b) => { const a = f.a + b.a * (1 - f.a); const mix = (x, y) => (x * f.a + y * b.a * (1 - f.a)) / (a || 1); return { r: mix(f.r, b.r), g: mix(f.g, b.g), b: mix(f.b, b.b), a }; };
  const chan = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const lum = (c) => 0.2126 * chan(c.r) + 0.7152 * chan(c.g) + 0.0722 * chan(c.b);
  const gradTop = (bgi) => { const m = bgi.match(/(rgba?\([^)]+\)|color\(srgb[^)]+\)|#[0-9a-f]{3,8})/i); return m ? parse(m[1].startsWith("#") ? (() => { const h = m[1].slice(1); const n = h.length === 3 ? h.split("").map((x) => x + x).join("") : h; return `rgb(${parseInt(n.slice(0, 2), 16)},${parseInt(n.slice(2, 4), 16)},${parseInt(n.slice(4, 6), 16)})`; })() : m[1]) : null; };
  const effBg = (el) => { const layers = []; let n = el; while (n) { const cs = getComputedStyle(n); let p = parse(cs.backgroundColor); if (p.a === 0 && cs.backgroundImage && cs.backgroundImage !== "none") { const g = gradTop(cs.backgroundImage); if (g) p = g; } if (p.a > 0) layers.push(p); n = n.parentElement; } let b = { r: 0, g: 0, b: 0, a: 1 }; for (let i = layers.length - 1; i >= 0; i--) b = over(layers[i], b); return b; };
  const ratio = (el) => { const fg = parse(getComputedStyle(el).color); const bg = effBg(el); const f = over(fg, bg); const L1 = lum(f), L2 = lum(bg); return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05); };
  const bad = []; let n = 0;
  document.querySelectorAll(root + " *").forEach((el) => {
    if (!(el instanceof HTMLElement) || el.closest("svg")) return;
    const direct = [...el.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
    if (!direct || !el.offsetParent) return;
    const cs = getComputedStyle(el); if (el.closest("button:disabled")) return;
    if (parseFloat(cs.fontSize) >= 24) return;
    if (el.closest(".scard")) return; // the shared Scorecard has its own contrast gate
    n++; const r = ratio(el); if (r < 4.5) bad.push(`${el.className || el.tagName}:"${el.textContent.trim().slice(0, 18)}" ${r.toFixed(2)}`);
  });
  return { n, bad };
};


// Integrity 3 — running-app evidence for the gate-delivery lifecycle on the organizer's Manage screen:
// a WD whose delivery to round 2 failed shows "change pending" (with the lease bound and Retry now); after the
// round is reachable again, Retry now confirms it and Manage shows "confirmed". 390x844, Signature + Daylight +
// Battery contrast on the new rows. Retry alarm pushed out (TOUR_RETRY_MS) so the pending state holds still.
// Run from greenside/: npx vite build && npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node ux/integrity3_gate_shots.mjs
console.log("Integrity 3 gate lifecycle (running app)");
const SAM = await signup("i3sam", "Sam Host");
const ORG = (await api("/api/org/create", SAM, { name: "Riverside Golf Club" })).orgId;
const G = []; for (const [u, n] of [["i3ava", "Ava Reed"], ["i3ben", "Ben Cole"], ["i3cal", "Cal Diaz"]]) G.push(await signup(u, n));
const COURSE = { customCard: { reason: "test scorecard" }, id: "wanaki1", name: "Wanaki Golf Course", where: "Menomonee Falls, WI", teeName: "Blue", layout: "18", holeNums: PARS.map((_, i) => i + 1), pars: PARS, si: SI, yards: PARS.map(() => 380), rating: 72.3, slope: 131 };
const startsAt = Date.now() + 3600000;
const cr = await api(`/api/org/${ORG}/tournament`, SAM, { cfg: { name: "Club Championship", startsAt, course: COURSE, format: "gross", rounds: 2, laterRounds: [{ startsAt: startsAt + 86400000, course: COURSE }], checkin: "off", groupSize: 3 } });
const CODE = cr.code; const adm = (b) => api(`/api/org/${ORG}/tournament/${CODE}/admin`, SAM, b);
await adm({ action: "publish" });
const pids = []; for (const a of G) pids.push((await api(`/api/tournament/${CODE}/register`, a, { name: a.name, hcpIndex: 8 })).pid);
await adm({ action: "drawGroups" }); await adm({ action: "start" });
for (let i = 0; i < 3; i++) { const p = await api(`/api/tournament/${CODE}/play`, G[i], {}); const s = await scorer(CODE, pids[i], p.sk); for (let h = 1; h <= 18; h++) await s.score(pids[i], h, PARS[h - 1] + (i === 2 && h < 3 ? 1 : 0)); s.close(); }
ok((await adm({ action: "completeRound" })).ok, "round 1 complete");
ok((await adm({ action: "startRound" })).projection === "delivered", "round 2 live (projection confirmed)");
await adm({ action: "__failChild", n: 2, on: true, mode: "before" });
const wd = await adm({ action: "status", pid: pids[2], status: "wd", reason: "Injury" });
ok(wd.ok && wd.gate?.pending?.includes(2), "WD committed; delivery to round 2 pending");

const browser = await blockProductionAll(await chromium.launch());
for (const ap of ["coastal", "apex", "lowpower"]) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|services\.arcgis|\/api\/holemap|\/api\/weather/, (r) => r.abort());
  await ctx.addInitScript(([a, apx]) => { if (!sessionStorage.getItem("__init")) { sessionStorage.setItem("__init", "1"); localStorage.setItem("gs:account", JSON.stringify(a)); localStorage.setItem("gs:appearance", apx); } }, [{ id: SAM.accountId, secret: SAM.secret, name: SAM.name, username: SAM.username }, ap]);
  const pg = await ctx.newPage(); pg.setDefaultTimeout(9000); const errs = []; pg.on("pageerror", (e) => errs.push(String(e)));
  await pg.goto(`${base}/#/t/${CODE}?cm=${ORG}`, { waitUntil: "domcontentloaded" });
  await pg.getByRole("tab", { name: "Manage" }).click();
  await pg.waitForSelector(".tn-gate.pending");
  const txt = await pg.locator(".tn-gate.pending").innerText();
  ok(/Round 2: change pending/.test(txt) && /at the latest/.test(txt) && /Retry now/.test(txt), `${ap}: Manage shows the pending change with its time bound and Retry now`);
  const c1 = await pg.evaluate(CONTRAST, ".tn-step-card");
  ok(c1.bad.length === 0, `${ap}: step card text >= 4.5:1 while pending (${c1.n} checked) ${c1.bad.join(" | ")}`);
  ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${ap}: no sideways scroll`);
  if (ap === "coastal") {
    await pg.locator(".tn-step-card").scrollIntoViewIfNeeded();
    await shot(pg, "gate_pending_390_signature", false);
    await adm({ action: "__failChild", n: 2, on: false });
    await pg.locator(".tn-gate.pending").getByRole("button", { name: /Retry now/ }).click();
    await pg.waitForSelector(".tn-gate.done");
    ok(/Round 2 confirmed the latest change/.test(await pg.locator(".tn-gate.done").innerText()) && await pg.locator(".tn-gate.pending").count() === 0, "after Retry now Manage shows the change confirmed (pending row gone)");
    const c2 = await pg.evaluate(CONTRAST, ".tn-step-card");
    ok(c2.bad.length === 0, `confirmed row contrast ${c2.bad.join(" | ")}`);
    await shot(pg, "gate_confirmed_390_signature", false);
    await adm({ action: "__failChild", n: 2, on: true, mode: "before" });
    await adm({ action: "status", pid: pids[2], status: "active", reason: "Returned" }); // pending again for the other appearances
  }
  ok(errs.length === 0, `${ap}: no page errors ${errs.join(" | ")}`);
  await ctx.close();
}
await browser.close(); server.close(); await mf.dispose();
console.log(`\n${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
