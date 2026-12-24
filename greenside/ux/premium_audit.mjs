// PREMIUM — front-to-back premium audit of the WHOLE running app (golfer + course staff, signed-out + signed-in,
// every route and journey state) against a real backend (miniflare worker + built dist/).
//
//   node ux/premium_audit.mjs            full matrix (320, 390x844, 430, 844x390 landscape, 768, 1280;
//                                        coastal/apex/lowpower/system at 390; 1.3x text at 390) + timing + bundle
//   node ux/premium_audit.mjs --gate     the permanent gate: 390 in all three appearances + 320 + 1280
//
// Every visited state is checked automatically for: overlapping interactive elements, overlapping text,
// clipped text (overflow without an ellipsis intent) and ellipsis truncation, page-level horizontal overflow,
// tap targets < 44 px, small-text contrast < 4.5:1 (gradients composited, worst stop), type/weight/radius
// values off the measured scale, emoji in UI text/attributes, console + page errors. A timing pass (390,
// coastal, 3 runs, median) measures navigation -> meaningful content, long tasks > 50 ms, CLS and JS/CSS
// transferred; a bundle pass reports chunk sizes, code-splitting and the largest modules.
//
// The GATE fails ONLY on P0-class automated checks (overlap of interactive elements, horizontal overflow,
// console/page errors, emoji). Everything else is reported (docs/review/premium/audit_results.json) and fed
// into the human register docs/review/premium/PREMIUM_AUDIT.md. Prints "N passed, M failed".
//
// Needs dist/ + worker_bundle.mjs (npx vite build; npx esbuild worker/index.ts --bundle --format=esm
// --outfile=worker_bundle.mjs). Port: PA_PORT (default 8931). Raw shots: ux/premium_shots/ (gitignored);
// contact sheets: docs/review/premium/sheets/ (full mode only).
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync, readdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { gzipSync } from "node:zlib";
// STATS-CI: resolve the pinned packages (CI: npm ci); the sandbox's /opt/npm-tools copies are the fallback.
const pw = (await import("playwright").catch(() => import("/opt/npm-tools/node_modules/playwright/index.js"))).default; const { chromium } = pw;
const wsm = await import("ws").catch(() => import("/opt/npm-tools/node_modules/ws/index.js")); const WebSocketServer = wsm.WebSocketServer || wsm.default.WebSocketServer;
import { blockProduction } from "./p12_netguard.mjs";
import { inPageAudit, severityOf, isConsoleNoise, groupFindings, offScale, FONT_SCALE, RADIUS_SCALE, P0_KINDS, STRICT_KINDS, SAFE_INSETS } from "./premium_checks.mjs";
import { seedPersonal, personalRoutes, OWNER as PERSONAL } from "./prem_personal_states.mjs";
import { freePort } from "./free_port.mjs";

