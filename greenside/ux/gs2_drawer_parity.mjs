// GS2 drawer-parity: the everyday-golf drawer and the course-management drawer must share one visual +
// interaction language (different contents). Captures both at the SAME viewport in Signature + Battery for
// side-by-side review, and asserts the course-management drawer overlays correctly (fixed, backdrop,
// background scroll locked) — the same contract the golf drawer passes in gs2_drawer_overlay_test.mjs.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = 8908, DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = join(ROOT, "docs", "ux-evidence", "gs2", "drawer"); try { mkdirSync(SHOTS, { recursive: true }); } catch {}
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const acc = await (await mf.dispatchFetch(`${base}/api/account/signup`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "parityqa", password: "secret123", name: "Sam" }) })).json();
const auth = { "x-account-id": acc.accountId, "x-account-secret": acc.secret, "content-type": "application/json" };
const org = await (await mf.dispatchFetch(`${base}/api/org/create`, { method: "POST", headers: auth, body: JSON.stringify({ name: "Riverside Golf Club" }) })).json();
if (!org.ok) { console.log("org create failed:", JSON.stringify(org)); }

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const browser = await chromium.launch();

for (const mode of ["signature", "battery"]) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 780 } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline/, (r) => r.abort());
  await ctx.addInitScript((a) => { try { localStorage.setItem("gs:account", JSON.stringify(a.acc)); } catch {} try { if (a.mode === "signature") localStorage.removeItem("gs:appearance"); else localStorage.setItem("gs:appearance", a.mode); } catch {} }, { acc: { id: acc.accountId, secret: acc.secret, name: "Sam", username: acc.username }, mode });

  // Golf drawer.
  const g = await ctx.newPage();
  await g.goto(`${base}/#/`, { waitUntil: "load", timeout: 20000 }); await g.waitForTimeout(800);
  await g.locator(".gs-topbar-btn").first().click(); await g.waitForTimeout(350);
  await g.screenshot({ path: join(SHOTS, `parity_golf_${mode}.png`) }).catch(() => {});
  await g.close();

  // Course-management drawer.
  const c = await ctx.newPage();
  await c.goto(`${base}/#/org`, { waitUntil: "load", timeout: 20000 }); await c.waitForTimeout(2200);
  await c.waitForSelector(".cm-hamb", { timeout: 6000 }).catch(() => {});
  const hamb = c.locator(".cm-hamb").first();
  const anchorBefore = await c.evaluate(() => { window.scrollTo(0, 0); return document.querySelector(".cm-main")?.getBoundingClientRect().top ?? null; });
  await hamb.click({ timeout: 5000 }).catch(() => {});
  await c.waitForTimeout(350);
  const st = await c.evaluate(() => { const s = document.querySelector(".cm.drawer .cm-side") || document.querySelector(".cm-side"); const back = document.querySelector(".cm-drawer-back"); return { pos: s ? getComputedStyle(s).position : null, backShown: !!back && getComputedStyle(back).display !== "none", bodyLocked: getComputedStyle(document.body).position === "fixed", anchorTop: (document.querySelector(".cm-main")?.getBoundingClientRect().top ?? null), sw: document.documentElement.scrollWidth, ow: document.documentElement.offsetWidth }; });
  ok(st.pos === "fixed", `[${mode}] cm drawer panel is position:fixed (got ${st.pos})`);
  ok(st.backShown, `[${mode}] cm drawer backdrop is shown`);
  ok(st.bodyLocked, `[${mode}] cm drawer locks background scroll`);
  ok(anchorBefore !== null && st.anchorTop !== null && Math.abs(st.anchorTop - anchorBefore) <= 1, `[${mode}] cm main content does not move when drawer opens (${anchorBefore} -> ${st.anchorTop})`);
  ok(st.sw <= st.ow + 1, `[${mode}] no horizontal overflow while cm drawer open`);
  await c.screenshot({ path: join(SHOTS, `parity_cm_${mode}.png`) }).catch(() => {});
  await c.close();
  await ctx.close();
}
await browser.close(); server.close(); await mf.dispose();
console.log(`GS2 drawer parity: ${pass} passed, ${fail} failed (shots in docs/ux-evidence/gs2/drawer/)`);
process.exit(fail ? 1 : 0);
