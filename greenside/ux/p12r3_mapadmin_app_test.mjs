// P12 round 3 — two administrator jobs in the mapping workspace, in the RUNNING app (built SPA + real worker in
// miniflare; REAL OpenStreetMap geometry for Legend at Bristlecone and its official card), at 390 and 1280:
//   A. A VERIFIED map the official scorecard contradicts on hole 3 (the card says a 140-yard par 3). The workspace shows
//      the contradicted hole with the scorecard numbers beside the mapped ones, will not record a resolution without a
//      reason and evidence, records it (golfers see hole 3 again), and can reopen it (golfers lose it again).
//   B. An earlier map stored under an older coordinate key, not assigned to the course. The workspace says so and
//      assigns it through the audited claim route after the typed confirmation.
// Run: npx vite build && npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs --log-level=error && node ux/p12r3_mapadmin_app_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { evidenceDir } from "./evidence_dir.mjs";
import { blockProduction } from "./p12_netguard.mjs";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.P12R3_PORT), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "p12"); mkdirSync(SHOTS, { recursive: true }); const SHOT = process.env.SHOTS !== "0";
const OSM = JSON.parse(readFileSync(join(ROOT, "worker/fixtures/osm/legend_bristlecone.json"), "utf8"));
const AT = { lat: 43.1141, lng: -88.3225 };
const IRON = JSON.parse(readFileSync(join(ROOT, "worker/fixtures/osm/ironwood_27.json"), "utf8")), IAT = { lat: 44.6321, lng: -86.2806 }; // the real 27-hole geometry, served at a spot away from section A/B
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  outboundService: async (req) => { const u = new URL(req.url);
    if (/overpass/.test(u.hostname)) { const body = decodeURIComponent(await req.text().catch(() => "")); const m = /around:\d+,(-?[\d.]+),(-?[\d.]+)/.exec(body); const near = m && Math.abs(Number(m[1]) - AT.lat) < 0.06 && Math.abs(Number(m[2]) - AT.lng) < 0.08;
      if (m && Math.abs(Number(m[1]) - IAT.lat) < 0.06 && Math.abs(Number(m[2]) - IAT.lng) < 0.08) return new Response(JSON.stringify({ elements: IRON_AT }), { headers: { "content-type": "application/json" } });
      if (m && Math.abs(Number(m[1]) - NAT.lat) < 0.06 && Math.abs(Number(m[2]) - NAT.lng) < 0.08) return new Response(JSON.stringify({ elements: IRON_NAMED }), { headers: { "content-type": "application/json" } });
      return new Response(JSON.stringify({ elements: near ? OSM.elements : [] }), { headers: { "content-type": "application/json" } }); }
    if (u.hostname === "api.openstreetmap.org") return new Response("down", { status: 503 });
    return new Response("no network in test", { status: 599 }); },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
// the Ironwood elements moved to IAT (same shapes; 1.5 degrees north, 2 degrees east of where they are)
const IRON_AT = JSON.parse(JSON.stringify(IRON.elements), (k, v) => (k === "lat" && typeof v === "number" ? v + 1.5 : k === "lon" && typeof v === "number" ? v + 2 : k === "minlat" || k === "maxlat" ? v + 1.5 : k === "minlon" || k === "maxlon" ? v + 2 : v));
// the same ground once more, a degree further north, with each hole tagged with its nine's name as mappers write it
const NAT = { lat: IAT.lat + 1, lng: IAT.lng }, NINE = (id) => (id <= 1265630474 ? "red" : id <= 1265630483 ? "white" : "blue");
const IRON_NAMED = JSON.parse(JSON.stringify(IRON_AT), (k, v) => ((k === "lat" || k === "minlat" || k === "maxlat") && typeof v === "number" ? v + 1 : v)).map((e) => (e.tags?.golf === "hole" ? { ...e, tags: { ...e.tags, ref: e.tags.ref.replace(/\D+/g, ""), "golf:course:name": NINE(e.id) } } : e));
await mf.ready;
const base = `http://127.0.0.1:${PORT}`;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => {
  try { const u = new URL(req.url, base);
    if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const body = Buffer.concat(c);
      const r = await mf.dispatchFetch(`${base}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : body });
      res.statusCode = r.status; res.setHeader("content-type", r.headers.get("content-type") || "application/json"); res.end(Buffer.from(await r.arrayBuffer())); return; }
    let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
    res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p));
  } catch (e) { res.statusCode = 500; res.end(String(e)); } });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const J = async (r) => r.json().catch(() => ({}));
const adm = async (p, b) => J(await mf.dispatchFetch(`${base}${p}`, { method: b ? "POST" : "GET", headers: { "content-type": "application/json", "x-admin-key": "K" }, body: b ? JSON.stringify(b) : undefined }));
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
const cat = async (path, b) => (await CAT.fetch(`https://do/${path}`, b ? { method: "POST", body: JSON.stringify(b) } : {})).json();
const golfer = async (c) => J(await mf.dispatchFetch(`${base}/api/holemap`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lat: c.lat, lng: c.lng, holes: 18, courseId: c.id, hv: 1 }) }));

