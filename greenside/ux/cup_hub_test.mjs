// Workstream B — Ryder Cup HUB, running app. Drives the REAL built SPA against the REAL worker (miniflare)
// with real accounts and a realistic 3-day Cup (Four-Ball, Foursomes, Singles, Scramble):
//   * returning golfer (signed in) lands on the hub: team, active match, opponent, status, ONE next action
//     ("Resume your match vs Cal — 2 UP thru 7"), confirmed vs projected clearly distinguished
//   * one tap from the hub opens the live match; back returns to the hub
//   * the account seat is bound through the authenticated route (credential stored after persistence)
//   * session strip switches sessions; four-ball / foursomes / scramble match states render
//   * Teams + You tabs; commissioner setup progress, Start session, Finalize, audited correction
//   * Cup completion: clinched banner + one-shot celebration (once; quiet with reduced motion; none in Battery)
//   * phone 390 / tablet 820 / desktop 1280; Signature / Daylight / Battery; no horizontal overflow;
//     rendered small-text contrast >= 4.5:1
// Screenshots -> docs/review/cup/ (deviceScaleFactor 1, JPEG). Needs: npx vite build + worker_bundle.mjs.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { evidenceDir } from "./evidence_dir.mjs";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "cup"); mkdirSync(SHOTS, { recursive: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => {
  wss.handleUpgrade(req, socket, head, async (client) => {
    const early = []; let mws = null;
    client.on("message", (data) => { const s = typeof data === "string" ? data : data.toString(); if (mws) { try { mws.send(s); } catch {} } else early.push(s); });
    try {
      const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": "203.0.113.9" } });
      mws = r.webSocket; if (!mws) { client.close(); return; }
      mws.accept();
      mws.addEventListener("message", (e) => { try { client.send(e.data); } catch {} });
      mws.addEventListener("close", () => { try { client.close(); } catch {} });
      for (const s of early.splice(0)) { try { mws.send(s); } catch {} }
      client.on("close", () => { try { mws.close(); } catch {} });
    } catch { try { client.close(); } catch {} }
  });
});
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return {}; } };
let ip = 20;
const api = (p, b, h = {}) => mf.dispatchFetch(base + p, { method: b ? "POST" : "GET", headers: { "content-type": "application/json", "cf-connecting-ip": `203.0.113.${ip++}`, ...h }, body: b ? JSON.stringify(b) : undefined });
const signup = async (username, name) => J(await api("/api/account/signup", { username, password: "secret123", name }));
async function sock(code) {
  const r = await mf.dispatchFetch(`${base}/api/cup/${code}`, { headers: { Upgrade: "websocket" } });
  const ws = r.webSocket; ws.accept(); const msgs = [];
  ws.addEventListener("message", (e) => { try { msgs.push(JSON.parse(e.data)); } catch {} });
  return { ws, msgs, send: (o) => ws.send(JSON.stringify(o)) };
}
const cupState = async (code) => J(await api(`/api/cup/${code}`));

