// P5 — running-app test for live course intelligence (pace, spacing, bottlenecks, ranger list, clubhouse
// pace board). Real worker (miniflare) + real built SPA (dist/) + Chromium. Seeds an org outing through the
// REAL paths: org outing create, schedule endpoint, and the GolfRound WebSocket (self-join player per group,
// verified identify, hole scores, consented GPS share + position). Then asserts, as the course employee sees
// it: the bottleneck callout, the ranger "Needs attention" order + "Mark contacted" persistence, the viewer
// role's read-only view + server-side 403, outsider 403, the clubhouse TV board (no names/scores), and
// rendered contrast >= 4.5:1 for small P5 text in all three appearances. Screenshots (DPR 2) at
// 390 / 820 / 1280 go to docs/review/pace/.
// Build first (from greenside/):  npx vite build && npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
// Run:                            node ux/p5_pace_test.mjs
import { openCm } from "./cm_open.mjs";
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
import { evidenceDir } from "./evidence_dir.mjs";

const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.P5_PORT), DO = (c) => ({ className: c, useSQLite: true });
// WS-F — evidence for this phase goes to docs/review/pace2/ (docs/review/pace/ keeps the earlier phases' shots).
const SHOTS = evidenceDir(ROOT, "pace2"); mkdirSync(SHOTS, { recursive: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1" }, // TEST_MODE: only for the __test_prog history seam (reports)
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; res.setHeader("content-type", r.headers.get("content-type") || "application/json"); res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const signup = async (u, n) => J(await mf.dispatchFetch(`${base}/api/account/signup`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: u, password: "secret123", name: n }) }));
const H = (a) => ({ "x-account-id": a.accountId, "x-account-secret": a.secret, "content-type": "application/json" });
const post = async (p, a, b) => J(await mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: a ? H(a) : { "content-type": "application/json" }, body: JSON.stringify(b || {}) }));
const get = async (p, a) => J(await mf.dispatchFetch(`${base}${p}`, { headers: a ? H(a) : {} }));

// ---------- seed: org, staff, outing, schedule ----------
const owner = await signup("p5owner", "Sam");
const viewer = await signup("p5viewer", "Val");
const outsider = await signup("p5outsider", "Oz");
const orgId = (await post("/api/org/create", owner, { name: "Riverside Golf Club" })).orgId;
const inv = await post(`/api/org/${orgId}/invite`, owner, { role: "viewer" });
await post(`/api/org/${orgId}/accept`, viewer, { code: inv.code });
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 4, 5, 4, 4, 3, 4, 5];
const LAT = 43.0731, LNG = -89.4012;
const course = PARS.map((par, i) => ({ num: i + 1, par, si: i + 1 }));
const code = (await post(`/api/org/${orgId}/outing`, owner, { name: "Member-Guest", courseName: "Riverside", customCard: { reason: "test scorecard" }, lat: LAT, lng: LNG, course, players: [], formats: { gross: true }, handicapMode: "gross", teamMode: false })).code;
ok(!!code, "outing created");
const startsAt = Date.now() - 130 * 60000;   // group 1 teed 130 min ago; 10-min intervals after
ok((await post(`/api/org/${orgId}/outing/${code}/schedule`, owner, { startsAt, tz: "America/Chicago" })).ok, "outing start time scheduled");

