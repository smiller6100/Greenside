// P12 §5 — round history EDIT and DELETE on the real running app, two devices on one account.
// Owner request: a pencil (Edit) and a trash can (Delete, asks first) instead of the eye-slash; discard abandoned
// rounds; edit scores / putts / fairways / date; stats recalculate; a deletion follows the account and is never
// resurrected by a stale device or an offline replay; deletion is recoverable (30 days).
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { evidenceDir } from "./evidence_dir.mjs";
import { blockProduction } from "./p12_netguard.mjs";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.P11R_PORT), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "p11"); mkdirSync(SHOTS, { recursive: true });
const SHOT = process.env.SHOTS !== "0";
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" }, outboundService: () => new Response("no network in test", { status: 599 }),
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
console.log("P12 history edit / delete (running app)");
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
const api = (p, b, h = {}) => mf.dispatchFetch(base + p, { method: b ? "POST" : "GET", headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.90", ...h }, body: b ? JSON.stringify(b) : undefined }).then(J);
const until = async (fn, ms = 12000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) return v; await new Promise((r) => setTimeout(r, 150)); } };
const SHOTS12 = evidenceDir(ROOT, "p12"); try { mkdirSync(SHOTS12, { recursive: true }); } catch { /* */ }
const acc = await api("/api/account/signup", { username: "p12hist", password: "secret123", name: "Robin" });
const AH = { "x-account-id": acc.accountId, "x-account-secret": acc.secret };
const me = () => api("/api/account/me", null, AH);
const day = (s) => new Date(s + "T12:00:00").getTime();
const holes = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1, yards: 380 }));
const mk = (code, name, when, extra = {}) => ({ code, me: "ip1", players: [{ id: "ip1", name: "Robin" }], course: holes, holeNums: holes.map((h) => h.num), scores: { ip1: Object.fromEntries(holes.map((h) => [h.num, 5])) },
  stats: {}, name, courseName: name, endedAt: when, playedAt: when, savedAt: when, parKnown: true, imported: true, source: "import", teamMode: "individual", env: "prod", eventId: "-", acct: acc.accountId, formats: { gross: true }, handicapMode: "gross", ...extra });
const seed = [
  mk("imp_pine01", "Pine Hollow Golf Club", day("2026-07-04")),
  mk("imp_cedar1", "Cedar Run Golf Course of the Northern Highlands", day("2026-07-11")),
  // played in GS2 (not entered by hand): its live card is the source of truth for scores
  mk("OAKB", "Oak Bend", day("2026-07-18"), { imported: undefined, source: "casual", me: "p1", players: [{ id: "p1", name: "Robin" }], scores: { p1: Object.fromEntries(holes.map((h) => [h.num, 4])) } }),
  // started and abandoned
  mk("ABND", "Willow Creek", day("2026-07-25"), { imported: undefined, source: "casual", me: "p1", players: [{ id: "p1", name: "Robin" }], scores: { p1: { 1: 5, 2: 6 } }, endedAt: 0, playedAt: undefined }),
];
const browser = await chromium.launch();
async function device(w, h, withRounds) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline/, (r) => r.abort());
  await blockProduction(ctx); // the production site: HTTP and WebSocket (ux/p12_netguard.mjs)
  await ctx.addInitScript(([a, rs]) => { try { if (!sessionStorage.getItem("p12init")) { sessionStorage.setItem("p12init", "1"); localStorage.setItem("gs:account", JSON.stringify(a)); if (rs) localStorage.setItem("gs:rounds", JSON.stringify(rs)); } } catch { /* */ } },
    [{ id: acc.accountId, secret: acc.secret, name: acc.name, username: acc.username }, withRounds ? seed : null]);
  const pg = await ctx.newPage(); const errs = []; pg.on("pageerror", (e) => errs.push(String(e)));
  return { ctx, pg, errs };
}
const openHist = async (pg) => { await pg.goto(`${base}/#/history`, { waitUntil: "load" }); await pg.reload({ waitUntil: "load" }); await pg.locator(".hist-card, .hist-empty").first().waitFor({ timeout: 10000 }).catch(() => {}); await pg.waitForTimeout(900); };
const card = (pg, name) => pg.locator(".hist-card", { hasText: name }).first();
const names = (pg) => pg.locator(".hist-card .hist-name").allTextContents();
const noOverflow = (pg) => pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const localCodes = (pg) => pg.evaluate(() => JSON.parse(localStorage.getItem("gs:rounds") || "[]").map((r) => r.code));
const statRounds = async (pg) => { await pg.goto(`${base}/#/stats`, { waitUntil: "load" }); await pg.locator(".st-sample b").first().waitFor({ timeout: 12000 }).catch(() => {}); return ((await pg.locator(".st-sample b").first().textContent().catch(() => "")) || "").trim(); };

