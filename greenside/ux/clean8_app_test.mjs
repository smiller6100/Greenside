// CLEAN8 — golfer-side redundancy cleanup on the REAL running app (built dist + worker bundle, miniflare, live Cup socket).
//   Stats:   the round count shows once (sample line; no "rounds" tile, no "across N rounds" in the fairway note); the
//            footer says where the data lives: guest = this device only; signed in = synced / syncing / couldn't reach
//            the account (failure-injected by aborting the account API) + device-only guest rounds named.
//   Cup hub: the final result/score shows once on the board (banner without a second score; the final card without a
//            third copy or a session list the strip already shows); a one-session Cup has no strip repeating the
//            Matches session head; the "Lost or new phone?" hint is one "Seats & devices" entry; per-golfer device
//            buttons are 44 px; ONE header Share entry by role (commissioner: invite + board link; golfer/spectator:
//            board link + code), no header "Invite golfers" icon, no code footer.
//   Leagues: "Remove from my leagues" only in the Roster tab's "Your membership" card, with confirmation (Keep / Remove).
//   Account: one device-rounds notice (no badge), version only on the Settings landing (not subpages, not the drawer).
//   Drawer:  no History count badge, no version line.
// Screens: 390 (signature / daylight / battery), 320, 1280 and 390 @ 1.3x text.
//   SHOTS=1 MODE=after  -> docs/review/clean8/after/      (assertions on)
//   SHOTS=1 MODE=before DIST=<old dist> -> docs/review/clean8/before/   (assertions off; screenshots of the old build)
// Needs: npx vite build && npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
import { evidenceDir } from "./evidence_dir.mjs";
import { blockProductionAll } from "./p12_netguard.mjs";
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
const MODE = process.env.MODE === "before" ? "before" : "after";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (MODE === "before") return; if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = process.env.DIST || join(ROOT, "dist"), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = process.env.SHOTS && process.env.SHOTS !== "0" ? evidenceDir(ROOT, "clean8", MODE) : null;
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
let PORT = 0;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json" };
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
await new Promise((r) => server.listen(Number(process.env.CLEAN8_PORT || 0), "127.0.0.1", r));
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

// ---------------- seed: a finished two-session Cup ----------------
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 5, 4, 4, 3, 4, 5, 4];
const COURSE = { name: "Cedar Ridge", holes: PARS.map((par, i) => ({ num: i + 1, par, si: i + 1 })) };
const TEAMS = { A: { name: "Eagles", color: "#15392a" }, B: { name: "Hawks", color: "#9a2b2b" } };
const CUPC = await creatorAcct("Cup Commissioner"), CUPH = { "x-account-id": CUPC.id, "x-account-secret": CUPC.secret }; // P10-A: the Cups' commissioner account (signed in on the commissioner's phone)
const cup = await J(await api("/api/cup/create", { name: "Lakeside Cup", teams: TEAMS, course: COURSE }, CUPH));
const C = cup.code, ADM = cup.adminToken;
const admin = await sock(C); const A = (o) => admin.send({ ...o, token: ADM });
A({ type: "meta", method: "gross" }); A({ type: "inviteGet" }); await sleep(200);
const INV = admin.last("invite")?.token;
// P10-A2: a guest can't seat themselves with the invite; the commissioner seats Ann (guest) on her device.
const annS = await sock(C); annS.send({ type: "join", token: ADM, id: "g_ann_clean801", name: "Ann Archer", hcp: 8, nonce: "nonce_ann_clean8_abcdefghij" });
for (let t0 = Date.now(); !annS.last("youare") && Date.now() - t0 < 5000;) await sleep(20);
const ANN = "g_ann_clean801", annTok = annS.last("youare")?.token;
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
let rq = 0;
const score = (matchId, slot, hole, value) => A({ type: "score", matchId, slot, hole, value, reqId: "s" + rq++ });
for (const mt of st.matches) {
  const team = mt.sessionId === sid("Foursomes");
  for (let h = 0; h < 18; h++) {
    const a = PARS[h] - (mt.sideA[0] === ANN && !team && h < 3 ? 1 : 0), b = PARS[h];
    if (team) { score(mt.id, "A", h, a); score(mt.id, "B", h, b); } else { score(mt.id, mt.sideA[0], h, a); score(mt.id, mt.sideB[0], h, b + (mt.sideA[0] === IDA && h === 17 ? 1 : 0)); }
  }
}
await sleep(900);
A({ type: "cupFinalize", reason: "" }); await sleep(500);

