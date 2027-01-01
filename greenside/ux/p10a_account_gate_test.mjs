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
const EVID = evidenceDir(ROOT, "p10"); mkdirSync(EVID, { recursive: true });
const until = async (fn, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(50); } return !!(await fn()); };
console.log("P10-A account-required journey (leagues + Ryder Cup), running app");
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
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
const sig = async (p) => p.evaluate(() => location.hash);
const browser = await blockProductionAll(await chromium.launch());
for (const [label, vp, appearance] of [["mobile", { width: 390, height: 844 }, "coastal"], ["desktop", { width: 1440, height: 900 }, "apex"]]) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
  const pg = await ctx.newPage();
  await pg.addInitScript((ap) => { try { localStorage.setItem("gs:appearance", ap); localStorage.setItem("gs:onboarded", "1"); } catch {} }, appearance);
  // 1. signed out, Leagues: one sign-in card replaces start/join; no create input
  await pg.goto(base + "/#/leagues");
  ok(await until(() => pg.locator('[data-testid="league-account-required"]').isVisible()), `${label}: signed-out Leagues shows the account-required card`);
  ok(await pg.locator("#lgx-new").count() === 0 && await pg.locator("#lgx-join").count() === 0, `${label}: signed out, no start/join league controls`);
  const box = await pg.locator(".acctreq-btn").boundingBox();
  ok(box && box.height >= 44 && box.x >= 0 && box.x + box.width <= vp.width, `${label}: sign-in button is a full 44px target inside the viewport`);
  const contrast = await pg.evaluate(() => { const el = document.querySelector(".acctreq-t span"); const c = getComputedStyle(el).color; return c; });
  ok(!!contrast, `${label}: prompt text renders (${contrast})`);
  await pg.screenshot({ path: join(EVID, `p10a_leagues_signedout_${label}.png`) });
  // 2. sign in from the card, create an account, land back on Leagues
  await pg.locator(".acctreq-btn").click();
  ok(await until(async () => (await sig(pg)) === "#/profile"), `${label}: the card opens account sign-in`);
  await pg.getByRole("button", { name: "Create account" }).first().click();
  const uname = "p10" + label.slice(0, 3) + Math.random().toString(36).slice(2, 8);
  await pg.locator('input[placeholder="username"]').fill(uname);
  await pg.locator('input[type="password"]').fill("secret123");
  await pg.locator('input[placeholder="e.g. Sam"]').fill("Pat Tester");
  await until(async () => await pg.locator("button.primary", { hasText: "Create account" }).isEnabled());
  await pg.locator("button.primary", { hasText: "Create account" }).click();
  ok(await until(async () => (await sig(pg)) === "#/leagues", 8000), `${label}: after creating the account the golfer is returned to Leagues`);
  ok(await until(() => pg.locator("#lgx-new").isVisible()), `${label}: signed in, the start-a-league control is available`);
  // 3. create a league signed in: succeeds and the creator is the commissioner account
  await pg.locator("#lgx-new").fill("P10 Thursday " + label);
  await pg.locator('button[aria-label="Create league"]').click();
  ok(await until(async () => /^#\/leagues\/[A-Z0-9]{4,}$/.test(await sig(pg)), 8000), `${label}: signed-in league creation opens the new league`);
  await pg.screenshot({ path: join(EVID, `p10a_league_created_${label}.png`) });
  // 3b. P10-D: the spot is bound to this account; on this device signed into ANOTHER account it opens nothing and says why
  const lcode = (await sig(pg)).split("/").pop();
  const other = await J(await mf.dispatchFetch(base + "/api/account/create", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.90" }, body: JSON.stringify({ name: "Other Person" }) }));
  // Each account sees only its own leagues on a device (CTX9) — so the other account doesn't even list it. The remaining
  // path is a device entry saved signed out (pre-P10 / legacy) whose spot was later bound to an account: reproduce it.
  ok(await pg.evaluate((c) => JSON.parse(localStorage.getItem("gs:leagues") || "[]").some((l) => l.code === c && l.acct), lcode), `${label}: the new league is stored under its account`);
  await pg.evaluate((o) => { const ls = JSON.parse(localStorage.getItem("gs:leagues") || "[]").map((l) => { const { acct, ...r } = l; return r; }); localStorage.setItem("gs:leagues", JSON.stringify(ls)); localStorage.setItem("gs:account", JSON.stringify({ id: o.accountId, secret: o.secret, name: "Other Person" })); }, other);
  await pg.goto(base + "/#/leagues"); await pg.goto(base + "/#/leagues/" + lcode); await pg.reload();
  ok(await until(() => pg.locator('[data-testid="league-account-mismatch"]').isVisible(), 8000), `${label}: another account on this device sees "belongs to another GS2 account", not the league`);
  ok(!(await pg.locator(".lgx-week, [data-testid='week-card']").count()), `${label}: no league data is shown to the other account`);
  await pg.screenshot({ path: join(EVID, `p10d_league_other_account_${label}.png`) });
  // 4. Ryder Cup: signed-out create shows the prompt (fresh context)
  const ctx2 = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 }); const p2 = await ctx2.newPage();
  await p2.addInitScript((ap) => { try { localStorage.setItem("gs:appearance", ap); localStorage.setItem("gs:onboarded", "1"); } catch {} }, appearance);
  await p2.goto(base + "/#/cup");
  await until(() => p2.getByRole("button", { name: /Create a new Cup/ }).isVisible());
  await p2.getByRole("button", { name: /Create a new Cup/ }).click();
  ok(await until(() => p2.locator('[data-testid="cup-account-required"]').isVisible()), `${label}: signed-out Cup create shows the account-required card`);
  ok(await p2.locator(".wsb-create").count() === 0, `${label}: signed out, the Cup create form is not shown`);
  await p2.screenshot({ path: join(EVID, `p10a_cup_signedout_${label}.png`) });
  await ctx2.close(); await ctx.close();
}
// 5. server enforcement (direct API, no UI): signed-out create is refused for both
const L = await J(await mf.dispatchFetch(base + "/api/league/create", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.77" }, body: JSON.stringify({ name: "x" }) }));
ok(L.s === 401 && L.error === "account-required", "API: signed-out league create is refused (401 account-required)");
const C = await J(await mf.dispatchFetch(base + "/api/cup/create", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.78" }, body: JSON.stringify({ name: "x" }) }));
ok(C.s === 401 && C.error === "account-required", "API: signed-out Cup create is refused (401 account-required)");
const F = await J(await mf.dispatchFetch(base + "/api/cup/create", { method: "POST", headers: { "content-type": "application/json", "x-account-id": "acct_forged", "x-account-secret": "nope", "cf-connecting-ip": "198.51.100.79" }, body: JSON.stringify({ name: "x" }) }));
ok(F.s === 401, "API: a forged account header is refused");
await browser.close(); server.close(); await mf.dispose();
console.log(`P10-A account gate: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