const A = await device(390, 844, true);
await openHist(A.pg);
ok((await until(async () => ((await me()).rounds || []).length === 4)), "device A's rounds reach the account");
const B = await device(390, 844, false);
await openHist(B.pg);
ok((await names(B.pg)).length === 4, `device B shows the account's four rounds (${(await names(B.pg)).length})`);

// ---- the row actions the owner asked for ----
ok((await A.pg.locator(".hist-hide").count()) === 0, "the eye-slash is gone");
const pine = card(A.pg, "Pine Hollow"), cedar = card(A.pg, "Cedar Run"), oak = card(A.pg, "Oak Bend"), abnd = card(A.pg, "Willow Creek");
ok((await pine.locator('button[title="Edit round"] svg').count()) === 1 && (await pine.locator('button[title="Delete round"] svg').count()) === 1, "a finished round has a pencil (Edit) and a trash can (Delete)");
ok((await abnd.locator('button[title="Edit round"]').count()) === 0 && (await abnd.locator('button[title="Discard round"]').count()) === 1, "an unfinished round offers Discard (no Edit; Resume is how it is continued)");
const vw = 390; const acts = await cedar.locator(".hist-acts").boundingBox(); const nm = await cedar.locator(".hist-name").boundingBox();
ok(acts && acts.x + acts.width <= vw + 1 && nm && nm.x + nm.width <= acts.x + 1, "a long course name wraps beside the actions; nothing is clipped or overlapped");
ok(await noOverflow(A.pg), "390: no horizontal overflow");
ok((await statRounds(A.pg)) === "3 rounds", `Stats counts the three finished rounds (${await statRounds(A.pg)})`);
await openHist(A.pg);
await A.pg.screenshot({ path: join(SHOTS12, "history_actions_390.png") });

// ---- Delete asks first ----
await card(A.pg, "Cedar Run").locator('button[title="Delete round"]').click();
const dlg = A.pg.locator('[data-testid="m9-ask-confirm"]'); await dlg.waitFor({ timeout: 6000 });
ok(/Delete this round\?/.test(await dlg.textContent()) && /restore it from Recently deleted for 30 days/.test(await dlg.textContent()), "Delete asks first and says it can be restored");
await A.pg.screenshot({ path: join(SHOTS12, "history_delete_confirm_390.png") });
await dlg.getByRole("button", { name: "Cancel" }).click(); await A.pg.waitForTimeout(250);
ok((await card(A.pg, "Cedar Run").count()) === 1, "Cancel keeps the round");
await card(A.pg, "Cedar Run").locator('button[title="Delete round"]').click(); await dlg.waitFor({ timeout: 6000 });
await dlg.getByRole("button", { name: "Delete round" }).click(); await A.pg.waitForTimeout(400);
ok((await A.pg.locator(".hist-card", { hasText: "Cedar Run" }).count()) === 0 && !(await localCodes(A.pg)).includes("imp_cedar1"), "confirmed: the round leaves History and this device's round list");
ok(/removed/.test((await A.pg.locator(".hist-note").textContent().catch(() => "")) || ""), "the screen says what happened and where to undo it");
ok((await until(async () => { const m = await me(); return !(m.rounds || []).some((r) => r.code === "imp_cedar1") && (m.tombs || []).includes("imp_cedar1") && (m.deleted || []).some((d) => d.code === "imp_cedar1"); })), "the account no longer holds the round, and keeps a recoverable copy");
ok((await statRounds(A.pg)) === "2 rounds", `Stats recalculates without the deleted round (${await statRounds(A.pg)})`);

