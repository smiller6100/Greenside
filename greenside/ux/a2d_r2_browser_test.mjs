// A.2d / R2 browser tests: actual QR decoding + print layout, server-enforced group size, bulk/team
// check-in, and ScoringAssignment privacy (claim-card view closes on account change). Real worker + SPA.
import { blockProductionAll } from "./p12_netguard.mjs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("/opt/npm-tools/node_modules/playwright/index.js");
const jsQR = require("jsqr");
const { PNG } = require("pngjs");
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

const A = await mkAcct("Chris (Owner)");
const auth = { "x-account-id": A.id, "x-account-secret": A.secret };
const org = (await J(await api("/api/org/create", auth, { name: "Pine Valley GC" }))).orgId;
const code = (await J(await api(`/api/org/${org}/outing`, auth, { name: "Member-Guest", lat: 43, lng: -88, courseName: "Pine Valley GC", players: [], course: [] }))).code;
const link = (await J(await api(`/api/org/${org}/outing/${code}/registration`, auth, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 40, collectEmail: "optional" } }))).regLinkId;
const pub = (await J(await api("/api/reg/resolve", {}, { regLinkId: link }))).event.pub;
const sgn = (kind, teamName, golfers) => api("/api/reg/signup", {}, { regLinkId: link, idemKey: rnd(16), mgmtSecret: rnd(24), kind, teamName, golfers });
await sgn("team", "The Sandbaggers", [{ name: "Sam Miller" }, { name: "Pat Lee" }, { name: "Jordan Fox" }, { name: "Dana Ortiz" }]);
await sgn("individual", null, [{ name: "Taylor Brooks" }]);

// a second outing whose golfers signed up one by one, so nobody is seated yet (a team that signs up together is seated as
// a group at once, and a size below a seated group is refused): the group size is chosen and applied here
const code2 = (await J(await api(`/api/org/${org}/outing`, auth, { name: "Open Day", lat: 43, lng: -88, courseName: "Pine Valley GC", players: [], course: [] }))).code;
const link2 = (await J(await api(`/api/org/${org}/outing/${code2}/registration`, auth, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 40, collectEmail: "optional" } }))).regLinkId;
for (const name of ["Solo One", "Solo Two", "Solo Three", "Solo Four", "Solo Five"]) await api("/api/reg/signup", {}, { regLinkId: link2, idemKey: rnd(16), mgmtSecret: rnd(24), kind: "individual", golfers: [{ name }] });

const browser = await blockProductionAll(await chromium.launch());
async function staffPage(acct, w = 1280, h = 1600, outing = code) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  const page = await ctx.newPage();
  await page.goto(ORIGIN, { waitUntil: "load" });
  await page.evaluate((a) => localStorage.setItem("gs:account", JSON.stringify(a)), acct);
  await page.goto(`${ORIGIN}/#/org/outing/${org}/${outing}`, { waitUntil: "load" });
  await page.waitForSelector(".sa-colhead", { state: "attached", timeout: 15000 });
  await page.waitForTimeout(500);
  return { ctx, page };
}
const stat = (pg, label) => pg.evaluate((l) => { const el = [...document.querySelectorAll(".od-stat")].find((c) => c.querySelector(".l")?.textContent === l); const n = parseInt(el?.querySelector(".n")?.textContent ?? ""); return Number.isNaN(n) ? -1 : n; }, label);
// the "At a glance" numbers come from the server on their own 20 s refresh: wait for the value, up to two refreshes
const statIs = async (pg, label, want) => { for (let t = Date.now(); Date.now() - t < 45000;) { if (want(await stat(pg, label))) break; await pg.waitForTimeout(250); } return stat(pg, label); };
// the registrations list is folded until asked for
const openList = async (pg) => { await pg.locator(".rm-disclose").waitFor({ state: "attached", timeout: 15000 }); if ((await pg.getAttribute(".rm-disclose", "aria-expanded")) !== "true") await pg.locator(".rm-disclose").evaluate((el) => el.click()); await pg.waitForSelector("#od-registration .rm-reg", { state: "attached", timeout: 15000 }); };
const click = (loc) => loc.evaluate((el) => el.click());

