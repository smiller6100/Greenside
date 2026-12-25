// LGCID — running app: admin course QA "Assign an earlier map" (claimmap) on the REAL built SPA against the REAL worker
// (miniflare, no network). Candidate earlier maps with provenance (where stored, source, who/when, holes, verified, why
// the automatic copy refused); explicit identity confirmation (typed sentence + name); verified-map protection; history.
// Screenshots -> docs/review/lgcid/ (390x844 signature + daylight, 1280 signature). Port: LGCID_CM_PORT (default 18953).
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;

let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = Number(process.env.LGCID_CM_PORT) || 18953, DO = (c) => ({ className: c, useSQLite: true });
const EVID = join(ROOT, "docs", "review", "lgcid"); const SHOT = process.env.SHOTS !== "0"; if (SHOT) mkdirSync(EVID, { recursive: true });
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  outboundService: async () => new Response("blocked in tests", { status: 503 }),
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: { ...req.headers, "cf-connecting-ip": "203.0.113.77" }, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; res.setHeader("content-type", r.headers.get("content-type") || "application/json"); res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const cat = ns.get(ns.idFromName("global"));
const doPost = async (p, b) => (await cat.fetch("https://do" + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) })).json();
const at = (o, n) => [o[0] + n / 110540, o[1]];
const mkMap = (n, o, extra = {}) => ({ available: true, holes: Array.from({ length: n }, (_, i) => ({ ref: i + 1, par: 4, line: [at(o, 600 * i), at(o, 600 * i + 340)], greenC: at(o, 600 * i + 340), tees: [], fairways: [], rough: [], hazards: [] })), counts: { found: n, courses: 1 }, ...extra });
const card = (n) => Array.from({ length: n }, (_, i) => ({ num: i + 1, par: 4, si: i + 1, yards: 380 }));
const upsert = async (name, o) => (await doPost("/upsert", { name, where: "Maple, WI", lat: o[0], lng: o[1], holes: card(18), source: "admin" })).id;
const lk = (o) => `${o[0].toFixed(4)},${o[1].toFixed(4)}`;
const C = [45.1001, -90.1002];
const north = await upsert("Maple Creek North", C); await upsert("Maple Creek South", at(C, 400));
await doPost("/savemap", { coordkey: lk(C), name: "Pat (hand-mapped)", map: mkMap(18, C) });
const V = [45.3001, -90.3002];
const vid = await upsert("Verified Pines", V);
await doPost("/savemap", { coordkey: "cid:" + vid, name: "Verified Pines", map: mkMap(18, V, { cid: vid }), verified: true });
await doPost("/savemap", { coordkey: lk(V), name: "Someone", map: mkMap(18, V) });
const acc = await (await mf.dispatchFetch(base + "/api/account/signup", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.5" }, body: JSON.stringify({ username: "lgcidadmin", password: "secret123", name: "Riley Quinn" }) })).json();

// P7 (INTEL-NAV O5-21): "Course data admin" is in the menu only for club members, so the admin owns a club.
await mf.dispatchFetch(base + "/api/org/create", { method: "POST", headers: { "x-account-id": acc.accountId, "x-account-secret": acc.secret, "content-type": "application/json" }, body: JSON.stringify({ name: "LGCID Admin Club" }) });
const browser = await chromium.launch();
const errs = [];
async function adminPage(w, h) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|nominatim/, (r) => r.abort());
  await ctx.addInitScript((a) => { if (!sessionStorage.getItem("i")) { sessionStorage.setItem("i", "1"); localStorage.setItem("gs:account", JSON.stringify(a)); } }, { id: acc.accountId, secret: acc.secret, name: acc.name, username: acc.username });
  const pg = await ctx.newPage(); pg.on("pageerror", (e) => errs.push(String(e)));
  await pg.goto(`${base}/#/`, { waitUntil: "load" }); await pg.waitForTimeout(900);
  // DESK8: at >=1024 px the golfer drawer is the persistent desktop rail (no hamburger); open the menu only when it is shown.
  if (await pg.locator('button[aria-label="Menu"]').first().isVisible().catch(() => false)) { await pg.locator('button[aria-label="Menu"]').first().click(); await pg.waitForTimeout(300); }
  await pg.getByRole("button", { name: /Course data admin/i }).first().click(); // P7: INTEL-NAV label await pg.waitForTimeout(300);
  await pg.locator(".admin-pw").first().fill("K"); await pg.getByRole("button", { name: "Log in" }).click(); await pg.waitForTimeout(900);
  return { ctx, pg };
}
const openClaim = async (pg, name) => {
  await pg.locator(".cda-nav button", { hasText: "Courses" }).click(); await pg.locator(".cda-search input").fill(name); await pg.locator(".cda-row", { hasText: name }).first().click(); // P12 §3: the full-screen workspace (database -> course -> Scorecard tab)
  await pg.locator('[data-testid="course-qa"]').waitFor({ timeout: 8000 });
  await pg.getByRole("button", { name: /Earlier maps for this course/ }).click();
  await pg.locator('[data-testid="map-claim"] .cqa-h').first().waitFor({ timeout: 8000 });
  return pg.locator('[data-testid="map-claim"]');
};
const shotEl = async (pg, el, name, daylight = true) => {
  if (!SHOT) return;
  await el.scrollIntoViewIfNeeded();
  await el.screenshot({ path: join(EVID, `${name}_signature.png`) });
  if (daylight) { await pg.evaluate(() => document.documentElement.setAttribute("data-appearance", "apex")); await el.screenshot({ path: join(EVID, `${name}_daylight.png`) }); await pg.evaluate(() => document.documentElement.setAttribute("data-appearance", "coastal")); }
};
try {
  // ---- 390: candidates with provenance, confirmation, assignment ----
  const { ctx, pg } = await adminPage(390, 844);
  let mc = await openClaim(pg, "Maple Creek North");
  const txt = (await mc.innerText()).replace(/\s+/g, " ");
  ok(/Stored under a coordinate only/.test(txt) && /45\.1001,-90\.1002 · 0 m from the course/.test(txt) && /crowd · mapped as "Pat \(hand-mapped\)"/.test(txt) && /18 holes · v1 · not verified/.test(txt), `candidate shows where it was stored, source, who and holes (${txt.slice(0, 260)})`);
  ok(/Automatic copy: refused \(/.test(txt), "…and why the automatic copy refused it");
  ok((await pg.getByTestId("map-claim-expected").innerText()) === "This map is Maple Creek North (whole course)", "the identity sentence to type names the course and layout");
  const btn = mc.getByRole("button", { name: "Assign this map" });
  ok(await btn.isDisabled(), "Assign is disabled until a map, the sentence and a name are given");
  await mc.locator("input[type=radio]").first().check();
  await mc.getByLabel("Confirm course and layout").fill("This map is Maple Creek South (whole course)");
  await mc.getByLabel("Your name").fill("Sam Admin");
  ok(await btn.isDisabled(), "the wrong course name keeps Assign disabled");
  await shotEl(pg, mc, "claimmap_candidates_390");
  await mc.getByLabel("Confirm course and layout").fill("This map is Maple Creek North (whole course)");
  ok(!(await btn.isDisabled()), "the exact sentence enables Assign");
  await btn.click();
  await mc.locator("[role=status]").waitFor({ timeout: 8000 });
  const done = (await mc.locator("[role=status]").innerText()).replace(/\s+/g, " ");
  ok(/^Assigned: Maple Creek North \(whole course\) now uses the earlier map\. The earlier entry is unchanged\./.test(done), `assigned (${done})`);
  await pg.waitForTimeout(600);
  const after = (await mc.innerText()).replace(/\s+/g, " ");
  ok(/This layout already has its own map: crowd v1, 18 holes/.test(after) && /Map assignment history/.test(after) && /Sam Admin · assigned/.test(after), `after: the layout's own map + history (${after.slice(0, 200)})`);
  ok(/saved \(crowd/.test(await pg.locator(".cqa-meta").innerText()), "course QA's map-source line now says saved");
  await shotEl(pg, mc, "claimmap_assigned_390");
  // the other course at the facility: the same earlier map is shown as already assigned
  mc = await openClaim(pg, "Maple Creek South");
  const s2 = (await mc.innerText()).replace(/\s+/g, " ");
  ok(/Already assigned to cid:/.test(s2) && await mc.locator("input[type=radio]").first().isDisabled(), "for the sibling course the map shows where it was assigned and can't be picked");
  // verified protection
  mc = await openClaim(pg, "Verified Pines");
  const v = (await pg.getByTestId("map-claim-existing").innerText()).replace(/\s+/g, " ");
  ok(/already has its own map: verified/.test(v) && /A verified map is never replaced\./.test(v) && await mc.getByRole("button", { name: "Assign this map" }).count() === 0 && await mc.locator("input[type=radio]").first().isDisabled(), `verified layout: shown, never replaceable (${v})`);
  await shotEl(pg, mc, "claimmap_verified_390");
  await ctx.close();
  // ---- 1280 ----
  const w = await adminPage(1280, 900);
  mc = await openClaim(w.pg, "Maple Creek South");
  if (SHOT) await w.pg.locator('[data-testid="course-qa"]').screenshot({ path: join(EVID, "claimmap_course_qa_1280_signature.png") });
  ok(await mc.isVisible(), "1280: the panel renders in course QA");
  await w.ctx.close();
  ok(errs.length === 0, `no page errors ${errs[0] || ""}`);
} catch (e) { FAIL++; console.log("  FAIL: exception", e?.stack || e); }
await browser.close(); server.close(); await mf.dispose();
console.log(`LGCID claimmap (running app): ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
