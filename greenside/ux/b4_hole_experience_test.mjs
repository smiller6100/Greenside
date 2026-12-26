// Package B B-4 — the REAL golfer hole experience in the built app: GPS-driven hole-progression suggestion
// with manual override, and the weak-signal accuracy readout. Satellite tiles and true on-course GPS accuracy
// are physical-device acceptance gates; here we drive the deterministic layer (nomap) with a MOCKED
// geolocation and a MOCKED /api/holemap (OSM/Overpass are unreachable headless anyway) to prove the wiring:
// standing on a different hole surfaces "Looks like you're on Hole N", "Go there" switches the scorecard,
// and a dismissed suggestion never returns. Screenshots captured for the completion package.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
import { evidenceDir } from "./evidence_dir.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) { PASS++; } else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.B4_PORT), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "b4");
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => { wss.handleUpgrade(req, socket, head, async (client) => { const early = []; let mws = null; const onC = (d) => { const s = typeof d === "string" ? d : d.toString(); if (mws) { try { mws.send(s); } catch {} } else early.push(s); }; client.on("message", onC); try { const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": "203.0.113.9" } }); mws = r.webSocket; if (!mws) { client.close(); return; } mws.accept(); mws.addEventListener("message", (e) => { try { client.send(e.data); } catch {} }); for (const s of early.splice(0)) { try { mws.send(s); } catch {} } client.on("close", () => { try { mws.close(); } catch {} }); } catch { try { client.close(); } catch {} } }); });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return {}; } };

// Two holes ~1 km apart near Wanaki (WI). [lat, lon]. The golfer will stand on hole 2's tee while the
// scorecard still shows hole 1.
// Each mapped hole measures about the 400 yards the card prints: the app withholds the distances (and so the GPS
// suggestion) of a hole whose map disagrees with its card, and the earlier 170-yard drawings of 400-yard holes did.
const H1_TEE = [43.1780, -88.1450], H1_GREEN = [43.18125, -88.1442];
const H2_TEE = [43.1855, -88.1360], H2_GREEN = [43.18875, -88.1350];
const course = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, yards: 400, si: i + 1 }));
const made = await J(await mf.dispatchFetch(base + "/api/round", { method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ name: "GPS Round", courseName: "Wanaki", lat: H1_TEE[0], lng: H1_TEE[1], players: [{ id: "p1", name: "Host", hcp: 10 }], course, formats: { net: true } }) }));
const code = made.code, adminToken = made.adminToken;

// A deterministic hole map (what OSM would give), so hasHole is true and per-hole coords exist.
const holemap = { available: true, counts: { holes: 18 }, holes: [
  { ref: 1, par: 4, tee: H1_TEE, green: null, greenC: H1_GREEN, line: [H1_TEE, H1_GREEN], fairways: [], rough: [], tees: [], hazards: [], teeToGreenYds: 400 },
  { ref: 2, par: 4, tee: H2_TEE, green: null, greenC: H2_GREEN, line: [H2_TEE, H2_GREEN], fairways: [], rough: [], tees: [], hazards: [], teeToGreenYds: 400 },
] };

const browser = await blockProductionAll(await chromium.launch());
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ["geolocation"], geolocation: { latitude: H2_TEE[0], longitude: H2_TEE[1], accuracy: 6 } });
await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline/, (r) => r.abort());
await ctx.route(/\/api\/holemap/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(holemap) }));
await ctx.addInitScript(([c, tok]) => { localStorage.setItem(`gs:me:${c}`, "p1"); localStorage.setItem(`gs:creator:${c}`, "1"); localStorage.setItem(`gs:admin:${c}`, tok); localStorage.setItem(`gs:claimed:${c}`, "1"); }, [code, adminToken]);
const pg = await ctx.newPage();
// nomap: deterministic diagram layer (no satellite tiles needed); the GPS suggestion + accuracy UI live in
// the shared map column and render here too.
await pg.goto(`${base}/#/r/${code}?nomap=1`, { waitUntil: "load", timeout: 20000 });
await pg.waitForTimeout(1200);
await pg.locator("nav.tabs button", { hasText: "Play" }).click().catch(() => {});
await pg.waitForTimeout(1500);

