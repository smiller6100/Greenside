// P15 (workstream F) — Live Course in the RUNNING app (built SPA + real worker in miniflare), phone, tablet and desktop.
//   A  the test club's simulation: every format on one map, in one list, one attention list and separate leaderboards,
//      with the same counts everywhere; it moves; a slow group is flagged and can be marked; stopping leaves nothing
//   B  the map comes first: its size on a phone, full screen, filters that appear only when they apply, no sideways scroll
//   C  an ordinary club with no hole map: an everyday group shared by its host is on Live Course (on its hole, no name),
//      an unshared one is not; next week's outing is not; when sharing is withdrawn the group leaves
// Production is never contacted (ux/p12_netguard.mjs).
// Run: npx vite build && (bundles) && node ux/p15_live_app_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { evidenceDir } from "./evidence_dir.mjs";
import { blockProduction } from "./p12_netguard.mjs";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { tmpdir } from "node:os";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.P15L_PORT), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "p15", "live"); mkdirSync(SHOTS, { recursive: true }); const SHOT = process.env.SHOTS !== "0";
const PERSIST = mkdtempSync(join(tmpdir(), "p15live-"));
const mk = (extra = {}) => new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", durableObjectsPersist: PERSIST,
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", ...extra }, outboundService: async () => new Response("no network in test", { status: 599 }),
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
let mf = mk(); await mf.ready;
const base = `http://127.0.0.1:${PORT}`;
const signup = async (u, n) => { const r = await (await mf.dispatchFetch(`${base}/api/account/signup`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: u, password: "secret123", name: n }) })).json(); return { id: r.accountId, secret: r.secret, name: r.name, username: r.username }; };
const OWNER = await signup("p15owner", "Sam"), GOLFER = await signup("p15golfer", "Gail");
await mf.dispose(); mf = mk({ PLATFORM_OWNERS: OWNER.id }); await mf.ready;
const api = async (p, a, b) => { const r = await mf.dispatchFetch(`${base}${p}`, { method: b ? "POST" : "GET", headers: { "content-type": "application/json", ...(a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {}) }, body: b ? JSON.stringify(b) : undefined }); const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _t: t }; } };
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, base);
    if (u.pathname.startsWith("/api")) {
      const c = []; for await (const x of req) c.push(x); const body = Buffer.concat(c);
      const r = await mf.dispatchFetch(`${base}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : body });
      res.statusCode = r.status; res.setHeader("content-type", r.headers.get("content-type") || "application/json"); res.end(Buffer.from(await r.arrayBuffer())); return;
    }
    let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
    res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p));
  } catch (e) { res.statusCode = 500; res.end(String(e)); }
});
server.on("upgrade", (req, socket) => { try { socket.write("HTTP/1.1 503 Refused\r\nConnection: close\r\nContent-Length: 0\r\n\r\n"); socket.destroy(); } catch { /* */ } }); // the display falls back to polling
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const browser = await chromium.launch();
async function open(account, hash, vp = { width: 390, height: 844 }, plant = {}, opt = {}) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, ...opt });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps/, (r) => r.abort());
  const net = await blockProduction(ctx); // the production site: HTTP and WebSocket
  await ctx.addInitScript((a) => { try { if (sessionStorage.getItem("__s")) return; sessionStorage.setItem("__s", "1"); localStorage.clear(); if (a.acc) localStorage.setItem("gs:account", JSON.stringify(a.acc)); for (const [k, v] of Object.entries(a.plant || {})) localStorage.setItem(k, v); } catch {} }, { acc: account, plant });
  const pg = await ctx.newPage(); pg.on("pageerror", (e) => console.log("  PAGEERR", String(e).slice(0, 200)));
  await pg.goto(`${base}/${hash}`, { waitUntil: "load", timeout: 20000 });
  return { ctx, pg, net };
}
const shot = async (pg, name) => { if (SHOT) await pg.screenshot({ path: join(SHOTS, name), fullPage: false }); };
const text = (pg) => pg.evaluate(() => document.body.innerText.replace(/\s+/g, " "));
const box = (loc) => loc.boundingBox();
const noHScroll = (pg) => pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const T = (id) => `[data-testid="${id}"]`;

const lc = (pg) => pg.evaluate(() => { const r = document.querySelector('[data-testid="live-course"]'); return r ? { groups: Number(r.dataset.groups), golfers: Number(r.dataset.golfers), events: Number(r.dataset.events), sum: document.querySelector('[data-testid="lc-sum"]').innerText.replace(/\s+/g, " ").trim() } : null; });
const tab = async (pg, name) => { await pg.getByRole("button", { name }).first().click(); };
const settle = (pg, n) => pg.waitForFunction((k) => Number(document.querySelector('[data-testid="live-course"]')?.dataset.groups) === k, n, { timeout: 8000 }).then(() => true, () => false);
try {
  const SB = "gss-test-club"; await api("/api/org/test-club", OWNER, {});
  // ---------------------------------------------------------------- A. nobody out, then the simulation
  const { ctx, pg, net } = await open(OWNER, "#/org/live"); await pg.locator(T("lc-course")).waitFor({ timeout: 20000 });
  { const s = await lc(pg); ok(s.groups === 0 && /^0 groups 0 golfers$/.test(s.sum) && (await pg.locator(T("lc-none")).isVisible()) && !(await pg.locator(".lc-filt").count()), `A1: nobody out: the course is drawn, the counts are zero and there is no filter to offer (${s.sum})`); }
  await shot(pg, "live_empty_390.png");
  await pg.locator(T("lc-sim-start")).click(); await settle(pg, 8);
  await pg.waitForFunction(() => document.querySelectorAll('[data-testid="lc-course"] .dsp-dot').length === 8, null, { timeout: 15000 }).catch(() => {});
  { const s = await lc(pg); const d = await pg.evaluate(() => [...document.querySelectorAll('[data-testid="lc-course"] .dsp-dot')].map((x) => ({ s: x.dataset.state, a: x.dataset.alert, l: x.getAttribute("aria-label"), h: x.dataset.hole })));
    ok(s.groups === 8 && s.golfers === 32 && s.events === 4 && d.length === 8, `A2: started from Live Course: 8 groups, 32 golfers, 4 events, and all 8 are on the map (${s.sum}; ${d.length})`);
    ok(d.filter((x) => x.s === "live").length === 3 && d.filter((x) => x.s === "est").length === 5 && d.filter((x) => x.s === "est").every((x) => /estimated from scores/.test(x.l)), `A2: only shared locations are drawn as GPS; the others are on their scoring hole and called estimated (${d.map((x) => x.s)})`);
    ok(d.some((x) => /Everyday group|Simulated everyday/.test(x.l)) && d.some((x) => x.a === "1"), "A2: everyday golf is on the map by default, and the slow group is marked");
    ok(/not real golfers/.test(await pg.locator(T("cm-sim-ribbon")).innerText()), "A2: the page says these are not real golfers"); }
  await shot(pg, "live_map_390.png");
  // B. the map is most of the phone's screen
  { const m = await box(pg.locator(".lc-map")), top = m.y; ok(m.height >= 844 * 0.6 && top <= 844 * 0.34 && (await noHScroll(pg)), `B1: on a 390x844 phone the map is ${Math.round(m.height)}px tall and starts at ${Math.round(top)}px, with no sideways scroll`); }
  { const dot = pg.locator('.dsp-dot[data-alert="1"]').first(); const lab = await dot.getAttribute("aria-label"); await dot.click(); const t = await pg.locator(T("lc-detail")).innerText(); const st = await box(pg.locator(T("lc-strip"))); ok(/behind/.test(lab) && /behind/.test(t) && /Thru/.test(t) && st.y + st.height <= 844 - 60, `B2: tapping a marker shows that group on the map itself (${lab}; ends at ${Math.round(st.y + st.height)}px)`); await shot(pg, "live_group_390.png"); await pg.locator(".lc-x").click(); ok(!(await pg.locator(T("lc-detail")).count()), "B2: and its X closes it"); }
  { // [P15-REFRESH] a finger dragging on the course map moves the map or the page, never refreshes; pulling down above it does
    const cdp = await ctx.newCDPSession(pg), asked = []; const on = (r) => { if (/\/get$/.test(new URL(r.url()).pathname)) asked.push(r.url()); }; pg.on("request", on);
    const drag = async (x, y) => { await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); for (let i = 1; i <= 8; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y + i * 32 }] }); await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await pg.waitForTimeout(900); };
    await pg.evaluate(() => window.scrollTo(0, 0)); const m = await box(pg.locator(".lc-map"));
    await drag(m.x + m.width / 2, m.y + 60); ok(!asked.length, "B: dragging on the course map does not refresh"); await drag(195, 30); ok(asked.length === 1, `B: a pull from the top of the screen does, once (${asked.length})`); pg.off("request", on); await pg.evaluate(() => window.scrollTo(0, 0)); }
  { await pg.getByRole("button", { name: "Full screen" }).click(); const m = await box(pg.locator(".lc-map")); await shot(pg, "live_full_390.png"); ok(m.width >= 360 && m.height >= 800, `B3: full screen fills the phone (${Math.round(m.width)}x${Math.round(m.height)})`); await pg.getByRole("button", { name: "Close full screen" }).click(); ok((await box(pg.locator(".lc-map"))).height < 700, "B3: and closes"); }
  { const f = pg.locator(".lc-filt"); await f.click(); const opts = await pg.locator("#lc-filters label").allInnerTexts(); ok(opts.length >= 2 && !opts.some((x) => /^Course/.test(x)), `B4: only filters that apply are offered: one course, so no course filter (${opts.map((x) => x.split("\n")[0])})`);
    await pg.locator("#lc-filters select").first().selectOption("everyday"); const s = await lc(pg); const n = await pg.locator('[data-testid="lc-course"] .dsp-dot').count(); ok(s.groups === 2 && n === 2 && s.events === 0, `B4: filtered to everyday golf, the counts and the map agree (${s.sum}; ${n})`);
    await tab(pg, "Groups and pace"); ok((await pg.locator(".lc-row").count()) === 2, "B4: so does the list"); await pg.locator("#lc-filters select").first().selectOption("all"); await f.click(); }
  // groups list
  { await settle(pg, 8); const rows = await pg.locator(".lc-row").allInnerTexts(); const b0 = await api(`/api/org/${SB}/board`, OWNER);
    ok(rows.length === 8 && rows.every((r) => /Hole \d+ · thru \d+ · (\d+h \d+m|\d+ min)/.test(r.replace(/\s+/g, " "))) && b0.intel.counts.groups === 8, `A3: the list has the same 8 groups with hole, progress and time (${rows[0].replace(/\s+/g, " ")})`);
    ok(await pg.evaluate(() => [...document.querySelectorAll(".lc-row")].every((r) => r.getBoundingClientRect().height >= 44 && r.scrollWidth <= r.clientWidth + 1)), "A3: every row is a full-size target and nothing is cut off"); await shot(pg, "live_groups_390.png"); }
  // attention
  { await tab(pg, /^Needs attention/); const rows = await pg.locator(".lc-att").count(); const slow = await pg.locator(".lc-att").first().innerText(); ok(rows >= 1 && /behind/.test(slow), `A4: the slow group needs attention (${rows}: ${slow.replace(/\s+/g, " ").slice(0, 70)})`); await shot(pg, "live_attention_390.png");
    const k = await pg.locator(".lc-att").first().getAttribute("data-key"); await pg.locator(".lc-att").first().getByRole("button", { name: "Contacted" }).click(); const row = pg.locator(`.lc-att[data-key="${k}"]`); await row.getByText(/Contacted now by you/).waitFor({ timeout: 8000 }); ok((await row.getByRole("button", { name: "Undo" }).count()) === 1, "A4: it can be marked as contacted, and undone"); }
  // leaderboards
  { await tab(pg, /leaderboard/); const names = await pg.locator(".lc-board h3").allInnerTexts(); const t = await pg.locator(T("lc-leaders")).innerText(); ok(names.length === 2 && names.some((x) => /outing/.test(x)) && names.some((x) => /tournament/.test(x)), `A5: one leaderboard for each event with shared scores (${names.map((x) => x.replace(/\s+/g, " "))})`);
    ok(/share their pace with the club, not their scores/.test(t) && !/everyday/i.test(names.join()), "A5: everyday, league and Ryder Cup scores are not shown, and it says so once"); await shot(pg, "live_leaders_390.png"); }
  // movement
  { await tab(pg, "Course map"); const pos = () => pg.evaluate(() => [...document.querySelectorAll('.dsp-dot[data-state="live"]')].map((x) => x.getAttribute("transform")).join("|")); const p0 = await pos(); await pg.waitForTimeout(6000); await pg.locator(T("lc-refresh")).click(); const moved = await pg.waitForFunction((o) => [...document.querySelectorAll('.dsp-dot[data-state="live"]')].map((x) => x.getAttribute("transform")).join("|") !== o, p0, { timeout: 10000 }).then(() => true, () => false); ok(moved, "A6: the markers move as the groups play"); }
  // other shapes and appearances of the same moment
  for (const [name, vp, look] of [["live_map_dark_390", { width: 390, height: 844 }, "apex"], ["live_map_320", { width: 320, height: 640 }], ["live_landscape_844", { width: 844, height: 390 }], ["live_tablet_820", { width: 820, height: 1180 }], ["live_desktop_1440", { width: 1440, height: 900 }]]) {
    const o = await open(OWNER, "#/org/live", vp, look ? { "gs:appearance": look } : {}); await settle(o.pg, 8); await o.pg.locator(".dsp-dot").first().waitFor({ timeout: 15000 }); const m = await box(o.pg.locator(".lc-map"));
    { const inView = Math.min(vp.height - 56, m.y + m.height) - m.y; ok(!/landscape/.test(name) || inView >= vp.height * 0.3, `B5: ${name}: ${Math.round(inView)}px of map in view without scrolling`); }
    ok((await noHScroll(o.pg)) && m.height >= Math.min(240, vp.height * 0.5) && m.width >= vp.width * 0.5, `B5: ${name}: no sideways scroll, map ${Math.round(m.width)}x${Math.round(m.height)}`); await shot(o.pg, name + ".png");
    if (/desktop|tablet/.test(name)) { await tab(o.pg, "Groups and pace"); ok((await o.pg.locator(".cm-gtable tbody tr").count()) === 8 && (await noHScroll(o.pg)) && (await o.pg.evaluate(() => { const w = document.querySelector(".lc-tablewrap").getBoundingClientRect().right; return [...document.querySelectorAll(".cm-gtable td")].every((t) => !t.offsetWidth || t.getBoundingClientRect().right <= w + 1); })), `B5: ${name}: the groups are a table with every column inside the screen`); await shot(o.pg, name + "_groups.png"); }
    ok(o.net.attempts().length === 0, `${name}: production was never contacted`); await o.ctx.close(); }
  // stop: nothing simulated is left anywhere
  { await pg.locator(T("cm-sim-ribbon")).getByRole("button", { name: "Stop" }).click(); ok(await settle(pg, 0), "A7: stopping empties Live Course"); const b = await api(`/api/org/${SB}/board`, OWNER); ok(!JSON.stringify(b).includes("GS2SIM") && (await pg.locator(".dsp-dot").count()) === 0 && !(await pg.locator(T("cm-sim-ribbon")).count()), "A7: no marker, count, contact mark or note is left"); }
  ok(net.attempts().length === 0, "A: production was never contacted"); await ctx.close();

  // ---------------------------------------------------------------- C. an ordinary club whose course has no hole map
  const CLUB = (await api("/api/org/create", OWNER, { name: "Lakeside Golf Club" })).orgId; await api(`/api/org/${CLUB}/pace-settings`, OWNER, { acceptShared: true });
  const card = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1, yards: 350 })), AT = { lat: 43.2, lng: -89.1, courseName: "Lakeside", course: card };
  const mkRound = async (names, n) => { const r = await api("/api/round", GOLFER, { name: "Saturday", ...AT, players: [] }); for (const [i, nm] of names.entries()) { const w = (await mf.dispatchFetch(`${base}/api/round/${r.code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; w.accept(); const got = []; w.addEventListener("message", (e) => got.push(JSON.parse(e.data))); const wait = async (f) => { for (let k = 0; k < 200; k++) { const m = got.find(f); if (m) return m; await new Promise((z) => setTimeout(z, 15)); } }; const id = "p" + i; w.send(JSON.stringify({ type: "addPlayer", id, name: nm, hcp: 9 })); const s = await wait((m) => m.type === "session" && m.pid === id); w.send(JSON.stringify({ type: "identify", pid: id, sk: s?.sk, rid: 1 })); await wait((m) => m.type === "identified"); for (let h = 1; h <= n; h++) w.send(JSON.stringify({ type: "score", playerId: id, hole: h, strokes: 5 })); await new Promise((z) => setTimeout(z, 200)); w.close(); } return r; };
  const priv = await mkRound(["Hidden One"], 2), shared = await mkRound(["Zoe Quill", "Yan Reed"], 4); void priv;
  const sh = await api(`/api/round/${shared.code}/pace-share`, GOLFER, { orgId: CLUB, token: shared.adminToken }); ok(sh.ok, `C1 (setup): the host shares one of two rounds (${sh.s} ${sh.error || ""})`);
  const nx = await api(`/api/org/${CLUB}/outing`, OWNER, { name: "Next Week Open", customCard: { reason: "test scorecard" }, ...AT, players: [{ id: "n1", name: "Nia", hcp: 5, group: "1" }] }); await api(`/api/org/${CLUB}/outing/${nx.code}/schedule`, OWNER, { startsAt: Date.now() + 7 * 86400000, tz: "America/Chicago" });
  const o = await open(OWNER, "#/org/live", { width: 390, height: 844 }, { ["gs:cm:lastOrg:" + OWNER.id]: CLUB }); await o.pg.locator(T("live-course")).waitFor({ timeout: 20000 });
  await settle(o.pg, 1); await o.pg.locator(T("lc-holes")).waitFor({ timeout: 15000 }).catch(() => {});
  { const s = await lc(o.pg), t = await text(o.pg); ok(s && s.groups === 1 && s.golfers === 2 && s.events === 0, `C2: everyday golf only: the shared group is out (${s?.sum}); the unshared round and next week's outing are not`);
    ok(/Hole 5/.test(await o.pg.locator(T("lc-holes")).innerText().catch(() => "")) && /not mapped yet|no hole map|No course is set/.test(t), "C2: with no hole map the group is still shown, on hole 5, and the page says the map is missing"); await shot(o.pg, "live_unmapped_390.png");
    await tab(o.pg, "Groups and pace"); const t2 = await text(o.pg); ok(/Everyday group/.test(t2) && !/Zoe|Quill|Yan|Hidden|Next Week|Saturday/.test(t + t2), "C2: as an everyday group: no golfer's name, no round name, no future event"); }
  { await api(`/api/round/${shared.code}/pace-share`, GOLFER, { orgId: CLUB, token: shared.adminToken, on: false }); await o.pg.locator(T("lc-refresh")).click(); ok(await settle(o.pg, 0), "C3: the host stops sharing and the group leaves at once"); }
  { await o.pg.goto(`${base}/#/org/settings`, { waitUntil: "load" }); const q = o.pg.locator(T("cm-sharelink")); await q.waitFor({ timeout: 10000 }).catch(() => {}); ok((await q.locator("svg").count()) >= 1 && (await q.innerText()).includes(`#/pace-share/${CLUB}`) && (await noHScroll(o.pg)), "C4: a club that accepts shared rounds has a code golfers can scan to share theirs"); await q.scrollIntoViewIfNeeded(); await shot(o.pg, "live_sharelink_390.png"); }
  ok(o.net.attempts().length === 0, "C: production was never contacted"); await o.ctx.close();
} catch (e) { FAIL++; console.log("  FAIL: stopped:", String(e).slice(0, 600)); }
finally { await browser.close(); server.close(); await mf.dispose(); try { rmSync(PERSIST, { recursive: true, force: true }); } catch { /* */ } }
console.log(`P15 Live Course (running app): ${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0);
