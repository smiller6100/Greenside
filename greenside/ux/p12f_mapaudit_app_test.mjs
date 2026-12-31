// P12F — the STORED MAPS CHECK and the NOT IN THE CATALOG list of the Mapping Center, in the RUNNING app (built SPA +
// real worker in miniflare; real OpenStreetMap geometry for Legend at Bristlecone and its official scorecard as
// regression fixtures). At 390 and at 1280, light; and once more at 390 in the dark appearance:
//   1. three maps are stored; two carry defects no golfer has met yet (a hole missing; a VERIFIED map whose hole 3
//      measures far short of its scorecard row). Nothing is outstanding for them.
//   2. the administrator opens Mapping Center -> Stored maps check -> Check stored maps. The screen reports how many
//      maps and records were checked, how many tasks were filed, that no stored map was changed, and lists the maps
//      with problems.
//   3. every stored map row is byte-identical before and after (read from the catalog's storage), the verified one too.
//   4. "Open map" lands in that course's mapping workspace; Back returns to the Stored maps check view.
//   5. the tasks are under Outstanding, grouped by course and hole; running the check again files nothing new.
//   6. Not in the catalog: a course golfers typed (two rounds, created through the same API call the app makes) is one
//      row with its count; "Open record" opens that course.
// Run: npx vite build && npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs --log-level=error && node ux/p12f_mapaudit_app_test.mjs
import { seedCourse } from "../worker/_seed.mjs";
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { evidenceDir } from "./evidence_dir.mjs";
import { blockProduction } from "./p12_netguard.mjs";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "p12", "final"); mkdirSync(SHOTS, { recursive: true });
const OSM = JSON.parse(readFileSync(join(ROOT, "worker/fixtures/osm/legend_bristlecone.json"), "utf8"));
const CARDJ = JSON.parse(readFileSync(join(ROOT, "worker/fixtures/corpus_p12/p12_legend_bristlecone_card.json"), "utf8"));
const TEES = CARDJ.tees.map((t) => ({ name: t.name, holes: t.yards.map((y, i) => ({ num: i + 1, par: CARDJ.rows[t.parRow][i], si: CARDJ.rows[t.siRow][i], yards: y })) }));
const BLUE = TEES.find((t) => t.name === "Blue").holes, AT = { lat: 43.1141, lng: -88.3225 };
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const until = async (f, ms = 10000) => { const t = Date.now(); for (;;) { const v = await f(); if (v || Date.now() - t > ms) return v; await new Promise((r) => setTimeout(r, 60)); } };
const browser = await chromium.launch();
const BLOCK = /fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|workers\.dev/; // never the production site, never a real provider

