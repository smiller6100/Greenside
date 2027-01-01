// GAP 1(b) — the mapping workspace's tile layer and its "Map diagnostics" report, in the RUNNING app (built SPA + the
// real worker in miniflare; tiles from the local generated-tile server of ux/p12f_boot.mjs). Chromium only: no WebKit
// engine is installed here, so this proves the report is correct and complete, not what an iPhone will say.
//   1  the tile layer is an ordinary full-size box, untransformed while the map is north-up; tiles are painted at the
//      right place (a marker at the course's location is under the map centre), and stay there when the map is rotated
//   2  Map diagnostics opens from the workspace (a dialog with a visible X named "Close"): container size, device pixel
//      ratio, tile counts, centre, zoom, course location source, geometry counts, user agent; the tile probe; Copy puts
//      exactly that text on the clipboard
//   3  tiles failing with an error status, and tiles the network refuses: the report says which, with the last error
//   4  a course with no location: the report says so and probes nothing
//   5  a browser with no ResizeObserver: the workspace still opens and measures itself (it used to throw: blank screen)
// Run: npx vite build && npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node ux/gap1_mapdiag_app_test.mjs
import { boot, decodePng, tileServer, ROOT } from "./p12f_boot.mjs";
import { evidenceDir } from "./evidence_dir.mjs";
import { blockProduction } from "./p12_netguard.mjs";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) { PASS++; if (process.env.V) console.log("  ok:", m); } else { FAIL++; console.log("  FAIL:", m); } };
// The tile server gets a port of its own from the operating system. It used to take PORT + 1, which nothing had
// reserved: when another gate or an outgoing connection already held it the gate died with EADDRINUSE before its
// first check. A pinned GAP1_DIAG_PORT still puts the tile server on the next port.
const PORT = await freePort(process.env.GAP1_DIAG_PORT), TPORT = process.env.GAP1_DIAG_PORT ? PORT + 1 : await freePort();
const SHOTS = evidenceDir(ROOT, "p12", "final"); mkdirSync(SHOTS, { recursive: true }); const SHOT = process.env.SHOTS !== "0";
console.log("GAP1 mapping workspace: tile layer and Map diagnostics");
const AT = { 390: [44.8, -90.6], 1280: [45.9, -92.0] }, NOLOC = "Nowhere Yet Links";
const TS = await tileServer(TPORT, { markers: Object.values(AT).map((p) => ({ lat: p[0], lng: p[1], r: 0.00007 })) });
const B = await boot(PORT, {}); const { base, up } = B;
const browser = await chromium.launch();
const nine = Array.from({ length: 9 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1, yards: 380 }));
const serve = async (ctx) => { const net = { n: 0, mode: "ok" };
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|overpass|basemaps|nominatim|tile\.openstreetmap\.org/, (r) => r.abort());
  await ctx.route(/^https:\/\/server\.arcgisonline\.com\/ArcGIS\/rest\/services\/World_Imagery\/MapServer\/tile\/(\d+)\/(\d+)\/(\d+)/, async (r) => { net.n++;
    if (net.mode === "status") return r.fulfill({ status: 503, body: "down" }); if (net.mode === "refuse") return r.abort("connectionrefused");
    const m = /tile\/(\d+)\/(\d+)\/(\d+)/.exec(r.request().url()); const t = await fetch(`${TS.url}/sat/${m[1]}/${m[2]}/${m[3]}`); return r.fulfill({ status: t.status, contentType: "image/png", body: Buffer.from(await t.arrayBuffer()) }); });
  await blockProduction(ctx); return net; };
