// GS2-B visual evidence — the three appearance modes (Signature/Daylight/Battery Saver) on the REAL app,
// at mobile/tablet/desktop widths. Captures Home + the Account Appearance picker so the owner (and review)
// can compare the rendered app against the approved direction. Writes to docs/ux-evidence/gs2/.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = 8897, DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = process.env.GS2_SHOTS_DIR || join(ROOT, "docs", "ux-evidence", "gs2"); try { mkdirSync(SHOTS, { recursive: true }); } catch {}
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const acc = await (await mf.dispatchFetch(`${base}/api/account/signup`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "samacct", password: "secret123", name: "Sam" }) })).json();

const browser = await chromium.launch();
const widths = { mobile: 390, tablet: 768, desktop: 1200 };
const modes = ["coastal", "apex", "lowpower"];
let shots = 0;
async function ctxFor(mode, w, h) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline/, (r) => r.abort());
  await ctx.addInitScript((a) => {
    try { localStorage.setItem("gs:account", JSON.stringify(a.acc)); } catch {}
    try { if (a.mode === "coastal") localStorage.removeItem("gs:appearance"); else localStorage.setItem("gs:appearance", a.mode); } catch {}
  }, { acc: { id: acc.accountId, secret: acc.secret, name: acc.name, username: acc.username }, mode });
  return ctx;
}
for (const mode of modes) {
  for (const [name, w] of Object.entries(widths)) {
    const ctx = await ctxFor(mode, w, name === "mobile" ? 844 : 1000);
    const pg = await ctx.newPage();
    await pg.goto(`${base}/#/`, { waitUntil: "load", timeout: 20000 });
    await pg.waitForTimeout(1100);
    await pg.screenshot({ path: join(SHOTS, `home_${mode}_${name}.png`), fullPage: false }).catch(() => {});
    shots++;
    await ctx.close();
  }
  // Mobile deep screens per mode: Account landing (interactive rows), Appearance, History, My Stats, menu.
  const ctx = await ctxFor(mode, 390, 844);
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/profile`, { waitUntil: "load", timeout: 20000 });
  await pg.waitForTimeout(900);
  await pg.screenshot({ path: join(SHOTS, `account_${mode}.png`) }).catch(() => {}); shots++;
  await pg.locator(".acct-list .pf-link", { hasText: "Appearance" }).click().catch(() => {});
  await pg.waitForTimeout(500);
  await pg.screenshot({ path: join(SHOTS, `appearance_${mode}.png`) }).catch(() => {}); shots++;
  for (const [route, label] of [["#/history", "history"], ["#/stats", "stats"], ["#/bag", "bag"]]) {
    await pg.goto(`${base}/${route}`, { waitUntil: "load", timeout: 20000 });
    await pg.waitForTimeout(900);
    await pg.screenshot({ path: join(SHOTS, `${label}_${mode}.png`) }).catch(() => {}); shots++;
  }
  await pg.goto(`${base}/#/`, { waitUntil: "load", timeout: 20000 });
  await pg.waitForTimeout(900);
  await pg.locator(".gs-topbar-btn").first().click().catch(() => {});
  await pg.waitForTimeout(500);
  await pg.screenshot({ path: join(SHOTS, `menu_${mode}.png`) }).catch(() => {}); shots++;
  await ctx.close();
}
console.log(`GS2 appearance evidence: ${shots} screenshots written to docs/ux-evidence/gs2/`);
await browser.close(); server.close(); await mf.dispose();
