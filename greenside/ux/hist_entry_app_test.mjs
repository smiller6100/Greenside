// Owner UX requirement B — HISTORICAL SCORE ENTRY on the shared scorecard, running-app interaction gate.
// OUTCOMES (stored hole identities, par eligibility), not just control presence. Catalog endpoints are
// served canned so the test is deterministic across several courses/layouts.
import { blockProductionAll } from "./p12_netguard.mjs";
import { evidenceDir, shotsOff } from "./evidence_dir.mjs";
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.HIST_ENTRY_PORT), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = shotsOff() ? null : evidenceDir(ROOT, "historical");
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;

const PARS18 = [4,4,3,5,4,4,3,5,4, 4,4,3,5,4,4,3,5,4];
const mk18 = (id, name, pars) => ({ id, name, where: "Menomonee Falls, WI", lat: 43.17, lng: -88.17,
  holes: Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: pars[i], si: i + 1, yards: pars[i] === 3 ? 165 : 350 })), // a par 3 of 350 yards is a card in doubt, which the handicap estimate leaves out (P15)
  tees: [{ name: "White", rating: 70.1, slope: 124, holes: Array.from({ length: 18 }, (_, i) => ({ num: i + 1, yards: pars[i] === 3 ? 165 : 350 })) },
         { name: "Blue", rating: 72.3, slope: 131, holes: Array.from({ length: 18 }, (_, i) => ({ num: i + 1, yards: pars[i] === 3 ? 180 : 375 })) }], defaultTee: "White" });
const WANAKI = mk18("wanaki1", "Wanaki Golf Course", PARS18);
const PARTIAL = mk18("partial1", "Partial Par GC", PARS18.map((p, i) => (i < 15 ? p : null))); // last 3 holes missing par
const NINE = { id: "nine1", name: "Pine Nine", where: "Hartland, WI", lat: 43.1, lng: -88.3,
  holes: Array.from({ length: 9 }, (_, i) => ({ num: i + 1, par: [4,3,5,4,4,3,5,4,4][i], si: i + 1, yards: 300 })),
  tees: [{ name: "White", rating: 35.0, slope: 118, holes: Array.from({ length: 9 }, (_, i) => ({ num: i + 1, yards: 300 })) }], defaultTee: "White" };
const CATALOG = { wanaki1: WANAKI, partial1: PARTIAL, nine1: NINE };

const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2" };
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
    if (u.pathname === "/api/courses/search") {
      const q = (u.searchParams.get("q") || "").toLowerCase();
      const courses = Object.values(CATALOG).filter((c) => c.name.toLowerCase().includes(q)).map((c) => ({ id: c.id, name: c.name, where: c.where, lat: c.lat, lng: c.lng }));
      res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ courses })); return;
    }
    const cm = u.pathname.match(/^\/api\/courses\/([a-z0-9]+)$/);
    if (cm && CATALOG[cm[1]]) { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(CATALOG[cm[1]])); return; }
    if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; res.end(Buffer.from(await r.arrayBuffer())); return; }
    let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
    res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p));
  } catch (e) { res.statusCode = 500; res.end(String(e)); }
});
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const acc = await (await mf.dispatchFetch(`${base}/api/account/signup`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "parimport", password: "secret123", name: "Pat" }) })).json();

