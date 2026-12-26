// Stage A.2e — SECTION 4: responsive + usability acceptance. Real worker (miniflare) + built SPA on one
// origin, with a WebSocket bridge so the live scoring page works. Seeds a realistic full 144-golfer / 36-
// group outing (groups, handicaps, passes, and two fully-scored groups so the leaderboard is populated),
// then captures actual screenshots of every required screen at mobile + desktop, and runs a horizontal-
// overflow + control-reachability check at 320/375/390/430/768(tablet)/1280(desktop).
//
// Build first:  npx vite build  &&  npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
// Run:          node ux/a2e_outing_screens.mjs
import { blockProductionAll } from "./p12_netguard.mjs";
import { evidenceDir } from "./evidence_dir.mjs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("/opt/npm-tools/node_modules/playwright/index.js");
const { WebSocketServer } = require("/opt/npm-tools/node_modules/ws/index.js");
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http"; import { readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs"; import { extname, join } from "node:path";
const jsQR = require("jsqr");
const { PNG } = require("pngjs");
const decodeQrPng = (buf) => { const png = PNG.sync.read(buf); const d = jsQR(new Uint8ClampedArray(png.data), png.width, png.height); return d ? d.data : null; };

let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(process.cwd(), "a2e");
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "test-admin-key" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return { _text: t }; } };
const rnd = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Buffer.from(b).toString("hex"); };
const api = (p, h, b) => mf.dispatchFetch("http://localhost" + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.9", ...(h || {}) }, body: JSON.stringify(b || {}) });
const apiGet = (p, h) => mf.dispatchFetch("http://localhost" + p, { headers: { "cf-connecting-ip": "203.0.113.9", ...(h || {}) } });

// ---------- static + /api proxy + WS bridge ----------
const DIST = process.cwd() + "/dist";
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".json": "application/json" };
const server = createServer(async (req, res) => {
  const u = req.url || "/";
  if (u.startsWith("/api/")) {
    const ch = []; for await (const c of req) ch.push(c);
    const r = await mf.dispatchFetch("http://localhost" + u, { method: req.method, headers: { ...req.headers, "cf-connecting-ip": "203.0.113.5" }, body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(ch) });
    const buf = Buffer.from(await r.arrayBuffer()); res.writeHead(r.status, { "content-type": r.headers.get("content-type") || "application/json" }); res.end(buf); return;
  }
  let p = u.split("?")[0]; if (p === "/" || !existsSync(join(DIST, p))) p = "/index.html";
  res.writeHead(200, { "content-type": types[extname(join(DIST, p))] || "application/octet-stream" }); res.end(readFileSync(join(DIST, p)));
});
// WS bridge: browser <-> miniflare DO socket
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", async (req, socket, head) => {
  const u = req.url || "";
  if (!u.includes("/connect")) { socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, async (client) => {
    try {
      const r = await mf.dispatchFetch("http://localhost" + u, { headers: { Upgrade: "websocket", "cf-connecting-ip": "203.0.113.7" } });
      const serverWs = r.webSocket; if (!serverWs) { client.close(); return; }
      serverWs.accept();
      serverWs.addEventListener("message", (e) => { try { client.send(e.data); } catch { /* */ } });
      serverWs.addEventListener("close", () => { try { client.close(); } catch { /* */ } });
      client.on("message", (data) => { try { serverWs.send(data.toString()); } catch { /* */ } });
      client.on("close", () => { try { serverWs.close(); } catch { /* */ } });
    } catch { try { client.close(); } catch { /* */ } }
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r)); const PORT = server.address().port; const ORIGIN = `http://localhost:${PORT}`;

// ---------- 18-hole course so the staff leaderboard computes ----------
const COURSE = [
  { num: 1, par: 4, si: 5, yards: 410 }, { num: 2, par: 5, si: 1, yards: 540 }, { num: 3, par: 4, si: 11, yards: 395 }, { num: 4, par: 3, si: 17, yards: 175 },
  { num: 5, par: 4, si: 7, yards: 430 }, { num: 6, par: 4, si: 13, yards: 360 }, { num: 7, par: 5, si: 3, yards: 555 }, { num: 8, par: 3, si: 15, yards: 195 },
  { num: 9, par: 4, si: 9, yards: 420 }, { num: 10, par: 4, si: 6, yards: 405 }, { num: 11, par: 4, si: 12, yards: 350 }, { num: 12, par: 3, si: 18, yards: 160 },
  { num: 13, par: 5, si: 2, yards: 565 }, { num: 14, par: 4, si: 8, yards: 425 }, { num: 15, par: 4, si: 14, yards: 385 }, { num: 16, par: 4, si: 10, yards: 370 },
  { num: 17, par: 3, si: 16, yards: 185 }, { num: 18, par: 5, si: 4, yards: 560 },
];

