// WSF — running-app journey: a shotgun tournament from registration to pairings to scoring, on the real backend
// (miniflare: real catalog, competition course gate, Organization / tournament / GolfRound objects, real sockets).
//   1  organizer (club manager, iPhone width): New tournament -> the course from the shared catalog through the
//      course picker -> Gross -> More options -> Shotgun, groups of 2 -> Publish and open registration
//   2  golfers register on their own phones (Enter); the organizer adds a golfer at the desk (in-app sheet with X)
//   3  pairings, small field (8 golfers, 4 groups): hole 1 and the LAST three holes; no letters; one start time
//   4  pairings, large field (38 golfers, 19 groups): Redraw -> only hole 1 is doubled, read 1A, 1B, 2 ... 18 in
//      rendered order (DOM geometry, 390 and 1280); the A/B sentence appears only now
//   5  Start tournament; the golfer in the last group opens the event: Group 19, Hole 18; Start round opens the
//      ordinary round ON hole 18; scores hole 18, Next goes to hole 1; the organizer's leaderboard shows the card
//   6  participant navigation: no Manage tab, no Course management entry, Back returns to Tournaments even when
//      the browser tab was last used by club staff (shared pro-shop device)
//   + no native dialogs, no page errors, no production contact, no horizontal scroll, small text >= 4.5:1,
//     touch targets >= 44px on the golfer's entry card; evidence in docs/review/p12/final/ (SHOTS=0 skips)
// Port: WSF_SG_PORT (default 26211).
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import { startApp, sleep, noHScroll, lowContrast, smallTargets, shooter } from "./wsf_harness.mjs";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const ROOT = process.cwd(), PORT = await freePort(process.env.WSF_SG_PORT);
const A = await startApp(ROOT, PORT); const shot = shooter(ROOT);
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
console.log("WSF shotgun tournament: registration -> pairings -> scoring (running app)");

const course = await A.bankCourse({ name: "Kestrel Ridge Golf Club", where: "Madison, WI" });
ok(course.created === 200 && !!course.id, `the course is in the shared catalog (${course.created} ${course.id})`);
const OWN = await A.acct("Sam Host");
const ORG = (await A.post("/api/org/create", OWN, { name: "Kestrel Ridge Golf Club" })).orgId;
const AVA = await A.acct("Ava Reed"), CAL = await A.acct("Cal Diaz");
const browser = await chromium.launch();
const until = async (fn, ms = 9000) => { const t = Date.now(); let v; while (Date.now() - t < ms) { v = await fn(); if (v) return v; await sleep(120); } return v; };
// Group cards exactly as laid out on screen: sorted by rendered row then column, each with its header line.
const cardsInReadingOrder = (pg, sel) => pg.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => e.offsetParent).map((e) => { const r = e.getBoundingClientRect(); return { y: Math.round(r.top + window.scrollY), x: Math.round(r.left), head: (e.querySelector("header")?.textContent || "").replace(/\s+/g, " ").trim() }; }).sort((a, b) => (Math.abs(a.y - b.y) > 6 ? a.y - b.y : a.x - b.x)).map((c) => c.head), sel);
const holeOf = (head) => { const m = head.match(/Hole (\d+)(?: \(([AB])\))?/); return m ? m[1] + (m[2] || "") : null; };
const holeNow = (pg) => pg.evaluate(() => { const t = document.querySelector(".hnum")?.textContent || ""; const m = t.match(/\d+/); return m ? Number(m[0]) : null; });

