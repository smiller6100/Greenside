// Customer-experience walkthrough (the layer the API tests don't cover): boots the real app (worker +
// built frontend) locally, then DRIVES the actual screens a golfer and a course employee use, in a phone
// viewport. It fails if ANY screen throws a page error (the kind of crash that blanks the dashboard but
// that unit/API tests never catch), and saves a screenshot of every step to ux/shots/ for eyeballing.
//
// Prereqs (from greenside/):  npx vite build  &&  npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
// Run:  node ux/walkthrough.mjs            (needs Playwright; this is a LOCAL dev tool, not CI)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
import { evidenceDir } from "./evidence_dir.mjs";

const ROOT = process.cwd();
const DIST = join(ROOT, "dist");
const DO = (c) => ({ className: c, useSQLite: true });
const PORT = await freePort();
let failures = 0, passes = 0; const bad = (m) => { failures++; console.log("  CRASH:", m); };
const okp = (m) => { passes++; console.log("  ok:", m); };

const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
    if (u.pathname.startsWith("/api")) {
      const chunks = []; for await (const c of req) chunks.push(c);
      const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(chunks) });
      res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); });
      res.end(Buffer.from(await r.arrayBuffer())); return;
    }
    let p = normalize(join(DIST, decodeURIComponent(u.pathname)));
    if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
    res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p));
  } catch (e) { res.statusCode = 500; res.end(String(e)); }
});
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return {}; } };
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
const api = (p, a, b) => mf.dispatchFetch(base + p, { method: b ? "POST" : "GET", headers: { ...(a ? auth(a) : {}), "content-type": "application/json", "cf-connecting-ip": "203.0.113.5" }, body: b ? JSON.stringify(b) : undefined });

// ---- seed: a course employee with a club + a fresh outing with registration open ----
const acct = await J(await mf.dispatchFetch(base + "/api/account/create", { method: "POST", body: JSON.stringify({ name: "Dana (Pro Shop)" }) }));
const owner = { id: acct.accountId, secret: acct.secret };
const org = await J(await api("/api/org/create", owner, { name: "Pinecrest Golf Club" }));
const outing = await J(await api(`/api/org/${org.orgId}/outing`, owner, { name: "Member-Guest Scramble", lat: 43.07, lng: -89.4 }));
const reg = await J(await api(`/api/org/${org.orgId}/outing/${outing.code}/registration`, owner, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 40, collectEmail: "optional" } }));
const signupUrl = `${base}/#/signup/${reg.regLinkId}`;

const SHOTS = evidenceDir(ROOT, "ux", "shots");
const browser = await blockProductionAll(await chromium.launch());
const newPage = async (inject) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  if (inject) await ctx.addInitScript((a) => localStorage.setItem("gs:account", JSON.stringify(a)), inject);
  const pg = await ctx.newPage();
  pg.on("pageerror", (e) => bad(`${pg.__label || "?"}: ${String(e.message || e).slice(0, 120)}`));
  return pg;
};
const step = async (pg, label, name, fn) => { pg.__label = label; if (fn) await fn(); await pg.waitForTimeout(400); await pg.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true }); };

console.log("UX walkthrough — real screens, phone viewport\n[golfer] signing up as a group");
let pg = await newPage();
await step(pg, "golfer", "01_golfer_landing", async () => { await pg.goto(signupUrl, { waitUntil: "networkidle", timeout: 20000 }); });
await step(pg, "golfer", "02_golfer_group", async () => { await pg.getByRole("button", { name: "A group" }).click().catch(() => {}); });
await step(pg, "golfer", "03_golfer_filled", async () => {
  await pg.getByPlaceholder("e.g. The Sandbaggers").fill("The Birdie Hunters").catch(() => {});
  for (let k = 0; k < 3; k++) { const add = pg.getByText(/Add another golfer/i); if (await add.count()) { await add.first().click().catch(() => {}); await pg.waitForTimeout(150); } }
  const nn = await pg.getByPlaceholder("Full name").all();
  const people = ["Alex Rivera", "Jordan Kim", "Sam Patel", "Casey Brooks"];
  for (let i = 0; i < nn.length && i < people.length; i++) await nn[i].fill(people[i]).catch(() => {});
});
await step(pg, "golfer", "04_golfer_done", async () => { await pg.getByRole("button", { name: /^Register|Join the waitlist/ }).click().catch(() => {}); await pg.waitForTimeout(900); });
if (await pg.getByText(/You're registered/).count()) okp("golfer sees a clear confirmation"); else bad("golfer: no confirmation shown");

console.log("[employee] dashboard -> outing -> groups");
pg = await newPage({ id: owner.id, secret: owner.secret, name: "Dana (Pro Shop)" });
await step(pg, "employee", "05_emp_dashboard", async () => { await pg.goto(`${base}/#/org`, { waitUntil: "networkidle", timeout: 20000 }); });
if (await pg.getByRole("heading", { name: "Overview" }).count()) okp("dashboard renders"); else bad("employee: dashboard did not render");
await step(pg, "employee", "06_emp_outings", async () => { await pg.locator(".cm-botnav button", { hasText: "Events" }).click(); await pg.locator(".cc-switch button", { hasText: "Outings" }).click(); });
await step(pg, "employee", "07_emp_outing_detail", async () => { await pg.getByText(/Member-Guest Scramble/).first().click().catch(() => {}); await pg.waitForTimeout(900); });
if (await pg.getByText(/At a glance/).count()) okp("outing detail renders"); else bad("employee: outing detail did not render");
await step(pg, "employee", "08_emp_groups", async () => { await pg.evaluate(() => document.getElementById("od-groups")?.scrollIntoView()); });

await browser.close(); server.close(); await mf.dispose();
console.log(`\nUX walkthrough: ${failures === 0 ? "PASS" : failures + " crash(es)"} — screenshots in ux/shots/`);
console.log(`${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
