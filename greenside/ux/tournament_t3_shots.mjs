// Workstream C (tournaments T3/T4) — running-app screenshots + light checks. Drives the real Tournament screens
// against the real worker (miniflare) and captures the new organizer and golfer surfaces at 390x844 and 1280:
//   setup with templates + More options (starts, eligibility, side games), Manage (pairing draw, waitlist with
//   Admit, substitution sheet), a shotgun event's groups with start labels and a read-only group card, the
//   leaderboard with "thru" from non-first holes, the skins board, and the order-of-merit series board.
// Checks: no horizontal scroll, no page errors, small text >= 4.5:1 on the new surfaces.
// Run from greenside/: npx vite build && npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node ux/tournament_t3_shots.mjs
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
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(), DO = (c) => ({ className: c, useSQLite: true });
const EVID = evidenceDir(ROOT, "tournament2"); mkdirSync(EVID, { recursive: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
const NUMS = PARS.map((_, i) => i + 1);
const COURSE = { customCard: { reason: "test scorecard" }, id: "wan1", name: "Wanaki Golf Course", where: "Menomonee Falls, WI", teeName: "Blue", layout: "18", holeNums: NUMS, pars: PARS, si: SI, yards: PARS.map(() => 380), rating: 72.3, slope: 131 };
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".webmanifest": "application/manifest+json", ".ico": "image/x-icon" };
let ipn = 0;
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
    if (u.pathname.startsWith("/api")) {
      const c = []; for await (const x of req) c.push(x);
      const headers = { ...req.headers, "cf-connecting-ip": `203.0.113.${(++ipn) % 250 + 1}` };
      const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) });
      res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return;
    }
    let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
    res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p));
  } catch (e) { res.statusCode = 500; res.end(String(e)); }
});
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => { wss.handleUpgrade(req, socket, head, async (client) => { const early = []; let mws = null; client.on("message", (d) => { const s = typeof d === "string" ? d : d.toString(); if (mws) { try { mws.send(s); } catch { /* */ } } else early.push(s); }); try { const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": "203.0.113.9" } }); mws = r.webSocket; if (!mws) { client.close(); return; } mws.accept(); mws.addEventListener("message", (e) => { try { client.send(e.data); } catch { /* */ } }); mws.addEventListener("close", () => { try { client.close(); } catch { /* */ } }); for (const s of early.splice(0)) { try { mws.send(s); } catch { /* */ } } client.on("close", () => { try { mws.close(); } catch { /* */ } }); } catch { try { client.close(); } catch { /* */ } } }); });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const auth = (a) => (a ? { "x-account-id": a.accountId, "x-account-secret": a.secret } : {});
const post = async (p, a, b) => J(await mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${(++ipn) % 250 + 1}`, ...auth(a) }, body: JSON.stringify(b || {}) }));
const get = async (p, a) => J(await mf.dispatchFetch(base + p, { headers: { "cf-connecting-ip": `198.51.100.${(++ipn) % 250 + 1}`, ...auth(a) } }));
const rnd = (n = 10) => Math.random().toString(36).slice(2, 2 + n);
const signup = async (u, name) => ({ ...(await post("/api/account/signup", null, { username: u, password: "secret123", name })), name, username: u });
async function scorer(code, pid, sk) {
  const ws = (await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; const inbox = [];
  ws.accept(); ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  const waitFor = async (pred, ms = 3000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const i = inbox.findIndex(pred); if (i >= 0) return inbox.splice(i, 1)[0]; await sleep(5); } return null; };
  await sleep(20); ws.send(JSON.stringify({ type: "identify", pid, sk, rid: 1 })); await waitFor((m) => m.type === "identified");
  const score = async (player, hole, value) => { const op = { opId: "op_" + rnd(12), kind: "score", player, hole, value, scorer: "dev", seq: 1, basis: 0 }; ws.send(JSON.stringify({ type: "op", op })); return waitFor((m) => (m.type === "opAck" || m.type === "opConflict") && m.opId === op.opId); };
  return { score, close: () => { try { ws.close(); } catch { /* */ } } };
}

console.log("WS-C tournaments T3/T4 screenshots");
const SAM = await signup("t3sam", "Sam Host");
const NAMES = ["Ava Reed", "Ben Cole", "Cal Diaz", "Dee Park", "Eve Lund", "Fay Ito", "Gus Mora", "Hal Ruiz", "Ivy Webb", "Jon Kerr", "Kim Shaw", "Lou Vance", "Max Ortiz", "Ned Pike"];
const IDX = [2.1, 4.2, 6.3, 8.4, 10.5, 12.6, 14.7, 16.8, 18.9, 20.0, 22.1, 23.2, 9.9, 11.1];
const G = []; for (let i = 0; i < NAMES.length; i++) G.push(await signup("t3g" + i, NAMES[i]));
const ORG = (await post("/api/org/create", SAM, { name: "Riverside Golf Club" })).orgId;
ok(!!ORG, "club created");

// Event A: shotgun member day — flights, eligibility, skins, series, field of 12 + 2 on the waitlist
const startsAt = Date.now() + 3 * 3600000;
let r = await post(`/api/org/${ORG}/tournament`, SAM, { cfg: { name: "Spring Member Day", startsAt, course: COURSE, format: "both", flights: [{ name: "A", max: 12 }, { name: "B", max: null }], start: { type: "shotgun" }, eligibility: { maxIndex: 24 }, skins: { competition: "gross" }, series: "Summer Order of Merit", groupSize: 3, capacity: 12, checkin: "off", prizePlaces: 3 } });
ok(r.ok, "event A created");
const A = r.code; const admA = (b) => post(`/api/org/${ORG}/tournament/${A}/admin`, SAM, b);
await admA({ action: "publish" });
const pid = [];
for (let i = 0; i < 14; i++) pid[i] = (await post(`/api/tournament/${A}/register`, G[i], { name: G[i].name, hcpIndex: IDX[i] })).pid;
await admA({ action: "drawGroups", order: "flight" });

const browser = await blockProductionAll(await chromium.launch());
async function ctxFor(acct, w = 390, h = 844) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: w < 800 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|services\.arcgis|\/api\/holemap|\/api\/weather/, (x) => x.abort());
  await ctx.addInitScript(([a]) => { if (!sessionStorage.getItem("__init")) { sessionStorage.setItem("__init", "1"); if (a) localStorage.setItem("gs:account", JSON.stringify(a)); localStorage.setItem("gs:appearance", "coastal"); } }, [acct ? { id: acct.accountId, secret: acct.secret, name: acct.name, username: acct.username } : null]);
  const pg = await ctx.newPage(); pg.setDefaultTimeout(9000); pg.on("dialog", (d) => d.accept());
  const errs = []; pg.on("pageerror", (e) => errs.push(String(e)));
  return { ctx, pg, errs };
}
const noHScroll = async (pg) => pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const lowContrast = (pg, sel) => pg.evaluate((s) => {
  const parse = (c) => { const m = (c.match(/[\d.]+/g) || [0, 0, 0]).map(Number); return { r: m[0], g: m[1], b: m[2], a: m[3] == null ? 1 : m[3] }; };
  const chan = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const lum = (c) => 0.2126 * chan(c.r) + 0.7152 * chan(c.g) + 0.0722 * chan(c.b);
  const bgOf = (el) => { let n = el; while (n) { const cs = getComputedStyle(n); const p = parse(cs.backgroundColor); if (p.a > 0.5) return p; if (cs.backgroundImage && cs.backgroundImage !== "none") { const m = cs.backgroundImage.match(/rgba?\([^)]+\)/); if (m) return parse(m[0]); } n = n.parentElement; } return { r: 0, g: 0, b: 0, a: 1 }; };
  const bad = [];
  document.querySelectorAll(s + " *").forEach((el) => {
    if (!(el instanceof HTMLElement) || el.closest("svg") || el.closest(".scard") || !el.offsetParent) return;
    if (![...el.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim())) return;
    const cs = getComputedStyle(el); if (parseFloat(cs.fontSize) >= 24 || el.closest("button:disabled")) return;
    const f = parse(cs.color), b = bgOf(el); const L1 = lum(f), L2 = lum(b); const r = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    if (r < 4.5) bad.push(`${el.className || el.tagName}:"${el.textContent.trim().slice(0, 16)}" ${r.toFixed(2)}`);
  });
  return bad;
}, sel);
const shot = (pg, name, full = true) => pg.screenshot({ path: join(EVID, name + ".png"), fullPage: full });
const openGroups = async (pg) => { await pg.locator(".eg-tog").first().waitFor(); const t = pg.locator('.eg-tog[aria-expanded="false"]'); while (await t.count()) await t.first().click(); }; // P14-J: groups start closed
const tab = (pg, name) => pg.getByRole("tab", { name }).click();

try {
  for (const w of [390, 1280]) {
    const h = w === 390 ? 844 : 900;
    const S = await ctxFor(SAM, w, h); const pg = S.pg;
    // 1. setup: templates + More options
    await pg.goto(`${base}/#/org/tournaments`, { waitUntil: "domcontentloaded" });
    await pg.getByRole("link", { name: /New tournament/ }).first().click();
    await pg.waitForSelector(".tn-tpl");
    ok(await pg.locator(".tn-tpl-chip").count() >= 5, `${w}: setup offers templates and a past event`);
    await shot(pg, `t3_setup_templates_${w}`, false);
    await pg.locator(".tn-tpl-chip", { hasText: "Shotgun member day" }).click();
    await pg.getByRole("button", { name: /More options/ }).click();
    await pg.waitForSelector(".tn-adv");
    ok((await pg.locator(".tn-adv").innerText()).includes("Shotgun"), `${w}: the template fills the start plan`);
    ok(await noHScroll(pg), `${w}: setup has no horizontal scroll`);
    const bad = await lowContrast(pg, ".tn-setup"); ok(bad.length === 0, `${w}: setup small text >= 4.5:1 ${bad.slice(0, 4).join(" | ")}`);
    await shot(pg, `t3_setup_more_${w}`);
    await pg.locator(".tn-tpl-chip.past").click();
    await pg.waitForSelector(".tn-sheet");
    await shot(pg, `t3_setup_pastevent_${w}`, false);

    // 2. manage before the start: pairing draw, waitlist, substitution
    await pg.goto(`${base}/#/t/${A}?cm=${ORG}`, { waitUntil: "domcontentloaded" }); await pg.reload();
    await pg.waitForSelector(".tn-hero");
    await tab(pg, "Manage");
    await pg.waitForSelector(".tn-wait");
    ok((await pg.locator(".tn-wait").innerText()).includes("Max Ortiz"), `${w}: waitlist in order with Admit`);
    ok(await pg.locator(".tn-draw-row select").count() === 1, `${w}: pairing choice next to Draw groups`);
    ok(await noHScroll(pg), `${w}: manage has no horizontal scroll`);
    await shot(pg, `t3_manage_prestart_${w}`);
    ok(await pg.locator('.eg-tog[aria-expanded="true"]').count() === 0, `${w}: groups start closed`); await openGroups(pg);
    await pg.getByRole("button", { name: `Manage ${NAMES[7]}` }).first().click();
    await pg.getByRole("button", { name: /Substitute another golfer/ }).click();
    await pg.waitForSelector(".tn-sheet");
    await shot(pg, `t3_manage_substitute_${w}`, false);
    await pg.keyboard.press("Escape");
    await tab(pg, "Tee times");
    await pg.waitForSelector(".tn-grp");
    ok((await pg.locator(".tn-grp").first().innerText()).match(/Hole \d+/), `${w}: shotgun groups show their starting hole`);
    await shot(pg, `t3_groups_shotgun_${w}`);
    ok(S.errs.length === 0, `${w}: no page errors (organizer) ${S.errs.join(" | ")}`);
    await S.ctx.close();
  }

  // start + play 9 holes from each group's own starting hole
  await admA({ action: "start" });
  const v0 = await get(`/api/tournament/${A}`, SAM);
  const startOf = {}; for (const g of v0.groups) for (const p of g.players) startOf[p.pid] = Number(String(g.start).replace(/\D+$/, ""));
  const conns = {}; const owner = {};
  for (const g of v0.groups) { const lead = g.players[0].pid; const i = pid.indexOf(lead); const p = await post(`/api/tournament/${A}/play`, G[i], {}); conns[lead] = await scorer(A, lead, p.sk); for (const x of g.players) owner[x.pid] = lead; }
  const playOrder = (s) => { const i = NUMS.indexOf(s); return NUMS.map((_, k) => NUMS[(i + k) % 18]); };
  await Promise.all(Object.keys(owner).map(async (p, n) => { const c = conns[owner[p]]; const order = playOrder(startOf[p]); const holes = n % 3 === 0 ? 7 : 9; for (let k = 0; k < holes; k++) { const hh = order[k]; await c.score(p, hh, PARS[hh - 1] + ((k + n) % 4 === 0 ? 1 : (k + n) % 7 === 0 ? -1 : 0)); } }));
  for (const c of Object.values(conns)) c.close();

  for (const w of [390, 1280]) {
    const h = w === 390 ? 844 : 900;
    const S = await ctxFor(G[0], w, h); const pg = S.pg;
    await pg.goto(`${base}/#/t/${A}`, { waitUntil: "domcontentloaded" });
    await pg.waitForSelector(".tn-board");
    ok((await pg.locator(".tn-board").first().innerText()).includes("*"), `${w}: thru marks golfers who started on another hole`);
    await shot(pg, `t3_board_live_${w}`);
    await pg.locator(".tn-boardsw").getByRole("radio", { name: "Skins" }).click();
    await pg.waitForSelector(".tn-skins");
    ok(await noHScroll(pg), `${w}: skins has no horizontal scroll`);
    const bad = await lowContrast(pg, ".tn-skins"); ok(bad.length === 0, `${w}: skins small text >= 4.5:1 ${bad.slice(0, 4).join(" | ")}`);
    await shot(pg, `t3_board_skins_${w}`);
    await tab(pg, "Groups");
    await openGroups(pg); await pg.locator(".tn-grp-open").first().click();
    await pg.waitForSelector(".tn-grp-card .scard, .tn-grp-card table, .tn-grp-card .sc-wrap", { timeout: 9000 }).catch(() => null);
    ok(await pg.locator(".tn-grp-card").count() === 1, `${w}: another group's card opens read-only`);
    ok(await noHScroll(pg), `${w}: group card has no horizontal scroll`);
    await shot(pg, `t3_group_card_${w}`);
    ok(S.errs.length === 0, `${w}: no page errors (golfer) ${S.errs.join(" | ")}`);
    await S.ctx.close();
  }

  // finalize A, run it again a week later (duplicate), play + finalize, then the series board
  r = await admA({ action: "finalize" });
  if (!r.ok && r.error === "unsettled") r = await admA({ action: "finalize", settle: true, reason: "Light failing" });
  if (!r.ok) { await admA({ action: "shortenRound", holes: 7, reason: "Darkness" }); r = await admA({ action: "finalize" }); }
  ok(r.ok, "event A finalized " + (r.error || ""));
  r = await post(`/api/org/${ORG}/tournament`, SAM, { from: A, cfg: { startsAt: startsAt + 7 * 86400000, name: "Summer Member Day" } });
  const B = r.code; ok(!!B, "event duplicated");
  const admB = (b) => post(`/api/org/${ORG}/tournament/${B}/admin`, SAM, b);
  await admB({ action: "config", patch: { flights: [], start: { type: "tee" }, skins: null } });
  await admB({ action: "publish" });
  const pb = []; for (let i = 0; i < 6; i++) pb[i] = (await post(`/api/tournament/${B}/register`, G[i], { name: G[i].name, hcpIndex: IDX[i] })).pid;
  await admB({ action: "drawGroups", order: "handicap" }); await admB({ action: "start" });
  for (let i = 0; i < 6; i++) { const p = await post(`/api/tournament/${B}/play`, G[i], {}); const c = await scorer(B, pb[i], p.sk); for (const hh of NUMS) await c.score(pb[i], hh, PARS[hh - 1] + (hh % (i + 3) === 0 ? 1 : 0)); c.close(); }
  r = await admB({ action: "finalize" }); ok(r.ok, "event B finalized " + (r.error || ""));

  for (const w of [390, 1280]) {
    const h = w === 390 ? 844 : 900;
    const S = await ctxFor(SAM, w, h); const pg = S.pg;
    await pg.goto(`${base}/#/t/${B}?cm=${ORG}`, { waitUntil: "domcontentloaded" });
    await pg.waitForSelector(".tn-board");
    await pg.locator(".tn-boardsw").getByRole("radio", { name: "Order of merit" }).click();
    await pg.waitForSelector(".tn-ser");
    ok((await pg.locator(".tn-series").innerText()).includes("Summer Order of Merit"), `${w}: series standings across both events`);
    ok(await noHScroll(pg), `${w}: series has no horizontal scroll`);
    const bad = await lowContrast(pg, ".tn-series"); ok(bad.length === 0, `${w}: series small text >= 4.5:1 ${bad.slice(0, 4).join(" | ")}`);
    await shot(pg, `t3_board_series_${w}`);
    await tab(pg, "Manage");
    await pg.waitForSelector(".tn-card");
    await shot(pg, `t3_manage_official_${w}`, false);
    ok(S.errs.length === 0, `${w}: no page errors (series) ${S.errs.join(" | ")}`);
    await S.ctx.close();
  }
} catch (e) { FAIL++; console.log("  FAIL: crashed", e); }
await browser.close(); server.close(); await mf.dispose();
console.log(`WS-C T3/T4 screenshots: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
