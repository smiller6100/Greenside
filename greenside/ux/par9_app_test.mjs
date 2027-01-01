// PAR9 — the owner's reported hole, in the RUNNING app (real built SPA + real worker/DOs in miniflare, real accounts):
//   The Legends at Merrill Hills, White tees, hole 9 = 170 yds, carried as PAR 5 in a Ryder Cup snapshot.
//   Phase A — pre-PAR9 production gate (competition.ts PAR9-GATE block stripped at bundle time, exactly what
//     production runs today): the commissioner's card is ACCEPTED; the golfer's hole 9 reads "Par 5 · 170" and the
//     unrecorded-score suggestion is 5 (the owner's screen).                                    -> BEFORE screenshot
//   Phase B — this build on the SAME persisted storage: the snapshot is not silently rewritten; the commissioner's
//     Course & tees step flags "Par in doubt on hole 9"; Review opens a sheet (visible 44x44 X, Escape, nothing sent on
//     close) showing the catalog's current par 3 and the impact; an audited correction (reason required) is applied;
//     the golfer's hole 9 now reads "Par 3", suggestion 3, and no fairway control is offered.    -> AFTER screenshot
//   390x844 in Signature / Daylight / Battery Saver, 1280 desktop sheet. Screenshots -> docs/review/par9/.
// Needs: npx vite build + worker_bundle.mjs.  Run: node ux/par9_app_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { evidenceDir } from "./evidence_dir.mjs";
import { build } from "esbuild";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync, mkdtempSync, rmSync, unlinkSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { tmpdir } from "node:os";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.PAR9_PORT), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "par9"); mkdirSync(SHOTS, { recursive: true });
const OLD = join(ROOT, "_par9_appgate_bundle.mjs");
await build({ entryPoints: [join(ROOT, "worker/index.ts")], bundle: true, format: "esm", outfile: OLD, logLevel: "silent",
  plugins: [{ name: "prodgate", setup(b) { b.onLoad({ filter: /worker[\\/]competition\.ts$/ }, (a) => ({ contents: readFileSync(a.path, "utf8").replace(/\/\/ PAR9-GATE-START[\s\S]*?\/\/ PAR9-GATE-END/, ""), loader: "ts" })); } }] });
