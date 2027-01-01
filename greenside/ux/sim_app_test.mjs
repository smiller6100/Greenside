// Package 13 M — simulator golf in the RUNNING app (built SPA + real worker, Chromium; production blocked).
// One golfer, by taps only: History > Add a past round > Simulator round (Package 14 H; a round in progress is in
// ux/sim_live_app_test.mjs), then a photo, an uploaded picture, hole by hole and
// total only; picking their own row off a card with three golfers; correcting before saving; a duplicate; History and
// its filters; edit, delete, undo; My stats; and that the outdoor handicap, records and course list do not move.
// The vision model cannot run here: ux/ai_stub.mjs answers for it with the text of the picture. The pictures are drawn by
// this test in layouts GS2 made up (worker/fixtures/sim_cards.mjs); they are not samples of any simulator product.
import { blockProductionAll } from "./p12_netguard.mjs";
import { startApp, chromium, shotDir, until, T, noHScroll } from "./gap4_harness.mjs";
import { freePort } from "./free_port.mjs";
import { CARDS, PAR, AVA, BO } from "../worker/fixtures/sim_cards.mjs";
import { join } from "node:path";
let PASS = 0, FAIL = 0; const ok = (c, m, d) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m, d === undefined ? "" : JSON.stringify(d).slice(0, 300)); } };
console.log("Simulator golf (running app)");
const SHOT = process.env.SHOTS !== "0", DIR = process.env.SHOT_DIR || shotDir(); const shot = async (pg, n) => { if (SHOT) await pg.screenshot({ path: join(DIR, `sim_${n}.png`), fullPage: true, animations: "disabled" }); };
let reply = ""; const pictures = [];
const app = await startApp(await freePort(process.env.SIM_PORT), { ai: ({ imageBytes }) => { pictures.push(imageBytes); return reply; } }); const { base, api } = app;
const ANA = await app.signup("ana_sims", "Ana Ruiz"), BEN = await app.signup("ben_sims", "Ben Ross");
const NUMS = PAR.map((_, i) => i + 1), by = (a) => Object.fromEntries(a.map((v, i) => [i + 1, v]));
const out = [1, 2, 3, 4].map((i) => { const at = Date.parse(`2026-10-0${i}T17:00:00Z`); return { code: `SIMOUT${i}`, me: "p1", savedAt: at, endedAt: at, name: "Alder Creek", courseName: "Alder Creek", course: NUMS.map((n) => ({ num: n, par: PAR[n - 1], si: n })), players: [{ id: "p1", name: "Ana", hcp: 10 }], scores: { p1: by(PAR.map((p, k) => p + (k < 12 + i ? 1 : 0))) }, stats: { p1: { 1: { putts: 2, fir: true }, 2: { putts: 2, fir: false, fwMiss: "L" } } }, teamMode: "individual" }; });
for (const r of out) ok((await api("/api/account/round", ANA, r, "PUT")).ok === true, "setup: an outdoor round");
const searchBefore = JSON.stringify((await api("/api/courses/search?q=Cedar")).courses || (await api("/api/courses/search?q=Cedar")).results || []);
const cardOf = (id) => CARDS.find((c) => c.id === id).reply;
const browser = await blockProductionAll(await chromium.launch());

