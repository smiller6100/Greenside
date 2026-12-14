// A.2c — responsive screenshots of the staff registration manager (phone / tablet / desktop).
// Real worker + SPA on one origin; seeds an outing with registrations, authenticates a staff account.
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("/opt/npm-tools/node_modules/playwright/index.js");
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http"; import { readFileSync, existsSync } from "node:fs"; import { extname, join } from "node:path";
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", PLATFORM_OWNERS: "OWNER" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const DIST = process.cwd() + "/dist";
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
const server = createServer(async (req, res) => {
  const u = req.url || "/";
  if (u.startsWith("/api/")) { const ch = []; for await (const c of req) ch.push(c); const r = await mf.dispatchFetch("http://localhost" + u, { method: req.method, headers: { ...req.headers, "cf-connecting-ip": "203.0.113.5" }, body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(ch) }); const buf = Buffer.from(await r.arrayBuffer()); res.writeHead(r.status, { "content-type": r.headers.get("content-type") || "application/json" }); res.end(buf); return; }
  let p = u.split("?")[0]; if (p === "/" || !existsSync(join(DIST, p))) p = "/index.html";
  res.writeHead(200, { "content-type": types[extname(join(DIST, p))] || "application/octet-stream" }); res.end(readFileSync(join(DIST, p)));
});
await new Promise((r) => server.listen(0, r)); const PORT = server.address().port; const ORIGIN = `http://localhost:${PORT}`;

const J = async (r) => r.json();
const api = (p, h, b) => mf.dispatchFetch("http://localhost" + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.9", ...h }, body: JSON.stringify(b || {}) });
const d0 = await J(await mf.dispatchFetch("http://localhost/api/account/create", { method: "POST", body: JSON.stringify({ name: "Chris (Pro Shop)" }) }));
const A = { id: d0.accountId, secret: d0.secret, name: "Chris (Pro Shop)" };
const auth = { "x-account-id": A.id, "x-account-secret": A.secret };
const org = (await J(await api("/api/org/create", auth, { name: "Pine Valley GC" }))).orgId;
const code = (await J(await api(`/api/org/${org}/outing`, auth, { name: "Member-Guest Scramble", lat: 43, lng: -88, courseName: "Pine Valley Golf Club", players: [], course: [] }))).code;
await api(`/api/org/${org}/outing/${code}/schedule`, auth, { startsAt: Date.now() + 86400000 * 16, tz: "America/Chicago" });
const link = (await J(await api(`/api/org/${org}/outing/${code}/registration`, auth, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 12, waitlist: true, collectEmail: "optional" } }))).regLinkId;
const rnd = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Buffer.from(b).toString("hex"); };
const sgn = (kind, teamName, golfers) => api("/api/reg/signup", {}, { regLinkId: link, idemKey: rnd(16), mgmtSecret: rnd(24), kind, teamName, golfers });
await sgn("team", "The Sandbaggers", [{ name: "Sam Miller", email: "sam@example.com" }, { name: "Pat Lee", email: "pat@example.com" }, { name: "Jordan Fox", email: "jordan@example.com" }, { name: "Dana Ortiz", email: "dana@example.com" }]);
await sgn("team", "Fairway Foursome", [{ name: "Riley Chen", email: "riley@example.com" }, { name: "Morgan Diaz" }, { name: "Alex Kim" }]);
await sgn("individual", null, [{ name: "Taylor Brooks", email: "taylor@example.com" }]);
await sgn("individual", null, [{ name: "Casey Nguyen", email: "casey@example.com" }]);
await sgn("team", "Bogey Boys", [{ name: "Chris Park" }, { name: "Drew Hall" }, { name: "Evan Scott" }, { name: "Finn Reed" }]);
await sgn("individual", null, [{ name: "Robin Vale", email: "robin@example.com" }]); // 13th golfer → waitlist
// check a couple in
const roster = await J(await mf.dispatchFetch(`http://localhost/api/org/${org}/outing/${code}/registrations?limit=50`, { headers: auth }));
const falcons = roster.registrations.find((r) => r.teamName === "The Sandbaggers");
await api(`/api/org/${org}/outing/${code}/registrations`, auth, { action: "checkin", golferId: falcons.golfers[0].id, checkedIn: true });
await api(`/api/org/${org}/outing/${code}/registrations`, auth, { action: "checkin", golferId: falcons.golfers[1].id, checkedIn: true });

const browser = await chromium.launch();
async function shot(width, height, name) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  const page = await ctx.newPage();
  await page.goto(ORIGIN, { waitUntil: "load" });
  await page.evaluate((a) => localStorage.setItem("gs:account", JSON.stringify(a)), A);
  await page.goto(`${ORIGIN}/#/org/outing/${org}/${code}`, { waitUntil: "load" });
  await page.waitForSelector(".rm-counts", { state: "attached", timeout: 15000 });
  await page.waitForTimeout(500);
  // Redisplay the existing signup link + QR without rotation (F6).
  try { await page.click('button:has-text("Show signup link")', { timeout: 3000 }); await page.waitForSelector(".rm-qr svg", { timeout: 4000 }); } catch { /* */ }
  await page.waitForTimeout(500);
  // scroll the registration panel into view
  await page.evaluate(() => { const e = document.querySelector(".rm-wrap"); if (e) e.scrollIntoView({ block: "start" }); });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `/tmp/a2c_${name}.png`, fullPage: name === "phone" });
  console.log("shot:", name, width + "x" + height);
  await ctx.close();
}
await shot(390, 1400, "phone");
await shot(834, 1100, "tablet");
await shot(1280, 1000, "desktop");
await browser.close(); server.close(); await mf.dispose();
console.log("done");
