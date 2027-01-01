// R-SHARED-2 — the ONE shared Add Golfers picker (src/components/AddGolfers.tsx, used by everyday Home) is
// reused wherever golfers are added in other formats. Drives the REAL built app against the REAL worker
// (miniflare) and asserts, per converted screen:
//   * Ryder Cup commissioner setup (Players & teams): same sheet, friends + guests, handicap capture,
//     side (Unassigned / Team A / Team B), long names, add + remove — persisted in the CupEvent roster with
//     account linkage ("acct_<id>"), team and handicap; already-on-roster golfers shown as "Added".
//   * Outing registration (staff Walk-in + "Add golfer" to a group): same sheet, Individual/Group slot,
//     contact fields per policy, max count, long names, add + remove — persisted as registrations.
// Plus rendered contrast (>= 4.5:1 small text) of the picker in Signature / Daylight / Battery and
// screenshots at 390 / 820 / 1280 (deviceScaleFactor 2) to docs/review/addgolfers/.
// Home's own behaviour is covered by ux/b6_players_test.mjs (run separately; unchanged call site).
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { evidenceDir } from "./evidence_dir.mjs";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "addgolfers"); mkdirSync(SHOTS, { recursive: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
// Cup uses a WebSocket: proxy upgrades to miniflare (buffer early frames until the worker socket is ready).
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
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return {}; } };
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
const api = (p, a, b) => mf.dispatchFetch(base + p, { method: b ? "POST" : "GET", headers: { ...(a ? auth(a) : {}), "content-type": "application/json", "cf-connecting-ip": "203.0.113.9" }, body: b ? JSON.stringify(b) : undefined });
const signup = async (username, name) => J(await api("/api/account/signup", null, { username, password: "secret123", name }));

// ---- accounts: a commissioner/staffer (Dana) with an account friend (Jane, hcp 9.6) ----
const dana = await signup("danapro", "Dana");
const jane = await signup("birdiejane", "Jane Whitfield");
const D = { id: dana.accountId, secret: dana.secret };
ok(dana.ok && jane.ok, "setup: two real accounts created");
await api("/api/account/friends", D, { add: { id: jane.accountId, name: "Jane Whitfield" } });
const me = await J(await api("/api/account/me", D));
ok((me.friends || []).some((f) => f.id === jane.accountId), "setup: Jane is Dana's account friend");

const LONG40 = "Maximilian Bartholomew-Featherstonehaugh"; // 40 chars — the Cup/round name limit
const LONG60 = "Alexandria Konstantinopoulou-Vanderbilt de la Fuente Ortega"; // > 40 chars, registration keeps 60

const browser = await blockProductionAll(await chromium.launch()); // the production site is never contacted from a test
const newCtx = async (w, h, mode) => {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline/, (r) => r.abort());
  await ctx.addInitScript((a) => { try { localStorage.setItem("gs:account", JSON.stringify(a.acc)); if (a.mode && a.mode !== "coastal") localStorage.setItem("gs:appearance", a.mode); else localStorage.removeItem("gs:appearance"); localStorage.setItem("gs:profile:" + a.acc.id, JSON.stringify({ recent: [{ name: "Casey Recent", hcp: 14 }] })); for (const [k, v] of a.extra) localStorage.setItem(k, v); } catch {} },
    { acc: { id: D.id, secret: D.secret, name: "Dana", username: "danapro" }, mode, extra: ctx_extra });
  return ctx;
};
let ctx_extra = [];

