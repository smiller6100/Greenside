// Phase A identity screenshots: the staff grouping screen showing per-slot ownership (claimed / pending),
// and the account-aware public check-in page a signed-in golfer sees (their own slot badged "You", open
// slots offering "This is me"). Boots the real app; saves to ux/shots/a3id_*.png.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = 8816, DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" }, durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return {}; } };
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
const api = (p, a, b) => mf.dispatchFetch(base + p, { method: b ? "POST" : "GET", headers: { ...(a ? auth(a) : {}), "content-type": "application/json", "cf-connecting-ip": "203.0.113.9" }, body: b ? JSON.stringify(b) : undefined });
const rnd = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Buffer.from(b).toString("hex"); };
const mkAcct = async (n) => { const d = await J(await mf.dispatchFetch(base + "/api/account/create", { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret, name: n }; };

const owner = await mkAcct("Dana (Pro Shop)");
const org = await J(await api("/api/org/create", owner, { name: "Pinecrest Golf Club" }));
const code = (await J(await api(`/api/org/${org.orgId}/outing`, owner, { name: "Member-Guest Scramble", lat: 43.07, lng: -89.4 }))).code;
await J(await api(`/api/org/${org.orgId}/outing/${code}/registration`, owner, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 40, collectEmail: "optional" } }));
await J(await api(`/api/org/${org.orgId}/outing/${code}/registrations`, owner, { action: "create", kind: "team", teamName: "The Birdie Hunters", golfers: [{ name: "Alex Rivera" }, { name: "Jordan Kim" }, { name: "Sam Patel" }, { name: "Casey Brooks" }], opId: rnd(8) }));
const sc = await J(await api(`/api/org/${org.orgId}/outing/${code}/scoring`, owner));
const pub = sc.pub, M = sc.members;
await J(await api(`/api/org/${org.orgId}/outing/${code}/scoring/issue-passes`, owner, { all: true }));
const cards = await J(await api(`/api/org/${org.orgId}/outing/${code}/scoring/claim-cards`, owner, {}));
const card = (name) => cards.cards.find((c) => String(c.golferId) === M.find((m) => m.name === name).golferId);

// Alex: a signed-in golfer redeems their personal invitation -> slot "claimed" + account linked
const golferA = await mkAcct("Alex Rivera");
await J(await api(`/api/reg/claim`, golferA, { orgId: org.orgId, pub, golferId: M.find((m) => m.name === "Alex Rivera").golferId, secret: card("Alex Rivera").secret, recovery: rnd(16) }));
// Sam: another signed-in golfer candidate-selects their slot on the check-in page -> "pending"
const golferS = await mkAcct("Sam Patel");
await J(await api(`/api/reg/link`, golferS, { orgId: org.orgId, pub, golferId: M.find((m) => m.name === "Sam Patel").golferId, action: "select" }));

const browser = await chromium.launch();
// --- staff grouping screen (ownership chips) ---
const staffShoot = async (label, w, h) => {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await ctx.addInitScript((a) => localStorage.setItem("gs:account", JSON.stringify(a)), owner);
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/org/outing/${org.orgId}/${code}`, { waitUntil: "networkidle", timeout: 20000 });
  await pg.waitForTimeout(1400);
  await pg.getByRole("tab", { name: /Details/ }).first().click().catch(() => {});
  await pg.waitForTimeout(500);
  await pg.evaluate(() => document.getElementById("od-groups")?.scrollIntoView());
  await pg.waitForTimeout(400);
  await pg.screenshot({ path: `ux/shots/a3id_${label}.png`, fullPage: true });
  await ctx.close();
};
await staffShoot("staff_ownership_mobile", 390, 980);
await staffShoot("staff_ownership_desktop", 1366, 1000);

// --- account-aware public check-in page, as Alex (owns a slot) ---
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 920 }, deviceScaleFactor: 2 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await ctx.addInitScript((a) => localStorage.setItem("gs:account", JSON.stringify(a)), golferA);
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/gci/${org.orgId}/${pub}/1`, { waitUntil: "networkidle", timeout: 20000 });
  await pg.waitForTimeout(1400);
  await pg.screenshot({ path: `ux/shots/a3id_checkin_signedin.png`, fullPage: true });
  await ctx.close();
}
await browser.close(); server.close(); await mf.dispose();
console.log("Phase A identity screenshots saved to ux/shots/a3id_*.png");
