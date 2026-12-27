// Package 14 H — one simulator workflow, in the RUNNING app (built SPA + real worker, Chromium; production blocked).
//   A. Home: the Simulator round switch, off by default; on, the ordinary course / holes / tee setup and nothing outdoor.
//   B. The round being played: saved at every tap, through a reload, no signal and a second phone; two phones at once
//      keep every hole; finished once, finished everywhere.
//   C. At no moment, on no reader (My stats, handicap, a friend, the account, a build that does not know simulator
//      rounds), is there an outdoor round or a changed outdoor figure; the server is never asked to create a round.
//   D. Add a past round: the same switch, and what was entered goes along both ways.
import { blockProductionAll } from "./p12_netguard.mjs";
import { startApp, chromium, shotDir, until, T, noHScroll } from "./gap4_harness.mjs";
import { freePort } from "./free_port.mjs";
import { PAR } from "../worker/fixtures/sim_cards.mjs";
import { join } from "node:path";
let PASS = 0, FAIL = 0; const ok = (c, m, d) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m, d === undefined ? "" : JSON.stringify(d).slice(0, 500)); } };
console.log("Simulator round switch (running app)");
const SHOT = process.env.SHOTS !== "0", DIR = process.env.SHOT_DIR || shotDir(); const shot = async (pg, n, full = true) => { if (SHOT) await pg.screenshot({ path: join(DIR, `simlive_${n}.png`), fullPage: full, animations: "disabled" }); };
const app = await startApp(await freePort(process.env.SIM_PORT)); const { base, api } = app;
const ANA = await app.signup("ana_live", "Ana Ruiz"), BEN = await app.signup("ben_live", "Ben Ross");
const NUMS = PAR.map((_, i) => i + 1), by = (a) => Object.fromEntries(a.map((v, i) => [i + 1, v]));
const holesOf = (y) => NUMS.map((n) => ({ num: n, par: PAR[n - 1], si: n, yards: y + n }));
const COURSE = { id: "simreal1", name: "Alder Creek", where: "Ashford", lat: 40.1, lng: -80.2, holes: holesOf(380), defaultTee: "Blue", tees: [{ name: "Blue", total: 6900, holes: holesOf(380), rating: 72.1, slope: 130 }, { name: "White", total: 6100, holes: holesOf(330), rating: 69.5, slope: 121 }] };
for (const i of [1, 2, 3, 4]) { const at = Date.parse(`2026-10-0${i}T17:00:00Z`); ok((await api("/api/account/round", ANA, { code: `LIVOUT${i}`, me: "p1", savedAt: at, endedAt: at, name: "Alder Creek", courseName: "Alder Creek", course: holesOf(380), players: [{ id: "p1", name: "Ana", hcp: 10 }], scores: { p1: by(PAR.map((p, k) => p + (k < 12 + i ? 1 : 0))) }, stats: { p1: { 1: { putts: 2, fir: true } } }, teamMode: "individual" }, "PUT")).ok === true, "setup: an outdoor round"); }
await api("/api/friends/request", BEN, { username: "ana_live" }); await api("/api/friends/respond", ANA, { id: BEN.id, accept: true });
const PRIV = { rounds: true, stats: true, hcp: true, cards: true }; await api("/api/friends/privacy", ANA, PRIV, "PUT");
const friend = async () => { const v = await api(`/api/friends/view/${ANA.id}?v=2`, BEN); return v; };
const friend0 = await friend(); ok(friend0.ok === true && (friend0.rounds || []).length === 4 && !!friend0.stats && !!friend0.hcp, "setup: a friend sees four outdoor rounds, a handicap and statistics", friend0);
const outdoorView = (v) => JSON.stringify({ hcp: v.hcp, stats: v.stats, rounds: (v.rounds || []).filter((r) => !r.sim) });
const catalog = async () => JSON.stringify(((await api("/api/courses/search?q=Alder")).courses || []).concat((await api("/api/courses/search?q=Moon")).courses || [])); const catalog0 = await catalog();
const browser = await blockProductionAll(await chromium.launch());

