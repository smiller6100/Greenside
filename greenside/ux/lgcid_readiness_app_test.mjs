// LGCID — running app: league readiness keeps confirmed server completeness, known unsynced operations and unknown /
// stale device sync status apart, in the API and on screen. Real browser + real IndexedDB outbox + real GolfRound and
// League DOs (miniflare, TEST_MODE for the aging seam only).
//   1  a phone identifies with its per-install device id, checks in clean; the commissioner's File a round sheet says
//      "Ready to file · Cards complete on the server · the other phone has checked in with nothing unsent"
//   2  that phone goes away and its check-in ages past 10 minutes: "Phone not checked in · Cards complete on the
//      server · Ben Ross's phone hasn't checked in since <time>" (never "synced")
//   3  the phone reopens the round (reconnect): it re-reports and the sheet is back to "Ready to file"
//   4  known unsynced (another phone reported 2 unsent scores) and incomplete cards are shown as such
//   5  commissioner files over an unknown phone: refused, "File anyway — a phone hasn't checked in", reason prompt,
//      filed and noted; the player's own Submit to league sheet offers the same acknowledgement
// Screenshots (390x844 signature + daylight, 1280 signature) -> docs/review/lgcid/. Port: LGCID_PORT (default 18951).
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { autoAnswerAsk } from "./m9_ask.mjs";
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
import { evidenceDir } from "./evidence_dir.mjs";

let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.LGCID_PORT), DO = (c) => ({ className: c, useSQLite: true });
const EVID = evidenceDir(ROOT, "lgcid"); const SHOT = process.env.SHOTS !== "0"; if (SHOT) mkdirSync(EVID, { recursive: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY", TEST_MODE: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => {
  wss.handleUpgrade(req, socket, head, async (client) => {
    const early = []; let mws = null;
    client.on("message", (d) => { const s = typeof d === "string" ? d : d.toString(); if (mws) { try { mws.send(s); } catch {} } else early.push(s); });
    try { const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade" } }); mws = r.webSocket; if (!mws) { client.close(); return; } mws.accept(); mws.addEventListener("message", (e) => { try { client.send(e.data); } catch {} }); mws.addEventListener("close", () => { try { client.close(); } catch {} }); for (const s of early.splice(0)) { try { mws.send(s); } catch {} } client.on("close", () => { try { mws.close(); } catch {} }); } catch { try { client.close(); } catch {} }
  });
});
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const J = async (r) => { const t = await r.text(); try { return { status: r.status, ...JSON.parse(t) }; } catch { return { status: r.status }; } };
const api = (p, body, headers = {}) => mf.dispatchFetch(base + p, body ? { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) } : { headers }).then(J);
const until = async (fn, pred, n = 400) => { for (let i = 0; i < n; i++) { const v = await fn(); if (pred(v)) return v; await sleep(25); } return null; };
const ns = await mf.getDurableObjectNamespace("GOLF_ROUND");
const verify = async (code, dev = "") => (await ns.get(ns.idFromName(code)).fetch("https://do/league-verify", { method: "POST", body: JSON.stringify({ dev }) })).json();
const devOf = async (code, label) => ((await verify(code)).devices || []).find((d) => d.label === label);
const sock = async (code) => { const ws = (await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; ws.accept(); const msgs = []; ws.addEventListener("message", (e) => { try { msgs.push(JSON.parse(e.data)); } catch {} }); return { ws, msgs, send: (o) => ws.send(JSON.stringify(o)) }; };
const course = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1, yards: 380 }));
const cnt = (s) => Object.values(s.scores || {}).reduce((n, c) => n + Object.keys(c || {}).length, 0);
async function round(players, upto) {
  const r = await api("/api/round", { name: "League night", noClubAssist: true, courseName: "Wanaki GC", players, course, formats: { net: true } });
  const h = await sock(r.code);
  let n = 0; for (const p of players) for (let i = 1; i <= (upto[p.id] ?? 18); i++) { n++; h.send({ type: "score", playerId: p.id, hole: i, strokes: 4 + (p.id.charCodeAt(0) % 2) }); }
  await until(() => api(`/api/round/${r.code}`), (s) => cnt(s.state || s) >= n);
  h.ws.close();
  return r;
}
const today = new Date().toISOString().slice(0, 10);
const addDays = (d, k) => new Date(Date.parse(d + "T12:00:00Z") + k * 86400000).toISOString().slice(0, 10);

