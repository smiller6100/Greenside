// FINAL 2 — tee categories on the real running app (built SPA + REAL miniflare Worker and catalog).
//   npx vite build && npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node ux/final2_teecat_app_test.mjs        (F2TC_PORT, default 8979)
// The catalog holds a course whose White tee prints a WOMEN'S row (hole 1 par 5, stroke index 15 instead of 1; hole 3
// stroke index 1 instead of 15) and a women's rating; its Blue tee prints one row.
//   A  Everyday Home -> Round: two golfers on the same tee, different categories, the same handicap. On hole 1 the
//      golfer on the tee's own row receives a stroke and the golfer on the women's row does not; on hole 3 it is the
//      other way round. The same gross scores give different net results and to-par.
//   B  Nothing is asked on a tee whose card prints one row.
//   C  History: one golfer's category corrected on its own (the other golfer and the round's card are untouched).
//   D  The shared course picker (historical import; the same sheet leagues, tournaments and Ryder Cups use) offers
//      the category only on the tee that prints one, and the round is stored on that row.
// Competition formats (outing, league, tournament, Ryder Cup) are covered against the real Worker in
// worker/final2_teecat_test.mjs; they take the category from the same picker control exercised in D.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { evidenceDir } from "./evidence_dir.mjs";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { blockProduction } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
process.on("unhandledRejection", (e) => { FAIL++; console.log("  FAIL: unhandled", String(e).slice(0, 300)); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 12000) => { const t0 = Date.now(); for (;;) { let v = null; try { v = await fn(); } catch { v = null; } if (v || Date.now() - t0 > ms) return v; await sleep(150); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.F2TC_PORT), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "p12", "final"); const SHOT = process.env.SHOTS !== "0"; if (SHOT) mkdirSync(SHOTS, { recursive: true });
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" }, outboundService: () => new Response("no network in test", { status: 599 }),
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
console.log("FINAL 2 tee categories (running app)");

const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4], SI = PARS.map((_, i) => ((i * 7) % 18) + 1); // hole 1 SI 1, hole 3 SI 15
const rows = (yf) => PARS.map((par, i) => ({ num: i + 1, par, si: SI[i], yards: Math.round(par * yf) }));
const WHITE = { name: "White", total: rows(92).reduce((s, h) => s + h.yards, 0), rating: 70.1, slope: 124, ratings: { M: { rating: 70.1, slope: 124 }, F: { rating: 75.3, slope: 131 } },
  holes: rows(92).map((h, i) => (i === 0 ? { ...h, byCat: { F: { par: 5, si: 15 } } } : i === 2 ? { ...h, byCat: { F: { si: 1 } } } : h)) };
const BLUE = { name: "Blue", total: rows(100).reduce((s, h) => s + h.yards, 0), rating: 72.4, slope: 130, holes: rows(100) };
const cns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = cns.get(cns.idFromName("global"));
const REC = await (await CAT.fetch("https://do/upsert", { method: "POST", body: JSON.stringify({ name: "Category Glen Golf Club", where: "Glen, ON", holes: BLUE.holes, tees: [BLUE, WHITE], defaultTee: "Blue", source: "provider", coordSrc: "provider", lat: 45.5, lng: -75.5 }) })).json();

