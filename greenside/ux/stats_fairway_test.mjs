// WS-H — Stats fairway experience + History contrast on the REAL running app (built dist + worker bundle).
//   npx vite build && npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node ux/stats_fairway_test.mjs            (SHOTS=1 also writes docs/review/stats/*.png)
// Seeds a guest device history that mixes every source (everyday, the SAME everyday round league-linked by its
// authoritative server copy, import, tournament, scramble team round, provisional outing, test-env, an old
// round) and asserts the owner experience: fairway hit / left / right / missed-direction-unknown with par-4/5
// recorded denominators, par 3s excluded, "not recorded" never counted as a miss, team-ball never counted,
// one record per played round in Stats, History AND the handicap estimate, working filters with n= counts,
// and readable (>= 4.5:1) History titles in all three appearances.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { evidenceDir } from "./evidence_dir.mjs";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import { blockProductionAll } from "./p12_netguard.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = process.env.SHOTS && process.env.SHOTS !== "0" /* SHOTS=0 means none: it used to be taken as a folder named "0" */ ? (process.env.SHOTS === "1" ? evidenceDir(ROOT, "stats") : process.env.SHOTS) : null; // STATS-CI: SHOTS=<dir> writes elsewhere if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, "http://x"); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://localhost${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

// ---- seeded history -------------------------------------------------------------------------------
const DAY = 86400000, now = Date.now();
const PARS = [4, 4, 3, 5, 4, 3, 4, 5, 4];               // 9 holes: 7 par-4/5 + 2 par-3
const course = PARS.map((par, i) => ({ num: i + 1, par }));
const sc = (arr) => Object.fromEntries(arr.map((v, i) => [i + 1, v]));
// Everyday round @ Wanaki: par-4/5 fairways → hit, hit, [par3 marked hit — must be ignored], left, right,
// [par3], miss-direction-unknown (fir:false, no fwMiss), NOT RECORDED, hit.  → opps 6: hit 3, L 1, R 1, ?1; unrec 1.
const evStats = { 1: { fir: true, putts: 2 }, 2: { fir: true, putts: 2 }, 3: { fir: true, putts: 2 }, 4: { fir: false, fwMiss: "L", putts: 2 },
  5: { fir: false, fwMiss: "R", putts: 1 }, 6: { putts: 2 }, 7: { fir: false, putts: 3 }, 8: { putts: 2 }, 9: { fir: true, putts: 2 } };
const evScores = sc([4, 5, 3, 5, 4, 3, 6, 5, 4]);
const everydayLocal = { code: "R_EVERY", me: "p1", courseName: "Wanaki Golf Course", courseWhere: "Menomonee Falls, WI", name: "Wanaki Golf Course", course, scores: { p1: evScores }, stats: { p1: evStats },
  source: "casual", env: "prod", eventId: "-", endedAt: now - 5 * DAY, savedAt: now - 5 * DAY };
// The SAME played round, league-linked: the authoritative server copy (rev + finalized lifecycle + league association).
const everydayLeague = { ...everydayLocal, source: "league", eventId: "LG1", associations: ["LG1"], rev: now - 4 * DAY, lifecycle: "finalized" };
// Import @ Blackwolf: opps 7 (hit 2, left 3, right 2), par 3s carry stray fir (ignored).
const impStats = { 1: { fir: true }, 2: { fir: false, fwMiss: "L" }, 3: { fir: false }, 4: { fir: false, fwMiss: "L" }, 5: { fir: false, fwMiss: "R" },
  6: { fir: false, fwMiss: "L" }, 7: { fir: true }, 8: { fir: false, fwMiss: "R" }, 9: { fir: false, fwMiss: "L" } };
const imported = { code: "R_IMPORT", me: "p1", courseName: "Blackwolf Run", name: "Blackwolf Run", course, scores: { p1: sc([5, 5, 4, 6, 5, 3, 5, 6, 5]) }, stats: { p1: impStats },
  source: "import", teamMode: "individual", env: "prod", eventId: "-", imported: true, endedAt: now - 20 * DAY, savedAt: now - 20 * DAY };
