// Acceptance screenshots (mobile + desktop) of the consolidated employee workflow: multiple auto-formed
// groups, an unassigned pool, pass issuance and check-in. Boots the real app; saves to ux/shots/.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = 8814, DO = (c) => ({ className: c, useSQLite: true });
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
// seed a realistic field: two named groups + two individuals in the pool
const acct = await J(await mf.dispatchFetch(base + "/api/account/create", { method: "POST", body: JSON.stringify({ name: "Dana (Pro Shop)" }) }));
const owner = { id: acct.accountId, secret: acct.secret };
const org = await J(await api("/api/org/create", owner, { name: "Pinecrest Golf Club" }));
const outing = await J(await api(`/api/org/${org.orgId}/outing`, owner, { name: "Member-Guest Scramble", lat: 43.07, lng: -89.4 }));
const code = outing.code;
await J(await api(`/api/org/${org.orgId}/outing/${code}/registration`, owner, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 40, collectEmail: "optional" } }));
const addTeam = (name, ms) => api(`/api/org/${org.orgId}/outing/${code}/registrations`, owner, { action: "create", kind: "team", teamName: name, golfers: ms.map((n) => ({ name: n })), opId: rnd(8) });
const addInd = (n) => api(`/api/org/${org.orgId}/outing/${code}/registrations`, owner, { action: "create", kind: "individual", golfers: [{ name: n }], opId: rnd(8) });
await J(await addTeam("The Birdie Hunters", ["Alex Rivera", "Jordan Kim", "Sam Patel", "Casey Brooks"]));
await J(await addTeam("Fairway Crew", ["Pat Lee", "Robin Diaz"]));
await J(await addInd("Morgan Hale")); await J(await addInd("Taylor Reed"));

const browser = await chromium.launch();
const shoot = async (label, w, h, acts) => {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await ctx.addInitScript((a) => localStorage.setItem("gs:account", JSON.stringify(a)), { id: owner.id, secret: owner.secret, name: "Dana (Pro Shop)" });
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/org/outing/${org.orgId}/${code}`, { waitUntil: "networkidle", timeout: 20000 });
  await pg.waitForTimeout(1400);
  await pg.evaluate(() => document.getElementById("od-groups")?.scrollIntoView());
  await pg.waitForTimeout(500);
  if (acts) await acts(pg);
  await pg.screenshot({ path: `ux/shots/acc_${label}.png`, fullPage: true });
  await ctx.close();
};
// mobile: the consolidated roster as-is (auto-formed groups + pool)
await shoot("mobile_roster", 390, 844);
// mobile: after issuing all passes (pass status visible)
await shoot("mobile_passes", 390, 844, async (pg) => { await pg.getByRole("button", { name: /Issue all passes/i }).click().catch(() => {}); await pg.waitForTimeout(900); await pg.evaluate(() => document.getElementById("od-groups")?.scrollIntoView()); await pg.waitForTimeout(400); });
// mobile: list view
await shoot("mobile_list", 390, 844, async (pg) => { await pg.getByRole("button", { name: /^List$/ }).click().catch(() => {}); await pg.waitForTimeout(500); await pg.evaluate(() => document.getElementById("od-groups")?.scrollIntoView()); await pg.waitForTimeout(300); });
// mobile: Auto-fill the two pool individuals — they become members with NO PASS (membership only)
await shoot("mobile_autofill", 390, 844, async (pg) => { await pg.getByRole("button", { name: /Auto-fill unassigned/i }).click().catch(() => {}); await pg.waitForTimeout(400); await pg.getByRole("button", { name: /Place them/i }).click().catch(() => {}); await pg.waitForTimeout(900); await pg.evaluate(() => document.getElementById("od-groups")?.scrollIntoView()); await pg.waitForTimeout(400); });
// desktop
await shoot("desktop_roster", 1366, 900);
await browser.close(); server.close(); await mf.dispose();
console.log("acceptance screenshots saved to ux/shots/");