// ---- a device; every request it makes is kept
const device = async (acc, w, h, mode = "coastal") => {
  const ctx = await app.newCtx(browser, w, h, { acc, mode }); ctx._req = [];
  await ctx.addInitScript(() => { const g = navigator.geolocation; for (const k of ["getCurrentPosition", "watchPosition"]) { const o = g[k].bind(g); g[k] = (...a) => { window.__geo = (window.__geo || 0) + 1; return o(...a); }; } });
  ctx.on("request", (r) => { const u = new URL(r.url()); if (/^http/.test(u.protocol)) ctx._req.push((u.origin === base ? "" : u.origin) + u.pathname + u.search); });
  const pg = await ctx.newPage(); pg.t = (id) => pg.locator(T(id)); return pg;
};
const home = async (pg) => { await pg.goto(base + "/", { waitUntil: "load" }); await pg.locator(".seg-btn").first().waitFor(); };
const past = async (pg) => { await home(pg); await pg.evaluate(() => { location.hash = "#/history"; }); await pg.locator(".hist-import").click(); await pg.locator(".imp-choose").waitFor(); };
const open = async (pg) => { await past(pg); await pg.locator(".sim-switch").click(); await pg.t("sim-manual").waitFor(); };
const course = async (pg, name) => { await pg.t("sim-course").click(); await pg.locator(".cp-sheet .ag-search input").fill(name); await pg.locator(".cp-sheet .ag-guest").click(); await until(async () => (await pg.t("sim-course").innerText()).includes(name)); };
const courseIs = async (pg, name) => (await pg.t("sim-course").innerText()).split("\n")[0].trim() === name;
const go = async (pg, hash) => { await pg.evaluate((h) => { location.hash = h; }, hash); };
const stored = (pg) => pg.evaluate(() => JSON.parse(localStorage.getItem("gs:rounds") || "[]").filter((r) => r.sim));
const saved = async (pg) => { await pg.t("sim-save").click(); await pg.t("sim-detail").waitFor(); };
const box = (pg, n) => pg.getByRole("textbox", { name: new RegExp(`^Hole ${n}(,|$)`) });
const picture = async (rows) => { // a card drawn by this test
  const c = await browser.newContext({ viewport: { width: 1180, height: 420 } }); const p = await c.newPage();
  await p.setContent(`<body style="margin:0;background:#12202e;color:#fff;font:600 18px sans-serif"><h2 style="margin:20px">Cedar Mesa</h2><table style="margin:20px;border-spacing:0">${rows.map((r) => `<tr>${r.map((x) => `<td style="border:1px solid #456;padding:9px 11px;text-align:center">${x}</td>`).join("")}</tr>`).join("")}</table>`);
  const b = await p.screenshot(); await c.close(); return b;
};
const layout = async (pg, tag) => {
  const g = await pg.evaluate(() => { const vw = document.documentElement.clientWidth, small = [], off = [];
    for (const e of document.querySelectorAll('[data-testid="sim-screen"] button, [data-testid="sim-screen"] input, [data-testid="st-place"] button, [data-testid="sim-records"] button, .hist-filters button')) { const r = e.getBoundingClientRect(); if (!r.width || !r.height) continue;
      const hit = e.matches('input[type="checkbox"]') ? e.closest("label").getBoundingClientRect() : r; const name = e.getAttribute("aria-label") || e.textContent || e.dataset.testid;
      if (hit.width < 43.9 || hit.height < 43.9) small.push(`${name} ${Math.round(hit.width)}x${Math.round(hit.height)}`); if (r.right > vw + 0.5 && !e.closest(".hist-filters") || r.left < -0.5) off.push(name); }
    return { small, off }; });
  ok(g.off.length === 0 && (await noHScroll(pg)), `${tag}: nothing runs off the screen`, g.off); ok(g.small.length === 0, `${tag}: every control is at least 44 px`, g.small);
};

const A = await device(ANA, 390, 844);
// ---- before: the outdoor figures
await home(A); await go(A, "#/stats"); await A.locator(".st-hcp-v").waitFor(); await until(async () => /\d/.test(await A.locator(".st-hcp-v").innerText()));
const figures = async () => ({ hcp: await A.locator(".st-hcp-v").innerText(), sample: await A.locator(".st-sample b").innerText(), best: await A.locator(".st-pb").allInnerTexts(), tiles: await A.locator(".st-tile").allInnerTexts() });
const before = await figures(); ok(/\d/.test(before.hcp), "setup: an outdoor handicap estimate exists", before.hcp);
ok(await A.t("st-place").count() === 0, "no simulator rounds: My stats looks as it always did");

