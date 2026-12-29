// WS-B — Ryder Cup COMMISSIONER journey + seat recovery, running app. Drives the REAL built SPA against the REAL
// worker (miniflare) with real accounts:
//   create (one screen: course & tees optional, "I'm playing" seats the signed-in commissioner from the account,
//   rules behind one Change) → invite/seed → Balance by handicap → session with an automatic name → Pair the rest
//   by handicap (one match per golfer per session) → Seats & devices: send a guest's seat link (QR/Text/Email/Copy,
//   shown once) → the golfer's phone opens it and is linked → lost phone: "New device" (confirm) signs the old
//   phone out at once and the earlier link is dead → account golfer: "Sign out device" (sign-in recovery) →
//   Start & monitor: start, then one tap opens a match → finalize: everything locked except audited corrections.
//   Phone 390 + desktop 1280, Signature / Daylight / Battery, no horizontal overflow, rendered contrast >= 4.5:1.
// Screenshots -> docs/review/cup2/ (deviceScaleFactor 1, JPEG). Needs: npx vite build + worker_bundle.mjs.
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
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "cup2"); mkdirSync(SHOTS, { recursive: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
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
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return {}; } };
let ip = 30;
const api = (p, b, h = {}) => mf.dispatchFetch(base + p, { method: b ? "POST" : "GET", headers: { "content-type": "application/json", "cf-connecting-ip": `203.0.113.${ip++}`, ...h }, body: b ? JSON.stringify(b) : undefined });
const signup = async (username, name) => J(await api("/api/account/signup", { username, password: "secret123", name }));
async function sock(code) {
  const r = await mf.dispatchFetch(`${base}/api/cup/${code}`, { headers: { Upgrade: "websocket" } });
  const ws = r.webSocket; ws.accept(); const msgs = [];
  ws.addEventListener("message", (e) => { try { msgs.push(JSON.parse(e.data)); } catch {} });
  return { ws, msgs, send: (o) => ws.send(JSON.stringify(o)), last: (t) => msgs.filter((m) => m.type === t).pop() };
}
const cupState = async (code) => J(await api(`/api/cup/${code}`));

const dana = await signup("danawsb", "Dana Commish");
const jane = await signup("janewsb", "Jane Whitfield");
ok(dana.ok && jane.ok, "setup: real accounts");
const hr = await mf.dispatchFetch(base + "/api/account/hcp", { method: "PUT", headers: { "content-type": "application/json", "x-account-id": dana.accountId, "x-account-secret": dana.secret, "cf-connecting-ip": "203.0.113.200" }, body: JSON.stringify({ index: 11.6 }) });
ok(hr.ok, "setup: Dana's handicap index (11.6) is on her account");
const DACC = { id: dana.accountId, secret: dana.secret, name: "Dana Commish", username: "danawsb" };
const JACC = { id: jane.accountId, secret: jane.secret, name: "Jane Whitfield", username: "janewsb" };

