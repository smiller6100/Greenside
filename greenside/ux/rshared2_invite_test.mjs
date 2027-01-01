// R-SHARED-2 follow-up — Ryder Cup roster entry is commissioner-only, by invite (owner decision:
// "Commissioner only by invite through the app, text, email, or scanning QR code"). Drives the REAL built
// app against the REAL worker (miniflare): the commissioner's single "Invite golfers" sheet (in-app picker,
// sms:, mailto:, QR, copy link, reset); a guest and a signed-in golfer joining from the link; code-only
// visitors view-only; a revoked link refused with a clear message; AA contrast in 3 appearances.
// Screenshots -> docs/review/cupinvite/. Needs: npx vite build + worker_bundle.mjs.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { evidenceDir } from "./evidence_dir.mjs";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { createRequire } from "node:module";
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
const qreq = createRequire("/tmp/qrtools/node_modules/");
const jsQR = qreq("jsqr"); const { PNG } = qreq("pngjs");
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "cupinvite"); mkdirSync(SHOTS, { recursive: true });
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

const SAMPLE = (sels) => {
  const rgb = (s) => { const m = String(s).match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(",").map((x) => parseFloat(x)); return (p[3] === undefined || p[3] > 0.5) ? [p[0], p[1], p[2]] : null; };
  const bgOf = (el) => { let n = el; while (n && n !== document.documentElement) { const cs = getComputedStyle(n); if (cs.backgroundImage && /gradient/.test(cs.backgroundImage)) { const c = rgb(cs.backgroundImage); if (c) return c; } const c = rgb(cs.backgroundColor); if (c) return c; n = n.parentElement; } return [255, 255, 255]; };
  const L = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const out = [];
  for (const sel of sels) { const el = document.querySelector(sel); if (!el) { out.push({ sel, missing: true }); continue; } const fg = rgb(getComputedStyle(el).color) || [0, 0, 0]; const bg = bgOf(el); const a = L(fg), b = L(bg); out.push({ sel, r: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) }); }
  return out;
};

// ---- accounts: commissioner Dana, invited golfer Jane (signed in on her own phone) ----
const dana = await signup("danacomm", "Dana");
const jane = await signup("janejoins", "Jane Whitfield");
ok(dana.ok && jane.ok, "setup: two real accounts");
const cup = await J(await api("/api/cup/create", { id: dana.accountId, secret: dana.secret }, /* P10-A: Dana, the commissioner signed in on these screens, creates it */ { name: "Fall Classic", teams: { A: { name: "Eagles", color: "#15392a" }, B: { name: "Hawks", color: "#9a2b2b" } } }));
ok(!!cup.code && !!cup.adminToken, "cup created via the real worker");
const browser = await blockProductionAll(await chromium.launch()); // the production site is never contacted from a test
const newCtx = async (w, h, { acc = null, admin = false, mode = "coastal" } = {}) => {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline/, (r) => r.abort());
  await ctx.addInitScript((a) => { try {
    if (a.acc) localStorage.setItem("gs:account", JSON.stringify(a.acc)); else localStorage.removeItem("gs:account");
    if (a.mode && a.mode !== "coastal") localStorage.setItem("gs:appearance", a.mode);
    if (a.admin) localStorage.setItem("gs:cup:" + a.code + ":token", a.admin);
  } catch {} }, { acc, mode, admin: admin ? cup.adminToken : "", code: cup.code });
  return ctx;
};
const DANA = { id: dana.accountId, secret: dana.secret, name: "Dana", username: "danacomm" };
const JANE = { id: jane.accountId, secret: jane.secret, name: "Jane Whitfield", username: "janejoins" };
const roster = async () => ((await J(await api(`/api/cup/${cup.code}`))).roster || []);
const settle = async (pg) => { await pg.waitForSelector(".cup-conn", { state: "detached", timeout: 8000 }).catch(() => {}); await pg.waitForTimeout(600); };
const openSheetViaSetup = async (pg) => {
  await pg.goto(`${base}/#/cup/${cup.code}`, { waitUntil: "load" }); await settle(pg);
  await pg.locator('button[aria-label="Setup"]').click(); await pg.waitForTimeout(250);
  const head = pg.locator(".cuc-head", { hasText: "Players & teams" }).first();
  if (!(await pg.locator(".cup-invite").count())) await head.click();
  await pg.waitForTimeout(250);
  await pg.locator(".cup-invite").click();
  await pg.waitForSelector(".ci-qrbox svg", { timeout: 6000 }).catch(() => {});
  await pg.waitForTimeout(250);
};
const decodeQR = async (pg) => {
  const buf = await pg.locator(".ci-qrbox").screenshot();
  const png = PNG.sync.read(buf);
  const res = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
  return res ? res.data : null;
};
const inviteLinkFromSms = async (pg) => {
  const href = await pg.locator(".ci-sms").getAttribute("href");
  const m = decodeURIComponent(href || "").match(/https?:\/\/\S+/);
  return { href, link: m ? m[0] : null };
};

