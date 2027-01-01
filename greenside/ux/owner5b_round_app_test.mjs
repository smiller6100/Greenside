// OWNER5B — running-app gate for the Round.tsx follow-up (REAL backend: miniflare Worker + GolfRound / Organization DOs).
//
// PREMIUM #10  A golfer reopening a round they have scored lands on the Hole, on THEIR next unscored hole
//              (holes 1-6 scored -> Hole 7; a gap at 7 with 8 scored -> Hole 7; all 18 scored -> Hole 18). A spectator
//              and a fresh round land on the Scorecard, as they landed on the Leaderboard before (P16 B-2). The editor never opens by itself (OWNER-3/4).
// PREMIUM #11  The bottom "Play" tab (ROUND8: was "Scorecard") opens the scoring view (Hole), the "Scorecard" segment
//              (ROUND8: was "Full Card") opens the scorecard, and the editor opens only from a Scorecard cell.
// TOUR7        A tournament round opened by code (#/r/CODE) with no identity shows the tournament's own sheet
//              (event name, "I'm playing in this event", "Watch"), never the everyday "Join the outing" sheet:
//              an entered account opens its own card; an unknown device gets the reason + "Open the event page";
//              Watch is the spectator view.
// PREMIUM #38  The fairway/putts tracking control is a real switch (role=switch, aria-checked), left-aligned with a
//              constant label; "scratch" is shown only for a 0 handicap ("no stroke here" otherwise).
// Tap targets  Round hole view controls >= 44x44 at 390 and 320 (share/chat/edit, bottom tabs, quick-score,
//              fairway, putts, clear, the tracking switch), nothing overflows sideways, quick-score buttons never
//              overlap or leave their card.
// Screenshots -> docs/review/owner5b/ at 390x844 and 320x568, signature + daylight.
// Run (after `npx vite build` + the worker bundle): node ux/owner5b_round_app_test.mjs   (port: O5B_PORT, default 8963)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { evidenceDir } from "./evidence_dir.mjs";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { blockProduction } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) { PASS++; } else { FAIL++; console.log("  FAIL:", m); } };
const _t0 = Date.now(); const log = (...a) => console.log("[" + ((Date.now() - _t0) / 1000).toFixed(1) + "s]", ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.O5B_PORT), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "owner5b"); mkdirSync(SHOTS, { recursive: true });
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