// The scorecard opens on hole 1.
const onHole1 = await pg.locator(".holemid .hnum, .gm-navmid .gm-hn").first().innerText().catch(() => "");
ok(/Hole 1\b/.test(onHole1), `B4: scorecard opens on hole 1 (saw "${onHole1}")`);

// Turn on distances — the mocked geolocation puts the golfer on hole 2's tee. Deliver a few fixes (real GPS
// streams; a static mock fires once) so the repeated-observation confirmation (2 consecutive reads) is met.
await pg.getByRole("button", { name: /Show my distance/i }).first().click().catch(() => {});
const feedHole2 = async () => { for (let i = 0; i < 4; i++) { await ctx.setGeolocation({ latitude: H2_TEE[0] + i * 0.000008, longitude: H2_TEE[1], accuracy: 6 }); await pg.waitForTimeout(700); } };
await feedHole2();

// The accuracy readout appears (weak-signal surfacing).
const accShown = await pg.locator(".gps-acc").first().isVisible().catch(() => false);
ok(accShown, "B4: GPS accuracy readout is shown once a fix arrives");

// The hole-progression suggestion appears for hole 2.
const sugg = pg.locator(".holenav-suggest");
await sugg.first().waitFor({ state: "visible", timeout: 6000 }).catch(() => {});
const suggTxt = await sugg.first().innerText().catch(() => "");
ok(/Hole 2\b/.test(suggTxt), `B4: GPS suggests the hole the golfer is standing on — Hole 2 (saw "${suggTxt.replace(/\n/g, " ")}")`);
await pg.screenshot({ path: join(SHOTS, "01_suggestion_hole2.png") }).catch(() => {});

// Manual override path 1 — "Go there" switches the scorecard to hole 2, and the suggestion clears.
await sugg.getByRole("button", { name: /^Go$/ }).click().catch(() => {});
await pg.waitForTimeout(1200);
const nowHole = await pg.locator(".holemid .hnum, .gm-navmid .gm-hn").first().innerText().catch(() => "");
ok(/Hole 2\b/.test(nowHole), `B4: "Go there" moves the scorecard to hole 2 (saw "${nowHole}")`);
const clearedAfterGo = await sugg.first().isVisible().catch(() => false);
ok(!clearedAfterGo, "B4: once on the suggested hole, the suggestion clears (no nag)");
await pg.screenshot({ path: join(SHOTS, "02_after_go_there.png") }).catch(() => {});

// Manual override path 2 — go BACK to hole 1 manually; the suggestion returns; DISMISS it; it stays gone.
await pg.locator(".holehead .nav").first().click().catch(() => {});
await pg.waitForTimeout(1000);
const backHole1 = await pg.locator(".holemid .hnum").first().innerText().catch(() => "");
ok(/Hole 1\b/.test(backHole1), `B4: manual prev returns to hole 1 (saw "${backHole1}")`);
await feedHole2(); // re-stream fixes so the suggestion re-confirms on hole 1
await sugg.first().waitFor({ state: "visible", timeout: 6000 }).catch(() => {});
const reappeared = await sugg.first().isVisible().catch(() => false);
ok(reappeared, "B4: back on hole 1 while standing on hole 2, the suggestion returns");
await sugg.getByRole("button", { name: /dismiss/i }).click().catch(() => {});
await pg.waitForTimeout(1200);
const goneAfterDismiss = await sugg.first().isVisible().catch(() => false);
ok(!goneAfterDismiss, "B4: a dismissed suggestion disappears");
// It must NOT come back on the same hole/position even with more GPS fixes (manual override is sovereign).
await feedHole2();
const stillGone = await sugg.first().isVisible().catch(() => false);
ok(!stillGone, "B4: a dismissed suggestion does not re-nag on the same hole despite continued GPS fixes");
await pg.screenshot({ path: join(SHOTS, "03_dismissed.png") }).catch(() => {});

await browser.close();
await mf.dispose();
console.log(`Package B B-4 hole experience (browser): ${PASS} passed, ${FAIL} failed`);
server.close();
process.exit(FAIL ? 1 : 0);
