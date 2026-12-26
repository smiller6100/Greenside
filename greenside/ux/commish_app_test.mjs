// [COMMISH] Multiple commissioners — running app gate. Drives the REAL built SPA (dist/) against the REAL worker
// (miniflare) through a frame-logging proxy that can take the device offline, with real accounts:
//   1 legacy Cup (created before account roles) — the creator's device holds the old admin token; Commissioners
//     shows "Use my account"; one tap makes Dana's account the sole lead; the old token stops working; no data lost
//   2 guest participation — a guest (no account) joined by invite still scores; sees who runs the Cup
//   3 appoint from the roster (account golfers only; a guest is offered the link) + commissioner link via the
//     existing Text / Email / Copy / Share actions; the appointee's phone gets commissioner tools on its own
//   4 concurrent appointments (two commissioners at once) both land and every open screen shows them
//   5 revoked commissioner with an OPEN socket AND an offline-queued correction: removed while offline, reconnects
//     -> tools disappear without a reload, the credential is dropped, the queued correction is never applied
//   6 account switching on one phone: the Cup screen follows the signed-in account's role
//   7 direct API bypass from the page: raw fetches with another account's id / secret / the revoked credential
//   8 last-commissioner protection + audit history in the UI
//   9 leagues: Commissioners card on the roster tab, appoint a member, roster badge, member view
//  10 presentation: 390 / 320 / 1280, Signature / Daylight / Battery, no horizontal overflow, 44px targets, text
//     contrast >= 4.5:1, render time of the touched screens
// Screenshots -> docs/review/commish/. Needs: npx vite build + worker_bundle.mjs. Port: COMMISH_PORT (default 8991).
import { evidenceDir } from "./evidence_dir.mjs";
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.COMMISH_PORT), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "commish");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 5000) => { const t0 = Date.now(); while (!(await f())) { if (Date.now() - t0 > ms) return false; await sleep(20); } return true; };
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;

