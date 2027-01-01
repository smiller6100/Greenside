// Stage A.2f — F6 (+ WS-H): automated accessibility (a11y) audit with axe-core (WCAG 2.0/2.1 A + AA) against the
// real built SPA + worker. Reports violations by impact; "material" = serious or critical (fails the run).
//   Section 1 — registration + scoring-pass interfaces (A.2f F6, Coastal).
//   Section 2 — WS-H key screens in every appearance (DESIGN9: Coastal, Apex, Apex low-power): home, hole view, scorecard, Cup hub, tournament,
//               league, stats, history, settings (Profile).
//   Section 3 — WS-H focus restoration after dialogs/editors (nav drawer, score editor, Cup invite sheet,
//               Stats index editor, History round review).
// axe-core is a devDependency (npm i) — resolved from greenside/node_modules (falls back to the legacy
// /tmp/qrtools copy). Build dist + worker_bundle first:
//   npx vite build  &&  npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node a2f_a11y.mjs
import { seedCourse } from "./worker/_seed.mjs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
// STATS-CI: playwright (pinned devDependency) and ws resolve from greenside/node_modules on CI; the sandbox's
// /opt/npm-tools copies are the fallback.
const reqOr = (pkg, legacy) => { try { return require(pkg); } catch { return require(legacy); } };
const { chromium } = reqOr("playwright", "/opt/npm-tools/node_modules/playwright/index.js");
const { WebSocketServer } = reqOr("ws", "/opt/npm-tools/node_modules/ws/index.js");
const axePath = (() => { try { return require.resolve("axe-core/axe.min.js"); } catch { return "/tmp/qrtools/node_modules/axe-core/axe.min.js"; } })();
const axeSource = require("fs").readFileSync(axePath, "utf8");
import { CADDIE_ROUND, openCaddie } from "./ux/prem_personal_states.mjs";
import { openSimP14 } from "./worker/fixtures/sim_open_p14.mjs";
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http"; import { readFileSync, existsSync } from "node:fs"; import { extname, join } from "node:path";

