// GS2 drawer parity + a11y. The everyday-golf drawer and the course-management drawer must share ONE visual
// + interaction language (different contents). This verifies, across Signature / Daylight / Battery:
//  - both drawers OPEN/CLOSE correctly at top/middle/bottom scroll (fixed overlay, no content displacement,
//    bg scroll locked, exact restore, no horizontal overflow);
//  - their COMPUTED width, backdrop, surface, row padding/min-height/font/gap, icon color and section
//    heading MATCH each other;
//  - Battery Saver flattens the drawer surface (no gradient);
//  - desktop navigation stays functional (course-mgmt sidebar persistent, hamburger hidden, golf top bar);
//  - keyboard: drawers open via the keyboard, Escape closes, focus is restored to the trigger.
// Also captures side-by-side screenshots. Shared scroll-lock + a11y live in src/lib/useScrollLock.ts.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
import { evidenceDir } from "./evidence_dir.mjs";
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "ux-evidence", "gs2", "drawer"); try { mkdirSync(SHOTS, { recursive: true }); } catch {}
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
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
if (!org.ok) console.log("org create failed:", JSON.stringify(org));

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const near = (a, b, t = 1) => a != null && b != null && Math.abs(a - b) <= t;
const browser = await blockProductionAll(await chromium.launch());

// Sample a drawer's computed style for the parity comparison.
const SAMPLE = ({ panelSel, rowSel, sepSel, backSel }) => {
  const g = (el) => el ? getComputedStyle(el) : null;
  const panel = document.querySelector(panelSel), row = document.querySelector(rowSel + ":not(.on)") || document.querySelector(rowSel), sep = document.querySelector(sepSel), back = document.querySelector(backSel);
  const cp = g(panel), cr = g(row), cs = g(sep), cb = g(back), icon = g(row?.querySelector("svg"));
  return panel ? {
    width: Math.round(panel.getBoundingClientRect().width),
    surfaceImg: cp.backgroundImage, surfaceColor: cp.backgroundColor,
    backdrop: cb?.backgroundColor || null,
    rowPad: cr?.padding, rowMin: cr?.minHeight, rowFont: cr?.fontSize, rowGap: cr?.gap || cr?.columnGap,
    iconColor: icon?.color || null, sepFont: cs?.fontSize, sepColor: cs?.color,
  } : null;
};

async function openGolf(pg) { await pg.goto(`${base}/#/`, { waitUntil: "load", timeout: 20000 }); await pg.waitForTimeout(800); await pg.locator(".gs-topbar-btn").first().click(); await pg.waitForTimeout(350); }
async function openCm(pg) { await pg.goto(`${base}/#/org`, { waitUntil: "load", timeout: 20000 }); await pg.waitForTimeout(2000); await pg.waitForSelector(".cm-hamb", { timeout: 6000 }).catch(() => {}); await pg.evaluate(() => window.scrollTo(0, 0)); await pg.locator(".cm-hamb").first().click({ timeout: 5000 }).catch(() => {}); await pg.waitForTimeout(350); }

// --- Open/close at multiple scroll positions (both drawers, all modes) ---
async function overlayAtScroll(pg, label, mode, kind, panelSel, triggerSel, backSel, anchorSel, closeByBackdrop) {
  const max = await pg.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
  const target = label === "top" ? 0 : label === "bottom" ? Math.max(0, max) : Math.floor(Math.max(0, max) / 2);
  await pg.evaluate((y) => window.scrollTo(0, y), target);
  await pg.waitForTimeout(120);
  const before = await pg.evaluate((a) => ({ y: window.scrollY, top: document.querySelector(a)?.getBoundingClientRect().top ?? null }), anchorSel);
  await pg.locator(triggerSel).first().click({ timeout: 5000 }).catch(() => {});
  await pg.waitForTimeout(300);
  const open = await pg.evaluate((a) => { const p = document.querySelector(a.panelSel); const b = document.querySelector(a.backSel); return { pos: b ? getComputedStyle(b).position : null, vis: !!p && p.getBoundingClientRect().width > 50, back: !!b && getComputedStyle(b).display !== "none", locked: getComputedStyle(document.body).position === "fixed", anchorTop: document.querySelector(a.anchorSel)?.getBoundingClientRect().top ?? null, sw: document.documentElement.scrollWidth, ow: document.documentElement.offsetWidth }; }, { panelSel, backSel, anchorSel });
  ok(open.pos === "fixed", `[${mode}/${kind}/${label}] fixed overlay (got ${open.pos})`);
  ok(open.vis && open.back, `[${mode}/${kind}/${label}] panel + backdrop visible`);
  ok(open.locked, `[${mode}/${kind}/${label}] background scroll locked`);
  ok(near(open.anchorTop, before.top), `[${mode}/${kind}/${label}] content not displaced (${before.top} -> ${open.anchorTop})`);
  ok(open.sw <= open.ow + 1, `[${mode}/${kind}/${label}] no horizontal overflow`);
  // Close (backdrop click) + verify exact scroll restore.
  if (closeByBackdrop) await pg.mouse.click(370, 400); else await pg.keyboard.press("Escape");
  await pg.waitForTimeout(300);
  const after = await pg.evaluate((a) => ({ y: window.scrollY, gone: !document.querySelector(a.panelSel) || getComputedStyle(document.querySelector(a.panelSel)).position !== "fixed" || document.querySelector(a.panelSel).getBoundingClientRect().left < -40 }), { panelSel });
  ok(near(after.y, before.y, 2), `[${mode}/${kind}/${label}] exact scroll restored (${before.y} -> ${after.y})`);
}

