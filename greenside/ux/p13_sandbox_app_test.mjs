// P13 (workstream D) — the GS2 Test Golf Club's sandbox tools in the RUNNING app (built SPA + real worker in miniflare).
// Journey (test-club owner): Course Management -> Settings -> Sandbox:
//   start simulated course activity -> it is labelled on Live and Clubhouse -> the clubhouse TV display (display key,
//   no sign-in, 1920x1080) shows the simulated groups and says they are simulated -> stop it from the note ->
//   reset test activity: the confirmation closes with its X without removing anything; confirmed, the test event is
//   removed and the log shows who, when and what.
// A golfer who is not in the test club gets none of it. Production is never contacted (ux/p12_netguard.mjs).
// Run: npx vite build && (bundles) && node ux/p13_sandbox_app_test.mjs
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
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.P13S_PORT), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "p12", "final"); mkdirSync(SHOTS, { recursive: true }); const SHOT = process.env.SHOTS !== "0";
const PERSIST = mkdtempSync(join(tmpdir(), "p13sbxapp-"));
const mk = (extra = {}) => new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", durableObjectsPersist: PERSIST,
  bindings: { COURSE_MGMT: "pilot", ADMIN_KEY: "K", ...extra }, outboundService: async () => new Response("no network in test", { status: 599 }),
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
let mf = mk(); await mf.ready;
const base = `http://127.0.0.1:${PORT}`;
const signup = async (u, n) => { const r = await (await mf.dispatchFetch(`${base}/api/account/signup`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: u, password: "secret123", name: n }) })).json(); return { id: r.accountId, secret: r.secret, name: r.name, username: r.username }; };
const OWNER = await signup("p13owner", "Sam"), GOLFER = await signup("p13golfer", "Gail");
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
async function open(account, hash, vp = { width: 390, height: 844 }, plant = {}) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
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