// One player per group through the real GolfRound socket (self-join, verified identify, scores, GPS).
const PLAYERS = [
  { id: "pAmy", name: "Amy Lee", group: "1", thru: 9 },
  { id: "pBen", name: "Ben Ortiz", group: "2", thru: 6 },
  { id: "pCal", name: "Cal Wren", group: "3", thru: 6, gpsHole: 7 },
  { id: "pDee", name: "Dee Park", group: "4", thru: 5 },
  { id: "pEli", name: "Eli Shaw", group: "5", thru: 0 },
];
async function seedPlayer(p) {
  const res = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; const inbox = [];
  ws.accept(); ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  const waitFor = async (pred, ms = 3000) => { const t = Date.now(); while (Date.now() - t < ms) { const m = inbox.find(pred); if (m) return m; await sleep(15); } return null; };
  ws.send(JSON.stringify({ type: "addPlayer", id: p.id, name: p.name, hcp: 10, group: p.group }));
  const sess = await waitFor((m) => m.type === "session" && m.pid === p.id);
  ok(!!sess?.sk, `${p.name}: session key minted on self-join`);
  ws.send(JSON.stringify({ type: "identify", pid: p.id, sk: sess?.sk, rid: 1 }));
  await waitFor((m) => m.type === "identified");
  for (let h = 1; h <= p.thru; h++) ws.send(JSON.stringify({ type: "score", playerId: p.id, hole: h, strokes: PARS[h - 1] + (h % 3 === 0 ? 1 : 0) }));
  if (p.gpsHole) {
    ws.send(JSON.stringify({ type: "shareStart", id: p.id, op: "s1" }));
    const ack = await waitFor((m) => m.type === "shareAck" && m.id === p.id);
    ok(!!ack, `${p.name}: GPS share acknowledged (${JSON.stringify(inbox.filter((m) => m.type !== "state").map((m) => m.type))})`);
    ws.send(JSON.stringify({ type: "pos", id: p.id, lat: LAT + 0.004, lng: LNG + 0.003, acc: 6, hole: p.gpsHole, gen: ack?.gen }));
  }
  await sleep(150);
  // A GPS-sharing phone stays connected (closing the socket drops its fix, by design); others hang up.
  if (p.gpsHole) openSockets.push(ws); else { try { ws.close(); } catch { /* */ } }
}
const openSockets = [];
for (const p of PLAYERS) await seedPlayer(p);
const board0 = await get(`/api/org/${orgId}/board`, owner);
const st0 = board0.rounds?.[0]?.state;
ok(st0 && st0.players.length === 5 && Object.keys(st0.scores || {}).length === 4, "board shows 5 groups, 4 with scores");
ok(!!board0.rounds?.[0]?.positions?.pCal, `GPS fix for group 3 on the board (${JSON.stringify(board0.rounds?.[0]?.positions)})`);
ok(board0.rounds?.[0]?.startsAt === startsAt, `scheduled start on the board (${board0.rounds?.[0]?.startsAt} vs ${startsAt})`);

// ---------- server-side permission checks (non-staff) ----------
ok((await post(`/api/org/${orgId}/ranger`, viewer, { code, group: "2", action: "contacted" })).s === 403, "viewer (non-staff) is refused the ranger action by the server");
ok((await post(`/api/org/${orgId}/ranger`, outsider, { code, group: "2", action: "contacted" })).s === 403, "outsider is refused the ranger action");
ok((await get(`/api/org/${orgId}/board`, outsider)).s === 403, "outsider cannot read the board");

// ---------- browser ----------
const browser = await blockProductionAll(await chromium.launch());
const ctxFor = async (acc, width, height, mode) => {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|maptiler|mapbox/, (r) => r.abort());
  await ctx.addInitScript((a) => { try { localStorage.setItem("gs:account", JSON.stringify(a.acc)); if (a.mode && a.mode !== "coastal") localStorage.setItem("gs:appearance", a.mode); else localStorage.removeItem("gs:appearance"); } catch { /* */ } }, { acc: { id: acc.accountId, secret: acc.secret, name: acc.name || "Staff", username: acc.username }, mode });
  return ctx;
};
const openSection = async (pg, label) => { await openCm(pg, label); await pg.waitForTimeout(400); };
const openTab = async (pg, label) => { await pg.getByRole("button", { name: label }).first().click(); await pg.waitForTimeout(250); };
const load = async (pg) => { await pg.goto(`${base}/#/org`, { waitUntil: "load", timeout: 30000 }); await pg.waitForSelector(".cm-main", { timeout: 10000 }); await pg.waitForTimeout(1800); };