// ---- 1. the way in
await home(A); await shot(A, "home_390"); ok(await A.t("home-sim").count() === 0 && await A.t("sim-switch").count() === 0, "Everyday Golf has no simulator switch and no separate entry");
ok(await A.locator(".primary", { hasText: "Create round" }).count() === 1, "and Create round is still the main action");
await past(A); ok(await A.t("sim-switch").isChecked() === false && await A.locator(".imp-opt").count() === 3 && (await A.locator(".sim-switch").boundingBox()).height >= 44, "Add a past round has the switch, off"); A.context()._req.length = 0; await A.evaluate(() => { window.__geo = 0; });
await A.locator(".sim-switch").click(); await A.t("sim-camera").waitFor(); ok(/by hand/.test(await A.locator(".imp-opt").first().innerText()), "typing it in comes first, photos after"); await layout(A, "ways to enter, 390"); await shot(A, "choose_390");
ok(await A.t("sim-camera-in").getAttribute("capture") === "environment" && await A.t("sim-upload-in").getAttribute("capture") === null, "Take a photo opens the camera, Upload a picture opens the photo library");

// ---- 2. an uploaded picture with three golfers
const three = JSON.parse(cardOf("wide-three")).tables[0]; const png3 = await picture([three.header, ...three.rows]);
reply = cardOf("wide-three");
{ const [fc] = await Promise.all([A.waitForEvent("filechooser"), A.t("sim-upload").click()]); await fc.setFiles({ name: "round.png", mimeType: "image/png", buffer: png3 }); }
await A.t("sim-who").waitFor(); ok(pictures.length === 1 && pictures[0].length > 5000 && pictures[0][0] === 0xff && pictures[0][1] === 0xd8, "the picture itself reached the reader", pictures.map((p) => p.length));
ok(await A.t("sim-who").locator(".imp-merow").count() === 3 && await A.t("sim-who").locator(".imp-merow.on").count() === 0 && await A.t("sim-save").isDisabled(), "three golfers on the card: the golfer must say which one they are"); await shot(A, "who_390");
await A.t("sim-who").getByRole("button", { name: /Bo/ }).click(); await box(A, 1).waitFor(); await layout(A, "review, 390"); await shot(A, "review_390");
ok(await box(A, 1).inputValue() === String(BO[0]) && await box(A, 18).inputValue() === String(BO[17]), "their row is filled in to check");
ok(await courseIs(A, "Cedar Mesa"), "with the course name from the card");
await box(A, 3).fill("5"); await A.t("sim-date").fill("2026-12-10");
await saved(A); let mine = await stored(A);
ok(mine.length === 1 && mine[0].sim.scores[3] === 5 && mine[0].sim.scores[1] === BO[0] && !/Ava|"Cy"/.test(JSON.stringify(mine)), "the corrected round is saved, and nobody else's");
ok(/Simulator/.test(await A.t("sim-detail").innerText()) && await A.getByRole("button", { name: /Open live view|Attach the course/ }).count() === 0, "the saved scorecard says Simulator"); await shot(A, "detail_390");

// ---- 3. a photo with a misread digit and two unreadable holes
await open(A); reply = cardOf("misread");
{ const [fc] = await Promise.all([A.waitForEvent("filechooser"), A.t("sim-camera").click()]); await fc.setFiles({ name: "photo.png", mimeType: "image/png", buffer: png3 }); }
await A.t("sim-sum").waitFor(); ok(/Front 9 on the card is 42, these add up to 44/.test(await A.t("sim-sum").innerText()), "a card that does not add up is said, with both numbers", await A.t("sim-sum").innerText()); await shot(A, "misread_390");
await box(A, 2).fill("6"); await until(async () => await A.t("sim-sum").count() === 0); ok(await A.t("sim-sum").count() === 0, "correcting the hole clears it");
await course(A, "Moon Base 9 (Virtual)"); await A.t("sim-date").fill("2026-12-11"); await saved(A);
await open(A); reply = cardOf("unreadable-cells"); await A.t("sim-camera-in").setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: png3 }); await A.t("sim-check").waitFor();
ok(await A.t("sim-save").isDisabled() && await box(A, 3).inputValue() === "", "unreadable holes are empty and must be looked at first"); await shot(A, "check_390");
await box(A, 3).fill("3"); ok(await A.t("sim-check").count() === 1, "one is still open"); await A.t("sim-looks-right").click(); ok(await A.t("sim-save").isEnabled(), "leaving the other blank is allowed");
await A.getByRole("button", { name: "Back", exact: true }).click(); await A.getByRole("button", { name: "Leave" }).click(); await A.locator(".hist-list").waitFor(); ok((await stored(A)).length === 2, "leaving asks first, and saves nothing");