// ---- no resurrection: device B still holds a stale copy ----
ok((await localCodes(B.pg)).includes("imp_cedar1"), "device B still holds its (now stale) copy");
const replay = await B.pg.evaluate(async () => { const a = JSON.parse(localStorage.getItem("gs:account")); const r = JSON.parse(localStorage.getItem("gs:rounds")).find((x) => x.code === "imp_cedar1"); const res = await fetch("/api/account/round", { method: "PUT", headers: { "content-type": "application/json", "x-account-id": a.id, "x-account-secret": a.secret }, body: JSON.stringify({ ...r, savedAt: Date.now() + 5000 }) }); return res.json(); });
ok(replay.ok === false && replay.error === "deleted", `a stale device's newer upload is refused (${JSON.stringify(replay)})`);
await openHist(B.pg);
ok((await B.pg.locator(".hist-card", { hasText: "Cedar Run" }).count()) === 0 && !(await localCodes(B.pg)).includes("imp_cedar1"), "after syncing, device B drops its stale copy (the round is gone everywhere)");
await openHist(B.pg);
ok(!((await me()).rounds || []).some((r) => r.code === "imp_cedar1"), "and a second sync from device B does not bring it back");

// ---- Discard an abandoned round ----
await card(A.pg, "Willow Creek").locator('button[title="Discard round"]').click().catch(async () => { await openHist(A.pg); await card(A.pg, "Willow Creek").locator('button[title="Discard round"]').click(); });
await dlg.waitFor({ timeout: 6000 });
ok(/Discard this round\?/.test(await dlg.textContent()), "an unfinished round is discarded, worded for what it is");
await dlg.getByRole("button", { name: "Discard round" }).click(); await A.pg.waitForTimeout(400);
ok((await A.pg.locator(".hist-card", { hasText: "Willow Creek" }).count()) === 0, "the abandoned round is gone from History");
await A.pg.goto(`${base}/#/`, { waitUntil: "load" }); await A.pg.waitForTimeout(900);
ok(!/Willow Creek/.test(await A.pg.locator("body").textContent()), "and Home no longer offers to resume it");

// ---- Restore, from the other device ----
await openHist(B.pg);
const trash = B.pg.locator('[data-testid="hist-trash"]'); await trash.waitFor({ timeout: 8000 }).catch(() => {});
ok(/Recently deleted\s*2/.test(((await trash.locator(".hist-trash-h").textContent().catch(() => "")) || "").replace(/\s+/g, " ")), `device B lists both deleted rounds for recovery (${await trash.locator(".hist-trash-h").textContent().catch(() => "")})`);
await trash.locator(".hist-trash-h").click();
const tr = trash.locator(".hist-trash-row", { hasText: "Cedar Run" });
ok(/days left/.test(await tr.textContent()), "each shows how long it can still be restored");
await B.pg.screenshot({ path: join(SHOTS12, "history_recently_deleted_390.png") });
await tr.getByRole("button", { name: "Restore" }).click(); await B.pg.waitForTimeout(500);
ok((await B.pg.locator(".hist-card", { hasText: "Cedar Run" }).count()) === 1, "Restore puts the round back in History");
ok((await until(async () => { const m = await me(); return (m.rounds || []).some((r) => r.code === "imp_cedar1") && !(m.tombs || []).includes("imp_cedar1"); })), "the account holds the round again");
await openHist(A.pg);
ok((await A.pg.locator(".hist-card", { hasText: "Cedar Run" }).count()) === 1, "and it returns on device A");
ok((await until(async () => (await B.pg.evaluate(() => !JSON.parse(localStorage.getItem("gs:rounds")).some((r) => r.restore))), 6000)), "the restore marker is cleared once the server confirms");