// =============================== RYDER CUP ===============================
const cup = await J(await api("/api/cup/create", { id: dana.accountId, secret: dana.secret }, /* P10-A: Dana, the commissioner signed in on these screens, creates it */ { name: "Fall Classic", teams: { A: { name: "Eagles", color: "#15392a" }, B: { name: "Hawks", color: "#9a2b2b" } } }));
ok(!!cup.code && !!cup.adminToken, "cup: created via the real worker");
ctx_extra = [["gs:cup:" + cup.code + ":token", cup.adminToken]];
const openCupPicker = async (pg) => {
  await pg.goto(`${base}/#/cup/${cup.code}`, { waitUntil: "load", timeout: 20000 });
  await pg.waitForSelector(".cup-conn", { state: "detached", timeout: 8000 }).catch(() => {});
  await pg.waitForTimeout(700);
  await pg.locator('button[aria-label="Setup"]').first().click();
  await pg.waitForTimeout(300);
  await pg.locator(".cuc-head", { hasText: "Players & teams" }).first().click();
  await pg.waitForTimeout(300);
  // Invite-only roster (R-SHARED-2 follow-up): the picker is the "Add from the app" route inside the
  // single "Invite golfers" sheet.
  await pg.locator(".cup-invite").click(); await pg.waitForTimeout(300);
};
{
  const ctx = await newCtx(390, 844, "coastal");
  const pg = await ctx.newPage();
  await openCupPicker(pg);
  ok(await pg.locator(".cup-addgolfers").isVisible().catch(() => false), "cup: commissioner Players & teams has the shared 'Add golfers' control (same .addgolfers style as Home)");
  await pg.locator(".cup-addgolfers").click(); await pg.waitForTimeout(500);
  const sheet = pg.locator(".ag-sheet");
  ok(await sheet.isVisible().catch(() => false), "cup: the SAME .ag-sheet picker opens");
  ok((await pg.locator('.ag-sheet[role="dialog"][aria-modal="true"]').count()) === 1, "cup: picker is an aria-modal dialog");
  ok(await pg.locator(".ag-sides").isVisible().catch(() => false), "cup: 'Add to' side choice (Unassigned / Eagles / Hawks) is shown");
  await pg.locator('.ag-row[data-kind="friend"], .ag-row[data-kind="golfer"]').first().waitFor({ timeout: 8000 }).catch(() => {});
  ok(await pg.locator(".ag-row").first().getByText("Jane Whitfield").isVisible().catch(() => false), "cup: account golfers are offered first");
  ok(await pg.locator('.ag-row[data-kind="partner"]', { hasText: "Casey Recent" }).getByText("Saved partner · Hcp 14").isVisible().catch(() => false), "cup: recent partners are offered, said to be saved partners, with the saved handicap");
  // P14-I: a tap selects the golfer's own card; there is no second list and no handicap field in this window
  await pg.locator(".ag-row", { hasText: "Jane Whitfield" }).click(); await pg.waitForTimeout(150);
  ok((await pg.locator(".ag-row", { hasText: "Jane Whitfield" }).count()) === 1 && (await pg.locator('.ag-row[aria-pressed="true"]').count()) === 1, "cup: picking a friend selects their one card");
  ok((await pg.locator(".ag-sheet input").count()) === 1 && (await pg.locator(".ag-search input").count()) === 1, "cup: the search box is the only field in the window (no handicap entry)");
  // long guest name (40 chars) via Enter
  await pg.locator(".ag-search input").fill(LONG40); await pg.keyboard.press("Enter"); await pg.waitForTimeout(150);
  ok((await pg.locator('.ag-row[aria-pressed="true"]').count()) === 2 && (await pg.locator('.ag-row[data-kind="guest"]').count()) === 1, "cup: a guest is added by typing a name + Enter");
  const longBox = await pg.locator(".ag-row", { hasText: LONG40 }).boundingBox();
  const sheetBox = await sheet.boundingBox();
  ok(longBox && sheetBox && longBox.x + longBox.width <= sheetBox.x + sheetBox.width + 1, "cup: a 40-char name wraps inside the sheet (no horizontal overflow)");
  const hscroll = await pg.evaluate(() => { const s = document.querySelector(".ag-sheet"); return s.scrollWidth > s.clientWidth + 1; });
  ok(!hscroll, "cup: no horizontal scroll inside the picker");
  // add + remove the recent partner
  await pg.locator(".ag-row", { hasText: "Casey Recent" }).click(); await pg.waitForTimeout(100);
  ok((await pg.locator('.ag-row[aria-pressed="true"]').count()) === 3, "cup: recent partner selected");
  await pg.locator(".ag-row", { hasText: "Casey Recent" }).click(); await pg.waitForTimeout(100);
  ok((await pg.locator('.ag-row[aria-pressed="true"]').count()) === 2 && (await pg.locator(".ag-row", { hasText: "Casey Recent" }).getAttribute("aria-pressed")) === "false", "cup: a selected golfer can be taken back before confirming, by tapping the same card");
  // side = Eagles
  await pg.locator(".ag-sides button", { hasText: "Eagles" }).click();
  ok((await pg.locator('.ag-sides button[aria-checked="true"]', { hasText: "Eagles" }).count()) === 1, "cup: side choice is selectable (Eagles)");
  await pg.screenshot({ path: join(SHOTS, "cup_picker_390.png") });
  ok((await pg.locator(".ag-done").textContent()) === "Add 2", "cup: confirm reads 'Add 2'");
  await pg.locator(".ag-done").click(); await pg.waitForTimeout(900);
  ok(!(await sheet.isVisible().catch(() => false)), "cup: sheet closes after a successful save");
  // P14-I: nobody typed a handicap for the guest, so the cup says so; the commissioner sets handicaps from the roster
  const st0 = await J(await api(`/api/cup/${cup.code}`)), g0 = (st0.roster || []).find((p) => p.name === LONG40);
  ok(g0 && g0.hcpSet === false && await pg.locator(".crt-p", { hasText: LONG40 }).getByText("No handicap").isVisible().catch(() => false), "cup: a golfer with no known handicap is saved and shown as 'No handicap', not 0");
  await pg.locator('[data-testid="cup-hcps"]').click();
  const hs = pg.locator('[data-testid="round-hcp-sheet"]'), save = hs.locator("button.primary"); await hs.waitFor();
  await pg.locator('input[aria-label="Jane Whitfield handicap"]').fill("10");
  await pg.locator(`input[aria-label="${LONG40} handicap"]`).fill("99");
  ok(await save.isDisabled(), "cup: an out-of-range handicap (99) blocks saving");
  await pg.locator(`input[aria-label="${LONG40} handicap"]`).fill("18.4");
  ok(!(await save.isDisabled()), "cup: a valid handicap can be saved");
  await save.click(); await hs.waitFor({ state: "detached" }); await pg.waitForTimeout(500);
  // persisted via the real worker
  const st = await J(await api(`/api/cup/${cup.code}`));
  const rj = (st.roster || []).find((p) => p.id === "acct_" + jane.accountId);
  const rl = (st.roster || []).find((p) => p.name === LONG40);
  ok(rj && rj.name === "Jane Whitfield" && rj.hcp === 10 && rj.team === "A", "cup: friend persisted with ACCOUNT linkage acct_<id>, hcp 10, team A");
  ok(rl && rl.hcp === 18 && rl.team === "A" && !rl.id.startsWith("acct_"), "cup: guest persisted with full long name, hcp 18 (rounded), team A");
  ok((st.roster || []).length === 2, "cup: exactly two golfers added (removed one not saved)");
  ok(await pg.locator(".crt-p", { hasText: "Jane Whitfield" }).isVisible().catch(() => false), "cup: the added golfer shows in the team column live");
  // reopen: duplicates are marked Added
  await pg.locator(".cup-invite").click(); await pg.waitForTimeout(300);
  await pg.locator(".cup-addgolfers").click(); await pg.waitForTimeout(400);
  ok(await pg.locator(".ag-row", { hasText: "Jane Whitfield" }).getByText("Added").isVisible().catch(() => false), "cup: a golfer already on the roster is marked 'Added' (no duplicates)");
  await pg.locator(".ag-search input").fill(LONG40.toLowerCase());
  ok((await pg.locator(".ag-guest").count()) === 0, "cup: the same guest name can't be added twice");
  await pg.keyboard.press("Escape"); await pg.waitForTimeout(200);
  ok(!(await sheet.isVisible().catch(() => false)), "cup: Escape closes the sheet");
  await ctx.close();
}
// Server rule: a non-commissioner can't add to the roster (no token) — use a raw socket-free check via the DO
// state: the commissioner-only path is enforced in CupEvent (isAdmin). Spot-check with a guest socket.
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/cup/${cup.code}`, { waitUntil: "load" }); await pg.waitForTimeout(800);
  const res = await pg.evaluate(async (code) => new Promise((resolve) => { const ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/api/cup/" + code); ws.onopen = () => { ws.send(JSON.stringify({ type: "rosterAdd", players: [{ name: "Sneaky Add", hcp: 3, team: "B" }] })); setTimeout(() => { ws.close(); resolve(true); }, 600); }; ws.onerror = () => resolve(false); }), cup.code);
  const st = await J(await api(`/api/cup/${cup.code}`));
  ok(res && !(st.roster || []).some((p) => p.name === "Sneaky Add"), "cup/server: rosterAdd without the commissioner token is rejected");
  ok(!(await pg.locator(".cup-addgolfers").count()), "cup: a non-commissioner sees no Add golfers control");
  await ctx.close();
}

// =============================== OUTING REGISTRATION ===============================
const org = await J(await api("/api/org/create", D, { name: "Pinecrest Golf Club" }));
const outing = await J(await api(`/api/org/${org.orgId}/outing`, D, { name: "Member-Guest Scramble", lat: 43.07, lng: -89.4 }));
const oc = outing.code;
await J(await api(`/api/org/${org.orgId}/outing/${oc}/registration`, D, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 40, collectEmail: "optional", collectPhone: "optional" } }));
ok(!!org.orgId && !!oc, "reg: org + outing + open registration via the real worker");
const regs = async () => (await J(await api(`/api/org/${org.orgId}/outing/${oc}/registrations?limit=100`, D))).registrations || [];
const openReg = async (pg) => {
  await pg.goto(`${base}/#/org/outing/${org.orgId}/${oc}`, { waitUntil: "load", timeout: 20000 });
  await pg.waitForSelector("#od-registration .rm-toolbar", { timeout: 10000 }).catch(() => {});
  await pg.waitForTimeout(500);
  await pg.evaluate(() => document.getElementById("od-registration")?.scrollIntoView());
};
{
  ctx_extra = [];
  const ctx = await newCtx(390, 844, "coastal");
  const pg = await ctx.newPage();
  await openReg(pg);
  await pg.locator("#od-registration .rm-toolbar button", { hasText: "Walk-in" }).click(); await pg.waitForTimeout(400);
  const sheet = pg.locator(".ag-sheet");
  ok(await sheet.isVisible().catch(() => false), "reg: Walk-in opens the SAME .ag-sheet picker");
  ok((await sheet.locator("h3").textContent()) === "Add a walk-in", "reg: picker titled 'Add a walk-in'");
  ok((await pg.locator(".rm-modal").count()) === 0, "reg: the old bespoke walk-in modal is gone");
  ok((await pg.locator(".ag-find").count()) === 0 && (await pg.locator(".ag-row").count()) === 0, "reg: no @username lookup / personal friends (registration stores names only)");
  // Individual: max 1
  await pg.locator(".ag-search input").fill("Pat Solo"); await pg.keyboard.press("Enter"); await pg.waitForTimeout(100);
  await pg.locator(".ag-search input").fill("Second Person");
  ok(await pg.locator(".ag-guest").isDisabled(), "reg: an Individual walk-in is capped at one golfer");
  ok(await pg.locator(".ag-note").isVisible(), "reg: the cap is explained");
  // Switch to Group: more allowed; add long name; email validation
  await pg.locator(".ag-top .rm-kind2 button", { hasText: "Group" }).click();
  await pg.locator(".ag-top input.rm-in").fill("The Long Hitters");
  await pg.locator(".ag-search input").fill(LONG60); await pg.keyboard.press("Enter"); await pg.waitForTimeout(100);
  await pg.locator(".ag-search input").fill("Robin Diaz"); await pg.keyboard.press("Enter"); await pg.waitForTimeout(100);
  ok((await pg.locator('.ag-row[aria-pressed="true"]').count()) === 3, "reg: Group accepts several golfers (3 selected)");
  ok(await pg.locator(".ag-row", { hasText: LONG60 }).isVisible(), "reg: a 60-char name is accepted (registration limit, not the 40-char round limit)");
  await pg.locator(".ag-row", { hasText: "Pat Solo" }).click();
  ok((await pg.locator('.ag-row[aria-pressed="true"]').count()) === 2, "reg: tapping a selected golfer takes them back");
  ok((await pg.locator('.ag-sheet input[type="email"], .ag-sheet input[type="tel"]').count()) === 0, "reg: the window only selects; contact details are the next step");
  const hs0 = await pg.evaluate(() => { const s = document.querySelector(".ag-sheet"); return s.scrollWidth > s.clientWidth + 1; });
  ok(!hs0, "reg: no horizontal scroll inside the picker with long names");
  await pg.locator(".ag-done").click();
  const step = pg.locator('[data-testid="contact-step"]'), add = step.locator("button.primary"); await step.waitFor();
  ok((await regs()).length === 0, "reg: nobody is registered until the contact step is confirmed");
  await pg.locator('input[aria-label="Email for Robin Diaz"]').fill("not-an-email");
  ok(await add.isDisabled(), "reg: an invalid email blocks confirm");
  await pg.locator('input[aria-label="Email for Robin Diaz"]').fill("robin@example.com");
  await pg.locator('input[aria-label="Phone for Robin Diaz"]').fill("608-555-0120");
  ok(!(await add.isDisabled()), "reg: valid contact re-enables confirm");
  const hs = await pg.evaluate(() => { const s = document.querySelector('[data-testid="contact-step"]'); return s.scrollWidth > s.clientWidth + 1; });
  ok(!hs, "reg: no horizontal scroll in the contact step with long names");
  await pg.screenshot({ path: join(SHOTS, "reg_walkin_390.png") });
  await add.click(); await pg.waitForTimeout(1000);
  ok(!(await sheet.isVisible().catch(() => false)) && !(await step.isVisible().catch(() => false)), "reg: sheet closes after the server accepts the walk-in");
  let rs = await regs();
  const team = rs.find((r) => r.teamName === "The Long Hitters");
  ok(team && team.kind === "team" && team.golfers.length === 2, "reg: walk-in persisted as a GROUP registration with 2 golfers");
  ok(team && team.golfers.some((g) => g.name === LONG60), "reg: long name persisted in full");
  ok(team && team.golfers.some((g) => g.name === "Robin Diaz" && g.email === "robin@example.com" && g.phone === "608-555-0120"), "reg: contact details persisted per golfer");

  // Individual walk-in
  await pg.locator("#od-registration .rm-toolbar button", { hasText: "Walk-in" }).click(); await pg.waitForTimeout(300);
  ok((await pg.locator(".ag-row").count()) === 0, "reg: picker reopens empty");
  await pg.locator(".ag-search input").fill("Pat Solo"); await pg.keyboard.press("Enter"); await pg.waitForTimeout(100);
  await pg.locator(".ag-done").click(); await add.click(); await pg.waitForTimeout(900); // optional contact left blank
  rs = await regs();
  ok(rs.some((r) => r.kind === "individual" && r.golfers[0]?.name === "Pat Solo"), "reg: Individual walk-in persisted");

  // Add golfer to the existing group (same picker; dedup against the group's golfers; group-size cap)
  await pg.locator(".rm-disclose").click(); await pg.waitForTimeout(500);
  const card = pg.locator(".eg", { hasText: "The Long Hitters" });
  ok((await card.locator(".eg-tog").getAttribute("aria-expanded")) === "false" && !(await card.locator(".rm-addg").count()), "reg: a group registration starts collapsed");
  await card.locator(".eg-tog").click();
  await card.locator(".rm-addg").click(); await pg.waitForTimeout(300);
  ok(await sheet.isVisible().catch(() => false), "reg: group 'Add golfer' opens the SAME picker");
  ok((await sheet.locator("h3").textContent()).includes("The Long Hitters"), "reg: titled with the group name");
  await pg.locator(".ag-search input").fill("robin diaz");
  ok((await pg.locator(".ag-guest").count()) === 0, "reg: a golfer already in the group can't be added again");
  await pg.locator(".ag-search input").fill("Morgan Hale"); await pg.keyboard.press("Enter");
  await pg.locator(".ag-search input").fill("Taylor Reed"); await pg.keyboard.press("Enter");
  await pg.locator(".ag-search input").fill("Fifth Golfer");
  ok(await pg.locator(".ag-guest").isDisabled(), "reg: group size (4) caps how many more can be added (2 left)");
  await pg.locator(".ag-search input").fill("");
  await pg.locator(".ag-done").click(); await add.click(); await pg.waitForTimeout(1200);
  rs = await regs();
  const team2 = rs.find((r) => r.teamName === "The Long Hitters");
  ok(team2 && team2.golfers.length === 4 && team2.golfers.some((g) => g.name === "Taylor Reed"), "reg: added golfers persisted to the group (4 total)");
  ok((await card.locator(".eg-tog").getAttribute("aria-expanded")) === "true" && !(await card.locator(".rm-addg").count()), "reg: a full group no longer offers Add golfer");
  await ctx.close();
}
// Server validation preserved: a full group refuses more via the existing addGolfer contract.
{
  const rs = await regs(); const t = rs.find((r) => r.teamName === "The Long Hitters");
  const d = await J(await api(`/api/org/${org.orgId}/outing/${oc}/registrations`, D, { action: "addGolfer", regId: t.id, name: "Overflow" }));
  ok(d.ok === false && d.error === "team_full", "reg/server: team-size validation unchanged (team_full)");
}