// Fix the import's par-4/5 tally: holes 1,2,4,5,7,8,9 → hit(1), L(2), L(4), R(5), hit(7), R(8), L(9) = hit 2, L 3, R 2.
// Tournament (official) @ Cedar Ridge: opps 7, all hit except one recorded miss (unknown side).
const tStats = { 1: { fir: true }, 2: { fir: true }, 4: { fir: true }, 5: { fir: true }, 7: { fir: false }, 8: { fir: true }, 9: { fir: true } };
const tour = { code: "R_TOUR", me: "p1", courseName: "Cedar Ridge Golf Club", name: "Riverside Club Championship", tournament: { name: "Riverside Club Championship", rounds: 1, round: 1 },
  course, scores: { p1: sc([4, 4, 3, 5, 4, 3, 5, 5, 4]) }, stats: { p1: tStats }, source: "tournament", env: "prod", eventId: "T1", rev: now - 2 * DAY, lifecycle: "finalized", endedAt: now - 2 * DAY };
// Old everyday round (200 days ago) @ Wanaki: opps 2 (hit 1, right 1).
const old = { code: "R_OLD", me: "p1", courseName: "Wanaki Golf Course", courseWhere: "Menomonee Falls, WI", name: "Wanaki Golf Course", course, scores: { p1: sc([5, 5, 4, 6, 5, 4, 5, 6, 5]) },
  stats: { p1: { 1: { fir: true }, 2: { fir: false, fwMiss: "R" } } }, source: "casual", env: "prod", eventId: "-", endedAt: now - 200 * DAY, savedAt: now - 200 * DAY };
// NEVER counted: scramble team ball (all fairways hit), provisional managed copy, test-env round.
const allHit = Object.fromEntries(PARS.map((_, i) => [i + 1, { fir: true }]));
const scramble = { code: "R_SCRAM", me: "p1", courseName: "Wanaki Golf Course", name: "Wanaki scramble", course, scores: { p1: sc([3, 3, 2, 4, 3, 2, 3, 4, 3]) }, stats: { p1: allHit },
  source: "casual", teamMode: "scramble", env: "prod", eventId: "-", endedAt: now - 3 * DAY, savedAt: now - 3 * DAY };
const prov = { ...scramble, code: "R_PROV", teamMode: null, source: "outing", provisional: true, name: "Outing copy" };
const testEnv = { ...scramble, code: "R_TEST", teamMode: null, env: "test", name: "Test env round" };
const ROUNDS = [everydayLocal, imported, tour, old, scramble, prov, testEnv, everydayLeague];

// Expected (all time, eligible): everyday(league copy wins, one record) + import + tour + old = 4 rounds.
const EXP = { hit: 3 + 2 + 6 + 1, left: 1 + 3 + 0 + 0, right: 1 + 2 + 0 + 1, miss: 1 + 0 + 1 + 0 };
EXP.opps = EXP.hit + EXP.left + EXP.right + EXP.miss;

const browser = await blockProductionAll(await chromium.launch()); // the production site is never contacted from a test
async function open(hash, { w = 390, h = 844, appearance = "coastal" } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline/, (r) => r.abort());
  await ctx.addInitScript(([rs, a]) => { try { if (!sessionStorage.getItem("seeded")) { localStorage.setItem("gs:rounds", JSON.stringify(rs)); sessionStorage.setItem("seeded", "1"); }
    if (a === "coastal") localStorage.removeItem("gs:appearance"); else localStorage.setItem("gs:appearance", a); } catch {} }, [ROUNDS, appearance]);
  const pg = await ctx.newPage();
  const errs = []; pg.on("pageerror", (e) => errs.push(String(e)));
  await pg.goto(base + "/" + hash, { waitUntil: "load" }); await pg.waitForTimeout(1300);
  return { ctx, pg, errs };
}
const txt = async (pg, sel) => ((await pg.locator(sel).first().textContent().catch(() => "")) || "").replace(/\s+/g, " ").trim();
const row = async (pg, k) => { const c = await txt(pg, `.st-fw-row.fwr-${k} .st-fw-c`); return c === "" ? NaN : Number(c); };