const PERSIST = mkdtempSync(join(tmpdir(), "par9app-"));
let mf = null;
const boot = async (script) => { if (mf) await mf.dispose(); mf = new Miniflare({ outboundService: () => Response.json({ version: 0.6, elements: [] }) /* no network: every map provider answers "no geometry here" */, modules: true, scriptPath: script, compatibilityDate: "2026-05-21", durableObjectsPersist: PERSIST,
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY", TEST_MODE: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } }); await mf.ready; };
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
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
await boot(OLD);
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return {}; } };
let ip = 20;
const api = (p, b, h = {}) => mf.dispatchFetch(base + p, { method: b ? "POST" : "GET", headers: { "content-type": "application/json", "cf-connecting-ip": `203.0.113.${(ip++ % 200) + 1}`, ...h }, body: b ? JSON.stringify(b) : undefined });
const signup = async (username, name) => J(await api("/api/account/signup", { username, password: "secret123", name }));
async function sock(code) {
  const r = await mf.dispatchFetch(`${base}/api/cup/${code}`, { headers: { Upgrade: "websocket" } });
  const ws = r.webSocket; ws.accept(); const msgs = [];
  ws.addEventListener("message", (e) => { try { msgs.push(JSON.parse(e.data)); } catch {} });
  return { ws, msgs, send: (o) => ws.send(JSON.stringify(o)) };
}
const cupState = async (code) => J(await api(`/api/cup/${code}`));
console.log("PAR9 running app — Merrill Hills hole 9 (par 5 snapshot -> audited par 3 correction)");

// ================= Phase A: pre-PAR9 production gate =================
const merrill = JSON.parse(readFileSync(join(ROOT, "worker/fixtures/par9/catalog/c_d33c5b93.json"), "utf8"));
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG");
const cat = ns.get(ns.idFromName("global"));
const up = await (await cat.fetch("https://do/upsert", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: merrill.name, where: merrill.where, holes: merrill.holes, tees: merrill.tees, defaultTee: "White", source: "provider" }) })).json();
const CID = up.id;
ok(!!CID, "catalog: Merrill Hills card (production record, White hole 9 = par 3, 170 yds) present");
const white = merrill.tees.find((t) => t.name === "White");
const badHoles = white.holes.map((h) => ({ num: h.num, par: h.num === 9 ? 5 : h.par, si: h.si, yards: h.yards }));
const jane = await signup("janepar9", "Jane Whitfield");
const dana = await signup("danapar9", "Dana Commish");
ok(jane.ok && dana.ok, "setup: real accounts");
const cup = await J(await api("/api/cup/create", { name: "Merrill Hills Cup", method: "gross", teams: { A: { name: "USA", color: "#1e5fa8" }, B: { name: "Europe", color: "#b8860b" } } }, { "x-account-id": dana.accountId, "x-account-secret": dana.secret })); // P10-A: Dana (signed in on the commissioner screens) creates it
const C = cup.code, ADM = cup.adminToken;
let adm = await sock(C);
let A = (o) => adm.send({ ...o, token: ADM });
// Today the course check refuses the contradictory card outright (P11: hole 9 must match the catalog's par)...
A({ type: "addCourse", setDefault: true, course: { catalogCourseId: CID, name: merrill.name, where: merrill.where, holes: badHoles, teeName: "White", layout: "18" } });
for (let t = 0; t < 200 && !adm.msgs.some((m) => m.type === "denied" && m.action === "addCourse"); t++) await sleep(10);
ok(adm.msgs.some((m) => m.type === "denied" && m.action === "addCourse"), "today's course check refuses 'hole 9: par 5' against the catalog's par 3");
// ...so the owner's LEGACY Cup (saved before these checks) is reproduced: the correct card is added, then its stored
// snapshot is given the historical hole-9 row through the TEST_MODE-only seam (exactly what the production record holds).
A({ type: "addCourse", setDefault: true, course: { catalogCourseId: CID, name: merrill.name, where: merrill.where, holes: white.holes.map((h) => ({ num: h.num, par: h.par, si: h.si, yards: h.yards })), teeName: "White", layout: "18" } }); await sleep(300);
{ const s0 = await cupState(C); const sid0 = s0.defaultCourseId; const CUPNS = await mf.getDurableObjectNamespace("CUP_EVENT");
  const legacy = { ...s0.courses[sid0], holes: s0.courses[sid0].holes.map((h) => (h.num === 9 ? { ...h, par: 5 } : h)) };
  await CUPNS.get(CUPNS.idFromName(C)).fetch("https://do/__test_cup9", { method: "POST", body: JSON.stringify({ top: { courses: { ...s0.courses, [sid0]: legacy } } }) }); }
A({ type: "rosterAdd", players: [{ name: "Jane Whitfield", acctId: jane.accountId, hcp: 9, team: "A" }, { name: "Lee Lomax", hcp: 8, team: "B" }] }); await sleep(300);
A({ type: "sessionAdd", name: "Sunday Singles", format: "singles" }); await sleep(200);
let st = await cupState(C);
const JANE = "acct_" + jane.accountId, LEE = st.roster.find((p) => p.name.startsWith("Lee")).id, SNAP = st.defaultCourseId;
ok(SNAP && st.courses[SNAP].holes[8].par === 5 && st.courses[SNAP].holes[8].yards === 170, "legacy Cup record carries 'hole 9: par 5, 170 yds' (the owner's Cup)");
A({ type: "matchAdd", sessionId: st.sessions[0].id, sideA: [JANE], sideB: [LEE] }); await sleep(250);
st = await cupState(C);
const MT = st.matches[0];
for (let h = 0; h < 8; h++) { A({ type: "score", matchId: MT.id, slot: JANE, hole: h, value: badHoles[h].par }); A({ type: "score", matchId: MT.id, slot: LEE, hole: h, value: badHoles[h].par }); }
await sleep(1200);
st = await cupState(C);
ok(st.matches[0].scores[JANE]?.[7] != null, "holes 1-8 scored (all square), hole 9 open");
const frozen = JSON.stringify(st.courses[SNAP]);
try { adm.ws.close(); } catch {}