let CODE = "";
const O = await A.ctxFor(browser, OWN); const pg = O.pg;
try {
  // ---- 1. organizer creates the event ----
  await pg.goto(`${A.base}/#/tournaments/new/${ORG}`, { waitUntil: "domcontentloaded" }); await pg.waitForSelector(".tn-setup");
  await pg.getByLabel("Tournament name").fill("Member Shotgun");
  await pg.getByRole("button", { name: /Choose course/ }).click();
  await pg.locator(".cp-sheet input").first().fill("Kestrel");
  await pg.locator(".cp-sheet .ag-row", { hasText: "Kestrel Ridge Golf Club" }).first().click();
  await pg.locator(".cp-tees button", { hasText: "Blue" }).click(); await pg.locator(".cp-sheet .ag-done").click();
  const ct = (await pg.locator(".tn-course").innerText()).replace(/\s+/g, " ");
  ok(/Kestrel Ridge Golf Club/.test(ct) && /Blue tees · 18 holes · Par 72 · 72\.3 \/ 131/.test(ct), `the catalog's own card fills course, tee, par, rating and slope ("${ct}")`);
  await pg.getByRole("radio", { name: "Gross", exact: true }).click();
  await pg.getByRole("button", { name: /More options/ }).click();
  await pg.getByRole("radio", { name: "Shotgun" }).click();
  await pg.getByLabel("Group size").selectOption("2");
  await pg.getByRole("radio", { name: "Not used" }).click();
  const sum = (await pg.locator(".tn-setup").innerText());
  ok(/Shotgun start: every group off together from its own hole/.test(sum) && !/Minutes apart/.test(sum), "choosing Shotgun explains the start and removes the tee-interval control");
  await shot(pg, "wsf_shotgun_setup_390", true);
  await pg.getByRole("button", { name: "Publish and open registration" }).click();
  await pg.waitForURL(/#\/t\/[A-Z0-9]+/); CODE = pg.url().split("#/t/")[1].split("?")[0]; // P13: staff run it at ?cm=<club>; golfers open the plain address
  await pg.waitForSelector(".tn-manage");
  const hero = (await pg.locator(".tn-hero").innerText()).replace(/\s+/g, " ");
  ok(/Registration open/.test(hero) && /Member Shotgun/.test(hero) && /Shotgun start/.test(hero) && /Gross stroke play/.test(hero), `the event page: registration open, shotgun start, gross stroke play ("${hero.slice(0, 120)}")`);
  const adm = (b) => A.post(`/api/org/${ORG}/tournament/${CODE}/admin`, OWN, b);
  const view = (a = OWN) => A.get(`/api/tournament/${CODE}`, a);
  ok((await view()).cfg.course.id === course.id || (await view()).cfg.course.name === "Kestrel Ridge Golf Club", "the server stored the catalog course on the event");

  // ---- 2. registration ----
  const G1 = await A.ctxFor(browser, AVA);
  await G1.pg.goto(`${A.base}/#/t/${CODE}`, { waitUntil: "domcontentloaded" }); await G1.pg.waitForSelector(".tn-me");
  ok(/Entering as Ava Reed/.test(await G1.pg.locator(".tn-me").innerText()), "a signed-in golfer is entered under their account name (nothing to type for a gross event)");
  ok(await G1.pg.getByRole("tab", { name: /Manage/ }).count() === 0, "a golfer's event page has no Manage tab");
  await G1.pg.getByRole("button", { name: "Enter", exact: true }).click();
  await G1.pg.waitForSelector(".tn-me-head");
  const meA = (await G1.pg.locator(".tn-me").innerText()).replace(/\s+/g, " ");
  ok(/You're in/.test(meA) && /TEE TIME To be published/i.test(meA) && /Your scorecard opens here when the committee starts the tournament/.test(meA), `after Enter: You're in, tee time to be published ("${meA.slice(0, 90)}")`);
  // the desk: one golfer added through the organizer's sheet
  await pg.reload({ waitUntil: "domcontentloaded" }); await pg.waitForSelector(".tn-manage");
  await pg.getByRole("button", { name: "Add golfer" }).click();
  const dlg = pg.getByRole("dialog"); await dlg.waitFor();
  const x = dlg.getByRole("button", { name: "Close" }); const xb = await x.boundingBox();
  ok(!!xb && xb.width >= 44 && xb.height >= 44, `the Add golfer sheet has a visible Close X of at least 44px (${xb && Math.round(xb.width)}x${xb && Math.round(xb.height)})`);
  await x.click(); ok(await pg.getByRole("dialog").count() === 0 && (await view()).counts.entered === 1, "closing the sheet with X adds nobody");
  await pg.getByRole("button", { name: "Add golfer" }).click();
  await pg.getByRole("dialog").locator("input").first().fill("Dana Desk");
  await pg.getByRole("dialog").getByRole("button", { name: /^Add/ }).last().click();
  ok(await until(async () => (await view()).counts.entered === 2), "the desk entry is in the field");
  for (let i = 1; i <= 5; i++) await adm({ action: "addPlayer", name: `Walk-up ${String(i).padStart(2, "0")}`, hcpIndex: null, opId: "wsf-a-" + i });
  for (let i = 6; i <= 6; i++) await adm({ action: "addPlayer", name: `Walk-up ${String(i).padStart(2, "0")}`, hcpIndex: null, opId: "wsf-a-" + i });
  ok((await view()).counts.entered === 8, "eight golfers entered");

  // ---- 3. pairings: small field ----
  await pg.reload({ waitUntil: "domcontentloaded" }); await pg.waitForSelector(".tn-manage");
  ok(/Shotgun start: every group off together from its own hole at /.test(await pg.locator(".tn-draw").innerText()), "the draw panel states the shotgun start and its one time");
  await pg.getByRole("button", { name: "Draw groups" }).click();
  await pg.getByRole("tab", { name: /Tee times/ }).click();
  await pg.waitForSelector(".tn-grp");
  let cards = await cardsInReadingOrder(pg, ".tn-groups .tn-grp");
  ok(eq(cards.map(holeOf), ["1", "16", "17", "18"]), `4 groups on screen start on 1, 16, 17, 18: unused holes are squeezed out from the back of the run (${cards.map(holeOf)})`);
  ok(new Set(cards.map((h) => (h.match(/\d+:\d+ [AP]M/) || [""])[0])).size === 1 && /\d+:\d+ [AP]M/.test(cards[0]), "every group card shows the same start time");
  ok(!/A tees off first/.test(await pg.locator(".tn-main").innerText()), "no A/B explanation while no hole is doubled");

  // ---- 4. pairings: 19 groups ----
  for (let i = 1; i <= 29; i++) { const r = await adm({ action: "addPlayer", name: `Member ${String(i).padStart(2, "0")}`, hcpIndex: null, opId: "wsf-b-" + i }); if (!r.ok) { ok(false, "desk entry " + i + " " + JSON.stringify(r)); break; } }
  // the last golfer to enter does so on his own phone: entry order puts him in the last group
  const G2 = await A.ctxFor(browser, CAL);
  await G2.pg.goto(`${A.base}/#/t/${CODE}`, { waitUntil: "domcontentloaded" }); await G2.pg.waitForSelector(".tn-me");
  await G2.pg.getByRole("button", { name: "Enter", exact: true }).click(); await G2.pg.waitForSelector(".tn-me-head");
  ok((await view()).counts.entered === 38, "thirty-eight golfers entered");
  await pg.reload({ waitUntil: "domcontentloaded" }); await pg.waitForSelector(".tn-manage");
  await pg.getByRole("tab", { name: /Manage/ }).click();
  await pg.getByRole("button", { name: "Redraw" }).click();
  ok(await until(async () => (await view()).groups.length === 19), "the redraw makes 19 groups of two");
  await pg.getByRole("tab", { name: /Tee times/ }).click(); await pg.waitForSelector(".tn-grp");
  await until(async () => (await pg.locator(".tn-groups .tn-grp").count()) === 19);
  const want19 = ["1A", "1B", ...range(2, 18).map(String)];
  cards = await cardsInReadingOrder(pg, ".tn-groups .tn-grp");
  ok(eq(cards.map(holeOf), want19), `390: the cards read 1A, 1B, 2, 3 ... 18 top to bottom; only hole 1 is doubled (${cards.map(holeOf).slice(0, 5)} ...)`);
  ok(eq(cards.map((h) => (h.match(/^Group (\d+)/) || [])[1]), range(1, 19).map(String)), "group numbers run 1..19 in the same order");
  const note = await pg.locator(".tn-start-note").innerText();
  ok(/Where two groups share a hole, A tees off first and B follows once A has cleared it\./.test(note), "the A/B rule is explained once, above the groups");
  ok(await noHScroll(pg), "tee times at 390: no horizontal scroll");
  await shot(pg, "wsf_shotgun_teetimes_390", true);
  const W = await A.ctxFor(browser, OWN, { w: 1280 });
  await W.pg.goto(`${A.base}/#/t/${CODE}?cm=${ORG}`, { waitUntil: "domcontentloaded" }); await W.pg.waitForSelector(".tn-manage");
  await W.pg.getByRole("tab", { name: /Tee times/ }).click(); await W.pg.waitForSelector(".tn-grp");
  const wide = await cardsInReadingOrder(W.pg, ".tn-groups .tn-grp");
  ok(eq(wide.map(holeOf), want19), `1280: in the multi-column grid the cards still read 1A, 1B, 2 ... 18 row by row (${wide.map(holeOf).slice(0, 5)} ...)`);
  ok(await noHScroll(W.pg), "tee times at 1280: no horizontal scroll");
  await shot(W.pg, "wsf_shotgun_teetimes_1280", true);
  const bad = await lowContrast(pg, ".tn-main"); ok(bad.length === 0, `tee times: small text >= 4.5:1 ${bad.slice(0, 3).join(" | ")}`);

  // ---- 5. start, and scoring from a starting hole other than the 1st ----
  await pg.getByRole("tab", { name: /Manage/ }).click();
  await pg.getByRole("button", { name: "Start tournament" }).click();
  // RV2: starting closes registration and locks the rules, so it asks first (one tap used to do it)
  await pg.locator("[data-testid=m9-ask-confirm]").getByRole("button", { name: "Start tournament" }).click();
  ok(await until(async () => /In progress/.test(await pg.locator(".tn-step-card").innerText())), "Start tournament: the step card reads In progress");
  const v0 = await view(CAL);
  ok(v0.me?.group === "19" && v0.me?.start === "18", `the server seats Cal in group 19 on hole 18 (${v0.me?.group} / ${v0.me?.start})`);
  const cp = G2.pg;
  await cp.reload({ waitUntil: "domcontentloaded" }); await cp.waitForSelector(".tn-me");
  const meC = (await cp.locator(".tn-me").innerText()).replace(/\s+/g, " ");
  ok(/You're in/.test(meC) && /Group 19 · Hole 18/.test(meC) && /Start round/.test(meC), `Cal's entry card: Group 19 · Hole 18 and Start round ("${meC.slice(0, 80)}")`);
  const small = await smallTargets(cp, ".tn-me"); ok(small.length === 0, `Cal's entry card: every control is at least 44px ${small.join(" | ")}`);
  await shot(cp, "wsf_shotgun_golfer_entry_390");
  await cp.getByRole("button", { name: /Start round/ }).click();
  await cp.waitForURL(/#\/r\//); await cp.waitForSelector(".hnum");
  ok(await until(async () => (await holeNow(cp)) === 18), `the round opens on Cal's starting hole, 18 (got ${await holeNow(cp)})`);
  ok(await cp.getByRole("button", { name: "Previous hole" }).isDisabled(), "hole 18 is the first hole of this group's round: Previous is disabled");
  const pad = (n) => cp.locator(`.sp-main:has(button[aria-label="Cal Diaz: one stroke more"]) ~ .sp-quick button[aria-label="set score ${n}"]`).first();
  await pad(5).click();
  const roundCode = cp.url().split("#/r/")[1].split(/[-?/]/)[0];
  const rstate = async () => { const d = await A.get(`/api/round/${roundCode}`); return d.state || d; };
  const calPid = v0.me.pid;
  ok(await until(async () => { const s = await rstate(); return Number(s?.scores?.[calPid]?.[18] ?? s?.scores?.[calPid]?.["18"]) === 5; }), "the 5 on hole 18 reached the server");
  await shot(cp, "wsf_shotgun_round_hole18_390");
  await cp.getByRole("button", { name: "Next hole" }).click();
  ok(await until(async () => (await holeNow(cp)) === 1), `Next after 18 is hole 1 (got ${await holeNow(cp)})`);
  await pad(3).click();
  ok(await until(async () => { const s = await rstate(); return Number(s?.scores?.[calPid]?.[1] ?? s?.scores?.[calPid]?.["1"]) === 3; }), "the 3 on hole 1 reached the server");
  // the organizer's board (wide screen), live
  await W.pg.getByRole("tab", { name: /Leaderboard/ }).click();
  const row = W.pg.locator(".tn-main tr, .tn-main li, .tn-main [role=row]").filter({ hasText: "Cal Diaz" }).first();
  ok(await until(async () => (await row.count()) > 0 && /\b2\*/.test((await row.innerText()).replace(/\s+/g, " ")), 20000), `the organizer's leaderboard shows Cal thru 2* (a start away from the 1st), without a reload ("${(await row.innerText().catch(() => "")).replace(/\s+/g, " ")}")`);
  const rt = (await row.innerText()).replace(/\s+/g, " ").trim();
  ok(rt === "1 Cal Diaz E 2* 8", `the row reads position 1, level par, thru 2*, 8 strokes: 5 on the par-4 18th and 3 on the par-4 1st ("${rt}")`);
  await shot(W.pg, "wsf_shotgun_leaderboard_1280");
  // Ava (group 1) opens on hole 1 (A)
  const ap = G1.pg; await ap.reload({ waitUntil: "domcontentloaded" }); await ap.waitForSelector(".tn-me");
  ok(/Group 1 · Hole 1 \(A\)/.test((await ap.locator(".tn-me").innerText()).replace(/\s+/g, " ")), "Ava's entry card: Group 1 · Hole 1 (A)");
  await ap.getByRole("button", { name: /Start round/ }).click(); await ap.waitForURL(/#\/r\//); await ap.waitForSelector(".hnum");
  ok(await until(async () => (await holeNow(ap)) === 1), "Ava's round opens on hole 1");

  // ---- 6. participant navigation ----
  await cp.goto(`${A.base}/#/t/${CODE}`, { waitUntil: "domcontentloaded" }); await cp.waitForSelector(".tn-me");
  const txt = await cp.locator("body").innerText();
  ok(await cp.getByRole("tab", { name: /Manage/ }).count() === 0 && !/Course management/i.test(txt), "during play a golfer sees no Manage tab and no Course management entry");
  ok(/Resume round · thru 2/.test(txt), "the entry card now offers Resume round · thru 2");
  // a tab last used by club staff (shared device): the staff origin marker must not steer an ordinary golfer
  await cp.evaluate(() => sessionStorage.setItem("gs:tour:from", "#/org"));
  await cp.reload({ waitUntil: "domcontentloaded" }); await cp.waitForSelector(".tn-me");
  const back = cp.locator(".tn-head .backbtn");
  ok((await back.getAttribute("aria-label")) === "Back to Tournaments", `the golfer's Back is named for Tournaments (${await back.getAttribute("aria-label")})`);
  await back.click();
  ok(await until(async () => (await cp.evaluate(() => location.hash)) === "#/tournaments"), `Back takes the golfer to Tournaments, never Course management (${await cp.evaluate(() => location.hash)})`);
  await cp.waitForSelector(".tn-hub");
  ok(/My tournaments/.test(await cp.locator(".tn-hub").innerText()) && /Member Shotgun/.test(await cp.locator(".tn-hub").innerText()), "Tournaments lists the event under My tournaments");
  // the organizer, opened from Course management, still goes back there
  // P13: the way back is part of the address (?cm=), so it survives a reload with no session marker
  await W.pg.reload({ waitUntil: "domcontentloaded" }); await W.pg.waitForSelector(".tn-event .tn-tabs");
  ok(await W.pg.getByRole("tab", { name: /Manage/ }).count() === 1 && (await W.pg.locator(".tn-head .backbtn").getAttribute("aria-label")) === "Back to Course management", "club staff who came from Course management keep their way back there");

  for (const [n, c] of [["organizer", O], ["organizer wide", W], ["Ava", G1], ["Cal", G2]]) {
    ok(c.errs.length === 0, `${n}: no page errors ${c.errs.slice(0, 2).join(" | ")}`);
    ok(c.dialogs.length === 0, `${n}: no native browser dialogs ${c.dialogs.join(" | ")}`);
    ok(c.net.attempts().length === 0, `${n}: production was never contacted ${c.net.attempts().slice(0, 2).join(" | ")}`);
  }
} catch (e) { ok(false, "journey aborted: " + String(e && e.stack || e).slice(0, 600)); }
await browser.close(); await A.close();
console.log(`WSF shotgun journey: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
