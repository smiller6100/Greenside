// Package A UX evidence (A-08): the unified personal history and its OFFLINE scorecard, the handicap
// Stats screen (GSS estimate + entered-index seed), the explicit guest-round migration prompt with
// per-round selection, and account-switch ISOLATION (account B sees none of account A's rounds). Mobile
// + desktop. Boots the real built app; saves to ux/shots/pa_*.png.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = 8821, DO = (c) => ({ className: c, useSQLite: true });
mkdirSync(join(ROOT, "ux/shots"), { recursive: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" }, durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return {}; } };
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
const mkAcct = async (n) => { const d = await J(await mf.dispatchFetch(base + "/api/account/create", { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret, name: n }; };

// --- a realistic 9-hole snapshot (two golfers; "me" = p1) ---
const COURSE = [ { num: 1, par: 4 }, { num: 2, par: 3 }, { num: 3, par: 5 }, { num: 4, par: 4 }, { num: 5, par: 4 }, { num: 6, par: 3 }, { num: 7, par: 5 }, { num: 8, par: 4 }, { num: 9, par: 4 } ];
const mkSnap = (code, name, courseName, savedAt, g1, finished, extra = {}) => ({
  code, name, courseName, savedAt, endedAt: finished ? savedAt : undefined, me: "p1",
  course: COURSE, players: [{ id: "p1", name: "You", hcp: 12 }, { id: "p2", name: "Pat Lee", hcp: 8 }],
  scores: { p1: Object.fromEntries(COURSE.map((h, i) => [h.num, finished || i < 6 ? g1[i] : undefined].slice(0, 2)).filter((x) => x[1] != null)),
            p2: Object.fromEntries(COURSE.map((h) => [h.num, h.par])) },
  stats: { p1: Object.fromEntries(COURSE.map((h) => [h.num, { fir: h.par >= 4, putts: 2 }])) },
  formats: { net: true }, handicapMode: "net", source: "casual", env: "prod", ...extra,
});
// Account A: three finished casual rounds + one in-progress; tagged to A.
const A = await mkAcct("Sam");
const rA = [
  mkSnap("PA01", "Saturday at Pinecrest", "Pinecrest GC", Date.now() - 6 * 864e5, [4, 3, 6, 5, 4, 3, 5, 4, 5], true, { acct: A.id }),
  mkSnap("PA02", "Front nine", "Lakeview Links", Date.now() - 3 * 864e5, [5, 4, 5, 4, 4, 2, 6, 5, 4], true, { acct: A.id }),
  mkSnap("PA03", "Quick nine", "Pinecrest GC", Date.now() - 1 * 864e5, [4, 3, 5, 4, 5, 3, 5, 4, 4], true, { acct: A.id }),
  mkSnap("PA04", "Today (in progress)", "Pinecrest GC", Date.now(), [4, 4, 5, 4, 4, 3, 0, 0, 0], false, { acct: A.id }),
];
for (const s of rA) await J(await mf.dispatchFetch(base + "/api/account/round", { method: "PUT", headers: { ...auth(A), "content-type": "application/json" }, body: JSON.stringify(s) }));
await J(await mf.dispatchFetch(base + "/api/account/hcp", { method: "PUT", headers: { ...auth(A), "content-type": "application/json" }, body: JSON.stringify({ index: 12.4 }) }));
const B = await mkAcct("Taylor");   // a different account on the same device — must see none of A's rounds

const browser = await chromium.launch();
const shoot = async (file, hashOrFn, { acct = A, rounds = rA, w = 390, h = 844, after } = {}) => {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|tile\./, (r) => r.abort());
  await ctx.addInitScript(([a, rs]) => { localStorage.setItem("gs:account", JSON.stringify(a)); if (rs) localStorage.setItem("gs:rounds", JSON.stringify(rs)); }, [acct, rounds]);
  const pg = await ctx.newPage();
  const hash = typeof hashOrFn === "string" ? hashOrFn : "";
  await pg.goto(`${base}/${hash}`, { waitUntil: "domcontentloaded", timeout: 20000 });
  await pg.waitForTimeout(1200);
  if (after) await after(pg);
  await pg.waitForTimeout(500);
  await pg.screenshot({ path: join(ROOT, "ux/shots", file), fullPage: typeof hashOrFn !== "string" });
  await ctx.close();
};

// 1. History list (A-01) — mobile + desktop
await shoot("pa_history_mobile.png", "#/history");
await shoot("pa_history_desktop.png", "#/history", { w: 1280, h: 900 });
// 2. Offline snapshot scorecard (A-01) — open the first finished round
const openFirstRow = async (pg) => { await pg.locator(".hist-main").first().click().catch(() => {}); await pg.waitForTimeout(600); };
await shoot("pa_snapshot_mobile.png", "#/history", { after: openFirstRow });
await shoot("pa_snapshot_desktop.png", "#/history", { w: 1280, h: 900, after: openFirstRow });
// 3. In-progress round -> Resume (A-01 active-vs-review) — open the in-progress row (last)
const openInProgress = async (pg) => { await pg.locator(".hist-main").last().click().catch(() => {}); await pg.waitForTimeout(600); };
await shoot("pa_inprogress_mobile.png", "#/history", { after: openInProgress });
// 4. Stats — GSS estimate + entered-index seed (A-06/A-07)
await shoot("pa_stats_mobile.png", "#/stats");
await shoot("pa_stats_desktop.png", "#/stats", { w: 1280, h: 900 });
// 5. Migration prompt with per-round SELECTION (A-05) — signed in, with untagged guest rounds present
const guestRounds = [ mkSnap("GX1", "Range round", "Municipal 9", Date.now() - 2 * 864e5, [5, 4, 6, 5, 5, 3, 6, 5, 5], true), mkSnap("GX2", "With the kids", "Par-3 Course", Date.now() - 4 * 864e5, [3, 3, 4, 3, 3, 3, 4, 3, 3], true) ];
await shoot("pa_migration_mobile.png", "#/profile", { rounds: guestRounds });
// 6. Account-switch ISOLATION (A-02) — account B on the same device shows NONE of A's rounds
await shoot("pa_isolation_B_mobile.png", "#/history", { acct: B, rounds: rA.map((r) => ({ ...r })) });

await browser.close();
await new Promise((r) => server.close(r));
await mf.dispose();
console.log("Package A shots -> ux/shots/pa_*.png");
