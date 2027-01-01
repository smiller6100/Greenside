// P12E — scoring, history and statistics integrity on the real running app (miniflare Worker + built dist).
//   npx vite build && npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node ux/p12e_integrity_app_test.mjs        (P12E_PORT, default 8996; P12E_DIST to point at another build)
// 1  Correcting the TEE of an everyday round after it was played, from the golfer's OTHER device (no coordinator
//    token there): History -> pencil -> Course and tee -> Save tee. The score stays, the to-par, the net board, greens
//    in regulation and the Stats averages are worked out again from the corrected card; the first device follows on its
//    next sync; opening the live round does not undo it; another golfer is offered nothing; restore brings the round
//    back to the card as played.
// 2  Correcting the COURSE through the shared course picker; a course whose layout is not the holes played is refused
//    with a plain reason and nothing changes.
// 3  No clipped chart value or statistics label: Stats, History (list + scorecard review), My Bag and Profile at
//    390 px, 390 px with larger text and 1280 px, with long names and three-digit values (ux/_p12e_clip.mjs).
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { evidenceDir } from "./evidence_dir.mjs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { blockProduction } from "./p12_netguard.mjs";
import { clipProbe, largeText } from "./_p12e_clip.mjs";
import { seedRounds, course as W18 } from "./stats9_seed.mjs";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
process.on("unhandledRejection", (e) => { FAIL++; console.log("  FAIL: unhandled", String(e).slice(0, 300)); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 12000) => { const t0 = Date.now(); for (;;) { let v = null; try { v = await fn(); } catch { v = null; } if (v || Date.now() - t0 > ms) return v; await sleep(150); } };
const ROOT = process.cwd(), DIST = process.env.P12E_DIST || join(ROOT, "dist"), PORT = await freePort(process.env.P12E_PORT), DO = (c) => ({ className: c, useSQLite: true });
const ONLY = process.env.P12E_ONLY || "";   // "clip" runs part 3 alone (used to show the defects on an older build)
const SHOTS = evidenceDir(ROOT, "p12", "final"); const SHOT = process.env.SHOTS !== "0" && !process.env.P12E_DIST; if (SHOT) mkdirSync(SHOTS, { recursive: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
console.log("P12E scoring / history / statistics integrity (running app)");

// ---- cards ----
const PW = [4, 4, 3, 5, 4, 3, 4, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4];     // White: par 72
const PR = [4, 5, 3, 5, 4, 3, 4, 5, 4, 4, 3, 4, 5, 4, 5, 3, 5, 4];     // Red:   par 74
const white = PW.map((par, i) => ({ num: i + 1, par, si: i + 1, yards: par === 3 ? 165 : par === 5 ? 520 : 390 }));
const red = PR.map((par, i) => ({ num: i + 1, par, si: 18 - i, yards: par === 3 ? 120 : par === 5 ? 430 : 310 }));
const tees = [{ name: "White", total: white.reduce((s, h) => s + h.yards, 0), holes: white, rating: 71.2, slope: 128 }, { name: "Red", total: red.reduce((s, h) => s + h.yards, 0), holes: red, rating: 69.4, slope: 119 }];
// The picker's catalog (read side only, as in ux/hist_entry_app_test.mjs; the correction itself is the real Worker).
const PC = [5, 4, 3, 5, 4, 3, 4, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4];     // Cedar Run: par 73
const CEDAR = { id: "cedar1", name: "Cedar Run Golf Course", where: "Hartland, WI", lat: 43.2, lng: -88.3, holes: PC.map((par, i) => ({ num: i + 1, par, si: ((i + 5) % 18) + 1 })),
  tees: [{ name: "Blue", rating: 72.5, slope: 131, holes: PC.map((_, i) => ({ num: i + 1, yards: 400 })) }], defaultTee: "Blue" };
const NINE = { id: "nine1", name: "Pine Nine", where: "Hartland, WI", lat: 43.1, lng: -88.3, holes: Array.from({ length: 9 }, (_, i) => ({ num: i + 1, par: [4, 3, 5, 4, 4, 3, 5, 4, 4][i], si: i + 1 })),
  tees: [{ name: "White", rating: 35.0, slope: 118, holes: Array.from({ length: 9 }, (_, i) => ({ num: i + 1, yards: 300 })) }], defaultTee: "White" };
const CATALOG = { cedar1: CEDAR, nine1: NINE };

const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
  if (u.pathname === "/api/courses/search") { const q = (u.searchParams.get("q") || "").toLowerCase(); res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ courses: Object.values(CATALOG).filter((c) => c.name.toLowerCase().includes(q)).map((c) => ({ id: c.id, name: c.name, where: c.where, lat: c.lat, lng: c.lng })) })); return; }
  const cm = u.pathname.match(/^\/api\/courses\/([a-z0-9]+)$/); if (cm && CATALOG[cm[1]]) { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(CATALOG[cm[1]])); return; }
  if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: { ...req.headers, "cf-connecting-ip": "203.0.113.71" }, body: req.method === "GET" || req.method === "HEAD" ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; }
  let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
  res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => { wss.handleUpgrade(req, socket, head, async (client) => { const early = []; let mws = null; const onC = (d) => { const s = typeof d === "string" ? d : d.toString(); if (mws) { try { mws.send(s); } catch { /* */ } } else early.push(s); }; client.on("message", onC);
  try { const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": "203.0.113.9" } }); mws = r.webSocket; if (!mws) { client.close(); return; } mws.accept(); mws.addEventListener("message", (e) => { try { client.send(e.data); } catch { /* */ } }); mws.addEventListener("close", () => { try { client.close(); } catch { /* */ } }); for (const s of early.splice(0)) { try { mws.send(s); } catch { /* */ } } client.on("close", () => { try { mws.close(); } catch { /* */ } }); } catch { try { client.close(); } catch { /* */ } } }); });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status }; } };
let ipn = 60; const fip = () => `198.51.100.${(++ipn) % 250 + 1}`;
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
const post = async (p, a, b) => J(await mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": fip(), ...auth(a) }, body: JSON.stringify(b || {}) }));
const get = async (p, a, h = {}) => J(await mf.dispatchFetch(base + p, { headers: { "cf-connecting-ip": fip(), ...auth(a), ...h } }));
const signup = async (username, name) => { const d = await post("/api/account/signup", null, { username, password: "secret123", name }); return { id: d.accountId, secret: d.secret, name, username }; };

const browser = await chromium.launch();
const TRACKED = [];
async function device(w, h, { acc = null, seed = null, extra = null } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|services\.arcgis/, (r) => r.abort());
  const net = await blockProduction(ctx); TRACKED.push(net);
  await ctx.route(/\/api\/holemap/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"available":false}' }));
  await ctx.route(/\/api\/weather/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"ok":false}' }));
  await ctx.addInitScript(([a, rs, ex]) => { try { if (sessionStorage.getItem("__p12e")) return; sessionStorage.setItem("__p12e", "1"); if (a) localStorage.setItem("gs:account", JSON.stringify(a)); if (rs) localStorage.setItem("gs:rounds", JSON.stringify(rs)); for (const [k, v] of Object.entries(ex || {})) localStorage.setItem(k, v); } catch { /* */ } }, [acc, seed, extra]);
  const pg = await ctx.newPage(); pg.setDefaultTimeout(9000); const errs = []; pg.on("pageerror", (e) => errs.push(String(e)));
  return { ctx, pg, errs };
}
const openHist = async (pg) => { await pg.goto(`${base}/#/history`, { waitUntil: "load" }); await pg.reload({ waitUntil: "load" }); await pg.locator(".hist-card, .hist-empty").first().waitFor({ timeout: 10000 }).catch(() => {}); await sleep(900); };
const card = (pg, name) => pg.locator(".hist-card", { hasText: name }).first();
const rowScore = async (pg, name) => ((await card(pg, name).locator(".hist-score").textContent().catch(() => "")) || "").replace(/\s+/g, "");
const shot = async (pg, name, full = false) => { if (SHOT) await pg.screenshot({ path: join(SHOTS, name), fullPage: full }); };
const statText = async (pg) => { await pg.goto(`${base}/#/stats`, { waitUntil: "load" }); await pg.reload({ waitUntil: "load" }); await pg.locator(".st-sample b").first().waitFor({ timeout: 12000 }).catch(() => {}); await sleep(500);
  return pg.evaluate(() => ({ tiles: [...document.querySelectorAll(".st-tile")].map((t) => t.textContent.replace(/\s+/g, " ").trim()), bars: [...document.querySelectorAll(".st-bar")].map((t) => t.textContent.replace(/\s+/g, " ").trim()), sample: (document.querySelector(".st-sample") || {}).textContent || "" })); };

if (ONLY !== "clip") {
  // ================= 1. tee correction from the golfer's other device =================
  const A = await signup("p12eann", "Ann Rivera"), Z = await signup("p12ezed", "Zed Other");
  const R = await post("/api/round", A, { name: "Pine Hollow · Sat · Casual", courseName: "Pine Hollow", courseId: null, course: white, tees, teeName: "White", defaultTee: "White", rating: 71.2, slope: 128,
    handicapMode: "perHole", formats: { net: true, gross: true }, players: [{ id: "p1", name: "Ann Rivera", hcp: 9 }, { id: "p2", name: "Bo Lind", hcp: 18 }] });
  const code = R.code; ok(typeof code === "string" && !!R.adminToken, "an everyday round is started by the signed-in golfer");
  { const r = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } }); const ws = r.webSocket; ws.accept(); const got = []; ws.addEventListener("message", (e) => got.push(e.data));
    ws.send(JSON.stringify({ type: "identify", pid: "p1", token: R.adminToken, rid: 1 })); await until(() => got.some((m) => String(m).includes('"identified"')));
    for (let h = 1; h <= 18; h++) { ws.send(JSON.stringify({ type: "score", playerId: "p1", hole: h, strokes: 5 })); ws.send(JSON.stringify({ type: "score", playerId: "p2", hole: h, strokes: 6 })); }
    await until(async () => Object.keys((await get(`/api/round/${code}`)).scores?.p2 || {}).length === 18);
    for (let h = 1; h <= 18; h++) ws.send(JSON.stringify({ type: "stat", playerId: "p1", hole: h, key: "putts", val: 2 }));
    ok(await until(async () => Object.keys((await get(`/api/round/${code}`)).stats?.p1 || {}).length === 18), "the round is scored: 5 on every hole with 2 putts (90), partner 6s"); ws.close(); }

  // Device 1: the phone that started the round (has the coordinator token). Finish the round through the UI.
  const D1 = await device(390, 844, { acc: A, extra: { [`gs:me:${code}`]: "p1", [`gs:claimed:${code}`]: "1", [`gs:creator:${code}`]: "1", [`gs:admin:${code}`]: R.adminToken } });
  await D1.pg.goto(`${base}/#/r/${code}`, { waitUntil: "load" });
  ok(await until(() => D1.pg.evaluate((c) => { const r = JSON.parse(localStorage.getItem("gs:rounds") || "[]").find((x) => x.code === c); return !!r && Object.keys(r.scores?.p1 || {}).length === 18; }, code)), "device 1 holds the round in its history");
  const rec1 = await D1.pg.evaluate((c) => JSON.parse(localStorage.getItem("gs:rounds") || "[]").find((x) => x.code === c), code);
  ok(rec1.teeName === "White" && rec1.rating === 71.2 && rec1.slope === 128 && rec1.played && rec1.played.games !== undefined && rec1.handicapMode === "perHole" && rec1.players[0].hcp === 9 && rec1.course.length === 18,
    "the history record carries the round as played: card, tee, rating / slope, handicaps and game settings");
  await D1.pg.locator("button[aria-label='Leave round']").click(); await sleep(300);
  await D1.pg.locator(".sheet .dangerbtn", { hasText: "End round" }).click();
  ok(await until(async () => ((await get("/api/account/me", A)).rounds || []).some((r) => r.code === code && r.endedAt > 0), 30000), "the finished round reaches the account");
  await openHist(D1.pg);
  ok((await rowScore(D1.pg, "Pine Hollow")) === "90+18", `device 1 History: 90 +18 on the White tees (${await rowScore(D1.pg, "Pine Hollow")})`);

  // Device 2: the same golfer's other device. No coordinator token here.
  const D2 = await device(390, 844, { acc: A });
  await openHist(D2.pg);
  ok((await rowScore(D2.pg, "Pine Hollow")) === "90+18", `device 2 History shows the same round (${await rowScore(D2.pg, "Pine Hollow")})`);
  ok((await D2.pg.locator(".hist-card").count()) === 1, "one record of the round on the second device (no duplicate)");
  const sBefore = await statText(D2.pg);
  ok(sBefore.tiles.some((t) => t.startsWith("+18")) && sBefore.bars.some((b) => /Greens in regulation\s*22%\s*4 of 18/.test(b)), `Stats before: +18 and greens in regulation 4 of 18 (${JSON.stringify(sBefore).slice(0, 260)})`);
  await openHist(D2.pg);
  await card(D2.pg, "Pine Hollow").locator("button[aria-label^='Edit']").click();
  const sheet = D2.pg.locator("[data-testid='hist-edit']");
  await sheet.locator("[data-testid='hist-fix-cur']").waitFor({ timeout: 8000 });
  ok(((await sheet.locator("[data-testid='hist-fix-cur']").textContent()) || "") === "Pine Hollow \u00b7 White tees \u00b7 par 72", `the sheet states the course and tee on record (${await sheet.locator("[data-testid='hist-fix-cur']").textContent()})`);
  ok(await sheet.locator("[data-testid='hist-fix-save']").isDisabled(), "Save tee is disabled until a different tee is chosen");
  ok((await sheet.locator("button[aria-label='Close']").count()) === 1, "the sheet has a visible Close");
  const small = await sheet.evaluate((el) => [...el.querySelectorAll("button, select, input")].filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && (r.height < 43.5 || r.width < 43.5); }).map((b) => (b.getAttribute("aria-label") || b.textContent || b.tagName).trim().slice(0, 30)));
  ok(small.length === 0, `every control in the sheet is at least 44 px (${small.join(" | ")})`);
  await sheet.locator("[data-testid='hist-fix-tee']").selectOption("Red");
  await shot(D2.pg, "e_history_tee_correction_390.png");
  await sheet.locator("[data-testid='hist-fix-save']").click();
  ok(await until(async () => (await rowScore(D2.pg, "Pine Hollow")) === "90+16"), `after Save tee the row reads 90 +16 (par 74) (${await rowScore(D2.pg, "Pine Hollow")})`);
  ok((await sheet.count()) === 0, "the sheet closes after the save");
  ok(/Tee changed to Red/.test((await D2.pg.locator("body").innerText())), "a plain confirmation is shown");
  const srv = await get(`/api/round/${code}`);
  ok(srv.teeName === "Red" && JSON.stringify(srv.course) === JSON.stringify(red) && srv.rating === 69.4 && Object.values(srv.scores.p1).every((v) => v === 5), "server: the round's card is the Red tee's card; the scores are untouched");
  const aud = await get(`/api/round/${code}/card-correction`, A);
  ok(aud.audit.length === 1 && aud.audit[0].by === "account:" + A.id && aud.audit[0].from.teeName === "White" && aud.audit[0].to.teeName === "Red" && aud.asPlayed.par === 72, "server: the correction is audited (who, from, to) and the card as played is kept");
  // the scorecard review on device 2: tee named, corrected marker, net board recalculated (9 strokes; net to par 90-9-74)
  await card(D2.pg, "Pine Hollow").locator(".hist-open").click(); await D2.pg.locator(".rd-board").waitFor();
  const dtl = await D2.pg.locator(".panel").innerText();
  ok(/Red tees/.test(dtl) && /course or tee corrected/.test(dtl), "the review names the Red tees and says the round was corrected");
  ok(/90\s*\(net \+7\)/.test((await D2.pg.locator(".rd-brow.me").innerText()).replace(/\s+/g, " ")), `the net board is recalculated: 90 (net +7) (${(await D2.pg.locator(".rd-brow.me").innerText()).replace(/\s+/g, " ")})`);
  await shot(D2.pg, "e_history_corrected_review_390.png", true);
  const sAfter = await statText(D2.pg);
  ok(sAfter.tiles.some((t) => t.startsWith("+16")) && sAfter.bars.some((b) => /Greens in regulation\s*33%\s*6 of 18/.test(b)), `Stats recalculated: +16 and greens in regulation 6 of 18 (${JSON.stringify(sAfter).slice(0, 260)})`);
  ok(await until(async () => ((await get("/api/account/me", A)).rounds || []).filter((r) => r.code === code).length === 1 && (await get("/api/account/me", A)).rounds.find((r) => r.code === code).teeName === "Red"), "the account holds one record of the round, on the Red tees");

  // Device 1 follows on its next sync, and opening the live round does not undo the correction.
  await openHist(D1.pg);
  ok(await until(async () => (await rowScore(D1.pg, "Pine Hollow")) === "90+16"), `device 1 follows: 90 +16 (${await rowScore(D1.pg, "Pine Hollow")})`);
  // Opening the live round (History -> the round -> Open live view) rebuilds the device's record from the round's card.
  await openHist(D2.pg);
  const sv0 = await D2.pg.evaluate((c) => JSON.parse(localStorage.getItem("gs:rounds") || "[]").find((x) => x.code === c).savedAt, code);
  await card(D2.pg, "Pine Hollow").locator(".hist-open").click(); await D2.pg.locator(".hist-detail-acts button", { hasText: "Open live view" }).click();
  ok(await until(() => D2.pg.evaluate(([c, t]) => { const r = JSON.parse(localStorage.getItem("gs:rounds") || "[]").find((x) => x.code === c); return r.savedAt > t && r.me === "p1" && r.teeName === "Red" && r.course[1].par === 5 && r.endedAt > 0 && !!r.cardFix; }, [code, sv0])), "the live round rebuilds the record from the corrected card (same golfer, Red tees, still finished, marked corrected)");
  await openHist(D2.pg);
  ok((await rowScore(D2.pg, "Pine Hollow")) === "90+16" && (await D2.pg.locator(".hist-card").count()) === 1, "after opening the live round the history is still corrected, still one record");

  // Another golfer who holds a copy of the round is offered nothing.
  const D3 = await device(390, 844, { acc: Z, seed: [{ ...rec1, me: "p2", acct: Z.id, endedAt: Date.now() - 1000, savedAt: Date.now() - 1000 }] });
  await D3.pg.goto(`${base}/#/history`, { waitUntil: "load" }); await D3.pg.locator(".hist-card").first().waitFor();
  await card(D3.pg, "Pine Hollow").locator("button[aria-label^='Edit']").click();
  await D3.pg.locator("[data-testid='hist-fix-na']").waitFor({ timeout: 8000 });
  ok(/golfer who started this round/.test(await D3.pg.locator("[data-testid='hist-fix-na']").innerText()) && (await D3.pg.locator("[data-testid='hist-fix-save'], [data-testid='hist-fix-course'], [data-testid='hist-fix-revert']").count()) === 0, "another golfer in the round is told who can change it and is offered no control");
  ok((await post(`/api/round/${code}/card-correction`, Z, { tee: "White" })).s === 403 && (await get(`/api/round/${code}`)).teeName === "Red", "and the server refuses that golfer directly");
  await D3.ctx.close();

  // ================= 2. course correction through the shared picker (device 1) =================
  const editOn = async (pg) => { await card(pg, pgName).locator("button[aria-label^='Edit']").click(); await pg.locator("[data-testid='hist-fix-cur']").waitFor({ timeout: 8000 }); };
  let pgName = "Pine Hollow";
  const pickCourse = async (pg, name) => { await pg.locator("[data-testid='hist-fix-course']").click(); await pg.locator(".cp-sheet .ag-search input").fill(name); await pg.locator(".ag-row", { hasText: name }).first().click(); await pg.locator(".cp-foot .ag-done").waitFor(); await sleep(300); await pg.locator(".cp-foot .ag-done").click(); };
  await editOn(D1.pg);
  ok(/First recorded as Pine Hollow \u00b7 White tees \u00b7 par 72/.test(await D1.pg.locator("[data-testid='hist-fix-orig']").innerText()), "the sheet says what the round was first recorded as");
  await pickCourse(D1.pg, "Pine Nine");
  await D1.pg.locator(".hist-fix-err").waitFor({ timeout: 8000 });
  ok(/different number of holes/.test(await D1.pg.locator(".hist-fix-err").innerText()) && (await get(`/api/round/${code}`)).courseName === "Pine Hollow", "a 9-hole course is refused for an 18-hole round with a plain reason; nothing changes");
  await pickCourse(D1.pg, "Cedar Run");
  pgName = "Cedar Run";
  ok(await until(async () => (await rowScore(D1.pg, "Cedar Run Golf Course")) === "90+17"), `the round moves to Cedar Run: 90 +17 (par 73) (${await rowScore(D1.pg, "Cedar Run Golf Course")})`);
  const srv2 = await get(`/api/round/${code}`);
  ok(srv2.courseName === "Cedar Run Golf Course" && srv2.courseId === "cedar1" && srv2.teeName === "Blue" && srv2.course.reduce((s, h) => s + h.par, 0) === 73 && srv2.course[0].yards === 400 && Object.values(srv2.scores.p2).every((v) => v === 6), "server: course, catalog id, tee and card replaced; every player's scores kept");
  await openHist(D2.pg);
  ok(await until(async () => (await rowScore(D2.pg, "Cedar Run Golf Course")) === "90+17") && (await D2.pg.locator(".hist-card").count()) === 1, "device 2 follows the course change (one record)");
  // restore the card as played
  await editOn(D1.pg);
  await D1.pg.locator("[data-testid='hist-fix-revert']").click();
  pgName = "Pine Hollow";
  ok(await until(async () => (await rowScore(D1.pg, "Pine Hollow")) === "90+18"), `restore brings back Pine Hollow, White tees: 90 +18 (${await rowScore(D1.pg, "Pine Hollow")})`);
  const srv3 = await get(`/api/round/${code}`);
  ok(JSON.stringify(srv3.course) === JSON.stringify(white) && srv3.teeName === "White" && srv3.rating === 71.2 && srv3.cardFix === undefined && (await get(`/api/round/${code}/card-correction`, A)).audit.length === 3, "server: the card as played is restored exactly; all three changes remain in the audit");
  ok(D1.errs.length === 0 && D2.errs.length === 0, `no page errors (${[...D1.errs, ...D2.errs].join(" | ").slice(0, 200)})`);
  await D1.ctx.close(); await D2.ctx.close();
}