// P10-A: a league is created by a signed-in GS2 account, which is its commissioner; that account is signed in on the admin page.
const cmA = await api("/api/account/create", { name: "League Commissioner" });
const COMM = { id: cmA.accountId, secret: cmA.secret, name: "League Commissioner" }, CMH = { "x-account-id": cmA.accountId, "x-account-secret": cmA.secret };
const L = await api("/api/league/create", { name: "Tuesday Night League", tz: "UTC" }, CMH);
const A = { "x-league-admin": L.adminSecret, "x-league-client": "2", ...CMH };
const sid = (await api(`/api/league/${L.code}/admin`, { op: "season.save", season: { name: "Summer", start: addDays(today, -30), end: addDays(today, 30), format: "net", points: [10, 8, 6], participation: 1, dropWorst: 0, flightMode: "none", bands: [{ name: "A", max: null }], subsCount: true } }, A)).seasons[0].id;
await api(`/api/league/${L.code}/admin`, { op: "event.save", event: { seasonId: sid, date: today, holes: 18, name: "Week 1" } }, A);
// P10-A2: joining a league needs a GS2 account — Amy and Ben join signed in (Amy's phone is signed in to her account).
const mkAcct = async (name) => { const d = await api("/api/account/create", { name }); return { acc: { id: d.accountId, secret: d.secret, name }, H: { "x-account-id": d.accountId, "x-account-secret": d.secret } }; };
const AMYA = await mkAcct("Amy Day"), BENA = await mkAcct("Ben Ross");
const amy = await api(`/api/league/${L.code}/join`, { name: "Amy Day" }, AMYA.H); const benJ = await api(`/api/league/${L.code}/join`, { name: "Ben Ross" }, BENA.H);
ok(!!amy.memberToken && !!benJ.memberToken, "setup: Amy and Ben join the league signed in");
const R = await round([{ id: "a1", name: "Amy Day", hcp: 10 }, { id: "b1", name: "Ben Ross", hcp: 8 }], {});
const RP = await round([{ id: "a2", name: "Amy Day", hcp: 10 }, { id: "b2", name: "Ben Ross", hcp: 8 }], {});
const RI = await round([{ id: "a3", name: "Amy Day", hcp: 10 }, { id: "b3", name: "Ben Ross", hcp: 8 }], { b3: 16 });