// A second Cup with ONE session ("Sunday Singles"), not started — the commissioner's phone.
const cup2 = await J(await api("/api/cup/create", { name: "Pine Cup", teams: TEAMS, course: COURSE }, CUPH));
const C2 = cup2.code, ADM2 = cup2.adminToken;
const adm2 = await sock(C2); const A2 = (o) => adm2.send({ ...o, token: ADM2 });
A2({ type: "rosterAdd", players: [{ name: "Cal Carter", hcp: 6, team: "A" }, { name: "Dee Dalton", hcp: 10, team: "B" }, { name: "Eve Ellis", hcp: 3, team: "A" }, { name: "Fay Fischer", hcp: 15, team: "B" }] }); await sleep(250);
A2({ type: "sessionAdd", name: "Sunday Singles", format: "singles" }); await sleep(250);
let st2 = await cupState(C2); const s2 = st2.sessions[0].id; const id2 = (n) => st2.roster.find((p) => p.name === n).id;
A2({ type: "matchAdd", sessionId: s2, sideA: [id2("Cal Carter")], sideB: [id2("Dee Dalton")] });
A2({ type: "matchAdd", sessionId: s2, sideA: [id2("Eve Ellis")], sideB: [id2("Fay Fischer")] }); await sleep(300);

// Accounts + a league.
const signup = async (u, n) => J(await api("/api/account/signup", { username: u, password: "secret123", name: n }));
const sam = await signup("samclean8", "Sam Golfer");
const ACC = { id: sam.accountId, secret: sam.secret, name: sam.name, username: sam.username };
// P10-A: the public create route only makes account-governed leagues now. This check covers the device-held admin key
// of a PRE-P10 legacy league, so it is seeded exactly as the old signed-out route did (League DO, no commissioner account).
const lg = { code: "TWLT" + String(Date.now() % 10), adminSecret: Array.from({ length: 16 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 32)]).join("") };
{ const ns = await mf.getDurableObjectNamespace("LEAGUE"); await ns.get(ns.idFromName(lg.code)).fetch("https://do/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Tuesday Twilight", code: lg.code, adminSecret: lg.adminSecret, env: "prod", tz: Intl.DateTimeFormat().resolvedOptions().timeZone, commish: null }) }); }
const LGS = JSON.stringify([{ code: lg.code, name: "Tuesday Twilight", memberId: "", adminSecret: lg.adminSecret }]);

// Device rounds (guest casual, untagged): feed Stats and the Account / drawer checks.
const now = Date.now(), DAY = 86400000;
const course9 = [4, 4, 3, 5, 4, 3, 4, 5, 4].map((par, i) => ({ num: i + 1, par }));
const sc = (a) => Object.fromEntries(a.map((v, i) => [i + 1, v]));
const mkRound = (code, d, fir) => ({ code, me: "p1", courseName: "Wanaki Golf Course", customCard: { reason: "test scorecard" }, name: "Wanaki Golf Course", course: course9, scores: { p1: sc([4, 5, 3, 5, 4, 3, 5, 6, 4]) },
  stats: { p1: { 1: { fir }, 2: { fir: false, fwMiss: "L" }, 4: { fir: true }, 5: { fir: false, fwMiss: "R" }, 7: { fir: true }, 8: { fir: false }, 9: { fir: true } } }, source: "casual", env: "prod", eventId: "-", endedAt: now - d * DAY, savedAt: now - d * DAY });
const ROUNDS = [mkRound("R_A1", 2, true), mkRound("R_A2", 6, false), mkRound("R_A3", 12, true)];

