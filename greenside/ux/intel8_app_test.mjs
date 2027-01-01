// [INTEL8] Running-app gate: the Live Course summary is honest about UNPROVEN cross-format associations.
// Real worker (miniflare) + real built SPA (dist/) + Chromium. Seeds a Ryder Cup singles match (account seats) shared by
// its commissioner and an everyday round shared by one of its golfers. After ONE common hole the two are not proven to
// be one group: staff see both, with a "possible duplicate ... unconfirmed" note (never a silent merge). After three
// aligned holes the association is proven: the note is replaced by "counted once". Checked at 390 / 1280 (signature,
// daylight, battery) and 320 with larger text: contrast >= 4.5:1, no overflow, no codes on screen; render timings.
// Build first (from greenside/):  npx vite build && npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
// Run:                            node ux/intel8_app_test.mjs        (INTEL8_PORT to change the port)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
import { evidenceDir } from "./evidence_dir.mjs";

const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.INTEL8_PORT), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "intel8"); mkdirSync(SHOTS, { recursive: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; res.setHeader("content-type", r.headers.get("content-type") || "application/json"); res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
// P10-A: leagues and Ryder Cups can only be created by a signed-in GS2 account (server-enforced).
const creatorAcct = async (name = "Creator") => { const d = await (await mf.dispatchFetch(base + "/api/account/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) })).json(); return { id: d.accountId, accountId: d.accountId, secret: d.secret, name }; };

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const signup = async (u, n) => J(await mf.dispatchFetch(`${base}/api/account/signup`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: u, password: "secret123", name: n }) }));
const H = (a) => ({ "x-account-id": a.accountId, "x-account-secret": a.secret, "content-type": "application/json" });
const post = async (p, a, b) => J(await mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: a ? H(a) : { "content-type": "application/json" }, body: JSON.stringify(b || {}) }));
const get = async (p, a) => J(await mf.dispatchFetch(`${base}${p}`, { headers: a ? H(a) : {} }));
async function sock(path) {
  const res = await mf.dispatchFetch(`${base}${path}`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; const inbox = []; ws.accept();
  ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  const waitFor = async (pred, ms = 3000) => { const t = Date.now(); while (Date.now() - t < ms) { const m = inbox.find(pred); if (m) return m; await sleep(15); } return null; };
  return { ws, inbox, waitFor, last: () => [...inbox].reverse().find((m) => m.type === "state")?.state };
}

// ---------------- seed ----------------
const owner = await signup("i8owner", "Sam");
const hal = await signup("i8hal", "Hal"), kim = await signup("i8kim", "Kim");
const orgId = (await post("/api/org/create", owner, { name: "Meadowbrook Golf Club" })).orgId;
await post(`/api/org/${orgId}/pace-settings`, owner, { acceptShared: true, targetMin18: 255 });
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 4, 5, 4, 4, 3, 4, 5];
const LAT = 43.0731, LNG = -89.4012;
const course = PARS.map((par, i) => ({ num: i + 1, par, si: i + 1 }));
const LOC = { courseName: "Meadowbrook", customCard: { reason: "test scorecard" }, lat: LAT, lng: LNG };
const cc = await post("/api/cup/create", await creatorAcct(), { name: "Members Cup", course: { customCard: { reason: "test scorecard" }, name: "Meadowbrook", lat: LAT, lng: LNG, holes: course }, roster: [{ id: "acct_" + hal.accountId, name: "Hal Hunt", hcp: 5, team: "A" }, { id: "acct_" + kim.accountId, name: "Kim Kerr", hcp: 6, team: "B" }] });
const cws = await sock(`/api/cup/${cc.code}/connect`); await sleep(120);
cws.ws.send(JSON.stringify({ type: "sessionAdd", token: cc.adminToken, name: "Singles", format: "singles" })); await sleep(150);
cws.ws.send(JSON.stringify({ type: "matchAdd", token: cc.adminToken, sessionId: cws.last()?.sessions?.[0]?.id, sideA: ["acct_" + hal.accountId], sideB: ["acct_" + kim.accountId] })); await sleep(150);
const mid = cws.last()?.matches?.[0]?.id;
ok(!!mid && (await post(`/api/cup/${cc.code}/pace-share`, null, { orgId, token: cc.adminToken })).ok, "commissioner shares the Cup");
const ev = await post("/api/round", null, { name: "Hal & Kim", ...LOC, course, players: [{ id: "p1", name: "Hal Hunt", hcp: 5 }, { id: "p2", name: "Kim Kerr", hcp: 6 }] });
ok((await post(`/api/round/${ev.code}/pace-share`, hal, { orgId, token: ev.adminToken })).ok, "Hal shares the everyday round signed in");
const es = await sock(`/api/round/${ev.code}/connect`); es.ws.send(JSON.stringify({ type: "identify", pid: "p1", token: ev.adminToken, rid: 1 })); await es.waitFor((m) => m.type === "identified" || m.type === "state");
const scoreHole = async (i) => { // Cup hole POSITION i (0-based) and everyday hole i + 1, together
  cws.ws.send(JSON.stringify({ type: "score", token: cc.adminToken, matchId: mid, slot: "acct_" + hal.accountId, hole: i, value: 4, reqId: "a" + i }));
  cws.ws.send(JSON.stringify({ type: "score", token: cc.adminToken, matchId: mid, slot: "acct_" + kim.accountId, hole: i, value: 5, reqId: "b" + i }));
  es.ws.send(JSON.stringify({ type: "score", playerId: "p1", hole: i + 1, strokes: 4 })); es.ws.send(JSON.stringify({ type: "score", playerId: "p2", hole: i + 1, strokes: 5 }));
  await sleep(250);
};
await scoreHole(0);
const b0 = await get(`/api/org/${orgId}/board`, owner);
ok(b0.ok && b0.intel?.dedup?.uncertain === 1 && b0.intel.dedup.groups === 0, `after one hole: not proven, marked uncertain (${JSON.stringify(b0.intel?.dedup)})`);

