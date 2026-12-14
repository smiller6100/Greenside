// A.2b — screenshots of the public no-login signup screen (form, confirmation, management).
// Serves the built dist and mocks /api/reg/* so the real UI renders deterministically.
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("/opt/npm-tools/node_modules/playwright/index.js");
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { extname, join } from "node:path";

const DIST = process.cwd() + "/dist";
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png", ".json": "application/json" };
const server = createServer((req, res) => {
  let p = decodeURIComponent((req.url || "/").split("?")[0]);
  if (p === "/" || !existsSync(join(DIST, p))) p = "/index.html";
  const f = join(DIST, p);
  if (!existsSync(f)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": types[extname(f)] || "application/octet-stream" });
  res.end(readFileSync(f));
});
await new Promise((r) => server.listen(0, r));
const port = server.address().port;
const LINK = Buffer.from("gss-test-club").toString("base64url") + ".DEMOSECRETxxxxxxxxxxxxxxxxxxxxxx";

const future = Date.now() + 1000 * 60 * 60 * 24 * 12;
const start = Date.now() + 1000 * 60 * 60 * 24 * 18;
const resolveBody = { ok: true, event: { orgId: "gss-test-club", pub: "p_demo", env: "test", name: "Member-Guest Scramble", schedule: { startsAt: start, tz: "America/Chicago" }, config: { mode: "both", teamSize: 4, collectEmail: "optional", collectPhone: "off", deadline: future, waitlist: true, capacity: 72, spotsRemaining: 18, counts: { registered: 54, waitlisted: 0 }, formats: ["net", "stableford"], courseName: "Pine Valley Golf Club" } } };
const manageBody = { ok: true, regId: "reg_demo", registration: { id: "reg_demo", status: "registered", kind: "team", teamName: "The Sandbaggers", createdAt: Date.now(), golfers: [{ id: "g1", name: "Sam Miller", email: "sam@example.com" }, { id: "g2", name: "Pat Lee", email: "pat@example.com" }] } };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 1150 }, deviceScaleFactor: 2 });
await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
const page = await ctx.newPage();
await page.route("**/api/reg/resolve", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(resolveBody) }));
await page.route("**/api/reg/signup", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, regId: "reg_demo", status: "registered", locator: { orgId: "gss-test-club", pub: "p_demo" } }) }));
await page.route("**/api/reg/recover", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(manageBody) }));
await page.route("**/api/reg/manage", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(manageBody) }));

const url = `http://localhost:${port}/#/signup/${LINK}`;
await page.goto(url, { waitUntil: "networkidle" });
await page.waitForTimeout(400);

// 1) signup form, filled
// "both" mode → choose a team entry (explicit individual/team, F4)
await page.waitForSelector(".ps-kind");
await page.click(".ps-kind button:nth-child(2)"); // "A team"
await page.waitForTimeout(150);
await page.fill(".ps-field input", "The Sandbaggers");
const names = await page.$$(".ps-golfer input[placeholder='Full name']");
await names[0].fill("Sam Miller");
const emails = await page.$$(".ps-golfer input[type='email']");
await emails[0].fill("sam@example.com");
await page.click(".ps-add");
await page.waitForTimeout(150);
const names2 = await page.$$(".ps-golfer input[placeholder='Full name']");
await names2[1].fill("Pat Lee");
await page.waitForTimeout(200);
await page.screenshot({ path: "/tmp/a2b_1_form.png" });
console.log("shot 1: form");

// 2) confirmation (with saveable management link)
await page.click(".ps-submit");
await page.waitForTimeout(400);
await page.screenshot({ path: "/tmp/a2b_2_confirm.png" });
console.log("shot 2: confirmation");

// 3) management (via recover)
await page.click(".ps-submit"); // "Manage my registration"
await page.waitForTimeout(400);
await page.screenshot({ path: "/tmp/a2b_3_manage.png" });
console.log("shot 3: management");

await browser.close();
server.close();
console.log("done");
