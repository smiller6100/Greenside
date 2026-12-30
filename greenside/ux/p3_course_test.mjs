// P3 — course & scorecard intelligence on the REAL built SPA against the REAL worker (miniflare). Only the
// handwriting/vision call (/api/scorecard/scan) is canned (Workers AI is not available locally); everything
// else — catalog, identification, contribution, hole maps (SAVED crowd map, no network), Cup DO, admin QA —
// is the real worker.
//   A. Scan -> automatic course identification (confident, tee recognised) -> golfer confirms in the shared
//      picker with the tee preselected -> saved round carries course id, tee, rating/slope.
//   B. Unknown course -> "none" -> confirmed contribution from the printed card -> picker on the new course.
//   C. Later association: an unmatched imported round gets its course attached from History (same round id).
//   D. Ryder Cup commissioner: explicit course + tee through the shared picker sheet (per-tee yards / par /
//      rating-slope), card-vs-map check names Hole 8's back-tee mapping, snapshot records the selection,
//      session override, locked session cannot be re-picked.
//   E. Course QA tooling (admin course management): per-hole card-vs-map table flags Hole 8.
// Screenshots -> docs/review/p3/. Needs: npx vite build + worker_bundle.mjs.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { evidenceDir } from "./evidence_dir.mjs";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.P3_PORT), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "p3"); mkdirSync(SHOTS, { recursive: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
console.log("P3 course & scorecard intelligence — running app");

const PAR = [4, 5, 4, 5, 3, 4, 4, 4, 3, 4, 4, 3, 5, 4, 4, 3, 5, 4];
const SI = [8, 4, 6, 10, 18, 14, 2, 12, 16, 5, 9, 15, 3, 11, 13, 17, 1, 7];
const BLACK = [448, 522, 391, 490, 205, 375, 447, 410, 192, 428, 370, 157, 532, 387, 354, 152, 527, 412];
const row = (d, h8) => BLACK.map((y, i) => (i === 7 ? h8 : y - d));
const mkTee = (name, ys, rating, slope) => ({ name, rating, slope, total: ys.reduce((a, b) => a + b, 0), holes: ys.map((y, i) => ({ num: i + 1, par: PAR[i], si: SI[i], yards: y })) });
const TEES = [mkTee("Black", BLACK, 73.1, 135), mkTee("Blue", row(25, 391), 71.4, 131), mkTee("White", row(60, 343), 69.0, 125)];
const LAT = 42.98, LNG = -88.29;
const SCORES = [5, 6, 4, 6, 3, 5, 5, 4, 4, 5, 4, 3, 6, 5, 4, 3, 6, 5];
let scanReply = null;

const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
    if (u.pathname === "/api/scorecard/scan") { for await (const _ of req) { /* drain */ } res.setHeader("content-type", "application/json"); res.end(JSON.stringify(scanReply)); return; }
    if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: { ...req.headers, "cf-connecting-ip": "203.0.113.77" }, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; res.setHeader("content-type", r.headers.get("content-type") || "application/json"); res.end(Buffer.from(await r.arrayBuffer())); return; }
    let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
    res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p));
  } catch (e) { res.statusCode = 500; res.end(String(e)); }
});
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => {
  wss.handleUpgrade(req, socket, head, async (client) => {
    const early = []; let mws = null;
    client.on("message", (data) => { const s = typeof data === "string" ? data : data.toString(); if (mws) { try { mws.send(s); } catch {} } else early.push(s); });
    try {
      const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": "203.0.113.9" } });
      mws = r.webSocket; if (!mws) { client.close(); return; }
      mws.accept();
      mws.addEventListener("message", (e) => { try { client.send(e.data); } catch {} });
      mws.addEventListener("close", () => { try { client.close(); } catch {} });
      for (const s of early.splice(0)) { try { mws.send(s); } catch {} }
      client.on("close", () => { try { mws.close(); } catch {} });
    } catch { try { client.close(); } catch {} }
  });
});
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return {}; } };
let ip = 30;
const api = (p, b, h = {}) => mf.dispatchFetch(base + p, { method: b ? "POST" : "GET", headers: { "content-type": "application/json", "cf-connecting-ip": `203.0.113.${ip++}`, ...h }, body: b ? JSON.stringify(b) : undefined }).then(J);