const device = async (acc, w = 390, h = 844, mode = "coastal") => {
  const ctx = await app.newCtx(browser, w, h, { acc, mode }); ctx._req = [];
  await ctx.addInitScript(() => { const g = navigator.geolocation; for (const k of ["getCurrentPosition", "watchPosition"]) { const o = g[k].bind(g); g[k] = (...a) => { window.__geo = (window.__geo || 0) + 1; return o(...a); }; } });
  await ctx.route(/\/api\/courses\/search/, (r) => r.fulfill({ json: { courses: /alder/i.test(r.request().url()) ? [{ id: COURSE.id, name: COURSE.name, where: COURSE.where }] : [] } }));
  await ctx.route(/\/api\/courses\/simreal1/, (r) => r.fulfill({ json: COURSE }));
  ctx.on("request", (r) => { const u = new URL(r.url()); if (/^http/.test(u.protocol)) ctx._req.push(`${r.method()} ${u.origin === base ? "" : u.origin}${u.pathname}`); });
  const pg = await ctx.newPage(); pg.t = (id) => pg.locator(T(id)); return pg;
};
const home = async (pg) => { await pg.goto(base + "/", { waitUntil: "load" }); await pg.t("sim-switch").waitFor(); };
const simOn = async (pg) => { await pg.locator(".sim-switch").click(); await until(async () => await pg.t("sim-switch").isChecked()); };
const recs = (pg) => pg.evaluate(() => JSON.parse(localStorage.getItem("gs:rounds") || "[]").filter((r) => r.sim));
const mine = async () => ((await api("/api/account/me", ANA)).rounds || []).filter((r) => r.sim);
const box = (pg, n) => pg.getByRole("textbox", { name: new RegExp(`^Hole ${n}(,|$)`) });
const layout = async (pg, tag) => {
  const g = await pg.evaluate(() => { const vw = document.documentElement.clientWidth, small = [], off = [];
    for (const e of document.querySelectorAll('.sim-switch, [data-testid="sim-screen"] button, [data-testid="sim-screen"] input, [data-testid="sim-start"], .cpi input, .cpi button')) { const r = e.getBoundingClientRect(); if (!r.width || !r.height) continue;
      const hit = e.matches('input[type="checkbox"]') ? e.closest("label").getBoundingClientRect() : e.matches(".searchbox input") ? e.closest(".searchbox").getBoundingClientRect() : r; const name = e.getAttribute("aria-label") || e.textContent || e.dataset.testid;
      if (hit.width < 43.9 || hit.height < 43.9) small.push(`${name} ${Math.round(hit.width)}x${Math.round(hit.height)}`); if (r.right > vw + 0.5 || r.left < -0.5) off.push(name); }
    return { small, off }; });
  ok(g.off.length === 0 && (await noHScroll(pg)), `${tag}: nothing runs off the screen`, g.off); ok(g.small.length === 0, `${tag}: every control is at least 44 px`, g.small);
};
const figures = async (pg) => { await pg.goto(base + "/#/stats", { waitUntil: "load" }); await pg.locator(".st-hcp-v").waitFor(); await until(async () => /\d/.test(await pg.locator(".st-hcp-v").innerText()));
  if (await pg.t("st-place-outdoor").count()) await pg.t("st-place-outdoor").click();
  return JSON.stringify({ hcp: await pg.locator(".st-hcp-v").innerText(), sample: await pg.locator(".st-sample b").innerText(), best: await pg.locator(".st-pb").allInnerTexts(), tiles: await pg.locator(".st-tile").allInnerTexts() }); };
// Every reader of outdoor golf, at one moment of the round.
const nothingOutdoor = async (when, count) => {
  const v = await friend(); ok(outdoorView(v) === outdoorView(friend0), `${when}: a friend's view of handicap, statistics and outdoor rounds is unchanged`, v);
  const all = (await api("/api/account/me", ANA)).rounds || []; ok(all.length === 4 + count && all.filter((r) => !r.sim).length === 4, `${when}: the account holds no outdoor round for it`, all.map((r) => r.code));
  ok(all.filter((r) => r.sim).every((r) => Object.keys(r.scores).length === 0 && r.course.length === 0 && Object.keys(r.stats).length === 0 && r.handicapExcluded === true), `${when}: its card is sealed, so a reader that does not know simulator rounds finds nothing to count`);
};

