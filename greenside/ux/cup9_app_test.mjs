// CUP9 — running-app gate (built SPA + real Worker and Durable Objects in miniflare, WebSocket proxy that forwards the
// subprotocol like Cloudflare). What a golfer, a commissioner and the clubhouse screen actually see:
//   G1 golfer (seat credential) on a match Scorecard: "Concede a hole or the match" opens a sheet with a visible 44x44
//      X (aria-label Close); Escape and X close it WITHOUT acting; "Concede hole N" records it; the concession is
//      listed with Withdraw; Withdraw takes it back
//   G2 commissioner: the WHS allowance line under Handicaps; Finalize asks what to do with the match under way
//      (Halve / Leader wins) and the final card states the policy
//   G3 Cup final: Top points says a pairs result counts for both partners
//   G4 clubhouse display (#/tv/<org>/<key>): tournament boards live over a socket (no /tv-tour polling while
//      connected), a score appears without a reload, rotating the key revokes the screen
//   + 390x844 / 320x700 / 1280x860, signature / daylight / battery; no horizontal overflow; contrast; no page errors
// Screenshots -> docs/review/cup9/. Build first: npx vite build; npx esbuild worker/index.ts ... worker_bundle.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { evidenceDir } from "./evidence_dir.mjs";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { blockProductionAll } from "./p12_netguard.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = process.env.CUP9_SHOTS === "0" ? null : evidenceDir(ROOT, "cup9"); if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1", SPECT_GAP_MS: "300" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
let PORT = 0, ipn = 0;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".webmanifest": "application/manifest+json", ".ico": "image/x-icon", ".woff2": "font/woff2" };
const apiLog = [];
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, "http://x");
    if (u.pathname.startsWith("/api")) {
      apiLog.push({ t: Date.now(), path: u.pathname });
      const c = []; for await (const x of req) c.push(x);
      const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: { ...req.headers, "cf-connecting-ip": `203.0.113.${(++ipn) % 250 + 1}` }, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) });
      res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return;
    }
    let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
    res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p));
  } catch (e) { res.statusCode = 500; res.end(String(e)); }
});
const wss = new WebSocketServer({ noServer: true, handleProtocols: (set) => (set.has("gs2-spect.1") ? "gs2-spect.1" : false) });
const upgrades = [];
server.on("upgrade", async (req, socket, head) => {
  const u = new URL(req.url, "http://x");
  let r;
  try { r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": `203.0.113.${(++ipn) % 250 + 1}`, ...(req.headers["sec-websocket-protocol"] ? { "Sec-WebSocket-Protocol": req.headers["sec-websocket-protocol"] } : {}) } }); }
  catch { socket.destroy(); return; }
  upgrades.push({ path: u.pathname, status: r.status });
  if (!r.webSocket) { socket.write(`HTTP/1.1 ${r.status} Refused\r\nConnection: close\r\n\r\n`); socket.destroy(); return; }
  const mws = r.webSocket; mws.accept();
  wss.handleUpgrade(req, socket, head, (client) => {
    mws.addEventListener("message", (e) => { try { client.send(String(e.data)); } catch { /* */ } });
    mws.addEventListener("close", () => { try { client.close(); } catch { /* */ } });
    client.on("message", (d) => { try { mws.send(d.toString()); } catch { /* */ } });
    client.on("close", () => { try { mws.close(); } catch { /* */ } });
  });
});
await new Promise((r) => server.listen(Number(process.env.CUP9_PORT || 0), "127.0.0.1", r));
PORT = server.address().port;
const base = `http://127.0.0.1:${PORT}`;
// P10-A: leagues and Ryder Cups can only be created by a signed-in GS2 account (server-enforced).
const creatorAcct = async (name = "Creator") => { const d = await (await mf.dispatchFetch(base + "/api/account/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) })).json(); return { id: d.accountId, accountId: d.accountId, secret: d.secret, name }; };
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return {}; } };
const api = (p, b, h = {}) => mf.dispatchFetch(base + p, { method: b ? "POST" : "GET", headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${(++ipn) % 250 + 1}`, ...h }, body: b ? JSON.stringify(b) : undefined });
async function sock(path) {
  const r = await mf.dispatchFetch(base + path, { headers: { Upgrade: "websocket" } });
  const ws = r.webSocket; ws.accept(); const msgs = [];
  ws.addEventListener("message", (e) => { try { msgs.push(JSON.parse(e.data)); } catch {} });
  return { ws, msgs, send: (o) => ws.send(JSON.stringify(o)), last: (t) => msgs.filter((m) => m.type === t).pop(), close: () => { try { ws.close(); } catch {} } };
}
const cupState = async (code) => J(await api(`/api/cup/${code}`));

// ---------------- a Cup: Ann's singles under way, a four-ball final ----------------
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 5, 4, 4, 3, 4, 5, 4];
const CUPC = await creatorAcct("Cup Commissioner"); // P10-A: the Cup is created by (and commissioned to) this account, signed in on the commissioner's screens
const cup = await J(await api("/api/cup/create", { name: "Harbour Cup", teams: { A: { name: "Eagles", color: "#15392a" }, B: { name: "Hawks", color: "#9a2b2b" } }, course: { customCard: { reason: "test scorecard" }, name: "Cedar Ridge", holes: PARS.map((par, i) => ({ num: i + 1, par, si: i + 1 })) } }, { "x-account-id": CUPC.id, "x-account-secret": CUPC.secret }));
const C = cup.code, ADM = cup.adminToken;
const admin = await sock(`/api/cup/${C}`); const A = (o) => admin.send({ ...o, token: ADM });
A({ type: "meta", method: "low" }); A({ type: "inviteGet" }); await sleep(200);
const INV = admin.last("invite")?.token;
// P10-A2: a guest can't seat themselves with the invite; the commissioner seats Ann (guest) on her device.
const annS = await sock(`/api/cup/${C}`); annS.send({ type: "join", token: ADM, id: "g_ann_cup9", name: "Ann Archer", hcp: 10.4, nonce: "nonce_ann_cup9app_abcdefg" });
for (let t0 = Date.now(); !annS.last("youare") && Date.now() - t0 < 5000;) await sleep(20);
const ANN = "g_ann_cup9", annTok = annS.last("youare")?.token;
ok(!!annTok, "setup: Ann's seat credential");
A({ type: "rosterAdd", players: [{ name: "Bob Baker", hcp: 4, team: "B" }, { name: "Ida Iver", hcp: 5, team: "A" }, { name: "Gil Grant", hcp: 10, team: "B" }] }); await sleep(250);
let st = await cupState(C);
const id = (n) => st.roster.find((p) => p.name === n).id; const BOB = id("Bob Baker"), IDA = id("Ida Iver"), GIL = id("Gil Grant");
A({ type: "rosterUpdate", id: ANN, team: "A" });
for (const [n, f] of [["Saturday Singles", "singles"], ["Four-Ball", "fourball"]]) A({ type: "sessionAdd", name: n, format: f });
await sleep(300); st = await cupState(C); const sid = (n) => st.sessions.find((s) => s.name === n).id;
A({ type: "matchAdd", sessionId: sid("Saturday Singles"), sideA: [ANN], sideB: [BOB] });
A({ type: "matchAdd", sessionId: sid("Four-Ball"), sideA: [ANN, IDA], sideB: [BOB, GIL] }); await sleep(300);
st = await cupState(C);
const mIn = (n) => st.matches.find((m) => m.sessionId === sid(n)).id; const MS = mIn("Saturday Singles"), MF = mIn("Four-Ball");
let rq = 0;
const score = (matchId, slot, hole, value) => A({ type: "score", matchId, slot, hole, value, reqId: "s" + rq++ });
for (let h = 0; h < 3; h++) { score(MS, ANN, h, PARS[h]); score(MS, BOB, h, PARS[h]); }
for (let h = 0; h < 2; h++) { score(MF, ANN, h, PARS[h]); score(MF, IDA, h, PARS[h]); score(MF, BOB, h, PARS[h] + 1); score(MF, GIL, h, PARS[h] + 1); }
await sleep(300);
A({ type: "concedeMatch", matchId: MF, side: "B", reqId: "cm1" }); await sleep(300);

const errs = [];
const newCtx = async (b, w, h, { mode = "coastal", seat = false, adminTok = false } = {}) => {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await ctx.addInitScript((a) => { try {
    if (a.acc) localStorage.setItem("gs:account", JSON.stringify(a.acc)); else localStorage.removeItem("gs:account");
    if (a.mode !== "coastal") localStorage.setItem("gs:appearance", a.mode); else localStorage.removeItem("gs:appearance");
    if (a.seat) { localStorage.setItem("gs:cup:" + a.C + ":ptoken", a.tok); localStorage.setItem("gs:cup:" + a.C + ":me", a.me); }
    if (a.adminTok) localStorage.setItem("gs:cup:" + a.C + ":token", a.adminTok);
    localStorage.setItem("gs:cups", JSON.stringify([{ code: a.C, name: "Harbour Cup", ts: Date.now() }]));
  } catch {} }, { mode, seat, adminTok: adminTok ? ADM : null, acc: adminTok ? CUPC : null, C, tok: annTok, me: ANN });
  return ctx;
};
const settle = async (pg) => { await pg.waitForSelector(".cuph, .cup-panel, .cup9-conc", { timeout: 10000 }).catch(() => {}); await pg.waitForSelector(".cup-conn", { state: "detached", timeout: 8000 }).catch(() => {}); await pg.waitForTimeout(500); };
const shot = async (pg, name) => { if (!SHOTS) return; await pg.screenshot({ path: join(SHOTS, name + ".jpg"), type: "jpeg", quality: 78 }); };
const noHScroll = (pg) => pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const SAMPLE = (sels) => {
  const rgb = (s) => { const m = String(s).match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(",").map((x) => parseFloat(x)); return (p[3] === undefined || p[3] > 0.5) ? [p[0], p[1], p[2]] : null; };
  const bgOf = (el) => { let n = el; while (n && n !== document.documentElement) { const cs = getComputedStyle(n); const c = rgb(cs.backgroundColor); if (c) return c; n = n.parentElement; } return rgb(getComputedStyle(document.body).backgroundColor) || [255, 255, 255]; };
  const L = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const out = [];
  for (const sel of sels) { const els = [...document.querySelectorAll(sel)].slice(0, 3); if (!els.length) { out.push({ sel, missing: true }); continue; } let worst = 99; for (const el of els) { const fg = rgb(getComputedStyle(el).color) || [0, 0, 0]; const bg = bgOf(el); const a = L(fg), b = L(bg); worst = Math.min(worst, (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)); } out.push({ sel, r: worst }); }
  return out;
};
const contrast = async (pg, sels, tag) => { for (const s of await pg.evaluate(SAMPLE, sels)) { if (s.missing) { ok(false, `contrast ${tag}: ${s.sel} missing`); continue; } ok(s.r >= 4.5, `contrast ${tag} ${s.sel} ${s.r.toFixed(2)}:1`); } };

const browser = await blockProductionAll(await chromium.launch()); // the production site is never contacted from a test
const MODES = ["coastal", "apex", "lowpower"];
const SIZES = [[390, 844], [320, 700], [1280, 860]];

// ===== G1 golfer concession =====
console.log("G1 golfer concession");
let first = true;
for (const [w, h] of SIZES) for (const mode of (w === 390 ? MODES : ["coastal"])) {
  const tag = `${w} ${mode}`;
  const ctx = await newCtx(browser, w, h, { mode, seat: true }); const pg = await ctx.newPage();
  pg.on("pageerror", (e) => errs.push(`${tag}: ${e.message}`));
  await pg.goto(`${base}/#/cup/${C}?match=${MS}`, { waitUntil: "load" }); await settle(pg);
  const link = pg.locator(".cup9-conc-open");
  ok(await link.isVisible().catch(() => false), `${tag}: the Scorecard offers "Concede a hole or the match"`);
  const lb = await link.boundingBox(); ok(lb && lb.height >= 44, `${tag}: the link is a 44px target (${lb?.height})`);
  await link.scrollIntoViewIfNeeded().catch(() => {});
  ok(await noHScroll(pg), `${tag}: scorecard: no horizontal overflow`);
  if (SHOTS) await shot(pg, `cup9_scorecard_concede_link_${w}_${mode}`);
  await link.click(); await pg.waitForSelector(".cup9-sheet", { timeout: 3000 }).catch(() => {});
  const x = pg.locator(".cup9-sheet .cup9-x");
  const xb = await x.boundingBox();
  ok(xb && xb.width >= 43.5 && xb.height >= 43.5 && (await x.getAttribute("aria-label")) === "Close", `${tag}: the sheet has a visible 44x44 X labelled Close (${xb?.width}x${xb?.height})`);
  ok(/Concede hole 4/.test(await pg.locator(".cup9-sheet").textContent()), `${tag}: the hole in play (4) is offered`);
  if (SHOTS) await shot(pg, `cup9_concede_sheet_${w}_${mode}`);
  await contrast(pg, [".cup9-conc-intro"], `sheet ${tag}`);
  await pg.keyboard.press("Escape"); await pg.waitForTimeout(250);
  ok(await pg.locator(".cup9-sheet").count() === 0, `${tag}: Escape closes the sheet`);
  ok(await pg.evaluate(() => document.activeElement?.classList.contains("cup9-conc-open")), `${tag}: focus returns to the link`);
  await link.click(); await pg.waitForSelector(".cup9-sheet"); await x.click(); await pg.waitForTimeout(250);
  ok(await pg.locator(".cup9-sheet").count() === 0, `${tag}: the X closes the sheet`);
  st = await cupState(C);
  ok(!st.matches.find((m) => m.id === MS).conc, `${tag}: closing the sheet recorded nothing`);
  if (first) {
    first = false;
    await link.click(); await pg.waitForSelector(".cup9-sheet");
    await pg.locator(".cup9-sheet button", { hasText: "Concede hole 4" }).click(); await pg.waitForTimeout(600);
    st = await cupState(C);
    ok(st.matches.find((m) => m.id === MS).conc?.["3"] === "A", "G1 Ann concedes hole 4 (recorded for her side)");
    const li = pg.locator(".cup9-conc-list li").first();
    ok(/Eagles conceded hole 4/.test(await li.textContent().catch(() => "")), "G1 the concession is listed on the scorecard");
    if (SHOTS) { await li.scrollIntoViewIfNeeded().catch(() => {}); await shot(pg, `cup9_concession_listed_${w}_${mode}`); }
    await li.locator("button", { hasText: "Withdraw" }).click(); await pg.waitForTimeout(600);
    st = await cupState(C);
    ok(!st.matches.find((m) => m.id === MS).conc, "G1 Withdraw takes it back");
  }
  await ctx.close();
}

// ===== G2 commissioner: WHS line + finalize policy =====
console.log("G2 commissioner");
for (const [w, h] of SIZES) for (const mode of (w === 390 ? MODES : ["coastal"])) {
  const tag = `${w} ${mode}`;
  const ctx = await newCtx(browser, w, h, { mode, adminTok: true }); const pg = await ctx.newPage();
  pg.on("pageerror", (e) => errs.push(`${tag}: ${e.message}`));
  await pg.goto(`${base}/#/cup/${C}`, { waitUntil: "load" }); await settle(pg);
  await pg.locator('[data-testid="cup-next"]').first().click().catch(() => {}); await pg.waitForTimeout(400);
  const ev = pg.locator(".cuc-head", { hasText: "Event settings" }).first();
  if (!(await pg.locator('[data-testid="cup9-whs"]').isVisible().catch(() => false))) { await ev.click().catch(() => {}); await pg.waitForTimeout(300); }
  const whs = pg.locator('[data-testid="cup9-whs"]');
  ok(/four-ball 90%/.test(await whs.textContent().catch(() => "")), `${tag}: Handicaps shows the WHS allowances`);
  if (SHOTS) { await whs.scrollIntoViewIfNeeded().catch(() => {}); await shot(pg, `cup9_whs_line_${w}_${mode}`); }
  await contrast(pg, ['[data-testid="cup9-whs"]'], `whs ${tag}`);
  if (!(await pg.locator(".cupl-finalbtn").isVisible().catch(() => false))) { await pg.locator(".cuc-head", { hasText: /Finali/ }).first().click().catch(() => {}); await pg.waitForTimeout(300); }
  await pg.locator(".cupl-finalbtn").click().catch(() => {}); await pg.waitForTimeout(300);
  const pol = pg.locator(".cup9-pol");
  ok(await pol.isVisible().catch(() => false), `${tag}: finalize asks what to do with the match under way`);
  const opts = pol.locator(".cup9-pol-opt");
  ok(await opts.count() === 2 && /Halve/.test(await opts.nth(0).textContent()) && /Leader wins/.test(await opts.nth(1).textContent()), `${tag}: two clear choices`);
  for (const b of await opts.all()) { const bb = await b.boundingBox(); ok(bb && bb.height >= 44, `${tag}: choice is a 44px target`); }
  ok(await noHScroll(pg), `${tag}: setup: no horizontal overflow`);
  if (SHOTS) { await pol.scrollIntoViewIfNeeded().catch(() => {}); await shot(pg, `cup9_finalize_policy_${w}_${mode}`); }
  await pg.locator("button", { hasText: "Cancel" }).first().click().catch(() => {});
  await ctx.close();
}
// finalize with Leader wins, then check the final card and Top points
{
  const ctx = await newCtx(browser, 390, 844, { adminTok: true }); const pg = await ctx.newPage();
  await pg.goto(`${base}/#/cup/${C}`, { waitUntil: "load" }); await settle(pg);
  await pg.locator('[data-testid="cup-next"]').first().click().catch(() => {}); await pg.waitForTimeout(400);
  if (!(await pg.locator(".cupl-finalbtn").isVisible().catch(() => false))) { await pg.locator(".cuc-head", { hasText: /Finali/ }).first().click().catch(() => {}); await pg.waitForTimeout(300); }
  await pg.locator(".cupl-finalbtn").click(); await pg.waitForTimeout(300);
  await pg.locator(".cup9-pol-opt", { hasText: "Leader wins" }).click();
  const reason = pg.locator(".cupl-final textarea, .cupl-final input").first();
  if (await reason.count()) await reason.fill("Darkness").catch(() => {});
  await pg.locator("button.primary", { hasText: "Finalize the Cup" }).click(); await pg.waitForTimeout(700);
  st = await cupState(C);
  ok(st.finalizedAt && st.unfinished === "asis", `G2 finalize records "leader wins" (${st.unfinished})`);
  ok(/side ahead won the point/.test(await pg.locator('[data-testid="cup9-policy"]').textContent().catch(() => "")), "G2 the final card states the policy");
  if (SHOTS) await shot(pg, "cup9_finalized_policy_390_signature");
  await ctx.close();
}
console.log("G3 Cup final");
for (const mode of MODES) {
  const ctx = await newCtx(browser, 390, 844, { mode, seat: true }); const pg = await ctx.newPage();
  pg.on("pageerror", (e) => errs.push(`final ${mode}: ${e.message}`));
  await pg.goto(`${base}/#/cup/${C}`, { waitUntil: "load" }); await settle(pg);
  const fin = pg.locator('[data-testid="cup-final"]');
  const t = ((await fin.textContent().catch(() => "")) || "").replace(/\s+/g, " ");
  ok(/a pairs result counts for both partners/.test(t), `${mode}: Top points explains the pairs credit`);
  const rows = await pg.locator(".cupfin-p").allTextContents();
  const row = (n) => (rows.find((r) => r.includes(n)) || "").replace(/\s+/g, " ").trim();
  ok(/1$/.test(row("Ida Iver")) && !/½/.test(row("Ida Iver")), `${mode}: Ida is credited the full four-ball point (${row("Ida Iver")})`);
  if (SHOTS) { await fin.scrollIntoViewIfNeeded().catch(() => {}); await shot(pg, `cup9_final_toppoints_390_${mode}`); }
  await ctx.close();
}

// ===== G4 clubhouse display =====
console.log("G4 clubhouse display");
const acct = async (n) => { const d = await J(await api("/api/account/create", { name: n })); return { id: d.accountId, secret: d.secret }; };
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
const OWN = await acct("Owner");
const org = (await J(await api("/api/org/create", { name: "Harbour Club" }, auth(OWN)))).orgId;
const COURSE = { customCard: { reason: "test scorecard" }, id: "hc1", name: "Harbour Links", teeName: "Blue", layout: "18", holeNums: PARS.map((_, i) => i + 1), pars: PARS, si: PARS.map((_, i) => i + 1), yards: PARS.map(() => 380), rating: 72, slope: 128 };
const TC = (await J(await api(`/api/org/${org}/tournament`, { cfg: { name: "Harbour Open", startsAt: Date.now() + 3600000, course: COURSE, format: "net", groupSize: 4, checkin: "off" } }, auth(OWN)))).code;
const adm = (b) => api(`/api/org/${org}/tournament/${TC}/admin`, b, auth(OWN)).then(J);
await adm({ action: "publish" });
const lead = await acct("Lead");
const reg = await J(await api(`/api/tournament/${TC}/register`, { name: "Lena Lord", hcpIndex: 12 }, auth(lead)));
for (let k = 0; k < 3; k++) await adm({ action: "addPlayer", name: `Player ${k + 1}`, hcpIndex: 5 + k, opId: `c9a-${k}` });
await adm({ action: "drawGroups", order: "registration" }); await adm({ action: "start" });
await api(`/api/org/${org}/tournament/${TC}/share`, { action: "settings", display: true }, auth(OWN));
let tvk = (await J(await api(`/api/org/${org}/tv-key`, {}, auth(OWN)))).key;
const pl = await J(await api(`/api/tournament/${TC}/play`, {}, auth(lead)));
const scorer = (await mf.dispatchFetch(`${base}/api/round/${TC}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; scorer.accept();
scorer.send(JSON.stringify({ type: "identify", pid: pl.pid, sk: pl.sk, rid: 1 })); await sleep(300);
for (const [w, h, mode] of [[1280, 720, "coastal"], [1280, 720, "apex"], [1280, 720, "lowpower"], [390, 844, "coastal"]]) {
  const tag = `tv ${w} ${mode}`;
  const ctx = await newCtx(browser, w, h, { mode }); const pg = await ctx.newPage();
  pg.on("pageerror", (e) => errs.push(`${tag}: ${e.message}`));
  await pg.addInitScript(() => { window.__GS2_SPECT_TIMING__ = { hiddenGraceMs: 500 }; });
  const u0 = upgrades.length;
  await pg.goto(`${base}/#/tv/${org}/${tvk}`, { waitUntil: "load" });
  await pg.waitForSelector(".t5-tvslide, .pz-tv-empty, .pz-tv", { timeout: 8000 }).catch(() => {});
  await pg.waitForTimeout(1500);
  ok(upgrades.slice(u0).some((u) => u.path.endsWith("/tv-live") && u.status === 101), `${tag}: the tournament board connects over the display socket`);
  const t0 = apiLog.length;
  await pg.waitForTimeout(2500);
  ok(!apiLog.slice(t0).some((x) => /tv-tour|\/tv$/.test(x.path)), `${tag}: no HTTP board reads while the screen is live`);
  ok(await noHScroll(pg), `${tag}: no horizontal overflow`);
  if (SHOTS) {
    // show the tournament slide for the screenshot
    for (let i = 0; i < 25 && !(await pg.locator(".t5-tvslide").isVisible().catch(() => false)); i++) await pg.waitForTimeout(1000);
    await shot(pg, `cup9_clubtv_${w}_${mode}`);
  }
  await ctx.close();
}
// a score reaches the open screen without a reload; rotating the key revokes it
{
  const ctx = await newCtx(browser, 1280, 720); const pg = await ctx.newPage();
  await pg.goto(`${base}/#/tv/${org}/${tvk}`, { waitUntil: "load" }); await pg.waitForTimeout(1500);
  const t0 = apiLog.length;
  scorer.send(JSON.stringify({ type: "op", op: { opId: "op_tv1", kind: "score", player: pl.pid, hole: 1, value: 4, scorer: "dev", seq: 1, basis: 0 } }));
  let seen = false;
  for (let i = 0; i < 25 && !seen; i++) { await pg.waitForTimeout(1000); seen = await pg.evaluate(() => /L\.L\.[^\n]*\b1\b/.test(document.body.innerText) || [...document.querySelectorAll(".t5-tvslide")].some((e) => /\b1\b/.test(e.textContent || ""))); }
  ok(seen, "G4 the score appears on the screen without a reload");
  ok(!apiLog.slice(t0).some((x) => /tv-tour/.test(x.path)), "G4 delivered by the socket (no tv-tour read)");
  await api(`/api/org/${org}/tv-key`, {}, auth(OWN));
  await pg.waitForTimeout(1500);
  const body = await pg.evaluate(() => document.body.innerText);
  ok(/no longer active/.test(body) && (await pg.locator(".t5-tvslide").count()) === 0, "G4 rotating the display key revokes the open screen at once");
  if (SHOTS) await shot(pg, "cup9_clubtv_revoked_1280_signature");
  await ctx.close();
}

ok(errs.length === 0, `no page errors (${errs.slice(0, 3).join(" | ")})`);
await browser.close(); admin.close(); annS.close(); try { scorer.close(); } catch {}
await mf.dispose(); server.close();
console.log(`\ncup9_app: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