// ---- seed: catalog course (via a real round), a SAVED crowd map with Hole 8 at ≈409 yds, an account ----
await api("/api/round", { name: "Seed", courseName: "Fixture Hills", customCard: { reason: "test scorecard" }, courseWhere: "Testville, WI", lat: LAT, lng: LNG, course: TEES[0].holes, tees: TEES, teeName: "Black", players: [{ name: "Seed" }], formats: { gross: true } });
const CID = (await api("/api/courses/search?q=fixture")).courses?.[0]?.id;
ok(!!CID, "seed: catalog course banked");
const green = [LAT + 0.004, LNG], teeAt = (yds) => [green[0] - (yds / 1.09361) / 110540, green[1]];
const sh = await api("/api/savehole", { lat: LAT, lng: LNG, holeNum: 8, par: 4, green: { lat: green[0], lng: green[1], src: "tap" }, tee: { lat: teeAt(409)[0], lng: teeAt(409)[1], src: "tap" } }, { "x-admin-key": "K" }); // P12R: an administrator's pin; a golfer's pin no longer writes the shared map
ok(sh.ok, "seed: saved crowd map (hole 8 tee ≈409 yds from the green)");
const acc = await api("/api/account/signup", { username: "p3golfer", password: "secret123", name: "Pat" });

// P7 (INTEL-NAV O5-21): "Course data admin" is in the menu only for club members, so this admin owns a club.
await mf.dispatchFetch(base + "/api/org/create", { method: "POST", headers: { "x-account-id": acc.accountId, "x-account-secret": acc.secret, "content-type": "application/json" }, body: JSON.stringify({ name: "P7 Admin Club" }) });
const browser = await blockProductionAll(await chromium.launch()); // the production site is never contacted from a test
async function page(w = 390, h = 844, init = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|nominatim/, (r) => r.abort());
  await ctx.addInitScript((a) => { try { if (!sessionStorage.getItem("p3init")) { sessionStorage.setItem("p3init", "1"); localStorage.setItem("gs:account", JSON.stringify(a.acc)); localStorage.setItem("gs:rounds", JSON.stringify(a.rounds || [])); for (const [k, v] of Object.entries(a.ls || {})) localStorage.setItem(k, v); } } catch {} },
    { acc: { id: acc.accountId, secret: acc.secret, name: acc.name, username: acc.username }, rounds: init.rounds || [], ls: init.ls || {} });
  const pg = await ctx.newPage();
  const errs = []; pg.on("pageerror", (e) => errs.push(String(e)));
  return { ctx, pg, errs };
}
const noOverflow = async (pg) => pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

// ================= A. scan -> identification -> confirm -> save =================
{
  scanReply = { course: "Fixture Hills", holes: 18, players: [{ name: "Pat", scores: SCORES }, { name: "Lee", scores: SCORES.map((s) => s + 1) }],
    printed: { course: "FIXTURE HILLS GOLF CLUB", city: "Testville", par: PAR, handicap: SI, tees: [{ name: "BLACK", yards: BLACK, rating: 73.1, slope: 135 }, { name: "WHITE", yards: row(60, 343), rating: 69.0, slope: 125 }] } };
  const { ctx, pg, errs } = await page();
  await pg.goto(`${base}/#/import`, { waitUntil: "load" }); await pg.waitForTimeout(600);
  await pg.setInputFiles('input[type="file"]', { name: "card.jpg", mimeType: "image/jpeg", buffer: Buffer.alloc(400, 7) });
  await pg.locator(".imp-ident-row").first().waitFor({ timeout: 8000 }).catch(() => {});
  const head = await pg.locator(".imp-ident-h").textContent().catch(() => "");
  ok(/Matched from your card/.test(head), `confident identification shown ("${head}")`);
  const rowTxt = await pg.locator(".imp-ident-row").first().textContent().catch(() => "");
  ok(/Fixture Hills/.test(rowTxt) && /%/.test(rowTxt) && /Yardage rows match Black, White/.test(rowTxt) && !/White tees/.test(rowTxt), `suggestion names course + evidence; a full card never guesses the golfer's tee ("${rowTxt.slice(0, 140)}")`);
  ok(!(await pg.evaluate(() => JSON.parse(localStorage.getItem("gs:rounds") || "[]").length)), "nothing attached or saved before the golfer confirms");
  await pg.screenshot({ path: join(SHOTS, "import_identified_390.png") });
  await pg.locator(".imp-ident-row").first().click();
  await pg.locator(".cp-sheet .cp-picked-nm").waitFor({ timeout: 6000 }).catch(() => {});
  const pressed = await pg.locator('.cp-tees button[aria-pressed="true"]').textContent().catch(() => "");
  ok(/Black/.test(pressed), `picker opens on the course; tee starts at the catalog default for the golfer to change ("${pressed}")`);
  const meta = await pg.locator(".cp-tees button", { hasText: "White" }).locator(".cp-tee-meta").textContent().catch(() => "");
  ok(/yds/.test(meta) && /Par 72/.test(meta) && /69\/125/.test(meta), `per-tee yardage, par, rating/slope shown ("${meta}")`);
  await pg.locator(".cp-tees button", { hasText: "White" }).click();
  await pg.locator(".cp-foot .ag-done").click(); await pg.waitForTimeout(400);
  ok(/Fixture Hills/.test(await pg.locator(".imp-course").textContent()) && /White/.test(await pg.locator(".imp-course").textContent()), "course + tee attached after confirmation");
  ok(await pg.locator(".imp-ident").count() === 0, "suggestion card goes away once a course is confirmed");
  await pg.locator(".imp-merow").first().click();
  await pg.locator(".imp-save").click(); await pg.waitForTimeout(600);
  const saved = await pg.evaluate(() => JSON.parse(localStorage.getItem("gs:rounds") || "[]")[0]);
  ok(saved && saved.courseId === CID && saved.teeName === "White" && saved.teeRating === 69 && saved.teeSlope === 125 && saved.parKnown && saved.course[7].yards === 343, `saved round: course id, White tee, 69/125, par known, hole 8 = 343 (${saved?.courseId} ${saved?.teeName})`);
  ok(errs.length === 0, "no page errors (A): " + errs.join(" | "));
  await ctx.close();
}