const A = await device(ANA); const fig0 = await figures(A);

// ---- A. Home
await home(A); ok(await A.t("sim-switch").isChecked() === false, "the switch is off by default"); ok(await A.t("home-sim").count() === 0 && await A.getByText("Log a simulator round").count() === 0, "the separate entry is gone");
ok(await A.getByRole("button", { name: "Create round" }).count() === 1 && await A.t("competitive").count() === 1, "off: the ordinary setup"); await layout(A, "home, off, 390"); await shot(A, "home_off_390");
await simOn(A); A.context()._req.length = 0; await A.evaluate(() => { window.__geo = 0; });
for (const [n, l] of [["playing partners", A.getByText("Playing partners")], ["add golfers", A.locator(".addgolfers")], ["invitations", A.locator(".invitebtn")], ["formats and games", A.getByText("Handicaps", { exact: true })], ["the competitive choice", A.t("competitive")], ["planning", A.t("home-invite-play")], ["course photos", A.locator(".scanbtn")], ["Create round", A.getByRole("button", { name: "Create round" })]]) ok(await l.count() === 0, `on: no ${n}`);
await layout(A, "home, on, 390"); await shot(A, "home_on_390");
await A.getByRole("textbox", { name: "Search for a course" }).click(); await A.waitForTimeout(150); ok(await A.locator(".nearby-h", { hasText: "Near you" }).count() === 0 && await A.evaluate(() => window.__geo) === 0, "on: choosing a course asks for no location");
await A.getByRole("textbox", { name: "Search for a course" }).fill("Alder"); await A.locator(".cpi .srow", { hasText: "Ashford" }).first().click(); await A.locator(".coursecard").waitFor();
ok(await A.locator(".cc-where").count() === 0, "no map or address is asked for"); await A.locator(".addp", { hasText: "Select Tee" }).click(); await A.locator(".cg-tee .tee", { hasText: "White" }).first().click(); await A.locator(".addp", { hasText: "Hide scorecard" }).click();
ok(/White/.test(await A.locator(".cc-meta").first().innerText()) && await A.locator(".holeseg").count() === 1, "the tee and holes are chosen as for any round"); await shot(A, "home_course_390");
await A.evaluate(() => { localStorage.setItem("gs:lastRound", "KEEPME"); localStorage.setItem("gs:lastRoundName", "My outdoor round"); });