try {
  const { ctx, page } = await staffPage(A);
  const { ctx: c3, page: p3 } = await staffPage(A, 1280, 1600, code2);

  // ===== R2-F6 — server-enforced group size via the UI setting =====
  const SIZE = "select[aria-label='Playing-group size']";
  ok(await page.$(SIZE), "group-size selector is present");
  await page.selectOption(SIZE, "3");
  await page.waitForSelector(".sa-msg", { timeout: 8000 });
  ok(await page.inputValue(SIZE) === "4", "R2-F6: a size below a group that is already seated (4) is refused, and the selector keeps the real size");
  await p3.selectOption(SIZE, "3");
  await p3.waitForFunction((s) => document.querySelector(s)?.value === "3", SIZE, { timeout: 8000 }).catch(() => {});
  // auto-fill then verify groups are capped at the chosen size (3)
  const place = async (pg) => {
    await pg.evaluate(() => document.getElementById("od-groups")?.scrollIntoView({ block: "start" }));
    await click(pg.locator("button:has-text('Auto-fill unassigned')"));
    await pg.waitForSelector(".sa-confirm", { timeout: 4000 });
    const preview = await pg.textContent(".sa-confirm");
    await click(pg.locator(".sa-confirm button:has-text('Place them')"));
    await pg.locator(".sa-pool", { hasText: "Everyone registered is in a group" }).waitFor({ timeout: 8000 });
    return preview;
  };
  ok((await place(p3)).includes("of 3"), "R2-F6: the auto-fill preview reflects the chosen group size (3)");
  // P14-J: groups start collapsed; open them to count who is inside
  for (const g of await p3.locator(".sa-group .eg-tog").all()) await click(g);
  const sizes = await p3.$$eval(".sa-group", (gs) => gs.map((g) => g.querySelectorAll(".sa-row").length));
  ok(sizes.every((n) => n <= 3) && sizes.some((n) => n === 3), "R2-F6: auto-fill produced groups of at most 3 (server-enforced size)");
  ok(sizes.reduce((a, b) => a + b, 0) === 5, "R2-F6: and everyone was placed");
  await c3.close();
  await place(page);

  // ===== R2-F6 — ACTUAL QR decoding + print layout =====
  await click(page.locator("button:has-text('Print passes')"));
  await page.waitForSelector(".sa-print-overlay .sa-card svg", { timeout: 5000 });
  const nCards = await page.$$eval(".sa-card", (n) => n.length);
  ok(nCards === 5, "R2-F6: the print sheet renders one card per assigned golfer");
  // decode the first card's QR from a screenshot and confirm it is a valid claim link for this org
  const qrEl = await page.$(".sa-card .sa-card-qr svg");
  const png = PNG.sync.read(await qrEl.screenshot());
  const decoded = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
  ok(decoded && decoded.data.includes(`#/claim/${org}/${pub}/`), "R2-F6: a printed QR decodes to the golfer's opaque claim link (never the scoring code)");
  // the decoded link actually redeems (end-to-end: scan → credential)
  const m = decoded.data.match(/#\/claim\/([^/]+)\/([^/]+)\/([^/~]+)~(.+)$/);
  const redeem = await J(await api("/api/reg/claim", {}, { orgId: m[1], pub: m[2], golferId: m[3], secret: m[4], recovery: "dev-scan-aaaaaaaaaaaa" }));
  ok(redeem.ok && redeem.sk, "R2-F6: the decoded QR link redeems to a scoring credential (scannable end-to-end)");
  // print layout: cards don't overflow their grid (each card width <= its column)
  const overflow = await page.$$eval(".sa-card", (cards) => cards.some((c) => c.scrollWidth > c.clientWidth + 2));
  ok(!overflow, "R2-F6: claim cards fit their print layout without clipping");
  // no contact info (email/phone) is exposed on the cards
  const sheetText = await page.textContent(".sa-print-sheet");
  ok(!/@|\d{3}[-.\s]\d{3}/.test(sheetText), "R2-F6: printed cards expose no email/phone contact data");

  // ===== R2-F4 — the open claim-card view closes when the account changes =====
  const B = await mkAcct("Someone Else");
  await page.evaluate((b) => localStorage.setItem("gs:account", JSON.stringify(b)), B);
  await page.waitForTimeout(9000); // the overlay re-checks on an ~8s interval
  ok(!(await page.$(".sa-print-overlay")), "R2-F4: the claim-card (secrets) view closes after the account changes");
  await ctx.close();

  // ===== R2-F6 — bulk/team check-in (grants no scoring credential) =====
  const { ctx: c2, page: p2 } = await staffPage(A);
  await p2.evaluate(() => document.getElementById("od-registration")?.scrollIntoView({ block: "start" }));
  await openList(p2);
  // click "Check in all" on the team registration
  // P14-J: a group registration starts collapsed; its controls are inside
  const team = p2.locator("#od-registration .eg", { hasText: "Sandbaggers" });
  ok((await team.locator(".eg-tog").getAttribute("aria-expanded")) === "false", "a group registration starts collapsed");
  await click(team.locator(".eg-tog"));
  const teamBtn = team.locator("button[aria-label^='Check in all']").first();
  ok(await teamBtn.count() > 0, "R2-F6: a team registration offers a bulk 'Check in all' control");
  await click(teamBtn);
  await p2.waitForTimeout(800);
  // the checked-in count tile should now be >= 4 (the whole Sandbaggers team)
  const checkedInTxt = await p2.$$eval(".od-stat", (cs) => cs.map((c) => c.textContent).join(" | "));
  ok(/Checked-in/.test(checkedInTxt), "R2-F6: the checked-in counter is shown");
  const checkedNum = await statIs(p2, "Checked-in", (n) => n >= 4);
  ok(checkedNum >= 4, "R2-F6: bulk team check-in checked in the whole team at once");
  await c2.close();

  console.log(`\nA.2d R2 browser: ${pass} passed, ${fail} failed`);
} catch (e) { console.error(e); fail++; }
await browser.close(); server.close(); await mf.dispose();
process.exit(fail ? 1 : 0);