// ---- 1. Stats: fairway experience ---------------------------------------------------------------
{
  const { ctx, pg, errs } = await open("#/stats");
  ok(await pg.locator(".st-fw").count() === 1, "Stats renders the Off the tee (fairway) section");
  ok(await row(pg, "hit") === EXP.hit, `fairways hit = ${EXP.hit} (got ${await row(pg, "hit")}) — par-3 'hit' marks and the scramble's team ball are not counted`);
  ok(await row(pg, "left") === EXP.left, `missed left = ${EXP.left} (got ${await row(pg, "left")})`);
  ok(await row(pg, "right") === EXP.right, `missed right = ${EXP.right} (got ${await row(pg, "right")})`);
  ok(await row(pg, "miss") === EXP.miss, `missed, side not recorded = ${EXP.miss} (got ${await row(pg, "miss")}) — fir:false without fwMiss is a RECORDED miss`);
  const head = await txt(pg, ".st-fw-head");
  ok(head.includes(`${EXP.hit} of ${EXP.opps}`) && head.includes(`${Math.round(EXP.hit / EXP.opps * 100)}%`), `headline = ${Math.round(EXP.hit / EXP.opps * 100)}% (${EXP.hit} of ${EXP.opps}) — got "${head}"`);
  const n = await txt(pg, ".st-fw-n");
  ok(n.includes(`Based on ${EXP.opps} tee shots on par 4s and 5s`), `sample count ${EXP.opps} tee shots shown (got "${n}")`);
  // STATS9: owner wording — unrecorded results read "Not tracked: N" (was "N not recorded (not counted)").
  ok(/Not tracked: 6\b/.test(n), `scored par 4/5 holes with no fairway result (1 everyday + 5 old) are reported as NOT RECORDED, never as misses (got "${n}")`);
  ok(/par 3s excluded/.test(n), "par 3s are explicitly excluded");
  // [CLEAN8] corrected: the fairway note no longer repeats the round count ("across 4 rounds"); the page shows it once, in the
  // sample line below (which still proves the league-linked everyday round is counted ONCE: 4 rounds, not 5).
  ok(!/\bround/.test(n), "fairway note does not repeat the round count (shown once, in the sample line)");
  const sample = await txt(pg, ".st-sample");
  ok(/^4 rounds/.test(sample) && /36 holes/.test(sample), `top sample line n=4 rounds · 36 holes (got "${sample}")`);
  ok(/team and scramble rounds/.test(sample), "the sample line says team/scramble rounds are participation only");
  const strip = await pg.locator(".st-fw-strip").getAttribute("aria-label");
  ok(strip && /Hit \d+%/.test(strip) && /Missed left/.test(strip), "the fairway strip has a text alternative");
  // STATS-CI — spatial Left · Hit · Right, one stated denominator, most-common-miss threshold.
  const order = await pg.locator(".st-fw-lhr .st-fw-row").evaluateAll((els) => els.map((e) => [...e.classList].find((c) => c.startsWith("fwr-"))));
  ok(order.join() === "fwr-left,fwr-hit,fwr-right", `STATS-CI: result cards in spatial order left, hit, right (got ${order.join()})`);
  ok(await pg.locator(".st-fw-unk.fwr-miss").count() === 1, "STATS-CI: 'Missed, side unknown' is its own row, distinct from not recorded");
  // STATS9: the long denominator sentence moved into the methodology sheet (fewer paragraphs); the line still states it.
  ok(n.includes(`Based on ${EXP.opps} tee shots on par 4s and 5s with a result`), "STATS-CI: the shared denominator is stated");
  const pcts = (await pg.locator(".st-fw-row .st-fw-p").allTextContents()).map((t) => parseInt(t, 10));
  ok(pcts.length === 4 && Math.abs(pcts.reduce((a, b) => a + b, 0) - 100) <= 2, `STATS-CI: the four percentages share one denominator (sum ${pcts.reduce((a, b) => a + b, 0)})`);
  const tend = await txt(pg, ".st-fw-tend");
  ok(/No single miss side/.test(tend) && /4 left and 4 right/.test(tend), `STATS-CI: 8 misses with a side, 4/4 → no single side named (got "${tend}")`);
  // Handicap estimate sees the same 4 rounds (one per played round — no duplicate contribution).
  const hc = await txt(pg, ".st-hcp-l span");
  ok(/of your last 4 eligible/.test(hc), `handicap estimate built from 4 eligible rounds, not 5 (got "${hc}")`);

  // Filters: format = Tournament → only the tournament round.
  await pg.getByLabel("Format").selectOption("tournament"); await pg.waitForTimeout(200);
  ok(await row(pg, "hit") === 6 && await row(pg, "miss") === 1 && await row(pg, "left") === 0, "Format=Tournament narrows fairways to the tournament round (6 hit, 1 side-unknown)");
  ok(/^1 round\b/.test(await txt(pg, ".st-sample")), "sample line reads n=1 round under the tournament filter");
  ok(/Most common miss appears once 5 misses have a direction \(0 so far\)/.test(  /* STATS9 wording */await txt(pg, ".st-fw-tend")), `STATS-CI: below the threshold the most common miss is withheld and the threshold is stated (got "${await txt(pg, ".st-fw-tend")}")`);
  ok(/of your last 4 eligible/.test(await txt(pg, ".st-hcp-l span")), "the handicap estimate is NOT filtered");
  // Format = League → the league-linked everyday round (its authoritative copy).
  await pg.getByLabel("Format").selectOption("league"); await pg.waitForTimeout(200);
  ok(await row(pg, "hit") === 3 && await row(pg, "left") === 1 && await row(pg, "right") === 1 && await row(pg, "miss") === 1, "Format=League shows the league-linked everyday round exactly once");
  // Date range: last 30 days excludes the 200-day-old round.
  await pg.getByLabel("Format").selectOption("all"); await pg.getByLabel("Dates").selectOption("30"); await pg.waitForTimeout(200);
  ok(await row(pg, "hit") === EXP.hit - 1 && await row(pg, "right") === EXP.right - 1, "Dates=Last 30 days drops the old round");
  ok(/^3 rounds/.test(await txt(pg, ".st-sample")), "n=3 rounds within 30 days");
  // Course filter combined.
  await pg.getByLabel("Dates").selectOption("all"); await pg.getByLabel("Course").selectOption("Wanaki Golf Course"); await pg.waitForTimeout(200);
  ok(await row(pg, "hit") === 4 && /^2 rounds/.test(await txt(pg, ".st-sample")), "Course=Wanaki → 2 rounds (everyday + old), scramble at Wanaki never counted");
  const opts = await pg.locator("select").nth(2).locator("option").allTextContents();
  ok(!opts.includes("Test env round") && opts.length === 4, `course options come only from eligible rounds (${opts.join(" | ")})`);
  // A filter with no match offers a way back.
  await pg.getByLabel("Course").selectOption("Blackwolf Run"); await pg.getByLabel("Format").selectOption("tournament"); await pg.waitForTimeout(200);
  ok(await pg.locator(".st-nomatch").isVisible(), "no-match state is shown (never a misleading empty history)");
  await pg.locator(".st-clear").click(); await pg.waitForTimeout(200);
  ok(await row(pg, "hit") === EXP.hit, "Show all rounds clears the filters");
  // Layout: the four fairway result cards never overflow their section (mobile and desktop).
  for (const w of [320, 375, 390, 1280]) {
    await pg.setViewportSize({ width: w, height: 900 }); await pg.waitForTimeout(250);
    const bad = await pg.evaluate(() => { const sec = document.querySelector(".st-fw").getBoundingClientRect();
      return [...document.querySelectorAll(".st-fw-row")].filter((r) => { const b = r.getBoundingClientRect(); return b.right > sec.right + 1 || b.left < sec.left - 1 || r.scrollWidth > r.clientWidth + 1; }).length; });
    ok(bad === 0, `${w}px: fairway result cards fit inside the section (${bad} overflowing)`);
  }
  ok(errs.length === 0, "no page errors on Stats: " + errs.join("; ").slice(0, 200));
  await ctx.close();
}

