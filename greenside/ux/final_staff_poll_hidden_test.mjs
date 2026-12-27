// FINAL §J — running app: the Course Management console stops polling while nobody can see it.
// Real worker (miniflare) + real built SPA (dist/) + Chromium, with the page clock driven by the test.
// Before: the console re-read the staff board every 20 s (and the clubhouse preview every 20 s) for as long as the
// tab existed, visible or not. A console left open in a background tab or on a locked tablet cost 180 Worker requests
// and about 1,000 Durable Object requests an hour (more with more events on the board), all day, for nobody.
// Now both polls run only while the page is visible, and the board is re-read at once when the page is shown again.
//   1  visible: the board is re-read every 20 s (unchanged): 3 reads in a minute
//   2  hidden for 10 minutes: 0 reads (before: 30)
//   3  shown again: 1 read at once, and the board on screen is the current one (a group that teed off meanwhile shows)
//   4  the clubhouse preview: 3 reads a minute while visible, 0 while hidden (before: 30 in 10 minutes), 1 on return
// Build first (from greenside/):  npx vite build && npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
// Run:                            node ux/final_staff_poll_hidden_test.mjs        (FINAL_POLL_PORT to change the port)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { blockProduction } from "./p12_netguard.mjs";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import { freePort } from "./free_port.mjs";

const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.FINAL_POLL_PORT), DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; res.setHeader("content-type", r.headers.get("content-type") || "application/json"); res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
// P10-A: leagues and Ryder Cups can only be created by a signed-in GS2 account (server-enforced).
const creatorAcct = async (name = "Creator") => { const d = await (await mf.dispatchFetch(base + "/api/account/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) })).json(); return { id: d.accountId, accountId: d.accountId, secret: d.secret, name }; };

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const signup = async (u, n) => J(await mf.dispatchFetch(`${base}/api/account/signup`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: u, password: "secret123", name: n }) }));
const H = (a) => ({ "x-account-id": a.accountId, "x-account-secret": a.secret, "content-type": "application/json" });
const post = async (p, a, b) => J(await mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: a ? H(a) : { "content-type": "application/json" }, body: JSON.stringify(b || {}) }));
const get = async (p, a) => J(await mf.dispatchFetch(`${base}${p}`, { headers: a ? H(a) : {} }));
async function sock(path) {
  const res = await mf.dispatchFetch(`${base}${path}`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; const inbox = []; ws.accept();
  ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  const waitFor = async (pred, ms = 3000) => { const t = Date.now(); while (Date.now() - t < ms) { const m = inbox.find(pred); if (m) return m; await sleep(15); } return null; };
  return { ws, inbox, waitFor, last: () => [...inbox].reverse().find((m) => m.type === "state")?.state };
}


// ---------------- seed: a club with one outing on the board ----------------
const owner = await signup("fpowner", "Sam");
const orgId = (await post("/api/org/create", owner, { name: "Meadowbrook Golf Club" })).orgId;
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 4, 5, 4, 4, 3, 4, 5];
const course = PARS.map((par, i) => ({ num: i + 1, par, si: i + 1, yards: 380 }));
const outing = await post(`/api/org/${orgId}/outing`, owner, { name: "Member Day", courseName: "Meadowbrook", customCard: { reason: "test scorecard" }, lat: 43.0731, lng: -89.4012, course, tees: [{ name: "White", holes: course }], teeName: "White", formats: { net: true }, players: [] });
ok(!!outing.code, `setup: the club has an outing (${outing.error || outing.code})`);
// a group joins on its own phone and enters hole 1 (so the board counts it as out on the course)
const teeOff = async (g, names) => {
  const c = await sock(`/api/round/${outing.code}/connect`);
  for (const [i, n] of names.entries()) c.ws.send(JSON.stringify({ type: "addPlayer", id: `g${g}p${i}`, name: n, hcp: 8, group: String(g) }));
  const se = await c.waitFor((m) => m.type === "session" && m.pid === `g${g}p0`, 5000); if (!se) return false;
  c.ws.send(JSON.stringify({ type: "identify", pid: `g${g}p0`, sk: se.sk, rid: 1 })); if (!(await c.waitFor((m) => m.type === "identified", 5000))) return false;
  for (const [i] of names.entries()) c.ws.send(JSON.stringify({ type: "op", op: { opId: `tee-${g}-${i}`, kind: "score", player: `g${g}p${i}`, hole: 1, value: 4 + i, scorer: "phone-" + g, seq: i, basis: 0 } }));
  const acks = await Promise.all(names.map((_, i) => c.waitFor((m) => m.opId === `tee-${g}-${i}`, 5000)));
  return acks.every((a) => a && a.applied === true);
};
ok(await teeOff(1, ["Ann Archer", "Bob Baker"]), "setup: group 1 is out and has entered hole 1");

