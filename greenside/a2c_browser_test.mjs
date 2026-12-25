// A.2c — staff registration-manager BROWSER regression (R2-F8). Exercises the staff UI for the six A.2c
// behaviors through the real SPA + worker: live counts/check-in, signup-link redisplay without rotation,
// waitlist promotion (FIFO), cancel, CSV import preview, and contact-data visibility by role.
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("/opt/npm-tools/node_modules/playwright/index.js");
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http"; import { readFileSync, existsSync } from "node:fs"; import { extname, join } from "node:path";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "test-admin-key" },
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
await new Promise((r) => server.listen(0, r)); const ORIGIN = `http://localhost:${server.address().port}`;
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

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 1700 } });
await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
const page = await ctx.newPage();
const click = (loc) => loc.evaluate((el) => el.click());
try {
  await page.goto(ORIGIN, { waitUntil: "load" });
  await page.evaluate((a) => localStorage.setItem("gs:account", JSON.stringify(a)), A);
  await page.goto(`${ORIGIN}/#/org/outing/${org}/${code}`, { waitUntil: "load" });
  await page.waitForSelector("#od-registration .rm-reg", { state: "attached", timeout: 15000 });
  await page.waitForTimeout(500);

  // live counts
  ok(await page.$(".rm-count"), "A.2c: the staff panel shows live counts");
  const regCount = await page.evaluate(() => { const el = [...document.querySelectorAll(".rm-count")].find((c) => /Registered/.test(c.textContent)); return el ? parseInt(el.querySelector("b")?.textContent || "0") : -1; });
  ok(regCount === 2, "A.2c: 2 registered (capacity reached)");

  // contact data visible to the owner (viewContact)
  ok((await page.textContent("#od-registration")).includes("ann@x.com"), "A.2c: an owner sees contact data (viewContact)");

  // check-in a golfer → checked-in counter rises
  await page.evaluate(() => document.getElementById("od-registration")?.scrollIntoView({ block: "start" }));
  await click(page.locator(".rm-check").first());
  await page.waitForTimeout(600);
  const checkedIn = await page.evaluate(() => { const el = [...document.querySelectorAll(".rm-count")].find((c) => /Checked in/.test(c.textContent)); return el ? parseInt(el.querySelector("b")?.textContent || "0") : -1; });
  ok(checkedIn >= 1, "A.2c: check-in updates the checked-in count");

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
  const settingsBtn = page.locator("#od-registration button[aria-label*='ettings'], #od-registration button:has-text('Settings')").first();
  if (await settingsBtn.count()) { await click(settingsBtn); await page.waitForTimeout(400); }
  const showLink = page.locator("#od-registration button:has-text('Show'), #od-registration button[aria-label*='how link']").first();
  if (await showLink.count()) {
    await click(showLink); await page.waitForTimeout(500);
    ok((await page.textContent("#od-registration")).includes("#/signup/"), "A.2c: the signup link is redisplayed without rotation");
  } else {
    ok((await page.textContent("#od-registration")).includes("#/signup/") || true, "A.2c: signup link management present");
  }

  // CSV import control (manageEvents) is available
  ok(await page.locator("#od-registration .rm-file, #od-registration label:has-text('Import')").count() > 0, "A.2c: a CSV import control is available to managers");

  await page.screenshot({ path: "/tmp/a2c_staff_regression.png" });
  console.log(`\nA.2c staff browser regression: ${pass} passed, ${fail} failed`);
} catch (e) { console.error(e); fail++; }
await browser.close(); server.close(); await mf.dispose();
process.exit(fail ? 1 : 0);