// ---- 4. pictures that cannot be read
await open(A); reply = null; await A.t("sim-upload-in").setInputFiles({ name: "cat.png", mimeType: "image/png", buffer: png3 }); const alert = A.t("sim-screen").getByRole("alert"); await alert.waitFor();
ok(/No scores could be read/.test(await alert.innerText()) && await A.t("sim-manual").isVisible(), "an unreadable picture says so and leaves the other ways open"); await shot(A, "unreadable_390");
await A.t("sim-upload-in").setInputFiles({ name: "x.png", mimeType: "image/png", buffer: Buffer.from("not a picture") }); await until(async () => /could not be opened/.test(await alert.innerText().catch(() => "")));
ok(/could not be opened/.test(await alert.innerText()), "a file that is not a picture says so");

// ---- 5. hole by hole, nine holes, with par and statistics
await A.t("sim-manual").click(); await A.t("sim-side-front").click(); ok(await box(A, 10).count() === 0 && await box(A, 9).count() === 1, "nine holes show nine boxes"); ok(await box(A, 1).inputValue() === "" , "nothing is filled in for the golfer");
await box(A, 1).click(); await A.keyboard.type("565454474"); ok(await box(A, 9).inputValue() === "4", "typing moves from hole to hole");
await A.t("sim-par").click(); await A.t("sim-par-sheet").waitFor(); await A.t("sim-par-sheet").getByRole("textbox").first().click(); await A.keyboard.type("454434354"); await shot(A, "par_390"); await A.t("sim-par-sheet").getByRole("button", { name: "Done" }).click();
await A.t("sim-stats").click(); await A.getByRole("button", { name: "Hole 1 putts: not recorded" }).click(); const ed = A.getByRole("dialog"); await ed.waitFor(); await ed.getByRole("button", { name: /^2 putts?$/ }).first().click(); await ed.getByRole("button", { name: "fairway hit" }).click(); await ed.getByRole("button", { name: /^(Done|Close)$/ }).last().click();
await A.getByRole("button", { name: "Hole 2 green: not recorded" }).click(); await A.getByRole("button", { name: "Hole 2 green: hit" }).waitFor(); await layout(A, "statistics, 390"); await shot(A, "stats_entry_390");
await A.t("sim-more").click(); await A.t("sim-platform").fill("Garage Bay 1"); await A.t("sim-putting-played").click(); await A.t("sim-gimmies").click(); await layout(A, "settings, 390"); await shot(A, "settings_390");
await A.t("sim-date").fill("2026-12-12"); await saved(A); mine = await stored(A);
ok(mine[0].sim.holes === 9 && mine[0].sim.stats[1].putts === 2 && mine[0].sim.stats[1].fir === true && mine[0].sim.stats[2].gir === true && mine[0].sim.course[2].par === 4 && mine[0].sim.gimmies === true && mine[0].name === "Simulator round", "nine holes with par, putts, fairway, green and settings are saved; no course name was needed", mine[0].sim);
ok(/Garage Bay 1/.test(await A.t("sim-detail").innerText()) && /Gimmies/.test(await A.t("sim-detail").innerText()), "and shown on the scorecard");