// ---- 2. History: one card per played round; titles readable in every appearance ------------------
const lum = `(c)=>{const m=c.match(/[\\d.]+/g).map(Number);const f=(v)=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)};return 0.2126*f(m[0])+0.7152*f(m[1])+0.0722*f(m[2])}`;
for (const appearance of ["coastal", "apex", "lowpower"]) {
  const { ctx, pg } = await open("#/history", { appearance });
  const cards = await pg.locator(".hist-card").count();
  if (appearance === "coastal") {
    ok(cards === 6, `History lists 6 records (everyday/league ONCE, import, tournament, old, scramble + provisional participation) — got ${cards}`);
    ok(await pg.locator(".hist-badge.t-league").count() === 1 && await pg.locator(".hist-card", { hasText: "Casual" }).filter({ hasText: "Wanaki" }).count() === 2, "the league-linked everyday round appears ONCE (as its league record), never also as a casual duplicate");
    ok(await pg.locator(".hist-badge.t-import", { hasText: "Imported" }).count() === 1 && await pg.locator(".hist-chip", { hasText: "Imported" }).count() === 1, "an imported round is labelled Imported (not Casual) and has its own History filter");
  }
  const ratios = await pg.evaluate((lumSrc) => {
    const L = eval(lumSrc); const out = [];
    for (const sel of [".hist-name", ".hist-score b", ".hist-meta", ".hist-badge"]) {
      for (const el of document.querySelectorAll(sel)) {
        let bgEl = el, bg = "rgba(0, 0, 0, 0)";
        while (bgEl && (bg === "rgba(0, 0, 0, 0)" || bg === "transparent")) { bg = getComputedStyle(bgEl).backgroundColor; bgEl = bgEl.parentElement; }
        const fg = getComputedStyle(el).color; const a = L(fg), b = L(bg);
        out.push({ sel, r: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) });
      }
    }
    return out;
  }, lum);
  const minBy = (s) => Math.min(...ratios.filter((x) => x.sel === s).map((x) => x.r));
  ok(minBy(".hist-name") >= 4.5, `${appearance}: History titles (incl. tournament) contrast >= 4.5:1 (min ${minBy(".hist-name").toFixed(2)})`);
  ok(minBy(".hist-score b") >= 4.5, `${appearance}: History scores contrast >= 4.5:1 (min ${minBy(".hist-score b").toFixed(2)})`);
  ok(minBy(".hist-meta") >= 4.5, `${appearance}: History meta text contrast >= 4.5:1 (min ${minBy(".hist-meta").toFixed(2)})`);
  if (SHOTS) {
    await pg.screenshot({ path: join(SHOTS, `history_390_${appearance}.png`), fullPage: true });
    const st = await open("#/stats", { appearance });
    await st.pg.screenshot({ path: join(SHOTS, `stats_390_${appearance}.png`), fullPage: true });
    await st.pg.locator(".st-fw").screenshot({ path: join(SHOTS, `stats_fairway_390_${appearance}.png`) });
    await st.ctx.close();
    const narrow = await open("#/stats", { appearance, w: 320, h: 700 });   // STATS-CI: narrowest phone
    await narrow.pg.locator(".st-fw").screenshot({ path: join(SHOTS, `stats_fairway_320_${appearance}.png`) });
    await narrow.ctx.close();
    for (const hash of ["#/stats", "#/history"]) {
      const d = await open(hash, { appearance, w: 1280, h: 900 });
      await d.pg.screenshot({ path: join(SHOTS, `${hash.slice(2)}_1280_${appearance}.png`), fullPage: true });
      await d.ctx.close();
    }
  }
  await ctx.close();
}