const GATE = process.argv.includes("--gate");
const ONLY = (process.argv.find((a) => a.startsWith("--only=")) || "").slice(7);
// --area=personal: only the states of the personal area (History, Statistics, My Bag, handicap, Account and
// Settings, Friends, sign-in, Add a past round); results go to PA_OUT instead of the tracked results files.
const AREA = (process.argv.find((a) => a.startsWith("--area=")) || "").slice(7);
const ROOT = process.cwd(), DIST = process.env.PA_DIST || join(ROOT, "dist"), PORT = await freePort(process.env.PA_PORT);
const SHOTS = join(ROOT, "ux", "premium_shots"); const EVID = join(ROOT, "docs", "review", "premium"); const SHEETS = join(EVID, "sheets");
for (const d of [SHOTS, EVID, SHEETS]) mkdirSync(d, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let PASS = 0, FAIL = 0;
const DO = (c) => ({ className: c, useSQLite: true });

// ---------------- backend + static server ----------------
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
let ipn = 0;
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
    if (u.pathname.startsWith("/api")) {
      const c = []; for await (const x of req) c.push(x);
      const headers = { ...req.headers, "cf-connecting-ip": `198.51.100.${(++ipn) % 250 + 1}` };
      const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) });
      res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); });
      res.end(Buffer.from(await r.arrayBuffer())); return;
    }
    let p = normalize(join(DIST, decodeURIComponent(u.pathname)));
    if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
    res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p));
  } catch (e) { res.statusCode = 500; res.end(String(e)); }
});
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => { wss.handleUpgrade(req, socket, head, async (client) => { const early = []; let mws = null; client.on("message", (d) => { const s = typeof d === "string" ? d : d.toString(); if (mws) { try { mws.send(s); } catch { /* */ } } else early.push(s); }); try { const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": "203.0.113.9" } }); mws = r.webSocket; if (!mws) { client.close(); return; } mws.accept(); mws.addEventListener("message", (e) => { try { client.send(e.data); } catch { /* */ } }); mws.addEventListener("close", () => { try { client.close(); } catch { /* */ } }); for (const s of early.splice(0)) { try { mws.send(s); } catch { /* */ } } client.on("close", () => { try { mws.close(); } catch { /* */ } }); } catch { try { client.close(); } catch { /* */ } } }); });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
// P10-A: leagues and Ryder Cups can only be created by a signed-in GS2 account (server-enforced).
const creatorAcct = async (name = "Creator") => { const d = await (await mf.dispatchFetch(base + "/api/account/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) })).json(); return { id: d.accountId, accountId: d.accountId, secret: d.secret, name }; };
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const authH = (a) => (a ? { "x-account-id": a.accountId || a.id, "x-account-secret": a.secret } : {});
const post = async (p, a, b, h = {}) => J(await mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${(++ipn) % 250 + 1}`, ...authH(a), ...h }, body: JSON.stringify(b || {}) }));
const put = async (p, a, b) => J(await mf.dispatchFetch(base + p, { method: "PUT", headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${(++ipn) % 250 + 1}`, ...authH(a) }, body: JSON.stringify(b || {}) }));
const get = async (p, a, h = {}) => J(await mf.dispatchFetch(base + p, { headers: { "cf-connecting-ip": `198.51.100.${(++ipn) % 250 + 1}`, ...authH(a), ...h } }));

// ---------------- realistic seed ----------------
const PAR = [4, 5, 4, 3, 4, 4, 5, 3, 4, 4, 4, 5, 3, 4, 4, 3, 5, 4];
const SI = [7, 3, 11, 1, 15, 5, 17, 13, 9, 8, 4, 12, 2, 16, 6, 18, 14, 10];
const YDS = PAR.map((p, i) => (p === 3 ? 165 + i * 3 : p === 5 ? 520 + i * 2 : 385 + i * 2));
const HOLES = PAR.map((par, i) => ({ num: i + 1, par, si: SI[i], yards: YDS[i] }));
const signup = (u, n) => post("/api/account/signup", null, { username: u, password: "secret123", name: n });
const SAM = await signup("samrivera", "Sam Rivera");
const NEWB = await signup("jordannew", "Jordan Ellis");
const ALEX = await signup("alexkim", "Alex Kim");
const accOf = (a) => ({ id: a.accountId, secret: a.secret, name: a.name, username: a.username });
await post("/api/account/friends", SAM, { add: { id: ALEX.accountId, name: "Alex Kim" } });
const ORG = (await post("/api/org/create", SAM, { name: "Pinecrest Golf Club" })).orgId;
const outing = await post(`/api/org/${ORG}/outing`, SAM, { name: "Member-Guest Scramble", courseName: "Pinecrest Golf Club", customCard: { reason: "test scorecard" }, lat: 43.07, lng: -89.4, course: HOLES, players: [], formats: { gross: true }, handicapMode: "gross", teamMode: false });
const reg = await post(`/api/org/${ORG}/outing/${outing.code}/registration`, SAM, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 40, collectEmail: "optional" } });
const REGPUB = (await get(`/api/outing/${outing.code}/join-info`)).pub || reg.config?.pub || "none";
const tvKey = (await post(`/api/org/${ORG}/tv-key`, SAM, {})).key;
async function roundWs(code) { const r = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } }); const ws = r.webSocket; ws.accept(); await sleep(30); return ws; }
async function seedScores(code, rows) { const ws = await roundWs(code); for (const [pid, arr] of rows) arr.forEach((v, i) => { if (v != null) ws.send(JSON.stringify({ type: "score", playerId: pid, hole: i + 1, strokes: v })); }); await sleep(400); try { ws.close(); } catch { /* */ } }
const PLAYERS = [{ id: "p1", name: "Sam Rivera", hcp: 11 }, { id: "p2", name: "Alexandra Montgomery-Fitzgerald", hcp: 18 }, { id: "p3", name: "Bo Lee", hcp: 4 }, { id: "p4", name: "Chris Duarte", hcp: 9 }];
const live = await post("/api/round", null, { name: "Saturday Group", courseName: "Pinecrest Golf Club", customCard: { reason: "test scorecard" }, teeName: "Blue", players: PLAYERS, course: HOLES, formats: { net: true }, handicapMode: "full" });
await seedScores(live.code, PLAYERS.map((p, k) => [p.id, PAR.map((v, i) => (i < 6 ? v + ((i + k) % 3 === 0 ? 1 : 0) : null))]));
const done = await post("/api/round", null, { name: "Finished Round", courseName: "Pinecrest Golf Club", customCard: { reason: "test scorecard" }, teeName: "White", players: PLAYERS.slice(0, 2), course: HOLES, formats: { gross: true }, handicapMode: "gross" });
await seedScores(done.code, [["p1", PAR.map((v, i) => v + (i % 4 === 0 ? 1 : 0))], ["p2", PAR.map((v, i) => v + (i % 3 === 0 ? 1 : 0))]]);
const day = 86400000, now = Date.now();
const mkRec = (code, course, daysAgo, scores, extra = {}) => ({ code, me: "p1", courseName: course, customCard: { reason: "test scorecard" }, name: course, players: [{ id: "p1", name: "Sam Rivera", hcp: 11 }], course: HOLES.slice(0, scores.length), scores: { p1: Object.fromEntries(scores.map((v, i) => [i + 1, v])) }, endedAt: now - daysAgo * day, savedAt: now - daysAgo * day, ...extra });
const ROUNDS = [
  mkRec(done.code, "Pinecrest Golf Club", 1, PAR.map((v, i) => v + (i % 4 === 0 ? 1 : 0))),
  mkRec("RHIST02", "The Legends At Merrill Hills", 9, PAR.map((v, i) => v + (i % 3 === 0 ? 1 : 0) - (i === 6 ? 1 : 0))),
  mkRec("RHIST03", "Wanaki Golf Course", 16, PAR.slice(0, 9).map((v, i) => v + (i % 2))),
  mkRec("RHIST04", "Blackwolf Run (River)", 30, PAR.map((v, i) => v + (i % 2))),
  { ...mkRec("RHIST05", "Erin Hills", 45, [5, 6, 4, 5, 5, 4, 6, 4, 5]), course: HOLES.slice(0, 9).map((h) => ({ num: h.num, par: null })), source: "casual" },
  { code: live.code, me: "p1", courseName: "Pinecrest Golf Club", customCard: { reason: "test scorecard" }, name: "Pinecrest Golf Club", course: HOLES, scores: { p1: { 1: 5, 2: 5, 3: 4, 4: 4, 5: 4, 6: 5 } }, savedAt: now - 3600000 },
];
// Ryder Cup with a roster, sessions, pairings and live matches (commissioner on this device)
const CUPCOURSE = { customCard: { reason: "test scorecard" }, name: "Pine Ridge GC", where: "Asheville, NC", catalogCourseId: "pr1", holes: HOLES };
const cup = await post("/api/cup/create", await creatorAcct(), { name: "Blue Ridge Cup", method: "gross", teams: { A: { name: "Eagles", color: "#15392a" }, B: { name: "Hawks", color: "#9a2b2b" } }, course: CUPCOURSE });
{
  const r = await mf.dispatchFetch(`${base}/api/cup/${cup.code}`, { headers: { Upgrade: "websocket" } }); const ws = r.webSocket; ws.accept();
  const A = (o) => ws.send(JSON.stringify({ ...o, token: cup.adminToken }));
  A({ type: "rosterAdd", reqId: "seed", players: [{ name: "Sam Rivera", acctId: SAM.accountId, hcp: 11, team: "A" }, { name: "Ann Able", hcp: 4, team: "A" }, { name: "Cal Carter", hcp: 6, team: "B" }, { name: "Dee Dalton", hcp: 10, team: "B" }] });
  await sleep(300); A({ type: "sessionAdd", name: "Sunday Singles", format: "singles" }); await sleep(200);
  const st = await get(`/api/cup/${cup.code}`); const id = (f) => (st.roster || []).find((p) => p.name.startsWith(f))?.id; const S = (st.sessions || [])[0]?.id;
  if (S) { A({ type: "matchAdd", sessionId: S, sideA: [id("Sam")], sideB: [id("Cal")] }); A({ type: "matchAdd", sessionId: S, sideA: [id("Ann")], sideB: [id("Dee")] }); await sleep(300); }
  const st2 = await get(`/api/cup/${cup.code}`); const m = (st2.matches || [])[0];
  if (m) [..."AHHBHA"].forEach((c, h) => { for (const p of m.sideA) A({ type: "score", matchId: m.id, slot: p, hole: h, value: c === "A" ? 3 : 4 }); for (const p of m.sideB) A({ type: "score", matchId: m.id, slot: p, hole: h, value: c === "B" ? 3 : 4 }); });
  await sleep(600); try { ws.close(); } catch { /* */ }
}
// League with a season, members and an event
const league = await post("/api/league/create", SAM, { name: "Tuesday Night League", tz: "America/Chicago" });
{
  const MA = { "x-league-admin": league.adminSecret }; const y = new Date().getFullYear();
  const lp = (b) => post(`/api/league/${league.code}/admin`, SAM, b, MA); // P10-A: Sam is the league's commissioner account
  const ss = await lp({ op: "season.save", season: { name: `${y} Season`, start: `${y}-01-01`, end: `${y}-12-31`, format: "stroke", flightMode: "none", points: [10, 8, 6, 5, 4], participation: 1, dropWorst: 0 } });
  for (const [n, h] of [["Sam Rivera", 11], ["Bo Lee", 4], ["Cy Park", 14], ["Dee Moss", 20]]) await lp({ op: "member.save", member: { name: n, hcp: h } });
  if (ss.seasons?.[0]) await lp({ op: "event.save", event: { seasonId: ss.seasons[0].id, date: new Date().toISOString().slice(0, 10), holes: 9, name: "Week 1" } });
}
const LEAGUES = [{ code: league.code, name: "Tuesday Night League", memberId: "", adminSecret: league.adminSecret }];
// Tournament (test env) + spectator link
const TCOURSE = { customCard: { reason: "test scorecard" }, id: "pin1", name: "Pinecrest Golf Club", where: "Madison, WI", teeName: "Blue", layout: "18", holeNums: HOLES.map((h) => h.num), pars: PAR, si: SI, yards: YDS, rating: 71.8, slope: 129 };
const tcreate = await post(`/api/org/${ORG}/tournament`, SAM, { cfg: { name: "Club Championship", startsAt: now + 3600000, course: TCOURSE, checkin: "off", format: "gross" }, lat: 43.07, lng: -89.4 });
const TCODE = tcreate.code;
if (TCODE) {
  await post(`/api/org/${ORG}/tournament/${TCODE}/admin`, SAM, { action: "publish" });
  for (const [a, n] of [[SAM, "Sam Rivera"], [ALEX, "Alex Kim"], [NEWB, "Jordan Ellis"]]) await post(`/api/tournament/${TCODE}/register`, a, { name: n, hcpIndex: 10 });
}
const share = TCODE ? await post(`/api/org/${ORG}/tournament/${TCODE}/share`, SAM, { action: "create" }) : {};
const PP = await seedPersonal({ post, get, put, signup, HOLES, PAR, now });
const seedLog = { personal: PP.seed, org: !!ORG, outing: outing.code, regLink: reg.regLinkId, regPub: REGPUB !== "none", tv: !!tvKey, live: live.code, done: done.code, cup: cup.code, league: league.code, tour: TCODE, watch: !!share.key };
console.log("seed:", JSON.stringify(seedLog));

