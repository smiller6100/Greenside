// WSF — running-app journey: a league season from creation to a played week with a make-up round, on the real
// backend (miniflare: real League / GolfRound / catalog objects and sockets). Every step a person takes is taken in
// the app; only the 17 holes after the first are scored through the golfer's own round socket (their seat key).
//   1  commissioner (account, iPhone width): Leagues -> Start a league -> Set up season -> dates, weekly schedule
//      generated automatically (default course from the shared catalog), make-up rounds + playing ahead ON ->
//      Create: five weekly events in one action; the Schedule tab lists them with their playing windows
//   2  a golfer joins with the league code on her own phone; her Overview leads with THIS WEEK and Start My Round
//   3  this week, on time: Start My Round -> the ordinary round on the week's course -> first hole scored on the
//      pad -> back in the league the action reads Resume My Round -> card complete -> Submit my card -> Card submitted
//   4  make-up: Schedule -> last week -> "This is a makeup round ... the commissioner approves it" -> Start My Round ->
//      Submit: the sheet says it was filed as a make-up for that week and who approves it (no raw dates)
//   5  commissioner Overview: "Waiting for you" names the week, the golfer and that it is a make-up; one tap to the
//      week; Confirm -> the card counts for LAST week
//   6  standings and dashboards, exact: points and weeks per golfer; the golfer's season tiles, recent results and
//      coming weeks; commissioner tools only for the commissioner; playing ahead explained on next week's page
//   + no native dialogs, no page errors, no production contact, no horizontal scroll, >= 4.5:1 small text, 44px
//     targets on the week card; evidence in docs/review/p12/final/ at 390 and 1280 (SHOTS=0 skips)
// Port: WSF_LG_PORT (default 26221).
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import { startApp, sleep, noHScroll, lowContrast, smallTargets, shooter, PARS, NUMS } from "./wsf_harness.mjs";
import { freePort } from "./free_port.mjs";
import { settledBox } from "./gap4_harness.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), PORT = await freePort(process.env.WSF_LG_PORT);
const A = await startApp(ROOT, PORT); const shot = shooter(ROOT);
console.log("WSF league season: creation -> played week -> make-up -> standings (running app)");
const until = async (fn, ms = 12000) => { const t = Date.now(); let v; while (Date.now() - t < ms) { v = await fn(); if (v) return v; await sleep(150); } return v; };
const txt = async (loc) => (await loc.innerText()).replace(/\s+/g, " ").trim();
// civil dates in UTC (every browser context below runs in UTC, and so does the league)
const today = new Date().toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const monday = addDays(today, -((new Date(today + "T12:00:00Z").getUTCDay() + 6) % 7));
const START = addDays(monday, -14), END = addDays(monday, 20);
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const ds = (d) => `${MON[+d.slice(5, 7) - 1]} ${+d.slice(8)}`;
const range = (n) => { const a = addDays(monday, n * 7), b = addDays(a, 6); return a.slice(0, 7) === b.slice(0, 7) ? `${ds(a)} – ${+b.slice(8)}` : `${ds(a)} – ${ds(b)}`; };

