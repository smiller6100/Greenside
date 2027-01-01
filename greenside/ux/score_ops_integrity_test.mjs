// A1 — SCORE-OPERATION INTEGRITY, running app + REAL backend, with failure injection.
//
// The SPA (dist/) talks to the real worker (miniflare: CupEvent + GolfRound DOs) through a local proxy that can
//   * drop the server's acks              (submit landed, ack lost)
//   * close every live WebSocket and refuse new ones   (disconnect / offline, together with context.setOffline)
// Every assertion about saved data reads AUTHORITATIVE storage (GET /api/cup/:code, the GolfRound state).
//
// Ryder Cup (shared ScoreEditor from the Scorecard tab, durable outbox via lib/cupOps):
//   1 after submit, before ack: the editor + card show "pending", never "saved"; refresh while pending keeps it;
//     reconnect replays, the duplicate ack clears it, the stored value is applied once
//   2 disconnect before submit: strokes + putts + "missed, side unknown" are kept on this device ("On this
//     device"), Save & next still works (durably queued), switching holes / closing the editor keeps the pending
//     badge + banner; reconnect replays in order and storage matches exactly
//   3 rejected score + rejected statistic (finalize while offline + stats turned off): editor lists both with
//     Try again / Discard, Save & next disabled, Close says not everything is saved, card cell + banner persist
//     after closing; after the commissioner reopens, Try again saves both (no duplicates)
//   4 putts > strokes: lowering strokes below putts is STAGED (not sent — WS-SV) and prompts the fix; set putts /
//     keep strokes / clear putts each resolve it; score-only edit keeps putts
//   5 account transition: an op queued under one account is NOT replayed after switching accounts; it is replayed
//     when the original account returns
// Everyday round (useRound outbox): offline entry shows "On this device" and still advances; a real server
//   refusal (putts > strokes another device recorded) appears in the editor with Try again / Discard.
// Screenshots (390x844, signature + daylight) -> docs/review/scoreops/.
// Run (after `npx vite build` + the worker bundle): node ux/score_ops_integrity_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { evidenceDir } from "./evidence_dir.mjs";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) { PASS++; } else { FAIL++; console.log("  FAIL:", m); } };
const _t0 = Date.now(); const log = (...a) => console.log("[" + ((Date.now() - _t0) / 1000).toFixed(1) + "s]", ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "scoreops"); mkdirSync(SHOTS, { recursive: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;

// ---- failure-injecting proxy ----
const INJ = { dropAcks: false, blockWs: false, acksDropped: 0 };
const clients = new Set();
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => {
  if (INJ.blockWs) { socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, async (client) => {
    clients.add(client); client.on("close", () => clients.delete(client));
    const early = []; let mws = null; const onC = (d) => { const s = typeof d === "string" ? d : d.toString(); if (mws) { try { mws.send(s); } catch {} } else early.push(s); }; client.on("message", onC);
    try {
      const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": "203.0.113.9" } }); mws = r.webSocket; if (!mws) { client.close(); return; } mws.accept();
      mws.addEventListener("message", (e) => {
        if (INJ.dropAcks) { try { const d = JSON.parse(e.data); if (d.type === "ack" || d.type === "opAck") { INJ.acksDropped++; return; } } catch {} }
        try { client.send(e.data); } catch {}
      });
      mws.addEventListener("close", () => { try { client.close(); } catch {} });
      for (const s of early.splice(0)) { try { mws.send(s); } catch {} }
      client.on("close", () => { try { mws.close(); } catch {} });
    } catch { try { client.close(); } catch {} }
  });
});
const killSockets = () => { for (const c of [...clients]) { try { c.terminate(); } catch {} } };
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
// P10-A: leagues and Ryder Cups can only be created by a signed-in GS2 account (server-enforced).
const creatorAcct = async (name = "Creator") => { const d = await (await mf.dispatchFetch(base + "/api/account/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) })).json(); return { id: d.accountId, accountId: d.accountId, secret: d.secret, name }; };
const creatorH = async (name) => { const a = await creatorAcct(name); return { "x-account-id": a.id, "x-account-secret": a.secret }; };
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status }; } };
let ipn = 40; const fip = () => `198.51.100.${(++ipn) % 250 + 1}`;
const post = async (p, b, h = {}) => J(await mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": fip(), ...h }, body: JSON.stringify(b || {}) }));
const get = async (p) => J(await mf.dispatchFetch(base + p, { headers: { "cf-connecting-ip": fip() } }));

// ---- seed: accounts, one Singles Cup (Sam's ACCOUNT seat vs Bo), stats on, personal entry ----
const PARS = [4, 5, 4, 3, 4, 4, 5, 4, 4, 4, 5, 4, 3, 4, 4, 5, 4, 4];
const card = PARS.map((par, i) => ({ num: i + 1, par, yards: par === 3 ? 170 : 380, si: i + 1 }));
const signup = async (username, name) => post("/api/account/signup", { username, password: "secret123", name });
const SAM = await signup("opssam", "Sam Miller"), ALEX = await signup("opsalex", "Alex Reed");
ok(SAM.ok && ALEX.ok, "setup: real accounts");
const accOf = (a, name, username) => ({ id: a.accountId, secret: a.secret, name, username });
async function cupSock(c) {
  const r = await mf.dispatchFetch(`${base}/api/cup/${c}`, { headers: { Upgrade: "websocket" } });
  const ws = r.webSocket; ws.accept(); const msgs = [];
  ws.addEventListener("message", (e) => { try { msgs.push(JSON.parse(e.data)); } catch {} });
  return { ws, msgs, send: (o) => ws.send(JSON.stringify(o)) };
}
const cup = await post("/api/cup/create", { name: "Ops Cup", method: "low", teams: { A: { name: "Team USA", color: "#15392a" }, B: { name: "Europe", color: "#1e5fa8" } }, course: { customCard: { reason: "test scorecard" }, name: "Ops GC", where: "", holes: card } }, await creatorH());
const C = cup.code, ADM = cup.adminToken;
const adm = await cupSock(C); const A = (o) => adm.send({ ...o, token: ADM });
A({ type: "meta", statsOn: true, statEntryMode: "personal" });
A({ type: "rosterAdd", reqId: "seed", players: [{ name: "Sam Miller", acctId: SAM.accountId, hcp: 10, team: "A" }, { name: "Bo Larsen", hcp: 4, team: "B" }] });
await sleep(300);
let cst = await get(`/api/cup/${C}`);
const ME = "acct_" + SAM.accountId, BO = cst.roster.find((p) => p.name.startsWith("Bo")).id;
A({ type: "sessionAdd", name: "Sunday Singles", format: "singles" }); await sleep(150);
cst = await get(`/api/cup/${C}`);
A({ type: "matchAdd", sessionId: cst.sessions[0].id, sideA: [ME], sideB: [BO] }); await sleep(150);
for (let h = 0; h < 3; h++) { A({ type: "score", matchId: (await get(`/api/cup/${C}`)).matches[0].id, slot: ME, hole: h, value: 4 }); }
await sleep(300);
cst = await get(`/api/cup/${C}`); const MID = cst.matches[0].id;
const cupScore = async (h) => (await get(`/api/cup/${C}`)).matches[0].scores[ME]?.[h - 1] ?? null;
const cupStat = async (h) => (await get(`/api/cup/${C}`)).matches[0].stats?.[ME]?.[h - 1] || {};
log("seeded cup", C);

const browser = await blockProductionAll(await chromium.launch()); // the production site is never contacted from a test
async function openCup(acc = accOf(SAM, "Sam Miller", "opssam")) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|services\.arcgis/, (r) => r.abort());
  await ctx.route(/\/api\/(holemap|weather|geocode|courses)/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"available":false}' }));
  await ctx.addInitScript(([acc]) => { if (sessionStorage.getItem("__init")) return; sessionStorage.setItem("__init", "1"); if (acc) localStorage.setItem("gs:account", JSON.stringify(acc)); }, [acc]);
  const pg = await ctx.newPage(); pg.setDefaultTimeout(6000);
  const errs = []; pg.on("pageerror", (e) => errs.push(String(e).slice(0, 160)));
  await gotoCard(pg);
  return { ctx, pg, errs };
}
async function gotoCard(pg, reload = false) {
  await pg.goto(`${base}/#/cup/${C}`, { waitUntil: "domcontentloaded", timeout: 20000 });
  if (reload) await pg.reload({ waitUntil: "domcontentloaded", timeout: 20000 });   // a REAL page reload (JS state gone)
  await pg.waitForSelector(".cuph", { timeout: 10000 }).catch(() => {});
  await pg.waitForFunction((c) => !!localStorage.getItem("gs:cup:" + c + ":ptoken"), C, { timeout: 8000 }).catch(() => {});
  await pg.waitForTimeout(400);
  await pg.click(".cuph-next").catch(() => {});
  await pg.waitForSelector(".hx-seg", { timeout: 8000 }).catch(() => {});
  await pg.locator(".oc-nav button", { hasText: "Scorecard" }).click().catch(() => {});
  await pg.waitForTimeout(500);
}
const cellBtn = (pg, h, who = "Sam") => pg.locator(`button.scard-tap[aria-label^="Edit Hole ${h}, ${who}"]`).first();
const cellTd = (pg, h, who = "Sam") => pg.locator(`td:has(> button.scard-tap[aria-label^="Edit Hole ${h}, ${who}"])`).first();
const ED = ".score-editor";
const chip = (pg, what) => pg.locator(`${ED} .se-op[aria-label^="${what}:"]`).first().getAttribute("data-op").catch(() => null);
async function shot(pg, name) {
  for (const ap of ["coastal", "apex"]) {
    await pg.evaluate((a) => { document.documentElement.setAttribute("data-appearance", a); }, ap);
    await pg.waitForTimeout(150);
    await pg.screenshot({ path: join(SHOTS, `${name}_${ap}.png`) });
  }
  await pg.evaluate(() => document.documentElement.setAttribute("data-appearance", "coastal"));
}
async function goOffline(ctx, pg) { INJ.blockWs = true; await ctx.setOffline(true); killSockets(); await pg.waitForSelector(".cup-conn, .live:not(.on)", { timeout: 6000 }).catch(() => {}); await pg.waitForTimeout(400); }
async function goOnline(ctx) { INJ.blockWs = false; await ctx.setOffline(false); }
const smallTextContrast = (pg) => pg.evaluate(() => {
  const lum = (c) => { const unit = /^color\(srgb/.test(c); const m = c.replace(/^color\(srgb/, "").match(/[\d.]+/g); if (!m) return 1; const [r, g, b] = m.slice(0, 3).map((x) => { const v = unit ? Number(x) : Number(x) / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const bgOf = (el) => { while (el) { const c = getComputedStyle(el).backgroundColor; if (c && !/rgba\(0, 0, 0, 0\)|transparent/.test(c) && !/rgba\([^)]*, 0\)$/.test(c)) return c; el = el.parentElement; } return "rgb(255,255,255)"; };
  let worst = 99, which = "";
  document.querySelectorAll(".score-editor .se-op, .score-editor .se-save, .score-editor .se-issue-t, .score-editor .se-fix p, .conflictbar-h, .conflict-vals, .conflict-acts button, .cup-conn, .cup-saveerr").forEach((el) => {
    const cs = getComputedStyle(el); if (!el.offsetParent) return;
    const a = lum(cs.color), b = lum(bgOf(el)); const r = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    if (r < worst) { worst = r; which = el.className + " " + cs.color + " on " + bgOf(el); }
  });
  return { worst, which };
});

console.log("A1 score-operation integrity (running app, real backend, failure injection)");

// ===== 1. after submit, before ack · refresh while pending · reconnect · duplicate ack =====
{
  const { ctx, pg, errs } = await openCup();
  await cellBtn(pg, 4).click(); await pg.waitForTimeout(300);
  ok(await pg.locator(ED).isVisible(), "1: Scorecard cell opens the shared ScoreEditor");
  INJ.dropAcks = true; INJ.acksDropped = 0;
  await pg.locator(`${ED} button[aria-label='set score 3']`).click(); await pg.waitForTimeout(900);
  ok(await cupScore(4) === 3, "1: the submit reached the CupEvent DO (stored 3)");
  ok(INJ.acksDropped >= 1, "1: the ack was dropped (injected)");
  ok(await chip(pg, "Strokes") === "saving", `1: without an ack the strokes chip says Saving (not Saved) (${await chip(pg, "Strokes")})`);
  await pg.locator(`${ED} .cell-done`).click(); await pg.waitForTimeout(300);
  ok(/\bpend\b/.test(await cellTd(pg, 4).getAttribute("class") || ""), "1: closing the editor keeps the card cell's pending badge");
  // refresh while pending (acks still dropped): the op is restored from IndexedDB and stays pending
  await gotoCard(pg, true); await pg.waitForTimeout(1200);
  ok(/\bpend\b/.test(await cellTd(pg, 4).getAttribute("class") || ""), "1: after a refresh the cell is still pending (restored from the durable outbox)");
  ok(/^Saving 1\u2026$/.test((await pg.locator(".oc-head .live").innerText().catch(() => "")).trim()), "1: the header says 1 change is still saving"); // P16 B-2: one status in the header, only while there is something to say
  // reconnect with acks flowing: replay -> duplicate ack -> cleared, applied once
  INJ.dropAcks = false; killSockets(); await pg.waitForTimeout(3500);
  ok(!/\bpend\b/.test(await cellTd(pg, 4).getAttribute("class") || ""), "1: after reconnect the replay's duplicate ack clears the pending state");
  ok(await pg.locator(".oc-head .live").count() === 0, "1: and says nothing once it is saved");
  ok(await cupScore(4) === 3, "1: authoritative value still 3 (applied once)");
  await cellBtn(pg, 4).click(); await pg.waitForTimeout(300);
  ok(await chip(pg, "Strokes") === "saved", "1: reopening the cell shows Strokes: Saved");
  await pg.locator(`${ED} .cell-done`).click();
  ok(errs.length === 0, `1: no page errors (${errs.join("|")})`);
  await ctx.close(); log("1 done");
}

// ===== 2. disconnect before submit · switch holes · close · reconnect =====
{
  const { ctx, pg, errs } = await openCup();
  await goOffline(ctx, pg);
  await pg.locator(".oc-head .live").waitFor({ timeout: 6000 }).catch(() => {});
  ok((await pg.locator(".oc-head .live").innerText().catch(() => "")).trim() === "Offline" && /kept on this device and sent when you're back/.test(await pg.locator(".oc-head .live").getAttribute("title").catch(() => "")), "2: the offline status promises only what the durable outbox delivers");
  await cellBtn(pg, 10).click(); await pg.waitForTimeout(300);
  await pg.locator(`${ED} button[aria-label='set score 5']`).click(); await pg.waitForTimeout(250);
  await pg.locator(`${ED} .se-pq button[aria-label='2 putts']`).click(); await pg.waitForTimeout(250);
  await pg.locator(`${ED} .se-fw button[aria-label='missed, direction not tracked']`).click(); await pg.waitForTimeout(400);
  ok(await chip(pg, "Strokes") === "offline" && await chip(pg, "Putts") === "offline" && await chip(pg, "Fairway") === "offline", "2: strokes, putts and fairway each show 'On this device'");
  ok(/Saved on this device/.test(await pg.locator(`${ED} .se-save`).innerText().catch(() => "")), "2: the editor says saved on this device — not saved");
  ok(await pg.locator(`${ED} .se-fw button[aria-label='missed, direction not tracked']`).getAttribute("aria-pressed") === "true", "2: 'Missed' (side unknown) is selectable");
  const nextEnabled = await pg.locator(`${ED} .se-next`).isEnabled().catch(() => false);
  ok(nextEnabled, "2: durably queued offline changes do NOT block Save & next");
  await shot(pg, "cup_editor_offline_pending");
  await pg.locator(`${ED} .se-next`).click(); await pg.waitForTimeout(300);
  ok(/11/.test(await pg.locator(`${ED} .se-hole b`).innerText()), "2: Save & next moved to hole 11 while offline");
  await pg.locator(`${ED} button[aria-label='set score 6']`).click(); await pg.waitForTimeout(300);
  await pg.locator(`${ED} .cell-done`).click(); await pg.waitForTimeout(300);
  ok(/\bpend\b/.test(await cellTd(pg, 10).getAttribute("class") || "") && /\bpend\b/.test(await cellTd(pg, 11).getAttribute("class") || ""), "2: both holes keep their pending badge after switching holes + closing");
  ok(/^Saved \u00b7 4 offline$/.test((await pg.locator(".oc-head .live").innerText().catch(() => "")).trim()), `2: the header counts every queued change (${await pg.locator(".oc-head .live").innerText().catch(() => "")})`);
  await shot(pg, "cup_card_offline_pending");
  ok(await cupScore(10) == null && await cupScore(11) == null, "2: nothing reached storage while offline");
  await goOnline(ctx); await pg.waitForTimeout(4500);
  ok(await cupScore(10) === 5 && await cupScore(11) === 6, `2: reconnect replayed the scores (${await cupScore(10)}, ${await cupScore(11)})`);
  const s10 = await cupStat(10);
  ok(s10.putts === 2 && s10.fir === false && !("fwMiss" in s10), `2: putts 2 + 'missed, side unknown' stored exactly (${JSON.stringify(s10)})`);
  ok(!/\bpend\b/.test(await cellTd(pg, 10).getAttribute("class") || "") && await pg.locator(".cup-pendnote, .cup-saving").count() === 0, "2: pending state cleared after the acks");
  ok(errs.length === 0, `2: no page errors (${errs.join("|")})`);
  await ctx.close(); log("2 done");
}

// ===== 3. rejected score + rejected statistic (finalize while offline, stats turned off) =====
{
  const { ctx, pg, errs } = await openCup();
  await goOffline(ctx, pg);
  await cellBtn(pg, 12).click(); await pg.waitForTimeout(300);
  await pg.locator(`${ED} button[aria-label='set score 5']`).click(); await pg.waitForTimeout(250);
  await pg.locator(`${ED} .se-pq button[aria-label='2 putts']`).click(); await pg.waitForTimeout(250);
  // meanwhile the commissioner turns stats off, then finalizes the Cup (a finalized Cup's settings are locked — WS-B)
  A({ type: "meta", statsOn: false }); await sleep(150); A({ type: "cupFinalize", reason: "Darkness" }); await sleep(300);
  await goOnline(ctx); await pg.waitForTimeout(4500);
  const issues = await pg.locator(`${ED} .se-issue`).count();
  ok(issues === 2, `3: the open editor lists the refused score AND the refused statistic (${issues})`);
  const itxt = await pg.locator(`${ED} .se-issues`).innerText().catch(() => "");
  ok(/Strokes/.test(itxt) && /finalized/.test(itxt) && /Putts/.test(itxt) && /aren't tracked/.test(itxt), `3: each refusal says why ("${itxt.replace(/\s+/g, " ").slice(0, 140)}")`);
  ok(await pg.locator(`${ED} .se-issue button`, { hasText: "Try again" }).count() === 2 && await pg.locator(`${ED} .se-issue button`, { hasText: "Discard" }).count() === 2, "3: Try again + Discard for each");
  ok(/finalized/.test(await pg.locator(`${ED} .se-note`).innerText().catch(() => "")), "3: the finalized Cup turns the editor read-only, but the refused changes stay listed");
  ok(/not everything is saved/i.test(await pg.locator(`${ED} .se-foot`).innerText()), "3: the footer is an honest Close, not Done");
  ok(await pg.locator(`${ED} .se-next`).count() === 0 || !(await pg.locator(`${ED} .se-next`).isEnabled()), "3: Save & next unavailable while a change is refused");
  ok(await cupScore(12) == null && (await cupStat(12)).putts == null, "3: nothing was stored for hole 12");
  await shot(pg, "cup_editor_rejected");
  const cst3 = await smallTextContrast(pg);
  ok(cst3.worst >= 4.5, `3: small status text contrast >= 4.5:1 in signature (${cst3.worst.toFixed(2)} ${cst3.which})`);
  await pg.evaluate(() => document.documentElement.setAttribute("data-appearance", "apex")); await pg.waitForTimeout(150);
  const cst3d = await smallTextContrast(pg);
  ok(cst3d.worst >= 4.5, `3: small status text contrast >= 4.5:1 in daylight (${cst3d.worst.toFixed(2)} ${cst3d.which})`);
  await pg.evaluate(() => document.documentElement.setAttribute("data-appearance", "coastal"));
  await pg.locator(`${ED} .cell-done`).click(); await pg.waitForTimeout(300);
  ok(await pg.locator(".scard-cell.attn").count() === 1, "3: after closing, the card cell keeps its needs-attention badge (read-only card, finalized)");
  ok(/Fix 2 changes/.test(await pg.locator(".cup-opsbar").innerText().catch(() => "")), "3: the match banner keeps both refusals visible");
  await shot(pg, "cup_card_rejected");
  // the commissioner reopens + turns stats back on; Try again saves both, once
  A({ type: "cupFinalize", reopen: true, reason: "Reopened" }); A({ type: "meta", statsOn: true }); await sleep(400);
  await pg.locator(".cup-opsbar .cf-keep").first().click(); await pg.waitForTimeout(1500);
  await pg.locator(".cup-opsbar .cf-keep").first().click().catch(() => {}); await pg.waitForTimeout(1800);
  ok(await cupScore(12) === 5 && (await cupStat(12)).putts === 2, `3: Try again saved the score and the statistic (${await cupScore(12)}, ${(await cupStat(12)).putts})`);
  ok(await pg.locator(".cup-opsbar").count() === 0 && !/\battn\b/.test(await cellTd(pg, 12).getAttribute("class") || ""), "3: banner + badge cleared once saved");
  ok(errs.length === 0, `3: no page errors (${errs.join("|")})`);
  await ctx.close(); log("3 done");
}

// ===== 4. putts > strokes recoverable path; score-only edit keeps putts =====
{
  const { ctx, pg, errs } = await openCup();
  await cellBtn(pg, 13).click(); await pg.waitForTimeout(300);
  await pg.locator(`${ED} button[aria-label='set score 4']`).click(); await pg.waitForTimeout(250);
  await pg.locator(`${ED} .se-pq button[aria-label='3 putts']`).click(); await pg.waitForTimeout(400);
  ok(await pg.locator(`${ED} .se-pq button[aria-label='3 putts']`).getAttribute("aria-pressed") === "true", "4: 3 putts recorded");
  await pg.locator(`${ED} .sp-step`).first().click(); await pg.waitForTimeout(250);
  await pg.locator(`${ED} .sp-step`).first().click(); await pg.waitForTimeout(600);
  ok(await pg.locator(`${ED} .se-fix`).isVisible().catch(() => false), "4: lowering strokes (2) below putts (3) prompts the fix");
  ok(await pg.locator(`${ED} .se-pn`).innerText() === "3", "4: putts are NOT silently changed");
  // WS-SV — CORRECTED: the lowered strokes used to be SENT and stored (2 strokes with 3 putts — an impossible card the
  // stats then counted). They are now STAGED: nothing is sent until the golfer resolves it.
  ok(await cupScore(13) === 3 && (await cupStat(13)).putts === 3, "4 (WS-SV): the staged 2 strokes were NOT sent — storage still 3 / 3");
  ok(await chip(pg, "Strokes") === "held", "4 (WS-SV): the strokes chip says 'Not saved — fix putts'");
  ok(!(await pg.locator(`${ED} .se-next`).isEnabled().catch(() => false)), "4: Save & next is disabled until it's fixed");
  await shot(pg, "putts_exceed_fix");
  await pg.locator(`${ED} .se-fix button`, { hasText: "Set putts to 2" }).click(); await pg.waitForTimeout(900);
  ok(await pg.locator(`${ED} .se-fix`).count() === 0 && await cupScore(13) === 2 && (await cupStat(13)).putts === 2, "4: one tap sets putts to strokes; storage 2 / 2");
  ok(await pg.locator(`${ED} button[aria-label='putts plus']`).isDisabled(), "4: putts can't be raised above strokes");
  await pg.locator(`${ED} .sp-step`).last().click(); await pg.waitForTimeout(900);
  ok(await cupScore(13) === 3 && (await cupStat(13)).putts === 2, "4: a score-only edit keeps the recorded putts");
  // WS-SV — the other two fixes: keep the strokes (staged value discarded), and clear putts (strokes then saved).
  await pg.locator(`${ED} .sp-step`).first().click(); await pg.waitForTimeout(250);
  await pg.locator(`${ED} .sp-step`).first().click(); await pg.waitForTimeout(400);
  ok(await pg.locator(`${ED} .se-fix.sv-staged`).isVisible().catch(() => false), "4 (WS-SV): 1 stroke below 2 putts is staged with the fix prompt");
  await pg.locator(`${ED} .se-fix button`, { hasText: "Keep 2 strokes" }).click(); await pg.waitForTimeout(700);
  ok(await pg.locator(`${ED} .se-fix`).count() === 0 && await cupScore(13) === 2 && (await cupStat(13)).putts === 2, "4 (WS-SV): 'Keep 2 strokes' discards only the staged value (storage 2 / 2)");
  await pg.locator(`${ED} .sp-step`).first().click(); await pg.waitForTimeout(400);
  await pg.locator(`${ED} .se-fix button`, { hasText: "Clear putts" }).click(); await pg.waitForTimeout(900);
  ok(await cupScore(13) === 1 && (await cupStat(13)).putts == null, "4 (WS-SV): 'Clear putts' sends the clear, then the strokes (1 stroke, putts unknown — not 0)");
  await pg.locator(`${ED} .se-pq button[aria-label='1 putts']`).click(); await pg.waitForTimeout(700);
  await pg.locator(`${ED} .sp-step`).last().click(); await pg.waitForTimeout(700);
  await pg.locator(`${ED} .cell-done`).click();
  ok(errs.length === 0, `4: no page errors (${errs.join("|")})`);
  await ctx.close(); log("4 done");
}

// ===== 4b (WS-SV). a queued strokes change refused because putts arrived meanwhile -> the fix prompt =====
{
  const { ctx, pg, errs } = await openCup();
  await goOffline(ctx, pg);
  await cellBtn(pg, 15).click(); await pg.waitForTimeout(300);
  await pg.locator(`${ED} button[aria-label='set score 3']`).click(); await pg.waitForTimeout(300);
  await pg.locator(`${ED} .cell-done`).click(); await pg.waitForTimeout(200);
  // [COMMISH O5-04] a commissioner may not record a golfer's stats during play, so the 4 putts arrive from Sam's other
  // device (his own seat credential) meanwhile. P7 test-setup fix; no assertion changed.
  const samSeat = await (await mf.dispatchFetch(`${base}/api/cup/${C}/account`, { method: "POST", headers: { "x-account-id": SAM.accountId, "x-account-secret": SAM.secret, "content-type": "application/json" }, body: JSON.stringify({ action: "claim" }) })).json();
  adm.send({ type: "stat", reqId: "ws-sv-cm", matchId: MID, playerId: ME, hole: 14, key: "putts", value: 4, ptoken: samSeat.token }); await sleep(300);
  await goOnline(ctx); await pg.waitForTimeout(4500);
  ok(await cupScore(15) == null && (await cupStat(15)).putts === 4, "4b (WS-SV): the replayed 3 strokes were refused (4 putts recorded) — nothing impossible stored");
  await cellBtn(pg, 15).click(); await pg.waitForTimeout(500);
  const it = (await pg.locator(`${ED} .se-issue`).innerText().catch(() => "")).replace(/\s+/g, " ");
  ok(/Strokes/.test(it) && /4 putts is more than 3 strokes/.test(it), `4b (WS-SV): the editor explains the refusal with both values ("${it.slice(0, 140)}")`);
  ok(await pg.locator(`${ED} .se-issue button`, { hasText: "Set putts to 3" }).count() === 1 && await pg.locator(`${ED} .se-issue button`, { hasText: "Clear putts" }).count() === 1, "4b (WS-SV): fix actions: Set putts to 3 / Clear putts / Discard");
  await shot(pg, "ws_sv_cup_refused_fix");
  await pg.locator(`${ED} .se-issue button`, { hasText: "Set putts to 3" }).click(); await pg.waitForTimeout(1500);
  ok(await cupScore(15) === 3 && (await cupStat(15)).putts === 3 && await pg.locator(`${ED} .se-issue`).count() === 0, "4b (WS-SV): one tap sends the putts then the strokes again: storage 3 / 3, issue resolved");
  await pg.locator(`${ED} .cell-done`).click();
  ok(errs.length === 0, `4b: no page errors (${errs.join("|")})`);
  await ctx.close(); log("4b done");
}

// ===== 5. account transition: no replay under another identity =====
{
  const { ctx, pg } = await openCup();
  await goOffline(ctx, pg);
  await cellBtn(pg, 14).click(); await pg.waitForTimeout(300);
  await pg.locator(`${ED} button[aria-label='set score 4']`).click(); await pg.waitForTimeout(400);
  await pg.locator(`${ED} .cell-done`).click();
  // switch account on this device, then reconnect
  await pg.evaluate((a) => localStorage.setItem("gs:account", JSON.stringify(a)), accOf(ALEX, "Alex Reed", "opsalex"));
  await goOnline(ctx); await gotoCard(pg, true); await pg.waitForTimeout(2500);
  ok(await cupScore(14) == null, "5: Sam's queued op is NOT replayed while Alex is signed in on the device");
  await pg.evaluate((a) => localStorage.setItem("gs:account", JSON.stringify(a)), accOf(SAM, "Sam Miller", "opssam"));
  await gotoCard(pg, true); await pg.waitForTimeout(3000);
  ok(await cupScore(14) === 4, "5: it IS replayed once Sam is back");
  await ctx.close(); log("5 done");
}
adm.ws.close();

// ===== Everyday round: offline entry + a real server refusal in the editor =====
{
  const made = await post("/api/round", { name: "Ops Round", courseName: "Ops GC", customCard: { reason: "test scorecard" }, teeName: "White", players: [{ id: "p1", name: "Sam Miller", hcp: 10 }, { id: "p2", name: "Alex Reed", hcp: 14 }], course: card, formats: { net: true } });
  const code = made.code;
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|services\.arcgis/, (r) => r.abort());
  await ctx.route(/\/api\/(holemap|weather|geocode|courses)/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"available":false}' }));
  await ctx.addInitScript(([c, tok]) => { if (sessionStorage.getItem("__init")) return; sessionStorage.setItem("__init", "1"); localStorage.setItem(`gs:me:${c}`, "p1"); localStorage.setItem(`gs:claimed:${c}`, "1"); localStorage.setItem(`gs:creator:${c}`, "1"); localStorage.setItem(`gs:admin:${c}`, tok); }, [code, made.adminToken]);
  const pg = await ctx.newPage(); pg.setDefaultTimeout(6000);
  const errs = []; pg.on("pageerror", (e) => errs.push(String(e).slice(0, 160)));
  await pg.goto(`${base}/#/r/${code}`, { waitUntil: "domcontentloaded", timeout: 20000 }); await pg.waitForTimeout(1200);
  await pg.locator("nav.tabs button", { hasText: "Hole" }).click().catch(() => {});
  await pg.locator(".oc-nav button", { hasText: "Scorecard" }).click().catch(() => {}); await pg.waitForTimeout(600);
  const rstate = async () => { const r = await get(`/api/round/${code}`); return r.state || r; };
  // offline entry
  await goOffline(ctx, pg);
  await cellBtn(pg, 1).click(); await pg.waitForTimeout(300);
  await pg.locator(`${ED} button[aria-label='set score 5']`).click(); await pg.waitForTimeout(250);
  await pg.locator(`${ED} .se-pq button[aria-label='2 putts']`).click(); await pg.waitForTimeout(500);
  ok(await chip(pg, "Strokes") === "offline" && await chip(pg, "Putts") === "offline", "R: round strokes + putts show 'On this device' while offline");
  ok(await pg.locator(`${ED} .se-next`).isEnabled(), "R: Save & next stays available for durably queued offline changes");
  await shot(pg, "round_editor_offline_pending");
  // putts on hole 2 while offline (no strokes yet) — then ANOTHER device records 2 strokes there
  await pg.locator(`${ED} .se-next`).click(); await pg.waitForTimeout(300);
  await pg.locator(`${ED} .se-pq button[aria-label='3 putts']`).click(); await pg.waitForTimeout(400);
  const other = await (async () => { const r = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } }); const ws = r.webSocket; ws.accept(); return ws; })();
  other.send(JSON.stringify({ type: "op", op: { opId: "other-dev-1", scorer: "dev-other", seq: 1, basis: 0, kind: "score", player: "p1", hole: 2, value: 2 } })); await sleep(400); other.close();
  await goOnline(ctx); await pg.waitForTimeout(5000);
  const s = await rstate();
  ok((s.scores?.p1?.[1] ?? s.scores?.p1?.["1"]) === 5 && (s.stats?.p1?.[1]?.putts ?? s.stats?.p1?.["1"]?.putts) === 2, "R: reconnect replayed hole 1 (5 strokes, 2 putts) into the GolfRound DO");
  ok((s.stats?.p1?.[2]?.putts ?? s.stats?.p1?.["2"]?.putts) == null, "R: the 3 putts above the other device's 2 strokes were refused by the server");
  const rissue = await pg.locator(`${ED} .se-issue`).innerText().catch(() => "");
  ok(/Putts/.test(rissue) && /more than strokes/.test(rissue), `R: the open editor shows the refusal with its reason ("${rissue.replace(/\s+/g, " ").slice(0, 100)}")`);
  ok(await pg.locator(`${ED} .se-issue button`, { hasText: "Discard" }).count() === 1, "R: with a Discard action");
  ok(await chip(pg, "Putts") === "rejected", "R: putts chip says Not saved");
  ok((await pg.locator(`${ED} .se-pn`).innerText()).trim() === "–", "R: the refused 3 putts is not displayed as recorded — the editor shows the authoritative value (unknown)");
  await shot(pg, "round_editor_rejected");
  await pg.locator(`${ED} .se-issue button`, { hasText: "Discard" }).click(); await pg.waitForTimeout(800);
  ok(await pg.locator(`${ED} .se-issue`).count() === 0, "R: Discard resolves it");
  await pg.locator(`${ED} .cell-done`).click(); await pg.waitForTimeout(300);
  ok(errs.length === 0, `R: no page errors (${errs.join("|")})`);
  await ctx.close(); log("round done");
}

await browser.close(); server.close(); await mf.dispose();
console.log(`\nA1 score-ops integrity (running app): ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