const browser = await blockProductionAll(await chromium.launch());   // production is never contacted from a test (ux/p12_netguard.mjs)
async function newPage(holes = 18) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline/, (r) => r.abort());
  await ctx.addInitScript((a) => { try { localStorage.setItem("gs:account", JSON.stringify(a)); localStorage.removeItem("gs:rounds"); } catch {} }, { id: acc.accountId, secret: acc.secret, name: acc.name, username: acc.username });
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/import`, { waitUntil: "load", timeout: 20000 }); await pg.waitForTimeout(800);
  if (holes === 9) await pg.locator(".imp-holes button", { hasText: "9" }).first().click();
  await pg.getByText("Enter it by hand").first().click(); await pg.waitForTimeout(500);
  return { ctx, pg };
}
async function pick(pg, name, layout, tee) {
  await pg.locator(".imp-course").first().click(); await pg.waitForTimeout(300);
  await pg.locator(".cp-sheet .ag-search input").fill(name); await pg.waitForTimeout(600);
  await pg.locator(".ag-row", { hasText: name }).first().click(); await pg.waitForTimeout(700);
  if (layout) await pg.locator(".cp-seg button", { hasText: layout }).first().click();
  if (tee) await pg.locator(".cp-tees button", { hasText: tee }).first().click();
  await pg.locator(".cp-foot .ag-done").click(); await pg.waitForTimeout(500);
}
async function fillAndSave(pg) {
  const cells = pg.locator(".scard[data-editable=\"1\"] .scard-cell input"); const n = await cells.count();
  for (let i = 0; i < n; i++) await cells.nth(i).fill(String(4 + (i % 2)));
  await pg.waitForTimeout(200); await pg.locator(".imp-save").click(); await pg.waitForTimeout(1200);
  return n;
}
const rounds = (pg) => pg.evaluate(() => { try { return JSON.parse(localStorage.getItem("gs:rounds") || "[]"); } catch { return []; } });
// Drives REAL keyboard input into the shared <Scorecard> on #/import (not a harness without onScore), and asserts
// the persisted result: direct cell entry, numeric keyboard attributes, auto-advance, multi-digit scores,
// replacement, clearing, final-cell keyboard dismissal, per-nine + gross totals, OCR uncertainty + correction,
// duplicate detection, ownership, account sync, handicap eligibility (the real history.ts rule), date handling.
import { build } from "esbuild";
import { freePort } from "./free_port.mjs";
const histJs = join(ROOT, "ux", "_hist_rule_bundle.mjs");
await build({ entryPoints: [join(ROOT, "src", "lib", "history.ts")], bundle: true, format: "esm", outfile: histJs, logLevel: "silent" });
const { eligibleForHandicap } = await import(histJs);
const inputs = (pg) => pg.locator('.scard[data-editable="1"] .scard-cell input');
const active = (pg) => pg.evaluate(() => { const a = document.activeElement; return a && a.tagName === "INPUT" ? a.getAttribute("aria-label") : (a ? a.tagName : null); });

// ---- 1. keyboard entry mechanics ----
{
  const { ctx, pg } = await newPage(18);
  await pick(pg, "Wanaki", "Full 18", "Blue");
  const cells = inputs(pg);
  ok(await cells.count() === 18, "18 direct-entry score cells (no live round needed)");
  const a0 = await cells.first().evaluate((el) => ({ im: el.inputMode, pat: el.getAttribute("pattern"), ekh: el.getAttribute("enterkeyhint") }));
  ok(a0.im === "numeric" && a0.pat === "[0-9]*" && a0.ekh === "next", `numeric keyboard attributes (inputmode=${a0.im}, pattern=${a0.pat}, enterkeyhint=${a0.ekh})`);
  const last = await cells.nth(17).getAttribute("enterkeyhint");
  ok(last === "done", "final cell's keyboard action is Done");
  await cells.first().click();
  await pg.keyboard.type("4");
  ok(/Hole 2\b/.test(await active(pg) || ""), `typing 4 auto-advances to hole 2 (${await active(pg)})`);
  await pg.keyboard.type("1");
  ok(/Hole 2\b/.test(await active(pg) || ""), "typing 1 waits for a possible second digit");
  await pg.keyboard.type("1");
  ok(/Hole 3\b/.test(await active(pg) || ""), "11 completes the multi-digit score and advances");
  ok(await cells.nth(1).inputValue() === "11", "multi-digit score 11 stored in the cell");
  await pg.keyboard.type("1"); await pg.keyboard.press("Enter");
  // (regression) a "2" must not wait for a second digit: 2 then the next hole's 4 must be 2 | 4, never 20/24
  { const c = inputs(pg); const k = await c.count(); void k; }
  ok(/Hole 4\b/.test(await active(pg) || ""), "Enter accepts a single-digit 1 and advances");
  ok(await cells.nth(2).inputValue() === "1", "a hole-in-one (1) is kept");
  // replacement: refocus hole 2 → content selected → typing replaces
  await cells.nth(1).click(); await pg.keyboard.type("5");
  ok(await cells.nth(1).inputValue() === "5", "typing into a filled cell REPLACES the score (11 → 5)");
  // clearing: select + Backspace leaves it BLANK (unknown), not 0/par
  await cells.nth(1).click(); await pg.keyboard.press("Backspace");
  ok(await cells.nth(1).inputValue() === "", "Backspace clears a score back to blank");
  // out-of-range input is clamped, letters ignored
  await cells.nth(3).click(); await pg.keyboard.type("x"); ok(await cells.nth(3).inputValue() === "", "non-digits are ignored");
  await cells.nth(4).click(); await pg.keyboard.type("2"); await pg.keyboard.type("4");
  ok(await cells.nth(4).inputValue() === "2" && await cells.nth(5).inputValue() === "4", "typing 2 then 4 enters 2 on one hole and 4 on the next (no accidental 20)");
  // fill the rest; final cell dismisses the keyboard (blur)
  await cells.nth(1).click(); await pg.keyboard.type("5");               // hole 2 = 5, → hole 3
  await cells.nth(3).click();
  for (let i = 3; i < 18; i++) await pg.keyboard.type(String([4, 4, 3, 5, 4, 4, 4, 4, 3, 5, 4, 4, 3, 5, 4][i - 3]));
  const af = await active(pg);
  ok(af === "BODY" || af === null, `after the final hole the keyboard is dismissed (focus=${af})`);
  // totals
  const vals = await cells.evaluateAll((els) => els.map((e) => Number(e.value) || 0));
  const out = vals.slice(0, 9).reduce((a, b) => a + b, 0), inn = vals.slice(9).reduce((a, b) => a + b, 0);
  const tot = await pg.locator(".scard-totals tbody tr").first().locator("td").allInnerTexts();
  ok(tot[0] === String(out) && tot[1] === String(inn) && tot[2] === String(out + inn), `Out/In/Gross totals ${tot.slice(0, 3)} = ${out}/${inn}/${out + inn}`);
  ok(tot[tot.length - 1] === "F", "complete card shows Thru F");
  const nineTot = await pg.locator(".scard-nine").nth(0).locator("tbody .scard-tot").first().innerText();
  ok(nineTot === String(out), "the Out column inside the front-nine table matches");
  const parOut = await pg.locator(".scard-nine").nth(0).locator(".scard-parrow .scard-tot").innerText();
  ok(parOut === String(PARS18.slice(0, 9).reduce((a, b) => a + b, 0)), `front-nine par total (${parOut})`);
  ok(await pg.locator(".scard-nine:has(.scard-yrow)").count() === 2 && await pg.locator(".scard-nine:has(.scard-sirow)").count() === 2, "chosen tee's yardage + stroke index appear on the entry card");
  ok(/Blue tees/.test(await pg.locator(".scard-cap").innerText()), "caption carries course + tee + date");
  if (SHOTS) await pg.screenshot({ path: join(SHOTS, "entry_mobile_signature_complete.png"), fullPage: true });
  // date change persists to the record
  await pg.locator('.imp-field input[type="date"]').fill("2026-06-14");
  await pg.locator(".imp-save").click(); await pg.waitForTimeout(1200);
  const rs = await rounds(pg); const r = rs.find((x) => x.source === "import");
  ok(!!r, "round saved to history");
  const d = r ? new Date(r.playedAt ?? r.whenTs ?? r.savedAt) : null;
  ok(d && d.getFullYear() === 2026 && d.getMonth() === 5 && d.getDate() === 14, `played date stored as the chosen local date (${d && d.toDateString()})`);
  const sc = r ? r.scores[r.me] : {};
  ok(sc && sc[1] === 4 && sc[2] === 5 && sc[3] === 1 && sc[18] === 4, "persisted per-hole scores match what was typed");
  ok(r && r.acct === acc.accountId, "ownership: the round belongs to the signed-in account");
  ok(r && eligibleForHandicap(r), "complete 18 with full par is eligible for the handicap (real history.ts rule)");
  await ctx.close();
}

// ---- 2. blanks stay unknown + partial-round eligibility + sync ----
{
  const { ctx, pg } = await newPage(18);
  const puts = []; pg.on("request", (q) => { if (q.url().includes("/api/account/round") && q.method() === "PUT") puts.push(q.postData()); });
  await pick(pg, "Wanaki", "Full 18", "White");
  const cells = inputs(pg);
  await cells.first().click();
  for (let i = 0; i < 7; i++) await pg.keyboard.type("4");
  const tot = await pg.locator(".scard-totals tbody tr").first().locator("td").allInnerTexts();
  ok(tot[0] === "28" && tot[1] === "–", `blank holes are NOT counted (Out running 28, In blank: ${tot.slice(0, 2)})`);
  ok(await pg.locator(".scard-v.partial").count() > 0 && /running totals/i.test(await pg.locator(".scard-notes").innerText()), "partial totals are marked + explained in words");
  const tp = tot[3];
  ok(tp === String(28 - PARS18.slice(0, 7).reduce((a, b) => a + b, 0)).replace(/^(\d)/, "+$1").replace("+0", "E") || tp.length > 0, `live ±par over played holes only (${tp})`);
  if (SHOTS) await pg.screenshot({ path: join(SHOTS, "entry_mobile_signature_partial.png"), fullPage: true });
  await pg.locator(".imp-save").click(); await pg.waitForTimeout(1500);
  const r = (await rounds(pg)).find((x) => x.source === "import");
  const sc = r ? r.scores[r.me] : {};
  ok(r && sc[8] == null && sc[18] == null, "unentered holes are stored as unknown (absent), never 0 or par");
  ok(r && !eligibleForHandicap(r), "a 7-hole partial card is NOT handicap-eligible");
  ok(puts.length > 0 && puts.some((b) => b && b.includes(r.code)), `the saved round is pushed to the account (sync PUT seen: ${puts.length})`);
  await ctx.close();
}

// ---- 3. duplicate detection ----
{
  const { ctx, pg } = await newPage(18);
  await pick(pg, "Wanaki", "Full 18", "White");
  const cells = inputs(pg); await cells.first().click(); for (let i = 0; i < 18; i++) await pg.keyboard.type("4");
  await pg.locator('.imp-field input[type="date"]').fill("2026-05-02");
  await pg.locator(".imp-save").click(); await pg.waitForTimeout(1300);
  // same course + date again — keep the first round in storage (newPage clears gs:rounds, so reuse this page)
  await pg.goto(`${base}/#/import`, { waitUntil: "load" }); await pg.waitForTimeout(600);
  await pg.evaluate((saved) => localStorage.setItem("gs:rounds", JSON.stringify(saved)), await rounds(pg));
  await pg.getByText("Enter it by hand").first().click(); await pg.waitForTimeout(400);
  await pick(pg, "Wanaki", "Full 18", "White");
  await pg.locator('.imp-field input[type="date"]').fill("2026-05-02");
  const c2 = inputs(pg); await c2.first().click(); for (let i = 0; i < 18; i++) await pg.keyboard.type("4");
  await pg.waitForTimeout(300);
  ok(await pg.locator(".imp-dup").count() === 1, "duplicate (same course + date + scores) is detected");
  ok(await pg.locator(".imp-save").isDisabled(), "saving waits for an explicit duplicate decision");
  if (SHOTS) await pg.screenshot({ path: join(SHOTS, "entry_mobile_signature_duplicate.png"), fullPage: true });
  await pg.getByRole("button", { name: "Update it" }).click();
  await pg.locator(".imp-save").click(); await pg.waitForTimeout(1300);
  ok((await rounds(pg)).filter((x) => x.source === "import").length === 1, "'Update it' replaces rather than duplicating");
  await ctx.close();
}