// ---- B. started
await A.t("sim-start").click(); await A.getByRole("dialog").waitFor(); let r0 = (await recs(A))[0];
ok(/^#\/import\/sim\/sim_/.test(await A.evaluate(() => location.hash)) && r0.sim.open === true && Object.keys(r0.sim.scores).length === 0, "Start round opens the first hole, with nothing filled in", r0);
ok(r0.sim.course[0].par === PAR[0] && r0.sim.course[0].yards === 331 && r0.teeName === "White" && r0.courseId === "simreal1" && r0.players.length === 1, "with the course and tee chosen", r0.sim.course[0]);
ok(await A.evaluate(() => localStorage.getItem("gs:lastRound")) === "KEEPME", "the outdoor round last opened is not touched"); await shot(A, "hole_390", false);
await until(async () => (await mine()).length === 1); await nothingOutdoor("started, no score", 1);
const editor = async (pg, strokes, putts) => { const d = pg.getByRole("dialog"); await d.getByRole("button", { name: `set score ${strokes}`, exact: true }).click(); if (putts != null) await d.getByRole("button", { name: new RegExp(`^${putts} putts?$`) }).first().click(); };
await editor(A, PAR[0] + 1, 2); await A.getByRole("dialog").getByRole("button", { name: /Next/ }).click(); await A.getByRole("dialog").getByText("332 yds").waitFor(); await editor(A, PAR[1]); await A.getByRole("dialog").getByRole("button", { name: /^(Done|Close)$/ }).last().click();
ok(await box(A, 1).inputValue() === String(PAR[0] + 1) && await box(A, 2).inputValue() === String(PAR[1]) && /Thru 2/.test(await A.t("sim-live").innerText()), "holes are scored one after another"); await layout(A, "round, 390"); await shot(A, "round_390");
for (const w of [/yds to/i, /Caddie/i, /Weather/i, /Pace/i, /Leaderboard/i, /Net\b/]) ok(!w.test(await A.t("sim-screen").innerText()), `the round shows no ${w}`);
await A.reload({ waitUntil: "load" }); await A.t("sim-live").waitFor(); ok(await box(A, 1).inputValue() === String(PAR[0] + 1) && await box(A, 2).inputValue() === String(PAR[1]), "a reload in the middle loses nothing");
await until(async () => Object.keys((await mine())[0].sim.scores).length === 2); await nothingOutdoor("two holes in", 1); ok((await friend()).rounds.length === 4, "a round being played is not in a friend's list");
await A.getByRole("button", { name: "Back", exact: true }).click(); const res = A.locator(".r8-resume"); await A.locator(`[data-code="${r0.code}"]`).waitFor(); ok(/Simulator/.test(await A.locator(`[data-code="${r0.code}"]`).innerText()) && /Thru 2/.test(await A.locator(`[data-code="${r0.code}"]`).innerText()), "Home offers to resume it, marked Simulator", await res.innerText()); await shot(A, "resume_390");
await A.evaluate(() => { localStorage.removeItem("gs:lastRound"); localStorage.removeItem("gs:lastRoundName"); });
await A.goto(base + "/#/history", { waitUntil: "load" }); await A.locator(".hist-list").waitFor(); const row = A.locator(".hist-card", { has: A.locator(".t-simulator") }); ok(await row.count() === 1 && /In progress/.test(await row.innerText()) && /2 holes played/.test(await row.innerText()), "History lists it as a simulator round in progress", await row.innerText()); await shot(A, "history_390");
ok(await figures(A) === fig0, "My stats is exactly what it was, in the middle of the round"); ok(await A.t("st-place").count() === 0, "and an unfinished simulator round is in no simulator figure");

// ---- no signal
await A.goto(base + "/#/history", { waitUntil: "load" }); await A.locator(".hist-open", { has: A.locator(".t-simulator") }).click(); await A.getByRole("button", { name: "Resume scoring" }).click(); await A.t("sim-live").waitFor(); if (await A.getByRole("dialog").count()) await A.getByRole("dialog").getByRole("button", { name: /^(Done|Close)$/ }).last().click();
await A.context().setOffline(true); await box(A, 3).fill("5"); await box(A, 4).fill("6"); await A.waitForTimeout(1500); ok(Object.keys((await recs(A))[0].sim.scores).length === 4 && Object.keys((await mine())[0].sim.scores).length === 2, "without signal the holes are kept on this phone");

// ---- another phone carries on; the first one still has two holes nobody else has seen
const B = await device(ANA, 375, 667); await home(B); await B.locator(`[data-code="${r0.code}"]`).waitFor(); await B.locator(`[data-code="${r0.code}"]`).click(); await B.getByRole("dialog").waitFor(); ok(/Hole 3|\b3\b/.test(await B.getByRole("dialog").innerText()), "another phone resumes at the next hole it knows"); await shot(B, "hole_375", false); await B.getByRole("dialog").getByRole("button", { name: /^(Done|Close)$/ }).last().click();
ok(await box(B, 1).inputValue() === String(PAR[0] + 1) && await box(B, 3).inputValue() === "", "with what had reached the account"); await box(B, 5).fill("4"); await box(B, 6).fill("3"); await until(async () => Object.keys((await mine())[0].sim.scores).length === 4); await layout(B, "round, 375"); await shot(B, "round_375");
await A.context().setOffline(false); await until(async () => Object.keys((await mine())[0].sim.scores).length === 6); let m = (await mine())[0]; ok(m.sim.scores[3] === 5 && m.sim.scores[4] === 6 && m.sim.scores[5] === 4 && m.sim.scores[6] === 3, "back in range, both phones' holes are on the account", m.sim.scores);
await until(async () => await box(A, 5).inputValue() === "4"); ok(await box(A, 5).inputValue() === "4" && await box(A, 3).inputValue() === "5", "and the first phone shows them all");
await box(A, 7).fill("5"); await until(async () => (await mine())[0].sim.scores[7] === 5); await box(B, 8).fill("4"); await until(async () => (await mine())[0].sim.scores[8] === 4); m = (await mine())[0]; ok(m.sim.scores[7] === 5 && m.sim.scores[8] === 4 && Object.keys(m.sim.scores).length === 8, "two phones on one round do not overwrite each other", m.sim.scores);
// ---- phone two changes hole 5 to 6 and back to 4; the 6 is stuck on the way; phone one enters another hole; then the 6 arrives
{ const old = (await mine())[0].sim.at[5]; let stuck = null;
  await B.route(/\/api\/account\/round$/, (r) => { const b = r.request().method() === "PUT" ? r.request().postDataJSON() : null; if (!stuck && b?.sim?.scores?.[5] === 6) { stuck = { headers: r.request().headers(), body: r.request().postData() }; return r.abort(); } return r.continue(); });
  await box(B, 5).fill("6"); await until(async () => stuck); ok(!!stuck, "(setup) the 6 left phone two and is on its way"); await box(B, 5).fill("4"); await until(async () => (await mine())[0].sim.at[5] > old);
  await box(A, 7).fill("6"); await until(async () => (await mine())[0].sim.scores[7] === 6);
  const s = await B.evaluate(async (x) => (await fetch("/api/account/round", { method: "PUT", headers: { "content-type": "application/json", "x-account-id": x.headers["x-account-id"], "x-account-secret": x.headers["x-account-secret"] }, body: x.body })).status, stuck);
  m = (await mine())[0]; ok(s === 200 && m.sim.scores[5] === 4 && m.sim.scores[7] === 6, "a score changed and changed back stays as it was left, when the change in between arrives last", m.sim.scores);
  for (const [pg, n] of [[A, "one"], [B, "two"]]) { await pg.evaluate(() => window.dispatchEvent(new Event("online"))); await pg.waitForTimeout(900); ok(await box(pg, 5).inputValue() === "4" && await box(pg, 7).inputValue() === "6", `and phone ${n} shows the same`); }
  await B.unroute(/\/api\/account\/round$/); await box(A, 7).fill("5"); await until(async () => (await mine())[0].sim.scores[7] === 5); }
await nothingOutdoor("half way, two phones", 1);

// ---- finished
await box(B, 9).click(); await B.keyboard.type(PAR.slice(8).join("")); await until(async () => await B.getByText("Thru 17").count() + await B.getByText("Thru 18").count() > 0); await B.reload({ waitUntil: "load" }); await B.t("sim-live").waitFor(); await until(async () => /Thru 18/.test(await B.t("sim-live").innerText())); ok(/Thru 18/.test(await B.t("sim-live").innerText()), "all eighteen", await B.t("sim-live").innerText());
await B.t("sim-finish").click(); await B.t("sim-detail").waitFor(); const done = (await recs(B))[0]; ok(done.sim.open === undefined && Object.keys(done.sim.scores).length === 18, "Finish round saves it as a finished simulator round"); await shot(B, "done_375");
await until(async () => (await mine())[0].sim.open === undefined); await box(A, 1).fill("9"); await until(async () => /history/.test(await A.evaluate(() => location.hash)) || await A.t("sim-detail").count() > 0); await A.waitForTimeout(1600); m = (await mine())[0]; ok(m.sim.open === undefined && Object.keys(m.sim.scores).length === 18, "a late tap on the other phone cannot open it again", m.sim);
await nothingOutdoor("finished", 1); const fr = (await friend()).rounds; ok(fr.length === 5 && fr.filter((x) => x.sim === true).length === 1, "where rounds are shared, a friend sees it marked as a simulator round", fr);
ok(await figures(A) === fig0, "My stats: handicap, averages, bests and rounds are exactly what they were"); await A.t("st-place-simulator").click(); await A.t("sim-records").waitFor(); ok(/Lowest 18/.test(await A.t("sim-records").innerText()), "the simulator records have it");
{ const asked = [...new Set([...A.context()._req, ...B.context()._req])]; const bad = asked.filter((u) => !/ \/api\/(account|friends|courses\/(search|simreal1)|cup|plays?|golf|invites|push|prefs|client)\b/.test(u) && / \/api\//.test(u) || /^https?:/.test(u.split(" ")[1])); ok(!asked.some((u) => /^POST \/api\/round/.test(u)) && bad.length === 0, "from start to finish the server was never asked for a round, a map, a place, the weather or pace", bad); }
ok(await catalog() === catalog0, "and the course list did not change");

// ---- a course nobody has, the switch turned back, and a round thrown away
await home(A); await simOn(A); await A.getByRole("textbox", { name: "Search for a course" }).fill("Moon Base 9"); await A.t("cpi-name").click(); await A.locator(".coursecard").waitFor(); ok(await A.locator(".cc-nameinput").inputValue() === "Moon Base 9" && !/Par/.test(await A.locator(".cc-meta").first().innerText()), "a virtual course is taken by name, with no par made up"); await shot(A, "home_virtual_390");
await A.locator(".sim-switch").click(); ok(await A.locator(".coursecard").count() === 0 && await A.getByRole("button", { name: "Create round" }).count() === 1, "switched off, a virtual name does not stay behind for an outdoor round");
await simOn(A); await A.getByRole("textbox", { name: "Search for a course" }).fill("Moon Base 9"); await A.t("cpi-name").click(); await A.locator(".holeseg button", { hasText: "Front 9" }).click(); await A.t("sim-start").click(); await A.getByRole("dialog").waitFor(); await A.getByRole("dialog").getByRole("button", { name: /^(Done|Close)$/ }).last().click(); ok((await recs(A))[0].sim.holes === 9 && (await recs(A))[0].sim.course.every((h) => h.par === null), "nine holes, par unknown");
await A.t("sim-discard").click(); await A.getByRole("dialog").or(A.getByRole("alertdialog")).getByRole("button", { name: "Discard round" }).click(); await A.t("sim-switch").waitFor(); await A.waitForTimeout(1500); ok((await recs(A)).length === 1 && (await mine()).length === 1, "a discarded round is gone from the phone and the account");

// ---- D. Add a past round
await A.goto(base + "/#/import", { waitUntil: "load" }); await A.t("sim-switch").waitFor(); ok(await A.t("sim-switch").isChecked() === false && await A.t("photo-trial").count() === 1, "Add a past round: the switch is off"); await shot(A, "past_off_390");
await A.locator(".imp-holes button", { hasText: "9" }).click(); await A.locator(".imp-opt", { hasText: "Enter it by hand" }).click(); await A.locator(".imp-review").waitFor(); await box(A, 1).fill("5"); await box(A, 2).fill("4"); await A.locator('.imp-review input[type="date"]').fill("2026-12-05"); await shot(A, "past_review_off_390");
await simOn(A); await A.t("sim-review").waitFor(); ok(await box(A, 1).inputValue() === "5" && await box(A, 2).inputValue() === "4" && await box(A, 10).count() === 0 && await A.t("sim-date").inputValue() === "2026-12-05", "turned on part way: scores, holes and date go along"); await layout(A, "past, on, 390");
await A.t("sim-course").click(); await A.locator(".cp-sheet .ag-search input").fill("Alder"); await A.locator(".cp-sheet .ag-row", { hasText: "Alder Creek" }).first().click(); await A.locator(".cp-tees button", { hasText: "White" }).click(); await A.locator(".cp-seg button", { hasText: "Front 9" }).click(); await A.locator(".cp-foot .ag-done").click(); await until(async () => /Alder Creek/.test(await A.t("sim-course").innerText())); ok(/White/.test(await A.t("sim-course").innerText()) && await box(A, 1).inputValue() === "5", "the same course and tee choice, scores kept"); await shot(A, "past_review_on_390");
await A.locator(".sim-switch").click(); await A.locator(".imp-review").waitFor(); ok(await box(A, 1).inputValue() === "5" && /Alder Creek/.test(await A.locator(".imp-course").innerText()) && /White/.test(await A.locator(".imp-course").innerText()) && await A.locator('.imp-review input[type="date"]').inputValue() === "2026-12-05", "turned off again: nothing entered is lost");
await simOn(A); await A.t("sim-save").click(); await A.t("sim-detail").waitFor(); ok((await recs(A)).length === 2 && (await recs(A))[0].sim.scores[1] === 5 && (await recs(A))[0].sim.at === undefined, "saved as a simulator round"); await until(async () => (await mine()).length === 2); await nothingOutdoor("a past round logged with the switch", 2); ok(await figures(A) === fig0, "and My stats has not moved");
await A.goto(base + "/#/import/sim", { waitUntil: "load" }); await A.t("sim-manual").waitFor(); ok(await A.t("sim-switch").isChecked() === true, "an older simulator link opens Add a past round, switched on"); await shot(A, "past_on_390");
await A.locator(".sim-switch").click(); await A.getByText("Scan your finished card").waitFor(); ok(await A.t("sim-switch").isChecked() === false, "and can be switched off");
ok(outdoorView(await friend()) === outdoorView(friend0), "at the end the friend's outdoor view is unchanged");

// ---- signed out, no signal at all
{ const G = await device(null, 430, 932); await home(G); await simOn(G); await G.waitForTimeout(400); await G.context().setOffline(true); await G.t("sim-start").click(); await G.t("sim-live").waitFor(); await G.getByRole("dialog").getByRole("button", { name: /^(Done|Close)$/ }).last().click(); await box(G, 1).fill("5"); await box(G, 2).fill("4"); await G.context().setOffline(false); await G.reload({ waitUntil: "load" }); await G.t("sim-live").waitFor(); ok(await box(G, 1).inputValue() === "5" && await box(G, 2).inputValue() === "4", "signed out and offline: a round starts, scores and survives a reload"); await layout(G, "round, 430"); await shot(G, "round_430"); await G.t("sim-finish").click(); const c = G.getByRole("dialog").or(G.getByRole("alertdialog")); await c.waitFor(); ok(/16 holes are blank/.test(await c.innerText()), "finishing early says how many holes are blank"); await shot(G, "finish_430", false); await c.getByRole("button", { name: "Finish round" }).click(); await G.t("sim-detail").waitFor(); ok((await recs(G))[0].sim.open === undefined && Object.keys((await recs(G))[0].sim.scores).length === 2, "and invents none"); await G.context().close(); }
for (const [w, h, mode, tag] of [[390, 844, "apex", "390_dark"], [320, 640, "coastal", "320"], [844, 390, "coastal", "land"], [1280, 900, "coastal", "1280"]]) {
  const D = await device(ANA, w, h, mode); await home(D); await simOn(D); await layout(D, `home, ${tag}`); await shot(D, `home_on_${tag}`); await D.getByRole("textbox", { name: "Search for a course" }).fill("Alder"); await D.locator(".cpi .srow", { hasText: "Ashford" }).first().click(); await D.locator(".coursecard").waitFor(); await D.t("sim-start").click(); await D.getByRole("dialog").waitFor(); await shot(D, `hole_${tag}`, false); await D.getByRole("dialog").getByRole("button", { name: /^(Done|Close)$/ }).last().click();
  await box(D, 1).click(); await D.keyboard.type("5453"); await D.t("sim-stats").click(); await D.t("sim-more").click(); await layout(D, `round, ${tag}`); await shot(D, `round_${tag}`); await D.t("sim-discard").click(); await D.getByRole("dialog").or(D.getByRole("alertdialog")).getByRole("button", { name: "Discard round" }).click(); await D.t("sim-switch").waitFor();
  await D.goto(base + "/#/import/sim", { waitUntil: "load" }); await D.t("sim-manual").waitFor(); await layout(D, `past, ${tag}`); await shot(D, `past_on_${tag}`); ok(D.context()._dialogs.length === 0, `${tag}: no browser dialogs`); await D.context().close();
}
console.log(`sim live app: ${PASS} passed, ${FAIL} failed`); await browser.close(); await app.stop(); process.exit(FAIL ? 1 : 0);