const browser = await blockProductionAll(await chromium.launch());
const newCtx = async (w, h, { acc = null, mode = "coastal", admin = null, code = null, seed = null } = {}) => {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|mapbox|maptiler/, (r) => r.abort());
  await ctx.addInitScript((a) => { try {
    if (a.acc) localStorage.setItem("gs:account", JSON.stringify(a.acc)); else localStorage.removeItem("gs:account");
    if (a.mode && a.mode !== "coastal") localStorage.setItem("gs:appearance", a.mode);
    if (a.admin) localStorage.setItem("gs:cup:" + a.code + ":token", a.admin);
    if (a.seed && !localStorage.getItem("gs:hcpSeed")) localStorage.setItem("gs:hcpSeed", JSON.stringify(a.seed));
  } catch {} }, { acc, mode, admin, code, seed });
  return ctx;
};
const settle = async (pg) => { await pg.waitForSelector(".cuph, .cup-panel", { timeout: 10000 }).catch(() => {}); await pg.waitForSelector(".cup-conn", { state: "detached", timeout: 8000 }).catch(() => {}); await pg.waitForTimeout(400); };
const shot = async (pg, name, full = false) => { await pg.addStyleTag({ content: ".cupcel{visibility:hidden!important}" }); await pg.screenshot({ path: join(SHOTS, name + ".jpg"), type: "jpeg", quality: 78, fullPage: full }); };
const noHScroll = (pg) => pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const SAMPLE = (sels) => {
  const rgb = (s) => { const m = String(s).match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(",").map((x) => parseFloat(x)); return (p[3] === undefined || p[3] > 0.5) ? [p[0], p[1], p[2]] : null; };
  const bgOf = (el) => { let n = el; while (n && n !== document.documentElement) { const cs = getComputedStyle(n); if (cs.backgroundImage && /gradient/.test(cs.backgroundImage)) { const c = rgb(cs.backgroundImage); if (c) return c; } const c = rgb(cs.backgroundColor); if (c) return c; n = n.parentElement; } return rgb(getComputedStyle(document.body).backgroundColor) || [255, 255, 255]; };
  const L = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const out = [];
  for (const sel of sels) { const els = [...document.querySelectorAll(sel)].slice(0, 3); if (!els.length) { out.push({ sel, missing: true }); continue; } let worst = 99; for (const el of els) { const fg = rgb(getComputedStyle(el).color) || [0, 0, 0]; const bg = bgOf(el); const a = L(fg), b = L(bg); worst = Math.min(worst, (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)); } out.push({ sel, r: worst }); }
  return out;
};
const contrast = async (pg, sels, tag) => { for (const s of await pg.evaluate(SAMPLE, sels)) { if (s.missing) { ok(false, `contrast ${tag}: ${s.sel} missing`); continue; } ok(s.r >= 4.5, `contrast ${tag} ${s.sel} ${s.r.toFixed(2)}:1`); } };
const openStep = async (pg, label) => { const c = pg.locator(".cup-check", { hasText: label }); if (!(await c.evaluate((el) => el.classList.contains("open")))) { await c.locator(".cuc-head").click(); await pg.waitForTimeout(200); } };

