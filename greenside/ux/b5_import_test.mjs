// Package B B-5 — completed-scorecard import journey in the built app. Handwriting recognition is a real-photo
// gate, so /api/scorecard/scan is MOCKED here; this verifies the deterministic UX end-to-end: the review grid
// renders, an unreadable cell is highlighted and blocks saving until resolved, the total recomputes, and the
// imported round lands in History storage. Also covers manual entry.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
import { evidenceDir } from "./evidence_dir.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "b5");
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;

const browser = await blockProductionAll(await chromium.launch());
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline/, (r) => r.abort());
// Mock the scan: 18 holes, one unreadable cell (0 at hole 3) so the review must flag + block it.
const scan = { course: "Wanaki", holes: 18, players: [{ name: "Sam", scores: [4,5,0,4,4,5,4,3,4, 4,4,5,3,4,4,4,5,4] }] };
await ctx.route(/\/api\/scorecard\/scan/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(scan) }));
const pg = await ctx.newPage();
await pg.goto(`${base}/#/import`, { waitUntil: "load", timeout: 20000 });
await pg.waitForTimeout(1200);

ok(await pg.getByText(/Scan your finished card/i).first().isVisible().catch(() => false), "B5-import: entry offers scan + manual");

// Drive the scan via the hidden file input (bypasses the OS picker).
const buf = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]); // tiny fake JPEG; the endpoint is mocked anyway
await pg.setInputFiles('input[type="file"]', { name: "card.jpg", mimeType: "image/jpeg", buffer: buf });
await pg.locator(".scard[data-editable=\"1\"]").first().waitFor({ state: "visible", timeout: 10000 }).catch(() => {});

// Review grid appears; the unreadable hole-3 cell is highlighted and saving is blocked.
ok(await pg.locator(".scard[data-editable=\"1\"]").first().isVisible().catch(() => false), "B5-import: the editable review grid renders after a scan");
const uncCount = await pg.locator(".scard-cell.unc input").count().catch(() => 0);
ok(uncCount === 1, `B5-import: the one unreadable score is highlighted (${uncCount})`);
const blocked = await pg.locator(".imp-save").first().isDisabled().catch(() => true);
ok(blocked, "B5-import: saving is blocked while an uncertain cell remains");
await pg.screenshot({ path: join(SHOTS, "03_import_review_uncertain.png") }).catch(() => {});

// Resolve the flagged cell -> saving unlocks.
await pg.locator(".scard-cell.unc input").first().fill("5"); await pg.waitForTimeout(500);
ok((await pg.locator(".scard-cell.unc input").count().catch(() => 1)) === 0, "B5-import: resolving the cell clears the highlight");
const nowReady = await pg.locator(".imp-save").first().isEnabled().catch(() => false);
ok(nowReady, "B5-import: saving unlocks once all cells are resolved");

// Independent total = 4+5+5+4+4+5+4+3+4 + 4+4+5+3+4+4+4+5+4 = 75.
const totTxt = await pg.locator(".scard-totals .scard-gross .scard-v").first().innerText().catch(() => "");
ok(totTxt.trim() === "75", `B5-import: total is recomputed independently (saw ${totTxt})`);

// Save -> the imported round lands in gs:rounds tagged source=import.
await pg.locator(".imp-save").first().click().catch(() => {});
await pg.waitForTimeout(1500); // let the post-save auto-redirect to History fire before we navigate again
const rounds = await pg.evaluate(() => { try { return JSON.parse(localStorage.getItem("gs:rounds") || "[]"); } catch { return []; } });
const imported = rounds.find((r) => r.source === "import");
ok(!!imported && imported.courseName === "Wanaki", "B5-import: the round is saved to history as an import");
ok(imported && imported.scores && Object.values(imported.scores)[0][3] === 5, "B5-import: the corrected hole-3 score is what was saved (no fabricated value)");

// Manual entry path (no photo).
await pg.goto(`${base}/#/import`, { waitUntil: "load", timeout: 20000 }); await pg.waitForTimeout(1200);
await pg.getByText(/Enter it by hand/i).first().click().catch(() => {});
await pg.locator(".scard[data-editable=\"1\"]").first().waitFor({ state: "visible", timeout: 6000 }).catch(() => {});
ok(await pg.locator(".scard[data-editable=\"1\"]").first().isVisible().catch(() => false), "B5-import: manual entry opens the same blank review grid");
const manualBlank = await pg.locator(".scard-cell.unc input").count().catch(() => 1);
ok(manualBlank === 0, "B5-import: manual cells start blank and are NOT flagged uncertain");

await browser.close();
await mf.dispose();
console.log(`Package B B-5 scorecard import (browser): ${PASS} passed, ${FAIL} failed`);
server.close();
process.exit(FAIL ? 1 : 0);
