// P12F — the mapping workspace acceptance journey in the RUNNING app (built SPA + REAL worker in miniflare), at 390
// (phone, touch) and 1280 (desktop). The base map comes from a LOCAL tile server that serves generated, photograph-like
// PNG tiles (ux/p12f_boot.mjs syntheticTile; no third-party imagery is stored or contacted): every request the page
// makes for the satellite or street-map host is answered from it over HTTP. The tiles carry magenta markers at three
// known coordinates, so the test proves imagery is PAINTED, and painted at the right PLACE, by reading pixels.
//
// Journey (each step asserts what is rendered, not that a control exists):
//   1. the administrator opens Course Data Admin: header and navigation are whole (nothing clipped, nothing scrolls)
//   2. searches the course database for a course that has no map and no location, opens it, opens Map
//   3. the editor says the course has no location (no world map, no tile request, no blank canvas)
//   4. "Find by name" -> imagery is painted under a cross; the location is saved (reason + evidence, audited)
//   5. imagery is centred on the course: pixels are not a flat colour, every tile decoded, markers where expected
//   6. creates hole 1: tee, green, then a centreline with a dogleg point -- each drawn at the marker it was tapped on
//   7. undo / redo; measures it (tee to green along the dogleg; two points; several points; yards and metres)
//   8. compares it with the authoritative scorecard (card yards beside mapped yards; the verdict)
//   9. street-map layer, plain grid, back to satellite; zoom, rotate, north up, recentre, full screen; the scale and
//      the attribution never overlap; controls stay inside the map
//  10. preview, publish (no "placed without imagery" statement is asked: imagery was on screen)
//  11. a golfer in Everyday Golf finds the course, starts a round and gets hole 1 with distances
// Then, imagery OUTAGE (separate course): every tile fails -> the editor says so (grid, retry, switch layer, continue
// on the grid), retry recovers; geometry placed on the plain grid is flagged, publishing it asks for a statement of
// what it was checked against, the server refuses without one, and the statement is on the revision.
// Run: npx vite build && npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node ux/p12f_workspace_journey_app_test.mjs
import { boot, until, decodePng, regionStats, tileServer, wx, wy, ROOT } from "./p12f_boot.mjs";
import { evidenceDir } from "./evidence_dir.mjs";
import { blockProduction } from "./p12_netguard.mjs";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) { PASS++; if (process.env.V) console.log("  ok:", m); } else { FAIL++; console.log("  FAIL:", m); } };
// The tile server gets a port of its own from the operating system. It used to take PORT + 1, which nothing had
// reserved: when another gate or an outgoing connection already held it the gate died with EADDRINUSE before its
// first check. A pinned P12F_PORT still puts the tile server on the next port.
const PORT = await freePort(process.env.P12F_PORT), TPORT = process.env.P12F_PORT ? PORT + 1 : await freePort();
const SHOTS = evidenceDir(ROOT, "p12", "final"); mkdirSync(SHOTS, { recursive: true }); const SHOT = process.env.SHOTS !== "0";
console.log("P12F mapping workspace: the acceptance journey (search -> locate -> imagery -> map a hole -> measure -> compare -> publish -> golfer)");

const M2Y = 1.0936133;
const yds = (a, b) => { const R = 6371000, t = Math.PI / 180, dLa = (b[0] - a[0]) * t, dLn = (b[1] - a[1]) * t; const x = Math.sin(dLa / 2) ** 2 + Math.cos(a[0] * t) * Math.cos(b[0] * t) * Math.sin(dLn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)) * M2Y; };
// One site per width (fresh data for each run of the journey). T = tee, D = the dogleg point, G = green.
const SITES = { 390: { at: [44.2, -89.7] }, 1280: { at: [45.3, -91.1] } };
for (const s of Object.values(SITES)) { const [la, ln] = s.at; s.T = [la - 0.0014, ln - 0.0006]; s.D = [la + 0.0001, ln - 0.0002]; s.G = [la + 0.0014, ln - 0.0011]; s.line = yds(s.T, s.D) + yds(s.D, s.G); s.straight = yds(s.T, s.G); s.card = Math.round(s.line) + 4; }
const OUT = { 390: [44.8, -90.6], 1280: [45.9, -92.0] }; // the outage courses (already located)
const markers = Object.values(SITES).flatMap((s) => [s.T, s.D, s.G].map((p) => ({ lat: p[0], lng: p[1], r: 0.00007 })));
const TS = await tileServer(TPORT, { markers });
const B = await boot(PORT, { nominatim: (q) => { const s = /cedar hollow 390/i.test(q) ? SITES[390] : /cedar hollow 1280/i.test(q) ? SITES[1280] : null; return s ? [{ class: "leisure", type: "golf_course", lat: String(s.at[0]), lon: String(s.at[1]), display_name: "Cedar Hollow" }] : []; } });
const { base, adm, api, up, created, maps } = B;

const browser = await chromium.launch();
// the base-map hosts, answered by the local tile server (an HTTP fetch per tile); `net.fail` turns them into an outage
const serveTiles = async (ctx) => {
  const net = { sat: 0, street: 0, fail: false, other: [] };
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|overpass|basemaps|nominatim/, (r) => r.abort());
  await ctx.route(/^https:\/\/server\.arcgisonline\.com\/ArcGIS\/rest\/services\/World_Imagery\/MapServer\/tile\/(\d+)\/(\d+)\/(\d+)/, async (r) => {
    net.sat++; if (net.fail) return r.fulfill({ status: 503, body: "down" });
    const m = /tile\/(\d+)\/(\d+)\/(\d+)/.exec(r.request().url()); const t = await fetch(`${TS.url}/sat/${m[1]}/${m[2]}/${m[3]}`); return r.fulfill({ status: t.status, contentType: "image/png", body: Buffer.from(await t.arrayBuffer()) }); });
  await ctx.route(/^https:\/\/tile\.openstreetmap\.org\/(\d+)\/(\d+)\/(\d+)\.png/, async (r) => {
    net.street++; if (net.fail) return r.fulfill({ status: 503, body: "down" });
    const m = /org\/(\d+)\/(\d+)\/(\d+)\.png/.exec(r.request().url()); const t = await fetch(`${TS.url}/street/${m[1]}/${m[2]}/${m[3]}`); return r.fulfill({ status: t.status, contentType: "image/png", body: Buffer.from(await t.arrayBuffer()) }); });
  await blockProduction(ctx);
  return net;
};
const shot = async (pg, name) => { if (SHOT) await pg.screenshot({ path: join(SHOTS, name + ".png") }); };
const yes = async (pg, re) => { const d = pg.locator('[data-testid="m9-ask-confirm"]').last(); await d.waitFor({ timeout: 10000 }); const t = (await d.innerText()).replace(/\s+/g, " "); if (re && !re.test(t)) { FAIL++; console.log("  FAIL: the question reads: " + t); } await d.locator("button.primary, button.dangerbtn").click(); await d.waitFor({ state: "detached", timeout: 6000 }).catch(() => {}); return t; }; // P13: one plain question, nothing to write
const typing = (pg) => pg.locator('[data-testid="m9-ask-text"]').count(); // P13: no course-administration action asks for text
const flat13 = (s) => String(s || "").replace(/\s+/g, " ").trim();
const asking = (pg) => pg.locator('[data-testid="m9-ask-text"]').count();
const imgState = (pg) => pg.locator(".mw-canvas").getAttribute("data-img");
const waitImg = (pg, st, ms = 15000) => pg.locator(`.mw-canvas[data-img="${st}"]`).waitFor({ timeout: ms });
// every tile in the view has arrived and decoded
const tilesIn = async (pg) => { await pg.waitForFunction(() => { const t = [...document.querySelectorAll(".mw-tile")]; return t.length > 0 && t.every((i) => i.complete && i.naturalWidth > 0 && i.getAttribute("data-st") === "ok"); }, null, { timeout: 15000 }); return pg.evaluate(() => [...document.querySelectorAll(".mw-tile")].map((i) => ({ w: i.naturalWidth, h: i.naturalHeight, src: i.currentSrc }))); };
const box = async (pg) => { await pg.evaluate(() => document.querySelector(".mw-canvas").scrollIntoView({ block: "center" })); await pg.waitForTimeout(120); return pg.locator(".mw-canvas").boundingBox(); };
const canvasPng = async (pg) => { const b = await box(pg); return { b, img: decodePng(await pg.screenshot({ clip: { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) } })) }; };
// the magenta markers painted in the imagery: connected blobs, as canvas-relative centres
const blobs = (img) => { const W = img.w, Hh = img.h, seen = new Uint8Array(W * Hh), out = []; const isM = (x, y) => { const [r, g, b] = img.px(x, y); return r > 190 && g < 110 && b > 190; };
  for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) { if (seen[y * W + x] || !isM(x, y)) continue; const st = [[x, y]]; seen[y * W + x] = 1; let n = 0, sx = 0, sy = 0;
    while (st.length) { const [cx, cy] = st.pop(); n++; sx += cx; sy += cy; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= Hh || seen[ny * W + nx] || !isM(nx, ny)) continue; seen[ny * W + nx] = 1; st.push([nx, ny]); } }
    if (n >= 12) out.push({ x: sx / n, y: sy / n, n }); }
  return out; };