let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "k" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return { _t: t }; } };
const rnd = (n) => Buffer.from(crypto.getRandomValues(new Uint8Array(n))).toString("hex");
const api = (p, h, b) => mf.dispatchFetch("http://localhost" + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.9", ...(h || {}) }, body: JSON.stringify(b || {}) });
const apiGet = (p, h) => mf.dispatchFetch("http://localhost" + p, { headers: { "cf-connecting-ip": "203.0.113.9", ...(h || {}) } });
const DIST = process.cwd() + "/dist";
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
const server = createServer(async (req, res) => {
  const u = req.url || "/";
  if (u.startsWith("/api/")) { const ch = []; for await (const c of req) ch.push(c); const r = await mf.dispatchFetch("http://localhost" + u, { method: req.method, headers: { ...req.headers, "cf-connecting-ip": "203.0.113.5" }, body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(ch) }); res.writeHead(r.status, { "content-type": r.headers.get("content-type") || "application/json" }); res.end(Buffer.from(await r.arrayBuffer())); return; }
  let p = u.split("?")[0]; if (p === "/" || !existsSync(join(DIST, p))) p = "/index.html";
  res.writeHead(200, { "content-type": types[extname(join(DIST, p))] || "application/octet-stream" }); res.end(readFileSync(join(DIST, p)));
});
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => { wss.handleUpgrade(req, socket, head, async (client) => { const early = []; let mws = null; client.on("message", (d) => { const t = typeof d === "string" ? d : d.toString(); if (mws) { try { mws.send(t); } catch {} } else early.push(t); }); try { const r = await mf.dispatchFetch("http://localhost" + req.url, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": "203.0.113.5" } }); mws = r.webSocket; if (!mws) { client.close(); return; } mws.accept(); mws.addEventListener("message", (e) => { try { client.send(e.data); } catch {} }); mws.addEventListener("close", () => { try { client.close(); } catch {} }); for (const t of early.splice(0)) { try { mws.send(t); } catch {} } client.on("close", () => { try { mws.close(); } catch {} }); } catch { try { client.close(); } catch {} } }); });
await new Promise((r) => server.listen(0, r)); const ORIGIN = `http://localhost:${server.address().port}`;

// ---- seed a small outing with registration + a scoring pass ----
const owner = await J(await mf.dispatchFetch("http://localhost/api/account/create", { method: "POST", body: JSON.stringify({ name: "Dale Morgan" }) }));
const A = { "x-account-id": owner.accountId, "x-account-secret": owner.secret };
const org = (await J(await api("/api/org/create", A, { name: "Pinecrest National" }))).orgId;
const code = (await J(await api(`/api/org/${org}/outing`, A, { name: "Member-Guest Invitational", courseName: "Pinecrest National GC", lat: 43.06, lng: -88.1 }))).code;
await api(`/api/org/${org}/outing/${code}/schedule`, A, { startsAt: Date.now() + 86400000 * 12, tz: "America/Chicago" });
const link = (await J(await api(`/api/org/${org}/outing/${code}/registration`, A, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 100, waitlist: true, collectEmail: "optional" } }))).regLinkId;
const pub = (await J(await api("/api/reg/resolve", {}, { regLinkId: link }))).event.pub;
const selfMgmt = rnd(24);
await api("/api/reg/signup", {}, { regLinkId: link, idemKey: rnd(16), mgmtSecret: selfMgmt, kind: "individual", golfers: [{ name: "Robin Vale", email: "robin@example.com" }] });
for (let i = 0; i < 6; i++) await api("/api/reg/signup", {}, { regLinkId: link, idemKey: rnd(16), mgmtSecret: rnd(24), kind: "individual", golfers: [{ name: "Guest " + i }] });
const roster = await J(await apiGet(`/api/org/${org}/outing/${code}/registrations?status=registered&limit=50`, A));
const g0 = roster.registrations[0].golfers[0].id;
const asg = await J(await api(`/api/org/${org}/outing/${code}/scoring/assign`, A, { golferId: g0, group: "1" }));
const cards = (await J(await api(`/api/org/${org}/outing/${code}/scoring/claim-cards`, A, {}))).cards;
const claimCard = cards.find((c) => c.golferId === g0);
const claimHash = `#/claim/${org}/${pub}/${claimCard.golferId}~${claimCard.secret}`;

// ---- a11y run ----
const browser = await chromium.launch();
const MATERIAL = new Set(["serious", "critical"]);
const allMaterial = [];
const NOMAP = (ctx) => ctx.route(/\/api\/(holemap|weather|geocode)/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"available":false,"ok":false}' }));
async function audit(name, hash, { w = 390, h = 844, wait = 1200, before, init = {}, acct = null, appearance = "coastal", expect = null } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: appearance === "system" ? "dark" : "light" });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps/, (r) => r.abort());
  await NOMAP(ctx);
  const page = await ctx.newPage();
  const a = acct || { id: owner.accountId, secret: owner.secret, name: "Dale Morgan" };
  await page.addInitScript(([a, ap, init]) => { try { if (sessionStorage.getItem("__init")) return; sessionStorage.setItem("__init", "1"); localStorage.setItem("gs:account", JSON.stringify(a)); if (ap !== "coastal") localStorage.setItem("gs:appearance", ap); for (const [k, v] of Object.entries(init)) localStorage.setItem(k, v); } catch (e) { /* */ } }, [a, appearance, init]);
  try {
    await page.goto(ORIGIN + hash, { waitUntil: "load" }); await page.waitForTimeout(wait);
    if (before) await before(page);
    // STATS-CI: a scripted screen must actually be reached, or the audit would silently scan the wrong page.
    if (expect) { const n = await page.locator(expect.sel, expect.text ? { hasText: expect.text } : {}).count(); ok(n > 0, `reached ${name} (${expect.sel}${expect.text ? " ~ " + expect.text : ""})`); }
    if (process.env.A11Y_SHOTS) await page.screenshot({ path: `${process.env.A11Y_SHOTS}/${name.replace(/[^a-z0-9]+/gi, "_")}.png`, fullPage: true }).catch(() => {});
    await page.addScriptTag({ content: axeSource });
    const results = await page.evaluate(async () => await window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] }));
    const material = results.violations.filter((v) => MATERIAL.has(v.impact));
    const minor = results.violations.filter((v) => !MATERIAL.has(v.impact)); if(minor.length) console.log("    minor:", minor.map(v=>`${v.id}(${v.impact})`).join(", "));
    for (const v of material) allMaterial.push({ screen: name, id: v.id, impact: v.impact, help: v.help, n: v.nodes.length, sample: v.nodes.slice(0, 3).map((n) => n.target.join(" ") + " :: " + (n.failureSummary || "").split("\n").slice(1, 2).join("")) });
    console.log(`  [a11y] ${name.padEnd(40)} material(serious/critical)=${material.length}  minor=${minor.length}` + (material.length ? "  -> " + material.map((v) => `${v.id}(${v.impact},${v.nodes.length})`).join(", ") : ""));
    ok(material.length === 0, `a11y: no material (serious/critical) violations on ${name}`);
  } catch (e) { console.log("  a11y error", name, e.message.slice(0, 100)); ok(false, `a11y ran on ${name}`); }
  finally { await ctx.close(); }
}