// ---- 3. Stats: fairway section degrades honestly when nothing was recorded ----------------------
{
  const bare = { ...old, code: "R_BARE", stats: {}, endedAt: now - DAY, savedAt: now - DAY };
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript((rs) => { localStorage.setItem("gs:rounds", JSON.stringify(rs)); }, [bare]);
  const pg = await ctx.newPage(); await pg.goto(base + "/#/stats", { waitUntil: "load" }); await pg.waitForTimeout(1200);
  const none = await txt(pg, ".st-fw-none");
  // STATS9: owner wording "Not tracked" replaces "scored without one (not counted)".
  ok(/No fairway results yet/.test(none) && /not tracked on 7 par 4\/5 holes/.test(none), `no-data state distinguishes unknown from a miss (got "${none}")`);
  ok(await pg.locator(".st-fw-row").count() === 0, "no 0% fairway rows are fabricated when nothing was recorded");
  await ctx.close();
}

// ---- 4. STATS-CI premium audit: every Stats control is a >= 44 px tap target (signed in, 390 and 320) ----------
{
  const su = await (await mf.dispatchFetch("http://localhost/api/account/signup", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.77" }, body: JSON.stringify({ username: "statsci_tap", password: "secret123", name: "Tap Tester" }) })).json();
  for (const w of [390, 320]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: 844 } });
    await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline/, (r) => r.abort());
    await ctx.addInitScript(([rs, a]) => { if (sessionStorage.getItem("s")) return; sessionStorage.setItem("s", "1"); localStorage.setItem("gs:rounds", JSON.stringify(rs)); localStorage.setItem("gs:account", JSON.stringify(a)); }, [ROUNDS, { id: su.accountId, secret: su.secret, name: "Tap Tester", username: "statsci_tap" }]);
    const pg = await ctx.newPage(); await pg.goto(base + "/#/stats", { waitUntil: "load" }); await pg.waitForTimeout(1500);
    const small = async () => pg.evaluate(() => [...document.querySelectorAll(".panel button, .panel select, .panel input")].filter((e) => e.offsetParent).map((e) => ({ t: (e.textContent || e.getAttribute("aria-label") || e.tagName).trim().slice(0, 30), h: Math.round(e.getBoundingClientRect().height) })).filter((x) => x.h < 44));
    ok(await pg.locator(".st-seed-btn").count() === 1, `${w}: signed in — the "Enter your index" control is shown`);
    let bad = await small();
    ok(bad.length === 0, `${w}: every Stats control is at least 44 px tall (${JSON.stringify(bad)})`);
    await pg.locator(".st-seed-btn").click(); await pg.waitForTimeout(200);
    bad = await small();
    ok(bad.length === 0 && await pg.locator(".st-seed-in").count() === 1, `${w}: index editor input / Save / Cancel are at least 44 px tall (${JSON.stringify(bad)})`);
    ok(await pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${w}: Stats — no horizontal overflow with the editor open`);
    if (SHOTS && w === 390) await pg.screenshot({ path: join(SHOTS, "stats_signed_in_editor_390_signature.png"), fullPage: false });
    await ctx.close();
  }
}

console.log(`\nWS-H stats fairway (running app): ${PASS} passed, ${FAIL} failed`);
await browser.close(); server.close(); await mf.dispose();
process.exit(FAIL ? 1 : 0);