// ---------------- browser ----------------
const browser = await blockProductionAll(await chromium.launch());
const COMBOS = [[390, 844, "coastal", 1], [390, 844, "apex", 1], [390, 844, "lowpower", 1], [320, 700, "coastal", 1], [1280, 860, "apex", 1], [390, 844, "coastal", 1.3]];
const tag = ([w, , mode, z]) => `${w}_${mode}${z !== 1 ? "_text130" : ""}`;
async function newCtx([w, h, mode, zoom], o = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|mapbox|maptiler|virtualearth|google/, (r) => r.abort());
  if (o.offlineAccount) await ctx.route(/\/api\/account\//, (r) => r.abort());
  await ctx.addInitScript((a) => { try {
    if (!sessionStorage.getItem("c8")) {
      sessionStorage.setItem("c8", "1");
      localStorage.clear();
      if (a.acc) localStorage.setItem("gs:account", JSON.stringify(a.acc));
      if (a.rounds) localStorage.setItem("gs:rounds", JSON.stringify(a.rounds));
      if (a.leagues) localStorage.setItem("gs:leagues", a.leagues);
      if (a.seat) { localStorage.setItem("gs:cup:" + a.seat.C + ":ptoken", a.seat.tok); localStorage.setItem("gs:cup:" + a.seat.C + ":me", a.seat.me); }
      if (a.adminTok) localStorage.setItem("gs:cup:" + a.adminTok.C + ":token", a.adminTok.t);
    }
    if (a.mode !== "coastal") localStorage.setItem("gs:appearance", a.mode); else localStorage.removeItem("gs:appearance");
  } catch {} }, { mode, acc: o.acc || null, rounds: o.rounds || null, leagues: o.leagues || null, seat: o.seat || null, adminTok: o.adminTok || null });
  if (zoom !== 1) await ctx.addInitScript((z) => { const s = () => { document.documentElement.style.zoom = String(z); }; if (document.documentElement) s(); document.addEventListener("DOMContentLoaded", s); }, zoom);
  if (o.clipboard) await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: base });
  const pg = await ctx.newPage(); if (MODE === "before") pg.setDefaultTimeout(2000);
  const errs = []; pg.on("pageerror", (e) => errs.push(String(e)));
  return { ctx, pg, errs };
}
const shot = async (pg, name, full = true) => { if (!SHOTS) return; await pg.addStyleTag({ content: ".cupcel{visibility:hidden!important}" }).catch(() => {}); await pg.screenshot({ path: join(SHOTS, name + ".jpg"), type: "jpeg", quality: 72, fullPage: full }); };
const txt = async (pg, sel) => ((await pg.locator(sel).first().textContent().catch(() => "")) || "").replace(/\s+/g, " ").trim();
const noHScroll = (pg) => pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const settleCup = async (pg) => { await pg.waitForSelector(".cuph, .cup-panel", { timeout: 10000 }).catch(() => {}); await pg.waitForSelector(".cup-conn", { state: "detached", timeout: 8000 }).catch(() => {}); await pg.waitForTimeout(500); await pg.locator(".cupcel-x").click({ timeout: 800 }).catch(() => {}); await pg.waitForTimeout(150); };
const SAMPLE = (sels) => {
  const rgb = (s) => { const m = String(s).match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(",").map((x) => parseFloat(x)); return (p[3] === undefined || p[3] > 0.5) ? [p[0], p[1], p[2]] : null; };
  const bgOf = (el) => { let n = el; while (n && n !== document.documentElement) { const cs = getComputedStyle(n); if (cs.backgroundImage && /gradient/.test(cs.backgroundImage)) { const c = rgb(cs.backgroundImage); if (c) return c; } const c = rgb(cs.backgroundColor); if (c) return c; n = n.parentElement; } return rgb(getComputedStyle(document.body).backgroundColor) || [255, 255, 255]; };
  const L = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const out = [];
  for (const sel of sels) { const els = [...document.querySelectorAll(sel)].slice(0, 3); if (!els.length) { out.push({ sel, missing: true }); continue; } let worst = 99; for (const el of els) { const fg = rgb(getComputedStyle(el).color) || [0, 0, 0]; const bg = bgOf(el); const a = L(fg), b = L(bg); worst = Math.min(worst, (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)); } out.push({ sel, r: worst }); }
  return out;
};
const contrast = async (pg, sels, t) => { for (const s of await pg.evaluate(SAMPLE, sels)) { if (s.missing) { ok(false, `contrast ${t}: ${s.sel} missing`); continue; } ok(s.r >= 4.5, `contrast ${t} ${s.sel} ${s.r.toFixed(2)}:1`); } };
const timing = {};
const guard = async (fn) => { if (MODE !== "before") return fn(); try { await fn(); } catch (e) { console.log("  (before: step skipped)", String(e).split("\n")[0].slice(0, 120)); } };
const timeTo = async (pg, url, sel, key) => { const t0 = Date.now(); await pg.goto(url, { waitUntil: "load" }); await pg.waitForSelector(sel, { timeout: 10000 }).catch(() => {}); const ms = Date.now() - t0; (timing[key] ||= []).push(ms); return ms; };

