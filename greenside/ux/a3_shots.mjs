// A.3 Phase 1 acceptance screenshots: the redesigned grouping screen — tabbed group cards (Check-in /
// Contact / Details), tap-anywhere headers, starting-hole chips after a shotgun assign, and the per-outing
// handicap toggle (default OFF). Boots the real app; saves to ux/shots/.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = 8815, DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" }, durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return {}; } };
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
const api = (p, a, b) => mf.dispatchFetch(base + p, { method: b ? "POST" : "GET", headers: { ...(a ? auth(a) : {}), "content-type": "application/json", "cf-connecting-ip": "203.0.113.5" }, body: b ? JSON.stringify(b) : undefined });
const rnd = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Buffer.from(b).toString("hex"); };
const acct = await J(await mf.dispatchFetch(base + "/api/account/create", { method: "POST", body: JSON.stringify({ name: "Dana (Pro Shop)" }) }));
const owner = { id: acct.accountId, secret: acct.secret };
const org = await J(await api("/api/org/create", owner, { name: "Pinecrest Golf Club" }));
const outing = await J(await api(`/api/org/${org.orgId}/outing`, owner, { name: "Member-Guest Scramble", lat: 43.07, lng: -89.4 }));
const code = outing.code;
await J(await api(`/api/org/${org.orgId}/outing/${code}/registration`, owner, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 40, collectEmail: "optional", collectPhone: "optional" } }));
const addTeam = (name, ms) => api(`/api/org/${org.orgId}/outing/${code}/registrations`, owner, { action: "create", kind: "team", teamName: name, golfers: ms, opId: rnd(8) });
await J(await addTeam("The Birdie Hunters", [
  { name: "Alex Rivera", email: "alex.rivera@example.com", phone: "608-555-0142" },
  { name: "Jordan Kim", email: "jordan.kim@example.com", phone: "608-555-0177" },
  { name: "Sam Patel", email: "sam.patel@example.com" },
  { name: "Casey Brooks", phone: "608-555-0199" },
]));
await J(await addTeam("Fairway Crew", [
  { name: "Pat Lee", email: "pat.lee@example.com", phone: "608-555-0120" },
  { name: "Robin Diaz", email: "robin.diaz@example.com" },
  { name: "Morgan Hale" }, { name: "Taylor Reed" },
]));
// read once to auto-form groups, then assign shotgun starting holes
await J(await api(`/api/org/${org.orgId}/outing/${code}/scoring`, owner));
await J(await api(`/api/org/${org.orgId}/outing/${code}/scoring/shotgun-assign`, owner, {}));
// check one golfer in (so the public page shows a mixed state) + grab the public locator
const sc = await J(await api(`/api/org/${org.orgId}/outing/${code}/scoring`, owner));
const pub = sc.pub;
const g1 = (sc.members || []).find((m) => m.group === "1");
if (g1) await J(await api(`/api/org/${org.orgId}/outing/${code}/registrations`, owner, { action: "checkin", golferId: g1.golferId, checkedIn: true }));

const browser = await chromium.launch();
const go = async (pg) => { await pg.goto(`${base}/#/org/outing/${org.orgId}/${code}`, { waitUntil: "networkidle", timeout: 20000 }); await pg.waitForTimeout(1300); await pg.evaluate(() => document.getElementById("od-groups")?.scrollIntoView()); await pg.waitForTimeout(500); };
const shoot = async (label, w, h, acts) => {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await ctx.addInitScript((a) => localStorage.setItem("gs:account", JSON.stringify(a)), { id: owner.id, secret: owner.secret, name: "Dana (Pro Shop)" });
  const pg = await ctx.newPage();
  await go(pg);
  if (acts) await acts(pg);
  await pg.screenshot({ path: `ux/shots/a3_${label}.png`, fullPage: true });
  await ctx.close();
};
// 1) groups view, cards expanded on Check-in by default, start-hole chips in each header, handicaps OFF
await shoot("mobile_checkin", 390, 980);
// 2) Contact tab of the first group — emails + phones
await shoot("mobile_contact", 390, 980, async (pg) => { await pg.getByRole("tab", { name: /Contact/ }).first().click().catch(() => {}); await pg.waitForTimeout(500); await pg.evaluate(() => document.getElementById("od-groups")?.scrollIntoView()); await pg.waitForTimeout(300); });
// 3) Details tab of the first group — start-hole editor, rename, management (handicaps OFF so no hcp fields)
await shoot("mobile_details", 390, 980, async (pg) => { await pg.getByRole("tab", { name: /Details/ }).first().click().catch(() => {}); await pg.waitForTimeout(500); await pg.evaluate(() => document.getElementById("od-groups")?.scrollIntoView()); await pg.waitForTimeout(300); });
// 4) Details tab with handicaps toggled ON (hcp fields appear)
await shoot("mobile_details_hcp", 390, 980, async (pg) => { await pg.getByRole("button", { name: /Handicaps off/ }).click().catch(() => {}); await pg.waitForTimeout(700); await pg.getByRole("tab", { name: /Details/ }).first().click().catch(() => {}); await pg.waitForTimeout(500); await pg.evaluate(() => document.getElementById("od-groups")?.scrollIntoView()); await pg.waitForTimeout(300); });
// 5) Check-in tab with the group check-in QR expanded
await shoot("mobile_checkin_qr", 390, 1040, async (pg) => { await pg.getByRole("button", { name: /Group check-in QR/ }).first().click().catch(() => {}); await pg.waitForTimeout(500); await pg.evaluate(() => document.getElementById("od-groups")?.scrollIntoView()); await pg.waitForTimeout(300); });
// 6) desktop overview
await shoot("desktop_checkin", 1366, 1000);
// 7) PUBLIC group check-in page (what a golfer sees after scanning the QR) — no account
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 900 }, deviceScaleFactor: 2 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/gci/${org.orgId}/${pub}/1`, { waitUntil: "networkidle", timeout: 20000 });
  await pg.waitForTimeout(1300);
  await pg.screenshot({ path: `ux/shots/a3_gci_public.png`, fullPage: true });
  // the handoff: tap Open scorecard -> should navigate to #/r/<code>-1
  await pg.getByRole("button", { name: /Open group scorecard/ }).click().catch(() => {});
  await pg.waitForTimeout(1600);
  console.log("after open, hash =", await pg.evaluate(() => location.hash));
  await pg.screenshot({ path: `ux/shots/a3_scorecard.png`, fullPage: true });
  await ctx.close();
}
await browser.close(); server.close(); await mf.dispose();
console.log("A.3 screenshots saved to ux/shots/");
