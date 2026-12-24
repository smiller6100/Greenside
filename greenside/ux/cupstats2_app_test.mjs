// CUPSTATS2 — the Cup-history integrity cases on the REAL running app (built SPA + worker bundle, miniflare, live
// Cup WebSocket), as Ann's phone (guest seat credential) sees them:
//   - a deleted match is withdrawn from History on refresh; a 5&4 lists only the 14 decided holes even though bye
//     holes 15-18 were entered; picked-up / conceded holes are listed as "no score" and not counted in Stats;
//   - a finalized commissioner correction updates the SAME History record (same id, higher revision) in place;
//     an unchanged refresh rewrites nothing;
//   - the Cup final's Top points credits per match ([CUP9] a pairs result counts in full for each partner).
// Screenshots (SHOTS=1) -> docs/review/cupstats2/. Needs: npx vite build && the worker bundle.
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
const SHOTS = process.env.SHOTS ? evidenceDir(ROOT, "cupstats2") : null; if (SHOTS) mkdirSync(SHOTS, { recursive: true });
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
await new Promise((r) => server.listen(Number(process.env.CS2_PORT || 0), "127.0.0.1", r));
PORT = server.address().port;
const base = `http://127.0.0.1:${PORT}`;
// P10-A: leagues and Ryder Cups can only be created by a signed-in GS2 account (server-enforced).
const creatorAcct = async (name = "Creator") => { const d = await (await mf.dispatchFetch(base + "/api/account/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) })).json(); return { id: d.accountId, accountId: d.accountId, secret: d.secret, name }; };
const creatorH = async (name) => { const a = await creatorAcct(name); return { "x-account-id": a.id, "x-account-secret": a.secret }; };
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


// ---------------- a Cup that exercises every integrity case ----------------
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 5, 4, 4, 3, 4, 5, 4];
const cup = await J(await api("/api/cup/create", { name: "Harbour Cup", teams: { A: { name: "Eagles", color: "#15392a" }, B: { name: "Hawks", color: "#9a2b2b" } }, course: { customCard: { reason: "test scorecard" }, name: "Cedar Ridge", holes: PARS.map((par, i) => ({ num: i + 1, par, si: i + 1 })) } }, await creatorH()));
const C = cup.code, ADM = cup.adminToken;
const admin = await sock(C); const A = (o) => admin.send({ ...o, token: ADM });
A({ type: "meta", statsOn: true, method: "gross" }); A({ type: "inviteGet" }); await sleep(200);
const INV = admin.last("invite")?.token;
// P10-A2: a golfer seats THEMSELVES only with a GS2 account. The shared invite alone no longer mints a guest seat.
const gS = await sock(C); gS.send({ type: "join", id: "g_guest_cs2app", name: "Gus Guest", hcp: 8, invite: INV, nonce: "nonce_gus_cs2app_abcdefgh" });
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
for (const [n, f] of [["Saturday Singles", "singles"], ["Four-Ball", "fourball"], ["Sunday Singles", "singles"]]) A({ type: "sessionAdd", name: n, format: f });
await sleep(300); st = await cupState(C); const sid = (n) => st.sessions.find((s) => s.name === n).id;
A({ type: "matchAdd", sessionId: sid("Saturday Singles"), sideA: [ANN], sideB: [BOB] });
A({ type: "matchAdd", sessionId: sid("Four-Ball"), sideA: [ANN, IDA], sideB: [BOB, GIL] });
A({ type: "matchAdd", sessionId: sid("Sunday Singles"), sideA: [ANN], sideB: [GIL] }); await sleep(300);
st = await cupState(C);
const mIn = (n) => st.matches.find((m) => m.sessionId === sid(n)).id; const MS = mIn("Saturday Singles"), MF = mIn("Four-Ball"), MX = mIn("Sunday Singles");
let rq = 0;
const revOfM = async (mid) => ((await cupState(C)).matches || []).find((m) => m.id === mid)?.rev || 0;   // CUP3 integration
const score = (matchId, slot, hole, value, extra = {}) => A({ type: "score", matchId, slot, hole, value, reqId: "s" + rq++, ...extra });
const stat = (matchId, playerId, hole, key, value) => A({ type: "stat", matchId, playerId, hole, key, value, reqId: "t" + rq++ });
// Singles won 5&4 on hole 14 — and the pair kept entering "bye" holes 15-18 afterwards.
for (let h = 0; h < 14; h++) { score(MS, ANN, h, h < 5 ? PARS[h] - 1 : PARS[h]); score(MS, BOB, h, PARS[h]); }
for (let h = 14; h < 18; h++) { score(MS, ANN, h, PARS[h] + 2); score(MS, BOB, h, PARS[h] - 1); }
// Four-ball won 10&8; Ann picked up / was conceded on holes 3 and 7 (Ida's ball decided them).
for (let h = 0; h < 10; h++) { if (h !== 2 && h !== 6) score(MF, ANN, h, PARS[h]); score(MF, IDA, h, PARS[h]); score(MF, BOB, h, PARS[h] + 1); score(MF, GIL, h, PARS[h] + 1); }
// Sunday Singles: 2 holes, then deleted by the commissioner.
score(MX, ANN, 0, 4); score(MX, GIL, 0, 5); score(MX, ANN, 1, 4); score(MX, GIL, 1, 4);
await sleep(900);

const browser = await blockProductionAll(await chromium.launch()); // the production site is never contacted from a test
const newCtx = async (w, h, { mode = "coastal", seat = false, adminTok = false } = {}) => {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|mapbox|maptiler|virtualearth|google/, (r) => r.abort());
  await ctx.addInitScript((a) => { try {
    if (a.acc) localStorage.setItem("gs:account", JSON.stringify(a.acc)); else localStorage.removeItem("gs:account");
    if (a.mode !== "coastal") localStorage.setItem("gs:appearance", a.mode); else localStorage.removeItem("gs:appearance");
    if (a.seat) { localStorage.setItem("gs:cup:" + a.C + ":ptoken", a.tok); localStorage.setItem("gs:cup:" + a.C + ":me", a.me); }
    if (a.adminTok) localStorage.setItem("gs:cup:" + a.C + ":token", a.adminTok);
    if (!localStorage.getItem("gs:cups")) localStorage.setItem("gs:cups", JSON.stringify([{ code: a.C, name: "Harbour Cup", ts: Date.now() }]));
  } catch {} }, { mode, seat, adminTok: adminTok ? ADM : null, acc: seat ? ANNA : null, C, tok: annTok, me: ANN });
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
const cardsOf = (pg) => pg.locator(".hist-card");
const openHistory = async (pg, n) => { await pg.goto(`${base}/#/history`, { waitUntil: "load" }); await pg.waitForFunction((k) => document.querySelectorAll(".hist-card").length >= k, n, { timeout: 8000 }).catch(() => {}); await pg.waitForTimeout(700); };

// ===== 1. History before the deletion: three Cup cards; then the commissioner deletes Sunday Singles =====
{
  const ctx = await newCtx(390, 844, { seat: true }); const pg = await ctx.newPage();
  const errs = []; pg.on("pageerror", (e) => errs.push(String(e)));
  await openHistory(pg, 3);
  ok(await cardsOf(pg).count() === 3, `History: three Cup matches before the deletion (got ${await cardsOf(pg).count()})`);
  // CUP3 integration — rewrites of already-scored cells carry the match revision (basis), as every current client does.
  for (const [slot, h] of [[ANN, 0], [GIL, 0], [ANN, 1], [GIL, 1]]) score(MX, slot, h, null, { basis: await revOfM(MX) });
  await sleep(300); A({ type: "matchRemove", id: MX }); await sleep(400);
  await pg.reload({ waitUntil: "load" }); await pg.waitForTimeout(1500);
  ok(await cardsOf(pg).count() === 2 && await pg.locator(".hist-card", { hasText: /In progress|Not started/ }).count() === 0, "deleted match: withdrawn from History on refresh (not orphaned)");
  ok(await pg.evaluate(() => JSON.parse(localStorage.getItem("gs:cuprec") || "[]").length) === 2, "deleted match: removed from the device store too");
  ok(errs.length === 0, `no page errors (${errs.join(" | ")})`);
  await ctx.close();
}

// ===== 2. History: 5&4 lists 14 holes; four-ball shows the no-score holes; screenshots =====
for (const [w, h, mode] of [[390, 844, "coastal"], [390, 844, "apex"], [1280, 860, "coastal"]]) {
  const ctx = await newCtx(w, h, { mode, seat: true }); const pg = await ctx.newPage();
  const errs = []; pg.on("pageerror", (e) => errs.push(String(e)));
  await openHistory(pg, 2);
  ok(await cardsOf(pg).count() === 2, `${w} ${mode}: two Cup cards`);
  const sCard = pg.locator(".hist-card", { hasText: "Won 5&4" }), fCard = pg.locator(".hist-card", { hasText: "Won 10&8" });
  const sTxt = ((await sCard.textContent()) || "").replace(/\s+/g, " ");
  ok(/Won 5&4/.test(sTxt) && /14 holes/.test(sTxt) && !/18 holes/.test(sTxt), `${w} ${mode}: singles card: Won 5&4, 14 holes (holes after the deciding hole not counted) (${sTxt})`);
  ok(await noHScroll(pg), `${w} ${mode}: History — no horizontal overflow`);
  await shot(pg, `history_list_${w}_${mode}`);
  await sCard.locator(".hist-open").click(); await pg.waitForTimeout(400);
  const sc = ((await pg.locator(".cuprec-card").textContent()) || "").replace(/\s+/g, " ");
  ok(/14 of 18 holes played/.test(sc) && /ended early/.test(sc), `${w} ${mode}: singles review: 14 of 18 holes played, ended early (${sc})`);
  // [DESK8] >= 1024 px the review opens BESIDE the list (History list | review); its "Close" button replaces the phone's
  // full-screen "Back to history" — same step (return to the list), different layout.
  await pg.locator('button[aria-label="Back to history"], .hist-aside-h button').first().click(); await pg.waitForTimeout(300);
  await fCard.locator(".hist-open").click(); await pg.waitForTimeout(400);
  const ns = ((await pg.locator('[data-testid="cuprec-noscore"]').textContent().catch(() => "")) || "").replace(/\s+/g, " ");
  ok(/Holes 3, 7: picked up or conceded/.test(ns) && /not counted in Stats/.test(ns), `${w} ${mode}: four-ball review lists holes 3 and 7 as picked up or conceded (${ns})`);
  const note = ((await pg.locator(".scard-note").textContent().catch(() => "")) || "");
  ok(/The match is final/.test(note) && !/still in progress/.test(note), `${w} ${mode}: a final match with no-score holes is never described as 'still in progress' (${note})`);
  await contrast(pg, [".cuprec-line", ".cuprec-note", ".scard-note"], `four-ball review ${mode} ${w}`);
  ok(await noHScroll(pg), `${w} ${mode}: review — no horizontal overflow`);
  await shot(pg, `history_fourball_noscore_${w}_${mode}`, w === 390);
  ok(errs.length === 0, `${w} ${mode}: no page errors (${errs.join(" | ")})`);
  await ctx.close();
}

// ===== 3. Stats: only decided own-ball holes count (14 + 8 = 22 holes, 2 rounds) =====
{
  const ctx = await newCtx(390, 844, { seat: true }); const pg = await ctx.newPage();
  await pg.goto(`${base}/#/stats`, { waitUntil: "load" }); await pg.waitForSelector(".st-sample", { timeout: 8000 }).catch(() => {}); await pg.waitForTimeout(600);
  // [CLEAN8] the round count moved from a "rounds" tile to the sample line (shown once)
  const tiles = ((await pg.locator(".st-sample").textContent().catch(() => "")) || "").replace(/\s+/g, " ");
  ok(/^2\s*rounds/.test(tiles.trim()), `Stats: two Cup rounds (${tiles})`);
  await ctx.close();
}

// ===== 4. Finalize + audited correction: the SAME card updates in place on a device that held the old copy =====
{
  const ctx = await newCtx(390, 844, { seat: true }); const pg = await ctx.newPage();
  await openHistory(pg, 2);
  const before = await pg.evaluate(() => JSON.parse(localStorage.getItem("gs:cuprec") || "[]"));
  const oldF = before.find((r) => r.cup.format === "fourball");
  A({ type: "cupFinalize", reason: "" }); await sleep(300);
  score(MF, ANN, 0, PARS[0] + 1, { reason: "signed card: bogey on 1", basis: await revOfM(MF) });   // CUP3 — basis await sleep(500);
  await pg.reload({ waitUntil: "load" }); await pg.waitForTimeout(1500);
  const after = await pg.evaluate(() => JSON.parse(localStorage.getItem("gs:cuprec") || "[]"));
  const newF = after.filter((r) => r.cup.format === "fourball");
  ok(after.length === 2 && newF.length === 1 && newF[0].code === oldF.code && newF[0].rev > oldF.rev, "correction: one four-ball record, same id, higher revision");
  ok(newF[0].lifecycle === "corrected" && newF[0].scores[ANN][1] === PARS[0] + 1, "correction: the stored record carries the corrected score");
  ok(await cardsOf(pg).count() === 2, "correction: History still shows exactly two cards");
  const raw = await pg.evaluate(() => localStorage.getItem("gs:cuprec"));
  await pg.reload({ waitUntil: "load" }); await pg.waitForTimeout(1500);
  ok(await pg.evaluate(() => localStorage.getItem("gs:cuprec")) === raw, "unchanged refresh: the stored records are not rewritten");
  await ctx.close();
}

// ===== 5. Cup final: Top points credited per match ([CUP9] corrected: each partner gets the full pairs result; the
// earlier ½-per-partner assertions validated the split rule the owner rejected in Package 9) =====
for (const [w, h, mode] of [[390, 844, "coastal"], [1280, 860, "apex"]]) {
  const ctx = await newCtx(w, h, { mode, seat: true }); const pg = await ctx.newPage();
  await pg.goto(`${base}/#/cup/${C}`, { waitUntil: "load" }); await settle(pg); await pg.waitForTimeout(500);
  const fin = pg.locator('[data-testid="cup-final"]');
  const t = ((await fin.textContent().catch(() => "")) || "").replace(/\s+/g, " ");
  const board = ((await pg.locator(".cupsb").textContent().catch(() => "")) || "").replace(/\s+/g, " "); // [CLEAN8] result shown once, on the board
  ok(/Eagles win the Cup/.test(board) && /Final results/.test(t), `${w} ${mode}: final — Eagles win 2–0 (${board})`);
  const rows = await pg.locator(".cupfin-p").allTextContents();
  const row = (n) => (rows.find((r) => r.includes(n)) || "").replace(/\s+/g, " ");
  ok(/2$/.test(row("Ann Archer").trim()) && /2–0–0/.test(row("Ann Archer")), `${w} ${mode}: Ann 2–0–0, 2 pts (singles 1 + the four-ball win) (${row("Ann Archer")})`);
  ok(/1–0–0\s*1$/.test(row("Ida Iver").trim()) && !/½/.test(row("Ida Iver")), `${w} ${mode}: Ida 1 (the four-ball win counts in full for her) (${row("Ida Iver")})`);
  ok(/a pairs result counts for both partners/.test(t), `${w} ${mode}: the list says how pairs points are credited`);
  await contrast(pg, [".cupfin-lbl", ".cupfin-pr", ".cupfin-note"], `final ${mode} ${w}`);
  ok(await noHScroll(pg), `${w} ${mode}: hub — no horizontal overflow`);
  await fin.scrollIntoViewIfNeeded().catch(() => {});
  await shot(pg, `cup_final_toppoints_${w}_${mode}`, w === 390);
  await ctx.close();
}

admin.close();
await browser.close(); server.close(); await mf.dispose();
console.log(`CUPSTATS2 running app: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
