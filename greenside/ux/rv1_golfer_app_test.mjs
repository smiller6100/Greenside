// RV1 — golfer journeys found broken in review, driven on the real running app (worker in miniflare + the built SPA,
// production blocked by the harness on every context).
//   1  Outing sign-up: the join sheet offers the organizer's foursomes (not Group 1-36), invents no handicap (it
//      used to pre-fill 12), pre-fills the signed-in golfer's own name and entered index, and the round itself
//      refuses a group the outing does not have.
//   2  Scramble outing on a mapped hole: the hole view's score dock records the TEAM score for the golfer's group
//      (it used to write an individual score the scramble board never reads).
//   3  Green distances: a hole with only a green centre shows the centre distance alone; front and back appear
//      only where a green outline is mapped (they used to repeat the centre figure).
//   4  History: "Open live view" and "Edit scores" on a round ended on this phone open the round (they used to
//      land on the Start screen).
//   node ux/rv1_golfer_app_test.mjs     (after npx vite build and the worker bundle; RV1_DIST / RV1_ROOT for a comparison build)
import { join } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import { startApp, sleep, shooter } from "./wsf_harness.mjs";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.env.RV1_ROOT || process.cwd(), PORT = await freePort(process.env.RV1_PORT);
const A = await startApp(ROOT, PORT); const shot = shooter(process.cwd());
console.log("RV1 golfer journeys (running app)");
const until = async (fn, ms = 10000) => { const t = Date.now(); let v; while (Date.now() - t < ms) { v = await fn(); if (v) return v; await sleep(120); } return v; };
const txt = async (loc) => (await loc.innerText()).replace(/\s+/g, " ").trim();
const stateOf = async (code) => { const d = await A.get(`/api/round/${code}`); return d.state || d; };

// One course: 18 holes, hole 1 mapped with tee + green CENTRE only, hole 2 with a green outline as well.
const LAT0 = 43.17, LNG0 = -88.145, YD = 111320 * 1.0936133;
const PARS = [4, 5, 4, 3, 4, 4, 5, 4, 4, 4, 5, 4, 3, 4, 4, 5, 4, 4];
const card = PARS.map((par, i) => ({ num: i + 1, par, yards: par === 3 ? 170 : par === 5 ? 520 : 380, si: i + 1 }));
const holes = card.map((c, i) => {
  const tee = [LAT0 + i * 0.006, LNG0], g = [tee[0] + (c.yards - 10) / YD, LNG0], d = 14 / YD, e = 0.00016;
  const h = { ref: c.num, par: c.par, tee, greenC: g, line: [tee, g], fairways: [], rough: [], tees: [], hazards: [], teeToGreenYds: c.yards - 10 };
  return i === 0 ? h : { ...h, green: [[g[0] - d, g[1] - e], [g[0] - d, g[1] + e], [g[0] + d, g[1] + e], [g[0] + d, g[1] - e]] };
});
const holemap = { available: true, counts: { holes: 18 }, holes };
const browser = await chromium.launch();
async function device(acct, seed = {}) {
  const D = await A.ctxFor(browser, acct, { w: 390 }); // blockProduction(ctx) is applied by the harness
  await D.ctx.route(/\/api\/holemap/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(holemap) }));
  await D.ctx.addInitScript((kv) => { if (sessionStorage.getItem("__rv1")) return; sessionStorage.setItem("__rv1", "1"); for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, v); }, seed);
  return D;
}
const framed = (pg) => pg.waitForFunction(() => !document.querySelector(".glmap-framing"), null, { timeout: 25000 }).catch(() => {});
const roundBody = (o) => ({ courseName: "Heron Point GC", customCard: { reason: "test scorecard" }, lat: LAT0, lng: LNG0, teeName: "White", course: card, formats: { gross: true }, ...o });

