// P4 leagues — RUNNING-APP gate. Drives the real Leagues screen (#/leagues) and the real Round screen against the
// real League + GolfRound Durable Objects (miniflare), with the course catalog served canned:
//   • admin creates a league, sets up a season (net, flights by handicap, drop worst 1), adds members through the
//     shared AddGolfers sheet, sets indexes, schedules two weekly events (one via the shared CoursePicker with a
//     rated tee), assigns a substitute
//   • rounds are scored through the real socket protocol; one is submitted from the REAL Round leaderboard
//     ("Submit to league"), the others through the same /submit endpoint
//   • asserts the weekly leaderboard per flight (net, course handicap from slope/rating, ties split, sub credited)
//     and the season standings (drop-worst, tied positions) exactly as the golfer sees them
//   • a member's card opens in the shared read-only <Scorecard>
//   • integrity: own card official / partners pending + admin "Confirm all"; joining by name can NOT take a roster spot,
//     the admin's invite (QR decoded) does; a member confirms a card filed for them ("It's mine"); match play week
//   • a second device joins as a roster member: can view, sees no admin controls, and is refused (with a clear
//     message on the real Round screen) when submitting a round they did not play in
//   • per-event lock: the week shows its lock; editing the roster afterwards leaves that week unchanged;
//     finalize / reopen (Re-lock tucked under "More event actions")
//   • season "Handicaps & flights" options: defaults (index on the day of play, flights fixed for the season), the
//     alternatives (locked at season start, re-flight each week), manual flights hide the flights choice
//   • rendered contrast >= 4.5:1 for small text in Signature / Daylight / Battery
//   • screenshots (deviceScaleFactor 2) at 390 / 820 / 1280 → docs/review/leagues/
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { evidenceDir } from "./evidence_dir.mjs";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { createRequire } from "node:module"; const qreq = createRequire("/tmp/qrtools/");
import { autoAnswerAsk } from "./m9_ask.mjs";
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
const jsQR = qreq("jsqr"); const { PNG } = qreq("pngjs");
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.P4_PORT), DO = (c) => ({ className: c, useSQLite: true });
const EVID = evidenceDir(ROOT, "leagues"); const SHOT = process.env.SHOTS !== "0"; if (SHOT) mkdirSync(EVID, { recursive: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;

const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
const WANAKI = { id: "wanaki1", name: "Wanaki Golf Course", where: "Menomonee Falls, WI", lat: 43.17, lng: -88.17,
  holes: PARS.map((par, i) => ({ num: i + 1, par, si: SI[i] })),
  tees: [{ name: "White", rating: 70.1, slope: 124, holes: PARS.map((_, i) => ({ num: i + 1, yards: 350 })) },
         { name: "Blue", rating: 72.3, slope: 131, holes: PARS.map((_, i) => ({ num: i + 1, yards: 380 })) }], defaultTee: "White" };
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".webmanifest": "application/manifest+json", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
    if (u.pathname === "/api/courses/search") { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ courses: /wan/i.test(u.searchParams.get("q") || "") ? [{ id: WANAKI.id, name: WANAKI.name, where: WANAKI.where, lat: WANAKI.lat, lng: WANAKI.lng }] : [] })); return; }
    if (u.pathname === "/api/courses/wanaki1") { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(WANAKI)); return; }
    if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; }
    let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
    res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p));
  } catch (e) { res.statusCode = 500; res.end(String(e)); }
});
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => { wss.handleUpgrade(req, socket, head, async (client) => { const early = []; let mws = null; client.on("message", (d) => { const s = typeof d === "string" ? d : d.toString(); if (mws) { try { mws.send(s); } catch {} } else early.push(s); }); try { const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade" } }); mws = r.webSocket; if (!mws) { client.close(); return; } mws.accept(); mws.addEventListener("message", (e) => { try { client.send(e.data); } catch {} }); for (const s of early.splice(0)) { try { mws.send(s); } catch {} } client.on("close", () => { try { mws.close(); } catch {} }); } catch { try { client.close(); } catch {} } }); });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const api = async (p, body, headers = {}) => { const r = await mf.dispatchFetch(base + p, body ? { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) } : { headers }); return r.json(); };

// ---- rounds (scored over the real socket protocol) ----
const grossTo = (g) => { const b = Math.floor(g / 18), x = g - b * 18; return Array.from({ length: 18 }, (_, i) => b + (i < x ? 1 : 0)); };
async function makeRound(players, grosses, played = 18) {
  const course = PARS.map((par, i) => ({ num: i + 1, par, yards: 380, si: SI[i] }));
  const r = await api("/api/round", { name: "League night", noClubAssist: true, courseName: "Wanaki Golf Course", teeName: "Blue", players, course, formats: { net: true }, handicapMode: "perHole" });
  const ws = (await mf.dispatchFetch(`${base}/api/round/${r.code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; ws.accept(); await sleep(30);
  players.forEach((p, k) => grossTo(grosses[k]).forEach((v, i) => { if (i < played) ws.send(JSON.stringify({ type: "score", playerId: p.id, hole: i + 1, strokes: v })); }));
  // WS-LG: wait for the round's AUTHORITATIVE state to hold every score (the league now refuses a card with missing
  // holes, so a fixed sleep would turn load into a refusal rather than a short card).
  for (let i = 0; i < 400; i++) { const s = await api(`/api/round/${r.code}`); if (Object.values(s.scores || {}).reduce((n, c) => n + Object.keys(c || {}).length, 0) >= players.length * played) break; await sleep(20); }
  try { ws.close(); } catch {}
  HOSTTOK[r.code] = r.adminToken;
  return r.code;
}
const HOSTTOK = {}; // round code -> host token (the device that created the round holds it)
// A golfer's OWN device claims their round player (coordinator-gated first claim mints the per-player key that
// device then holds), as happens when a golfer joins the round on their phone.
async function playerKey(code, pid) {
  const ws = (await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; ws.accept();
  let sk = null; ws.addEventListener("message", (e) => { try { const d = JSON.parse(e.data); if (d.type === "session" && d.pid === pid) sk = d.sk; } catch {} });
  await sleep(30); ws.send(JSON.stringify({ type: "claim", id: pid, token: HOSTTOK[code] })); await sleep(200); try { ws.close(); } catch {}
  return sk;
}
const iso = (d) => { const p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const TODAY = iso(new Date()), WEEK1 = iso(new Date(Date.now() - 7 * 86400000)), START = iso(new Date(Date.now() - 30 * 86400000)), END = iso(new Date(Date.now() + 60 * 86400000));

const sam = await api("/api/account/signup", { username: "p4sam", password: "secret123", name: "Sam Host" });
const bo = await api("/api/account/signup", { username: "p4bo", password: "secret123", name: "Bo Lee" });
// P10-D: an account-bound league spot acts only together with its account (as the app sends); token-only = refused.
const AH = (x) => ({ "x-account-id": x.id ?? x.accountId, "x-account-secret": x.secret });
const browser = await blockProductionAll(await chromium.launch()); // the production site is never contacted from a test
async function ctxFor(acct, { w = 390, h = 900, ap = "coastal", leagues = null } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: SHOT ? 2 : 1, hasTouch: w < 800 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|services\.arcgis|\/api\/holemap|\/api\/weather/, (r) => r.abort());
  await ctx.addInitScript(([a, apx, ls]) => { if (!sessionStorage.getItem("__init")) { sessionStorage.setItem("__init", "1"); localStorage.setItem("gs:account", JSON.stringify(a)); localStorage.setItem("gs:appearance", apx); if (ls) localStorage.setItem("gs:leagues", ls); } }, [{ id: acct.accountId, secret: acct.secret, name: acct.name, username: acct.username }, ap, leagues]);
  const pg = await ctx.newPage(); pg.setDefaultTimeout(8000);
  pg.on("dialog", (d) => (d.type() === "prompt" ? d.accept("Late card correction") : d.accept()));
  await autoAnswerAsk(pg, "Late card correction"); // MODAL9: league reason / confirm prompts are in-app dialogs now
  const errs = []; pg.on("pageerror", (e) => errs.push(String(e)));
  return { ctx, pg, errs };
}
const shot = async (pg, name) => { if (SHOT) await pg.screenshot({ path: join(EVID, name + ".png"), fullPage: true }); };
const EVID2 = evidenceDir(ROOT, "integrity2"); if (SHOT) mkdirSync(EVID2, { recursive: true });
const EVID3 = evidenceDir(ROOT, "leagues3"); mkdirSync(EVID3, { recursive: true });
const shot2 = async (pg, name) => { if (SHOT) await pg.screenshot({ path: join(EVID2, name + ".png"), fullPage: true }); };
const rowsOf = (pg, sel) => pg.locator(sel).evaluateAll((els) => els.map((e) => [...e.children].map((c) => c.innerText.replace(/\s+/g, " ").trim())));

console.log("P4 leagues running-app gate");
const LSsam = () => LSSAM;
let LSSAM = "[]";
const CONTRAST_FN = (root) => {
    const parse = (c) => { const m = (c.match(/[\d.]+/g) || [0, 0, 0]).map(Number); if (/^color\(srgb/.test(c)) return { r: m[0] * 255, g: m[1] * 255, b: m[2] * 255, a: m[3] == null ? 1 : m[3] }; return { r: m[0], g: m[1], b: m[2], a: m[3] == null ? 1 : m[3] }; };
    const over = (f, b) => { const a = f.a + b.a * (1 - f.a); const mix = (x, y) => (x * f.a + y * b.a * (1 - f.a)) / (a || 1); return { r: mix(f.r, b.r), g: mix(f.g, b.g), b: mix(f.b, b.b), a }; };
    const chan = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    const lum = (c) => 0.2126 * chan(c.r) + 0.7152 * chan(c.g) + 0.0722 * chan(c.b);
    const gradTop = (bgi) => { const m = bgi.match(/(rgba?\([^)]+\)|color\(srgb[^)]+\)|#[0-9a-f]{3,8})/i); return m ? parse(m[1].startsWith("#") ? (() => { const h = m[1].slice(1); const n = h.length === 3 ? h.split("").map((x) => x + x).join("") : h; return `rgb(${parseInt(n.slice(0, 2), 16)},${parseInt(n.slice(2, 4), 16)},${parseInt(n.slice(4, 6), 16)})`; })() : m[1]) : null; };
    const effBg = (el) => { const layers = []; let n = el; while (n) { const cs = getComputedStyle(n); let p = parse(cs.backgroundColor); if (p.a === 0 && cs.backgroundImage && cs.backgroundImage !== "none") { const g = gradTop(cs.backgroundImage); if (g) p = g; } if (p.a > 0) layers.push(p); n = n.parentElement; } let b = { r: 0, g: 0, b: 0, a: 1 }; for (let i = layers.length - 1; i >= 0; i--) b = over(layers[i], b); return b; };
    const ratio = (el) => { const fg = parse(getComputedStyle(el).color); const bg = effBg(el); const f = over(fg, bg); const L1 = lum(f), L2 = lum(bg); return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05); };
    const bad = []; let n = 0;
    document.querySelectorAll(root + " *").forEach((el) => {
      if (!(el instanceof HTMLElement) || el.closest("svg")) return;
      const direct = [...el.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
      if (!direct || !el.offsetParent) return;
      const cs = getComputedStyle(el); if (parseFloat(cs.opacity) < 1 && el.closest("button:disabled")) return;
      if (parseFloat(cs.fontSize) >= 24) return;
      if (el.closest(".scard")) return;
      n++; const r = ratio(el); if (r < 4.5) bad.push(`${el.className || el.tagName}:"${el.textContent.trim().slice(0, 18)}" ${r.toFixed(2)}`);
    });
    return { n, bad };
  };
const A = await ctxFor(sam);
const pg = A.pg;
let CODE = "", SECRET = "", r2code = "";
try {
  // ---- 1. create league ----
  await pg.goto(`${base}/#/leagues`, { waitUntil: "domcontentloaded" }); await pg.waitForTimeout(600);
  await shot(pg, "list_390_signature_empty");
  await pg.fill("#lgx-new", "Thursday Night Men's");
  await pg.getByRole("button", { name: "Create league" }).click();
  await pg.waitForSelector("text=Set up season");
  const stored = await pg.evaluate(() => JSON.parse(localStorage.getItem("gs:leagues") || "[]")[0]);
  CODE = stored.code; SECRET = stored.adminSecret; LSSAM = JSON.stringify([stored]);
  ok(/^[A-Z0-9]{5}$/.test(CODE) && SECRET && stored.memberToken, "league created; device holds admin secret + member token");
  ok(await pg.locator(".dash-head h2").innerText() === "Thursday Night Men's", "league home opens with its name");

  // ---- 2. season ----
  await pg.getByRole("button", { name: "Set up season" }).click();
  // LGSCHED9: the season sheet is now the sectioned SeasonSetup (.lgs-sheet). This journey adds its weeks by
  // hand, so the generated schedule is switched off; drop-worst moved to the points editor's stepper and the
  // flight options live in the "Flights, handicaps & subs" section (was a "Handicaps & flights" fieldset).
  const sh = pg.locator(".lgs-sheet");
  await sh.getByLabel("Season name").fill("Summer 2026");
  await sh.getByLabel("Starts").fill(START); await sh.getByLabel("Ends").fill(END);
  await sh.locator("#lgs-sec-schedule").click();
  await sh.getByRole("switch", { name: /Generate the schedule/ }).click();
  await sh.locator("#lgs-sec-scoring").click();
  await sh.getByRole("button", { name: "Drop one more week" }).click();
  await sh.locator("#lgs-sec-flights").click();
  await sh.getByRole("radio", { name: "By handicap" }).click();
  await sh.getByRole("button", { name: "Remove flight C" }).click();
  ok(await sh.getByLabel("Flight A maximum index").inputValue() === "9.9", "default flight A band up to 9.9");
  ok(await sh.locator(".lgs-sec-h", { hasText: "Flights, handicaps & subs" }).count() === 1, "one 'Flights, handicaps & subs' section in the season settings");
  ok(await sh.getByRole("radio", { name: "Index on the day of play" }).getAttribute("aria-checked") === "true" && await sh.getByRole("radio", { name: "Locked at season start" }).getAttribute("aria-checked") === "false", "default handicap: index on the day of play (marked Default)");
  ok(await sh.getByRole("radio", { name: "Fixed for the season" }).getAttribute("aria-checked") === "true" && await sh.getByRole("radio", { name: "Re-flight each week" }).getAttribute("aria-checked") === "false", "default flights: fixed for the season");
  ok((await sh.getByRole("radio", { name: "Fixed for the season" }).innerText()).includes("Default"), "the default choice is labelled");
  await shot(pg, "season_sheet_390_signature");
  await sh.getByRole("button", { name: "Create season" }).click();
  await pg.waitForSelector(".lgx-season-nm");
  ok((await pg.locator(".lgx-season-meta").first().innerText()).includes("Net stroke") && (await pg.locator(".lgx-season-meta").first().innerText()).includes("Drop worst 1"), "season summary shows format + drop rule");

  // ---- 3. roster via shared AddGolfers ----
  await pg.getByRole("tab", { name: "Roster" }).click();
  await pg.getByRole("button", { name: "Add members" }).click();
  for (const n of ["Bo Lee", "Cy Park", "Dee Moss", "Eli Ray"]) {
    await pg.locator(".ag-sheet input").fill(n); await pg.locator(".ag-guest").click();
  }
  await pg.locator(".ag-done").click();
  await pg.waitForFunction(() => document.querySelectorAll(".lgx-tr.ro:not(.lgx-th)").length === 5);
  ok(await pg.locator(".lgx-tr.ro:not(.lgx-th)").count() === 5, "four members added through the shared AddGolfers sheet (+ the creator)");
  for (const [n, idx] of [["Sam Host", "10.2"], ["Bo Lee", "4"], ["Cy Park", "12"], ["Dee Moss", "22"], ["Eli Ray", "8"]]) {
    await pg.getByRole("button", { name: `Edit ${n}` }).click();
    await pg.locator(".lgx-sheet").getByLabel("League handicap index").fill(idx);
    await pg.locator(".lgx-sheet").getByRole("button", { name: "Save" }).click();
    await pg.waitForSelector(".lgx-sheet", { state: "detached" });
  }
  await pg.waitForTimeout(200);
  const roster = await rowsOf(pg, ".lgx-tr.ro:not(.lgx-th)");
  const fl = Object.fromEntries(roster.map((r) => [r[0].split(" On GS2")[0].split(" Not linked")[0], r[2]]));
  ok(fl["Bo Lee"] === "A" && fl["Eli Ray"] === "A" && fl["Sam Host"] === "B" && fl["Cy Park"] === "B" && fl["Dee Moss"] === "B", `flights by handicap band shown on the roster (${JSON.stringify(fl)})`);
  await shot(pg, "roster_390_signature");

  // ---- 4. events (CoursePicker for this week; last week without a course) ----
  await pg.getByRole("tab", { name: "Schedule" }).click();
  await pg.getByRole("button", { name: "Add event" }).click();
  ok(await pg.locator(".lgs-sheet").getByLabel("Date", { exact: true }).inputValue() === TODAY, "new event defaults to today");
  await pg.locator(".lgx-pick").click();
  await pg.locator(".cp-sheet input").fill("Wanaki"); await pg.locator(".cp-sheet .ag-row", { hasText: "Wanaki Golf Course" }).click();
  await pg.locator(".cp-tees button", { hasText: "Blue" }).click(); await pg.locator(".cp-sheet .ag-done").click();
  ok((await pg.locator(".lgx-pick").innerText()).includes("Blue tees"), "shared CoursePicker fills course + tee");
  await pg.locator(".lgs-sheet").getByLabel("Name (optional)").fill("Week 2");
  await shot(pg, "event_sheet_390_signature");
  await pg.locator(".lgs-sheet").getByRole("button", { name: "Add event" }).click(); await pg.waitForSelector(".lgs-sheet", { state: "detached" });
  await pg.getByRole("button", { name: "Add event" }).click();
  await pg.locator(".lgs-sheet").getByLabel("Date", { exact: true }).fill(WEEK1);
  await pg.locator(".lgs-sheet").getByLabel("Name (optional)").fill("Week 1");
  await pg.locator(".lgs-sheet").getByRole("button", { name: "Add event" }).click(); await pg.waitForSelector(".lgs-sheet", { state: "detached" });
  ok(await pg.locator(".lgx-ev").count() === 2, "two weekly events scheduled");

  // ---- 5. substitute for Dee this week ----
  await pg.locator(".lgx-ev", { hasText: "Week 2" }).click();
  await pg.getByRole("button", { name: "Substitutes" }).click();
  const ss = pg.locator(".lgx-sheet");
  await ss.getByLabel("Member who is out").selectOption({ label: "Dee Moss" });
  await ss.getByLabel("Substitute's name").fill("Sid Sub"); await ss.getByLabel("Index").fill("6");
  await ss.getByRole("button", { name: "Add substitute" }).click();
  await pg.waitForSelector(".lgx-subrow");
  await ss.getByRole("button", { name: "Done" }).click();
  ok((await pg.locator(".lgx-subchip").innerText()).includes("Sid Sub subs for Dee Moss"), "substitute shown on the event");

  // ---- 6. rounds ----
  // This week (Blue 72.3/131): CH Sam 12, Bo 5, Sid 7, Cy 14, Eli 10.
  const r1 = await makeRound([{ id: "p1", name: "Sam Host", hcp: 10 }, { id: "p2", name: "Bo Lee", hcp: 4 }, { id: "p3", name: "Sid Sub", hcp: 6 }, { id: "p4", name: "Guest Gary", hcp: 9 }], [84, 78, 80, 75]);
  const r2 = r2code = await makeRound([{ id: "q1", name: "Cy Park", hcp: 12 }, { id: "q2", name: "Eli Ray", hcp: 8 }], [86, 81]);
  const w1 = await makeRound([{ id: "a", name: "Sam Host", hcp: 10 }, { id: "b", name: "Bo Lee", hcp: 4 }, { id: "c", name: "Cy Park", hcp: 12 }, { id: "d", name: "Dee Moss", hcp: 22 }, { id: "e", name: "Eli Ray", hcp: 8 }], [85, 76, 82, 96, 82]);
  // Submit r1 from the REAL Round leaderboard
  // Sam's device created the round (it holds the host token) and marked player p1 as "me".
  await pg.evaluate(([c, t]) => { localStorage.setItem(`gs:me:${c}`, "p1"); localStorage.setItem(`gs:claimed:${c}`, "1"); localStorage.setItem(`gs:admin:${c}`, t); }, [r1, HOSTTOK[r1]]);
  await pg.goto(`${base}/#/r/${r1}`, { waitUntil: "domcontentloaded" }); await pg.waitForTimeout(1200);
  await pg.locator(".leaguesubmit").click();
  await pg.locator(".sheet .sharebig", { hasText: "Thursday Night Men's" }).click();
  await pg.waitForSelector("text=/Submitted — 1 card recorded/");
  ok((await pg.locator("text=/Bo Lee, Sid Sub need to confirm/").count()) === 1, "Round leaderboard 'Submit to league' files Sam's OWN card; Bo + the sub await confirmation (names never attribute cards)");
  // [COMMISH] test wiring: Sam created this league SIGNED IN, so his account is its lead commissioner — admin calls carry
  // his account (the device secret alone is no longer admin once accounts govern). No assertion changed.
  const admin = { "x-league-admin": SECRET, "x-account-id": sam.accountId, "x-account-secret": sam.secret };
  const st0 = await api(`/api/league/${CODE}/state`, null, admin);
  const evs = st0.events; const MID = Object.fromEntries(st0.members.map((m) => [m.name, m.id]));
  const ev1 = evs.find((e) => e.date === WEEK1).id;
  const s2 = await api(`/api/league/${CODE}/submit`, { roundCode: r2, localDate: TODAY, assign: { q1: "m:" + MID["Cy Park"], q2: "m:" + MID["Eli Ray"] } }, admin);
  const s1 = await api(`/api/league/${CODE}/submit`, { reason: "Committee ruling (test)", roundCode: w1, eventId: ev1, override: ["date"], assign: { a: "m:" + MID["Sam Host"], b: "m:" + MID["Bo Lee"], c: "m:" + MID["Cy Park"], d: "m:" + MID["Dee Moss"], e: "m:" + MID["Eli Ray"] } }, admin);
  ok(s2.matched === 2 && s1.matched === 5, "remaining cards filed by the admin with explicit assignments (this week + last week)");
  // The admin confirms the two pending cards on the real event page.
  await pg.goto(`${base}/#/leagues/${CODE}`, { waitUntil: "domcontentloaded" }); await pg.waitForSelector(".lgx-season-nm");
  await pg.getByRole("tab", { name: "Schedule" }).click();
  ok((await pg.locator(".lgx-ev", { hasText: "Week 2" }).innerText()).includes("2 to confirm"), "schedule shows the week has 2 cards to confirm");
  await pg.locator(".lgx-ev", { hasText: "Week 2" }).click(); await pg.waitForSelector(".lgx-pending");
  const pendTxt = await pg.locator(".lgx-pending").innerText();
  ok(pendTxt.includes("Filed by a playing partner") && pendTxt.includes("Sid Sub for Dee Moss") && pendTxt.includes("Substitute's card"), `event: 'Awaiting confirmation' explains each pending card (${pendTxt})`);
  await shot(pg, "event_pending_390_signature");
  await pg.getByRole("button", { name: "Finalize week" }).click();
  await pg.waitForTimeout(300);
  ok(await pg.locator(".lgx-lock[data-final='1']").count() === 0, "a week with cards awaiting confirmation can't be finalized");
  await pg.getByRole("button", { name: "Confirm all" }).click(); await pg.waitForSelector(".lgx-pending", { state: "detached" });
  ok(true, "admin confirms all pending cards");

  // ---- 7. weekly leaderboard per flight ----
  await pg.goto(`${base}/#/leagues/${CODE}`, { waitUntil: "domcontentloaded" }); await pg.reload({ waitUntil: "domcontentloaded" }); await pg.waitForSelector(".lgx-season-nm");
  await pg.getByRole("tab", { name: "Schedule" }).click();
  await pg.locator(".lgx-ev", { hasText: "Week 2" }).click(); await pg.waitForSelector(".lgx-board");
  const boards = await pg.locator(".lgx-event .lgx-board").evaluateAll((bs) => bs.map((b) => ({ f: b.dataset.flight, rows: [...b.querySelectorAll(".lgx-tr.wk:not(.lgx-th)")].map((r) => [...r.children].map((c) => c.innerText.replace(/\s+/g, " ").trim())) })));
  const bA = boards.find((b) => b.f === "A"), bB = boards.find((b) => b.f === "B");
  ok(bA && bA.rows[0][1].startsWith("Eli Ray") && bA.rows[0][2] === "-1" && bA.rows[0][4] === "10" && bA.rows[1][1].startsWith("Bo Lee") && bA.rows[1][2] === "+1" && bA.rows[1][4] === "8", `Flight A week 2: Eli -1 (10), Bo +1 (8) ${JSON.stringify(bA?.rows)}`);
  ok(bB && bB.rows[0][0] === "T1" && bB.rows[1][0] === "T1" && bB.rows[0][4] === "9" && bB.rows[1][4] === "9" && ["Sam Host", "Cy Park"].every((n) => bB.rows.slice(0, 2).some((r) => r[1].startsWith(n))), `Flight B week 2: Sam & Cy tie at E net, share 10+8 → 9 each ${JSON.stringify(bB?.rows)}`);
  ok(bB.rows[2][1].startsWith("Sid Sub") && bB.rows[2][1].includes("Sub for Dee Moss") && bB.rows[2][2] === "+1" && bB.rows[2][4] === "6", "sub's net +1 credited to Dee (3rd, 6 pts)");
  ok(!(boards.flatMap((b) => b.rows).some((r) => r[1].includes("Guest Gary"))), "non-members never appear on the league board");
  // open Sam's card → shared read-only Scorecard
  await pg.locator(".lgx-tr.wk", { hasText: "Sam Host" }).click();
  await pg.waitForSelector(".lgx-card-wrap .scard");
  const tot = await pg.locator(".lgx-card-wrap .scard-totals tbody tr").first().evaluate((tr) => [...tr.querySelectorAll("td")].map((td) => td.innerText.trim()));
  ok(tot.includes("84") && tot.includes("72"), `card opens in the shared Scorecard with gross 84 / net 72 (${tot})`);
  ok(await pg.locator(".lgx-card-wrap .scard input").count() === 0, "league card is read-only");
  const cap = await pg.locator(".lgx-card-wrap .scard-cap").innerText();
  ok(cap.includes("Course handicap 12") && cap.includes("rating 72.3 / slope 131"), `caption explains the course handicap used (verified rating/slope) (${cap})`);
  await shot(pg, "event_390_signature");

  // ---- 7b. lock: the week shows its lock; a roster edit afterwards leaves the week unchanged ----
  ok((await pg.locator(".lgx-lock").innerText()).includes("Locked — handicaps and flights as of"), "event shows it is locked (handicaps + flights as of the first result)");
  ok(await pg.getByRole("button", { name: "Re-lock from current roster" }).count() === 0 && await pg.getByRole("button", { name: "Finalize week" }).count() === 1, "admin row: Finalize week up front; Re-lock is not cluttering the row");
  await pg.getByRole("button", { name: "More event actions" }).click();
  ok(await pg.getByRole("button", { name: "Re-lock from current roster" }).count() === 1 && await pg.getByRole("button", { name: "Delete event" }).count() === 1, "More: Re-lock from current roster + Delete event");
  await pg.getByRole("button", { name: "More event actions" }).click();
  const boardRows = () => pg.locator(".lgx-event .lgx-board").evaluateAll((bs) => bs.map((b) => ({ f: b.dataset.flight, rows: [...b.querySelectorAll(".lgx-tr.wk:not(.lgx-th)")].map((r) => [...r.children].map((c) => c.innerText.replace(/\s+/g, " ").trim())) })));
  const beforeEdit = JSON.stringify(await boardRows());
  await pg.getByRole("button", { name: "Back to season" }).click(); await pg.getByRole("tab", { name: "Roster" }).click();
  await pg.getByRole("button", { name: "Edit Sam Host" }).click();
  await pg.locator(".lgx-sheet").getByLabel("League handicap index").fill("2");
  await pg.locator(".lgx-sheet").getByRole("button", { name: "Save" }).click(); await pg.waitForSelector(".lgx-sheet", { state: "detached" });
  await pg.waitForTimeout(150);
  ok((await rowsOf(pg, ".lgx-tr.ro:not(.lgx-th)")).some((r) => r[0].startsWith("Sam Host") && r[1].startsWith("2.0") && r[2] === "B"), "roster edit: Sam now index 2.0 but stays in flight B (flights fixed for the season)");
  ok((await pg.locator(".lgx-col .lgx-note").innerText()).includes("Flights are set for the season"), "roster explains flights are set for the season");
  await pg.getByRole("tab", { name: "Schedule" }).click(); await pg.locator(".lgx-ev", { hasText: "Week 2" }).click(); await pg.waitForSelector(".lgx-board");
  ok(JSON.stringify(await boardRows()) === beforeEdit, "…Week 2's leaderboard is unchanged (Sam still flight B, course handicap 12)");
  await pg.getByRole("button", { name: "Finalize week" }).click();
  await pg.waitForSelector(".lgx-lock[data-final='1']");
  await pg.getByRole("button", { name: "More event actions" }).click();
  ok((await pg.locator(".lgx-lock").innerText()).startsWith("Final") && await pg.getByRole("button", { name: "Re-lock from current roster" }).count() === 0 && await pg.getByRole("button", { name: "Reopen week" }).count() === 1, "finalized week: marked Final, re-lock hidden (even under More), Reopen offered");
  await pg.getByRole("button", { name: "More event actions" }).click();
  await shot(pg, "event_locked_390_signature");
  await pg.getByRole("button", { name: "Reopen week" }).click(); await pg.waitForSelector(".lgx-lock[data-final='0']");
  await pg.getByRole("button", { name: "Back to season" }).click(); await pg.getByRole("tab", { name: "Roster" }).click();
  await pg.getByRole("button", { name: "Edit Sam Host" }).click();
  await pg.locator(".lgx-sheet").getByLabel("League handicap index").fill("10.2");
  await pg.locator(".lgx-sheet").getByRole("button", { name: "Save" }).click(); await pg.waitForSelector(".lgx-sheet", { state: "detached" });
  await pg.getByRole("tab", { name: "Schedule" }).click(); await pg.locator(".lgx-ev", { hasText: "Week 2" }).click(); await pg.waitForSelector(".lgx-board");

  // ---- 8. season standings (drop worst 1) ----
  await pg.locator(".dash-head .backbtn").click(); await pg.getByRole("tab", { name: "Standings" }).click();
  const st = await pg.locator(".lgx-col .lgx-board").evaluateAll((bs) => bs.map((b) => ({ f: b.dataset.flight, rows: [...b.querySelectorAll(".lgx-tr.st:not(.lgx-th)")].map((r) => [...r.children].map((c) => c.innerText.replace(/\s+/g, " ").trim())) })));
  const sA = st.find((b) => b.f === "A").rows, sB = st.find((b) => b.f === "B").rows;
  ok(sA.length === 2 && sA.every((r) => r[0] === "T1" && r[2] === "10" && r[3] === "2"), `Flight A season: Bo 10 + Eli 10 tie after dropping each worst week ${JSON.stringify(sA)}`);
  ok(sB[0][1].startsWith("Cy Park") && sB[0][2] === "10" && sB[0][0] === "1", `Flight B season leader Cy 10 ${JSON.stringify(sB)}`);
  ok(sB[1][1].startsWith("Sam Host") && sB[1][2] === "9" && sB[2][1].startsWith("Dee Moss") && sB[2][2] === "8", "…Sam 9, Dee 8");
  await pg.locator(".lgx-tr.st", { hasText: "Sam Host" }).click();
  const brk = await pg.locator(".lgx-break").innerText();
  ok(/: 6 \(dropped\)/.test(brk) && /: 9/.test(brk), `breakdown shows the dropped week (${brk})`);
  await shot(pg, "standings_390_signature");

  // ---- 8b. Handicaps & flights options ----
  await pg.getByRole("button", { name: "Edit season" }).click(); await pg.waitForSelector(".lgs-sheet");
  const es = pg.locator(".lgs-sheet");
  await es.locator("#lgs-sec-flights").click(); // LGSCHED9: sections start collapsed when editing
  ok(await es.getByRole("button", { name: "Re-flight everyone now" }).count() === 1, "fixed flights by handicap after the first week: 'Re-flight everyone' offered");
  await es.getByRole("radio", { name: "Manual" }).click();
  // LGSCHED9: the old explanatory sentence is gone; manual flights simply offer no re-flight choice.
  ok(await es.getByRole("radio", { name: "Re-flight each week" }).count() === 0, "manual flights: the re-flight option is hidden");
  await es.getByRole("radio", { name: "By handicap" }).click();
  await es.getByRole("radio", { name: "Locked at season start" }).click();
  await es.getByRole("radio", { name: "Re-flight each week" }).click();
  ok(await es.getByRole("button", { name: "Re-flight everyone now" }).count() === 0, "weekly flights: no manual re-flight button");
  await es.getByRole("button", { name: "Save changes" }).click(); await pg.waitForSelector(".lgs-sheet", { state: "detached" });
  const meta2 = await pg.locator(".lgx-season-meta").first().innerText();
  ok(meta2.includes("Season-start index") && meta2.includes("Weekly flights"), `season summary shows the non-default options (${meta2})`);
  const sv = (await api(`/api/league/${CODE}/state`, null, { "x-league-admin": SECRET, "x-account-id": sam.accountId, "x-account-secret": sam.secret })).seasons[0];
  ok(sv.hcpBasis === "season" && sv.flightBasis === "weekly", "options stored on the season");
  const stAfter = await pg.locator(".lgx-col .lgx-board").evaluateAll((bs) => bs.map((b) => [...b.querySelectorAll(".lgx-tr.st:not(.lgx-th)")].map((r) => r.innerText.replace(/\s+/g, " ")).join("|")).join("||"));
  // back to the defaults
  await pg.getByRole("button", { name: "Edit season" }).click(); await pg.waitForSelector(".lgs-sheet");
  await es.locator("#lgs-sec-flights").click();
  await es.getByRole("radio", { name: "Index on the day of play" }).click(); await es.getByRole("radio", { name: "Fixed for the season" }).click();
  await es.getByRole("button", { name: "Save changes" }).click(); await pg.waitForSelector(".lgs-sheet", { state: "detached" });
  const meta3 = await pg.locator(".lgx-season-meta").first().innerText();
  ok(!meta3.includes("Season-start index") && !meta3.includes("Weekly flights"), "defaults restored: summary stays short");
  ok(stAfter.length > 0 && await pg.locator(".lgx-col .lgx-board").evaluateAll((bs) => bs.map((b) => [...b.querySelectorAll(".lgx-tr.st:not(.lgx-th)")].map((r) => r.innerText.replace(/\s+/g, " ")).join("|")).join("||")) === stAfter, "changing the options leaves played (locked) weeks' standings unchanged");
  ok(A.errs.length === 0, `no page errors (${A.errs[0] || ""})`);

  // ---- 9. member device: Bo joins by code, views, no admin controls ----
  const B = await ctxFor(bo);
  await B.pg.goto(`${base}/#/leagues`, { waitUntil: "domcontentloaded" }); await B.pg.waitForTimeout(500);
  await B.pg.fill("#lgx-join", CODE); await B.pg.getByRole("button", { name: "Join league" }).click();
  await B.pg.waitForSelector("text=/already on this league's roster/");
  ok(await B.pg.locator(".lgx-season-nm").count() === 0, "joining with the code while named 'Bo Lee' does NOT take Bo's roster spot");
  // Admin: Roster → Bo → Create invite link (QR + code + link)
  await pg.goto(`${base}/#/leagues/${CODE}`, { waitUntil: "domcontentloaded" }); await pg.waitForSelector(".lgx-season-nm");
  await pg.getByRole("tab", { name: "Roster" }).click(); await pg.getByRole("button", { name: "Edit Bo Lee" }).click();
  await pg.locator(".lgx-sheet").getByRole("button", { name: "Create invite link" }).click(); await pg.waitForSelector(".lgx-invite-code");
  const invCode = (await pg.locator(".lgx-invite-code").innerText()).replace(/\s/g, "");
  const qrPng = PNG.sync.read(await pg.locator(".lgx-qr").screenshot());
  const qr = jsQR(new Uint8ClampedArray(qrPng.data), qrPng.width, qrPng.height);
  ok(qr && qr.data.endsWith(`/#/leagues/claim/${CODE}/${invCode}`), `invite QR decodes to the claim link (${qr?.data})`);
  await shot(pg, "member_invite_390_signature");
  await pg.keyboard.press("Escape");
  ok((await rowsOf(pg, ".lgx-tr.ro:not(.lgx-th)")).some((r) => r[0].includes("Bo Lee") && r[0].includes("Invite sent")), "roster shows the invite is open (admin)");
  await B.pg.goto(`${base}/#/leagues/claim/${CODE}/${invCode}`, { waitUntil: "domcontentloaded" });
  await B.pg.waitForSelector(".lgx-claim-h");
  ok((await B.pg.locator(".lgx-claim").innerText()).includes("roster spot for Bo Lee"), "invite page shows only the league + the spot it opens");
  await shot(B.pg, "claim_390_signature");
  await B.pg.getByRole("button", { name: "Join as Bo Lee" }).click();
  await B.pg.waitForSelector(".lgx-season-nm");
  await B.pg.getByRole("tab", { name: "Standings" }).click(); // LGDASH9 — the league now opens on Overview; standings are one tap away
  ok(await B.pg.locator(".lgx-tr.st.me").count() === 1 && (await B.pg.locator(".lgx-tr.st.me").innerText()).includes("Bo Lee"), "Bo takes his roster spot with the invite and sees himself highlighted");
  await B.pg.waitForTimeout(400);
  ok((await api(`/api/league/${CODE}/state`, null, { "x-league-token": JSON.parse(await B.pg.evaluate(() => localStorage.getItem("gs:leagues")))[0].memberToken, ...AH(bo) })).meAccount === true, "Bo's signed-in account is associated with his spot");
  ok(await B.pg.getByRole("button", { name: "Edit season" }).count() === 0, "member: no season editing");
  await B.pg.getByRole("tab", { name: "Schedule" }).click();
  ok(await B.pg.getByRole("button", { name: "Add event" }).count() === 0, "member: no event scheduling");
  await B.pg.locator(".lgx-ev", { hasText: "Week 2" }).click();
  ok(await B.pg.getByRole("button", { name: "Substitutes" }).count() === 0 && await B.pg.locator(".lgx-board").count() === 2, "member: sees weekly boards, no admin row");
  await B.pg.getByRole("button", { name: "Back to season" }).click(); await B.pg.getByRole("tab", { name: "Roster" }).click();
  ok(await B.pg.locator("button.lgx-tr.ro").count() === 0 && await B.pg.getByRole("button", { name: "Add members" }).count() === 0, "member: roster is read-only");
  const denied = await B.pg.evaluate(async (c) => (await fetch(`/api/league/${c}/admin`, { method: "POST", headers: { "content-type": "application/json", "x-league-token": JSON.parse(localStorage.getItem("gs:leagues"))[0].memberToken }, body: JSON.stringify({ op: "league.rename", name: "Hacked" }) })).status, CODE);
  ok(denied === 403, "member's token is refused by the admin endpoint (server-side)");
  await shot(B.pg, "roster_390_member");
  // Bo is not a player in r2: the real Round screen's "Submit to league" shows the server's refusal.
  await B.pg.goto(`${base}/#/r/${r2code}`, { waitUntil: "domcontentloaded" }); await B.pg.waitForTimeout(1200);
  await B.pg.getByRole("button", { name: "Just watching" }).click(); // a spectator, not a golfer in this round
  await B.pg.locator(".leaguesubmit").click();
  await B.pg.locator(".sheet .sharebig", { hasText: "Thursday Night Men's" }).click();
  await B.pg.waitForSelector("text=Only a golfer in this round or a league admin can submit it");
  ok(true, "a member who isn't a golfer in the round is refused with a clear message (Round screen)");
  // ---- 9b. a playing partner files Bo's card: Bo confirms it on his own device ----
  const samTok = JSON.parse(LSsam())[0].memberToken;
  const w3 = await api(`/api/league/${CODE}/admin`, { op: "event.save", event: { seasonId: (await api(`/api/league/${CODE}/state`, null, admin)).seasons[0].id, date: TODAY, holes: 18, name: "Week 3" } }, admin);
  const ev3 = w3.events.find((e) => e.name === "Week 3").id;
  const r6 = await makeRound([{ id: "s", name: "Sam Host", hcp: 10 }, { id: "b", name: "Bo Lee", hcp: 4 }], [80, 77]);
  const s6 = await api(`/api/league/${CODE}/submit`, { roundCode: r6, eventId: ev3, asPlayerId: "s", roundToken: HOSTTOK[r6] }, { "x-league-token": samTok, ...AH(sam) });
  // Bo played the round on his own phone: that device holds his per-player key, which "It's mine" presents.
  const boKey = await playerKey(r6, "b");
  await B.pg.evaluate(([c, k]) => localStorage.setItem(`gs:sk:${c}:b`, k), [r6, boKey]);
  ok(s6.recorded?.includes("Sam Host") && s6.pending?.includes("Bo Lee"), "Sam files the group: his card official, Bo's pending");
  await B.pg.goto(`${base}/#/leagues/${CODE}`, { waitUntil: "domcontentloaded" }); await B.pg.waitForSelector(".lgx-pendbar");
  ok((await B.pg.locator(".lgx-pendbar").innerText()).includes("confirm it's yours"), "Bo's league home says a card is waiting for him");
  await B.pg.locator(".lgx-pendbar").getByRole("button", { name: "Review" }).click(); await B.pg.waitForSelector(".lgx-pending");
  await shot(B.pg, "event_confirm_390_member");
  const bAudit = await B.pg.evaluate(CONTRAST_FN, ".lgx"); ok(bAudit.n > 5 && bAudit.bad.length === 0, `member confirm view: small text ≥ 4.5:1 (${bAudit.bad.slice(0, 3).join(" | ")})`);
  await B.pg.getByRole("button", { name: "It's mine" }).click(); await B.pg.waitForSelector(".lgx-pending", { state: "detached" });
  ok(await B.pg.locator(".lgx-tr.wk", { hasText: "Bo Lee" }).count() === 1, "after Bo confirms, his card is on the weekly board");
  await B.ctx.close();

  // ---- 10. contrast in all 3 appearances + screenshots at 390 / 820 / 1280 ----
  const LS = await pg.evaluate(() => localStorage.getItem("gs:leagues"));
  const CONTRAST = CONTRAST_FN;
  for (const ap of ["coastal", "apex", "lowpower"]) {
    for (const w of [390, 820, 1280]) {
      const C = await ctxFor(sam, { w, h: w < 800 ? 900 : 900, ap, leagues: LS });
      const p = C.pg;
      await p.goto(`${base}/#/leagues/${CODE}`, { waitUntil: "domcontentloaded" }); await p.waitForSelector(".lgx-season-nm"); await p.waitForTimeout(250);
      const audit = async (label, root = ".lgx") => { const r = await p.evaluate(CONTRAST, root); ok(r.n > 5 && r.bad.length === 0, `${ap} ${w} ${label}: small text ≥ 4.5:1 (${r.n} checked) ${r.bad.slice(0, 4).join(" | ")}`); };
      const wideLayout = w >= 900;
      await audit("overview"); // LGDASH9 — the league opens on Overview; audit it, then the standings tab as before
      await p.getByRole("tab", { name: wideLayout ? "Season" : "Standings" }).click(); await p.waitForTimeout(150);
      await audit("standings");
      ok(wideLayout ? await p.locator(".lgx-cols").count() === 1 : await p.locator(".lgx-cols").count() === 0, `${ap} ${w}: ${wideLayout ? "standings + schedule side by side" : "single column with tabs"}`);
      const noHScroll = await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
      ok(noHScroll, `${ap} ${w}: no horizontal page scroll`);
      if (ap === "coastal" || w === 390) await shot(p, `standings_${w}_${ap}`);
      if (!wideLayout) await p.getByRole("tab", { name: "Schedule" }).click();
      if (ap === "coastal" && !wideLayout) await shot(p, `schedule_${w}_${ap}`);
      await p.locator(".lgx-ev", { hasText: "Week 2" }).click(); await p.waitForSelector(".lgx-board");
      await p.locator(".lgx-tr.wk", { hasText: "Sid Sub" }).click(); await p.waitForSelector(".lgx-card-wrap .scard");
      await audit("event + card");
      const clipped = await p.evaluate(() => [...document.querySelectorAll(".lgx-tr")].filter((r) => r.scrollWidth > r.clientWidth + 1).length);
      ok(clipped === 0, `${ap} ${w}: leaderboard rows not clipped`);
      if (ap === "coastal" || w === 390) await shot(p, `event_card_${w}_${ap}`);
      await p.getByRole("button", { name: "Back to season" }).click(); await p.getByRole("tab", { name: "Roster" }).click();
      await audit("roster");
      if (ap === "coastal" && w !== 390) await shot(p, `roster_${w}_${ap}`);
      await p.getByRole("button", { name: "Edit Dee Moss" }).click(); await p.waitForSelector(".lgx-sheet");
      await audit("member sheet", ".lgx-sheet");
      await p.keyboard.press("Escape");
      await p.getByRole("tab", { name: wideLayout ? "Season" : "Standings" }).click();
      await p.getByRole("button", { name: "Edit season" }).click(); await p.waitForSelector(".lgs-sheet");
      await p.locator(".lgs-sheet #lgs-sec-flights").click(); await p.waitForSelector(".lgs-sheet .lgx-opts");
      await audit("season settings", ".lgs-sheet");
      const grpClip = await p.evaluate(() => [...document.querySelectorAll(".lgx-opt")].filter((r) => r.scrollWidth > r.clientWidth + 1).length);
      ok(grpClip === 0, `${ap} ${w}: handicaps & flights options not clipped`);
      if (SHOT && ap === "coastal" && (w === 390 || w === 1280)) { await p.locator(".lgs-sheet #lgs-sec-flights").scrollIntoViewIfNeeded(); await p.screenshot({ path: join(EVID, `season_settings_${w}_${ap}.png`) }); }
      await p.keyboard.press("Escape");
      if (w === 390) { await p.goto(`${base}/#/leagues`, { waitUntil: "domcontentloaded" }); await p.waitForSelector(".lg-item"); await audit("league list"); await shot(p, `list_390_${ap}`); }
      ok(C.errs.length === 0, `${ap} ${w}: no page errors ${C.errs[0] || ""}`);
      await C.ctx.close();
    }
  }
  // ---- 11. match play league: pairings, match status + points, season settings ----
  {
    const SAMH = { "x-account-id": sam.accountId, "x-account-secret": sam.secret }; // P10-A: Sam (signed in on these pages) creates and commissions it
    const ml = await api("/api/league/create", { name: "Tuesday Match Play", tz: Intl.DateTimeFormat().resolvedOptions().timeZone }, SAMH);
    const MA = { "x-league-admin": ml.adminSecret, ...SAMH };
    const ms = (await api(`/api/league/${ml.code}/admin`, { op: "season.save", season: { name: "Match 2026", start: START, end: END, format: "match", matchPoints: { hole: 1, match: 2 }, flightMode: "none", points: [10], participation: 0, dropWorst: 0 } }, MA)).seasons[0];
    const mids = {};
    for (const [n, h] of [["Al Hart", 2], ["Bea Cole", 6], ["Cal Diaz", 12], ["Dot Ward", 14]]) { const r = await api(`/api/league/${ml.code}/admin`, { op: "member.save", member: { name: n, hcp: h } }, MA); mids[n] = r.members.find((m) => m.name === n).id; }
    const mev = (await api(`/api/league/${ml.code}/admin`, { op: "event.save", event: { seasonId: ms.id, date: TODAY, holes: 18, name: "Week 1" } }, MA)).events[0].id;
    await api(`/api/league/${ml.code}/admin`, { op: "pairings.set", eventId: mev, pairings: [{ a: mids["Al Hart"], b: mids["Bea Cole"] }, { a: mids["Cal Diaz"], b: mids["Dot Ward"] }] }, MA);
    const mr = await makeRound([{ id: "a", name: "Al Hart", hcp: 2 }, { id: "b", name: "Bea Cole", hcp: 6 }], [76, 82]);
    await api(`/api/league/${ml.code}/submit`, { roundCode: mr, eventId: mev, assign: { a: "m:" + mids["Al Hart"], b: "m:" + mids["Bea Cole"] } }, MA);
    const mr2 = await makeRound([{ id: "c", name: "Cal Diaz", hcp: 12 }, { id: "d", name: "Dot Ward", hcp: 14 }], [88, 90]);
    const mr3 = await makeRound([{ id: "c", name: "Cal Diaz", hcp: 12 }], [88], 9); // WS-LG: front nine only
    const mls = JSON.stringify([{ code: ml.code, name: "Tuesday Match Play", memberId: "", adminSecret: ml.adminSecret }]);
    for (const ap of ["coastal", "apex", "lowpower"]) {
      const C = await ctxFor(sam, { w: 390, ap, leagues: mls }); const p = C.pg;
      await p.goto(`${base}/#/leagues/${ml.code}`, { waitUntil: "domcontentloaded" }); await p.waitForSelector(".lgx-season-nm");
      if (ap === "coastal") ok((await p.locator(".lgx-season-meta").first().innerText()).includes("Match play") && (await p.locator(".lgx-season-meta").first().innerText()).includes("1 per hole + 2 per match"), "match season summary shows the points rule");
      await p.getByRole("tab", { name: "Schedule" }).click(); await p.locator(".lgx-ev", { hasText: "Week 1" }).click(); await p.waitForSelector(".lgx-matches");
      const mt = await p.locator(".lgx-match").allInnerTexts();
      if (ap === "coastal") {
        ok(mt.length === 2 && mt[0].includes("Al Hart") && /·\s\d+(\.5)?–\d+(\.5)?/.test(mt[0]) && mt[1].includes("Awaiting cards"), `matches list: result + points, and a pending match (${mt.join(" | ")})`);
        ok((await p.locator(".lgx-tr.wk:not(.lgx-th)").first().innerText()).match(/^1\s/) !== null, "weekly board ranks match points");
        ok(await p.getByRole("button", { name: "Pairings" }).count() === 1, "admin row: Pairings");
      }
      const r = await p.evaluate(CONTRAST_FN, ".lgx"); ok(r.n > 5 && r.bad.length === 0, `${ap} 390 match play: small text ≥ 4.5:1 (${r.bad.slice(0, 4).join(" | ")})`);
      ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${ap} 390 match play: no horizontal scroll`);
      await shot(p, `match_event_390_${ap}`);
      if (ap === "coastal") {
        await p.getByRole("button", { name: "Pairings" }).click(); await p.waitForSelector(".lgx-pair");
        ok(await p.locator(".lgx-pair").count() === 2, "pairings sheet lists this week's matches");
        await shot(p, "match_pairings_390_signature"); await p.keyboard.press("Escape");
        await p.getByRole("button", { name: "Back to season" }).click(); await p.getByRole("tab", { name: "Standings" }).click();
        await p.getByRole("button", { name: "Edit season" }).click(); await p.waitForSelector(".lgs-sheet");
        await p.locator(".lgs-sheet #lgs-sec-scoring").click();
        ok(await p.locator(".lgs-sheet").getByLabel("Points per hole won").inputValue() === "1" && await p.locator(".lgs-sheet").getByLabel("Points for winning the match").inputValue() === "2" && await p.locator(".lgs-sheet").getByLabel("Points for 1st place").count() === 0, "match season settings: hole + match points replace finish points");
        // Integrity 2: match format + handicap allowance live in the same group.
        const msh = p.locator(".lgs-sheet");
        ok(await msh.getByLabel("Matches").inputValue() === "singles" && await msh.getByLabel("Handicap allowance").inputValue() === "100", "match settings: singles at 100% by default");
        await msh.getByLabel("Matches").selectOption("fourball");
        ok(await msh.getByLabel("Handicap allowance").inputValue() === "90", "choosing better ball moves the allowance to its recommended 90%");
        await p.screenshot({ path: join(EVID2, "season_match_format_390_signature.png") });
        await p.keyboard.press("Escape");
        // Integrity 2: the commissioner files a round by code for a chosen week.
        await p.getByRole("tab", { name: "Schedule" }).click(); await p.locator(".lgx-ev", { hasText: "Week 1" }).click(); await p.waitForSelector(".lgx-matches");
        await p.getByRole("button", { name: "File a round" }).click(); await p.waitForSelector(".lgx-sheet");
        const fsh = p.locator(".lgx-sheet");
        await fsh.getByLabel("Round code").fill("ZZZZZ");
        await fsh.getByRole("button", { name: "File round" }).click(); await p.waitForSelector(".lgx-sheet [role=alert]");
        ok((await fsh.locator("[role=alert]").innerText()).length > 0, `file by code: an unknown round code is refused with a message (${await fsh.locator("[role=alert]").innerText()})`);
        // WS-LG: an unfinished card is refused with the golfer's missing holes; the commissioner is offered an
        // audited "File anyway — unfinished card" (not used here).
        await fsh.getByLabel("Round code").fill(mr3);
        await fsh.getByRole("button", { name: "File round" }).click(); await p.waitForSelector(".lgx-sheet [role=alert]");
        const nrTxt = await fsh.locator("[role=alert]").innerText();
        ok(/Not filed yet: Cal Diaz: no score on holes 10-18\./.test(nrTxt) && await fsh.getByRole("button", { name: /File anyway — unfinished card/ }).count() === 1, `file by code: an unfinished card is refused per golfer, with an audited override for the commissioner (${nrTxt})`);
        await p.screenshot({ path: join(EVID3, "file_round_not_ready_390_signature.png") });
        await p.evaluate(() => document.documentElement.setAttribute("data-appearance", "apex"));
        await p.screenshot({ path: join(EVID3, "file_round_not_ready_390_daylight.png") });
        await p.evaluate(() => document.documentElement.setAttribute("data-appearance", "coastal"));
        await fsh.getByLabel("Round code").fill(mr2);
        ok(await fsh.getByRole("button", { name: /File anyway/ }).count() === 0, "…changing the round code withdraws the override");
        await fsh.getByRole("button", { name: "File round" }).click(); await p.waitForSelector(".lgx-sheet [role=status]");
        ok(/Cal Diaz, Dot Ward need to confirm/.test(await fsh.locator("[role=status]").innerText()), `file by code: Cal + Dot's round files into Week 1, held for confirmation (${await fsh.locator("[role=status]").innerText()})`);
        await p.screenshot({ path: join(EVID2, "file_round_390_signature.png") });
        await fsh.getByRole("button", { name: "Done" }).click(); await p.waitForSelector(".lgx-sheet", { state: "detached" });
        await p.waitForSelector(".lgx-pendrow");
        const pend = await p.locator(".lgx-pendrow").allInnerTexts();
        ok(pend.length === 2 && pend.every((t) => /Matched by name only|Not verified on this round/.test(t)), `name alone doesn't attribute: both cards wait as unverified (${pend.join(" | ")})`);
        ok((await p.locator(".lgx-match").allInnerTexts())[1].includes("Awaiting cards"), "…and the match stays open until the commissioner confirms");
        await p.getByRole("button", { name: "Confirm Cal Diaz's card" }).click(); await p.waitForTimeout(500);
        await p.getByRole("button", { name: "Confirm Dot Ward's card" }).click(); await p.waitForTimeout(600);
        const mt2 = await p.locator(".lgx-match").allInnerTexts();
        ok(mt2.length === 2 && !mt2[1].includes("Awaiting cards") && /Cal Diaz|Dot Ward/.test(mt2[1]), `commissioner confirmation (an authenticated association) completes the match (${mt2.join(" | ")})`);
        await shot2(p, "match_after_confirm_390_signature");
      }
      ok(C.errs.length === 0, `${ap} match play: no page errors ${C.errs[0] || ""}`);
      await C.ctx.close();
    }
  }
} catch (e) { FAIL++; console.log("  FAIL: exception", e?.stack || e); try { await shot(pg, "_failure"); } catch {} }

await browser.close(); server.close(); await mf.dispose();
console.log(`P4 leagues running-app gate: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
