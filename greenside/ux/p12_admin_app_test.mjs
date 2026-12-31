// P12 §3 — the Course Data Admin workspace in the RUNNING app (built SPA + REAL worker in miniflare, REAL Marquette GC
// OpenStreetMap data). The owner's complaints about the old popup are asserted directly: full screen (not a sheet), no
// one-word-per-line names, no repeated facility name, no overlapping row buttons, no prominent Delete. Journey:
// golfer menu -> Course Data Admin -> sign in -> dashboard (counts = database) -> Courses (search, filter) -> a course
// -> Map: the saved map is flagged as not matching the scorecard -> OpenStreetMap courses -> use the right one ->
// swap two holes by number -> suggestion -> apply -> save -> hole editing (move the green, draw a bunker, undo/redo)
// -> verify -> history -> archive/restore. Phone (390), tablet (820) and desktop (1440) screenshots.
// Run: npx vite build && (bundles) && node ux/p12_admin_app_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { evidenceDir } from "./evidence_dir.mjs";
import { blockProduction } from "./p12_netguard.mjs";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync, readdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) { PASS++; if (process.env.V) console.log("  ok:", m); } else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.P12A_PORT), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "p12"); mkdirSync(SHOTS, { recursive: true }); const SHOT = process.env.SHOTS !== "0";
const OSM = JSON.parse(readFileSync(join(ROOT, "worker/fixtures/osm/marquette_gc.json"), "utf8"));
let osmDown = false, osmCalls = 0;
// the courses of a state, for Imports: the recorded ones, and one that is on the list and not in the answer for its ground
const STATE = [...OSM.elements.filter((e) => e.tags?.leisure === "golf_course").map((e) => { const p = (e.geometry || (e.members || []).flatMap((m) => m.geometry || [])).filter(Boolean), la = p.map((x) => x.lat), lo = p.map((x) => x.lon); return { type: e.type, id: e.id, tags: e.tags, bounds: { minlat: Math.min(...la), maxlat: Math.max(...la), minlon: Math.min(...lo), maxlon: Math.max(...lo) } }; }), { type: "way", id: 999, tags: { leisure: "golf_course", name: "Somewhere With A Remarkably Long Name Golf and Country Club at the Lakes" }, bounds: { minlat: 44, maxlat: 44.01, minlon: -90, maxlon: -89.99 } }];
const out = []; // every request the server makes to the outside
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  outboundService: async (req) => { out.push(new URL(req.url).hostname);
    const u = new URL(req.url);
    if (/overpass/.test(u.hostname)) { osmCalls++; if (decodeURIComponent(await req.clone().text()).includes("area[")) return new Response(JSON.stringify({ elements: STATE }), { headers: { "content-type": "application/json" } }); return osmDown ? new Response("down", { status: 504 }) : new Response(JSON.stringify({ elements: OSM.elements }), { headers: { "content-type": "application/json" } }); }
    if (u.hostname === "api.openstreetmap.org") return new Response("down", { status: 503 });
    return new Response("no network in test", { status: 599 });
  },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
await mf.ready;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const api = (p, b) => mf.dispatchFetch(`http://127.0.0.1:${PORT}${p}`, { method: b ? "POST" : "GET", headers: { "content-type": "application/json" }, body: b ? JSON.stringify(b) : undefined });
const created = [], maps = [];
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
    if (u.pathname.startsWith("/api")) {
      const c = []; for await (const x of req) c.push(x);
      const body = Buffer.concat(c);
      if (u.pathname === "/api/round" && req.method === "POST") { try { created.push(JSON.parse(body.toString())); } catch {} }
      const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : body });
      const buf = Buffer.from(await r.arrayBuffer());
      if (u.pathname === "/api/holemap") { try { maps.push(JSON.parse(buf.toString())); } catch {} }
      res.statusCode = r.status; res.setHeader("content-type", r.headers.get("content-type") || "application/json"); res.end(buf); return;
    }
    let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
    res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p));
  } catch (e) { res.statusCode = 500; res.end(String(e)); }
});
const wss = new WebSocketServer({ noServer: true }); // the round screen's live connection, relayed to the worker
server.on("upgrade", (req, socket, head) => {
  wss.handleUpgrade(req, socket, head, async (client) => {
    const early = []; let mws = null;
    client.on("message", (data) => { const t = typeof data === "string" ? data : data.toString(); if (mws) { try { mws.send(t); } catch {} } else early.push(t); });
    try {
      const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade" } });
      mws = r.webSocket; if (!mws) { client.close(); return; }
      mws.accept();
      mws.addEventListener("message", (e) => { try { client.send(e.data); } catch {} });
      mws.addEventListener("close", () => { try { client.close(); } catch {} });
      for (const t of early.splice(0)) { try { mws.send(t); } catch {} }
      client.on("close", () => { try { mws.close(); } catch {} });
    } catch { try { client.close(); } catch {} }
  });
});
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const acc = await (await api("/api/account/signup", { username: "teeflow", password: "secret123", name: "Tess" })).json();
const ACCOUNT = { id: acc.accountId, secret: acc.secret, name: acc.name, username: acc.username };
await mf.dispatchFetch(base + "/api/org/create", { method: "POST", headers: { "x-account-id": acc.accountId, "x-account-secret": acc.secret, "content-type": "application/json" }, body: JSON.stringify({ name: "P12 Admin Club" }) });
const browser = await chromium.launch();

