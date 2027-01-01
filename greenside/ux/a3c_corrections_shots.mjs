// Review-correction screenshots: the candidate "Not you? Undo" wrong-selection recovery on the check-in
// page, and the same-name walk-up confirmation step in the Join flow. Saves ux/shots/a3c_*.png.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = 8818, DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" }, durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return {}; } };
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
const api = (p, a, b) => mf.dispatchFetch(base + p, { method: b ? "POST" : "GET", headers: { ...(a ? auth(a) : {}), "content-type": "application/json", "cf-connecting-ip": "203.0.120.5" }, body: b ? JSON.stringify(b) : undefined });
const rnd = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Buffer.from(b).toString("hex"); };
const mkAcct = async (n) => { const d = await J(await mf.dispatchFetch(base + "/api/account/create", { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret, name: n }; };

const owner = await mkAcct("Dana (Pro Shop)");
const org = await J(await api("/api/org/create", owner, { name: "Pinecrest Golf Club" }));
const code = (await J(await api(`/api/org/${org.orgId}/outing`, owner, { name: "Member-Guest Scramble", lat: 43.07, lng: -89.4 }))).code;
await J(await api(`/api/org/${org.orgId}/outing/${code}/registration`, owner, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 40, collectEmail: "optional" } }));
await J(await api(`/api/org/${org.orgId}/outing/${code}/registrations`, owner, { action: "create", kind: "team", teamName: "The Birdie Hunters", golfers: [{ name: "Alex Rivera" }, { name: "Jordan Kim" }, { name: "Sam Patel" }, { name: "Casey Brooks" }], opId: rnd(8) }));
const sc = await J(await api(`/api/org/${org.orgId}/outing/${code}/scoring`, owner));
const pub = sc.pub, grp = sc.members[0].group, alex = sc.members[0].golferId;

const browser = await chromium.launch();
const shoot = async (label, acct, hash, acts) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 920 }, deviceScaleFactor: 2 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  if (acct) await ctx.addInitScript((a) => localStorage.setItem("gs:account", JSON.stringify(a)), acct);
  const pg = await ctx.newPage();
  await pg.goto(`${base}/${hash}`, { waitUntil: "networkidle", timeout: 20000 });
  await pg.waitForTimeout(1200);
  if (acts) await acts(pg);
  await pg.screenshot({ path: `ux/shots/a3c_${label}.png`, fullPage: true });
  await ctx.close();
};

// 1) Candidate "Not you? Undo" — Alex signed in, selected his slot (pending), can undo a wrong pick.
const alexAcct = await mkAcct("Alex Rivera");
await api(`/api/reg/link`, alexAcct, { orgId: org.orgId, pub, golferId: alex, action: "select" });
await shoot("pending_undo", alexAcct, `#/gci/${org.orgId}/${pub}/${grp}`);

// 2) Same-name walk-up confirmation — open mode, a search for an existing name offers "I'm a different golfer".
await J(await api(`/api/org/${org.orgId}/outing/${code}/registration`, owner, { patch: { walkupMode: "open" } }));
await shoot("walkup_confirm", null, `#/join/${code}`, async (pg) => {
  await pg.fill(".join-in", "Alex Rivera").catch(() => {});
  await pg.getByRole("button", { name: /Find/ }).click().catch(() => {});
  await pg.waitForTimeout(700);
  await pg.getByRole("button", { name: /Add me to the outing/ }).click().catch(() => {});
  await pg.waitForTimeout(700);
});

await browser.close(); server.close(); await mf.dispose();
console.log("Review-correction screenshots saved to ux/shots/a3c_*.png");
