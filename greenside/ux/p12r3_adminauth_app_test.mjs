// P12R3 — account-based platform administration in the RUNNING app (built SPA + real worker in miniflare).
// Deployment under test: ADMIN_ACCOUNTS=on, one bootstrap owner in PLATFORM_OWNERS, the shared password still enabled.
//   1. an ordinary golfer and an unrelated club's staff never see the Course Data Admin entry; opening the address
//      directly shows no workspace
//   2. the owner opens Course Data Admin from the menu WITHOUT typing a password; the header says who is signed in;
//      the Administrators panel adds a data admin (reason required, recorded)
//   3. the data admin opens the workspace without a password, sees no Administrators panel, archives a course and
//      the audit row carries that account
//   4. the owner removes the data admin; the data admin's open workspace stops working on its next request
//   5. signing out of the account ends the admin session in the page and on the server (review)
// Run: npx vite build && npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node ux/p12r3_adminauth_app_test.mjs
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
const until = async (fn, ms = 10000, step = 100) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) return null; await new Promise((r) => setTimeout(r, step)); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.P12R3A_PORT), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "p12"); mkdirSync(SHOTS, { recursive: true }); const SHOT = process.env.SHOTS !== "0";
const PERSIST = mkdtempSync(join(tmpdir(), "p12r3app-"));
const mk = (extra = {}) => new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", durableObjectsPersist: PERSIST,
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", ...extra }, outboundService: async () => new Response("no network in test", { status: 599 }),
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
let mf = mk(); await mf.ready;
const base = `http://127.0.0.1:${PORT}`;
const signup = async (u, n) => { const r = await (await mf.dispatchFetch(`${base}/api/account/signup`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: u, password: "secret123", name: n }) })).json(); return { id: r.accountId, secret: r.secret, name: n, username: u }; };
const OWNER = await signup("r3owner", "Olive"), DATA = await signup("r3data", "Dana"), GOLFER = await signup("r3golfer", "Gil"), STAFF = await signup("r3staff", "Stan");
await mf.dispose(); mf = mk({ PLATFORM_OWNERS: OWNER.id, ADMIN_ACCOUNTS: "on" }); await mf.ready;
const ah = (a) => ({ "content-type": "application/json", "x-account-id": a.id, "x-account-secret": a.secret });
const org = await (await mf.dispatchFetch(`${base}/api/org/create`, { method: "POST", headers: ah(STAFF), body: JSON.stringify({ name: "Unrelated Golf Club" }) })).json();
ok(org.ok, "setup: the staff account owns an unrelated club");
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
const holes = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: [4, 5, 3, 4, 4, 3, 5, 4, 4][i % 9], si: i + 1, yards: 300 + i * 10 }));
const C1 = await (await CAT.fetch("https://do/upsert", { method: "POST", body: JSON.stringify({ name: "Admin Auth Links", where: "Testville, WI", holes, source: "provider", coordSrc: "provider", lat: 43.01, lng: -89.01 }) })).json();
const ownerSession = async () => (await (await mf.dispatchFetch(`${base}/api/admin/session`, { method: "POST", headers: ah(OWNER) })).json()).token;
const adminGet = async (p) => (await mf.dispatchFetch(`${base}${p}`, { headers: { "x-admin-session": await ownerSession() } })).json();