const detail = `#/org/outing/${org}/${code}`;
await audit("public signup", `#/signup/${encodeURIComponent(link)}`);
await audit("self-management", `#/manage/${org}/${pub}~${selfMgmt}`, { wait: 1400 });
await audit("public scoring-pass redeem", claimHash, { wait: 1600 });
await audit("public group check-in", `#/gci/${org}/${pub}/1`, { wait: 1500 });
await audit("staff registration roster", detail, { w: 1280, h: 1000, wait: 1500 });
await audit("scoring assignment panel", detail, { w: 1280, h: 1000, wait: 1500 });
await audit("printable scoring passes", detail, { w: 1280, h: 1000, wait: 1500, before: async (page) => {
  try { await page.locator("#od-groups").scrollIntoViewIfNeeded({ timeout: 3000 }); const btn = page.getByRole("button", { name: "Print scoring passes" }); await btn.waitFor({ state: "visible", timeout: 5000 }); await btn.click(); await page.locator(".sa-print-overlay").waitFor({ state: "visible", timeout: 5000 }); await page.waitForTimeout(800); } catch (e) { /* */ }
} });


// ==== Section 2 — WS-H key screens × three appearances =================================================
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const post = async (p, a, b) => J(await api(p, a ? { "x-account-id": a.accountId, "x-account-secret": a.secret } : {}, b));
const signup = async (u, n) => J(await mf.dispatchFetch("http://localhost/api/account/signup", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100." + (10 + u.length) }, body: JSON.stringify({ username: u, password: "secret123", name: n }) }));
const SAM = await signup("a11ysam", "Sam Miller"), ALEX = await signup("a11yalex", "Alex Reed"), BO = await signup("a11ybo", "Bo Larsen"), CY = await signup("a11ycy", "Cy Moreau");
const SAMA = { id: SAM.accountId, secret: SAM.secret, name: "Sam Miller", username: "a11ysam" };
const PARS = [4, 5, 4, 3, 4, 4, 5, 4, 4, 4, 5, 4, 3, 4, 4, 5, 4, 4];
const card = PARS.map((par, i) => ({ num: i + 1, par, yards: par === 3 ? 170 : 380, si: i + 1 }));
// everyday round (real GolfRound DO): Sam scoring p1, a few holes in.
await seedCourse(mf, { name: "Pinecrest National GC", where: "Hartland, WI", lat: 43.06, lng: -88.1, holes: card }); // the course the admin screens open
const made = await post("/api/round", null, { name: "Saturday Round", courseName: "Pinecrest National GC", lat: 43.06, lng: -88.1, teeName: "White", players: [{ id: "p1", name: "Sam Miller", hcp: 10 }, { id: "p2", name: "Alex Reed", hcp: 14 }], course: card, formats: { net: true } });
const RCODE = made.code;
const roundInit = { [`gs:me:${RCODE}`]: "p1", [`gs:claimed:${RCODE}`]: "1", [`gs:creator:${RCODE}`]: "1", [`gs:admin:${RCODE}`]: made.adminToken };
// tournament (Organization -> tournament)
const ORG2 = (await post("/api/org/create", SAM, { name: "Riverside Golf Club" })).orgId;
const TC = (await post(`/api/org/${ORG2}/tournament`, SAM, { cfg: { name: "Riverside Open", startsAt: Date.now() + 2 * 3600000, tz: "America/Chicago" } })).code;
const tadmin = (b) => post(`/api/org/${ORG2}/tournament/${TC}/admin`, SAM, b);
await tadmin({ action: "config", patch: { course: { id: "pin1", name: "Pinecrest National GC", where: "WI", teeName: "White", layout: "18", holeNums: card.map((h) => h.num), pars: PARS, si: card.map((h) => h.si), yards: card.map((h) => h.yards), rating: 72, slope: 125, lat: 43.06, lng: -88.1 }, capacity: 8, groupSize: 2 } });
await tadmin({ action: "publish" });
for (const [a, n, idx] of [[SAM, "Sam Miller", 10], [ALEX, "Alex Reed", 14], [BO, "Bo Larsen", 4], [CY, "Cy Moreau", 8]]) await post(`/api/tournament/${TC}/register`, a, { name: n, hcpIndex: idx });
// Ryder Cup (real CupEvent DO) with Sam's ACCOUNT seat + admin token on this device
const cup = await post("/api/cup/create", SAM, // P10-A: Cups are created by a signed-in account (Sam, signed in on this device)
  { name: "Club Cup", method: "low", teams: { A: { name: "Team USA", color: "#15392a" }, B: { name: "Europe", color: "#1e5fa8" } }, course: { name: "Pinecrest National GC", where: "", holes: card } });
{
  const r = await mf.dispatchFetch(`http://localhost/api/cup/${cup.code}`, { headers: { Upgrade: "websocket" } }); const ws = r.webSocket; ws.accept();
  const A = (o) => ws.send(JSON.stringify({ ...o, token: cup.adminToken }));
  A({ type: "meta", statsOn: true });
  A({ type: "rosterAdd", reqId: "seed", players: [{ name: "Sam Miller", acctId: SAM.accountId, hcp: 10, team: "A" }, { name: "Alex Reed", hcp: 14, team: "A" }, { name: "Bo Larsen", hcp: 4, team: "B" }, { name: "Cy Moreau", hcp: 8, team: "B" }] });
  await sleep(300); A({ type: "sessionAdd", name: "Sunday Singles", format: "singles" }); await sleep(200);
  const st = await J(await mf.dispatchFetch(`http://localhost/api/cup/${cup.code}`));
  const id = (f) => st.roster.find((p) => p.name.startsWith(f)).id;
  A({ type: "matchAdd", sessionId: st.sessions[0].id, sideA: ["acct_" + SAM.accountId], sideB: [id("Bo")] }); await sleep(300); ws.close();
}
const cupInit = { [`gs:cup:${cup.code}:token`]: cup.adminToken, "gs:cups": JSON.stringify([{ code: cup.code, name: "Club Cup", ts: Date.now() }]) };
// league (real League DO) with an admin secret on this device
const iso = (d) => d.toISOString().slice(0, 10);
const lg = await J(await api("/api/league/create", { "x-account-id": SAM.accountId, "x-account-secret": SAM.secret }, // P10-A: Sam creates (and commissions) the league
  { name: "Tuesday League", tz: "America/Chicago" }));
const LA = { "x-league-admin": lg.adminSecret, "x-account-id": SAM.accountId, "x-account-secret": SAM.secret };
await J(await api(`/api/league/${lg.code}/admin`, LA, { op: "season.save", season: { name: "Summer 2026", start: iso(new Date(Date.now() - 30 * 86400000)), end: iso(new Date(Date.now() + 60 * 86400000)), format: "match", matchPoints: { hole: 1, match: 2 }, flightMode: "none", points: [10], participation: 0, dropWorst: 0 } }));
for (const [n, h] of [["Sam Miller", 10], ["Bo Larsen", 4]]) await J(await api(`/api/league/${lg.code}/admin`, LA, { op: "member.save", member: { name: n, hcp: h } }));
const leagueInit = { "gs:leagues": JSON.stringify([{ code: lg.code, name: "Tuesday League", memberId: "", adminSecret: lg.adminSecret }]) };
// personal history for Stats/History (incl. fairway results + a tournament title)
const DAY = 86400000, now = Date.now(), c9 = card.slice(0, 9);
const sc9 = (a) => Object.fromEntries(a.map((v, i) => [i + 1, v]));
const fw = { 1: { fir: true, putts: 2 }, 2: { fir: false, fwMiss: "L", putts: 2 }, 3: { fir: false, putts: 2 }, 5: { fir: false, fwMiss: "R", putts: 1 }, 6: { fir: true, putts: 2 } };
const hist = [
  { code: "H1", me: "p1", courseName: "Pinecrest National GC", name: "Pinecrest", course: c9, scores: { p1: sc9([4, 5, 5, 3, 4, 5, 5, 4, 4]) }, stats: { p1: fw }, source: "casual", env: "prod", eventId: "-", endedAt: now - 3 * DAY, savedAt: now - 3 * DAY },
  { code: "H2", me: "p1", courseName: "Cedar Ridge", name: "Riverside Club Championship", tournament: { name: "Riverside Club Championship", rounds: 1, round: 1 }, course: c9, scores: { p1: sc9([4, 5, 4, 3, 5, 4, 5, 4, 4]) }, stats: { p1: fw }, source: "tournament", env: "prod", eventId: "T", rev: now - DAY, lifecycle: "finalized", endedAt: now - DAY },
  { code: "H3", me: "p1", courseName: "Blackwolf Run", name: "Blackwolf", course: c9, scores: { p1: sc9([5, 6, 5, 4, 5, 5, 6, 5, 5]) }, stats: { p1: fw }, source: "import", teamMode: "individual", env: "prod", eventId: "-", endedAt: now - 30 * DAY, savedAt: now - 30 * DAY },
];
const histInit = { "gs:rounds": JSON.stringify(hist) };
const openRound = (tab) => async (page) => {
  // P16 B-2: Hole and Scorecard are destinations of the round, Net, Gross and Games its Scorecard's sections. A click that finds nothing fails `expect`.
  await page.locator(".oc-nav button", { hasText: tab === "hole" ? "Hole" : "Scorecard" }).click({ timeout: 6000 }).catch(() => {}); await page.waitForTimeout(700);
  if (!["hole", "card"].includes(tab)) { await page.locator(`.oc-seg [data-sec=${tab}]`).click({ timeout: 4000 }).catch(() => {}); await page.waitForTimeout(500); }
};
const KEY = [
  ["home", "#/", { init: histInit }],
  ["hole view (everyday)", `#/r/${RCODE}`, { init: roundInit, wait: 1500, before: openRound("hole"), expect: { sel: ".oc-nav button.on", text: "Hole" } }],
  ["scorecard (full card)", `#/r/${RCODE}`, { init: roundInit, wait: 1500, before: openRound("card"), expect: { sel: ".oc-nav button.on", text: "Scorecard" } }],
  ["scorecard, net standing", `#/r/${RCODE}`, { init: roundInit, wait: 1500, before: openRound("net"), expect: { sel: '.oc-seg [data-sec=net][aria-pressed="true"]' } }],
  ["Cup hub", `#/cup/${cup.code}`, { init: cupInit, wait: 1800 }],
  ["tournament hub", `#/t/${TC}`, { wait: 1500 }],
  ["league", `#/leagues/${lg.code}`, { init: leagueInit, wait: 1500 }],
  ["stats", "#/stats", { init: histInit, wait: 1400 }],
  ["history", "#/history", { init: histInit }],
  ["settings (profile)", "#/profile", { wait: 1400 }],
];
// STATS-CI — Package 7 coverage: Stats (filtered + no-match), Cup (You tab, match view), Leagues (list + league),
// Tournament (list + organizer hub), Course Management (overview, outings, reports, staff) and History (round
// review), each in all three appearances (the WS-H screens above stay as they were).
const clickText = (sel, text, ms = 500) => async (page) => { await page.locator(sel, { hasText: text }).first().click({ timeout: 4000 }).catch(() => {}); await page.waitForTimeout(ms); };
const cmSection = (label, part) => async (page) => { await page.locator(".cm-side .cm-nav button", { hasText: label }).first().click({ timeout: 4000 }).catch(() => {}); await page.waitForTimeout(700); if (part) { await page.locator(".cc-switch button", { hasText: part }).first().click({ timeout: 4000 }); await page.waitForTimeout(500); } };
// Course Data Admin, signed in: a section, and there the first course at one of its three tabs.
const cdaIn = (section, tab) => async (page) => { await page.locator(".admin-pw").first().fill("k"); await page.getByRole("button", { name: "Log in" }).click(); await page.waitForTimeout(1200);
  if (section) { await page.locator(".cda-nav button", { hasText: section }).click(); await page.waitForTimeout(900); }
  if (tab) { await page.locator(".cda-row").first().click(); await page.getByRole("tab", { name: tab }).click(); await page.waitForTimeout(1500); } };
KEY.push(
  ["stats (filtered: tournament)", "#/stats", { init: histInit, wait: 1400, before: async (page) => { await page.getByLabel("Format").selectOption("tournament").catch(() => {}); await page.waitForTimeout(300); }, expect: { sel: ".st-fw-tend", text: "Most common miss appears" } }],
  ["stats (no-match state)", "#/stats", { init: histInit, wait: 1400, before: async (page) => { await page.getByLabel("Format").selectOption("tournament").catch(() => {}); await page.getByLabel("Course").selectOption("Blackwolf Run").catch(() => {}); await page.waitForTimeout(300); }, expect: { sel: ".st-nomatch" } }],
  ["Cup hub (You tab)", `#/cup/${cup.code}`, { init: cupInit, wait: 1800, before: clickText(".cuph-tabs button", "You"), expect: { sel: ".cuph-you" } }],
  ["Cup match view", `#/cup/${cup.code}`, { init: cupInit, wait: 1800, before: async (page) => { await page.locator("[data-testid^='cupmatch-']").first().click({ timeout: 4000 }).catch(() => {}); await page.waitForTimeout(900); }, expect: { sel: ".oc-nav button.on" } }],
  ["Cup match scorecard", `#/cup/${cup.code}`, { init: cupInit, wait: 1800, before: async (page) => { await page.locator("[data-testid^='cupmatch-']").first().click({ timeout: 4000 }).catch(() => {}); await page.locator(".oc-nav button", { hasText: "Scorecard" }).click({ timeout: 4000 }).catch(() => {}); await page.waitForTimeout(700); }, expect: { sel: ".oc-seg [aria-pressed='true']", text: "Scorecard" } }],
  ["Cup match games", `#/cup/${cup.code}`, { init: cupInit, wait: 1800, before: async (page) => { await page.locator("[data-testid^='cupmatch-']").first().click({ timeout: 4000 }).catch(() => {}); await page.locator(".oc-nav button", { hasText: "Scorecard" }).click({ timeout: 4000 }).catch(() => {}); await page.locator(".oc-seg [data-sec=games]").click({ timeout: 4000 }).catch(() => {}); await page.waitForTimeout(700); }, expect: { sel: ".oc-seg [aria-pressed='true']", text: "Games" } }],
  ["leagues (list)", "#/leagues", { init: leagueInit, wait: 1500 }],
  ["tournaments (list)", "#/tournaments", { wait: 1500 }],
  ["course management (overview)", "#/org", { wait: 1800, expect: { sel: ".cm-top h1", text: "Overview" } }],
  ["course management (outings) 1280", "#/org", { w: 1280, h: 900, wait: 1800, before: cmSection("Events", "Outings"), expect: { sel: ".cm-top h1", text: "Outings" } }],
  ["course management (live course) 1280", "#/org", { w: 1280, h: 900, wait: 1800, before: cmSection("Live Course"), expect: { sel: ".cm-top h1", text: "Live Course" } }],
  ["course management (course setup) 1280", "#/org", { w: 1280, h: 900, wait: 1800, before: cmSection("Course Setup"), expect: { sel: ".cm-top h1", text: "Course Setup" } }],
  ["course management (intelligence) 1280", "#/org", { w: 1280, h: 900, wait: 1800, before: cmSection("Intelligence"), expect: { sel: ".cm-top h1", text: "Intelligence" } }],
  ["course management (management) 1280", "#/org", { w: 1280, h: 900, wait: 1800, before: cmSection("Management"), expect: { sel: ".cm-top h1", text: "Staff" } }],
  ["history (round review)", "#/history", { init: histInit, wait: 1300, before: async (page) => { await page.locator(".hist-open").first().click({ timeout: 4000 }).catch(() => {}); await page.waitForTimeout(700); }, expect: { sel: ".rd-title" } }],  // P12 — the new History actions and the full-screen Course Data Admin workspace
  ["history (delete confirmation)", "#/history", { init: histInit, wait: 1300, before: async (page) => { await page.locator(".hist-act").last().click({ timeout: 4000 }).catch(() => {}); await page.waitForTimeout(500); }, expect: { sel: '[data-testid="m9-ask-confirm"]' } }],
  ["Course Data Admin (sign in)", "#/admin", { wait: 1200, expect: { sel: ".cda-authcard" } }],
  ["Course Data Admin (find a course)", "#/admin", { wait: 1200, before: cdaIn(), expect: { sel: '[data-testid="cda-find"]' } }],
  ["Course Data Admin (course database)", "#/admin", { wait: 1200, before: cdaIn("Database"), expect: { sel: ".cda-search" } }],
  ["Course Data Admin (review)", "#/admin", { wait: 1200, before: cdaIn("Review"), expect: { sel: ".cda-nav button.on", text: "Review" } }],
  ["Course Data Admin (statewide)", "#/admin", { wait: 1200, before: cdaIn("Statewide"), expect: { sel: ".cda-nav button.on", text: "Statewide" } }],
  ["Course Data Admin (course overview)", "#/admin", { wait: 1200, before: cdaIn("Database", "Overview"), expect: { sel: '[data-testid="cws-overview"]' } }],
  ["Course Data Admin (course scorecard)", "#/admin", { wait: 1200, before: cdaIn("Database", "Scorecard"), expect: { sel: ".sce, [data-testid='card-file'], .cqa" } }],
  ["Course Data Admin (course map) 1280", "#/admin", { w: 1280, h: 900, wait: 1200, before: cdaIn("Course Database", "Map"), expect: { sel: '[data-testid="map-workspace"]' } }],
);
// Package 13 — planned rounds and their invitation sheet, an invitation's landing page, simulator entry, Friends with a
// request waiting, the live club dashboard's events, and the Smart Caddie with its reasons.
{
  const day = (n) => { const d = new Date(Date.now() + n * 86400000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  await post("/api/friends/request", ALEX, { username: "a11ysam" });
  const plan = (await post("/api/play", SAM, { holes: 18, date: day(5), time: "08:30", people: [{ name: "Cal" }] })).plan;
  const inv = await post("/api/invite", ALEX, { to: `#/r/${RCODE}`, key: "A".repeat(20) });
  const simOpen = openSimP14({ code: "sim_a11y01", name: "Alder Creek", player: "Alex", at: Date.now(), acct: ALEX.id, scores: { 1: 5, 2: 4 } });
  const cad = await post("/api/round", SAM, CADDIE_ROUND("Sam Miller"));
  const cadInit = { [`gs:me:${cad.code}`]: "p1", [`gs:claimed:${cad.code}`]: "1", [`gs:creator:${cad.code}`]: "1", [`gs:admin:${cad.code}`]: cad.adminToken };
  const t = (id) => `[data-testid="${id}"]`, tap = (id) => async (page) => { await page.locator(t(id)).first().click({ timeout: 4000 }); await page.waitForTimeout(700); };
  KEY.push(
    ["invite to play (form)", "#/play/new", { wait: 1400, expect: { sel: t("pl-form") } }],
    ["planned round (organizer)", `#/play/${plan?.id}`, { wait: 1500, expect: { sel: t("pl-invite") } }],
    ["planned round (invite sheet)", `#/play/${plan?.id}`, { wait: 1500, before: tap("pl-invite"), expect: { sel: t("iv-code") } }],
    ["invitation landing", `#/i/${inv.token}`, { wait: 1500, expect: { sel: t("invite-landing") } }],
    ["simulator round (entry)", "#/import/sim", { wait: 1200, before: tap("sim-manual"), expect: { sel: t("sim-review") } }],
    ["add a past round (total only)", "#/import", { wait: 1200, before: async (page) => { await tap("sim-manual")(page); await tap("sim-mode-total")(page); }, expect: { sel: t("sim-gross") } }],
    ["simulator round (being played)", `#/import/sim/${simOpen.code}`, { init: { "gs:rounds": JSON.stringify([simOpen]) }, wait: 1200, expect: { sel: t("sim-live") } }],
    ["friends (request waiting)", "#/friends", { wait: 1400, expect: { sel: t("fr-incoming") } }],
    ["Smart Caddie (hole view)", `#/r/${cad.code}`, { init: cadInit, wait: 900, before: openCaddie(false), expect: { sel: t("caddie-club") } }],
    ["Smart Caddie (reasons)", `#/r/${cad.code}`, { init: cadInit, wait: 900, before: openCaddie(true), expect: { sel: t("caddie-sheet") } }],
  );
}
console.log("\n== WS-H key screens × appearances ==");
for (const appearance of ["coastal", "apex", "lowpower"]) {
  for (const [nm, hash, o] of KEY) await audit(`${nm} [${appearance}]`, hash, { ...o, acct: SAMA, appearance });
}
// desktop spot checks
for (const [nm, hash, o] of KEY.filter(([n]) => ["stats", "history", "Cup hub", "leagues (list)", "tournament hub", "course management (overview)"].includes(n))) { await audit(`${nm} [coastal 1280]`, hash, { ...o, acct: SAMA, w: 1280, h: 900 }); await audit(`${nm} [apex 1280]`, hash, { ...o, acct: SAMA, w: 1280, h: 900, appearance: "apex" }); }

// ==== P16 B-2 — the full-screen hole over its map (the screens above have no hole map), in every way to play ==========
console.log("\n== The course as the screen ==");
{
  const { onCourse } = await import("./ux/p16c_fixture.mjs"), F = await onCourse(), scan = async (pg, name) => {
    await pg.evaluate(() => Promise.all(document.getAnimations().filter((x) => x.effect?.getComputedTiming().endTime !== Infinity).map((x) => x.finished.catch(() => {})))); // a panel still fading in has no colors of its own yet
    await pg.addScriptTag({ content: axeSource }); const v = (await pg.evaluate(async () => (await window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] })).violations)).filter((x) => MATERIAL.has(x.impact));
    for (const x of v) allMaterial.push({ screen: name, id: x.id, impact: x.impact, help: x.help, n: x.nodes.length, sample: x.nodes.slice(0, 3).map((n) => n.target.join(" ")) });
    ok(v.length === 0, `a11y: no material (serious/critical) violations on ${name} (${v.map((x) => x.id).join(", ")})`); };
  for (const [kind, mode] of [["solo", "coastal"], ["group", "coastal"], ["cup", "coastal"], ["outing", "coastal"], ["tournament", "coastal"], ["group", "apex"], ["cup", "apex"]]) {
    const { ctx, pg } = await F.open(kind, { hole: 4, mode }), L = `${kind} on the course [${mode}]`; await F.still(pg); ok(await pg.locator(".glmap-top").isVisible(), `reached ${L}`); await scan(pg, L);
    const cad = pg.locator("[data-testid=caddie-block]"); if (kind !== "tournament") { await cad.click(); await pg.locator("[data-testid=caddie-hazards]").waitFor(); await scan(pg, `${L}, caddie open`); await pg.locator("[data-testid=hazards-map]").click(); await F.sleep(400); await scan(pg, `${L}, hazards on the map`); }
    await ctx.close(); }
  await F.stop();
}

// ==== Section 3 — focus restoration after dialogs/editors =============================================
console.log("\n== WS-H focus restoration ==");
async function focusCheck(name, hash, { init = {}, wait = 1300, open, close = async (p) => p.keyboard.press("Escape"), expect }) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps/, (r) => r.abort()); await NOMAP(ctx);
  const page = await ctx.newPage();
  await page.addInitScript(([a, init]) => { if (sessionStorage.getItem("__init")) return; sessionStorage.setItem("__init", "1"); localStorage.setItem("gs:account", JSON.stringify(a)); for (const [k, v] of Object.entries(init)) localStorage.setItem(k, v); }, [SAMA, init]);
  try {
    await page.goto(ORIGIN + hash, { waitUntil: "load" }); await page.waitForTimeout(wait);
    const trigger = await open(page);                         // returns a locator for the opener
    await page.waitForTimeout(350);
    const inside = await page.evaluate(() => document.activeElement && document.activeElement !== document.body);
    await close(page); await page.waitForTimeout(400);
    const back = await (expect || trigger).evaluate((el) => el === document.activeElement).catch(() => false);
    console.log(`  [focus] ${name.padEnd(34)} focus moved in=${inside}  restored=${back}`);
    ok(inside, `focus moves into ${name} when it opens`);
    ok(back, `focus returns to the opener when ${name} closes`);
  } catch (e) { console.log("  focus error", name, e.message.slice(0, 120)); ok(false, `focus check ran: ${name}`); }
  finally { await ctx.close(); }
}
await focusCheck("home nav drawer", "#/", { init: histInit, open: async (p) => { const t = p.locator(".gs-topbar-btn[aria-label='Menu']"); await t.focus(); await p.keyboard.press("Enter"); return t; } });
await focusCheck("score editor (full card)", `#/r/${RCODE}`, { init: roundInit, wait: 1500, open: async (p) => { await openRound("card")(p); const t = p.locator(".scard-tap").first(); await t.focus(); await p.keyboard.press("Enter"); return t; } });
await focusCheck("Cup invite sheet", `#/cup/${cup.code}`, { init: cupInit, wait: 1800, open: async (p) => { const t = p.locator(".dash-head button[aria-label='Share']").first(); /* [CLEAN8] one Share entry */ await t.focus(); await p.keyboard.press("Enter"); return t; } });
await focusCheck("Stats index editor", "#/stats", { init: histInit, open: async (p) => { const t = p.locator(".st-seed-btn"); await t.focus(); await p.keyboard.press("Enter"); return t; }, expect: null });
await focusCheck("History round review", "#/history", { init: histInit, open: async (p) => { const t = p.locator(".hist-open").first(); await t.focus(); await p.keyboard.press("Enter"); await p.waitForTimeout(300); return t; },
  close: async (p) => { await p.locator(".backbtn").first().click(); } });

console.log(`\nA.2f F6 + WS-H a11y audit: ${pass} passed, ${fail} failed. Material violations total: ${allMaterial.length}`);
if (allMaterial.length) console.log(JSON.stringify(allMaterial, null, 2));
await browser.close(); server.close(); await mf.dispose();
process.exit(fail ? 1 : 0);