const listMenu = async (ap, name) => { await ap.locator('[data-testid="mc-menu"] > button').click(); await ap.locator('[data-testid="mc-menu"]').getByRole("button", { name }).click(); }; // the lists that are seldom needed are in the menu of Needs Review
async function run(W, Hh, PORT, dark) {
  const tag = `${W}${dark ? " dark" : ""}`; console.log(`-- ${W}x${Hh}${dark ? " (dark appearance)" : ""}`);
  const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
    outboundService: async (req) => { const u = new URL(req.url); if (/overpass/.test(u.hostname)) return new Response(JSON.stringify({ elements: OSM.elements }), { headers: { "content-type": "application/json" } }); return new Response("no network in test", { status: 599 }); },
    durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
  await mf.ready; const base = `http://127.0.0.1:${PORT}`;
  const server = createServer(async (req, res) => { try { const u = new URL(req.url, base);
    if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const body = Buffer.concat(c);
      const r = await mf.dispatchFetch(`${base}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : body });
      res.statusCode = r.status; res.setHeader("content-type", r.headers.get("content-type") || "application/json"); res.end(Buffer.from(await r.arrayBuffer())); return; }
    let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
    res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
  await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
  const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
  const cat = async (path, b) => (await CAT.fetch(`https://do/${path}`, b ? { method: "POST", body: JSON.stringify(b) } : {})).json();
  const adm = async (p, b) => (await mf.dispatchFetch(`${base}${p}`, { method: b ? "POST" : "GET", headers: { "content-type": "application/json", "x-admin-key": "K" }, body: b ? JSON.stringify(b) : undefined })).json();
  const rawMaps = async () => { const out = []; let after = ""; for (;;) { const d = await cat("mc", { op: "rawmaps", after, limit: 3 }); out.push(...d.rows); if (d.rows.length < 3) return out; after = d.rows[d.rows.length - 1].coordkey; } };
  const tasks = async (id) => { const l = await adm(`/api/admin/courses/mapcenter?status=active&id=${id}`); return (l.courses || []).flatMap((c) => c.layouts.flatMap((x) => x.holes.flatMap((h) => h.tasks))); };
  const up = (name) => cat("upsert", { name, where: "Hartland, WI", holes: BLUE, tees: TEES, defaultTee: "Blue", source: "provider", coordSrc: "provider", ...AT });

  // ---- 1. stored maps
  const GOOD = await up("Healthy Pines Golf Club");
  const REAL = await (await mf.dispatchFetch(`${base}/api/holemap?lat=${AT.lat}&lng=${AT.lng}&holes=18&cid=${GOOD.id}`)).json();
  await until(async () => (await rawMaps()).some((r) => r.coordkey === `cid:${GOOD.id}`));
  const copy = () => JSON.parse(JSON.stringify(REAL.holes));
  const short3 = () => { const hs = copy(); const h = hs.find((x) => x.ref === 3); const a = h.line[h.line.length - 1], b = h.line[0]; const t = [a[0] + (b[0] - a[0]) * 0.3, a[1] + (b[1] - a[1]) * 0.3]; h.line = [t, a]; h.tee = t; h.tees = []; return hs; };
  const seed = (c, holes, extra = {}) => cat("savemap", { coordkey: `cid:${c.id}`, name: "admin", provenance: "admin", force: true, map: { available: true, holes, osmName: REAL.osmName }, ...extra });
  const MISS = await up("Missing Seventh Golf Club"); await seed(MISS, copy().filter((h) => h.ref !== 7));
  const VER = await up("Verified Conflict Golf Club"); await seed(VER, short3(), { verified: true });
  const before = await rawMaps();
  ok(REAL.available && REAL.holes.length === 18 && before.length === 3 && before.find((r) => r.coordkey === `cid:${VER.id}`).verified === 1, `${tag}: setup: three stored maps, one of them verified`);
  ok((await tasks(MISS.id)).length === 0 && (await tasks(VER.id)).length === 0, `${tag}: before the check nothing is outstanding for the two defective maps (no golfer has met them)`);
  // two rounds at a course the catalog does not hold: the request the app makes when a golfer types a course and starts
  const H9 = Array.from({ length: 9 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1, yards: 350 }));
  const typed = (nm) => mf.dispatchFetch(`${base}/api/round`, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.9" }, body: JSON.stringify({ name: "r", courseName: nm, courseWhere: "Nowhere, WI", course: H9, players: [{ id: "p1", name: "A", hcp: 0 }], lat: 44.5, lng: -89.5 }) });
  for (const nm of ["Typed Meadows Golf Course", "typed meadows golf course"]) await typed(nm);
  await until(async () => ((await adm("/api/admin/courses/mapcenter")).missing || []).some((m) => m.n === 2));

  // ---- 2. the administrator
  const ctx = await browser.newContext({ viewport: { width: W, height: Hh }, deviceScaleFactor: 1, hasTouch: W < 800, colorScheme: dark ? "dark" : "light" });
  await ctx.route(BLOCK, (r) => r.abort()); const net = await blockProduction(ctx);
  if (dark) await ctx.addInitScript(() => { try { localStorage.setItem("gs:appearance", "apex"); } catch {} });
  const ap = await ctx.newPage(); const dialogs = [];
  ap.on("pageerror", (e) => { FAIL++; console.log("  PAGEERR", String(e).slice(0, 200)); }); ap.on("dialog", (d) => { dialogs.push(d.message()); d.dismiss().catch(() => {}); });
  await ap.goto(`${base}/#/admin`, { waitUntil: "load" });
  await ap.locator(".cda-authcard").waitFor({ timeout: 8000 }); await ap.locator(".admin-pw").fill("K"); await ap.getByRole("button", { name: "Log in" }).click();
  await ap.locator(".cda-nav button", { hasText: "Needs Review" }).click(); await ap.locator('[data-testid="mc-counts"]').waitFor({ timeout: 10000 });
  const shot = (name) => ap.screenshot({ path: join(SHOTS, `${name}_${W}${dark ? "_dark" : ""}.png`) });
  const fit = () => ap.evaluate(() => ({ over: document.documentElement.scrollWidth - window.innerWidth, small: [...document.querySelectorAll('[data-testid="mapping-center"] button')].filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && (r.height < 44 || r.width < 44); }).map((b) => `${(b.textContent || b.getAttribute("aria-label") || "").trim().slice(0, 24)} ${Math.round(b.getBoundingClientRect().width)}x${Math.round(b.getBoundingClientRect().height)}`) }));
  if (dark) { const bg = await ap.evaluate(() => getComputedStyle(document.body).backgroundColor); const m = /(\d+), (\d+), (\d+)/.exec(bg) || []; ok(Number(m[1]) + Number(m[2]) + Number(m[3]) < 200, `${tag}: the dark appearance is on (${bg})`); }

  await listMenu(ap, "Stored maps check"); await ap.locator('[data-testid="mc-audit"]').waitFor({ timeout: 8000 });
  ok((await ap.evaluate(() => location.hash)) === "#/admin/review?view=audit" && (await ap.locator('[data-testid="mc-audit-result"]').count()) === 0, `${tag}: the Stored maps check view has its own address, and nothing runs until it is asked for`);
  ok(/Checks every stored map against its scorecard\. No map is changed\./.test(await ap.locator('[data-testid="mc-audit"]').innerText()), `${tag}: the view says what the check does and that it only reads`);
  await ap.getByRole("button", { name: "Check stored maps" }).click();
  await ap.locator('[data-testid="mc-audit-result"][data-done="1"]').waitFor({ timeout: 20000 });
  const sum = (await ap.locator(".mc-audit-sum").innerText()).replace(/\s+/g, " ").trim();
  const nRec = (await adm("/api/admin/courses/list")).courses.length; const active = (await tasks(MISS.id)).length + (await tasks(VER.id)).length;
  ok(sum.startsWith(`Finished. 3 of 3 stored maps and ${nRec} of ${nRec} course records checked · ${active} tasks filed, 0 reopened, 0 resolved.`) && active >= 2, `${tag}: the result states what was checked and filed ("${sum}")`);
  ok((await ap.locator('[data-testid="mc-audit-unchanged"]').innerText()) === "No stored map was changed.", `${tag}: it states that no stored map was changed`);
  const rows = await ap.locator('[data-testid="mc-audit-rows"] li').evaluateAll((els) => els.map((e) => ({ cid: e.getAttribute("data-cid"), kind: e.getAttribute("data-audit"), text: e.innerText.replace(/\s+/g, " ") })));
  const rM = rows.find((r) => r.cid === MISS.id), rV = rows.find((r) => r.cid === VER.id);
  ok(rows.length === 2 && !rows.some((r) => r.cid === GOOD.id), `${tag}: only the two maps with problems are listed; the healthy one is not (${rows.map((r) => r.text.slice(0, 30)).join(" | ")})`);
  ok(rM && /^Missing Seventh Golf Club/.test(rM.text) && /17 holes/.test(rM.text) && /Hole not mapped/.test(rM.text), `${tag}: the map without hole 7 is reported as a hole not mapped (${rM?.text})`);
  ok(rV && /18 holes · verified/.test(rV.text) && /Verified map and scorecard disagree/.test(rV.text), `${tag}: the verified map that disagrees with its card is reported as such (${rV?.text})`);
  // ---- 3. byte-identical
  const after = await rawMaps();
  ok(after.length === before.length && after.every((r, i) => JSON.stringify(r) === JSON.stringify(before[i])), `${tag}: every stored map row is byte-identical after the check (verified map included)`);
  { const f = await fit(); ok(f.over <= 0 && f.small.length === 0, `${tag}: no sideways scroll, every control at least 44px (${f.over}; ${f.small.join(", ")})`); }
  await shot("p12f_audit_result");
  // ---- 4. to the workspace and back
  await ap.locator(`[data-testid="mc-audit-rows"] li[data-cid="${MISS.id}"] button`).click(); await ap.locator('[data-testid="cda-back-mapping"]').waitFor({ timeout: 10000 });
  ok((await ap.evaluate(() => location.hash)) === `#/admin/course/${MISS.id}/map?from=mapping.audit` && (await ap.locator(".cws-name h1").textContent()) === "Missing Seventh Golf Club", `${tag}: Open map lands in that course's mapping workspace (${await ap.evaluate(() => location.hash)})`);
  await ap.locator('[data-testid="cda-back-mapping"]').click(); await ap.locator('[data-testid="mc-audit"]').waitFor({ timeout: 10000 });
  ok((await ap.evaluate(() => location.hash)) === "#/admin/review?view=audit" && /Last run/.test(await ap.locator('[data-testid="mc-audit-last"]').innerText()), `${tag}: Back returns to the Stored maps check, which shows when it last ran`);
  // ---- 5. the tasks are in the working queue; a second check files nothing
  await ap.locator(".cda-filters button", { hasText: "Outstanding" }).click();
  const t7 = ap.locator(`.mc-course[data-course="${MISS.id}"] .mc-task[data-code="hole-missing"][data-hole="7"]`); await t7.waitFor({ timeout: 8000 });
  ok((await t7.count()) === 1 && /Found by a check/.test(await t7.locator('[data-testid="mc-task-meta"]').innerText()), `${tag}: Outstanding has ONE hole-missing task on hole 7 of that course, marked as found by a check (no golfer met it)`);
  ok((await ap.locator(`.mc-course[data-course="${VER.id}"] .mc-task[data-code="verified-conflict"]`).count()) === 1 && (await ap.locator(`.mc-course[data-course="${GOOD.id}"]`).count()) === 0, `${tag}: the verified conflict is a task; the healthy course has none`);
  await listMenu(ap, "Stored maps check"); await ap.getByRole("button", { name: "Check stored maps" }).click();
  await ap.locator('[data-testid="mc-audit-result"][data-done="1"]').waitFor({ timeout: 20000 });
  ok(/ · 0 tasks filed, 0 reopened, 0 resolved\.$/.test((await ap.locator(".mc-audit-sum").innerText()).replace(/\s+/g, " ").trim()) && (await tasks(MISS.id)).length + (await tasks(VER.id)).length === active, `${tag}: a second check files nothing new (${(await ap.locator(".mc-audit-sum").innerText()).replace(/\s+/g, " ").trim().slice(-48)})`);
  ok(JSON.stringify(await rawMaps()) === JSON.stringify(before), `${tag}: and the stored maps are still byte-identical`);
  // ---- 6. not in the catalog
  const mb = ap.locator(".cda-filters button", { hasText: "Not in GS2" });
  ok((await mb.locator("i").textContent()) === "1", `${tag}: the Not in GS2 list carries its count (1)`);
  await mb.click(); await ap.locator('[data-testid="mc-missing"] li').first().waitFor({ timeout: 8000 });
  const mr = await ap.locator('[data-testid="mc-missing"] li').evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, " ")));
  ok(mr.length === 1 && /^Typed Meadows Golf Course/.test(mr[0]) && /Nowhere, WI · played 2 times · last /.test(mr[0]), `${tag}: two rounds at one typed course are one row with its count (${mr.join(" | ")})`);
  { const f = await fit(); ok(f.over <= 0 && f.small.length === 0, `${tag}: no sideways scroll, every control at least 44px (${f.over}; ${f.small.join(", ")})`); }
  await shot("p12f_not_in_catalog");
  // no shared record exists (a golfer's round never makes one): the row leads to the search, with the name already in it
  await ap.locator('[data-testid="mc-missing"] li button', { hasText: "Find course" }).click(); await ap.locator('[data-testid="cda-find"]').waitFor({ timeout: 8000 });
  ok((await ap.evaluate(() => location.hash)).match(/^#\/admin\/?$/) !== null && /^typed meadows golf course$/i.test(await ap.locator('[data-testid="cda-find"] input').first().inputValue()), `${tag}: Find course opens the search for that course (${await ap.evaluate(() => location.hash)})`);
  // a record a golfer once made is still there from before: the row opens it
  await seedCourse(mf, { name: "Typed Meadows Golf Course", where: "Nowhere, WI", holes: H9, lat: 44.5, lng: -89.5 }); await typed("Typed Meadows Golf Course");
  await until(async () => ((await adm("/api/admin/courses/mapcenter")).missing || []).some((m) => m.n === 3 && m.cid));
  // another list is chosen while the first is still on its way: its late answer does not empty the one on screen
  let held = 0; const late = async (r) => { if (held++) return r.continue(); const a = await r.fetch(); await new Promise((x) => setTimeout(x, 1200)); await r.fulfill({ response: a }).catch(() => {}); };
  await ctx.route(/\/api\/admin\/courses\/mapcenter\?status=active$/, late);
  await ap.evaluate(() => { location.hash = "#/admin/mapping"; }); await ap.locator(".cda-filters button", { hasText: "Not in GS2" }).click();
  await until(() => held >= 2); await ap.waitForTimeout(1600);
  ok(held >= 2 && await ap.locator('[data-testid="mc-missing"] li').count() === 1, `${tag}: a list chosen while another was loading stays on screen (${held} requests)`); await ctx.unroute(/\/api\/admin\/courses\/mapcenter\?status=active$/, late);
  await ap.locator('[data-testid="mc-missing"] li button', { hasText: "Open record" }).click(); await ap.locator(".cws-name h1", { hasText: /typed meadows/i }).waitFor({ timeout: 8000 }).catch(() => {});
  ok(/^#\/admin\/course\/c_/.test(await ap.evaluate(() => location.hash)) && /typed meadows golf course/i.test(await ap.locator(".cws-name h1").textContent()), `${tag}: Open record opens the golfer-entered record of that course (${await ap.evaluate(() => location.hash)}, ${await ap.locator(".cws-name h1").textContent()})`);
  ok(dialogs.length === 0 && net.attempts().length === 0, `${tag}: no native dialog; the production site was never contacted (${net.attempts().length})`);
  await ctx.close(); await new Promise((r) => server.close(r)); await mf.dispose();
}
await run(390, 844, await freePort(), false);
await run(1280, 800, await freePort(), false);
await run(390, 844, await freePort(), true);
await browser.close();
console.log(`\nP12F stored maps check (running app): ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