// ---------------- identities ----------------
const IDS = {
  out: { acct: null },
  in: { acct: accOf(SAM), rounds: ROUNDS, leagues: LEAGUES, cups: [{ code: cup.code, name: "Blue Ridge Cup", ts: now }], cupTok: { [cup.code]: cup.adminToken }, round: [live.code, live.adminToken], round2: [done.code, done.adminToken] },
  new: { acct: accOf(NEWB) },
  rich: { acct: PP.identity.acct, rounds: PP.identity.rounds, extra: { ["gs:bag:" + PP.identity.acct.id]: PP.identity.bag, "gs:hcpSeed": PP.identity.hcpSeed, ...Object.fromEntries(Object.entries(PP.identity.shots).map(([c, v]) => ["gs:shots:" + c, v])) } },
};

// ---------------- routes / journey states ----------------
// owner = the workstream tag that owns the surface this round (findings there are recorded, not restyled here).
const R = [];
const add = (id, group, who, hash, o = {}) => R.push({ id, group, who, hash, ...o });
// Signed-out
add("landing", "Landing & sign-in", "out", "#/", { owner: "INTEL-NAV" });
add("landing_quick", "Landing & sign-in", "out", "#/", { act: async (p) => { await p.getByRole("button", { name: /^Quick$/ }).click(); }, owner: "INTEL-NAV" });
add("landing_join", "Landing & sign-in", "out", "#/", { act: async (p) => { await p.getByRole("button", { name: /^Join$/ }).click(); }, owner: "INTEL-NAV" });
add("menu_out", "Home & menu", "out", "#/", { act: async (p) => { await p.locator(".gs-topbar-btn").first().click(); }, ready: ".drawer", owner: "INTEL-NAV" });
add("signin", "Landing & sign-in", "out", "#/profile", { owner: "PREMIUM" });
add("history_out", "History", "out", "#/history", { owner: "PREMIUM" });
add("stats_out", "Stats", "out", "#/stats", { owner: "STATS-CI" });
add("bag_out", "My Bag", "out", "#/bag", { owner: "PREMIUM" });
add("friends_out", "Friends", "out", "#/friends", { owner: "PREMIUM" });
add("import_out", "Import", "out", "#/import", { owner: "PREMIUM" });
add("leagues_out", "Leagues", "out", "#/leagues", { owner: "COMMISH" });
add("cup_home_out", "Ryder Cup", "out", "#/cup", { owner: "OWNER5-HOLE" });
add("tour_out", "Tournaments", "out", "#/tournaments", { owner: "TOUR7" });
add("org_out", "Course Management", "out", "#/org", { owner: "COURSE-COMP" });
add("clubhouse_out", "Clubhouse", "out", "#/clubhouse", { owner: "SPECT" });
// Signed-in golfer (rounds, a friend, a league, a cup, staff of a club)
add("home_in", "Home & menu", "in", "#/", { owner: "INTEL-NAV" });
add("menu_in", "Home & menu", "in", "#/", { act: async (p) => { await p.locator(".gs-topbar-btn").first().click(); }, ready: ".drawer", owner: "INTEL-NAV" });
add("setup_course", "Everyday round", "in", "#/", { act: async (p) => { await p.getByRole("button", { name: /^Start$/ }).click().catch(() => {}); }, owner: "INTEL-NAV" });
add("round_resume", "Everyday round", "in", "#/r/LIVE", { owner: "OWNER5-HOLE" }); // a reopened round lands on the Leaderboard tab
add("round_hole", "Everyday round", "in", "#/r/LIVE", { ready: ".sp-step", act: async (p) => { await p.locator("nav.tabs button", { hasText: "Play" }).click(); }, owner: "OWNER5-HOLE" });
add("round_dock_par", "Everyday round", "in", "#/r/LIVE", { ready: ".sp-step", act: async (p) => { await p.locator("nav.tabs button", { hasText: "Play" }).click(); await p.waitForSelector(".sp-step", { timeout: 4000 }); await p.locator(".sp-step").first().locator("xpath=following-sibling::button[1]").click({ timeout: 3000 }); }, owner: "OWNER5-HOLE" });
add("round_board", "Everyday round", "in", "#/r/LIVE", { act: async (p) => { await p.locator("nav.tabs button", { hasText: "Leaderboard" }).click(); }, owner: "OWNER5-HOLE" });
add("round_scorecard", "Everyday round", "in", "#/r/LIVE", { act: async (p) => { await p.locator("nav.tabs button", { hasText: "Play" }).click(); await p.getByRole("button", { name: "Scorecard", exact: true }).click({ timeout: 2500 }).catch(() => {}); }, ready: ".scard", owner: "OWNER5-HOLE" });
add("round_editor", "Everyday round", "in", "#/r/LIVE", { act: async (p) => { await p.locator("nav.tabs button", { hasText: "Play" }).click(); await p.getByRole("button", { name: "Scorecard", exact: true }).click({ timeout: 2500 }).catch(() => {}); await p.waitForSelector(".scard-cell", { timeout: 4000 }); await p.locator(".scard-cell").nth(2).click(); }, ready: ".cellcard", owner: "OWNER5-HOLE" });
add("round_leave", "Everyday round", "in", "#/r/LIVE", { act: async (p) => { await p.locator("nav.tabs button", { hasText: "Leave" }).click(); }, ready: ".dangerbtn", owner: "OWNER5-HOLE" });
add("round_finished", "Everyday round", "in", "#/r/DONE", { owner: "OWNER5-HOLE" });
add("history_in", "History", "in", "#/history", { ready: ".hist-card", owner: "PREMIUM" });
add("history_detail_cup", "History", "in", "#/history", { preReady: ".hist-card", act: async (p) => { await p.locator(".hist-card").first().locator(".hist-open").click(); }, owner: "PREMIUM" });
add("history_detail", "History", "in", "#/history", { preReady: ".hist-card", act: async (p) => { await p.locator(".hist-card", { hasText: "Merrill" }).first().locator(".hist-open").click(); }, owner: "PREMIUM" });
add("stats_in", "Stats", "in", "#/stats", { owner: "STATS-CI" });
add("bag_in", "My Bag", "in", "#/bag", { owner: "PREMIUM" });
add("profile_in", "Profile & settings", "in", "#/profile", { ready: ".acct-list", owner: "PREMIUM" });
for (const [k, lbl] of [["personal", "Personal information"], ["handicap", "Handicap"], ["prefs", "Golf preferences"], ["security", "Security & devices"], ["privacy", "Privacy & data"]])
  add("profile_" + k, "Profile & settings", "in", "#/profile", { preReady: ".acct-list", act: async (p) => { await p.locator(".acct-list .pf-link", { hasText: lbl }).click(); }, owner: "PREMIUM" });