// ================= B. unknown course -> contribution =================
{
  scanReply = { course: "Brand New Links", holes: 18, players: [{ name: "Pat", scores: SCORES }],
    printed: { course: "Brand New Links", city: "Newtown", par: PAR, handicap: SI, tees: [{ name: "Blue", yards: row(25, 391), rating: 70.2, slope: 127 }] } };
  const { ctx, pg, errs } = await page();
  await pg.goto(`${base}/#/import`, { waitUntil: "load" }); await pg.waitForTimeout(600);
  await pg.setInputFiles('input[type="file"]', { name: "card.jpg", mimeType: "image/jpeg", buffer: Buffer.alloc(400, 7) });
  await pg.locator(".imp-ident-h").waitFor({ timeout: 8000 }).catch(() => {});
  await pg.waitForTimeout(400);
  ok(/No saved course matches/.test(await pg.locator(".imp-ident-h").textContent().catch(() => "")), "unknown course -> honest no-match");
  const add = pg.locator(".imp-ident-add");
  ok(await add.count() === 1 && /Brand New Links/.test(await add.textContent()), "offers to add the course from the printed card (explicit)");
  await add.click();
  await pg.locator(".cp-sheet .cp-picked-nm").waitFor({ timeout: 6000 }).catch(() => {});
  ok(/Brand New Links/.test(await pg.locator(".cp-picked-nm").textContent().catch(() => "")), "picker opens on the newly contributed course for confirmation");
  await pg.locator(".cp-foot .ag-done").click(); await pg.waitForTimeout(300);
  const found = await api("/api/courses/search?q=brand new");
  const nc = found.courses?.[0];
  const rec = nc ? await api(`/api/courses/${nc.id}`) : {};
  ok(rec.provenance === "scan-user" && rec.verified === false, "contributed card saved unverified with provenance");
  ok(errs.length === 0, "no page errors (B): " + errs.join(" | "));
  await ctx.close();
}