// ---- seed: one 18-hole card; everyday rounds in several states; one started tournament ----
const PARS = [4, 4, 4, 3, 4, 4, 5, 4, 4, 4, 4, 4, 3, 4, 4, 5, 4, 4];
const SIS = [7, 3, 11, 1, 15, 5, 17, 9, 13, 8, 4, 12, 2, 16, 6, 18, 14, 10];
const card = PARS.map((par, i) => ({ num: i + 1, par, yards: 390, si: SIS[i] }));
const LAT0 = 43.17, LNG0 = -88.145;
const mkRound = (name) => post("/api/round", null, { name, courseName: "Compass GC", customCard: { reason: "test scorecard" }, lat: LAT0, lng: LNG0, teeName: "White", players: [{ id: "p1", name: "Sam Rivera", hcp: 10 }, { id: "p2", name: "Alex Reed", hcp: 0 }], course: card, formats: { net: true } });
async function scoreRound(code, holesP1, holesP2 = holesP1) {
  const ws = (await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; ws.accept(); await sleep(60);
  for (const n of holesP1) ws.send(JSON.stringify({ type: "score", playerId: "p1", hole: n, strokes: PARS[n - 1] }));
  for (const n of holesP2) ws.send(JSON.stringify({ type: "score", playerId: "p2", hole: n, strokes: PARS[n - 1] + 1 }));
  await sleep(500); try { ws.close(); } catch {}
}
const R = {
  thru6: await mkRound("Resume Thru Six"), gap7: await mkRound("Resume With Gap"), all18: await mkRound("Resume Finished"),
  fresh: await mkRound("Fresh Round"), taps: await mkRound("Tap Targets"),
};
await scoreRound(R.thru6.code, [1, 2, 3, 4, 5, 6]);
await scoreRound(R.gap7.code, [1, 2, 3, 4, 5, 6, 8, 9], [1, 2, 3]);
await scoreRound(R.all18.code, card.map((c) => c.num));
await scoreRound(R.taps.code, [1, 2, 3, 4, 5, 6]);
ok(Object.values(R).every((r) => r.code && r.adminToken), "setup: five everyday rounds");

const signup = async (username, name) => post("/api/account/signup", null, { username, password: "secret123", name });
const SAM = await signup("o5bsam", "Sam Rivera"), ALEX = await signup("o5balex", "Alex Reed"), BO = await signup("o5bbo", "Bo Larsen"), CY = await signup("o5bcy", "Cy Moreau");
const accOf = (a, name, username) => ({ id: a.accountId, secret: a.secret, name, username });
const ORG = (await post("/api/org/create", SAM, { name: "Compass Golf Club" })).orgId;
const TCOURSE = { customCard: { reason: "test scorecard" }, id: "cmp1", name: "Compass GC", where: "Test", teeName: "White", layout: "18", holeNums: card.map((h) => h.num), pars: PARS, si: SIS, yards: card.map((h) => h.yards), rating: 72.0, slope: 125, lat: LAT0, lng: LNG0 };
const TCODE = (await post(`/api/org/${ORG}/tournament`, SAM, { cfg: { name: "Compass Open", startsAt: Date.now() + 2 * 3600000, tz: "America/Chicago" } })).code;
const tadmin = (b) => post(`/api/org/${ORG}/tournament/${TCODE}/admin`, SAM, b);
await tadmin({ action: "config", patch: { course: TCOURSE, capacity: 8, groupSize: 2 } });
await tadmin({ action: "publish" });
for (const [a, n, idx] of [[SAM, "Sam Rivera", 10], [ALEX, "Alex Reed", 14], [BO, "Bo Larsen", 4], [CY, "Cy Moreau", 8]]) await post(`/api/tournament/${TCODE}/register`, a, { name: n, hcpIndex: idx });
await tadmin({ action: "drawGroups", order: "handicap" });
const tst = await tadmin({ action: "start" });
ok(!!TCODE && tst.ok, `setup: tournament started (${TCODE})`);
log("seeded", Object.values(R).map((r) => r.code).join(","), TCODE);

const browser = await chromium.launch();
const TIMES = { open: [], sheet: [], entrant: [] }; const med = (a) => a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : null;
// who: "p1" (golfer), "spectator" (claimed, no identity), "none" (first visit), "account" (signed in, no round identity)
async function open(code, { width = 390, height = 844, appearance = "coastal", who = "p1", acct = null, admin = "" } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, timezoneId: "UTC" });
  await blockProduction(ctx); // the production site is never contacted from a test: HTTP and the live-socket fallback (ux/p12_netguard.mjs)
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|services\.arcgis/, (r) => r.abort());
  await ctx.route(/\/api\/holemap/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"available":false}' }));
  await ctx.route(/\/api\/weather/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"ok":false}' }));
  await ctx.addInitScript(([c, w, ap, acc, tok]) => {
    if (sessionStorage.getItem("__init")) return; sessionStorage.setItem("__init", "1");
    if (ap !== "coastal") localStorage.setItem("gs:appearance", ap);
    if (acc) localStorage.setItem("gs:account", JSON.stringify(acc));
    if (w === "p1") { localStorage.setItem(`gs:me:${c}`, "p1"); localStorage.setItem(`gs:claimed:${c}`, "1"); }
    if (w === "spectator") localStorage.setItem(`gs:claimed:${c}`, "1");
    if (tok) { localStorage.setItem(`gs:creator:${c}`, "1"); localStorage.setItem(`gs:admin:${c}`, tok); }
  }, [code, who, appearance, acct, admin]);
  const pg = await ctx.newPage(); pg.setDefaultTimeout(10000);
  const errs = []; pg.on("pageerror", (e) => errs.push(String(e).slice(0, 160)));
  const t0 = Date.now();
  await pg.goto(`${base}/#/r/${code}`, { waitUntil: "domcontentloaded", timeout: 20000 });
  await pg.waitForSelector("nav.tabs", { timeout: 15000 }).catch(() => {});
  TIMES.open.push(Date.now() - t0);
  await pg.waitForTimeout(700);
  return { ctx, pg, errs };
}
const landing = (pg) => pg.evaluate(() => ({
  tab: (document.querySelector("nav.tabs button.on")?.textContent || "").trim(),
  hole: (document.querySelector(".holehead .hnum")?.textContent || "").trim(),
  editor: !!document.querySelector(".score-editor"),
  seg: [...document.querySelectorAll(".seg-btn.on, .seg button.on")].map((b) => (b.textContent || "").trim()).join("|"),
}));
const shot = async (pg, name) => { if (SHOT) await pg.screenshot({ path: join(SHOTS, name), type: "jpeg", quality: 62 }); };
const COMBOS = [[390, 844, "coastal"], [390, 844, "apex"], [320, 568, "coastal"], [320, 568, "apex"]];