const holeWays = OSM.elements.filter((e) => e.tags.golf === "hole");
const parOf = (ws) => { const o = {}; for (const w of ws) o[Number(w.tags.ref)] = Number(w.tags.par); return o; };
const GW_PAR = parOf(holeWays.filter((w) => w.geometry[0].lat < 46.5312)), HT_PAR = parOf(holeWays.filter((w) => w.geometry[0].lat >= 46.5312));
const SI = [9, 3, 17, 7, 15, 11, 5, 13, 1, 16, 10, 8, 4, 2, 6, 12, 18, 14];
const cardOf = (pars, yards = {}) => Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: pars[i + 1], si: SI[i], ...(yards[i + 1] ? { yards: yards[i + 1] } : {}) }));
const CLUB = { lat: 46.5336581, lng: -87.4238937 };
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
const up = async (b) => (await CAT.fetch("https://do/upsert", { method: "POST", body: JSON.stringify(b) })).json();
const GWH = cardOf(GW_PAR, { 7: 347, 13: 514 });
const GW = await up({ name: "Marquette Gc — Greywalls", where: "Marquette, MI", holes: GWH, tees: [{ name: "White", holes: GWH }], defaultTee: "White", source: "provider", coordSrc: "provider", ...CLUB });
const HT = await up({ name: "Marquette Gc — Heritage", where: "Marquette, MI", holes: cardOf(HT_PAR), source: "provider", coordSrc: "provider", ...CLUB });
await up({ name: "The Championship Course at Saint Bartholomew Highlands Golf and Country Club", where: "Lake Geneva, WI", holes: cardOf(GW_PAR), source: "scan-user" });
for (const n of ["Bristlecone Pines", "Merrill Hills", "Wanaki", "Timber Ridge", "Bergamont"]) await up({ name: `${n} Golf Club`, where: "Wisconsin", holes: cardOf(HT_PAR), source: "scan-user" });
const htMap = await (await api(`/api/holemap?lat=${CLUB.lat}&lng=${CLUB.lng}&holes=18&hv=1&course=${encodeURIComponent("Marquette Gc — Heritage")}&cid=${HT.id}`)).json();
await CAT.fetch("https://do/savemap", { method: "POST", body: JSON.stringify({ coordkey: `cid:${GW.id}`, name: "osm", map: { available: true, holes: htMap.holes, osmName: "Marquette Golf Club" }, force: true }) });
const adm = async (p) => (await (await mf.dispatchFetch(base + p, { headers: { "x-admin-key": "K" } })).json());
const P3 = Number(Object.keys(GW_PAR).find((k) => GW_PAR[k] === 3));
const mapMenu = async (pg, name) => { await pg.locator('[data-testid="mw-more"] > button').click(); await pg.locator('[data-testid="mw-more"]').getByRole("button", { name }).click(); }; // the map's own menu
const dirtyHoles = async (pg) => ((await pg.locator('[data-testid="mw-draft"]').count()) ? Number(await pg.locator('[data-testid="mw-draft"]').getAttribute("data-dirty")) : 0); // holes changed and not published
const courseMenu = async (pg, name) => { await pg.locator('[data-testid="cws-more"] > button').click(); await pg.locator('[data-testid="cws-more"]').getByRole("button", { name }).click(); }; // the course's own menu
const overflowX = (pg) => pg.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const shot = async (pg, name) => { if (SHOT) await pg.screenshot({ path: join(SHOTS, name + ".png") }); };
const yes = async (pg, re) => { const d = pg.locator('[data-testid="m9-ask-confirm"]').last(); await d.waitFor({ timeout: 10000 }); const t = (await d.innerText()).replace(/\s+/g, " "); if (re && !re.test(t)) { FAIL++; console.log("  FAIL: the question reads: " + t); } await d.locator("button.primary, button.dangerbtn").click(); await d.waitFor({ state: "detached", timeout: 6000 }).catch(() => {}); return t; }; // P13: one plain question, nothing to write
const typing = (pg) => pg.locator('[data-testid="m9-ask-text"]').count(); // P13: no course-administration action asks for text