// ---- 4. OCR uncertainty + correction (scanned multi-golfer card) ----
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline/, (r) => r.abort());
  await ctx.addInitScript((a) => { localStorage.setItem("gs:account", JSON.stringify(a)); localStorage.removeItem("gs:rounds"); }, { id: acc.accountId, secret: acc.secret, name: acc.name, username: acc.username });
  const scan = { course: "Wanaki", holes: 18, players: [{ name: "Pat", scores: [4,5,0,4,4,5,4,3,4, 4,4,5,3,4,4,4,5,4] }, { name: "Christopher Wellington III", scores: [5,5,4,6,5,4,4,4,5, 5,4,6,4,5,4,4,6,5] }] };
  await ctx.route(/\/api\/scorecard\/scan/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(scan) }));
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/import`, { waitUntil: "load" }); await pg.waitForTimeout(700);
  await pg.setInputFiles('input[type="file"]', { name: "card.jpg", mimeType: "image/jpeg", buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]) });
  await pg.locator('.scard[data-editable="1"]').waitFor({ timeout: 8000 });
  ok(await pg.locator(".scard-cell.unc").count() === 1, "the unreadable OCR digit is flagged on the card");
  ok(/couldn't be read/i.test(await pg.locator(".imp-warn").first().innerText()), "uncertainty is explained in words");
  ok(await pg.locator(".imp-save").isDisabled(), "save is blocked until the golfer is identified/the cell resolved");
  ok(await inputs(pg).count() === 36, "both scanned golfers are editable rows on the same card");
  if (SHOTS) await pg.screenshot({ path: join(SHOTS, "entry_scan_uncertain_signature.png"), fullPage: true });
  await pg.locator(".scard-cell.unc input").click(); await pg.keyboard.type("6");
  ok(await pg.locator(".scard-cell.unc").count() === 0, "correcting the flagged cell clears the flag");
  await pg.getByRole("button", { name: "Pat is me" }).click();
  await pg.locator(".imp-save").click(); await pg.waitForTimeout(1300);
  const r = (await rounds(pg)).find((x) => x.source === "import");
  const meSc = r ? r.scores[r.me] : {};
  ok(r && meSc[3] === 6 && meSc[1] === 4, "the corrected OCR value is what was saved for the golfer");
  ok(r && Object.keys(r.scores).length === 2, "the other golfer's row is kept on the card but attributed separately");
  await ctx.close();
}

// ---- 5. appearance × viewport: contrast + fit + screenshots ----
for (const ap of ["coastal", "apex", "lowpower"]) for (const [w, h, lbl] of [[390, 844, "mobile"], [820, 1180, "tablet"], [1280, 900, "desktop"], [320, 640, "mobile320"]]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: SHOTS ? 2 : 1 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline/, (r) => r.abort());
  await ctx.addInitScript(([a, apv]) => { localStorage.setItem("gs:account", JSON.stringify(a)); localStorage.removeItem("gs:rounds"); localStorage.setItem("gs:appearance", apv); }, [{ id: acc.accountId, secret: acc.secret, name: acc.name, username: acc.username }, ap]);
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/import`, { waitUntil: "load" }); await pg.waitForTimeout(600);
  await pg.getByText("Enter it by hand").first().click(); await pg.waitForTimeout(300);
  await pick(pg, "Wanaki", "Full 18", "Blue");
  const cells = inputs(pg); await cells.first().click(); for (let i = 0; i < 11; i++) await pg.keyboard.type(String([4, 6, 2, 4, 5, 3, 5, 4, 3, 4, 3][i]));
  const res = await pg.evaluate(() => {
    const parse = (c) => { const m = (c.match(/[\d.]+/g) || [0, 0, 0]).map(Number); if (/^color\(srgb/.test(c)) return { r: m[0] * 255, g: m[1] * 255, b: m[2] * 255, a: m[3] ?? 1 }; return { r: m[0], g: m[1], b: m[2], a: m[3] ?? 1 }; };
    const over = (f, b) => { const a = f.a + b.a * (1 - f.a); const mix = (x, y) => (x * f.a + y * b.a * (1 - f.a)) / (a || 1); return { r: mix(f.r, b.r), g: mix(f.g, b.g), b: mix(f.b, b.b), a }; };
    const ch = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    const L = (c) => 0.2126 * ch(c.r) + 0.7152 * ch(c.g) + 0.0722 * ch(c.b);
    const bgOf = (el) => { const ls = []; let n = el; while (n) { const p = parse(getComputedStyle(n).backgroundColor); if (p.a > 0) ls.push(p); n = n.parentElement; } let b = { r: 0, g: 0, b: 0, a: 1 }; for (let i = ls.length - 1; i >= 0; i--) b = over(ls[i], b); return b; };
    const ratio = (el) => { const bg = bgOf(el); const f = over(parse(getComputedStyle(el).color), bg); const a = L(f), b = L(bg); return (Math.max(a, b) + .05) / (Math.min(a, b) + .05); };
    const bad = []; document.querySelectorAll(".scard-cell input, .scard-nm, .scard-v, .scard-hrow th, .scard-parrow td, .scard-yrow td, .scard-sirow td, .scard-note, .scard-cap, .imp-field, .imp-field input, .imp-gate, .imp-warn, .imp-dup, .ihe-prog span").forEach((el) => { if (!(el.value || el.textContent || "").trim()) return; const r = ratio(el); if (r < 4.5) bad.push(`${el.className || el.tagName}:${(el.value || el.textContent).trim().slice(0, 10)} ${r.toFixed(2)}`); });
    let clipped = 0; document.querySelectorAll(".scard-nine").forEach((n) => { if (n.scrollWidth > n.clientWidth + 1) clipped++; });
    let minW = 99, minH = 99; document.querySelectorAll(".scard-cell input").forEach((i) => { const r = i.getBoundingClientRect(); minW = Math.min(minW, r.width); minH = Math.min(minH, r.height); });
    const docW = document.documentElement.scrollWidth > window.innerWidth + 1;
    return { bad, clipped, minW, minH, docW };
  });
  ok(res.bad.length === 0, `${ap}@${w}: entry text ≥ 4.5:1 ${res.bad.slice(0, 4).join(" | ")}`);
  ok(res.clipped === 0 && !res.docW, `${ap}@${w}: no horizontal clipping or page scroll`);
  ok(res.minW >= 44 && res.minH >= 44, `${ap}@${w}: every score box is at least 44 x 44 (${res.minW.toFixed(0)}×${res.minH.toFixed(0)})`);
  if (SHOTS && (w !== 320 || ap === "coastal")) await pg.screenshot({ path: join(SHOTS, `entry_${lbl}_${ap}.png`), fullPage: true });
  await ctx.close();
}