// ---------------- seed a realistic Cup ----------------
const SI = [7, 3, 11, 1, 15, 5, 17, 13, 9, 8, 4, 12, 2, 16, 6, 18, 14, 10];
const PAR = [4, 5, 4, 3, 4, 4, 5, 3, 4, 4, 4, 5, 3, 4, 4, 3, 5, 4];
const COURSE = { customCard: { reason: "test scorecard" }, name: "Pine Ridge GC", where: "Asheville, NC", catalogCourseId: "pr1", holes: PAR.map((par, i) => ({ num: i + 1, par, si: SI[i], yards: par === 3 ? 170 : par === 5 ? 540 : 410 })) };
const jane = await signup("janehub", "Jane Whitfield");
const dana = await signup("danahub", "Dana Commish");
ok(jane.ok && dana.ok, "setup: real accounts");
const cup = await J(await api("/api/cup/create", { name: "Blue Ridge Cup", method: "gross", teams: { A: { name: "Eagles", color: "#15392a" }, B: { name: "Hawks", color: "#9a2b2b" } }, course: COURSE }, { "x-account-id": dana.accountId, "x-account-secret": dana.secret })); // P10-A: Dana (signed in on the commissioner screens) creates and commissions it
const C = cup.code, ADM = cup.adminToken;
const adm = await sock(C);
const A = (o) => adm.send({ ...o, token: ADM });
A({ type: "rosterAdd", reqId: "seed", players: [
  { name: "Jane Whitfield", acctId: jane.accountId, hcp: 9, team: "A" }, { name: "Ann Able", hcp: 4, team: "A" }, { name: "Ben Bright", hcp: 12, team: "A" }, { name: "Dan Doyle", hcp: 7, team: "A" },
  { name: "Cal Carter", hcp: 6, team: "B" }, { name: "Dee Dalton", hcp: 10, team: "B" }, { name: "Eve Ellis", hcp: 3, team: "B" }, { name: "Fay Fischer", hcp: 15, team: "B" },
] });
await sleep(400);
let st = await cupState(C);
const id = (first) => st.roster.find((p) => p.name.startsWith(first)).id;
const JANE = "acct_" + jane.accountId;
ok(st.roster.length === 8 && st.roster.some((p) => p.id === JANE), "seed: 8 golfers incl. Jane's account seat");
for (const [name, format] of [["Friday Four-Ball", "fourball"], ["Saturday Foursomes", "foursomes"], ["Sunday Singles", "singles"], ["Sunday Scramble", "scramble"]]) { A({ type: "sessionAdd", name, format }); await sleep(60); }
await sleep(200); st = await cupState(C);
const S = Object.fromEntries(st.sessions.map((s) => [s.format, s.id]));
const pair = [
  [S.fourball, [JANE, id("Ann")], [id("Cal"), id("Dee")]], [S.fourball, [id("Ben"), id("Dan")], [id("Eve"), id("Fay")]],
  [S.foursomes, [JANE, id("Ben")], [id("Cal"), id("Eve")]], [S.foursomes, [id("Ann"), id("Dan")], [id("Dee"), id("Fay")]],
  [S.singles, [JANE], [id("Cal")]], [S.singles, [id("Ann")], [id("Dee")]], [S.singles, [id("Ben")], [id("Eve")]], [S.singles, [id("Dan")], [id("Fay")]],
  [S.scramble, [id("Ann"), id("Ben")], [id("Dee"), id("Eve")]],
];
for (const [sessionId, sideA, sideB] of pair) { A({ type: "matchAdd", sessionId, sideA, sideB }); await sleep(50); }
await sleep(300); st = await cupState(C);
ok(st.matches.length === 9, "seed: 9 pairings across 4 sessions");
const M = st.matches;
// play holes by result string: A = Eagles win hole, B = Hawks, H = halve
const play = (mt, res) => {
  const team = mt.format === "foursomes" || mt.format === "scramble";
  [...res].forEach((r, h) => {
    const a = r === "A" ? 3 : 4, b = r === "B" ? 3 : 4;
    if (team) { A({ type: "score", matchId: mt.id, slot: "A", hole: h, value: a }); A({ type: "score", matchId: mt.id, slot: "B", hole: h, value: b }); }
    else { for (const p of mt.sideA) A({ type: "score", matchId: mt.id, slot: p, hole: h, value: a }); for (const p of mt.sideB) A({ type: "score", matchId: mt.id, slot: p, hole: h, value: b }); }
  });
};
play(M[0], "AHAHAHHHHHHHHHHH");          // four-ball: Eagles 3&2
play(M[1], "ABHHABHHABHHHHHHHH");        // four-ball: halved
play(M[2], "AHHAHHHBHHHAHHHHH");         // foursomes: Eagles 2&1
play(M[3], "BHHBHHHHHHHH");              // foursomes: live, Hawks 2 UP thru 12
play(M[4], "AHHHHAH");                   // singles: Jane 2 UP thru 7 (live)
await sleep(1500);
st = await cupState(C);
ok(st.matches[0].scores[JANE]?.[15] === 3 || st.matches[0].scores[JANE]?.[15] === 4, "seed: scores persisted");

