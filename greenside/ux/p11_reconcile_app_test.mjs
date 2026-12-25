// P11 — course identity reconciliation in the RUNNING app (built SPA + real worker in miniflare), golfer menu ->
// Course data admin -> Course identity. Journey: a possible duplicate is listed with its evidence and verdict; the admin
// reviews the merge plan, an uncertain pair asks for evidence and the typed confirmation, the merge applies, history
// shows it, undo restores it; an identity conflict is resolved with a note. Phone (390) and desktop (1280).
// Screenshots -> docs/review/p11/. Needs: npx vite build + worker_bundle.mjs.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { evidenceDir } from "./evidence_dir.mjs";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.P11R_PORT), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "p11"); mkdirSync(SHOTS, { recursive: true });
const SHOT = process.env.SHOTS !== "0";
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" }, outboundService: () => new Response("no network in test", { status: 599 }),
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
console.log("P11 course reconciliation (running app)");
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json" };
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
    if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: { ...req.headers, "cf-connecting-ip": "203.0.113.71" }, body: req.method === "GET" || req.method === "HEAD" ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; }
    let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
    res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p));
  } catch (e) { res.statusCode = 500; res.end(String(e)); }
});
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return {}; } };
let ip = 30;
const api = (p, b, h = {}) => mf.dispatchFetch(base + p, { method: b ? "POST" : "GET", headers: { "content-type": "application/json", "cf-connecting-ip": `203.0.113.${ip++}`, ...h }, body: b ? JSON.stringify(b) : undefined }).then(J);
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const cat = ns.get(ns.idFromName("global"));
const PAR = [4, 5, 4, 4, 4, 3, 4, 4, 4, 4, 4, 3, 5, 4, 5, 3, 4, 4], SI = [8, 6, 4, 18, 12, 14, 16, 2, 10, 17, 3, 15, 9, 1, 5, 11, 13, 7];
const card = () => PAR.map((p, i) => ({ num: i + 1, par: p, si: SI[i], yards: p === 3 ? 170 : p === 5 ? 520 : 380 }));
const up = (b) => cat.fetch("https://do/upsert", { method: "POST", body: JSON.stringify({ holes: card(), tees: [{ name: "White", holes: card() }], defaultTee: "White", source: "provider", coordSrc: "provider", ...b }) }).then((r) => r.json());
await up({ name: "The Legends of Brandybrook", where: "Wales, WI", lat: 43.0068, lng: -88.3547, ext: { gca: "bb-1" } });
await up({ name: "Legend at Brandybrook", where: "Wales, WI", lat: 43.0071, lng: -88.3551, coordSrc: "geocode", ext: { golfcore: "legend-brandybrook" } });
await up({ name: "Elm Hollow", where: "Elmdale, WI", lat: 43.5, lng: -88.5, ext: { golfcore: "eh-1" } });
await up({ name: "Elm Hollow North", where: "Elmdale, WI", lat: 43.6, lng: -88.6, ext: { gca: "ehn-1" } });
await up({ name: "Elm Hollow", where: "Elmdale, WI", lat: 43.5, lng: -88.5, ext: { gca: "ehn-1", golfcore: "eh-1" } }); // provider listings that disagree -> conflict
const acc = await api("/api/account/signup", { username: "p11admin", password: "secret123", name: "Robin" });
await mf.dispatchFetch(base + "/api/org/create", { method: "POST", headers: { "x-account-id": acc.accountId, "x-account-secret": acc.secret, "content-type": "application/json" }, body: JSON.stringify({ name: "P11 Admin Club" }) });

const browser = await blockProductionAll(await chromium.launch()); // the production site is never contacted from a test
async function page(w, h) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|nominatim/, (r) => r.abort());
  await ctx.addInitScript((a) => { try { if (!sessionStorage.getItem("p11init")) { sessionStorage.setItem("p11init", "1"); localStorage.setItem("gs:account", JSON.stringify(a)); } } catch { /* */ } },
    { id: acc.accountId, secret: acc.secret, name: acc.name, username: acc.username });
  const pg = await ctx.newPage(); const errs = []; pg.on("pageerror", (e) => errs.push(String(e)));
  await pg.goto(`${base}/#/`, { waitUntil: "load" }); await pg.waitForTimeout(800);
  if (await pg.locator('button[aria-label="Menu"]').first().isVisible().catch(() => false)) { await pg.locator('button[aria-label="Menu"]').first().click(); await pg.waitForTimeout(300); }
  await pg.getByRole("button", { name: /Course data admin/i }).first().click();
  await pg.locator(".admin-pw").first().fill("K"); await pg.getByRole("button", { name: "Log in" }).click();
  await pg.locator(".cda-nav button", { hasText: "Duplicates" }).click(); // P12 §3: its own section of the full-screen workspace
  await pg.locator('[data-testid="course-reconcile"]').waitFor({ timeout: 8000 }).catch(() => {});
  return { ctx, pg, errs };
}
const noOverflow = async (pg) => pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