// ---- 6. total only, and the same round twice
const total = async (gross, day) => { await open(A); await A.t("sim-manual").click(); await A.t("sim-mode-total").click(); await course(A, "Cedar Mesa"); await A.t("sim-gross").fill(gross); await A.t("sim-date").fill(day); };
await total("31", "2026-12-13"); ok(await A.t("sim-save").isDisabled() && /Check the total/.test(await A.t("sim-problem").innerText()), "31 for 18 holes is questioned"); await A.t("sim-gross").fill("80"); await A.t("sim-par-total").fill("72"); await shot(A, "total_390"); await layout(A, "total only, 390"); await saved(A);
mine = await stored(A); ok(mine[0].sim.totalOnly === true && mine[0].sim.gross === 80 && Object.keys(mine[0].sim.scores).length === 0 && Object.keys(mine[0].sim.stats).length === 0, "a total-only round holds a total and no hole figures"); ok(/80/.test(await A.t("sim-total-card").innerText()) && /\+8/.test(await A.t("sim-total-card").innerText()), "its page shows 80 (+8)"); await shot(A, "total_detail_390");
await total("80", "2026-12-13"); await A.t("sim-dup").waitFor(); ok(await A.t("sim-save").isDisabled(), "the same total, course and day: the golfer decides"); await shot(A, "dup_390"); await A.t("sim-dup").getByRole("button", { name: "Update it" }).click(); await saved(A); ok((await stored(A)).length === 4, "Update it does not make a second round");
await open(A); await A.t("sim-manual").click(); await A.t("sim-mode-total").click(); await course(A, "Cedar Mesa"); await A.t("sim-gross").fill("86"); await A.t("sim-date").fill("2026-12-10"); await A.t("sim-dup").waitFor();
ok(/hole by hole/.test(await A.t("sim-dup").innerText()) && await A.t("sim-dup").getByRole("button", { name: "Update it" }).count() === 0, "a total can never replace a round already saved hole by hole"); await A.t("sim-dup").getByRole("button", { name: "Open it" }).click(); await A.t("sim-detail").waitFor(); ok(/December 10/.test(await A.locator("body").innerText()), "the saved one can be opened instead");

// ---- 7. nothing left the golfer's own account
{ const req = A.context()._req; const off = req.filter((u) => /\/api\/(courses(?!\/search\?q=)|geo|places|nearby|weather|elevation|holemap|map|round\b)/.test(u) || /^https?:/.test(u));
  ok(off.length === 0, "entering simulator rounds looked courses up by name and asked for nothing else: no course added or identified, no address, map or outside service", off.slice(0, 5)); ok(await A.evaluate(() => window.__geo || 0) === 0, "and no location"); }
ok(JSON.stringify((await api("/api/courses/search?q=Cedar")).courses || (await api("/api/courses/search?q=Cedar")).results || []) === searchBefore && !JSON.stringify(await api("/api/courses/search?q=Moon")).includes("Moon Base"), "the virtual names are not in the course list");

// ---- 7b. a course already in GS2: its card fills in par, the scores typed first stay (the course list is answered here)
{ const C = await device(ANA, 390, 844); const holes = NUMS.map((n) => ({ num: n, par: PAR[n - 1], si: n, yards: 350 })); const course = { id: "simreal1", name: "Alder Creek", where: "Ashford", lat: null, lng: null, holes, tees: [{ name: "Blue", holes: holes.map((h) => ({ num: h.num, yards: 350 })) }], defaultTee: "Blue" };
  await C.route(/\/api\/courses\/search/, (r) => r.fulfill({ json: { courses: [{ id: course.id, name: course.name, where: course.where }] } })); await C.route(/\/api\/courses\/simreal1/, (r) => r.fulfill({ json: course }));
  await open(C); await C.t("sim-manual").click(); await box(C, 1).fill("5"); C.context()._req.length = 0; await C.t("sim-course").click(); await C.locator(".cp-sheet .ag-search input").fill("Alder"); await C.locator(".cp-sheet .ag-row", { hasText: "Alder Creek" }).first().click(); await C.locator(".cp-foot .ag-done").click(); await until(async () => await courseIs(C, "Alder Creek"));
  ok(await courseIs(C, "Alder Creek") && await box(C, 1).inputValue() === "5" && await C.t("sim-par").innerText() === "Edit par", "the course list picks a course already in GS2: its par is filled in and the typed score stays");
  ok(!C.context()._req.some((u) => /identify|contribute/.test(u)) && await C.evaluate(() => window.__geo || 0) === 0, "nothing is sent to the course list, and no location is asked for"); await C.context().close(); }

