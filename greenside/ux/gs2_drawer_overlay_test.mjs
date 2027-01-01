// GS2 nav-drawer overlay regression (owner iPhone defect: opening the menu pushed the page down).
// Asserts, in all three appearances and at top/middle/bottom scroll positions, that the drawer OVERLAYS:
// the underlying content does not move when the drawer opens, background scroll is locked, the exact scroll
// position is restored on close, the panel is position:fixed, there is no horizontal overflow, and tapping
// the backdrop closes it. Captures an open-drawer screenshot per mode for review.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
import { evidenceDir } from "./evidence_dir.mjs";
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "gs2", "drawer");
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const acc = await (await mf.dispatchFetch(`${base}/api/account/signup`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "drawerqa", password: "secret123", name: "Sam" }) })).json();

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const browser = await blockProductionAll(await chromium.launch());

for (const mode of ["coastal", "apex", "lowpower"]) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 780 } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline/, (r) => r.abort());
  await ctx.addInitScript((a) => { try { localStorage.setItem("gs:account", JSON.stringify(a.acc)); } catch {} try { if (a.mode === "coastal") localStorage.removeItem("gs:appearance"); else localStorage.setItem("gs:appearance", a.mode); } catch {} }, { acc: { id: acc.accountId, secret: acc.secret, name: "Sam", username: acc.username }, mode });
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/`, { waitUntil: "load", timeout: 20000 }); await pg.waitForTimeout(900);

  // Reference element whose on-screen position must NOT change when the drawer opens. Use a NON-sticky
  // content element (the format tabs) — the sticky top bar is a poor anchor since it pins regardless.
  const anchor = ".seg.big";
  for (const label of ["top", "middle", "bottom"]) {
    // Put the page at top / middle / bottom.
    await pg.evaluate((l) => { const max = document.documentElement.scrollHeight - window.innerHeight; window.scrollTo(0, l === "top" ? 0 : l === "bottom" ? max : Math.floor(max / 2)); }, label);
    await pg.waitForTimeout(150);
    const before = await pg.evaluate((a) => ({ y: window.scrollY, top: (document.querySelector(a)?.getBoundingClientRect().top ?? null), ow: document.documentElement.offsetWidth, sw: document.documentElement.scrollWidth }), anchor);
    await pg.locator(".gs-topbar-btn").first().click(); await pg.waitForTimeout(300);
    const open = await pg.evaluate((a) => { const w = document.querySelector(".drawer-wrap"); const d = document.querySelector(".drawer"); return { wrapPos: w ? getComputedStyle(w).position : null, drawerVisible: !!d && d.getBoundingClientRect().width > 50, anchorTop: (document.querySelector(a)?.getBoundingClientRect().top ?? null), bodyLocked: getComputedStyle(document.body).position === "fixed" || getComputedStyle(document.body).overflow === "hidden", sw: document.documentElement.scrollWidth, ow: document.documentElement.offsetWidth }; }, anchor);
    ok(open.wrapPos === "fixed", `[${mode}/${label}] drawer overlay is position:fixed (got ${open.wrapPos})`);
    ok(open.drawerVisible, `[${mode}/${label}] drawer panel is visible`);
    ok(before.top !== null && open.anchorTop !== null && Math.abs(open.anchorTop - before.top) <= 1, `[${mode}/${label}] underlying content does NOT move when the drawer opens (before ${before.top} vs open ${open.anchorTop})`);
    ok(open.bodyLocked, `[${mode}/${label}] background scroll is locked while the drawer is open`);
    ok(open.sw <= open.ow + 1, `[${mode}/${label}] no horizontal overflow while open (scrollW ${open.sw} <= offsetW ${open.ow})`);
    if (mode === "coastal" && label === "top") { await pg.screenshot({ path: join(SHOTS, `golf_drawer_${mode}.png`) }).catch(() => {}); }
    // Tap the backdrop to close, then confirm the scroll position is restored and content hasn't shifted.
    await pg.mouse.click(370, 400); await pg.waitForTimeout(300);
    const after = await pg.evaluate((a) => ({ y: window.scrollY, top: (document.querySelector(a)?.getBoundingClientRect().top ?? null), drawer: !!document.querySelector(".drawer-wrap") }), anchor);
    ok(!after.drawer, `[${mode}/${label}] tapping the backdrop closes the drawer`);
    ok(Math.abs(after.y - before.y) <= 2, `[${mode}/${label}] exact scroll position restored on close (before ${before.y} vs after ${after.y})`);
    ok(after.top !== null && Math.abs(after.top - before.top) <= 1, `[${mode}/${label}] content returns to exactly where it was`);
  }
  await ctx.close();
}
await browser.close(); server.close(); await mf.dispose();
console.log(`GS2 drawer overlay: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
