// GAMES9 — running-app gate for the golf game catalog (REAL backend: miniflare Worker + GolfRound DO, the built SPA).
//
//  A  Round setup: Net / Gross one tap, "More formats" opens the searchable picker (families, search, one-line rules,
//     golfer count), picking Quota closes it and the setup row reads the rule; Rules & settings changes the quota
//     base; a side game (net skins) is added as a chip; the golfer-count warning is shown until a partner is added.
//  B  Every GAMES9 sheet: role=dialog with a visible 44 x 44 "Close" X, Escape closes it, focus returns to the
//     opener, closing changes nothing (the format stays as it was).
//  C  The round is created with gameId "quota" + base 39 + net skins (server state); scores sent over the socket;
//     the leaderboard opens on the Quota board (hand-computed value) and lists the skins board.
//  D  Edit round: the same fields; switch to Stableford and back; the board follows; an old client's setRules
//     (no catalog keys) leaves the catalog selection untouched; a forged gameId is refused by the server.
//  E  No horizontal overflow at 390 / 320 / 1280; screenshots -> docs/review/games9/ (signature + daylight).
// Run (after `npx vite build` + the worker bundle): node ux/games9_app_test.mjs   (port: G9_PORT, default 9471)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
import { evidenceDir } from "./evidence_dir.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) { PASS++; } else { FAIL++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.G9_PORT), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "games9"); mkdirSync(SHOTS, { recursive: true });
const SHOT = process.env.SHOTS !== "0";
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => { wss.handleUpgrade(req, socket, head, async (client) => { const early = []; let mws = null; const onC = (d) => { const s = typeof d === "string" ? d : d.toString(); if (mws) { try { mws.send(s); } catch {} } else early.push(s); }; client.on("message", onC); try { const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": "203.0.113.9" } }); mws = r.webSocket; if (!mws) { client.close(); return; } mws.accept(); mws.addEventListener("message", (e) => { try { client.send(e.data); } catch {} }); mws.addEventListener("close", () => { try { client.close(); } catch {} }); for (const s of early.splice(0)) { try { mws.send(s); } catch {} } client.on("close", () => { try { mws.close(); } catch {} }); } catch { try { client.close(); } catch {} } }); });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status }; } };
let ipn = 60; const fip = () => `198.51.100.${(++ipn) % 250 + 1}`;
const auth = (a) => (a ? { "x-account-id": a.accountId, "x-account-secret": a.secret } : {});
const post = async (p, a, b) => J(await mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": fip(), ...auth(a) }, body: JSON.stringify(b || {}) }));
const get = async (p, a) => J(await mf.dispatchFetch(base + p, { headers: { "cf-connecting-ip": fip(), ...auth(a) } }));
const getState = async (code) => get(`/api/round/${code}`);
async function sock(code) { const ws = (await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; ws.accept(); await sleep(60); return ws; }
const DEMO_PARS = [4, 5, 4, 3, 4, 4, 5, 3, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5]; // golf.ts DEFAULT_COURSE

const browser = await blockProductionAll(await chromium.launch());
const errors = [];
async function newPage(w, h, appearance) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|mapbox|maptiler/, (r) => r.abort());
  await ctx.addInitScript((ap) => { try { localStorage.setItem("gs:selfName", "Sam"); if (ap && ap !== "coastal") localStorage.setItem("gs:appearance", ap); } catch {} }, appearance);
  const pg = await ctx.newPage();
  pg.on("pageerror", (e) => errors.push(String(e)));
  return { ctx, pg };
}
const noHScroll = (pg) => pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
async function checkSheet(pg, label, opener) {
  const dlg = pg.locator(".gp-sheet[role=dialog]");
  ok(await dlg.first().isVisible().catch(() => false), `${label}: opens as a dialog`);
  const x = pg.locator(".gp-sheet .gp-x");
  const bb = await x.boundingBox().catch(() => null);
  ok(bb && bb.width >= 44 && bb.height >= 44, `${label}: visible X close is at least 44 x 44 (${bb ? `${Math.round(bb.width)}x${Math.round(bb.height)}` : "none"})`);
  ok((await x.getAttribute("aria-label")) === "Close", `${label}: the X is labelled "Close"`);
  ok(bb && bb.y >= 0 && bb.y + bb.height <= (pg.viewportSize().height), `${label}: the X is on screen`);
  await pg.keyboard.press("Escape"); await sleep(250);
  ok((await dlg.count()) === 0, `${label}: Escape closes it`);
  if (opener) ok(await pg.evaluate((sel) => document.activeElement === document.querySelector(sel), opener), `${label}: focus returns to the control that opened it`);
}

// ======================================================================== A + B: setup at 390
const { ctx, pg } = await newPage(390, 844, "coastal");
await pg.goto(`${base}/#/`, { waitUntil: "load", timeout: 20000 }); await sleep(1500);
const fmt = pg.locator('[data-games9="format"]');
await fmt.scrollIntoViewIfNeeded().catch(() => {});
ok(await fmt.isVisible().catch(() => false), "A1 the Format field is on the setup screen");
ok(await pg.locator('[data-games9="format"] .chip', { hasText: /^Net$/ }).isVisible() && await pg.locator('[data-games9="format"] .chip', { hasText: /^Gross$/ }).isVisible(), "A1 Net and Gross stay one tap");
ok((await pg.locator(".chip", { hasText: /^(Stableford|Chicago|Skins|Wolf|Nines|Sixes|Vegas|Nassau|Best Ball|Bingo Bango Bongo)$/ }).count()) === 0, "A1 the old format / game chip rows are gone");
ok(await pg.locator('[data-games9="sides"] .gf-add').isVisible(), "A1 Side games: one Add control");
const setupBefore = await pg.locator('[data-games9="format"] .chip.on').innerText();
if (SHOT) { await fmt.scrollIntoViewIfNeeded(); await pg.screenshot({ path: join(SHOTS, "games9_setup_390_signature.png") }); }

// B — open and dismiss without choosing: nothing changes
await pg.locator(".gf-more").click(); await sleep(350);
ok((await pg.locator(".gp-fams button").count()) >= 4, "A2 the picker groups formats into families (All, Individual, Match play, Team, Side games)");
ok((await pg.locator(".gp-row").count()) >= 15, `A2 the picker lists the playable formats (${await pg.locator(".gp-row").count()})`);
ok(!(await pg.locator('.gp-row[data-game="texas-scramble"], .gp-row[data-game="mystery-hole"], .gp-row[data-game="match-foursomes"]').count()), "A2 not-yet-playable formats (and team-ball formats) are not offered in an everyday round");
if (SHOT) await pg.screenshot({ path: join(SHOTS, "games9_picker_390_signature.png") });
await checkSheet(pg, "B1 format picker", ".gf-more");
ok((await pg.locator('[data-games9="format"] .chip.on').innerText()) === setupBefore, "B1 closing the picker without a choice changes nothing");
await pg.locator(".gf-more").click(); await sleep(300);
await pg.locator(".gp-x").click(); await sleep(250);
ok((await pg.locator(".gp-sheet").count()) === 0 && (await pg.locator('[data-games9="format"] .chip.on').innerText()) === setupBefore, "B1 the X closes it, nothing chosen");

// A — search and pick Quota (one tap after the search)
await pg.locator(".gf-more").click(); await sleep(300);
await pg.locator(".gp-search input").fill("quota"); await sleep(200);
const hits = await pg.locator(".gp-row").evaluateAll((els) => els.map((e) => e.getAttribute("data-game")));
ok(hits.includes("quota") && hits.includes("chicago") && hits.length <= 3, `A3 search "quota" finds Quota and Chicago (${hits.join(", ")})`);
await pg.locator(".gp-search input").fill("zzzz"); await sleep(150);
ok(await pg.locator(".gp-empty").isVisible(), "A3 an empty search says so");
await pg.locator(".gp-search input").fill("quota"); await sleep(150);
await pg.locator('.gp-row[data-game="quota"]').click(); await sleep(300);
ok((await pg.locator(".gp-sheet").count()) === 0, "A4 picking a format closes the picker (one tap)");
ok(/Quota/.test(await pg.locator(".gf-more").innerText()) && (await pg.locator(".gf-more").getAttribute("class")).includes("on"), "A4 the setup row shows Quota as the chosen format");
ok(/beat your quota/i.test(await pg.locator(".gf-sum").innerText()), "A4 the one-line rule reads under the chips");

// Rules & settings: base 39
await pg.locator(".gf-sum").click(); await sleep(300);
ok(await pg.locator(".gs-rules li").first().isVisible(), "A5 Rules & settings shows the rules");
ok(await pg.locator(".gs-badge", { hasText: /GS2 custom/ }).isVisible() || await pg.getByText(/GS2 custom/).first().isVisible(), "A5 Quota's handicap use is labelled GS2 custom");
if (SHOT) await pg.screenshot({ path: join(SHOTS, "games9_settings_quota_390_signature.png") });
await pg.locator(".gs-seg button", { hasText: /^39$/ }).click(); await sleep(100);
await pg.locator(".gp-done").click(); await sleep(250);
ok(/base: 39/i.test(await pg.locator(".gf-sum").innerText()), "A5 the setup row reads the changed variant (Quota base: 39)");
// settings closed with X discards the draft
await pg.locator(".gf-sum").click(); await sleep(250);
await pg.locator(".gs-seg button", { hasText: /^36$/ }).click(); await sleep(80);
await checkSheet(pg, "B2 rules & settings", ".gf-sum");
ok(/base: 39/i.test(await pg.locator(".gf-sum").innerText()), "B2 closing settings discards the unsaved change (still 39)");

// Side game: net skins; warning with one golfer
await pg.locator(".gf-add").click(); await sleep(300);
ok(await pg.locator('.gp-fams button[aria-checked="true"][aria-label="Side games"]').isVisible(), "A6 Add side game opens on the Side games family");
await pg.locator('.gp-row[data-game="skins-net"]').click(); await sleep(250);
ok(await pg.locator(".gf-side", { hasText: "Skins (net)" }).isVisible(), "A6 the side game is a chip");
ok(await pg.locator(".gf-warn", { hasText: /Skins \(net\).*at least 2/ }).isVisible(), "A6 with one golfer the side game says it needs 2");
// handicap and a partner
await pg.locator(".disclose", { hasText: "Your handicap" }).click(); await sleep(150);
await pg.locator('input[aria-label="your handicap"]').fill("12");
await pg.locator(".addgolfers").click(); await sleep(300);
await pg.locator(".ag-search input").fill("Alex"); await sleep(150);
await pg.locator(".ag-guest").click(); await sleep(100);
await pg.locator(".ag-done").click(); await sleep(300);
ok((await pg.locator(".gf-warn").count()) === 0, "A6 with two golfers the warning goes away");
ok(await noHScroll(pg), "E1 setup has no horizontal scroll at 390");
if (SHOT) { await pg.locator('[data-games9="format"]').scrollIntoViewIfNeeded(); await pg.screenshot({ path: join(SHOTS, "games9_setup_chosen_390_signature.png") }); }

// ======================================================================== C: create, score, leaderboard
await pg.getByText("Create round", { exact: true }).first().click();
await pg.waitForURL(/#\/r\//, { timeout: 15000 }).catch(() => {});
const code = (pg.url().match(/#\/r\/([A-Za-z0-9]+)/) || [])[1];
ok(!!code, "C1 the round is created");
let st = await getState(code);
ok(st.gameId === "quota" && st.gameConfig?.base === "39" && st.sideGames?.[0]?.gameId === "skins-net", `C1 server stores gameId quota, base 39, net skins (${JSON.stringify({ g: st.gameId, c: st.gameConfig, s: st.sideGames })})`);
ok(st.formats?.net === true, "C1 the classic Net tab stays on for older clients");
const ws = await sock(code);
const players = st.players.map((p) => p.id);
for (let h = 1; h <= 18; h++) {
  ws.send(JSON.stringify({ type: "score", playerId: players[0], hole: h, strokes: DEMO_PARS[h - 1] - (h === 2 ? 1 : 0) }));
  ws.send(JSON.stringify({ type: "score", playerId: players[1], hole: h, strokes: DEMO_PARS[h - 1] + 1 }));
}
await sleep(900);
await pg.goto(`${base}/#/`, { waitUntil: "load" }); await sleep(400);
await pg.goto(`${base}/#/r/${code}`, { waitUntil: "load" }); await sleep(2200);
await pg.locator(".oc-nav button", { hasText: "Scorecard" }).click(); await pg.locator(".oc-seg [data-sec=games]").click(); await sleep(600);
const secs = await pg.locator(".oc-seg .seg-btn").allInnerTexts(), GT = "main.body .seg.wrap:not(.oc-seg) .seg-btn", tabs = await pg.locator(GT).allInnerTexts(); // P16 B-2: Net is a section of its own; the games are in Games
ok(tabs[0] === "Quota" && tabs.includes("Skins (net)") && secs.includes("Net"), `C2 Quota first, Skins (net), and a Net section (${secs.join(" | ")}: ${tabs.join(" | ")})`);
ok((await pg.locator(GT + ".on").innerText()) === "Quota", "C2 the round opens on its own format");
// hand-computed: Sam 17 pars x 2 + birdie 4 = 38 points, quota 39 - 12 = 27 -> +11; Alex 18 bogeys = 18, quota 39 -> -21
const vals = await pg.locator(".gb .board .row .val").allInnerTexts();
ok(vals[0] === "+11" && vals[1] === "\u221221", `C3 Quota board: Sam +11, Alex -21 (${vals.join(", ")})`);
ok(/38 pts · quota 27/.test(await pg.locator(".gb .board .row .mt").first().innerText()), "C3 points and quota are shown");
ok(/100% of Course Handicap/.test(await pg.locator(".gb-foot").innerText()), "C3 the allowance is stated");
if (SHOT) await pg.screenshot({ path: join(SHOTS, "games9_board_quota_390_signature.png") });
await pg.locator(GT, { hasText: "Skins (net)" }).click(); await sleep(300);
ok((await pg.locator(".gb .board .row .val").first().innerText()) === "18 skins", "C4 net skins: Sam wins all 18 (net par or better against bogeys)");
await pg.locator(".gb-holes-btn").click(); await sleep(150);
ok((await pg.locator(".gb-holes li").count()) === 18, "C4 hole by hole opens on demand");
if (SHOT) await pg.screenshot({ path: join(SHOTS, "games9_board_skins_390_signature.png") });

// ======================================================================== D: Edit round
await pg.locator('button[aria-label="Edit round"]').click(); await sleep(400);
ok(await pg.locator(".editcard [data-games9='format']").isVisible(), "D1 Edit round uses the same Format field");
await pg.locator(".editcard .gf-more").click(); await sleep(300);
if (SHOT) await pg.screenshot({ path: join(SHOTS, "games9_edit_picker_390_signature.png") });
await checkSheet(pg, "B3 picker over Edit round", ".editcard .gf-more");
ok(await pg.locator(".editcard").isVisible(), "B3 closing the picker leaves Edit round open");
await pg.locator(".editcard .gf-more").click(); await sleep(300);
await pg.locator('.gp-row[data-game="stableford"]').click(); await sleep(250);
await pg.getByText("Save changes", { exact: true }).click(); await sleep(900);
st = await getState(code);
ok(st.gameId === "stableford" && st.sideGames?.[0]?.gameId === "skins-net", `D2 Edit round stores Stableford and keeps the side game (${st.gameId})`);
await sleep(400);
const tabs2 = await pg.locator(GT).allInnerTexts();
ok(tabs2[0] === "Stableford", `D2 the board follows (${tabs2.join(" | ")})`);
// Sam: 36 + (72 - (71 - 12)) = 49; Alex 36 - 18 = 18
await pg.locator(GT, { hasText: "Stableford" }).click(); await sleep(300);
const v2 = await pg.locator(".gb .board .row .val").allInnerTexts();
ok(v2[0] === "49 pts" && v2[1] === "18 pts", `D2 Stableford board: 49 / 18 (${v2.join(", ")})`);
// old client + forged values over the socket
const admin = await pg.evaluate((c) => localStorage.getItem(`gs:admin:${c}`), code);
ws.send(JSON.stringify({ type: "setRules", token: admin, handicapMode: "perHole", formats: { net: true }, games: {} })); await sleep(400);
ok((await getState(code)).gameId === "stableford", "D3 an older client's Edit round (no catalog keys) leaves the format untouched");
ws.send(JSON.stringify({ type: "setRules", token: admin, gameId: "match-foursomes", sideGames: [{ gameId: "mystery-hole" }, { gameId: "skins-gross", gameConfig: { carryover: "maybe", stake: 5 } }] })); await sleep(400);
st = await getState(code);
ok(st.gameId !== "match-foursomes" && st.sideGames.length === 1 && st.sideGames[0].gameId === "skins-gross" && st.sideGames[0].gameConfig.carryover === "on" && !("stake" in st.sideGames[0].gameConfig), `D4 the server refuses unplayable ids and unknown settings (${JSON.stringify(st.sideGames)})`);
ws.send(JSON.stringify({ type: "setRules", token: "wrong", gameId: "quota" })); await sleep(300);
ok((await getState(code)).gameId !== "quota", "D5 setRules without the round's admin token changes nothing");
try { ws.close(); } catch {}
await ctx.close();

// ======================================================================== E: 320 and 1280, daylight
for (const [w, h, ap] of [[320, 640, "coastal"], [1280, 900, "coastal"], [390, 844, "apex"]]) {
  const { ctx: c2, pg: p2 } = await newPage(w, h, ap);
  await p2.goto(`${base}/#/`, { waitUntil: "load", timeout: 20000 }); await sleep(1400);
  await p2.locator('[data-games9="format"]').scrollIntoViewIfNeeded().catch(() => {});
  ok(await noHScroll(p2), `E2 setup: no horizontal scroll at ${w} (${ap})`);
  if (SHOT) await p2.screenshot({ path: join(SHOTS, `games9_setup_${w}_${ap}.png`) });
  await p2.locator(".gf-more").click(); await sleep(350);
  const bb = await p2.locator(".gp-sheet").boundingBox();
  ok(bb && bb.x >= 0 && bb.x + bb.width <= w + 1, `E3 picker fits the ${w} px width`);
  const rows = await p2.locator(".gp-row").evaluateAll((els) => els.slice(0, 6).map((e) => e.getBoundingClientRect().height));
  ok(rows.every((x) => x >= 44), `E3 picker rows are at least 44 px tall at ${w}`);
  if (SHOT) await p2.screenshot({ path: join(SHOTS, `games9_picker_${w}_${ap}.png`) });
  await p2.locator('.gp-fams button[aria-label="Match play"]').click(); await sleep(150);
  ok((await p2.locator(".gp-row").count()) >= 5 && !(await p2.locator('.gp-row[data-game="quota"]').count()), `E4 the Match play family filters the list at ${w}`);
  await p2.locator('.gp-row[data-game="nassau"]').click(); await sleep(200);
  await p2.locator(".gf-sum").click(); await sleep(250);
  ok(await p2.locator(".gs-seg button", { hasText: "Auto" }).isVisible(), `E5 Nassau's allowance offers Auto (singles 100 / four-ball 90) at ${w}`);
  if (SHOT) await p2.screenshot({ path: join(SHOTS, `games9_settings_nassau_${w}_${ap}.png`) });
  await p2.keyboard.press("Escape"); await sleep(150);
  await c2.close();
}
ok(!errors.length, `no page errors (${errors.slice(0, 3).join(" | ")})`);

await browser.close(); server.close(); await mf.dispose();
console.log(`\nGAMES9 running-app gate: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