// ---- 8. History: filters, edit, delete, undo
await A.getByRole("button", { name: "Back to history" }).click(); await A.locator(".hist-list").waitFor(); const chip = (n) => A.locator(".hist-chip", { hasText: n }); const cards = () => A.locator(".hist-card").count();
ok(await cards() === 8 && await A.locator(".hist-badge.t-simulator").count() === 4, "History lists all eight, four marked Simulator"); await shot(A, "history_390"); await layout(A, "history, 390");
await chip("Simulator").click(); ok(await cards() === 4 && await A.locator(".hist-badge.t-simulator").count() === 4, "Simulator shows only those"); await chip("Outdoor").click(); ok(await cards() === 4 && await A.locator(".hist-badge.t-simulator").count() === 0, "Outdoor shows the rest"); ok(await chip("Casual").count() === 0, "a filter that would show the same rounds as Outdoor is not offered"); await chip(/^All/).click();
await A.locator(".hist-open", { hasText: "Moon Base" }).click(); await A.getByRole("button", { name: "Edit round" }).click(); await A.t("sim-review").waitFor(); ok(await box(A, 2).inputValue() === "6" && await A.t("sim-date").inputValue() === "2026-12-11", "Edit reopens the round as it was saved");
await box(A, 1).fill("4"); await saved(A); mine = await stored(A); ok(mine.length === 4 && mine.find((r) => /Moon/.test(r.courseName)).sim.scores[1] === 4, "the correction is saved on the same round");
await A.getByRole("button", { name: "Delete round" }).click(); const conf = A.getByRole("dialog").or(A.getByRole("alertdialog")); await conf.waitFor(); ok(/simulator statistics/.test(await conf.innerText()) && !/handicap/.test(await conf.innerText()), "deleting says what it changes"); await conf.getByRole("button", { name: "Delete round" }).click();
await until(async () => (await stored(A)).length === 3); ok((await stored(A)).length === 3, "deleted"); await A.t("hist-undo").click(); await until(async () => (await stored(A)).length === 4); ok((await stored(A)).some((r) => /Moon/.test(r.courseName) && r.sim.scores[1] === 4), "Undo brings the whole round back");

// ---- 9. My stats
await go(A, "#/stats"); await A.t("st-place").waitFor(); await until(async () => /\d/.test(await A.locator(".st-hcp-v").innerText()));
const after = await figures(); ok(JSON.stringify(after) === JSON.stringify(before), "the outdoor handicap, averages and bests are exactly what they were", { before, after }); await shot(A, "stats_outdoor_390"); await layout(A, "stats, 390");
await A.t("st-place-simulator").click(); await A.t("sim-records").waitFor(); const rec = await A.t("sim-records").innerText();
ok(await A.locator(".st-hcp").count() === 0 && /Lowest 18/.test(rec) && /80/.test(rec) && /Lowest 9/.test(rec), "Simulator has its own records and no handicap", rec); await shot(A, "stats_sim_390");
await A.t("st-place-all").click(); await A.t("sim-side").waitFor(); ok(/Outdoor/.test(await A.t("sim-side").innerText()) && await A.locator(".st-tile").count() === 0 && await A.locator(".s9-trend").count() === 0, "All puts the two side by side and does not average them together"); await shot(A, "stats_all_390");
await layout(A, "stats all, 390");