// =============== 1. Commissioner: one "Invite golfers" sheet with every route ===============
let link1 = "";
{
  const ctx = await newCtx(390, 844, { acc: DANA, admin: true });
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: base });
  const pg = await ctx.newPage();
  await openSheetViaSetup(pg);
  const sheet = pg.locator(".ci-sheet");
  ok(await sheet.isVisible(), "commissioner: Players & teams 'Invite golfers' opens the invite sheet");
  ok((await pg.locator('.ci-sheet[role="dialog"][aria-modal="true"]').count()) === 1, "invite sheet is an aria-modal dialog");
  ok(await pg.locator(".ci-app.cup-addgolfers").isVisible(), "route 1 (in app): 'Add from the app' (shared Add Golfers picker)");
  ok(await pg.locator(".ci-sms").isVisible() && await pg.locator(".ci-mail").isVisible() && await pg.locator(".ci-copy").isVisible() && await pg.locator(".ci-qrbox svg").isVisible(), "routes 2-4 + copy: Text, Email, QR code and Copy link all shown");
  const { href, link } = await inviteLinkFromSms(pg);
  link1 = link || "";
  ok(/^sms:/.test(href || "") && new RegExp(`/#/cup/${cup.code}\\?invite=[0-9a-f]{32}$`).test(link1), "Text: sms: href prefilled with the invite link (" + link1.slice(-50) + ")");
  const mail = await pg.locator(".ci-mail").getAttribute("href");
  ok(/^mailto:\?subject=/.test(mail || "") && decodeURIComponent(mail).includes(link1) && decodeURIComponent(mail).includes("Join Fall Classic"), "Email: mailto: href has a subject and the invite link in the body");
  const qr = await decodeQR(pg);
  ok(qr === link1, "QR code decodes (jsQR) to exactly the invite link");
  await pg.locator(".ci-copy").click(); await pg.waitForTimeout(250);
  const clip = await pg.evaluate(() => navigator.clipboard.readText()).catch(() => "");
  ok(clip === link1, "Copy link puts the invite link on the clipboard");
  ok((await pg.locator(".ci-copy").textContent()).includes("Copied"), "Copy link confirms 'Copied'");
  const hs = await pg.evaluate(() => { const s = document.querySelector(".ci-sheet"); return s.scrollWidth > s.clientWidth + 1; });
  ok(!hs, "invite sheet: no horizontal overflow at 390");
  await pg.screenshot({ path: join(SHOTS, "invite_sheet_390.png") });
  // in-app route opens the shared picker; adding there lands on the roster
  await pg.locator(".ci-app").click(); await pg.waitForTimeout(400);
  ok(await pg.locator(".ag-sheet .ag-sides").isVisible(), "in-app route opens the shared Add Golfers picker (with team choice)");
  await pg.locator(".ag-search input").fill("Picked Guest"); await pg.keyboard.press("Enter");
  await pg.locator(".ag-done").click(); await pg.waitForTimeout(800);
  ok((await roster()).some((p) => p.name === "Picked Guest"), "in-app route: commissioner adds a golfer directly");
  // [CLEAN8] the header's single Share entry opens the SAME sheet (invite + board link) for the commissioner
  await pg.locator('.dash-head button[aria-label="Share"]').click(); await pg.waitForTimeout(400);
  ok(await sheet.isVisible() && (await inviteLinkFromSms(pg)).link === link1, "header Share button opens the SAME sheet with the same link");
  await pg.keyboard.press("Escape"); await pg.waitForTimeout(200);
  ok(!(await sheet.isVisible().catch(() => false)), "Escape closes the invite sheet");
  await ctx.close();
}
{ // desktop
  const ctx = await newCtx(1280, 900, { acc: DANA, admin: true });
  const pg = await ctx.newPage();
  await openSheetViaSetup(pg);
  const box = await pg.locator(".ci-sheet").boundingBox();
  ok(box && box.width <= 440, "desktop 1280: sheet stays a compact dialog (" + Math.round(box?.width || 0) + "px)");
  ok((await decodeQR(pg)) === link1, "desktop 1280: QR decodes to the invite link");
  await pg.screenshot({ path: join(SHOTS, "invite_sheet_1280.png") });
  await ctx.close();
}