const login = async (pg) => { await pg.locator(".cda-authcard").waitFor({ timeout: 8000 }); await pg.locator(".admin-pw").fill("K"); await pg.getByRole("button", { name: "Log in" }).click(); await pg.locator('[data-testid="cda-find"]').waitFor({ timeout: 10000 }); };
const openMap = async (pg, id) => { await pg.goto(`${base}/#/admin`, { waitUntil: "load" }); await login(pg); await pg.evaluate((i) => { location.hash = `#/admin/course/${i}/map`; }, id); await pg.locator(".mw-canvas").waitFor({ timeout: 10000 }); };
const waitImg = (pg, st, ms = 15000) => pg.locator(`.mw-canvas[data-img="${st}"]`).waitFor({ timeout: ms }).then(() => true).catch(() => false);
const tilesIn = (pg) => pg.waitForFunction(() => { const t = [...document.querySelectorAll(".mw-tile")]; return t.length > 0 && t.every((i) => i.complete && i.naturalWidth > 0 && i.getAttribute("data-st") === "ok"); }, null, { timeout: 15000 }).then(() => true).catch(() => false);
const box = async (pg) => { await pg.evaluate(() => document.querySelector(".mw-canvas").scrollIntoView({ block: "center" })); await pg.waitForTimeout(120); return pg.locator(".mw-canvas").boundingBox(); };
// the magenta marker painted in the imagery nearest the map centre, as an offset from the centre in CSS px
const markerOffset = async (pg) => { const b = await box(pg); const img = decodePng(await pg.screenshot({ clip: { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) } }));
  let n = 0, sx = 0, sy = 0; const cx = img.w / 2, cy = img.h / 2;
  for (let y = Math.max(0, Math.round(cy - 60)); y < Math.min(img.h, cy + 60); y++) for (let x = Math.max(0, Math.round(cx - 60)); x < Math.min(img.w, cx + 60); x++) { const [r, g, bl] = img.px(x, y); if (r > 190 && g < 110 && bl > 190) { n++; sx += x; sy += y; } }
  return n >= 12 ? { dx: sx / n - cx, dy: sy / n - cy, n } : null; };
const openMore = async (pg) => { if (!(await pg.locator('[data-testid="mw-diag-open"]').count())) await pg.locator('[data-testid="mw-more"] > button').click(); }; // diagnostics are in the map's menu
const report = async (pg) => { await openMore(pg); await pg.locator('[data-testid="mw-diag-open"]').click(); const d = pg.locator('[data-testid="mw-diag"]'); await d.waitFor({ timeout: 5000 }); await pg.waitForFunction(() => { const t = document.querySelector('[data-testid="mw-diag-text"]'); return t && !t.getAttribute("data-busy") && /Reading of the probe|Tile probe: not run/.test(t.value); }, null, { timeout: 25000 }); return pg.locator('[data-testid="mw-diag-text"]').inputValue(); };
const line = (txt, k) => { const l = txt.split("\n").find((x) => x.startsWith(k + ":")); return l ? l.slice(k.length + 2) : null; };
const closeDiag = async (pg) => { await pg.locator('[data-testid="mw-diag"] button[aria-label="Close"]').click(); await pg.locator('[data-testid="mw-diag"]').waitFor({ state: "detached", timeout: 5000 }); };