// Compositing-aware rendered contrast of an element's text against what is actually painted beneath it.
const CONTRAST = (sels) => {
  const parse = (s) => {
    s = String(s || "");
    let m = s.match(/rgba?\(([^)]+)\)/);
    if (m) { const p = m[1].split(/[ ,/]+/).filter(Boolean).map(parseFloat); return [p[0], p[1], p[2], p[3] === undefined ? 1 : p[3]]; }
    m = s.match(/color\(srgb ([^)]+)\)/);
    if (m) { const p = m[1].split(/[ /]+/).filter(Boolean).map(parseFloat); return [p[0] * 255, p[1] * 255, p[2] * 255, p[3] === undefined ? 1 : p[3]]; }
    return null;
  };
  const over = (top, bot) => { const a = top[3]; return [top[0] * a + bot[0] * (1 - a), top[1] * a + bot[1] * (1 - a), top[2] * a + bot[2] * (1 - a), 1]; };
  const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const L = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  const ratio = (a, b) => { const x = L(a), y = L(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const out = [];
  for (const sel of sels) {
    for (const el of Array.from(document.querySelectorAll(sel)).slice(0, 6)) {
      if (!el.textContent.trim() || el.getBoundingClientRect().width === 0) continue;
      const layers = []; let n = el; let opacity = 1;
      while (n && n.nodeType === 1) {
        const cs = getComputedStyle(n); opacity *= parseFloat(cs.opacity || "1");
        let c = parse(cs.backgroundColor);
        if ((!c || c[3] === 0) && cs.backgroundImage && /gradient/.test(cs.backgroundImage)) c = parse(cs.backgroundImage);
        if (c && c[3] > 0) { layers.push(c); if (c[3] >= 0.999) break; }
        n = n.parentElement;
      }
      let bg = [255, 255, 255, 1];
      for (let i = layers.length - 1; i >= 0; i--) bg = over(layers[i], bg);
      let fg = parse(getComputedStyle(el).color) || [0, 0, 0, 1];
      fg = over([fg[0], fg[1], fg[2], fg[3] * opacity], bg);
      out.push({ sel, text: el.textContent.trim().slice(0, 30), fs: parseFloat(getComputedStyle(el).fontSize), r: Math.round(ratio(fg, bg) * 100) / 100 });
    }
  }
  return out;
};
const SMALL = [".pv-tag", ".pv-legend-t", ".pv-legend-h", ".pz-tvlink .cm-help", ".pz-chip", ".pz-alert-t", ".pz-alert-s", ".pz-row .sub", ".pz-row .nm", ".pz-cause", ".lc-sum", ".lc-detail dt", ".lc-detail dd", ".lc-legend span", ".pz-count", ".pz-tv-sub", ".pz-tv-table th", ".pz-tv-table td", ".pz-tv-note", ".pz-tv-foot", ".pz-tv-sum span"];

// ===== Owner, desktop: callout, table, ranger list, mark contacted =====
{
  const ctx = await ctxFor(owner, 1280, 900, "coastal");
  const pg = await ctx.newPage();
  await load(pg);
  await openSection(pg, "Live Course");
  await openTab(pg, /^Needs attention/); // P15: the callout heads the attention list, so the map keeps the whole screen
  const alerts = await pg.locator(".pz-alert").allInnerTexts();
  ok(alerts.length === 1, `exactly one bottleneck callout (got ${alerts.length})`);
  const a0 = (alerts[0] || "").replace(/\s+/g, " ");
  ok(/Likely bottleneck at hole 7/.test(a0), `callout names hole 7 with its confidence (${a0})`);
  // Seeded scores arrive in one burst (batch entry), so timing is estimated, not measured: the wording must say "likely".
  ok(/Likely cause: Group 2 is about \d+ min behind with open space ahead, holding up Group 3\..*confirm on course/.test(a0), "callout names Group 2 as the LIKELY cause holding up Group 3 (estimated, not confirmed)");
  ok(!/Confirmed/.test(a0), "never says 'Confirmed' without measured evidence");
  await pg.screenshot({ path: join(SHOTS, "desktop_1280_live_callout.png") });

  await openTab(pg, "Groups and pace");
  const rows = await pg.$$eval(".cm-gtable tbody tr", (trs) => trs.map((tr) => Array.from(tr.querySelectorAll("td")).map((td) => td.textContent.trim())));
  const row = (g) => rows.find((r) => new RegExp(`Group ${g}(?!\\d)`).test(r[0])) || [];
  const tvRefs = rows.map((r) => (r[0].match(/^(\d{3}) /) || [])[1]).filter(Boolean);
  ok(tvRefs.length === rows.length && new Set(tvRefs).size === tvRefs.length, `staff table shows a unique TV tracking number per group (${tvRefs.join(",")})`);
  ok(/On pace/.test(row(1)[5] || ""), `Group 1 on pace (${row(1)[5]})`);
  ok(/min behind/.test(row(2)[5] || "") && /1 group waiting/.test(row(2)[5] || ""), `Group 2 behind, with one group waiting (${row(2)[5]})`);
  ok(/3 holes/.test(row(2)[6] || ""), `Group 2 gap ahead = 3 holes (${row(2)[6]})`);
  ok(/Same hole as Group 2/.test(row(3)[6] || ""), `Group 3 shares hole 7 with Group 2 (${row(3)[6]})`);
  ok(row(3)[2] === "7" && row(4)[2] === "6", `current holes: G3 7 (GPS), G4 6 (${row(3)[2]}, ${row(4)[2]})`);
  const waitRef = (await pg.locator('[data-testid="lc-waiting"] .lc-badge').first().innerText().catch(() => "")).trim();
  { const w = (await pg.locator('[data-testid="lc-waiting"]').innerText()).replace(/\s+/g, " "); ok(/1 not started/.test(w) && /Group 5/.test(w) && !row(5).length, `Group 5 has not started: listed as not started, not among the groups on the course (${w})`); }
  await pg.screenshot({ path: join(SHOTS, "desktop_1280_groups_pace.png") });

  await openTab(pg, /^Needs attention/);
  const order = await pg.$$eval(".pz-row", (rs) => rs.map((r) => r.getAttribute("data-key")));
  ok(order.join(",") === [`${code}:2`, `${code}:4`, `${code}:3`].join(","), `ranger order: cause, then free-running slow group, then held-up group (${order.join(",")})`);
  ok(/held up by Group 2/.test(await pg.locator(`.pz-row[data-key="${code}:3"]`).innerText()), "Group 3 (behind, but stuck behind Group 2) is labelled held up, not the cause");
  // P15: the row names the group, its pace and hole; what each figure rests on is one tap away in the group's own panel.
  ok(!/measured/i.test(await pg.locator('[data-testid="lc-attention"]').innerText()), "the attention list never calls score timing or estimates measured");
  ok(!(await pg.locator(".pz-row", { hasText: "Group 1" }).count()), "on-pace group not in the ranger list");
  await pg.screenshot({ path: join(SHOTS, "desktop_1280_ranger.png") });
  await pg.locator(`.pz-row[data-key="${code}:2"] button`, { hasText: "Contacted" }).click();
  await pg.waitForTimeout(600);
  const order2 = await pg.$$eval(".pz-row", (rs) => rs.map((r) => r.getAttribute("data-key")));
  ok(order2[order2.length - 1] === `${code}:2`, `contacted group moves to the end (${order2.join(",")})`);
  ok(/Contacted .* by you/.test(await pg.locator(`.pz-row[data-key="${code}:2"]`).innerText()), "row shows who contacted and when");
  // WS-F — physical observation: the ranger records where they saw group 4.
  await pg.locator(`.pz-row[data-key="${code}:4"] select`).selectOption("6");
  await pg.waitForTimeout(600);
  const t4 = await pg.locator(`.pz-row[data-key="${code}:4"]`).innerText();
  await openTab(pg, "Groups and pace");
  const panel = async (n) => { await pg.locator(`.cm-gtable tr[data-group="${code}:${n}"] .lc-namebtn`).click(); return { t: (await pg.locator('[data-testid="lc-detail"]').innerText()).replace(/\s+/g, " "), pv: await pg.locator('[data-testid="lc-detail"] .pv-tag').getAttribute("data-prov") }; };
  const d4 = await panel(4), d2 = await panel(2), d3 = await panel(3);
  ok(/Seen on hole 6/.test(t4) && /Hole 6 Seen by staff/.test(d4.t), `sighting recorded and the group's hole is shown as seen by staff (${d4.t.slice(0, 80)})`);
  ok(d2.pv === "est-position" && /Hole 7 Estimated/.test(d2.t), `the group's panel says its pace and hole are estimated (${d2.pv}; ${d2.t.slice(0, 70)})`);
  ok(/Hole 7 GPS/.test(d3.t) && !/measured/i.test(d3.t), `a group sharing location is shown by GPS, never as a measured pace (${d3.t.slice(0, 70)})`);
  const b1 = await get(`/api/org/${orgId}/board`, owner);
  ok(b1.seen?.[`${code}:4`]?.hole === 6 && b1.seen[`${code}:4`].by === owner.accountId, "sighting persisted in the Organization DO with hole, time and actor");
  ok(b1.ranger?.[`${code}:2`]?.by === owner.accountId && Date.now() - b1.ranger[`${code}:2`].at < 60000, "contact persisted in the Organization DO with actor + timestamp");
  await pg.reload({ waitUntil: "load" }); await pg.waitForTimeout(1800);
  await openSection(pg, "Live Course"); await openTab(pg, /^Needs attention/);
  ok(/Contacted/.test(await pg.locator(`.pz-row[data-key="${code}:2"]`).innerText().catch(() => "")), "contact survives a reload");
  await pg.screenshot({ path: join(SHOTS, "desktop_1280_ranger_contacted.png") });

  await openSection(pg, "Clubhouse");
  const tv = await pg.locator(".pz-tv").innerText();
  const tvNos = await pg.$$eval(".pz-tv-table tbody tr td:first-child", (tds) => tds.map((td) => td.textContent.trim()));
  ok(tvNos.length >= 4 && tvNos.every((t) => /^\d{3}$/.test(t)), `clubhouse board lists groups by 3-digit tracking number only (${tvNos.join(",")})`);
  ok(new Set(tvNos).size === tvNos.length, "tracking numbers are unique on the board");
  ok(tvNos.every((t) => tvRefs.includes(t) || t === waitRef), "every TV tracking number matches a staff-side TV # reference");
  ok(!/Group\s*\d/i.test(tv), "clubhouse board shows no group numbers");
  ok(!PLAYERS.some((p) => tv.includes(p.name) || tv.includes(p.name.split(" ")[0])), "clubhouse board shows no golfer names");
  ok(/waiting around hole 7/.test(tv) && !/Group 2 is/.test(tv), "clubhouse announces the delay hole without blaming a group");
  // The board is rendered from the PUBLIC endpoint: capture what the page actually fetched.
  const pub = await pg.evaluate(async (o) => (await fetch(`/api/org/${o}/tv`, { headers: { "x-account-id": JSON.parse(localStorage.getItem("gs:account")).id, "x-account-secret": JSON.parse(localStorage.getItem("gs:account")).secret } })).text(), orgId);
  const leaks = [...PLAYERS.flatMap((p) => [p.id, p.name, p.name.split(" ")[0], p.name.split(" ")[1]]), code, "Member-Guest", "\"lat\"", "\"lng\"", "groupId", "eventCode", "Group 1", "Group 2", "scores"].filter((x) => pub.replace(/"club":"[^"]*"/, "").includes(x));
  ok(leaks.length === 0, `ADVERSARIAL: the public TV payload the board renders contains no names / group ids / codes / coordinates / scores (found: ${leaks.join(", ")})`);
  await pg.screenshot({ path: join(SHOTS, "desktop_1280_clubhouse.png") });
  // display link for a clubhouse TV (no staff sign-in)
  await pg.locator(".pz-tvlink button", { hasText: "Create display link" }).click(); await pg.waitForTimeout(500);
  const link = (await pg.locator(".pz-tvlink-out code").innerText()).trim();
  ok(/#\/tv\/[A-Za-z0-9_-]+\/[A-Za-z0-9]{20,}$/.test(link), `display link created and shown once (${link.replace(/[A-Za-z0-9]{20,}$/, "<key>")})`);
  const tvCtx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  await tvCtx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  const tvPg = await tvCtx.newPage();
  await tvPg.goto(link.replace(/^https?:\/\/[^/]+/, base), { waitUntil: "load" }); await tvPg.waitForSelector(".pz-tv-table", { timeout: 10000 });
  const tvNos2 = await tvPg.$$eval(".pz-tv-table tbody tr td:first-child", (tds) => tds.map((td) => td.textContent.trim()));
  ok(JSON.stringify([...tvNos2].sort()) === JSON.stringify([...tvNos].sort()), "standalone clubhouse display (display key, not signed in) shows the same tracking numbers");
  ok(!(await tvPg.evaluate(() => localStorage.getItem("gs:account"))), "the clubhouse display holds no staff account");
  await tvPg.screenshot({ path: join(SHOTS, "tv_1920_signature_display_link.png") });
  await tvCtx.close();
  // WS-F — the same display in Daylight appearance (TV evidence, both appearances)
  const tvCtxD = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  await tvCtxD.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await tvCtxD.addInitScript(() => { try { localStorage.setItem("gs:appearance", "apex"); } catch { /* */ } });
  const tvPgD = await tvCtxD.newPage();
  await tvPgD.goto(link.replace(/^https?:\/\/[^/]+/, base), { waitUntil: "load" }); await tvPgD.waitForSelector(".pz-tv-table", { timeout: 10000 });
  const tvSamples = await tvPgD.evaluate(CONTRAST, [".pz-tv-table td", ".pz-tv-table th", ".pz-tv-foot", ".pz-tv-sub", ".pz-chip"]);
  ok(tvSamples.length >= 5 && tvSamples.every((x) => x.r >= 4.5), `[daylight] TV display text >= 4.5:1 (min ${Math.min(...tvSamples.map((x) => x.r))})`);
  await tvPgD.screenshot({ path: join(SHOTS, "tv_1920_daylight_display_link.png") });
  await tvCtxD.close();
  // tracking numbers stay put when a new group joins the board
  await seedPlayer({ id: "pFay", name: "Fay Moss", group: "6", thru: 0 });
  await pg.waitForTimeout(21500);
  const tvNos3 = await pg.$$eval(".pz-tv-table tbody tr td:first-child", (tds) => tds.map((td) => td.textContent.trim()));
  ok(tvNos.every((n) => tvNos3.includes(n)) && tvNos3.length === tvNos.length + 1, `existing tracking numbers unchanged when a group enters (${tvNos.join(",")} -> ${tvNos3.join(",")})`);
  // DISPLAY-B: TV mode asks for the layout first (shared Dialog), then fills the screen
  await pg.locator(".pz-tv-btn").click(); await pg.locator('[data-testid="dsp-layout-dialog"]').waitFor({ timeout: 5000 });
  ok(await pg.evaluate(() => getComputedStyle(document.querySelector(".pz-tv")).position !== "fixed"), "TV mode asks for the layout before going full screen");
  await pg.locator('[data-testid="dsp-start"]').click(); await pg.waitForTimeout(300);
  ok(await pg.evaluate(() => getComputedStyle(document.querySelector(".pz-tv")).position === "fixed"), "TV mode fills the screen");
  await pg.screenshot({ path: join(SHOTS, "desktop_1280_clubhouse_tv.png") });
  await pg.locator(".pz-tv-btn").click(); await pg.waitForTimeout(200);

  await openSection(pg, "Settings");
  ok(await pg.locator("#pz-targetMin18").inputValue() === "255", "settings show the 4h15 default");
  await ctx.close();
}

// ===== Viewer (non-staff role): can read, cannot act =====
{
  const ctx = await ctxFor(viewer, 390, 844, "coastal");
  const pg = await ctx.newPage();
  await load(pg);
  await openSection(pg, "Live Course");
  await openTab(pg, /^Needs attention/);
  ok(await pg.locator(".pz-row").count() === 3, "viewer sees the ranger list");
  ok(await pg.locator(".pz-row button").count() === 0, "viewer gets no Mark contacted control");
  const st = await pg.evaluate(async (a) => (await fetch(`/api/org/${a.orgId}/ranger`, { method: "POST", headers: { "x-account-id": a.id, "x-account-secret": a.secret, "content-type": "application/json" }, body: JSON.stringify({ code: a.code, group: "4", action: "contacted" }) })).status, { orgId, id: viewer.accountId, secret: viewer.secret, code });
  ok(st === 403, `viewer's direct ranger request is refused by the server (${st})`);
  await pg.locator(".cm-hamb").click(); await pg.waitForTimeout(250);
  ok(await pg.locator(".cm-drawer-panel .cm-nav button", { hasText: "Management" }).count() === 0 && await pg.locator("#pz-targetMin18").count() === 0, "viewer has no settings / pace-target controls");
  await pg.keyboard.press("Escape");
  await ctx.close();
}

// ===== Screenshots: mobile 390 / tablet 820 / desktop 1280, + contrast in all appearances =====
for (const mode of ["coastal", "apex", "lowpower"]) {
  for (const [w, h, name] of [[390, 844, "mobile_390"], [820, 1180, "tablet_820"], [1280, 900, "desktop_1280"]]) {
    const ctx = await ctxFor(owner, w, h, mode);
    const pg = await ctx.newPage();
    await load(pg);
    await openSection(pg, "Live Course");
    await openTab(pg, /^Needs attention/);
    const hOverflow = await pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    ok(hOverflow <= 1, `[${mode}/${name}] no horizontal page overflow on the ranger view (${hOverflow}px)`);
    if ((mode === "coastal" || mode === "apex") && (w === 390 || w === 1280)) await pg.screenshot({ path: join(SHOTS, `${name}_${mode}_ranger.png`), fullPage: w === 390 });
    let samples = await pg.evaluate(CONTRAST, SMALL);
    await openTab(pg, "Groups and pace");
    samples = samples.concat(await pg.evaluate(CONTRAST, [".pz-chip", ".pz-cause", ".pz-gap"]));

    await openSection(pg, "Clubhouse");
    samples = samples.concat(await pg.evaluate(CONTRAST, SMALL));

    if (w === 1280) {
      const bad = samples.filter((s) => s.r < 4.5);
      ok(samples.length >= 10, `[${mode}] sampled ${samples.length} small-text elements`);
      ok(bad.length === 0, `[${mode}] all P5 small text >= 4.5:1 (min ${Math.min(...samples.map((s) => s.r))}; failing: ${bad.map((b) => `${b.sel} "${b.text}" ${b.r}`).join(" | ")})`);
    }
    await ctx.close();
  }
}

// ===== Reports (after the live checks: seeding history changes live pace from estimated to measured) =====
{
  // Seed historical hole times for this outing (TEST_MODE seam) and read the staff Reports view.
  {
    const res = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } });
    const ws = res.webSocket; ws.accept(); const got = []; ws.addEventListener("message", (e) => { try { got.push(JSON.parse(e.data)); } catch { /* */ } });
    // Move the outing's schedule into the past so the whole seeded round (tee to 18th green) is history.
    const histStart = Date.now() - 6 * 3600000;
    ok((await post(`/api/org/${orgId}/outing/${code}/schedule`, owner, { startsAt: histStart, tz: "America/Chicago" })).ok, "outing rescheduled into the past for the history seed");
    const mins = PARS.map((p) => 255 * p / 72); const hist = {};
    // P18A: a hole is called a bottleneck only after five groups were held up there, so the first group is stopped there and five wait behind it.
    ws.send(JSON.stringify({ type: "addPlayer", id: "hist6", name: "Hist Six", hcp: 9, group: "6" }));
    for (let i = 0; i < 100 && !got.some((m) => m.type === "session" && m.pid === "hist6"); i++) await sleep(20);
    for (let g = 1; g <= 6; g++) {
      const tee = histStart + (g - 1) * 10 * 60000; let t = tee + 60000; const h = { "1": { gf: t } };
      for (let n = 1; n <= 18; n++) { t += (mins[n - 1] + (n === 7 && g === 1 ? 45 : 0)) * 60000; const front = g > 1 ? hist[String(g - 1)].h[String(n)].c : 0; t = Math.max(t, front + 2 * 60000); h[String(n)] = { ...(h[String(n)] || {}), c: Math.round(t) }; }
      hist[String(g)] = { h };
    }
    ws.send(JSON.stringify({ type: "__test_prog", groups: hist }));
    for (let i = 0; i < 100 && !got.some((m) => m.type === "__test_prog_ok"); i++) await sleep(20);
    try { ws.close(); } catch { /* */ }
  }
  for (const mode of ["coastal", "apex", "lowpower"]) {
  const ctx = await ctxFor(owner, 1280, 900, mode);
  const pg = await ctx.newPage();
  await load(pg);
  await openSection(pg, "Reports");
  await pg.locator('[data-testid="cmr-pace"]').click(); // P16: Reports opens on Course intelligence; pace is its second tab
  await pg.waitForSelector(".pr-conf", { timeout: 10000 });
  const conf = await pg.locator(".pr-conf").getAttribute("data-confidence");
  ok(conf === "good" || conf === "partial", `reports show a coverage/confidence banner (${conf})`);
  ok(await pg.locator(".pr-table tbody tr").count() === 18, "hole-by-hole table lists every hole with recorded times");
  ok(/hole 7|^7/m.test(await pg.locator(".cm-panel", { hasText: "Recurring bottlenecks" }).innerText()) || (await pg.locator(".cm-panel", { hasText: "Recurring bottlenecks" }).innerText()).includes("7"), "hole 7 appears among the bottlenecks");
  // WS-F — every figure family carries a sample count + confidence and its provenance tag; nothing is "measured".
  ok(await pg.locator(".pr-stats .cm-stat .pv-conf").count() === 4 && await pg.locator(".pr-stats .cm-stat .pv-tag").count() >= 4, "each headline figure shows n + confidence and its source tag");
  ok(await pg.locator(".pr-table tbody tr .pv-conf").count() === 18, "every hole row shows its sample count + confidence");
  ok(await pg.locator(".pr-ranger .pv-conf").count() === 1 && /Ranger effectiveness/.test(await pg.locator(".pr-ranger").innerText()), "ranger effectiveness panel with sample count + confidence");
  ok(await pg.locator(".pr .pv-legend").count() === 1 && /Est\. wait/.test(await pg.locator(".pr .pv-legend").innerText()), "reports carry one provenance legend");
  ok(!/measured/i.test(await pg.locator(".pr").innerText()), "reports never call score timing measured");
  ok(/Middle half/i.test(await pg.locator(".pr-table thead").innerText()), "hole table shows the distribution (middle half)");
  if (mode === "coastal" || mode === "apex") await pg.screenshot({ path: join(SHOTS, `desktop_1280_${mode}_reports.png`), fullPage: true });
  const rs = await pg.evaluate(CONTRAST, [".pr-conf", ".pr-tag", ".pr-over", ".pr-table td", ".cm-stat .lab", ".cm-stat .h", ".cm-help", ".pr-srcbtn", ".pv-tag", ".pv-conf", ".pv-legend-t", ".pv-legend-h"]);
  const badR = rs.filter((x) => x.r < 4.5);
  ok(rs.length >= 8 && badR.length === 0, `[${mode}] reports small text >= 4.5:1 (n=${rs.length}; failing: ${badR.map((b) => `${b.sel} "${b.text}" ${b.r}`).join(" | ")})`);
  await ctx.close();
  if (mode === "coastal" || mode === "apex") {
    const mctx = await ctxFor(owner, 390, 844, mode);
    const mp = await mctx.newPage();
    await load(mp);
    await openSection(mp, "Reports");
    await mp.locator('[data-testid="cmr-pace"]').click();
    await mp.waitForSelector(".pr-conf", { timeout: 10000 });
    const ov = await mp.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    ok(ov <= 1, `[${mode}/390] reports have no horizontal page overflow (${ov}px)`);
    await mp.screenshot({ path: join(SHOTS, `mobile_390_${mode}_reports.png`), fullPage: true });
    await mctx.close();
  }
  }

}

for (const ws of openSockets) { try { ws.close(); } catch { /* */ } }
await browser.close(); server.close(); await mf.dispose();
console.log(`P5 pace intelligence (running app): ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