add("friends_in", "Friends", "in", "#/friends", { owner: "PREMIUM" });
add("import_in", "Import", "in", "#/import", { owner: "PREMIUM" });
add("cup_home_in", "Ryder Cup", "in", "#/cup", { owner: "OWNER5-HOLE" });
add("cup_live", "Ryder Cup", "in", "#/cup/CUP", { owner: "OWNER5-HOLE" });
add("cup_invite_bad", "Ryder Cup", "out", "#/cup/CUP?invite=BADBADBADBAD", { owner: "OWNER5-HOLE", expect4xx: true });
add("leagues_in", "Leagues", "in", "#/leagues", { owner: "COMMISH" });
add("league_detail", "Leagues", "in", "#/leagues/LEAGUE", { owner: "COMMISH" });
add("tour_list", "Tournaments", "in", "#/tournaments", { owner: "TOUR7" });
add("tour_event", "Tournaments", "in", "#/t/TOUR", { owner: "TOUR7" });
add("tour_watch", "TourWatch", "out", "#/watch/ORG/WATCHKEY", { owner: "PREMIUM" });
add("org_staff", "Course Management", "in", "#/org", { ready: ".cm-main, .cm", owner: "COURSE-COMP" });
add("outing_dash", "Outings", "in", "#/outing", { owner: "COURSE-COMP" });
add("clubhouse_in", "Clubhouse", "in", "#/clubhouse", { owner: "SPECT" });
add("clubtv", "Clubhouse", "out", "#/tv/ORG/TVKEY", { owner: "SPECT" });
add("pace_share", "PaceShare", "in", "#/pace-share/ORG", { owner: "PREMIUM" });
add("outing_join", "Outings", "out", "#/join/OUTING", { owner: "COURSE-COMP" });
add("outing_signup", "Outings", "out", "#/signup/REGLINK", { owner: "COURSE-COMP" });
add("outing_gci", "Outings", "out", "#/gci/ORG/REGPUB/1", { owner: "COURSE-COMP", expect4xx: true });
// Empty states (signed in, brand-new account)
add("history_empty", "Empty states", "new", "#/history", { owner: "PREMIUM" });
add("stats_empty", "Empty states", "new", "#/stats", { owner: "STATS-CI" });
add("friends_empty", "Empty states", "new", "#/friends", { owner: "PREMIUM" });
add("leagues_empty", "Empty states", "new", "#/leagues", { owner: "COMMISH" });
add("home_new", "Empty states", "new", "#/", { owner: "INTEL-NAV" });
// Error / not-found states
add("err_round", "Error states", "out", "#/r/ZZZZZZ", { owner: "PREMIUM", expect4xx: true });
add("err_cup", "Error states", "out", "#/cup/ZZZZZZ", { owner: "PREMIUM", expect4xx: true });
add("err_tour", "Error states", "out", "#/t/ZZZZZZ", { owner: "PREMIUM", expect4xx: true });
add("err_watch", "Error states", "out", "#/watch/ORG/badkey000", { owner: "PREMIUM", expect4xx: true });
add("err_tv", "Error states", "out", "#/tv/ORG/badkey000", { owner: "PREMIUM", expect4xx: true });
add("err_join", "Error states", "out", "#/join/ZZZZ", { owner: "PREMIUM", expect4xx: true });
add("err_signup", "Error states", "out", "#/signup/nope", { owner: "PREMIUM", expect4xx: true });
add("err_league", "Error states", "in", "#/leagues/ZZZZZZ", { owner: "PREMIUM", expect4xx: true });
// Offline (loaded online, then the network drops and the golfer moves around the app)
add("offline_home", "Offline", "in", "#/", { offline: "#/", owner: "PREMIUM" });
add("offline_history", "Offline", "in", "#/", { offline: "#/history", owner: "PREMIUM" });
add("offline_round", "Offline", "in", "#/r/LIVE", { offline: "", owner: "OWNER5-HOLE" });
personalRoutes(add);
const fill = (h) => h.replace("LIVE", live.code).replace("DONE", done.code).replace("CUP", cup.code).replace("LEAGUE", league.code).replace("TOUR", TCODE || "NONE").replace("WATCHKEY", share.key || "none").replace("TVKEY", tvKey || "none").replace("REGLINK", reg.regLinkId || "none").replace("REGPUB", REGPUB).replace("OUTING", outing.code || "NONE").replace(/ORG/g, ORG);
const ROUTES = R.filter((r) => (!ONLY || ONLY.split(",").includes(r.id)) && (!AREA || (AREA === "personal" && r.owner === PERSONAL)));

