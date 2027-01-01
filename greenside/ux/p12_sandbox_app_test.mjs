// P12 §4 — the searchable GS2 Test Golf Club in the RUNNING app (built SPA + real worker in miniflare).
// Journey (platform owner, phone): Home search "GS2 Test" -> the labeled test course -> tee -> Create round -> the
// round is a test round (server-decided) -> the hole view draws the synthetic hole with no outside map provider ->
// the labeled test-only simulated position gives distances from the tee, mid-hole and near the green.
// An ordinary golfer's search never offers the course.
// Run: npx vite build && (bundles) && node ux/p12_sandbox_app_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { evidenceDir } from "./evidence_dir.mjs";
import { blockProduction } from "./p12_netguard.mjs";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.P12S_PORT), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "p12"); mkdirSync(SHOTS, { recursive: true }); const SHOT = process.env.SHOTS !== "0";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { freePort } from "./free_port.mjs";
const PERSIST = mkdtempSync(join(tmpdir(), "p12sbx-"));
const mk = (extra = {}) => new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", durableObjectsPersist: PERSIST,
  bindings: { COURSE_MGMT: "pilot", ADMIN_KEY: "K", ...extra }, // no network: the map provider "answers" that nothing is drawn at the asked place (so an unmapped hole can be pinned); all else fails
  outboundService: async (req) => /overpass|openstreetmap\.org\/api/.test(req.url) ? (/overpass/.test(req.url) ? Response.json({ elements: [] }) : new Response('<?xml version="1.0"?><osm version="0.6"></osm>', { headers: { "content-type": "text/xml" } })) : new Response("no network in test", { status: 599 }),
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
let mf = mk(); await mf.ready;
const signup = async (u, n) => { const r = await (await mf.dispatchFetch(`http://127.0.0.1:${PORT}/api/account/signup`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: u, password: "secret123", name: n }) })).json(); return { id: r.accountId, secret: r.secret, name: r.name, username: r.username }; };
const OWNER = await signup("p12owner", "Sam"), GOLFER = await signup("p12golfer", "Gail");
await mf.dispose(); mf = mk({ PLATFORM_OWNERS: OWNER.id }); await mf.ready;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const api = (p, b) => mf.dispatchFetch(`http://127.0.0.1:${PORT}${p}`, { method: b ? "POST" : "GET", headers: { "content-type": "application/json" }, body: b ? JSON.stringify(b) : undefined });
const created = [], maps = [];
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
    if (u.pathname.startsWith("/api")) {
      const c = []; for await (const x of req) c.push(x);
      const body = Buffer.concat(c);
      if (u.pathname === "/api/round" && req.method === "POST") { try { created.push(JSON.parse(body.toString())); } catch {} }
      const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : body });
      const buf = Buffer.from(await r.arrayBuffer());
      if (u.pathname === "/api/holemap") { try { maps.push(JSON.parse(buf.toString())); } catch {} }
      res.statusCode = r.status; res.setHeader("content-type", r.headers.get("content-type") || "application/json"); res.end(buf); return;
    }
    let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
    res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p));
  } catch (e) { res.statusCode = 500; res.end(String(e)); }
});
const wss = new WebSocketServer({ noServer: true }); // the round screen's live connection, relayed to the worker
// P12R3 — the relay behaves like the real edge: the worker is asked FIRST; a refused upgrade is a failed handshake in
// the browser (never "opened, then closed"), and a close from the worker reaches the browser with its code.
const upgrades = []; // { url, status } of every socket the app tried to open
const live = new Set(); const liveSocks = (code) => [...live].filter((u) => u.includes(`/api/round/${code}/`)).length;
server.on("upgrade", async (req, socket, head) => {
  let r = null;
  try { r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade" } }); } catch { /* */ }
  const mws = r && r.webSocket; upgrades.push({ url: req.url, status: r ? r.status : 0 });
  if (!mws) { try { socket.write(`HTTP/1.1 ${r ? r.status : 502} Refused\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); socket.destroy(); } catch { /* */ } return; }
  mws.accept(); const early = []; let client = null; const tag = req.url + "#" + upgrades.length; live.add(tag);
  mws.addEventListener("message", (e) => { if (client) { try { client.send(e.data); } catch {} } else early.push(e.data); });
  mws.addEventListener("close", (e) => { live.delete(tag); try { if (client) client.close(e.code >= 3000 && e.code < 5000 ? e.code : 1000, e.reason || ""); else socket.destroy(); } catch {} });
  wss.handleUpgrade(req, socket, head, (c) => {
    client = c; for (const t of early.splice(0)) { try { c.send(t); } catch {} }
    c.on("message", (data) => { try { mws.send(typeof data === "string" ? data : data.toString()); } catch {} });
    c.on("close", () => { live.delete(tag); try { mws.close(); } catch {} });
  });
});
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
let ACCOUNT = OWNER;
const browser = await chromium.launch();
async function newPage(plant = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps/, (r) => r.abort());
  await blockProduction(ctx); // the production site: HTTP and WebSocket (ux/p12_netguard.mjs)
  await ctx.addInitScript((a) => { try { if (sessionStorage.getItem("__s")) return; sessionStorage.setItem("__s", "1"); localStorage.clear(); if (a.acc) localStorage.setItem("gs:account", JSON.stringify(a.acc)); for (const [k, v] of Object.entries(a.plant || {})) localStorage.setItem(k, v); } catch {} }, { acc: ACCOUNT, plant });
  const pg = await ctx.newPage();
  pg.on("pageerror", (e) => console.log("  PAGEERR", String(e).slice(0, 160)));
  await pg.goto(`${base}/#/`, { waitUntil: "load", timeout: 20000 });
  await pg.locator(".cpi .searchbox input").waitFor({ timeout: 10000 });
  return { ctx, pg };
}
const homePick = async (pg, term, name) => {
  await pg.locator(".cpi .searchbox input").fill(term);
  const row = pg.locator(".cpi button.srow", { hasText: name }).first(); await row.waitFor({ timeout: 8000 }); await row.click();
  await pg.locator(".coursecard").waitFor({ timeout: 8000 });
};
const homeTee = async (pg, tee) => {
  if (!(await pg.locator(".cardgrid").count())) await pg.locator("button.addp", { hasText: /Tees and scorecard/ }).click();
  const th = pg.locator("th.cg-rl.tee", { hasText: new RegExp(`^${tee}$`) }).first(); await th.waitFor({ timeout: 5000 }); await th.click();
  await pg.waitForFunction((t) => (document.querySelector(".coursecard .cc-meta")?.textContent || "").includes(t), tee, { timeout: 5000 });
};
async function startRound(pg) {
  const before = created.length;
  await pg.locator("button.primary", { hasText: /Create round/ }).click();
  await pg.waitForFunction(() => /#\/r\//.test(location.hash), null, { timeout: 10000 }).catch(() => {});
  for (let i = 0; i < 50 && created.length === before; i++) await pg.waitForTimeout(100);
  const code = await pg.evaluate(() => (location.hash.match(/#\/r\/([A-Za-z0-9]+)/) || [])[1] || "");
  // P12R §3 — a test-course round answers only with the pass the server gave this tester's device.
  // P12R3 — kept under the signed-in account's id; it works only together with that account's own credentials.
  const pass = code ? await pg.evaluate(([c, a]) => { try { return JSON.parse(localStorage.getItem(`gs:sbx:${a}:${c.toUpperCase()}`) || "null")?.p || null; } catch { return null; } }, [code, ACCOUNT.id]) : null;
  const bare = code ? (await mf.dispatchFetch(`${base}/api/round/${code}`)).status : 0;
  const alone = code ? (await mf.dispatchFetch(`${base}/api/round/${code}?sbx=${pass || ""}`)).status : 0;
  const st = code ? await (await mf.dispatchFetch(`${base}/api/round/${code}`, { headers: { "x-account-id": ACCOUNT.id, "x-account-secret": ACCOUNT.secret, "x-sbx-pass": pass || "" } })).json() : null;
  return { payload: created[created.length - 1], st, code, pass, bare, alone };
}


const goHole = async (pg, n) => { for (let i = 1; i < n; i++) { await pg.getByRole("button", { name: "Next hole" }).click(); await pg.waitForTimeout(120); } await pg.waitForTimeout(500); };
const holeText = (pg) => pg.evaluate(() => document.body.innerText.replace(/\s+/g, " "));
const diagram = async (pg) => { const play = pg.getByRole("button", { name: /^Hole$/ }).last(); await play.waitFor({ timeout: 10000 }).catch(() => {}); await play.click().catch(() => {}); await pg.waitForTimeout(600);
  const sw = pg.getByRole("button", { name: /Diagram/i }).first(); if (await sw.isVisible().catch(() => false)) await sw.click(); };


let OWNER_ROUND = "", OWNER_PASS = "";
const prov = await (await mf.dispatchFetch(`${base}/api/org/test-club`, { method: "POST", headers: { "content-type": "application/json", "x-account-id": OWNER.id, "x-account-secret": OWNER.secret }, body: "{}" })).json();
ok(prov.ok && prov.course?.id, "setup: the platform owner has provisioned the test club and its course");

// 1. an ordinary golfer never sees it
{ ACCOUNT = GOLFER; const { ctx, pg } = await newPage();
  await pg.locator(".cpi .searchbox input").fill("GS2 Test"); await pg.waitForTimeout(1500);
  ok((await pg.locator(".cpi button.srow", { hasText: "GS2 Test Golf Club" }).count()) === 0, "an ordinary golfer's search does not offer the test course");
  await ctx.close(); }

// 2. the platform owner's journey
{ ACCOUNT = OWNER; const { ctx, pg } = await newPage();
  await pg.locator(".cpi .searchbox input").fill("GS2 Test");
  const row = pg.locator(".cpi button.srow", { hasText: "GS2 Test Golf Club" }).first(); await row.waitFor({ timeout: 8000 });
  ok(/Test course/.test(await row.textContent()), `the search result is labeled as the test course ("${(await row.textContent()).trim().slice(0, 90)}")`);
  if (SHOT) await pg.screenshot({ path: join(SHOTS, "sandbox_search_390.png") });
  await row.click(); await pg.locator(".coursecard").waitFor({ timeout: 8000 });
  await homeTee(pg, "White");
  const { payload, st, code: rcode, pass, bare, alone } = await startRound(pg);
  OWNER_ROUND = rcode; OWNER_PASS = pass;
  ok(!!pass && bare === 403 && alone === 403, `the round can be read only with this tester's pass AND account (pass stored under the account: ${!!pass}; a bare read answers ${bare}; the pass without the account ${alone})`);
  // The round's screen can be up before its socket is: wait for the socket, then judge every address it tried.
  const withTicket = () => upgrades.some((u) => u.status === 101 && /[?&]sbt=[0-9a-f]{32}/.test(u.url));
  for (let i = 0; i < 80 && !withTicket(); i++) await pg.waitForTimeout(100);
  const tried = upgrades.map((u) => `${u.status} ${u.url.replace(/([?&]sb[tx]=)[^&]+/g, "$1...")}`).join(" , ") || "no socket tried";
  ok(withTicket(), `the socket opened with a one-time connect ticket (${tried})`);
  ok(!upgrades.some((u) => /[?&]sbx=/.test(u.url)), `the pass is never put in a socket address (${tried})`);
  { const kept = await pg.evaluate(() => Object.keys(localStorage).filter((k) => /sbt|ticket/i.test(k) || (k.startsWith("gs:sbx") && /"t":/.test(localStorage.getItem(k) || ""))));
    ok(kept.length === 0, `no ticket is stored on the device (${kept.join() || "none"})`); }
  ok(st && st.env === "test" && st.courseId === prov.course.id && payload && payload.env !== "test", `the round is a test round by the server's decision, not the client's (state env ${st?.env}; client sent ${payload?.env || "none"})`);
  await diagram(pg);
  const bar = pg.locator('[data-testid="sim-bar"]'); await bar.waitFor({ timeout: 15000 });
  ok(/Test round/.test(await bar.textContent()), "the play screen says this is a test round");
  for (let i = 0; i < 80 && !maps.length; i++) await pg.waitForTimeout(100);
  const served = maps[maps.length - 1];
  ok(served && served.available && served.holes.length === 18 && !served.guidance, "the hole view is served the test course's full hole map");
  const before = await holeText(pg);
  await bar.getByRole("button", { name: "Tee" }).click(); await pg.waitForTimeout(900);
  const atTee = await holeText(pg);
  ok(/simulated position/.test(await bar.textContent()) && atTee !== before, "choosing Tee turns on the labeled simulated position");
  const num = (t) => { const m = t.match(/\bC\s+(\d{1,3})\b/); return m ? Number(m[1]) : null; }; // the centre-of-green distance in the B / C / F panel
  const dTee = num(atTee);
  if (SHOT) await pg.screenshot({ path: join(SHOTS, "sandbox_round_tee_390.png") });
  await bar.getByRole("button", { name: "Green" }).click(); await pg.waitForTimeout(900);
  const atGreen = await holeText(pg); const dGreen = num(atGreen);
  ok(dTee != null && dGreen != null && dTee >= 330 && dTee <= 372 && dGreen < 60 && /From you/.test(atGreen), `distances to the green follow the simulated position: ${dTee} from the tee of the 372-yard dogleg 1st (straight line), ${dGreen} near the green`);
  if (SHOT) await pg.screenshot({ path: join(SHOTS, "sandbox_round_green_390.png") });
  await bar.getByRole("button", { name: "Off" }).click(); await pg.waitForTimeout(400);
  ok(!/simulated position/.test(await bar.textContent()), "Off returns to the device's own position");
  ok(await pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "390: no horizontal overflow on the test round");
  // the device's record of the round is a sandbox record: History and Stats never list it
  await pg.goto(`${base}/#/history`, { waitUntil: "load" }); await pg.waitForTimeout(1200);
  ok((await pg.locator(".hist-card", { hasText: "GS2 Test Golf Club" }).count()) === 0, "the test round does not appear in History");
  // 3. the same activity, seen in the sandbox Course Management dashboard
  await pg.goto(`${base}/#/org/settings`, { waitUntil: "load" }); await pg.waitForTimeout(2500);
  const act = pg.locator('[data-testid="cm-testactivity"]');
  const seen = await act.waitFor({ timeout: 8000 }).then(() => true).catch(() => false);
  if (seen) { await act.scrollIntoViewIfNeeded(); await pg.locator('[data-testid="cm-testrounds"]').waitFor({ timeout: 8000 }).catch(() => {}); }
  ok(seen && /in progress|finished/.test(await act.textContent()) && (await pg.locator('[data-testid="cm-testrounds"] .cm-roster').count()) >= 1, `the test club's Course Management shows the test round under Test activity (${seen ? (await act.textContent()).replace(/\s+/g, " ").slice(0, 120) : "panel not found"})`);
  if (SHOT && seen) await pg.screenshot({ path: join(SHOTS, "sandbox_cm_activity_390.png"), fullPage: false });
  await ctx.close(); }

const hdr = (a) => ({ "content-type": "application/json", "x-account-id": a.id, "x-account-secret": a.secret });
const sbxKeys = (pg) => pg.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("gs:sbx:")));
// GAP-4a: a refused test round reads "This is a GS2 test round" (testers only, nothing wrong with the golfer's account)
const notFound = (pg, ms = 20000) => pg.getByRole("heading", { name: "This is a GS2 test round", exact: true }).waitFor({ timeout: ms }).then(() => true).catch(() => false);
const opened101 = (from) => upgrades.slice(from).filter((u) => u.status === 101 && u.url.includes(`/api/round/${OWNER_ROUND}/`)).length;
// "The round is open": its live state reached the screen (the leaderboard with the player in it; neither the loader nor "not found").
const roundOpen = async (pg, from = 0) => { const shown = await pg.waitForFunction(() => { const t = document.body.innerText; return !/Round not found|Opening round/.test(t) && /Join this round|Leaderboard/.test(t) && /Sam/.test(t); }, null, { timeout: 25000 }).then(() => true).catch(() => false);
  for (let i = 0; i < 150 && opened101(from) === 0; i++) await pg.waitForTimeout(100); // ...and it is LIVE: a socket the server accepted since `from`
  for (let i = 0; i < 50 && !(await sbxKeys(pg)).length; i++) await pg.waitForTimeout(100);
  return shown && opened101(from) >= 1; };
const signOutUi = async (pg) => { await pg.goto(`${base}/#/profile`, { waitUntil: "load" }); await pg.getByRole("button", { name: /Sign out of this device/ }).first().click(); await pg.getByPlaceholder("username").waitFor({ timeout: 8000 }); };
const signInUi = async (pg, user) => { if (!/#\/profile/.test(pg.url())) await pg.goto(`${base}/#/profile`, { waitUntil: "load" }); await pg.getByPlaceholder("username").fill(user); await pg.getByPlaceholder("password").fill("secret123"); await pg.locator("button.primary", { hasText: /^Sign in$/ }).click(); await pg.getByRole("button", { name: /Sign out of this device/ }).first().waitFor({ timeout: 10000 }); };

// 4. an ordinary golfer who is handed the test round's link, or a copy of the tester's pass, cannot open it
{ ACCOUNT = GOLFER; const { ctx, pg } = await newPage(); const n0 = upgrades.length;
  const denied = await mf.dispatchFetch(`${base}/api/round/${OWNER_ROUND}/sandbox-pass`, { method: "POST", headers: hdr(GOLFER) });
  await pg.goto(`${base}/#/r/${OWNER_ROUND}`, { waitUntil: "load" });
  const nf = await notFound(pg);
  ok(OWNER_ROUND && denied.status === 403 && nf && (await sbxKeys(pg)).length === 0 && opened101(n0) === 0 && !/Sam|Leaderboard|Join this round/.test(await holeText(pg)) && /open to the club's testers only/.test(await holeText(pg)), `an ordinary golfer given the round's link gets no pass, no socket, nothing of the round, and "This is a GS2 test round" (${denied.status}, sockets opened ${opened101(n0)})`);
  // the tester's pass copied onto this golfer's device: under the golfer's own account, and under the earlier build's key
  await pg.evaluate(([c, a, p]) => { localStorage.setItem(`gs:sbx:${a}:${c}`, JSON.stringify({ p, e: Date.now() + 600000 })); localStorage.setItem(`gs:sbx:${c}`, p); }, [OWNER_ROUND, GOLFER.id, OWNER_PASS]);
  const n1 = upgrades.length; await pg.reload({ waitUntil: "load" });
  const nf2 = await notFound(pg);
  ok(nf2 && opened101(n1) === 0 && !(await sbxKeys(pg)).includes(`gs:sbx:${GOLFER.id}:${OWNER_ROUND}`), `a tester's pass copied into another account's browser opens nothing and is discarded (sockets opened ${opened101(n1)})`);
  await ctx.close(); }

// 5. a shared device: sign-out in another tab closes the open test round; the next account cannot open it; the tester can come back
{ ACCOUNT = OWNER; const { ctx, pg } = await newPage({ "gs:lastRound": OWNER_ROUND, "gs:lastRoundName": "GS2 Test Golf Club" }); const n0 = upgrades.length;
  await pg.goto(`${base}/#/r/${OWNER_ROUND}`, { waitUntil: "load" });
  const reopened = await roundOpen(pg, n0);
  ok(reopened && opened101(n0) >= 1 && (await sbxKeys(pg)).join() === `gs:sbx:${OWNER.id}:${OWNER_ROUND}`, "a device with no stored pass re-earns access for the signed-in tester without asking anything (pass and ticket minted in the background)");
  const live0 = liveSocks(OWNER_ROUND);
  const [pb] = await Promise.all([ctx.waitForEvent("page"), pg.evaluate(() => { window.open(location.origin + "/#/profile"); })]); // a second tab of the same browser
  await pb.waitForLoadState("load"); await pb.getByRole("button", { name: /Sign out of this device/ }).first().click(); await pb.getByPlaceholder("username").waitFor({ timeout: 8000 });
  const nf = await notFound(pg);
  for (let i = 0; i < 80 && liveSocks(OWNER_ROUND) > 0; i++) await pg.waitForTimeout(100);
  ok(live0 >= 1 && nf && liveSocks(OWNER_ROUND) === 0, `signing out in another tab closes the open test round here: "This is a GS2 test round", socket closed (${live0} -> ${liveSocks(OWNER_ROUND)})`);
  const left0 = await pg.evaluate(() => ({ sbx: Object.keys(localStorage).filter((k) => k.startsWith("gs:sbx:")), last: localStorage.getItem("gs:lastRound"), acct: localStorage.getItem("gs:account") }));
  const left = { ...left0, rstate: await pg.evaluate((c) => Object.keys(localStorage).filter((k) => k.startsWith(`gs:rstate:${c}:`)), OWNER_ROUND) };
  ok(left.sbx.length === 0 && !left.last && !left.acct && left.rstate.length === 0, `sign-out erased the test-course pass, the cached copy of the test round and the "resume" pointer to it (${JSON.stringify(left)})`);
  await signInUi(pb, "p12golfer"); const n1 = upgrades.length;
  await pb.goto(`${base}/#/`, { waitUntil: "load" }); await pb.locator(".cpi .searchbox input").waitFor({ timeout: 10000 }); await pb.waitForTimeout(800);
  ok(!/GS2 Test/.test(await holeText(pb)), "the next account's Home offers nothing about the test round");
  await pb.goto(`${base}/#/r/${OWNER_ROUND}`, { waitUntil: "load" });
  ok((await notFound(pb)) && opened101(n1) === 0 && (await sbxKeys(pb)).length === 0, `the next account on this device cannot open the test round by its address (sockets opened ${opened101(n1)})`);
  await pg.reload({ waitUntil: "load" });
  ok((await notFound(pg)) && opened101(n1) === 0, "nor can the first tab, now that the device belongs to the other account");
  await signOutUi(pb); await signInUi(pb, "p12owner"); const n2 = upgrades.length;
  await pb.goto(`${base}/#/r/${OWNER_ROUND}`, { waitUntil: "load" });
  ok((await roundOpen(pb, n2)) && (await sbxKeys(pb)).join() === `gs:sbx:${OWNER.id}:${OWNER_ROUND}`, "the tester signs back in and the test round opens again");
  await ctx.close(); }

// 6. a tester removed from the test club while the round is open on their phone
{ const STAFFER = await signup("p12staff", "Stan");
  const inv = await (await mf.dispatchFetch(`${base}/api/org/gss-test-club/invite`, { method: "POST", headers: hdr(OWNER), body: JSON.stringify({ role: "manager" }) })).json();
  await mf.dispatchFetch(`${base}/api/org/gss-test-club/accept`, { method: "POST", headers: hdr(STAFFER), body: JSON.stringify({ code: inv.code }) });
  ACCOUNT = STAFFER; const { ctx, pg } = await newPage(); const n0 = upgrades.length;
  await pg.goto(`${base}/#/r/${OWNER_ROUND}`, { waitUntil: "load" });
  const joined = await roundOpen(pg, n0); const live0 = liveSocks(OWNER_ROUND);
  const pass = await pg.evaluate(([c, a]) => { try { return JSON.parse(localStorage.getItem(`gs:sbx:${a}:${c}`) || "null")?.p || ""; } catch { return ""; } }, [OWNER_ROUND, STAFFER.id]);
  const readAs = async () => (await mf.dispatchFetch(`${base}/api/round/${OWNER_ROUND}`, { headers: { ...hdr(STAFFER), "x-sbx-pass": pass } })).status;
  const before = await readAs();
  ok(joined && live0 >= 1 && before === 200, `a test-club staff member opens the test round from its link (read ${before})`);
  const rv = await (await mf.dispatchFetch(`${base}/api/org/gss-test-club/revoke`, { method: "POST", headers: hdr(OWNER), body: JSON.stringify({ accountId: STAFFER.id }) })).json();
  const nf = await notFound(pg);
  for (let i = 0; i < 80 && liveSocks(OWNER_ROUND) > 0; i++) await pg.waitForTimeout(100);
  const after = await readAs();
  ok(rv.ok && rv.sandboxRevocation?.sockets >= 1 && nf && liveSocks(OWNER_ROUND) === 0 && after === 403 && (await sbxKeys(pg)).length === 0 && (await pg.evaluate((c) => Object.keys(localStorage).filter((k) => k.startsWith(`gs:rstate:${c}:`)).length, OWNER_ROUND)) === 0, `removed from the test club: the open round closes on their phone ("This is a GS2 test round"), the same pass is refused, and it is erased from the device (read ${after}, sockets ${live0} -> ${liveSocks(OWNER_ROUND)})`);
  if (SHOT) await pg.screenshot({ path: join(SHOTS, "sandbox_revoked_390.png") });
  await ctx.close(); }

// 7. personal pins on a shared device: one browser profile, two accounts and a signed-out guest
{ const PA = await signup("p12pina", "Ann"), PB = await signup("p12pinb", "Bob");
  const LATP = 44.61, LNGP = -88.21, PKEY = `${LATP.toFixed(4)},${LNGP.toFixed(4)}:pinpark`;
  const holesP = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1, yards: 380 }));
  const mkRound = async (a) => (await (await mf.dispatchFetch(`${base}/api/round`, { method: "POST", headers: hdr(a), body: JSON.stringify({ name: "Pin round", courseName: "Pin Park", lat: LATP, lng: LNGP, players: [{ id: "p1", name: a.name, hcp: 0 }], course: holesP }) })).json()).code;
  const RA = await mkRound(PA), RB = await mkRound(PB);
  const pinKeys = (pg) => pg.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("gs:mypins:")).sort());
  // the hole view for hole 1: "capture" = not mapped for this viewer (place the green); "mapped" = this viewer has a hole to play
  const holeMode = async (pg, code, who) => { await pg.goto(`${base}/#/r/${code}`, { waitUntil: "load" }); const play = pg.getByRole("button", { name: /^Hole$/ }).last(); await play.waitFor({ timeout: 15000 }); await pg.waitForTimeout(600);
    const sheet = pg.locator(".m9-sheet"); // first visit to a round: "Join this round" — take the seat with this golfer's name, or watch
    if (await sheet.isVisible().catch(() => false)) { const seat = sheet.locator("button", { hasText: who || "\u0000" }).first(); if (who && await seat.isVisible().catch(() => false)) await seat.click(); else await sheet.getByRole("button", { name: /Just watching/ }).click(); await sheet.waitFor({ state: "hidden", timeout: 8000 }).catch(() => {}); }
    await play.click();
    const seen = () => pg.waitForFunction(() => { if (document.querySelector(".cap-ui")) return "capture"; if (document.querySelector(".glmap-panel") && !document.querySelector(".cap-ui")) return "mapped"; if (document.querySelector(".hm-pinlink")) return "unmapped"; if (document.querySelector(".holemap-empty .spin")) return null; if (document.querySelector(".holemap-empty")) return "empty"; return null; }, null, { timeout: 20000 }).then((h) => h.jsonValue()).catch(() => "none");
    let mode = await seen();
    // P12R3: an unmapped hole shows "no distances" and an OPTIONAL "Add my own pin" link; pinning is never the default screen
    if (mode === "unmapped") { await pg.locator(".hm-pinlink").first().click(); await pg.locator(".cap-ui").waitFor({ timeout: 10000 }).catch(() => {}); mode = (await pg.locator(".cap-ui").count()) ? "capture" : "empty"; }
    return mode; };
  ACCOUNT = PA; const { ctx, pg } = await newPage();
  const saves = []; pg.on("response", async (r) => { if (r.url().endsWith("/api/savehole")) { try { saves.push(await r.json()); } catch { /* */ } } });
  const m0 = await holeMode(pg, RA, "Ann");
  // Ann pins the green of hole 1 by tapping the map, then saves
  const box = await pg.locator(".glmap-wrap, .glmap, .maplibregl-map").first().boundingBox().catch(() => null);
  if (box) await pg.mouse.click(box.x + box.width / 2, box.y + box.height * 0.3);
  const canSave = await pg.waitForFunction(() => { const b = document.querySelector(".cap-save"); return b && !b.disabled; }, null, { timeout: 8000 }).then(() => true).catch(() => false);
  if (canSave) await pg.locator(".cap-save").click();
  for (let i = 0; i < 80 && !saves.length; i++) await pg.waitForTimeout(100);
  const keysA = await pinKeys(pg); const mineKey = `gs:mypins:a:${PA.id}:${PKEY}`;
  ok(m0 === "capture" && canSave && saves[0]?.ok === true && keysA.join() === mineKey, `Ann pins the green of an unmapped hole in the running app; it is saved on the device under HER account only (${keysA.join() || "nothing saved"})`);
  const mA = await holeMode(pg, RA, "Ann");
  ok(mA === "mapped", `Ann now sees hole 1 as mapped by her own pin (${mA})`);
  if (SHOT) await pg.screenshot({ path: join(SHOTS, "pins_account_a_390.png") });
  // an un-owned record left by the earlier build, on a device whose identity has changed before: it belongs to nobody
  await pg.evaluate(([k, v]) => localStorage.setItem(`gs:mypins:${k}`, v), [`${LATP.toFixed(4)},${LNGP.toFixed(4)}:otherpark`, await pg.evaluate((k) => localStorage.getItem(k), mineKey)]);
  await signOutUi(pg);
  const mGuest = await holeMode(pg, RA);
  ok(mGuest === "capture" && (await pinKeys(pg)).includes(mineKey), `signed out, the same device shows hole 1 as NOT mapped: the guest does not get Ann's pin (${mGuest}); her record is kept for her`);
  await signInUi(pg, "p12pinb");
  const mB = await holeMode(pg, RB, "Bob");
  ok(mB === "capture", `Bob signs in on the same device and opens his own round on the same course: Ann's pin is not shown to him (${mB})`);
  if (SHOT) await pg.screenshot({ path: join(SHOTS, "pins_account_b_390.png") });
  const box2 = await pg.locator(".glmap-wrap, .glmap, .maplibregl-map").first().boundingBox().catch(() => null);
  if (box2) await pg.mouse.click(box2.x + box2.width * 0.3, box2.y + box2.height * 0.22);
  await pg.waitForFunction(() => { const b = document.querySelector(".cap-save"); return b && !b.disabled; }, null, { timeout: 8000 }).catch(() => {});
  const nS = saves.length; await pg.locator(".cap-save").click().catch(() => {}); for (let i = 0; i < 80 && saves.length === nS; i++) await pg.waitForTimeout(100);
  const all = await pg.evaluate(() => Object.fromEntries(Object.keys(localStorage).filter((k) => k.startsWith("gs:mypins:")).map((k) => [k, localStorage.getItem(k)])));
  const bKey = `gs:mypins:a:${PB.id}:${PKEY}`;
  ok(!!all[bKey] && !!all[mineKey] && all[bKey] !== all[mineKey] && JSON.parse(all[mineKey])["1"].hole.greenC.join() !== JSON.parse(all[bKey])["1"].hole.greenC.join(), "Bob's own pin is stored under his account and leaves Ann's untouched (two separate records for the same course)");
  ok(Object.keys(all).filter((k) => k.endsWith(":otherpark")).join() === `gs:mypins:${LATP.toFixed(4)},${LNGP.toFixed(4)}:otherpark`, "the un-owned record from the earlier build was handed to neither account nor the guest (left as it was, read by nobody)");
  await signOutUi(pg); await signInUi(pg, "p12pina");
  const mA2 = await holeMode(pg, RA, "Ann");
  ok(mA2 === "mapped" && JSON.parse(await pg.evaluate((k) => localStorage.getItem(k), mineKey))["1"].hole.greenC.join() === JSON.parse(all[mineKey])["1"].hole.greenC.join(), `Ann signs back in and her own pin is there again, unchanged (${mA2})`);
  await ctx.close();
  // a device that has only ever been used signed out: its earlier-build pins are the guest's, and are adopted once
  ACCOUNT = null; const g = await newPage({ [`gs:mypins:${PKEY}`]: all[mineKey] });
  const mG = await holeMode(g.pg, RA);
  ok(mG === "mapped" && (await pinKeys(g.pg)).join() === `gs:mypins:guest:${PKEY}`, `on a device that never had an account, an earlier-build pin is moved into the guest's own namespace and still shown (${mG}; ${(await pinKeys(g.pg)).join()})`);
  await g.ctx.close(); }

await browser.close(); server.close(); await mf.dispose(); try { rmSync(PERSIST, { recursive: true, force: true }); } catch { /* */ }
console.log(`P12 sandbox journey (running app): ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