// ================= 3. no clipped chart value or statistics label =================
{
  const DAY = 86400000; const LONG = "The Royal and Ancient Northern Highlands Championship Links at Cedar Run";
  const WHO = "Maximilian Featherstonehaugh-Cholmondeley";
  const mk = (code, add, ago) => ({ code, me: "p1", name: LONG, courseName: LONG, course: W18, players: [{ id: "p1", name: WHO, hcp: 36 }], scores: { p1: Object.fromEntries(W18.map((h) => [h.num, h.par + add])) }, stats: { p1: {} }, formats: { net: true, gross: true }, handicapMode: "perHole",
    source: "casual", env: "prod", eventId: "-", teamMode: null, endedAt: Date.now() - ago, savedAt: Date.now() - ago });
  // three-digit gross (126) and, as the LATEST round, a three-digit to-par (+108, gross 180): the chart's top value
  const rounds = [...seedRounds(), mk("LONG1", 3, 2 * DAY), mk("LONG2", 6, 3600000)];
  const bag = [["Driver", "driver", 285, 310], ["3 wood with a very long custom name", "wood", 245, 262], ["7 iron", "iron", 165, 172], ["Pitching wedge", "wedge", 120, 124], ["Putter", "putter", null, null]].map(([name, type, carry, total], i) => ({ id: "c" + i, name, type, carry, total, brand: "Northern Highlands Clubworks", model: "Tour Preferred Extra Long Model Name", loft: type === "wedge" ? 46 : null, order: i, updatedAt: 1 }));
  // five of each from a marked ball, marked signed out on this phone (P16-B: a shot whose owner or start is not known counts for no one)
  const shots = Object.fromEntries([1, 2, 3, 4, 5].map((h) => [h, ["Driver", "3 wood with a very long custom name", "7 iron"].map((club, i) => ({ club, lat: 1, lng: 1, recordedAt: Date.now() - 100000 + h * 100 + i, fixTs: 1, dist: [285, 245, 165][i], acc: 5, acc0: 5, from: "shot" }))]));
  const extra = { "gs:bag": JSON.stringify(bag), "gs:shots:S9A:guest": JSON.stringify(shots) };
  for (const [w, h, f, tag] of [[390, 844, 1, "390"], [390, 844, 1.3, "390 larger text"], [1280, 800, 1, "1280"]]) {
    const D = await device(w, h, { seed: rounds, extra });
    const probe = async (label) => { if (f !== 1) { await D.pg.evaluate(largeText, f); await sleep(250); } const res = await D.pg.evaluate(clipProbe, "#root");
      ok(res.length === 0, `${tag}: ${label}: no clipped label (${res.length}: ${res.slice(0, 4).map((r) => `${r.kind} ${r.el} by ${JSON.stringify(r.by)}`).join("; ")})`);
      ok(await D.pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${tag}: ${label}: no horizontal overflow`); };
    const go = async (hash, wait) => { await D.pg.goto(`${base}/${hash}`, { waitUntil: "load" }); await D.pg.reload({ waitUntil: "load" }); await D.pg.locator(wait).first().waitFor({ timeout: 12000 }); await sleep(700); };
    // Stats
    await go("#/stats", ".st-spark");
    const st = await D.pg.evaluate(() => { const svg = document.querySelector(".st-spark").getBoundingClientRect(); const txt = [...document.querySelectorAll(".st-spark text")].map((t) => ({ s: t.textContent, r: t.getBoundingClientRect() }));
      const dots = [...document.querySelectorAll(".st-spark .st-spark-dot")].map((d) => d.getBoundingClientRect()); const last = txt[txt.length - 1], ld = dots[dots.length - 1];
      const hit = (a, b) => !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
      return { labels: txt.map((t) => t.s), inside: txt.every((t) => t.r.left >= svg.left && t.r.right <= svg.right && t.r.top >= svg.top && t.r.bottom <= svg.bottom), lastHitsDot: hit(last.r, ld), last: last.s,
        clubs: [...document.querySelectorAll(".st-club")].map((c) => ({ n: c.querySelector(".st-club-n").textContent, v: c.querySelector(".st-club-v").firstChild.textContent, lines: Math.round(c.querySelector(".st-club-n").getBoundingClientRect().height / parseFloat(getComputedStyle(c.querySelector(".st-club-n")).lineHeight || "18")) })),
        tiles: [...document.querySelectorAll(".st-tile b")].map((b) => b.textContent) }; });
    ok(st.labels.includes("+108") && st.last === "+108" && st.inside, `${tag}: Stats chart: the three-digit top value and the latest value (+108) are inside the chart (${JSON.stringify(st.labels)})`);
    ok(st.lastHitsDot === false, `${tag}: Stats chart: the latest value does not sit on its own point`);
    ok(st.clubs.length === 3 && st.clubs[0].v === "285" && st.clubs[1].n === "3 wood with a very long custom name" && st.clubs[1].lines <= 2, `${tag}: Stats club distances: three-digit values shown, the long club name on at most two lines (${JSON.stringify(st.clubs)})`);
    await probe("Stats");
    if (w === 390 && f === 1) await shot(D.pg, "e_stats_labels_390.png", true); if (w === 1280) await shot(D.pg, "e_stats_labels_1280.png", true); if (f !== 1) await shot(D.pg, "e_stats_labels_390_larger_text.png", true);
    // the filter labels are readable (the selected option's text fits its control)
    const sel = await D.pg.evaluate(() => [...document.querySelectorAll(".st-fsel select")].map((s) => { const cs = getComputedStyle(s); const c = document.createElement("canvas").getContext("2d"); c.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; const need = c.measureText(s.options[s.selectedIndex].text).width; const room = s.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight); return { t: s.options[s.selectedIndex].text, need: Math.round(need), room: Math.round(room) }; }));
    ok(sel.length === 3 && sel.every((x) => x.need <= x.room), `${tag}: Stats filters: each selected label fits its control (${JSON.stringify(sel)})`);
    // History list + scorecard review of the long-named, three-digit round
    await go("#/history", ".hist-card");
    const hn = await D.pg.evaluate(() => { const e = document.querySelector(".hist-card .hist-name"); return { t: e.textContent, cut: e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1, score: document.querySelector(".hist-card .hist-score").textContent }; });
    ok(hn.t === LONG && !hn.cut && hn.score === "180+108", `${tag}: History: the long course name is shown in full with 180 +108 (${JSON.stringify(hn).slice(0, 160)})`);
    await probe("History list");
    if (w === 390 && f === 1) await shot(D.pg, "e_history_labels_390.png", true); if (w === 1280) await shot(D.pg, "e_history_labels_1280.png");
    await D.pg.locator(".hist-card .hist-open").first().click(); await D.pg.locator(".rd-board").waitFor(); await sleep(300);
    ok(/180/.test(await D.pg.locator(".rd-brow").first().innerText()), `${tag}: History review shows the three-digit total`);
    await probe("History review");
    // the scorecard grid's own name column is narrow by design: the full name is one tap away, unclipped
    await D.pg.locator(".scard-nm").first().click();
    const rv = await D.pg.evaluate(() => { const e = document.querySelector(".scard-reveal-nm"); return e ? { t: e.textContent, cut: e.scrollWidth > e.clientWidth + 1, vis: e.getBoundingClientRect().width > 0 } : null; });
    ok(!!rv && rv.t === WHO + " (you)" && rv.vis && !rv.cut, `${tag}: History review: tapping the name column shows the full golfer name unclipped (${JSON.stringify(rv)})`);
    // My Bag
    await go("#/bag", ".bagrow");
    const bg = await D.pg.evaluate(() => [...document.querySelectorAll(".bagrow")].map((r) => ({ n: r.querySelector(".bagrow-nm").textContent, d: (r.querySelector(".bagrow-d b") || {}).textContent || "", cut: [...r.querySelectorAll(".bagrow-nm, .bagrow-meta")].some((e) => e.scrollWidth > e.clientWidth + 1) })));
    ok(bg.length === 5 && bg[1].n === "3 wood with a very long custom name" && bg[0].d === "285" && bg.every((b) => !b.cut), `${tag}: My Bag: names and details in full, three-digit carry shown (${JSON.stringify(bg).slice(0, 220)})`);
    await probe("My Bag");
    if (w === 390 && f === 1) await shot(D.pg, "e_bag_labels_390.png", true); if (w === 1280) await shot(D.pg, "e_bag_labels_1280.png");
    // Profile (handicap estimate)
    await go("#/profile", ".pf-signedin, .frame");
    await probe("Profile");
    ok(D.errs.length === 0, `${tag}: no page errors (${D.errs.join(" | ").slice(0, 200)})`);
    await D.ctx.close();
  }
}
ok(TRACKED.every((n) => n.attempts().length === 0), "the production site was never contacted");
await browser.close(); server.close(); await mf.dispose();
console.log(`\nP12E integrity (running app): ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