// =============== 2. Guest (not signed in) opens the invite link: asked to sign in, cannot take a seat ===============
// P10-A2: Ryder Cups use GS2 accounts. The invite still opens the Cup, but a guest gets a sign-in card, never a seat.
{
  const ctx = await newCtx(390, 844, {});
  const pg = await ctx.newPage();
  const before = (await roster()).length;
  await pg.goto(link1.replace(/^https?:\/\/[^/]+/, base), { waitUntil: "load" }); await settle(pg);
  ok(await pg.locator('[data-testid="cup-join-account-required"]').isVisible(), "guest with invite link: asked to sign in to join the Cup");
  ok((await pg.locator('[data-testid="cup-join-account-required"]').textContent()).includes("invited"), "sign-in card says they're invited");
  ok(!(await pg.locator(".cup-join").count()), "guest: no self-join form without an account");
  ok(!(await pg.evaluate(() => location.hash)).includes("invite="), "invite token is cleaned out of the address bar");
  await pg.screenshot({ path: join(SHOTS, "guest_join_390.png") });
  ok((await roster()).length === before, "guest: no roster seat is created");
  await ctx.close();
}
// =============== 3. Signed-in golfer opens the link: joins under their account ===============
{
  const ctx = await newCtx(390, 844, { acc: JANE });
  const pg = await ctx.newPage();
  await pg.goto(link1.replace(/^https?:\/\/[^/]+/, base), { waitUntil: "load" }); await settle(pg);
  ok(await pg.locator(".cup-join").isVisible(), "signed-in golfer with invite link: lands on the Cup join card");
  ok((await pg.locator(".cup-join p").textContent()).includes("invited"), "join card says they're invited");
  ok(!(await pg.evaluate(() => location.hash)).includes("invite="), "invite token is cleaned out of the address bar (signed in)");
  ok((await pg.locator('.cup-join input[placeholder="Your name"]').inputValue()) === "Jane Whitfield", "signed-in golfer: name prefilled from the account");
  await pg.locator('.cup-join input[placeholder="hcp"]').fill("14");
  await pg.locator('.cup-join button[aria-label="Join"]').click();
  let j = null; for (let t = 0; t < 100 && !j; t++) { j = (await roster()).find((p) => p.id === "acct_" + jane.accountId); if (!j) await pg.waitForTimeout(50); }
  ok(!!j, "signed-in golfer joins under their account id (acct_<id>)");
  ok(j && j.hcp === 14 && j.team === null, "joined via invite: on the roster, unassigned, own handicap");
  await pg.locator(".cup-waiting").waitFor({ timeout: 5000 }).catch(() => {});
  ok(await pg.locator(".cup-waiting").isVisible(), "golfer sees 'You're in — waiting to be assigned a team'");
  ok(!(await pg.locator(".cup-invite, .cup-addgolfers, button[aria-label='Invite golfers'], .ci-sheet").count()), "non-commissioner (joined golfer) sees no add/invite controls");
  await ctx.close();
}
// =============== 4. No invite: view-only, no join, no invite controls ===============
{
  const ctx = await newCtx(390, 844, {});
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/cup/${cup.code}`, { waitUntil: "load" }); await settle(pg);
  ok(await pg.locator(".cup-invite-note").isVisible(), "code only (no invite): told joining is by invitation");
  ok(!(await pg.locator(".cup-join").count()), "code only: no self-join card");
  ok(!(await pg.locator(".cup-invite, .cup-addgolfers, button[aria-label='Invite golfers']").count()), "code only: no add/invite controls");
  // even a hand-crafted socket join is refused by the server
  const res = await pg.evaluate((code) => new Promise((resolve) => { const ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/api/cup/" + code); ws.onopen = () => ws.send(JSON.stringify({ type: "join", id: "sneak1", name: "Sneaky Join" })); ws.onmessage = (e) => { const d = JSON.parse(e.data); if (d.type === "joindenied") { ws.close(); resolve(d); } }; setTimeout(() => resolve(null), 2500); }), cup.code);
  ok(res && res.status === 401 && res.reason === "account-required", "server: a raw guest join is refused (sign-in required)");
  ok(!(await roster()).some((p) => p.name === "Sneaky Join"), "server: the refused join creates no seat");
  { const sam = await signup("samnoinvite", "Sam Noinvite");
    const r = await api(`/api/cup/${cup.code}/account`, { id: sam.accountId, secret: sam.secret }, { action: "join", name: "Sam Noinvite", hcp: 9 });
    ok(r.status === 403 && !(await roster()).some((p) => p.id === "acct_" + sam.accountId), "server: a signed-in golfer without the invite is refused (403) and gets no seat"); }
  ok(!(await roster()).some((p) => p.name === "Sneaky Join"), "server: not added");
  await pg.screenshot({ path: join(SHOTS, "no_invite_390.png") });
  await ctx.close();
}
// =============== 5. Reset link revokes the old one ===============
let link2 = "";
{
  const ctx = await newCtx(390, 844, { acc: DANA, admin: true });
  const pg = await ctx.newPage();
  await openSheetViaSetup(pg);
  await pg.locator(".ci-reset").click(); await pg.waitForTimeout(150);
  ok(await pg.locator(".ci-reset-go").isVisible(), "Reset link asks to confirm (old links stop working)");
  await pg.locator(".ci-reset-go").click(); await pg.waitForTimeout(700);
  link2 = (await inviteLinkFromSms(pg)).link || "";
  ok(link2 && link2 !== link1, "reset issues a new invite link");
  ok((await decodeQR(pg)) === link2, "QR updates to the new link");
  await ctx.close();
}
{
  const ctx = await newCtx(390, 844, {});
  const pg = await ctx.newPage();
  await pg.goto(link1.replace(/^https?:\/\/[^/]+/, base), { waitUntil: "load" }); await settle(pg); await pg.waitForTimeout(400);
  ok(await pg.locator(".cup-invite-bad").isVisible() && /no longer valid/i.test(await pg.locator(".cup-invite-bad").textContent()), "revoked link: clear 'Invite not valid ... no longer valid' message");
  ok(!(await pg.locator(".cup-join").count()), "revoked link: no join card");
  await pg.screenshot({ path: join(SHOTS, "revoked_invite_390.png") });
  await ctx.close();
}

// =============== 6. Rendered contrast (AA) of the sheet + golfer cards, 3 appearances ===============
const SHEET_SELS = [".ag-head h3", ".ci-lead", ".ci-tx b", ".ci-tx em", ".ci-lbl", ".ci-qrcap", ".ci-act span", ".ci-foot span", ".ci-reset"];
for (const mode of ["coastal", "apex", "lowpower"]) {
  const ctx = await newCtx(390, 844, { acc: DANA, admin: true, mode });
  const pg = await ctx.newPage();
  await openSheetViaSetup(pg);
  for (const s of await pg.evaluate(SAMPLE, SHEET_SELS)) { if (s.missing) { ok(false, `contrast ${mode}: ${s.sel} not rendered`); continue; } ok(s.r >= 4.5, `contrast ${mode} ${s.sel} ${s.r.toFixed(2)}:1 >= 4.5`); }
  if (mode !== "coastal") await pg.screenshot({ path: join(SHOTS, `invite_sheet_${mode}_390.png`) });
  await ctx.close();
  const c2 = await newCtx(390, 844, { mode }); const p2 = await c2.newPage();
  await p2.goto(link1.replace(/^https?:\/\/[^/]+/, base), { waitUntil: "load" }); await settle(p2); await p2.waitForTimeout(300);
  for (const s of await p2.evaluate(SAMPLE, [".cup-invite-bad b", ".cup-invite-bad span"])) ok(!s.missing && s.r >= 4.5, `contrast ${mode} revoked card ${s.sel} ${s.missing ? "missing" : s.r.toFixed(2)}`);
  await c2.close();
  const c3 = await newCtx(390, 844, { mode }); const p3 = await c3.newPage();
  await p3.goto(`${base}/#/cup/${cup.code}`, { waitUntil: "load" }); await settle(p3);
  for (const s of await p3.evaluate(SAMPLE, [".cup-invite-note"])) ok(!s.missing && s.r >= 4.5, `contrast ${mode} invite note ${s.missing ? "missing" : s.r.toFixed(2)}`);
  await c3.close();
}

await browser.close(); server.close(); await mf.dispose();
console.log(`R-SHARED-2 Cup invites: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