// ---- proxy: static dist + /api to miniflare; WebSocket frames logged; offline = refuse upgrades + kill sockets ----
const INJ = { blockWs: false, frames: [] };
const clients = new Set();
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json" };
const server = createServer(async (req, res) => { try {
  const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
  if (u.pathname.startsWith("/api")) {
    const c = []; for await (const x of req) c.push(x);
    const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) });
    res.writeHead(r.status, { "content-type": r.headers.get("content-type") || "application/json" }); res.end(Buffer.from(await r.arrayBuffer())); return;
  }
  let p = normalize(join(DIST, u.pathname)); if (!p.startsWith(DIST) || !existsSync(p) || statSync(p).isDirectory()) p = join(DIST, "index.html");
  res.writeHead(200, { "content-type": CT[extname(p)] || "application/octet-stream" }); res.end(readFileSync(p));
} catch (e) { res.writeHead(500); res.end(String(e)); } });
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => {
  if (INJ.blockWs) { socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, async (client) => {
    clients.add(client); client.on("close", () => clients.delete(client));
    const early = []; let mws = null;
    client.on("message", (d) => { const s = typeof d === "string" ? d : d.toString(); try { INJ.frames.push({ t: Date.now(), m: JSON.parse(s) }); } catch {} if (mws) { try { mws.send(s); } catch {} } else early.push(s); });
    try {
      const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": "203.0.113.9" } }); mws = r.webSocket; if (!mws) { client.close(); return; } mws.accept();
      mws.addEventListener("message", (e) => { try { client.send(e.data); } catch {} });
      mws.addEventListener("close", () => { try { client.close(); } catch {} });
      for (const s of early.splice(0)) { try { mws.send(s); } catch {} }
      client.on("close", () => { try { mws.close(); } catch {} });
    } catch { try { client.close(); } catch {} }
  });
});
const killSockets = () => { for (const c of [...clients]) { try { c.terminate(); } catch {} } };
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status }; } };
let ipn = 20; const fip = () => `198.51.100.${(++ipn) % 250 + 1}`;
const post = async (p, b, h = {}) => J(await mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": fip(), ...h }, body: JSON.stringify(b || {}) }));
const get = async (p, h = {}) => J(await mf.dispatchFetch(base + p, { headers: { "cf-connecting-ip": fip(), ...h } }));
const authH = (a) => ({ "x-account-id": a.accountId, "x-account-secret": a.secret });
async function cupSock(c) {
  const r = await mf.dispatchFetch(`${base}/api/cup/${c}`, { headers: { Upgrade: "websocket" } });
  const ws = r.webSocket; ws.accept(); const msgs = [];
  ws.addEventListener("message", (e) => { try { msgs.push(JSON.parse(e.data)); } catch {} });
  return { ws, msgs, send: (o) => ws.send(JSON.stringify(o)) };
}

// ---- seed: accounts; a LEGACY Cup (created signed out, before account roles) with account + guest golfers ----
const PARS = [4, 5, 4, 3, 4, 4, 5, 4, 4, 4, 5, 4, 3, 4, 4, 5, 4, 4];
const card = PARS.map((par, i) => ({ num: i + 1, par, yards: par === 3 ? 170 : 380, si: i + 1 }));
const signup = async (username, name) => post("/api/account/signup", { username, password: "secret123", name });
const DANA = await signup("cmdana", "Dana Price"), ALEX = await signup("cmalex", "Alex Reed"), SAM = await signup("cmsam", "Sam Miller");
ok(DANA.ok && ALEX.ok && SAM.ok, "setup: real accounts");
const accOf = (a, name, username) => ({ id: a.accountId, secret: a.secret, name, username });
const DACC = accOf(DANA, "Dana Price", "cmdana"), AACC = accOf(ALEX, "Alex Reed", "cmalex"), SACC = accOf(SAM, "Sam Miller", "cmsam");
// P10-A: the public create route no longer makes signed-out (legacy) Cups. Section 1 covers the migration of a PRE-P10
// legacy Cup, so it is seeded exactly as the old signed-out route did: straight into its Durable Object with a shared
// admin token and no commissioner account.
const seedLegacyCup = async (cfg) => { const rnd = (n) => Array.from({ length: n }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 32)]).join(""); const code = "LG" + rnd(6), adminToken = rnd(20); const ns = await mf.getDurableObjectNamespace("CUP_EVENT"); await ns.get(ns.idFromName(code)).fetch("https://do/init", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...cfg, code, adminToken, commish: null, owner: null, env: "prod" }) }); return { code, adminToken }; };
const cup = await seedLegacyCup({ name: "Pinehurst Weekend", method: "low", teams: { A: { name: "Team USA", color: "#15392a" }, B: { name: "Europe", color: "#1e5fa8" } }, course: { name: "Pinehurst No. 8", where: "", holes: card } });
const C = cup.code, LEG = cup.adminToken;
const adm = await cupSock(C); const A = (o, tok = LEG) => adm.send({ ...o, token: tok });
A({ type: "inviteGet" }); await sleep(150);
const INV = adm.msgs.filter((m) => m.type === "invite").pop()?.token;
A({ type: "rosterAdd", reqId: "seed", players: [{ name: "Sam Miller", acctId: SAM.accountId, hcp: 10, team: "A" }, { name: "Alex Reed", acctId: ALEX.accountId, hcp: 14, team: "B" }] }); await sleep(250);
// P10-A2: a guest can no longer add themselves with the invite (account required); the commissioner seats Bo on his device.
const guest = await cupSock(C); guest.send({ type: "join", id: "g_bo_8k2m4n6p", name: "Bo Larsen", hcp: 4, invite: INV, nonce: "nonce_bo_abcdefghijklmnop" });
await until(() => guest.msgs.some((m) => m.type === "joindenied"));
ok(guest.msgs.some((m) => m.type === "joindenied" && m.reason === "account-required") && !guest.msgs.some((m) => m.type === "youare"), "2 guest: a self-join by invite without an account is refused (account-required)");
guest.send({ type: "join", token: LEG, id: "g_bo_8k2m4n6p", name: "Bo Larsen", hcp: 4, nonce: "nonce_bo_abcdefghijklmnop" });
await until(() => guest.msgs.some((m) => m.type === "youare"));
const GT = guest.msgs.find((m) => m.type === "youare")?.token;
A({ type: "rosterUpdate", id: "g_bo_8k2m4n6p", team: "B" });
A({ type: "sessionAdd", name: "Saturday Singles", format: "singles" }); await sleep(200);
let st = await get(`/api/cup/${C}`);
const SAMID = "acct_" + SAM.accountId, BO = "g_bo_8k2m4n6p";
A({ type: "matchAdd", sessionId: st.sessions[0].id, sideA: [SAMID], sideB: [BO] }); await sleep(200);
st = await get(`/api/cup/${C}`); const MID = st.matches[0].id;
guest.send({ type: "score", ptoken: GT, matchId: MID, slot: BO, hole: 0, value: 4, reqId: "g0", basis: 0 }); await sleep(200);
ok(!!GT && guest.msgs.some((m) => m.reqId === "g0" && m.ok), "2 guest: a commissioner-seated guest (no account) scores their own hole");
A({ type: "score", matchId: MID, slot: SAMID, hole: 0, value: 5, basis: (await get(`/api/cup/${C}`)).matches[0].rev || 0 }); await sleep(200);
const before = await get(`/api/cup/${C}`);
ok(!before.commissioners, "1 legacy: the Cup has no commissioner accounts yet (old admin token governs)");