const CARDJ = JSON.parse(readFileSync(join(ROOT, "worker/fixtures/corpus_p12/p12_legend_bristlecone_card.json"), "utf8"));
const K = 3, alt = (hs) => hs.map((h) => (h.num === K ? { ...h, par: 3, yards: 140 } : h));
const rawTees = CARDJ.tees.map((t) => ({ name: t.name, holes: t.yards.map((y, i) => ({ num: i + 1, par: CARDJ.rows[t.parRow][i], si: CARDJ.rows[t.siRow][i], yards: y })) }));
const teesAlt = rawTees.map((t) => ({ ...t, holes: alt(t.holes) }));
// A. the verified map (real geometry) under a card that contradicts hole 3
const CA = { ...(await cat("upsert", { name: "Resolve Pines Golf Club", where: "Hartland, WI", holes: teesAlt.find((t) => t.name === "Blue").holes, tees: teesAlt, defaultTee: "Blue", source: "provider", coordSrc: "provider", ...AT })), ...AT };
const live = await J(await mf.dispatchFetch(`${base}/api/holemap?lat=${AT.lat}&lng=${AT.lng}&holes=18&hv=1&cid=${CA.id}&course=x`));
await cat("savemap", { coordkey: `cid:${CA.id}`, name: "admin", provenance: "admin", verified: true, force: true, map: { available: true, holes: live.holes, counts: live.counts, osmName: live.osmName } });
const g0 = await golfer(CA);
ok(live.available && live.holes.length === 18 && g0.trusted === true && JSON.stringify(g0.holdHoles) === `[${K}]`, `setup A: the verified map is served with hole ${K} held (${JSON.stringify(g0.holdHoles)})`);
// B. two courses (one per width) whose only map is an EARLIER one under the old coordinate key (real geometry, moved)
const shift = (holes, dLat, dLng) => JSON.parse(JSON.stringify(holes), (k, v) => (Array.isArray(v) && v.length === 2 && typeof v[0] === "number" && typeof v[1] === "number" && Math.abs(v[0]) <= 90 && Math.abs(v[0] - AT.lat) < 0.1 ? [v[0] + dLat, v[1] + dLng] : v));
const EARLY = {};
for (const [w, d] of [[390, 0.5], [1280, 1.0]]) { const at = { lat: AT.lat + d, lng: AT.lng + d }; const name = `Earlier Map Club ${w}`;
  const c = await cat("upsert", { name, where: "Testville, WI", holes: rawTees.find((t) => t.name === "Blue").holes, tees: rawTees, defaultTee: "Blue", source: "provider", coordSrc: "provider", ...at });
  const legacy = `${at.lat.toFixed(4)},${at.lng.toFixed(4)}`;
  await cat("savemap", { coordkey: legacy, name: "crowd", provenance: "crowd", force: true, map: { available: true, holes: shift(live.holes, d, d), counts: live.counts } });
  EARLY[w] = { id: c.id, name, legacy, ...at }; }

// C. a 27-hole course (real Ironwood geometry: one loop named "Birr", two unnamed) whose catalog nines are Red / White / Blue
const LOOPC = {};
for (const w of [390, 1280]) { const nh = ["Red", "White", "Blue"].flatMap((nine) => Array.from({ length: 9 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1, nine })));
  const c = await cat("upsert", { name: `Three Loops Club ${w}`, where: "Testville, MI", holes: nh, source: "provider", coordSrc: "provider", ...IAT }); LOOPC[w] = { id: c.id, ...IAT };
  const m = await cat("upsert", { name: `Named Nines Club ${w}`, where: "Testville, MI", holes: nh, source: "provider", coordSrc: "provider", ...NAT }); LOOPC[w].named = { id: m.id, ...NAT }; }
const pair = async (c) => J(await mf.dispatchFetch(`${base}/api/holemap?lat=${c.lat}&lng=${c.lng}&holes=18&hv=1&cid=${c.id}&layout=${encodeURIComponent("n:red+white")}`));