// ---------- PREMIUM #10 — resume lands on the golfer's next hole ----------
for (const [key, want] of [["thru6", "Hole 7"], ["gap7", "Hole 7"]]) {
  const { ctx, pg, errs } = await open(R[key].code);
  const L = await landing(pg);
  ok(L.tab === "Hole", `#10 ${key}: reopening lands on the Hole (got "${L.tab}")`);
  ok(L.hole === want, `#10 ${key}: lands on ${want} (got "${L.hole}")`);
  ok(!L.editor, `#10 ${key}: no score editor opens by itself (OWNER-3/4)`);
  ok(!errs.length, `#10 ${key}: no page errors (${errs.join(" | ")})`);
  await ctx.close();
}
{ // a spectator and a golfer with no scores yet land on the Scorecard, as they landed on the Leaderboard before (P16 B-2)
  let o = await open(R.thru6.code, { who: "spectator" }); let L = await landing(o.pg);
  ok(L.tab === "Scorecard", `#10 spectator lands on the Scorecard (got "${L.tab}")`); await o.ctx.close();
  o = await open(R.fresh.code); L = await landing(o.pg);
  ok(L.tab === "Scorecard", `#10 fresh round (no scores yet) lands on the Scorecard (got "${L.tab}")`); await o.ctx.close();
  // P7 (aee419a): a complete card stays on the Scorecard too: its next action is the results and "Submit to league".
  o = await open(R.all18.code); L = await landing(o.pg);
  ok(L.tab === "Scorecard" && !L.editor, `#10 all18: a complete card lands on the Scorecard (got "${L.tab}")`); await o.ctx.close();
}
for (const [w, h, ap] of COMBOS) {
  const { ctx, pg } = await open(R.thru6.code, { width: w, height: h, appearance: ap });
  await shot(pg, `resume_hole7_${ap}_${w}x${h}.jpg`);
  await ctx.close();
}

// ---------- PREMIUM #11 — Hole -> Hole view; Scorecard -> scorecard; editor only from a Scorecard cell ----------
{
  const { ctx, pg } = await open(R.fresh.code);
  await pg.locator("nav.tabs button", { hasText: "Hole" }).click();
  await pg.waitForSelector(".holehead", { timeout: 6000 }).catch(() => {});
  let L = await landing(pg);
  ok(L.hole === "Hole 1" && !L.editor, `#11 Hole opens the scoring view, no editor (hole "${L.hole}")`);
  await pg.locator(".oc-nav button", { hasText: "Scorecard" }).click();
  await pg.waitForSelector(".scard-tap", { timeout: 6000 }).catch(() => {});
  ok(await pg.locator(".scard-tap").count() > 0, "#11 Scorecard opens the scorecard");
  ok(!(await landing(pg)).editor, "#11 opening Scorecard opens no editor");
  await pg.locator(".scard-tap").first().click();
  await pg.waitForSelector(".score-editor", { timeout: 5000 }).catch(() => {});
  ok(await pg.locator(".score-editor").count() === 1, "#11 a Scorecard cell opens the editor (OWNER-3)");
  await ctx.close();
}

