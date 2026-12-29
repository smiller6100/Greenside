// RV2 — golfer journeys found in the second review, driven on the real running app (worker in miniflare + the built
// SPA; the harness blocks production on every context).
//   1  A round ended on this phone: opening its #/r/<code> link again says why it did not reopen and reopens it in one
//      tap (it used to show the Start screen with no explanation); opening its #/join/<code> link reopens it at once,
//      as typing the code in Home > Join always did.
//   2  Ryder Cup "Join with a Cup code": the submit button has a name and Enter in the field submits.
//   3  Cup setup with the default team names: the two assign-a-team buttons read "USA" and "Europe" (both used to
//      read "Team") and each is named for the golfer and the team.
//   4  The "Match complete" sheet waits until the scores stop changing: stepping the opponent's score through a
//      value that closes the match no longer covers the stepper with a margin the next tap changes.
//   5  Tournament "Start tournament" and "Finalize results" ask first (one tap used to do either); Cancel / Close
//      changes nothing.
//   node ux/rv2_golfer_app_test.mjs     (after npx vite build and the worker bundle; RV2_ROOT for a comparison build)
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import { startApp, sleep, shooter, PARS } from "./wsf_harness.mjs";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.env.RV2_ROOT || process.cwd(), PORT = await freePort(process.env.RV2_PORT);
const A = await startApp(ROOT, PORT); const shot = shooter(process.cwd());
console.log("RV2 golfer journeys (running app)");
const until = async (fn, ms = 10000) => { const t = Date.now(); let v; while (Date.now() - t < ms) { v = await fn(); if (v) return v; await sleep(100); } return v; };
const txt = async (loc) => (await loc.innerText()).replace(/\s+/g, " ").trim();
const browser = await chromium.launch();
const all = [];
const seeded = async (acct, seed = {}, o = {}) => { const D = await A.ctxFor(browser, acct, { w: 390, ...o }); all.push(D); // blockProduction(ctx) is applied by the harness
  await D.ctx.addInitScript((kv) => { if (sessionStorage.getItem("__rv2")) return; sessionStorage.setItem("__rv2", "1"); for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, v); }, seed); return D; };
const card = PARS.map((par, i) => ({ num: i + 1, par, yards: par === 3 ? 170 : par === 5 ? 520 : 380, si: i + 1 }));

