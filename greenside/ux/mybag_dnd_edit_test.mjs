// My Bag — drag-and-drop reorder + edit/delete-in-edit, driven in a REAL browser against the built app (#/bag).
// Prereqs (from greenside/): npx vite build && npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
// Run: node ux/mybag_dnd_edit_test.mjs
// Covers: handle-only drag (mouse + touch via CDP), row-body swipe never reorders, auto-scroll on a long bag,
// keyboard reorder + live announcements, Edit opens the SAME add form prefilled, editing every field keeps the
// club id, validation, unit preference, delete-in-edit confirmation (cancel keeps the club), live re-render of
// downstream consumers (club rec + shot selector), WCAG contrast in all three appearances, 44px targets.
// Screenshots (deviceScaleFactor 2) -> docs/review/mybag/.
import { blockProduction } from "./p12_netguard.mjs";
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync, unlinkSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import { build } from "/opt/npm-tools/node_modules/esbuild/lib/main.js";
import { freePort } from "./free_port.mjs";
import { evidenceDir } from "./evidence_dir.mjs";

let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "mybag"); mkdirSync(SHOTS, { recursive: true });
if (!existsSync(join(DIST, "index.html")) || !existsSync(join(ROOT, "worker_bundle.mjs"))) { console.log("build first (see header)"); process.exit(1); }

const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;

// Reactivity harness bundle (real MyBag + real consumers), served at /__bagharness.html.
const HB = join(ROOT, "ux", "_bag_reactivity_bundle.js");
await build({ entryPoints: [join(ROOT, "ux", "_bag_reactivity_harness.tsx")], bundle: true, format: "iife", outfile: HB, logLevel: "silent",
  jsx: "automatic", loader: { ".tsx": "tsx", ".ts": "ts" }, define: { "process.env.NODE_ENV": '"production"' } });
const cssFile = (readFileSync(join(DIST, "index.html"), "utf8").match(/assets\/index-[^"]+\.css/) || [])[0];

const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => { try {
  const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
  if (u.pathname === "/__bagharness.html") { res.setHeader("content-type", "text/html"); res.end(`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/${cssFile}"></head><body><div id="root"></div><script src="/__bagharness.js"></script></body></html>`); return; }
  if (u.pathname === "/__bagharness.js") { res.setHeader("content-type", "text/javascript"); res.end(readFileSync(HB)); return; }
  if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; }
  let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
  res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p));
} catch (e) { res.statusCode = 500; res.end(String(e)); } });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;

// ---- fixtures ----
const T = 1_700_000_000_000;
const STD = [
  ["cdr", "driver", "Driver", null, 250, 270], ["c3w", "wood", "3 wood", 15, 225, 240], ["c4h", "hybrid", "4 hybrid", 22, 200, 210],
  ["c5", "iron", "5 iron", 26, 180, 188], ["c6", "iron", "6 iron", 30, 165, 172], ["c7", "iron", "7 iron", 34, 150, 158],
  ["c8", "iron", "8 iron", 38, 140, 146], ["c9", "iron", "9 iron", 42, 130, 135], ["cpw", "wedge", "Pitching wedge", 46, 115, 118],
  ["cgw", "wedge", "Gap wedge", 50, 100, 103], ["csw", "wedge", "Sand wedge", 56, 85, 87], ["cpt", "putter", "Putter", null, null, null],
];
const mkBag = (rows) => rows.map(([id, type, name, loft, carry, total], i) => ({ id, type, name, loft, carry, total, order: i + 1, updatedAt: T }));
const LONG = mkBag([...STD.slice(0, 11), ...Array.from({ length: 13 }, (_, i) => [`cx${i}`, "custom", `Practice club ${i + 1}`, 20 + i, 60 + i * 5, null]), STD[11]]);
const NAMES12 = STD.map((r) => r[2]);