// ---------------- browser ----------------
const browser = await blockProductionAll(await chromium.launch());
const ctxFor = async (acc, width, height, mode = "coastal") => {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|maptiler|mapbox/, (r) => r.abort());
  await ctx.addInitScript((a) => { try { if (a.acc) localStorage.setItem("gs:account", JSON.stringify(a.acc)); if (a.mode && a.mode !== "coastal") localStorage.setItem("gs:appearance", a.mode); else localStorage.removeItem("gs:appearance"); } catch { /* */ } }, { acc: acc ? { id: acc.accountId, secret: acc.secret, name: acc.name || "Golfer", username: acc.username } : null, mode });
  return ctx;
};
const CONTRAST = (sels) => {
  const parse = (s) => { s = String(s || ""); let m = s.match(/rgba?\(([^)]+)\)/); if (m) { const p = m[1].split(/[ ,/]+/).filter(Boolean).map(parseFloat); return [p[0], p[1], p[2], p[3] === undefined ? 1 : p[3]]; } m = s.match(/color\(srgb ([^)]+)\)/); if (m) { const p = m[1].split(/[ /]+/).filter(Boolean).map(parseFloat); return [p[0] * 255, p[1] * 255, p[2] * 255, p[3] === undefined ? 1 : p[3]]; } return null; };
  const over = (t, b) => { const a = t[3]; return [t[0] * a + b[0] * (1 - a), t[1] * a + b[1] * (1 - a), t[2] * a + b[2] * (1 - a), 1]; };
  const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const L = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  const ratio = (a, b) => { const x = L(a), y = L(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const out = [];
  for (const sel of sels) for (const el of Array.from(document.querySelectorAll(sel)).slice(0, 8)) {
    if (!el.textContent.trim() || el.getBoundingClientRect().width === 0) continue;
    const layers = []; let n = el; let op = 1;
    while (n && n.nodeType === 1) { const cs = getComputedStyle(n); op *= parseFloat(cs.opacity || "1"); let c = parse(cs.backgroundColor); if ((!c || c[3] === 0) && /gradient/.test(cs.backgroundImage || "")) c = parse(cs.backgroundImage); if (c && c[3] > 0) { layers.push(c); if (c[3] >= 0.999) break; } n = n.parentElement; }
    let bg = [255, 255, 255, 1]; for (let i = layers.length - 1; i >= 0; i--) bg = over(layers[i], bg);
    let fg = parse(getComputedStyle(el).color) || [0, 0, 0, 1]; fg = over([fg[0], fg[1], fg[2], fg[3] * op], bg);
    out.push({ sel, text: el.textContent.trim().slice(0, 30), r: Math.round(ratio(fg, bg) * 100) / 100 });
  }
  return out;
};
const timings = {};
const timed = async (label, pg, hash, sel) => {
  const t0 = Date.now();
  await pg.goto(`${base}/${hash}`, { waitUntil: "domcontentloaded", timeout: 30000 });
  await pg.waitForSelector(sel, { timeout: 15000 }).catch(() => null);
  const ms = Date.now() - t0;
  const lt = await pg.evaluate(() => (performance.getEntriesByType("longtask") || []).length).catch(() => 0);
  timings[label] = { ms, longTasks: lt };
  return ms;
};

// how many groups of each format the list shows, checked against the count above it
const shown = async (pg) => { const r = await pg.evaluate(() => { const o = {}; for (const e of document.querySelectorAll(".lc-row, .cm-gtable tbody tr")) { const k = e.dataset.src || e.querySelector("[data-src]")?.getAttribute("data-src"); o[k] = (o[k] || 0) + 1; } return { o, n: Number(document.querySelector('[data-testid="live-course"]').dataset.groups) }; }); ok(Object.values(r.o).reduce((a, b) => a + b, 0) === r.n, `the list and the count agree (${JSON.stringify(r)})`); return r.o; };
const live = async (w, h, mode, tag) => {
  const ctx = await ctxFor(owner, w, h, mode); const pg = await ctx.newPage();
  await timed(`live_${tag}_${w}_${mode}`, pg, "#/org/live", '[data-testid="lc-sum"]');
  await pg.waitForFunction(() => Number(document.querySelector('[data-testid="live-course"]')?.dataset.groups) > 0, null, { timeout: 10000 }).catch(() => {});
  await pg.getByRole("button", { name: "Groups and pace" }).click(); await sleep(300);
  return { ctx, pg };
};
// ===== 1. Uncertain: both groups shown, the note explains =====
for (const [w, h] of [[390, 844], [1280, 860]]) for (const mode of ["coastal", "apex", "lowpower"]) {
  const { ctx, pg } = await live(w, h, mode, "uncertain");
  const note = pg.locator(".inav-unsure");
  ok(await note.count() === 1, `[${w}/${mode}] the possible-duplicate note is shown`);
  const txt = await note.innerText().catch(() => "");
  ok(/^Possibly the same golfers, counted twice:/.test(txt) && /Ryder Cup/.test(txt) && /Everyday/i.test(txt), `[${w}/${mode}] note names the formats and says nothing was merged (${txt.replace(/\s+/g, " ").slice(0, 160)})`);
  const chips = await shown(pg);
  ok(chips.cup === 1 && chips.everyday === 1, `[${w}/${mode}] both groups counted (${JSON.stringify(chips)})`);
  const cr = await pg.evaluate(CONTRAST, [".inav-unsure", ".lc-sum b", ".lc-sum span"]);
  const bad = cr.filter((x) => x.r < 4.5);
  ok(cr.length >= 3 && !bad.length, `[${w}/${mode}] note contrast >= 4.5:1 (${bad.map((x) => x.text + " " + x.r).join("; ") || "min " + Math.min(...cr.map((x) => x.r))})`);
  ok(await pg.evaluate(() => { const s = document.querySelector('.inav-unsure') || document.querySelector('.lc'); return !!s && s.scrollWidth <= s.clientWidth + 1; }), `[${w}/${mode}] summary does not overflow`);
  const body = await pg.evaluate(() => document.body.innerText);
  ok(!body.includes(cc.code) && !body.includes(ev.code), `[${w}/${mode}] no shared code on screen`);
  await pg.locator(".lc").screenshot({ path: join(SHOTS, `${w === 1280 ? "desktop_1280" : "mobile_390"}_${mode}_live_summary_uncertain.png`) }).catch(() => {});
  if (mode !== "lowpower") await pg.screenshot({ path: join(SHOTS, `${w === 1280 ? "desktop_1280" : "mobile_390"}_${mode}_live_uncertain.png`) });
  await ctx.close();
}
{ // 320 px + larger text
  const { ctx, pg } = await live(320, 700, "coastal", "uncertain320");
  // larger text: the summary's 12-12.5 px text at 16 px (~130%), applied once (not compounded per nesting level)
  await pg.addStyleTag({ content: ".inav-unsure, .inav-unsure *{font-size:16px !important}" }); await sleep(200);
  ok(await pg.evaluate(() => { const s = document.querySelector(".inav-unsure"); return !!s && s.getBoundingClientRect().right <= window.innerWidth + 1 && s.scrollWidth <= s.clientWidth + 1; }), "320 px + larger text: the note wraps, nothing clipped");
  await pg.locator(".lc").screenshot({ path: join(SHOTS, "mobile_320_signature_live_summary_uncertain_largetext.png") }).catch(() => {});
  await ctx.close();
}
// ===== 2. Proven after three aligned holes: counted once, no uncertain note =====
await scoreHole(1); await scoreHole(2);
const b1 = await get(`/api/org/${orgId}/board`, owner);
ok(b1.intel?.dedup?.groups === 1 && !b1.intel.dedup.uncertain, `after three aligned holes: proven and folded (${JSON.stringify(b1.intel?.dedup)})`);
for (const mode of ["coastal", "apex"]) {
  const { ctx, pg } = await live(390, 844, mode, "proven");
  ok(await pg.locator(".inav-unsure").count() === 0, `[390/${mode}] proven: no possible-duplicate note`);
  const chips = await shown(pg);
  ok(chips.cup === 1 && !chips.everyday, `[390/${mode}] the Cup match once (${JSON.stringify(chips)})`);
  await pg.locator(".lc").screenshot({ path: join(SHOTS, `mobile_390_${mode}_live_summary_proven.png`) }).catch(() => {});
  await ctx.close();
}
writeFileSync(join(SHOTS, "render_timings.json"), JSON.stringify(timings, null, 2));
console.log("render timings (ms, navigation to meaningful content):", JSON.stringify(timings));
await browser.close(); server.close(); await mf.dispose();
console.log(`INTEL8 running app: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