const samples = {};
for (const mode of ["coastal", "apex", "lowpower"]) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 780 } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline/, (r) => r.abort());
  await ctx.addInitScript((a) => { try { localStorage.setItem("gs:account", JSON.stringify(a.acc)); } catch {} try { if (a.mode === "coastal") localStorage.removeItem("gs:appearance"); else localStorage.setItem("gs:appearance", a.mode); } catch {} }, { acc: { id: acc.accountId, secret: acc.secret, name: "Sam", username: acc.username }, mode });

  // Golf drawer — sample + multi-scroll.
  const g = await ctx.newPage();
  await openGolf(g);
  const golfSample = await g.evaluate(SAMPLE, { panelSel: ".drawer", rowSel: ".drawer-nav button", sepSel: ".drawer-sep", backSel: ".drawer-wrap" });
  await g.screenshot({ path: join(SHOTS, `parity_golf_${mode}.png`) }).catch(() => {});
  await g.keyboard.press("Escape"); await g.waitForTimeout(250); // close the drawer opened at load
  for (const sp of ["top", "middle", "bottom"]) await overlayAtScroll(g, sp, mode, "golf", ".drawer", ".gs-topbar-btn", ".drawer-wrap", ".seg.big", true);
  await g.close();

  // Course-management drawer — sample + multi-scroll.
  const c = await ctx.newPage();
  await openCm(c);
  const cmSample = await c.evaluate(SAMPLE, { panelSel: ".cm-drawer-panel", rowSel: ".cm-nav button", sepSel: ".cm-navlbl", backSel: ".drawer-wrap" });
  await c.screenshot({ path: join(SHOTS, `parity_cm_${mode}.png`) }).catch(() => {});
  await c.goto(`${base}/#/org`, { waitUntil: "load" }); await c.waitForTimeout(1600);
  for (const sp of ["top", "middle", "bottom"]) await overlayAtScroll(c, sp, mode, "cm", ".cm-drawer-panel", ".cm-hamb", ".drawer-wrap", ".cm-main", true);
  await c.close();

  samples[mode] = { golf: golfSample, cm: cmSample };

  // Computed-value PARITY: the two drawers must match each other.
  const G = golfSample, C = cmSample;
  if (G && C) {
    ok(near(G.width, C.width, 2), `[${mode}] drawer width matches (golf ${G.width} vs cm ${C.width})`);
    ok(G.rowPad === C.rowPad, `[${mode}] row padding matches (${G.rowPad} vs ${C.rowPad})`);
    ok(G.rowMin === C.rowMin, `[${mode}] row min-height matches (${G.rowMin} vs ${C.rowMin})`);
    ok(G.rowFont === C.rowFont, `[${mode}] row font-size matches (${G.rowFont} vs ${C.rowFont})`);
    ok(G.rowGap === C.rowGap, `[${mode}] row gap matches (${G.rowGap} vs ${C.rowGap})`);
    ok(G.iconColor === C.iconColor, `[${mode}] icon color matches (${G.iconColor} vs ${C.iconColor})`);
    ok(G.surfaceImg === C.surfaceImg && G.surfaceColor === C.surfaceColor, `[${mode}] drawer surface matches (img ${G.surfaceImg}|${C.surfaceImg} color ${G.surfaceColor}|${C.surfaceColor})`);
    ok(G.backdrop === C.backdrop, `[${mode}] backdrop color matches (${G.backdrop} vs ${C.backdrop})`);
    // Course-mgmt uses a flat nav (no section headings — its own menu organization, preserved). When it does
    // render a heading it must match golf's; both are styled from the same --drawer-sep tokens by construction.
    ok(!C.sepFont || (G.sepFont === C.sepFont && G.sepColor === C.sepColor), `[${mode}] section heading matches when present (golf ${G.sepFont}/${G.sepColor}, cm ${C.sepFont || "flat nav"})`);
  } else ok(false, `[${mode}] both drawers sampled`);

  // Battery: the drawer surface must be FLAT (no gradient).
  if (mode === "lowpower" && G) ok(G.surfaceImg === "none", `[battery] golf drawer surface has no gradient (${G.surfaceImg})`);
  if (mode === "lowpower" && C) ok(C.surfaceImg === "none", `[battery] cm drawer surface has no gradient (${C.surfaceImg})`);

  await ctx.close();
}