const course = await A.bankCourse({ name: "Kestrel Ridge Golf Club", where: "Madison, WI" });
const SAM = await A.acct("Sam Commish"), AMY = await A.acct("Amy Day");
const browser = await chromium.launch();
const O = await A.ctxFor(browser, SAM, { tz: "UTC" }), G = await A.ctxFor(browser, AMY, { tz: "UTC" });
const pg = O.pg, ap = G.pg;
let CODE = "", W;
const lstate = () => A.get(`/api/league/${CODE}/state`, SAM);
const evNamed = async (name) => (await lstate()).events.find((e) => e.name === name);
// Wait until Home is on screen before going back: two address changes within one frame leave the league (and its open week) as it was.
const openLeague = async (p) => { await p.goto(`${A.base}/#/`, { waitUntil: "domcontentloaded" }); await p.locator("[data-testid=home-invite-play]").waitFor(); await p.goto(`${A.base}/#/leagues/${CODE}`, { waitUntil: "domcontentloaded" }); await p.getByRole("tab", { name: "Overview" }).click(); await p.waitForSelector("[data-testid=lg9-overview]"); };
const openWeek = async (p, name) => { await openLeague(p); await p.getByRole("tab", { name: "Schedule" }).click(); await p.locator(".lgx-ev", { hasText: name }).click(); await p.waitForSelector("[data-testid=lg9-week]"); };
// Finish a started round through the golfer's own seat on the round socket, holes `from`..18.
async function finishCard(p, who, strokes, from = 1) {
  const rc = p.url().split("#/r/")[1].split(/[-?/]/)[0];
  const seat = await p.evaluate((c) => { const me = localStorage.getItem(`gs:me:${c}`); return { me, sk: localStorage.getItem(`gs:sk:${c}:${me}`) }; }, rc);
  const sc = await A.scorer(rc, seat.me, seat.sk); let acks = 0;
  for (const h of NUMS) { if (h < from) continue; const a = await sc.score(seat.me, h, strokes(h)); if (a?.type === "opAck") acks++; }
  sc.close(); ok(acks === 19 - from, `${who}: holes ${from}-18 saved on the round through their own seat (${acks})`);
  return rc;
}
let lastSheet = null;
async function submitFromWeek(p, expectSheet) {
  await p.locator("[data-testid=lg9-submit]").click(); await p.waitForURL(/#\/r\//);
  const sheet = p.locator(".sheet", { hasText: "Submit to Kestrel Thursday" }); await sheet.waitFor();
  ok(expectSheet.test(await txt(sheet)), `the submit sheet names the week (${(await txt(sheet)).slice(0, 110)})`);
  await sheet.locator(".sharebig", { hasText: "Kestrel Thursday" }).click();
  await until(async () => /Submitted|Not filed|Couldn't/.test(await txt(sheet)));
  // what the sheet offers right after the answer (it closes itself a moment after a card is filed)
  lastSheet = await sheet.evaluate((el) => { const b = el.querySelector(".sharebig"); return { league: (b?.textContent || "").replace(/\s+/g, " ").trim(), disabled: !!b?.disabled, dismiss: (el.querySelector(".ghostbtn")?.textContent || "").trim() }; }).catch(() => null);
  return txt(sheet);
}

try {
  // ---- 1. the commissioner creates the league and its season ----
  await pg.goto(`${A.base}/#/leagues`, { waitUntil: "domcontentloaded" });
  await pg.fill("#lgx-new", "Kestrel Thursday"); await pg.getByRole("button", { name: "Create league" }).click();
  await pg.waitForURL(/#\/leagues\/[A-Z0-9]+/); CODE = pg.url().split("#/leagues/")[1];
  const setup = pg.getByRole("button", { name: "Set up season" }).first(); await setup.waitFor(); await setup.click();
  const dlg = pg.getByRole("dialog", { name: "New season" }); await dlg.waitFor();
  const xb = await settledBox(dlg.getByRole("button", { name: "Close" }).first());
  ok(!!xb && xb.width >= 44 && xb.height >= 44, `season setup has a visible Close X of at least 44px (${xb && Math.round(xb.width)}x${xb && Math.round(xb.height)})`);
  { // RV2: a season that crosses New Year shows the year on both dates, and is named for both years
    await pg.fill("#lgs-start", "2026-12-14"); await pg.fill("#lgs-end", "2027-01-10"); await pg.locator("#lgs-sec-schedule").click();
    const sum = await txt(pg.locator("#lgs-sec-season"));
    ok(sum.includes("Mon, Dec 14, 2026 – Sun, Jan 10, 2027"), `the season summary carries both years (${sum})`);
    await pg.locator("#lgs-sec-season").click();
  }
  await pg.fill("#lgs-start", START); await pg.fill("#lgs-end", END);
  await pg.locator("#lgs-sec-schedule").click();
  ok(await pg.locator(".lgs-slot").count() === 5 && /5 events/.test(await txt(pg.locator(".lgs-prev-h"))), `the schedule is generated from the dates alone: 5 weekly events previewed (${await pg.locator(".lgs-slot").count()})`);
  const slots = await pg.locator(".lgs-slot .lgs-slot-l").allInnerTexts();
  ok(JSON.stringify(slots.map((s) => s.replace(/\s+/g, " ").trim())) === JSON.stringify([-2, -1, 0, 1, 2].map((n, i) => `Week ${i + 1} ${range(n)}`)), `the preview lists each week with its Monday-to-Sunday window (${slots.map((s) => s.replace(/\s+/g, " ")).join(" | ")})`);
  ok(JSON.stringify(await pg.locator(".lgs-sheet [role=radio]").filter({ hasText: /^(Weekly|Every 2 weeks|Monthly|Custom)/ }).allInnerTexts().then((a) => a.map((s) => s.trim()))) === JSON.stringify(["Weekly", "Every 2 weeks", "Monthly", "Custom"]), "how often: Weekly, Every 2 weeks, Monthly, Custom (fixed dates)");
  await pg.locator(".lgx-pick").click(); await pg.locator(".cp-sheet input").first().fill("Kestrel");
  await pg.locator(".cp-sheet .ag-row", { hasText: "Kestrel Ridge Golf Club" }).first().click();
  await pg.locator(".cp-tees button", { hasText: "Blue" }).click(); await pg.locator(".cp-sheet .ag-done").click();
  ok(/Kestrel Ridge Golf Club Blue tees · 18 holes/.test(await txt(pg.locator(".lgx-pick"))), "the default course and tees come from the shared catalog");
  await pg.locator("#lgs-sec-play").click(); await pg.locator("#lgs-adv").click(); await pg.locator("#lgs-mk").click();
  ok(/Makeup deadline − 14 days after \+/.test(await txt(dlg)) && /How far ahead − 7 days \+/.test(await txt(dlg)) && await pg.locator("#lgs-ap[aria-checked=true]").count() === 1, "make-up and playing ahead: 14 days after, 7 days ahead, commissioner approval on");
  await shot(pg, "wsf_league_setup_390", true);
  ok(/Create · 5 events/.test(await txt(pg.locator(".lgs-foot .ag-done"))), "the primary action says what it creates: 5 events");
  await pg.locator(".lgs-foot .ag-done").click(); await dlg.waitFor({ state: "detached" });
  const st1 = await lstate();
  ok(st1.seasons.length === 1 && st1.events.length === 5 && st1.events.every((e) => e.course?.name === "Kestrel Ridge Golf Club" && e.course.teeName === "Blue" && (e.course.id === course.id)) && st1.seasons[0].play.makeup && st1.seasons[0].play.advance && st1.seasons[0].play.approval, "one action saved the season, five events on the catalog course, and the make-up policy");
  await pg.getByRole("tab", { name: "Schedule" }).click();
  const rows = (await pg.locator(".lgx-ev").allInnerTexts()).map((s) => s.replace(/\s+/g, " ").trim());
  ok(rows.length === 5 && rows.every((r, i) => r.includes(`Week ${i + 1} · ${range(i - 2)}`) && r.includes("Kestrel Ridge Golf Club · Blue · 18 holes")) && /Open now$/.test(rows[2]) && /Upcoming$/.test(rows[3]) && /No results$/.test(rows[0]), `Schedule tab: five weeks with windows and status (${rows[2]})`);

  // ---- 2. a golfer joins with the code ----
  await ap.goto(`${A.base}/#/leagues`, { waitUntil: "domcontentloaded" });
  await ap.fill("#lgx-join", CODE); await ap.getByRole("button", { name: "Join league" }).click();
  await ap.waitForSelector("[data-testid=lg9-overview]");
  const hero = ap.locator("[data-testid=lg9-week]").first();
  const ht = await txt(hero);
  ok(new RegExp(`^THIS WEEK ${range(0)} Week 3 Kestrel Ridge Golf Club Blue tees 18 holes Net stroke Play by `, "i").test(ht) && /Start My Round/.test(ht), `the golfer's Overview leads with this week: when, where, tees, holes, game and Start My Round ("${ht.slice(0, 120)}")`);
  const cta = await ap.locator("[data-testid=lg9-start]").boundingBox();
  ok(!!cta && cta.y + cta.height <= 844 && cta.height >= 44, `Start My Round is above the fold at 390x844 (bottom ${cta && Math.round(cta.y + cta.height)})`);
  ok(await ap.locator("[data-testid=lg9-tools]").count() === 0 && await ap.locator("[data-testid=lg9-todo]").count() === 0, "a golfer sees no commissioner tools and no approval list");
  const small = await smallTargets(ap, "[data-testid=lg9-week]"); ok(small.length === 0, `week card: every control is at least 44px ${small.join(" | ")}`);
  await shot(ap, "wsf_league_overview_start_390");

  // ---- 3. this week, on time ----
  await ap.locator("[data-testid=lg9-start]").click(); await ap.waitForURL(/#\/r\//); await ap.waitForSelector(".hnum");
  ok(/Par 4 · 385 yds · SI 7/.test(await txt(ap.locator("body"))), "Start My Round opens the ordinary round on the week's course card (hole 1: par 4, 385 yds, SI 7)");
  await ap.locator(`.sp-main:has(button[aria-label="Amy Day: one stroke more"]) ~ .sp-quick button[aria-label="set score 4"]`).first().click();
  const rc1 = ap.url().split("#/r/")[1].split(/[-?/]/)[0];
  ok(await until(async () => { const d = await A.get(`/api/round/${rc1}`); const s = d.state || d; return Number(s?.scores?.p1?.[1] ?? s?.scores?.p1?.["1"]) === 4; }), "hole 1 scored on the pad reaches the server");
  await openLeague(ap);
  // the card first says "Saved on the round", then how far once the round itself has answered
  await until(async () => (await ap.locator("[data-testid=lg9-card-state]").count()) === 1 && /thru/.test(await txt(ap.locator("[data-testid=lg9-card-state]"))));
  ok(await until(async () => (await ap.locator("[data-testid=lg9-resume]").count()) === 1) && /Resume My Round/.test(await txt(ap.locator("[data-testid=lg9-resume]"))) && /In progress Saved · thru 1 of 18/.test(await txt(ap.locator("[data-testid=lg9-card-state]"))), `back in the league the one action is Resume My Round, thru 1 of 18 ("${await txt(ap.locator("[data-testid=lg9-week]").first()).catch(() => "")}")`);
  ok(await ap.locator("[data-testid=lg9-start]").count() === 0, "Start My Round is gone once the round exists (never two rounds for one week)");
  await ap.locator("[data-testid=lg9-resume]").click(); await ap.waitForURL(new RegExp(`#/r/${rc1}`));
  await finishCard(ap, "Amy (this week)", (h) => PARS[h - 1], 2);
  { // RV2: with every hole scored, the Play tab itself says so and offers the way to file the card (it used to be
    // only on the Leaderboard tab, and nothing followed the last hole)
    const ready = ap.locator("[data-testid=lg-card-ready]");
    ok(await until(async () => (await ready.count()) === 1 && await ready.isVisible()), "all 18 holes scored: the Play tab shows the submit prompt");
    ok(await txt(ready) === "All holes scored. Submit your card to Kestrel Thursday", `it names the league ("${await txt(ready).catch(() => "")}")`);
    const rb = await ready.boundingBox(); ok(!!rb && rb.height >= 44, `the prompt is a 44px target (${rb && Math.round(rb.height)})`);
    ok(await ap.locator("nav.tabs button.on").innerText().then((t) => /Play/.test(t)), "she is still on the Play tab");
    await ready.click(); const sh = ap.locator("[data-testid=league-submit-sheet]"); await sh.waitFor();
    ok(/Submit to Kestrel Thursday/.test(await txt(sh)) && await sh.locator(".ghostbtn").innerText() === "Cancel", "the prompt opens the league submit sheet; before filing its dismiss button reads Cancel");
    await sh.getByRole("button", { name: "Close" }).click(); await sh.waitFor({ state: "detached" });
    ok(!(await A.get(`/api/league/${CODE}/state`, SAM)).events.some((e) => e.results && Object.keys(e.results).length), "closing the sheet files nothing");
  }
  await ap.waitForTimeout(1200); await openLeague(ap);
  ok(await until(async () => /Card complete/.test(await txt(ap.locator("[data-testid=lg9-card-state]")))), "the week card reads Card complete");
  let msg = await submitFromWeek(ap, /Files your card for Week 3/);
  ok(msg.includes(`Submitted — 1 card recorded for Week 3 (${range(0)}).`), `on time: "Submitted — 1 card recorded for Week 3 (${range(0)})." (${msg.slice(-150)})`);
  ok(!/\d{4}-\d{2}-\d{2}/.test(msg), "no raw ISO date in the message");
  ok(!!lastSheet && lastSheet.disabled === true && lastSheet.league === "Kestrel Thursday · submitted" && lastSheet.dismiss === "Done", `after filing, the league's button is disabled and reads submitted, and the dismiss button reads Done (${JSON.stringify(lastSheet)})`);
  await ap.waitForTimeout(800); await openLeague(ap);
  ok(/Card submitted Gross 72 · Net 72/.test(await txt(ap.locator("[data-testid=lg9-card-state]"))), `this week now reads Card submitted, Gross 72 · Net 72 ("${await txt(ap.locator("[data-testid=lg9-card-state]"))}")`);
  // her own History lists the filed league round as a League round with its score (it used to read "Casual", "In progress")
  { await ap.goto(`${A.base}/#/history`, { waitUntil: "domcontentloaded" }); const row = ap.locator(".hist-card", { hasText: "Kestrel Ridge" }); await row.first().waitFor();
    ok(await row.count() === 1 && (await txt(row.locator(".hist-badge"))) === "League", `History lists the league round once, as League ("${await txt(row.first())}")`);
    const rt = await txt(row.first());
    ok(/\b72\b/.test(rt) && /\bE\b/.test(rt) && !/In progress/.test(rt) && await row.locator('button[title="Discard round"]').count() === 0 && await row.locator('button[title="Edit round"]').count() === 1, `the filed card is a finished round: 72, E, Edit (no "In progress", no Discard) ("${rt}")`);
    const chips = await ap.locator(".hist-chip, .hist-filters button").allInnerTexts();
    ok(chips.some((c) => /^League\s*1$/.test(c.replace(/\s+/g, " ").trim())) && !chips.some((c) => /^Casual\s*\d/.test(c.trim())), `the League filter counts it and Casual does not (${JSON.stringify(chips)})`);
    await shot(ap, "rv1_history_league_round_390"); }
  // the commissioner plays this week too (he is on the roster): 80
  await openLeague(pg); await pg.locator("[data-testid=lg9-start]").click(); await pg.waitForURL(/#\/r\//); await pg.waitForSelector(".hnum");
  await finishCard(pg, "Sam (this week)", (h) => PARS[h - 1] + (h <= 8 ? 1 : 0)); await pg.waitForTimeout(1200); await openLeague(pg);
  await until(async () => (await pg.locator("[data-testid=lg9-submit]").count()) === 1);
  msg = await submitFromWeek(pg, /Files your card for Week 3/);
  ok(msg.includes(`Submitted — 1 card recorded for Week 3 (${range(0)}).`), `the commissioner's own on-time card is filed the same way (${msg.slice(-170)})`);

  // ---- 4. the make-up round ----
  await ap.waitForTimeout(600); await openWeek(ap, "Week 2");
  const w2 = await txt(ap.locator(".lgx .panel"));
  ok(w2.includes(`Play any day ${range(-1)}`) && /makeup until /.test(w2) && /off-date rounds need approval/.test(w2), `last week's page states its window, the make-up deadline and that off-date rounds need approval`);
  ok(w2.includes(`This is a makeup round for ${range(-1)}. The commissioner approves it before it counts.`) && await ap.locator("[data-testid=lg9-start]").count() === 1, "it says plainly that playing now is a make-up round, and offers Start My Round");
  await shot(ap, "wsf_league_makeup_week_390");
  await ap.locator("[data-testid=lg9-start]").click(); await ap.waitForURL(/#\/r\//); await ap.waitForSelector(".hnum");
  const rc2 = await finishCard(ap, "Amy (make-up)", (h) => PARS[h - 1] + 1);
  ok(rc2 !== rc1, "the make-up is its own round");
  await ap.waitForTimeout(1200); await openWeek(ap, "Week 2");
  await until(async () => (await ap.locator("[data-testid=lg9-submit]").count()) === 1);
  msg = await submitFromWeek(ap, /Files your card for Week 2/);
  ok(msg.includes(`Submitted for Week 2 (${range(-1)}). Makeup round: the commissioner approves Amy Day's card before it counts.`), `the sheet says what happened and who acts next ("${msg.slice(-170)}")`);
  ok(!/needs to confirm/.test(msg) && !/\d{4}-\d{2}-\d{2}/.test(msg), "it no longer tells the golfer to confirm her own card, and shows no raw date");
  await shot(ap, "wsf_league_makeup_submitted_390");
  await ap.waitForTimeout(600); await openWeek(ap, "Week 2");
  const w2b = await txt(ap.locator(".lgx .panel"));
  ok(/Awaiting confirmation Waiting for the commissioner/.test(w2b) && /Amy Day Makeup/.test(w2b) && /Gross 90, thru 18/.test(w2b) && /No cards count yet\. The ones above are waiting to be confirmed\./.test(w2b) && !/No cards in yet/.test(w2b), `her week page: awaiting the commissioner, marked Makeup, gross 90; the empty-board line no longer says "No cards in yet" ("${w2b.slice(0, 200)}")`);
  const e2 = await evNamed("Week 2");
  const amyId = (await lstate()).members.find((m) => m.name === "Amy Day").id;
  ok(e2.pending?.[amyId]?.reason === "offdate" && e2.pending[amyId].timing === "makeup" && !e2.results?.[amyId], "server: held as an off-date make-up, not yet a result");

  // ---- 5. the commissioner approves ----
  await openLeague(pg);
  const todo = pg.locator("[data-testid=lg9-todo]"); await todo.waitFor();
  const tt = await txt(todo);
  ok(/^Waiting for you /.test(tt) && /Week 2 1 makeup card to approve · Amy Day/.test(tt) && await pg.locator("[data-testid=lg9-todo-row]").count() === 1, `the commissioner's Overview says what is waiting: "${tt}"`);
  ok(await pg.locator("[data-testid=lg9-todo-row] em").evaluate((e) => e.scrollWidth <= e.clientWidth + 1), "the line is shown in full at 390 (the golfer's name is not clipped)");
  ok(!/on the course/i.test(await txt(pg.locator("[data-testid=lg9-overview]"))), "nobody is listed as on the course once both cards for this week are filed");
  const tb = await pg.locator("[data-testid=lg9-todo-row]").boundingBox(); ok(!!tb && tb.height >= 44, `the row is a 44px target (${tb && Math.round(tb.height)})`);
  await shot(pg, "wsf_league_commissioner_waiting_390", true);
  await pg.locator("[data-testid=lg9-todo-row]").click(); await pg.waitForSelector(".lgx-pending");
  await pg.getByRole("button", { name: "Confirm Amy Day's card" }).click();
  ok(await until(async () => { const e = await evNamed("Week 2"); return !!e.results?.[amyId] && !e.pending?.[amyId]; }), "Confirm makes it an official card for Week 2");
  const r2 = (await evNamed("Week 2")).results[amyId];
  ok(r2.gross === 90 && r2.timing === "makeup" && r2.playedOn === today && r2.roundCode === rc2, `it counts for last week with its real play date, still marked make-up (${r2.gross} ${r2.timing} ${r2.playedOn})`);
  await openLeague(pg);
  ok(await pg.locator("[data-testid=lg9-todo]").count() === 0, "nothing is left waiting, so the list is gone from the Overview");

  // ---- 6. standings and dashboards ----
  await ap.waitForTimeout(400); await openLeague(ap);
  const season = await txt(ap.locator("[data-testid=lg9-season]"));
  ok(season.toLowerCase() === "1st of 2 20 points 2 weeks lead you're first", `the golfer's season at a glance: "${season}"`);
  const body = await txt(ap.locator("[data-testid=lg9-overview]"));
  ok(/Recent results .*Week 2 Won by Amy Day 1 10 pts Coming up/.test(body) && !/Recent results .*Week 3 .*Coming up/.test(body), `recent results list the week that is over (the make-up week) with her finish and points; this week is still open ("${body.slice(body.indexOf("Recent results"), body.indexOf("Recent results") + 90)}")`);
  ok(new RegExp(`Coming up Schedule .*Week 4 Kestrel Ridge Golf Club · Blue · 18 holes .*Week 5 Kestrel Ridge Golf Club · Blue · 18 holes`).test(body), "coming up: weeks 4 and 5 with course, tees and holes");
  ok(await noHScroll(ap), "Overview at 390: no horizontal scroll");
  const bad = await lowContrast(ap, "[data-testid=lg9-overview]"); ok(bad.length === 0, `Overview: small text >= 4.5:1 ${bad.slice(0, 3).join(" | ")}`);
  await shot(ap, "wsf_league_overview_390", true);
  await ap.getByRole("tab", { name: "Standings" }).click();
  const srows = (await ap.locator(".lgx-board").first().locator(".lgx-rowwrap").allInnerTexts()).map((s) => s.replace(/\s+/g, " ").trim()).filter((s) => /Amy Day|Sam Commish/.test(s));
  ok(srows.length === 2 && /^1 Amy Day .*\b20 2$/.test(srows[0]) && /^2 Sam Commish .*\b8 1$/.test(srows[1]), `Standings: 1 Amy Day 20 pts 2 weeks; 2 Sam Commish 8 pts 1 week (${srows.join(" | ")})`);
  // playing ahead is explained on next week's page
  await openWeek(ap, "Week 4");
  ok((await txt(ap.locator(".lgx .panel"))).includes(`You're playing ahead of the event (${range(1)}). The commissioner approves it before it counts.`), "next week's page explains playing ahead before she starts");
  // the wide screen
  W = await A.ctxFor(browser, SAM, { w: 1280, tz: "UTC" });
  await openLeague(W.pg);
  const cols = await W.pg.evaluate(() => { const g = document.querySelector(".lg9-grid"); return g ? [...g.children].map((c) => Math.round(c.getBoundingClientRect().left)) : []; });
  ok(cols.length === 2 && cols[1] > cols[0] + 200, `1280: the Overview is two columns side by side (${cols})`);
  const wt = await txt(W.pg.locator("[data-testid=lg9-overview]"));
  ok(/COMMISSIONER Add week File a round Invite Season/i.test(wt) && /Standings .*1 Amy Day 20 .*2 Sam Commish 8/.test(wt), "the commissioner sees the standings and his four tools, nothing else added");
  ok(await noHScroll(W.pg), "Overview at 1280: no horizontal scroll");
  await shot(W.pg, "wsf_league_overview_1280", true);

  for (const [n, c] of [["commissioner", O], ["golfer", G], ["commissioner wide", W]]) {
    ok(c.errs.length === 0, `${n}: no page errors ${c.errs.slice(0, 2).join(" | ")}`);
    ok(c.dialogs.length === 0, `${n}: no native browser dialogs ${c.dialogs.join(" | ")}`);
    ok(c.net.attempts().length === 0, `${n}: production was never contacted ${c.net.attempts().slice(0, 2).join(" | ")}`);
  }
} catch (e) { if (process.env.WSF_DEBUG) { for (const [n, c] of [["o", O], ["g", G], ...(typeof W === "undefined" ? [] : [["w", W]])]) { await c.pg.screenshot({ path: `${process.env.WSF_DEBUG}/lg_abort_${n}.png` }).catch(() => {}); console.log(n, c.pg.url(), (await c.pg.locator("body").innerText().catch(() => "")).slice(0, 400).replace(/\s+/g, " ")); } } ok(false, "journey aborted: " + String(e && e.stack || e).slice(0, 700)); }
await browser.close(); await A.close();
console.log(`WSF league season journey: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
