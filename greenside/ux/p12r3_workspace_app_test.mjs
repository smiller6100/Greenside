// P12R3 — the universal mapping workspace in the RUNNING app (built SPA + REAL worker in miniflare, REAL Marquette GC
// OpenStreetMap fixture) at 390 and 1280 wide. Journey: a deep link opens the exact course and hole with the issue
// highlighted -> previous / next hole (buttons; arrow keys on desktop) -> whole course -> measure two points, then
// several (per-segment + total, yards and metres), then tee to green along the centerline -> move a green -> the draft
// is autosaved on the server and NOT served to golfers -> undo / redo -> reload (the draft comes back) -> preview ->
// publish with a reason -> history -> restore an earlier revision -> a draft that fails the scorecard needs an
// override -> a course with NO OpenStreetMap geometry is mapped from its scorecard on an empty map and published.
// Satellite tiles are blocked in this browser: everything here runs on the non-satellite fallback.
// Run: npx vite build && npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node ux/p12r3_workspace_app_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { evidenceDir } from "./evidence_dir.mjs";
import { blockProduction } from "./p12_netguard.mjs";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) { PASS++; if (process.env.V) console.log("  ok:", m); } else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.P12R3_PORT), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "p12"); mkdirSync(SHOTS, { recursive: true }); const SHOT = process.env.SHOTS !== "0";
const OSM = JSON.parse(readFileSync(join(ROOT, "worker/fixtures/osm/marquette_gc.json"), "utf8"));
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  outboundService: async (req) => {
    const u = new URL(req.url);
    if (/overpass/.test(u.hostname)) { const far = /46\.9|47\.1/.test(decodeURIComponent(u.search + (await req.clone().text().catch(() => "")))); return new Response(JSON.stringify({ elements: far ? [] : OSM.elements }), { headers: { "content-type": "application/json" } }); }
    if (u.hostname === "api.openstreetmap.org") return new Response("down", { status: 503 });
    return new Response("no network in test", { status: 599 });
  },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
    if (u.pathname.startsWith("/api")) {
      const c = []; for await (const x of req) c.push(x); const body = Buffer.concat(c);
      const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : body });
      res.statusCode = r.status; res.setHeader("content-type", r.headers.get("content-type") || "application/json"); res.end(Buffer.from(await r.arrayBuffer())); return;
    }
    let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
    res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p));
  } catch (e) { res.statusCode = 500; res.end(String(e)); }
});
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const until = async (f, ms = 10000) => { const t = Date.now(); for (;;) { const v = await f(); if (v) return v; if (Date.now() - t > ms) return null; await new Promise((r) => setTimeout(r, 80)); } };
const adm = async (p, body) => (await (await mf.dispatchFetch(base + p, { method: body ? "POST" : "GET", headers: { "x-admin-key": "K", "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined })).json());
const holeWays = OSM.elements.filter((e) => e.tags.golf === "hole");
const parOf = (ws) => { const o = {}; for (const w of ws) o[Number(w.tags.ref)] = Number(w.tags.par); return o; };
const GW_PAR = parOf(holeWays.filter((w) => w.geometry[0].lat < 46.5312)), HT_PAR = parOf(holeWays.filter((w) => w.geometry[0].lat >= 46.5312));
const cardOf = (pars, yards = {}) => Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: pars[i + 1], si: ((i * 7) % 18) + 1, ...(yards[i + 1] ? { yards: yards[i + 1] } : {}) }));
const CLUB = { lat: 46.5336581, lng: -87.4238937 };
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
const up = async (b) => (await CAT.fetch("https://do/upsert", { method: "POST", body: JSON.stringify(b) })).json();
// one course WITH OpenStreetMap data and one with NONE per width, so each width runs the whole journey on fresh data
const GWH = cardOf(GW_PAR, { 7: 347, 13: 514 }), HTH = cardOf(HT_PAR, { 7: 132, 13: 318 });
const WITH = { 390: { c: await up({ name: "Marquette Gc — Greywalls", where: "Marquette, MI", holes: GWH, tees: [{ name: "White", holes: GWH }], defaultTee: "White", source: "provider", coordSrc: "provider", ...CLUB }), name: "Marquette Gc — Greywalls", osm: /Greywalls/, pars: GW_PAR },
  1280: { c: await up({ name: "Marquette Gc — Heritage", where: "Marquette, MI", holes: HTH, tees: [{ name: "White", holes: HTH }], defaultTee: "White", source: "provider", coordSrc: "provider", ...CLUB }), name: "Marquette Gc — Heritage", osm: /^Marquette Golf Club$/, pars: HT_PAR } };
const nine = Array.from({ length: 9 }, (_, i) => ({ num: i + 1, par: 3, si: i + 1, yards: 150 }));
const NONE = { 390: { c: await up({ name: "Hand Drawn Nine", where: "Nowhere, MI", holes: nine, tees: [{ name: "Red", holes: nine }], source: "provider", coordSrc: "provider", lat: 46.9, lng: -87.9 }), at: { lat: 46.9, lng: -87.9 }, name: "Hand Drawn Nine" },
  1280: { c: await up({ name: "Pencil Lake Nine", where: "Elsewhere, MI", holes: nine, tees: [{ name: "Red", holes: nine }], source: "provider", coordSrc: "provider", lat: 47.1, lng: -88.3 }), at: { lat: 47.1, lng: -88.3 }, name: "Pencil Lake Nine" } };
for (const w of [390, 1280]) { const W = WITH[w]; const o = await adm(`/api/admin/courses/osmcourses?id=${W.c.id}`); const pick = o.courses.find((c) => W.osm.test(c.name || ""));
  const r = await adm("/api/admin/courses/mapedit", { id: W.c.id, baseVersion: 0, useOsm: { osmId: pick.osmId, sig: pick.sig }, reason: "setup: the OSM course" }); if (!r.ok) throw new Error("setup failed " + JSON.stringify(r)); }
const golfer = async (c, name, n = 18, at = CLUB) => (await (await mf.dispatchFetch(`${base}/api/holemap?lat=${at.lat}&lng=${at.lng}&holes=${n}&hv=1&course=${encodeURIComponent(name)}&cid=${c.id}`)).json());
const browser = await chromium.launch();
const shot = async (pg, name) => { if (SHOT) await pg.screenshot({ path: join(SHOTS, name + ".png") }); };
const yes = async (pg, re) => { const d = pg.locator('[data-testid="m9-ask-confirm"]').last(); await d.waitFor({ timeout: 10000 }); const t = (await d.innerText()).replace(/\s+/g, " "); if (re && !re.test(t)) { FAIL++; console.log("  FAIL: the question reads: " + t); } await d.locator("button.primary, button.dangerbtn").click(); await d.waitFor({ state: "detached", timeout: 6000 }).catch(() => {}); return t; }; // P13: one plain question, nothing to write
const typing = (pg) => pg.locator('[data-testid="m9-ask-text"]').count(); // P13: no course-administration action asks for text
const mapMenu = async (pg, name) => { await pg.locator('[data-testid="mw-more"] > button').click(); await pg.locator('[data-testid="mw-more"]').getByRole("button", { name }).click(); }; // the map's own menu
const dirtyHoles = async (pg) => ((await pg.locator('[data-testid="mw-draft"]').count()) ? Number(await pg.locator('[data-testid="mw-draft"]').getAttribute("data-dirty")) : 0); // holes changed and not published
const ver = async (pg) => { const e = pg.locator('[data-testid="mw-state"]'), n = await e.getAttribute("data-version"); return `${(await e.textContent()).trim()}${n ? ` · version ${n}` : ""}`; }; // the chip, and the version it stands for (shown in the map's history)
const login = async (pg) => { await pg.locator(".cda-authcard").waitFor({ timeout: 8000 }); await pg.locator(".admin-pw").fill("K"); await pg.getByRole("button", { name: "Log in" }).click(); };
const label = (pg) => pg.locator(".mw-svg").getAttribute("aria-label");
const canvas = async (pg) => { await pg.locator(".mw-canvas").scrollIntoViewIfNeeded(); await pg.evaluate(() => document.querySelector(".mw-canvas").scrollIntoView({ block: "center" })); return pg.locator(".mw-svg").boundingBox(); };
const draftSaved = (pg) => pg.locator('[data-testid="mw-draft"][data-state="saved"]').waitFor({ timeout: 8000 });
// every control in the workspace is a full touch target and shows its whole label
const targets = (pg) => pg.evaluate(() => { const bad = [];
  for (const el of document.querySelectorAll(".mw button, .mw select")) { const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue; const name = (el.getAttribute("aria-label") || el.textContent || el.tagName).trim().slice(0, 30);
    if (r.height < 43.5 || r.width < 43.5) bad.push(`small ${name} ${Math.round(r.width)}x${Math.round(r.height)}`);
    if (el.tagName === "BUTTON" && el.scrollWidth > el.clientWidth + 1) bad.push(`clipped ${name}`); }
  return bad; });
const overflowX = (pg) => pg.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);

for (const [W, Hh] of [[390, 844], [1280, 800]]) {
  const tag = String(W), C = WITH[W], N = NONE[W], desktop = W >= 1280;
  const ctx = await browser.newContext({ viewport: { width: W, height: Hh }, deviceScaleFactor: 1, hasTouch: !desktop });
  let tiles = 0; await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps/, (r) => { if (/arcgisonline/.test(r.request().url())) tiles++; return r.abort(); });
  await blockProduction(ctx); // the production site: HTTP and WebSocket (ux/p12_netguard.mjs)
  const pg = await ctx.newPage(); pg.on("pageerror", (e) => { FAIL++; console.log("  PAGEERR", String(e).slice(0, 300)); });
  const v0 = await adm(`/api/admin/courses/mapview?id=${C.c.id}`); const pub3 = v0.saved.map.holes.find((h) => h.ref === 3).greenC;

  // ---- 1. deep link: the exact course and hole, the issue highlighted
  const MSG = "Mapped 132 yds, card 347: check the hole";
  await pg.goto(`${base}/#/admin/course/${C.c.id}/map?hole=7&issue=distance-suspicious&msg=${encodeURIComponent(MSG)}`, { waitUntil: "load" });
  await login(pg);
  await pg.locator('[data-testid="mw-issue"]').waitFor({ timeout: 10000 });
  await pg.waitForFunction(() => /Hole 7 map editor/.test(document.querySelector(".mw-svg")?.getAttribute("aria-label") || ""), null, { timeout: 8000 }).catch(() => {});
  const issueTxt = await pg.locator('[data-testid="mw-issue"]').textContent();
  ok(/Hole 7/.test(issueTxt) && !/distance-suspicious/.test(issueTxt) && await pg.locator('[data-testid="mw-issue"]').getAttribute("data-code") === "distance-suspicious" && issueTxt.includes(MSG), `${tag}: the deep link shows the hole and the readable message; the internal issue code is not printed (it stays an attribute) (${issueTxt.trim().slice(0, 70)})`);
  ok(/Hole 7 map editor/.test(await label(pg)) && (await pg.locator(".cws-name h1").textContent()) === C.name, `${tag}: it opens that course on hole 7`);
  ok(await pg.locator('.mw-hbtn.issue.on').textContent() === "7" && await pg.locator('[data-testid="mw-issue-ring"]').count() === 1 && await pg.locator(".mw-table tbody tr.issue").count() === 1, `${tag}: hole 7 is marked in the hole strip, on the map and in the scorecard table`);
  { const hc = await pg.locator('[data-testid="mw-holecard"]').textContent(); const want = C.pars[7];
    ok(/Hole 7/.test(hc) && new RegExp(`Par ${want}`).test(hc) && /Stroke index \d+/.test(hc) && /White/.test(hc) && /Mapped: \d+ yds · \d+ m/.test(hc), `${tag}: the hole's scorecard sits beside the map: par, stroke index, each tee, mapped length in yards and metres (${hc.slice(0, 90)})`);
    if (W === 390) ok(/347 yds/.test(hc), "390: the tee's card yardage is shown for comparison"); }
  await shot(pg, `workspace_deeplink_${tag}`);
  await pg.getByRole("button", { name: "Dismiss the issue" }).click();
  ok(!(await pg.locator('[data-testid="mw-issue"]').count()) && !(await pg.locator(".mw-hbtn.issue").count()), `${tag}: the issue can be dismissed`);

  // ---- 2. previous / next, whole course, hole selection
  await pg.getByRole("button", { name: "Next hole" }).click();
  ok(/Hole 8 map editor/.test(await label(pg)), `${tag}: Next hole goes to hole 8`);
  if (desktop) { await pg.keyboard.press("ArrowLeft"); ok(/Hole 7 map editor/.test(await label(pg)), "1280: the left arrow key goes back to hole 7"); await pg.keyboard.press("ArrowRight"); await pg.keyboard.press("ArrowRight"); ok(/Hole 9 map editor/.test(await label(pg)), "1280: the right arrow key steps forward"); await pg.keyboard.press("Escape"); ok(/Whole course/.test(await label(pg)), "1280: Escape returns to the whole course"); }
  else { await pg.getByRole("button", { name: "Previous hole" }).click(); ok(/Hole 7 map editor/.test(await label(pg)), "390: Previous hole goes back to hole 7"); await pg.locator(".mw-hbtn.all").click(); }
  ok(/Whole course/.test(await label(pg)) && await pg.locator(".mw-num").count() === 18 && await pg.locator(".mw-hbtn:not(.all)").count() === 18, `${tag}: the whole-course view numbers all 18 holes, each selectable`);
  await shot(pg, `workspace_course_${tag}`);
  { const cv = await pg.locator(".mw-canvas").boundingBox(), sd = await pg.locator(".mw-side").boundingBox();
    ok(desktop ? sd.x >= cv.x + cv.width - 1 && sd.width >= 300 : sd.y >= cv.y + cv.height - 1 && sd.width <= W, `${tag}: ${desktop ? "map with the side panel beside it" : "map with the scorecard stacked under it"}`); }
  await pg.locator('.mw-hbtn', { hasText: /^3$/ }).click();
  ok(/Hole 3 map editor/.test(await label(pg)), `${tag}: a hole is opened from the strip`);

  // ---- 3. measuring: two points, then several (segments + total), yards and metres; tee to green
  await pg.getByRole("button", { name: /^Measure$/ }).click();
  let sv = await canvas(pg);
  await pg.mouse.click(sv.x + sv.width * 0.35, sv.y + sv.height * 0.75); await pg.mouse.click(sv.x + sv.width * 0.35, sv.y + sv.height * 0.45);
  const t2 = (await pg.locator('[data-testid="mw-tape"] .mw-tape-tot').textContent()).trim(); const m2 = /^(\d+) yds · (\d+) m$/.exec(t2);
  ok(m2 && Number(m2[1]) > 5 && Math.abs(Number(m2[1]) / 1.0936 - Number(m2[2])) <= 1.5, `${tag}: two taps give a distance in yards and metres (${t2})`);
  await pg.mouse.click(sv.x + sv.width * 0.6, sv.y + sv.height * 0.3);
  const segs = (await pg.locator('[data-testid="mw-tape-segs"] li').allTextContents()).map((x) => Number(/^(\d+) yds/.exec(x.trim())?.[1])); const t3 = Number(/^(\d+) yds/.exec((await pg.locator('[data-testid="mw-tape"] .mw-tape-tot').textContent()).trim())?.[1]);
  ok(segs.length === 2 && segs[0] === Number(m2[1]) && Math.abs(segs[0] + segs[1] - t3) <= 1 && t3 > Number(m2[1]), `${tag}: a third tap measures around a dogleg: per segment ${segs.join(" + ")} and a running total ${t3}`);
  await shot(pg, `workspace_measure_${tag}`);
  await pg.getByRole("button", { name: "Tee to green" }).click();
  { const tot = Number(/^(\d+) yds/.exec((await pg.locator('[data-testid="mw-tape"] .mw-tape-tot').textContent()).trim())?.[1]); const line = Number(/Mapped: (\d+) yds/.exec(await pg.locator('[data-testid="mw-hc-len"]').textContent())?.[1]);
    ok(tot > 50 && Math.abs(tot - line) <= 1, `${tag}: tee to green is measured along the centerline (${tot} yds; the card panel says ${line})`); }
  { const sc = await pg.locator('[data-testid="mw-scale"]').textContent(); ok(/^\d+ yds · \d+ m$/.test(sc.trim()), `${tag}: the map carries a scale bar without imagery (${sc.trim()})`); }

  // ---- 4. move the green: an autosaved, private draft
  await pg.getByRole("button", { name: /^Move points$/ }).click();
  sv = await canvas(pg);
  { const pb = await pg.locator(".mw-handle.pin").boundingBox(); const x = pb.x + pb.width / 2, y = pb.y + pb.height / 2;
    await pg.mouse.move(x, y); await pg.mouse.down(); await pg.mouse.move(x + 14, y + 10, { steps: 4 }); await pg.mouse.move(x + 26, y + 18, { steps: 4 }); await pg.mouse.up(); }
  ok(await dirtyHoles(pg) === 1, `${tag}: dragging the flag moves the green in the draft`);
  await draftSaved(pg);
  const d1 = await until(async () => { const v = await adm(`/api/admin/courses/mapview?id=${C.c.id}`); return v.draft ? v : null; });
  const moved = d1?.draft?.holes.find((h) => h.ref === 3).greenC;
  ok(d1 && d1.saved.version === 1 && moved && !same(moved, pub3) && same(d1.saved.map.holes.find((h) => h.ref === 3).greenC, pub3), `${tag}: the draft is saved on the server; the published map is untouched`);
  ok(same((await golfer(C.c, C.name)).holes.find((h) => h.ref === 3).greenC, pub3), `${tag}: a golfer is still served the published green, not the draft`);
  ok(/Draft saved/.test(await pg.locator('[data-testid="mw-draft"]').textContent()), `${tag}: the workspace says the draft is saved`);

  // ---- 5. undo / redo
  if (desktop) await pg.keyboard.press("Control+z"); else await pg.getByRole("button", { name: "Undo" }).click();
  ok(!(await pg.locator('[data-testid="mw-draft"]').count()), `${tag}: Undo${desktop ? " (Ctrl+Z)" : ""} puts the green back`);
  ok(await until(async () => (await adm(`/api/admin/courses/mapview?id=${C.c.id}`)).draft === null), `${tag}: a draft that equals the published map is removed from the server`);
  await pg.getByRole("button", { name: "Redo" }).click();
  await draftSaved(pg);
  ok(same((await adm(`/api/admin/courses/mapview?id=${C.c.id}`)).draft?.holes.find((h) => h.ref === 3).greenC, moved), `${tag}: Redo brings the move back and it is saved again`);

  // ---- 6. the draft survives leaving: a fresh load asks for the password, then shows the draft
  await pg.goto(`${base}/#/admin/course/${C.c.id}/map?hole=3`, { waitUntil: "load" }); await pg.reload({ waitUntil: "load" });
  await login(pg);
  await pg.locator('[data-testid="mw-draft"]').waitFor({ timeout: 10000 });
  ok(await dirtyHoles(pg) === 1 && /Draft saved/.test(await pg.locator('[data-testid="mw-draft"]').textContent()) && /Hole 3 map editor/.test(await label(pg)), `${tag}: after a reload the autosaved draft is back, on the linked hole (${await pg.locator('[data-testid="mw-draft"]').textContent()} | ${await pg.locator('[data-testid="mw-draft"]').textContent()} | ${await label(pg)})`);

  // ---- 7. preview: what golfers would get
  await pg.getByRole("button", { name: "Preview" }).click();
  await pg.locator('[data-testid="mw-review"]').waitFor({ timeout: 8000 });
  { const tx = await pg.locator('[data-testid="mw-review"]').textContent(); const st = await pg.locator('[data-testid="mw-pv-state"]').getAttribute("data-geo");
    ok(/what golfers would receive/.test(tx) && /Hole 3: green moved/.test(tx) && /\d changes? in the draft/.test(tx) && !/Hole (?!3:)\d+:/.test(tx) && /Nothing is published yet/.test(tx), `${tag}: the preview lists the change to hole 3 only and says nothing is published (${tx.slice(-200)})`);
    ok(["plausible", "incomplete", "unchecked", "verified"].includes(st) && await pg.locator('[data-testid="mw-pv-holes"] .mw-pv-hole').count() === 18 && !(await pg.locator(".mw-pv-hole.held").count()), `${tag}: it shows the state golfers would get and a distance for each hole (${st})`); }
  await pg.locator('[data-testid="mw-review"]').scrollIntoViewIfNeeded(); await shot(pg, `workspace_preview_${tag}`);
  ok((await adm(`/api/admin/courses/mapview?id=${C.c.id}`)).saved.version === 1, `${tag}: previewing published nothing`);
  await pg.getByRole("button", { name: "Close preview" }).click();

  // ---- 8. publish
  await pg.getByRole("button", { name: /^Publish$/ }).click(); 
  // P12F — imagery is blocked in this browser, so these positions were placed with no reference on screen: the publish
  // asks once (ux/p12f_workspace_journey_app_test.mjs covers that rule itself)
  await yes(pg, /no satellite picture or map/);
  await pg.locator(".mw-msg", { hasText: /^Published\./ }).waitFor({ timeout: 10000 });
  { const v = await adm(`/api/admin/courses/mapview?id=${C.c.id}`); const g = await golfer(C.c, C.name);
    ok(v.saved.version === 2 && v.draft === null && same(v.saved.map.holes.find((h) => h.ref === 3).greenC, moved) && !(await pg.locator('[data-testid="mw-draft"]').count()), `${tag}: the draft is published as version 2 and the draft is gone`);
    ok(same(g.holes.find((h) => h.ref === 3).greenC, moved), `${tag}: golfers now receive the published green`);
    ok(/version 2/.test(await ver(pg)), `${tag}: the workspace shows version 2`); }

  // ---- 9. history, and restoring a revision
  await mapMenu(pg, "History");
  await pg.locator('[data-testid="mw-revs"] .mw-rev').first().waitFor({ timeout: 8000 });
  { const rows = await pg.locator('[data-testid="mw-revs"] .mw-rev').allTextContents();
    ok(rows.length === 2 && /Version 2 \(published\)/.test(rows[0]) && /hole 3/i.test(rows[0]) && /admin-key:/.test(rows[0]) && /Version 1/.test(rows[1]) && /setup: the OSM course/.test(rows[1]), `${tag}: history lists both revisions with who, when and why`);
    ok(await pg.locator('.mw-rev[data-rev="2"] button').count() === 0 && await pg.locator('.mw-rev[data-rev="1"] button').count() === 1, `${tag}: only an earlier revision offers Restore`); }
  await pg.locator('[data-testid="mw-revs"]').scrollIntoViewIfNeeded(); await shot(pg, `workspace_history_${tag}`);
  await pg.locator('.mw-rev[data-rev="1"]').getByRole("button", { name: "Restore" }).click();
  await pg.locator(".mw-msg", { hasText: /^Version 1 restored\./ }).waitFor({ timeout: 10000 });
  { const v = await adm(`/api/admin/courses/mapview?id=${C.c.id}`); const rv = await adm(`/api/admin/courses/maprevs?id=${C.c.id}`);
    ok(v.saved.version === 3 && same(v.saved.map.holes.find((h) => h.ref === 3).greenC, pub3) && same((await golfer(C.c, C.name)).holes.find((h) => h.ref === 3).greenC, pub3), `${tag}: version 1's geometry is published again as version 3`);
    ok(rv.revisions.length === 3 && rv.revisions[0].op === "admin-restore" && /^Version 1 restored/.test(rv.revisions[0].reason), `${tag}: nothing was removed from the history (3 revisions)`); }

  // ---- 10. a draft that fails the scorecard needs an override (once, on the desktop pass)
  if (desktop) {
    const p3 = Number(Object.keys(C.pars).find((k) => C.pars[k] === 3)), p5 = Number(Object.keys(C.pars).find((k) => C.pars[k] === 5));
    await pg.keyboard.press("Escape"); await pg.keyboard.press("Escape");
    await pg.locator('[data-testid="mw-table"] tbody tr').nth(p5 - 1).locator("select").selectOption(String(p3));
    await pg.locator('[data-testid="mw-assoc"]', { hasText: "Does not match the scorecard" }).waitFor({ timeout: 6000 });
    await draftSaved(pg);
    await pg.getByRole("button", { name: /^Publish$/ }).click(); 
    const od = pg.locator('[data-testid="m9-ask-confirm"]').last(); await od.waitFor({ timeout: 8000 });
    ok(/not match the scorecard/.test(await od.textContent()) && new RegExp(`\\b${Math.min(p3, p5)}\\b`).test(await od.textContent()) && await od.locator("textarea").count() === 0, `1280: publishing a draft that fails the scorecard names the holes and asks once (${(await od.textContent()).slice(0, 160)})`);
    await shot(pg, "workspace_override_1280");
    await yes(pg);
    await pg.locator(".mw-msg", { hasText: /^Published\./ }).waitFor({ timeout: 10000 });
    const rv = await adm(`/api/admin/courses/maprevs?id=${C.c.id}`);
    ok(rv.version === 4 && rv.revisions[0].op === "admin-publish-override" && !!rv.revisions[0].override && !/club|book|survey/.test(rv.revisions[0].override), `1280: it is published and recorded as going against the scorecard (${rv.revisions[0].override})`);
  }
  { const bad = await targets(pg); ok(!bad.length, `${tag}: every workspace control is at least 44px and shows its whole label (${bad.slice(0, 5).join("; ")})`); }
  ok(!(await overflowX(pg)), `${tag}: no sideways scroll on the course with a map`);

  // ---- 11. a course with NO OpenStreetMap geometry: scorecard + empty map, hand-mapped, published
  await pg.evaluate((id) => { location.hash = `#/admin/course/${id}/map`; }, N.c.id);
  await pg.waitForFunction((n) => document.querySelector(".cws-name h1")?.textContent === n, N.name, { timeout: 8000 });
  await pg.locator('[data-testid="mw-strip"]').waitFor({ timeout: 10000 });
  ok(/No map yet/.test(await pg.locator('[data-testid="mw-state"]').textContent()) && await pg.locator(".mw-num").count() === 0 && await pg.locator(".mw-hbtn.none").count() === 9 && await pg.locator('[data-testid="mw-table"] tbody tr').count() === 9, `${tag}: a course with no geometry opens with its scorecard, nine unmapped holes and an empty map`);
  ok(await pg.locator('[data-testid="mw-scale"]').isVisible() && !(await pg.locator(".mw-tile").evaluateAll((els) => els.some((e) => e.naturalWidth > 0))) && await pg.locator('[data-testid="mw-grid"]').count() === 1 , `${tag}: the empty map is usable without imagery (scale bar; ${tiles} imagery tile requests were blocked in this browser)`);
  await shot(pg, `workspace_empty_${tag}`);
  await pg.getByRole("button", { name: /^Hole 1, not mapped/ }).click();
  ok(/Hole 1 map editor/.test(await label(pg)) && await pg.locator(".mw-tool.on").textContent().then((t) => /Tee/.test(t)), `${tag}: tapping hole 1 starts it, ready to place the tee`);
  sv = await canvas(pg);
  await pg.mouse.click(sv.x + sv.width * 0.5, sv.y + sv.height * 0.72); await pg.mouse.click(sv.x + sv.width * 0.5, sv.y + sv.height * 0.3);
  { const hc = await pg.locator('[data-testid="mw-holecard"]').textContent(); const yd = Number(/Mapped: (\d+) yds/.exec(hc)?.[1]);
    ok(yd > 20 && /Par 3/.test(hc) && /Red/.test(hc) && /150 yds/.test(hc), `${tag}: tee then green are placed; the mapped length (${yd} yds) sits beside the card's 150`);
    ok(yd >= 100 && yd <= 220 ? /Fits the card|Loose fit/.test(hc) : await pg.locator('[data-testid="mw-hc-warn"]').count() === 1, `${tag}: the hole is judged against its card row (${yd} yds vs 150: ${/Fits the card/.test(hc) ? "fits" : /Does not fit/.test(hc) ? "does not fit, with a warning" : "loose / warned"})`); }
  // the centreline stays attached to the tee and the green when either is moved (it used to stay at the old point)
  { const ends = () => pg.evaluate(() => { const d = document.querySelector("path.mw-line").getAttribute("d"); const pts = [...d.matchAll(/[ML](-?[\d.]+),(-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]); const c = (q) => { const e = document.querySelector(q); return [Number(e.getAttribute("cx")), Number(e.getAttribute("cy"))]; }; return { n: pts.length, a: pts[0], b: pts[pts.length - 1], tee: c(".mw-handle.tee"), pin: c(".mw-handle.pin") }; });
    const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= 0.2;
    const e0 = await ends(); ok(e0.n === 2 && near(e0.a, e0.tee) && near(e0.b, e0.pin), `${tag}: the centreline is drawn from the tee to the green (${JSON.stringify(e0)})`);
    await pg.locator(".mw-tool.mw-t-tee").click(); await pg.mouse.click(sv.x + sv.width * 0.42, sv.y + sv.height * 0.8);
    const e1 = await ends(); ok(!near(e1.tee, e0.tee) && e1.n === 2 && near(e1.a, e1.tee) && near(e1.b, e1.pin), `${tag}: placing the tee again moves the start of the centreline with it (${JSON.stringify(e1)})`);
    ok(await pg.locator(".mw-tool.on").textContent().then((t) => /Move points/.test(t)), `${tag}: after the tee is re-placed the tool returns to Move points`);
    { const pb = await pg.locator(".mw-handle.pin").boundingBox(); const x = pb.x + pb.width / 2, y = pb.y + pb.height / 2; await pg.mouse.move(x, y); await pg.mouse.down(); await pg.mouse.move(x + 12, y - 8, { steps: 4 }); await pg.mouse.move(x + 24, y - 16, { steps: 4 }); await pg.mouse.up(); }
    const e2 = await ends(); ok(!near(e2.pin, e1.pin) && near(e2.b, e2.pin) && near(e2.a, e2.tee), `${tag}: dragging the flag moves the end of the centreline with it (${JSON.stringify(e2)})`);
    { const tb = await pg.locator(".mw-handle.tee").boundingBox(); const x = tb.x + tb.width / 2, y = tb.y + tb.height / 2; await pg.mouse.move(x, y); await pg.mouse.down(); await pg.mouse.move(x + 10, y - 6, { steps: 4 }); await pg.mouse.move(x + 20, y - 12, { steps: 4 }); await pg.mouse.up(); }
    const e3 = await ends(); ok(!near(e3.tee, e2.tee) && near(e3.a, e3.tee) && near(e3.b, e3.pin), `${tag}: dragging the tee moves the start of the centreline with it (${JSON.stringify(e3)})`);
    await draftSaved(pg);
    const dh = (await adm(`/api/admin/courses/mapview?id=${N.c.id}`)).draft?.holes?.[0];
    ok(dh && dh.line.length === 2 && same(dh.line[0], dh.tee) && same(dh.line[1], dh.greenC), `${tag}: the saved draft's centreline starts at its tee and ends at its green (${JSON.stringify(dh && { tee: dh.tee, greenC: dh.greenC, line: dh.line })})`); }
  // a bunker marked as a single point (the optional point form)
  await pg.getByRole("button", { name: /^Bunker$/ }).click(); await pg.mouse.click(sv.x + sv.width * 0.58, sv.y + sv.height * 0.33); await pg.getByRole("button", { name: /Finish bunker/ }).click();
  ok(await pg.locator("circle.mw-mk-bunker").count() === 1, `${tag}: a bunker is marked with one tap`);
  // a point for one scorecard tee set, compared with that tee's card yardage
  await pg.getByRole("button", { name: /Tee set point/ }).click();
  ok(await pg.locator(".mw-teesel").inputValue() === "Red", `${tag}: the tee-set tool offers the scorecard's tees`);
  await pg.mouse.click(sv.x + sv.width * 0.5, sv.y + sv.height * 0.6);
  { const row = await pg.locator(".mw-hc-tees tbody tr").first().textContent(); const mm = /150 yds(\d+) yds \(([+-]\d+)\)/.exec(row);
    ok(mm && Number(mm[1]) > 10 && Number(mm[1]) - 150 === Number(mm[2]), `${tag}: the Red tee's own point is measured to the green beside its card yardage (${row})`); }
  await pg.getByRole("button", { name: /^Move points$/ }).click();
  ok(await pg.locator(".mw-handle.teept").count() === 1 && (await pg.locator(".mw-teept-lbl").textContent()) === "Red", `${tag}: the tee-set point is a labelled, movable handle`);
  await draftSaved(pg);
  { const g = await golfer(N.c, N.name, 9, N.at); ok(!g.available, `${tag}: before publishing, golfers get no map for this course`); }
  await shot(pg, `workspace_handdrawn_${tag}`);
  await pg.getByRole("button", { name: /^Publish$/ }).click(); await yes(pg, /no satellite picture or map/);
  await pg.locator(".mw-msg", { hasText: /^Published\./ }).waitFor({ timeout: 10000 });
  { const v = await adm(`/api/admin/courses/mapview?id=${N.c.id}`); const g = await golfer(N.c, N.name, 9, N.at);
    ok(v.saved && v.saved.version === 1 && v.saved.map.holes.length === 1 && v.saved.map.holes[0].marks?.[0]?.geom === "point" && v.saved.map.holes[0].teeSets?.Red?.src === "admin" && v.saved.map.holes[0].teeToGreenYds > 20, `${tag}: the hand-drawn hole is published as version 1 (${v.saved?.map?.holes?.[0]?.teeToGreenYds} yds)`);
    ok(g.available && g.holes.length === 1 && same(g.holes[0].greenC, v.saved.map.holes[0].greenC), `${tag}: golfers now receive it`); }
  // ---- 11b. the far-from-course rule in the workspace: the course's stored location is corrected to a place ~55 km
  // away, so the next thing drawn here is far from it. Publishing is refused until the administrator gives a reason.
  { const loc = await adm("/api/admin/courses/location", { id: N.c.id, lat: N.at.lat + 0.5, lng: N.at.lng, expect: { lat: N.at.lat, lng: N.at.lng }, reason: "moved for the far-from-course check", evidence: "test evidence for the move" });
    if (!(await pg.getByRole("button", { name: /^Bunker$/ }).isVisible().catch(() => false))) await pg.locator('[data-testid="mw-strip"]').getByRole("button", { name: /^Hole 1(?!\d)/ }).first().click();
    await pg.getByRole("button", { name: /^Bunker$/ }).waitFor({ timeout: 8000 }); sv = await canvas(pg);
    await pg.getByRole("button", { name: /^Bunker$/ }).click(); await pg.mouse.click(sv.x + sv.width * 0.42, sv.y + sv.height * 0.4); await pg.getByRole("button", { name: /Finish bunker/ }).click();
    await draftSaved(pg);
    await pg.getByRole("button", { name: /^Publish$/ }).click(); 
    const fd = pg.locator('[data-testid="m9-ask-confirm"]', { hasText: /saved location/ }).last(); const asked = await fd.waitFor({ timeout: 8000 }).then(() => true).catch(() => false);
    const askedText = asked ? await fd.textContent() : "";
    const v1 = await adm(`/api/admin/courses/mapview?id=${N.c.id}`);
    ok(loc.ok && asked && /Hole 1 would be 5\d\.\d km from this course's saved location/.test(askedText) && v1.saved.version === 1, `${tag}: publishing geometry ~55 km from the course's stored location stops and asks; nothing is published yet (${askedText.slice(0, 90)})`);
    if (asked) { await yes(pg); await pg.locator(".mw-msg", { hasText: /^Published\./ }).waitFor({ timeout: 10000 }).catch(() => {}); }
    const v2 = await adm(`/api/admin/courses/mapview?id=${N.c.id}`); const rv = await adm(`/api/admin/courses/maprevs?id=${N.c.id}`);
    ok(v2.saved.version === 2 && /far from the course's location \(5\d\.\d km\)/.test(rv.revisions[0].override || ""), `${tag}: after the answer it is published as version 2 and the distance is on the revision (${(rv.revisions[0].override || "").slice(0, 70)})`);
  }
  { const bad = await targets(pg); ok(!bad.length, `${tag}: touch targets hold on the hand-mapped course too (${bad.slice(0, 5).join("; ")})`); }
  ok(!(await overflowX(pg)), `${tag}: no sideways scroll on the hand-mapped course`);

  // ---- 12. dark (Apex) appearance
  const lightBg = await pg.evaluate(() => getComputedStyle(document.querySelector(".mw-side")).backgroundColor);
  await pg.evaluate(() => document.documentElement.setAttribute("data-appearance", "apex")); await pg.waitForTimeout(150);
  const dark = await pg.evaluate(() => { const lum = (c) => { const m = c.match(/[\d.]+/g).map(Number); return (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) / 255; }; const s = getComputedStyle(document.querySelector(".mw-side")), b = getComputedStyle(document.querySelector(".mw-hbtn.none") || document.querySelector(".mw-hbtn"));
    return { bg: s.backgroundColor, bgL: lum(s.backgroundColor), inkL: lum(getComputedStyle(document.querySelector(".mw-table td")).color), btnL: lum(b.color) }; });
  ok(dark.bg !== lightBg && dark.bgL < 0.25 && dark.inkL > 0.6, `${tag}: the workspace follows the dark (Apex) appearance (panel ${dark.bg})`);
  await pg.evaluate(() => window.scrollTo(0, 0)); await shot(pg, `workspace_dark_${tag}`);
  await ctx.close();
}
await browser.close(); server.close(); await mf.dispose();
console.log(`\np12r3_workspace_app_test: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