// D. a METRIC card (the official card with every yardage converted to metres: a synthetic metric card) with no unit recorded
const METRIC = {};
for (const [w, d] of [[390, 0.00015], [1280, 0.0003]]) { const tm = rawTees.map((t) => ({ ...t, holes: t.holes.map((h) => ({ ...h, yards: Math.round(h.yards * 0.9144) })) }));
  const c = await cat("upsert", { name: `Metric Card Club ${w}`, where: "Hartland, WI", holes: tm.find((t) => t.name === "Blue").holes, tees: tm, defaultTee: "Blue", source: "provider", coordSrc: "provider", lat: AT.lat + d, lng: AT.lng });
  METRIC[w] = { id: c.id, lat: AT.lat + d, lng: AT.lng, blue1: tm.find((t) => t.name === "Blue").holes[0].yards, lo1: Math.min(...tm.map((t) => t.holes[0].yards)), hi1: Math.max(...tm.map((t) => t.holes[0].yards)) };
  await golfer(METRIC[w]); /* banks the validated live map */ }

const browser = await chromium.launch();
const login = async (pg) => { await pg.locator(".cda-authcard").waitFor({ timeout: 8000 }); await pg.locator(".admin-pw").fill("K"); await pg.getByRole("button", { name: "Log in" }).click(); };
const overflowX = (pg) => pg.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
for (const [W, Hh] of [[390, 844], [1280, 800]]) {
  const tag = String(W);
  const ctx = await browser.newContext({ viewport: { width: W, height: Hh }, deviceScaleFactor: 1 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|workers\.dev/, (r) => r.abort());
  await blockProduction(ctx); // the production site: HTTP and WebSocket (ux/p12_netguard.mjs)
  const pg = await ctx.newPage(); pg.on("pageerror", (e) => { FAIL++; console.log("  PAGEERR", String(e).slice(0, 200)); });
  // ---- A. resolve the verified-map conflict
  await pg.goto(`${base}/#/admin/course/${CA.id}/map`, { waitUntil: "load" }); await login(pg);
  const box = pg.locator('[data-testid="mw-conflict"]'); await box.waitFor({ timeout: 12000 });
  const row = (await pg.locator(`[data-testid="mw-conflict-${K}"]`).innerText()).replace(/\s+/g, " ");
  const mapped = Number((row.match(/Mapped (\d+) yds/) || [])[1]);
  ok(/scorecard and the map disagree on hole 3/.test(await box.innerText()) && /Scorecard par 3 · 140 yds/.test(row) && mapped > 250, `${tag}: the contradicted hole is shown with the scorecard (par 3, 140 yds) beside the mapped length (${mapped} yds)`);
  const go = pg.locator('[data-testid="mw-conflict-go"]');
  const dis0 = await go.isDisabled(); await pg.locator(`[data-testid="mw-conflict-${K}"] input[type="checkbox"]`).uncheck(); const dis1 = await go.isDisabled(); await pg.locator(`[data-testid="mw-conflict-${K}"] input[type="checkbox"]`).check();
  ok(!dis0 && dis1 && await box.locator("textarea, input[type=text]").count() === 0 && JSON.stringify((await golfer(CA)).holdHoles) === `[${K}]`, `${tag}: the held hole is already ticked, nothing has to be written, and nothing is recorded until the button is tapped`);
  if (SHOT) { await box.scrollIntoViewIfNeeded(); await pg.screenshot({ path: join(SHOTS, `conflict_resolve_${tag}.png`) }); }
  // Wait on the save itself, not on the "Recorded." line: the panel is keyed by the held holes, so the reload that
  // follows a successful save remounts it and the line is on screen only until that reload lands (a race on a fast run).
  const saved = (() => { const w = pg.waitForResponse((r) => r.url().includes("/api/admin/courses/mapresolve") && r.request().method() === "POST", { timeout: 15000 }).then((r) => r.json()).catch((e) => ({ ok: false, error: String(e) })); return () => w; });
  const savedResolve = saved();
  await go.click();
  const rs1 = await savedResolve();
  const mv1 = await adm(`/api/admin/courses/mapview?id=${CA.id}`), g1 = await golfer(CA);
  const act = (await cat(`adminactivity?key=${encodeURIComponent("cid:" + CA.id)}`)).activity;
  ok(rs1.ok === true && JSON.stringify(mv1.integrity.hold) === "[]" && JSON.stringify(mv1.integrity.resolved) === `[${K}]` && !g1.holdHoles && JSON.stringify(g1.resolvedHoles) === `[${K}]` && act.some((a) => a.op === "conflict-resolve" && /checked for these holes/.test(a.reason) && !a.evidence && !!a.by), `${tag}: one tap; it is recorded with who and when, and claims no evidence nobody gave; golfers see hole ${K} again`);
  await pg.locator(`[data-testid="mw-conflict-${K}"] .cda-chip`, { hasText: "Shown" }).waitFor({ timeout: 8000 });
  ok(!(await overflowX(pg)), `${tag}: the conflict panel fits the screen width`);
  if (SHOT) { await pg.locator('[data-testid="mw-conflict"]').scrollIntoViewIfNeeded(); await pg.screenshot({ path: join(SHOTS, `conflict_resolved_${tag}.png`) }); }
  await pg.locator(`[data-testid="mw-conflict-${K}"]`).getByRole("button", { name: "Hide again" }).waitFor(); const savedReopen = saved(); await pg.locator(`[data-testid="mw-conflict-${K}"]`).getByRole("button", { name: "Hide again" }).click();
  const rs2 = await savedReopen();
  await pg.locator(`[data-testid="mw-conflict-${K}"] input[type="checkbox"]`).waitFor({ timeout: 8000 }); // the hole is selectable again: the reloaded panel shows it held
  const g2 = await golfer(CA);
  ok(rs2.ok === true && JSON.stringify(g2.holdHoles) === `[${K}]` && (await cat(`adminactivity?key=${encodeURIComponent("cid:" + CA.id)}`)).activity.some((a) => a.op === "conflict-reopen"), `${tag}: hiding it again is one tap, is audited, and the hole is held for golfers again`);
  // ---- B. assign the earlier map
  const E = EARLY[W];
  const mvE = await adm(`/api/admin/courses/mapview?id=${E.id}`);
  ok(!mvE.saved && mvE.earlier && mvE.earlier.key === E.legacy && mvE.earlier.holes === 18, `${tag}: (setup) the course has no map of its own, only an earlier one under ${E.legacy}`);
  await pg.evaluate((id) => { location.hash = `#/admin/course/${id}/map`; }, E.id);
  const eb = pg.locator('[data-testid="mw-earlier"]'); await eb.waitFor({ timeout: 12000 });
  ok(/earlier map of this ground \(18 holes/.test(await eb.innerText()) && /not assigned to this course/.test(await eb.innerText()), `${tag}: the workspace says an earlier 18-hole map exists and is not assigned`);
  if (SHOT) await pg.screenshot({ path: join(SHOTS, `earlier_map_${tag}.png`) });
  await pg.locator('[data-testid="mw-earlier-go"]').click();
  const c1 = pg.locator('[data-testid="m9-ask-confirm"]').last(); await c1.waitFor({ timeout: 6000 });
  ok(/Use this earlier 18-hole map/.test(await c1.innerText()) && await c1.locator("input, textarea").count() === 0 && (await adm(`/api/admin/courses/mapview?id=${E.id}`)).saved === null, `${tag}: assigning asks one plain question with nothing to type; nothing is copied yet`);
  await c1.getByRole("button", { name: "Use it" }).click();
  await pg.locator('[data-testid="mw-earlier-msg"]', { hasText: /now this course's map/ }).waitFor({ timeout: 10000 });
  const mvE2 = await adm(`/api/admin/courses/mapview?id=${E.id}`); const actE = (await cat(`adminactivity?key=${encodeURIComponent("cid:" + E.id)}`)).activity;
  ok(mvE2.saved && mvE2.saved.map.holes.length === 18 && !mvE2.earlier && (await cat(`getmap?key=${encodeURIComponent(E.legacy)}`)).found && actE.some((a) => a.op === "claim" && !!a.by), `${tag}: the earlier map is now the course's own map (audited, with who); the earlier entry is unchanged`);
  // the confirmation line appears when the save answers; the notice goes when the reload that follows lands. Wait for
  // that state (it used to be read in the same instant as the line appeared), then assert it.
  await pg.locator('[data-testid="mw-earlier"]').waitFor({ state: "detached", timeout: 10000 }).catch(() => {});
  ok((await pg.locator('[data-testid="mw-earlier"]').count()) === 0, `${tag}: the notice is gone once the map is assigned`);
  // ---- C. say which OpenStreetMap loop is which nine
  const L = LOOPC[W]; const p0 = await pair(L);
  ok(p0.available && !!p0.ambiguous && !p0.loop, `${tag}: (setup) Red + White names no mapped loop, so golfers get no selection`);
  await pg.evaluate((id) => { location.hash = `#/admin/course/${id}/map`; }, L.id);
  const lb = pg.locator('[data-testid="mw-loops"]'); await lb.waitFor({ timeout: 15000 });
  const lt = (await lb.innerText()).replace(/\s+/g, " ");
  const opts = await pg.locator('[data-testid="mw-loop-pick-red"] option').allInnerTexts();
  ok(/3 loops here/.test(lt) && (await lb.locator(".cfr-row").count()) === 3 && opts.length === 4 && opts.some((o) => /birr \(9 holes\)/i.test(o)) && opts.filter((o) => /unnamed in OpenStreetMap/.test(o)).length === 2 && (await pg.locator('[data-testid="mw-loop-go-red"]').isDisabled()), `${tag}: the workspace lists the three nines, each with the three mapped loops to choose from; nothing is assigned yet`);
  const assign = async (nine, loop) => { await pg.locator(`[data-testid="mw-loop-pick-${nine}"]`).selectOption(loop); await pg.locator(`[data-testid="mw-loop-go-${nine}"]`).click();
    
    await pg.locator(`[data-testid="mw-loop-cur-${nine}"]`).waitFor({ timeout: 10000 }); };
  await assign("red", "birr"); await assign("white", "loop1");
  if (SHOT) { await lb.scrollIntoViewIfNeeded(); await pg.screenshot({ path: join(SHOTS, `loop_assign_${tag}.png`) }); }
  const p1 = await pair(L); const actL = (await cat(`adminactivity?key=${encodeURIComponent("cid:" + L.id)}`)).activity;
  ok(p1.available && !p1.ambiguous && p1.loopBy === "assigned" && (p1.loop || []).join() === "birr,loop1" && p1.holes.length === 18 && actL.filter((a) => a.op === "loop-map" && /Loop assigned/.test(a.reason) && !!a.by).length === 2, `${tag}: after assigning Red and White (one tap each, both audited) golfers playing Red + White are served those two loops as holes 1-18`);
  ok(/Assigned by/.test(await pg.locator('[data-testid="mw-loop-cur-red"]').innerText()) && (await pg.locator('[data-testid="mw-loop-go-red"]').isDisabled()) && !(await overflowX(pg)), `${tag}: the row shows who assigned it; the panel fits the screen width`);
  await pg.locator('[data-testid="mw-loop-rm-white"]').click();
  await pg.locator('[data-testid="m9-ask-confirm"]').getByRole("button", { name: "Remove" }).click();
  await pg.locator('[data-testid="mw-loop-msg"]', { hasText: /no longer assigned/ }).waitFor({ timeout: 10000 });
  await pg.locator('[data-testid="mw-loop-cur-white"]').waitFor({ state: "detached", timeout: 10000 }).catch(() => {}); // same: the row changes when the reload lands
  const p2 = await pair(L);
  ok(!!p2.ambiguous && !p2.loop && (await pg.locator('[data-testid="mw-loop-cur-white"]').count()) === 0 && (await cat(`adminactivity?key=${encodeURIComponent("cid:" + L.id)}`)).activity.some((a) => a.op === "loop-unmap"), `${tag}: removing an assignment is audited and golfers are back to no selection`);
  // the map names its loops as the club names its nines: filled in, nothing saved until the administrator says yes, and one tap for all
  { const Nm = L.named, links = async () => (await adm(`/api/admin/courses/looplinks?id=${Nm.id}`)).links; await pg.evaluate((id) => { location.hash = `#/admin/course/${id}/map`; }, Nm.id);
    const all = pg.locator('[data-testid="mw-loop-all"]'); await all.waitFor({ timeout: 15000 }); const vals = await Promise.all(["red", "white", "blue"].map((n) => pg.locator(`[data-testid="mw-loop-pick-${n}"]`).inputValue()));
    ok(vals.join() === "red,white,blue" && (await links()).length === 0 && (await all.innerText()) === "Match all 3" && !(await overflowX(pg)), `${tag}: loops that carry the nines' own names are filled in (${vals.join()}) and nothing is saved yet`);
    if (SHOT) { await all.scrollIntoViewIfNeeded(); await pg.screenshot({ path: join(SHOTS, `loop_named_${tag}.png`) }); }
    await all.click(); await pg.locator('[data-testid="mw-loop-msg"]', { hasText: "All 3 nines are matched." }).waitFor({ timeout: 15000 }); const l3 = await links(), pn = await pair(Nm);
    ok(l3.length === 3 && l3.every((l) => l.nine === l.loop && l.current && !!l.by) && pn.loopBy === "assigned" && (pn.loop || []).join() === "red,white" && pn.holes.length === 18 && (await all.count()) === 0, `${tag}: one tap matches all three, each recorded with who; Red + White is served as those two loops`); }
  // ---- D. record the unit of a metric card; the comparison is then shown in metres
  const Mc = METRIC[W];
  await pg.evaluate((id) => { location.hash = `#/admin/course/${id}/map`; }, Mc.id);
  const cu = pg.locator('[data-testid="mw-card-unit"]'); await cu.waitFor({ timeout: 15000 });
  await pg.waitForFunction(() => document.querySelector('[data-testid="mw-card-unit"]')?.getAttribute("data-how") === "inferred", null, { timeout: 10000 }).catch(() => {});
  ok((await cu.getAttribute("data-how")) === "inferred" && (await cu.getAttribute("data-unit")) === "m" && /worked out from the mapped lengths, not recorded/.test(await cu.innerText()), `${tag}: with no unit recorded the workspace says metres is only worked out from the mapped lengths ("${(await cu.innerText()).slice(0, 80)}")`);
  await pg.evaluate((id) => { location.hash = `#/admin/course/${id}/scorecard`; }, Mc.id);
  await pg.locator('[data-testid="course-advanced"] > summary').click(); // P13: the technical parts are one tap away
  const us = pg.locator('[data-testid="cqa-unit"]'); await us.waitFor({ timeout: 15000 });
  const before = await us.locator("option:checked").innerText();
  await us.selectOption("m"); await pg.locator('[data-testid="cqa-unit-save"]').waitFor({ timeout: 8000 });
  const stillNone = (await cat(`getraw?id=${Mc.id}`)).unit === null;
  if (SHOT) { await pg.locator('[data-testid="cqa-unit-row"]').scrollIntoViewIfNeeded(); await pg.screenshot({ path: join(SHOTS, `card_unit_editor_${tag}.png`) }); }
  await pg.locator('[data-testid="cqa-unit-save"]').click();
  await pg.waitForFunction(() => /card distances not recorded to metres/.test(document.querySelector('[data-testid="course-trust"]')?.textContent || ""), null, { timeout: 10000 });
  const rawM = await cat(`getraw?id=${Mc.id}`);
  ok(/^Not recorded/.test(before) && stillNone && rawM.unit === "m" && rawM.unitRecorded === true && (await us.inputValue()) === "m" && (await pg.locator('[data-testid="cqa-unit-save"]').count()) === 0, `${tag}: choosing metres changes nothing until Save; the change list then shows it`);
  await pg.evaluate((id) => { location.hash = `#/admin/course/${id}/map`; }, Mc.id);
  await pg.waitForFunction(() => document.querySelector('[data-testid="mw-card-unit"]')?.getAttribute("data-how") === "recorded", null, { timeout: 15000 });
  const head = (await pg.locator('[data-testid="mw-table"] thead').innerText()).replace(/\s+/g, " "), row1 = (await pg.locator('[data-testid="mw-table"] tbody tr').first().innerText()).replace(/\s+/g, " ");
  const cells = await pg.locator('[data-testid="mw-table"] tbody tr').first().locator("td").allInnerTexts(); const mapM = Number(cells[3]);
  ok(/Card m/.test(head) && /Map m/.test(head) && !/yds/.test(head) && cells[2].replace(/\s/g, "") === `${Mc.lo1}–${Mc.hi1}` && mapM > Mc.hi1 * 0.85 && mapM < Mc.hi1 * 1.15 && /Fits/.test(row1) && /metres \(recorded for this course\)/.test(await pg.locator('[data-testid="mw-card-unit"]').innerText()), `${tag}: the comparison shows the card as printed in metres (hole 1: ${cells[2]} m) beside the mapped length in metres (${mapM} m), and the hole fits`);
  ok(!(await overflowX(pg)), `${tag}: the comparison fits the screen width`);
  if (SHOT) { await pg.locator('[data-testid="mw-card-unit"]').scrollIntoViewIfNeeded(); await pg.screenshot({ path: join(SHOTS, `card_unit_compare_${tag}.png`) }); }
  await ctx.close();
}
await browser.close(); server.close(); await mf.dispose();
console.log(`P12R3 map administration (running app): ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
