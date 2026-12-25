// P12F — EVIDENCE script, NOT a gate (it depends on third-party hosts): the mapping workspace against the REAL base-map
// services, server.arcgisonline.com (Esri World Imagery) and tile.openstreetmap.org, in the running app (built SPA +
// real worker in miniflare, Marquette GC OpenStreetMap fixture for the geometry). It proves that real tiles load,
// decode and are painted under the geometry, on a phone and a desktop viewport, and that the layer switch works.
// The deterministic gate is ux/p12f_workspace_journey_app_test.mjs (local synthetic tiles).
// Only the two tile hosts are reachable from the page; the production site is blocked (ux/p12_netguard.mjs).
// Run: npx vite build && npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node ux/p12f_imagery_live_check.mjs
// Behind an HTTPS proxy (HTTPS_PROXY set) the browser is started through it. WebKit is used as well when installed.
import { boot, OSM, CLUB, decodePng, regionStats, ROOT } from "./p12f_boot.mjs";
import { blockProduction } from "./p12_netguard.mjs";
import { mkdirSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium, webkit } = pw;
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) { PASS++; console.log("  ok:", m); } else { FAIL++; console.log("  FAIL:", m); } };
const SHOTS = join(ROOT, "docs", "review", "p12", "final"); mkdirSync(SHOTS, { recursive: true });
console.log("P12F live imagery check (real Esri World Imagery and OpenStreetMap tiles; evidence only, not a gate)");
const B = await boot(Number(process.env.P12F_LIVE_PORT) || 8923);
const holeWays = OSM.elements.filter((e) => e.tags.golf === "hole"); const pars = {}; for (const w of holeWays.filter((w) => w.geometry[0].lat < 46.5312)) pars[Number(w.tags.ref)] = Number(w.tags.par);
const H = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: pars[i + 1], si: i + 1 }));
const C = await B.up({ name: "Marquette Gc — Greywalls", where: "Marquette, MI", holes: H, tees: [{ name: "White", holes: H }], source: "provider", coordSrc: "provider", ...CLUB });
{ const o = await B.adm(`/api/admin/courses/osmcourses?id=${C.id}`); const pick = o.courses.find((x) => /Greywalls/.test(x.name || "")); const r = await B.adm("/api/admin/courses/mapedit", { id: C.id, baseVersion: 0, useOsm: { osmId: pick.osmId, sig: pick.sig }, reason: "setup: the OSM course" }); if (!r.ok) throw new Error("setup failed"); }
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy; const launch = proxy ? { proxy: { server: proxy, bypass: "127.0.0.1,localhost" } } : {};
const engines = [["chromium", chromium]];
const pwb = process.env.PLAYWRIGHT_BROWSERS_PATH || "/opt/pw-browsers"; const hasWebkit = existsSync(pwb) && readdirSync(pwb).some((d) => /^webkit/.test(d));
if (hasWebkit) engines.push(["webkit", webkit]); else console.log("  note: WebKit is not installed here; this run is Chromium only (iOS Safari is NOT covered by it)");
const ALLOW = /^https:\/\/(server\.arcgisonline\.com|tile\.openstreetmap\.org)\//;
for (const [ename, eng] of engines) {
  const browser = await eng.launch(launch);
  for (const [W, Hh, mobile] of [[390, 844, true], [1280, 800, false]]) {
    const tag = `${ename} ${W}`;
    const ctx = await browser.newContext({ viewport: { width: W, height: Hh }, deviceScaleFactor: mobile ? 2 : 1, hasTouch: mobile, ...(mobile && ename === "chromium" ? { isMobile: true } : {}), ignoreHTTPSErrors: !!proxy });
    const seen = { sat: [], street: [], failed: [] };
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => (ALLOW.test(r.request().url()) ? r.continue() : r.abort()));
    await blockProduction(ctx);
    const pg = await ctx.newPage(); pg.on("pageerror", (e) => { FAIL++; console.log("  PAGEERR", String(e).slice(0, 200)); });
    pg.on("response", (r) => { const u = r.url(); if (/arcgisonline/.test(u)) seen.sat.push([r.status(), r.headers()["content-type"]]); else if (/tile\.openstreetmap/.test(u)) seen.street.push([r.status(), r.headers()["content-type"]]); });
    pg.on("requestfailed", (r) => { if (ALLOW.test(r.url())) seen.failed.push(r.url().slice(0, 100) + " " + (r.failure()?.errorText || "")); });
    await pg.goto(`${B.base}/#/admin/course/${C.id}/map?hole=7`, { waitUntil: "load" });
    await pg.locator(".admin-pw").fill("K"); await pg.getByRole("button", { name: "Log in" }).click();
    await pg.locator('.mw-canvas[data-img="ok"]').waitFor({ timeout: 30000 }).catch(() => {});
    await pg.waitForFunction(() => { const t = [...document.querySelectorAll(".mw-tile")]; return t.length > 0 && t.every((i) => i.complete && i.getAttribute("data-st") !== "wait"); }, null, { timeout: 30000 }).catch(() => {});
    const tl = await pg.evaluate(() => [...document.querySelectorAll(".mw-tile")].map((i) => ({ w: i.naturalWidth, st: i.getAttribute("data-st"), src: i.currentSrc })));
    ok(tl.length >= 4 && tl.every((t) => t.w === 256 && t.st === "ok") && seen.sat.length >= tl.length && seen.sat.every((s) => s[0] === 200 && /^image\//.test(s[1] || "")), `${tag}: ${tl.length} Esri World Imagery tiles answered 200 image/* and decoded at 256px (naturalWidth > 0); ${seen.failed.length} failed`);
    ok(/^https:\/\/server\.arcgisonline\.com\/ArcGIS\/rest\/services\/World_Imagery\/MapServer\/tile\/\d+\/\d+\/\d+$/.test(tl[0]?.src || ""), `${tag}: tile address is z/y/x on the World Imagery service (${(tl[0]?.src || "").slice(-28)})`);
    await pg.evaluate(() => document.querySelector(".mw-canvas").scrollIntoView({ block: "center" })); await pg.waitForTimeout(400);
    const bb = await pg.locator(".mw-canvas").boundingBox(); const dpr = mobile ? 2 : 1;
    const img = decodePng(await pg.screenshot({ clip: { x: Math.round(bb.x), y: Math.round(bb.y), width: Math.round(bb.width), height: Math.round(bb.height) } }));
    const rs = regionStats(img, 80 * dpr, 80 * dpr, img.w - 80 * dpr, img.h - 80 * dpr, 4);
    ok(rs.colours > 300 && rs.sd > 10, `${tag}: the canvas is photographic imagery, not a flat colour (${rs.colours} distinct colours, brightness spread ${rs.sd.toFixed(1)})`);
    const g = await pg.evaluate(() => { const c = document.querySelector(".mw-canvas").getBoundingClientRect(); const p = (s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return [r.x + r.width / 2 - c.x, r.y + r.height / 2 - c.y, c.width, c.height]; }; return { tee: p(".mw-handle.tee"), pin: p(".mw-handle.pin"), line: !!document.querySelector(".mw-line"), attr: document.querySelector('[data-testid="mw-attr"]').textContent }; });
    const teePx = g.tee && img.px(g.tee[0] * dpr, g.tee[1] * dpr), pinPx = g.pin && img.px(g.pin[0] * dpr, g.pin[1] * dpr);
    ok(!!g.tee && !!g.pin && g.line && g.tee[1] > g.pin[1] && g.tee[0] > 0 && g.tee[0] < g.tee[2] && g.pin[1] > 0 && teePx[2] > 220 && teePx[0] < 170 && pinPx[0] > 220 && pinPx[2] < 90, `${tag}: hole 7's geometry is drawn over the imagery, tee below the green (tee pixel ${teePx}, flag pixel ${pinPx})`);
    ok(/Esri/.test(g.attr) && /OpenStreetMap contributors/.test(g.attr), `${tag}: attribution shown (${g.attr})`);
    await pg.screenshot({ path: join(SHOTS, `live_esri_hole7_${ename}_${W}.png`) });
    await pg.locator('[data-testid="mw-layer"]').click(); await pg.locator('.mw-canvas[data-layer="street"][data-img="ok"]').waitFor({ timeout: 30000 }).catch(() => {});
    await pg.waitForFunction(() => { const t = [...document.querySelectorAll(".mw-tile")]; return t.length > 0 && t.every((i) => i.complete && i.getAttribute("data-st") !== "wait"); }, null, { timeout: 30000 }).catch(() => {});
    const sl = await pg.evaluate(() => [...document.querySelectorAll(".mw-tile")].map((i) => ({ w: i.naturalWidth, st: i.getAttribute("data-st"), src: i.currentSrc })));
    ok(sl.length >= 4 && sl.every((t) => t.w === 256 && t.st === "ok" && /^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/.test(t.src)) && seen.street.every((s) => s[0] === 200), `${tag}: the street-map layer: ${sl.length} OpenStreetMap tiles answered 200 and decoded (statuses ${[...new Set(seen.street.map((s) => s[0]))]}; ${sl.filter((t) => t.st !== "ok").length} not painted; ${seen.failed.length} failed ${seen.failed.slice(0, 2)})`);
    await pg.waitForTimeout(300); await pg.screenshot({ path: join(SHOTS, `live_osm_hole7_${ename}_${W}.png`) });
    await ctx.close();
  }
  await browser.close();
}
await B.close();
console.log(`\nP12F live imagery check: ${PASS} passed, ${FAIL} failed${hasWebkit ? "" : " (Chromium only)"}`);
process.exit(FAIL ? 1 : 0);
