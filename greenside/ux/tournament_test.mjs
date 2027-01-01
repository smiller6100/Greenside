// C — Tournaments (T0/T1) RUNNING-APP gate. Drives the real Tournament screens (#/tournaments, #/t/CODE) and the
// real Round screen against the real worker (Organization + GolfRound + UserProfile in miniflare), course catalog
// served canned. Real interactions, no shortcuts on the screens under test:
//   • organizer (club manager) opens Tournaments, creates an event with the THREE decisions + shared CoursePicker,
//     turns on Gross + Net and handicap flights under More options, publishes (registration opens)
//   • a signed-in golfer enters from the event page (index prefilled from GS2), a guest enters on another phone
//   • organizer draws groups (tee times follow the interval), checks golfers in, starts (rules + handicaps frozen)
//   • golfer + guest each start with ONE tap → the everyday Round screen opens on the tournament round
//   • scores flow through the real socket protocol; live provisional leaderboard (to par, thru, T ties, my row)
//   • a row opens the golfer's card in the shared read-only Scorecard
//   • organizer finalizes from Manage → official results; golfer sees "Official result" + it lands in History once
//   • rendered small-text contrast ≥ 4.5:1 in Signature / Daylight / Battery; no horizontal scroll; no page errors
//   • screenshots (deviceScaleFactor 1) at 390 / 820 / 1280 → docs/review/tournament/
// Run from greenside/: npx vite build && npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node ux/tournament_test.mjs
import { seedCourse } from "../worker/_seed.mjs";
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
import { evidenceDir } from "./evidence_dir.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.TN_PORT), DO = (c) => ({ className: c, useSQLite: true });
const EVID = evidenceDir(ROOT, "tournament"); const SHOT = process.env.SHOTS !== "0"; if (SHOT) mkdirSync(EVID, { recursive: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;

const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
// Both courses are put into the REAL shared catalog the way golfers do it (a casual round banks its card), so the picker
// finds them there and the server's competition check has a card to judge the event by (938e477). They used to be
// canned answers of this server, which the catalog had never heard of, and publishing was then refused.
const YDS = (d) => PARS.map((par, i) => (par === 3 ? 165 : par === 5 ? 520 : 385) + i - d);
const mkCourse = (name, where, lat, lng, si, tees) => { const holes = PARS.map((par, i) => ({ num: i + 1, par, si: si[i], yards: YDS(0)[i] })); return { name, courseName: name, courseWhere: where, lat, lng, course: holes, teeName: tees[0].name, tees: tees.map(({ d, ...t }) => ({ ...t, holes: holes.map((h, i) => ({ ...h, yards: YDS(d)[i] })) })) }; };
const WANAKI = mkCourse("Wanaki Golf Course", "Menomonee Falls, WI", 43.17, -88.17, SI, [{ name: "Blue", rating: 72.3, slope: 131, d: 0 }, { name: "White", rating: 70.1, slope: 124, d: 25 }]);
// a second course for round 2 of the two-round event (per-round course snapshot)
const CEDAR = mkCourse("Cedar Ridge Golf Club", "Cedarburg, WI", 43.3, -87.98, SI.map((_, i) => SI[(i + 9) % 18]), [{ name: "Gold", rating: 71.4, slope: 128, d: 0 }]);
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".webmanifest": "application/manifest+json", ".ico": "image/x-icon" };
let ipn = 0;
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
    if (u.pathname.startsWith("/api")) {
      const c = []; for await (const x of req) c.push(x);
      const headers = { ...req.headers, "cf-connecting-ip": `203.0.113.${(++ipn) % 250 + 1}` }; // spread per-IP limits across the many test devices
      const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) });
      res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return;
    }
    let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
    res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p));
  } catch (e) { res.statusCode = 500; res.end(String(e)); }
});
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => { wss.handleUpgrade(req, socket, head, async (client) => { const early = []; let mws = null; client.on("message", (d) => { const s = typeof d === "string" ? d : d.toString(); if (mws) { try { mws.send(s); } catch {} } else early.push(s); }); try { const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade" } }); mws = r.webSocket; if (!mws) { client.close(); return; } mws.accept(); mws.addEventListener("message", (e) => { try { client.send(e.data); } catch {} }); for (const s of early.splice(0)) { try { mws.send(s); } catch {} } client.on("close", () => { try { mws.close(); } catch {} }); } catch { try { client.close(); } catch {} } }); });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const auth = (a) => (a ? { "x-account-id": a.accountId, "x-account-secret": a.secret } : {});
const api = async (p, a, body, headers = {}) => { const r = await mf.dispatchFetch(base + p, body ? { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${(++ipn) % 250 + 1}`, ...auth(a), ...headers }, body: JSON.stringify(body) } : { headers: { "cf-connecting-ip": `198.51.100.${(++ipn) % 250 + 1}`, ...auth(a), ...headers } }); return { s: r.status, ...(await r.json().catch(() => ({}))) }; };
const rnd = (n = 10) => Math.random().toString(36).slice(2, 2 + n);

// Real socket scoring (the same protocol the Round screen uses).
async function scorer(code, pid, sk) {
  const ws = (await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; const inbox = [];
  ws.accept(); ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch {} });
  const waitFor = async (pred, ms = 1500) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const hit = inbox.find(pred); if (hit) return hit; await sleep(10); } return null; };
  await sleep(20); ws.send(JSON.stringify({ type: "identify", pid, sk, rid: 1 })); await waitFor((m) => m.type === "identified");
  const score = async (player, hole, value) => { const op = { opId: "op_" + rnd(12), kind: "score", player, hole, value, scorer: "dev", seq: 1, basis: 0 }; ws.send(JSON.stringify({ type: "op", op })); return waitFor((m) => (m.type === "opAck" || m.type === "opConflict") && m.opId === op.opId); };
  return { score, close: () => { try { ws.close(); } catch {} } };
}
// gross relative to par per hole, deterministic
const cardFor = (offsets) => PARS.map((p, i) => p + (offsets[i % offsets.length] || 0));

const signup = async (u, name) => { const d = await api("/api/account/signup", null, { username: u, password: "secret123", name }); return d; };
const SAM = await signup("tnsam", "Sam Host");
const AVA = await signup("tnava", "Ava Reed");
const others = [];
for (const [u, n, idx] of [["tnben", "Ben Cole", 4.2], ["tncal", "Cal Diaz", 12.8], ["tndee", "Dee Park", 21.5], ["tneve", "Eve Lund", 8.1], ["tnfay", "Fay Ito", 15.3], ["tngus", "Gus Mora", 27.0]]) others.push({ ...(await signup(u, n)), idx });
for (const c of [WANAKI, CEDAR]) {
await seedCourse(mf, { name: c.name, where: c.courseWhere, lat: c.lat, lng: c.lng, holes: c.course, tees: c.tees, defaultTee: c.teeName });
  const { name, ...card } = c; await api("/api/round", null, { name: "Casual", players: [{ name: "A" }], formats: { gross: true }, ...card });
  const hit = ((await (await fetch(`${base}/api/courses/search?q=${encodeURIComponent(name.split(" ")[0])}`)).json()).courses || []).find((x) => x.name === name);
  ok(!!hit?.id, `${name} is in the shared catalog`);
}
const ORG = (await api("/api/org/create", SAM, { name: "Riverside Golf Club" })).orgId;
ok(!!ORG, "organizer's club exists");

const browser = await blockProductionAll(await chromium.launch());
async function ctxFor(acct, { w = 390, h = 900, ap = "coastal", init = {} } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: w < 800 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|services\.arcgis|\/api\/holemap|\/api\/weather/, (r) => r.abort());
  await ctx.addInitScript(([a, apx, extra]) => { if (!sessionStorage.getItem("__init")) { sessionStorage.setItem("__init", "1"); if (a) localStorage.setItem("gs:account", JSON.stringify(a)); localStorage.setItem("gs:appearance", apx); for (const [k, v] of Object.entries(extra || {})) localStorage.setItem(k, v); } }, [acct ? { id: acct.accountId, secret: acct.secret, name: acct.name, username: acct.username } : null, ap, init]);
  const pg = await ctx.newPage(); pg.setDefaultTimeout(9000);
  pg.on("dialog", (d) => d.accept());
  const errs = []; pg.on("pageerror", (e) => errs.push(String(e)));
  return { ctx, pg, errs };
}
const shot = async (pg, name, full = true) => { if (SHOT) await pg.screenshot({ path: join(EVID, name + ".png"), fullPage: full }); };
const CONTRAST = (root) => {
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
    const cs = getComputedStyle(el); if (el.closest("button:disabled")) return;
    if (parseFloat(cs.fontSize) >= 24) return;
    if (el.closest(".scard")) return; // the shared Scorecard has its own contrast gate
    n++; const r = ratio(el); if (r < 4.5) bad.push(`${el.className || el.tagName}:"${el.textContent.trim().slice(0, 18)}" ${r.toFixed(2)}`);
  });
  return { n, bad };
};

console.log("C tournaments running-app gate");
const S = await ctxFor(SAM);
const pg = S.pg;
let CODE = "";
// Starting and finalizing ask first, in the app's own dialog (5b5f172): the question is read, then answered with its button.
const askThen = async (button, question) => {
  await pg.getByRole("button", { name: button }).first().click();
  const d = pg.locator("[data-m9-ask] [role=alertdialog]"); await d.waitFor();
  ok(question.test(await d.innerText()), `${button}: asks first, and says what it does`);
  await d.getByRole("button", { name: button }).click(); await d.waitFor({ state: "detached" });
};
try {
  // ---- 1. organizer: hub → create (3 decisions + More options) → publish ----
  // P13: a club's tournaments are made in Course Management; the golfer's Tournaments page no longer lists the club
  await pg.goto(`${base}/#/org/tournaments`, { waitUntil: "domcontentloaded" });
  await pg.getByRole("link", { name: /New tournament/ }).waitFor();
  ok(true, "Course Management offers New tournament to a manager");
  await shot(pg, "hub_390_signature");
  await pg.getByRole("link", { name: /New tournament/ }).click();
  await pg.waitForSelector(".tn-setup");
  ok(await pg.locator(".tn-adv").count() === 0, "setup opens with only the essentials (More options collapsed)");
  await shot(pg, "setup_390_signature_essentials");
  await pg.getByLabel("Tournament name").fill("Riverside Club Championship");
  await pg.getByRole("button", { name: /Choose course/ }).click();
  await pg.locator(".cp-sheet input").fill("Wanaki"); await pg.locator(".cp-sheet .ag-row", { hasText: "Wanaki Golf Course" }).click();
  await pg.locator(".cp-tees button", { hasText: "Blue" }).click(); await pg.locator(".cp-sheet .ag-done").click();
  ok((await pg.locator(".tn-course").innerText()).includes("Blue tees") && (await pg.locator(".tn-course").innerText()).includes("72.3 / 131"), "shared CoursePicker fills course, tee, rating/slope");
  await pg.getByRole("radio", { name: /Gross \+ Net/ }).click();
  await pg.getByRole("button", { name: /More options/ }).click();
  await pg.getByRole("radio", { name: "By handicap" }).click();
  // two flights: Championship up to 12, everyone else
  await pg.getByRole("button", { name: "Remove First" }).click();
  await pg.getByLabel("Championship maximum playing handicap").fill("12");
  await pg.getByLabel("Field limit").fill("7");
  await shot(pg, "setup_390_signature_more_options");
  await pg.getByRole("button", { name: "Publish and open registration" }).click();
  await pg.waitForURL(/#\/t\/[A-Z0-9]+/);
  CODE = pg.url().split("#/t/")[1].split("?")[0];
  // T6: events now default to the consent name policy (golfers see initials unless a golfer opts in).
  // This gate asserts full names on the golfer views, so the organizer chooses "Full names" here.
  ok((await api(`/api/org/${ORG}/tournament/${CODE}/share`, SAM, { action: "settings", names: "full" })).s === 200, "organizer chooses full names for the event page");
  await pg.waitForSelector(".tn-hero .cx-title");
  ok((await pg.locator(".tn-hero .cx-title").innerText()) === "Riverside Club Championship", "published event opens with its identity");
  ok((await pg.locator(".tn-chip").first().innerText()).includes("Registration open"), "status chip: Registration open");
  ok((await pg.locator(".tn-hero-facts").innerText()).includes("Gross + Net") && (await pg.locator(".tn-hero-facts").innerText()).includes("2 flights"), "hero shows Gross + Net and flights");
  ok(await pg.getByRole("tab", { name: "Manage" }).getAttribute("aria-selected") === "true", "organizer lands on Manage before play");
  await shot(pg, "manage_390_signature_registration");

  // ---- 2. registration: other golfers (API), Ava (UI, account), Hal (UI, guest) ----
  for (const o of others.slice(0, 5)) { const r = await api(`/api/tournament/${CODE}/register`, o, { name: o.name, hcpIndex: o.idx }); ok(r.ok, `${o.name} entered`); }
  const A = await ctxFor(AVA, { init: { "gs:hcpSeed": JSON.stringify({ index: 9.4, enteredAt: Date.now(), source: "entered", synced: true }) } });
  await A.pg.goto(`${base}/#/t/${CODE}`, { waitUntil: "domcontentloaded" });
  await A.pg.waitForSelector("text=Enter this tournament");
  ok(await A.pg.getByRole("tab", { name: "Manage" }).count() === 0, "a golfer sees no Manage tab");
  await A.pg.waitForFunction(() => (document.querySelector(".tn-me input") || {}).value === "9.4", null, { timeout: 4000 }).catch(() => {});
  ok(await A.pg.locator(".tn-me input").inputValue() === "9.4", "signed-in golfer: handicap index prefilled from GS2 (not asked again)");
  ok((await A.pg.locator(".tn-who-line").innerText()).includes("Ava Reed"), "signed-in golfer: name comes from the account");
  await shot(A.pg, "registration_390_signature_golfer");
  await A.pg.getByRole("button", { name: "Enter", exact: true }).click();
  await A.pg.waitForSelector("text=You're in");
  ok(await A.pg.locator(".tn-me-facts").isVisible(), "after entering: My entry card (tee time / group / playing handicap)");

  const G = await ctxFor(null);
  await G.pg.goto(`${base}/#/t/${CODE}`, { waitUntil: "domcontentloaded" });
  await G.pg.getByRole("button", { name: "Enter as a guest on this phone" }).click();
  await G.pg.getByLabel("Your name").fill("Hal Guest");
  await G.pg.getByLabel("Handicap index").fill("18");
  await shot(G.pg, "registration_390_signature_guest");
  await G.pg.getByRole("button", { name: "Enter", exact: true }).click();
  await G.pg.waitForSelector("text=You're in");
  ok(await G.pg.evaluate((c) => !!JSON.parse(localStorage.getItem(`gs:tour:guest:${c}`) || "null")?.token, CODE), "guest holds a device pass (verified identity, not name matching)");
  // the field is now 7/7: the next golfer goes to the waitlist
  const wl = await api(`/api/tournament/${CODE}/register`, others[5], { name: others[5].name, hcpIndex: others[5].idx });
  ok(wl.ok && wl.wait, `the eighth golfer is waitlisted at capacity 7 (${JSON.stringify(wl).slice(0, 160)})`);

  // ---- 3. organizer: draw groups, check in, start ----
  await pg.reload({ waitUntil: "domcontentloaded" }); await pg.waitForSelector(".tn-roster");
  ok(await pg.locator(".tn-roster li").count() === 7, "Manage lists the 7-golfer field");
  ok((await pg.locator(".tn-wait").innerText()).includes("Gus Mora"), "waitlist shown in order");
  await pg.getByRole("button", { name: "Draw groups" }).click();
  // P14-J: the drawn field is listed by group, collapsed; open them to check golfers in
  await pg.waitForSelector(".tn-rgroups .eg");
  ok(await pg.locator(".tn-rgroups .eg").count() === 2 && await pg.getByText("Not in a group").count() === 0, "groups drawn from Manage: two groups, nobody left out");
  ok(await pg.locator('.tn-rgroups .eg-tog[aria-expanded="true"]').count() === 0, "the field's groups start collapsed");
  for (const g of await pg.locator(".tn-rgroups .eg-tog").all()) await g.click();
  ok(await pg.locator(".tn-rgroups .tn-roster li").count() === 7, "the seven golfers are inside the groups");
  await pg.getByRole("button", { name: "Check in Ava Reed" }).click();
  await pg.waitForSelector("button[aria-label='Checked in Ava Reed']");
  await pg.getByRole("button", { name: "Check in Ben Cole" }).click();
  await pg.waitForSelector("button[aria-label='Checked in Ben Cole']");
  ok(true, "pro shop check-in toggles");
  await shot(pg, "manage_390_signature_groups_drawn");
  await pg.getByRole("tab", { name: "Tee times" }).click();
  ok(await pg.locator(".tn-grp").count() === 2, "two groups (4 + 3) with tee times");
  const t1 = await pg.locator(".tn-grp .eg-note").nth(0).innerText(), t2 = await pg.locator(".tn-grp .eg-note").nth(1).innerText();
  ok(t1 !== t2 && /\d/.test(t1), `tee times follow the interval (${t1} / ${t2})`);
  await shot(pg, "groups_390_signature");
  await A.pg.reload({ waitUntil: "domcontentloaded" }); await A.pg.waitForSelector(".tn-me-facts");
  ok(/\d/.test(await A.pg.locator(".tn-me-facts div", { hasText: "Tee time" }).innerText()) && (await A.pg.locator(".tn-me").innerText()).includes("Playing with"), "golfer sees tee time, group and partners");
  ok((await A.pg.locator(".tn-me").innerText()).includes("Checked in"), "golfer sees their check-in");
  await shot(A.pg, "dashboard_390_signature_prestart_golfer");
  await pg.getByRole("tab", { name: "Manage" }).click();
  await askThen("Start tournament", /Start the tournament\?[\s\S]*rules and handicaps are locked/);
  await pg.waitForSelector(".tn-chip-live");
  // [DESK8] #23 — the event page now says exactly what the spectator board and clubhouse display say ("Live"); the old
  // "In progress" chip disagreed with the public "Live" pill for the same event.
  ok((await pg.locator(".tn-chip").first().innerText()).includes("Live"), "tournament started (Live, as on the public board)");

  // ---- 4. golfer: ONE tap → Round screen on the tournament round ----
  await A.pg.reload({ waitUntil: "domcontentloaded" });
  const startBtn = A.pg.getByRole("button", { name: "Start round" });
  await startBtn.waitFor();
  await shot(A.pg, "dashboard_390_signature_live_start");
  await startBtn.click();
  await A.pg.waitForURL(new RegExp(`#/r/${CODE}`));
  await A.pg.waitForTimeout(1200);
  const aPid = await A.pg.evaluate((c) => localStorage.getItem(`gs:me:${c}`), CODE);
  const aSk = await A.pg.evaluate(([c, p]) => localStorage.getItem(`gs:sk:${c}:${p}`), [CODE, aPid]);
  ok(!!aPid && !!aSk, "one tap stored MY scoring credential and opened the Round screen");
  ok(await A.pg.locator("body").innerText().then((t) => /Wanaki|Hole 1|HOLE 1|Par/.test(t)), "everyday Round screen shows the tournament round");
  await shot(A.pg, "round_390_signature_from_tournament", false);
  // Guest: one tap as well
  await G.pg.reload({ waitUntil: "domcontentloaded" });
  await G.pg.getByRole("button", { name: "Start round" }).click();
  await G.pg.waitForURL(new RegExp(`#/r/${CODE}`));
  const gPid = await G.pg.evaluate((c) => localStorage.getItem(`gs:me:${c}`), CODE);
  const gSk = await G.pg.evaluate(([c, p]) => localStorage.getItem(`gs:sk:${c}:${p}`), [CODE, gPid]);
  ok(!!gPid && !!gSk, "guest one-tap start works with the device pass");

  // ---- 5. live scoring (real socket protocol) ----
  const creds = [];
  for (const o of others.slice(0, 5)) { const p = await api(`/api/tournament/${CODE}/play`, o, {}); ok(p.ok && p.sk, `${o.name} has a scoring credential`); creds.push({ name: o.name, pid: p.pid, sk: p.sk }); }
  creds.push({ name: "Ava Reed", pid: aPid, sk: aSk }, { name: "Hal Guest", pid: gPid, sk: gSk });
  const plan = { "Ben Cole": [0, -1, 0, 0, 1, 0], "Cal Diaz": [1, 0, 1, 0, 0, 1], "Dee Park": [1, 1, 2, 0, 1, 1], "Eve Lund": [0, 0, 1, 0, 0, 0], "Fay Ito": [1, 1, 0, 1, 0, 1], "Ava Reed": [0, 0, 1, 0, -1, 1], "Hal Guest": [1, 2, 1, 1, 0, 1] };
  const front = { "Ben Cole": 12, "Cal Diaz": 9, "Dee Park": 14, "Eve Lund": 11, "Fay Ito": 7, "Ava Reed": 10, "Hal Guest": 9 };
  const sockets = {};
  for (const c of creds) { sockets[c.name] = await scorer(CODE, c.pid, c.sk); const card = cardFor(plan[c.name]); for (let h = 1; h <= front[c.name]; h++) { const a = await sockets[c.name].score(c.pid, h, card[h - 1]); if (!a || a.type !== "opAck") ok(false, `${c.name} hole ${h} accepted (${a && a.type})`); } }
  // Ava's view
  await A.pg.goto(`${base}/#/t/${CODE}`, { waitUntil: "domcontentloaded" }); await A.pg.waitForSelector(".tn-lb");
  ok(await A.pg.getByRole("tab", { name: "Leaderboard" }).getAttribute("aria-selected") === "true", "during play the event opens on the leaderboard");
  ok((await A.pg.locator(".tn-board-state").innerText()).includes("provisional"), "live board is labelled provisional");
  ok(await A.pg.locator(".tn-lb-item.mine").count() === 1, "my row is highlighted");
  ok((await A.pg.getByRole("button", { name: /Resume round · thru 10/ }).count()) === 1, "resume is one tap and says where I am (thru 10)");
  const rowsTxt = await A.pg.locator(".tn-lb-item .tn-lb-row").allInnerTexts();
  ok(rowsTxt.length >= 2 && rowsTxt.every((t) => /\d|–/.test(t)), "rows show position, to par, thru, total");
  await shot(A.pg, "leaderboard_390_signature_live");
  // the hidden One Field note: Ava sits in Championship (playing hcp <= 12)
  ok((await A.pg.getByRole("radio", { name: "Championship" }).getAttribute("aria-checked")) === "true", "flight picker opens on MY flight");
  await A.pg.getByRole("radio", { name: "Gross" }).click();
  ok((await A.pg.locator(".tn-lb-th").innerText()).includes("GROSS") || (await A.pg.locator(".tn-lb-th").innerText()).toLowerCase().includes("gross"), "gross board alongside net");
  await A.pg.getByRole("radio", { name: "Net" }).click();
  await A.pg.locator(".tn-lb-item", { hasText: "Ben Cole" }).locator(".tn-lb-row").click();
  await A.pg.waitForSelector(".tn-lb-card .scard");
  ok(true, "a row opens the golfer's card in the shared Scorecard");
  await shot(A.pg, "leaderboard_390_signature_card");

  // finish every card
  for (const c of creds) { const card = cardFor(plan[c.name]); for (let h = front[c.name] + 1; h <= 18; h++) await sockets[c.name].score(c.pid, h, card[h - 1]); sockets[c.name].close(); }
  // ---- 6. organizer finalizes → official ----
  await pg.reload({ waitUntil: "domcontentloaded" }); await pg.waitForSelector(".tn-lb");
  ok(await pg.getByRole("tab", { name: "Leaderboard" }).getAttribute("aria-selected") === "true", "organizer also lands on the live leaderboard during play");
  await pg.getByRole("tab", { name: "Manage" }).click(); await pg.waitForSelector(".tn-step-card");
  ok((await pg.locator(".tn-step-card").innerText()).includes("All cards complete"), "Manage says all cards are complete");
  await shot(pg, "manage_390_signature_live");
  await askThen("Finalize results", /Finalize the results\?[\s\S]*official results and locks them/);
  await pg.waitForSelector(".tn-chip-final");
  ok((await pg.locator(".tn-chip").first().innerText()).includes("Final"), "finalized → Final");
  await pg.getByRole("tab", { name: "Leaderboard" }).click();
  ok((await pg.locator(".tn-board-state").innerText()).includes("Official results"), "board labelled Official results");
  await shot(pg, "results_390_signature_official");
  await A.pg.reload({ waitUntil: "domcontentloaded" }); await A.pg.waitForSelector(".tn-board-state.official");
  ok((await A.pg.locator(".tn-me").innerText()).includes("Official result"), "golfer sees their official result");
  await A.pg.waitForTimeout(800);
  await A.pg.goto(`${base}/#/history`, { waitUntil: "domcontentloaded" });
  await A.pg.waitForTimeout(1500);
  const hist = await A.pg.locator("body").innerText();
  ok(await A.pg.locator(".hist-row, [class*=hist] li, [class*=round-card]").count() >= 0 && (hist.match(/Wanaki Golf Course/g) || []).length === 1, "the tournament round is in the golfer's History exactly once");
  const tchip = A.pg.getByRole("button", { name: /Tournament/ }).first();
  ok(await tchip.count() > 0, "History has a Tournament filter");
  await shot(A.pg, "history_390_signature");
  ok(A.errs.length === 0 && S.errs.length === 0 && G.errs.length === 0, `no page errors ${[...A.errs, ...S.errs, ...G.errs][0] || ""}`);
  await A.ctx.close(); await G.ctx.close();

  // ---- 8. T2: a two-round event with a cut (rounds on two courses, aggregate standings, cut line, R1/R2/Total) ----
  await pg.goto(`${base}/#/tournaments/new/${ORG}`, { waitUntil: "domcontentloaded" }); await pg.waitForSelector(".tn-setup");
  await pg.getByLabel("Tournament name").fill("Riverside Two-Day Open");
  await pg.getByRole("button", { name: /Choose course/ }).click();
  await pg.locator(".cp-sheet input").fill("Wanaki"); await pg.locator(".cp-sheet .ag-row", { hasText: "Wanaki Golf Course" }).click();
  await pg.locator(".cp-tees button", { hasText: "Blue" }).click(); await pg.locator(".cp-sheet .ag-done").click();
  await pg.getByRole("radio", { name: "Gross", exact: true }).click();
  await pg.getByRole("button", { name: /More options/ }).click();
  await pg.getByRole("radio", { name: "2 rounds" }).click();
  ok(await pg.locator(".tn-later-row").count() === 1, "two rounds: one later-round row (date + course)");
  await pg.locator(".tn-later-row .tn-course").click();
  await pg.locator(".cp-sheet input").fill("Cedar"); await pg.locator(".cp-sheet .ag-row", { hasText: "Cedar Ridge Golf Club" }).click();
  await pg.locator(".cp-tees button", { hasText: "Gold" }).click().catch(() => {}); await pg.locator(".cp-sheet .ag-done").click();
  ok((await pg.locator(".tn-later-row").innerText()).includes("Cedar Ridge Golf Club"), "round 2 is set on its own course (Cedar Ridge)");
  await pg.getByRole("radio", { name: "Cut", exact: true }).click();
  await pg.getByLabel("Top", { exact: true }).fill("3");
  ok((await pg.locator(".tn-later").innerText()).toLowerCase().includes("top 3 and ties"), "cut rule reads back in plain words (top 3 and ties)");
  await pg.getByRole("radiogroup", { name: "Check-in" }).getByRole("radio", { name: "Not used" }).click();
  await pg.locator(".tn-later").scrollIntoViewIfNeeded();
  await shot(pg, "t2_setup_390_rounds_cut");
  await pg.getByRole("button", { name: "Publish and open registration" }).click();
  await pg.waitForURL(/#\/t\/[A-Z0-9]+/);
  const C2 = pg.url().split("#/t/")[1].split("?")[0];
  await pg.waitForSelector(".tn-hero .cx-title");
  ok((await pg.locator(".tn-hero-facts").innerText()).includes("2-round"), "hero says 2-round gross stroke play");
  ok((await pg.locator(".tn-hero-facts").innerText()).toLowerCase().includes("top 3"), "hero shows the cut rule");
  const field2 = [["Ben Cole", others[0], [0, 0, 0, 0, 0, -1], [1, 0, 1, 0, 1, 0]], ["Cal Diaz", others[1], [1, 0, 1, 0, 0, 0]], ["Dee Park", others[2], [1, 1, 1, 0, 1, 1]], ["Eve Lund", others[3], [0, 0, 1, 0, 0, 0], [0, 0, 0, 0, 0, 0]], ["Fay Ito", others[4], [1, 1, 0, 1, 0, 0]], ["Ava Reed", { ...AVA, idx: 9.4 }, [0, 0, 1, 0, 0, -1], [0, 0, 0, -1, 0, 0]]];
  for (const [nm, a] of field2) { const r = await api(`/api/tournament/${C2}/register`, a, { name: nm, hcpIndex: a.idx }); ok(r.ok && !r.wait, `${nm} entered the two-round event`); }
  await pg.reload({ waitUntil: "domcontentloaded" }); await pg.waitForSelector(".tn-roster");
  await pg.getByRole("button", { name: "Draw groups" }).click();
  await pg.waitForSelector(".tn-rgroups .eg"); ok(await pg.getByText("Not in a group").count() === 0, "everyone in the two-round event is drawn into a group");
  await askThen("Start tournament", /Start the tournament\?[\s\S]*rules and handicaps are locked/);
  await pg.waitForSelector(".tn-chip-live");
  ok((await pg.locator(".tn-hero").innerText()).includes("Round 1 of 2"), "hero: Round 1 of 2");
  const play2 = async (a) => { const p = await api(`/api/tournament/${C2}/play`, a, {}); return p; };
  const r1 = {};
  for (const [nm, a] of field2) { const p = await play2(a); ok(p.ok && p.sk && p.round === 1 && p.code === C2, `${nm}: round 1 credential`); r1[nm] = { ...p, s: await scorer(p.code, p.pid, p.sk) }; }
  for (const [nm, , o1] of field2) { const card = cardFor(o1); for (let h = 1; h <= 18; h++) { const a = await r1[nm].s.score(r1[nm].pid, h, card[h - 1]); if (!a || a.type !== "opAck") { ok(false, `${nm} R1 hole ${h} accepted (${a && a.type})`); break; } } r1[nm].s.close(); }
  await pg.reload({ waitUntil: "domcontentloaded" }); await pg.getByRole("tab", { name: "Manage" }).click(); await pg.waitForSelector(".tn-step-card");
  ok((await pg.locator(".tn-step-card").innerText()).includes("All cards complete") || await pg.getByRole("button", { name: "Complete round 1" }).count() === 1, "Manage offers Complete round 1 once every card is in");
  await shot(pg, "t2_manage_390_round1_done");
  await pg.getByRole("button", { name: "Complete round 1" }).click();
  await pg.waitForFunction(() => /Round 1 complete/.test(document.querySelector(".tn-step-card")?.textContent || ""));
  ok((await pg.locator(".tn-step-card").innerText()).includes("3 golfers made the cut"), "after round 1 the cut is made: 3 golfers made it");
  ok(await pg.getByRole("button", { name: "Start round 2" }).count() === 1, "next step is Start round 2");
  await shot(pg, "t2_manage_390_cut_made");
  await pg.getByRole("tab", { name: "Leaderboard" }).click(); await pg.waitForSelector(".tn-agg");
  const cutTxt = (await pg.locator(".tn-cutline").innerText()).toLowerCase();
  ok(cutTxt.includes("3 made it") && cutTxt.includes("after round 1"), `leaderboard draws the cut line (${cutTxt})`);
  ok(await pg.locator(".tn-lb-item", { hasText: "MC" }).count() === 3, "three golfers marked MC below the line");
  await shot(pg, "t2_leaderboard_390_cut_line");
  // a golfer who missed the cut cannot start round 2
  await pg.getByRole("tab", { name: "Manage" }).click();
  await pg.getByRole("button", { name: "Start round 2" }).click();
  await pg.waitForFunction(() => /Round 2/.test(document.querySelector(".tn-hero")?.textContent || "") && !/Round 1 complete/.test(document.querySelector(".tn-step-card")?.textContent || ""));
  ok((await pg.locator(".tn-hero").innerText()).includes("Round 2 of 2") && (await pg.locator(".tn-hero").innerText()).includes("Cedar Ridge Golf Club"), "hero: Round 2 of 2 on Cedar Ridge (per-round course)");
  const mc = await play2(others[1]); ok(mc.round !== 2 && mc.code === C2, `a golfer who missed the cut only reopens their round 1 card, never round 2 (${JSON.stringify(mc).slice(0, 160)})`);
  const r2 = {};
  for (const [nm, a, , o2] of field2) { if (!o2) continue; const p = await play2(a); ok(p.ok && p.sk && p.round === 2 && p.code !== C2, `${nm}: round 2 credential on the round-2 card (${p.code})`); r2[nm] = { ...p, s: await scorer(p.code, p.pid, p.sk) }; }
  for (const [nm, , , o2] of field2) { if (!o2) continue; const card = cardFor(o2); for (let h = 1; h <= 9; h++) { const a = await r2[nm].s.score(r2[nm].pid, h, card[h - 1]); if (!a || a.type !== "opAck") { ok(false, `${nm} R2 hole ${h} accepted (${a && a.type})`); break; } } }
  const A2 = await ctxFor(AVA);
  await A2.pg.goto(`${base}/#/t/${C2}`, { waitUntil: "domcontentloaded" }); await A2.pg.waitForSelector(".tn-agg");
  await A2.pg.waitForTimeout(300);
  const hdr = await A2.pg.locator(".tn-agg [role=columnheader]").allInnerTexts();
  ok(hdr.some((t) => /^R1$/i.test(t)) && hdr.some((t) => /^R2$/i.test(t)) && hdr.some((t) => /^Total$/i.test(t)), `aggregate board has R1 / R2 / Total columns (${hdr.join(",")})`);
  ok((await A2.pg.locator(".tn-board-state").innerText()).toLowerCase().includes("provisional"), "live aggregate board is provisional");
  const avaRow = await A2.pg.locator(".tn-lb-item.mine").innerText();
  ok(/\b9\b/.test(avaRow) && avaRow.includes("-1"), `my row: thru 9 of round 2, -1 total (${avaRow.replace(/\s+/g, " ")})`);
  ok(await A2.pg.locator(".tn-move").count() > 0, "movement since round 1 is shown");
  ok((await A2.pg.locator(".tn-cutline").innerText()).toLowerCase().includes("cut"), "cut line stays on the board in round 2");
  await shot(A2.pg, "t2_leaderboard_390_round2_live");
  await A2.pg.getByRole("radio", { name: "Round 2" }).click();
  ok(await A2.pg.locator(".tn-rd.sel").count() > 0, "round selector highlights the Round 2 column");
  await A2.pg.getByRole("radio", { name: "Total" }).click();
  for (const [nm, , , o2] of field2) { if (!o2) continue; const card = cardFor(o2); for (let h = 10; h <= 18; h++) await r2[nm].s.score(r2[nm].pid, h, card[h - 1]); r2[nm].s.close(); }
  await pg.reload({ waitUntil: "domcontentloaded" }); await pg.getByRole("tab", { name: "Manage" }).click(); await pg.waitForSelector(".tn-step-card");
  await askThen("Finalize results", /Finalize the results\?[\s\S]*official results and locks them/);
  await pg.waitForSelector(".tn-chip-final");
  await pg.getByRole("tab", { name: "Leaderboard" }).click(); await pg.waitForSelector(".tn-board-state.official");
  const rows2 = await pg.locator(".tn-lb-item .tn-lb-row").allInnerTexts();
  ok(/Ava Reed/.test(rows2[0] || "") && /-3/.test(rows2[0]), `official: Ava wins at -3 over two rounds (${(rows2[0] || "").replace(/\s+/g, " ")})`);
  ok(/Eve Lund/.test(rows2[1] || "") && /Ben Cole/.test(rows2[2] || ""), "official order Ava, Eve, Ben; MC golfers below");
  ok(await pg.locator(".tn-cutline").count() === 1, "the official board keeps the cut line above the MC golfers");
  await shot(pg, "t2_results_390_official");
  for (const w of [820, 1280]) {
    const o = await ctxFor(SAM, { w });
    await o.pg.goto(`${base}/#/t/${C2}`, { waitUntil: "domcontentloaded" }); await o.pg.waitForSelector(".tn-agg"); await o.pg.waitForTimeout(200);
    ok(await o.pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${w}: two-round results, no horizontal page scroll`);
    const r = await o.pg.evaluate(CONTRAST, ".tn-frame"); ok(r.n > 5 && r.bad.length === 0, `${w} two-round results: small text ≥ 4.5:1 (${r.n}) ${r.bad.slice(0, 4).join(" | ")}`);
    await shot(o.pg, `t2_results_${w}_official`, w === 1280);
    ok(o.errs.length === 0, `${w} two-round: no page errors ${o.errs[0] || ""}`);
    await o.ctx.close();
  }
  await A2.pg.reload({ waitUntil: "domcontentloaded" }); await A2.pg.waitForSelector(".tn-board-state.official");
  ok((await A2.pg.locator(".tn-me").innerText()).includes("Official result"), "golfer sees the official two-round result");
  await A2.pg.waitForTimeout(800);
  await A2.pg.goto(`${base}/#/history`, { waitUntil: "domcontentloaded" }); await A2.pg.waitForTimeout(1500);
  const h2 = await A2.pg.locator("body").innerText();
  ok((h2.match(/Riverside Two-Day Open · Round 1/g) || []).length === 1 && (h2.match(/Riverside Two-Day Open · Round 2/g) || []).length === 1, "History lists each played round once, under the tournament name");
  await shot(A2.pg, "t2_history_390");
  ok(A2.errs.length === 0 && S.errs.length === 0, `two-round: no page errors ${[...A2.errs, ...S.errs][0] || ""}`);
  await A2.ctx.close();

  // ---- 7. appearances × widths: contrast, layout, screenshots ----
  for (const ap of ["coastal", "apex", "lowpower"]) {
    for (const w of [390, 820, 1280]) {
      const golfer = await ctxFor(AVA, { w, h: 900, ap });
      const p = golfer.pg;
      await p.goto(`${base}/#/t/${CODE}`, { waitUntil: "domcontentloaded" }); await p.waitForSelector(".tn-lb"); await p.waitForTimeout(200);
      const audit = async (label, root = ".tn-frame") => { const r = await p.evaluate(CONTRAST, root); ok(r.n > 5 && r.bad.length === 0, `${ap} ${w} ${label}: small text ≥ 4.5:1 (${r.n} checked) ${r.bad.slice(0, 4).join(" | ")}`); };
      await audit("results (golfer)");
      ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${ap} ${w}: no horizontal page scroll`);
      ok(await p.evaluate(() => [...document.querySelectorAll(".tn-lb-row")].filter((r) => r.scrollWidth > r.clientWidth + 1).length) === 0, `${ap} ${w}: leaderboard rows not clipped`);
      if (w >= 1100) ok(await p.evaluate(() => getComputedStyle(document.querySelector(".tn-cols")).display === "grid"), `${ap} ${w}: my entry beside the boards`);
      if (ap === "coastal" || w === 390) await shot(p, `results_${w}_${ap}`);
      await p.getByRole("tab", { name: "Groups" }).click(); await audit("groups");
      if (ap === "coastal" && w !== 390) await shot(p, `groups_${w}_${ap}`, false);
      if (w === 390 || w === 1280) {
        await p.goto(`${base}/#/tournaments`, { waitUntil: "domcontentloaded" }); await p.waitForSelector(".tn-li");
        ok((await p.locator(".tn-li").allInnerTexts()).some((t) => t.includes("Riverside Club Championship")), `${ap} ${w} hub: the golfer's own tournament is listed`);
        await audit("hub");
        if (w === 390 && ap !== "coastal") await shot(p, `hub_390_${ap}`);
      }
      ok(golfer.errs.length === 0, `${ap} ${w}: no page errors ${golfer.errs[0] || ""}`);
      await golfer.ctx.close();

      const org = await ctxFor(SAM, { w, h: 900, ap });
      const q = org.pg;
      await q.goto(`${base}/#/t/${CODE}?cm=${ORG}`, { waitUntil: "domcontentloaded" }); await q.waitForSelector(".tn-lb"); // P13 G (737d2b7): the club's address opens the club's controls
      await q.getByRole("tab", { name: "Manage" }).click(); await q.waitForSelector(".tn-rgroups .eg");
      for (const g of await q.locator(".tn-rgroups .eg-tog").all()) await g.click(); await q.waitForSelector(".tn-roster"); // P14-J: open the groups so their rows are checked too
      const r = await q.evaluate(CONTRAST, ".tn-frame"); ok(r.n > 5 && r.bad.length === 0, `${ap} ${w} manage: small text ≥ 4.5:1 (${r.n}) ${r.bad.slice(0, 4).join(" | ")}`);
      if (w === 1280) await q.getByRole("button", { name: /Event history/ }).click();
      if (ap === "coastal" && w !== 390) await shot(q, `manage_${w}_${ap}`, w === 1280);
      if (w === 390 && ap !== "coastal") await shot(q, `manage_390_${ap}`);
      await q.getByRole("button", { name: "Manage Ben Cole" }).click(); await q.waitForSelector(".tn-sheet");
      const rs = await q.evaluate(CONTRAST, ".tn-sheet"); ok(rs.n > 3 && rs.bad.length === 0, `${ap} ${w} golfer sheet: small text ≥ 4.5:1 ${rs.bad.slice(0, 4).join(" | ")}`);
      await q.keyboard.press("Escape");
      if (w === 390 || w === 1280) {
        await q.goto(`${base}/#/tournaments/new/${ORG}`, { waitUntil: "domcontentloaded" }); await q.waitForSelector(".tn-setup");
        await q.getByRole("button", { name: /More options/ }).click();
        const rr = await q.evaluate(CONTRAST, ".tn-frame"); ok(rr.n > 5 && rr.bad.length === 0, `${ap} ${w} setup: small text ≥ 4.5:1 ${rr.bad.slice(0, 4).join(" | ")}`);
        if (ap === "coastal" && w === 1280) await shot(q, `setup_1280_${ap}`);
        // P13 G: the club's own list is in Course Management; the golfer's list is checked from the golfer's phone above
        await q.goto(`${base}/#/org/tournaments`, { waitUntil: "domcontentloaded" }); await q.getByText("Riverside Two-Day Open").first().waitFor();
        const rh = await q.evaluate(CONTRAST, ".cm-content"); ok(rh.n > 3 && rh.bad.length === 0, `${ap} ${w} club list: small text ≥ 4.5:1 ${rh.bad.slice(0, 4).join(" | ")}`);
      }
      ok(org.errs.length === 0, `${ap} ${w} organizer: no page errors ${org.errs[0] || ""}`);
      await org.ctx.close();
    }
  }
} catch (e) { FAIL++; console.log("  FAIL: exception", e?.stack || e); try { await shot(pg, "_failure"); } catch {} }

await browser.close(); server.close(); await mf.dispose();
console.log(`C tournaments running-app gate: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