try {
  // ================= 1. a round ended on this phone, and its own links =================
  const ev = await A.post("/api/round", null, { name: "Saturday", courseName: "Heron Point GC", customCard: { reason: "test scorecard" }, course: card, formats: { gross: true }, players: [{ id: "p1", name: "Dana Fox", hcp: 9 }, { id: "p2", name: "Lou Park", hcp: 15 }] });
  const EC = ev.code; ok(ev.s === 200 && /^[A-Z0-9]{4,}$/.test(EC || ""), `setup: an everyday round (${EC})`);
  const H = await seeded(null, { [`gs:me:${EC}`]: "p1", [`gs:claimed:${EC}`]: "1", [`gs:creator:${EC}`]: "1", [`gs:admin:${EC}`]: ev.adminToken });
  const hp = H.pg;
  const onRound = async () => (await until(async () => await hp.locator("nav.tabs button", { hasText: "Hole" }).count() === 1 && new RegExp(`#/r/${EC}`).test(hp.url()), 8000)) === true;
  await hp.goto(`${A.base}/#/r/${EC}`, { waitUntil: "domcontentloaded" });
  ok(await onRound(), "the round opens from its link");
  const endRound = async () => { await hp.getByRole("button", { name: "Leave round" }).click(); await hp.locator('[data-testid="leave-sheet"]').getByRole("button", { name: "End round" }).click(); await hp.waitForFunction(() => !/#\/r\//.test(location.hash)); };
  await sleep(500); await endRound();
  ok(await hp.evaluate((c) => localStorage.getItem(`gs:ended:${c}`) === "1", EC), "End round marks the round ended on this phone");
  ok(await hp.locator('[data-testid="ended-link"]').count() === 0, "leaving by End round shows no notice (nothing was opened)");
  // the link again
  await hp.goto(`${A.base}/#/r/${EC}`, { waitUntil: "domcontentloaded" });
  const note = hp.locator('[data-testid="ended-link"]');
  ok(await until(async () => await note.count() === 1), "opening the round's link again shows a notice on the Start screen");
  ok(await txt(note) === `You ended round ${EC} on this phone, so its link did not reopen it. Open round ${EC}`, `the notice says why and offers the way back in ("${await txt(note).catch(() => "")}")`);
  ok(await hp.locator("nav.tabs button", { hasText: "Hole" }).count() === 0 && await hp.locator(".seg.big").count() === 1, "the round itself did not reopen on its own (an old address restored by the phone must not reopen an ended round)");
  { const sizes = await note.locator("button").evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return Math.round(Math.min(r.width, r.height)); }));
    ok(sizes.length === 2 && sizes.every((x) => x >= 44), `its two controls are 44px targets (${sizes.join(",")})`);
    ok(await note.getByRole("button", { name: "Close" }).count() === 1, "it has a visible Close"); }
  await shot(hp, "rv2_ended_link_notice_390");
  await note.getByRole("button", { name: "Close" }).click();
  ok(await until(async () => await note.count() === 0) && await hp.evaluate((c) => localStorage.getItem(`gs:ended:${c}`) === "1", EC), "Close dismisses the notice and leaves the round ended");
  await hp.goto(`${A.base}/#/r/${EC}`, { waitUntil: "domcontentloaded" });
  await note.waitFor(); await note.getByRole("button", { name: `Open round ${EC}` }).click();
  ok(await onRound(), "Open round reopens it");
  ok(await hp.evaluate((c) => localStorage.getItem(`gs:ended:${c}`), EC) === null && await note.count() === 0, "and the round is no longer marked ended; the notice is gone");
  // the join link / QR
  await sleep(400); await endRound();
  await hp.goto(`${A.base}/#/join/${EC}`, { waitUntil: "domcontentloaded" });
  ok(await onRound(), "after End round, opening the round's join link reopens it at once");
  ok(await hp.evaluate((c) => localStorage.getItem(`gs:ended:${c}`), EC) === null, "the join link cleared the ended mark, as Home > Join does");

} catch (e) { FAIL++; console.log("  FAIL: aborted (1):", String(e && e.stack || e).slice(0, 500)); }
try {
  // ================= 2. Ryder Cup: join with a code =================
  await A.bankCourse({ name: "Kestrel Ridge Golf Club", where: "Madison, WI" });
  const DANA = await A.acct("Dana Captain");
  const C = await seeded(DANA); const cp = C.pg;
  await cp.goto(`${A.base}/#/cup`, { waitUntil: "domcontentloaded" });
  await cp.getByRole("button", { name: "Create a new Cup" }).click();
  await cp.locator("input.dash-pw").nth(0).fill("Default Names Cup");
  const defaults = [await cp.locator("input.dash-pw").nth(1).inputValue(), await cp.locator("input.dash-pw").nth(2).inputValue()];
  await cp.locator(".wsb-row", { hasText: "Choose course" }).click(); await cp.locator(".cp-sheet input").first().fill("Kestrel");
  await cp.locator(".cp-sheet .ag-row", { hasText: "Kestrel Ridge Golf Club" }).first().click();
  await cp.locator(".cp-tees button", { hasText: "Blue" }).click(); await cp.locator(".cp-sheet .ag-done").click();
  await cp.getByRole("button", { name: "Create the Cup" }).click(); await cp.waitForURL(/#\/cup\/[A-Z0-9]{4}/);
  const CODE = cp.url().split("#/cup/")[1].slice(0, 4);
  let st = await A.get(`/api/cup/${CODE}`);
  ok(st.teams.A.name === "Team USA" && st.teams.B.name === "Team Europe", `setup: a Cup created with the default team names (${st.teams.A.name} / ${st.teams.B.name}; form showed ${JSON.stringify(defaults)})`);
  const BO = await A.acct("Bo Blue"); const J = await seeded(BO); const jp = J.pg;
  await jp.goto(`${A.base}/#/cup`, { waitUntil: "domcontentloaded" });
  const field = jp.getByRole("textbox", { name: "Cup code", exact: true });
  ok(await until(async () => await field.count() === 1, 4000), "the Cup code field has a name");
  const go = jp.getByRole("button", { name: "Join the Cup" });
  ok(await go.count() === 1 && await go.isDisabled({ timeout: 1500 }).catch(() => false), "its submit button is named Join the Cup, and is off until a code is typed");
  { const b = await go.boundingBox({ timeout: 1500 }).catch(() => null); ok(!!b && b.width >= 44 && b.height >= 44, `the submit button is a 44px target (${b && Math.round(b.width)}x${b && Math.round(b.height)})`); }
  const raw = jp.locator(".pf-coderow input"); await raw.fill(CODE.toLowerCase()); await raw.press("Enter");
  ok(await until(async () => jp.url().endsWith(`#/cup/${CODE}`)), `Enter in the field opens the Cup (${jp.url().split("#")[1]})`);

  // ================= 3. assign-a-team buttons with the default names =================
  await cp.waitForSelector(".cuph-next"); await cp.locator(".cuph-next").click(); await cp.waitForSelector(".cuc-head");
  const tok = await cp.evaluate((c) => localStorage.getItem("gs:cup:" + c + ":token"), CODE);
  const K = await A.cupSock(CODE, tok);
  K.send({ type: "rosterAdd", players: [{ name: "Olly Opp", hcp: 0 }] });
  await until(async () => (await cp.locator(".cu-p").count()) === 2);
  const row = cp.locator(".cu-p", { hasText: "Olly Opp" });
  const labels = await row.locator(".cu-btns button:not(.cu-x)").allInnerTexts();
  ok(JSON.stringify(labels) === JSON.stringify(["USA", "Europe"]), `the two team buttons read USA and Europe (${JSON.stringify(labels)})`);
  ok(await cp.getByRole("button", { name: "Assign Olly Opp to Team USA" }).count() === 1 && await cp.getByRole("button", { name: "Assign Olly Opp to Team Europe" }).count() === 1, "each is named for the golfer and the full team name");
  await shot(cp, "rv2_cup_assign_team_390");
  await row.locator(".cu-btns button:not(.cu-x)").nth(1).click(); // the second button: Europe
  await cp.locator(".cu-p", { hasText: "Dana Captain" }).locator(".cu-btns button:not(.cu-x)").nth(0).click(); // the first: USA
  ok(await until(async () => { const s = await A.get(`/api/cup/${CODE}`); return s.roster.find((p) => p.name === "Olly Opp")?.team === "B" && s.roster.find((p) => p.name === "Dana Captain")?.team === "A"; }), "server: Europe's button put him on team B, USA's put her on team A");

  // ================= 4. Match complete waits for the scores to settle =================
  await cp.locator(".cuc-head", { hasText: "Schedule" }).click();
  await cp.locator(".cup-fmt", { hasText: "Singles" }).click(); await cp.getByRole("button", { name: "Add Singles" }).click();
  await cp.getByRole("button", { name: /Pair the rest by handicap/ }).click();
  ok(await until(async () => (await A.get(`/api/cup/${CODE}`)).matches.length === 1), "setup: one singles match, Dana v Olly");
  ok(await until(async () => /^Schedule & pairings 1 session · 1 match$/.test(await txt(cp.locator(".cuc-head", { hasText: "Schedule" }))), 3000), `the step reads "1 session · 1 match" (${await txt(cp.locator(".cuc-head", { hasText: "Schedule" }))})`);
  await cp.locator(".cuc-head", { hasText: "Start" }).click(); await cp.locator(".cupl-start").click();
  await until(async () => /Underway/.test(await txt(cp.locator(".cuc-head", { hasText: "Start" }))));
  st = await A.get(`/api/cup/${CODE}`); const M = st.matches[0], me = "acct_" + DANA.id, opp = M.sideB[0];
  // Dana wins the first nine holes (9 up), and has her score in on hole 10
  for (let h = 0; h < 9; h++) { await K.ack({ type: "score", matchId: M.id, slot: me, hole: h, value: PARS[h] - 1 }); await K.ack({ type: "score", matchId: M.id, slot: opp, hole: h, value: PARS[h] }); }
  await K.ack({ type: "score", matchId: M.id, slot: me, hole: 9, value: PARS[9] + 1 });
  await cp.getByRole("button", { name: "Back to the Cup" }).click(); await cp.waitForSelector(".cuph-next"); await cp.locator(".cuph-next").click(); await cp.waitForSelector(".oc-nav");
  const dest = (name) => cp.locator(".oc-nav button", { hasText: name }).click(); // P16 B-2: the full match status stands on the Scorecard, one tap from the hole
  ok(await until(async () => /\bHole\s*10\b/i.test(await txt(cp.locator("body")))), "her match opens on hole 10"); await dest("Scorecard"); await cp.waitForSelector(".hx-ms-head");
  ok(await until(async () => /^9 UP Dormie · 9 left/.test(await txt(cp.locator(".hx-ms-head")))), `her match is 9 UP and dormie (${await txt(cp.locator(".hx-ms-head"))})`); await dest("Hole");
  const up = cp.getByRole("button", { name: "Olly Opp score up" });
  const oppScore = async () => (await A.get(`/api/cup/${CODE}`)).matches[0].scores?.[opp]?.[9] ?? null;
  const done = cp.locator('[data-testid="match-complete"]');
  // tap towards the score he actually made; the value passed on the way halves the hole, which closes the match 9&8
  await up.click(); const first = await until(async () => await oppScore());
  for (let v = first; v < PARS[9] + 1; v++) { await up.click(); await until(async () => (await oppScore()) === v + 1); }
  ok(await oppScore() === PARS[9] + 1, `the hole is halved for the moment: both ${PARS[9] + 1} (${await oppScore()})`);
  ok(await until(async () => /9&8/.test(await txt(cp.locator(".hstd")))), `the line on the hole already reads the match as won 9&8 (${await txt(cp.locator(".hstd")).catch(() => "")})`);
  await sleep(700);
  ok(await done.count() === 0, "the Match complete sheet has NOT covered the stepper while the score is still being entered");
  ok(await up.isVisible() && await up.isEnabled(), "the stepper is still there to take the next tap");
  await up.click();
  ok(await until(async () => (await oppScore()) === PARS[9] + 2), "the next tap lands: his score on the hole is one more");
  await done.waitFor({ timeout: 8000 });
  const sheetText = await txt(done);
  ok(/Won 10&8/.test(sheetText) && !/9&8/.test(sheetText), `once the card is still, the sheet opens on the result as it stands: Won 10&8 (${sheetText.slice(0, 80)})`);
  ok(await done.getByRole("button", { name: "Close" }).count() === 1, "the sheet has its visible Close");
  await shot(cp, "rv2_match_complete_settled_390");
  K.close();

} catch (e) { FAIL++; console.log("  FAIL: aborted (2-4):", String(e && e.stack || e).slice(0, 500)); }
try {
  // ================= 5. Start tournament and Finalize results ask first =================
  const OWN = await A.acct("Sam Owner"), AVA = await A.acct("Ava Reed"), BEN = await A.acct("Ben Cole");
  const org = (await A.post("/api/org/create", OWN, { name: "Riverside CC" })).orgId;
  const COURSE = { customCard: { reason: "test scorecard" }, id: "wan1", name: "Wanaki Golf Course", where: "Menomonee Falls, WI", teeName: "Blue", layout: "18", holeNums: PARS.map((_, i) => i + 1), pars: PARS, si: PARS.map((_, i) => i + 1), yards: PARS.map(() => 380), rating: 72.3, slope: 131 };
  const T = (await A.post(`/api/org/${org}/tournament`, OWN, { cfg: { name: "Club Medal", startsAt: Date.now() + 3600000, course: COURSE, format: "gross", groupSize: 2 } })).code;
  const adm = (b) => A.post(`/api/org/${org}/tournament/${T}/admin`, OWN, b); const tview = async () => A.get(`/api/tournament/${T}`, OWN);
  await adm({ action: "publish" }); const pids = [];
  for (const g of [AVA, BEN]) pids.push((await A.post(`/api/tournament/${T}/register`, g, { name: g.name, hcpIndex: 8 })).pid);
  await adm({ action: "drawGroups" });
  ok((await tview()).status === "registration" && pids.every(Boolean), `setup: a club tournament with two entrants, registration open (${(await tview()).status})`);
  const S = await seeded(OWN); const sp = S.pg;
  await sp.goto(`${A.base}/#/t/${T}?cm=${org}`, { waitUntil: "domcontentloaded" }); await sp.getByRole("tab", { name: /Manage/ }).click();
  const ask = sp.locator("[data-testid=m9-ask-confirm]");
  await sp.getByRole("button", { name: "Start tournament" }).click();
  ok(await until(async () => await ask.count() === 1, 4000), "Start tournament asks first");
  ok(await txt(ask).catch(() => "") === "Start the tournament? Registration closes, anyone not yet in a group is seated, and the rules and handicaps are locked for the event. Start tournamentCancel", `the dialog says what starting does (${await txt(ask).catch(() => "")})`);
  await ask.getByRole("button", { name: "Cancel" }).click({ timeout: 3000 }).catch(() => {}); await sleep(400);
  ok((await tview()).status === "registration", `Cancel starts nothing (${(await tview()).status})`);
  if ((await tview()).status === "registration") { await sp.getByRole("button", { name: "Start tournament" }).click(); await ask.getByRole("button", { name: "Start tournament" }).click(); }
  ok(await until(async () => (await tview()).status === "in_progress"), "confirming starts it");
  // both cards complete, through each golfer's own seat
  for (const [i, g] of [AVA, BEN].entries()) { const sk = (await A.post(`/api/tournament/${T}/play`, g, {})).sk; const sc = await A.scorer(T, pids[i], sk); for (let h = 1; h <= 18; h++) await sc.score(pids[i], h, PARS[h - 1] + i); sc.close(); }
  ok(await until(async () => ((await tview()).unsettled || []).length === 0), "setup: every card is complete");
  await sp.reload({ waitUntil: "domcontentloaded" }); await sp.getByRole("tab", { name: /Manage/ }).click();
  await until(async () => /All cards complete/.test(await txt(sp.locator(".tn-step-card"))));
  await sp.getByRole("button", { name: "Finalize results" }).click();
  ok(await until(async () => await ask.count() === 1, 4000), "Finalize results asks first");
  ok(await txt(ask).catch(() => "") === "Finalize the results? This publishes the official results and locks them. A correction afterwards needs a reason and publishes a new official version. Finalize resultsCancel", `the dialog says the results are published and locked (${await txt(ask).catch(() => "")})`);
  await ask.getByRole("button", { name: "Close" }).click({ timeout: 3000 }).catch(() => {}); await sleep(400);
  ok((await tview()).status === "in_progress", `closing the dialog publishes nothing (${(await tview()).status})`);
  await shot(sp, "rv2_tournament_finalize_confirm_390");
  if ((await tview()).status === "in_progress") { await sp.getByRole("button", { name: "Finalize results" }).click(); await ask.getByRole("button", { name: "Finalize results" }).click(); }
  ok(await until(async () => (await tview()).status === "finalized"), "confirming publishes the official results");
  ok(await until(async () => /Official results published/.test(await txt(sp.locator(".tn-step-card")))), "the step card reads Official results published");

  for (const D of all) { ok(D.errs.length === 0 && D.dialogs.length === 0, `no page errors or native dialogs (${[...D.errs, ...D.dialogs].join(" | ").slice(0, 200)})`); ok(D.net.attempts().length === 0, `production was never contacted (${D.net.attempts().join(", ")})`); }
} catch (e) { FAIL++; console.log("  FAIL: aborted:", String(e && e.stack || e).slice(0, 700)); }
await browser.close(); await A.close();
console.log(`\n${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0);