for (const [W, Hh, tag] of [[390, 844, "390"], [1440, 900, "1440"], [820, 1180, "820"]]) {
  const ctx = await browser.newContext({ viewport: { width: W, height: Hh }, deviceScaleFactor: 1 });
  // every size and picture state the map goes through, frame by frame, from the moment it opens
  await ctx.addInitScript(() => { window.__mw = []; const f = () => { const c = document.querySelector(".mw-canvas"); if (c) { const v = `${Math.round(c.getBoundingClientRect().height)} ${c.dataset.img}`; if (window.__mw.at(-1) !== v) window.__mw.push(v); } requestAnimationFrame(f); }; requestAnimationFrame(f); });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps/, (r) => r.abort());
  await blockProduction(ctx); // the production site: HTTP and WebSocket (ux/p12_netguard.mjs)
  await ctx.addInitScript((a) => { try { if (sessionStorage.getItem("__s")) return; sessionStorage.setItem("__s", "1"); localStorage.clear(); localStorage.setItem("gs:account", JSON.stringify(a)); } catch {} }, ACCOUNT);
  const pg = await ctx.newPage(); pg.on("pageerror", (e) => console.log("  PAGEERR", String(e).slice(0, 200)));
  await pg.goto(`${base}/#/`, { waitUntil: "load" });
  // entry: the golfer menu's one admin item opens the full-screen workspace (no popup)
  if (W < 1024) { await pg.getByRole("button", { name: /menu/i }).first().click(); }
  await pg.locator('[data-nav="course-admin"]').first().click();
  await pg.locator(".cda-authcard").waitFor({ timeout: 8000 });
  ok(/#\/admin/.test(pg.url()) && !(await pg.locator(".modal").count()), `${tag}: Course Data Admin is its own screen, not a popup`);
  await pg.locator(".admin-pw").fill("nope"); await pg.getByRole("button", { name: "Log in" }).click();
  await pg.getByText("Wrong password.").waitFor({ timeout: 5000 }).catch(() => {});
  ok(await pg.getByText("Wrong password.").isVisible() && !(await pg.locator('[data-testid="course-data-admin"]').count()), `${tag}: a wrong password shows nothing`);
  await pg.locator(".admin-pw").fill("K"); await pg.getByRole("button", { name: "Log in" }).click();
  await pg.locator('[data-testid="cda-find"]').waitFor({ timeout: 8000 });
  const box = await pg.locator('[data-testid="course-data-admin"]').boundingBox();
  ok(box.width >= W - 1 && box.height >= Hh - 1, `${tag}: the workspace fills the screen (${Math.round(box.width)}x${Math.round(box.height)})`);
  ok(!(await pg.evaluate(() => Object.keys(localStorage).concat(Object.keys(sessionStorage)).some((k) => /admin/i.test(k) && k !== "__s"))), `${tag}: the admin password is not stored on the device`);
  // dashboard = database
  const dash = await adm("/api/admin/courses/dashboard"), list = await adm("/api/admin/courses/list");
  await pg.locator(".cda-nav button", { hasText: "Course Database" }).click(); await pg.locator('[data-testid="cda-courses"]').waitFor({ timeout: 5000 });
  const pick = async (label) => { const b = pg.locator(".cda-filters button", { hasText: label }).first(); await b.click(); await pg.locator('.cda-filters button[aria-pressed="true"]', { hasText: label }).waitFor({ timeout: 5000 }); return Number(await b.locator("i").textContent()); }; // the filter's own count
  const nAtt = await pick("Needs attention"), nMis = await pick("Map does not match");
  ok(nAtt === list.courses.filter((c) => c.review.length).length && nMis === dash.counts.mapMismatch && dash.counts.mapMismatch >= 0, `${tag}: the database's counts are the stored counts (attention ${nAtt}, mismatch ${nMis})`);
  ok(!(await overflowX(pg)), `${tag}: the database has no sideways scroll`);
  await pick("No location");
  ok(await pg.locator(".cda-row").count() === dash.counts.noLocation, `${tag}: a filter lists exactly those courses (${await pg.locator(".cda-row").count()} = ${dash.counts.noLocation})`);
  await pg.locator(".cda-filters button", { hasText: /^All/ }).click();
  await pg.waitForFunction((n) => document.querySelectorAll(".cda-row").length === n, list.courses.length, { timeout: 5000 }).catch(() => {});
  // the owner's layout complaints
  const long = pg.locator(".cda-row", { hasText: "Saint Bartholomew" });
  const m = await long.evaluate((el) => { const b = el.querySelector("b"), r = b.getBoundingClientRect(), lh = parseFloat(getComputedStyle(b).lineHeight) || 20; const kids = [...el.querySelectorAll(".cda-row-main, .cda-chips .cda-chip, .cda-row-go")].map((x) => x.getBoundingClientRect());
    const overlap = kids.some((a, i) => kids.some((c, j) => j > i && a.left < c.right - 1 && c.left < a.right - 1 && a.top < c.bottom - 1 && c.top < a.bottom - 1));
    return { lines: Math.round(r.height / lh), width: r.width, overlap, text: el.textContent, right: el.getBoundingClientRect().right }; });
  ok(m.lines <= (W < 500 ? 4 : 2) && m.width > Math.min(W, 1080) * 0.3, `${tag}: a very long course name wraps as a sentence, not one word per line (${m.lines} lines, ${Math.round(m.width)}px wide)`);
  ok(!m.overlap && m.right <= W + 1, `${tag}: nothing in a course row overlaps or runs off the screen`);
  ok((m.text.match(/Saint Bartholomew/g) || []).length === 1, `${tag}: the course name appears once in its row`);
  ok(!(await pg.locator(".cda-row button, .cda-list .delbtn").count()) && !(await pg.getByRole("button", { name: /^Delete$/ }).count()), `${tag}: no Delete (or any other) button sits in the course list`);
  ok(!(await overflowX(pg)), `${tag}: the course list has no sideways scroll`);
  await shot(pg, `admin_courses_${tag}`);
  // search
  await pg.locator(".cda-search input").fill("greywalls");
  ok(await pg.locator(".cda-row").count() === 1 && /Does not match|No map|Map/.test(await pg.locator(".cda-row").first().textContent()), `${tag}: search narrows the database to the course`);
  await pg.locator(".cda-row").first().click();
  await pg.locator('[data-testid="cda-course"]').waitFor({ timeout: 5000 });
  ok((await pg.locator(".cws-name h1").textContent()) === "Marquette Gc — Greywalls" && /Marquette, MI · 18 holes/.test(await pg.locator(".cws-name p").textContent()), `${tag}: selecting a result opens that course (name once, then place and layout) (${(await pg.locator(".cws-name").textContent())})`);
  await pg.getByRole("tab", { name: "Map" }).click();
  await pg.locator('[data-testid="mw-table"] tbody tr').first().waitFor({ timeout: 10000 });
  if (tag === "390") {
    // ---- the Greywalls correction, end to end (run once; the other widths check the layout of the result)
    ok(/Does not match the scorecard/.test(await pg.locator('[data-testid="mw-assoc"]').textContent()), "the saved map is flagged: it does not match the scorecard");
    ok(/Does not fit/.test(await pg.locator('[data-testid="mw-table"] tbody tr').nth(6).textContent()), "hole 7's row says the mapped hole does not fit the card");
    await shot(pg, "admin_map_mismatch_390");
    await pg.locator(".mw-hbtn.all").click(); // P12F: "All" on the hole strip is the whole-course view
    await mapMenu(pg, "OpenStreetMap courses here");
    await pg.locator('[data-testid="mw-osm"] .mw-osmrow').first().waitFor({ timeout: 10000 });
    const rows = pg.locator('[data-testid="mw-osm"] .mw-osmrow');
    ok(await rows.count() === 2 && /Does not match/.test(await rows.filter({ hasText: /^Marquette Golf Club\d/ }).textContent().catch(() => "") || await rows.nth(0).textContent() + await rows.nth(1).textContent()), "both OpenStreetMap courses at the facility are listed with their fit");
    await shot(pg, "admin_map_osm_courses_390");
    await rows.filter({ hasText: "Greywalls" }).getByRole("button", { name: "Use this course" }).click();
    await pg.locator(".mw-msg", { hasText: /^Saved\. Golfers see it now/ }).waitFor({ timeout: 10000 });
    ok(await typing(pg) === 0, "choosing the right course is one tap: nothing to write");
    const v1 = await adm(`/api/admin/courses/mapview?id=${GW.id}`);
    ok(v1.assoc.status !== "mismatch" && v1.saved.map.holes.find((h) => h.ref === 7).tee[0] < 46.5312 && v1.saved.provenance === "admin", "the right course's holes are saved as an admin correction");
    ok(/Matches the scorecard|Check against/.test(await pg.locator('[data-testid="mw-assoc"]').textContent()), "the workspace now shows the map matching the scorecard");
    // swap by number
    const sel13 = pg.locator('[data-testid="mw-table"] tbody tr').nth(12).locator("select");
    await sel13.selectOption(String(P3));
    ok(/swapped numbers/.test(await pg.locator(".mw-msg").textContent()) && await dirtyHoles(pg) === 2, "choosing another hole's number swaps the two (draft only)");
    await pg.locator('[data-testid="mw-suggest"]').waitFor({ timeout: 5000 });
    ok(/swapped/.test(await pg.locator('[data-testid="mw-suggest"]').textContent()), `the draft is re-judged at once and the swap is named (${(await pg.locator('[data-testid="mw-suggest"]').textContent()).slice(0, 70)})`);
    await pg.getByRole("button", { name: "Undo" }).click();
    ok(!(await pg.locator('[data-testid="mw-draft"]').count()) && !(await pg.locator('[data-testid="mw-suggest"]').count()), "Undo puts the numbers back");
    await pg.getByRole("button", { name: "Redo" }).click();
    await pg.getByRole("button", { name: "Apply suggested numbering" }).click();
    ok(!(await pg.locator('[data-testid="mw-draft"]').count()), "applying the suggestion returns the draft to the saved numbering");
    ok((await adm(`/api/admin/courses/mapview?id=${GW.id}`)).saved.version === v1.saved.version, "none of that touched the saved map");
    // edit hole 7: move the green centre by dragging, draw a bunker, review, save
    await pg.locator('[data-testid="mw-table"] tbody tr').nth(6).click(); await pg.waitForTimeout(300);
    ok(/Hole 7 map editor/.test(await pg.locator(".mw-svg").getAttribute("aria-label")) && await pg.locator(".mw-cur").textContent() === "Hole 7", "tapping a hole row opens that hole, oriented tee-up");
    const pin = pg.locator('.mw-handle.pin'); const pb = await pin.boundingBox();
    if (process.env.V) console.log("  dbg pin", JSON.stringify(pb), await pg.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return e ? `${e.tagName}.${e.getAttribute("class")} h=${e.getAttribute("data-h")}` : "none"; }, [pb.x + pb.width / 2, pb.y + pb.height / 2]), await pg.evaluate(() => `${innerWidth}x${innerHeight}`));
    await pg.mouse.move(pb.x + pb.width / 2, pb.y + pb.height / 2); await pg.mouse.down(); await pg.mouse.move(pb.x + 30, pb.y + 26, { steps: 4 }); await pg.mouse.up();
    ok(await dirtyHoles(pg) === 1, "dragging the flag moves the green centre in the draft");
    await pg.getByRole("button", { name: /^Bunker$/ }).click();
    const sv = await pg.locator(".mw-svg").boundingBox();
    for (const [dx, dy] of [[0.3, 0.3], [0.4, 0.3], [0.35, 0.4]]) await pg.mouse.click(sv.x + sv.width * dx, sv.y + sv.height * dy);
    await pg.getByRole("button", { name: /Finish bunker/ }).click();
    ok(await pg.locator(".mw-bunker").count() >= 1, "a bunker is drawn point by point");
    await pg.getByRole("button", { name: /^Measure$/ }).click();
    await pg.mouse.click(sv.x + sv.width * 0.5, sv.y + sv.height * 0.8); await pg.mouse.click(sv.x + sv.width * 0.5, sv.y + sv.height * 0.2);
    ok(/^\d+ yds/.test(await pg.locator('[data-testid="mw-tape"]').textContent()), `the tape measures on the map (${(await pg.locator('[data-testid="mw-tape"]').textContent()).trim()})`);
    await shot(pg, "admin_map_hole_edit_390");
    await pg.getByRole("button", { name: "Preview" }).click();
    await pg.locator('[data-testid="mw-review"]').waitFor({ timeout: 8000 });
    ok(/Hole 7/.test(await pg.locator('[data-testid="mw-review"]').textContent()) && /hazards/.test(await pg.locator('[data-testid="mw-review"]').textContent()), "Review lists what will change before anything is saved");
    await pg.getByRole("button", { name: /^Publish$/ }).click(); await yes(pg, /placed with no satellite picture or map on screen/); // P12F: imagery is blocked in this browser, so the publish asks once
    await pg.locator(".mw-msg", { hasText: /^Published\./ }).waitFor({ timeout: 10000 });
    const v2 = await adm(`/api/admin/courses/mapview?id=${GW.id}`); const h7 = v2.saved.map.holes.find((h) => h.ref === 7);
    ok(v2.saved.version === v1.saved.version + 1 && h7.adminEdited && h7.hazards.some((z) => z.kind === "bunker") && JSON.stringify(h7.greenC) !== JSON.stringify(v1.saved.map.holes.find((h) => h.ref === 7).greenC), "the hole edit is saved as one new version");
    // verify
    await mapMenu(pg, "Verify");
    await pg.locator(".mw-msg", { hasText: /^Marked as verified\./ }).waitFor({ timeout: 10000 });
    ok(/Verified/.test(await pg.locator('[data-testid="mw-state"]').textContent()) && (await adm(`/api/admin/courses/mapview?id=${GW.id}`)).saved.verified, "Verify is one tap: the map is verified");
    // history
    await pg.getByRole("tab", { name: "Overview" }).click(); await pg.locator("details.cws-more > summary").click();
    await pg.locator(".cda-activity li").first().waitFor({ timeout: 5000 });
    const hist = await pg.locator(".cda-activity").textContent();
    ok(/Map verified/.test(hist) && /Map replaced from OpenStreetMap/.test(hist) && /OpenStreetMap course chosen/.test(hist) && /admin-key/.test(hist), "History says by itself who changed what");
    await shot(pg, "admin_course_history_390");
    // archive / restore
    await courseMenu(pg, "Archive"); await yes(pg);
    await pg.getByText("Course archived.").waitFor({ timeout: 5000 });
    ok(((await (await api("/api/courses/search?q=greywalls")).json()).courses || []).filter((c) => c.saved).length === 0, "an archived course leaves golfer search");
    await courseMenu(pg, "Restore"); if (await pg.locator('[data-testid="m9-ask-confirm"]').count()) await yes(pg);
    await pg.getByText("Course restored.").waitFor({ timeout: 5000 });
    ok(((await (await api("/api/courses/search?q=greywalls")).json()).courses || []).filter((c) => c.saved).length === 1, "restoring returns it to search");
  } else {
    const cv = await pg.locator(".mw-canvas").boundingBox(), sd = await pg.locator(".mw-side").boundingBox();
    if (W >= 1100) ok(sd.x >= cv.x + cv.width - 2 && cv.width > 700 && cv.height > 400, `${tag}: desktop puts the scorecard table beside a large map (${Math.round(cv.width)}x${Math.round(cv.height)} + ${Math.round(sd.width)})`);
    else ok(sd.y >= cv.y + cv.height - 2 && cv.width > W * 0.9, `${tag}: the map uses the full width with the table beneath`);
    ok(/Verified/.test(await pg.locator('[data-testid="mw-state"]').textContent()) && /Matches the scorecard|Check against/.test(await pg.locator('[data-testid="mw-assoc"]').textContent()), `${tag}: the corrected, verified map opens`);
    ok(await pg.locator(".mw-green").count() >= 18 && await pg.locator(".mw-num").count() === 18, `${tag}: whole-course view draws every hole with its number`);
    // No picture arrives in this browser: the map says so once and then stands still under a tap. (Watched from the moment it opens: `jumps`, below.)
    await pg.locator('.mw-canvas[data-img="unavailable"]').waitFor({ timeout: 8000 }); await pg.waitForTimeout(300);
    const seen = await pg.evaluate(() => window.__mw), from = seen.findIndex((x) => x.endsWith("unavailable")); ok(from >= 0 && seen.length - from <= 2 && !seen.slice(from).some((x) => x.endsWith("loading")), `${tag}: with no picture coming the map settles at once and does not jump (${seen.join(" | ").slice(0, 300)})`);
    await pg.locator(".mw-num").nth(6).click({ force: true }); await pg.waitForTimeout(300);
    ok(/Hole \d+ map editor/.test(await pg.locator(".mw-svg").getAttribute("aria-label")), `${tag}: tapping a hole on the map opens it`);
    const before = await pg.locator(".mw-line").first().getAttribute("d");
    await pg.getByRole("button", { name: "Rotate right" }).click(); await pg.getByRole("button", { name: "Zoom in" }).click();
    ok(before !== await pg.locator(".mw-line").first().getAttribute("d"), `${tag}: rotate and zoom move the view`);
    // P12F: imagery is blocked in this browser: the editor says so and credits only what it shows (the map data). The imagery credit beside painted imagery is asserted in ux/p12f_workspace_journey_app_test.mjs.
    await pg.locator('.mw-canvas[data-img="unavailable"]').waitFor({ timeout: 8000 }).catch(() => {}); // (the zoom asked for new pictures: "loading" until each has failed)
    ok(await pg.locator('.mw-canvas').getAttribute("data-img") === "unavailable" && await pg.locator('[data-testid="mw-imgbar"]').isVisible() && (await pg.locator(".mw-attr").textContent()).trim() === "Map data © OpenStreetMap contributors", `${tag}: with imagery blocked the editor says so; the map data is attributed and no imagery is credited`);
    ok(!(await overflowX(pg)), `${tag}: the mapping workspace has no sideways scroll`);
    await shot(pg, `admin_map_hole_${tag}`);
    await pg.locator(".mw-hbtn.all").click(); await pg.waitForTimeout(250);
    await shot(pg, `admin_map_course_${tag}`);
    // review + activity + imports sections render
    if (!(await pg.locator(".cda-nav").isVisible())) await pg.locator(".cda-back").click(); // below desktop width the map has the screen; Back leads out
    await pg.locator(".cda-nav button", { hasText: "Needs Review" }).click(); await pg.locator('[data-testid="mapping-center"]').waitFor({ timeout: 5000 });
    await pg.locator('[data-testid="mc-menu"] > button').click(); await pg.locator('[data-testid="mc-geoqa"]').click();
    await pg.getByText(/Checked \d+ saved maps?\./).waitFor({ timeout: 10000 });
    ok(true, `${tag}: the geometry check runs from Needs Review`);
    await shot(pg, `admin_review_${tag}`);
    await pg.locator('[data-testid="cda-more"] > button').click(); await pg.locator('[data-testid="cda-more"]').getByRole("button", { name: "Activity" }).click(); await pg.locator(".cda-activity li").first().waitFor({ timeout: 5000 });
    ok(/Marquette Gc — Greywalls/.test(await pg.locator(".cda-activity").textContent()), `${tag}: Activity lists the changes across courses`);
    // Wisconsin without its ready-made list (a phone that cannot load it): the state can still be read course by course
    const LISTFILE = readdirSync(join(DIST, "assets")).filter((f) => /^wi-.*\.js$/.test(f)).find((f) => readFileSync(join(DIST, "assets", f), "utf8").includes("Open Database License")); await ctx.route(`**/assets/${LISTFILE}`, (r) => r.abort());
    await pg.locator(".cda-nav button", { hasText: "Statewide Imports" }).click(); await pg.locator('[data-testid="cda-imports"]').waitFor({ timeout: 5000 });
    const imp = pg.locator('[data-testid="cda-imports"]'); ok(!/import(ed)? (now|all)|run import/i.test(await imp.innerText()), `${tag}: Statewide Imports reads and lists; there is no button that imports`);
    const known0 = (await adm("/api/admin/courses/list")).courses.length;
    const read = pg.getByRole("button", { name: "Read Wisconsin", exact: true }); await imp.locator(".stw-run button:enabled").waitFor({ timeout: 8000 });
    if (await read.count()) { // the first width runs it; the others find the list
      await read.click(); await pg.getByRole("button", { name: "Stop" }).waitFor({ timeout: 5000 }); await imp.getByRole("status").filter({ hasText: /^Done/ }).waitFor({ timeout: 40000 }); ok(true, `${tag}: the state is read course by course to the end`);
    }
    await imp.locator('[data-step="all"]').click(); await imp.locator(".cda-row").first().waitFor({ timeout: 5000 });
    const it = (await imp.locator('[data-testid="stw-counts"]').innerText()).replace(/\s+/g, " "); ok(it.includes(`${STATE.length} Discovered`) && /Map not read 1\b/.test((await imp.innerText()).replace(/\s+/g, " ")), `${tag}: found and not read are counted (${it.slice(0, 200)})`); ok(await imp.locator(".cda-row").count() === STATE.length, `${tag}: every course is in the list`);
    ok((await adm("/api/admin/courses/list")).courses.length === known0, `${tag}: reading the state adds no course to GS2`);
    await imp.getByRole("button", { name: /^Map not read/ }).click(); ok(await imp.locator(".cda-row").count() === 1 && /Remarkably Long Name/.test(await imp.locator(".cda-row").innerText()), `${tag}: the filter leaves the one not read, with why`);
    ok(await imp.getByRole("button", { name: "Ask again for those not read" }).isVisible(), `${tag}: and it can be asked for again`); ok(!(await overflowX(pg)), `${tag}: Statewide Imports has no sideways scroll`); await imp.locator('[data-step="all"]').click(); const was = pg.viewportSize(); await imp.locator('[data-testid="pkg"]').evaluate((e) => { for (const d of [e, ...e.querySelectorAll("details")]) d.open = true; }); /* everything on screen: Chromium 153 misreads the first height of a button in a closed list */ for (const [w, h] of [[390, 844], [320, 568], [844, 390]]) { await pg.setViewportSize({ width: w, height: h }); await pg.waitForTimeout(200); ok(!(await overflowX(pg)), `${tag}: Imports at ${w}x${h}: no sideways scroll`); const low = await imp.locator("button").evaluateAll((l) => l.filter((b) => !b.checkVisibility() || b.offsetHeight < 44).map((b) => `${b.className} "${b.textContent}" ${b.offsetHeight}`)); ok(!low.length, `${tag}: Imports at ${w}x${h}: every button is a 44 px target ${low.slice(0, 3).join("; ")}`); if (w === 390) await shot(pg, `admin_imports_390_${tag}`); } await pg.setViewportSize(was); await pg.waitForTimeout(200);
  }
  { // a state whose list comes with the app: one tap, nothing asked of a map server, no course added
    await pg.evaluate(() => { location.hash = "#/admin/imports"; }); await pg.locator('[data-testid="cda-imports"]').waitFor({ timeout: 8000 });
    const before = (await adm("/api/admin/courses/list")).courses.length, asked = out.length, imp = pg.locator('[data-testid="cda-imports"]'); await imp.getByLabel("State").selectOption("mi");
    const load = imp.locator(".stw-run button:enabled", { hasText: /^Load Michigan$/ }), done = imp.getByRole("status").filter({ hasText: /^Done · 840 of 841 · OpenStreetMap, / }); await load.or(done).first().waitFor({ timeout: 9000 }); if (await load.count()) await load.click(); await done.waitFor({ timeout: 15000 });
    const t = (await imp.locator('[data-testid="stw-counts"]').innerText()).replace(/\s+/g, " "); ok(/841 Discovered/.test(t) && /\b0 Ready for scoring/.test(t) && /\b0 Ready for GPS/.test(t) && /\b0 Published/.test(t) && (await imp.locator("[data-step]").count()) === 10, `${tag}: Michigan: what the map has is counted, and nothing is called ready (${t.slice(0, 260)})`);
    ok(out.length === asked && (await adm("/api/admin/courses/list")).courses.length === before, `${tag}: no map server was asked (${out.length - asked}) and no course was added`); ok(await imp.locator(".cda-row").count() === 40 && !(await overflowX(pg)), `${tag}: the first forty of the list, no sideways scroll`); await shot(pg, `admin_state_${tag}`);
    { let held = 0; const c = pg.context(), re = /osm-import\?region=wi$/, slow = async (r) => { held++; const a = await r.fetch(); await new Promise((x) => setTimeout(x, 1200)); await r.fulfill({ response: a }).catch(() => {}); }; await c.route(re, slow); // Wisconsin answers after Michigan was chosen again
      await imp.getByLabel("State").selectOption("wi"); for (let i = 0; i < 100 && !held; i++) await pg.waitForTimeout(50); await imp.getByLabel("State").selectOption("mi"); await done.waitFor({ timeout: 9000 }); await pg.waitForTimeout(1600); ok(held > 0 && await done.count() === 1 && /841 Discovered/.test((await imp.innerText()).replace(/\s+/g, " ")), `${tag}: a late answer about Wisconsin does not appear under Michigan (${held})`); await c.unroute(re, slow); }
    await imp.getByLabel("State").selectOption("wi"); await imp.getByRole("button", { name: /^(Load|Read) (Wisconsin|the newer list)$|^Stop$/ }).first().waitFor({ timeout: 8000 }); ok(await done.count() === 0 && !/841 Discovered/.test((await imp.innerText()).replace(/\s+/g, " ")), `${tag}: Wisconsin again: nothing of Michigan stays on the screen`);
  }
  // exit clears the session
  await pg.getByRole("button", { name: "Exit Course Data Admin" }).click();
  await pg.waitForFunction(() => !/#\/admin/.test(location.hash), null, { timeout: 5000 });
  await pg.goto(`${base}/#/admin/courses`, { waitUntil: "load" }); await pg.locator(".cda-authcard").waitFor({ timeout: 5000 });
  ok(await pg.locator(".cda-authcard").isVisible(), `${tag}: after Exit (or a fresh load) the workspace asks for the password again`);
  await ctx.close();
}
// Course Management has no route into platform admin: an org owner's session gets 401 from the workspace API
{ const r = await mf.dispatchFetch(base + "/api/admin/courses/list", { headers: { "x-account-id": acc.accountId, "x-account-secret": acc.secret } });
  ok(r.status === 401, `a signed-in account (golfer or course staff) cannot read the platform course database (${r.status})`); }
await browser.close(); server.close(); await mf.dispose();
console.log(`\nP12 Course Data Admin (running app): ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