// ===== 1. Stats =====
for (const combo of COMBOS) { await guard(async () => {
  // guest
  { const { ctx, pg, errs } = await newCtx(combo, { rounds: ROUNDS });
    await timeTo(pg, `${base}/#/stats`, ".st-sample", "stats_guest"); await pg.waitForTimeout(500);
    const sample = await txt(pg, ".st-sample"), tiles = await txt(pg, ".st-tiles"), fwn = await txt(pg, ".st-fw-n");
    ok(/^3 rounds/.test(sample), `${tag(combo)} stats guest: the sample line carries the round count (${sample})`);
    ok(!/\brounds\b/i.test(tiles), `${tag(combo)} stats guest: no 'rounds' tile repeating it (${tiles})`);
    ok(fwn && !/round/i.test(fwn), `${tag(combo)} stats guest: fairway note doesn't repeat the round count (${fwn})`);
    const page = await pg.evaluate(() => document.body.innerText.replace(/\s+/g, " "));
    ok((page.match(/\b3 rounds?\b/g) || []).length === 1, `${tag(combo)} stats guest: the count '3 rounds' appears exactly once on the page (${(page.match(/.{0,30}\b3 rounds?\b.{0,20}/g) || []).join(" | ")})`);
    const foot = await txt(pg, ".st-source");
    ok(/Saved on this device only\. Sign in/.test(foot), `${tag(combo)} stats guest: footer says device only (${foot})`);
    ok(await noHScroll(pg), `${tag(combo)} stats guest: no horizontal overflow`);
    ok(!errs.length, `${tag(combo)} stats guest: no page errors ${errs[0] || ""}`);
    await shot(pg, `stats_guest_${tag(combo)}`);
    await contrast(pg, [".st-source", ".st-sample", ".st-fw-n1"], `stats ${tag(combo)}`);
    await ctx.close(); }
  if (combo[0] !== 390 || combo[2] !== "coastal" || combo[3] !== 1) return;
  // signed in: synced (one earlier guest round stays device-only)
  { const tagged = ROUNDS.slice(0, 2).map((r) => ({ ...r, acct: ACC.id }));
    const { ctx, pg } = await newCtx(combo, { acc: ACC, rounds: [...tagged, ROUNDS[2]] });
    await pg.goto(`${base}/#/stats`, { waitUntil: "load" });
    await pg.waitForFunction(() => /Synced|couldn't/.test(document.querySelector(".st-source")?.textContent || ""), null, { timeout: 8000 }).catch(() => {});
    const foot = await txt(pg, ".st-source");
    ok(/^Synced with your account\. 1 earlier round is on this device only\./.test(foot) && !/Saved on this device/.test(foot), `stats signed in: 'Synced with your account' + the device-only guest round (${foot})`);
    await shot(pg, `stats_signedin_synced_${tag(combo)}`);
    await ctx.close(); }
  // signed in, account unreachable (failure injection: the account API is aborted)
  { const { ctx, pg } = await newCtx(combo, { acc: ACC, rounds: ROUNDS.map((r) => ({ ...r, acct: ACC.id })), offlineAccount: true });
    await pg.goto(`${base}/#/stats`, { waitUntil: "load" });
    await pg.waitForFunction(() => /couldn't|Synced/.test(document.querySelector(".st-source")?.textContent || ""), null, { timeout: 8000 }).catch(() => {});
    const foot = await txt(pg, ".st-source");
    ok(/account couldn't be reached/.test(foot) && !/^Synced/.test(foot), `stats signed in, account API down: never claims synced (${foot})`);
    await shot(pg, `stats_signedin_offline_${tag(combo)}`);
    await ctx.close(); }
}); }

// ===== 2. Cup hub after the matches (Ann's phone, a spectator) =====
for (const combo of COMBOS) { await guard(async () => {
  const { ctx, pg, errs } = await newCtx(combo, { seat: { C, tok: annTok, me: ANN }, clipboard: combo[3] === 1 && combo[0] === 390 && combo[2] === "coastal" });
  await timeTo(pg, `${base}/#/cup/${C}`, ".cuph", "cup_hub_final"); await settleCup(pg);
  const banner = await txt(pg, ".cupsb-banner");
  ok(/Eagles win the Cup/.test(banner) && !/\d/.test(banner), `${tag(combo)} cup final: banner states the result once, no second score (${banner})`);
  const fin = await txt(pg, '[data-testid="cup-final"]');
  ok(/Final results/.test(fin) && /Locked by the commissioner/.test(fin) && !/Eagles win/.test(fin) && !/Saturday Singles/.test(fin), `${tag(combo)} cup final: details card, no third copy of the result, no session list (${fin.slice(0, 120)})`);
  ok(/Top points/.test(fin) && /Ann Archer/.test(fin), `${tag(combo)} cup final: top points kept`);
  ok(await pg.locator(".cuph-sc").count() === 2, `${tag(combo)} cup final: per-session results on the session strip (2 sessions)`);
  const next = await txt(pg, '[data-testid="cup-next"]');
  ok((next.match(/You went/g) || []).length === 1 && !/You went/.test(fin), `${tag(combo)} cup final: Ann's own record once, in her card`);
  ok(await pg.locator(".cup-code-foot").count() === 0, `${tag(combo)} cup: no 'Cup code · share it' footer`);
  ok(await pg.locator('.dash-head button[aria-label="Share"]').count() === 1 && await pg.locator('button[aria-label="Invite golfers"], button[aria-label="share"]').count() === 0, `${tag(combo)} cup: one header Share entry`);
  ok(await noHScroll(pg), `${tag(combo)} cup final: no horizontal overflow`);
  await shot(pg, `cup_final_golfer_${tag(combo)}`);
  // golfer share sheet
  await pg.locator('.dash-head button[aria-label="Share"]').click(); await pg.waitForTimeout(300);
  const sh = pg.locator(".csh-sheet");
  ok(await sh.isVisible(), `${tag(combo)} cup golfer: Share opens the share sheet`);
  ok(/Cup code\s*[A-Z0-9]+/.test(await txt(pg, ".csh-code")) && await pg.locator(".csh-sheet .ci-sheet, .csh-sheet .ci-app").count() === 0, `${tag(combo)} cup golfer: board link + code, no invite controls`);
  if (combo[3] === 1 && combo[0] === 390 && combo[2] === "coastal") {
    await pg.locator(".csh-copy").click(); await pg.waitForTimeout(250);
    const clip = await pg.evaluate(() => navigator.clipboard.readText()).catch(() => "");
    ok(clip === `${base}/#/cup/${C}`, `cup golfer: Copy link copies the board link (${clip})`);
    ok(/Copied/.test(await txt(pg, ".csh-copy")), "cup golfer: Copy link confirms");
    const tt = await pg.$$eval(".csh-sheet button, .csh-sheet a", (els) => els.map((e) => Math.round(Math.min(e.getBoundingClientRect().height, e.getBoundingClientRect().width))));
    ok(tt.every((v) => v >= 44), `cup golfer share sheet: every control >= 44 px (${tt})`);
  }
  ok(await noHScroll(pg), `${tag(combo)} share sheet: no horizontal overflow`);
  await shot(pg, `cup_share_golfer_${tag(combo)}`, false);
  await contrast(pg, [".csh-note", ".csh-code span", ".csh-board .ci-lbl", ".csh-copycode"], `share ${tag(combo)}`);
  await pg.keyboard.press("Escape"); await pg.waitForTimeout(200);
  ok(!(await sh.isVisible().catch(() => false)), `${tag(combo)} share sheet: Escape closes`);
  ok(!errs.length, `${tag(combo)} cup final: no page errors ${errs[0] || ""}`);
  await ctx.close();
}); }

// ===== 3. One-session Cup, commissioner =====
for (const combo of COMBOS) { await guard(async () => {
  const { ctx, pg, errs } = await newCtx(combo, { acc: CUPC, adminTok: { C: C2, t: ADM2 } });
  await timeTo(pg, `${base}/#/cup/${C2}`, ".cuph", "cup_hub_commish"); await settleCup(pg);
  ok(await pg.locator(".cuph-sessions").count() === 0, `${tag(combo)} one-session Cup: no session strip repeating the session`);
  ok((await txt(pg, ".cuph-shead")).includes("Sunday Singles"), `${tag(combo)} one-session Cup: the Matches head names it once`);
  const pageTxt = ((await pg.locator(".cuph").textContent()) || "");
  ok((pageTxt.match(/Sunday Singles/g) || []).length === 1, `${tag(combo)} one-session Cup: 'Sunday Singles' shown once`);
  await shot(pg, `cup_one_session_${tag(combo)}`);
  await pg.locator(".cuph-tabs button", { hasText: "Teams" }).click(); await pg.waitForTimeout(250);
  ok(await pg.locator(".cuph-hint").count() === 0, `${tag(combo)} Teams: no 'Lost or new phone?' hint`);
  ok(await pg.locator(".cuph-seats").isVisible(), `${tag(combo)} Teams: one 'Seats & devices' entry`);
  const recs = await pg.$$eval(".cuph-rec", (els) => els.map((e) => Math.round(Math.min(e.getBoundingClientRect().width, e.getBoundingClientRect().height))));
  ok(recs.length === 4 && recs.every((v) => v >= 44), `${tag(combo)} Teams: per-golfer device buttons are 44 px targets (${recs})`);
  const sb = await pg.locator(".cuph-seats").boundingBox();
  ok(sb && sb.height >= 44, `${tag(combo)} Teams: Seats & devices is a 44 px target`);
  ok(await noHScroll(pg), `${tag(combo)} Teams: no horizontal overflow`);
  await shot(pg, `cup_teams_commish_${tag(combo)}`);
  await contrast(pg, [".cuph-seats", ".cuph-seats-sub"], `teams ${tag(combo)}`);
  await pg.locator(".cuph-seats").click(); await pg.waitForTimeout(400);
  ok(/Lost or new phone\?/.test(await txt(pg, ".csm-sheet .ci-lead")), `${tag(combo)} Seats & devices: lost-device help is part of device management`);
  await shot(pg, `cup_seats_${tag(combo)}`, false);
  await pg.keyboard.press("Escape"); await pg.waitForTimeout(200);
  // commissioner share = invite + board
  await pg.locator('.dash-head button[aria-label="Share"]').click(); await pg.waitForTimeout(500);
  ok(await pg.locator(".ci-sheet").isVisible() && await pg.locator(".ci-sheet .ci-app").count() === 1 && await pg.locator('.ci-sheet [data-testid="cup-board-share"]').count() === 1, `${tag(combo)} commissioner Share: invite golfers + share the board in one sheet`);
  ok(/Invite & share/.test(await txt(pg, ".ci-sheet h3")), `${tag(combo)} commissioner sheet titled 'Invite & share'`);
  ok(await noHScroll(pg), `${tag(combo)} commissioner sheet: no horizontal overflow`);
  await shot(pg, `cup_share_commish_${tag(combo)}`, false);
  ok(!errs.length, `${tag(combo)} commissioner hub: no page errors ${errs[0] || ""}`);
  await ctx.close();
}); }

// ===== 4. Leagues: membership settings =====
for (const combo of COMBOS) { await guard(async () => {
  const { ctx, pg, errs } = await newCtx(combo, { acc: ACC, leagues: LGS });
  await pg.goto(`${base}/#/leagues`, { waitUntil: "load" }); await pg.waitForSelector(".lg-item", { timeout: 8000 }).catch(() => {});
  const t0 = Date.now(); await pg.locator(".lg-item").first().click(); await pg.waitForSelector(".lgx-tabs", { timeout: 8000 }).catch(() => {}); (timing.league_open ||= []).push(Date.now() - t0);
  ok(await pg.locator("button", { hasText: "Remove from my leagues" }).count() === 0, `${tag(combo)} league: no 'Remove from my leagues' under the Standings/Season tab`);
  await shot(pg, `league_standings_${tag(combo)}`);
  await pg.locator(".lgx-tabs button", { hasText: "Roster" }).click(); await pg.waitForTimeout(300);
  const card = pg.locator('[data-testid="league-membership"]');
  ok(await card.isVisible() && /Your membership/.test(await txt(pg, '[data-testid="league-membership"]')), `${tag(combo)} league Roster: 'Your membership' card`);
  await card.locator(".lgx-leave").click(); await pg.waitForTimeout(200);
  const conf = await txt(pg, ".lgx-leave-confirm");
  ok(/Remove Tuesday Twilight from this device's league list\?/.test(conf) && /admin key/.test(conf), `${tag(combo)} league: confirmation says what happens (admin-key warning) (${conf})`);
  const bs = await pg.$$eval(".lgx-leave-acts button", (els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
  ok(bs.length === 2 && bs.every((v) => v >= 44), `${tag(combo)} league: Remove / Keep are 44 px (${bs})`);
  ok(await noHScroll(pg), `${tag(combo)} league roster: no horizontal overflow`);
  await card.scrollIntoViewIfNeeded(); await shot(pg, `league_membership_confirm_${tag(combo)}`, false);
  await contrast(pg, [".lgx-leave-confirm p", ".lgx-membership .lgx-h"], `league ${tag(combo)}`);
  await pg.locator(".lgx-leave-keep").click(); await pg.waitForTimeout(150);
  ok(await pg.locator(".lgx-leave-confirm").count() === 0 && await pg.evaluate(() => JSON.parse(localStorage.getItem("gs:leagues") || "[]").length) === 1, `${tag(combo)} league: Keep cancels, league kept`);
  if (combo[0] === 390 && combo[2] === "coastal" && combo[3] === 1) {
    await card.locator(".lgx-leave").click(); await pg.locator(".lgx-leave-go").click(); await pg.waitForTimeout(400);
    ok(await pg.evaluate(() => JSON.parse(localStorage.getItem("gs:leagues") || "[]").length) === 0, "league: Remove takes it off this device's list");
  }
  ok(!errs.length, `${tag(combo)} league: no page errors ${errs[0] || ""}`);
  await ctx.close();
}); }

// ===== 5. Account (Settings) + drawer =====
for (const combo of COMBOS) { await guard(async () => {
  const { ctx, pg, errs } = await newCtx(combo, { acc: ACC, rounds: ROUNDS });
  await timeTo(pg, `${base}/#/profile`, ".acct-list", "account"); await pg.waitForTimeout(700);
  const alerts = await pg.locator(".acct-alert", { hasText: "device round" }).count();
  ok(alerts === 1 && /3 device rounds to add/.test(await txt(pg, ".acct-alert >> nth=-1")), `${tag(combo)} account: one device-rounds notice`);
  ok(await pg.locator(".pf-link-badge").count() === 0, `${tag(combo)} account: no duplicate badge on Privacy & data`);
  const about = await txt(pg, ".pf-about");
  ok(/GS2 · Green Side Strokes v\d+ · build /.test(about), `${tag(combo)} account landing: About line with version + build (${about})`);
  ok(await noHScroll(pg), `${tag(combo)} account: no horizontal overflow`);
  await shot(pg, `account_landing_${tag(combo)}`);
  await contrast(pg, [".pf-about", ".acct-alert"], `account ${tag(combo)}`);
  await pg.locator(".pf-link", { hasText: "Personal information" }).click(); await pg.waitForTimeout(250);
  ok(await pg.locator(".pf-build").count() === 0, `${tag(combo)} account subpage: no build line`);
  await pg.locator('button[aria-label="Back"]').click(); await pg.waitForTimeout(200);
  await pg.goto(`${base}/#/`, { waitUntil: "load" }); await pg.waitForTimeout(600);
  // P8 (DESK8): at >=1024 px the golfer menu is a persistent rail (same GolferNavItems), so there is no hamburger to open.
  const menuBtn = pg.locator('button[aria-label="Menu"]');
  if (await menuBtn.isVisible().catch(() => false)) { await menuBtn.click(); await pg.waitForTimeout(400); }
  ok(await pg.locator(".drawer-nav").first().isVisible(), `${tag(combo)} drawer opens (or desktop rail shown)`);
  ok(await pg.locator(".drawer-ver").count() === 0 && !/v\d{2,}/.test(await txt(pg, ".drawer-nav")), `${tag(combo)} drawer: no version line`);
  ok(await pg.locator(".dn-n").count() === 0 && /^History$/.test((await txt(pg, '[data-nav="history"]')).trim()), `${tag(combo)} drawer: History has no count badge`);
  await shot(pg, `drawer_${tag(combo)}`, false);
  ok(!errs.length, `${tag(combo)} account/drawer: no page errors ${errs[0] || ""}`);
  await ctx.close();
}); }

// timings (navigation to meaningful content, warm local build)
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
console.log("  timing (ms, median / max):", Object.entries(timing).map(([k, v]) => `${k} ${med(v)}/${Math.max(...v)}`).join(" · "));
await browser.close(); server.close(); await mf.dispose();
console.log(`CLEAN8 golfer-screen cleanup (running app, ${MODE}): ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
