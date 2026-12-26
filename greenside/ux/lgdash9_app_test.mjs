// LGDASH9 — running app: the league Overview and the direct Start My Round journey, end to end against the real
// backend (miniflare: real League + GolfRound + UserProfile DOs, real sockets) in a real browser.
//   1  commissioner (account) creates the league; season; weeks (last week filed, today at Wanaki White 18, two upcoming);
//      golfers join; a substitute is set for one member
//   2  golfer Overview: this week's course / tees / holes / format, Start My Round above the fold, season + standings,
//      recent results, coming up; tap count from Home and from the league
//   3  playing partners sheet: X close + Escape change nothing; roster partner, substitute, guest
//   4  Start My Round -> the ordinary round on its Play tab with the week's course and tees; league link on the board
//   5  partner's own phone: Resume My Round lands in the same round in their own seat
//   6  two phones of one golfer tap Start at the same moment: ONE round
//   7  play (golfer's own seat key) -> Overview "Card complete" -> Submit my card -> the round's sheet lists ONLY this
//      league -> filed -> "Card submitted", standings, History, Stats
//   8  offline: resume from the cached seat; offline start explains itself
//   9  account switch: another signed-in account can't use the spot; closed window (last week) explains itself
//   10 non-playing commissioner: no Start; "Add me to the roster" -> Start appears; commissioner tools present
// Screenshots -> docs/review/lgdash9/ (390x844 signature/daylight/battery, 320, 1280). Port: LG9_PORT (default 18971).
import { blockProductionAll } from "./p12_netguard.mjs";
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { freePort } from "./free_port.mjs";
import { evidenceDir } from "./evidence_dir.mjs";

let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.LG9_PORT), DO = (c) => ({ className: c, useSQLite: true });
const EVID = evidenceDir(ROOT, "lgdash9"); const SHOT = process.env.SHOTS !== "0"; if (SHOT) mkdirSync(EVID, { recursive: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => {
  wss.handleUpgrade(req, socket, head, async (client) => {
    const early = []; let mws = null;
    client.on("message", (d) => { const s = typeof d === "string" ? d : d.toString(); if (mws) { try { mws.send(s); } catch {} } else early.push(s); });
    try { const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade" } }); mws = r.webSocket; if (!mws) { client.close(); return; } mws.accept(); mws.addEventListener("message", (e) => { try { client.send(e.data); } catch {} }); mws.addEventListener("close", () => { try { client.close(); } catch {} }); for (const s of early.splice(0)) { try { mws.send(s); } catch {} } client.on("close", () => { try { mws.close(); } catch {} }); } catch { try { client.close(); } catch {} }
  });
});
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const J = async (r) => { const t = await r.text(); try { return { status: r.status, ...JSON.parse(t) }; } catch { return { status: r.status }; } };
const api = (p, body, headers = {}) => mf.dispatchFetch(base + p, body ? { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) } : { headers }).then(J);
const until = async (fn, pred, n = 400) => { for (let i = 0; i < n; i++) { const v = await fn(); if (pred(v)) return v; await sleep(25); } return null; };
const cnt = (s) => Object.values(s.scores || {}).reduce((n, c) => n + Object.keys(c || {}).length, 0);
const sock = async (code, pid, sk) => { const ws = (await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; ws.accept(); const msgs = []; ws.addEventListener("message", (e) => { try { msgs.push(JSON.parse(e.data)); } catch {} }); if (pid) { ws.send(JSON.stringify({ type: "identify", pid, sk, rid: 1 })); await until(async () => msgs, (m) => m.some((x) => x.type === "identified")); } return { ws, msgs, send: (o) => ws.send(JSON.stringify(o)) }; };

const TZ = "UTC";
const today = new Date().toISOString().slice(0, 10);
const addDays = (d, k) => new Date(Date.parse(d + "T12:00:00Z") + k * 86400000).toISOString().slice(0, 10);
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const WANAKI = { id: null, name: "Wanaki Golf Course", where: "Beaconsfield, QC", teeName: "White", layout: "18", holeNums: PARS.map((_, i) => i + 1), pars: PARS, si: PARS.map((_, i) => ((i * 7) % 18) + 1), yards: PARS.map((p) => p * 95), rating: 70.1, slope: 124 };
const acct = async (n) => { const d = await api("/api/account/create", { name: n }); return { id: d.accountId, secret: d.secret, name: n }; };
const AH = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });

// ---- 1. the league, as the owner set it up ----
const sam = await acct("Sam Commish"), amyA = await acct("Amy Day"), mal = await acct("Mallory Other"), eveA = await acct("Eve Lane");
const L = await api("/api/league/create", { name: "Wanaki League", tz: TZ, creatorName: "Sam Commish" }, AH(sam));
const A = { "x-league-admin": L.adminSecret, "x-league-client": "2", ...AH(sam) };
const adm = (op, b) => api(`/api/league/${L.code}/admin`, { op, ...b }, A);
const sid = (await adm("season.save", { season: { name: "2026 Season", start: addDays(today, -60), end: addDays(today, 60), format: "net", points: [10, 8, 6, 5, 4], participation: 1, dropWorst: 0, flightMode: "none", bands: [{ name: "A", max: null }], subsCount: true } })).seasons?.[0]?.id;
ok(!!sid, "setup: season");
const ev = async (name, date) => (await adm("event.save", { event: { seasonId: sid, date, holes: 18, name, course: WANAKI } })).events.find((e) => e.name === name);
const W4 = await ev("Week 4", addDays(today, -7)), W5 = await ev("Week 5", today), W6 = await ev("Week 6", addDays(today, 7)); await ev("Week 7", addDays(today, 14));
const joinL = async (name, h = {}) => { const j = await api(`/api/league/${L.code}/join`, { name, hcp: 12 }, h); return { code: L.code, name: "Wanaki League", memberId: j.memberId, memberToken: j.memberToken }; };
// P10-A2: self-service joining needs a GS2 account, so the signed-out golfers here (Ben, Cy, Dee) are PRE-P10 legacy
// guest members (joined before the rule; they keep their spots and device tokens), seeded through the League DO exactly
// as they were stored — the pattern of worker/integrity3_league_test.mjs.
const legacyGuest = async (code, name, lname) => { const LDO = await mf.getDurableObjectNamespace("LEAGUE"); const t = await (await LDO.get(LDO.idFromName(code)).fetch("https://do/join", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, hcp: 12, accountId: null }) })).text(); const j = JSON.parse(t); return { code, name: lname, memberId: j.memberId, memberToken: j.memberToken }; };
const walkUp = await api(`/api/league/${L.code}/join`, { name: "Walk Up", hcp: 12 });
ok(walkUp.status === 401 && walkUp.error === "account-required", "P10-A2: a signed-out golfer can no longer self-join (401 account-required)");
const amy = await joinL("Amy Day", AH(amyA)), ben = await legacyGuest(L.code, "Ben Ross", "Wanaki League"), cy = await legacyGuest(L.code, "Cy Young", "Wanaki League"), dee = await legacyGuest(L.code, "Dee Park", "Wanaki League"), eve = await joinL("Eve Lane", AH(eveA));
ok([amy, ben, cy, dee, eve].every((m) => m.memberId && m.memberToken), "setup: five members (two signed in, three legacy guests)");
// last week: Ben and Cy played (the commissioner files it with a date override; the card was played that week)
{
  const r = await api("/api/round", { name: "Week 4", noClubAssist: true, courseName: "Wanaki Golf Course", customCard: { reason: "test scorecard" }, teeName: "White", players: [{ id: "b", name: "Ben Ross", hcp: 12 }, { id: "c", name: "Cy Young", hcp: 12 }], course: WANAKI.holeNums.map((num, i) => ({ num, par: PARS[i], si: WANAKI.si[i], yards: WANAKI.yards[i] })), formats: { net: true } });
  const h = await sock(r.code); for (let i = 1; i <= 18; i++) { h.send({ type: "score", playerId: "b", hole: i, strokes: PARS[i - 1] + 1 }); h.send({ type: "score", playerId: "c", hole: i, strokes: PARS[i - 1] + 2 }); }
  await until(() => api(`/api/round/${r.code}`), (s) => cnt(s.state || s) >= 36); h.ws.close();
  let e4 = (await api(`/api/league/${L.code}/state`, null, A)).events.find((e) => e.id === W4.id);
  const f = await api(`/api/league/${L.code}/submit`, { roundCode: r.code, eventId: W4.id, ifRev: e4.rev, override: ["date"], reason: "Card from last Tuesday", idem: "w4" }, A);
  e4 = (await api(`/api/league/${L.code}/state`, null, A)).events.find((e) => e.id === W4.id);
  const c = await adm("result.confirm", { eventId: W4.id, all: true, ifRev: e4.rev });
  ok(f.ok && c.ok, `setup: last week filed (${f.message || f.error || ""} ${c.error || ""})`);
}
{ const e5 = (await api(`/api/league/${L.code}/state`, null, A)).events.find((e) => e.id === W5.id); await adm("sub.set", { eventId: W5.id, memberId: dee.memberId, name: "Sam Sub", hcp: 14, ifRev: e5.rev }); }

