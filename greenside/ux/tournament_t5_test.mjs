// WS-T5 (tournaments T3/T4/T5) — running-app journeys + screenshots against the real worker (miniflare):
//   organizer: manual pairing board (tap-to-swap, lock a group), bracket seeding, recording a concession from the
//              bracket, the sharing card (spectator link create / turn off), Course management's tournaments panel;
//   golfer:    my match in the knockout, the team (better ball) board, shotgun hole navigation wrapping past 18;
//   spectator: the public #/watch board (names per privacy), the revoked-link message, the clubhouse TV rotation.
// Screenshots at 390x844 and 1280 in Signature and Daylight into docs/review/tournament3/.
// Checks: no horizontal scroll, no page errors, small text >= 4.5:1 on the new surfaces.
// Run from greenside/: npx vite build && npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node ux/tournament_t5_test.mjs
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.T5_PORT), DO = (c) => ({ className: c, useSQLite: true });
const EVID = evidenceDir(ROOT, "tournament3"); mkdirSync(EVID, { recursive: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1" },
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
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
const post = async (p, a, b, h = {}) => J(await mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${(++ipn) % 250 + 1}`, ...auth(a), ...h }, body: JSON.stringify(b || {}) }));
const get = async (p, a, h = {}) => J(await mf.dispatchFetch(base + p, { headers: { "cf-connecting-ip": `198.51.100.${(++ipn) % 250 + 1}`, ...auth(a), ...h } }));
const rnd = (n = 10) => Math.random().toString(36).slice(2, 2 + n);
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret, name: n }; };
async function scorer(code, pid, sk) {
  const ws = (await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; const inbox = [];
  ws.accept(); ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  const waitFor = async (pred, ms = 3000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const i = inbox.findIndex(pred); if (i >= 0) return inbox.splice(i, 1)[0]; await sleep(5); } return null; };
  await sleep(20); ws.send(JSON.stringify({ type: "identify", pid, sk, rid: 1 })); await waitFor((m) => m.type === "identified");
  const score = async (player, hole, value) => { const op = { opId: "op_" + rnd(12), kind: "score", player, hole, value, scorer: "dev", seq: 1, basis: 0 }; ws.send(JSON.stringify({ type: "op", op })); return waitFor((m) => (m.type === "opAck" || m.type === "opConflict") && m.opId === op.opId); };
  return { score, close: () => { try { ws.close(); } catch { /* */ } } };
}
async function playCard(code, g, pid, values) {
  const x = await post(`/api/tournament/${code}/play`, g, {});
  const c = await scorer(x.code, pid, x.sk); let acks = 0;
  for (const h of NUMS) { const v = values(h); if (v == null) continue; const a = await c.score(pid, h, v); if (a?.type === "opAck") acks++; }
  c.close(); return acks;
}

console.log("WS-T5 tournaments: pairing board, knockout bracket, team board, spectator + clubhouse (running app)");
const OWN = await acct("Sam Host");
const ORG = (await post("/api/org/create", OWN, { name: "Riverside Golf Club" })).orgId;
ok(!!ORG, "club created");
const NAMES = ["Ava Reed", "Ben Cole", "Cal Diaz", "Dee Park", "Eve Lund", "Fay Moss", "Gus Hill", "Hal Ruiz"];
const G = []; for (const n of NAMES) G.push(await acct(n));
const startsAt = Date.now() + 3600000;
const view = (code, a = OWN) => get(`/api/tournament/${code}`, a);
const adm = (code) => (b) => post(`/api/org/${ORG}/tournament/${code}/admin`, OWN, b);

// Event PA: stroke play, 8 golfers in two groups — the pairing board journey (pre-start).
let r = await post(`/api/org/${ORG}/tournament`, OWN, { cfg: { name: "Pairing Day", startsAt, course: COURSE, format: "net", groupSize: 4, checkin: "off" } });
const PA = r.code; const admPA = adm(PA);
await admPA({ action: "publish" });
const pa = []; for (let i = 0; i < 8; i++) pa[i] = (await post(`/api/tournament/${PA}/register`, G[i], { name: NAMES[i], hcpIndex: 4 + i * 2 })).pid;
await admPA({ action: "drawGroups", order: "registration" });
// Event MP: match play knockout, 6 golfers (two byes).
r = await post(`/api/org/${ORG}/tournament`, OWN, { cfg: { name: "Club Match Play", startsAt, course: COURSE, match: { seeding: "handicap", allowance: 100 }, checkin: "off" } });
const MP = r.code; const admMP = adm(MP);
await admMP({ action: "publish" });
const pm = []; for (let i = 0; i < 6; i++) pm[i] = (await post(`/api/tournament/${MP}/register`, G[i], { name: NAMES[i], hcpIndex: 2 + i * 2 })).pid;
// Event TB: better ball, 8 golfers, started with some holes played.
r = await post(`/api/org/${ORG}/tournament`, OWN, { cfg: { name: "Better Ball", startsAt, course: COURSE, format: "both", team: { kind: "fourball" }, groupSize: 4, checkin: "off" } });
const TB = r.code; const admTB = adm(TB);
await admTB({ action: "publish" });
const pt = []; for (let i = 0; i < 8; i++) pt[i] = (await post(`/api/tournament/${TB}/register`, G[i], { name: NAMES[i], hcpIndex: 8 + i })).pid;
await admTB({ action: "drawGroups", order: "registration" });
await admTB({ action: "start" });
for (let i = 0; i < 8; i++) await playCard(TB, G[i], pt[i], (h) => (h <= 6 + (i % 3) ? PARS[h - 1] + ((h + i) % 4 === 0 ? 1 : (h + i) % 5 === 0 ? -1 : 0) : null));
// Event SG: shotgun, 4 golfers in two groups — one group starts on a hole other than the 1st.
r = await post(`/api/org/${ORG}/tournament`, OWN, { cfg: { name: "Shotgun Scramble Day", startsAt, course: COURSE, format: "gross", groupSize: 2, checkin: "off", start: { type: "shotgun" } } });
const SG = r.code; const admSG = adm(SG);
await admSG({ action: "publish" });
const ps = []; for (let i = 0; i < 4; i++) ps[i] = (await post(`/api/tournament/${SG}/register`, G[i], { name: NAMES[i], hcpIndex: 10 })).pid;
await admSG({ action: "drawGroups", order: "registration" });
r = await admSG({ action: "start" });
ok(r.ok, "shotgun event started");

const browser = await blockProductionAll(await chromium.launch()); // the production site is never contacted from a test
async function ctxFor(acctX, w = 390, appearance = "coastal") {
  const h = w === 390 ? 844 : 900;
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: w < 800 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|services\.arcgis|nominatim|\/api\/holemap|\/api\/weather/, (x) => x.abort());
  await ctx.addInitScript(([a, ap]) => { if (!sessionStorage.getItem("__init")) { sessionStorage.setItem("__init", "1"); if (a) localStorage.setItem("gs:account", JSON.stringify(a)); localStorage.setItem("gs:appearance", ap); } }, [acctX ? { id: acctX.id, secret: acctX.secret, name: acctX.name, username: "u" + acctX.id.slice(0, 6) } : null, appearance]);
  const pg = await ctx.newPage(); pg.setDefaultTimeout(9000); pg.on("dialog", (d) => d.accept());
  const errs = []; pg.on("pageerror", (e) => errs.push(String(e)));
  return { ctx, pg, errs };
}
const noHScroll = async (pg) => pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const lowContrast = (pg, sel) => pg.evaluate((s) => {
  // color-mix() computes to "color(srgb r g b / a)" with 0..1 channels: scale those to 0..255
  const parse = (c) => { const m = (c.match(/[\d.]+/g) || [0, 0, 0]).map(Number); const k = /^color\(srgb/.test(c) ? 255 : 1; return { r: m[0] * k, g: m[1] * k, b: m[2] * k, a: m[3] == null ? 1 : m[3] }; };
  const chan = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const lum = (c) => 0.2126 * chan(c.r) + 0.7152 * chan(c.g) + 0.0722 * chan(c.b);
  const bgOf = (el) => { let n = el; while (n) { const cs = getComputedStyle(n); const p = parse(cs.backgroundColor); if (p.a > 0.5) return p; if (cs.backgroundImage && cs.backgroundImage !== "none") { const m = cs.backgroundImage.match(/rgba?\([^)]+\)/); if (m) return parse(m[0]); } n = n.parentElement; } return { r: 0, g: 0, b: 0, a: 1 }; };
  const bad = [];
  document.querySelectorAll(s + " *").forEach((el) => {
    if (!(el instanceof HTMLElement) || el.closest("svg") || !el.offsetParent) return;
    if (![...el.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim())) return;
    const cs = getComputedStyle(el); if (parseFloat(cs.fontSize) >= 24 || el.closest("button:disabled") || parseFloat(cs.opacity) < 1) return;
    const f = parse(cs.color), b = bgOf(el); const L1 = lum(f), L2 = lum(b); const r = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    if (r < 4.5) bad.push(`${el.className || el.tagName}:"${el.textContent.trim().slice(0, 16)}" ${r.toFixed(2)}`);
  });
  return bad;
}, sel);
const shot = (pg, name, full = true) => pg.screenshot({ path: join(EVID, name + ".png"), fullPage: full });
const tab = (pg, name) => pg.getByRole("tab", { name }).click();
const settle = (pg, ms = 500) => pg.waitForTimeout(ms);
const checkSurface = async (pg, sel, label) => {
  ok(await noHScroll(pg), `${label}: no horizontal scroll`);
  const bad = await lowContrast(pg, sel); ok(bad.length === 0, `${label}: small text >= 4.5:1 ${bad.slice(0, 4).join(" | ")}`);
};
let watchLink = null;

try {
  const ONLY = process.env.T5_ONLY || "";
  // ======================================================== 1. organizer journeys (390, signature)
  if (!ONLY) {
    const S = await ctxFor(OWN, 390); const pg = S.pg;
    // 1a. pairing board: tap Ava (group 1) then Eve (group 2) swaps them
    await pg.goto(`${base}/#/t/${PA}?cm=${ORG}`, { waitUntil: "domcontentloaded" });
    await tab(pg, "Manage"); await pg.waitForSelector(".t5-pair");
    const before = Object.fromEntries((await view(PA)).field.map((f) => [f.pid, f.group]));
    // P14-J: the board's groups start collapsed; open them all to see both golfers
    ok(await pg.locator('.t5-pg .eg-tog[aria-expanded="true"]').count() === 0, "pairing groups start collapsed");
    for (const g of await pg.locator(".t5-pg .eg-tog").all()) await g.click();
    await pg.locator(".t5-golfer", { hasText: "Ava Reed" }).click();
    ok(await pg.locator(".t5-golfer.sel", { hasText: "Ava Reed" }).count() === 1, "tap selects a golfer");
    await pg.locator(".t5-golfer", { hasText: "Eve Lund" }).click();
    await pg.waitForFunction(() => !document.querySelector(".t5-golfer.sel"));
    await settle(pg, 700);
    const after = Object.fromEntries((await view(PA)).field.map((f) => [f.pid, f.group]));
    ok(after[pa[0]] === before[pa[4]] && after[pa[4]] === before[pa[0]], "tap, tap swaps two golfers between groups");
    // move: select Ben, then "Move here" on the other group
    await pg.locator(".t5-golfer", { hasText: "Ben Cole" }).click();
    await pg.locator(".t5-movehere").first().click();
    await settle(pg, 700);
    const v2 = await view(PA);
    ok(v2.field.find((f) => f.pid === pa[1]).group !== after[pa[1]], "Move here moves a golfer to another group");
    // lock group 1
    await pg.getByRole("button", { name: "Lock group 1" }).click();
    await pg.waitForSelector(".t5-pg.locked");
    const v3 = await view(PA);
    ok((v3.locks || []).includes("1"), "locking a group from the board is saved");
    ok(v3.audit.some((a) => a.action === "swapped") && v3.audit.some((a) => a.action === "group-locked" || /lock/i.test(a.action)), "swap and lock are in the event history");
    ok(await pg.locator(".t5-pg.locked .t5-golfer:disabled").count() >= 1, "golfers in a locked group cannot be picked");
    // 1b. sharing: create a spectator link
    await admPA({ action: "start" });
    await pg.reload({ waitUntil: "domcontentloaded" }); await tab(pg, "Manage");
    await pg.waitForSelector(".t5-share");
    await pg.getByRole("button", { name: /Create link/ }).click();
    await pg.waitForSelector(".t5-share-out code");
    watchLink = (await pg.locator(".t5-share-out code").innerText()).trim();
    ok(/#\/watch\/[A-Za-z0-9_-]+\/[A-Za-z0-9]{24}$/.test(watchLink) && !watchLink.includes(PA), "spectator link created (no event code in it)");
    ok(S.errs.length === 0, "organizer pages: no errors " + S.errs.join(" | "));
    // 1c. knockout: seed from the bracket panel
    await pg.goto(`${base}/#/t/${MP}?cm=${ORG}`, { waitUntil: "domcontentloaded" });
    await tab(pg, "Manage"); await pg.waitForSelector(".t5-seed-card");
    await pg.getByRole("button", { name: /Seed bracket/ }).click();
    await settle(pg, 800);
    let vm = await view(MP);
    ok(vm.match?.seeded && vm.match.bracket.rounds === 3, "bracket seeded from the Manage panel");
    await admMP({ action: "start" });
    vm = await view(MP);
    const qf = vm.match.bracket.matches[0].filter((m) => !m.bye);
    const [mA, mB] = qf; const idx = (p) => pm.indexOf(p);
    await playCard(MP, G[idx(mA.a)], mA.a, (h) => (h <= 14 ? (h <= 7 ? PARS[h - 1] - 1 : PARS[h - 1]) : null));
    await playCard(MP, G[idx(mA.b)], mA.b, (h) => (h <= 14 ? PARS[h - 1] + 1 : null));
    await playCard(MP, G[idx(mB.a)], mB.a, (h) => (h <= 3 ? PARS[h - 1] : null));
    // record a concession from the bracket on the leaderboard tab
    await pg.reload({ waitUntil: "domcontentloaded" }); await tab(pg, "Leaderboard");
    await pg.waitForSelector(".t5-bracket");
    ok(await pg.locator(".t5-bm-label", { hasText: "&" }).count() >= 1, "a match decided on the cards shows its result (e.g. 5&4)");
    const btn = pg.locator(".t5-bm", { hasText: NAMES[idx(mB.b)] }).getByRole("button", { name: /Record result/ });
    await btn.click();
    await pg.waitForSelector(".tn-sheet, [role=dialog]");
    await pg.getByRole("radio", { name: NAMES[idx(mB.b)] }).first().click().catch(() => {});
    await pg.getByRole("button", { name: /wins$/ }).click();
    await settle(pg, 900);
    vm = await view(MP);
    const cB = vm.match.bracket.matches[0].find((m) => m.id === mB.id);
    ok(cB.winner && cB.label === "Conceded" && vm.audit.some((a) => a.action === "match-decided"), "concession recorded from the bracket (audited)");
    ok(S.errs.length === 0, "bracket pages: no errors " + S.errs.join(" | "));
    // 1d. Course management lists the club's tournaments
    await pg.goto(`${base}/#/org`, { waitUntil: "domcontentloaded" });
    await pg.locator('[data-testid="cmd-card-tournaments"]').click(); // P13: its own card on the Course Management overview
    await pg.waitForSelector(".t5-orgtour");
    await pg.waitForFunction(() => document.querySelectorAll(".t5-orgtour-row").length >= 4, null, { timeout: 9000 }).catch(() => {});
    ok(await pg.locator(".t5-orgtour-row").count() >= 4, "Course management lists the club's tournaments");
    await pg.locator(".t5-orgtour-row", { hasText: "Pairing Day" }).locator(".t5-orgtour-flags").waitFor().catch(() => {});
    ok(await pg.locator(".t5-orgtour-row", { hasText: "Pairing Day" }).locator("[aria-label='Spectator link on']").count() === 1, "the panel flags the event with a spectator link");
    await S.ctx.close();
  }
  // ======================================================== 2. golfer journeys
  {
    // 2a. shotgun: the golfer on a later starting hole navigates in play order and wraps past 18
    const vs = await view(SG);
    const g2 = vs.groups.find((g) => Number(String(g.start || "").match(/^(\d+)/)?.[1] || 1) > 1);
    ok(!!g2, "a shotgun group starts on a hole other than the 1st");
    if (g2) {
      const startHole = Number(String(g2.start).match(/^(\d+)/)[1]);
      const who = g2.players[0].pid; const gi = ps.indexOf(who);
      // play to the last card hole so the next hole wraps
      await playCard(SG, G[gi], who, (h) => (h >= startHole ? PARS[h - 1] : null));
      const S = await ctxFor(G[gi], 390); const pg = S.pg;
      await pg.goto(`${base}/#/t/${SG}`, { waitUntil: "domcontentloaded" });
      await pg.getByRole("button", { name: /Resume round|Start round|Open my scorecard/ }).click();
      await pg.waitForURL(/#\/r\//, { timeout: 9000 }).catch(() => {});
      await pg.waitForSelector(".hnum, .glmap, .hx-info", { timeout: 9000 }).catch(() => {});
      await settle(pg, 900);
      const holeNow = async () => pg.evaluate(() => { const t = document.querySelector(".hnum")?.textContent || ""; const m = t.match(/\d+/); return m ? Number(m[0]) : null; });
      // resumes on the next hole to play: the card is full from the start hole to 18, so that is the 1st
      const next = pg.getByRole("button", { name: "Next hole" }), prev = pg.getByRole("button", { name: "Previous hole" });
      let h = await holeNow();
      ok(h === 1, `shotgun (start hole ${startHole}, played ${startHole}-18): resumes on hole 1, got ${h}`);
      if (h === 1) {
        await prev.click(); await settle(pg, 200);
        ok(await holeNow() === 18, "previous from hole 1 is hole 18 in play order (wraps back past the 1st)");
        await next.click(); await settle(pg, 200);
        ok(await holeNow() === 1, "next after 18 is hole 1");
        let guard = 0; while ((await holeNow()) !== startHole - 1 && guard++ < 20) { await next.click(); await settle(pg, 80); }
        ok(await holeNow() === startHole - 1 && await next.isDisabled(), `the round ends on hole ${startHole - 1}, the hole before the start: Next is disabled`);
        let g2c = 0; while ((await holeNow()) !== startHole && g2c++ < 20) { await prev.click(); await settle(pg, 60); }
        ok(await holeNow() === startHole && await prev.isDisabled(), `the start hole ${startHole} is the first in play order: Previous is disabled`);
        await shot(pg, "t5_shotgun_wrap_390", false);
      } else { const dbg = await pg.evaluate(() => ({ url: location.hash, hnum: document.querySelector(".hnum")?.textContent, dlg: !!document.querySelector(".cellcard, [role=dialog]"), act: document.activeElement?.tagName, body: document.body.innerText.slice(0, 300) })); await pg.screenshot({ path: "/tmp/claude-0/s/019945020578/scratchpad/t5logs/sg_dbg.png" }); ok(false, "shotgun hole navigation reached hole 18: " + JSON.stringify(dbg)); }
      ok(S.errs.length === 0, "round screen: no errors " + S.errs.join(" | "));
      await S.ctx.close();
    }
  }
  if (!ONLY || ONLY === "golfer") {
    // 2b. knockout: the golfer sees their match on the entry card
    const vm = await view(MP);
    const inPlay = vm.match.bracket.matches[0].find((m) => !m.bye && !m.winner) || vm.match.bracket.matches[1].find((m) => m.a && m.b);
    const S = await ctxFor(G[0], 390); const pg = S.pg;
    await pg.goto(`${base}/#/t/${MP}`, { waitUntil: "domcontentloaded" });
    await pg.waitForSelector(".t5-mymatch");
    ok(/bye/i.test(await pg.locator(".t5-mymatch").innerText()), "the top seed sees their bye on the entry card");
    ok(await pg.locator(".t5-bm-side.mine").count() >= 1, "the golfer's own line is marked in the bracket");
    ok(S.errs.length === 0, "golfer bracket: no errors"); void inPlay;
    // 2c. team board + name consent
    await pg.goto(`${base}/#/t/${TB}`, { waitUntil: "domcontentloaded" });
    await pg.waitForSelector(".t5-team");
    ok(await pg.locator(".t5-team .tn-lb-item.mine").count() === 1, "the golfer's team is highlighted on the team board");
    ok(/Team:/.test(await pg.locator(".tn-me").innerText()), "the entry card names the golfer's team");
    await pg.getByRole("radio", { name: "Individuals" }).click();
    ok(await pg.locator(".tn-lb").count() >= 1 && await pg.locator(".t5-team").count() === 0, "individual boards one tap away");
    await pg.goto(`${base}/#/t/${PA}`, { waitUntil: "domcontentloaded" });
    // TOUR7b: on a live event the name consent sits behind the entry card's "Details" disclosure
    await pg.waitForSelector(".tn-me"); if (await pg.locator(".tn-me-more").count()) await pg.locator(".tn-me-more").click();
    await pg.waitForSelector(".t5-consent");
    await pg.locator(".t5-consent input").click();
    await pg.waitForFunction(() => document.querySelector(".t5-consent input")?.checked === true, null, { timeout: 5000 }).catch(() => {});
    const vg = await view(PA, G[0]);
    ok(vg.me?.showName === true, "a golfer consents to show their name on public boards");
    await S.ctx.close();
  }
  // ======================================================== 3. spectator + clubhouse
  if (!ONLY) {
  const tvk = await post(`/api/org/${ORG}/tv-key`, OWN, {});
  ok(tvk.ok && tvk.key, "club display key");
  await post(`/api/org/${ORG}/tournament/${TB}/share`, OWN, { action: "settings", display: true });
  {
    const S = await ctxFor(null, 390); const pg = S.pg;
    await pg.goto(watchLink, { waitUntil: "domcontentloaded" });
    await pg.waitForSelector(".t5-pub");
    const txt = await pg.locator(".t5-pub").innerText();
    ok(txt.includes("Pairing Day") && txt.includes("Ava Reed") && !txt.includes("Ben Cole"), "spectator: consenting golfer by name, others by initials");
    ok(!(await pg.content()).includes(PA), "spectator page never shows the event code");
    ok(S.errs.length === 0, "spectator: no errors");
    await S.ctx.close();
  }

  // ======================================================== 4. screenshots: 390 + 1280, signature + daylight
  for (const ap of ["coastal", "apex"]) for (const w of [390, 1280]) {
    const sfx = `${w}_${ap}`;
    const O = await ctxFor(OWN, w, ap); let pg = O.pg;
    await pg.goto(`${base}/#/t/${PA}?cm=${ORG}`, { waitUntil: "domcontentloaded" }); await tab(pg, "Manage"); await pg.waitForSelector(".t5-pair");
    await pg.locator(".t5-golfer", { hasText: "Cal Diaz" }).click().catch(() => {});
    await pg.locator(".t5-pair").scrollIntoViewIfNeeded(); await settle(pg);
    await checkSurface(pg, ".t5-pair", `pairing board ${sfx}`);
    await pg.locator(".t5-pair").screenshot({ path: join(EVID, `t5_pairing_${sfx}.png`) });
    await pg.locator(".t5-share").scrollIntoViewIfNeeded();
    await checkSurface(pg, ".t5-share", `sharing card ${sfx}`);
    await pg.locator(".t5-share").screenshot({ path: join(EVID, `t5_share_${sfx}.png`) });
    await pg.goto(`${base}/#/t/${MP}?cm=${ORG}`, { waitUntil: "domcontentloaded" }); await tab(pg, "Leaderboard"); await pg.waitForSelector(".t5-bracket"); await settle(pg);
    await checkSurface(pg, ".t5-bracket", `bracket ${sfx}`);
    await shot(pg, `t5_bracket_organizer_${sfx}`);
    await pg.locator(".t5-bm").filter({ has: pg.getByRole("button", { name: /Record result|Change/ }) }).first().getByRole("button").click().catch(() => {});
    if (await pg.locator(".tn-sheet").count()) { await settle(pg, 300); await shot(pg, `t5_decide_sheet_${sfx}`, false); await pg.keyboard.press("Escape"); }
    await pg.goto(`${base}/#/org`, { waitUntil: "domcontentloaded" }); await pg.locator('[data-testid="cmd-card-tournaments"]').click(); await pg.waitForSelector(".t5-orgtour-flags"); await settle(pg, 500); // P13: its own card
    await pg.locator(".t5-orgtour").scrollIntoViewIfNeeded();
    await checkSurface(pg, ".t5-orgtour", `course management tournaments ${sfx}`);
    await pg.locator(".t5-orgtour").screenshot({ path: join(EVID, `t5_coursemgmt_${sfx}.png`) });
    ok(O.errs.length === 0, `organizer ${sfx}: no errors ${O.errs.join(" | ")}`);
    await O.ctx.close();
    const P = await ctxFor(G[3], w, ap); pg = P.pg;
    await pg.goto(`${base}/#/t/${MP}`, { waitUntil: "domcontentloaded" }); await pg.waitForSelector(".t5-mymatch"); await settle(pg);
    await checkSurface(pg, ".tn-event", `golfer bracket ${sfx}`);
    await shot(pg, `t5_bracket_golfer_${sfx}`);
    await pg.goto(`${base}/#/t/${TB}`, { waitUntil: "domcontentloaded" }); await pg.waitForSelector(".t5-team"); await settle(pg);
    await checkSurface(pg, ".tn-event", `team board ${sfx}`);
    await shot(pg, `t5_team_board_${sfx}`);
    ok(P.errs.length === 0, `golfer ${sfx}: no errors ${P.errs.join(" | ")}`);
    await P.ctx.close();
    const V = await ctxFor(null, w, ap); pg = V.pg;
    await pg.goto(watchLink, { waitUntil: "domcontentloaded" }); await pg.waitForSelector(".t5-pub"); await settle(pg);
    await checkSurface(pg, ".t5-watch", `spectator ${sfx}`);
    await shot(pg, `t5_watch_${sfx}`);
    if (w === 1280) {
      await pg.goto(`${base}/#/tv/${ORG}/${tvk.key}`, { waitUntil: "domcontentloaded" });
      await pg.waitForSelector(".t5-tvslide", { timeout: 26000 });
      await settle(pg, 400);
      ok((await pg.locator(".t5-pub").innerText()).includes("Better Ball"), `clubhouse display rotates to the tournament board (${ap})`);
      await checkSurface(pg, ".t5-tvslide", `clubhouse display ${sfx}`);
      await shot(pg, `t5_clubtv_${sfx}`, false);
    }
    ok(V.errs.length === 0, `spectator ${sfx}: no errors ${V.errs.join(" | ")}`);
    await V.ctx.close();
  }

  // ======================================================== 5. revocation: organizer turns the link off
  {
    const O = await ctxFor(OWN, 390); const pg = O.pg;
    await pg.goto(`${base}/#/t/${PA}?cm=${ORG}`, { waitUntil: "domcontentloaded" }); await tab(pg, "Manage"); await pg.waitForSelector(".t5-share");
    await pg.getByRole("button", { name: /Turn off/ }).click();
    await pg.waitForSelector(".t5-share >> text=Create link");
    await O.ctx.close();
    for (const ap of ["coastal", "apex"]) for (const w of [390, 1280]) {
      const V = await ctxFor(null, w, ap);
      await V.pg.goto(watchLink, { waitUntil: "domcontentloaded" });
      await V.pg.waitForFunction(() => /no longer active/.test(document.querySelector(".t5-watch-msg")?.textContent || ""), null, { timeout: 8000 }).catch(() => {});
      ok(/no longer active/.test(await V.pg.locator(".t5-watch-msg").innerText()), `revoked link says so (${w} ${ap})`);
      await checkSurface(V.pg, ".t5-watch", `revoked ${w} ${ap}`);
      await shot(V.pg, `t5_watch_revoked_${w}_${ap}`, false);
      await V.ctx.close();
    }
  }
  }
} catch (e) { FAIL++; console.log("  FAIL: exception", e?.stack || e); }

await browser.close(); server.close(); await mf.dispose();
console.log(`${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