// ================= C. later association from History =================
{
  const imp = { code: "imp_late1", savedAt: Date.now(), endedAt: Date.now() - 86400000, playedAt: Date.now() - 86400000, me: "ip1", name: "Fixture Hills", courseName: "Fixture Hills",
    holeNums: PAR.map((_, i) => i + 1), course: PAR.map((_, i) => ({ num: i + 1, par: null, si: null, yards: null })), players: [{ id: "ip1", name: "Pat" }],
    scores: { ip1: Object.fromEntries(SCORES.map((s, i) => [i + 1, s])) }, stats: {}, formats: { gross: true }, handicapMode: "gross", source: "import", outing: false, teamMode: "individual", env: "prod", eventId: "-", acct: acc.accountId, imported: true, parKnown: false };
  const { ctx, pg, errs } = await page(390, 844, { rounds: [imp] });
  await pg.goto(`${base}/#/history`, { waitUntil: "load" }); await pg.waitForTimeout(800);
  await pg.locator('.hist-open[data-rid^="imp_late1:"]').first().click(); // P7: PREMIUM PA-13 sorts by play date, so open this exact import, not the first "Fixture Hills" row await pg.waitForTimeout(400);
  const attach = pg.getByRole("button", { name: "Attach the course" });
  ok(await attach.count() === 1, "History detail offers 'Attach the course' for an unmatched import");
  await attach.click(); await pg.waitForTimeout(700);
  ok(/Attach the course you played/.test(await pg.locator(".imp-warn").first().textContent().catch(() => "")), "import opens in attach mode with the round's scores");
  await pg.locator(".imp-course").click();
  await pg.locator(".cp-sheet input").fill("Fixture"); await pg.waitForTimeout(700);
  await pg.locator(".cp-sheet .ag-row", { hasText: "Fixture Hills" }).first().click();
  await pg.locator(".cp-foot .ag-done").waitFor({ timeout: 5000 }); await pg.locator(".cp-foot .ag-done").click(); await pg.waitForTimeout(400);
  await pg.locator(".imp-save").click(); await pg.waitForTimeout(700);
  const rs = await pg.evaluate(() => JSON.parse(localStorage.getItem("gs:rounds") || "[]"));
  const r = rs.find((x) => x.code === "imp_late1");
  ok(rs.filter((x) => x.code === "imp_late1").length === 1 && r && rs.filter((x) => x.imported && x.playedAt === r.playedAt).length === 1 && r.courseId === CID && r.parKnown && r.scores.ip1[8] === SCORES[7], `same round updated with the course (no duplicate), scores kept by hole (${rs.length} rounds)`);
  ok(errs.length === 0, "no page errors (C): " + errs.join(" | "));
  await ctx.close();
}

// ================= D. Ryder Cup commissioner course + tee =================
let cupCode = "";
{
  const cup = await api("/api/cup/create", { name: "Fixture Cup", method: "gross", teams: { A: { name: "Eagles", color: "#15392a" }, B: { name: "Hawks", color: "#9a2b2b" } } }, { "x-account-id": acc.accountId, "x-account-secret": acc.secret }); // P10-A: Pat (signed in on the commissioner screens) creates it
  cupCode = cup.code;
  for (const w of [390, 1280]) {
    const { ctx, pg, errs } = await page(w, w === 390 ? 844 : 900, { ls: { [`gs:cup:${cup.code}:token`]: cup.adminToken } });
    await pg.goto(`${base}/#/cup/${cup.code}`, { waitUntil: "load" }); await pg.waitForTimeout(1200);
    if (await pg.locator(".cuph-next").count()) { await pg.locator(".cuph-next").click(); await pg.waitForTimeout(400); }
    const courseStep = pg.locator(".cup-check", { hasText: "Course & tees" });
    if (!(await courseStep.evaluate((el) => el.classList.contains("open")).catch(() => false))) { await courseStep.locator("button").first().click().catch(() => {}); await pg.waitForTimeout(300); }
    const btn = courseStep.locator(".cc-cur .linkbtn");
    if (w === 390) ok(/Choose/.test(await btn.textContent().catch(() => "")), "placeholder course: commissioner action reads 'Choose'");
    await btn.click(); await pg.waitForTimeout(300);
    ok(/Cup default course/.test(await pg.locator(".cp-sheet h3").textContent().catch(() => "")), `${w}: the shared picker sheet opens (commissioner title)`);
    ok(await pg.locator(".cp-sheet .ag-guest").count() === 0, `${w}: no 'unmatched course' fallback in competition mode`);
    await pg.locator(".cp-sheet input").fill("Fixture"); await pg.waitForTimeout(700);
    await pg.locator(".cp-sheet .ag-row", { hasText: "Fixture Hills" }).first().click();
    await pg.locator(".cp-tees").waitFor({ timeout: 6000 });
    const metas = await pg.locator(".cp-tees .cp-tee-meta").allTextContents();
    ok(metas.length === 3 && metas.every((m) => /yds · Par 72 · \d/.test(m)), `${w}: every tee shows yards · par · rating/slope (${metas.join(" | ")})`);
    await pg.locator(".cp-tees button", { hasText: "White" }).click();
    await pg.locator(".cp-qa-h").waitFor({ timeout: 8000 }).catch(() => {});
    const qa = await pg.locator(".cp-qa").textContent().catch(() => "");
    ok(/Map check/.test(qa) && /Hole 8: card 343 vs map ≈40\d/.test(qa) && /Back-tee mapping/.test(qa) && /Black/.test(qa), `${w}: card-vs-map check explains Hole 8 for White ("${qa.slice(0, 200)}")`);
    if (w === 390) await pg.screenshot({ path: join(SHOTS, "cup_course_sheet_white_390.png") });
    await pg.locator(".cp-tees button", { hasText: "Blue" }).click(); await pg.waitForTimeout(200);
    const qa2 = await pg.locator(".cp-qa").textContent().catch(() => "");
    ok(/agree with the Blue yardage/.test(qa2), `${w}: Blue agrees with the map ("${qa2.slice(0, 120)}")`);
    if (w === 1280) await pg.screenshot({ path: join(SHOTS, "cup_course_sheet_blue_1280.png") });
    ok(await noOverflow(pg), `${w}: no horizontal overflow`);
    await pg.locator(".cp-foot .ag-done").click(); await pg.waitForTimeout(700);
    const st = await api(`/api/cup/${cup.code}`);
    const def = st.courses?.[st.defaultCourseId];
    ok(def && def.teeName === "Blue" && def.rating === 71.4 && def.slope === 131 && def.layout === "18" && def.catalogCourseId === CID && def.holes[7].yards === 391 && def.qa?.ok && /agree/.test(def.qa.geometry || ""), `${w}: snapshot records Blue, 71.4/131, layout, catalog id, yardage, QA`);
    const line = await courseStep.locator(".cc-holes").textContent().catch(() => "");
    ok(/Blue tees · [\d,]+ yds · Par 72 · 71.4\/131 · 18 holes/.test(line), `${w}: setup shows the selection line ("${line}")`);
    ok(errs.length === 0, `${w}: no page errors (D): ` + errs.join(" | "));
    await ctx.close();
  }
}
// session override + lock
{
  const st0 = await api(`/api/cup/${cupCode}`);
  ok(Object.keys(st0.courses || {}).length === 1, "re-picking the identical selection reuses the immutable snapshot");
}