const browser = await blockProductionAll(await chromium.launch());
const errs = [];
const ctxFor = async (w, h, ls, account) => {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|services\.arcgis|\/api\/holemap|\/api\/weather|\/api\/coursemap/, (r) => r.abort());
  await ctx.addInitScript(([ls, account]) => { if (!sessionStorage.getItem("__i")) { sessionStorage.setItem("__i", "1"); localStorage.setItem("gs:leagues", ls); if (account) localStorage.setItem("gs:account", account); localStorage.setItem("gs:onboarded", "1"); } }, [JSON.stringify(ls), account ? JSON.stringify(account) : ""]);
  const pg = await ctx.newPage(); pg.on("pageerror", (e) => errs.push(String(e))); pg.on("dialog", (d) => d.accept());
  return { ctx, pg };
};
const shot = async (pg, name, modes = ["coastal"]) => {
  if (!SHOT) return;
  const w = pg.viewportSize().width;
  for (const m of modes) {
    await pg.evaluate((m) => { if (m === "coastal") document.documentElement.removeAttribute("data-appearance"); else document.documentElement.setAttribute("data-appearance", m); }, m);
    await sleep(120); await pg.screenshot({ path: join(EVID, `${name}_${w}_${m}.png`) });
  }
  await pg.evaluate(() => document.documentElement.removeAttribute("data-appearance"));
};
const openLeague = async (pg) => { await pg.goto(`${base}/#/leagues/${L.code}`, { waitUntil: "load" }); await pg.waitForSelector("[data-testid=lg9-overview], [data-testid=lg9-offline-resume], .lgx-card", { timeout: 15000 }); await sleep(300); };
const ALL = ["coastal", "apex", "lowpower"];
const tap = { n: 0 }; const T = async (loc) => { tap.n++; await loc.click(); };
const metrics = {};
const secondLeague = { code: "ZZZZZ", name: "Other League", memberId: "x", memberToken: "y" };