const browser = await chromium.launch();
async function mkCtx(viewport, opts = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, serviceWorkers: "block", ...opts });
  await blockProduction(ctx); // the app falls back to its production socket host: never contacted from a test
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline/, (r) => r.abort());
  return ctx;
}
async function openBag(pg, bag, extra = {}) {
  await pg.goto(`${base}/#/`, { waitUntil: "load" });
  await pg.evaluate(([b, x]) => { localStorage.clear(); localStorage.setItem("gs:bag", JSON.stringify(b)); for (const [k, v] of Object.entries(x)) localStorage.setItem(k, v); }, [bag, extra]);
  await pg.goto(`${base}/#/bag`, { waitUntil: "load" });
  await pg.reload({ waitUntil: "load" });
  await pg.locator(".mybag .bagrow").first().waitFor({ timeout: 10000 });
  await pg.waitForTimeout(200);
}
const domOrder = (pg) => pg.$$eval(".mybag .bagrow .bagrow-nm", (els) => els.map((e) => e.textContent));
const storedAlive = (pg) => pg.evaluate(() => JSON.parse(localStorage.getItem("gs:bag") || "[]").filter((c) => !c.removedAt || c.updatedAt > c.removedAt).sort((a, b) => a.order - b.order));
const storedOrder = async (pg) => (await storedAlive(pg)).map((c) => c.name);
const center = async (loc) => { const b = await loc.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, b }; };
const rowOf = (pg, name) => pg.locator(".mybag .bagrow", { has: pg.locator(".bagrow-nm", { hasText: new RegExp(`^${name}$`) }) }).first();
const gripOf = (pg, name) => rowOf(pg, name).locator(".bagrow-grip");
const live = (pg) => pg.locator('[data-testid="bag-live"]').textContent();
const shot = (pg, name, opts = {}) => pg.screenshot({ path: join(SHOTS, name), ...opts }).catch((e) => console.log("  (screenshot failed)", name, e.message));

// Touch helpers via CDP (real touch input -> pointerType "touch").
async function touchDrag(pg, cdp, from, to, { steps = 14, holdAtEndMs = 0, release = true } = {}) {
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: from.x, y: from.y }] });
  await pg.waitForTimeout(60);
  for (let i = 1; i <= steps; i++) {
    const x = from.x + ((to.x - from.x) * i) / steps, y = from.y + ((to.y - from.y) * i) / steps;
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y }] });
    await pg.waitForTimeout(16);
  }
  if (holdAtEndMs) {
    const until = Date.now() + holdAtEndMs;
    while (Date.now() < until) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: to.x, y: to.y + (Date.now() % 2) }] }); await pg.waitForTimeout(40); }
  }
  if (release) { await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await pg.waitForTimeout(250); }
}

// Contrast helpers (WCAG relative luminance, alpha composited over the effective ancestor background).
const CONTRAST_FN = `(() => {
  const parse = (s) => { const m = s.match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const p = m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const over = (top, bot) => ({ r: top.r * top.a + bot.r * (1 - top.a), g: top.g * top.a + bot.g * (1 - top.a), b: top.b * top.a + bot.b * (1 - top.a), a: 1 });
  const bgOf = (el) => { const stack = []; for (let n = el; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c && c.a > 0) { stack.push(c); if (c.a >= 1) break; } }
    let acc = { r: 255, g: 255, b: 255, a: 1 }; for (let i = stack.length - 1; i >= 0; i--) acc = over(stack[i], acc); return acc; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  return (el) => { const bg = bgOf(el); const fg0 = parse(getComputedStyle(el).color); const fg = fg0.a < 1 ? over(fg0, bg) : fg0; const L1 = lum(fg), L2 = lum(bg); return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05); };
})()`;
async function contrastReport(pg) {
  return pg.evaluate((fnSrc) => {
    const cr = eval(fnSrc);
    const row = document.querySelector(".mybag .bagrow");
    const pick = (sel) => row.querySelector(sel);
    const out = {};
    for (const [k, sel] of [["name", ".bagrow-nm"], ["meta", ".bagrow-meta"], ["carry", ".bagrow-d b"], ["carryUnit", ".bagrow-d span"], ["handle", ".bagrow-grip"], ["edit", ".bagrow-edit"]]) { const el = pick(sel); out[k] = el ? Math.round(cr(el) * 100) / 100 : null; }
    return out;
  }, CONTRAST_FN);
}
async function setAppearance(pg, a) {
  await pg.evaluate((a) => { const el = document.documentElement; if (a === "coastal") el.removeAttribute("data-appearance"); else el.setAttribute("data-appearance", a); localStorage.setItem("gs:appearance", a); }, a);
  await pg.waitForTimeout(150);
}
async function targets44(pg, label) {
  const sizes = await pg.$$eval(".mybag .bagrow .bagrow-grip, .mybag .bagrow .bagrow-edit", (els) => els.map((e) => { const r = e.getBoundingClientRect(); return [r.width, r.height]; }));
  ok(sizes.length > 0 && sizes.every(([w, h]) => w >= 44 && h >= 44), `${label}: every handle + Edit button is >= 44x44 (${JSON.stringify(sizes.slice(0, 2))})`);
}