const sent = []; // every /api/admin request the browser made: [method, path, x-admin-key header]
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, base);
    if (u.pathname.startsWith("/api")) {
      const c = []; for await (const x of req) c.push(x);
      const body = Buffer.concat(c);
      if (u.pathname.startsWith("/api/admin/")) sent.push([req.method, u.pathname, String(req.headers["x-admin-key"] || "")]);
      const r = await mf.dispatchFetch(`${base}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : body });
      const buf = Buffer.from(await r.arrayBuffer());
      res.statusCode = r.status; res.setHeader("content-type", r.headers.get("content-type") || "application/json"); res.end(buf); return;
    }
    let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
    res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p));
  } catch (e) { res.statusCode = 500; res.end(String(e)); }
});
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const browser = await chromium.launch();
async function newPage(account, hash = "#/") {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps/, (r) => r.abort());
  await blockProduction(ctx); // the production site: HTTP and WebSocket (ux/p12_netguard.mjs)
  await ctx.addInitScript((a) => { try { if (sessionStorage.getItem("__s")) return; sessionStorage.setItem("__s", "1"); localStorage.clear(); localStorage.setItem("gs:account", JSON.stringify(a)); } catch {} }, account);
  const pg = await ctx.newPage(); pg.on("pageerror", (e) => console.log("  PAGEERR", String(e).slice(0, 200)));
  const access = hash === "#/" ? pg.waitForResponse((r) => r.url().includes("/api/admin/access"), { timeout: 15000 }).catch(() => null) : null;
  await pg.goto(`${base}/${hash}`, { waitUntil: "load" });
  if (access) await access;
  return { ctx, pg };
}
const openMenu = async (pg) => { await pg.getByRole("button", { name: /menu/i }).first().click(); await pg.locator('[data-nav="everyday"]').first().waitFor({ timeout: 8000 }); };

// ---- 1. no entry point for accounts without the role -----------------------------------------------------------
{ const { ctx, pg } = await newPage(GOLFER); await openMenu(pg);
  ok((await pg.locator('[data-nav="course-admin"]').count()) === 0 && (await pg.locator('[data-nav="course-mgmt"]').count()) === 0, "an ordinary golfer's menu has no Course Data Admin entry");
  await ctx.close(); }
{ const { ctx, pg } = await newPage(STAFF); await openMenu(pg);
  await pg.locator('[data-nav="course-mgmt"]').first().waitFor({ timeout: 8000 }).catch(() => {});
  ok((await pg.locator('[data-nav="course-mgmt"]').count()) > 0 && (await pg.locator('[data-nav="course-admin"]').count()) === 0, "unrelated club staff see Course management but no Course Data Admin entry");
  // typing the address: no workspace, only the password fallback, and nothing was loaded
  const n0 = sent.length;
  await pg.goto(`${base}/#/admin`, { waitUntil: "load" }); await pg.locator('[data-testid="cda-auth"]').waitFor({ timeout: 10000 });
  ok((await pg.locator('[data-testid="course-data-admin"]').count()) === 0 && (await pg.locator(".admin-pw").count()) === 1 && /not a platform administrator/.test(await pg.locator('[data-testid="cda-auth"]').innerText()), "opening the address directly shows no workspace: it says the account is not an administrator and offers only the password fallback");
  const mine = sent.slice(n0);
  ok(mine.every(([, p]) => p === "/api/admin/access") && mine.length >= 1, `the page asked the server only whether it has access (${mine.map((x) => x[1]).join(", ")})`);
  await ctx.close(); }

// ---- 2. the owner: no password, identified, adds a data admin ---------------------------------------------------
const own = await newPage(OWNER);
{ const pg = own.pg; await openMenu(pg);
  const n0 = sent.length;
  await pg.locator('[data-nav="course-admin"]').first().click();
  await pg.locator('[data-testid="cda-find"]').waitFor({ timeout: 15000 });
  ok((await pg.locator(".admin-pw").count()) === 0, "the owner's menu has the entry and the workspace opens without a password prompt");
  await pg.locator('[data-testid="cda-more"] > button').click(); const who = await pg.locator('[data-testid="mor-head"]').innerText(); // on a phone the header's menu says who is signed in
  ok(/r3owner/.test(who) && /Owner/.test(who), `the header shows who is signed in (${who})`);
  const reqs = sent.slice(n0).filter(([, p]) => p.startsWith("/api/admin/courses"));
  ok(reqs.length > 0 && reqs.every(([, , k]) => k.startsWith("gsa1.")) && !sent.some(([, , k]) => k === "K"), "every workspace request carried the account's session; the shared password was never sent");
  ok((await pg.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).includes("gsa1.") === false, "the session token is not written to browser storage");
  await pg.locator('[data-testid="cda-more"]').getByRole("button", { name: "System" }).click();
  const panel = pg.locator('[data-testid="cda-administrators"]'); await panel.waitFor({ timeout: 10000 });
  ok(/You/.test(await panel.innerText()) && (await panel.locator(`[data-admin="${OWNER.id}"] button`).count()) === 0, "the Administrators panel lists the owner (set in configuration, no Remove button)");
  await panel.locator('input[aria-label="Username to add"]').fill("r3data");
  await panel.getByRole("button", { name: "Add" }).click();
  // giving somebody access is asked once, in words that say what it allows; Cancel adds nobody (P13: nothing to write)
  const d = pg.locator("[data-m9-ask]"); await d.getByRole("button", { name: "Cancel" }).waitFor({ timeout: 8000 }); const dq = await d.innerText();
  await d.getByRole("button", { name: "Cancel" }).click(); await d.waitFor({ state: "detached", timeout: 8000 });
  ok(/r3data/.test(dq) && /change course scorecards and maps/.test(dq) && ((await adminGet("/api/admin/administrators")).admins || []).every((a) => a.account !== DATA.id), "the question names the person and what they can do; Cancel adds nobody");
  await panel.getByRole("button", { name: "Add" }).click(); await d.locator("button.primary").click();
  await panel.locator(`[data-admin="${DATA.id}"]`).waitFor({ timeout: 10000 });
  const lst = await adminGet("/api/admin/administrators");
  ok(lst.admins.some((a) => a.account === DATA.id && a.active && a.role === "data-admin") && lst.audit.some((a) => a.op === "admin-grant" && a.by === `acct:${OWNER.id}` && !!a.reason), "the data admin is added on the server, recorded with the owner's account");
  const wide = await pg.evaluate(() => ({ doc: document.documentElement.scrollWidth, panel: document.querySelector('[data-testid="cda-administrators"]').getBoundingClientRect().right, who: document.querySelector('[data-testid="cda-who"]').getBoundingClientRect().right }));
  ok(wide.doc <= 391 && wide.panel <= 391 && wide.who <= 391, `at phone width nothing in the header or the panel runs off the screen (${wide.doc}, ${Math.round(wide.panel)})`);
  await panel.scrollIntoViewIfNeeded();
  if (SHOT) await pg.screenshot({ path: join(SHOTS, "p12r3_adminauth_owner_390.png"), fullPage: true });
}

// ---- 3. the data admin: no password, no Administrators panel, an audited write -----------------------------------
const dat = await newPage(DATA);
{ const pg = dat.pg; await openMenu(pg);
  await pg.locator('[data-nav="course-admin"]').first().click();
  await pg.locator('[data-testid="cda-find"]').waitFor({ timeout: 15000 });
  await pg.locator('[data-testid="cda-more"] > button').click(); const who = await pg.locator('[data-testid="mor-head"]').innerText();
  ok((await pg.locator(".admin-pw").count()) === 0 && /r3data/.test(who) && /Data admin/.test(who), `the data admin's workspace opens without a password and names the account (${who})`);
  await pg.locator('[data-testid="cda-more"]').getByRole("button", { name: "System" }).click(); await pg.locator('[data-testid="cda-dashboard"]').waitFor();
  ok((await pg.locator('[data-testid="cda-administrators"]').count()) === 0, "a data admin is shown no Administrators panel");
  await pg.evaluate((id) => { location.hash = `#/admin/course/${id}`; }, C1.id);
  await pg.locator('[data-testid="cws-more"] > button').click(); const arch = pg.locator('[data-testid="cws-more"]').getByRole("button", { name: /Archive/ }); await arch.waitFor({ timeout: 10000 }); await arch.click(); { const q = pg.locator("[data-m9-ask]"); await q.getByRole("button", { name: "Archive" }).click(); }
  const row = await until(async () => ((await adminGet(`/api/admin/courses/activity?id=${C1.id}`)).activity || []).find((x) => x.op === "course-archive"));
  ok(row && row.by === `acct:${DATA.id}` && row.reason === "Archived" && row.byName === "r3data", `the archive is recorded with the data admin's account (${row && row.by}, shown as ${row && row.byName})`);
  await pg.evaluate(() => { location.hash = "#/admin/activity"; });
  await pg.locator('[data-testid="cda-activity"] .cda-activity li').first().waitFor({ timeout: 10000 });
  const txt = await pg.locator('[data-testid="cda-activity"]').innerText();
  ok(/Course archived/.test(txt) && /r3data/.test(txt) && !txt.includes(DATA.id), "the Activity screen names the administrator, not a raw account id");
  if (SHOT) await pg.screenshot({ path: join(SHOTS, "p12r3_adminauth_activity_390.png"), fullPage: true });
}

// ---- 4. the owner removes the data admin; the open workspace stops working ---------------------------------------
{ const pg = own.pg; const panel = pg.locator('[data-testid="cda-administrators"]');
  await panel.locator(`[data-admin="${DATA.id}"]`).getByRole("button", { name: "Remove" }).click();
  const c = pg.locator("[data-m9-ask]"); await c.getByRole("button", { name: "Remove" }).waitFor({ timeout: 8000 }); await c.getByRole("button", { name: "Remove" }).click();
  await panel.locator(`[data-admin="${DATA.id}"]`).waitFor({ state: "detached", timeout: 10000 });
  const lst = await adminGet("/api/admin/administrators");
  ok(lst.admins.find((a) => a.account === DATA.id)?.active === false && lst.audit.some((a) => a.op === "admin-revoke" && a.by === `acct:${OWNER.id}` && !!a.reason), "the owner removes the data admin (confirmed once, recorded)");
}
{ const pg = dat.pg;
  await pg.evaluate(() => { location.hash = "#/admin"; });
  await pg.locator('[data-testid="cda-auth"]').waitFor({ timeout: 15000 }).catch(() => {});
  ok((await pg.locator('[data-testid="course-data-admin"]').count()) === 0 && /no longer has access/.test(await pg.locator('[data-testid="cda-auth"]').innerText().catch(() => "")), "the removed administrator's open workspace closes on its next request and says why");
  const last = sent.filter(([, p, k]) => p.startsWith("/api/admin/courses") && k.startsWith("gsa1.")).pop();
  const again = await mf.dispatchFetch(`${base}/api/admin/courses/list`, { headers: { "x-admin-key": last[2] } });
  const stillOwner = await mf.dispatchFetch(`${base}/api/admin/courses/list`, { headers: { "x-admin-session": await ownerSession() } });
  ok(again.status === 401 && stillOwner.status === 200, `the token that page was using is refused by the server; the owner's still works (${again.status}, ${stillOwner.status})`);
}
// ---- 5. (review) signing out of the account ends the admin session: in the page AND on the server -------------
{ const pg = own.pg;
  const nA = sent.length; await pg.evaluate(() => { location.hash = "#/admin/activity"; }); await pg.locator('[data-testid="cda-activity"]').waitFor({ timeout: 10000 });
  const tokOf = () => (sent.slice(nA).filter(([, p, k]) => p.startsWith("/api/admin/courses") && k.startsWith("gsa1.")).pop() || [])[2] || "";
  await until(() => tokOf());
  const tok = tokOf(); const before = await mf.dispatchFetch(`${base}/api/admin/courses/list`, { headers: { "x-admin-key": tok } });
  await pg.evaluate(() => { location.hash = "#/profile"; });
  const out = pg.getByRole("button", { name: /Sign out of this device/ }).first(); await out.waitFor({ timeout: 10000 });
  const n0 = sent.length; await out.click();
  const ended = await until(() => sent.slice(n0).find(([m, p2]) => m === "POST" && p2 === "/api/admin/session/end"), 8000);
  const dead = await until(async () => (await mf.dispatchFetch(`${base}/api/admin/courses/list`, { headers: { "x-admin-key": tok } })).status === 401, 8000);
  ok(!!tok && before.status === 200 && !!ended && ended[2] === tok && dead === true, `signing out of the account tells the server to end the admin session: the token the workspace was using is refused (${before.status} before)`);
  const n1 = sent.length;
  await pg.evaluate(() => { location.hash = "#/admin"; }); await pg.locator('[data-testid="cda-auth"]').waitFor({ timeout: 10000 });
  const after = sent.slice(n1);
  ok((await pg.locator('[data-testid="course-data-admin"]').count()) === 0 && (await pg.locator('[data-testid="cda-who"]').count()) === 0 && !after.some(([, , k]) => k.startsWith("gsa1.")) && !after.some(([, p2]) => p2.startsWith("/api/admin/courses")), `the same tab, now signed out, shows no workspace and sends no admin credential (${after.map((x) => x[1]).join(", ") || "no admin request"})`);
  // another person signs in on this same tab: they do not inherit the previous administrator's workspace
  await pg.evaluate((a) => { localStorage.setItem("gs:account", JSON.stringify(a)); window.dispatchEvent(new Event("gs-account")); }, GOLFER);
  const n2 = sent.length;
  await pg.evaluate(() => { location.hash = "#/"; }); await pg.evaluate(() => { location.hash = "#/admin"; }); await pg.locator('[data-testid="cda-auth"]').waitFor({ timeout: 10000 });
  await until(() => sent.slice(n2).some(([, p2]) => p2 === "/api/admin/access"), 8000);
  ok((await pg.locator('[data-testid="course-data-admin"]').count()) === 0 && !sent.slice(n2).some(([, , k]) => k.startsWith("gsa1.")) && /not a platform administrator/.test(await pg.locator('[data-testid="cda-auth"]').innerText()), "a golfer who signs in on that tab afterwards gets no workspace and is told the account is not an administrator");
}
await own.ctx.close(); await dat.ctx.close();

// ---- (review) the remembered "is an administrator" answer belongs to ONE account -------------------------------
// A shared device: the owner used it, then another account is signed in on it. The menu entry is display only (the
// server refuses everything), but the previous account's remembered answer must not put the entry in the next
// account's menu, not even for the moment before the server answers.
{ const { ctx, pg } = await newPage(OWNER); await openMenu(pg);
  await pg.locator('[data-nav="course-admin"]').first().waitFor({ timeout: 8000 });
  const c0 = await pg.evaluate(() => localStorage.getItem("gs:platform-role"));
  ok(JSON.parse(c0).a === OWNER.id && JSON.parse(c0).v === "yes", `the owner's answer is remembered together with the account it is for (${c0})`);
  // the owner's remembered answer is still on the device when the golfer's session starts, and the server is slow
  let release; const gate = new Promise((r) => { release = r; });
  await ctx.route("**/api/admin/access", async (r) => { await gate; await r.continue(); });
  await pg.evaluate((g) => { localStorage.setItem("gs:account", JSON.stringify(g)); }, GOLFER);
  await pg.reload({ waitUntil: "load" }); await openMenu(pg); await pg.waitForTimeout(500);
  const kept = await pg.evaluate(() => localStorage.getItem("gs:platform-role"));
  ok(kept === c0 && (await pg.locator('[data-nav="course-admin"]').count()) === 0, "another account on the same device, before the server has answered: no Course Data Admin entry, although the owner's answer is still stored");
  release(); await until(async () => { const c = await pg.evaluate(() => localStorage.getItem("gs:platform-role")); return c && JSON.parse(c).a === GOLFER.id; }, 8000);
  const c1 = await pg.evaluate(() => localStorage.getItem("gs:platform-role"));
  ok(JSON.parse(c1).a === GOLFER.id && JSON.parse(c1).v === "no" && (await pg.locator('[data-nav="course-admin"]').count()) === 0, `after the answer: still no entry, and what is remembered is now the golfer's own answer (${c1})`);
  await ctx.unroute("**/api/admin/access");
  // an answer stored by an earlier build (a bare value, no account) is not trusted for anyone
  let release2; const gate2 = new Promise((r) => { release2 = r; });
  await ctx.route("**/api/admin/access", async (r) => { await gate2; await r.continue(); });
  await pg.evaluate(() => { localStorage.setItem("gs:platform-role", "yes"); });
  await pg.reload({ waitUntil: "load" }); await openMenu(pg); await pg.waitForTimeout(500);
  ok((await pg.locator('[data-nav="course-admin"]').count()) === 0, "an answer remembered without an account (an earlier build's) shows no entry either");
  release2(); await ctx.unroute("**/api/admin/access").catch(() => {});
  // and back: the owner signed in again on that device gets the entry from the server's answer
  await pg.evaluate((o) => { localStorage.setItem("gs:account", JSON.stringify(o)); }, OWNER);
  const acc = pg.waitForResponse((r) => r.url().includes("/api/admin/access"), { timeout: 15000 }).catch(() => null);
  await pg.reload({ waitUntil: "load" }); await acc; await openMenu(pg);
  await pg.locator('[data-nav="course-admin"]').first().waitFor({ timeout: 8000 }).catch(() => {});
  ok((await pg.locator('[data-nav="course-admin"]').count()) > 0, "the owner, signed in again, has the entry");
  await ctx.close(); }

await browser.close(); server.close(); await mf.dispose(); try { rmSync(PERSIST, { recursive: true, force: true }); } catch { /* */ }
console.log(`p12r3_adminauth_app: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