const browser = await blockProductionAll(await chromium.launch()); // the production site is never contacted from a test
const newCtx = async (w, h, { acc = null, admin = false, mode = "coastal", reduced = false } = {}) => {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, reducedMotion: reduced ? "reduce" : "no-preference" });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|mapbox|maptiler/, (r) => r.abort());
  await ctx.addInitScript((a) => { try {
    if (a.acc) localStorage.setItem("gs:account", JSON.stringify(a.acc)); else localStorage.removeItem("gs:account");
    if (a.mode && a.mode !== "coastal") localStorage.setItem("gs:appearance", a.mode);
    if (a.admin) localStorage.setItem("gs:cup:" + a.code + ":token", a.admin);
  } catch {} }, { acc, mode, admin: admin ? ADM : "", code: C });
  return ctx;
};
const JACC = { id: jane.accountId, secret: jane.secret, name: "Jane Whitfield", username: "janehub" };
const DACC = { id: dana.accountId, secret: dana.secret, name: "Dana Commish", username: "danahub" };
const settle = async (pg) => { await pg.waitForSelector(".cuph", { timeout: 10000 }).catch(() => {}); await pg.waitForSelector(".cup-conn", { state: "detached", timeout: 8000 }).catch(() => {}); await pg.waitForTimeout(500); };
const shot = async (pg, name, full = false) => {
  const hide = !/celebration/.test(name);
  if (hide) await pg.addStyleTag({ content: ".cupcel{visibility:hidden!important}" }).then((h) => pg.evaluate((el) => el.setAttribute("data-shot-hide", "1"), h));
  await pg.screenshot({ path: join(SHOTS, name + ".jpg"), type: "jpeg", quality: 78, fullPage: full });
  if (hide) await pg.evaluate(() => document.querySelectorAll("style[data-shot-hide]").forEach((e) => e.remove()));
};
const noHScroll = (pg) => pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const SAMPLE = (sels) => {
  const rgb = (s) => { const m = String(s).match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(",").map((x) => parseFloat(x)); return (p[3] === undefined || p[3] > 0.5) ? [p[0], p[1], p[2]] : null; };
  const bgOf = (el) => { let n = el; while (n && n !== document.documentElement) { const cs = getComputedStyle(n); if (cs.backgroundImage && /gradient/.test(cs.backgroundImage)) { const c = rgb(cs.backgroundImage); if (c) return c; } const c = rgb(cs.backgroundColor); if (c) return c; n = n.parentElement; } return rgb(getComputedStyle(document.body).backgroundColor) || [255, 255, 255]; };
  const L = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const out = [];
  for (const sel of sels) { const els = [...document.querySelectorAll(sel)].slice(0, 3); if (!els.length) { out.push({ sel, missing: true }); continue; } let worst = 99; for (const el of els) { const fg = rgb(getComputedStyle(el).color) || [0, 0, 0]; const bg = bgOf(el); const a = L(fg), b = L(bg); worst = Math.min(worst, (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)); } out.push({ sel, r: worst }); }
  return out;
};
const HUB_SELS = [".cx-sbname", ".cx-sbscore", ".cupsb-legend", ".cupsb-need", ".cuph-next-eyebrow", ".cuph-next-h", ".cuph-next-sub", ".cuph-next-cta", ".cuph-sc-nm", ".cuph-sc-res", ".cuph-shead span", ".cx-mnames b", ".cx-mscore", ".cx-mdetail", ".cx-mfoot", ".cuph-tabs button"];