// =============================================================================================================
// 1) MOBILE (390x844, touch)
// =============================================================================================================
{
  const ctx = await mkCtx({ width: 390, height: 844 }, { hasTouch: true, isMobile: true });
  const pg = await ctx.newPage();
  const cdp = await ctx.newCDPSession(pg);
  await openBag(pg, mkBag(STD));
  ok(JSON.stringify(await domOrder(pg)) === JSON.stringify(NAMES12), "mobile: bag renders in stored order");

  // Row anatomy: handle + Edit per row; no arrows and no delete on the row itself.
  const rows = await pg.locator(".mybag .bagrow").count();
  ok(rows === 12, `mobile: 12 rows (${rows})`);
  ok(await pg.locator(".mybag .bagrow .bagrow-grip").count() === 12, "mobile: every row has a drag handle");
  ok(await pg.locator(".mybag .bagrow .bagrow-grip svg.lucide-grip-vertical").count() === 12, "mobile: handle uses the lucide GripVertical icon");
  ok(await pg.locator(".mybag .bagrow .bagrow-edit").count() === 12, "mobile: every row has an Edit button");
  ok(await pg.getByRole("button", { name: "Edit 7 iron", exact: true }).count() === 1, 'mobile: Edit button is labelled "Edit 7 iron"');
  ok(await pg.locator('.mybag .bagrow button[aria-label*="move" i], .mybag .bagrow .bagrow-ord').count() === 0, "mobile: no up/down arrows on rows");
  ok(await pg.locator('.mybag .bagrow button[aria-label*="remove" i], .mybag .bagrow .bagrow-x').count() === 0, "mobile: no delete button on rows");
  ok(await pg.$eval(".mybag .bagrow-grip", (e) => getComputedStyle(e).touchAction) === "none", "mobile: handle has touch-action:none");
  ok(await pg.$eval(".mybag .bagrow-txt", (e) => getComputedStyle(e).touchAction) !== "none", "mobile: row body keeps native touch scrolling");
  ok(await pg.$eval(".mybag .bagrow-grip", (e) => e.tagName === "BUTTON" && e.tabIndex === 0), "mobile: handle is a focusable button");
  await targets44(pg, "mobile");
  const hOverflow = await pg.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  ok(!hOverflow, "mobile: no horizontal overflow");

  // Screenshots in each appearance + contrast.
  for (const a of ["coastal", "apex", "lowpower"]) {
    await setAppearance(pg, a);
    await pg.evaluate(() => window.scrollTo(0, 0));
    await shot(pg, `mobile_${a}.png`);
    const c = await contrastReport(pg);
    for (const [k, v] of Object.entries(c)) ok(v != null && v >= 4.5, `contrast ${a} ${k} >= 4.5:1 (got ${v})`);
  }
  await setAppearance(pg, "coastal");

  // Touch drag via the HANDLE: Driver (index 0) -> below 4 hybrid (index 2).
  const g0 = await center(gripOf(pg, "Driver"));
  const r2 = await center(rowOf(pg, "4 hybrid"));
  await touchDrag(pg, cdp, g0, { x: g0.x, y: r2.y + 8 });
  const afterTouch = await domOrder(pg);
  ok(afterTouch[2] === "Driver" && afterTouch[0] === "3 wood", `touch drag via handle reorders (Driver now #${afterTouch.indexOf("Driver") + 1}: ${afterTouch.slice(0, 4).join(", ")})`);
  ok(JSON.stringify(await storedOrder(pg)) === JSON.stringify(afterTouch), "touch drag persists the order to bag storage");
  ok(/Driver moved to position 3 of 12/.test(await live(pg)), `touch drop is announced (${await live(pg)})`);
  const ids1 = (await storedAlive(pg)).map((c) => c.id);
  ok(new Set(ids1).size === 12 && ids1.includes("cdr"), "reorder keeps every club id");
  const drv = (await storedAlive(pg)).find((c) => c.id === "cdr");
  ok(drv.orderAt > T && drv.updatedAt === T, "reorder stamps the order clock (orderAt) without touching the content clock");
  await pg.reload({ waitUntil: "load" }); await pg.locator(".mybag .bagrow").first().waitFor();
  ok(JSON.stringify(await domOrder(pg)) === JSON.stringify(afterTouch), "touch-drag order persists across reload");

  // Swiping on a row BODY never reorders (it scrolls).
  const before = await domOrder(pg);
  const body = await center(rowOf(pg, "6 iron").locator(".bagrow-txt"));
  await touchDrag(pg, cdp, body, { x: body.x, y: body.y - 220 });
  await touchDrag(pg, cdp, { x: body.x, y: 300 }, { x: body.x, y: 520 });
  ok(JSON.stringify(await domOrder(pg)) === JSON.stringify(before), "swiping on a row body does NOT reorder");
  ok(JSON.stringify(await storedOrder(pg)) === JSON.stringify(before), "swiping on a row body does NOT change stored order");

  // Mid-drag screenshot (lifted row + placeholder), then cancel by dropping back in place.
  await pg.evaluate(() => window.scrollTo(0, 0)); await pg.waitForTimeout(100);
  const gm = await center(gripOf(pg, "7 iron"));
  await touchDrag(pg, cdp, gm, { x: gm.x, y: gm.y - 95 }, { release: false });
  await pg.waitForTimeout(120);
  ok(await pg.locator(".mybag .bagrow.is-dragging").count() === 1, "mid-drag: the dragged row is lifted");
  ok(await pg.locator(".mybag .bagrow-ph").count() === 1, "mid-drag: a drop placeholder is shown");
  await shot(pg, "mobile_mid_drag.png");
  await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: gm.x, y: gm.y }] }); await pg.waitForTimeout(50);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await pg.waitForTimeout(250);
  ok(JSON.stringify(await domOrder(pg)) === JSON.stringify(before), "dropping back in place leaves the order unchanged");
  ok(await pg.locator(".mybag .bagrow.is-dragging, .mybag .bagrow-ph").count() === 0, "drag state clears after drop");

  // Edit sheet (mobile) screenshot + delete confirm screenshot.
  await rowOf(pg, "7 iron").locator(".bagrow-edit").click();
  await pg.locator(".bagsheet").waitFor(); await pg.waitForTimeout(500);
  await shot(pg, "mobile_edit_sheet.png");
  await pg.getByRole("button", { name: "Remove from bag" }).click();
  await shot(pg, "mobile_delete_confirm.png");
  await pg.getByRole("button", { name: "Keep club" }).click();
  await pg.getByRole("button", { name: "Cancel" }).click();

  // Auto-scroll on a long bag: drag the first club to the bottom edge and hold.
  await openBag(pg, LONG);
  await pg.evaluate(() => window.scrollTo(0, 0)); await pg.waitForTimeout(100);
  const docH = await pg.evaluate(() => document.documentElement.scrollHeight);
  ok(docH > 844 * 1.8, `long bag is taller than the viewport (${docH}px)`);
  const gl = await center(gripOf(pg, "Driver"));
  const y0 = await pg.evaluate(() => window.scrollY);
  await touchDrag(pg, cdp, gl, { x: gl.x, y: 836 }, { holdAtEndMs: 1500 });
  const y1 = await pg.evaluate(() => window.scrollY);
  ok(y1 > y0 + 200, `auto-scroll: dragging near the bottom edge scrolls the page (${y0} -> ${y1})`);
  const longOrder = await domOrder(pg);
  ok(longOrder.indexOf("Driver") > 12, `auto-scroll: club can be dropped far below the first screen (Driver -> #${longOrder.indexOf("Driver") + 1})`);
  ok(JSON.stringify(await storedOrder(pg)) === JSON.stringify(longOrder), "auto-scroll drop persists");
  await ctx.close();
}