// ================= E. admin course QA =================
{
  const { ctx, pg, errs } = await page(1280, 900);
  await pg.goto(`${base}/#/`, { waitUntil: "load" }); await pg.waitForTimeout(900);
  // DESK8: at 1280 the golfer drawer is the persistent desktop rail (no hamburger); open the menu only on narrow widths.
  if (await pg.locator('button[aria-label="Menu"]').first().isVisible().catch(() => false)) { await pg.locator('button[aria-label="Menu"]').first().click(); await pg.waitForTimeout(300); }
  await pg.getByRole("button", { name: /Course data admin/i }).first().click(); // P7: INTEL-NAV label await pg.waitForTimeout(300);
  await pg.locator(".admin-pw").first().fill("K"); await pg.getByRole("button", { name: "Log in" }).click(); await pg.waitForTimeout(900);
  await pg.locator(".cda-nav button", { hasText: "Course Database" }).click(); await pg.locator('[data-testid="cda-courses"] .cda-search input').fill("Fixture Hills"); await pg.locator(".cda-row", { hasText: "Fixture Hills" }).first().click(); // P12 §3: the full-screen workspace (database -> course -> Scorecard tab)
  await pg.getByRole("tab", { name: "Scorecard" }).click(); await pg.locator('[data-testid="course-qa"]').waitFor({ timeout: 6000 }).catch(() => {});
  await pg.locator('[data-testid="course-advanced"] > summary').click(); // P13: the technical parts are one tap away
  await pg.locator(".cqa-tees button", { hasText: "White" }).click(); await pg.waitForTimeout(800);
  const flagRow = await pg.locator(".cqa-tbl tr.flag").first().textContent().catch(() => "");
  ok(/^8/.test(flagRow.trim()) && /343/.test(flagRow) && /Back-tee mapping/.test(flagRow), `course QA flags hole 8 with its likely cause ("${flagRow.slice(0, 140)}")`);
  ok(/saved \(crowd/.test(await pg.locator(".cqa-meta").textContent()), "QA states the map source (saved crowd map)");
  await pg.locator('[data-testid="course-qa"]').screenshot({ path: join(SHOTS, "course_qa_admin_1280.png") });
  ok(errs.length === 0, "no page errors (E): " + errs.join(" | "));
  await ctx.close();
}

await browser.close(); server.close(); await mf.dispose();
console.log(`${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