for (const [w, h] of [[390, 844], [1280, 900]]) {
  const { ctx, pg, errs } = await page(w, h);
  const panel = pg.locator('[data-testid="course-reconcile"]');
  ok(await panel.isVisible(), `${w}: Course identity panel is on the course admin screen`);
  const pairEl = panel.locator('[data-testid="dupe-pair"]', { hasText: "Brandybrook" }).first();
  await pairEl.waitFor({ timeout: 6000 }).catch(() => {});
  const txt = (await pairEl.textContent().catch(() => "")) || "";
  ok(/ambiguous/.test(txt) && /not independent/.test(txt) && /km apart/.test(txt), `${w}: the pair shows its verdict and evidence ("${txt.slice(0, 160)}")`);
  if (w === 390) {
    await pairEl.getByRole("button", { name: /Keep first, merge second/ }).click();
    const plan = panel.locator('[data-testid="merge-plan"]'); await plan.waitFor({ timeout: 5000 }).catch(() => {});
    ok(/becomes an alias/.test((await plan.textContent()) || ""), "reviewing shows the merge plan");
    await plan.getByLabel("Merge reason").fill("same course, alternate spelling");
    await plan.getByRole("button", { name: "Merge" }).click(); await pg.waitForTimeout(600);
    ok(/evidence you checked/.test((await panel.textContent()) || ""), "an uncertain pair asks for evidence before merging");
    await plan.getByLabel("Merge evidence").fill("club website lists one course; same printed card");
    const expected = await plan.getByLabel("Type the confirmation").getAttribute("placeholder");
    await plan.getByLabel("Type the confirmation").fill(expected || "");
    if (SHOT) await panel.screenshot({ path: join(SHOTS, "reconcile_plan_390.png") });
    await plan.getByRole("button", { name: "Merge" }).click(); await pg.waitForTimeout(900);
    ok(!(await panel.locator('[data-testid="dupe-pair"]', { hasText: "Brandybrook" }).count()), "after the merge the pair leaves the queue");
    await panel.getByRole("tab", { name: /Merge history/ }).click(); await pg.waitForTimeout(300);
    const mrow = panel.locator('[data-testid="merge-row"]').first();
    ok(/admin-key:/.test((await mrow.textContent()) || "") && /alternate spelling/.test((await mrow.textContent()) || ""), "history shows who, when and why");
    if (SHOT) await panel.screenshot({ path: join(SHOTS, "reconcile_history_390.png") });
    await mrow.getByRole("button", { name: "Undo" }).click();
    await pg.locator(".m9-ask-in").fill("test: merged the wrong pair"); await pg.getByRole("button", { name: "Undo merge" }).click(); await pg.waitForTimeout(900);
    ok(/undone/.test((await panel.locator('[data-testid="merge-row"]').first().textContent()) || ""), "undo restores it (history marks it undone)");
    await panel.getByRole("tab", { name: /Possible duplicates/ }).click(); await pg.waitForTimeout(300);
    ok(await panel.locator('[data-testid="dupe-pair"]', { hasText: "Brandybrook" }).count() === 1, "the restored pair is back in the queue");
    await panel.getByRole("tab", { name: /Conflicts/ }).click(); await pg.waitForTimeout(300);
    const crow = panel.locator('[data-testid="conflict-row"]', { hasText: "provider mappings disagree" }).first();
    ok(await crow.count() === 1, "the disagreeing provider listings are queued as an identity conflict");
    await crow.getByRole("button", { name: "Resolve" }).click();
    await pg.locator(".m9-ask-in").fill("checked with both providers; listing fixed upstream"); await pg.getByRole("button", { name: "Mark resolved" }).click(); await pg.waitForTimeout(800);
    ok(/resolved: checked with both providers/.test((await panel.locator('[data-testid="conflict-row"]', { hasText: "provider mappings disagree" }).first().textContent()) || ""), "a conflict is resolved with a note");
  } else if (SHOT) await panel.screenshot({ path: join(SHOTS, "reconcile_queue_1280.png") });
  ok(await noOverflow(pg), `${w}: no horizontal overflow`);
  ok(errs.length === 0, `${w}: no page errors ${errs.join(" | ")}`);
  await ctx.close();
}
await browser.close(); server.close(); await mf.dispose();
console.log(`\nP11 reconciliation (running app): ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