for (const [W, H, dpr] of [[390, 844, 3], [1280, 800, 1]]) {
  const tag = String(W), at = AT[W];
  const C = await up({ name: `Diagnostic Meadows ${W}`, where: "Gridtown, WI", holes: nine, tees: [{ name: "White", holes: nine }], source: "provider", coordSrc: "provider", lat: at[0], lng: at[1] });
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: dpr, hasTouch: W < 960 });
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: base });
  const net = await serve(ctx);
  const pg = await ctx.newPage(); pg.on("pageerror", (e) => { FAIL++; console.log("  PAGEERR", String(e).slice(0, 300)); }); const dialogs = []; pg.on("dialog", (d) => { dialogs.push(d.message()); d.dismiss().catch(() => {}); });
  await openMap(pg, C.id);

  // ---- 1. the tile layer
  ok(await waitImg(pg, "ok") && await tilesIn(pg), `${tag}: imagery is painted (every tile decoded)`);
  const lay = await pg.evaluate(() => { const c = document.querySelector(".mw-canvas").getBoundingClientRect(), tb = document.querySelector(".mw-tilebox"), r = tb.getBoundingClientRect(); const cs = getComputedStyle(tb);
    return { same: Math.abs(r.left - c.left) <= 1 && Math.abs(r.top - c.top) <= 1 && Math.abs(r.width - c.width) <= 2 && Math.abs(r.height - c.height) <= 2, w: r.width, h: r.height, tf: cs.transform, tiles: document.querySelectorAll(".mw-tile").length, svgImages: document.querySelectorAll(".mw-canvas svg image").length, foreign: document.querySelectorAll(".mw-canvas foreignObject").length, async: [...document.querySelectorAll(".mw-tile")].filter((i) => i.getAttribute("decoding") === "async").length, cors: [...document.querySelectorAll(".mw-tile")].filter((i) => i.hasAttribute("crossorigin")).length }; });
  ok(lay.same && lay.w > 200 && lay.h > 200, `${tag}: the tile layer is a full-size box over the map (${Math.round(lay.w)} x ${Math.round(lay.h)}), not a zero-size one`);
  ok(lay.tf === "none", `${tag}: north-up, the tile layer carries no transform (${lay.tf})`);
  ok(lay.svgImages === 0 && lay.foreign === 0 && lay.cors === 0 && lay.async === 0, `${tag}: no SVG <image>, no foreignObject, no crossorigin attribute, no async decoding on the ${lay.tiles} tiles`);
  const m0 = await markerOffset(pg);
  ok(!!m0 && Math.hypot(m0.dx, m0.dy) <= 3 * dpr, `${tag}: the marker at the course's location is painted under the map centre (${m0 ? `${m0.dx.toFixed(1)}, ${m0.dy.toFixed(1)} device px` : "not found"})`);
  await pg.locator('.mw-ctl-rot button[aria-label="Rotate right"]').click(); await pg.locator('.mw-ctl-rot button[aria-label="Rotate right"]').click(); await tilesIn(pg); await pg.waitForTimeout(200);
  const tf = await pg.evaluate(() => getComputedStyle(document.querySelector(".mw-tilebox")).transform); const m1 = await markerOffset(pg);
  ok(/^matrix\(0\.866/.test(tf), `${tag}: rotated 30 degrees, the layer is rotated about the map centre (${tf.slice(0, 40)})`);
  ok(!!m1 && Math.hypot(m1.dx, m1.dy) <= 3 * dpr, `${tag}: …and the marker is still under the centre (${m1 ? `${m1.dx.toFixed(1)}, ${m1.dy.toFixed(1)}` : "not found"})`);
  await pg.locator('.mw-ctl-rot button[aria-label="North up"]').click(); await tilesIn(pg);

  // ---- 2. the report
  await openMore(pg); const btn = await pg.locator('[data-testid="mw-diag-open"]').boundingBox();
  ok(btn && btn.height >= 44 && btn.width >= 44 && btn.x >= 0 && btn.x + btn.width <= W, `${tag}: "Map diagnostics" is a full touch target inside the screen`);
  const b0 = await pg.locator(".mw-canvas").boundingBox(); const want = await pg.evaluate(() => ({ ua: navigator.userAgent, tiles: document.querySelectorAll(".mw-tile").length }));
  const txt = await report(pg);
  const x = await pg.locator('[data-testid="mw-diag"] button[aria-label="Close"]').boundingBox();
  ok(await pg.locator('[data-testid="mw-diag"] h3').textContent() === "Map diagnostics" && x && x.width >= 44 && x.height >= 44, `${tag}: it opens as a dialog titled "Map diagnostics" with a visible 44 px X named "Close"`);
  const cont = line(txt, "Map container") || "";
  ok(cont.startsWith(`${Math.round(b0.width * 100) / 100} x ${Math.round(b0.height * 100) / 100} CSS px`) && cont.includes(`editor is using ${Math.round(b0.width)} x ${Math.round(b0.height)}`), `${tag}: container size as measured (${cont.slice(0, 70)})`);
  ok(line(txt, "Device pixel ratio") === String(dpr), `${tag}: device pixel ratio ${line(txt, "Device pixel ratio")}`);
  ok((line(txt, "Tiles in this view") || "").startsWith(`${want.tiles} wanted: ${want.tiles} loaded, 0 failed, 0 pending; ${want.tiles} of ${want.tiles} image elements hold pixels`), `${tag}: tile counts (${line(txt, "Tiles in this view")})`);
  ok(line(txt, "Last tile error") === "none", `${tag}: no tile error recorded`);
  ok(line(txt, "Reference layer") === "Satellite (sat); state: ok", `${tag}: layer and state (${line(txt, "Reference layer")})`);
  const c = (line(txt, "Centre") || "").split(",").map(Number);
  ok(c.length === 2 && Math.abs(c[0] - at[0]) < 2e-5 && Math.abs(c[1] - at[1]) < 2e-5, `${tag}: centre ${line(txt, "Centre")}`);
  ok(/^1[5-9](\.\d+)? \(scale \d+(\.\d+)?\); rotation 0 deg$/.test(line(txt, "Zoom") || ""), `${tag}: zoom and rotation (${line(txt, "Zoom")})`);
  ok(line(txt, "Course location") === `${at[0].toFixed(6)}, ${at[1].toFixed(6)}; source: provider`, `${tag}: course location and its source (${line(txt, "Course location")})`);
  ok((line(txt, "Geometry") || "").startsWith("0 holes: 0 with a tee, 0 with a green centre, 0 with a centre line, 0 green outlines, 0 tee boxes, 0 fairways, 0 hazards; whole course shown"), `${tag}: geometry counts (${line(txt, "Geometry")})`);
  ok(line(txt, "User agent") === want.ua, `${tag}: the user agent`);
  ok(/^img\.mw-tile|^svg\.mw-svg/.test(line(txt, "Topmost map element at the map centre") || ""), `${tag}: what is on top at the map centre (${line(txt, "Topmost map element at the map centre")})`);
  const pi = txt.split("\n").find((l) => l.startsWith("Tile probe (server.arcgisonline.com")) || "", pn = line(txt, "Tile probe as a network request") || "";
  ok(/as an image: loaded 256x256 after \d+ ms$/.test(pi) && /^answered \(opaque\) after \d+ ms$/.test(pn), `${tag}: the tile probe, as an image and as a request (${pi.slice(-34)} | ${pn})`);
  ok((line(txt, "Reading of the probe") || "").startsWith("the tile host is reachable and a tile decodes on this device"), `${tag}: and what that means`);
  await pg.locator('[data-testid="mw-diag-copy"]').click();
  await pg.locator('[data-testid="mw-diag-note"]', { hasText: "Copied." }).waitFor({ timeout: 4000 }).catch(() => {});
  ok(await pg.evaluate(() => navigator.clipboard.readText()) === txt, `${tag}: Copy puts exactly the report on the clipboard`);
  ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${tag}: no sideways scroll with the report open`);
  if (SHOT) await pg.screenshot({ path: join(SHOTS, `gap1_mapdiag_${tag}.png`) });
  await closeDiag(pg);
  ok(await pg.locator('[data-testid="mw-diag"]').count() === 0 && await pg.locator(".mw-canvas").isVisible(), `${tag}: the X closes it and the editor is still there`);

  // ---- 3. tiles failing
  for (const mode of ["status", "refuse"]) {
    net.mode = mode; await pg.reload({ waitUntil: "load" }); await login(pg).catch(() => {}); await pg.evaluate((i) => { location.hash = `#/admin/course/${i}/map`; }, C.id); await pg.locator(".mw-canvas").waitFor({ timeout: 10000 });
    ok(await waitImg(pg, "unavailable"), `${tag} ${mode}: the editor says the imagery is unavailable`);
    const t2 = await report(pg); const n = await pg.evaluate(() => document.querySelectorAll(".mw-tile").length);
    ok((line(t2, "Tiles in this view") || "").startsWith(`${n} wanted: 0 loaded, ${n} failed, 0 pending; 0 of ${n} image elements hold pixels`) && n > 0, `${tag} ${mode}: tile counts (${line(t2, "Tiles in this view")})`);
    ok(/^sat\/\d+\/\d+\/\d+ at 20\d\d-/.test(line(t2, "Last tile error") || ""), `${tag} ${mode}: the last tile error names the tile and the time (${(line(t2, "Last tile error") || "").slice(0, 50)})`);
    const img = t2.split("\n").find((l) => l.startsWith("Tile probe (server.arcgisonline.com")) || "", req = line(t2, "Tile probe as a network request") || "", rd = line(t2, "Reading of the probe") || "";
    ok(/as an image: failed \(the browser reports no reason for an image\) after \d+ ms$/.test(img), `${tag} ${mode}: the image probe failed`);
    if (mode === "status") ok(/^answered \(opaque\)/.test(req) && rd.startsWith("the tile host answered, but not with a picture"), `${tag} status: the host answered with something that is not a picture (${req})`);
    else ok(/^failed: TypeError: /.test(req) && rd.startsWith("the tile host could not be reached from this device"), `${tag} refuse: the request itself was refused, with the browser's message (${req})`);
    if (SHOT && mode === "refuse" && W === 390) await pg.screenshot({ path: join(SHOTS, "gap1_mapdiag_tiles_refused_390.png") });
    await closeDiag(pg);
  }
  net.mode = "ok";
  ok(dialogs.length === 0, `${tag}: no native dialog (${dialogs.join(" | ") || "none"})`);
  await ctx.close();
}