try {
  // ---- setup through the real API: the test club, one test outing
  const tc = await api("/api/org/test-club", OWNER, {});
  const EV = await api("/api/org/gss-test-club/outing", OWNER, { name: "Friday Test Scramble", lat: 43, lng: -88 });
  ok(tc.ok && EV.ok && EV.env === "test", `setup: the test club and one test outing exist (${tc.s}/${EV.s})`);

  // ---- 1. Settings -> Sandbox: the simulation panel, off
  const { ctx, pg, net } = await open(OWNER, "#/org/settings");
  const simP = pg.locator(T("cm-sim")); await simP.waitFor({ timeout: 15000 }); await simP.scrollIntoViewIfNeeded();
  ok(/Status\s*Off/.test((await pg.locator(T("cm-sim-status")).innerText()).replace(/\s+/g, " ")) && (await pg.locator(T("cm-sim-start")).isVisible()) && !(await pg.locator(T("cm-sim-stop")).count()), "1: the Sandbox section shows Simulated course activity, off, with a Start control");
  ok(/labelled "Simulated"/.test(await simP.innerText()) && /no real course, golfer or statistic is affected/.test(await simP.innerText()), "1: it says in plain words what it does and what it never touches");
  { const b1 = await box(pg.locator(T("cm-sim-start"))), b2 = await box(pg.locator(T("cm-sim-groups"))), b3 = await box(pg.locator(T("cm-sim-speed")));
    ok(b1.height >= 44 && b2.height >= 44 && b3.height >= 44 && b1.x >= 0 && b1.x + b1.width <= 390 && (await noHScroll(pg)), `1: the controls are at least 44px tall and fit a 390px phone with no sideways scroll (${Math.round(b1.height)}/${Math.round(b2.height)}/${Math.round(b3.height)})`); }
  await shot(pg, "d_sim_off_390.png");

  // ---- 2. start 4 groups at 60x
  await pg.locator(T("cm-sim-groups")).selectOption("4"); await pg.locator(T("cm-sim-speed")).selectOption("60");
  await pg.locator(T("cm-sim-start")).click();
  await pg.locator(T("cm-sim-stop")).waitFor({ timeout: 8000 });
  { const st = (await pg.locator(T("cm-sim-status")).innerText()).replace(/\s+/g, " ");
    ok(/Running · 4 simulated groups · 60x speed · started .* by you/.test(st), `2: after Start the status reads running, 4 simulated groups, 60x, started by you ("${st.slice(0, 90)}")`);
    const v = await api("/api/org/gss-test-club/get", OWNER);
    ok(v.sim && v.sim.on === true && v.sim.groups === 4 && v.sim.speed === 60 && v.sim.by === OWNER.id, "2: the server holds exactly that simulation, started by this account");
    const row = pg.locator(T("cm-testlog-row")).first(); await row.scrollIntoViewIfNeeded();
    ok(/Started the simulation \(4 groups, 60x\)/.test(await row.innerText()) && /by you/.test(await row.innerText()), `2: the log's newest line is the start, by you ("${(await row.innerText()).replace(/\s+/g, " ").slice(0, 80)}")`); }
  await pg.locator(T("cm-sim")).scrollIntoViewIfNeeded(); await shot(pg, "d_sim_running_390.png");
  await pg.waitForTimeout(16000); // 16 real seconds at 60x = 16 simulated minutes: group 1 has finished hole 1, group 2 is on the course

  // ---- 3. Live: the simulated groups are drawn and labelled
  await pg.goto(`${base}/#/org/live`, { waitUntil: "load" });
  const ribbon = pg.locator(T("cm-sim-ribbon")); await ribbon.waitFor({ timeout: 15000 });
  { const rb = await box(ribbon);
    ok(/Simulated groups are showing\. They are made up for testing and are not real golfers\./.test(await ribbon.innerText()) && rb.width > 200 && rb.height >= 30, "3: Live carries a visible note that the groups are simulated");
    await pg.getByRole("button", { name: /Refresh/ }).first().click(); // Live refreshes on its own timer; the tester taps Refresh instead of waiting
    // the course map, on the test course (the test outing above is on other ground, so Live offers both courses)
    const courseSel = pg.locator("select").filter({ has: pg.locator("option", { hasText: /GS2 Test Golf Club/ }) }).first();
    await courseSel.selectOption({ label: await courseSel.locator("option", { hasText: /GS2 Test Golf Club/ }).first().innerText() });
    await pg.waitForFunction(() => /[2-4]\s*of [2-4] groups sharing GPS/.test(document.body.innerText.replace(/\s+/g, " ")), null, { timeout: 15000 }).catch(() => {});
    const t1 = await text(pg); const m = t1.match(/(\d+)\s*of (\d+) groups sharing GPS/);
    ok(!!m && Number(m[1]) >= 2 && Number(m[1]) === Number(m[2]) && Number(m[2]) <= 4, `3: on the test course's map every simulated group on the course reports a (simulated) position (${m && m[0]})`);
    await shot(pg, "d_sim_live_390.png");
    await pg.getByRole("button", { name: /Groups & pace/ }).first().click();
    await pg.waitForFunction(() => /Simulated group 1/.test(document.body.innerText), null, { timeout: 15000 }).catch(() => {});
    const t = await text(pg);
    ok(/Simulated group 1/.test(t) && /Simulated group 2/.test(t) && !/Simulated group 5/.test(t), `3: Groups & pace lists Simulated group 1 and 2 (and no fifth group: four were started)`);
    ok(/Sim (Avery|Blake|Casey|Devon|Ellis|Finley|Gray|Harper|Indy|Jules|Kit|Lane|Morgan|Noel|Oakley|Parker)/.test(t) || !/Avery|Blake|Casey/.test(t), "3: a simulated golfer is never shown under a real-looking name (always \"Sim ...\")");
    ok(await noHScroll(pg), "3: no sideways scroll on Live at 390px"); }
  await shot(pg, "d_sim_groups_390.png");

  // ---- 4. Clubhouse (staff pace board) at desktop width
  const d = await open(OWNER, "#/org/clubhouse", { width: 1280, height: 900 });
  await d.pg.waitForFunction(() => /Simulated groups are shown for testing/.test(document.body.innerText), null, { timeout: 15000 }).catch(() => {});
  { const t = await text(d.pg); const rows = await d.pg.locator("table tbody tr").count();
    ok(/Simulated groups are shown for testing\. They are not real golfers\./.test(t) && rows >= 2 && rows <= 4 && (t.match(/Simulated groups are/g) || []).length === 1, `4: the Clubhouse pace board (1280px) lists the simulated groups by tracking number under one note that they are simulated (${rows} rows)`); }
  await shot(d.pg, "d_sim_clubhouse_1280.png");
  await d.pg.goto(`${base}/#/org/live`, { waitUntil: "load" }); await d.pg.locator(T("cm-sim-ribbon")).waitFor({ timeout: 15000 }); await d.pg.waitForTimeout(800); await shot(d.pg, "d_sim_live_1280.png");

  // ---- 5. the clubhouse TV display: display key only, no sign-in, 1920x1080
  const key = await api("/api/org/gss-test-club/tv-key", OWNER, {});
  const tv = await open(null, `#/tv/gss-test-club/${key.key}`, { width: 1920, height: 1080 });
  await tv.pg.waitForFunction(() => /Simulated groups are shown for testing/.test(document.body.innerText), null, { timeout: 20000 }).catch(() => {});
  { const t = await text(tv.pg); const payload = await (await mf.dispatchFetch(`${base}/api/org/gss-test-club/tv`, { headers: { "x-tv-key": key.key } })).json();
    ok(/Simulated groups are shown for testing\. They are not real golfers\./.test(t), "5: the TV display itself says the groups are simulated");
    ok(payload.rows.length >= 2 && payload.rows.length <= 4 && payload.simulated === true, `5: the display's data has the simulated groups (${payload.rows.length})`);
    const nos = payload.rows.map((r) => String(r.no));
    const drawn = await tv.pg.evaluate((ns) => ns.filter((n) => [...document.querySelectorAll("body *")].some((e) => e.children.length === 0 && (e.textContent || "").trim().replace(/^#/, "") === n && e.getBoundingClientRect().width > 0)).length, nos);
    ok(drawn === nos.length, `5: every one of them is drawn on the 1920x1080 display by its tracking number (${drawn}/${nos.length})`);
    ok(!/Sim (Avery|Blake|Casey|Devon|Ellis|Finley|Gray|Harper)/.test(t) && !/GS2SIM/.test(t), "5: the display shows no simulated golfer's name and no code");
    ok(await tv.pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1 && document.documentElement.scrollHeight <= window.innerHeight + 1), "5: the display fits 1920x1080 without scrolling"); }
  await shot(tv.pg, "d_sim_tv_1920x1080.png");
  ok(tv.net.attempts().length === 0 && net.attempts().length === 0 && d.net.attempts().length === 0, "5: production was never contacted");
  await tv.ctx.close();

  // ---- 6. a golfer who is not in the test club
  { const g = await open(GOLFER, "#/org/live"); await g.pg.waitForTimeout(2500); const t = await text(g.pg);
    const b = await api("/api/org/gss-test-club/board", GOLFER), s = await api("/api/org/gss-test-club/sim", GOLFER, { action: "stop" });
    ok(!/Simulated/.test(t) && !/GS2 Test Golf Club/.test(t) && b.s === 403 && s.s === 403, `6: a golfer outside the test club sees no test club and no simulated group, and cannot read or stop it (${b.s}/${s.s})`);
    await g.ctx.close(); }

  // ---- 7. stop it from the note on Live
  { const stop = ribbon.locator("button", { hasText: "Stop simulation" }); const sb = await box(stop);
    ok(sb.height >= 44, `7: the note's Stop control is at least 44px tall (${Math.round(sb.height)})`);
    await stop.click(); await ribbon.waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
    await pg.waitForFunction(() => !/Simulated group/.test(document.body.innerText), null, { timeout: 15000 }).catch(() => {});
    const t = await text(pg); const v = await api("/api/org/gss-test-club/get", OWNER);
    ok(!(await ribbon.count()) && !/Simulated group/.test(t) && v.sim.on === false && v.sim.stoppedBy === OWNER.id, "7: Stop removes the note and every simulated group from Live, and the server records who stopped it"); }
  await d.ctx.close();

  // ---- 8. reset test activity: X closes without removing; confirm removes and logs
  await pg.goto(`${base}/#/org/settings`, { waitUntil: "load" });
  const rbtn = pg.locator(T("cm-testreset-btn")); await rbtn.waitFor({ timeout: 15000 }); await rbtn.scrollIntoViewIfNeeded();
  ok((await box(rbtn)).height >= 44, "8: the Reset test activity control is at least 44px tall");
  await rbtn.click();
  const dlg = pg.locator(T("m9-ask-confirm")); await dlg.waitFor({ timeout: 5000 });
  { const dt = (await dlg.innerText()).replace(/\s+/g, " "); const x = dlg.getByRole("button", { name: "Close" }); const xb = await box(x);
    ok(/Reset test activity/.test(dt) && /1 test event/.test(dt) && /Only test data is removed: no real course, round or golfer is touched/.test(dt), `8: the confirmation says what will be removed and that only test data is ("${dt.slice(0, 80)}")`);
    ok((await x.count()) === 1 && xb.width >= 44 && xb.height >= 44, `8: the confirmation has a visible X named "Close", at least 44px (${Math.round(xb.width)}x${Math.round(xb.height)})`);
    await shot(pg, "d_reset_confirm_390.png");
    await x.click(); await dlg.waitFor({ state: "detached", timeout: 5000 });
    const v = await api("/api/org/gss-test-club/get", OWNER);
    ok(v.events.length === 1 && v.events[0].code === EV.code && !v.testAudit.some((e) => e.action === "reset"), "8: closing with the X removes nothing and logs nothing"); }
  await rbtn.click(); await dlg.waitFor({ timeout: 5000 });
  await dlg.locator("button", { hasText: "Reset test activity" }).click(); await dlg.waitFor({ state: "detached", timeout: 5000 });
  await pg.waitForFunction(() => /Test activity reset: 1 event removed\./.test(document.body.innerText), null, { timeout: 10000 }).catch(() => {});
  { const t = await text(pg); const v = await api("/api/org/gss-test-club/get", OWNER); const e = v.testAudit[0];
    ok(/Test activity reset: 1 event removed\./.test(t), "8: after confirming, the app says one event was removed");
    ok(v.events.length === 0 && e.action === "reset" && e.by === OWNER.id && e.detail.events.length === 1 && e.detail.events[0].code === EV.code && e.detail.events[0].type === "outing", "8: the server removed exactly that test outing and recorded who, when and what");
    const row = pg.locator(T("cm-testlog-row")).first(); await row.waitFor({ timeout: 8000 }); await row.scrollIntoViewIfNeeded(); const rt = (await row.innerText()).replace(/\s+/g, " ");
    ok(/Reset test activity: removed 1 outing \(Friday Test Scramble\)/.test(rt) && /by you/.test(rt) && /\d{1,2}:\d{2}/.test(rt), `8: the log's newest line reads what was removed, when and by whom ("${rt.slice(0, 110)}")`);
    ok((await pg.locator(T("cm-testlog-row")).count()) === 3, "8: the log holds the three actions of this journey (start, stop, reset)");
    ok(await noHScroll(pg), "8: no sideways scroll in Settings at 390px"); }
  await pg.locator(T("cm-testlog")).scrollIntoViewIfNeeded(); await shot(pg, "d_reset_log_390.png");
  await ctx.close();

  // ---- 9. the same Sandbox section at 1280 and in the dark appearance
  { const w = await open(OWNER, "#/org/settings", { width: 1280, height: 900 }); const p2 = w.pg.locator(T("cm-sim")); await p2.waitFor({ timeout: 15000 }); await p2.scrollIntoViewIfNeeded();
    ok((await w.pg.locator(T("cm-testlog-row")).count()) === 3 && (await noHScroll(w.pg)), "9: at 1280px the Sandbox section shows the same log with no sideways scroll"); await shot(w.pg, "d_sandbox_1280.png"); await w.ctx.close();
    const k = await open(OWNER, "#/org/settings", { width: 390, height: 844 }, { "gs:appearance": "apex" }); const p3 = k.pg.locator(T("cm-sim")); await p3.waitFor({ timeout: 15000 }); await p3.scrollIntoViewIfNeeded();
    const c = await k.pg.evaluate(() => { const lum = (s) => { const m = (s.match(/[\d.]+/g) || []).map(Number); const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]); };
      const el = document.querySelector('[data-testid="cm-sim"] h3'); let bgEl = el, bg = "rgba(0, 0, 0, 0)"; while (bgEl && /rgba\(0, 0, 0, 0\)|transparent/.test(bg = getComputedStyle(bgEl).backgroundColor)) bgEl = bgEl.parentElement;
      const a = lum(getComputedStyle(el).color), b = lum(bg); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); });
    ok(c >= 4.5, `9: in the dark appearance the panel heading keeps a contrast of at least 4.5:1 (${c.toFixed(1)})`); await shot(k.pg, "d_sandbox_dark_390.png"); await k.ctx.close(); }
} catch (e) { FAIL++; console.log("  FAIL: threw", e && e.stack ? e.stack.split("\n").slice(0, 4).join(" | ") : e); }
await browser.close(); server.close(); await mf.dispose(); try { rmSync(PERSIST, { recursive: true, force: true }); } catch { /* */ }
console.log(`P13 sandbox tools in the running app: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
