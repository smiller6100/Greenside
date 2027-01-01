// A.2d — browser tests: staff scoring-assignment panel, claim-card print sheet,
// and the public scoring-pass redemption page. Real worker + built SPA on one origin.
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
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
const server = createServer(async (req, res) => {
  const u = req.url || "/";
  if (u.startsWith("/api/")) { const ch = []; for await (const c of req) ch.push(c); const r = await mf.dispatchFetch("http://localhost" + u, { method: req.method, headers: { ...req.headers, "cf-connecting-ip": "203.0.113.5" }, body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(ch) }); const buf = Buffer.from(await r.arrayBuffer()); res.writeHead(r.status, { "content-type": r.headers.get("content-type") || "application/json" }); res.end(buf); return; }
  let p = u.split("?")[0]; if (p === "/" || !existsSync(join(DIST, p))) p = "/index.html";
  res.writeHead(200, { "content-type": types[extname(join(DIST, p))] || "application/octet-stream" }); res.end(readFileSync(join(DIST, p)));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r)); const PORT = server.address().port; const ORIGIN = `http://localhost:${PORT}`;
const J = async (r) => r.json();
const api = (p, h, b) => mf.dispatchFetch("http://localhost" + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.9", ...h }, body: JSON.stringify(b || {}) });
const rnd = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Buffer.from(b).toString("hex"); };

const d0 = await J(await mf.dispatchFetch("http://localhost/api/account/create", { method: "POST", body: JSON.stringify({ name: "Chris (Pro Shop)" }) }));
const A = { id: d0.accountId, secret: d0.secret, name: "Chris (Pro Shop)" };
const auth = { "x-account-id": A.id, "x-account-secret": A.secret };
const org = (await J(await api("/api/org/create", auth, { name: "Pine Valley GC" }))).orgId;
const code = (await J(await api(`/api/org/${org}/outing`, auth, { name: "Member-Guest Scramble", lat: 43, lng: -88, courseName: "Pine Valley Golf Club", players: [], course: [] }))).code;
await api(`/api/org/${org}/outing/${code}/schedule`, auth, { startsAt: Date.now() + 86400000 * 16, tz: "America/Chicago" });
const link = (await J(await api(`/api/org/${org}/outing/${code}/registration`, auth, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 40, waitlist: true, collectEmail: "optional" } }))).regLinkId;
const res0 = await J(await api("/api/reg/resolve", {}, { regLinkId: link }));
const pub = res0.event.pub;
const sgn = (kind, teamName, golfers) => api("/api/reg/signup", {}, { regLinkId: link, idemKey: rnd(16), mgmtSecret: rnd(24), kind, teamName, golfers });
await sgn("team", "The Sandbaggers", [{ name: "Sam Miller" }, { name: "Pat Lee" }, { name: "Jordan Fox" }, { name: "Dana Ortiz" }]);
await sgn("team", "Fairway Foursome", [{ name: "Riley Chen" }, { name: "Morgan Diaz" }, { name: "Alex Kim" }, { name: "Casey Nguyen" }]);
await sgn("individual", null, [{ name: "Taylor Brooks" }]);
await sgn("individual", null, [{ name: "Robin Vale" }]);

const browser = await blockProductionAll(await chromium.launch());
async function staffPage(width, height) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  const page = await ctx.newPage();
  await page.goto(ORIGIN, { waitUntil: "load" });
  await page.evaluate((a) => localStorage.setItem("gs:account", JSON.stringify(a)), A);
  await page.goto(`${ORIGIN}/#/org/outing/${org}/${code}`, { waitUntil: "load" });
  await page.waitForSelector("#od-groups", { state: "attached", timeout: 15000 });
  await page.waitForSelector(".sa-colhead", { state: "attached", timeout: 15000 });
  await page.waitForTimeout(500);
  return { ctx, page };
}