// =============================================================================================================
// 2) DESKTOP (1280x900, mouse + keyboard) — drag, keyboard reorder, edit, validation, units, delete
// =============================================================================================================
{
  const ctx = await mkCtx({ width: 1280, height: 900 });
  const pg = await ctx.newPage();
  await openBag(pg, mkBag(STD));
  await shot(pg, "desktop_signature.png");
  await targets44(pg, "desktop");

  // Mouse drag via handle: 9 iron (#8) up above 6 iron (#5).
  const g9 = await center(gripOf(pg, "9 iron"));
  const r6 = await center(rowOf(pg, "6 iron"));
  await pg.mouse.move(g9.x, g9.y); await pg.mouse.down();
  await pg.mouse.move(g9.x, r6.y - 10, { steps: 12 }); await pg.waitForTimeout(80);
  await pg.mouse.up(); await pg.waitForTimeout(250);
  const m1 = await domOrder(pg);
  ok(m1[4] === "9 iron" && m1[5] === "6 iron", `mouse drag via handle reorders (${m1.slice(3, 8).join(", ")})`);
  ok(JSON.stringify(await storedOrder(pg)) === JSON.stringify(m1), "mouse drag persists");
  await pg.reload({ waitUntil: "load" }); await pg.locator(".mybag .bagrow").first().waitFor();
  ok(JSON.stringify(await domOrder(pg)) === JSON.stringify(m1), "mouse-drag order persists across reload");

  // Mouse drag on the row BODY does nothing.
  const bb = await center(rowOf(pg, "Driver").locator(".bagrow-txt"));
  await pg.mouse.move(bb.x, bb.y); await pg.mouse.down(); await pg.mouse.move(bb.x, bb.y + 200, { steps: 8 }); await pg.mouse.up(); await pg.waitForTimeout(150);
  ok(JSON.stringify(await domOrder(pg)) === JSON.stringify(m1), "mouse drag on row body does NOT reorder");

  // Keyboard: focus the 7 iron handle, Space, ArrowUp x3, Space.
  await setAppearance(pg, "coastal");
  const k0 = await domOrder(pg); const i7 = k0.indexOf("7 iron");
  await gripOf(pg, "7 iron").focus();
  await pg.keyboard.press("Space"); await pg.waitForTimeout(80);
  ok(/7 iron picked up/.test(await live(pg)), `keyboard: pick-up is announced (${await live(pg)})`);
  ok(await gripOf(pg, "7 iron").getAttribute("aria-pressed") === "true", "keyboard: held handle reports aria-pressed");
  await pg.keyboard.press("ArrowUp"); await pg.keyboard.press("ArrowUp"); await pg.keyboard.press("ArrowUp"); await pg.waitForTimeout(80);
  ok(new RegExp(`7 iron, position ${i7 - 2} of 12`).test(await live(pg)), `keyboard: each move is announced (${await live(pg)})`);
  ok(await pg.evaluate(() => document.activeElement?.classList.contains("bagrow-grip")), "keyboard: focus stays on the handle while moving");
  await shot(pg, "desktop_keyboard_held.png");
  await pg.keyboard.press("Space"); await pg.waitForTimeout(200);
  const k1 = await domOrder(pg);
  ok(k1.indexOf("7 iron") === i7 - 3, `keyboard: drop commits the move (${i7 + 1} -> ${k1.indexOf("7 iron") + 1})`);
  ok(new RegExp(`7 iron moved to position ${i7 - 2} of 12`).test(await live(pg)), `keyboard: drop announced "7 iron moved to position ${i7 - 2} of 12" (${await live(pg)})`);
  ok(JSON.stringify(await storedOrder(pg)) === JSON.stringify(k1), "keyboard: order persists");
  ok(await pg.evaluate(() => document.activeElement?.closest(".bagrow")?.querySelector(".bagrow-nm")?.textContent) === "7 iron", "keyboard: focus remains on the moved club's handle after drop");
  // Escape cancels.
  await gripOf(pg, "Driver").focus();
  await pg.keyboard.press("Enter"); await pg.keyboard.press("ArrowDown"); await pg.keyboard.press("ArrowDown"); await pg.keyboard.press("Escape"); await pg.waitForTimeout(150);
  ok(JSON.stringify(await domOrder(pg)) === JSON.stringify(k1), "keyboard: Escape cancels the move");
  ok(/Reorder cancelled/.test(await live(pg)), "keyboard: cancel is announced");
  ok(await pg.locator(".mybag .bagrow.is-held").count() === 0, "keyboard: no club left held after Escape");

  // Edit: opens the SAME form as Add, prefilled.
  await pg.getByRole("button", { name: "Edit 7 iron", exact: true }).click();
  const dlg = pg.getByRole("dialog");
  await dlg.waitFor();
  ok(await dlg.locator("#bagsheet-title").textContent() === "Edit 7 iron", "edit: sheet titled for the club");
  const val = (n) => dlg.locator(`[name="${n}"]`).inputValue();
  ok(await val("name") === "7 iron" && await val("type") === "iron" && await val("loft") === "34" && await val("carry") === "150" && await val("total") === "158",
    `edit: form is prefilled (${await val("name")}/${await val("type")}/${await val("loft")}/${await val("carry")}/${await val("total")})`);
  ok(await pg.evaluate(() => document.activeElement?.getAttribute("name")) === "name", "edit: focus moves into the form");
  const editFields = (await dlg.locator("input[name], select[name]").evaluateAll((els) => els.map((e) => e.name))).join(",");
  await dlg.getByRole("button", { name: "Cancel" }).click();
  ok(await pg.evaluate(() => document.activeElement?.getAttribute("aria-label")) === "Edit 7 iron", "edit: Cancel returns focus to the row's Edit button");
  await pg.getByRole("button", { name: /Add a club/ }).click();
  await dlg.waitFor();
  const addFields = (await dlg.locator("input[name], select[name]").evaluateAll((els) => els.map((e) => e.name))).join(",");
  ok(addFields === editFields && addFields === "name,type,brand,model,loft,carry,total", `add + edit use the SAME form (${addFields} | ${editFields})`);
  ok(await dlg.locator("#bagsheet-title").textContent() === "Add a club" && await val("name") === "", "add: same form, empty");
  await pg.keyboard.press("Escape");
  ok(await pg.locator(".bagsheet").count() === 0, "Escape closes the sheet");

  // Validation (name required + trimmed, loft 0-90, distances positive + sane).
  await pg.getByRole("button", { name: "Edit 7 iron", exact: true }).click(); await dlg.waitFor();
  await dlg.locator('[name="name"]').fill("   ");
  await dlg.locator('[name="loft"]').fill("95");
  await dlg.locator('[name="carry"]').fill("-5");
  await dlg.locator('[name="total"]').fill("900");
  await dlg.getByRole("button", { name: "Save changes" }).click(); await pg.waitForTimeout(100);
  const errs = await dlg.locator(".bagf-err").allTextContents();
  ok(errs.length === 4, `validation: 4 errors shown (${errs.join(" / ")})`);
  ok(await pg.locator(".bagsheet").count() === 1, "validation: invalid input keeps the sheet open");
  ok(await dlg.locator('[name="name"]').getAttribute("aria-invalid") === "true", "validation: invalid field marked aria-invalid");
  ok((await storedAlive(pg)).find((c) => c.id === "c7").name === "7 iron", "validation: nothing saved");
  await dlg.locator('[name="loft"]').fill("abc"); await dlg.locator('[name="carry"]').fill("12x");
  await dlg.getByRole("button", { name: "Save changes" }).click(); await pg.waitForTimeout(100);
  ok((await dlg.locator(".bagf-err").allTextContents()).some((t) => /Loft/.test(t)) && (await dlg.locator(".bagf-err").allTextContents()).some((t) => /Carry/.test(t)), "validation: non-numeric loft/carry rejected");
  await pg.waitForTimeout(400); await shot(pg, "desktop_edit_validation.png");

  // Edit every field and save -> same id.
  await dlg.locator('[name="name"]').fill("  7 iron   T100  ");
  await dlg.locator('[name="type"]').selectOption("custom");
  await dlg.locator('[name="brand"]').fill("Titleist");
  await dlg.locator('[name="model"]').fill("T100");
  await dlg.locator('[name="loft"]').fill("33.5");
  await dlg.locator('[name="carry"]').fill("162");
  await dlg.locator('[name="total"]').fill("171");
  await shot(pg, "desktop_edit_sheet.png");
  await dlg.getByRole("button", { name: "Save changes" }).click(); await pg.waitForTimeout(200);
  ok(await pg.locator(".bagsheet").count() === 0, "edit: save closes the sheet");
  const e7 = (await storedAlive(pg)).find((c) => c.id === "c7");
  ok(!!e7 && e7.name === "7 iron T100" && e7.type === "custom" && e7.brand === "Titleist" && e7.model === "T100" && e7.loft === 33.5 && e7.carry === 162 && e7.total === 171,
    `edit: all fields saved on the SAME id c7 (${JSON.stringify(e7)})`);
  ok((await storedAlive(pg)).length === 12 && (await pg.evaluate(() => JSON.parse(localStorage.getItem("gs:bag")).length)) === 12, "edit: no duplicate record created");
  ok(e7.updatedAt > T, "edit: content clock (updatedAt) bumped for sync");
  ok(await rowOf(pg, "7 iron T100").count() === 1 && /Custom · 33.5° · Titleist T100/.test(await rowOf(pg, "7 iron T100").locator(".bagrow-meta").textContent()), "edit: row shows the new details immediately");
  ok(await pg.evaluate(() => document.activeElement?.getAttribute("aria-label")) === "Edit 7 iron T100", "edit: focus returns to the (renamed) row's Edit button");
  ok(/7 iron T100 saved/.test(await live(pg)), "edit: save announced");

  // Delete-in-edit with confirmation; cancel keeps the club; confirm tombstones it.
  await pg.getByRole("button", { name: "Edit Gap wedge", exact: true }).click(); await dlg.waitFor();
  await dlg.getByRole("button", { name: "Remove from bag" }).click();
  ok(await dlg.getByText("Remove Gap wedge from your bag? Past shots keep their record.", { exact: true }).isVisible(), "delete: explicit confirmation text");
  ok(await pg.evaluate(() => document.activeElement?.textContent) === "Keep club", "delete: focus lands on the safe choice (Keep club)");
  await shot(pg, "desktop_delete_confirm.png");
  await dlg.getByRole("button", { name: "Keep club" }).click();
  ok((await storedAlive(pg)).some((c) => c.id === "cgw"), "delete: Keep club (cancel) keeps the club");
  ok(await dlg.getByRole("button", { name: "Save changes" }).isVisible(), "delete: cancel returns to the edit form");
  await dlg.getByRole("button", { name: "Remove from bag" }).click();
  await dlg.getByRole("button", { name: "Remove Gap wedge" }).click(); await pg.waitForTimeout(200);
  const raw = await pg.evaluate(() => JSON.parse(localStorage.getItem("gs:bag")));
  const gw = raw.find((c) => c.id === "cgw");
  ok(gw && gw.removedAt && !(gw.updatedAt > gw.removedAt), "delete: confirmed removal uses the tombstone (record kept, not alive)");
  ok(await rowOf(pg, "Gap wedge").count() === 0 && (await domOrder(pg)).length === 11, "delete: club gone from the list");

  // Move up / Move down inside the edit sheet.
  const before = await domOrder(pg); const ip = before.indexOf("Pitching wedge");
  await pg.getByRole("button", { name: "Edit Pitching wedge", exact: true }).click(); await dlg.waitFor();
  ok(await dlg.getByText(`Position ${ip + 1} of 11`).isVisible(), "edit sheet shows the club's position");
  await dlg.getByRole("button", { name: "Move up" }).click(); await pg.waitForTimeout(120);
  ok(await dlg.getByText(`Position ${ip} of 11`).isVisible(), "Move up in the edit sheet updates position");
  await dlg.getByRole("button", { name: "Cancel" }).click();
  ok((await domOrder(pg)).indexOf("Pitching wedge") === ip - 1 && (await storedOrder(pg)).indexOf("Pitching wedge") === ip - 1, "Move up persists the order");

  // Units: meters in the form; untouched distances don't drift; meter entry stored as yards.
  await pg.getByRole("button", { name: "m", exact: true }).click(); await pg.waitForTimeout(100);
  ok(/137/.test(await rowOf(pg, "6 iron").locator(".bagrow-d").textContent()) === false && /151/.test(await rowOf(pg, "6 iron").locator(".bagrow-d").textContent()), "units: row distances display in meters (165 yds -> 151 m)");
  await pg.getByRole("button", { name: "Edit 6 iron", exact: true }).click(); await dlg.waitFor();
  ok(await val("carry") === "151" && /m/.test(await dlg.locator(".bagf-suf i").nth(1).textContent()), `units: form shows meters (${await val("carry")})`);
  await dlg.locator('[name="model"]').fill("P790");
  await dlg.getByRole("button", { name: "Save changes" }).click(); await pg.waitForTimeout(150);
  let s6 = (await storedAlive(pg)).find((c) => c.id === "c6");
  ok(s6.carry === 165 && s6.total === 172, `units: untouched distances keep exact yards (${s6.carry}/${s6.total})`);
  await pg.getByRole("button", { name: "Edit 6 iron", exact: true }).click(); await dlg.waitFor();
  await dlg.locator('[name="carry"]').fill("140");
  await dlg.getByRole("button", { name: "Save changes" }).click(); await pg.waitForTimeout(150);
  s6 = (await storedAlive(pg)).find((c) => c.id === "c6");
  ok(s6.carry === 153, `units: 140 m stored as 153 yds (${s6.carry})`);
  await pg.getByRole("button", { name: "Edit 6 iron", exact: true }).click(); await dlg.waitFor();
  await dlg.locator('[name="carry"]').fill("400");
  await dlg.getByRole("button", { name: "Save changes" }).click(); await pg.waitForTimeout(100);
  ok((await dlg.locator(".bagf-err").allTextContents()).some((t) => /366 m max/.test(t)), "units: sanity limit expressed in the chosen unit (366 m max)");
  await pg.keyboard.press("Escape");
  await pg.getByRole("button", { name: "yds", exact: true }).click();
  await ctx.close();
}