// ---- 4. no location
{ const C = await up({ name: NOLOC, where: "Gridtown, WI", holes: nine, tees: [{ name: "White", holes: nine }], source: "provider" });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true }); const net = await serve(ctx);
  const pg = await ctx.newPage(); pg.on("pageerror", (e) => { FAIL++; console.log("  PAGEERR", String(e).slice(0, 300)); });
  await openMap(pg, C.id); ok(await waitImg(pg, "noloc"), "no location: the editor says so");
  const t = await report(pg);
  ok(line(t, "Course location") === "none stored" && line(t, "Centre") === "no location to centre on" && line(t, "Reference layer") === "Satellite (sat); state: noloc", `no location: the report says so (${line(t, "Course location")}; ${line(t, "Centre")})`);
  ok(t.includes("Tile probe: not run (no reference layer is shown)") && net.n === 0, `no location: nothing is probed and no tile was requested (${net.n})`);
  await ctx.close(); }

// ---- 5. no ResizeObserver
{ const C = await up({ name: "Old Browser Dunes", where: "Gridtown, WI", holes: nine, tees: [{ name: "White", holes: nine }], source: "provider", coordSrc: "provider", lat: AT[390][0], lng: AT[390][1] + 0.01 });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true }); await serve(ctx);
  await ctx.addInitScript(() => { try { delete window.ResizeObserver; } catch { /* */ } window.ResizeObserver = undefined; });
  const errs = []; const pg = await ctx.newPage(); pg.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  await pg.goto(`${base}/#/admin`, { waitUntil: "load" }); await login(pg); await pg.evaluate((i) => { location.hash = `#/admin/course/${i}/map`; }, C.id);
  const opened = await pg.locator(".mw-canvas").waitFor({ timeout: 10000 }).then(() => true).catch(() => false);
  ok(opened && errs.filter((e) => /ResizeObserver/.test(e)).length === 0, `no ResizeObserver: the workspace opens without an error (${errs.join(" | ") || "none"})`);
  if (opened) { ok(await waitImg(pg, "ok"), "no ResizeObserver: imagery is painted");
    const b = await pg.locator(".mw-canvas").boundingBox(); const t = await report(pg); const cont = line(t, "Map container") || "";
    ok(cont.includes(`editor is using ${Math.round(b.width)} x ${Math.round(b.height)}`) && cont.includes("resize observer not available"), `no ResizeObserver: the map measured itself anyway (${cont})`); }
  await ctx.close(); }

await browser.close(); await TS.close?.(); await B.close();
console.log(`gap1_mapdiag_app_test: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