const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const net = await blockProduction(ctx);
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|maptiler|mapbox/, (r) => r.abort());
  await ctx.addInitScript((a) => {
    try { localStorage.setItem("gs:account", JSON.stringify(a.acc)); } catch { /* */ }
    // the test decides whether the page is visible (what the browser reports for a background tab or a locked screen)
    window.__hidden = false;
    Object.defineProperty(Document.prototype, "visibilityState", { configurable: true, get() { return window.__hidden ? "hidden" : "visible"; } });
    Object.defineProperty(Document.prototype, "hidden", { configurable: true, get() { return !!window.__hidden; } });
  }, { acc: { id: owner.accountId, secret: owner.secret, name: "Sam", username: "fpowner" } });
  const pg = await ctx.newPage(); pg.setDefaultTimeout(10000);
  const errs = []; pg.on("pageerror", (e) => errs.push(String(e)));
  // The clubhouse preview reads the public display payload: /display since the course displays (workstream B), which
  // is the /tv payload plus the course overlay; both are counted as "tv". The course drawing itself (/course-map) is
  // counted separately: it follows the same rule (nothing is read while the page is hidden).
  const reads = { board: 0, tv: 0, cmap: 0 };
  pg.on("request", (r) => { const u = new URL(r.url()); if (u.pathname === `/api/org/${orgId}/board`) reads.board++; if (u.pathname === `/api/org/${orgId}/tv` || u.pathname === `/api/org/${orgId}/display`) reads.tv++; if (u.pathname === `/api/org/${orgId}/course-map`) reads.cmap++; });
  await pg.clock.install();
  const run = async (ms) => { for (let left = ms; left > 0; left -= 5000) { await pg.clock.runFor(Math.min(5000, left)); await sleep(40); } await sleep(250); };  // page time moves; real time lets the requests finish
  const setHidden = async (h) => { await pg.evaluate((v) => { window.__hidden = v; document.dispatchEvent(new Event("visibilitychange")); }, h); await sleep(300); };
  const settle = async (k) => { let last = -1; for (let i = 0; i < 40 && last !== reads[k]; i++) { last = reads[k]; await pg.clock.runFor(200); await sleep(150); } };

  await pg.goto(`${base}/#/org/live`, { waitUntil: "domcontentloaded", timeout: 30000 });
  for (let i = 0; i < 80 && !(await pg.locator('[data-testid="lc-sum"]').count()); i++) { await pg.clock.runFor(250); await sleep(100); }
  for (let i = 0; i < 80 && !/group/.test(await pg.locator('[data-testid="lc-sum"]').innerText()); i++) { await pg.clock.runFor(250); await sleep(100); }
  ok(await pg.locator('[data-testid="lc-sum"]').isVisible(), "the Live Course board is on screen");
  await settle("board");

  console.log("1 visible");
  let n = reads.board; await run(61000);
  ok(reads.board - n === 3, `visible: the board is re-read every 20 seconds (${reads.board - n} reads in 61 s)`);

  console.log("2 hidden");
  await setHidden(true); n = reads.board; let nc = reads.cmap; await run(600000);
  ok(reads.board - n === 0, `hidden for 10 minutes: the console reads nothing (${reads.board - n} board reads; before FINAL §J: 30)`);
  ok(reads.cmap - nc === 0, `hidden for 10 minutes: the course drawing is not re-read either (${reads.cmap - nc})`);

  console.log("3 shown again");
  ok(await teeOff(2, ["Cy Park", "Di Stone"]), "meanwhile a second group tees off");
  const before = await pg.locator('[data-testid="lc-sum"]').innerText();
  n = reads.board; await setHidden(false); await settle("board");
  ok(reads.board - n === 1, `shown again: the board is re-read at once, once (${reads.board - n})`);
  const b = await get(`/api/org/${orgId}/board`, owner);
  let after = before; for (let i = 0; i < 40; i++) { after = await pg.locator('[data-testid="lc-sum"]').innerText(); if (after !== before) break; await pg.clock.runFor(100); await sleep(100); }
  const flat = (x) => x.replace(/\s+/g, " ").trim();
  ok(/^1 group\b/.test(flat(before)) && /\b2 golfers\b/.test(flat(before)), `while hidden the screen still held the board from before: one group (${JSON.stringify(flat(before).slice(0, 80))})`);
  ok(/^2 groups\b/.test(flat(after)) && /\b4 golfers\b/.test(flat(after)) && b.intel?.counts?.groups === 2, `and now shows the current board: two groups, four golfers (${JSON.stringify(flat(after).slice(0, 80))})`);
  n = reads.board; await run(41000);
  ok(reads.board - n === 2, `and polling resumes at its usual pace (${reads.board - n} reads in 41 s)`);

  console.log("4 clubhouse preview");
  await pg.goto(`${base}/#/org/clubhouse`, { waitUntil: "domcontentloaded" }); await pg.evaluate(() => window.dispatchEvent(new HashChangeEvent("hashchange")));
  for (let i = 0; i < 60 && reads.tv === 0; i++) { await pg.clock.runFor(250); await sleep(100); }
  ok(reads.tv >= 1, "the clubhouse preview reads the public display board");
  await settle("tv");
  n = reads.tv; await run(61000);
  ok(reads.tv - n === 3, `visible: the preview is re-read every 20 seconds (${reads.tv - n} in 61 s)`);
  ok(reads.cmap >= 1, `the preview asked for the club's course drawing (${reads.cmap})`);
  await setHidden(true); n = reads.tv; const nb = reads.board; nc = reads.cmap; await run(600000);
  ok(reads.tv - n === 0 && reads.board - nb === 0, `hidden for 10 minutes: no preview read and no board read (${reads.tv - n} / ${reads.board - nb}; before FINAL §J: 30 / 30)`);
  ok(reads.cmap - nc === 0, `hidden for 10 minutes: no course drawing read (${reads.cmap - nc})`);
  n = reads.tv; await setHidden(false); await settle("tv");
  ok(reads.tv - n === 1, `shown again: the preview is re-read at once (${reads.tv - n})`);
  ok(net.attempts().length === 0, `production was never contacted (${net.attempts().join(" ")})`);
  ok(errs.length === 0, `no page errors ${errs[0] || ""}`);
  await ctx.close();
} catch (e) { fail++; console.log("  FAIL: exception", e?.stack || e); }
await browser.close(); server.close(); await mf.dispose();
console.log(`FINAL staff console polling (running app): ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
