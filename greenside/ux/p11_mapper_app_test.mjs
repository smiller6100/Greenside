// P11 §4 — the universal course mapper in the RUNNING app (built SPA + real worker in miniflare, OSM answers from REAL
// captured OpenStreetMap data for The Legend at Brandybrook; ODbL). Admin journey: Course data admin -> course row
// "Map" -> Discover from OpenStreetMap -> whole-course view of all 18 holes + the hole table against the official card
// (OSM's conflicting par tags shown as notes, card par kept) -> open hole 5 -> place its green centre -> Save (reason)
// -> Verify (reason + evidence). Also: the mapper's search opens any catalog course; an outage reads as an outage.
// Phone (390) and desktop (1280). Screenshots -> docs/review/p11/mapper_*.png.
let osmDown = false;
const OSM_PATH = "worker/fixtures/osm_brandybrook_api.json";
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { evidenceDir } from "./evidence_dir.mjs";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import { blockProduction } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.P11M_PORT), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "p11"); mkdirSync(SHOTS, { recursive: true });
const SHOT = process.env.SHOTS !== "0";
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  outboundService: async (req) => { const u = new URL(req.url);
    if (/overpass/.test(u.hostname)) return new Response("<html>busy</html>", { status: 200, headers: { "content-type": "text/html" } });
    if (u.hostname === "api.openstreetmap.org") return osmDown ? new Response("down", { status: 503 }) : new Response(OSM, { headers: { "content-type": "application/json" } });
    return new Response("no network in test", { status: 599 }); },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const OSM = readFileSync(join(ROOT, OSM_PATH), "utf8");
console.log("P11 universal course mapper (running app)");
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
const OFF = JSON.parse(readFileSync(join(ROOT, "worker/fixtures/corpus/legend_brandybrook_2026.json"), "utf8"));
const teeCard = (t) => ({ name: t.name, holes: t.yards.map((y, i) => ({ num: i + 1, par: OFF.rows[t.par].holes[i], si: OFF.rows[t.si].holes[i], yards: y })) });
const TEES = OFF.tees.map(teeCard), BLUE = TEES.find((t) => t.name === "Blue");
const up = (b) => cat.fetch("https://do/upsert", { method: "POST", body: JSON.stringify(b) }).then((r) => r.json());
const bb = await up({ name: "The Legends of Brandybrook", where: "Wales WI", holes: BLUE.holes, tees: TEES, defaultTee: "Blue", source: "provider", coordSrc: "provider", lat: 43.0068, lng: -88.3547 });
const other = await up({ name: "Outage Valley GC", where: "Delafield WI", holes: BLUE.holes, tees: TEES, defaultTee: "Blue", source: "provider", coordSrc: "provider", lat: 43.06, lng: -88.40 });
const acc = await api("/api/account/signup", { username: "p11mapper", password: "secret123", name: "Robin" });
await mf.dispatchFetch(base + "/api/org/create", { method: "POST", headers: { "x-account-id": acc.accountId, "x-account-secret": acc.secret, "content-type": "application/json" }, body: JSON.stringify({ name: "P11 Mapper Club" }) });