// =============================== CONTRAST (3 appearances) ===============================
const SAMPLE = (sels) => {
  const rgb = (s) => { const m = String(s).match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(",").map((x) => parseFloat(x)); return (p[3] === undefined || p[3] > 0.5) ? [p[0], p[1], p[2]] : null; };
  const bgOf = (el) => { let n = el; while (n && n !== document.documentElement) { const cs = getComputedStyle(n); if (cs.backgroundImage && /gradient/.test(cs.backgroundImage)) { const c = rgb(cs.backgroundImage); if (c) return c; } const c = rgb(cs.backgroundColor); if (c) return c; n = n.parentElement; } return [255, 255, 255]; };
  const L = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const out = [];
  for (const sel of sels) { const el = document.querySelector(sel); if (!el) { out.push({ sel, missing: true }); continue; } const fg = rgb(getComputedStyle(el).color) || [0, 0, 0]; const bg = bgOf(el); const a = L(fg), b = L(bg); out.push({ sel, r: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) }); }
  return out;
};
const CUP_SELS = [".ag-head h3", ".ag-sides-l", ".ag-sides button.on span", ".ag-sides button:not(.on) span", ".ag-row .ag-nm", ".ag-row.on .ag-nmt", ".ag-row.on .ag-nm em", ".ag-row:not(.on) .ag-nm em", ".ag-guest", ".ag-search input", ".ag-cancel", ".ag-done"];
const REG_SELS = [".ag-head h3", ".ag-top .rm-kind2 button.on", ".ag-top input.rm-in", ".ag-row.on .ag-nmt", ".ag-note", ".ag-cancel", ".ag-done"];
const STEP_SELS = [".cst .gs-sheet-title", ".cst-row legend", ".cst-row input", ".cst .primary"];
for (const mode of ["coastal", "apex", "lowpower"]) {
  for (const [w, h] of [[390, 844], [820, 1180], [1280, 900]]) {
    // Cup picker
    ctx_extra = [["gs:cup:" + cup.code + ":token", cup.adminToken]];
    let ctx = await newCtx(w, h, mode); let pg = await ctx.newPage();
    await openCupPicker(pg);
    await pg.locator(".cup-addgolfers").click(); await pg.waitForTimeout(400);
    await pg.locator(".ag-row", { hasText: "Casey Recent" }).click().catch(() => {});
    await pg.locator(".ag-search input").fill(LONG40); await pg.keyboard.press("Enter"); await pg.waitForTimeout(150);
    await pg.locator(".ag-search input").fill("e"); await pg.waitForTimeout(150);
    if (w === 390) for (const s of await pg.evaluate(SAMPLE, CUP_SELS)) { if (s.missing) { ok(false, `contrast ${mode} cup: ${s.sel} not rendered`); continue; } ok(s.r >= 4.5, `contrast ${mode} cup ${s.sel} ${s.r.toFixed(2)}:1 >= 4.5`); }
    await pg.screenshot({ path: join(SHOTS, `cup_${mode}_${w}.png`) });
    await ctx.close();
    // Registration picker
    ctx_extra = [];
    ctx = await newCtx(w, h, mode); pg = await ctx.newPage();
    await openReg(pg);
    await pg.locator("#od-registration .rm-toolbar button", { hasText: "Walk-in" }).click(); await pg.waitForTimeout(300);
    await pg.locator(".ag-top .rm-kind2 button", { hasText: "Group" }).click();
    await pg.locator(".ag-top input.rm-in").fill("Fairway Crew");
    for (const n of [LONG60, "Jordan Kim", "Sam Patel", "Casey Brooks"]) { await pg.locator(".ag-search input").fill(n); await pg.keyboard.press("Enter"); }
    await pg.waitForTimeout(150);
    if (w === 390) for (const s of await pg.evaluate(SAMPLE, REG_SELS)) { if (s.missing) { ok(false, `contrast ${mode} reg: ${s.sel} not rendered`); continue; } ok(s.r >= 4.5, `contrast ${mode} reg ${s.sel} ${s.r.toFixed(2)}:1 >= 4.5`); }
    await pg.screenshot({ path: join(SHOTS, `reg_${mode}_${w}.png`) });
    await pg.locator(".ag-done").click(); await pg.waitForSelector('[data-testid="contact-step"]');
    if (w === 390) for (const s of await pg.evaluate(SAMPLE, STEP_SELS)) { if (s.missing) { ok(false, `contrast ${mode} contact step: ${s.sel} not rendered`); continue; } ok(s.r >= 4.5, `contrast ${mode} contact step ${s.sel} ${s.r.toFixed(2)}:1 >= 4.5`); }
    await ctx.close();
  }
}
// Home's picker, same component, for side-by-side visual parity (signature only).
for (const [w, h] of [[390, 844], [820, 1180], [1280, 900]]) {
  ctx_extra = [];
  const ctx = await newCtx(w, h, "coastal"); const pg = await ctx.newPage();
  await pg.goto(`${base}/#/`, { waitUntil: "load" }); await pg.waitForTimeout(1300);
  await pg.locator(".addgolfers").first().click().catch(() => {}); await pg.waitForTimeout(400);
  ok(await pg.locator(".ag-sheet").isVisible().catch(() => false), `home ${w}: the same picker still opens from Home`);
  ok((await pg.locator('.ag-row[aria-pressed="true"]').count()) === 0 && (await pg.locator(".ag-sides").count()) === 0, `home ${w}: Home's picker has no per-format extras (unchanged)`);
  await pg.screenshot({ path: join(SHOTS, `home_signature_${w}.png`) });
  await ctx.close();
}

await browser.close(); server.close(); await mf.dispose();
console.log(`\nR-SHARED-2 AddGolfers reuse: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