// --- Desktop navigation remains functional ---
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline/, (r) => r.abort());
  await ctx.addInitScript((a) => { try { localStorage.setItem("gs:account", JSON.stringify(a)); } catch {} }, { id: acc.accountId, secret: acc.secret, name: "Sam", username: acc.username });
  const d = await ctx.newPage();
  await d.goto(`${base}/#/org`, { waitUntil: "load", timeout: 20000 });
  await d.waitForTimeout(2000);
  const desk = await d.evaluate(() => { const side = document.querySelector(".cm-side"); const hamb = document.querySelector(".cm-hamb"); const navBtns = document.querySelectorAll(".cm-nav button").length; return { sidePos: side ? getComputedStyle(side).position : null, sideVisible: !!side && side.getBoundingClientRect().left >= -1 && side.getBoundingClientRect().width > 100, hambHidden: !hamb || getComputedStyle(hamb).display === "none", navBtns }; });
  ok(desk.sidePos === "sticky" || desk.sidePos === "static" || desk.sidePos === "relative", `[desktop] course-mgmt sidebar is persistent (pos ${desk.sidePos})`);
  ok(desk.sideVisible, `[desktop] course-mgmt sidebar visible in-flow`);
  ok(desk.hambHidden, `[desktop] hamburger hidden on desktop`);
  ok(desk.navBtns >= 3, `[desktop] course-mgmt nav destinations present (${desk.navBtns})`);
  await d.goto(`${base}/#/`, { waitUntil: "load" }); await d.waitForTimeout(700);
  // [DESK8] #24 — at >= 1024 px the golfer menu is a persistent rail (the same GolferNavItems), so the top-bar hamburger
  // would duplicate it: the old assertion ("golf top-bar menu button present" at 1280) validated the phone column
  // the reviewer rejected. The intent — desktop golf navigation remains functional — is asserted on the rail.
  const rail = await d.evaluate(() => ({ rail: !!document.querySelector(".dk-rail"), items: document.querySelectorAll(".dk-rail .drawer-nav button").length, hamb: [...document.querySelectorAll(".gs-topbar-btn")].some((b) => b.offsetParent && getComputedStyle(b).visibility !== "hidden") }));
  ok(rail.rail && rail.items >= 8 && !rail.hamb, `[desktop] golf navigation is a persistent rail with every destination, no duplicate hamburger (${JSON.stringify(rail)})`);
  await ctx.close();
}

// --- Keyboard: open via keyboard, Escape closes, focus restored to trigger ---
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 780 } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline/, (r) => r.abort());
  await ctx.addInitScript((a) => { try { localStorage.setItem("gs:account", JSON.stringify(a)); } catch {} }, { id: acc.accountId, secret: acc.secret, name: "Sam", username: acc.username });
  const k = await ctx.newPage();
  await k.goto(`${base}/#/`, { waitUntil: "load", timeout: 20000 }); await k.waitForTimeout(800);
  await k.locator(".gs-topbar-btn").first().focus();
  await k.keyboard.press("Enter"); await k.waitForTimeout(300);
  ok(await k.locator(".drawer").first().isVisible().catch(() => false), `[kbd] golf drawer opens from the keyboard`);
  // Focus containment: Tab repeatedly and confirm focus never leaves the open panel.
  let trapped = true;
  for (let i = 0; i < 12; i++) { await k.keyboard.press("Tab"); if (!(await k.evaluate(() => { const d = document.querySelector(".drawer"); return !!d && d.contains(document.activeElement); }))) { trapped = false; break; } }
  ok(trapped, `[kbd] Tab focus stays trapped within the open golf drawer`);
  await k.evaluate(() => { const f = document.querySelector(".drawer button"); f && f.focus(); });
  await k.keyboard.down("Shift"); await k.keyboard.press("Tab"); await k.keyboard.up("Shift");
  ok(await k.evaluate(() => document.querySelector(".drawer")?.contains(document.activeElement)), `[kbd] Shift+Tab from first control wraps inside the panel`);
  await k.keyboard.press("Escape"); await k.waitForTimeout(300);
  ok(!(await k.locator(".drawer-wrap").count()), `[kbd] Escape closes the golf drawer`);
  ok(await k.evaluate(() => document.activeElement?.classList.contains("gs-topbar-btn")), `[kbd] focus restored to the golf menu trigger`);
  await k.close();
  const kc = await ctx.newPage();
  await kc.goto(`${base}/#/org`, { waitUntil: "load" }); await kc.waitForTimeout(2000); await kc.waitForSelector(".cm-hamb", { timeout: 6000 }).catch(() => {});
  await kc.locator(".cm-hamb").first().focus();
  await kc.keyboard.press("Enter"); await kc.waitForTimeout(300);
  ok(await kc.evaluate(() => !!document.querySelector(".cm-drawer-panel")), `[kbd] course-mgmt drawer opens from the keyboard`);
  await kc.keyboard.press("Escape"); await kc.waitForTimeout(300);
  ok(await kc.evaluate(() => !document.querySelector(".cm-drawer-panel")), `[kbd] Escape closes the course-mgmt drawer`);
  ok(await kc.evaluate(() => document.activeElement?.classList.contains("cm-hamb")), `[kbd] focus restored to the course-mgmt trigger`);
  await kc.close();
  await ctx.close();
}

await browser.close(); server.close(); await mf.dispose();
console.log(`GS2 drawer parity + a11y: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