try {
  // ---- 2. Overview ----
  const { ctx: amyCtx, pg } = await ctxFor(390, 844, [amy, secondLeague], { id: amyA.id, secret: amyA.secret, name: "Amy Day" });
  // tap count from Home: Menu -> Leagues -> the league -> Start My Round
  await pg.goto(`${base}/#/`, { waitUntil: "load" }); await pg.waitForSelector(".gs-topbar", { timeout: 15000 });
  tap.n = 0; const t0 = Date.now();
  await T(pg.getByRole("button", { name: "Menu" })); await T(pg.locator(".drawer-nav").getByText("Leagues", { exact: true }));
  await pg.waitForSelector(".lg-item"); await T(pg.locator(".lg-item", { hasText: "Wanaki League" }));
  await pg.waitForSelector("[data-testid=lg9-start]", { timeout: 15000 });
  metrics.overviewMs = Date.now() - t0;
  const hero = pg.locator("[data-testid=lg9-week]").first(); const heroTxt = (await hero.innerText()).replace(/\s+/g, " ");
  ok(/Today/i.test(heroTxt) && /Week 5/.test(heroTxt) && /Wanaki Golf Course/.test(heroTxt) && /White tees/.test(heroTxt) && /18 holes/.test(heroTxt) && /Net stroke play|Net/.test(heroTxt), `overview: this week's course, tees, holes, format (${heroTxt.slice(0, 160)})`);
  const bb = await pg.locator("[data-testid=lg9-start]").boundingBox();
  ok(bb && bb.y + bb.height <= 844 && bb.height >= 44, `overview: Start My Round is above the fold at 390x844 and >= 44 px (${bb && Math.round(bb.y + bb.height)})`);
  ok(await pg.getByRole("tab", { name: "Overview" }).getAttribute("aria-selected") === "true" && await pg.getByRole("tab", { name: "Standings" }).count() === 1 && await pg.getByRole("tab", { name: "Schedule" }).count() === 1 && await pg.getByRole("tab", { name: "Roster" }).count() === 1, "nav: Overview / Standings / Schedule / Roster, Overview first");
  const ovTxt = (await pg.locator("[data-testid=lg9-overview]").innerText()).replace(/\s+/g, " ");
  ok(/Recent results/.test(ovTxt) && /Week 4/.test(ovTxt) && /Won by Ben Ross/.test(ovTxt) && /Coming up/.test(ovTxt) && /Week 6/.test(ovTxt) && /Standings/.test(ovTxt), "overview: recent results (winner), standings, coming up");
  ok(await pg.locator("[data-testid=lg9-tools]").count() === 0, "overview: no commissioner tools for a golfer");
  await shot(pg, "overview_start", ALL);
  // ---- 3. partners ----
  await pg.locator("[data-testid=lg9-group]").click();
  let dlg = pg.getByRole("dialog", { name: "Playing partners" }); await dlg.waitFor();
  const x = dlg.getByRole("button", { name: "Close" }); const xb = await x.boundingBox();
  ok(xb && xb.width >= 44 && xb.height >= 44, `partners: visible X close >= 44x44 (${xb && Math.round(xb.width)}x${xb && Math.round(xb.height)})`);
  await pg.keyboard.press("Escape"); await sleep(150);
  ok(await dlg.count() === 0 && !(await api(`/api/league/${L.code}/state`, null, A)).starts?.[W5.id], "partners: Escape closes it and starts nothing");
  await pg.locator("[data-testid=lg9-group]").click(); dlg = pg.getByRole("dialog", { name: "Playing partners" }); await dlg.waitFor();
  const deeRow = dlg.getByRole("button", { name: "Dee Park Has a sub" });
  ok(await deeRow.isDisabled() && /Has a sub/.test(await deeRow.innerText()) && await dlg.locator(".lg9-pickrow", { hasText: "Sam Sub" }).count() === 1, "partners: a member with a substitute is unavailable; the substitute is offered");
  await dlg.locator(".lg9-pickrow", { hasText: "Cy Young" }).click();
  await dlg.getByLabel("Guest's name").fill("Guest Gary"); await dlg.getByRole("button", { name: "Add guest" }).click();
  await shot(pg, "partners_sheet", ["coastal", "apex"]);
  await dlg.getByRole("button", { name: "Close" }).click(); await sleep(150);
  ok(/Just you/.test(await pg.locator("[data-testid=lg9-group]").innerText()), "partners: X discards the unsaved choice (nothing applied, nothing started)");
  await pg.locator("[data-testid=lg9-group]").click(); dlg = pg.getByRole("dialog", { name: "Playing partners" });
  await dlg.locator(".lg9-pickrow", { hasText: "Cy Young" }).click(); await dlg.getByLabel("Guest's name").fill("Guest Gary"); await dlg.getByRole("button", { name: "Add guest" }).click();
  await dlg.getByTestId("lg9-partners-done").click();
  ok(/You · Cy Young · Guest Gary/.test(await pg.locator("[data-testid=lg9-group]").innerText()), "partners: the group reads You · Cy Young · Guest Gary");

  // ---- 4. Start My Round ----
  tap.n += 0; const tStart = Date.now();
  const apiP = pg.waitForResponse((r) => /\/start$/.test(r.url()) && r.request().method() === "POST", { timeout: 15000 }).then(() => Date.now() - tStart).catch(() => null);
  await T(pg.locator("[data-testid=lg9-start]"));
  await pg.waitForURL(/#\/r\/[A-Z0-9]+/, { timeout: 15000 });
  metrics.startToRoundMs = Date.now() - tStart; metrics.startApiMs = await apiP; metrics.tapsFromHome = tap.n; // Menu, Leagues, league, Start
  const code = pg.url().match(/#\/r\/([A-Z0-9]+)/)[1];
  await pg.waitForSelector(".tabbar, nav", { timeout: 15000 }).catch(() => {});
  await sleep(1200);
  ok(await pg.locator("button.on", { hasText: "Play" }).count() >= 1, "start: the round opens on its Play tab (the ordinary hole experience)");
  const st = (await api(`/api/round/${code}`)); const rs = st.state || st;
  ok(rs.courseName === "Wanaki Golf Course" && rs.teeName === "White" && rs.course.length === 18 && rs.lgStart?.eventId === W5.id && rs.players.map((p) => p.name).join("|") === "Amy Day|Cy Young|Guest Gary", "start: the week's course, White tees, 18 holes; me, my partner and the guest");
  const seat = await pg.evaluate((c) => ({ me: localStorage.getItem(`gs:me:${c}`), sk: localStorage.getItem(`gs:sk:${c}:p1`), host: localStorage.getItem(`gs:admin:${c}`) }), code);
  ok(seat.me === "p1" && seat.sk?.length >= 16 && !!seat.host, "start: my seat (p1) and its key are installed on this phone, as for any round");
  await shot(pg, "round_play", ["coastal"]);
  await pg.locator(".tabbar button, nav button", { hasText: "Leaderboard" }).first().click().catch(() => {}); await sleep(500);
  const link = pg.locator("[data-testid=lg9-roundlink]");
  ok(await link.count() === 1 && /Wanaki League/.test(await link.innerText()), "round: the Leaderboard has one way back to the league week");
  await shot(pg, "round_leaguelink", ["coastal"]);
  // back to the league: Resume My Round, a second tap resumes (no new round)
  await openLeague(pg);
  ok(await pg.locator("[data-testid=lg9-resume]").count() === 1 && /In progress/.test(await pg.locator("[data-testid=lg9-card-state]").innerText()), "overview: started -> In progress + Resume My Round");
  await shot(pg, "overview_inprogress", ["coastal"]);
  await pg.locator("[data-testid=lg9-resume]").click(); await pg.waitForURL(new RegExp(`#/r/${code}`), { timeout: 10000 });
  ok(Object.keys((await api(`/api/league/${L.code}/state`, null, A)).starts?.[W5.id] || {}).length === 2, "resume: same round, nothing new created (2 seats: Amy + Cy)");

  // ---- 5. partner's phone ----
  const { ctx: cyCtx, pg: cpg } = await ctxFor(390, 844, [cy]);
  await openLeague(cpg);
  const cyCard = (await cpg.locator("[data-testid=lg9-card-state]").innerText()).replace(/\s+/g, " ");
  ok(/started by Amy Day/.test(cyCard) && await cpg.locator("[data-testid=lg9-resume]").count() === 1, `partner: sees the round Amy started for the group (${cyCard})`);
  await shot(cpg, "partner_resume", ["coastal"]);
  await cpg.locator("[data-testid=lg9-resume]").click(); await cpg.waitForURL(new RegExp(`#/r/${code}`), { timeout: 10000 });
  ok(await cpg.evaluate((c) => localStorage.getItem(`gs:me:${c}`) === "p2" && !!localStorage.getItem(`gs:sk:${c}:p2`) && !localStorage.getItem(`gs:admin:${c}`), code), "partner: own seat p2 with its own key, no host token");

  // ---- 6. two phones, one golfer, same moment ----
  const b1 = await ctxFor(390, 844, [ben]), b2 = await ctxFor(390, 844, [ben]);
  await Promise.all([openLeague(b1.pg), openLeague(b2.pg)]);
  await Promise.all([b1.pg.locator("[data-testid=lg9-start]").click(), b2.pg.locator("[data-testid=lg9-start]").click()]);
  await Promise.all([b1.pg.waitForURL(/#\/r\//, { timeout: 15000 }), b2.pg.waitForURL(/#\/r\//, { timeout: 15000 })]);
  const c1 = b1.pg.url().split("#/r/")[1], c2 = b2.pg.url().split("#/r/")[1];
  ok(c1 && c1 === c2, `two phones at once: one round (${c1} / ${c2})`);

  // ---- 8. offline ----
  await b2.pg.goto(`${base}/#/`, { waitUntil: "load" }); await sleep(300);
  await b2.ctx.setOffline(true);
  await b2.pg.evaluate(() => { location.hash = ""; }); await sleep(100); await b2.pg.evaluate((c) => { location.hash = `#/leagues/${c}`; }, L.code);
  await b2.pg.waitForSelector("[data-testid=lg9-offline-resume]", { timeout: 15000 }).catch(() => {});
  ok(await b2.pg.locator("[data-testid=lg9-offline-resume]").count() === 1, "offline: the league can't load, but Resume My Round opens the round from this phone");
  await shot(b2.pg, "offline_resume", ["coastal"]);
  await b2.pg.locator("[data-testid=lg9-offline-resume]").click(); await sleep(400);
  ok(b2.pg.url().includes(`#/r/${c1}`), "offline: resumed the same round");
  await b2.ctx.setOffline(false);
  const ev1 = await ctxFor(390, 844, [eve], { id: eveA.id, secret: eveA.secret, name: "Eve Lane" }); await openLeague(ev1.pg); // P10-D: signed in as Eve
  await ev1.ctx.setOffline(true);
  await ev1.pg.locator("[data-testid=lg9-start]").click(); await sleep(600);
  ok(/You're offline/.test(await ev1.pg.locator("[role=alert]").first().innerText().catch(() => "")) && !ev1.pg.url().includes("#/r/"), "offline start: explains that starting needs a connection once (nothing half-created)");
  await shot(ev1.pg, "offline_start", ["coastal"]);
  await ev1.ctx.setOffline(false);

  // ---- 7. play, submit, standings, History, Stats ----
  const s = await sock(code, "p1", seat.sk);
  for (let h = 1; h <= 18; h++) { s.send({ type: "score", playerId: "p1", hole: h, strokes: PARS[h - 1] }); s.send({ type: "score", playerId: "p2", hole: h, strokes: PARS[h - 1] + 1 }); s.send({ type: "score", playerId: "p3", hole: h, strokes: PARS[h - 1] + 2 }); }
  await until(() => api(`/api/round/${code}`), (r) => cnt(r.state || r) >= 54); s.ws.close();
  await pg.goto(`${base}/#/r/${code}`, { waitUntil: "load" }); await sleep(1500); // the phone sees the finished card
  await openLeague(pg);
  ok(/Card complete/.test(await pg.locator("[data-testid=lg9-card-state]").innerText()) && await pg.locator("[data-testid=lg9-submit]").count() === 1, "finish: Card complete -> Submit my card");
  await shot(pg, "overview_ready", ["coastal", "apex"]);
  tap.n = 0;
  await T(pg.locator("[data-testid=lg9-submit]")); await pg.waitForURL(new RegExp(`#/r/${code}`));
  const sheet = pg.locator(".sheet", { hasText: "Submit to Wanaki League" }); await sheet.waitFor({ timeout: 10000 });
  ok(await sheet.locator(".sharebig").count() === 1 && /Wanaki League/.test(await sheet.locator(".sharebig").innerText()), "submit: the round's sheet offers ONLY its league (not the other league on this phone)");
  await sleep(800); await shot(pg, "submit_sheet", ["coastal"]);
  await T(sheet.locator(".sharebig", { hasText: "Wanaki League" }));
  await until(async () => (await sheet.innerText().catch(() => "")), (t) => /Submitted|Not filed|Couldn't/.test(t), 200);
  const msg = await sheet.innerText().catch(() => "submitted");
  ok(/Submitted/.test(msg) || /Submitted/.test(await pg.locator("body").innerText()), `submit: filed (${msg.replace(/\s+/g, " ").slice(0, 160)})`);
  metrics.tapsToSubmit = tap.n;
  await sleep(2800);
  await openLeague(pg);
  const sub = (await pg.locator("[data-testid=lg9-card-state]").innerText()).replace(/\s+/g, " ");
  ok(/Card submitted/.test(sub) && /Gross 72/.test(sub), `submitted: ${sub}`);
  const S = await api(`/api/league/${L.code}/state`, null, A);
  ok(S.events.find((e) => e.id === W5.id).results[amy.memberId]?.assoc?.method === "player-key", "submitted: official through the golfer's own seat key");
  ok(/Card in/.test(await pg.locator("body").innerText()) === false, "no stale partner labels on the overview");
  ok(await pg.locator("[data-testid=lg9-season]").count() === 1 && /T1|1st/.test(await pg.locator("[data-testid=lg9-season]").innerText()), "standings: my season position is shown (1st after a net 60s card)");
  await shot(pg, "overview_submitted", ALL);
  await pg.getByRole("tab", { name: "Standings" }).click(); await sleep(300);
  ok(/Amy Day/.test(await pg.locator(".lgx-board").first().innerText()), "standings tab: Amy in the table");
  await pg.getByRole("tab", { name: "Overview" }).click();
  await pg.goto(`${base}/#/history`, { waitUntil: "load" }); await sleep(1200);
  ok(/Wanaki/.test(await pg.locator("body").innerText()), "History: the league round is listed with the everyday rounds");
  await shot(pg, "history", ["coastal"]);
  await pg.goto(`${base}/#/stats`, { waitUntil: "load" }); await sleep(1200);
  const statsTxt = await pg.locator("body").innerText();
  ok(/round/i.test(statsTxt) && !/Something went wrong/i.test(statsTxt), "Stats: renders with the league round counted among rounds");
  await shot(pg, "stats", ["coastal"]);
  // week page: the same card at the top of the week
  await openLeague(pg); await pg.locator(".lg9-title").first().click(); await sleep(300);
  ok(await pg.locator(".lgx-event [data-testid=lg9-week]").count() === 1, "week page: the golfer's card is at the top of the week");
  await shot(pg, "week_page", ["coastal"]);

  // ---- 9. account switch + closed window ----
  const m1 = await ctxFor(390, 844, [eve], { id: mal.id, secret: mal.secret, name: "Mallory Other" }); // Eve's league spot left on a phone now signed in as Mallory
  await m1.pg.goto(`${base}/#/leagues/${L.code}`, { waitUntil: "load" });
  // P10-D: the spot belongs to Eve's account, so Mallory's session gets NO league data at all (not just a blocked Start)
  ok(await m1.pg.locator("[data-testid=league-account-mismatch]").waitFor({ timeout: 15000 }).then(() => true, () => false) && await m1.pg.locator("[data-testid=lg9-overview], [data-testid=lg9-start], [data-testid=lg9-week]").count() === 0 && await m1.pg.getByRole("button", { name: "Switch account" }).count() === 1, "account switch: told at once; no league data, no Start; Switch account offered");
  await shot(m1.pg, "block_account", ["coastal"]);
  const r6 = await api(`/api/league/${L.code}/start`, { eventId: W5.id }, { "x-league-token": eve.memberToken, ...AH(mal) });
  ok(!r6.ok && r6.error === "account_mismatch", "account switch: the server refuses it too");
  // closed window: last week, a member who didn't play
  const e2 = await ctxFor(390, 844, [eve], { id: eveA.id, secret: eveA.secret, name: "Eve Lane" }); await openLeague(e2.pg); // P10-D: Eve's account-bound spot, signed in as Eve
  await e2.pg.getByRole("tab", { name: "Schedule" }).click(); await e2.pg.locator(".lgx-ev", { hasText: "Week 4" }).click(); await sleep(300);
  const blk = e2.pg.locator("[data-testid=lg9-block]");
  ok(await blk.getAttribute("data-code") === "after" && /has passed/.test(await blk.innerText()) && /Ask your commissioner/.test(await blk.innerText()), "closed window: says the date has passed and who can help");
  await shot(e2.pg, "block_after", ["coastal"]);
  await e2.pg.getByRole("button", { name: "Back to season" }).click(); await e2.pg.getByRole("tab", { name: "Schedule" }).click(); await e2.pg.locator(".lgx-ev", { hasText: "Week 6" }).click(); await sleep(300);
  ok(await e2.pg.locator("[data-testid=lg9-block]").getAttribute("data-code") === "before" && /Play opens/.test(await e2.pg.locator("[data-testid=lg9-block]").innerText()), "upcoming week: says when play opens");
  const z = await ctxFor(390, 844, [dee], { id: mal.id, secret: mal.secret, name: "Mallory Other" });
  await openLeague(z.pg); // Dee has a substitute this week
  ok(/A substitute is playing for you this week/.test(await z.pg.locator("[data-testid=lg9-week]").first().innerText()), "substitute week: the member is told a substitute is playing for them");
  await shot(z.pg, "block_substitute", ["coastal"]);

  // ---- 9b. LGSCHED9: a playing window, makeup play, the event's own game ----
  {
    const L9 = await api("/api/league/create", { name: "Window League", tz: TZ, creatorName: "Sam Commish" }, AH(sam));
    const A9 = { "x-league-admin": L9.adminSecret, "x-league-client": "2", ...AH(sam) };
    const adm9 = (op, b) => api(`/api/league/${L9.code}/admin`, { op, ...b }, A9);
    const s9 = (await adm9("season.save", { season: { name: "Summer", start: addDays(today, -60), end: addDays(today, 60), format: "net", points: [10, 8, 6], participation: 1, dropWorst: 0, flightMode: "none", bands: [{ name: "A", max: null }], subsCount: true,
      play: { makeup: true, advance: false, approval: true, maxAdvanceDays: 0, makeupDays: 14, withholdAdvance: true } } })).seasons?.[0]?.id;
    const e9 = async (name, e) => (await adm9("event.save", { event: { seasonId: s9, holes: 18, name, course: WANAKI, ...e } })).events.find((x) => x.name === name);
    const WIN = await e9("Window week", { date: addDays(today, -1), playMode: "window", windowStart: addDays(today, -1), windowEnd: addDays(today, 3) });
    await e9("Missed week", { date: addDays(today, -6) });
    const rev = (await api(`/api/league/${L9.code}/state`, null, A9)).events.find((x) => x.id === WIN.id).rev;
    await adm9("event.rules", { eventId: WIN.id, gameId: "stableford", ifRev: rev });
    const j = await legacyGuest(L9.code, "Pat Lane", "Window League"); // P10-A2: a legacy (pre-rule) guest member
    const pw = await ctxFor(390, 844, [{ code: L9.code, name: "Window League", memberId: j.memberId, memberToken: j.memberToken }]);
    await pw.pg.goto(`${base}/#/leagues/${L9.code}`, { waitUntil: "load" }); await pw.pg.waitForSelector("[data-testid=lg9-week]", { timeout: 15000 }); await sleep(300);
    const hero = await pw.pg.locator("[data-testid=lg9-week]").first().innerText();
    ok(/Window week/.test(hero) && /This week/i.test(hero) && /Play by/.test(hero) && /Stableford/.test(hero) && await pw.pg.locator("[data-testid=lg9-start]").count() === 1, `window: the hero is the event whose window holds today, its game and 'Play by' (${hero.replace(/\s+/g, " ").slice(0, 160)})`);
    await shot(pw.pg, "window_week", ["coastal"]);
    await pw.pg.getByRole("tab", { name: "Schedule" }).click(); await pw.pg.locator(".lgx-ev", { hasText: "Missed week" }).click(); await sleep(400);
    const mk = await pw.pg.locator("[data-testid=lg9-offdate]").innerText().catch(() => "");
    ok(/makeup round/i.test(mk) && /approves/.test(mk) && await pw.pg.locator("[data-testid=lg9-start]").count() === 1, `makeup: a missed week can still be started as a makeup, and says the commissioner approves it (${mk})`);
    await shot(pw.pg, "makeup_week", ["coastal"]);
    await pw.ctx.close();
  }

  // ---- 10. non-playing commissioner ----
  const cm = await ctxFor(390, 844, [{ code: L.code, name: "Wanaki League", memberId: "", adminSecret: L.adminSecret }], { id: sam.id, secret: sam.secret, name: "Sam Commish" });
  await openLeague(cm.pg);
  ok(await cm.pg.locator("[data-testid=lg9-block]").getAttribute("data-code") === "not_member" && await cm.pg.locator("[data-testid=lg9-join]").count() === 1 && await cm.pg.locator("[data-testid=lg9-tools]").count() === 1, "commissioner (not playing): no Start; 'Add me to the roster'; commissioner tools at the end");
  { // WSF: a golfer whose card is in is no longer listed as "on the course"; only rounds still being played are
    const S9 = await api(`/api/league/${L.code}/state`, null, A); const cur9 = S9.events.find((e) => e.id === W5.id);
    // The fixture at this point: Amy's card is official; Ben Ross started his own round and has not filed. So the
    // line names Ben Ross and nobody else. (Exact text: the expectation is not worked out from the server's answer.)
    const line = (await cm.pg.locator("[data-testid=lg9-tools] p.lg9-quiet").filter({ hasText: "On the course" }).allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim()).join(" | ");
    ok(!!cur9.results[amy.memberId], "the fixture: Amy Day's card for this week is official");
    ok(line === "On the course this week: Ben Ross", `commissioner: the golfer still playing is listed, and Amy, whose card is in, is not (${line})`);
  }
  await shot(cm.pg, "commish_notplaying", ["coastal", "apex"]);
  await cm.pg.locator("[data-testid=lg9-join]").click();
  await cm.pg.waitForSelector("[data-testid=lg9-start]", { timeout: 10000 }).catch(() => {});
  ok(await cm.pg.locator("[data-testid=lg9-start]").count() === 1, "commissioner joins the roster -> Start My Round appears");
  // 320 and 1280
  const n320 = await ctxFor(320, 700, [eve], { id: eveA.id, secret: eveA.secret, name: "Eve Lane" }); await openLeague(n320.pg); await shot(n320.pg, "overview_start", ["coastal"]);
  const sw = await n320.pg.evaluate(() => document.documentElement.scrollWidth); ok(sw <= 320, `320: no horizontal overflow (${sw})`);
  const d1280 = await ctxFor(1280, 860, [amy], { id: amyA.id, secret: amyA.secret, name: "Amy Day" }); await openLeague(d1280.pg); await shot(d1280.pg, "overview_submitted", ["coastal", "apex"]);
  ok(await d1280.pg.locator(".lg9-grid").count() === 1, "1280: two-column Overview");
  const c1280 = await ctxFor(1280, 860, [{ code: L.code, name: "Wanaki League", memberId: "", adminSecret: L.adminSecret }], { id: sam.id, secret: sam.secret, name: "Sam Commish" }); await openLeague(c1280.pg); await shot(c1280.pg, "commish_overview", ["coastal"]);
  // touch targets on the Overview
  const small = await n320.pg.evaluate(() => [...document.querySelectorAll("[data-testid=lg9-overview] button, [data-testid=lg9-overview] a")].filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.height < 44; }).map((b) => b.textContent.trim().slice(0, 30)));
  ok(small.length === 0, `touch targets >= 44 px on the Overview (${small.join(" | ")})`);
} catch (e) { FAIL++; console.log("  FAIL: exception", e?.stack || e); }

ok(errs.length === 0, `no page errors (${errs.slice(0, 3).join(" | ")})`);
console.log("metrics", JSON.stringify(metrics));
if (SHOT) writeFileSync(join(EVID, "metrics.json"), JSON.stringify({ ...metrics, at: new Date().toISOString() }, null, 2));
await browser.close(); server.close(); await mf.dispose();
console.log(`${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
