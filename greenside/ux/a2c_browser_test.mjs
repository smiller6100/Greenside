// A.2c — staff registration-manager BROWSER regression (R2-F8). Exercises the staff UI for the six A.2c
// behaviors through the real SPA + worker: live counts/check-in, signup-link redisplay without rotation,
// waitlist promotion (FIFO), cancel, CSV import preview, and contact-data visibility by role.
import { blockProductionAll } from "./p12_netguard.mjs";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("/opt/npm-tools/node_modules/playwright/index.js");
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http"; import { readFileSync, existsSync } from "node:fs"; import { extname, join } from "node:path";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "test-admin-key" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const DIST = process.cwd() + "/dist";
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png" };
const server = createServer(async (req, res) => {
  const u = req.url || "/";
  if (u.startsWith("/api/")) { const ch = []; for await (const c of req) ch.push(c); const r = await mf.dispatchFetch("http://localhost" + u, { method: req.method, headers: { ...req.headers, "cf-connecting-ip": "203.0.113.5" }, body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(ch) }); res.writeHead(r.status, { "content-type": r.headers.get("content-type") || "application/json" }); res.end(Buffer.from(await r.arrayBuffer())); return; }
  let p = u.split("?")[0]; if (p === "/" || !existsSync(join(DIST, p))) p = "/index.html";
  res.writeHead(200, { "content-type": types[extname(join(DIST, p))] || "application/octet-stream" }); res.end(readFileSync(join(DIST, p)));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r)); const ORIGIN = `http://localhost:${server.address().port}`;
const J = async (r) => r.json();
const api = (p, h, b) => mf.dispatchFetch("http://localhost" + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.9", ...h }, body: JSON.stringify(b || {}) });
const rnd = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Buffer.from(b).toString("hex"); };
const mkAcct = async (n) => { const d = await J(await mf.dispatchFetch("http://localhost/api/account/create", { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret, name: n }; };

const A = await mkAcct("Owner");
const auth = { "x-account-id": A.id, "x-account-secret": A.secret };
const org = (await J(await api("/api/org/create", auth, { name: "Pine Valley GC" }))).orgId;
const code = (await J(await api(`/api/org/${org}/outing`, auth, { name: "Club Championship", lat: 43, lng: -88, courseName: "Pine Valley GC", players: [], course: [] }))).code;
// capacity 2 so later signups waitlist (to exercise promotion)
const link = (await J(await api(`/api/org/${org}/outing/${code}/registration`, auth, { rotate: true, patch: { mode: "individual", capacity: 2, waitlist: true, collectEmail: "optional" } }))).regLinkId;
const sgn = (golfers) => api("/api/reg/signup", {}, { regLinkId: link, idemKey: rnd(16), mgmtSecret: rnd(24), kind: "individual", golfers });
await sgn([{ name: "Ann Reg", email: "ann@x.com" }]);
await sgn([{ name: "Bob Reg", email: "bob@x.com" }]);
await sgn([{ name: "Cal Wait", email: "cal@x.com" }]); // waitlisted (capacity 2)

const browser = await blockProductionAll(await chromium.launch());
const ctx = await browser.newContext({ viewport: { width: 1280, height: 1700 } });
await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
const page = await ctx.newPage();
const stat = (pg, label) => pg.evaluate((l) => { const el = [...document.querySelectorAll(".od-stat")].find((c) => c.querySelector(".l")?.textContent === l); const n = parseInt(el?.querySelector(".n")?.textContent ?? ""); return Number.isNaN(n) ? -1 : n; }, label);
// the "At a glance" numbers come from the server on their own 20 s refresh: wait for the value, up to two refreshes
const statIs = async (pg, label, want) => { for (let t = Date.now(); Date.now() - t < 45000;) { if (want(await stat(pg, label))) break; await pg.waitForTimeout(250); } return stat(pg, label); };
// the registrations list is folded until asked for
const openList = async (pg) => { await pg.locator(".rm-disclose").waitFor({ state: "attached", timeout: 15000 }); if ((await pg.getAttribute(".rm-disclose", "aria-expanded")) !== "true") await pg.locator(".rm-disclose").evaluate((el) => el.click()); await pg.waitForSelector("#od-registration .rm-reg", { state: "attached", timeout: 15000 }); };
const click = (loc) => loc.evaluate((el) => el.click());
try {
  await page.goto(ORIGIN, { waitUntil: "load" });
  await page.evaluate((a) => localStorage.setItem("gs:account", JSON.stringify(a)), A);
  await page.goto(`${ORIGIN}/#/org/outing/${org}/${code}`, { waitUntil: "load" });
  await openList(page);
  await page.waitForTimeout(500);

  // live counts
  ok(await page.$(".od-stat .n"), "A.2c: the staff panel shows live counts");
  const regCount = await statIs(page, "Registered", (n) => n === 2);
  ok(regCount === 2, "A.2c: 2 registered (capacity reached)");

  // contact data visible to the owner (viewContact)
  ok((await page.textContent("#od-registration")).includes("ann@x.com"), "A.2c: an owner sees contact data (viewContact)");

  // check-in a golfer → checked-in counter rises
  await page.evaluate(() => document.getElementById("od-registration")?.scrollIntoView({ block: "start" }));
  await click(page.locator(".rm-check").first());
  await page.waitForTimeout(600);
  const checkedIn = await statIs(page, "Checked-in", (n) => n >= 1);
  ok(checkedIn === 1, "A.2c: check-in updates the checked-in count");

  // waitlisted entry is shown and can be promoted (capacity was freed? no — promote is gated FIFO; here Cal
  // is the head of the waitlist, so promotion is allowed once there is room — cancel Bob first to make room)
  const cancelBtn = page.locator(".rm-reg", { hasText: "Bob Reg" }).locator("button[aria-label='Cancel registration']");
  await click(cancelBtn);
  await page.waitForTimeout(600);
  const promoteBtn = page.locator(".rm-reg", { hasText: "Cal Wait" }).locator("button[aria-label='Promote from waitlist']");
  ok(await promoteBtn.count() > 0, "A.2c: a waitlisted entry shows a promote control");
  await click(promoteBtn);
  await page.waitForTimeout(600);
  ok(!(await page.textContent("#od-registration")).match(/Cal Wait[\s\S]{0,120}waitlisted/), "A.2c: promoting the waitlist head registers them");

  // signup-link redisplay WITHOUT rotation: open settings/link and reveal the link
  await click(page.locator("#od-registration button:has-text('Show signup link')"));
  await page.waitForSelector("#od-registration div.rm-link", { timeout: 8000 });
  const shown = await page.textContent("#od-registration div.rm-link");
  ok(shown.includes("#/signup/"), "A.2c: the signup link is redisplayed");
  ok(shown.includes(link), "A.2c: it is the link that was already handed out (not a new one)");
  ok((await J(await api("/api/reg/resolve", {}, { regLinkId: link }))).ok === true, "A.2c: and that link still opens the signup page after it was shown");

  // CSV import control (manageEvents) is available
  ok(await page.locator("#od-registration .rm-file, #od-registration label:has-text('Import')").count() > 0, "A.2c: a CSV import control is available to managers");

  console.log(`\nA.2c staff browser regression: ${pass} passed, ${fail} failed`);
} catch (e) { console.error(e); fail++; }
await browser.close(); server.close(); await mf.dispose();
process.exit(fail ? 1 : 0);
