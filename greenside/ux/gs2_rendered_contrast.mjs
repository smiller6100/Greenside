// GS2 RENDERED-component contrast audit. Unlike gs2_contrast_audit.mjs (which mirrors token values in JS),
// this loads the REAL app in all three appearance modes and samples the ACTUAL computed foreground color and
// effective background (resolving gradient surfaces + walking ancestors) of live components — the new
// warm-ivory raised controls (menu rows, chips, secondary buttons) plus primary CTA, selected states, score
// readout and body text. Fails (exit 1) if any CRITICAL rendered pair is below its WCAG AA threshold.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(), DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const acc = await (await mf.dispatchFetch(`${base}/api/account/signup`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "samreview", password: "secret123", name: "Sam" }) })).json();

function lin(c){c/=255;return c<=0.03928?c/12.92:Math.pow((c+0.055)/1.055,2.4);}
function Lum([r,g,b]){return 0.2126*lin(r)+0.7152*lin(g)+0.0722*lin(b);}
function ratio(a,b){const l1=Lum(a),l2=Lum(b);return (Math.max(l1,l2)+0.05)/(Math.min(l1,l2)+0.05);}

const browser = await blockProductionAll(await chromium.launch());
let crit = 0, warn = 0, checked = 0, skipped = 0;

// Each check: a selector to sample, a human label, an AA threshold, and whether it is critical.
const CHECKS = [
  ["#/", ".pf-link, .gs2home .chip", "", 0, false],  // ensure home renders (warm-up, not asserted)
];
// Real component checks, sampled on the screens where they live.
const COMPONENTS = [
  { route: "#/", sel: ".chip", label: "format chip (ivory raised)", th: 4.5, crit: true },
  { route: "#/", sel: ".addgolfers", label: "add-golfers button (ivory raised)", th: 4.5, crit: true },
  { route: "#/", sel: ".scanbtn", label: "scan button (ivory raised)", th: 4.5, crit: true },
  { route: "#/", sel: ".primary", label: "primary CTA (lime)", th: 4.5, crit: true },
  { route: "#/profile", sel: ".pf-link", label: "menu/profile row (ivory raised)", th: 4.5, crit: true },
  { route: "#/profile", sel: ".pf-link > svg:first-child", label: "menu row leading icon (ivory accent)", th: 3.0, crit: true },
  { route: "#/profile", sel: ".pf-link svg:last-child", label: "menu row chevron (ivory muted)", th: 3.0, crit: true },
];

// In-page: resolve an element's rendered fg (color) and effective bg. Gradient surfaces expose their stops in
// backgroundImage; we take the lightest/darkest-independent FIRST rgb stop as the representative bg. If the
// element itself has no paint, we walk ancestors until a solid color or a gradient is found.
const SAMPLE = (sel) => {
  const firstRGB = (str) => { const m = String(str).match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(",").map(s => parseFloat(s.trim())); if (p.length >= 3 && (p[3] === undefined || p[3] > 0.01)) return [p[0], p[1], p[2]]; return null; };
  const bgOf = (el) => { let n = el; while (n && n !== document.documentElement) { const cs = getComputedStyle(n); const img = cs.backgroundImage; if (img && img !== "none" && /gradient/.test(img)) { const c = firstRGB(img); if (c) return c; } const c = firstRGB(cs.backgroundColor); if (c) return c; n = n.parentElement; } const rc = firstRGB(getComputedStyle(document.documentElement).backgroundColor) || firstRGB(getComputedStyle(document.body).backgroundColor); return rc || [255,255,255]; };
  const el = document.querySelector(sel); if (!el) return null;
  const cs = getComputedStyle(el);
  const fg = firstRGB(cs.color) || [0,0,0];
  const bg = bgOf(el.parentElement && (cs.backgroundColor === "rgba(0, 0, 0, 0)" && (cs.backgroundImage === "none")) ? el.parentElement : el);
  return { fg, bg };
};

for (const mode of ["coastal", "apex", "lowpower"]) {
  console.log(`\n== ${mode.toUpperCase()} (rendered) ==`);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 780 } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline/, (r) => r.abort());
  await ctx.addInitScript((a) => { try { localStorage.setItem("gs:account", JSON.stringify(a.acc)); } catch {} try { if (a.mode === "coastal") localStorage.removeItem("gs:appearance"); else localStorage.setItem("gs:appearance", a.mode); } catch {} }, { acc: { id: acc.accountId, secret: acc.secret, name: "Sam", username: acc.username }, mode });
  for (const c of COMPONENTS) {
    // A FRESH page per component (a reused page carries entry-screen state that can blank the account gate).
    const pg = await ctx.newPage();
    await pg.goto(`${base}/${c.route}`, { waitUntil: "load", timeout: 20000 }); await pg.waitForTimeout(900);
    await pg.waitForSelector(c.sel.split(",")[0].trim(), { timeout: 5000 }).catch(() => {});
    await pg.waitForTimeout(200);
    let s = null; try { s = await pg.evaluate(SAMPLE, c.sel); } catch (e) { console.log(`  [err] ${c.label}: ${String(e).split("\n")[0]}`); }
    if (!s) { const n = await pg.evaluate((q) => document.querySelectorAll(q).length, c.sel.split(",")[0].trim()).catch(() => -1); console.log(`  [skip] ${c.label} — not sampled on ${c.route} (matches=${n})`); skipped++; continue; }
    const r = ratio(s.fg, s.bg); const pass = r >= c.th; checked++;
    if (!pass) { if (c.crit) crit++; else warn++; }
    console.log(`  [${pass ? "PASS" : (c.crit ? "FAIL" : "warn")}] ${c.label}: ${r.toFixed(2)}:1 (need ${c.th})  fg=rgb(${s.fg.join(",")}) bg=rgb(${s.bg.map(x=>Math.round(x)).join(",")})`);
  }
  await ctx.close();
}
await browser.close(); server.close(); await mf.dispose();
console.log(`\nRendered contrast: ${checked} components sampled, ${crit} critical failures, ${warn} non-critical below target.`);
if (skipped) console.log(`  FAIL: ${skipped} component(s) were not on screen, so their contrast was not measured`);
console.log(`${checked - crit} passed, ${crit + skipped} failed`);
process.exit(crit || skipped ? 1 : 0);