const INIT = ([acc, code, tok]) => {
  if (!sessionStorage.getItem("__init")) { sessionStorage.setItem("__init", "1"); if (acc) localStorage.setItem("gs:account", JSON.stringify(acc)); else localStorage.removeItem("gs:account"); if (tok) localStorage.setItem("gs:cup:" + code + ":token", tok); }
  window.__outcomes = []; addEventListener("gs-cupop", (e) => window.__outcomes.push(e.detail));
  window.__outboxDump = () => new Promise((res) => { setTimeout(() => res([]), 4000); try { const r = indexedDB.open("gss-outbox", 1); r.onsuccess = () => { const db = r.result; try { const q = db.transaction("kv", "readonly").objectStore("kv").getAll(); q.onsuccess = () => { db.close(); res(q.result.filter((v) => v && v.opId)); }; } catch { res([]); } }; r.onerror = () => res([]); } catch { res([]); } });
};
const browser = await blockProductionAll(await chromium.launch());
async function newCtx(acc, { tok = null, w = 390, h = 844 } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|services\.arcgis/, (r) => r.abort());
  await ctx.route(/\/api\/(holemap|weather|geocode|courses)/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"available":false}' }));
  await ctx.addInitScript(INIT, [acc, C, tok]);
  return ctx;
}
async function newPage(ctx) { const pg = await ctx.newPage(); pg.setDefaultTimeout(7000); pg.errs = []; pg.on("pageerror", (e) => pg.errs.push(String(e).slice(0, 160))); return pg; }
const settle = async (pg) => { await pg.waitForSelector(".cuph, .cup-panel", { timeout: 12000 }).catch(() => {}); await pg.waitForSelector(".cup-conn", { state: "detached", timeout: 8000 }).catch(() => {}); await pg.waitForTimeout(400); };
async function goOffline(ctx, pg) { INJ.blockWs = true; await ctx.setOffline(true); killSockets(); if (pg) { await pg.waitForSelector(".cup-conn", { timeout: 6000 }).catch(() => {}); await pg.waitForTimeout(300); } }
async function goOnline(ctx) { INJ.blockWs = false; await ctx.setOffline(false); }
const shot = async (pg, name, modes = ["coastal", "apex"]) => {
  for (const ap of modes) { await pg.evaluate((a) => document.documentElement.setAttribute("data-appearance", a), ap); await pg.waitForTimeout(150); await pg.screenshot({ path: join(SHOTS, `${name}_${ap}.png`) }); }
  await pg.evaluate(() => document.documentElement.setAttribute("data-appearance", "coastal"));
};
const contrast = (pg, sel) => pg.evaluate((sel) => {
  const lum = (c) => { const m = c.match(/[\d.]+/g); if (!m) return 1; const [r, g, b] = m.slice(0, 3).map((x) => { const v = Number(x) / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const solid = (c) => c && !/transparent/.test(c) && !/rgba\([^)]*,\s*0(\.0+)?\)$/.test(c);
  const blend = (fg, bg) => { const f = fg.match(/[\d.]+/g).map(Number), b = bg.match(/[\d.]+/g).map(Number); const a = f.length > 3 ? f[3] : 1; return `rgb(${f[0] * a + b[0] * (1 - a)},${f[1] * a + b[1] * (1 - a)},${f[2] * a + b[2] * (1 - a)})`; };
  const bgOf = (el) => { const stack = []; let n = el; while (n) { const c = getComputedStyle(n).backgroundColor; const g = getComputedStyle(n).backgroundImage; if (g && /gradient/.test(g)) { const m = g.match(/rgba?\([^)]+\)|#[0-9a-f]{6}/i); if (m) { stack.push(m[0].startsWith("#") ? `rgb(${parseInt(m[0].slice(1, 3), 16)},${parseInt(m[0].slice(3, 5), 16)},${parseInt(m[0].slice(5, 7), 16)})` : m[0]); break; } } if (solid(c)) { stack.push(c); if (!/rgba/.test(c) || /,\s*1\)$/.test(c)) break; } n = n.parentElement; }
    let out = stack.length ? stack[stack.length - 1] : "rgb(255,255,255)"; for (let i = stack.length - 2; i >= 0; i--) out = blend(stack[i], out); return out; };
  let worst = 99, which = "";
  document.querySelectorAll(sel).forEach((el) => { if (!el.offsetParent) return; const cs = getComputedStyle(el); const bg = bgOf(el); const fg = /rgba/.test(cs.color) ? blend(cs.color, bg) : cs.color; const a = lum(fg), b = lum(bg); const r = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); if (r < worst) { worst = r; which = sel + " " + cs.color + " on " + bg; } });
  return { worst, which };
}, sel);
const noHScroll = (pg) => pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const lsGet = (pg, k) => pg.evaluate((k) => localStorage.getItem(k), k);
const openCommish = async (pg) => {
  if (!(await pg.locator(".cup-panel").count())) { await pg.locator('button[aria-label="Setup"]').click(); await pg.waitForTimeout(350); }
  const c = pg.locator(".cup-check", { hasText: "Commissioners" });
  if (!(await c.evaluate((el) => el.classList.contains("open")))) { await c.locator(".cuc-head").click(); await pg.waitForTimeout(250); }
};
const timing = {};
console.log("COMMISH multiple commissioners (running app, real backend)");

// ===== 1. legacy migration in the app =====
const dctx = await newCtx(DACC, { tok: LEG }); const dpg = await newPage(dctx);
let t0 = Date.now();
await dpg.goto(`${base}/#/cup/${C}`, { waitUntil: "domcontentloaded" }); await dpg.waitForSelector(".cuph", { timeout: 12000 }); timing.hub = Date.now() - t0;
await settle(dpg);
ok(await dpg.locator('button[aria-label="Setup"]').count() === 1, "1 legacy: the creator's device (old admin token) is still the commissioner before migrating");
ok(await lsGet(dpg, `gs:cup:${C}:token`) === LEG && !(await get(`/api/cup/${C}`)).commissioners, "1 legacy: nothing migrates behind the creator's back");
t0 = Date.now(); await openCommish(dpg); timing.commishOpen = Date.now() - t0;
ok(await dpg.locator('[data-testid="commish-claim"]').isVisible(), "1 legacy: Commissioners offers 'Use my account'");
await shot(dpg, "cup_commish_legacy_claim_390");
await dpg.locator('[data-testid="commish-claim"] button', { hasText: "Use my account" }).click();
await dpg.waitForFunction((c) => { const t = localStorage.getItem("gs:cup:" + c + ":token"); return t && t.length > 30; }, C, { timeout: 8000 }).catch(() => {});
await dpg.waitForTimeout(500);
st = await get(`/api/cup/${C}`);
const DTOK = await lsGet(dpg, `gs:cup:${C}:token`);
ok(st.commissioners?.length === 1 && st.commissioners[0].acct === DANA.accountId && st.commissioners[0].role === "lead", "1 migrate: Dana's account is the sole lead commissioner");
ok(DTOK && DTOK !== LEG && (await lsGet(dpg, `gs:cup:${C}:tokacct`)) === DANA.accountId, "1 migrate: the device now holds Dana's own account credential (tagged to her account)");
const strip = (s) => JSON.stringify({ ...s, commissioners: 0, roleAudit: 0 });
ok(strip(st) === strip(before), "1 migrate: roster, matches, scores and settings unchanged");
ok(await dpg.locator(".cmx-row", { hasText: "Dana Price" }).locator(".cmx-role.lead").isVisible() && await dpg.locator(".cmx-row.is-me em", { hasText: "You" }).isVisible(), "1 migrate: the list shows Dana · Lead · You");
A({ type: "rosterAdd", reqId: "legacy-after", players: [{ name: "Legacy Ghost", hcp: 1 }] }); await sleep(250);
ok(!(await get(`/api/cup/${C}`)).roster.some((p) => p.name === "Legacy Ghost") && adm.msgs.some((m) => m.type === "denied" && m.action === "rosterAdd"), "1 migrate: the old shared admin token no longer edits the Cup");
ok(await dpg.locator('button[aria-label="Setup"]').count() === 1, "1 migrate: Dana keeps her tools (account credential)");

// ===== 3. appoint from the roster + commissioner link =====
await dpg.locator(".cmx-add").click(); await dpg.waitForTimeout(200);
const candNames = await dpg.locator(".cmx-cand span:first-child").allInnerTexts();
ok(candNames.includes("Alex Reed") && candNames.includes("Sam Miller") && !candNames.includes("Bo Larsen"), `3 appoint: candidates are the account golfers only (${candNames.join(", ")})`);
ok(/send them a link|send a link/i.test(await dpg.locator(".cmx-addbox").innerText()), "3 appoint: guests are pointed to the commissioner link");
await dpg.locator(".cmx-btn", { hasText: "Create commissioner link" }).click(); await dpg.waitForTimeout(500);
ok(await dpg.locator(".cmx-share .ci-act").count() >= 3 && /Works once, for 3 days/.test(await dpg.locator(".cmx-addbox").innerText()), "3 link: shared with the existing invite actions (Text / Email / Copy), single use, 3 days");
const linkHref = await dpg.locator(".cmx-share a.ci-act").first().getAttribute("href");
ok(/cinv%3D[0-9a-f]{32}/.test(linkHref || ""), "3 link: the text message carries a commissioner link");
await shot(dpg, "cup_commish_add_390");
await dpg.setViewportSize({ width: 1280, height: 860 }); await dpg.waitForTimeout(300); await shot(dpg, "cup_commish_add_1280"); ok(await noHScroll(dpg), "10 1280: no horizontal overflow");
await dpg.setViewportSize({ width: 390, height: 844 }); await dpg.waitForTimeout(200);
await dpg.locator(".cmx-cand", { hasText: "Alex Reed" }).click();
await dpg.waitForSelector(".cmx-row:has-text('Alex Reed')", { timeout: 6000 }).catch(() => {});
ok(await dpg.locator(".cmx-row", { hasText: "Alex Reed" }).locator(".cmx-role", { hasText: "Commissioner" }).isVisible(), "3 appoint: Alex is listed as Commissioner");

// Alex's phone (no token on it) picks up commissioner tools by itself.
const actx = await newCtx(AACC); const apg = await newPage(actx);
await apg.goto(`${base}/#/cup/${C}`, { waitUntil: "domcontentloaded" }); await settle(apg);
await apg.waitForSelector('button[aria-label="Setup"]', { timeout: 8000 }).catch(() => {});
ok(await apg.locator('button[aria-label="Setup"]').count() === 1 && (await lsGet(apg, `gs:cup:${C}:tokacct`)) === ALEX.accountId, "3 appointee: Alex's phone gets commissioner tools from his account (no shared token)");
await apg.locator('.cuph-tabs [role="tab"]', { hasText: "Teams" }).click(); await apg.waitForTimeout(250);
ok(/Run by Dana Price \(lead\), Alex Reed/.test(await apg.locator('[data-testid="cup-runby"]').innerText()) && await apg.locator(".cuph-team li", { hasText: "Alex Reed" }).locator(".cmx-badge").count() === 1, "3 visible: the Teams tab says who runs the Cup, with a badge on commissioner golfers");
await shot(apg, "cup_hub_runby_390");
// guest sees it too
const gctx = await newCtx(null); const gpg = await newPage(gctx);
await gpg.goto(`${base}/#/cup/${C}`, { waitUntil: "domcontentloaded" }); await settle(gpg);
await gpg.locator('.cuph-tabs [role="tab"]', { hasText: "Teams" }).click(); await gpg.waitForTimeout(200);
ok(/Run by Dana Price/.test(await gpg.locator('[data-testid="cup-runby"]').innerText()) && await gpg.locator('button[aria-label="Setup"]').count() === 0, "2 spectator/guest: sees who runs the Cup, no tools");
await gctx.close();

// ===== 4. concurrent appointments (Dana + Alex at once, from two devices) =====
const [r1, r2] = await Promise.all([post(`/api/cup/${C}/commish`, { action: "appoint", seat: SAMID }, authH(DANA)), post(`/api/cup/${C}/commish`, { action: "invite" }, authH(ALEX))]);
await dpg.waitForSelector(".cmx-row:has-text('Sam Miller')", { timeout: 6000 }).catch(() => {});
ok(r1.ok && r2.ok && (await dpg.locator(".cmx-row").count()) === 3, "4 concurrent: Dana's appointment and Alex's link both land; Dana's open screen shows 3 without a reload");
const [r3, r4] = await Promise.all([post(`/api/cup/${C}/commish`, { action: "remove", cid: (await get(`/api/cup/${C}`)).commissioners.find((c) => c.acct === SAM.accountId).cid }, authH(DANA)), post(`/api/cup/${C}/commish`, { action: "appoint", seat: SAMID }, authH(ALEX))]);
st = await get(`/api/cup/${C}`);
ok(r3.ok && st.commissioners.filter((c) => c.acct === SAM.accountId).length <= 1 && st.commissioners.length === (r4.ok ? 3 : 2), "4 concurrent: remove vs re-appoint race leaves one consistent list (no duplicate)");
if (st.commissioners.some((c) => c.acct === SAM.accountId)) await post(`/api/cup/${C}/commish`, { action: "remove", cid: st.commissioners.find((c) => c.acct === SAM.accountId).cid }, authH(DANA));

// ===== 5. revoked commissioner: open socket + offline-queued correction =====
await apg.locator('button[aria-label="Setup"]').click(); await apg.waitForTimeout(350);
if (!(await apg.locator(".cupl-final").count())) { await apg.locator(".cuc-head", { hasText: "Finalize the Cup" }).click(); await apg.waitForTimeout(300); }
const ATOK = await lsGet(apg, `gs:cup:${C}:token`);
await goOffline(actx, apg);
await apg.locator(".cupl-corr .linkbtn", { hasText: "Correct a result" }).click(); await apg.waitForTimeout(200);
const opt = await apg.locator(".cupl-corr select").first().locator("option").nth(1).getAttribute("value");
await apg.locator(".cupl-corr select").first().selectOption(opt); await apg.waitForTimeout(100);
await apg.locator(".cupl-corr-row select").first().selectOption(SAMID);
await apg.locator(".cupl-corr-row select").nth(1).selectOption("0");
await apg.locator(".cupl-corr-row input").fill("3");
await apg.locator('.cupl-corr input[placeholder^="Reason"]').fill("Card check by Alex");
await apg.locator(".cupl-corr .primary").click(); await apg.waitForTimeout(700);
const q = (await apg.evaluate(() => window.__outboxDump())).filter((e) => e.code === "cup:" + C && e.value === 3);
ok(q.length === 1, "5 offline: Alex's correction is queued on his phone");
// Dana removes Alex from her screen while Alex is offline.
await dpg.locator(".cmx-row", { hasText: "Alex Reed" }).locator(".cmx-more").click(); await dpg.waitForTimeout(150);
await shot(dpg, "cup_commish_row_actions_390");
await dpg.locator(".cmx-row", { hasText: "Alex Reed" }).locator(".cmx-btn.danger", { hasText: "Remove" }).click();
await dpg.waitForFunction(() => ![...document.querySelectorAll(".cmx-row")].some((r) => /Alex Reed/.test(r.textContent || "")), null, { timeout: 6000 }).catch(() => {});
ok(!(await get(`/api/cup/${C}`)).commissioners.some((c) => c.acct === ALEX.accountId), "5 revoke: Dana removes Alex (server)");
const tOn = Date.now();
await goOnline(actx);
await apg.waitForFunction(() => !document.querySelector('button[aria-label="Setup"]'), null, { timeout: 10000 }).catch(() => {});
timing.revokeToUi = Date.now() - tOn;
ok(await apg.locator('button[aria-label="Setup"]').count() === 0 && !(await lsGet(apg, `gs:cup:${C}:token`)), `5 revoke: on reconnect Alex's tools disappear and the credential is dropped, no reload (${timing.revokeToUi} ms)`);
await apg.waitForTimeout(2500);
st = await get(`/api/cup/${C}`);
ok(st.matches[0].scores[SAMID][0] === 5 && !(st.audit || []).some((a) => a.reason === "Card check by Alex"), "5 queued: the correction made before the revocation is never applied or audited");
const sent = INJ.frames.filter((f) => f.m.type === "score" && f.m.reason === "Card check by Alex");
ok(sent.every((f) => f.m.token === ATOK), "5 queued: if it was transmitted at all it carried only Alex's own (revoked) credential");
const oc = await apg.evaluate(() => window.__outcomes.slice());
ok(!oc.some((o) => o.kind === "submit" && o.outcome === "acked" && o.value === 3), "5 queued: never shown as saved");
ok(apg.errs.length === 0, `5: no page errors (${apg.errs.join("|")})`);
// live socket: a frame with the revoked credential on an already-open socket is refused
const raw = await cupSock(C); raw.send({ type: "rosterAdd", reqId: "rv", players: [{ name: "Revoked Add", hcp: 1 }], token: ATOK }); await sleep(250);
ok(!(await get(`/api/cup/${C}`)).roster.some((p) => p.name === "Revoked Add") && raw.msgs.some((m) => m.type === "denied"), "5 revoke: the revoked credential is refused on any socket");

// ===== 6. account switching on one phone =====
const switchTo = (pg, acc) => pg.evaluate((a) => { if (a) localStorage.setItem("gs:account", JSON.stringify(a)); else localStorage.removeItem("gs:account"); dispatchEvent(new Event("gs-account")); }, acc);
await switchTo(apg, DACC);
await apg.waitForSelector('button[aria-label="Setup"]', { timeout: 8000 }).catch(() => {});
ok(await apg.locator('button[aria-label="Setup"]').count() === 1 && (await lsGet(apg, `gs:cup:${C}:tokacct`)) === DANA.accountId, "6 switch: signing in as Dana on Alex's phone brings Dana's commissioner tools (her own credential)");
await switchTo(apg, SACC); await apg.waitForTimeout(2000);
ok(await apg.locator('button[aria-label="Setup"]').count() === 0, "6 switch: switching to Sam (a golfer) shows no commissioner tools");
const stash = await lsGet(apg, `gs:cupseat:${DANA.accountId}:${C}`);
ok(!!stash && stash.includes(await lsGet(dpg, `gs:cup:${C}:token`)), "6 switch: Dana's credential is stashed for her account, not used by Sam");
await switchTo(apg, AACC); await apg.waitForTimeout(1500);
ok(await apg.locator('button[aria-label="Setup"]').count() === 0, "6 switch: back to Alex — still revoked");

// ===== 7. direct API bypass from the page =====
const bypass = await apg.evaluate(async ([c, a, d]) => {
  const p = (h, b) => fetch(`/api/cup/${c}/commish`, { method: "POST", headers: { "content-type": "application/json", ...h }, body: JSON.stringify(b) }).then((r) => r.status);
  return {
    asAlex: await p({ "x-account-id": a.id, "x-account-secret": a.secret }, { action: "appoint", seat: "acct_" + a.id }),
    danaIdAlexSecret: await p({ "x-account-id": d, "x-account-secret": a.secret }, { action: "remove", cid: "x" }),
    noAuth: await p({}, { action: "claim" }),
    forgedBody: await p({ "x-account-id": a.id, "x-account-secret": a.secret }, { action: "claim", acctId: d }),
  };
}, [C, AACC, DANA.accountId]);
ok(bypass.asAlex === 403 && bypass.danaIdAlexSecret === 401 && bypass.noAuth === 401 && bypass.forgedBody === 403, `7 bypass: refused (${JSON.stringify(bypass)})`);

// ===== 8. last-commissioner protection + audit in the UI =====
st = await get(`/api/cup/${C}`);
ok(st.commissioners.length === 1, "8: Dana is the only commissioner");
ok(await dpg.locator(".cmx-link", { hasText: "Step down" }).count() === 0 && await dpg.locator(".cmx-row.is-me .cmx-more").count() === 0, "8 last: the lead has no step-down / remove-self control");
const lr = await post(`/api/cup/${C}/commish`, { action: "leave" }, authH(DANA));
ok(lr.s === 409 && /always needs a commissioner|Hand over/i.test(lr.message || ""), "8 last: the server refuses to leave the Cup without a commissioner");
await dpg.locator(".cmx-hist .cmx-link").click(); await dpg.waitForTimeout(200);
const hist = await dpg.locator(".cmx-hist ol").innerText();
ok(/Dana Price became lead commissioner/.test(hist) && /Dana Price added Alex Reed/.test(hist) && /Dana Price removed Alex Reed/.test(hist), "8 audit: the change history shows migration, appointment and removal");
await shot(dpg, "cup_commish_history_390", ["coastal", "apex", "lowpower"]);
for (const ap of ["coastal", "apex", "lowpower"]) {
  await dpg.evaluate((a) => document.documentElement.setAttribute("data-appearance", a), ap); await dpg.waitForTimeout(120);
  for (const sel of [".cmx-nm b", ".cmx-role", ".cmx-note", ".cmx-hist li span", ".cmx-hist time", ".cmx-nm em"]) { const c = await contrast(dpg, sel); ok(c.worst >= 4.5, `10 contrast ${ap} ${sel} ${c.worst.toFixed(2)} (${c.which})`); }
}
await dpg.evaluate(() => document.documentElement.setAttribute("data-appearance", "coastal"));
const small = await dpg.evaluate(() => [...document.querySelectorAll(".cmx button, .cmx a")].filter((b) => b.offsetParent).map((b) => { const r = b.getBoundingClientRect(); return { h: r.height, t: b.textContent.trim().slice(0, 20) }; }).filter((x) => x.h < 44));
ok(!small.length, `10 tap targets >= 44px (${JSON.stringify(small)})`);
await dpg.setViewportSize({ width: 320, height: 640 }); await dpg.waitForTimeout(250);
ok(await noHScroll(dpg), "10 320: no horizontal overflow"); await shot(dpg, "cup_commish_320", ["coastal"]);
await dpg.setViewportSize({ width: 390, height: 844 });
ok(dpg.errs.length === 0, `no page errors on Dana's phone (${dpg.errs.join("|")})`);

// Commissioner-link acceptance on another phone (Sam): lands, accepts, gets tools.
const iv = await post(`/api/cup/${C}/commish`, { action: "invite" }, authH(DANA));
const sctx = await newCtx(SACC); const spg = await newPage(sctx);
await spg.goto(`${base}/#/cup/${C}?cinv=${iv.invite}`, { waitUntil: "domcontentloaded" }); await settle(spg);
ok(await spg.locator('[data-testid="commish-accept"]').isVisible(), "3 link: the commissioner link lands on an Accept card");
await shot(spg, "cup_commish_accept_390");
await spg.locator('[data-testid="commish-accept"] button.primary', { hasText: "Accept" }).click();
await spg.waitForSelector('button[aria-label="Setup"]', { timeout: 8000 }).catch(() => {});
ok(await spg.locator('button[aria-label="Setup"]').count() === 1 && (await get(`/api/cup/${C}`)).commissioners.some((c) => c.acct === SAM.accountId && c.role === "co"), "3 link: Sam accepts and has commissioner tools");
await openCommish(spg);
ok(await spg.locator(".cmx-link", { hasText: "Step down" }).count() === 1, "3: a co-commissioner can step down");
await shot(spg, "cup_commish_co_view_390");
await sctx.close();

// ===== 9. leagues =====
const lg = await post("/api/league/create", { name: "Tuesday Twilight", creatorName: "Dana Price" }, authH(DANA));
const jd = await post(`/api/league/${lg.code}/join`, { name: "Dana Price", hcp: 12 }, authH(DANA));
const ja = await post(`/api/league/${lg.code}/join`, { name: "Alex Reed", hcp: 14 }, authH(ALEX));
// P10-A2: a guest can't self-join a league (401 account-required); the commissioner adds the guest member.
const jgSelf = await post(`/api/league/${lg.code}/join`, { name: "Guest Gary", hcp: 20 });
ok(jgSelf.s === 401 && jgSelf.error === "account-required", "9 setup: a guest league self-join is refused (401 account-required)");
const jg = await post(`/api/league/${lg.code}/admin`, { op: "member.save", member: { name: "Guest Gary", hcp: 20 } }, { "x-league-admin": lg.adminSecret, ...authH(DANA) });
ok(lg.commissioner && jd.ok && ja.ok && jg.ok, "9 setup: an account-created league with two account members and a guest");
const lctx = await newCtx(DACC); await lctx.addInitScript(([l, m, t]) => { if (!localStorage.getItem("gs:leagues")) localStorage.setItem("gs:leagues", JSON.stringify([l])); }, [{ code: lg.code, name: "Tuesday Twilight", memberId: jd.memberId, memberToken: jd.memberToken, adminSecret: lg.adminSecret }]);
const lpg = await newPage(lctx);
t0 = Date.now();
await lpg.goto(`${base}/#/leagues/${lg.code}`, { waitUntil: "domcontentloaded" }); await lpg.waitForSelector(".lgx-tabs", { timeout: 12000 }).catch(() => {}); timing.league = Date.now() - t0;
await lpg.locator(".lgx-tabs .seg-btn", { hasText: "Roster" }).click(); await lpg.waitForTimeout(300);
ok(await lpg.locator(".cmx-card .cmx-row", { hasText: "Dana Price" }).locator(".cmx-role.lead").isVisible(), "9 league: the roster tab lists Dana as lead commissioner");
await lpg.locator(".cmx-card .cmx-add").click(); await lpg.waitForTimeout(200);
const lc = await lpg.locator(".cmx-card .cmx-cand span:first-child").allInnerTexts();
ok(lc.includes("Alex Reed") && !lc.includes("Guest Gary") && !lc.includes("Dana Price"), `9 league: candidates are account members not yet commissioners (${lc.join(", ")})`);
await lpg.locator(".cmx-card .cmx-cand", { hasText: "Alex Reed" }).click();
await lpg.waitForSelector(".cmx-card .cmx-row:has-text('Alex Reed')", { timeout: 6000 }).catch(() => {});
ok(await lpg.locator(".lgx-tr", { hasText: "Alex Reed" }).locator(".cmx-badge").count() === 1, "9 league: appointed; the roster shows a commissioner badge");
const al = await get(`/api/league/${lg.code}/state`, { ...authH(ALEX), "x-league-token": ja.memberToken });
ok(al.role === "admin", "9 league: Alex's account is now admin (server)");
await shot(lpg, "league_commish_390");
await lpg.setViewportSize({ width: 1280, height: 860 }); await lpg.waitForTimeout(300); await shot(lpg, "league_commish_1280"); ok(await noHScroll(lpg), "9 league 1280: no horizontal overflow");
for (const ap of ["coastal", "apex", "lowpower"]) { await lpg.evaluate((a) => document.documentElement.setAttribute("data-appearance", a), ap); await lpg.waitForTimeout(120); for (const sel of [".cmx-nm b", ".cmx-role"]) { const c = await contrast(lpg, sel); ok(c.worst >= 4.5, `10 league contrast ${ap} ${sel} ${c.worst.toFixed(2)} (${c.which})`); } }
// P10-A2: an ordinary member is now a signed-in account member (a guest can't self-join; the commissioner-added guest has no device token).
const MO = await signup("cmmomember", "Mo Member"); const MOACC = accOf(MO, "Mo Member", "cmmomember");
const jmo = await post(`/api/league/${lg.code}/join`, { name: "Mo Member", hcp: 16 }, authH(MO));
ok(jmo.ok && !!jmo.memberToken, "9 setup: a signed-in golfer joins the league as an ordinary member");
const gm = await newCtx(MOACC); await gm.addInitScript(([l]) => { if (!localStorage.getItem("gs:leagues")) localStorage.setItem("gs:leagues", JSON.stringify([l])); }, [{ code: lg.code, name: "Tuesday Twilight", memberId: jmo.memberId, memberToken: jmo.memberToken }]);
const gmp = await newPage(gm);
await gmp.goto(`${base}/#/leagues/${lg.code}`, { waitUntil: "domcontentloaded" }); await gmp.waitForSelector(".lgx-tabs", { timeout: 12000 }).catch(() => {});
await gmp.locator(".lgx-tabs .seg-btn", { hasText: "Roster" }).click(); await gmp.waitForTimeout(300);
ok(await gmp.locator(".cmx-card .cmx-row").count() === 2 && await gmp.locator(".cmx-card .cmx-add").count() === 0 && await gmp.locator(".cmx-hist").count() === 0, "9 league member view: sees the commissioners, no management, no audit");
await shot(gmp, "league_member_view_390", ["coastal"]);
ok(lpg.errs.length === 0 && gmp.errs.length === 0, `9: no page errors (${[...lpg.errs, ...gmp.errs].join("|")})`);

// ===== 11. COMMISH x COURSE-COMP: a club Cup / league is run by the club's staff =====
{
  const OWNA = await signup("cmclubown", "Olive Owner"), MGRA = await signup("cmclubmgr", "Max Manager");
  const ORG = (await post("/api/org/create", { name: "Lakeside GC" }, authH(OWNA))).orgId;
  const oi = await post(`/api/org/${ORG}/invite`, { role: "manager" }, authH(OWNA)); await post(`/api/org/${ORG}/accept`, { code: oi.code }, authH(MGRA));
  const MACC = accOf(MGRA, "Max Manager", "cmclubmgr");
  const mctx = await newCtx(MACC); const mpg = await newPage(mctx);
  await mpg.goto(`${base}/#/cup-club/${ORG}`, { waitUntil: "domcontentloaded" });
  await mpg.waitForSelector("h2:has-text('New club Ryder Cup')", { timeout: 12000 }).catch(() => {});
  ok(await mpg.locator("h2", { hasText: "New club Ryder Cup" }).count() === 1, "11 club: Course Management's club mode of the Cup create screen renders");
  ok(await noHScroll(mpg), "11 club create 390: no horizontal overflow");
  await shot(mpg, "cup_club_create_390");
  await mpg.getByPlaceholder(/Fall Classic/).fill("Lakeside Member Cup");
  await mpg.getByRole("button", { name: /Create/ }).last().click();
  await mpg.waitForURL(/#\/cup\/[A-Z0-9]+/, { timeout: 10000 }).catch(() => {});
  const CC = mpg.url().split("#/cup/")[1]?.replace(/\?.*/, "") || "";
  await settle(mpg);
  const cst = await get(`/api/cup/${CC}`);
  ok(cst.clubRun === true && !(cst.commissioners || []).length, "11 club: the Cup is club-run with no commissioner accounts");
  await openCommish(mpg);
  const step = (await mpg.locator(".cup-check", { hasText: "Commissioners" }).innerText()).replace(/\s+/g, " ");
  ok(/Club staff/.test(step), `11 club: the Commissioners step says the club's staff run it (${step.slice(0, 80)})`);
  ok(await mpg.locator('[data-testid="commish-club"]').isVisible() && await mpg.locator('[data-testid="commish-claim"]').count() === 0 && await mpg.locator(".cmx-add").count() === 0, "11 club: staff note shown; no 'Use my account', no 'Add a commissioner'");
  await mpg.waitForTimeout(1200);
  // CTX9 correction: the club staff grant lives in the account-scoped staff store (gs:staff9:<acct>), not the private-Cup
  // commissioner slot gs:cup:<C>:token (keeping it there made club Cups "My cups" for staff and readable by any account).
  const st9 = JSON.parse((await lsGet(mpg, `gs:staff9:${MACC.id}`)) || "{}");
  ok(!!st9.cup?.[CC]?.grant && !(await lsGet(mpg, `gs:cup:${CC}:token`)) && await mpg.locator('button[aria-label="Setup"]').count() === 1, "11 club: the staff credential stays on the device (commissioner sync never drops it)");
  for (const ap of ["coastal", "apex", "lowpower"]) { await mpg.evaluate((a) => document.documentElement.setAttribute("data-appearance", a), ap); await mpg.waitForTimeout(120); const c = await contrast(mpg, ".cmx-club .cmx-note"); ok(c.worst >= 4.5, `11 club contrast ${ap} ${c.worst.toFixed(2)} (${c.which})`); }
  await mpg.evaluate(() => document.documentElement.setAttribute("data-appearance", "coastal"));
  ok(await noHScroll(mpg), "11 club Commissioners 390: no horizontal overflow");
  await shot(mpg, "cup_club_commish_390");
  await mpg.setViewportSize({ width: 1280, height: 860 }); await mpg.waitForTimeout(300); ok(await noHScroll(mpg), "11 club 1280: no horizontal overflow"); await shot(mpg, "cup_club_commish_1280");
  // club league: the roster tab's Commissioners card explains the club runs it
  const cl = await post(`/api/org/${ORG}/league`, { name: "Club League" }, authH(MGRA));
  const lctx2 = await newCtx(MACC); await lctx2.addInitScript(([id, code, g]) => { if (!localStorage.getItem("gs:staff9:" + id)) localStorage.setItem("gs:staff9:" + id, JSON.stringify({ v: 1, league: { [code]: { grant: g, name: "Club League", at: Date.now() } }, cup: {} })); sessionStorage.setItem("gs:ctx9:mgmt:league:" + code, id); }, [MACC.id, cl.code, cl.adminSecret]); // CTX9 correction: seeded as Course Management keeps it (staff store + management context), not in the personal gs:leagues
  const lp2 = await newPage(lctx2);
  await lp2.goto(`${base}/#/leagues/${cl.code}?cm=${ORG}`, { waitUntil: "domcontentloaded" }); await lp2.waitForSelector(".lgx-tabs", { timeout: 12000 }).catch(() => {});
  await lp2.locator(".lgx-tabs .seg-btn", { hasText: "Roster" }).click().catch(() => {}); await lp2.waitForTimeout(300);
  ok(await lp2.locator('.cmx-card [data-testid="commish-club"]').isVisible() && await lp2.locator(".cmx-card .cmx-add").count() === 0, "11 club league: the Commissioners card says the club's staff run it");
  await shot(lp2, "league_club_commish_390", ["coastal"]);
  ok(mpg.errs.length === 0 && lp2.errs.length === 0, `11: no page errors (${[...mpg.errs, ...lp2.errs].join("|")})`);
}

console.log(`timing (ms, warm local build): ${JSON.stringify(timing)}`);
ok(timing.hub < 3000 && timing.league < 3000, `render time within budget (${JSON.stringify(timing)})`);
console.log(`\nCOMMISH running app: ${PASS} passed, ${FAIL} failed`);
await browser.close(); server.close(); await mf.dispose();
process.exit(FAIL ? 1 : 0);