// (the page may have scrolled since the last tap, e.g. to reach a tool button: the map is found again each time)
const tap = async (pg, _b, p) => { const b = await box(pg); await pg.mouse.click(b.x + p.x, b.y + p.y); await pg.waitForTimeout(90); };
const centres = (pg, sel) => pg.evaluate((s) => { const c = document.querySelector(".mw-canvas").getBoundingClientRect(); return [...document.querySelectorAll(s)].map((e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2 - c.x, y: r.y + r.height / 2 - c.y }; }); }, sel);
const near = (a, b, tol = 3) => !!a && !!b && Math.hypot(a.x - b.x, a.y - b.y) <= tol;
const shell = (pg) => pg.evaluate(() => { const W = window.innerWidth, q = (s) => document.querySelector(s), r = (e) => e.getBoundingClientRect();
  const nav = [...document.querySelectorAll(".cda-nav button")].map((b) => { const x = r(b); const lab = [...b.querySelectorAll("span")].find((s) => getComputedStyle(s).display !== "none" && getComputedStyle(s).position !== "absolute"); return { l: x.left, rt: x.right, h: x.height, w: x.width, clip: lab ? lab.scrollWidth > lab.clientWidth + 1 || r(lab).right > x.right + 0.5 || r(lab).left < x.left - 0.5 : false, name: b.getAttribute("title") }; });
  const em = q(".cda-brand em"), who = q(".cda-who"), x = q('.cda-top [aria-label="Exit Course Data Admin"]');
  return { W, docOver: document.documentElement.scrollWidth > W + 1, navOver: q(".cda-nav").scrollWidth > q(".cda-nav").clientWidth + 1, nav, title: em.textContent, titleClip: em.scrollWidth > em.clientWidth + 1 || r(em).right > W, whoShown: getComputedStyle(who).display !== "none", whoClip: who.scrollWidth > who.clientWidth + 1, whoText: who.textContent, exit: [r(x).width, r(x).height, r(x).right], top: r(q(".cda-top")).height }; });
const footer = (pg) => pg.evaluate(() => { const r = (s) => { const e = document.querySelector(s); return e ? e.getBoundingClientRect() : null; }; const c = r(".mw-canvas"), sc = r('[data-testid="mw-scale"]'), at = r('[data-testid="mw-attr"]');
  const hit = sc && at ? !(sc.right <= at.left || at.right <= sc.left || sc.bottom <= at.top || at.bottom <= sc.top) : null;
  const ctl = [...document.querySelectorAll(".mw-ctl button")].map((b) => { const x = b.getBoundingClientRect(); return { w: x.width, h: x.height, inside: x.left >= c.left - 0.5 && x.right <= c.right + 0.5 && x.top >= c.top - 0.5 && x.bottom <= c.bottom + 0.5, name: b.getAttribute("aria-label") }; });
  const ctlHit = (() => { const bs = [...document.querySelectorAll(".mw-ctl button")].map((b) => b.getBoundingClientRect()); for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) { const a = bs[i], b = bs[j]; if (!(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top)) return true; } return false; })();
  return { hit, scale: sc && { w: sc.width, inside: sc.left >= c.left && sc.right <= c.right && sc.bottom <= c.bottom }, attr: at && { text: document.querySelector('[data-testid="mw-attr"]').textContent, inside: at.left >= c.left && at.right <= c.right + 0.5 && at.bottom <= c.bottom + 0.5 && at.top >= c.top, w: at.width }, ctl, ctlHit, ctlArea: ctl.reduce((a, b) => a + b.w * b.h, 0) / (c.width * c.height), canvas: { w: c.width, h: c.height, x: c.left, y: c.top } }; });
const mapMenu = async (pg, name) => { await pg.locator('[data-testid="mw-more"] > button').click(); await pg.locator('[data-testid="mw-more"]').getByRole("button", { name }).click(); }; // the map's own menu
const login = async (pg) => { await pg.locator(".cda-authcard").waitFor({ timeout: 8000 }); await pg.locator(".admin-pw").fill("K"); await pg.getByRole("button", { name: "Log in" }).click(); await pg.locator('[data-testid="cda-find"]').waitFor({ timeout: 10000 }); };
const account = async (u, name) => { const a = await (await api("/api/account/signup", { username: u, password: "secret123", name })).json(); return { id: a.accountId, secret: a.secret, name: a.name, username: a.username }; };