// =============== 1. Create: one screen, the commissioner is seated from the account ===============
let C = "", ADM = "";
for (const [w, h, mode] of [[390, 844, "apex"], [1280, 860, "coastal"]]) {
  const ctx = await newCtx(w, h, { acc: DACC, mode });
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/cup`, { waitUntil: "load" }); await pg.waitForTimeout(500);
  await pg.locator("button", { hasText: "Create a new Cup" }).click(); await pg.waitForTimeout(300);
  ok(!(await pg.locator(".wsb-create input[placeholder='Cup code']").count()), `${w}: create screen has no duplicate 'join with a code' field`);
  ok(/Choose course & tees/.test(await pg.locator(".wsb-row").first().textContent()), `${w}: course & tees offered up front (optional)`);
  ok(/I'm playing too/.test(await pg.locator(".wsb-toggle").textContent()) && /Dana Commish \(12\)/.test(await pg.locator(".wsb-toggle").textContent()) && (await pg.locator(".wsb-toggle").getAttribute("aria-checked")) === "true", `${w}: 'I'm playing too' on, name + handicap from the account (not re-asked)`);
  ok(/Match play/.test(await pg.locator(".wsb-row", { hasText: "Recommended" }).textContent()) && !(await pg.locator(".wsb-create .cup-method").count()), `${w}: rules collapsed to one summary row`);
  ok(await noHScroll(pg), `${w}: create — no horizontal overflow`);
  await contrast(pg, [".wsb-row-tx b", ".wsb-row-tx em", ".wsb-row-cta", ".field > span"], `create ${mode} ${w}`);
  await shot(pg, `create_${w === 390 ? "390_daylight" : "1280"}`, w === 390);
  if (w === 1280) {
    await pg.locator(".wsb-create input[placeholder^='e.g.']").fill("Blue Ridge Cup");
    await pg.locator(".cup-tname").nth(0).fill("Eagles"); await pg.locator(".cup-tname").nth(1).fill("Hawks");
    await pg.locator("button", { hasText: "Create the Cup" }).click();
    await pg.waitForFunction(() => /#\/cup\/[A-Z0-9]+/.test(location.hash), null, { timeout: 8000 });
    C = (await pg.evaluate(() => location.hash.match(/#\/cup\/([A-Z0-9]+)/)[1]));
    ADM = await pg.evaluate((c) => localStorage.getItem("gs:cup:" + c + ":token"), C);
    await settle(pg);
    const st = await cupState(C);
    ok(st.name === "Blue Ridge Cup" && st.teams.A.name === "Eagles" && st.roster.some((p) => p.id === "acct_" + dana.accountId && p.hcp === 12), "created: commissioner seated as an account golfer with the account's handicap");
    ok(!!(await pg.evaluate((c) => localStorage.getItem("gs:cup:" + c + ":ptoken"), C)), "created: the commissioner's own seat credential stored (no join card)");
    ok(!(await pg.locator(".cup-join").count()), "no 'Playing too? Add yourself' card — already seated");
  } else {
    await pg.locator(".wsb-toggle").click();
    ok((await pg.locator(".wsb-toggle").getAttribute("aria-checked")) === "false", "390: 'I'm playing too' can be switched off");
    await pg.locator(".wsb-row", { hasText: "Recommended" }).click(); await pg.waitForTimeout(150);
    ok((await pg.locator(".wsb-create .cup-method").count()) >= 7, "390: Change reveals scoring, handicaps and stats");
  }
  await ctx.close();
}
ok(!!C && !!ADM, "setup: Cup created through the UI");

// seed golfers (as if invited): Jane (account) + 6 guests, all waiting for a team
const adm = await sock(C); const A = (o) => adm.send({ ...o, token: ADM });
A({ type: "rosterAdd", reqId: "seed", players: [{ name: "Jane Whitfield", acctId: jane.accountId, hcp: 9 }, { name: "Ann Able", hcp: 4 }, { name: "Ben Bright", hcp: 12 }, { name: "Cal Carter", hcp: 6 }, { name: "Dee Dalton", hcp: 10 }, { name: "Eve Ellis", hcp: 3 }, { name: "Fay Fischer", hcp: 15 }, { name: "Gus Grant", hcp: 18 }] });
// the course & tees (picked through the shared picker — covered by the P3 course tests) as a QA-clean snapshot
const SI = [7, 3, 11, 1, 15, 5, 17, 13, 9, 8, 4, 12, 2, 16, 6, 18, 14, 10], PAR = [4, 5, 4, 3, 4, 4, 5, 3, 4, 4, 4, 5, 3, 4, 4, 3, 5, 4];
A({ type: "addCourse", setDefault: true, course: { customCard: { reason: "test scorecard" }, name: "Pine Ridge GC", where: "Asheville, NC", catalogCourseId: "pr1", teeName: "Blue", holes: PAR.map((par, i) => ({ num: i + 1, par, si: SI[i], yards: par === 3 ? 170 : par === 5 ? 540 : 410 })) } });
let st = await cupState(C); // both messages are looked up server-side (course catalog, accounts) before they are stored: wait for them
for (let t = 0; t < 100 && !(st.roster.length === 9 && st.courses[st.defaultCourseId]); t++) { await sleep(100); st = await cupState(C); }
ok(st.courses[st.defaultCourseId]?.teeName === "Blue", "setup: course & tees set (Pine Ridge, Blue tees)");
ok(st.roster.length === 9 && st.roster.every((p) => !p.team), "seed: 9 golfers waiting for a team");
const idOf = (first) => st.roster.find((p) => p.name.startsWith(first)).id;

// =============== 2. Commissioner setup: teams, schedule, pairings (phone, Signature) ===============
const cctx = await newCtx(390, 844, { acc: DACC, admin: ADM, code: C });
const cp = await cctx.newPage();
await cp.goto(`${base}/#/cup/${C}`, { waitUntil: "load" }); await settle(cp);
ok(/Players & teams/.test(await cp.locator(".cuph-next-h").textContent()), "hub: commissioner's next step is Players & teams");
await cp.locator(".cuph-next").click(); await cp.waitForTimeout(300);
ok(await cp.locator(".cup-check.open", { hasText: "Players & teams" }).count() === 1, "setup opens on Players & teams");
await cp.locator(".wsb-balance").click(); await cp.waitForTimeout(700);
st = await cupState(C);
const nA = st.roster.filter((p) => p.team === "A"), nB = st.roster.filter((p) => p.team === "B");
const tot = (arr) => arr.reduce((a, p) => a + p.hcp, 0);
ok(st.roster.every((p) => p.team) && Math.abs(nA.length - nB.length) <= 1, `Balance by handicap: everyone placed, ${nA.length} v ${nB.length}`);
ok(Math.abs(tot(nA) / nA.length - tot(nB) / nB.length) < 3, `balanced handicaps (avg ${(tot(nA) / nA.length).toFixed(1)} v ${(tot(nB) / nB.length).toFixed(1)})`);
ok(await cp.locator(".wsb-seatsbtn").isVisible(), "Seats & devices sits next to Invite golfers");
await shot(cp, "setup_teams_390", true);
// drop the odd golfer so both teams have four (the commissioner's call)
const odd = nA.length > nB.length ? nA : nB;
const extra = [...odd].sort((a, b) => b.hcp - a.hcp).find((p) => !p.id.startsWith("acct_"));
A({ type: "rosterUpdate", id: extra.id, team: null }); await sleep(250);
await openStep(cp, "Schedule & pairings");
ok(await cp.locator(".cup-addsess").isVisible(), "no sessions yet: the add-session form is already open");
await cp.locator(".cup-fmt", { hasText: "Four-Ball" }).click();
ok(/Add Four-Ball/.test(await cp.locator(".cup-addsess .primary").textContent()), "session name is automatic ('Add Four-Ball') — typing optional");
await cp.locator(".cup-addsess .primary").click(); await cp.waitForTimeout(500);
st = await cupState(C);
ok(st.sessions.length === 1 && st.sessions[0].name === "Four-Ball", "session created with the automatic name");
ok(/Pair the rest by handicap \(2\)/.test(await cp.locator(".wsb-autopair").textContent()), "offers to pair the rest (2 four-ball matches)");
await cp.locator(".wsb-autopair").click(); await cp.waitForTimeout(700);
st = await cupState(C);
const ids = st.matches.flatMap((m) => [...m.sideA, ...m.sideB]);
ok(st.matches.length === 2 && new Set(ids).size === ids.length && st.matches.every((m) => m.sideA.length === 2 && m.sideB.length === 2), "two four-ball matches, nobody paired twice");
ok(/Everyone is paired/.test(await cp.locator(".wsb-paired").textContent()), "session says everyone is paired");
ok(await cp.locator(".cup-sesscourse").isVisible() && /Change course & tees/.test(await cp.locator(".cup-sesscourse").textContent()), "per-session course & tees control is on the session");
await cp.locator(".linkbtn", { hasText: "+ Add a session" }).click(); await cp.waitForTimeout(150);
await cp.locator(".cup-fmt", { hasText: "Singles" }).click(); await cp.locator(".cup-addsess .primary").click(); await cp.waitForTimeout(500);
st = await cupState(C);
const SING = st.sessions.find((s) => s.format === "singles").id;
await cp.locator(".cup-sess-ed", { hasText: "Singles" }).locator(".linkbtn", { hasText: "+ Add a pairing" }).click(); await cp.waitForTimeout(150);
const firstA = await cp.locator(".cup-sess-ed", { hasText: "Singles" }).locator(".cse-pick").nth(0).locator("select option").nth(1).getAttribute("value");
await cp.locator(".cup-sess-ed", { hasText: "Singles" }).locator(".cse-pick").nth(0).locator("select").selectOption(firstA);
ok(await cp.locator(".cup-sess-ed", { hasText: "Singles" }).locator(".cse-add .primary").isDisabled(), "Add match stays disabled until both sides are picked");
const firstB = await cp.locator(".cup-sess-ed", { hasText: "Singles" }).locator(".cse-pick").nth(1).locator("select option").nth(1).getAttribute("value");
await cp.locator(".cup-sess-ed", { hasText: "Singles" }).locator(".cse-pick").nth(1).locator("select").selectOption(firstB);
await cp.locator(".cup-sess-ed", { hasText: "Singles" }).locator(".cse-add .primary").click(); await cp.waitForTimeout(500);
const singOpts = await cp.locator(".cup-sess-ed", { hasText: "Singles" }).locator(".wsb-autopair").textContent();
ok(/\(3\)/.test(singOpts), "after one hand-made singles match, 'pair the rest' offers the remaining 3");
await cp.locator(".cup-sess-ed", { hasText: "Singles" }).locator(".wsb-autopair").click(); await cp.waitForTimeout(700);
st = await cupState(C);
ok(st.matches.filter((m) => m.sessionId === SING).length === 4, "singles: 4 matches");
await contrast(cp, [".cup-sess-h b", ".cse-match span", ".wsb-paired", ".cuc-label", ".cuc-status"], "setup signature 390");
ok(await noHScroll(cp), "setup 390: no horizontal overflow");
await shot(cp, "setup_schedule_390", true);

// =============== 3. Seats & devices: guest seat link, linked phone, lost phone, account sign-out ===============
const ANN = idOf("Ann"), JANE = "acct_" + jane.accountId;
await openStep(cp, "Players & teams");
await cp.locator(".wsb-seatsbtn").click(); await cp.waitForTimeout(500);
ok(await cp.locator(".csm-sheet").isVisible(), "Seats & devices opens");
const annRow = cp.locator(`.csm-row[data-seat="${ANN}"]`);
ok(/Not linked yet/.test(await annRow.textContent()), "Ann (added from the app): 'Not linked yet'");
ok(/Not signed in yet/.test(await cp.locator(`.csm-row[data-seat="${JANE}"]`).textContent()) && /Joins by signing in/.test(await cp.locator(`.csm-row[data-seat="${JANE}"]`).textContent()), "Jane (account): no link needed, joins by signing in");
ok(/Signed in on a device/.test(await cp.locator(`.csm-row[data-seat="acct_${dana.accountId}"]`).textContent()), "Dana (commissioner, playing): signed in on a device");
await contrast(cp, [".csm-who b", ".csm-st", ".csm-act", ".csm-note", ".csm-foot", ".ci-lead"], "seats signature 390");
await shot(cp, "seats_list_390");
await annRow.locator(".csm-act").click(); await cp.waitForTimeout(600);
ok(await cp.locator("[data-testid=seat-result]").isVisible() && /Ann's seat link/.test(await cp.locator(".csm-rh").textContent()), "Send seat link: the one-time link is shown");
ok(await cp.locator(".csm-result .ci-qrbox svg").isVisible() && (await cp.locator(".csm-result .ci-act").count()) >= 3, "…as a QR code plus Text / Email / Copy");
const smsHref = await cp.locator(".csm-result a.ci-act").first().getAttribute("href");
const link1 = decodeURIComponent(smsHref).match(/(http\S+)/)[1];
ok(new RegExp(`#/cup/${C}\\?seat=${ANN}\\.[0-9a-f]{32}$`).test(link1), "the link carries the seat id + a 32-hex one-time code");
ok(/until/.test(await cp.locator(".csm-result > p").textContent()) && /shown only now/.test(await cp.locator(".csm-result > p").textContent()), "says it works once, when it expires, and that it is shown only now");
await contrast(cp, [".csm-rh b", ".csm-result > p", ".ci-act span", ".ci-qrcap"], "seat link signature 390");
await shot(cp, "seat_link_390");
await cp.locator(".csm-done").click(); await cp.waitForTimeout(300);
ok(!(await cp.locator("[data-testid=seat-result]").count()) && /Link sent · expires/.test(await annRow.textContent()), "Done forgets the link; the row shows 'Link sent · expires …' (never the code)");

// Ann's phone opens the link
const actx = await newCtx(390, 844, {});
const ap = await actx.newPage();
await ap.goto(link1, { waitUntil: "load" }); await settle(ap);
await ap.waitForFunction((c) => !!localStorage.getItem("gs:cup:" + c + ":ptoken"), C, { timeout: 6000 }).catch(() => {});
const annTok1 = await ap.evaluate((c) => localStorage.getItem("gs:cup:" + c + ":ptoken"), C);
ok(!!annTok1 && !(await ap.evaluate(() => location.hash.includes("seat="))), "Ann's phone: seat linked, code stripped from the address bar");
ok(await ap.locator(".cuph-tabs button", { hasText: "You" }).count() === 1, "Ann's phone: she sees her own Cup view");
await cp.waitForTimeout(600);
ok(/On a device/.test(await annRow.textContent()), "commissioner's list updates live: Ann 'On a device'");

// lost phone: New device -> confirm -> old phone cut off now, the first link is dead
await annRow.locator(".csm-act", { hasText: "New device" }).click(); await cp.waitForTimeout(150);
ok(await annRow.locator(".csm-confirm").isVisible() && /stops scoring now/.test(await annRow.locator(".csm-confirm").textContent()), "New device asks for confirmation (the old phone stops scoring)");
await shot(cp, "seat_confirm_390");
await annRow.locator(".csm-confirm .csm-act").click(); await cp.waitForTimeout(600);
ok(/old device was signed out/.test(await cp.locator(".csm-result > p").textContent()), "result: old device signed out + a new link");
const link2 = decodeURIComponent(await cp.locator(".csm-result a.ci-act").first().getAttribute("href")).match(/(http\S+)/)[1];
ok(link2 !== link1, "a different link");
const mBall = st.matches.find((m) => m.sideA.includes(ANN) || m.sideB.includes(ANN));
const probe = await sock(C);
probe.send({ type: "score", ptoken: annTok1, matchId: mBall.id, slot: ANN, hole: 0, value: 4, reqId: "lost" }); await sleep(250);
ok(probe.msgs.find((m) => m.reqId === "lost")?.ok === false, "the lost phone can no longer score — immediately");
const thief = await newCtx(390, 844, {}); const tp = await thief.newPage();
await tp.goto(link1, { waitUntil: "load" }); await settle(tp); await tp.waitForTimeout(600);
ok(!(await tp.evaluate((c) => localStorage.getItem("gs:cup:" + c + ":ptoken"), C)) && await tp.locator(".cup-saveerr", { hasText: "recovery link" }).isVisible(), "the earlier link no longer works (clear message)");
await thief.close();
const nctx = await newCtx(390, 844, {}); const np = await nctx.newPage();
await np.goto(link2, { waitUntil: "load" }); await settle(np);
await np.waitForFunction((c) => !!localStorage.getItem("gs:cup:" + c + ":ptoken"), C, { timeout: 6000 }).catch(() => {});
const annTok2 = await np.evaluate((c) => localStorage.getItem("gs:cup:" + c + ":ptoken"), C);
probe.send({ type: "score", ptoken: annTok2, matchId: mBall.id, slot: ANN, hole: 0, value: 4, reqId: "new" }); await sleep(250);
ok(annTok2 && annTok2 !== annTok1 && probe.msgs.find((m) => m.reqId === "new")?.ok === true, "Ann's new phone is linked and scores");
await nctx.close(); await actx.close();
await cp.locator(".csm-done").click(); await cp.waitForTimeout(200);

// account golfer: Jane signs in (seat bound), then the commissioner signs her lost phone out
const jctx = await newCtx(390, 844, { acc: JACC }); const jp = await jctx.newPage();
await jp.goto(`${base}/#/cup/${C}`, { waitUntil: "load" }); await settle(jp);
await jp.waitForFunction((c) => !!localStorage.getItem("gs:cup:" + c + ":ptoken"), C, { timeout: 6000 }).catch(() => {});
const jTok = await jp.evaluate((c) => localStorage.getItem("gs:cup:" + c + ":ptoken"), C);
ok(!!jTok, "Jane signs in: account seat bound");
await cp.waitForTimeout(500);
const janeRow = cp.locator(`.csm-row[data-seat="${JANE}"]`);
ok(/Signed in on a device/.test(await janeRow.textContent()), "list: Jane signed in on a device");
await janeRow.locator(".csm-act", { hasText: "Sign out device" }).click(); await cp.waitForTimeout(150);
await janeRow.locator(".csm-confirm .csm-act").click(); await cp.waitForTimeout(600);
ok(/Jane's old device is signed out/.test(await cp.locator(".csm-rh").textContent()) && /signs in to GS2 on the new phone/.test(await cp.locator(".csm-result > p").textContent()) && !(await cp.locator(".csm-result .ci-qrbox").count()), "account: signed out, no link — she signs in on the new phone");
await shot(cp, "seat_account_390");
const jm = st.matches.find((m) => m.sideA.includes(JANE) || m.sideB.includes(JANE));
probe.send({ type: "score", ptoken: jTok, matchId: jm.id, slot: JANE, hole: 0, value: 4, reqId: "jlost" }); await sleep(250);
ok(probe.msgs.find((m) => m.reqId === "jlost")?.ok === false, "Jane's old phone can't score any more");
await jctx.close();
const j2 = await newCtx(390, 844, { acc: JACC }); const jp2 = await j2.newPage();
await jp2.goto(`${base}/#/cup/${C}`, { waitUntil: "load" }); await settle(jp2);
await jp2.waitForFunction((c) => !!localStorage.getItem("gs:cup:" + c + ":ptoken"), C, { timeout: 6000 }).catch(() => {});
const jTok2 = await jp2.evaluate((c) => localStorage.getItem("gs:cup:" + c + ":ptoken"), C);
ok(jTok2 && jTok2 !== jTok, "Jane signs in on her new phone and is back in her seat");
await j2.close();
await cp.locator(".csm-done").click(); await cp.locator(".csm-x").click(); await cp.waitForTimeout(200);

// =============== 4. Start & monitor: one tap into a match ===============
await openStep(cp, "Start & monitor");
await cp.locator(".cupl-srow", { hasText: "Four-Ball" }).locator(".cupl-start").click(); await cp.waitForTimeout(500);
ok(!!(await cupState(C)).sessions.find((s) => s.format === "fourball").startedAt, "Start session persisted");
ok((await cp.locator(".cupl-srow", { hasText: "Four-Ball" }).locator(".cupl-mrow").count()) === 2, "a started session lists its matches");
await contrast(cp, [".cupl-mn", ".cupl-ms", ".cupl-stx b", ".cupl-stx span"], "monitor signature 390");
await shot(cp, "setup_monitor_390", true);
await cp.locator(".cupl-mrow").first().click(); await cp.waitForTimeout(700);
ok(await cp.locator(".oc-nav, .glmap-top, .hx").first().isVisible(), "one tap from Start & monitor opens the match");
await cp.locator(".oc-nav button", { hasText: "Leave" }).click().catch(() => {}); await cp.waitForTimeout(400);
ok(await cp.locator(".cuph, .cup-panel").first().isVisible(), "back returns to the Cup");

// =============== 5. Finalize: locked except audited corrections ===============
A({ type: "cupFinalize", reason: "Weekend called — rain" }); await sleep(400);
await cp.reload({ waitUntil: "load" }); await settle(cp);
if (!(await cp.locator(".cup-panel .cupl-prog").count())) { await cp.locator('button[aria-label="Setup"]').click(); await cp.waitForTimeout(300); }
if (!(await cp.locator(".wsb-final").count())) { await cp.screenshot({ path: join(SHOTS, "dbg.png") }); console.log("DBG", (await cp.locator("body").textContent()).slice(0, 400)); }
ok(await cp.locator(".wsb-final").isVisible() && await cp.locator(".cup-check.open", { hasText: "Finalize the Cup" }).count() === 1, "finalized: setup opens on Finalize with the 'locked' note");
ok((await cp.locator(".cup-check", { hasText: "Players & teams" }).locator(".cuc-head").getAttribute("aria-disabled")) === "true", "finalized: other steps are marked disabled");
await cp.locator(".cup-check", { hasText: "Players & teams" }).locator(".cuc-head").click({ force: true }); await cp.waitForTimeout(150);
ok(!(await cp.locator(".cup-check.open", { hasText: "Players & teams" }).count()), "finalized: other steps don't open");
await contrast(cp, [".wsb-final span", ".cuc-label", ".cupl-state b", ".cupl-state span"], "final signature 390");
await shot(cp, "setup_final_locked_390", true);
await cp.locator(".dash-head .backbtn").first().click(); await cp.waitForTimeout(300);
await cp.locator(".cuph-tabs button", { hasText: "Teams" }).click(); await cp.waitForTimeout(150);
await cp.locator(".cuph-seats").click(); await cp.waitForTimeout(400);
ok(/seats are locked/.test(await cp.locator(".csm-sheet").textContent()) && !(await cp.locator(".csm-act").count()), "finalized: seats are locked (no recovery actions)");
await cctx.close();
const finalAfter = await cupState(C);
const wsP = await sock(C); wsP.send({ type: "claim", id: ANN, seatCode: link2.split(".").pop() }); await sleep(250);
ok(wsP.last("claimdenied")?.reason === "finalized", "finalized: the server refuses claims");

// =============== 6. Appearances + desktop for the commissioner screens ===============
A({ type: "cupFinalize", reopen: true, reason: "Screens" }); await sleep(300);
for (const [w, h, mode] of [[390, 844, "apex"], [390, 844, "lowpower"], [1280, 860, "coastal"], [1280, 860, "apex"]]) {
  const ctx = await newCtx(w, h, { acc: DACC, admin: ADM, code: C, mode }); const pg = await ctx.newPage();
  await pg.goto(`${base}/#/cup/${C}`, { waitUntil: "load" }); await settle(pg);
  await pg.locator('button[aria-label="Setup"]').click(); await pg.waitForTimeout(300);
  await openStep(pg, "Schedule & pairings");
  ok(await noHScroll(pg), `${w} ${mode}: setup — no horizontal overflow`);
  await contrast(pg, [".cuc-label", ".cuc-status", ".cup-sess-h b", ".cse-match span", ".wsb-paired"], `setup ${mode} ${w}`);
  if (w === 1280 || mode === "apex") await shot(pg, `setup_schedule_${w}_${mode}`, w === 390);
  await openStep(pg, "Players & teams");
  await pg.locator(".wsb-seatsbtn").click(); await pg.waitForTimeout(400);
  await contrast(pg, [".csm-who b", ".csm-st", ".csm-act", ".csm-foot"], `seats ${mode} ${w}`);
  await pg.locator(`.csm-row[data-seat="${idOf("Ben")}"] .csm-act`).click(); await pg.waitForTimeout(500);
  await contrast(pg, [".csm-rh b", ".csm-result > p", ".ci-act span"], `seat link ${mode} ${w}`);
  ok(await noHScroll(pg), `${w} ${mode}: seat link — no horizontal overflow`);
  if (mode !== "lowpower") await shot(pg, `seat_link_${w}_${mode}`);
  await ctx.close();
}

await browser.close(); server.close(); await mf.dispose();
console.log(`Cup commissioner (running app, WS-B): ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
