// GAP-4a — the GS2 Test Golf Club's competitions in the RUNNING app (built SPA + real worker in miniflare, HTTP and
// WebSocket). Two journeys, driven through the screens:
//   TESTER   the platform owner opens the test club from Course Management, and creates a tournament, an outing, a
//            league and a Ryder Cup there through the app's own create screens. A second tester (a member of the
//            test club) then opens / joins each of the four with nothing but its code.
//   NOT A TESTER   an ordinary signed-in golfer, and a visitor who is not signed in, follow the same four codes and
//            are told, calmly and on screen, that the event belongs to the test club. No name, golfer or score of
//            the test event reaches their screen or their browser.
// Production is never contacted (ux/p12_netguard.mjs). Screenshots: docs/review/p12/final/gap4a_*.png
// Run: npx vite build && npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node ux/gap4_sandbox_app_test.mjs
import { join } from "node:path";
import { startApp, chromium, shotDir, until, T, text, noHScroll, settledBox } from "./gap4_harness.mjs";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const SHOTS = shotDir(), SHOT = process.env.SHOTS !== "0";
const shot = async (pg, name) => { if (SHOT) await pg.screenshot({ path: join(SHOTS, name), fullPage: false }); };
const app = await startApp(await freePort(process.env.GAP4S_PORT));
const OWNER = await app.signup("g4owner", "Sam"); await app.makeOwner(OWNER);
const TESTER = await app.signup("g4tester", "Tess"), GOLFER = await app.signup("g4golfer", "Gail");
const browser = await chromium.launch();
const NAMES = { tour: "Zqx Sandbox Medal", outing: "Zqx Sandbox Scramble", league: "Zqx Sandbox League", cup: "Zqx Sandbox Cup" };
const fresh = async (pg, hash) => { await pg.goto(app.base + "/" + hash); await pg.reload(); }; // a cold open of that address
const C = {}; // the four codes, read from the app's own address bar after each create
const allCtx = [];
const device = async (acc, w = 390, h = 844, opts = {}) => { const ctx = await app.newCtx(browser, w, h, { acc, ...opts }); allCtx.push(ctx); const pg = await ctx.newPage(); return { ctx, pg }; };
// every API response body a page receives, so "nothing of the test event reached this browser" is checked on the wire too
const wire = (pg) => { const seen = []; pg.on("response", async (r) => { if (!/\/api\//.test(r.url())) return; try { seen.push(r.url().replace(/^https?:\/\/[^/]+/, "") + " " + r.status() + " " + (await r.text()).slice(0, 4000)); } catch { /* */ } }); pg.on("websocket", (ws) => ws.on("framereceived", (f) => seen.push("ws " + String(f.payload).slice(0, 4000)))); return seen; };

try {
  // ================================================================ TESTER: create the four in the test club
  const O = await device(OWNER);
  await O.pg.goto(app.base + "/#/org");
  await O.pg.getByRole("button", { name: "Set up / open the test club" }).click();
  await O.pg.waitForSelector(".cm-hero");
  ok(/GS2 Test Golf Club/.test(await O.pg.locator(".cm-hero").innerText()) && await O.pg.locator(T("cm-testclub")).isVisible(), "tester: Course Management opens the GS2 Test Golf Club, marked Test Club");
  // the second tester is a member of the test club (invited the ordinary way; the invite is not what is under test)
  { const inv = await app.api("/api/org/gss-test-club/invite", OWNER, { role: "proshop" }); const acc = await app.api("/api/org/gss-test-club/accept", TESTER, { code: inv.code });
    ok(inv.ok === true && acc.ok === true, `setup: a second account is a member of the test club (${inv.status}/${acc.status})`); }

  // ---- tournament
  await O.pg.locator(".cm-botnav button", { hasText: "Events" }).click(); await O.pg.waitForSelector(".cc-switch"); await O.pg.locator(".cc-switch button", { hasText: "Tournaments" }).click();
  await O.pg.getByRole("link", { name: /New tournament/ }).click(); await O.pg.waitForSelector(".tn-setup");
  await O.pg.getByLabel("Tournament name").fill(NAMES.tour);
  await O.pg.getByRole("button", { name: /Choose course/ }).click();
  await O.pg.locator(".cp-sheet input").fill("GS2 Test");
  await O.pg.locator(".cp-sheet .ag-row", { hasText: "GS2 Test Golf Club" }).click();
  await O.pg.locator(".cp-sheet .ag-done").click();
  await O.pg.getByRole("button", { name: "Publish and open registration" }).click();
  await O.pg.waitForURL(/#\/t\/[A-Z0-9]+/); C.tour = O.pg.url().split("#/t/")[1].split("?")[0];
  await O.pg.waitForSelector(".tn-hero .cx-title");
  { const t = await text(O.pg); ok(t.includes(NAMES.tour) && /SANDBOX/i.test(t) && /Registration open/.test(t) && /GS2 Test Golf Club/.test(t), `tester: the tournament is created at the test course and opens, marked Sandbox (${C.tour})`); }
  await shot(O.pg, "gap4a_tester_tournament_390.png");

  // ---- outing (the outing builder inside Course Management)
  await O.pg.goto(app.base + "/#/org/outings"); await O.pg.locator(".cm-btn", { hasText: "Create outing" }).first().click();
  await O.pg.waitForSelector(".inav-builder"); await O.pg.locator(".inav-embed .field", { hasText: "Outing name" }).locator("input").fill(NAMES.outing);
  await O.pg.locator(".inav-embed .searchbox input").fill("GS2 Test");
  await O.pg.locator(".inav-embed .hitlist .hit", { hasText: "GS2 Test Golf Club" }).click();
  await O.pg.locator(".inav-embed .picked", { hasText: "GS2 Test Golf Club" }).waitFor();
  await O.pg.locator(".inav-embed button", { hasText: "Create outing" }).click();
  const outingCode = await until(async () => { const d = await app.api("/api/org/gss-test-club/get", OWNER); const e = (d.events || []).find((x) => x.name === NAMES.outing); return e ? e.code : null; }, 10000);
  C.outing = outingCode;
  ok(!!C.outing, `tester: the outing is created from the builder and is listed among the test club's events (${C.outing})`);
  await until(async () => (await text(O.pg)).includes(NAMES.outing), 10000);
  ok((await text(O.pg)).includes(NAMES.outing) && new RegExp("#/org/outing/gss-test-club/" + C.outing).test(O.pg.url()), `tester: the new outing opens in its Course Management detail (${O.pg.url().split("#")[1]})`);
  // P13 — the same invitation sheet as every other event, from the outing's own page
  { await O.pg.locator(T("od-invite")).click(); const sh = O.pg.locator(T("invite-any")); await sh.locator(".ci-sms").waitFor(); const u = decodeURIComponent(await sh.locator(".ci-sms").getAttribute("href")).match(/https?:\/\/\S+$/)[0];
    const iv = await app.api("/api/invite/" + u.slice(-12)); ok(/#\/i\/[A-Z0-9]{12}$/.test(u) && iv.ok === true && iv.to === "#/join/" + C.outing && !/secret|key|org/i.test(JSON.stringify(iv)), `tester: an outing's invitation opens its sign-up page and nothing else (${JSON.stringify(iv).slice(0, 160)})`);
    await sh.getByRole("button", { name: "Close", exact: true }).click(); await sh.waitFor({ state: "detached" }); }
  if (process.env.G4_DEBUG) console.log("  after outing:", O.pg.url(), (await text(O.pg)).slice(0, 500));
  await shot(O.pg, "gap4a_tester_outing_390.png");

  // ---- league
  await fresh(O.pg, "#/org"); await O.pg.waitForSelector(".cm-hero");
  await O.pg.locator(".cm-botnav button", { hasText: "Events" }).click(); await O.pg.waitForSelector(".cc-switch");
  await O.pg.locator(".cc-switch button", { hasText: "Leagues" }).click();
  await O.pg.getByRole("button", { name: "New league" }).click();
  await O.pg.getByPlaceholder(/Tuesday Men/).fill(NAMES.league);
  await O.pg.getByRole("button", { name: "Create and set up" }).click();
  await O.pg.waitForURL(/#\/leagues\/[A-Z0-9]+/); C.league = O.pg.url().split("#/leagues/")[1].split("?")[0];
  await until(async () => (await text(O.pg)).includes(NAMES.league));
  { const t = await text(O.pg); ok(t.includes(NAMES.league) && !(await O.pg.locator(T("test-club-only")).count()), `tester: the league is created and its console opens (${C.league})`); }
  await shot(O.pg, "gap4a_tester_league_390.png");

  // ---- Ryder Cup
  await fresh(O.pg, "#/org"); await O.pg.waitForSelector(".cm-hero");
  await O.pg.locator(".cm-botnav button", { hasText: "Events" }).click(); await O.pg.waitForSelector(".cc-switch");
  await O.pg.locator(".cc-switch button", { hasText: "Ryder Cup" }).click();
  await O.pg.getByRole("link", { name: /New Ryder Cup/ }).click();
  await O.pg.waitForSelector("h2:has-text('New club Ryder Cup')");
  await O.pg.getByPlaceholder(/Fall Classic/).fill(NAMES.cup);
  await O.pg.getByRole("button", { name: /Create/ }).last().click();
  await O.pg.waitForURL(/#\/cup\/[A-Z0-9]+/); C.cup = O.pg.url().split("#/cup/")[1].replace(/\?.*/, "");
  await until(async () => (await text(O.pg)).includes(NAMES.cup));
  { const t = await text(O.pg); ok(t.includes(NAMES.cup) && !(await O.pg.locator(T("test-club-only")).count()), `tester: the Ryder Cup is created and opens live over its socket (${C.cup})`); }
  await shot(O.pg, "gap4a_tester_cup_390.png");
  // all four are test-environment events of the test club
  { const comps = await app.api("/api/org/gss-test-club/competitions", OWNER), org = await app.api("/api/org/gss-test-club/get", OWNER);
    const lg = (comps.competitions || []).find((c) => c.code === C.league), cp = (comps.competitions || []).find((c) => c.code === C.cup), ev = (org.events || []).filter((e) => [C.tour, C.outing].includes(e.code));
    ok(lg && lg.env === "test" && cp && cp.env === "test" && ev.length === 2 && ev.every((e) => e.env === "test"), "tester: the tournament, outing, league and Cup all belong to the test club, in the test environment"); }
  ok(O.ctx._dialogs.length === 0, `tester: no native browser dialog appeared while creating (${O.ctx._dialogs.join(" | ")})`);

  // ================================================================ TESTER 2: join each with its code
  const P = await device(TESTER);
  // league: Leagues -> Join with a code
  await P.pg.goto(app.base + "/#/leagues"); await P.pg.locator("#lgx-join").fill(C.league); await P.pg.getByRole("button", { name: "Join league" }).click();
  await P.pg.waitForURL(new RegExp("#/leagues/" + C.league));
  await until(async () => (await text(P.pg)).includes(NAMES.league));
  { const roster = await app.api(`/api/league/${C.league}`, OWNER, null, "GET", {}); const t = await text(P.pg);
    ok(t.includes(NAMES.league) && !(await P.pg.locator(T("test-club-only")).count()), "second tester: joins the test league with its code and sees the league");
    if (process.env.G4_DEBUG) console.log("  league read as owner:", roster.status, JSON.stringify(roster).slice(0, 300)); }
  await shot(P.pg, "gap4a_tester2_league_390.png");
  // Cup: open the link
  await P.pg.goto(app.base + "/#/cup/" + C.cup);
  await until(async () => (await text(P.pg)).includes(NAMES.cup));
  ok((await text(P.pg)).includes(NAMES.cup) && !(await P.pg.locator(T("test-club-only")).count()), "second tester: the test Cup opens with its code (the socket accepted this account)");
  await shot(P.pg, "gap4a_tester2_cup_390.png");
  // tournament: open + enter
  await P.pg.goto(app.base + "/#/t/" + C.tour); await P.pg.waitForSelector(".tn-hero .cx-title");
  ok((await text(P.pg)).includes(NAMES.tour), "second tester: the test tournament opens with its code");
  if (process.env.G4_DEBUG) console.log("  tester2 tour:", (await text(P.pg)).slice(0, 700));
  await shot(P.pg, "gap4a_tester2_tournament_390.png");
  // outing: the join link
  await P.pg.goto(app.base + "/#/join/" + C.outing);
  await P.pg.locator(T("join-sheet")).waitFor({ timeout: 12000 });
  ok(/Join the outing/.test(await P.pg.locator(T("join-sheet")).innerText()) && !(await P.pg.locator(T("test-club-only")).count()), "second tester: the test outing's join link opens the outing's own Join sheet");
  await P.pg.locator(T("join-sheet")).getByPlaceholder("Your name").fill("Zqx Tess");
  await P.pg.locator(T("join-sheet")).getByRole("button", { name: "Join Group 1" }).click();
  { const joined = await until(async () => { const d = await app.api("/api/org/gss-test-club/board", OWNER); const row = (d.rounds || []).find((r) => r.code === C.outing); return row && row.state.players.some((p) => p.name === "Zqx Tess" && String(p.group) === "1") ? row : null; }, 10000);
    ok(!!joined && (await P.pg.locator(T("join-sheet")).count()) === 0, "second tester: joins Group 1; the test club's own board lists them in that outing"); }
  if (process.env.G4_DEBUG) console.log("  tester2 outing:", P.pg.url(), (await text(P.pg)).slice(0, 500));
  await shot(P.pg, "gap4a_tester2_outing_390.png");

  // ================================================================ NOT A TESTER
  const leakRe = /Zqx|Sandbox Medal|Sandbox Scramble|Sandbox League|Sandbox Cup|g4owner|g4tester|"Sam"|"Tess"/;
  for (const [who, acc] of [["signed-in golfer", GOLFER], ["visitor (not signed in)", null]]) {
    const tag = acc ? "golfer" : "visitor";
    for (const mode of acc ? ["coastal", "apex"] : ["coastal"]) {
      const G = await device(acc, 390, 844, { mode }); const seen = wire(G.pg);
      const refusal = async (hash, what) => {
        await G.pg.goto(app.base + "/#/"); await G.pg.goto(app.base + hash);
        await G.pg.locator(T("test-club-only")).waitFor({ timeout: 12000 }).catch(() => {});
        const n = await G.pg.locator(T("test-club-only")).count(); const t = n ? (await G.pg.locator(T("test-club-only")).innerText()).replace(/\s+/g, " ") : await text(G.pg);
        return { n, t };
      };
      // league link
      let r = await refusal("#/leagues/" + C.league, "league");
      ok(r.n === 1 && /This is a GS2 test league/.test(r.t) && /testers only/.test(r.t) && !/error|denied|forbidden|unauthori|403/i.test(r.t), `${who} (${mode}): the test league's link shows the calm "GS2 test league" panel (${r.t.slice(0, 90)})`);
      ok(acc ? /Nothing is wrong with your account/.test(r.t) && (await G.pg.locator(T("tco-signin")).count()) === 0 : /sign in with your GS2 account/.test(r.t) && (await G.pg.locator(T("tco-signin")).isVisible()), `${who} (${mode}): it says what, if anything, to do (${acc ? "nothing is wrong" : "testers sign in"})`);
      { const home = await settledBox(G.pg.locator(T("tco-home"))); ok(home && home.height >= 44 && (await noHScroll(G.pg)), `${who} (${mode}): Back to Home is at least 44px tall and the panel fits a 390px phone (${home && Math.round(home.height)})`); }
      if (mode === "coastal") await shot(G.pg, `gap4a_${tag}_league_refused_390.png`); else await shot(G.pg, `gap4a_${tag}_league_refused_apex_390.png`);
      // Ryder Cup link
      r = await refusal("#/cup/" + C.cup, "Ryder Cup");
      ok(r.n === 1 && /This is a GS2 test Ryder Cup/.test(r.t) && /testers only/.test(r.t), `${who} (${mode}): the test Cup's link shows the "GS2 test Ryder Cup" panel (${r.t.slice(0, 90)})`);
      if (mode === "coastal") await shot(G.pg, `gap4a_${tag}_cup_refused_390.png`);
      // outing join link (falls through to the round, which is refused)
      r = await refusal("#/join/" + C.outing, "round");
      ok(r.n === 1 && /This is a GS2 test round/.test(r.t), `${who} (${mode}): the test outing's join link shows the "GS2 test round" panel (${r.t.slice(0, 90)})`);
      if (mode === "coastal") await shot(G.pg, `gap4a_${tag}_outing_refused_390.png`);
      // tournament link: the public answer is "not found" (the tournament engine never confirms a test event exists)
      await G.pg.goto(app.base + "/#/t/" + C.tour); await G.pg.locator(".tn-empty").waitFor({ timeout: 12000 }).catch(() => {});
      { const t = await text(G.pg); ok((await G.pg.locator(".tn-empty").count()) === 1 && !t.includes("Zqx") && (await G.pg.locator(".tn-hero").count()) === 0, `${who} (${mode}): the test tournament's link opens no tournament (${t.slice(0, 110)})`); }
      if (mode === "coastal") await shot(G.pg, `gap4a_${tag}_tournament_refused_390.png`);
      // the league code typed into "Join with a code"
      if (acc && mode === "coastal") {
        await G.pg.goto(app.base + "/#/leagues"); await G.pg.locator("#lgx-join").fill(C.league); await G.pg.getByRole("button", { name: "Join league" }).click();
        await G.pg.locator(".err[role=alert]").waitFor();
        const m = await G.pg.locator(".err[role=alert]").innerText();
        ok(m === "That code belongs to a GS2 Test Golf Club league. It is open to the club's testers only." && !/#\/leagues\/[A-Z0-9]/.test(G.pg.url()), `${who}: typing the test league's code under Join says so and joins nothing ("${m}")`);
        await shot(G.pg, "gap4a_golfer_league_code_refused_390.png");
      }
      const leaked = seen.filter((x) => leakRe.test(x));
      ok(seen.length > 0 && leaked.length === 0, `${who} (${mode}): no name, golfer or score of a test event reached this browser, on any response or socket frame (${seen.length} checked${leaked.length ? "; leaked: " + leaked[0].slice(0, 160) : ""})`);
      ok(G.ctx._dialogs.length === 0, `${who} (${mode}): no native browser dialog`);
    }
  }
  // the ordinary golfer joined nothing
  { const lg = await app.api("/api/account/leagues", GOLFER); const me = await app.api("/api/account/me", GOLFER);
    ok(lg.ok === true && lg.leagues.length === 0 && !JSON.stringify(me).includes("Zqx"), "the ordinary golfer's account holds no test league and nothing of the test events"); }
  // control: an ordinary league is open to the same golfer exactly as before
  { const G = await device(GOLFER);
    await G.pg.goto(app.base + "/#/leagues"); await G.pg.locator("#lgx-new").fill("Thursday Regulars"); await G.pg.getByRole("button", { name: "Create league" }).click();
    await G.pg.waitForURL(/#\/leagues\/[A-Z0-9]+/); await until(async () => (await text(G.pg)).includes("Thursday Regulars"));
    ok((await text(G.pg)).includes("Thursday Regulars") && (await G.pg.locator(T("test-club-only")).count()) === 0, "control: the same golfer starts and opens an ordinary league as before"); }
  // production was never contacted by any context
  { const tried = allCtx.flatMap((c) => c._net.attempts().filter((a) => a.startsWith("http"))); ok(tried.length === 0, `production was never requested over HTTP by any device (${tried.length})`); }
} catch (e) { FAIL++; console.log("  FAIL (threw):", String(e && e.stack || e).slice(0, 900)); }
finally { await browser.close(); await app.stop(); }
console.log(`GAP-4a sandbox competitions in the running app: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