// ================= 1. outing sign-up =================
const outing = await A.post("/api/round", null, roundBody({ name: "Charity Scramble", outing: true, roundType: "outing", teamMode: "scramble", groupCount: 3, handicapMode: "perhole", players: [] }));
ok(outing.s === 200 && !!outing.code && (await stateOf(outing.code)).groupCount === 3, `setup: a scramble outing with three foursomes (${outing.code})`);
const OC = outing.code;
const P = await device(null);
await P.pg.goto(`${A.base}/#/r/${OC}`, { waitUntil: "domcontentloaded" });
const sheet = P.pg.locator('[data-testid="join-sheet"]'); await sheet.waitFor();
ok((await txt(sheet)).includes("Join the outing"), "a golfer opening the outing link is asked to join");
{ const opts = await sheet.locator("select option").allInnerTexts();
  ok(JSON.stringify(opts) === JSON.stringify(["Group 1", "Group 2", "Group 3"]), `the foursome list is the organizer's three (${opts.length}: ${opts.slice(0, 5).join(", ")}${opts.length > 5 ? " ..." : ""})`);
  const hv = await sheet.locator('input[type="number"]').inputValue();
  ok(hv === "", `the handicap starts blank: none is invented for a golfer the app knows nothing about ("${hv}")`);
  ok((await sheet.locator('input[placeholder="Your name"]').inputValue()) === "", "a guest's name starts blank");
  const tiny = await sheet.locator("button, select, input").evaluateAll((els) => els.filter((el) => el.offsetParent && !el.disabled).map((el) => { let r = el.getBoundingClientRect(); const lab = el.closest("label"); if (lab) { const lr = lab.getBoundingClientRect(); if (lr.height > r.height) r = lr; } return Math.round(r.height); }).filter((h) => h < 44));
  ok(tiny.length === 0, `every control on the join sheet is at least 44px tall (${tiny.join(",")})`);
  ok(await sheet.getByRole("button", { name: "Close" }).count() === 1, "the sheet has its visible Close"); }
await shot(P.pg, "rv1_outing_join_390");
await sheet.locator("select").selectOption("2");
await sheet.locator('input[placeholder="Your name"]').fill("Pat Lee");
await sheet.getByRole("button", { name: "Join Group 2" }).click();
const pat = await until(async () => (await stateOf(OC)).players?.find((p) => p.name === "Pat Lee"));
ok(pat && pat.group === "2" && pat.hcp === 0, `Pat joins Group 2 with no handicap (plays as scratch): ${JSON.stringify(pat && { group: pat.group, hcp: pat.hcp })}`);

// a signed-in golfer with an entered index, following a link to a foursome the outing does not have
const ROB = await A.acct("Robin Vale");
const R = await device(ROB, { "gs:hcpSeed": JSON.stringify({ index: 7.4, at: Date.now() }) });
await R.pg.goto(`${A.base}/#/r/${OC}-9`, { waitUntil: "domcontentloaded" });
{ const sh = R.pg.locator('[data-testid="join-sheet"]'); await sh.waitFor(); const t = await txt(sh);
  ok(t.includes("Join the outing") && !/Join Group 9/.test(t) && (await sh.locator("select option").count()) === 3, `a link to Group 9 of a three-foursome outing asks which foursome instead of joining a ninth ("${t.slice(0, 70)}")`);
  ok((await sh.locator('input[placeholder="Your name"]').inputValue()) === "Robin Vale", "the signed-in golfer's name is filled in");
  ok((await sh.locator('input[type="number"]').inputValue()) === "7", "the handicap offered is the golfer's own entered index (7.4 -> 7)");
  await sh.getByRole("button", { name: "Join Group 1" }).click(); }