// =============================================================================================================
// 3) TABLET (820x1180, touch) — screenshot + touch drag sanity + 44px
// =============================================================================================================
{
  const ctx = await mkCtx({ width: 820, height: 1180 }, { hasTouch: true });
  const pg = await ctx.newPage(); const cdp = await ctx.newCDPSession(pg);
  await openBag(pg, mkBag(STD));
  await shot(pg, "tablet_signature.png");
  await targets44(pg, "tablet");
  const g = await center(gripOf(pg, "Sand wedge")); const r = await center(rowOf(pg, "Pitching wedge"));
  await touchDrag(pg, cdp, g, { x: g.x, y: r.y - 12 });
  const o = await domOrder(pg);
  ok(o.indexOf("Sand wedge") === 8 && o.indexOf("Pitching wedge") === 9, `tablet: touch drag reorders (${o.slice(7, 11).join(", ")})`);
  await ctx.close();
}

// =============================================================================================================
// 4) Reactivity — downstream consumers re-render on edit / reorder / removal (harness with the real components)
// =============================================================================================================
{
  const ctx = await mkCtx({ width: 390, height: 844 });
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/`, { waitUntil: "load" });
  await pg.evaluate((b) => { localStorage.clear(); localStorage.setItem("gs:bag", JSON.stringify(b)); }, mkBag(STD));
  await pg.goto(`${base}/__bagharness.html`, { waitUntil: "load" });
  await pg.locator("#consumer").waitFor();
  const rec = () => pg.locator("#rec150").textContent();
  const chips = () => pg.locator("#consumer .clubchip").allTextContents();
  ok(await rec() === "7 iron", `reactivity: club rec for 150 starts as 7 iron (${await rec()})`);
  // Rename + carry change via the real Edit form.
  await pg.getByRole("button", { name: "Edit 7 iron", exact: true }).click();
  await pg.locator('[name="name"]').fill("7i Blade"); await pg.locator('[name="carry"]').fill("150");
  await pg.getByRole("button", { name: "Save changes" }).click(); await pg.waitForTimeout(150);
  ok(await rec() === "7i Blade", `reactivity: rename reflects immediately in the club recommendation (${await rec()})`);
  ok((await chips()).includes("7i Blade") && !(await chips()).includes("7 iron"), "reactivity: shot-tracking selector shows the new name (same id)");
  ok(/Mark 7i Blade at my spot/.test(await pg.locator("#consumer .markbtn").textContent()), "reactivity: selected shot club (by id) follows the rename");
  ok(await pg.locator("#consumer .sr-club").first().textContent() === "7 iron", "history: a past shot keeps its name snapshot");
  // Carry change flips the recommendation.
  await pg.getByRole("button", { name: "Edit 8 iron", exact: true }).click();
  await pg.locator('[name="carry"]').fill("150");
  await pg.locator('[name="name"]').fill("8 iron");
  await pg.getByRole("button", { name: "Edit 8 iron", exact: true }).count();
  await pg.getByRole("button", { name: "Save changes" }).click(); await pg.waitForTimeout(150);
  await pg.getByRole("button", { name: "Edit 7i Blade", exact: true }).click();
  await pg.locator('[name="carry"]').fill("158");
  await pg.getByRole("button", { name: "Save changes" }).click(); await pg.waitForTimeout(150);
  ok(await rec() === "8 iron", `reactivity: a carry edit changes the recommendation immediately (${await rec()})`);
  // Keyboard reorder -> consumer order + chip order follow.
  await pg.locator(".mybag .bagrow").first().locator(".bagrow-grip").focus();
  await pg.keyboard.press("Space"); await pg.keyboard.press("ArrowDown"); await pg.keyboard.press("Space"); await pg.waitForTimeout(150);
  ok((await pg.locator("#order").textContent()).startsWith("3 wood|Driver|"), `reactivity: reorder reflects immediately in consumers (${(await pg.locator("#order").textContent()).slice(0, 30)})`);
  ok((await chips())[0] === "3 wood" && (await chips())[1] === "Driver", "reactivity: shot selector order follows the reorder");
  // Removal.
  await pg.getByRole("button", { name: "Edit 8 iron", exact: true }).click();
  await pg.getByRole("button", { name: "Remove from bag" }).click();
  await pg.getByRole("button", { name: "Remove 8 iron" }).click(); await pg.waitForTimeout(150);
  ok(!(await chips()).includes("8 iron") && await rec() === "7i Blade", `reactivity: removal reflects immediately (${await rec()})`);
  await ctx.close();
}

await browser.close();
await mf.dispose();
server.close();
try { unlinkSync(HB); } catch { /* */ }
console.log(`My Bag drag/edit (browser): ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