// ---- Edit an entered round: scores, putts, date ----
await card(A.pg, "Pine Hollow").locator('button[title="Edit round"]').click();
await A.pg.locator(".imp-save").waitFor({ timeout: 8000 });
const cells = A.pg.locator('.scard[data-editable="1"] .scard-cell input');
ok((await A.pg.locator(".dash-head h2").textContent()) === "Edit round" && (await cells.first().inputValue()) === "5" && (await A.pg.locator('.imp-field input[type="date"]').inputValue()) === "2026-07-04", "Edit reopens the round with its scores and date already filled in");
ok(/Pine Hollow/.test(await A.pg.locator(".imp-course-nm").textContent()), "and the course it was played on");
await cells.first().fill("3"); await A.pg.locator('.imp-field input[type="date"]').fill("2026-06-01");
await A.pg.screenshot({ path: join(SHOTS12, "history_edit_round_390.png") });
ok((await A.pg.locator(".imp-save").textContent()).trim() === "Save changes", "the action reads Save changes");
await A.pg.locator(".imp-save").click(); await A.pg.getByRole("button", { name: "Back to history" }).click();
await A.pg.locator(".hist-card").first().waitFor({ timeout: 8000 }); await A.pg.waitForTimeout(600);
const p2 = A.pg.locator(".hist-card", { hasText: "Pine Hollow" });
ok((await p2.count()) === 1 && (await p2.locator(".hist-score b").textContent()).trim() === "88" && /Jun\s*1/.test(await p2.locator(".hist-date").textContent()), `the same round shows the corrected score and date, not a second copy (${await p2.locator(".hist-score b").textContent().catch(() => "")} · ${await p2.locator(".hist-date").textContent().catch(() => "")})`);
ok((await until(async () => { const r = ((await me()).rounds || []).find((x) => x.code === "imp_pine01"); return r && r.scores.ip1["1"] === 3 && r.playedAt === day("2026-06-01"); })), "the correction reaches the account");
await openHist(B.pg);
ok((await card(B.pg, "Pine Hollow").locator(".hist-score b").textContent()).trim() === "88", "and the other device shows the corrected score");

// ---- Edit a round played in GS2: date here, scores on its own card ----
await openHist(A.pg);
await card(A.pg, "Oak Bend").locator('button[title="Edit round"]').click();
const sheet = A.pg.locator('[data-testid="hist-edit"]'); await sheet.waitFor({ timeout: 6000 });
ok((await sheet.locator('input[type="date"]').inputValue()) === "2026-07-18" && (await sheet.getByRole("button", { name: /Edit scores, putts and fairways/ }).count()) === 1, "a round played in GS2: the date is corrected here; scores open on the round's own card");
ok((await sheet.locator('button[aria-label="Close"], .m9-x, button[aria-label*="lose"]').count()) >= 1, "the edit sheet has a close (X)");
await sheet.locator('input[type="date"]').fill("2026-07-19"); await A.pg.screenshot({ path: join(SHOTS12, "history_edit_date_390.png") });
await sheet.getByRole("button", { name: "Save date" }).click(); await A.pg.waitForTimeout(400);
ok(/Jul\s*19/.test(await card(A.pg, "Oak Bend").locator(".hist-date").textContent()), "the corrected date shows on the round");
ok((await until(async () => { const r = ((await me()).rounds || []).find((x) => x.code === "OAKB"); return r && r.playedAt === day("2026-07-19"); })), "and reaches the account");
// a device that never saw the correction rebuilds the record (as the live-round writer does): the date stays corrected
const stale = await B.pg.evaluate(async () => { const a = JSON.parse(localStorage.getItem("gs:account")); const r = JSON.parse(localStorage.getItem("gs:rounds")).find((x) => x.code === "OAKB"); const { playedAt, ...rest } = r; await fetch("/api/account/round", { method: "PUT", headers: { "content-type": "application/json", "x-account-id": a.id, "x-account-secret": a.secret }, body: JSON.stringify({ ...rest, savedAt: Date.now() + 9000 }) }); return true; });
ok(stale && ((await me()).rounds || []).find((x) => x.code === "OAKB").playedAt === day("2026-07-19"), "a later snapshot from a device that never saw the correction does not undo it");

// ---- desktop: list + review, with the same actions ----
const C = await device(1280, 900, false); await openHist(C.pg);
await card(C.pg, "Pine Hollow").locator(".hist-open").click(); await C.pg.locator(".hist-aside .rd-title").waitFor({ timeout: 6000 });
ok((await C.pg.locator(".hist-aside").getByRole("button", { name: "Edit round" }).count()) === 1 && (await C.pg.locator(".hist-aside").getByRole("button", { name: "Delete round" }).count()) === 1, "1280: the review offers Edit round and Delete round");
ok(await noOverflow(C.pg), "1280: no horizontal overflow");
await C.pg.screenshot({ path: join(SHOTS12, "history_review_1280.png") });
for (const [n, d] of [["A", A], ["B", B], ["C", C]]) ok(!d.errs.length, `device ${n}: no page errors (${d.errs.slice(0, 2).join(" | ")})`);
await browser.close(); server.close(); await mf.dispose();
console.log(`P12 history edit / delete (running app): ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