const rob = await until(async () => (await stateOf(OC)).players?.find((p) => p.name === "Robin Vale"));
ok(rob && rob.group === "1" && rob.hcp === 7, `Robin joins Group 1 at 7: ${JSON.stringify(rob && { group: rob.group, hcp: rob.hcp })}`);
// the round itself refuses a foursome beyond the organizer's
{ const ws = (await A.mf.dispatchFetch(`${A.base}/api/round/${OC}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; const inbox = []; ws.accept(); ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  await sleep(60); ws.send(JSON.stringify({ type: "addPlayer", id: "uoutside1", name: "Group Nine", hcp: 3, group: "9" }));
  const refused = await until(() => inbox.find((m) => m.type === "joinRefused"), 4000);
  ws.send(JSON.stringify({ type: "addPlayer", id: "uinside01", name: "Group Three", hcp: 3, group: "3" }));
  const st = await until(async () => { const s = await stateOf(OC); return s.players.some((p) => p.id === "uinside01") ? s : null; });
  ok(refused && refused.reason === "no-such-group" && refused.groups === 3 && st && !st.players.some((p) => p.id === "uoutside1"), `the round refuses a self-join to Group 9 and accepts Group 3 (${JSON.stringify(refused)})`);
  try { ws.close(); } catch { /* */ } }

// ================= 2. scramble: the hole view records the team score =================
const row = (l) => P.pg.locator(".gp-dist .dist-row", { has: P.pg.locator(`span:text-is("${l}")`) }); // the B / C / F distance rows
await P.pg.locator("nav.tabs button", { hasText: "Hole" }).click();
await P.pg.waitForSelector(".glmap-top", { timeout: 20000 }); await framed(P.pg);
ok((await txt(P.pg.locator(".gm-hn b"))) === "1", "Pat's hole view opens on hole 1");
// ---- 3a. green distances on a hole with only a green centre
{ const c = P.pg.locator(".gp-dist .dist-row.hi b"); await until(async () => /^\d+$/.test(await txt(c)));
  ok(/^\d+$/.test(await txt(c)) && Number(await txt(c)) > 300, `hole 1 (tee + green centre only): the centre distance is shown (${await txt(c)})`);
  ok(await row("F").count() === 0 && await row("B").count() === 0 && await P.pg.locator(".gp-dist .dist-row").count() === 1, `no Front or Back figure is shown where no green outline is mapped (rows: ${(await P.pg.locator(".gp-dist .dist-row").allInnerTexts()).join(" / ").replace(/\s+/g, " ")})`);
  await shot(P.pg, "rv1_green_centre_only_390"); }
await P.pg.locator(".glmap-dock .gdk-num").click();
{ const st = await until(async () => { const s = await stateOf(OC); return s.teamScores?.["2"]?.[1] != null ? s : null; });
  ok(st && st.teamScores["2"][1] === 4 && Object.keys(st.scores?.[pat.id] || {}).length === 0, `tapping par on the dock records Group 2's TEAM score on hole 1 (team ${JSON.stringify(st?.teamScores)}, Pat's own ${JSON.stringify(st?.scores?.[pat?.id] || {})})`); }
await P.pg.locator('.glmap-dock button[aria-label="score up"]').click();
ok(await until(async () => (await stateOf(OC)).teamScores?.["2"]?.[1] === 5), "+ makes the team score 5");
ok(await until(async () => (await txt(P.pg.locator(".glmap-dock .gdk-num b"))) === "5"), "the dock reads the team's 5");
{ const s = await stateOf(OC); ok(Object.keys(s.scores?.[pat.id] || {}).length === 0 && s.teamScores?.["1"] == null, "no individual score was written, and Group 1's ball is untouched"); }
await shot(P.pg, "rv1_scramble_team_score_390");
await P.pg.locator(".oc-nav button", { hasText: "Scorecard" }).click(); await P.pg.locator(".oc-seg [data-sec=games]").click(); { const t = P.pg.locator("main.body .seg.wrap:not(.oc-seg) button", { hasText: "Teams" }); if (await t.count()) await t.first().click(); }
{ const board = await until(async () => { const t = await txt(P.pg.locator("main, .body").first()); return /Group 2/.test(t) ? t : null; });
  ok(!!board && board.includes("Scramble Group 2 You Pat Lee · Thru 1 +1 ") && board.includes("Group 1 Robin Vale – "), `the scramble board leads with Group 2's ball: thru 1, +1 (a 5 on the par 4) ("${String(board).slice(0, 160)}")`); }
await P.pg.locator("nav.tabs button", { hasText: "Hole" }).click(); await P.pg.waitForSelector(".glmap-top"); await framed(P.pg);
// ---- 3b. a hole with a mapped green outline keeps front / centre / back
{ const cur = Number(await txt(P.pg.locator(".gm-hn b"))); for (let i = cur; i < 2; i++) await P.pg.click(".gm-navbtn[aria-label='next hole']"); for (let i = cur; i > 2; i--) await P.pg.click(".gm-navbtn[aria-label='previous hole']");
  await until(async () => (await txt(P.pg.locator(".gm-hn b"))) === "2"); await framed(P.pg);
  const n = async (l) => Number(await txt(row(l).locator("b")));
  await until(async () => await row("F").count() === 1 && Number.isFinite(await n("F")));
  const f = await n("F"), c = await n("C"), b = await n("B");
  ok(f < c && c < b && b - f >= 20 && b - f <= 40, `hole 2 (green outline mapped): front ${f} < centre ${c} < back ${b}`); }
ok(P.errs.length === 0 && P.dialogs.length === 0 && R.errs.length === 0, `no page errors or native dialogs (${[...P.errs, ...R.errs, ...P.dialogs].join(" | ").slice(0, 200)})`);
ok(P.net.attempts().length === 0 && R.net.attempts().length === 0, `production was never contacted (${[...P.net.attempts(), ...R.net.attempts()].join(", ")})`);
await P.ctx.close(); await R.ctx.close();

// ================= 4. History: a round ended on this phone can be reopened =================
const ev = await A.post("/api/round", null, roundBody({ name: "Saturday", players: [{ id: "p1", name: "Dana Fox", hcp: 9 }, { id: "p2", name: "Lou Park", hcp: 15 }] }));
const EC = ev.code;
const H = await device(null, { [`gs:me:${EC}`]: "p1", [`gs:claimed:${EC}`]: "1", [`gs:creator:${EC}`]: "1", [`gs:admin:${EC}`]: ev.adminToken });
const hp = H.pg;
await hp.goto(`${A.base}/#/r/${EC}`, { waitUntil: "domcontentloaded" });
await hp.locator("nav.tabs button", { hasText: "Hole" }).click(); await hp.waitForSelector(".glmap-top", { timeout: 20000 }); await framed(hp);
await hp.locator(".glmap-dock .gdk-num").click();
ok(await until(async () => Number((await stateOf(EC)).scores?.p1?.[1]) === 4), "setup: Dana scores hole 1 on her everyday round");
const endRound = async () => { await hp.getByRole("button", { name: "Leave round" }).click(); await hp.locator('[data-testid="leave-sheet"]').getByRole("button", { name: "End round" }).click(); await hp.waitForFunction(() => !/#\/r\//.test(location.hash)); };
await sleep(600); await endRound();
ok(await hp.evaluate((c) => localStorage.getItem(`gs:ended:${c}`) === "1", EC), "End round marks the round ended on this phone");
const onRound = async () => (await until(async () => await hp.locator("nav.tabs button", { hasText: "Hole" }).count() === 1 && new RegExp(`#/r/${EC}`).test(hp.url()), 8000)) === true;
const openHist = async () => { await hp.goto(`${A.base}/#/history`, { waitUntil: "domcontentloaded" }); await hp.locator(".hist-card", { hasText: "Heron Point" }).first().waitFor(); };
await openHist();
{ const row = hp.locator(".hist-card", { hasText: "Heron Point" }).first(); const rt = await txt(row);
  ok(!/In progress/.test(rt) && await row.locator('button[title="Edit round"]').count() === 1, `History lists the ended round as finished ("${rt}")`);
  await row.locator(".hist-open").click();
  await hp.getByRole("button", { name: "Open live view" }).click();
  ok(await onRound(), `"Open live view" opens the round (now at ${hp.url().split("#")[1]}, round tabs ${await hp.locator("nav.tabs").count()})`);
  ok(await hp.locator('[data-testid="join-sheet"]').count() === 0 && await hp.evaluate((c) => localStorage.getItem(`gs:me:${c}`), EC) === "p1", "it opens with Dana's seat (no join sheet)");
  await hp.locator("nav.tabs button", { hasText: "Hole" }).click(); await hp.waitForSelector(".glmap-top", { timeout: 20000 }); await framed(hp);
  ok((await txt(hp.locator(".gm-hn b"))) === "2", "the reopened round resumes on her next hole (2)");
  await hp.click(".gm-navbtn[aria-label='previous hole']"); await until(async () => (await txt(hp.locator(".gm-hn b"))) === "1");
  ok(await until(async () => (await txt(hp.locator(".glmap-dock .gdk-num b"))) === "4"), "and hole 1 shows the 4 she scored");
  await shot(hp, "rv1_history_open_live_390"); }
await endRound(); await openHist();
{ const row = hp.locator(".hist-card", { hasText: "Heron Point" }).first();
  await row.locator('button[title="Edit round"]').click();
  await hp.locator('[data-testid="hist-edit"]').getByRole("button", { name: /Edit scores, putts and fairways/ }).click();
  ok(await onRound(), `"Edit scores, putts and fairways" opens the round's scorecard (now at ${hp.url().split("#")[1]})`);
  const saved = await hp.evaluate((c) => JSON.parse(localStorage.getItem("gs:rounds") || "[]").find((r) => r.code === c), EC);
  ok(saved && saved.endedAt > 0 && Number(saved.scores?.p1?.[1]) === 4, "the round stays a finished round in History while it is open for a correction"); }
await hp.goto(`${A.base}/#/`, { waitUntil: "domcontentloaded" }); await sleep(700);
ok(await hp.locator(".resume", { hasText: "Heron Point" }).count() === 0, "Home does not offer the finished round as one to resume");
ok(H.errs.length === 0 && H.dialogs.length === 0 && H.net.attempts().length === 0, `no page errors, native dialogs or production contact (${[...H.errs, ...H.dialogs, ...H.net.attempts()].join(" | ").slice(0, 200)})`);
await browser.close(); await A.close();
console.log(`\n${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0);