const browser = await blockProductionAll(await chromium.launch());
const errs = [];
const mkCtx = async (w, h, init) => {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|services\.arcgis|\/api\/holemap|\/api\/weather/, (r) => r.abort());
  await ctx.addInitScript(init.fn, init.arg);
  return ctx;
};
try {
  // ---- 1. Ben's phone: identifies with its device id, checks in clean ----
  const benCtx = await mkCtx(390, 844, { fn: ([c]) => { localStorage.setItem(`gs:me:${c}`, "b1"); localStorage.setItem(`gs:claimed:${c}`, "1"); }, arg: [R.code] });
  let ben = await benCtx.newPage(); ben.on("pageerror", (e) => errs.push(String(e)));
  const frames = []; benCtx.on("page", () => {}); const watch = (p) => p.on("websocket", (ws) => ws.on("framesent", (f) => { try { frames.push(JSON.parse(typeof f.payload === "string" ? f.payload : f.payload.toString())); } catch {} }));
  watch(ben);
  await ben.goto(`${base}/#/r/${R.code}`, { waitUntil: "load" });
  await until(async () => frames, (fr) => fr.some((x) => x.type === "syncReport"));
  const benDev = await ben.evaluate(() => localStorage.getItem("gs:deviceId"));
  const idf = frames.find((x) => x.type === "identify");
  ok(!!benDev && idf?.dev === benDev && idf.pid === "b1", "the app identifies with its per-install device id, tied to its seat (b1)");
  ok(/^[0-9a-f-]{36}$/.test(benDev), "the device id is a random UUID (no personal data)");
  ok(await until(() => devOf(R.code, "Ben Ross's phone"), (d) => d?.state === "clean"), "the round records Ben's phone as checked in clean");

  // ---- commissioner: File a round sheet ----
  const adminLs = JSON.stringify([{ code: L.code, name: "Tuesday Night League", memberId: "", adminSecret: L.adminSecret }]);
  const openSheet = async (p) => {
    await p.goto(`${base}/#/leagues/${L.code}`, { waitUntil: "load" }); await p.waitForSelector(".lgx-season-nm", { timeout: 15000 });
    const tab = p.getByRole("tab", { name: "Schedule" }); if (await tab.count()) await tab.click();
    else { const season = p.getByRole("tab", { name: "Season" }); if (await season.count()) await season.click(); } // LGDASH9 — wide screens open on Overview; the schedule is on Season
    await p.locator(".lgx-ev", { hasText: "Week 1" }).first().click(); await p.getByRole("button", { name: "File a round" }).waitFor({ timeout: 10000 });
    await p.getByRole("button", { name: "File a round" }).click(); await p.waitForSelector(".lgx-sheet");
    return p.locator(".lgx-sheet");
  };
  const readyFor = async (sh, code, state) => {
    await sh.getByLabel("Round code").fill("");
    await sh.getByLabel("Round code").fill(code);
    const box = sh.locator("[data-testid=league-readiness]");
    await box.waitFor({ timeout: 8000 }).catch(() => {});
    for (let i = 0; i < 40 && (await box.getAttribute("data-state").catch(() => null)) !== state; i++) await sleep(100);
    return { state: await box.getAttribute("data-state").catch(() => null), text: (await box.innerText().catch(() => "")).replace(/\s+/g, " ") };
  };
  const shots = async (p, name, both = true) => {
    if (!SHOT) return;
    await p.screenshot({ path: join(EVID, `${name}_390_signature.png`) });
    if (both) { await p.evaluate(() => document.documentElement.setAttribute("data-appearance", "apex")); await p.screenshot({ path: join(EVID, `${name}_390_daylight.png`) }); await p.evaluate(() => document.documentElement.setAttribute("data-appearance", "coastal")); }
  };
  const admCtx = await mkCtx(390, 844, { fn: ([ls, a]) => { if (!sessionStorage.getItem("__i")) { sessionStorage.setItem("__i", "1"); localStorage.setItem("gs:leagues", ls); localStorage.setItem("gs:account", JSON.stringify(a)); } }, arg: [adminLs, COMM] });
  const adm = await admCtx.newPage(); adm.on("pageerror", (e) => errs.push(String(e)));
  adm.on("dialog", (d) => (d.type() === "prompt" ? d.accept("Ben's phone was off; card checked with him") : d.accept()));
  await autoAnswerAsk(adm, "Ben's phone was off; card checked with him"); // MODAL9: league reason / confirm prompts are in-app dialogs now
  let sh = await openSheet(adm);
  let r = await readyFor(sh, R.code, "confirmed");
  ok(r.state === "confirmed" && /Ready to file/.test(r.text) && /Cards complete on the server · the other phone has checked in with nothing unsent \(latest \d{1,2}:\d\d (am|pm)\)/.test(r.text) && /1 of 1 other phone checked in/.test(r.text), `confirmed: ${r.text}`);
  await shots(adm, "readiness_confirmed");

  // ---- 2. Ben's phone goes away; its check-in ages past 10 minutes ----
  await ben.close();
  const s2 = await sock(R.code); s2.send({ type: "__test_age_dev", dev: benDev, ms: 11 * 60000 }); await until(async () => s2.msgs, (m) => m.some((x) => x.type === "__test_aged")); s2.ws.close();
  ok((await devOf(R.code, "Ben Ross's phone"))?.why === "stale", "after 11 minutes without a check-in the phone is 'unknown (stale)', not clean");
  r = await readyFor(sh, R.code, "unknown");
  ok(r.state === "unknown" && /Phone not checked in/.test(r.text) && /Cards complete on the server · Ben Ross's phone hasn't checked in since \d{1,2}:\d\d (am|pm)/.test(r.text) && !/synced/i.test(r.text) && /1 unknown/.test(r.text), `unknown: ${r.text}`);
  await shots(adm, "readiness_unknown");

  // ---- 3. Ben reopens the round: reconnect re-reports ----
  ben = await benCtx.newPage(); watch(ben); ben.on("pageerror", (e) => errs.push(String(e)));
  const n0 = frames.length;
  await ben.goto(`${base}/#/r/${R.code}`, { waitUntil: "load" });
  await until(async () => frames.slice(n0), (fr) => fr.some((x) => x.type === "syncReport" && x.dev === benDev));
  ok(frames.slice(n0).some((x) => x.type === "syncReport" && JSON.stringify(x.pend) === "{}"), "on reconnect the phone re-reports its (empty) outbox");
  ok(await until(() => devOf(R.code, "Ben Ross's phone"), (d) => d?.state === "clean"), "…and is clean again");
  r = await readyFor(sh, R.code, "confirmed");
  ok(r.state === "confirmed", `the sheet is back to Ready to file (${r.text})`);

  // ---- 4. known unsynced; incomplete ----
  const p4 = await sock(RP.code); p4.send({ type: "identify", pid: "b2", rid: 1, dev: "test-dev-ben-p" }); await until(async () => p4.msgs, (m) => m.some((x) => x.type === "identified"));
  p4.send({ type: "syncReport", dev: "test-dev-ben-p", pend: { b2: 2 } }); await until(() => devOf(RP.code, "Ben Ross's phone"), (d) => d?.state === "pending");
  r = await readyFor(sh, RP.code, "unsynced");
  ok(r.state === "unsynced" && /Scores still on a phone/.test(r.text) && /2 scores on another phone haven't reached the round/.test(r.text) && /1 with unsent scores/.test(r.text), `unsynced: ${r.text}`);
  await shots(adm, "readiness_unsynced");
  r = await readyFor(sh, RI.code, "incomplete");
  ok(r.state === "incomplete" && /Card not finished/.test(r.text) && /Cards not complete on the server · 1 golfer has holes with no score/.test(r.text) && /Ben Ross: no score on holes 17 and 18/.test(r.text), `incomplete: ${r.text}`);
  await shots(adm, "readiness_incomplete", false);
  p4.ws.close();

  // ---- 5. commissioner files over an unknown phone (audited) ----
  await ben.close();
  const s5 = await sock(R.code); s5.send({ type: "__test_age_dev", dev: benDev, ms: 11 * 60000 }); await until(async () => s5.msgs, (m) => m.some((x) => x.type === "__test_aged")); s5.ws.close();
  r = await readyFor(sh, R.code, "unknown");
  await sh.getByRole("button", { name: "File round" }).click(); await adm.waitForSelector(".lgx-sheet [role=alert]");
  const alertTxt = await sh.locator("[role=alert]").innerText();
  ok(/Not filed yet: the cards are complete on the server, but a phone in the round hasn.t checked in/.test(alertTxt) && await sh.getByRole("button", { name: /File anyway — a phone hasn't checked in/ }).count() === 1, `refused while a phone is unknown, with an audited 'file anyway' (${alertTxt})`);
  ok(await sh.locator("[data-testid=league-readiness] .lgr-list").count() === 0, "after the refusal the readiness line is compact (the alert lists each golfer; no duplicate list)");
  await shots(adm, "readiness_unknown_refused");
  await sh.getByRole("button", { name: /File anyway — a phone hasn't checked in/ }).click();
  await adm.waitForSelector(".lgx-sheet [role=status]");
  const fin = await sh.locator("[role=status]").innerText();
  ok(/Filed while a phone in the round hadn't checked in/.test(fin), `filed and noted (${fin})`);
  const st = await api(`/api/league/${L.code}/state`, null, A);
  const E = st.events.find((e) => e.name === "Week 1");
  const au = [...E.audit].reverse().find((a) => a.op === "readiness.unverified");
  ok(au?.reason === "Ben's phone was off; card checked with him" && /hasn't checked in since/.test(au.detail) && Object.values(E.pending).concat(Object.values(E.results)).some((x) => x.sync === "unverified"), "the acknowledgement, the reason and the unknown phone are in the week's history; the card is stored sync 'unverified'");
  await shots(adm, "readiness_unknown_filed", false);
  // 1280 view of the confirmed/unknown sheet for the desktop check
  const wide = await admCtx.newPage(); await wide.setViewportSize({ width: 1280, height: 860 });
  const shw = await openSheet(wide); r = await readyFor(shw, RP.code, "unsynced");
  if (SHOT) await wide.screenshot({ path: join(EVID, "readiness_unsynced_1280_signature.png") });
  ok(r.state === "unsynced", "1280: the readiness line renders in the desktop sheet");
  await wide.close();

  // ---- the player's own Submit to league sheet (Amy) ----
  const R5 = await round([{ id: "a5", name: "Amy Day", hcp: 10 }, { id: "b5", name: "Ben Ross", hcp: 8 }], {});
  const old = await sock(R5.code); old.send({ type: "op", op: { opId: "o5", kind: "score", playerId: "b5", hole: 18, value: 5, scorer: "test-dev-old-5", seq: 0, basis: 1 } });
  await until(async () => old.msgs, (m) => m.some((x) => x.opId === "o5")); old.ws.close();
  const amyLs = JSON.stringify([{ code: L.code, name: "Tuesday Night League", memberId: amy.memberId, memberToken: amy.memberToken }]);
  const amyCtx = await mkCtx(390, 844, { fn: ([c, ls, a]) => { localStorage.setItem(`gs:me:${c}`, "a5"); localStorage.setItem(`gs:claimed:${c}`, "1"); localStorage.setItem("gs:leagues", ls); localStorage.setItem("gs:account", JSON.stringify(a)); }, arg: [R5.code, amyLs, AMYA.acc] });
  const ap = await amyCtx.newPage(); ap.on("pageerror", (e) => errs.push(String(e)));
  await ap.goto(`${base}/#/r/${R5.code}`, { waitUntil: "load" }); await ap.waitForTimeout(1200);
  await ap.locator(".leaguesubmit").click();
  const box = ap.locator(".sheet [data-testid=league-readiness]"); await box.waitFor({ timeout: 8000 });
  const t5 = (await box.innerText()).replace(/\s+/g, " ");
  ok(await box.getAttribute("data-state") === "unknown" && /1 phone hasn't checked in since/.test(t5), `player sheet: unknown before submitting (${t5})`);
  await ap.locator(".sheet .sharebig", { hasText: "Tuesday Night League" }).click();
  await ap.waitForSelector(".lgr-ack");
  const m5 = await ap.locator(".sheet .hint").innerText();
  ok(/Not filed yet: the cards are complete on the server, but a phone in the round hasn.t checked in/.test(m5), `player: refused with an honest reason (${m5})`);
  if (SHOT) { await ap.screenshot({ path: join(EVID, "submit_sheet_unknown_390_signature.png") }); await ap.evaluate(() => document.documentElement.setAttribute("data-appearance", "apex")); await ap.screenshot({ path: join(EVID, "submit_sheet_unknown_390_daylight.png") }); await ap.evaluate(() => document.documentElement.setAttribute("data-appearance", "coastal")); }
  await ap.locator(".lgr-ack").click();
  await ap.waitForSelector("text=/Filed while a phone in the round hadn't checked in/");
  ok(true, "player acknowledges: filed and noted");
  ok(errs.length === 0, `no page errors ${errs[0] || ""}`);
} catch (e) { FAIL++; console.log("  FAIL: exception", e?.stack || e); }
await browser.close(); server.close(); await mf.dispose();
console.log(`LGCID readiness (running app): ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