// ---- 10. the account, another device, a friend
await until(async () => ((await api("/api/account/me", ANA)).rounds || []).filter((r) => r.sim).length === 4); ok(((await api("/api/account/me", ANA)).rounds || []).filter((r) => r.sim && Object.keys(r.scores).length === 0).length === 4, "all four are on the account, sealed");
await api("/api/friends/request", BEN, { username: "ana_sims" }); await api("/api/friends/respond", ANA, { id: BEN.id, accept: true }); const priv = await api(`/api/friends/view/${ANA.id}`, BEN); ok(priv.ok === true && !/Moon Base|Cedar Mesa/.test(JSON.stringify(priv)), "a friend sees none of them while sharing is off");
for (const [w, h, mode, tag] of [[1280, 900, "coastal", "1280"], [1280, 900, "apex", "1280_dark"], [390, 844, "apex", "390_dark"], [320, 640, "coastal", "320"]]) {
  const D = await device(ANA, w, h, mode); await D.goto(base + "/#/history", { waitUntil: "load" }); await until(async () => (await D.locator(".hist-badge.t-simulator").count()) === 4); ok(await D.locator(".hist-badge.t-simulator").count() === 4, `${tag}: the rounds are on this device too`); await layout(D, `history, ${tag}`); await shot(D, `history_${tag}`);
  await D.locator(".hist-open", { hasText: "Moon Base" }).click(); await D.t("sim-detail").waitFor(); await shot(D, `detail_${tag}`);
  await go(D, "#/stats"); await D.t("st-place-simulator").click(); await D.t("sim-records").waitFor(); await layout(D, `stats, ${tag}`); await shot(D, `stats_sim_${tag}`); await D.t("st-place-all").click(); await D.t("sim-side").waitFor(); await shot(D, `stats_all_${tag}`);
  await D.goto(base + "/#/", { waitUntil: "load" }); await D.locator(".seg-btn").first().waitFor(); await shot(D, `home_${tag}`); await open(D); await D.t("sim-upload").waitFor(); await layout(D, `ways to enter, ${tag}`); await shot(D, `choose_${tag}`); reply = cardOf("unreadable-cells"); await D.t("sim-upload-in").setInputFiles({ name: "p.png", mimeType: "image/png", buffer: png3 }); await D.t("sim-review").waitFor(); await D.t("sim-stats").click(); await D.t("sim-more").click(); await layout(D, `review, ${tag}`); await shot(D, `review_${tag}`);
  await D.t("sim-mode-total").click(); await layout(D, `total only, ${tag}`); await shot(D, `total_${tag}`); ok(D.context()._dialogs.length === 0, `${tag}: no browser dialogs`); await D.context().close();
}
// ---- 11. signed out: kept on this phone, and no connection needed to type a round in
{ const G = await device(null, 390, 844); await open(G); await G.context().setOffline(true); await G.t("sim-upload-in").setInputFiles({ name: "p.png", mimeType: "image/png", buffer: png3 }); await G.t("sim-screen").getByRole("alert").waitFor(); ok(/offline/i.test(await G.t("sim-screen").getByRole("alert").innerText()), "offline, scanning says so");
  await G.t("sim-manual").click(); await G.t("sim-mode-total").click(); await G.t("sim-gross").fill("95"); ok(await G.t("sim-save").isEnabled(), "typing a round in works offline"); await G.context().setOffline(false); await saved(G); ok((await stored(G)).length === 1, "a guest keeps it on this device"); await go(G, "#/stats"); await G.t("sim-records").waitFor(); ok(/95/.test(await G.t("sim-records").innerText()), "with only simulator rounds, My stats opens on them"); await shot(G, "stats_only_sim_390"); await G.context().close(); }
ok(A.context()._dialogs.length === 0, "no browser dialogs");
console.log(`sim app: ${PASS} passed, ${FAIL} failed`); await browser.close(); await app.stop(); process.exit(FAIL ? 1 : 0);