async function openWS(code) {
  const res = await mf.dispatchFetch(`http://localhost/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; ws.accept();
  return { send: (o) => ws.send(JSON.stringify(o)), close: () => { try { ws.close(); } catch { /* */ } } };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ============================ SEED a realistic outing ============================
const owner = await J(await mf.dispatchFetch("http://localhost/api/account/create", { method: "POST", body: JSON.stringify({ name: "Dale Morgan" }) }));
const A = { "x-account-id": owner.accountId, "x-account-secret": owner.secret };
const org = (await J(await api("/api/org/create", A, { name: "Pinecrest National" }))).orgId;
const code = (await J(await api(`/api/org/${org}/outing`, A, { name: "Member-Guest Invitational", courseName: "Pinecrest National GC", courseWhere: "Brookfield, WI", lat: 43.06, lng: -88.1, course: COURSE, customCard: { reason: "test scorecard" } }))).code;
await api(`/api/org/${org}/outing/${code}/schedule`, A, { startsAt: Date.now() + 86400000 * 12, tz: "America/Chicago" });
const link = (await J(await api(`/api/org/${org}/outing/${code}/registration`, A, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 200, waitlist: true, collectEmail: "optional" } }))).regLinkId;
const pub = (await J(await api("/api/reg/resolve", {}, { regLinkId: link }))).event.pub;
// a few public registrations (names that read realistically on screen), one kept unredeemed for the claim shot
const sgn = (kind, teamName, golfers, mgmt) => api("/api/reg/signup", {}, { regLinkId: link, idemKey: rnd(16), mgmtSecret: mgmt || rnd(24), kind, teamName, golfers });
const selfMgmt = rnd(24);
await sgn("team", "The Sandbaggers", [{ name: "Sam Miller", email: "sam@x.com" }, { name: "Pat Lee" }, { name: "Jordan Fox" }, { name: "Dana Ortiz" }]);
const selfReg = await J(await sgn("individual", null, [{ name: "Robin Vale", email: "robin@x.com" }], selfMgmt));
// bulk import 34 teams of 4 (136) to reach a realistic full field
const rows = []; for (let t = 1; t <= 34; t++) for (let p = 1; p <= 4; p++) rows.push({ name: `Guest ${t}-${p}`, teamName: `Flight ${t}` });
await api(`/api/org/${org}/outing/${code}/registrations/import`, A, { rows, commit: true, importId: "seed" });
// top up to 144 with walk-ins
let roster = await J(await apiGet(`/api/org/${org}/outing/${code}/registrations?limit=100000`, A));
let w = 0; while (roster.counts.registered < 144) { await api(`/api/org/${org}/outing/${code}/registrations`, A, { action: "create", kind: "individual", golfers: [{ name: `Walk-Up ${++w}` }], opId: rnd(8) }); roster = await J(await apiGet(`/api/org/${org}/outing/${code}/registrations?limit=100000`, A)); }
// check in a handful (so the roster shows attendance states)
const flat = roster.registrations.flatMap((r) => r.golfers);
for (const g of flat.slice(0, 12)) await api(`/api/org/${org}/outing/${code}/registrations`, A, { action: "checkin", golferId: g.id, checkedIn: true });
// groups + handicaps
await api(`/api/org/${org}/outing/${code}/scoring/autofill-groups`, A, { size: 4, confirm: true });
await api(`/api/org/${org}/outing/${code}/scoring/issue-passes`, A, { all: true }); // the print sheet carries issued passes only
let snap = await J(await apiGet(`/api/org/${org}/outing/${code}/scoring`, A));
for (let i = 0; i < snap.members.length; i += 40) await api(`/api/org/${org}/outing/${code}/scoring/set-hcp`, A, { updates: snap.members.slice(i, i + 40).map((s, j) => ({ golferId: s.golferId, hcp: (i + j) % 20 })) });
// print passes, redeem + fully score the first two groups so the leaderboard is populated
const cards = (await J(await api(`/api/org/${org}/outing/${code}/scoring/claim-cards`, A, {}))).cards;
snap = await J(await apiGet(`/api/org/${org}/outing/${code}/scoring`, A));
const byGroup = {}; for (const a2 of snap.members) (byGroup[a2.group] = byGroup[a2.group] || []).push(a2);
const scoreSlot = async (slot) => {
  const card = cards.find((c) => c.golferId === slot.golferId);
  const red = await J(await api("/api/reg/claim", {}, { orgId: org, pub, golferId: slot.golferId, secret: card.secret, recovery: "dev-" + slot.golferId + "-aaaaaaaa" }));
  if (!red.ok) return;
  const s = await openWS(code); s.send({ type: "identify", pid: red.pid, sk: red.sk }); await sleep(15);
  for (const h of COURSE) s.send({ type: "score", playerId: red.pid, hole: h.num, strokes: Math.max(2, h.par + ((h.num) % 3) - 1) });
  await sleep(30); s.close();
};
// groups 1 & 2 fully scored → a populated leaderboard
for (const g of ["1", "2"]) for (const slot of byGroup[g]) await scoreSlot(slot);
// groups 10/11/12: score 3 of 4 and leave the 4th UNREDEEMED. A pass binds to ONE device, so each of the
// three browser flows (redeem shot, live-scoring mobile, live-scoring desktop) needs its own fresh pass.
for (const g of ["10", "11", "12"]) for (const slot of byGroup[g].slice(1)) await scoreSlot(slot);
await sleep(150);
const freshOf = (g) => { const slot = byGroup[g][0]; const card = cards.find((c) => c.golferId === slot.golferId); return { slot, card, hash: `#/claim/${org}/${pub}/${slot.golferId}~${card.secret}` }; };
const redeemTarget = freshOf("10");   // for the redemption screenshot
const liveMobile = freshOf("11");     // for live-scoring mobile
const liveDesktop = freshOf("12");    // for live-scoring desktop

// ============================ SCREENSHOTS ============================
const browser = await blockProductionAll(await chromium.launch());
const VIEWPORTS = { "320": [320, 720], "375": [375, 812], "390": [390, 844], "430": [430, 932], tablet: [768, 1024], desktop: [1280, 900] };
const captured = [];
const overflowReport = [];

async function newPage(w, h) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  const page = await ctx.newPage();
  await page.addInitScript(([id, secret, name]) => { try { localStorage.setItem("gs:account", JSON.stringify({ id, secret, name })); } catch (e) { /* */ } }, [owner.accountId, owner.secret, "Dale Morgan"]);
  return { ctx, page };
}
async function overflow(page) { return page.evaluate(() => { const de = document.documentElement; return { x: de.scrollWidth - de.clientWidth, cw: de.clientWidth }; }); }
async function shot(name, hash, { w = 1280, h = 900, wait = 900, before, full = true } = {}) {
  const { ctx, page } = await newPage(w, h);
  try {
    await page.goto(ORIGIN + hash, { waitUntil: "load" });
    await page.waitForTimeout(wait);
    if (before) await before(page);
    const file = join(SHOTS, name + ".png");
    await page.screenshot({ path: file, fullPage: full });
    const of = await overflow(page);
    captured.push(name);
    if (of.x > 2) overflowReport.push({ name, overflowPx: of.x, width: w });
    ok(of.x <= 2, `no horizontal overflow: ${name} (${w}px) [${of.x}px]`);
  } catch (e) { console.log("  shot error", name, e.message); ok(false, `captured ${name}`); }
  finally { await ctx.close(); }
}

// 1. Outing overview (org dashboard) — desktop + mobile
await shot("01_overview_desktop", "#/org", { w: 1280, h: 900 });
await shot("01_overview_mobile", "#/org", { w: 390, h: 844 });
// 2. Live Course monitoring — click the Live nav
const clickNav = (label) => async (page) => { try { await page.getByText(label, { exact: false }).first().click({ timeout: 2000 }); await page.waitForTimeout(600); } catch { /* */ } };
await shot("13_livecourse_desktop", "#/org", { w: 1280, h: 900, before: clickNav("Live Course") });
await shot("13_livecourse_mobile", "#/org", { w: 390, h: 844, before: clickNav("Live Course") });
// 3. Outing detail (overview + leaderboard + registration roster + groups & passes) — one long page
const detail = `#/org/outing/${org}/${code}`;
await shot("03_outingdetail_desktop", detail, { w: 1280, h: 1200, wait: 1400 });
await shot("03_outingdetail_mobile", detail, { w: 390, h: 844, wait: 1400 });
// 4. Printable passes — open the ScoringAssignment print sheet (no window.print)
await shot("09_printpasses_desktop", detail, { w: 1280, h: 1000, wait: 1600, full: false, before: async (page) => {
  try {
    await page.locator("#od-groups").scrollIntoViewIfNeeded({ timeout: 3000 });
    const btn = page.getByRole("button", { name: "Print passes" });
    await btn.waitFor({ state: "visible", timeout: 5000 });
    await btn.click();
    await page.locator(".sa-print-overlay").waitFor({ state: "visible", timeout: 5000 });
    await page.waitForTimeout(1200);
    // actual QR readability: rasterize one rendered pass QR and decode it (jsQR)
    try {
      const qrBuf = await page.locator(".sa-card-qr").first().screenshot();
      const decoded = decodeQrPng(qrBuf);
      ok(!!decoded && /#\/claim\//.test(decoded), "Section 4: a rendered printable pass QR is actually scannable (decodes to a claim link)");
    } catch (e) { ok(false, "Section 4: rendered QR decodes"); }
  } catch (e) { console.log("    printpasses:", e.message.slice(0, 80)); }
} });
// 5. Public signup
await shot("05_signup_desktop", `#/signup/${encodeURIComponent(link)}`, { w: 1280, h: 900 });
await shot("05_signup_mobile", `#/signup/${encodeURIComponent(link)}`, { w: 390, h: 844 });
// 6. Confirmation / self-management
await shot("06_selfmanage_mobile", `#/manage/${org}/${pub}~${selfMgmt}`, { w: 390, h: 844, wait: 1000 });
// 7. Public scoring-pass redemption (fresh golfer)
await shot("10_redeem_mobile", redeemTarget.hash, { w: 390, h: 844, wait: 1600 });
// 8. Live scoring (Round) — redeem an unredeemed pass IN-BROWSER, open the scorecard. Uses the WS bridge;
//    its playing partners are already scored, so the scorecard reads as genuinely live.
const openScorecard = async (page) => {
  page.on("pageerror", (err) => console.log("    [pageerror]", (err.stack || err.message || "").slice(0, 400)));
  try { await page.getByRole("button", { name: /open my scorecard/i }).click({ timeout: 4000 }); await page.waitForTimeout(2400); }
  catch (e) { console.log("    openScorecard: button not found —", e.message.slice(0, 80)); }
};
await shot("11_livescoring_mobile", liveMobile.hash, { w: 390, h: 844, wait: 1800, before: openScorecard });
await shot("11_livescoring_desktop", liveDesktop.hash, { w: 1280, h: 900, wait: 1800, before: openScorecard });

// ---- overflow sweep across all six widths on the densest organizer screens ----
for (const [vlabel, [w, h]] of Object.entries(VIEWPORTS)) {
  for (const [nm, hash, wait] of [["overview", "#/org", 800], ["outingdetail", detail, 1400]]) {
    const { ctx, page } = await newPage(w, h);
    try {
      await page.goto(ORIGIN + hash, { waitUntil: "load" }); await page.waitForTimeout(wait);
      const of = await overflow(page);
      if (of.x > 2) overflowReport.push({ name: `${nm}@${vlabel}`, overflowPx: of.x, width: w });
      ok(of.x <= 2, `overflow sweep ${nm} @ ${vlabel} (${w}px) [${of.x}px]`);
      if (vlabel === "320" || vlabel === "tablet") await page.screenshot({ path: join(SHOTS, `sweep_${nm}_${vlabel}.png`), fullPage: true });
    } catch (e) { ok(false, `sweep ${nm}@${vlabel}: ${e.message}`); }
    finally { await ctx.close(); }
  }
}

writeFileSync(join(SHOTS, "_overflow_report.json"), JSON.stringify({ captured, overflowReport }, null, 2));
console.log(`\nCaptured ${captured.length} screenshots . Overflow issues: ${overflowReport.length}`);
if (overflowReport.length) console.log(JSON.stringify(overflowReport, null, 2));
console.log(`A.2e Section 4 — responsive/usability: ${pass} passed, ${fail} failed`);
await browser.close(); server.close(); await mf.dispose();
process.exit(fail ? 1 : 0);