const browser = await chromium.launch();
async function page(w, h) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await blockProduction(ctx); // the production site is never contacted from a test: HTTP and the live-socket fallback (ux/p12_netguard.mjs)
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|nominatim/, (r) => r.abort());
  await ctx.addInitScript((a) => { try { if (!sessionStorage.getItem("p11init")) { sessionStorage.setItem("p11init", "1"); localStorage.setItem("gs:account", JSON.stringify(a)); } } catch { /* */ } },
    { id: acc.accountId, secret: acc.secret, name: acc.name, username: acc.username });
  const pg = await ctx.newPage(); const errs = []; pg.on("pageerror", (e) => errs.push(String(e)));
  await pg.goto(`${base}/#/`, { waitUntil: "load" }); await pg.waitForTimeout(800);
  if (await pg.locator('button[aria-label="Menu"]').first().isVisible().catch(() => false)) { await pg.locator('button[aria-label="Menu"]').first().click(); await pg.waitForTimeout(300); }
  await pg.getByRole("button", { name: /Course data admin/i }).first().click();
  await pg.locator(".admin-pw").first().fill("K"); await pg.getByRole("button", { name: "Log in" }).click();
  await pg.locator('[data-testid="cda-find"]').waitFor({ timeout: 8000 }).catch(() => {});
  return { ctx, pg, errs };
}
// P12 §3 — the mapper is the Map tab of a course in the full-screen Course Data Admin workspace (this journey was
// written for the P11 popup panel; the same assertions now run against the workspace).
const noOverflow = async (pg) => pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const openMap = async (pg, name) => { if (!(await pg.locator(".cda-nav").isVisible())) await pg.locator(".cda-back").click(); await pg.locator(".cda-nav button", { hasText: "Course Database" }).click(); await pg.locator('[data-testid="cda-courses"] .cda-search input').fill(name); await pg.locator(".cda-row", { hasText: name }).first().click(); await pg.getByRole("tab", { name: "Map" }).click(); await pg.locator('[data-testid="mw-state"]').waitFor({ timeout: 8000 }); };
const yes = async (pg, re) => { const d = pg.locator('[data-testid="m9-ask-confirm"]').last(); await d.waitFor({ timeout: 10000 }); const t = (await d.innerText()).replace(/\s+/g, " "); if (re && !re.test(t)) { FAIL++; console.log("  FAIL: the question reads: " + t); } await d.locator("button.primary, button.dangerbtn").click(); await d.waitFor({ state: "detached", timeout: 6000 }).catch(() => {}); return t; }; // P13: one plain question, nothing to write
const typing = (pg) => pg.locator('[data-testid="m9-ask-text"]').count(); // P13: no course-administration action asks for text
const mapMenu = async (pg, name) => { await pg.locator('[data-testid="mw-more"] > button').click(); await pg.locator('[data-testid="mw-more"]').getByRole("button", { name }).click(); }; // the map's own menu
const dirtyHoles = async (pg) => Number(await pg.locator('[data-testid="mw-draft"]').getAttribute("data-dirty"));
const ver = async (pg) => { const e = pg.locator('[data-testid="mw-state"]'), n = await e.getAttribute("data-version"); return `${(await e.textContent()).trim()}${n ? ` · version ${n}` : ""}`; }; // the chip, and the version it stands for (shown in the map's history)
let first = true;
for (const [w, h] of [[390, 844], [1280, 900]]) {
  const { ctx, pg, errs } = await page(w, h);
  await openMap(pg, "The Legends of Brandybrook");
  ok((await pg.locator(".cws-name h1").textContent()) === "The Legends of Brandybrook", `${w}: the course opens in the mapping workspace from the database`);
  if (first) {
    ok(await ver(pg) === "Not verified · version 1", `${w}: P13: opening the course already found and saved its map, and does not call it verified (${await pg.locator('[data-testid="mw-state"]').textContent()})`);
    await mapMenu(pg, "OpenStreetMap courses here");
    await pg.locator('[data-testid="mw-osm"] .mw-osmrow').first().waitFor({ timeout: 20000 });
    await pg.locator('[data-testid="mw-osm"] .mw-osmrow').first().getByRole("button", { name: "Use this course" }).click();
    await pg.locator(".mw-msg", { hasText: /^Saved\./ }).waitFor({ timeout: 15000 }).catch(() => {});
  }
  const rows = pg.locator('[data-testid="mw-table"] tbody tr');
  ok((await rows.count()) === 18, `${w}: the hole table lists all 18 card holes (${await rows.count()})`);
  const mappedRows = await rows.evaluateAll((rs) => rs.filter((r) => !/Not mapped/.test(r.textContent || "") && /\d{3}/.test(r.querySelectorAll("td")[3]?.textContent || "")).length);
  ok(mappedRows === 18, `${w}: all 18 holes are mapped and measured (${mappedRows})`);
  ok(/\(OSM 5\)/.test(await rows.nth(7).textContent()) && /\(OSM 4\)/.test(await rows.nth(12).textContent()) && /^4/.test((await rows.nth(7).locator("td").nth(1).textContent()).trim()), `${w}: holes 8 and 13 show the card par with OSM's conflicting tag as a note`);
  ok((await pg.locator(".mw-svg .mw-green").count()) >= 18, `${w}: the whole-course view draws every green (${await pg.locator(".mw-svg .mw-green").count()})`);
  ok(await noOverflow(pg), `${w}: no horizontal overflow`);
  if (SHOT) await pg.screenshot({ path: join(SHOTS, `mapper_course_${w}.png`), fullPage: false });
  if (first) {
    await rows.nth(4).click(); await pg.waitForTimeout(300);
    ok(await pg.locator(".mw-svg").getAttribute("aria-label") === "Hole 5 map editor", `${w}: tapping a hole opens its own view`);
    await pg.getByRole("button", { name: /^Green centre$/ }).click();
    const bx = await pg.locator(".mw-svg").boundingBox(); await pg.mouse.click(bx.x + bx.width * 0.5, bx.y + bx.height * 0.45);
    ok(await dirtyHoles(pg) === 1, `${w}: a placed green is a pending change`);
    if (SHOT) await pg.screenshot({ path: join(SHOTS, `mapper_hole5_${w}.png`) });
    await pg.getByRole("button", { name: /^Publish$/ }).click(); await yes(pg, /no satellite picture or map on screen/); // P12F: imagery is blocked in this browser, so the publish asks once // P12R3: Save became Publish (the draft is autosaved)
    await pg.locator(".mw-msg", { hasText: /^Published\./ }).waitFor({ timeout: 8000 }).catch(() => {});
    const st2 = await ver(pg), m2 = (await pg.locator(".mw-msg").textContent().catch(() => "")) || "";
    ok(/^Published\. Golfers see it now/.test(m2) && /version 3/.test(st2) && await typing(pg) === 0, `${w}: Publish writes the next version and says golfers see it (${m2} | ${st2})`);
    await mapMenu(pg, "Verify");
    await pg.locator(".mw-msg", { hasText: /^Marked as verified/ }).waitFor({ timeout: 8000 }).catch(() => {});
    ok(/^Verified/.test(await pg.locator('[data-testid="mw-state"]').textContent()), `${w}: Verify, one tap, marks the map verified`);
    // any catalog course opens from the database; an OSM outage reads as an outage and saves nothing
    osmDown = true;
    await openMap(pg, "Outage Valley GC");
    await mapMenu(pg, "OpenStreetMap courses here");
    await pg.locator(".mw-msg").waitFor({ timeout: 30000 }).catch(() => {});
    ok(/Couldn't reach OpenStreetMap/.test(await pg.locator(".mw-msg").textContent()) && /No map yet/.test(await pg.locator('[data-testid="mw-state"]').textContent()), `${w}: an OSM outage says so and saves nothing`);
    osmDown = false;
  }
  ok(!errs.length, `${w}: no page errors (${errs.slice(0, 2).join(" | ")})`);
  await ctx.close(); first = false;
}
await browser.close(); server.close(); await mf.dispose();
console.log(`\nP11 universal mapper (running app): ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
