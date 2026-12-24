// WS-CUPSTATS — Ryder Cup matches in personal History / Stats, on the REAL running app (built SPA + worker bundle,
// miniflare, live Cup WebSocket). A Cup is played through the real socket protocol (Ann wins her singles 4&3 with
// putts + fairways recorded; a foursomes team-ball match is halved), then Ann's phone (guest seat credential):
//   History: each Cup match appears ONCE (also after reloads / repeated refreshes), titled by the Cup, with format +
//     result; singles review shows the match card + her own 15-hole scorecard; foursomes is participation only.
//   Stats: the singles feeds Off the tee (hit 2 / left 1 / right 1 / side unknown 1, n=5) and putts per round; the
//     foursomes contributes nothing; the format filter offers "Ryder Cup".
//   Cup: match-complete sheet once; final summary for the golfer AND a spectator; commissioner pairing rows.
// Screenshots (SHOTS=1) -> docs/review/cupstats/ (390x844 + 1280, Signature + Daylight).
// Needs: npx vite build && npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { evidenceDir } from "./evidence_dir.mjs";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { blockProductionAll } from "./p12_netguard.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = process.env.SHOTS ? evidenceDir(ROOT, "cupstats") : null; if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY", CUP_HISTORY: "on" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
let PORT = 0;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, "http://x"); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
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
await new Promise((r) => server.listen(Number(process.env.CS_PORT || 0), "127.0.0.1", r));
PORT = server.address().port;
const base = `http://127.0.0.1:${PORT}`;
// P10-A: leagues and Ryder Cups can only be created by a signed-in GS2 account (server-enforced).
const creatorAcct = async (name = "Creator") => { const d = await (await mf.dispatchFetch(base + "/api/account/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) })).json(); return { id: d.accountId, accountId: d.accountId, secret: d.secret, name }; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return {}; } };
let ip = 30;
const api = (p, b, h = {}) => mf.dispatchFetch(base + p, { method: b ? "POST" : "GET", headers: { "content-type": "application/json", "cf-connecting-ip": `203.0.113.${ip++ % 250}`, ...h }, body: b ? JSON.stringify(b) : undefined });
async function sock(code) {
  const r = await mf.dispatchFetch(`${base}/api/cup/${code}`, { headers: { Upgrade: "websocket" } });
  const ws = r.webSocket; ws.accept(); const msgs = [];
  ws.addEventListener("message", (e) => { try { msgs.push(JSON.parse(e.data)); } catch {} });
  return { ws, msgs, send: (o) => ws.send(JSON.stringify(o)), last: (t) => msgs.filter((m) => m.type === t).pop(), close: () => { try { ws.close(); } catch {} } };
}
const cupState = async (code) => J(await api(`/api/cup/${code}`));

// ---------------- play a Cup through the real protocol ----------------
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 5, 4, 4, 3, 4, 5, 4];
const CUPC = await creatorAcct("Cup Commissioner"); // P10-A: the Cup is created by (and commissioned to) this account, signed in on the commissioner's screens
const cup = await J(await api("/api/cup/create", { name: "Lakeside Cup", teams: { A: { name: "Eagles", color: "#15392a" }, B: { name: "Hawks", color: "#9a2b2b" } }, course: { customCard: { reason: "test scorecard" }, name: "Cedar Ridge", holes: PARS.map((par, i) => ({ num: i + 1, par, si: i + 1 })) } }, { "x-account-id": CUPC.id, "x-account-secret": CUPC.secret }));
const C = cup.code, ADM = cup.adminToken;
const admin = await sock(C); const A = (o) => admin.send({ ...o, token: ADM });
A({ type: "meta", statsOn: true, method: "gross" }); A({ type: "inviteGet" }); await sleep(200);
const INV = admin.last("invite")?.token;
// P10-A2: a golfer seats THEMSELVES only with a GS2 account. The shared invite alone no longer mints a guest seat.
const gS = await sock(C); gS.send({ type: "join", id: "g_guest_cupapp01", name: "Gus Guest", hcp: 8, invite: INV, nonce: "nonce_gus_cupapp_abcdefgh" });
for (let t = 0; t < 200 && !gS.last("joindenied") && !gS.last("youare"); t++) await sleep(10);
ok(gS.last("joindenied")?.reason === "account-required" && !gS.last("youare"), "a guest holding the invite is refused a seat (sign-in required)"); gS.close();
// Ann signs in and joins with the invite through the authenticated route, as the app does.
const ANNA = await creatorAcct("Ann Archer");
const annJ = await J(await api(`/api/cup/${C}/account`, { action: "join", name: "Ann Archer", hcp: 8, invite: INV }, { "x-account-id": ANNA.id, "x-account-secret": ANNA.secret }));
const ANN = annJ.id, annTok = annJ.token;
ok(!!annTok, "setup: Ann's seat credential");
A({ type: "rosterAdd", players: [{ name: "Bob Baker", hcp: 12, team: "B" }, { name: "Ida Iver", hcp: 5, team: "A" }, { name: "Gil Grant", hcp: 10, team: "B" }] }); await sleep(250);
let st = await cupState(C);
const id = (n) => st.roster.find((p) => p.name === n).id; const BOB = id("Bob Baker"), IDA = id("Ida Iver"), GIL = id("Gil Grant");
A({ type: "rosterUpdate", id: ANN, team: "A" });
A({ type: "sessionAdd", name: "Saturday Singles", format: "singles" }); A({ type: "sessionAdd", name: "Foursomes", format: "foursomes" }); await sleep(300);
st = await cupState(C); const sid = (n) => st.sessions.find((s) => s.name === n).id;
A({ type: "matchAdd", sessionId: sid("Saturday Singles"), sideA: [ANN], sideB: [BOB] });
A({ type: "matchAdd", sessionId: sid("Saturday Singles"), sideA: [IDA], sideB: [GIL] });
A({ type: "matchAdd", sessionId: sid("Foursomes"), sideA: [ANN, IDA], sideB: [BOB, GIL] }); await sleep(300);
st = await cupState(C);
const MS = st.matches.find((m) => m.sideA[0] === ANN && m.sessionId === sid("Saturday Singles")).id;
const MI = st.matches.find((m) => m.sideA[0] === IDA && m.sessionId === sid("Saturday Singles")).id;
const MO = st.matches.find((m) => m.sessionId === sid("Foursomes")).id;
let rq = 0;
const score = (matchId, slot, hole, value) => A({ type: "score", matchId, slot, hole, value, reqId: "s" + rq++ });
// [COMMISH O5-04] a commissioner may not record a golfer's stats during play: Ann's own stats go in with her own seat
// credential (the path the app uses). Every stat in this test is Ann's. (STATS-CI fix; no assertion changed.)
const SEAT = { [ANN]: annTok };
const stat = (matchId, playerId, hole, key, value) => admin.send({ type: "stat", matchId, playerId, hole, key, value, reqId: "t" + rq++, ptoken: SEAT[playerId] });

// Commissioner setup screens BEFORE anything is played (pairings, live status "Not started").
const browser = await blockProductionAll(await chromium.launch()); // the production site is never contacted from a test
const newCtx = async (w, h, { mode = "coastal", seat = false, adminTok = false } = {}) => {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|mapbox|maptiler|virtualearth|google/, (r) => r.abort());
  await ctx.addInitScript((a) => { try {
    if (a.acc) localStorage.setItem("gs:account", JSON.stringify(a.acc)); else localStorage.removeItem("gs:account");
    if (a.mode !== "coastal") localStorage.setItem("gs:appearance", a.mode); else localStorage.removeItem("gs:appearance");
    if (a.seat) { localStorage.setItem("gs:cup:" + a.C + ":ptoken", a.tok); localStorage.setItem("gs:cup:" + a.C + ":me", a.me); }
    if (a.adminTok) localStorage.setItem("gs:cup:" + a.C + ":token", a.adminTok);
    if (!localStorage.getItem("gs:cups")) localStorage.setItem("gs:cups", JSON.stringify([{ code: a.C, name: "Lakeside Cup", ts: Date.now() }]));
  } catch {} }, { mode, seat, adminTok: adminTok ? ADM : null, acc: adminTok ? CUPC : (seat ? ANNA : null), C, tok: annTok, me: ANN });
  return ctx;
};
const settle = async (pg) => { await pg.waitForSelector(".cuph, .cup-panel", { timeout: 10000 }).catch(() => {}); await pg.waitForSelector(".cup-conn", { state: "detached", timeout: 8000 }).catch(() => {}); await pg.waitForTimeout(500); };
const shot = async (pg, name, full = false) => { if (!SHOTS) return; await pg.addStyleTag({ content: ".cupcel{visibility:hidden!important}" }); await pg.screenshot({ path: join(SHOTS, name + ".jpg"), type: "jpeg", quality: 80, fullPage: full }); };
const noHScroll = (pg) => pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const SAMPLE = (sels) => {
  const rgb = (s) => { const m = String(s).match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(",").map((x) => parseFloat(x)); return (p[3] === undefined || p[3] > 0.5) ? [p[0], p[1], p[2]] : null; };
  const bgOf = (el) => { let n = el; while (n && n !== document.documentElement) { const cs = getComputedStyle(n); if (cs.backgroundImage && /gradient/.test(cs.backgroundImage)) { const c = rgb(cs.backgroundImage); if (c) return c; } const c = rgb(cs.backgroundColor); if (c) return c; n = n.parentElement; } return rgb(getComputedStyle(document.body).backgroundColor) || [255, 255, 255]; };
  const L = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const out = [];
  for (const sel of sels) { const els = [...document.querySelectorAll(sel)].slice(0, 3); if (!els.length) { out.push({ sel, missing: true }); continue; } let worst = 99; for (const el of els) { const fg = rgb(getComputedStyle(el).color) || [0, 0, 0]; const bg = bgOf(el); const a = L(fg), b = L(bg); worst = Math.min(worst, (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)); } out.push({ sel, r: worst }); }
  return out;
};
const contrast = async (pg, sels, tag) => { for (const s of await pg.evaluate(SAMPLE, sels)) { if (s.missing) { ok(false, `contrast ${tag}: ${s.sel} missing`); continue; } ok(s.r >= 4.5, `contrast ${tag} ${s.sel} ${s.r.toFixed(2)}:1`); } };
const openStep = async (pg, label) => { const c = pg.locator(".cup-check", { hasText: label }); if (!(await c.evaluate((el) => el.classList.contains("open")))) { await c.locator(".cuc-head").click(); await pg.waitForTimeout(250); } };

// ===== 1. Commissioner: pairing rows (colours, handicaps, live status) + per-session pairing line =====
for (const [w, h, mode] of [[390, 844, "coastal"], [1280, 860, "apex"]]) {
  const ctx = await newCtx(w, h, { mode, adminTok: true }); const pg = await ctx.newPage();
  await pg.goto(`${base}/#/cup/${C}`, { waitUntil: "load" }); await settle(pg);
  if (!(await pg.locator(".cup-panel .cupl-prog").count())) { await pg.locator('button[aria-label="Setup"]').click(); await pg.waitForTimeout(300); }
  await openStep(pg, "Schedule");
  const rows = pg.locator(".cupset-row");
  ok(await rows.count() === 3, `${w}: three pairing rows across the sessions`);
  const r0 = ((await rows.first().textContent()) || "").replace(/\s+/g, " ");
  ok(/Ann 8/.test(r0) && /Bob 12/.test(r0) && /Not started/.test(r0), `${w}: pairing row shows first names + handicaps + 'Not started' (${r0})`);
  ok(/team ball/.test((await rows.nth(2).textContent()) || ""), `${w}: foursomes pairing is labelled 'team ball'`);
  const line = ((await pg.locator(".cupset-line").first().textContent()) || "").replace(/\s+/g, " ");
  ok(/^2 matches · 2 pts in play$/.test(line.trim()), `${w}: session line '2 matches · 2 pts in play' (${line})`);
  ok(await noHScroll(pg), `${w}: setup — no horizontal overflow`);
  await contrast(pg, [".cupset-side", ".cupset-side em", ".cupset-st", ".cupset-line"], `setup ${mode} ${w}`);
  await pg.locator(".cupset-row").first().scrollIntoViewIfNeeded();
  await shot(pg, `setup_pairings_${w}_${mode}`, w === 390);
  await ctx.close();
}

// Play: Ann wins her singles 4&3 (holes 1-4 birdies, then halves to 15; 16-18 never entered) with stats.
// Holes 1-14 now; hole 15 (the clinching halve) is entered while Ann is in her match (section 2).
for (let h = 0; h < 14; h++) { score(MS, ANN, h, h < 4 ? PARS[h] - 1 : PARS[h]); score(MS, BOB, h, PARS[h]); }
await sleep(500);
for (let h = 0; h < 14; h++) stat(MS, ANN, h, "putts", h < 4 ? 1 : 2);
stat(MS, ANN, 0, "fir", true); stat(MS, ANN, 1, "fir", "L"); stat(MS, ANN, 3, "fir", "R"); stat(MS, ANN, 4, "fir", false); stat(MS, ANN, 5, "fir", true);
for (let h = 0; h < 18; h++) { score(MO, "A", h, PARS[h]); score(MO, "B", h, PARS[h]); }
for (let h = 0; h < 18; h++) { score(MI, IDA, h, PARS[h]); score(MI, GIL, h, PARS[h] + (h === 17 ? 1 : 0)); }
await sleep(900);
// ===== 2. Match complete: Ann is in her match when the clinching hole (15) lands — the sheet appears once =====
{
  const ctx = await newCtx(390, 844, { seat: true }); const pg = await ctx.newPage();
  await pg.goto(`${base}/#/cup/${C}`, { waitUntil: "load" }); await settle(pg);
  await pg.locator(".cupcel-x").click().catch(() => {}); await pg.waitForTimeout(200);
  await pg.locator(".cuph-sc", { hasText: "Saturday Singles" }).click(); await pg.waitForTimeout(250);
  await pg.locator(`[data-testid="cupmatch-${MS}"]`).first().click(); await pg.waitForTimeout(900);
  const sheet = pg.locator('[data-testid="match-complete"]');
  ok(await sheet.count() === 0 && /dormie/i.test((await pg.locator(".hx-cup").textContent()) || ""), "match view: 4 UP with 4 to play (dormie) — no sheet yet");
  stat(MS, ANN, 14, "putts", 2); score(MS, ANN, 14, PARS[14]); score(MS, BOB, 14, PARS[14]);   // hole 15 halved → won 4&3
  await pg.waitForSelector('[data-testid="match-complete"]', { timeout: 6000 }).catch(() => {});
  ok(await sheet.count() === 1, "match view: 'match complete' summary opens the moment Ann's match is won");
  const sTxt = ((await sheet.textContent()) || "").replace(/\s+/g, " ");
  ok(/Won 4&3/.test(sTxt) && /15 of 18 holes — closed out early/.test(sTxt) && /Holes you scored/.test(sTxt) && /26/.test(sTxt) && /40% \(2\/5\)/.test(sTxt), `sheet: Won 4&3, 15 of 18 holes closed out early, 15 holes / 26 putts / fairways 40% (2/5) (${sTxt})`);
  await pg.waitForTimeout(400);
  ok(/Stats and History/.test((await sheet.textContent()) || ""), "sheet: says it goes into personal Stats and History (feature on)");
  // STATS-CI — the sheet names the fairway miss sides under the fairway figure (own ball, scored holes only).
  ok(((await pg.locator('[data-testid="mcomp-fw-line"]').textContent().catch(() => "")) || "").trim() === "Missed left 1 · right 1 · direction not tracked 1", "STATS-CI sheet: fairway miss sides — left 1 · right 1 · direction not tracked 1");
  if (process.env.STATSCI_SHOTS) await sheet.screenshot({ path: `${process.env.STATSCI_SHOTS}/cup_match_complete_390_signature.png` }).catch(() => {});
  await contrast(pg, [".mcomp-h", ".mcomp-sub", ".mcomp-stats span", ".mcomp-note", ".mcomp-fw"], "match complete signature 390");
  await shot(pg, "match_complete_390_signature");
  await pg.locator(".mcomp-acts .ghostbtn").click(); await pg.waitForTimeout(400);
  ok(await sheet.count() === 0 && await pg.locator('[role="tab"][aria-selected="true"]', { hasText: "Scorecard" }).count() === 1, "sheet: 'Match scorecard' closes it and opens the scorecard tab");
  await pg.reload({ waitUntil: "load" }); await settle(pg);
  await pg.locator(".cuph-sc", { hasText: "Saturday Singles" }).click().catch(() => {}); await pg.waitForTimeout(250);
  await pg.locator(`[data-testid="cupmatch-${MS}"]`).first().click({ timeout: 5000 }).catch(() => {}); await pg.waitForTimeout(800);
  ok(await pg.locator('[data-testid="match-complete"]').count() === 0, "sheet: shown once (re-opening a finished match never pops it again)");
  await pg.reload({ waitUntil: "load" }); await settle(pg);
  await pg.locator(".cuph-sc", { hasText: "Foursomes" }).click().catch(() => {}); await pg.waitForTimeout(250);
  await pg.locator(`[data-testid="cupmatch-${MO}"]`).first().click({ timeout: 5000 }).catch(() => {}); await pg.waitForTimeout(800);
  ok(await pg.locator('[data-testid="match-complete"]').count() === 0, "an already-final match (foursomes) opens straight to the match — no sheet over it");
  await ctx.close();
}
// ===== STATS-CI: the Cup hub "You" panel shows fairway miss direction (own-ball matches only) =====
for (const [w, h, mode] of [[390, 844, "coastal"], [390, 844, "apex"], [1280, 860, "apex"]]) {
  const ctx = await newCtx(w, h, { mode, seat: true }); const pg = await ctx.newPage();
  await pg.goto(`${base}/#/cup/${C}`, { waitUntil: "load" }); await settle(pg);
  await pg.locator(".cupcel-x").click().catch(() => {}); await pg.locator(".mcomp-x").click().catch(() => {}); await pg.waitForTimeout(200);
  await pg.locator(".cuph-tabs button", { hasText: "You" }).click().catch(() => {}); await pg.waitForTimeout(300);
  const fl = ((await pg.locator('[data-testid="cup-fw-line"]').textContent().catch(() => "")) || "").replace(/\s+/g, " ").trim();
  ok(/^Fairways 2 of 5 \(40%\) · Missed left 1 · right 1 · direction not tracked 1 · own ball, par 4s & 5s$/.test(fl), `STATS-CI ${w} ${mode}: You panel fairway line with miss sides (foursomes' team ball not counted) (${fl})`);
  await contrast(pg, [".cuph-fw", ".cuph-fw span"], `STATS-CI You panel ${mode} ${w}`);
  ok(await noHScroll(pg), `STATS-CI ${w} ${mode}: You panel — no horizontal overflow`);
  if (process.env.STATSCI_SHOTS) await pg.screenshot({ path: `${process.env.STATSCI_SHOTS}/cup_you_${w}_${mode}.png`, fullPage: w === 390 }).catch(() => {});
  await ctx.close();
}
st = await cupState(C);
ok(st.matches.find((m) => m.id === MS).scores[ANN].filter((v) => v != null).length === 15, "setup: singles played to 15 holes (won 4&3)");

// ===== 3. Ann's History: each Cup match once =====
const histCards = async (pg) => pg.locator(".hist-card").count();
for (const [w, h, mode] of [[390, 844, "coastal"], [390, 844, "apex"], [1280, 860, "coastal"]]) {
  const ctx = await newCtx(w, h, { mode, seat: true }); const pg = await ctx.newPage();
  const errs = []; pg.on("pageerror", (e) => errs.push(String(e)));
  await pg.goto(`${base}/#/history`, { waitUntil: "load" });
  await pg.waitForFunction(() => document.querySelectorAll(".hist-card").length >= 2, null, { timeout: 8000 }).catch(() => {});
  ok(await histCards(pg) === 2, `${w} ${mode}: History shows Ann's two Cup matches (got ${await histCards(pg)})`);
  for (let i = 0; i < 2; i++) { await pg.reload({ waitUntil: "load" }); await pg.waitForTimeout(1200); }
  ok(await histCards(pg) === 2, `${w} ${mode}: still exactly two after reloading twice (no duplicates from repeated fetches)`);
  const stored = await pg.evaluate(() => JSON.parse(localStorage.getItem("gs:cuprec") || "[]").length);
  ok(stored === 2, `${w} ${mode}: stored Cup records = 2 (got ${stored})`);
  ok(await pg.evaluate(() => JSON.parse(localStorage.getItem("gs:rounds") || "[]").length) === 0, `${w} ${mode}: Cup records never enter the account-upload set (gs:rounds)`);
  const sCard = pg.locator(".hist-card", { hasText: "Singles" }), fCard = pg.locator(".hist-card", { hasText: "Foursomes" });
  ok(await sCard.count() === 1 && await fCard.count() === 1, `${w} ${mode}: one Singles card, one Foursomes card`);
  const sTxt = ((await sCard.textContent()) || "").replace(/\s+/g, " ");
  ok(/Lakeside Cup/.test(sTxt) && /Ryder Cup/.test(sTxt) && /Won 4&3/.test(sTxt) && /15 holes/.test(sTxt), `${w} ${mode}: singles card: Cup title, Ryder Cup badge, Won 4&3, 15 holes (${sTxt})`);
  ok(/Team round/.test((await fCard.textContent()) || "") && /Halved/.test((await fCard.textContent()) || ""), `${w} ${mode}: foursomes card: Team round, Halved (no individual score)`);
  const chip = ((await pg.locator(".hist-chip", { hasText: "Ryder Cup" }).textContent()) || "");
  ok(/Ryder Cup\s*2/.test(chip), `${w} ${mode}: Ryder Cup filter chip with 2`);
  ok(await noHScroll(pg), `${w} ${mode}: History — no horizontal overflow`);
  await contrast(pg, [".hist-name", ".cuprec-res", ".hist-holes-meta"], `history list ${mode} ${w}`);
  await shot(pg, `history_list_${w}_${mode}`);
  // Singles review: match card + her own scorecard (15 holes).
  await sCard.locator(".hist-open").click(); await pg.waitForTimeout(400);
  const card = ((await pg.locator(".cuprec-card").textContent()) || "").replace(/\s+/g, " ");
  ok(/Won 4&3/.test(card) && /15 of 18 holes played/.test(card) && /ended early/.test(card) && /v Bob Baker/.test(card), `${w} ${mode}: singles review: result, 15 of 18 holes, ended early, v Bob Baker`);
  ok(/count toward your Stats/.test(card) && await pg.locator(".rd-board").count() === 0 && /handicap/.test(card), `${w} ${mode}: singles review says it counts for Stats, not handicap`);
  ok(await pg.locator(".fcard, .scard, table").count() > 0, `${w} ${mode}: her own scorecard renders`);
  ok(await pg.locator("button", { hasText: "Open the Cup" }).count() === 1 && await pg.locator("button", { hasText: "Resume scoring" }).count() === 0, `${w} ${mode}: review offers 'Open the Cup' (never a casual-round resume)`);
  await contrast(pg, [".cuprec-line", ".cuprec-note", ".cuprec-team"], `singles review ${mode} ${w}`);
  await shot(pg, `history_singles_${w}_${mode}`, w === 390);
  // [DESK8] >= 1024 px the review opens BESIDE the list (History list | review); its "Close" button replaces the phone's
  // full-screen "Back to history" — same step (return to the list), different layout.
  await pg.locator('button[aria-label="Back to history"], .hist-aside-h button').first().click(); await pg.waitForTimeout(300);
  await fCard.locator(".hist-open").click(); await pg.waitForTimeout(400);
  const fc = ((await pg.locator(".cuprec-card").textContent()) || "").replace(/\s+/g, " ");
  ok(/participation only/.test(fc) && /with Ida Iver/.test(fc), `${w} ${mode}: foursomes review: participation only, with Ida Iver`);
  ok(await pg.locator(".rd-board, .fcard").count() === 0, `${w} ${mode}: foursomes review shows no individual scorecard`);
  await shot(pg, `history_foursomes_${w}_${mode}`);
  ok(errs.length === 0, `${w} ${mode}: no page errors (${errs.join(" | ")})`);
  await ctx.close();
}

// ===== 4. Stats: singles feeds fairways / putts; foursomes contributes nothing =====
for (const [w, h, mode] of [[390, 844, "coastal"], [1280, 860, "apex"]]) {
  const ctx = await newCtx(w, h, { mode, seat: true }); const pg = await ctx.newPage();
  await pg.goto(`${base}/#/stats`, { waitUntil: "load" });
  await pg.waitForSelector(".st-fw-row", { timeout: 8000 }).catch(() => {});
  const c = async (k) => Number(((await pg.locator(`.st-fw-row.fwr-${k} .st-fw-c`).first().textContent().catch(() => "")) || "NaN").trim());
  ok(await c("hit") === 2 && await c("left") === 1 && await c("right") === 1 && await c("miss") === 1, `${w} ${mode}: Off the tee — hit 2 / left 1 / right 1 / side unknown 1 (singles only)`);
  const n = ((await pg.locator(".st-fw-n").textContent().catch(() => "")) || "").replace(/\s+/g, " ");
  // [CLEAN8] the round count is shown once, in the sample line (no longer in the fairway note or a "rounds" tile)
  const sample = ((await pg.locator(".st-sample").textContent()) || "").replace(/\s+/g, " ").trim();
  ok(/Based on 5 tee shots on par 4s and 5s/.test(n) && /^1 round\b/.test(sample), `${w} ${mode}: n=5 par 4/5 holes · 1 round (foursomes not counted) (${n} | ${sample})`);
  const tiles = ((await pg.locator(".st-tiles").textContent()) || "").replace(/\s+/g, " ");
  // STATS9: was "31 putts / round" — a 15-hole partial scaled to 18 shown as a per-round figure (owner: never present an
  // extrapolation as a round result). Now putts per hole, with the 18-hole figure labelled as an estimate.
  ok(!/\brounds\b/.test(tiles) && /1\.73\s*putts per hole/.test(tiles) && /≈ 31 per 18 \(estimate\)/.test(tiles), `${w} ${mode}: tiles — 1.73 putts per hole, ≈ 31 per 18 labelled an estimate (26 putts over 15 holes), no repeated round count (${tiles})`);
  const opts = await pg.locator("select option").allTextContents();
  ok(opts.includes("Ryder Cup"), `${w} ${mode}: format filter offers Ryder Cup`);
  ok(await noHScroll(pg), `${w} ${mode}: Stats — no horizontal overflow`);
  await shot(pg, `stats_${w}_${mode}`, w === 390);
  await ctx.close();
}

// ===== 5. Final summary: the golfer AND a spectator see the same final =====
A({ type: "cupFinalize", reason: "" }); await sleep(400);
for (const [who, w, h, mode] of [["ann", 390, 844, "coastal"], ["ann", 1280, 860, "apex"], ["spectator", 390, 844, "apex"]]) {
  const ctx = await newCtx(w, h, { mode, seat: who === "ann" }); const pg = await ctx.newPage();
  await pg.goto(`${base}/#/cup/${C}`, { waitUntil: "load" }); await settle(pg); await pg.waitForTimeout(500);
  const fin = pg.locator('[data-testid="cup-final"]');
  ok(await fin.count() === 1, `${who} ${w} ${mode}: final summary visible`);
  const t = ((await fin.textContent()) || "").replace(/\s+/g, " ");
  // [CLEAN8] the result + score show once, on the board; each session's result is on the session strip (the final card
  // no longer repeats either)
  const board = ((await pg.locator(".cupsb").textContent()) || "").replace(/\s+/g, " ");
  const strip = ((await pg.locator(".cuph-sessions").textContent()) || "").replace(/\s+/g, " ");
  ok(/Final results/.test(t) && /Eagles win the Cup/.test(board) && /2½/.test(board) && /Saturday Singles/.test(strip) && /Foursomes/.test(strip) && !/Eagles win/.test(t), `${who} ${w}: final — Eagles win 2½–½ on the board, each session on the strip (${t})`);
  ok(/Top points/.test(t) && /Ann Archer/.test(t), `${who} ${w}: top points list`);
  if (who === "ann") {
    ok(/You went 1–0–1/.test(((await pg.locator('[data-testid="cup-next"]').textContent()) || "")) && !/You went/.test(t), `${w}: Ann's own record (1–0–1) once, in her action card — not repeated in the summary`);
    ok(await pg.locator(".cupfin-hist").count() === 1, `${w}: 'Your matches are in your History' link`);
  } else ok(await pg.locator(".cupfin-hist").count() === 0 && !/You went/.test(t), "spectator: same final, no personal record or History link");
  ok(await noHScroll(pg), `${who} ${w}: hub — no horizontal overflow`);
  await contrast(pg, [".cupfin-h b", ".cupfin-h span", ".cupfin-pr"], `final ${who} ${mode} ${w}`); // [CLEAN8] no session list in the card
  await fin.scrollIntoViewIfNeeded();
  await shot(pg, `cup_final_${who}_${w}_${mode}`, w === 390);
  if (who === "ann" && w === 390) { await pg.locator(".cupfin-hist").click(); await pg.waitForTimeout(900); ok(/#\/history/.test(pg.url()) && await pg.locator(".hist-card").count() === 2, "History link opens History with the two Cup matches"); }
  await ctx.close();
}

admin.close();
await browser.close(); server.close(); await mf.dispose();
console.log(`WS-CUPSTATS running app: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