// ---------------- matrix ----------------
const V = { "320": [320, 700], "390": [390, 844], "430": [430, 932], "land": [844, 390], "768": [768, 1024], "820": [820, 1180], "1280": [1280, 800], "1920": [1920, 1080] };
// PA_COMBOS="390:coastal,820:apex,390:coastal:1.3" runs just those (viewport:appearance[:text zoom]) cells.
const COMBOS = process.env.PA_COMBOS ? process.env.PA_COMBOS.split(",").map((c) => { const [v, ap, z] = c.split(":"); return [v, ap || "coastal", Number(z || 1)]; }) : GATE
  // DESIGN9 — appearances are Coastal (default), Apex, Apex low-power, and "system" (follows prefers-color-scheme).
  ? [["390", "coastal", 1], ["390", "apex", 1], ["390", "lowpower", 1], ["320", "coastal", 1], ["1280", "coastal", 1], ["1280", "apex", 1]]
  : [["390", "coastal", 1], ["390", "apex", 1], ["390", "lowpower", 1], ["390", "system", 1], ["390", "coastal", 1.3], ["320", "coastal", 1], ["430", "coastal", 1], ["land", "coastal", 1], ["768", "coastal", 1], ["1280", "coastal", 1], ["1280", "apex", 1]];
const comboName = ([v, ap, z]) => `${v}-${ap}${z !== 1 ? "-x" + z : ""}`;