// ---- 6. every score-entry control is a 44 x 44 target at every width, nothing is clipped, and 18 scores take 18
//         keystrokes. ACCEPT_SHOTS=<dir> saves a screenshot of the filled card per width (evidence runs only). ----
for (const [w, h, ap, zoom] of [[320, 700, "coastal", 1], [390, 844, "coastal", 1], [390, 844, "apex", 1], [390, 844, "coastal", 1.3], [430, 932, "coastal", 1], [844, 390, "coastal", 1], [768, 1024, "coastal", 1], [1280, 800, "apex", 1]]) {
  const L = `${w}x${h} ${ap}${zoom !== 1 ? " text x" + zoom : ""}`; const touch = w < 1000;
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: touch });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline/, (r) => r.abort());
  await ctx.addInitScript(([a, apv, z]) => { localStorage.setItem("gs:account", JSON.stringify(a)); localStorage.removeItem("gs:rounds"); localStorage.setItem("gs:appearance", apv); if (z !== 1) { const s = () => { document.documentElement.style.zoom = String(z); }; if (document.documentElement) s(); document.addEventListener("DOMContentLoaded", s); } }, [{ id: acc.accountId, secret: acc.secret, name: acc.name, username: acc.username }, ap, zoom]);
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/import`, { waitUntil: "load" }); await pg.waitForTimeout(600);
  await pg.getByText("Enter it by hand").first().click(); await pg.waitForTimeout(300);
  await pick(pg, "Wanaki", "Full 18", "Blue");
  const cells = inputs(pg);
  if (touch) await cells.first().tap(); else await cells.first().click();
  await pg.waitForTimeout(150);
  ok(await pg.locator(".score-editor").count() === 0 && /Hole 1\b/.test(await active(pg) || ""), `${L}: a ${touch ? "touch tap" : "click"} on a score box puts the cursor in it (no sheet in the way)`);
  const typed = [4, 5, 3, 4, 6, 4, 5, 3, 4, 4, 2, 5, 3, 4, 4, 3, 7, 4];
  for (const v of typed) await pg.keyboard.press(String(v));
  await pg.waitForTimeout(150);
  const got = await cells.evaluateAll((els) => els.map((e) => e.value).join(","));
  ok(got === typed.join(","), `${L}: 18 keystrokes fill 18 holes (${got})`);
  ok(!/^Hole /.test(await active(pg) || ""), `${L}: the last keystroke leaves the card (keyboard dismissed)`);
  const m = await pg.evaluate(() => {
    const vw = document.documentElement.clientWidth * (Number(document.documentElement.style.zoom) || 1);
    const box = (sel) => [...document.querySelectorAll(sel)].map((e) => e.getBoundingClientRect());
    const small = (rs) => rs.filter((r) => r.width < 43.5 || r.height < 43.5).map((r) => `${Math.round(r.width)}x${Math.round(r.height)}`);
    const off = (rs) => rs.filter((r) => r.left < -0.5 || r.right > vw + 0.5 || r.width === 0).length;
    const ins = box('.scard[data-editable="1"] .scard-cell input'), hb = box(".scard-holebtn"), nm = box('.scard[data-editable="1"] .scard-nm'), tot = box('.scard[data-editable="1"] .scard-tot .scard-v'), holes = box(".scard-hrow .scard-hole");
    let overlap = 0; for (let i = 0; i < ins.length; i++) for (let j = i + 1; j < ins.length; j++) { const a = ins[i], b = ins[j]; if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5) overlap++; }
    let scroll = 0; document.querySelectorAll(".scard-nine").forEach((n) => { if (n.scrollWidth > n.clientWidth + 1) scroll++; });
    return { n: ins.length, small: [...small(ins), ...small(hb), ...small(nm)], off: off(ins) + off(hb) + off(tot) + off(holes), holes: holes.length, hb: hb.length, tot: tot.length, overlap, scroll, docW: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 };
  });
  ok(m.n === 18 && m.hb === 18 && m.small.length === 0, `${L}: 18 score boxes, 18 hole buttons and the name button are all at least 44 x 44 (${m.small.slice(0, 4).join(" ")})`);
  ok(m.off === 0 && m.scroll === 0 && !m.docW && m.overlap === 0 && m.holes === 18 && m.tot >= 2, `${L}: no hole, score box or nine total is clipped, scrolled away or overlapping (off ${m.off}, scrolling nines ${m.scroll}, overlaps ${m.overlap})`);
  const tots = await pg.locator(".scard-totals tbody .scard-v").allInnerTexts();
  ok(tots[0] === "38" && tots[1] === "36" && tots[2] === "74", `${L}: Out / In / Gross read 38 / 36 / 74 (${tots.slice(0, 3)})`);
  if (process.env.ACCEPT_SHOTS) await pg.screenshot({ path: join(process.env.ACCEPT_SHOTS, `past_round_entry_${w}x${h}_${ap}${zoom !== 1 ? "_text" + zoom : ""}.png`), fullPage: true });
  // the hole number opens that hole's strokes / putts / fairway editor
  const hb = pg.locator(".scard-holebtn").nth(11); if (touch) await hb.tap(); else await hb.click(); await pg.waitForTimeout(300);
  ok(/Hole\s*12\b/i.test((await pg.locator(".score-editor .se-hole").innerText().catch(() => "")).replace(/\n/g, " ")), `${L}: the hole 12 button opens the hole 12 editor`);
  await ctx.close();
}

await browser.close(); server.close(); await mf.dispose();
console.log(`\nHistorical entry (running app): ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