// ---------- TOUR7 — a tournament round opened by code shows the tournament's own entry path ----------
for (const [w, h, ap] of COMBOS) {
  const ts = Date.now();
  const { ctx, pg, errs } = await open(TCODE, { width: w, height: h, appearance: ap, who: "none" });
  await pg.waitForSelector(".tjs", { timeout: 8000 }).catch(() => {});
  TIMES.sheet.push(Date.now() - ts - 700);
  const s = await pg.evaluate(() => {
    const sh = document.querySelector(".tjs"); const r = (e) => { const b = e.getBoundingClientRect(); return { w: b.width, h: b.height, r: b.right, b: b.bottom }; };
    return { sheet: !!sh, title: (sh?.querySelector("h3")?.textContent || "").trim(), txt: document.body.innerText,
      outingSelect: !!document.querySelector(".sheet select"), btns: sh ? [...sh.querySelectorAll("button")].map((b) => ({ t: (b.textContent || "").trim(), ...r(b) })) : [],
      sw: document.documentElement.scrollWidth, vw: innerWidth };
  });
  const tag = `${w} ${ap}`;
  ok(s.sheet && /Compass Open/.test(s.title), `TOUR7 ${tag}: tournament sheet titled with the event (got "${s.title}")`);
  ok(!/Join the outing/.test(s.txt) && !s.outingSelect && !/Pick your foursome/.test(s.txt), `TOUR7 ${tag}: no everyday "Join the outing" sheet / foursome picker`);
  ok(s.btns.some((b) => /I'm playing in this event/.test(b.t)) && s.btns.some((b) => b.t === "Watch"), `TOUR7 ${tag}: offers "I'm playing in this event" and "Watch" (${s.btns.map((b) => b.t).join(" / ")})`);
  ok(s.btns.every((b) => b.h >= 44 && b.r <= s.vw + 0.5), `TOUR7 ${tag}: sheet buttons >= 44 px tall and on screen`);
  ok(s.sw <= s.vw, `TOUR7 ${tag}: no sideways scroll`);
  await shot(pg, `tour_sheet_${ap}_${w}x${h}.jpg`);
  // unknown device: the entrant flow says why and points to the event page
  await pg.getByRole("button", { name: "I'm playing in this event" }).click();
  await pg.waitForSelector(".tjs-err", { timeout: 6000 }).catch(() => {});
  const e = await pg.evaluate(() => ({ err: (document.querySelector(".tjs-err")?.textContent || "").trim(), link: document.querySelector(".tjs-err .tjs-link")?.getBoundingClientRect().height || 0 }));
  ok(/not entered/i.test(e.err) && /Open the event page/.test(e.err) && e.link >= 44, `TOUR7 ${tag}: an unknown device gets the reason + a 44 px "Open the event page" (${e.err.slice(0, 90)})`);
  await shot(pg, `tour_sheet_not_entered_${ap}_${w}x${h}.jpg`);
  if (w === 390 && ap === "coastal") {
    await pg.locator(".tjs-link").click(); await pg.waitForTimeout(500);
    ok(pg.url().endsWith(`#/t/${TCODE}`), `TOUR7: "Open the event page" goes to the tournament (${pg.url().split("#")[1]})`);
  }
  ok(!errs.length, `TOUR7 ${tag}: no page errors (${errs.join(" | ")})`);
  await ctx.close();
}
{ // Watch -> spectator view
  const { ctx, pg } = await open(TCODE, { who: "none" });
  await pg.waitForSelector(".tjs", { timeout: 8000 }).catch(() => {});
  await pg.getByRole("button", { name: "Watch" }).click(); await pg.waitForTimeout(400);
  const s = await pg.evaluate((c) => ({ sheet: !!document.querySelector(".modal .sheet"), me: localStorage.getItem(`gs:me:${c}`), claimed: localStorage.getItem(`gs:claimed:${c}`), tab: (document.querySelector("nav.tabs button.on")?.textContent || "").trim() }), TCODE);
  ok(!s.sheet && !s.me && s.claimed === "1" && s.tab === "Scorecard", `TOUR7 Watch: spectator view on the Scorecard, no identity (${JSON.stringify(s)})`);
  await ctx.close();
}
{ // an entered golfer (signed in) -> their own card through the existing entrant flow
  const { ctx, pg, errs } = await open(TCODE, { who: "none", acct: accOf(SAM, "Sam Rivera", "o5bsam") });
  await pg.waitForSelector(".tjs", { timeout: 8000 }).catch(() => {});
  const te = Date.now();
  await pg.getByRole("button", { name: "I'm playing in this event" }).click();
  await pg.waitForFunction(() => !document.querySelector(".tjs") && !!document.querySelector(".pcard.self"), null, { timeout: 8000 }).catch(() => {});
  TIMES.entrant.push(Date.now() - te);
  await pg.waitForTimeout(600);
  const s = await pg.evaluate((c) => ({ sheet: !!document.querySelector(".modal .sheet"), me: localStorage.getItem(`gs:me:${c}`), sk: Object.keys(localStorage).some((k) => k.startsWith(`gs:sk:${c}:`)),
    tab: (document.querySelector("nav.tabs button.on")?.textContent || "").trim(), hole: (document.querySelector(".holehead .hnum")?.textContent || "").trim(), self: !!document.querySelector(".pcard.self"), hash: location.hash }), TCODE);
  ok(!s.sheet && !!s.me && s.sk, `TOUR7 entrant: identity + scoring credential stored, sheet closed (${JSON.stringify({ me: s.me, sk: s.sk })})`);
  ok(s.tab === "Hole" && /^Hole \d+$/.test(s.hole) && s.self && s.hash === `#/r/${TCODE}`, `TOUR7 entrant: lands on their own card (${s.tab}, ${s.hole}, self card ${s.self})`);
  ok(!errs.length, `TOUR7 entrant: no page errors (${errs.join(" | ")})`);
  await shot(pg, "tour_entrant_card_signature_390x844.jpg");
  // the in-place identity carries the scoring credential: a quick-score tap lands in the tournament round (server)
  const hn = Number((s.hole.match(/\d+/) || [])[0]);
  await pg.locator(".pcard.self .sp-q", { hasText: /^4$/ }).evaluate((b) => b.click()); await pg.waitForTimeout(1200);
  const srv = await get(`/api/round/${TCODE}`, SAM);
  ok(srv.scores && srv.scores[s.me] && srv.scores[s.me][hn] === 4, `TOUR7 entrant: a score entered right after "I'm playing" is accepted by the tournament round (hole ${hn}: ${JSON.stringify(srv.scores?.[s.me]?.[hn])})`);
  // reopening keeps the identity (no sheet) and still lands on the card
  await pg.reload({ waitUntil: "domcontentloaded" }); await pg.waitForSelector("nav.tabs"); await pg.waitForTimeout(700);
  ok(await pg.locator(".tjs").count() === 0, "TOUR7 entrant: reopening shows no entry sheet");
  await ctx.close();
}

// ---------- PREMIUM #38 + tap targets on the hole view ----------
for (const [w, h, ap] of COMBOS) {
  const { ctx, pg, errs } = await open(R.taps.code, { width: w, height: h, appearance: ap });
  await pg.waitForSelector(".pcard", { timeout: 6000 }).catch(() => {});
  const tag = `${w} ${ap}`;
  const m = await pg.evaluate(() => {
    const vis = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(e).visibility !== "hidden"; };
    const sz = (sel) => [...document.querySelectorAll(sel)].filter(vis).map((e) => { const b = e.getBoundingClientRect(); return { sel, w: Math.round(b.width * 10) / 10, h: Math.round(b.height * 10) / 10 }; });
    const all = [".topbar-right .gearbtn", "nav.tabs button", ".pcard .sp-q", ".pcard .sp-step", ".pcard .sp-clear", ".fwb", ".pbtn", ".statstoggle", ".holehead .nav"].flatMap(sz);
    const st = document.querySelector(".statstoggle"); const line = document.querySelector(".statline");
    // quick-score buttons: no overlap with each other, inside their card
    let qOverlap = 0, qOut = 0;
    for (const card of document.querySelectorAll(".pcard")) {
      const cb = card.getBoundingClientRect(); const qs = [...card.querySelectorAll(".sp-q, .sp-step, .sp-num, .sp-clear, .fwb, .pbtn")].filter(vis).map((e) => e.getBoundingClientRect());
      for (const a of qs) { if (a.left < cb.left - 0.5 || a.right > cb.right + 0.5) qOut++; for (const b of qs) if (a !== b && a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) qOverlap++; }
    }
    const phs = [...document.querySelectorAll(".dots .ph")].map((e) => (e.textContent || "").trim());
    return { all, qOverlap, qOut, sw: document.documentElement.scrollWidth, vw: innerWidth,
      sw38: st ? { role: st.getAttribute("role"), checked: st.getAttribute("aria-checked"), text: (st.textContent || "").trim(), left: st.getBoundingClientRect().left - line.getBoundingClientRect().left } : null, phs };
  });
  const small = m.all.filter((x) => x.w < 44 || x.h < 44);
  ok(m.all.length >= 10 && !small.length, `taps ${tag}: every round hole-view control >= 44x44 (${small.map((x) => `${x.sel} ${x.w}x${x.h}`).slice(0, 6).join(", ") || m.all.length + " checked"})`);
  ok(!m.qOverlap && !m.qOut, `taps ${tag}: score + stat controls never overlap or leave their card (overlaps ${m.qOverlap}, outside ${m.qOut})`);
  ok(m.sw <= m.vw, `taps ${tag}: no sideways scroll (${m.sw} > ${m.vw})`);
  ok(m.sw38 && m.sw38.role === "switch" && m.sw38.checked === "true" && m.sw38.text === "Track fairways & putts" && m.sw38.left < 2, `#38 ${tag}: tracking is a left-aligned switch with a constant label (${JSON.stringify(m.sw38)})`);
  ok(!m.phs.includes("scratch here") && m.phs.includes("no stroke here") && m.phs.includes("scratch"), `#38 ${tag}: "scratch" only for the 0-handicap golfer (${m.phs.join(" / ")})`);
  await shot(pg, `hole_controls_${ap}_${w}x${h}.jpg`);
  if (w === 390 && ap === "coastal") {
    await pg.locator(".statstoggle").evaluate((b) => b.click()); await pg.waitForTimeout(200);
    const off = await pg.evaluate(() => ({ c: document.querySelector(".statstoggle")?.getAttribute("aria-checked"), strip: document.querySelectorAll(".statstrip").length }));
    ok(off.c === "false" && off.strip === 0, `#38 switch off hides the stat rows (${JSON.stringify(off)})`);
    await shot(pg, "hole_controls_tracking_off_signature_390x844.jpg");
    await pg.locator(".statstoggle").evaluate((b) => b.click()); await pg.waitForTimeout(200);
  }
  ok(!errs.length, `taps ${tag}: no page errors (${errs.join(" | ")})`);
  await ctx.close();
}

{ // the same mid-session identity change on an everyday round: "Join this round" -> pick a name -> score. Before the
  // OWNER5B useRound fix the re-identify carried no request id, its ack was ignored, and the score stayed pending.
  const fr = await post("/api/round", null, { name: "Claim Midway", courseName: "Compass GC", customCard: { reason: "test scorecard" }, teeName: "White", players: [{ id: "p1", name: "Sam Rivera", hcp: 10 }, { id: "p2", name: "Alex Reed", hcp: 0 }], course: card, formats: { net: true } });
  const { ctx, pg } = await open(fr.code, { who: "none" });
  await pg.locator(".claimlist button", { hasText: "Alex Reed" }).click(); await pg.waitForTimeout(400);
  await pg.locator("nav.tabs button", { hasText: "Hole" }).click(); await pg.waitForSelector(".pcard.self .sp-q");
  await pg.locator(".pcard.self .sp-q", { hasText: /^5$/ }).evaluate((b) => b.click()); await pg.waitForTimeout(1200);
  const srv = await get(`/api/round/${fr.code}`);
  ok(srv.scores?.p2?.[1] === 5, `mid-session claim (everyday): a score right after picking a name reaches the round (${JSON.stringify(srv.scores?.p2)})`);
  await ctx.close();
}
{ // a 44 px quick-score tap records the score for that golfer only (no editor) — on a separate round, so the resume
  // landing checked above is not moved on
  const { ctx, pg } = await open(R.fresh.code);
  await pg.locator("nav.tabs button", { hasText: "Hole" }).click(); await pg.waitForSelector(".pcard .sp-q");
  await pg.locator(".pcard").first().locator(".sp-q", { hasText: /^5$/ }).evaluate((b) => b.click()); await pg.waitForTimeout(500);
  const after = await pg.evaluate(() => ({ v: (document.querySelector(".pcard .sp-num .sp-val")?.textContent || "").trim(), ed: !!document.querySelector(".score-editor") }));
  ok(after.v === "5" && !after.ed, `taps: quick-score 5 records 5 with no editor (${JSON.stringify(after)})`);
  await ctx.close();
}

log(`timing (median ms, 390/320, no CPU throttle): round open -> tabs ${med(TIMES.open)}; tournament sheet visible ${med(TIMES.sheet)}; "I'm playing" -> own card ${med(TIMES.entrant)}`);
await browser.close(); server.close(); await mf.dispose();
console.log(`\nOWNER5B round app gate: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