const browser = await blockProductionAll(await chromium.launch()); // the production site is never contacted from a test
const JACC = { id: jane.accountId, secret: jane.secret, name: "Jane Whitfield", username: "janepar9" };
const DACC = { id: dana.accountId, secret: dana.secret, name: "Dana Commish", username: "danapar9" };
const newCtx = async (w, h, { acc, admin = false, mode = "coastal" }) => {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|mapbox|maptiler/, (r) => r.abort());
  await ctx.addInitScript((a) => { try {
    localStorage.setItem("gs:account", JSON.stringify(a.acc));
    if (a.mode !== "coastal") localStorage.setItem("gs:appearance", a.mode);
    if (a.admin) localStorage.setItem("gs:cup:" + a.code + ":token", a.admin);
  } catch {} }, { acc, mode, admin: admin ? ADM : "", code: C });
  return ctx;
};
const settle = async (pg) => { await pg.waitForSelector(".cuph", { timeout: 10000 }).catch(() => {}); await pg.waitForSelector(".cup-conn", { state: "detached", timeout: 8000 }).catch(() => {}); await pg.waitForTimeout(500); };
const shot = (pg, name, full = false) => pg.screenshot({ path: join(SHOTS, name + ".jpg"), type: "jpeg", quality: 80, fullPage: full });
const noHScroll = (pg) => pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
// Jane opens her live match from the hub (one tap) and lands on hole 9 (first open hole).
const openHole9 = async (mode = "coastal", shotName = null) => {
  const ctx = await newCtx(390, 844, { acc: JACC, mode });
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/cup/${C}`, { waitUntil: "load" }); await settle(pg);
  await pg.evaluate(() => { const seq = window.__seq = []; const look = () => { const k = document.querySelector('[data-testid="no-distances"]') ? "none" : document.querySelector(".gsl-holewait, .holemap-empty .spin") ? "loading" : ""; if (k && seq[seq.length - 1] !== k) seq.push(k); }; new MutationObserver(look).observe(document.body, { childList: true, subtree: true }); });
  await pg.locator(".cuph-next").click();
  // P12R3: an unmapped hole no longer opens in pinning mode; the optional "Add my own pin" link opens it
  // The first thing on the hole view must be the loader or the settled screen, never "no distances" and then a loader.
  await pg.waitForSelector(".hm-pinlink, .cap-skip", { timeout: 15000 }).catch(() => {});
  { const seq = await pg.evaluate(() => window.__seq || []); ok(seq.filter((x) => x === "none").length === 1 && seq[seq.length - 1] === "none", `${mode}: the hole view never says "no distances" before it has looked for the course and its map (${seq.join(" > ") || "nothing seen"})`); }
  if (await pg.locator(".hm-pinlink").count()) await pg.locator(".hm-pinlink").first().click();
  await pg.waitForSelector(".cap-skip", { timeout: 10000 }).catch(() => {});
  await pg.waitForSelector(".glmap-top", { timeout: 10000 }).catch(() => {});
  await pg.waitForTimeout(900);
  const txt = async (sel, attr) => (await pg.locator(sel).count()) ? ((attr ? await pg.locator(sel).first().getAttribute(attr) : await pg.locator(sel).first().textContent()) || "") : "";
  const label = await txt(".glmap-top", "aria-label");
  const head = (await txt(".gm-hm1")).replace(/\s+/g, " ").trim();
  if (shotName) await shot(pg, shotName);
  // No mapped geometry in the test env: the hole opens in "map this hole" mode with the hole header; Skip (never
  // blocks scoring) shows the score entry for the hole with its par line.
  if (await pg.locator(".cap-skip").count()) { await pg.locator(".cap-skip").click(); await pg.waitForTimeout(500); }
  const mid = (await txt(".mv-holemid")).replace(/\s+/g, " ").trim();
  if (shotName) await shot(pg, shotName + "_scoring");
  return { ctx, pg, label, head, mid, fw: await pg.locator('[aria-label="fairway hit"], [aria-label="fairway missed left"]').count() };
};
{
  const v = await openHole9("coastal", "hole9_before_par5_390");
  ok(v.label === "Hole 9, par 5", "BEFORE: golfer's hole 9 header reads par 5 (" + v.label + ")");
  ok(/Par 5 · 170/.test(v.head), "BEFORE: 'Par 5 · 170' as the owner saw it (" + v.head + ")");
  ok(/Hole 9\s*Par 5 · SI 16/.test(v.mid), "BEFORE: score entry for hole 9 reads 'Par 5 · SI 16' (" + v.mid + ")");
  console.log(`  before: fairway control offered on the 170-yd 'par 5': ${v.fw > 0}`);
  await v.ctx.close();
}

// ================= Phase B: this build, same storage =================
await boot(join(ROOT, "worker_bundle.mjs"));
st = await cupState(C);
ok(JSON.stringify(st.courses[SNAP]) === frozen, "upgrade never silently rewrites the stored snapshot");
{
  const v = await openHole9();
  ok(v.label === "Hole 9, par 5", "after upgrade, before any correction: the golfer still sees the snapshot as stored (no silent rewrite)");
  await v.ctx.close();
}
const openSheet = async (pg) => {
  await pg.goto(`${base}/#/cup/${C}`, { waitUntil: "load" }); await settle(pg);
  await pg.locator('button[aria-label="Setup"]').click(); await pg.waitForTimeout(300);
  const head = pg.locator(".cuc-head", { hasText: "Course & tees" });
  if (!(await pg.locator(".cup-check.open", { hasText: "Course & tees" }).count())) { await head.click(); await pg.waitForTimeout(300); }
};
{
  const ctx = await newCtx(390, 844, { acc: DACC, admin: true });
  const pg = await ctx.newPage();
  await openSheet(pg);
  const chk = pg.locator('[data-testid="course-card-check"]').first();
  ok(await chk.isVisible(), "commissioner: Course & tees step shows the course-card check");
  ok(/Par looks wrong on hole 9/.test((await chk.textContent()) || ""), "commissioner: 'Par looks wrong on hole 9'");
  await chk.scrollIntoViewIfNeeded();
  await shot(pg, "commissioner_par_in_doubt_390");
  // Review -> sheet; X is visible and 44x44; Escape and X close without sending anything.
  const review = chk.locator("button", { hasText: "Fix" });
  await review.click(); await pg.waitForTimeout(500);
  const x = pg.locator('.ccc-sheet button[aria-label="Close"]');
  const bb = await x.boundingBox();
  ok(bb && bb.width >= 44 && bb.height >= 44 && bb.y >= 0, "sheet: visible X close >= 44x44 (" + (bb ? `${bb.width}x${bb.height}` : "none") + ")");
  ok(/current scorecard says hole 9 is par 3/.test((await pg.locator(".ccc-sheet").textContent()) || ""), "sheet: catalog's current par 3 offered as evidence");
  await shot(pg, "correction_sheet_390");
  await pg.keyboard.press("Escape"); await pg.waitForTimeout(300);
  ok(!(await pg.locator(".ccc-sheet").count()), "Escape closes the sheet");
  ok(await pg.evaluate(() => document.activeElement?.textContent?.trim() === "Fix"), "focus returns to Fix");
  await review.click(); await pg.waitForTimeout(300);
  await x.click(); await pg.waitForTimeout(300);
  ok(!(await pg.locator(".ccc-sheet").count()), "X closes the sheet");
  ok(!((await cupState(C)).courseCorrections || []).length, "closing (Escape / X) applied nothing");
  // Apply: the course's own par in one tap; no reason has to be written (P13).
  await review.click(); await pg.waitForTimeout(300);
  ok(await pg.locator(".ccc-sheet button.primary").isDisabled(), "Fix is disabled until a par is chosen");
  await pg.locator('.ccc-sheet [data-testid="ccc-use"] button').click();
  ok(await pg.locator('.ccc-sheet [role="radiogroup"][aria-label="Par for hole 9"] [role="radio"]', { hasText: "Par 3" }).getAttribute("aria-checked") === "true" && !(await pg.locator(".ccc-sheet button.primary").isDisabled()), "one tap on the course's scorecard chooses par 3 and is enough to fix it");
  const imp = ((await pg.locator(".ccc-impact").textContent().catch(() => "")) || "").replace(/\s+/g, " ");
  ok(imp.length > 0, "impact preview shown before applying (" + imp.slice(0, 120) + ")");
  await shot(pg, "correction_sheet_ready_390");
  await pg.locator(".ccc-sheet button.primary").click(); await pg.waitForTimeout(900);
  const cs = await cupState(C);
  const corr = (cs.courseCorrections || [])[0];
  ok(corr && corr.holes?.[0]?.num === 9 && corr.holes[0].to === 3 && corr.holes[0].from === 5 && corr.snapshotId === SNAP, "audited correction persisted (hole 9: 5 -> 3, on this snapshot)");
  ok(JSON.stringify(cs.courses[SNAP]) === frozen, "the original snapshot is kept unchanged (correction is an audited overlay)");
  ok((cs.audit || []).some((e) => e.slot === "course:par" && e.hole === 9 && e.from === 5 && e.to === 3), "audit trail entry 'course:par' hole 9 5 -> 3");
  ok(cs.matches[0].scores[JANE]?.[7] === badHoles[7].par, "existing scores untouched");
  const after = ((await pg.locator('[data-testid="course-card-check"]').first().textContent().catch(() => "")) || "");
  ok(/Card corrected · hole 9/.test(after), "commissioner line now reads 'Card corrected · hole 9'");
  await shot(pg, "commissioner_card_corrected_390");
  ok(await noHScroll(pg), "390: no horizontal overflow");
  await ctx.close();
}
for (const mode of ["coastal", "apex", "lowpower"]) {
  const v = await openHole9(mode, mode === "coastal" ? "hole9_after_par3_390" : `hole9_after_par3_${mode}_390`);
  ok(v.label === "Hole 9, par 3", `AFTER (${mode}): hole 9 header reads par 3 (${v.label})`);
  ok(/Par 3 · 170/.test(v.head), `AFTER (${mode}): 'Par 3 · 170' (${v.head})`);
  ok(/Hole 9\s*Par 3 · SI 16/.test(v.mid), `AFTER (${mode}): score entry reads 'Par 3 · SI 16' (${v.mid})`);
  ok(v.fw === 0, `AFTER (${mode}): no fairway control on the par 3`);
  ok(await noHScroll(v.pg), `AFTER (${mode}): no horizontal overflow`);
  await v.ctx.close();
}
// Sheet in the other appearances + desktop + small phone.
for (const [w, h, mode, name] of [[390, 844, "apex", "correction_sheet_daylight_390"], [390, 844, "lowpower", "correction_sheet_battery_390"], [1280, 860, "coastal", "correction_sheet_1280"], [320, 640, "coastal", "correction_sheet_320"]]) {
  const ctx = await newCtx(w, h, { acc: DACC, admin: true, mode });
  const pg = await ctx.newPage();
  await openSheet(pg);
  // After the correction the Review button is gone; show the sheet only where par is still in doubt. Use the audit
  // line instead for these appearances.
  const chk = pg.locator('[data-testid="course-card-check"]').first();
  ok(/Card corrected · hole 9/.test((await chk.textContent().catch(() => "")) || ""), `${name}: corrected state rendered`);
  await chk.scrollIntoViewIfNeeded().catch(() => {});
  ok(await noHScroll(pg), `${name}: no horizontal overflow`);
  await shot(pg, name.replace("correction_sheet", "commissioner_card_corrected"));
  await ctx.close();
}
await browser.close();
await mf.dispose(); server.close();
try { rmSync(PERSIST, { recursive: true, force: true }); } catch {}
try { unlinkSync(OLD); } catch {}
console.log(`\n${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