for (const [W, Hh] of [[390, 844], [1280, 800]]) {
  const tag = String(W), S = SITES[W], desktop = W >= 960, NAME = `Cedar Hollow ${W} Links`;
  const holesCard = Array.from({ length: 9 }, (_, i) => ({ num: i + 1, par: i === 0 ? 4 : 3, si: i + 1, yards: i === 0 ? S.card : 150 }));
  const C = await up({ name: NAME, where: "Pinebrook, WI", holes: holesCard, tees: [{ name: "White", holes: holesCard }], defaultTee: "White", source: "provider" });
  const ctx = await browser.newContext({ viewport: { width: W, height: Hh }, deviceScaleFactor: 1, hasTouch: !desktop });
  const net = await serveTiles(ctx);
  const pg = await ctx.newPage(); pg.on("pageerror", (e) => { FAIL++; console.log("  PAGEERR", String(e).slice(0, 300)); }); const dialogs = []; pg.on("dialog", (d) => { dialogs.push(d.message()); d.dismiss().catch(() => {}); });

  // ---- 1. the shell
  await pg.goto(`${base}/#/admin`, { waitUntil: "load" }); await login(pg);
  { const s = await shell(pg);
    ok(s.title === "Course Data Admin" && !s.titleClip, `${tag}: the header title is whole ("${s.title}")`);
    if (!desktop) { await pg.locator('[data-testid="cda-more"] > button').click(); const hd = await pg.locator('[data-testid="mor-head"]').evaluate((e) => ({ t: e.textContent, clip: e.scrollWidth > e.clientWidth + 1 })); s.whoShown = !s.whoShown; s.whoClip = hd.clip; s.whoText = hd.t; await pg.keyboard.press("Escape"); } // a phone says it in the header's menu
    ok(s.whoShown && !s.whoClip && s.whoText === "Admin password", `${tag}: the signed-in line is whole, not cut with an ellipsis ("${s.whoText}")`);
    ok(s.exit[0] >= 44 && s.exit[1] >= 44 && s.exit[2] <= W, `${tag}: the exit control is a full touch target inside the screen`);
    ok(s.nav.length === 4 && s.nav.every((n) => n.l >= 0 && n.rt <= W + 0.5 && n.h >= 44 && n.w >= 44 && !n.clip) && !s.navOver, `${tag}: all four sections are visible at once, none clipped, no sideways scrolling (${s.nav.filter((n) => n.rt > W || n.clip).map((n) => n.name).join(",") || "all in view"})`);
    ok(!s.docOver, `${tag}: the page does not scroll sideways`); }

  // ---- 2. search the database for the unmapped course
  await pg.locator(".cda-nav button", { hasText: "Course Database" }).click(); await pg.locator('[data-testid="cda-courses"] .cda-search input').fill(`cedar hollow ${W}`);
  const row = pg.locator(`.cda-row[data-course="${C.id}"]`); await row.waitFor({ timeout: 8000 });
  { const t = (await row.textContent()).replace(/\s+/g, " "); ok(await pg.locator(".cda-row").count() === 1 && /No map/.test(t) && /No location/.test(t), `${tag}: the search finds exactly that course, shown as having no map and no location (${t.slice(0, 90)})`); }
  await row.click(); await pg.getByRole("tab", { name: "Map" }).click(); await pg.locator('[data-testid="map-workspace"]').waitFor({ timeout: 8000 });

  // ---- 3. no location: said plainly, nothing fetched, nothing fabricated
  await pg.locator('[data-testid="mw-noloc"]').waitFor({ timeout: 8000 });
  { const st = await imgState(pg), n = await pg.locator(".mw-tile").count(), note = await pg.locator('[data-testid="mw-empty-noloc"]').isVisible(), t = (await pg.locator('[data-testid="mw-noloc"]').textContent()).replace(/\s+/g, " ");
    ok(st === "noloc" && n === 0 && net.sat === 0 && net.street === 0, `${tag}: with no location the editor shows no world map and requests no tiles (state ${st}, ${n} tiles, ${net.sat} requests)`);
    ok(note && /This course has no location yet/.test(t) && await pg.locator('[data-testid="mw-loc-find"]').isVisible() && await pg.locator(".mw-loc-in").isVisible(), `${tag}: it says why the map is empty and offers the way out (find by name, coordinates)`);
    ok(await pg.locator('[data-testid="mw-strip"]').count() === 0 && await pg.locator('[data-testid="mw-scale"]').count() === 0, `${tag}: no hole strip and no scale bar are shown for a place that is not known`);
    const { img } = await canvasPng(pg); const rs = regionStats(img, 4, 4, img.w - 4, img.h - 4); ok(rs.colours >= 3, `${tag}: the canvas is not a flat fill (${rs.colours} colours: grid + message)`);
    await shot(pg, `workspace_nolocation_${tag}`); }
  await pg.locator(".mw-loc-in").fill("not a place"); await pg.getByRole("button", { name: "Go there" }).click();
  ok(/Type a latitude and a longitude/.test(await pg.locator(".mw-noloc-msg").textContent()) && await pg.locator('[data-testid="mw-cross"]').count() === 0, `${tag}: text that is not a coordinate is refused with an explanation`);
  await pg.locator(".mw-loc-in").fill("");

  // ---- 4. locate it
  await pg.locator('[data-testid="mw-loc-find"]').click(); await pg.locator('[data-testid="mw-cross"]').waitFor({ timeout: 15000 }); await waitImg(pg, "ok");
  { const tl = await tilesIn(pg); ok(tl.length >= 4 && tl.every((t) => t.w === 256 && t.h === 256) && net.sat >= tl.length, `${tag}: finding the course paints satellite tiles (${tl.length} tiles, each decoded 256x256)`);
    const { b, img } = await canvasPng(pg); const rs = regionStats(img, 60, 60, img.w - 60, img.h - 70); ok(rs.colours > 60 && rs.sd > 8, `${tag}: the imagery is really painted: ${rs.colours} colours, brightness spread ${rs.sd.toFixed(1)}`);
    const cr = await centres(pg, '[data-testid="mw-cross"] circle'); ok(near(cr[0], { x: b.width / 2, y: b.height / 2 }, 1.5), `${tag}: the cross marks the centre of the map`);
    await shot(pg, `workspace_locate_${tag}`); }
  await pg.locator('[data-testid="mw-loc-save"]').click();
  await pg.locator('[data-testid="mw-noloc"]').waitFor({ state: "detached", timeout: 10000 });
  { const v = await adm(`/api/admin/courses/mapview?id=${C.id}`); ok(v.location === true && Math.abs(v.course.lat - S.at[0]) < 2e-5 && Math.abs(v.course.lng - S.at[1]) < 2e-5, `${tag}: the location is saved where the cross was (${v.course.lat}, ${v.course.lng})`);
    const log = (await B.raw(C.id)).corrections || []; const e = log[log.length - 1];
    ok(log.length === 1 && e.mode === "location" && e.reason === "Location corrected" && !e.evidence && !!e.by && e.changes[0].from === null, `${tag}: one tap; the correction log has who, when, before and after, and claims no evidence nobody gave (${JSON.stringify(e.evidence)})`); }

  // ---- 5. imagery centred on the course
  await waitImg(pg, "ok"); await pg.locator('[data-testid="mw-strip"]').waitFor({ timeout: 8000 }); await tilesIn(pg);
  let { b, img } = await canvasPng(pg); let mk = blobs(img).sort((p, q) => q.y - p.y); // south (tee) first
  { const k = 2 ** 16, exp = (p) => ({ x: b.width / 2 + (wx(p[1]) - wx(S.at[1])) * k, y: b.height / 2 + (wy(p[0]) - wy(S.at[0])) * k });
    ok(mk.length === 3 && near(mk[0], exp(S.T), 2.5) && near(mk[1], exp(S.D), 2.5) && near(mk[2], exp(S.G), 2.5), `${tag}: the map is centred on the course: the three ground markers are painted where their coordinates fall (${mk.map((m) => `${m.x.toFixed(0)},${m.y.toFixed(0)}`).join(" ")})`);
    const rs = regionStats(img, 60, 60, img.w - 60, img.h - 70); ok(rs.colours > 60 && rs.sd > 8, `${tag}: the canvas is imagery, not a flat colour (${rs.colours} colours)`);
    ok(await pg.locator('[data-testid="mw-empty-course"]').isVisible() && await pg.locator(".mw-hbtn:not(.all)").count() === 9, `${tag}: with nothing mapped the editor says so and offers the nine scorecard holes`);
    const f = await footer(pg);
    ok(f.hit === false && f.scale.inside && f.attr.inside, `${tag}: the scale bar and the attribution do not overlap and both sit inside the map`);
    ok(/Esri/.test(f.attr.text) && /OpenStreetMap contributors/.test(f.attr.text), `${tag}: imagery and map data are attributed (${f.attr.text})`);
    ok(f.ctl.length === 9 && f.ctl.every((c) => c.inside && c.w >= 44 && c.h >= 44 && c.w <= 46 && c.h <= 46) && !f.ctlHit && f.ctlArea < 0.09 * 9 / 8, `${tag}: nine compact map controls (44px), inside the map, not overlapping, covering ${(f.ctlArea * 100).toFixed(1)}% of it`);
    await shot(pg, `workspace_imagery_${tag}`); }

  // ---- 6. create hole 1
  await pg.locator(".mw-hbtn", { hasText: /^1$/ }).click();
  ok(/Hole 1 map editor/.test(await pg.locator(".mw-svg").getAttribute("aria-label")) && await pg.locator('[data-testid="mw-empty-hole"]').isVisible() && await imgState(pg) === "ok", `${tag}: the new hole opens over the imagery with a prompt to place its tee (not a blank canvas)`);
  ({ b, img } = await canvasPng(pg)); mk = blobs(img).sort((p, q) => q.y - p.y);
  ok(mk.length === 3, `${tag}: the camera did not move when the empty hole was opened (the markers are still in view)`);
  const [pT, pD, pG] = mk;
  await tap(pg, b, pT); await tap(pg, b, pG);
  { const t = await centres(pg, ".mw-handle.tee"), g = await centres(pg, ".mw-handle.pin");
    ok(t.length === 1 && near(t[0], pT, 1.5) && g.length === 1 && near(g[0], pG, 1.5), `${tag}: the tee and the green are drawn exactly where they were tapped on the imagery`); }
  await pg.locator(".mw-tool.mw-t-line").click(); await tap(pg, b, pT); await tap(pg, b, pD); await tap(pg, b, pG); await pg.getByRole("button", { name: /Finish centerline/ }).click();
  await pg.waitForFunction(() => document.querySelectorAll(".mw-handle.ln").length === 3, null, { timeout: 5000 }).catch(() => {}); // the finished line is drawn
  { const ln = await centres(pg, ".mw-handle.ln"); ok(ln.length === 3 && near(ln[0], pT, 1.5) && near(ln[1], pD, 1.5) && near(ln[2], pG, 1.5), `${tag}: the centreline runs tee -> dogleg point -> green through the three markers (${ln.map((q) => `${Math.round(q.x)},${Math.round(q.y)}`).join(" ")} for ${[pT, pD, pG].map((q) => `${Math.round(q.x)},${Math.round(q.y)}`).join(" ")})`);
    const { img: shotImg } = await canvasPng(pg);
    const at = shotImg.px(pT.x, pT.y), gp = shotImg.px(pG.x, pG.y);
    ok(at[2] > 220 && at[0] < 170 && gp[0] > 220 && gp[1] > 180 && gp[2] < 90, `${tag}: pixels: the tee handle (blue ${at}) and the flag (yellow ${gp}) are painted over the imagery`);
    ok(await pg.locator('[data-testid="mw-noref"]').count() === 0, `${tag}: the draft is not flagged "placed without imagery"`);
    // (the draft is saved a moment after each change: wait for the server to hold the centreline with its dogleg point)
    const v = await until(async () => { const x = await adm(`/api/admin/courses/mapview?id=${C.id}`); return x.draft && x.draft.holes[0] && x.draft.holes[0].line.length === 3 ? x : null; }, 8000) || await adm(`/api/admin/courses/mapview?id=${C.id}`); const h = v.draft && v.draft.holes[0];
    ok(!!h && h.ref === 1 && h.line.length === 3 && yds(h.tee, S.T) < 4 && yds(h.greenC, S.G) < 4 && yds(h.line[1], S.D) < 4 && v.draft.noRef === false && v.saved === null, `${tag}: the autosaved draft holds the hole within 4 yds of the true positions, and nothing is published yet (${h && [yds(h.tee, S.T), yds(h.greenC, S.G), yds(h.line[1], S.D)].map((x) => x.toFixed(1))} yds off; line ${h && h.line.length}; noRef ${v.draft && v.draft.noRef})`); }

  // ---- 7. undo / redo; measuring
  await pg.getByRole("button", { name: "Undo" }).click(); ok((await centres(pg, ".mw-handle.ln")).length === 2, `${tag}: undo takes the dogleg point away (a straight centreline)`);
  await pg.getByRole("button", { name: "Redo" }).click(); ok((await centres(pg, ".mw-handle.ln")).length === 3, `${tag}: redo brings it back`);
  const readNum = (t, re) => Number((re.exec(t) || [])[1]);
  await pg.getByRole("button", { name: /Tee to green/ }).click();
  const tapeTxt = (await pg.locator(".mw-tape-tot").textContent()).trim(); const tY = readNum(tapeTxt, /^(\d+) yds/), tM = readNum(tapeTxt, /· (\d+) m$/);
  ok(/^\d+ yds · \d+ m$/.test(tapeTxt) && Math.abs(tY - S.line) <= 7 && Math.abs(tM - tY / M2Y) <= 1, `${tag}: tee to green along the dogleg reads ${tapeTxt} (true ${S.line.toFixed(0)} yds), in yards and metres`);
  ok(await pg.locator('[data-testid="mw-tape-segs"] li').count() === 2, `${tag}: with both legs listed`);
  await pg.getByRole("button", { name: "Clear measurement" }).click();
  await pg.locator(".mw-tool.mw-t-measure").click(); await tap(pg, b, pT); await tap(pg, b, pG);
  { const t2 = (await pg.locator(".mw-tape-tot").textContent()).trim(); const y2 = readNum(t2, /^(\d+) yds/);
    ok(Math.abs(y2 - S.straight) <= 5 && y2 < tY && await pg.locator('[data-testid="mw-tape-segs"]').count() === 0, `${tag}: a two-point measure, tee to green in a straight line: ${t2} (true ${S.straight.toFixed(0)}), shorter than the dogleg`);
    await tap(pg, b, pD); const t3 = (await pg.locator(".mw-tape-tot").textContent()).trim(); const y3 = readNum(t3, /^(\d+) yds/);
    ok(await pg.locator('[data-testid="mw-tape-segs"] li').count() === 2 && Math.abs(y3 - (S.straight + yds(S.G, S.D))) <= 7 && (await centres(pg, ".mw-tapept")).length === 3, `${tag}: a third point extends it to a multi-point measure (${t3})`);
    await shot(pg, `workspace_measure_${tag}`); }
  await pg.getByRole("button", { name: "Clear measurement" }).click(); await pg.locator(".mw-tool.mw-t-move").click();

  // ---- 8. against the authoritative scorecard
  { const ro = (await pg.locator('[data-testid="mw-readout"]').textContent()).replace(/\s+/g, " "), hc = (await pg.locator('[data-testid="mw-holecard"]').textContent()).replace(/\s+/g, " ");
    const mapped = readNum(hc, /Mapped: (\d+) yds/);
    ok(mapped === tY && /Par 4 · Stroke index 1/.test(hc) && new RegExp(`White${S.card} yds`).test(hc) && /Fits the card/.test(hc), `${tag}: beside the map: par 4, stroke index 1, the card's ${S.card} yds for White, mapped ${mapped} yds, "Fits the card"`);
    ok(new RegExp(`Hole 1\\s*Par 4\\s*Card ${S.card} yds\\s*Mapped ${mapped} yds\\s*Fits`).test(ro), `${tag}: and on the map itself (${ro})`);
    const rowT = (await pg.locator(".mw-table tbody tr").first().textContent()).replace(/\s+/g, " "); ok(new RegExp(`^1 ?4 ?${S.card} ?${mapped} ?Fits`).test(rowT), `${tag}: the scorecard table row: hole 1, par 4, card ${S.card}, map ${mapped}, Fits (${rowT.slice(0, 40)})`);
  }

  // ---- 9. layers, camera, full screen
  const hT0 = (await centres(pg, ".mw-handle.tee"))[0];
  await pg.locator('[data-testid="mw-layer"]').click(); await pg.locator('.mw-canvas[data-layer="street"]').waitFor(); await waitImg(pg, "ok");
  { const tl = await tilesIn(pg); const f = await footer(pg); const { img: im } = await canvasPng(pg); const rs = regionStats(im, 60, 60, im.w - 60, im.h - 70);
    ok(net.street >= tl.length && tl.every((t) => /tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/.test(t.src)) && rs.colours > 60, `${tag}: the street-map layer loads from the street-map host and is painted (${tl.length} tiles, ${rs.colours} colours)`);
    ok(/Base map © OpenStreetMap contributors/.test(f.attr.text) && !/Esri/.test(f.attr.text) && f.hit === false, `${tag}: its attribution replaces the imagery credit (${f.attr.text})`);
    ok(near((await centres(pg, ".mw-handle.tee"))[0], hT0, 0.6), `${tag}: the hole stays where it was when the layer changes`); await shot(pg, `workspace_street_${tag}`); }
  await pg.locator('[data-testid="mw-layer"]').click(); await pg.locator('.mw-canvas[data-layer="grid"]').waitFor();
  { const bar = pg.locator('[data-testid="mw-imgbar"]'); ok(await imgState(pg) === "grid" && await pg.locator(".mw-tile").count() === 0 && await pg.locator('[data-testid="mw-grid"]').count() === 1 && /Plain grid: no imagery/.test(await bar.textContent()) && /Plain grid: squares are \d+ yds/.test(await pg.locator('[data-testid="mw-imgnote"]').textContent()), `${tag}: the plain grid says it is a plain grid, with the size of a square`);
    ok(!/Esri|Base map/.test((await footer(pg)).attr.text), `${tag}: and credits no imagery it is not showing`); }
  await pg.locator('[data-testid="mw-layer"]').click(); await pg.locator('.mw-canvas[data-layer="sat"]').waitFor(); await waitImg(pg, "ok"); await tilesIn(pg);
  ok(await pg.locator('[data-testid="mw-imgbar"]').count() === 0 && await pg.locator('[data-testid="mw-grid"]').count() === 0, `${tag}: back on satellite the grid and its warning are gone`);
  { const s0 = (await pg.locator('[data-testid="mw-scale"]').textContent()).trim(); await pg.getByRole("button", { name: "Zoom in" }).click(); await pg.getByRole("button", { name: "Zoom in" }).click(); await pg.waitForTimeout(150);
    const s1 = (await pg.locator('[data-testid="mw-scale"]').textContent()).trim(); const t1 = (await centres(pg, ".mw-handle.tee"))[0];
    ok(readNum(s1, /^(\d+) yds/) < readNum(s0, /^(\d+) yds/) && !near(t1, hT0, 20), `${tag}: zooming in changes the scale (${s0} -> ${s1}) and moves the hole on screen`);
    await pg.getByRole("button", { name: "Rotate right" }).click(); await pg.waitForTimeout(120);
    const rot = await pg.locator('[data-testid="mw-tilebox"]').evaluate((e) => e.style.transform); const north = pg.getByRole("button", { name: "North up" });
    ok(/^rotate\(-?\d+(\.\d+)?deg\)$/.test(rot) && rot !== "rotate(0deg)" && await north.isEnabled(), `${tag}: rotating turns the imagery with the geometry (${rot})`);
    await north.click(); ok(await pg.locator('[data-testid="mw-tilebox"]').evaluate((e) => e.style.transform) === "" && await north.isDisabled(), `${tag}: north up squares it again (GAP1b: the tile layer carries no transform at all while north-up)`);
    // pan by dragging, then recentre
    const bb = await box(pg); await pg.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2); await pg.mouse.down(); await pg.mouse.move(bb.x + bb.width / 2 + 90, bb.y + bb.height / 2 + 60, { steps: 5 }); await pg.mouse.up(); await pg.waitForTimeout(120);
    const t2 = (await centres(pg, ".mw-handle.tee"))[0];
    await pg.locator('[data-testid="mw-recentre"]').click(); await pg.waitForTimeout(200); const hs = [...await centres(pg, ".mw-handle.tee"), ...await centres(pg, ".mw-handle.pin")];
    const mid = { x: (hs[0].x + hs[1].x) / 2, y: (hs[0].y + hs[1].y) / 2 };
    ok(Math.hypot(t2.x - t1.x, t2.y - t1.y) > 60 && /Recentre on hole 1/.test(await pg.locator('[data-testid="mw-recentre"]').getAttribute("aria-label")) && Math.abs(mid.x - bb.width / 2) < bb.width * 0.2 && Math.abs(mid.y - bb.height / 2) < bb.height * 0.2 && hs[0].y > hs[1].y, `${tag}: dragging pans the map; recentre frames hole 1 again, tee at the bottom`);
    await waitImg(pg, "ok"); await tilesIn(pg); }
  await pg.locator('[data-testid="mw-full"]').click(); await pg.locator('[data-testid="mw-stage"][data-full="1"]').waitFor(); await pg.waitForTimeout(250);
  { const f = await footer(pg); const st = await pg.locator('[data-testid="mw-stage"]').boundingBox();
    ok(st.x === 0 && st.y === 0 && Math.round(st.width) === W && Math.round(st.height) === Hh && f.canvas.w >= W - 20 && f.canvas.h >= Hh - 150, `${tag}: full screen: the editor covers the screen and the map is ${Math.round(f.canvas.w)}x${Math.round(f.canvas.h)} of ${W}x${Hh}`);
    ok(f.hit === false && f.ctl.every((c) => c.inside) && await pg.locator('[data-testid="mw-strip"]').isVisible() && await pg.locator(".mw-tools").isVisible() && await pg.getByRole("button", { name: "Exit full screen" }).isVisible(), `${tag}: with the hole strip, the tools and a visible way out; scale and attribution still apart`);
    await waitImg(pg, "ok"); await tilesIn(pg); const { img: im } = await canvasPng(pg); const rs = regionStats(im, 60, 60, im.w - 60, im.h - 70); ok(rs.colours > 60, `${tag}: and imagery fills the larger map (${rs.colours} colours)`);
    await shot(pg, `workspace_fullscreen_${tag}`);
    if (desktop) { await pg.keyboard.press("Escape"); } else await pg.getByRole("button", { name: "Exit full screen" }).click();
    await pg.locator('[data-testid="mw-stage"]:not([data-full])').waitFor(); ok(Math.round((await pg.locator('[data-testid="mw-stage"]').boundingBox()).width) < W, `${tag}: leaving full screen returns to the workspace`); }
  if (!desktop) { // landscape phone
    await pg.setViewportSize({ width: 844, height: 390 }); await pg.waitForTimeout(300); await pg.locator('[data-testid="mw-full"]').click(); await pg.locator('[data-testid="mw-stage"][data-full="1"]').waitFor(); await pg.waitForTimeout(300);
    const f = await footer(pg); ok(f.canvas.w >= 820 && f.canvas.h >= 240 && f.ctl.every((c) => c.inside) && !f.ctlHit && f.hit === false, `landscape phone (844x390): full screen gives a ${Math.round(f.canvas.w)}x${Math.round(f.canvas.h)} map with every control inside it`);
    await waitImg(pg, "ok"); await shot(pg, "workspace_fullscreen_landscape_844");
    await pg.getByRole("button", { name: "Exit full screen" }).click(); await pg.setViewportSize({ width: W, height: Hh }); await pg.waitForTimeout(300); await waitImg(pg, "ok"); }

  // ---- 10. preview and publish
  await pg.getByRole("button", { name: "Preview" }).click(); await pg.locator('[data-testid="mw-review"]').waitFor({ timeout: 8000 });
  { const tx = (await pg.locator('[data-testid="mw-review"]').textContent()).replace(/\s+/g, " "); const cell = (await pg.locator('[data-testid="mw-pv-holes"] .mw-pv-hole').first().textContent()).replace(/\s+/g, " ");
    // P13: the administrator's own Publish is the decision. One hole of nine is mapped: golfers get that hole's
    // distance, and the preview says so before anything is published.
    ok(/Preview: what golfers would receive/.test(tx) && /Nothing is published yet/.test(tx) && !/NO distances/.test(tx) && /^1 ?\d{3} yds$/.test(cell), `${tag}: the preview says nothing is published yet, and shows the distance golfers will get on hole 1 (${cell}; ${flat13(await pg.locator('[data-testid="mw-pv-state"]').innerText())})`); }
  await pg.getByRole("button", { name: "Close preview" }).click();
  await pg.getByRole("button", { name: "Publish", exact: true }).click();
  await pg.locator(".mw-msg", { hasText: /^Published\./ }).waitFor({ timeout: 10000 });
  { const m = await pg.locator(".mw-msg").textContent(); ok(await asking(pg) === 0 && await pg.locator('[data-testid="m9-ask-confirm"]').count() === 0 && dialogs.length === 0, `${tag}: published with one tap; nothing was asked (${m})`);
    const v = await adm(`/api/admin/courses/mapview?id=${C.id}`); const h = v.saved && v.saved.map.holes.find((x) => x.ref === 1);
    ok(v.saved.version === 1 && v.draft === null && !!h && h.line.length === 3 && yds(h.greenC, S.G) < 4, `${tag}: version 1 is the published map; the draft is gone`);
    ok((await pg.locator('[data-testid="mw-state"]').textContent()).trim() === "Not verified" && await pg.locator('[data-testid="mw-state"]').getAttribute("data-version") === "1" && await pg.locator('[data-testid="mw-draft"]').count() === 0, `${tag}: the workspace shows it`); }
  await mapMenu(pg, "History"); await pg.locator('[data-testid="mw-revs"]').waitFor({ timeout: 8000 });
  ok(/Version 1 \(published\)/.test(await pg.locator('[data-testid="mw-revs"]').textContent()) && /hole 1/i.test(await pg.locator('[data-testid="mw-revs"]').textContent()), `${tag}: the revision history has it and says by itself what changed (${(await pg.locator('[data-testid="mw-revs"]').textContent()).slice(0, 160)})`);
  await pg.getByRole("button", { name: "Close history" }).click();
  // P13: what the administrator published is what golfers get, at once; Verify is a separate, optional statement
  { const pre = await (await api(`/api/holemap?lat=${S.G[0]}&lng=${S.G[1]}&holes=9&hv=1&cid=${C.id}&course=${encodeURIComponent(NAME)}`)).json();
    ok(pre.available === true && pre.guidance !== "withheld" && pre.trusted !== true && pre.holes.length === 1 && Array.isArray(pre.holes[0].greenC), `${tag}: the published hole reaches golfers with no second step, and is not called verified (${pre.guidance || "shown"}/${pre.geoState})`);
    await mapMenu(pg, "Verify");
    await pg.locator(".mw-msg", { hasText: /^Marked as verified/ }).waitFor({ timeout: 10000 });
    ok((await pg.locator('[data-testid="mw-state"]').textContent()).trim().startsWith("Verified") && dialogs.length === 0, `${tag}: the administrator verifies it with one tap (${(await pg.locator('[data-testid="mw-state"]').textContent()).trim()})`); }
  await ctx.close();

  // ---- 11. a golfer plays it
  const acc = await account(`p12fg${tag}`, "Gail");
  const gctx = await browser.newContext({ viewport: { width: W, height: Hh }, deviceScaleFactor: 1 });
  await serveTiles(gctx);
  await gctx.addInitScript((a) => { try { if (sessionStorage.getItem("__s")) return; sessionStorage.setItem("__s", "1"); localStorage.clear(); localStorage.setItem("gs:account", JSON.stringify(a)); } catch { /* */ } }, acc);
  const g = await gctx.newPage(); g.on("pageerror", (e) => { FAIL++; console.log("  PAGEERR golfer", String(e).slice(0, 200)); });
  await g.goto(`${base}/#/`, { waitUntil: "load", timeout: 20000 }); await g.locator(".cpi .searchbox input").waitFor({ timeout: 10000 });
  await g.locator(".cpi .searchbox input").fill(`cedar hollow ${W}`); const srow = g.locator(".cpi button.srow", { hasText: NAME }).first(); await srow.waitFor({ timeout: 8000 }); await srow.click(); await g.locator(".coursecard").waitFor({ timeout: 8000 });
  const c0 = created.length, m0 = maps.length;
  await g.locator("button.primary", { hasText: /Create round/ }).click();
  await g.waitForFunction(() => /#\/r\//.test(location.hash), null, { timeout: 10000 });
  await until(() => created.length > c0, 6000);
  const code = await g.evaluate(() => (location.hash.match(/#\/r\/([A-Za-z0-9]+)/) || [])[1] || "");
  const st = await (await api(`/api/round/${code}`)).json();
  ok(!!code && st.courseId === C.id, `${tag}: a golfer finds the course in Everyday Golf and starts a round on it (${code})`);
  const play = g.getByRole("button", { name: /^Hole$/ }).last(); await play.waitFor({ timeout: 10000 }); await play.click();
  await g.locator(".holehead, .glmap-top, .holemap-empty").first().waitFor({ timeout: 10000 });
  await until(() => maps.length > m0, 20000);
  const gm = maps[maps.length - 1]; const gh = gm && (gm.holes || []).find((h) => h.ref === 1);
  ok(!!gh && gm.available === true && Array.isArray(gh.greenC) && yds(gh.greenC, S.G) < 4 && gh.line.length === 3, `${tag}: the app is served the published hole 1 (green within 4 yds of the true position, the dogleg centreline)`);
  const sw = g.getByRole("button", { name: /Diagram/i }).first(); if (await sw.isVisible().catch(() => false)) await sw.click();
  await g.waitForFunction(() => !!document.querySelector(".holemap-legend, .glmap-panel .dist-row") || /From mapped tee|From the tee/.test(document.body.innerText), null, { timeout: 20000 });
  { const v = await g.evaluate(() => ({ hole: ((document.querySelector(".holehead .hnum")?.textContent || "").match(/Hole\s*(\d+)/) || (document.querySelector(".glmap-top")?.getAttribute("aria-label") || "").match(/Hole\s*(\d+)/) || [])[1] || "", held: !!document.querySelector('[data-testid="hole-withheld"], [data-testid="map-withheld"], [data-testid="no-distances"]'), text: (document.querySelector(".hx")?.textContent || document.body.innerText).replace(/\s+/g, " ") }));
    const nums = (v.text.match(/\b\d{3}\b/g) || []).map(Number);
    ok(v.hole === "1" && !v.held && nums.some((n) => Math.abs(n - tY) <= 12 || Math.abs(n - S.straight) <= 12), `${tag}: the golfer's hole 1 shows distances from the published geometry (a ${nums.filter((n) => Math.abs(n - tY) <= 12 || Math.abs(n - S.straight) <= 12)[0]} yds figure; mapped ${tY}), nothing withheld`);
    await shot(g, `workspace_golfer_hole_${tag}`); }
  await gctx.close();

  // ---- the map holds still while a point is being tapped
  // The autosave answers about 0.8 s after a change, often as the next point is tapped. "Draft saved <date, time>" is wider
  // than "Saving draft...": where the bar above the map had room for one and not the other, the map moved 50 px at that
  // moment and the point was stored 50 px from where it was tapped. Here the bar is given just that much room (so the check
  // does not depend on the font or the hour), the save's answer is held, and it is let through between finding the point
  // and pressing on it. The browser's own scroll compensation is off: not every engine has it.
  { const nineT = Array.from({ length: 9 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1, yards: 380 }));
    const K = await up({ name: `Steady Tap ${W}`, where: "Gridtown, WI", holes: nineT, tees: [{ name: "White", holes: nineT }], source: "provider", coordSrc: "provider", lat: OUT[W][0] + 0.3, lng: OUT[W][1] });
    const kctx = await browser.newContext({ viewport: { width: W, height: Hh }, deviceScaleFactor: 1, hasTouch: !desktop }); await serveTiles(kctx);
    let hold = true; const held = []; const letThrough = () => { hold = false; held.splice(0).forEach((f) => f()); };
    await kctx.route(/\/api\/admin\/courses\/mapdraft/, async (r) => { const resp = await r.fetch(); if (hold) await new Promise((f) => held.push(f)); await r.fulfill({ response: resp }); });
    const kp = await kctx.newPage(); kp.on("pageerror", (e) => { FAIL++; console.log("  PAGEERR steady", String(e).slice(0, 200)); });
    await kp.goto(`${base}/#/admin/course/${K.id}/map`, { waitUntil: "load" }); await kp.locator(".cda-authcard").waitFor({ timeout: 8000 }); await kp.locator(".admin-pw").fill("K"); await kp.getByRole("button", { name: "Log in" }).click();
    await kp.locator('[data-testid="map-workspace"]').waitFor({ timeout: 10000 }); await waitImg(kp, "ok"); await tilesIn(kp); await kp.addStyleTag({ content: ".cda-main{overflow-anchor:none}" });
    await kp.locator(".mw-hbtn", { hasText: /^1$/ }).click(); const kb = await box(kp); const at = (fx, fy) => ({ x: Math.round(kb.width * fx), y: Math.round(kb.height * fy) });
    const T = at(0.45, 0.72), D1 = at(0.52, 0.5), D2 = at(0.5, 0.38), G = at(0.42, 0.26), say = (l) => l.map((q) => `${Math.round(q.x)},${Math.round(q.y)}`).join(" ");
    await tap(kp, kb, T); await tap(kp, kb, G); await kp.locator(".mw-tool.mw-t-line").click(); await tap(kp, kb, T); await tap(kp, kb, D1);
    await until(() => held.length > 0, 8000); // the save has reached the server; its answer is on the way
    if (desktop) await kp.evaluate(() => { const w = (q) => document.querySelector(q).getBoundingClientRect().width; const bar = document.querySelector(".mw-bar"); bar.style.maxWidth = `${Math.ceil(w(".mw-status") + w(".mw-acts") + parseFloat(getComputedStyle(bar).columnGap) + 12)}px`; });
    const q = await box(kp), chip = () => kp.locator('[data-testid="mw-draft"]').evaluate((e) => ({ t: e.textContent, w: e.getBoundingClientRect().width })), c0 = await chip();
    letThrough(); await kp.locator('[data-testid="mw-draft"][data-state="saved"]').waitFor({ timeout: 8000 });
    const q1 = await kp.locator(".mw-canvas").boundingBox(), c1 = await chip(); await kp.mouse.click(q.x + D2.x, q.y + D2.y);
    ok(/^Saving draft/.test(c0.t) && /^Draft saved .*\d/.test(c1.t) && Math.abs(c1.w - c0.w) < 0.5 && Math.abs(q1.y - q.y) < 0.5, `${tag}: the map does not move when the autosave answers (the map's top ${q.y.toFixed(0)} -> ${q1.y.toFixed(0)}; the status ${c0.w.toFixed(0)} -> ${c1.w.toFixed(0)} px wide)`);
    // anything else that arrives above the map DURING a press: still a tap, at the point that was pressed, and the map is not dragged
    const q2 = await box(kp); await kp.mouse.move(q2.x + G.x, q2.y + G.y); await kp.mouse.down();
    await kp.evaluate(() => { const d = document.createElement("div"); d.style.height = "40px"; d.id = "late"; document.querySelector(".mw-bar").before(d); }); const q3 = await kp.locator(".mw-canvas").boundingBox();
    await kp.mouse.move(q2.x + G.x + 1, q2.y + G.y); await kp.mouse.up(); await kp.evaluate(() => document.getElementById("late").remove());
    await kp.getByRole("button", { name: /Finish centerline/ }).click(); const kl = await centres(kp, ".mw-handle.ln"), kt = await centres(kp, ".mw-handle.tee");
    ok(kl.length === 4 && near(kl[0], T, 1.5) && near(kl[1], D1, 1.5) && near(kl[2], D2, 1.5), `${tag}: a point tapped as the autosave answers is stored where it was tapped (${say(kl)} for ${say([T, D1, D2, G])})`);
    ok(q3.y - q2.y > 30 && kl.length === 4 && near(kl[3], G, 2) && near(kt[0], T, 1.5), `${tag}: a press during which the page moves (${(q3.y - q2.y).toFixed(0)} px) is still a tap at the point pressed, and does not drag the map (${say(kl.slice(3))} for ${say([G])}; the tee ${say(kt)} for ${say([T])})`);
    await kctx.close(); }

  // ---- imagery outage: said plainly, recoverable, and never a silent publish
  const nine = Array.from({ length: 9 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1, yards: 380 }));
  const O = await up({ name: `Outage Meadows ${W}`, where: "Gridtown, WI", holes: nine, tees: [{ name: "White", holes: nine }], source: "provider", coordSrc: "provider", lat: OUT[W][0], lng: OUT[W][1] });
  const octx = await browser.newContext({ viewport: { width: W, height: Hh }, deviceScaleFactor: 1, hasTouch: !desktop });
  const onet = await serveTiles(octx); onet.fail = true;
  const op = await octx.newPage(); op.on("pageerror", (e) => { FAIL++; console.log("  PAGEERR outage", String(e).slice(0, 200)); });
  await op.goto(`${base}/#/admin/course/${O.id}/map`, { waitUntil: "load" }); await op.locator(".cda-authcard").waitFor({ timeout: 8000 }); await op.locator(".admin-pw").fill("K"); await op.getByRole("button", { name: "Log in" }).click();
  await op.locator('[data-testid="map-workspace"]').waitFor({ timeout: 10000 }); await waitImg(op, "unavailable");
  { const bar = op.locator('[data-testid="mw-imgbar"]'); const t = (await bar.textContent()).replace(/\s+/g, " ");
    ok(onet.sat > 0 && /Satellite could not be loaded\. A plain grid is shown instead/.test(t) && await bar.getByRole("button", { name: "Retry" }).isVisible() && await bar.getByRole("button", { name: "Street map" }).isVisible() && await bar.getByRole("button", { name: "Continue on a plain grid" }).isVisible(), `${tag}: when every tile fails the editor says imagery could not be loaded and offers retry, the street map, or the plain grid`);
    const { img: im } = await canvasPng(op); const rs = regionStats(im, 4, 4, im.w - 4, im.h - 4);
    ok(await op.locator('[data-testid="mw-grid"]').count() === 1 && /Satellite unavailable: plain grid/.test(await op.locator('[data-testid="mw-imgnote"]').textContent()) && rs.colours >= 3 && await op.locator(".mw-tile:visible").count() === 0, `${tag}: the canvas shows a labelled grid, never an unexplained blank or broken-image icons (${rs.colours} colours)`);
    ok(!/Esri|Base map/.test((await footer(op)).attr.text), `${tag}: and no imagery is credited while none is shown`);
    await shot(op, `workspace_imagery_unavailable_${tag}`);
    onet.fail = false; await bar.getByRole("button", { name: "Retry" }).click(); await waitImg(op, "ok"); await tilesIn(op);
    ok(await op.locator('[data-testid="mw-imgbar"]').count() === 0 && await op.locator('[data-testid="mw-grid"]').count() === 0, `${tag}: Retry brings the imagery back and clears the warning`); }
  // the outage returns; the administrator carries on, on the plain grid
  onet.fail = true; await op.getByRole("button", { name: "Zoom out" }).click(); await waitImg(op, "unavailable");
  await op.locator('[data-testid="mw-imgbar"]').getByRole("button", { name: "Continue on a plain grid" }).click(); await op.locator('.mw-canvas[data-img="grid"]').waitFor();
  await op.locator(".mw-hbtn", { hasText: /^2$/ }).click(); const ob = await box(op);
  await op.mouse.click(ob.x + ob.width / 2 - 20, ob.y + ob.height / 2 + 90); await op.waitForTimeout(90); await op.mouse.click(ob.x + ob.width / 2 - 20, ob.y + ob.height / 2 - 90);
  await op.locator('[data-testid="mw-noref"]').waitFor({ timeout: 6000 });
  ok((await op.locator('[data-testid="mw-noref"]').textContent()).trim() === "Placed without imagery", `${tag}: a hole placed on the plain grid is flagged on the draft`);
  await op.locator('[data-testid="mw-draft"][data-state="saved"]').waitFor({ timeout: 8000 });
  { const direct = await adm("/api/admin/courses/mappublish", { id: O.id, layout: null, baseVersion: 0, reason: "attempt without a statement" });
    ok(direct.ok === false && direct.error === "reference-ack-required" && (await adm(`/api/admin/courses/mapview?id=${O.id}`)).saved === null, `${tag}: the server refuses to publish it without a statement of what it was checked against`); }
  await op.getByRole("button", { name: "Publish", exact: true }).click(); 
  { const q = op.locator('[data-testid="m9-ask-confirm"]').last(); await q.waitFor({ timeout: 8000 }); const qt = (await q.textContent()).replace(/\s+/g, " ");
    ok(/Some positions were placed with no satellite picture or map on screen/.test(qt) && await q.locator("textarea, input").count() === 0, `${tag}: publishing asks once, in plain words, with nothing to write (${qt.slice(0, 120)})`);
    await q.getByRole("button", { name: "Cancel" }).click(); await op.locator(".mw-msg", { hasText: /^Not published\. Your draft is kept/ }).waitFor({ timeout: 6000 });
    ok((await adm(`/api/admin/courses/mapview?id=${O.id}`)).saved === null, `${tag}: Cancel publishes nothing and keeps the draft`); }
  await op.getByRole("button", { name: "Publish", exact: true }).click(); await yes(op, /no satellite picture or map/);
  await op.locator(".mw-msg", { hasText: /^Published\./ }).waitFor({ timeout: 10000 });
  { const rv = await adm(`/api/admin/courses/maprevs?id=${O.id}`); const r1 = (rv.revisions || []).find((r) => r.version === 1);
    ok(!!r1 && /^placed without imagery/.test(r1.override) && !/survey|yardage|imagery and/.test(r1.override), `${tag}: that it was placed without imagery is recorded on the published revision (${r1 && r1.override})`);
    await mapMenu(op, "History"); await op.locator('[data-testid="mw-revs"]').waitFor({ timeout: 8000 });
    ok(/placed without imagery/.test(await op.locator('[data-testid="mw-revs"]').textContent()), `${tag}: and shown in the revision history`); await shot(op, `workspace_published_without_imagery_${tag}`); }
  await octx.close();
}

// ---- tablet (820x1180): the shell and the editor at an in-between width
{ const ctx = await browser.newContext({ viewport: { width: 820, height: 1180 }, deviceScaleFactor: 1, hasTouch: true }); await serveTiles(ctx);
  const pg = await ctx.newPage(); pg.on("pageerror", (e) => { FAIL++; console.log("  PAGEERR tablet", String(e).slice(0, 200)); });
  const list = (await adm("/api/admin/courses/list")).courses; const C = list.find((c) => c.name === "Cedar Hollow 390 Links");
  await pg.goto(`${base}/#/admin/course/${C.id}/map?hole=1`, { waitUntil: "load" }); await pg.locator(".cda-authcard").waitFor({ timeout: 8000 }); await pg.locator(".admin-pw").fill("K"); await pg.getByRole("button", { name: "Log in" }).click();
  await pg.locator('[data-testid="map-workspace"]').waitFor({ timeout: 10000 }); await waitImg(pg, "ok"); await tilesIn(pg);
  const s = await shell(pg), f = await footer(pg);
  ok(!s.titleClip && !s.whoClip && s.nav.every((n) => n.rt <= 820.5 && !n.clip) && !s.navOver && !s.docOver, "tablet (820): header and navigation are whole, nothing scrolls sideways");
  ok(/Hole 1 map editor/.test(await pg.locator(".mw-svg").getAttribute("aria-label")) && (await centres(pg, ".mw-handle.tee")).length === 1 && f.hit === false && f.ctl.every((c) => c.inside) && f.canvas.w >= 700, `tablet (820): the published hole opens over imagery in a ${Math.round(f.canvas.w)}x${Math.round(f.canvas.h)} map`);
  await pg.evaluate(() => document.querySelector(".mw-canvas").scrollIntoView({ block: "center" })); await shot(pg, "workspace_hole_820"); await ctx.close(); }

await browser.close(); await B.close(); TS.close();
console.log(`\nP12F workspace journey: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