const created = [];
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
  if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const body = Buffer.concat(c);
    if (u.pathname === "/api/round" && req.method === "POST") { try { created.push(JSON.parse(body.toString())); } catch { /* */ } }
    const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: { ...req.headers, "cf-connecting-ip": "203.0.113.71" }, body: req.method === "GET" || req.method === "HEAD" ? undefined : body });
    res.statusCode = r.status; res.setHeader("content-type", r.headers.get("content-type") || "application/json"); res.end(Buffer.from(await r.arrayBuffer())); return; }
  let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
  res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => { wss.handleUpgrade(req, socket, head, async (client) => { const early = []; let mws = null; const onC = (d) => { const s = typeof d === "string" ? d : d.toString(); if (mws) { try { mws.send(s); } catch { /* */ } } else early.push(s); }; client.on("message", onC);
  try { const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": "203.0.113.9" } }); mws = r.webSocket; if (!mws) { client.close(); return; } mws.accept(); mws.addEventListener("message", (e) => { try { client.send(e.data); } catch { /* */ } }); mws.addEventListener("close", () => { try { client.close(); } catch { /* */ } }); for (const s of early) mws.send(s); client.on("close", () => { try { mws.close(); } catch { /* */ } }); } catch { try { client.close(); } catch { /* */ } } }); });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status }; } };
const post = async (p, b) => J(await mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.7" }, body: JSON.stringify(b || {}) }));
const roundOf = async (code) => { const r = await J(await mf.dispatchFetch(`${base}/api/round/${code}`)); return r.state || r; };
const acc = await post("/api/account/signup", { username: "catsam", password: "secret123", name: "Sam" });
const ACCOUNT = { id: acc.accountId, secret: acc.secret, name: "Sam", username: "catsam" };

const browser = await chromium.launch();
const NETS = [];
async function newPage(w = 390, h = 844) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  const net = await blockProduction(ctx); NETS.push(net);
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|services\.arcgis/, (r) => r.abort());
  await ctx.route(/\/api\/holemap/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"available":false}' }));
  await ctx.route(/\/api\/weather/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"ok":false}' }));
  await ctx.addInitScript((a) => { try { if (sessionStorage.getItem("__s")) return; sessionStorage.setItem("__s", "1"); localStorage.clear(); localStorage.setItem("gs:account", JSON.stringify(a)); } catch { /* */ } }, ACCOUNT);
  const pg = await ctx.newPage();
  pg.on("pageerror", (e) => { FAIL++; console.log("  FAIL: page error", String(e).slice(0, 200)); });
  pg.on("dialog", (d) => { FAIL++; console.log("  FAIL: native dialog", d.message().slice(0, 80)); d.dismiss().catch(() => {}); });
  await pg.goto(`${base}/#/`, { waitUntil: "load", timeout: 20000 });
  await pg.locator(".cpi .searchbox input").waitFor({ timeout: 10000 });
  return { ctx, pg };
}
const shot = async (pg, name) => { if (SHOT) await pg.screenshot({ path: join(SHOTS, name), fullPage: false }); };
const homePick = async (pg) => {
  await pg.locator(".cpi .searchbox input").fill("category glen");
  const row = pg.locator(".cpi button.srow", { hasText: "Category Glen" }).first(); await row.waitFor({ timeout: 8000 }); await row.click();
  await pg.locator(".coursecard").waitFor({ timeout: 8000 });
};
const homeTee = async (pg, tee) => {
  if (!(await pg.locator(".cardgrid").count())) await pg.locator("button.addp", { hasText: /Tees and scorecard/ }).click();
  const th = pg.locator("th.cg-rl.tee", { hasText: new RegExp(`^${tee}$`) }).first(); await th.waitFor({ timeout: 5000 }); await th.click();
  await pg.waitForFunction((t) => (document.querySelector(".coursecard .cc-meta")?.textContent || "").includes(t), tee, { timeout: 5000 });
};
const pcard = (pg, name) => pg.locator(".pcard", { has: pg.locator(".pn", { hasText: name }) }).first();
const strokeText = async (pg, name) => (await pcard(pg, name).locator(".ph").first().innerText()).trim();
const holeNo = async (pg) => (await pg.evaluate(() => (document.body.innerText.match(/Hole\s+(\d+)/i) || [])[1] || ""));

// ---------------------------------------------------------------- A / B — everyday round, two golfers, two rows
let CODE = "";
{ const { ctx, pg } = await newPage();
  await homePick(pg);
  ok((await pg.locator(".coursecard .cc-meta").first().innerText()).includes("Blue") && (await pg.locator('[data-testid="self-cat"]').count()) === 0, "B: on the Blue tee (one printed row) no category is asked");
  await homeTee(pg, "White");
  const sc = pg.locator('[data-testid="self-cat"]'); await sc.waitFor({ timeout: 5000 });
  ok((await sc.locator("option").allInnerTexts()).join("|") === "Men|Women" && (await sc.inputValue()) === "", `A: on the White tee the golfer's scorecard row is offered, defaulting to the tee's own row (${(await sc.locator("option").allInnerTexts()).join("|")})`);
  await pg.locator("button.addgolfers").click(); await pg.locator(".ag-search input").fill("Ann"); await pg.locator(".ag-guest").click(); await pg.locator(".ag-done").click();
  const pc = pg.locator('[data-testid="p-cat-0"]'); await pc.waitFor({ timeout: 5000 });
  ok((await pc.inputValue()) === "", "A: an added golfer starts on the tee's own row");
  await pc.selectOption("F");
  const bb = await pc.boundingBox(), sb = await sc.boundingBox();
  ok(bb.height >= 44 && sb.height >= 44, `A: both category controls are at least 44px tall (${Math.round(sb.height)} / ${Math.round(bb.height)})`);
  await pg.locator(".selp").nth(1).locator("input").fill("5");
  await pg.locator("button", { hasText: /^Net$/ }).click();
  await pg.locator("text=Your handicap").first().click(); await pg.locator('input[aria-label="your handicap"]').fill("5");
  await sc.scrollIntoViewIfNeeded(); await shot(pg, "f2_teecat_home_390.png");
  await pg.locator("button.primary", { hasText: /Create round/ }).click();
  await pg.waitForFunction(() => /#\/r\//.test(location.hash), null, { timeout: 10000 });
  CODE = await pg.evaluate(() => location.hash.match(/#\/r\/([A-Za-z0-9]+)/)[1]);
  const sent = created.at(-1);
  ok(sent.teeName === "White" && sent.players[0].cat === "" && sent.players[1].cat === "F" && sent.playerCards === undefined, "A: the app sends each golfer's choice, not a card");
  const st = await roundOf(CODE);
  const c2 = st.playerCards?.p2;
  ok(st.course[0].par === 4 && st.course[0].si === 1 && !st.playerCards?.p1, "A: the round and Sam stay on the White tee's own row (hole 1 par 4, stroke index 1)");
  ok(c2 && c2.tee === "White" && c2.category === "F" && c2.src === "catalog" && c2.rating === 75.3 && c2.slope === 131 && c2.holes[0].par === 5 && c2.holes[0].si === 15 && c2.holes[2].si === 1 && c2.holes[0].yards === 368,
    `A: the Worker resolved Ann's card from the catalog: women's par, stroke index, rating 75.3 / 131, White yardage (${JSON.stringify(c2 || null).slice(0, 160)})`);

  await pg.locator(".oc-nav button", { hasText: /^Hole$/ }).click(); await pcard(pg, "Sam").waitFor({ timeout: 8000 });
  ok((await holeNo(pg)) === "1", "A: scoring opens on hole 1");
  const h1 = [await strokeText(pg, "Sam"), await strokeText(pg, "Ann")];
  ok(h1[0] === "1 stroke" && h1[1] === "no stroke here", `A: hole 1, both handicap 5: Sam (tee row, stroke index 1) gets a stroke, Ann (women's row, stroke index 15) does not (${h1.join(" / ")})`);
  ok((await pcard(pg, "Sam").locator('button[aria-label="4, Sam: tap to log par"]').count()) === 1 && (await pcard(pg, "Ann").locator('button[aria-label="5, Ann: tap to log par"]').count()) === 1, "A: hole 1 is offered as a par 4 to Sam and a par 5 to Ann");
  ok((await pg.locator('[data-testid="own-row-p2"]').innerText()).trim() === "\u00b7 Women: par 5, SI 15" && (await pg.locator('[data-testid="own-row-p1"]').count()) === 0, `A: Ann's card says which row gives her a par 5 and stroke index 15 here; Sam's says nothing extra (${await pg.locator('[data-testid="own-row-p2"]').innerText()})`);
  await shot(pg, "f2_teecat_hole1_strokes_390.png");
  await pcard(pg, "Sam").locator('button[aria-label="set score 5"]').click();
  await pcard(pg, "Ann").locator('button[aria-label="set score 5"]').click();
  ok(await until(async () => { const s = await roundOf(CODE); return s.scores?.p1?.[1] === 5 && s.scores?.p2?.[1] === 5; }), "A: both 5s on hole 1 reach the Worker");
  const tp = [(await pcard(pg, "Sam").locator(".tpar").innerText()).trim(), (await pcard(pg, "Ann").locator(".tpar").innerText()).trim()];
  ok(tp[0] === "+1" && tp[1] === "E", `A: the same 5 is +1 for Sam and level par for Ann (${tp.join(" / ")})`);
  await pg.locator('button[aria-label="Next hole"]').click(); await until(async () => (await holeNo(pg)) === "2");
  await pg.locator('button[aria-label="Next hole"]').click(); ok(await until(async () => (await holeNo(pg)) === "3"), "A: on to hole 3");
  const h3 = [await strokeText(pg, "Sam"), await strokeText(pg, "Ann")];
  ok(h3[0] === "no stroke here" && h3[1] === "1 stroke", `A: hole 3 is the other way round (${h3.join(" / ")})`);
  await shot(pg, "f2_teecat_hole3_strokes_390.png");

  await pg.locator("button", { hasText: /^Scorecard$/ }).click();
  const totals = async (name) => (await pg.locator("tr", { has: pg.locator("th, td", { hasText: new RegExp(`^${name}`) }) }).last().innerText()).replace(/\s+/g, " ").trim();
  await pg.locator("text=Totals in italics").waitFor({ timeout: 8000 });
  const tS = await totals("Sam"), tA = await totals("Ann");
  // Out In Gross Net +/-Par Thru
  ok(/5 – 5 4 \+1 1$/.test(tS), `A: scorecard totals for Sam: gross 5, net 4, +1 (${tS})`);
  ok(/5 – 5 5 E 1$/.test(tA), `A: scorecard totals for Ann: gross 5, net 5, level par on her own par row (${tA})`);
  const own = (await pg.locator('[data-testid="scard-owncards"]').innerText()).trim();
  ok(own === "Ann: Women. Par and handicap strokes for these golfers follow their own row of the card, which can differ from the rows shown above.", `A: under the card, the row Ann is scored on is named; Sam, on the tee's own row, is not listed (${own})`);
  await shot(pg, "f2_teecat_scorecard_390.png");

  // ---- C — History: one golfer's row corrected on its own
  await pg.locator("button[aria-label='Leave round']").click();
  await pg.locator(".sheet .dangerbtn", { hasText: "End round" }).click();
  ok(await until(async () => ((await J(await mf.dispatchFetch(`${base}/api/account/me`, { headers: { "x-account-id": ACCOUNT.id, "x-account-secret": ACCOUNT.secret } }))).rounds || []).some((r) => r.code === CODE && r.endedAt > 0), 30000), "C: the finished round reaches the account");
  const openHist = async () => { await pg.goto(`${base}/#/history`, { waitUntil: "load" }); await pg.reload({ waitUntil: "load" }); await pg.locator(".hist-card").first().waitFor({ timeout: 10000 }); };
  const rowScore = async () => ((await pg.locator(".hist-card").first().locator(".hist-score").textContent()) || "").replace(/\s+/g, "");
  await openHist();
  ok(await until(async () => (await rowScore()) === "5+1"), `C: History shows Sam's 5 as +1 on the tee's own row (${await rowScore()})`);
  await pg.locator(".hist-card").first().locator("button[aria-label^='Edit']").click();
  const sheet = pg.locator("[data-testid='hist-edit']");
  await sheet.locator("[data-testid='hist-fix-players']").waitFor({ timeout: 8000 });
  ok((await sheet.locator("[data-testid='hist-fix-pcat-p1']").inputValue()) === "" && (await sheet.locator("[data-testid='hist-fix-pcat-p2']").inputValue()) === "F", "C: the sheet shows each golfer's row as played (Sam Men, Ann Women)");
  ok(await sheet.locator("[data-testid='hist-fix-psave-p1']").isDisabled(), "C: Save is disabled until a golfer's tee or row is changed");
  ok((await pg.locator("[data-testid='hist-edit'] button[aria-label='Close'], .sheet button[aria-label='Close']").count()) >= 1, "C: the sheet has a visible Close control");
  await sheet.locator("[data-testid='hist-fix-pcat-p1']").selectOption("F");
  const sv = sheet.locator("[data-testid='hist-fix-psave-p1']"); await sv.scrollIntoViewIfNeeded();
  ok((await sv.boundingBox()).height >= 44 && (await sheet.locator("[data-testid='hist-fix-pcat-p1']").boundingBox()).height >= 44, "C: the per-golfer controls are at least 44px tall");
  await shot(pg, "f2_teecat_history_player_390.png");
  await sv.click();
  ok(await until(async () => (await roundOf(CODE)).playerCards?.p1?.category === "F"), "C: the Worker stores Sam's corrected card");
  const st2 = await roundOf(CODE);
  ok(st2.playerCards.p1.holes[0].par === 5 && st2.playerCards.p1.rating === 75.3 && st2.playerCards.p2.category === "F" && st2.course[0].par === 4 && st2.scores.p1[1] === 5 && st2.scores.p2[1] === 5 && st2.teeName === "White",
    "C: only Sam's card changed: Ann's card, the round's card, the tee and every score are as they were");
  // The server has it before the phone has its answer: a reload in that instant would cut the save off half way.
  ok(await until(() => pg.evaluate((c) => { for (const k of Object.keys(localStorage)) { try { const v = JSON.parse(localStorage.getItem(k)); if (Array.isArray(v) && v.some((r) => r && r.code === c && r.playerCards?.p1?.category === "F")) return true; } catch { /* not a list */ } } return false; }, CODE)), "C: the corrected card reaches the phone's own history");
  await openHist();
  ok(await until(async () => (await rowScore()) === "5E"), `C: History now shows Sam's 5 as level par (${await rowScore()})`);
  await ctx.close(); }

// ---------------------------------------------------------------- D — the shared picker sheet (historical import)
{ const { ctx, pg } = await newPage();
  await pg.goto(`${base}/#/import`, { waitUntil: "load" });
  await pg.getByText("Enter it by hand").first().click();
  await pg.locator(".imp-course").first().click();
  await pg.locator(".cp-sheet .ag-search input").fill("category glen");
  const row = pg.locator(".cp-sheet .ag-row", { hasText: "Category Glen" }).first(); await row.waitFor({ timeout: 8000 }); await row.click();
  const blue = pg.locator(".cp-tees button", { hasText: "Blue" }).first(); await blue.waitFor({ timeout: 8000 }); await blue.click();
  ok((await pg.locator('[data-testid="cp-cat"]').count()) === 0, "D: the picker asks nothing on the Blue tee");
  await pg.locator(".cp-tees button", { hasText: "White" }).first().click();
  const seg = pg.locator('[data-testid="cp-cat"]'); await seg.waitFor({ timeout: 5000 });
  ok((await seg.locator("button").allInnerTexts()).map((t) => t.trim()).join("|") === "Men|Women", `D: on the White tee it offers the printed rows (${(await seg.locator("button").allInnerTexts()).join("|")})`);
  await seg.locator("button", { hasText: "Women" }).click();
  ok((await seg.locator("button", { hasText: "Women" }).boundingBox()).height >= 44, "D: the row buttons are at least 44px tall");
  await shot(pg, "f2_teecat_picker_390.png");
  await pg.locator(".cp-foot .ag-done").click();
  const cells = pg.locator("td.scard-cell input"); await cells.first().waitFor({ timeout: 8000 }); const n = await cells.count();
  for (let i = 0; i < n; i++) await cells.nth(i).fill("4");
  await pg.locator(".imp-save").click();
  const r = await until(() => pg.evaluate(() => JSON.parse(localStorage.getItem("gs:rounds") || "[]").find((x) => x.source === "import") || null));
  ok(r && r.course[0].par === 5 && r.course[0].si === 15 && r.course[2].si === 1 && r.teeName === "White", `D: the round is stored on the women's row of the White tee (hole 1 par ${r?.course?.[0]?.par}, stroke index ${r?.course?.[0]?.si})`);
  await ctx.close(); }

// ---------------------------------------------------------------- dark theme evidence (appearance only)
if (SHOT) { const { ctx, pg } = await newPage();
  await pg.evaluate(() => document.documentElement.setAttribute("data-appearance", "apex"));
  await homePick(pg); await homeTee(pg, "White"); await pg.locator("button.addgolfers").click(); await pg.locator(".ag-search input").fill("Ann"); await pg.locator(".ag-guest").click(); await pg.locator(".ag-done").click();
  await pg.locator('[data-testid="p-cat-0"]').scrollIntoViewIfNeeded(); await shot(pg, "f2_teecat_home_dark_390.png"); await ctx.close(); }

ok(NETS.every((n) => n.attempts().length === 0), `the production host was never contacted (${NETS.flatMap((n) => n.attempts()).slice(0, 2).join(", ")})`);
await browser.close(); server.close(); await mf.dispose();
console.log(`\nFINAL 2 tee categories (running app): ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