// =============== 1. Returning golfer: hub at phone size, one-tap resume ===============
{
  const ctx = await newCtx(390, 844, { acc: JACC });
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/cup/${C}`, { waitUntil: "load" }); await settle(pg);
  await pg.waitForFunction((c) => !!localStorage.getItem("gs:cup:" + c + ":ptoken"), C, { timeout: 6000 }).catch(() => {});
  ok(!!(await pg.evaluate((c) => localStorage.getItem("gs:cup:" + c + ":ptoken"), C)), "Jane's account seat bound via the authenticated route (credential stored)");
  ok(await pg.locator(".cupcel").isVisible() && /Match won/.test(await pg.locator(".cupcel").textContent()) && /Won 3&2 vs Cal & Dee/.test(await pg.locator(".cupcel").textContent()), "one-shot 'Match won · Won 3&2 vs Cal & Dee' celebration");
  await shot(pg, "hub_match_won_celebration_390");
  await pg.locator(".cupcel-x").click(); await pg.waitForTimeout(200);
  ok(!(await pg.locator(".cupcel").count()), "celebration dismisses on tap");
  const head = (await pg.locator(".cuph-next-h").textContent()) || "";
  ok(head === "Resume your match vs Cal", "next action: 'Resume your match vs Cal' (" + head + ")");
  ok(/2 UP/.test(await pg.locator(".cuph-next .cx-chip").textContent()) && /thru 7/.test(await pg.locator(".cuph-next-sub").textContent()), "next action shows '2 UP' and 'thru 7'");
  ok((await pg.locator(".cx-sbname").first().textContent()).trim() === "Eagles" && (await pg.locator(".cx-sbscore").first().textContent()).trim() === "2½", "board: Eagles 2½ confirmed (3&2 + halve + 2&1)");
  ok((await pg.locator(".cx-sbscore").nth(1).textContent()).trim() === "½", "board: Hawks ½ confirmed");
  ok(/Projected/.test(await pg.locator(".cupsb-legend").textContent()) && /Confirmed/.test(await pg.locator(".cupsb-legend").textContent()), "confirmed vs projected labelled");
  ok(/Projected\s*3½–1½/.test(await pg.locator(".cupsb-legend").textContent()), "projection 3½–1½ (adds live leaders only)");
  const needTx = await pg.locator(".cupsb-need").textContent();
  ok(/Eagles need 2½ to win/.test(needTx) && /Hawks need 4½ to win/.test(needTx) && /6 left/.test(needTx), "need-to-win sentence + points left (" + needTx + ")");
  ok(await pg.locator(".cuph-sc.is-on", { hasText: "Saturday Foursomes" }).count() === 1, "current session = the live one (Saturday Foursomes)");
  ok(await noHScroll(pg), "390: no horizontal overflow");
  await shot(pg, "hub_player_390");
  for (const s of await pg.evaluate(SAMPLE, HUB_SELS)) { if (s.missing) { ok(false, `contrast signature: ${s.sel} missing`); continue; } ok(s.r >= 4.5, `contrast signature ${s.sel} ${s.r.toFixed(2)}:1`); }
  // one tap into the live match, back returns to the hub
  await pg.locator(".cuph-next").click(); await pg.waitForTimeout(700);
  ok(await pg.locator(".frame.hx-cup .oc-nav [aria-current=page]", { hasText: "Hole" }).isVisible(), "one tap from the hub opens the live match (shared hole view)");
  await pg.locator(".oc-nav button", { hasText: "Scorecard" }).click();
  ok(/2 UP/.test(await pg.locator(".hx-mstat .hx-ms-hl").first().textContent()), "match status visible in the match view");
  await pg.locator(".oc-nav button", { hasText: "Leave" }).click(); await pg.waitForTimeout(400);
  ok(await pg.locator(".cuph").isVisible(), "back returns to the hub");
  // session strip -> four-ball results
  await pg.locator(".cuph-sc", { hasText: "Friday Four-Ball" }).click(); await pg.waitForTimeout(200);
  const fb = await pg.locator(".cuph-matches .cx-match").allTextContents();
  ok(fb.some((t) => /3&2/.test(t) && /Eagles win/.test(t)) && fb.some((t) => /Halved/.test(t)), "four-ball session: 'Eagles win 3&2' and 'Halved'");
  ok(/Better ball/.test(await pg.locator(".cuph-shead").textContent()) && /Pine Ridge GC/.test(await pg.locator(".cuph-shead").textContent()), "session head: format rule + course");
  await shot(pg, "hub_fourball_results_390", true);
  await pg.locator(".cuph-sc", { hasText: "Saturday Foursomes" }).click(); await pg.waitForTimeout(200);
  const fs = await pg.locator(".cuph-matches .cx-match").allTextContents();
  ok(fs.some((t) => /2&1/.test(t)) && fs.some((t) => /2 UP/.test(t) && /thru 12/.test(t)), "foursomes: final 2&1 and live 'Hawks · thru 12' 2 UP");
  ok(/Alternate shot/.test(await pg.locator(".cuph-shead").textContent()), "foursomes described as alternate shot");
  await shot(pg, "hub_foursomes_live_390", true);
  await pg.locator(".cuph-tabs button", { hasText: "Teams" }).click(); await pg.waitForTimeout(200);
  ok((await pg.locator(".cuph-team").count()) === 2 && /you/.test(await pg.locator(".cuph-team li.is-me").textContent()), "Teams tab: two squads, Jane marked 'you'");
  await shot(pg, "hub_teams_390", true);
  await pg.locator(".cuph-tabs button", { hasText: "You" }).click(); await pg.waitForTimeout(200);
  ok(/2–0–0/.test(await pg.locator(".cuph-you").textContent()), "You tab: record 2–0–0");
  await ctx.close();
}
// =============== 2. Appearances (phone) ===============
for (const mode of ["apex", "lowpower"]) {
  const ctx = await newCtx(390, 844, { acc: JACC, mode });
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/cup/${C}`, { waitUntil: "load" }); await settle(pg);
  for (const s of await pg.evaluate(SAMPLE, HUB_SELS)) { if (s.missing) { ok(false, `contrast ${mode}: ${s.sel} missing`); continue; } ok(s.r >= 4.5, `contrast ${mode} ${s.sel} ${s.r.toFixed(2)}:1`); }
  if (mode === "lowpower") {
    const anim = await pg.evaluate(() => getComputedStyle(document.querySelector(".cx-pulse")).animationName);
    ok(anim === "none", "Battery Saver: live pulse not animated");
  }
  await shot(pg, `hub_player_${mode}_390`);
  await ctx.close();
}
// =============== 3. Tablet + desktop ===============
for (const [w, h] of [[820, 1180], [1280, 860]]) {
  const ctx = await newCtx(w, h, { acc: JACC });
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/cup/${C}`, { waitUntil: "load" }); await settle(pg);
  ok(await noHScroll(pg), `${w}: no horizontal overflow`);
  if (w === 1280) {
    const [a, b] = await Promise.all([pg.locator(".cuph-main").boundingBox(), pg.locator(".cuph-side").boundingBox()]);
    ok(a && b && b.x > a.x + a.width - 2, "1280: board/action left, matches right (two columns)");
    ok((await pg.locator(".cuph-next").boundingBox()).y < 600, "1280: next action above the fold");
  }
  await shot(pg, `hub_player_${w}`);
  await ctx.close();
}
// =============== 4. Spectator (code only) ===============
{
  const ctx = await newCtx(390, 844, {});
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/cup/${C}`, { waitUntil: "load" }); await settle(pg);
  ok(await pg.locator(".cup-invite-note").isVisible() && !(await pg.locator(".cuph-next").count()), "spectator: follows the board, no personal action");
  ok(!(await pg.locator(".cuph-tabs button", { hasText: "You" }).count()), "spectator: no 'You' tab");
  await ctx.close();
}
// =============== 5. Commissioner: setup progress, start session, monitor ===============
{
  const ctx = await newCtx(390, 844, { acc: DACC, admin: true });
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/cup/${C}`, { waitUntil: "load" }); await settle(pg);
  ok(/Commissioner · live/.test(await pg.locator(".cuph-next-eyebrow").textContent()) && /2 matches in play/.test(await pg.locator(".cuph-next-h").textContent()), "commissioner hub (live): 'Commissioner · live — 2 matches in play'");
  await shot(pg, "hub_commissioner_390");
  await pg.locator(".cuph-next").click(); await pg.waitForTimeout(300);
  ok(await pg.locator(".cupl-prog").isVisible(), "setup opens with the readiness header");
  const labels = await pg.locator(".cuc-label").allTextContents();
  ok(["Event settings", "Course & tees", "Players & teams", "Schedule & pairings", "Start & monitor", "Finalize the Cup"].every((l) => labels.some((x) => x.includes(l))), "checklist covers the whole commissioner journey (" + labels.join(" | ") + ")");
  await pg.locator(".cuc-head", { hasText: "Start & monitor" }).click(); await pg.waitForTimeout(200);
  ok(await pg.locator(".cupl-srow", { hasText: "Sunday Scramble" }).locator(".cupl-start").isVisible(), "an unplayed session offers 'Start session'");
  await shot(pg, "setup_start_monitor_390");
  await pg.locator(".cupl-srow", { hasText: "Sunday Scramble" }).locator(".cupl-start").click(); await pg.waitForTimeout(500);
  ok(!!(await cupState(C)).sessions.find((s) => s.format === "scramble").startedAt, "Start session persisted (startedAt)");
  ok(await pg.locator(".cupl-srow", { hasText: "Sunday Scramble" }).locator(".cx-live.is-live").isVisible(), "the started session shows live");
  await ctx.close();
  const c2 = await newCtx(1280, 860, { acc: DACC, admin: true });
  const p2 = await c2.newPage();
  await p2.goto(`${base}/#/cup/${C}`, { waitUntil: "load" }); await settle(p2);
  await p2.locator('button[aria-label="Setup"]').click(); await p2.waitForTimeout(250);
  await p2.locator(".cuc-head", { hasText: "Players & teams" }).click(); await p2.waitForTimeout(200);
  await shot(p2, "setup_commissioner_1280");
  await c2.close();
}
// =============== 5b. Commissioner: brand-new Cup, guided setup ===============
{
  const fresh = await J(await api("/api/cup/create", { name: "Spring Shootout", teams: { A: { name: "Team USA", color: "#1e5fa8" }, B: { name: "Team Europe", color: "#b8860b" } } }, { "x-account-id": DACC.id, "x-account-secret": DACC.secret }));
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  await ctx.addInitScript((a) => { localStorage.setItem("gs:account", JSON.stringify(a.acc)); localStorage.setItem("gs:cup:" + a.code + ":token", a.tok); }, { acc: DACC, code: fresh.code, tok: fresh.adminToken });
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/cup/${fresh.code}`, { waitUntil: "load" }); await settle(pg);
  ok(/Commissioner · 0 of 5 ready/.test(await pg.locator(".cuph-next-eyebrow").textContent()) && /Course & tees/.test(await pg.locator(".cuph-next-h").textContent()), "new Cup: next action is the first setup step (Course & tees, 0 of 5)");
  await shot(pg, "hub_commissioner_new_390");
  await pg.locator(".cuph-next").click(); await pg.waitForTimeout(300);
  ok(await pg.locator(".cup-check.open", { hasText: "Course & tees" }).count() === 1, "setup opens on the first incomplete step");
  await shot(pg, "setup_new_cup_390");
  await ctx.close();
}
// =============== 6. Completion: clinch, finalize, celebration once ===============
play(M[3], "BHHBHHHHHHHHAAHHBH");         // foursomes: Hawks 1 UP after an Eagles rally
play(M[4], "AHHHHAHHHHHHHHHHH");          // singles: Jane wins 2&1
play(M[5], "AAAHHHHHHHHHHHHH");           // singles: Ann 3&2
play(M[6], "AAHHHHHHHHHHHHHHH");          // singles: Ben 2&1 -> Eagles 5½ of 9: clinched
await sleep(1600);
st = await cupState(C);
{
  const ctx = await newCtx(390, 844, { acc: JACC });
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/cup/${C}`, { waitUntil: "load" }); await settle(pg);
  ok(/Eagles have clinched the Cup/.test(await pg.locator(".cupsb-banner").textContent()), "clinched banner: 'Eagles have clinched the Cup'");
  ok(await pg.locator(".cupcel").isVisible() && /Eagles clinch the Cup/.test(await pg.locator(".cupcel").textContent()), "one-shot celebration for the clinch");
  ok(!(await pg.locator(".cupcel.is-quiet").count()) && (await pg.locator(".cupcel-burst i").count()) > 0, "celebration animates (motion allowed)");
  await shot(pg, "cup_clinched_celebration_390");
  await pg.waitForTimeout(4600);
  ok(!(await pg.locator(".cupcel").count()), "celebration auto-dismisses");
  // next one-shot: Jane's won match (shown after the Cup one), then nothing on reload
  await pg.reload({ waitUntil: "load" }); await settle(pg);
  const cel = await pg.locator(".cupcel").count() ? await pg.locator(".cupcel").textContent() : "";
  ok(/Match won/.test(cel) || cel === "", "after reload: no repeat of the Cup celebration");
  await ctx.close();
  const c2 = await newCtx(390, 844, { acc: JACC, reduced: true });
  const p2 = await c2.newPage();
  await p2.goto(`${base}/#/cup/${C}`, { waitUntil: "load" }); await settle(p2);
  ok(await p2.locator(".cupcel.is-quiet").isVisible() && !(await p2.locator(".cupcel-burst").count()), "reduced motion: still banner, no particles");
  await c2.close();
  const c3 = await newCtx(390, 844, { acc: JACC, mode: "lowpower" });
  const p3 = await c3.newPage();
  await p3.goto(`${base}/#/cup/${C}`, { waitUntil: "load" }); await settle(p3);
  ok(!(await p3.locator(".cupcel-burst").count()), "Battery Saver: no particle animation");
  await c3.close();
}
{ // commissioner finalizes with a reason (matches still out), corrects a result (audited)
  const ctx = await newCtx(390, 844, { acc: DACC, admin: true });
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/cup/${C}`, { waitUntil: "load" }); await settle(pg);
  await pg.locator('button[aria-label="Setup"]').click(); await pg.waitForTimeout(250);
  if (!(await pg.locator(".cupl-final").count())) { await pg.locator(".cuc-head", { hasText: "Finalize the Cup" }).click(); await pg.waitForTimeout(200); }
  await pg.locator(".cupl-finalbtn").click(); await pg.waitForTimeout(150);
  await pg.locator('.cupl-state input[placeholder="Reason"]').fill("Rain — Sunday called after singles");
  await pg.locator(".cupl-state .primary").click(); await pg.waitForTimeout(500);
  st = await cupState(C);
  ok(!!st.finalizedAt && st.audit.some((a) => a.slot === "finalize" && /Rain/.test(a.reason)), "finalize early requires + records a reason");
  await pg.locator(".cupl-corr .linkbtn").click(); await pg.waitForTimeout(150);
  const opt = await pg.locator(".cupl-corr select").first().locator("option").nth(1).getAttribute("value");
  await pg.locator(".cupl-corr select").first().selectOption(opt); await pg.waitForTimeout(100);
  const who = await pg.locator(".cupl-corr-row select").first().locator("option").nth(1).getAttribute("value");
  await pg.locator(".cupl-corr-row select").first().selectOption(who);
  await pg.locator('.cupl-corr-row input').fill("5");
  await pg.locator('.cupl-corr input[placeholder^="Reason"]').fill("Card check");
  await pg.locator(".cupl-corr .primary").click(); await pg.waitForTimeout(500);
  st = await cupState(C);
  ok(st.audit.some((a) => a.reason === "Card check" && a.to === 5), "commissioner correction applied and audited");
  ok(await pg.locator(".cupl-audit li", { hasText: "Card check" }).isVisible(), "audit trail lists the correction");
  await shot(pg, "setup_finalize_audit_390", true);
  await pg.locator(".dash-head .backbtn").first().click(); await pg.waitForTimeout(300);
  ok(/Final/.test(await pg.locator(".cupsb-mid").textContent()), "hub shows the Cup as final");
  await ctx.close();
  const c2 = await newCtx(1280, 860, { acc: JACC });
  const p2 = await c2.newPage();
  await p2.goto(`${base}/#/cup/${C}`, { waitUntil: "load" }); await settle(p2);
  ok(/Eagles win the Cup/.test(await p2.locator(".cupsb-banner").textContent()), "after finalize: 'Eagles win the Cup'");
  ok(/You went 3–0–0 · 3 points for Eagles/.test(await p2.locator(".cuph-next-sub").textContent()), "golfer's personal result once their matches are done");
  await shot(p2, "cup_final_1280");
  await c2.close();
}

await browser.close(); server.close(); await mf.dispose();
console.log(`Cup hub (running app): ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
