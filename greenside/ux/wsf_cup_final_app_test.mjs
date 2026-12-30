// WSF — running-app journey: a Ryder Cup from setup to its final, on the real backend (miniflare: real CupEvent,
// accounts and catalog; sockets through the proxy). Every step a person takes is taken in the app; only the holes after
// the first are entered through the Cup socket with the commissioner's own credential (what his phone sends).
//   1  create: a signed-out visitor is asked to sign in (no create form); the commissioner (account) names the event
//      and teams, reads the scoring choices (each with a one-line description), picks Gross, picks the course from the
//      shared catalog, and creates the Cup -> lands on the Cup with "Continue setup"
//   2  setup: one page, five steps with status. A golfer opens the invite link signed out -> "Sign in to join this Cup"
//      (no join form); signed in -> joins by name; the commissioner assigns teams with 44px buttons; removing a golfer
//      is a named 44px control that asks first (Cancel keeps them)
//   3  schedule: add a Singles session ("1 session · add pairings"), pair by handicap, start the session
//   4  scoring: the commissioner's own match from the Cup's next-action card; hole 1 on the pad -> "Reds 1 UP";
//      his match finishes 3&2, the other is stopped after 3 holes with Blues 1 UP
//   5  final: Finalize asks what to do with the match under way (Halve / Leader wins, 44px, with a Close X); Halve ->
//      Reds 1½ – ½ Blues; the final card names the winner, each match result ("3&2", "Halved · stopped") and the policy
//   6  the golfer's phone shows the same final without a reload; her next-action card no longer offers scoring
//   + no native dialogs, no page errors, no production contact, no horizontal scroll at 390 and 1280; evidence in
//     docs/review/p12/final/ (SHOTS=0 skips)
// Port: WSF_CUP_PORT (default 26231).
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import { startApp, sleep, noHScroll, shooter, PARS } from "./wsf_harness.mjs";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), PORT = await freePort(process.env.WSF_CUP_PORT);
const A = await startApp(ROOT, PORT); const shot = shooter(ROOT);
console.log("WSF Ryder Cup: setup -> invite -> pairings -> scoring -> final (running app)");
const until = async (fn, ms = 12000) => { const t = Date.now(); let v; while (Date.now() - t < ms) { v = await fn(); if (v) return v; await sleep(150); } return v; };
const txt = async (loc) => (await loc.innerText()).replace(/\s+/g, " ").trim();
const box = async (loc) => { const b = await loc.boundingBox(); return b ? { w: Math.round(b.width), h: Math.round(b.height) } : { w: 0, h: 0 }; };
await A.bankCourse({ name: "Kestrel Ridge Golf Club", where: "Madison, WI" });
const DANA = await A.acct("Dana Captain"), BO = await A.acct("Bo Blue");
const browser = await chromium.launch();
const O = await A.ctxFor(browser, DANA, {}), G = await A.ctxFor(browser, BO, {}), N = await A.ctxFor(browser, null, {});
const pg = O.pg, bp = G.pg, np = N.pg;
let CODE = "", W;
const cstate = () => A.get(`/api/cup/${CODE}`);
try {
  // ---- 1. create ----
  await np.goto(`${A.base}/#/cup`, { waitUntil: "domcontentloaded" });
  await np.getByRole("button", { name: "Create a new Cup" }).click();
  await np.waitForSelector("[data-testid=cup-account-required]");
  ok(/Sign in to create a Ryder Cup/.test(await txt(np.locator("[data-testid=cup-account-required]"))) && await np.locator("input[placeholder^='e.g. Fall']").count() === 0, "signed out: creating a Cup asks for a GS2 account; there is no create form");
  await pg.goto(`${A.base}/#/cup`, { waitUntil: "domcontentloaded" });
  await pg.getByRole("button", { name: "Create a new Cup" }).click();
  await pg.locator("input.dash-pw").nth(0).fill("Kestrel Cup"); await pg.locator("input.dash-pw").nth(1).fill("Reds"); await pg.locator("input.dash-pw").nth(2).fill("Blues");
  ok(/RULES Match play · Net off low · putts & fairways Recommended for most trips Change/i.test(await txt(pg.locator("body"))), "the rules are one summarised line with the recommended defaults; details only on Change");
  await pg.locator(".wsb-row", { hasText: "Match play" }).click();
  const methods = (await pg.locator(".cup-method").allInnerTexts()).map((s) => s.replace(/\s+/g, " ").trim());
  ok(JSON.stringify(methods) === JSON.stringify([
    "Match play 1 point per match — win the 18-hole match, win the point",
    "Nassau (3 points) Front 9, back 9 and total 18 each a point; a tied nine goes to the hardest-hole winner",
    "Net off low Low handicap plays scratch; others get the difference",
    "Full net Everyone gets their full course-handicap strokes",
    "Gross No handicaps — pure low score wins",
    "Track player stats Putts & fairways in Singles and Four-Ball",
    "Scores only Just match results"]), `every scoring choice carries its own plain description (${methods.length})`);
  const mh = await Promise.all((await pg.locator(".cup-method").all()).map((b) => box(b)));
  ok(mh.every((b) => b.h >= 44), `each choice is a 44px target (${mh.map((b) => b.h).join(",")})`);
  await pg.locator(".cup-method", { hasText: "Gross" }).click();
  await pg.locator(".wsb-row", { hasText: "Choose course" }).click(); await pg.locator(".cp-sheet input").first().fill("Kestrel");
  await pg.locator(".cp-sheet .ag-row", { hasText: "Kestrel Ridge Golf Club" }).first().click();
  await pg.locator(".cp-tees button", { hasText: "Blue" }).click(); await pg.locator(".cp-sheet .ag-done").click();
  await shot(pg, "wsf_cup_create_390", true);
  await pg.getByRole("button", { name: "Create the Cup" }).click(); await pg.waitForURL(/#\/cup\/[A-Z0-9]{4}/);
  CODE = pg.url().split("#/cup/")[1].slice(0, 4);
  await pg.waitForSelector(".cuph-next");
  ok(/COMMISSIONER · 1 OF 5 READY Players & teams 1 in · 1 to assign Continue setup/i.test(await txt(pg.locator(".cuph-next"))), `the new Cup's one next action is "Continue setup" (${await txt(pg.locator(".cuph-next"))})`);
  let st = await cstate();
  ok(st.name === "Kestrel Cup" && st.method === "gross" && st.teams.A.name === "Reds" && st.teams.B.name === "Blues" && st.course?.name === "Kestrel Ridge Golf Club" && st.course.holes.length === 18 && st.course.holes[0].par === PARS[0] && st.roster.length === 1, "server: the Cup has its teams, gross match play, the catalog card and the commissioner on the roster");

  // ---- 2. setup: invite, join, teams ----
  await pg.locator(".cuph-next").click(); await pg.waitForSelector(".cuc-head");
  const steps = (await pg.locator(".cuc-head").allInnerTexts()).map((s) => s.replace(/\s+/g, " ").trim());
  ok(steps.length === 7 && /^Event settings Match play · Gross$/.test(steps[0]) && /^Commissioners Dana$/.test(steps[1]) && /^Course & tees Kestrel Ridge Golf Club · Blue tees · 18 holes$/.test(steps[2]) && /^Players & teams 1 in · 1 to assign$/.test(steps[3]) && /^Schedule & pairings Add sessions$/.test(steps[4]) && /^Start & monitor /.test(steps[5]) && /^Finalize the Cup After the last match$/.test(steps[6]), `setup is one page of steps, each with its status (${steps.join(" | ")})`);
  const tok = await pg.evaluate((c) => localStorage.getItem("gs:cup:" + c + ":token"), CODE);
  const K = await A.cupSock(CODE, tok); K.send({ type: "inviteGet" });
  const INV = (await K.waitFor((m) => m.type === "invite"))?.token;
  ok(!!INV, "the commissioner's invite link exists");
  await np.goto(`${A.base}/#/cup/${CODE}?invite=${INV}`, { waitUntil: "domcontentloaded" });
  await np.waitForSelector("[data-testid=cup-join-account-required]");
  ok(/Sign in to join this Cup/.test(await txt(np.locator("[data-testid=cup-join-account-required]"))) && await np.locator(".cup-join").count() === 0, "invite link, signed out: Sign in to join this Cup; no join form");
  await bp.goto(`${A.base}/#/cup/${CODE}?invite=${INV}`, { waitUntil: "domcontentloaded" });
  await bp.waitForSelector(".cup-join");
  ok(await bp.locator(".cup-join input").first().inputValue() === "Bo Blue", "invite link, signed in: the join form already has her account name");
  await bp.locator(".cup-join input[aria-label='Handicap index']").fill("0"); await bp.locator(".cup-join button[aria-label=Join]").click();
  await bp.waitForSelector(".cup-waiting");
  ok(/You're in as Bo Blue — waiting to be assigned a team\./.test(await txt(bp.locator(".cup-waiting"))), "she is in, and told she is waiting for a team");
  st = await cstate();
  ok(st.roster.length === 2 && st.roster.some((p) => p.id === "acct_" + BO.id) && !st.roster.some((p) => /guest/i.test(p.id)), "server: her seat is her account's; the signed-out visitor is not on the roster");
  // two more golfers from the commissioner's roster (his own credential), plus one added by mistake
  K.send({ type: "rosterAdd", players: [{ name: "Rae Red", hcp: 0 }, { name: "Bea Blue", hcp: 0 }, { name: "Wrong Person", hcp: 20 }] });
  await until(async () => (await pg.locator(".cu-p").count()) === 5);
  const sizes = await pg.locator(".cu-btns button").evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return Math.round(Math.min(r.width, r.height)); }));
  ok(sizes.length === 15 && sizes.every((s) => s >= 44), `assign-a-team and remove buttons are 44px targets (min ${Math.min(...sizes)})`);
  const rm = pg.getByRole("button", { name: "Remove Wrong Person from the Cup" });
  ok(await rm.count() === 1, "the remove control is named for the golfer it removes");
  await rm.click();
  const dlg = pg.locator("[data-testid=m9-ask-confirm]"); await dlg.waitFor();
  ok(/Remove golfer/.test(await txt(dlg)) && /Remove Wrong Person from this Cup\? They can be invited again later\./.test(await txt(dlg)) && (await box(dlg.getByRole("button", { name: "Close" }))).h >= 44, "removing asks first, in the app's own dialog with a Close X");
  await dlg.getByRole("button", { name: "Cancel" }).click(); await dlg.waitFor({ state: "detached" });
  ok((await cstate()).roster.length === 5, "Cancel keeps the golfer");
  await rm.click(); await dlg.waitFor(); await dlg.getByRole("button", { name: "Remove", exact: true }).click();
  ok(await until(async () => (await cstate()).roster.length === 4), "Remove takes them off the roster");
  const assign = async (name, team) => { await pg.locator(".cu-p", { hasText: name }).locator(".cu-btns button", { hasText: team }).click(); await until(async () => (await pg.locator(".cu-p", { hasText: name }).count()) === 0); };
  await assign("Dana Captain", "Reds"); await assign("Rae Red", "Reds"); await assign("Bo Blue", "Blues"); await assign("Bea Blue", "Blues");
  ok(/^Players & teams 4 players · all on teams$/.test(await txt(pg.locator(".cuc-head", { hasText: "Players & teams" }))), "Players & teams: 4 players · all on teams");
  await shot(pg, "wsf_cup_setup_teams_390", true);

  // ---- 3. schedule and pairings ----
  await pg.locator(".cuc-head", { hasText: "Schedule" }).click();
  const fm = (await pg.locator(".cup-fmt").allInnerTexts()).map((s) => s.replace(/\s+/g, " ").trim());
  ok(JSON.stringify(fm) === JSON.stringify(["Four-Ball 2v2 · each plays own ball, best counts", "Foursomes 2v2 · one ball, alternate shot", "Singles 1v1 match", "Scramble 2v2 · one ball, team scramble"]), "each session format says how it is played");
  await pg.locator(".cup-fmt", { hasText: "Singles" }).click(); await pg.getByRole("button", { name: "Add Singles" }).click();
  await pg.getByRole("button", { name: /Pair the rest by handicap/ }).waitFor();
  ok(/^Schedule & pairings 1 session · add pairings$/.test(await txt(pg.locator(".cuc-head", { hasText: "Schedule" }))), `step status: "1 session · add pairings" (${await txt(pg.locator(".cuc-head", { hasText: "Schedule" }))})`);
  ok(/Kestrel Ridge Golf Club · Blue tees · 6,7\d\d yds · Par 72 · 72\.3\/131 · 18 holes/.test(await txt(pg.locator("body"))), "the session shows the course it is played on: tees, yards, par, rating/slope");
  await pg.getByRole("button", { name: /Pair the rest by handicap/ }).click();
  ok(await until(async () => (await cstate()).matches.length === 2) && await until(async () => /^Schedule & pairings 1 session · 2 matches$/.test(await txt(pg.locator(".cuc-head", { hasText: "Schedule" })))), "pair by handicap: 2 matches, everyone paired");
  await pg.locator(".cuc-head", { hasText: "Start" }).click(); await pg.locator(".cupl-start").click();
  ok(await until(async () => /^Start & monitor Underway$/.test(await txt(pg.locator(".cuc-head", { hasText: "Start" })))), "Start session: the step reads Underway");
  st = await cstate();
  const meId = "acct_" + DANA.id, M1 = st.matches.find((m) => m.sideA.includes(meId)), M2 = st.matches.find((m) => m.id !== M1.id);
  const opp = M1.sideB[0], oppName = st.roster.find((p) => p.id === opp).name.split(" ")[0];

  // ---- 4. scoring ----
  await pg.getByRole("button", { name: "Back to the Cup" }).click(); await pg.waitForSelector(".cuph-next");
  ok(new RegExp(`YOUR MATCH · UP NEXT Tee off vs ${oppName} Reds Singles · Singles Start match`, "i").test(await txt(pg.locator(".cuph-next"))), `the Cup's one next action is now his own match (${await txt(pg.locator(".cuph-next"))})`);
  ok(/REDS 0 VS .*BLUES 0/i.test(await txt(pg.locator("body"))) && /1½ to win/.test(await txt(pg.locator("body"))), "scoreboard: 0 - 0, 1½ to win");
  await pg.locator(".cuph-next").click(); await pg.waitForSelector(".oc-nav"); const dest = (name) => pg.locator(".oc-nav button", { hasText: name }).click(); // P16 B-2: the full match status stands on the Scorecard
  await until(async () => /\bHole \d+\b/.test(await txt(pg.locator("body")))); // "Loading hole" stands until the card is here; the first hole named must be the right one
  ok(/Hole 1 Par 4 · SI 7/.test(await txt(pg.locator("body"))), "his match opens on hole 1 of the Cup's card (par 4, SI 7)");
  await pg.getByRole("button", { name: "Dana Captain score down" }).click(); // from blank: one under par
  const oppFull = st.roster.find((p) => p.id === opp).name;
  await pg.getByRole("button", { name: `${oppFull} score down` }).click(); await pg.getByRole("button", { name: `${oppFull} score up` }).click(); // 3, then 4
  ok(await until(async () => { const m = (await cstate()).matches.find((x) => x.id === M1.id); return m.scores?.[meId]?.[0] === 3 && m.scores?.[opp]?.[0] === 4; }), "hole 1 entered on the pad reaches the server: 3 v 4");
  await dest("Scorecard"); await pg.waitForSelector(".hx-ms-head");
  ok(await until(async () => /^1 UP thru 1 · 17 left Dana v /.test(await txt(pg.locator(".hx-ms-head")))), `the match header reads 1 UP thru 1 · 17 left (${await txt(pg.locator(".hx-ms-head"))})`);
  // the rest of his match: he wins holes 2 and 3 too, then halves through 16 -> 3&2. Match 2: Blues 1 UP thru 3, then stopped.
  for (let h = 1; h < 16; h++) { await K.ack({ type: "score", matchId: M1.id, slot: meId, hole: h, value: PARS[h] - (h < 3 ? 1 : 0) }); await K.ack({ type: "score", matchId: M1.id, slot: opp, hole: h, value: PARS[h] }); }
  for (let h = 0; h < 3; h++) { await K.ack({ type: "score", matchId: M2.id, slot: M2.sideA[0], hole: h, value: PARS[h] + (h === 2 ? 1 : 0) }); await K.ack({ type: "score", matchId: M2.id, slot: M2.sideB[0], hole: h, value: PARS[h] }); }
  const done = pg.locator("[data-testid=match-complete]"); await done.waitFor();
  ok(/^Won 3&2 Final Dana v /.test(await txt(pg.locator(".hx-ms-head"))), `his match is over after 16 holes, without a reload: "Won 3&2 Final" (${await txt(pg.locator(".hx-ms-head"))})`);
  ok(new RegExp(`REDS · SINGLES Won 3&2 v ${oppName} · 16 of 18 holes — closed out early`, "i").test(await txt(done)), `the completion card says how it ended (${(await txt(done)).slice(0, 90)})`);
  await done.getByRole("button", { name: "Back to the Cup" }).click(); await pg.waitForSelector(".cuph");
  const hub = await txt(pg.locator("body"));
  ok(/REDS 1 LIVE 2 pts BLUES 0 Confirmed Projected 1–1 1½ to win Reds need ½ to win · Blues can't reach 1½ · 1 left/i.test(hub), `scoreboard: Reds 1 - 0 Blues confirmed, projected 1-1 with the live match, and what each side still needs (${hub.slice(0, 160)})`);
  await shot(pg, "wsf_cup_live_390", true);

  // ---- 5. finalize ----
  await pg.getByRole("button", { name: "Setup", exact: true }).click(); await pg.waitForSelector(".cuc-head");
  if (!(await pg.locator(".cupl-finalbtn").isVisible().catch(() => false))) await pg.locator(".cuc-head", { hasText: "Finalize" }).click();
  await pg.locator(".cupl-finalbtn").click();
  const pol = pg.locator(".cup9-pol"); await pol.waitFor();
  const ask = await txt(pg.locator(".cupl-final"));
  ok(/^1 match isn't final Say why you're finalizing early \(e\.g\. weather\) — it's recorded\. 1 match is under way Halve them ½ point each Leader wins The side ahead takes the point; all square is halved Finalize the Cup Cancel( Correct a result)?$/.test(ask), `Finalize says what is unfinished and asks how to settle it, in plain words (${ask})`);
  ok((await Promise.all((await pol.locator(".cup9-pol-opt").all()).map(box))).every((b) => b.h >= 44) && await pol.locator(".cup9-pol-opt[aria-checked=true]").count() === 1, "the two choices are 44px radio buttons, one selected");
  ok(await pg.locator(".cupl-final button.primary").isDisabled(), "finalizing early needs a reason first (the button is disabled until one is given)");
  await pg.locator(".cupl-final input[placeholder=Reason]").fill("Darkness");
  await shot(pg, "wsf_cup_finalize_policy_390");
  await pol.getByRole("radio", { name: /Halve them/ }).click();
  await pg.locator(".cupl-final button.primary").click();
  st = await until(async () => { const s = await cstate(); return s.finalizedAt ? s : null; });
  ok(!!st && st.unfinished === "halve", "server: the Cup is final, unfinished matches halved");
  await pg.getByRole("button", { name: "Back to the Cup" }).click();
  const fin = pg.locator("[data-testid=cup-final]"); await fin.waitFor();
  const board = await txt(pg.locator(".cupsb"));
  ok(/^Reds win the Cup REDS 1½ FINAL BLUES ½ Final · 2 of 2 points awarded$/i.test(board), `the scoreboard is the final result only: no "Projected", no "to win" (${board})`);
  const ft = await txt(fin);
  ok(/^Final results Locked by the commissioner Matches still under way at the finish were halved, ½ point each\. TOP POINTS · a pairs result counts for both partners Dana Captain ?you 1–0–0 1 /i.test(ft), `the final card: locked, how the stopped match was settled, top points (${ft.slice(0, 200)})`);
  const cards = (await pg.locator(".cx-match").allInnerTexts()).map((s) => s.replace(/\s+/g, " ").trim());
  ok(cards.length === 2 && cards.some((c) => /3&2 Reds win/.test(c)) && cards.some((c) => /Halved Stopped thru 3 · halved, ½ each/.test(c)), `each match says how it ended: "3&2 Reds win" and "Stopped thru 3 · halved, ½ each" (${cards.join(" | ")})`);
  ok(await pg.locator(".cuph-next", { hasText: /Start match|Continue scoring|Tee off/ }).count() === 0, "no scoring action is offered once the Cup is final");
  ok(await noHScroll(pg), "final at 390: no horizontal scroll");
  await shot(pg, "wsf_cup_final_390", true);

  // ---- 6. the golfer's phone, without a reload ----
  ok(await until(async () => (await bp.locator("[data-testid=cup-final]").count()) === 1), "the golfer's phone shows the final without a reload");
  const bt = await txt(bp.locator("[data-testid=cup-final]"));
  ok(/were halved, ½ point each\./.test(bt) && /^Reds win the Cup REDS 1½ FINAL BLUES ½ Final · 2 of 2 points awarded$/i.test(await txt(bp.locator(".cupsb"))), `the same result and the same explanation on her phone (${bt.slice(0, 100)})`);
  ok(await bp.getByRole("button", { name: "Setup", exact: true }).count() === 0, "a golfer has no Setup");
  W = await A.ctxFor(browser, BO, { w: 1280 });
  await W.pg.goto(`${A.base}/#/cup/${CODE}`, { waitUntil: "domcontentloaded" }); await W.pg.waitForSelector("[data-testid=cup-final]");
  ok(/REDS 1½ FINAL BLUES ½/i.test(await txt(W.pg.locator(".cupsb"))) && await noHScroll(W.pg), "1280: the final card, no horizontal scroll");
  await shot(W.pg, "wsf_cup_final_1280", true);
  K.close();
  for (const [n, c] of [["commissioner", O], ["golfer", G], ["signed out", N], ["golfer wide", W]]) {
    ok(c.errs.length === 0, `${n}: no page errors ${c.errs.slice(0, 2).join(" | ")}`);
    ok(c.dialogs.length === 0, `${n}: no native browser dialogs ${c.dialogs.join(" | ")}`);
    ok(c.net.attempts().length === 0, `${n}: production was never contacted ${c.net.attempts().slice(0, 2).join(" | ")}`);
  }
} catch (e) { if (process.env.WSF_DEBUG) { for (const [n, c] of [["o", O], ["g", G], ["n", N]]) { await c.pg.screenshot({ path: `${process.env.WSF_DEBUG}/cup_abort_${n}.png` }).catch(() => {}); console.log(n, c.pg.url(), (await c.pg.locator("body").innerText().catch(() => "")).slice(0, 500).replace(/\s+/g, " ")); } } ok(false, "journey aborted: " + String(e && e.stack || e).slice(0, 700)); }
await browser.close(); await A.close();
console.log(`WSF Cup journey: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