try {
  // ===== desktop: assign a golfer via the UI, then auto-fill, then screenshot the groups panel =====
  const { ctx, page } = await staffPage(1280, 1600);
  // nav chips present (UX refinement)
  ok(await page.$(".od-nav"), "outing in-page nav is present");
  // real "At a glance" counts (no 'Planned' placeholder)
  const glance = await page.textContent(".od-stats");
  ok(glance.includes("Registered") && !glance.includes("Planned"), "At a glance shows real Registered/Checked-in counts (no placeholder)");
  // assign the first unassigned golfer to group 1
  await page.evaluate(() => document.getElementById("od-groups")?.scrollIntoView({ block: "start" }));
  await page.waitForTimeout(300);
  // the two teams that signed up together are seated already (groups 1 and 2): the golfer goes to a new group 3
  const firstRow = page.locator(".sa-pool .sa-row").first();
  const who = (await firstRow.locator(".sa-name").innerText()).trim();
  await firstRow.locator(".sa-grp").fill("3");
  await firstRow.locator("button[aria-label^='Add ']").evaluate((el) => el.click());
  await page.waitForTimeout(600);
  // P14-J: groups start collapsed; open the new one to see who is in it
  ok(await page.locator('.sa-group .eg-tog[aria-expanded="true"]').count() === 0, "groups start collapsed");
  await page.locator(".sa-group", { hasText: "Group 3" }).locator(".eg-tog").evaluate((el) => el.click());
  const g3 = await page.$$eval(".sa-group", (n) => n.filter((x) => /Group 3/.test(x.querySelector(".eg-head")?.textContent || "")).map((x) => x.textContent).join("|"));
  ok(who && g3.includes(who), `assigning a golfer creates a visible group with that golfer in it (${who})`);
  // auto-fill the rest
  await page.locator("button:has-text('Auto-fill unassigned')").evaluate((el) => el.click());
  await page.waitForSelector(".sa-confirm", { timeout: 4000 });
  ok(true, "auto-fill asks for explicit confirmation");
  await page.locator(".sa-confirm button:has-text('Place them')").evaluate((el) => el.click());
  await page.waitForTimeout(800);
  const groupCount = await page.$$eval(".sa-group", (n) => n.length);
  ok(groupCount >= 2, "auto-fill places everyone into groups");
  ok(await page.locator(".sa-pool .sa-row").count() === 0, "and nobody is left unassigned");
  // handicaps are asked for only when the organizer turns them on; the controls are on a group's Details tab
  await page.locator(".sa-toggle", { hasText: "Handicaps" }).evaluate((el) => el.click());
  await page.locator(".sa-toggle.on", { hasText: "Handicaps on" }).waitFor({ timeout: 8000 });
  await page.locator(".sa-group").first().locator(".eg-tog").evaluate((el) => el.click());
  await page.locator(".sa-group").first().locator(".sa-tab", { hasText: "Details" }).evaluate((el) => el.click());
  // F4 — handicaps unset after assignment: the panel flags how many need one
  ok(await page.$(".rm-count.warn"), "the panel flags golfers who still need a handicap");
  // set one handicap via the inline control
  const firstHcp = page.locator(".sa-group .sa-row .sa-hcp").first();
  await firstHcp.fill("10");
  await page.locator(".sa-group .sa-row button[aria-label^='Save handicap']").first().evaluate((el) => el.click());
  await page.locator(".rm-count.warn", { hasText: "9" }).waitFor({ timeout: 8000 }).catch(() => {});
  ok(/^9\b/.test((await page.textContent(".rm-count.warn").catch(() => "")) || ""), "saving a handicap takes that golfer off the count (10, then 9)");
  const chips = await page.$$eval(".sa-group .sa-tabbody", (n) => n.map((b) => [b.querySelectorAll(".sa-row .sa-name").length, b.querySelectorAll(".sa-row .sa-pass").length, !!b.querySelector(".sa-hcp")])).then((x) => x.find((y) => y[2]));
  ok(chips && chips[0] === 4 && chips[1] === 4, "each assigned golfer shows a pass status (not opened / pass active)");
  await page.evaluate(() => document.getElementById("od-groups")?.scrollIntoView({ block: "start" }));
  await page.waitForTimeout(300);
  // open the claim-card print sheet
  await page.locator("button:has-text('Print passes')").evaluate((el) => el.click());
  await page.waitForSelector(".sa-print-overlay", { timeout: 5000 });
  await page.waitForSelector(".sa-card svg", { timeout: 5000 });
  const nCards = await page.$$eval(".sa-card", (n) => n.length);
  ok(nCards === 10, "claim-card sheet renders one QR card per assigned golfer");
  await ctx.close();

  // ===== phone: staff groups panel responsive =====
  const ph = await staffPage(390, 1400);
  await ph.page.evaluate(() => document.getElementById("od-groups")?.scrollIntoView({ block: "start" }));
  await ph.page.waitForTimeout(400);
  await ph.ctx.close();

  // ===== public: a golfer opens their scoring pass link =====
  // pull a real claim secret from the staff API, build the pass URL, open it as a fresh (no-account) device
  const cards = await J(await mf.dispatchFetch(`http://localhost/api/org/${org}/outing/${code}/scoring/claim-cards`, { method: "POST", headers: { "content-type": "application/json", ...auth }, body: "{}" }));
  const card = cards.cards[0];
  const claimUrl = `${ORIGIN}/#/claim/${org}/${cards.pub}/${card.golferId}~${card.secret}`;
  const pctx = await browser.newContext({ viewport: { width: 390, height: 780 } });
  await pctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  const pp = await pctx.newPage();
  await pp.goto(claimUrl, { waitUntil: "load" });
  await pp.waitForSelector(".ps-claim-name", { timeout: 8000 });
  const nameShown = await pp.textContent(".ps-claim-name");
  ok(nameShown && nameShown.trim() === card.name, "public scoring-pass page greets the golfer by name");
  ok(await pp.$("button:has-text('Open my scorecard')"), "scoring-pass page offers to open the scorecard");
  // the credential is stored for the scoring app
  const stored = await pp.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith("gs:sk:")));
  ok(stored, "redeeming the pass stores the scoring credential on the device");
  await pctx.close();

  console.log(`\nA.2d browser: ${pass} passed, ${fail} failed`);
} catch (e) { console.error(e); fail++; }
await browser.close(); server.close(); await mf.dispose();
process.exit(fail ? 1 : 0);
