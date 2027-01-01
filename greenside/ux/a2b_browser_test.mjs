// A.2b — BROWSER tests of the public signup + F1 lost-response/recovery flows against the REAL worker.
// The SPA (dist) and the real worker share one origin: a tiny server serves static files and proxies
// /api/* to miniflare (the actual worker + all DOs), so fetch() and localStorage behave as in prod.
import { blockProductionAll } from "./p12_netguard.mjs";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("/opt/npm-tools/node_modules/playwright/index.js");
import mfpkg from "miniflare";
const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { extname, join } from "node:path";

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });

const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }),
  modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") },
});
await mf.ready;

const DIST = process.cwd() + "/dist";
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png", ".json": "application/json" };
const server = createServer(async (req, res) => {
  const u = req.url || "/";
  if (u.startsWith("/api/")) {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    const r = await mf.dispatchFetch("http://localhost" + u, { method: req.method, headers: { ...req.headers, "cf-connecting-ip": "203.0.113.50" }, body: ["GET", "HEAD"].includes(req.method) ? undefined : body });
    const buf = Buffer.from(await r.arrayBuffer());
    res.writeHead(r.status, { "content-type": r.headers.get("content-type") || "application/json" });
    res.end(buf); return;
  }
  let p = u.split("?")[0]; if (p === "/" || !existsSync(join(DIST, p))) p = "/index.html";
  const f = join(DIST, p); if (!existsSync(f)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": types[extname(f)] || "application/octet-stream" }); res.end(readFileSync(f));
});
await new Promise((r) => server.listen(0, r));
const PORT = server.address().port;
const ORIGIN = `http://localhost:${PORT}`;

// ---- seed via the real worker ----
const J = async (r) => r.json();
const api = (p, headers, body) => mf.dispatchFetch("http://localhost" + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.9", ...headers }, body: JSON.stringify(body || {}) });
const acct = async (n) => { const d = await J(await mf.dispatchFetch("http://localhost/api/account/create", { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret }; };
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });

async function newOuting(A, org, name) { const o = await J(await api(`/api/org/${org}/outing`, auth(A), { name, lat: 43, lng: -88 })); return o.code; }
async function openReg(A, org, code, patch) { return J(await api(`/api/org/${org}/outing/${code}/registration`, auth(A), { rotate: true, patch: patch || { mode: "individual", collectEmail: "optional" } })); }

async function run() {
  console.log("A.2b — browser tests (real worker + SPA, one origin)");
  const A = await acct("Owner");
  const org = (await J(await api("/api/org/create", auth(A), { name: "Browser GC" }))).orgId;

  const browser = await blockProductionAll(await chromium.launch());
  const ctx = await browser.newContext({ viewport: { width: 390, height: 1000 } });
  // Block external fonts (sandbox has no internet) so page load settles deterministically.
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  const page = await ctx.newPage();
  const fill1 = async (name) => { await page.fill(".ps-golfer input[placeholder='Full name']", name); };

  // ===== 1) register, then RELOAD → recovery after reload =====
  let code = await newOuting(A, org, "Reload Cup");
  let link = (await openReg(A, org, code)).regLinkId;
  page.on("console", (m) => { if (m.type() === "error") console.log("    [page err]", m.text().slice(0, 80)); });
  await page.goto(`${ORIGIN}/#/signup/${link}`, { waitUntil: "load" });
  await page.waitForTimeout(600);
  await page.waitForSelector("input[placeholder='Full name']", { state: "attached" });
  await fill1("Reload Rita");
  await page.click(".ps-submit");
  await page.waitForSelector(".ps-donetitle");
  ok((await page.textContent(".ps-donetitle")).includes("registered"), "browser: registration shows confirmation");
  await page.reload({ waitUntil: "load" });
  await page.waitForTimeout(400);
  ok(await page.$(".ps-donetitle") != null, "browser: after RELOAD the registration is remembered (recovery after reload)");
  await page.click(".ps-submit"); // "Manage my registration"
  await page.waitForSelector(".ps-roster");
  ok((await page.textContent(".ps-roster")).includes("Reload Rita"), "browser: manage view shows the roster after reload");

  // ===== 2) LOST RESPONSE → retry returns the same registration =====
  code = await newOuting(A, org, "Lost Cup");
  link = (await openReg(A, org, code)).regLinkId;
  await page.goto(`${ORIGIN}/#/signup/${link}`, { waitUntil: "load" });
  await page.waitForSelector("input[placeholder='Full name']", { state: "attached" });
  await fill1("Lost Larry");
  // Intercept the FIRST signup: let it reach the server (creating the reg), then fail the client's view.
  let dropped = false;
  await page.route("**/api/reg/signup", async (r) => { if (!dropped) { dropped = true; await r.fetch().catch(() => {}); await r.abort("failed"); } else { await r.continue(); } });
  await page.click(".ps-submit");
  await page.waitForSelector(".ps-err");
  ok(true, "browser: a lost response surfaces an error (details were saved client-side)");
  await page.click(".ps-submit"); // retry — same idemKey (persisted) → server replays
  await page.waitForSelector(".ps-donetitle");
  ok((await page.textContent(".ps-donetitle")).includes("registered"), "browser: retry after a lost response recovers the SAME registration (no duplicate)");
  await page.unroute("**/api/reg/signup");
  // confirm exactly one registration exists
  ok((await J(await api(`/api/org/${org}/outing/${code}/registration`, auth(A), {}))).config.counts.registered === 1, "browser: the lost-response retry did not create a duplicate");

  // grab the pub-keyed management link from the page's localStorage for recovery tests
  const recUrl = await page.evaluate((lnk) => { const v = JSON.parse(localStorage.getItem("gs:reg:" + lnk.slice(0, 80)) || "null"); return v && v.pub && v.mgmtSecret ? `${location.origin}${location.pathname}#/manage/${v.orgId}/${v.pub}~${v.mgmtSecret}` : null; }, link);
  ok(!!recUrl, "browser: a management link (orgId+pub+secret) is available to save");

  // ===== 3) recovery after ROTATION =====
  await openReg(A, org, code); // rotate the signup link (old link now dead)
  const p2 = await ctx.newPage(); // fresh page/profile would lose localStorage, so use the manage LINK
  await p2.goto(recUrl, { waitUntil: "load" });
  await p2.waitForSelector(".ps-roster", { state: "attached" });
  ok((await p2.textContent(".ps-roster")).includes("Lost Larry"), "browser: management link still works AFTER link rotation (recovery after rotation)");
  // the secret is stripped from the visible URL after import
  ok(!p2.url().includes("~"), "browser: the secret is removed from the visible URL after import (F1)");

  // ===== 4) recovery after CLOSURE =====
  await api(`/api/org/${org}/outing/${code}/registration`, auth(A), { disable: true });
  await p2.goto(recUrl, { waitUntil: "load" });
  await p2.waitForSelector(".ps-roster");
  ok((await p2.textContent(".ps-roster")).includes("Lost Larry"), "browser: management link still works AFTER closure (recovery after closure)");

  // ===== 5) cancel via the management link =====
  await p2.click(".ps-danger");
  await p2.waitForTimeout(400);
  ok((await p2.textContent(".ps-status")).toLowerCase().includes("cancelled"), "browser: a registrant can cancel via the management link");

  await browser.close();
  server.close();
  console.log(`\nA.2b browser: ${pass} passed, ${fail} failed`);
  await mf.dispose();
  process.exit(fail ? 1 : 0);
}
run().catch(async (e) => { console.error(e); try { await mf.dispose(); } catch { /* */ } process.exit(1); });