const browser = await chromium.launch();
const OBS = () => {
  window.__pa = { lt: [], cls: 0, readyAt: null };
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__pa.lt.push(Math.round(e.duration)); }).observe({ type: "longtask", buffered: true }); } catch { /* */ }
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__pa.cls += e.value; }).observe({ type: "layout-shift", buffered: true }); } catch { /* */ }
};
async function openState(route, [vk, ap, zoom], { timing = false } = {}) {
  const [w, h] = V[vk]; const id = IDS[route.who];
  const ctx = await browser.newContext({ colorScheme: ap === "system" ? "dark" : "light", viewport: { width: w, height: h }, deviceScaleFactor: timing ? 1 : (w >= 1000 ? 1 : 2), hasTouch: w < 1000, isMobile: false, serviceWorkers: route.offline != null ? "allow" : "block" });
  await blockProduction(ctx); // the app falls back to its production socket host: never contacted from a test
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|services\.arcgis|nominatim|\/api\/weather|\/api\/holemap/, (r) => r.abort());
  await ctx.addInitScript(([seed, apx, z]) => {
    if (sessionStorage.getItem("__pa_seeded")) return; sessionStorage.setItem("__pa_seeded", "1");
    try {
      localStorage.clear();
      if (seed.acct) localStorage.setItem("gs:account", JSON.stringify(seed.acct));
      if (apx !== "coastal") localStorage.setItem("gs:appearance", apx);
      if (seed.rounds) localStorage.setItem("gs:rounds", JSON.stringify(seed.rounds));
      if (seed.leagues) localStorage.setItem("gs:leagues", JSON.stringify(seed.leagues));
      if (seed.cups) localStorage.setItem("gs:cups", JSON.stringify(seed.cups));
      for (const [c, t] of Object.entries(seed.cupTok || {})) localStorage.setItem("gs:cup:" + c + ":token", t);
      for (const [k, v] of Object.entries(seed.extra || {})) localStorage.setItem(k, JSON.stringify(v));
      for (const pair of [seed.round, seed.round2]) if (pair) { const [c, t] = pair; localStorage.setItem(`gs:me:${c}`, "p1"); localStorage.setItem(`gs:claimed:${c}`, "1"); localStorage.setItem(`gs:creator:${c}`, "1"); localStorage.setItem(`gs:admin:${c}`, t); }
    } catch { /* */ }
  }, [id, ap, zoom]);
  if (zoom !== 1) await ctx.addInitScript((z) => { const s = () => { document.documentElement.style.zoom = String(z); }; if (document.documentElement) s(); document.addEventListener("DOMContentLoaded", s); }, zoom);
  // Strict states run with real iPhone safe-area insets injected through the app's --sa-* custom properties
  // (Chromium reports none): portrait phone = home indicator; landscape phone = notch side, far side and indicator.
  const insets = route.strict ? (w < 500 ? SAFE_INSETS.portrait : h < 500 ? SAFE_INSETS.landscape : null) : null;
  if (insets) await ctx.addInitScript((i) => { const s = () => { for (const [k, side] of [["t", "top"], ["r", "right"], ["b", "bottom"], ["l", "left"]]) document.documentElement.style.setProperty("--sa-" + k, i[side] + "px"); }; if (document.documentElement) s(); document.addEventListener("DOMContentLoaded", s); }, insets);
  // Network conditions for a state: offline (every API call fails), slow (held, so the loading state is what is
  // audited), err500 (the server answers 500).
  if (route.net === "offline") await ctx.route(/\/api\//, (r) => r.abort());
  if (route.net === "slow") await ctx.route(/\/api\//, async (r) => { await sleep(25000); await r.abort().catch(() => {}); });
  if (route.net === "err500") await ctx.route(/\/api\//, (r) => r.fulfill({ status: 500, contentType: "application/json", body: '{"ok":false}' }));
  await ctx.addInitScript(OBS);
  const pg = await ctx.newPage(); pg.setDefaultTimeout(timing ? 15000 : 6000);
  // Timing runs at 4x CPU slowdown (a mid-range phone, as Lighthouse's mobile profile does); the matrix runs unthrottled.
  if (timing) { const cdp = await ctx.newCDPSession(pg); await cdp.send("Emulation.setCPUThrottlingRate", { rate: Number(process.env.PA_CPU || 4) }); }
  const errs = [];
  pg.on("pageerror", (e) => errs.push({ kind: "page-error", text: String(e.message || e).slice(0, 200) }));
  pg.on("console", (m) => { if (m.type() !== "error") return; const loc = m.location()?.url || ""; if (isConsoleNoise(m.text(), loc, route.expect4xx)) return; errs.push({ kind: /status of 5\d\d/.test(m.text()) ? "resource-5xx" : "console-error", text: (m.text() + " @" + loc.replace(base, "")).slice(0, 220) }); });
  const t0 = Date.now();
  await pg.goto(base + "/" + fill(route.hash), { waitUntil: "domcontentloaded", timeout: 20000 }).catch((e) => errs.push({ kind: "page-error", text: "navigation: " + String(e).slice(0, 120) }));
  let actErr = null;
  // PERF8 — an offline state is only meaningful once the offline shell worker is installed (as the b1 offline gates
  // do): going offline while its script was still being fetched logged a racy "unknown error fetching the script".
  if (route.offline != null) { await waitReady(pg, route); await Promise.race([pg.evaluate(() => navigator.serviceWorker && navigator.serviceWorker.ready.then(() => true)).catch(() => {}), sleep(3000)]); await ctx.setOffline(true); if (route.offline) await pg.evaluate((hh) => { location.hash = hh; }, route.offline); await sleep(900); await pg.evaluate(() => { window.__pa.readyAt = null; }).catch(() => {}); }
  let clsLoad = null;
  if (route.act) { await waitReady(pg, { ...route, ready: route.preReady || null }); if (route.strict) { await sleep(250); clsLoad = await pg.evaluate(() => window.__pa.cls).catch(() => null); } try { await route.act(pg); } catch (e) { actErr = String(e.message || e).split("\n")[0].slice(0, 160); } await pg.evaluate(() => { window.__pa.readyAt = null; }).catch(() => {}); }
  const ready = await waitReady(pg, route);
  const readyMs = ready ? await pg.evaluate(() => window.__pa.readyAt).catch(() => null) : null;
  await sleep(timing ? 300 : 450);
  // A strict state is audited once its popups have finished animating in (a sheet caught mid-fade measures as low
  // contrast), and it must actually have reached the state it names.
  if (route.strict) { await pg.evaluate(() => Promise.race([Promise.all(document.getAnimations().filter((a) => a.effect && a.effect.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))), new Promise((r) => setTimeout(r, 4000))])).catch(() => {}); if (!ready && route.ready && !actErr) actErr = "state not reached: " + route.ready; }
  if (clsLoad == null && route.strict) clsLoad = await pg.evaluate(() => window.__pa.cls).catch(() => null);
  return { ctx, pg, errs, actErr, readyMs, insets, clsLoad, wall: Date.now() - t0 };
}
async function waitReady(pg, route) {
  return pg.waitForFunction((sel) => {
    if (window.__pa && window.__pa.readyAt) return true;
    const vis = (e) => { if (!e) return false; const r = e.getBoundingClientRect(); const c = getComputedStyle(e); return r.width > 0 && r.height > 0 && c.visibility !== "hidden" && c.display !== "none"; };
    if (document.getElementById("boot")) return false;
    const txt = (document.body.innerText || "").trim(); if (txt.length < 20) return false;
    if (sel) { if (!vis(document.querySelector(sel))) return false; }
    else { for (const e of document.querySelectorAll("p,span,div,h1,h2,h3,em,small")) { if (e.children.length === 0 && /^(Loading|Connecting|Fetching)\b/i.test((e.textContent || "").trim()) && vis(e)) return false; } }
    window.__pa.readyAt = Math.round(performance.now()); return true;
  }, route.ready || null, { timeout: 12000, polling: "raf" }).then(() => true).catch(() => false);
}

// ---------------- run ----------------
const findings = []; const perState = []; const tallies = { fonts: {}, weights: {}, radii: {} };
const addF = (route, combo, kind, sig, detail) => findings.push({ route: route.id, group: route.group, owner: route.owner, combo, kind, sig, sev: severityOf(kind, detail), detail });
async function auditOne(route, combo) {
  const cn = comboName(combo); let st;
  try { st = await openState(route, combo); } catch (e) { addF(route, cn, "page-error", "harness", { text: "could not open: " + String(e).slice(0, 160) }); return; }
  const { ctx, pg, errs, actErr } = st;
  try {
    if (actErr) addF(route, cn, "flow-step-failed", "act", { text: actErr });
    const a = await pg.evaluate(inPageAudit, { safe: st.insets }).catch((e) => ({ error: String(e).slice(0, 200) }));
    const file = `${route.id}__${cn}.png`;
    await pg.screenshot({ path: join(SHOTS, file), fullPage: !!route.strict && !a.modal }).catch(() => {});
    // A strict state is audited through its whole length, not just the first screenful: the page (or, with a popup
    // open, the popup's own scrolling body) is stepped to its end and every step is checked.
    if (route.strict && !a.error) {
      a.cls = st.clsLoad || 0; // layout shift while the screen LOADS (a scripted tap or filter change is not a load shift)
      for (let step = 0; step < 10; step++) {
        const moved = await pg.evaluate(() => {
          const scrollable = (e) => { const c = getComputedStyle(e); return /(auto|scroll)/.test(c.overflowY) && e.scrollHeight > e.clientHeight + 4; };
          const dlg = [...document.querySelectorAll("[role=dialog],[role=alertdialog],[aria-modal=true]")].filter((d) => d.getBoundingClientRect().height > 0).pop();
          let t = null; if (dlg) t = scrollable(dlg) ? dlg : [...dlg.querySelectorAll("*")].find(scrollable) || null; else t = document.scrollingElement;
          if (!t) return false; const before = t.scrollTop; t.scrollTop = before + Math.round(innerHeight * 0.75); return t.scrollTop > before + 2;
        }).catch(() => false);
        if (!moved) break; await sleep(120);
        const b = await pg.evaluate(inPageAudit, { safe: st.insets }).catch(() => null); if (!b || b.error) break;
        if (a.modal && step === 0) await pg.screenshot({ path: join(SHOTS, `${route.id}__${cn}__end.png`) }).catch(() => {});
        for (const k of ["overlapI", "nested", "overlapT", "clipped", "truncated", "small", "contrast", "emoji", "noClose", "scrim", "safeArea", "dupes"]) a[k] = [...(a[k] || []), ...(b[k] || [])];
        a.overflow = a.overflow || b.overflow;
      }
    }
    if (a.error) addF(route, cn, "page-error", "audit", { text: "audit failed: " + a.error });
    else {
      if (a.overflow) addF(route, cn, "h-overflow", a.overflow.culprits[0] || "page", a.overflow);
      for (const o of a.overlapI) addF(route, cn, "overlap-interactive", o.sig, o);
      for (const o of a.nested || []) addF(route, cn, "nested-action", o.sig, o);
      for (const o of a.overlapT) addF(route, cn, "text-overlap", o.sig, o);
      for (const o of a.clipped) addF(route, cn, "clipped-text", o.sig, o);
      // PREM — the premium rules (reported app-wide as P1; gate-failing on strict states and in the area gates)
      for (const o of a.truncated) addF(route, cn, o.num ? "truncated-number" : "truncated", o.sig, o);
      for (const o of a.noClose || []) addF(route, cn, "popup-no-close", o.sig, o);
      for (const o of a.scrim || []) addF(route, cn, "dialog-scrim", o.sig, o);
      for (const o of a.safeArea || []) addF(route, cn, "safe-area", o.sig, o);
      for (const o of a.dupes || []) addF(route, cn, "duplicate-control", o.sig, o);
      if (a.deadEnd) addF(route, cn, "dead-end", "screen", a.deadEnd);
      if (a.cls > 0.1) addF(route, cn, "layout-shift", "cls", { cls: Math.round(a.cls * 1000) / 1000 });
      for (const o of a.small) addF(route, cn, "tap-target", o.sig, { ...o, min: Math.min(o.w, o.h) });
      for (const o of a.contrast) addF(route, cn, o.number ? "low-contrast-number" : "low-contrast", o.sig, o);
      for (const o of a.emoji) addF(route, cn, "emoji", o.sig, o);
      if (cn === "390-coastal") for (const k of ["fonts", "weights", "radii"]) for (const [v, n] of Object.entries(a[k])) { tallies[k][v] = tallies[k][v] || { n: 0, routes: new Set() }; tallies[k][v].n += n; tallies[k][v].routes.add(route.id); }
    }
    for (const e of errs) addF(route, cn, e.kind, e.text.slice(0, 60), e);
    perState.push({ route: route.id, combo: cn, shot: file, readyMs: st.readyMs, unknownBg: a.unknownBg, text: a.textCount, inter: a.interCount });
  } finally { await ctx.close().catch(() => {}); }
}
const jobs = []; for (const r of ROUTES) for (const c of COMBOS) jobs.push([r, c]);
const CONC = Number(process.env.PA_CONC || 4); let ji = 0; const t0 = Date.now();
await Promise.all(Array.from({ length: CONC }, async () => { while (ji < jobs.length) { const [r, c] = jobs[ji++]; await auditOne(r, c); } }));
console.log(`matrix: ${jobs.length} states in ${Math.round((Date.now() - t0) / 1000)} s`);

// ---------------- timing pass (390, coastal, serial, 3 runs, median) ----------------
const timing = [];
if (!GATE || process.env.PA_TIMING) {
  for (const r of ROUTES) {
    const runs = [];
    for (let k = 0; k < 3; k++) {
      const st = await openState(r, ["390", "coastal", 1], { timing: true }).catch(() => null); if (!st) continue;
      const m = await st.pg.evaluate(() => {
        const res = performance.getEntriesByType("resource"); const sz = (f) => res.filter(f).reduce((n, e) => n + (e.transferSize || e.encodedBodySize || 0), 0);
        const fcp = (performance.getEntriesByType("paint").find((p) => p.name === "first-contentful-paint") || {}).startTime;
        const api = res.filter((e) => e.name.includes("/api/"));
        return { lt: window.__pa.lt, cls: window.__pa.cls, fcp: fcp ? Math.round(fcp) : null, js: sz((e) => /\.js(\?|$)/.test(e.name)), css: sz((e) => /\.css(\?|$)/.test(e.name)), apiN: api.length, apiMax: Math.round(Math.max(0, ...api.map((e) => e.responseEnd - e.startTime))), dcl: Math.round((performance.getEntriesByType("navigation")[0] || {}).domContentLoadedEventEnd || 0) };
      }).catch(() => ({}));
      runs.push({ ready: st.readyMs, ...m }); await st.ctx.close();
    }
    const med = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
    const allLt = runs.flatMap((x) => x.lt || []);
    timing.push({ route: r.id, group: r.group, owner: r.owner, readyMs: med(runs.map((x) => x.ready)), fcp: med(runs.map((x) => x.fcp)), dcl: med(runs.map((x) => x.dcl)), longTasks: Math.round(allLt.length / Math.max(1, runs.length)), longestTask: allLt.length ? Math.max(...allLt) : 0, cls: Math.round(Math.max(...runs.map((x) => x.cls || 0)) * 1000) / 1000, jsKB: Math.round((runs[0]?.js || 0) / 1024), cssKB: Math.round((runs[0]?.css || 0) / 1024), apiCalls: runs[0]?.apiN || 0, slowestApiMs: med(runs.map((x) => x.apiMax)), settled: runs.some((x) => x.ready != null) });
  }
}

// ---------------- bundle report ----------------
const bundle = { chunks: [], routeSplit: false, largestModules: [] };
{
  const ad = join(DIST, "assets");
  for (const f of readdirSync(ad)) { const b = readFileSync(join(ad, f)); bundle.chunks.push({ file: f, kB: Math.round(b.length / 1024), gzipKB: Math.round(gzipSync(b).length / 1024) }); }
  bundle.chunks.sort((a, b) => b.kB - a.kB);
  const idx = readFileSync(join(DIST, "index.html"), "utf8");
  bundle.entryJs = (idx.match(/assets\/[^"]+\.js/g) || []);
  bundle.routeSplit = bundle.chunks.filter((c) => c.file.endsWith(".js")).length > 3 && !bundle.chunks.some((c) => c.file.startsWith("index-") && c.kB > 600);
  try {
    const esb = await import(join(ROOT, "node_modules", "esbuild", "lib", "main.js"));
    const r = await (esb.build || esb.default.build)({ entryPoints: [join(ROOT, "src", "main.tsx")], bundle: true, minify: true, write: false, metafile: true, format: "esm", outdir: "/tmp/pa_out_unused", loader: { ".css": "empty", ".svg": "dataurl", ".png": "dataurl" }, logLevel: "silent", splitting: true, jsx: "automatic" });
    const per = {}; for (const o of Object.values(r.metafile.outputs)) for (const [m, v] of Object.entries(o.inputs || {})) per[m] = (per[m] || 0) + v.bytesInOutput;
    bundle.largestModules = Object.entries(per).sort((a, b) => b[1] - a[1]).slice(0, 25).map(([m, b]) => ({ module: m.replace(/^.*node_modules\//, "npm:"), kB: Math.round(b / 1024) }));
    const pkg = {}; for (const [m, b] of Object.entries(per)) { const k = m.includes("node_modules/") ? "npm:" + m.split("node_modules/")[1].split("/").slice(0, m.split("node_modules/")[1].startsWith("@") ? 2 : 1).join("/") : m.split("/").slice(0, 3).join("/"); pkg[k] = (pkg[k] || 0) + b; }
    bundle.byPackage = Object.entries(pkg).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([k, b]) => ({ pkg: k, kB: Math.round(b / 1024) }));
  } catch (e) { bundle.moduleError = String(e).slice(0, 200); }
}

// ---------------- PWA checks ----------------
const pwa = {};
{
  const idx = readFileSync(join(DIST, "index.html"), "utf8");
  pwa.manifestLink = /rel=["']manifest["']/.test(idx); pwa.appleTouchIcon = /apple-touch-icon/.test(idx); pwa.themeColor = /name=["']theme-color["']/.test(idx);
  pwa.swFile = existsSync(join(DIST, "sw.js")); pwa.appleCapable = /apple-mobile-web-app-capable|mobile-web-app-capable/.test(idx);
  pwa.updatePromptInApp = /controllerchange|onupdatefound|waiting/.test(readFileSync(join(ROOT, "src", "main.tsx"), "utf8"));
}

// ---------------- contact sheets (full mode) ----------------
if (!GATE) {
  const sheetCtx = await browser.newContext({ viewport: { width: 1600, height: 900 } }); await blockProduction(sheetCtx); const sp = await sheetCtx.newPage();
  for (const r of ROUTES) {
    const cells = COMBOS.map((c) => { const f = join(SHOTS, `${r.id}__${comboName(c)}.png`); return existsSync(f) ? `<figure><img src="data:image/png;base64,${readFileSync(f).toString("base64")}" style="height:${V[c[0]][1] > V[c[0]][0] ? 420 : 230}px"><figcaption>${comboName(c)}</figcaption></figure>` : ""; }).join("");
    await sp.setContent(`<html><body style="margin:0;background:#1d1f1e;font:13px system-ui;color:#eee"><h3 style="margin:8px 12px">${r.id} — ${r.group} — ${fill(r.hash).replace(/[A-Za-z0-9]{16,}/g, "<key>")} (owner ${r.owner})</h3><div style="display:flex;flex-wrap:wrap;gap:8px;padding:0 12px 12px;align-items:flex-start">${cells}</div><style>figure{margin:0}img{display:block;border:1px solid #444}figcaption{padding:2px 0}</style></body></html>`);
    await sp.screenshot({ path: join(SHEETS, `${r.id}.jpg`), type: "jpeg", quality: 62, fullPage: true }).catch(() => {});
  }
  await sheetCtx.close();
}
await browser.close(); server.close(); await mf.dispose();

// ---------------- results ----------------
const grouped = groupFindings(findings).sort((a, b) => a.sev.localeCompare(b.sev) || a.route.localeCompare(b.route));
const p0 = grouped.filter((g) => P0_KINDS.has(g.kind));
const offFonts = Object.entries(tallies.fonts).filter(([v]) => offScale(Number(v), FONT_SCALE)).map(([v, t]) => ({ px: Number(v), n: t.n, routes: [...t.routes].slice(0, 6) }));
const offRadii = Object.entries(tallies.radii).filter(([v]) => offScale(Number(v), RADIUS_SCALE)).map(([v, t]) => ({ px: Number(v), n: t.n, routes: [...t.routes].slice(0, 6) }));
const tok = { fontSizes: Object.keys(tallies.fonts).length, fontWeights: Object.keys(tallies.weights).map(Number).sort(), radii: Object.keys(tallies.radii).length, offFonts, offRadii, fontHist: Object.fromEntries(Object.entries(tallies.fonts).map(([k, v]) => [k, v.n])), radiusHist: Object.fromEntries(Object.entries(tallies.radii).map(([k, v]) => [k, v.n])) };
const out = { mode: GATE ? "gate" : "full", at: new Date().toISOString(), seed: seedLog, combos: COMBOS.map(comboName), states: perState.length, findings: grouped, timing, bundle, pwa, tokens: tok };
writeFileSync(process.env.PA_OUT || (AREA ? join(SHOTS, `results_${AREA}.json`) : join(EVID, GATE ? "audit_results_gate.json" : "audit_results.json")), JSON.stringify(out, null, 1));
const count = (s) => grouped.filter((g) => g.sev === s).length;
console.log(`states audited: ${perState.length}; findings (grouped): P0 ${count("P0")} · P1 ${count("P1")} · P2 ${count("P2")}`);
for (const g of p0) console.log(`  P0 ${g.kind} @ ${g.route} [${g.combos.join(",")}] ${g.sig} ${JSON.stringify(g.detail).slice(0, 200)}`);
if (timing.length) { console.log("timing (390 coastal, median of 3):"); for (const t of timing) console.log(`  ${t.route.padEnd(18)} ready ${String(t.readyMs).padStart(5)} ms · fcp ${t.fcp} · long tasks ${t.longTasks} (max ${t.longestTask} ms) · CLS ${t.cls} · JS ${t.jsKB} kB`); }
console.log("bundle:", bundle.chunks.slice(0, 6).map((c) => `${c.file} ${c.kB}kB/${c.gzipKB}kB gz`).join(" · "), "| route code-split:", bundle.routeSplit);
// Tracked P0s on screens this package may not restyle. Each is filed in PREMIUM_AUDIT.md under its owning
// tag; it is reported as KNOWN (never silently dropped) and stops counting as a failure only for that exact
// route + kind + element signature. Anything else, including a new P0 on the same screen, still fails.
// When the owner fixes one, the full run prints "RESOLVED?" so the entry can be deleted (the gate covers
// fewer combos, e.g. no landscape, so it cannot tell).
const KNOWN_P0 = [
  { route: "org_staff", kind: "overlap-interactive", sig: /^button\|button\.cm-backgolf$/, owner: "COURSE-COMP", ref: "PREMIUM_AUDIT #9" },
];
// The same register for the strict kinds of an audited area: each is a shared component another area owns, or a
// limit of the screen itself, written up in that area's report with its reason. Exact kind + element only.
const KNOWN_STRICT = [
  // The quick-entry row of "Add a past round": nine holes and a total across a 390 px card leave 28 x 30 px per score
  // box (44 px boxes would push holes 8, 9 and the total off the screen). "Enter hole by hole" on the same screen is
  // the full-size way in (22 px wide at 320 px, 24 px at 390 px with 1.3x text). The exception is exactly those boxes: an input that is not a score box of the card, or a
  // box smaller than this, still fails. It is counted as a known exception, never as a pass.
  { route: /^pp_import_manual(_9)?$/, kind: "tap-target", sig: /^input$/, detail: (d) => /^Hole \d+, /.test(String(d?.label || "")) && d.w >= 22 && d.h >= 30, owner: PERSONAL, ref: "PREMIUM_PREM_PERSONAL K2" },
];
let KNOWN_N = 0;
const knownHit = new Set();
// Gate assertions: one per (route x combo) state for each P0 class.
for (const r of ROUTES) for (const c of COMBOS) {
  const cn = comboName(c);
  for (const k of [...P0_KINDS, ...(r.strict ? STRICT_KINDS : [])]) {
    const hit = findings.filter((f) => f.route === r.id && f.combo === cn && f.kind === k);
    const forState = [...KNOWN_P0, ...KNOWN_STRICT].filter((kn) => (kn.route instanceof RegExp ? kn.route.test(r.id) : kn.route === r.id) && kn.kind === k);
    const covers = (kn, f) => kn.sig.test(f.sig) && (!kn.detail || kn.detail(f.detail));
    const known = hit.length && hit.every((f) => forState.some((kn) => covers(kn, f))) && forState.find((kn) => hit.some((f) => covers(kn, f)));
    if (known) for (const kn of forState) if (hit.some((f) => covers(kn, f))) knownHit.add(kn);
    if (!hit.length) PASS++;
    else if (known) { KNOWN_N++; knownHit.add(known); console.log(`  KNOWN (${known.owner}, ${known.ref}): ${r.id} ${cn} ${k}: ${hit[0].sig} ${JSON.stringify(hit[0].detail).slice(0, 120)}`); }
    else { FAIL++; console.log(`  FAIL: ${r.id} ${cn} ${k}: ${hit[0].sig} ${JSON.stringify(hit[0].detail).slice(0, 160)}`); }
  }
}
if (!GATE) for (const kn of KNOWN_P0) if (!knownHit.has(kn) && ROUTES.some((r) => r.id === kn.route)) console.log(`  RESOLVED? ${kn.route} ${kn.kind} (${kn.owner}) did not reproduce in these combos; remove it from KNOWN_P0 once fixed.`);
console.log(`\nPremium audit (${GATE ? "gate" : "full"}): ${PASS} passed, ${FAIL} failed${KNOWN_N ? `, ${KNOWN_N} known exception${KNOWN_N === 1 ? "" : "s"} (listed above, not counted as passes)` : ""}`);
process.exit(FAIL ? 1 : 0);
