// LGSCHED9 — running app (real browser + real League / GolfRound DOs via miniflare + the built SPA):
//   1  New season opens as progressive sections with strong defaults; X close (44x44, "Close"), Escape and backdrop
//      close it without creating anything; focus returns to the opener
//   2  the start/end date controls never overlap: 390, 320, 844x390 landscape, iPhone 13 emulation, 130% zoom
//      (large text), invalid order is explained and blocks Create
//   3  Schedule: weekly "any day Mon–Sun" default, preview == the server's generated events, skip a week, set day
//   4  Points editor: no comma field; presets, edit a place, add a place, ties, dropped weeks, live preview
//   5  Makeup & playing ahead toggles; Create -> season + schedule saved in ONE action; tap count recorded
//   6  Schedule list shows windows / badges; event page explains when golfers can play; event editor sets a
//      per-event game + x2 special event (server state verified); golfer view shows the same
// Screenshots -> docs/review/lgsched9/ (390 signature + daylight, 320, 1280, landscape, iPhone 13 emulation).
// WebKit: Playwright's WebKit build can't be downloaded in this environment (host blocked), so iPhone checks run in
// Chromium with the iPhone 13 descriptor; physical-iPhone acceptance remains with the owner.
// Port: LGS9_PORT (default 18993).
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium, devices } = pw;
import { evidenceDir } from "./evidence_dir.mjs";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";
import { tmpdir } from "os";
import { startApp, BLOCK } from "./lgsched9_harness.mjs";
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";

let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), PORT = await freePort(process.env.LGS9_PORT);
const EVID = evidenceDir(ROOT, "lgsched9"); const SHOT = process.env.SHOTS !== "0"; if (SHOT) mkdirSync(EVID, { recursive: true });
const so = join(tmpdir(), `lgs9_sched_${process.pid}.mjs`); await build({ entryPoints: [join(ROOT, "src/lib/leagueSchedule.ts")], bundle: true, format: "esm", outfile: so, logLevel: "silent" });
const S = await import(so);
const app = await startApp(ROOT, PORT);
const { api, base } = app;
// P10-A: a league is created by a signed-in GS2 account, which is its commissioner; that account is signed in on the admin pages.
const cmA = await api("/api/account/create", { name: "Wanaki Commissioner" });
const COMM = { id: cmA.accountId, secret: cmA.secret, name: "Wanaki Commissioner" }, CMH = { "x-account-id": cmA.accountId, "x-account-secret": cmA.secret };
const L = await api("/api/league/create", { name: "Wanaki Tuesday", tz: "America/Toronto" }, CMH);
const A = { "x-league-admin": L.adminSecret, "x-league-client": "2", ...CMH };
// P10-A2: joining a league needs a GS2 account — each member joins signed in (Ann's phone is signed in to her account).
const mem = {}, memAcct = {};
for (const n of ["Ann Fox", "Bo Lee", "Cy Park"]) { const a = await api("/api/account/create", { name: n }); memAcct[n] = { id: a.accountId, secret: a.secret, name: n }; mem[n] = await api(`/api/league/${L.code}/join`, { name: n }, { "x-account-id": a.accountId, "x-account-secret": a.secret }); }
ok(Object.values(mem).every((m) => m.memberToken), "setup: three members join signed in");
const adminLs = JSON.stringify([{ code: L.code, name: "Wanaki Tuesday", memberId: "", adminSecret: L.adminSecret }]);
const annLs = JSON.stringify([{ code: L.code, name: "Wanaki Tuesday", memberId: mem["Ann Fox"].memberId, memberToken: mem["Ann Fox"].memberToken }]);
const state = () => api(`/api/league/${L.code}/state`, null, A);
const START = "2027-05-05", END = "2027-08-29"; // Wed .. Sun

const browser = await blockProductionAll(await chromium.launch()); // the production site is never contacted from a test
const errs = [];
const mkCtx = async (opts, ls, acct = null) => {
  const ctx = await browser.newContext(opts);
  await ctx.route(BLOCK, (r) => r.abort());
  await ctx.addInitScript(([v, a]) => { if (!sessionStorage.getItem("__i")) { sessionStorage.setItem("__i", "1"); localStorage.setItem("gs:leagues", v); if (a) localStorage.setItem("gs:account", JSON.stringify(a)); } }, [ls, acct]);
  const p = await ctx.newPage(); p.on("pageerror", (e) => errs.push(String(e)));
  return { ctx, p };
};
const shot = async (p, name, both = false) => {
  if (!SHOT) return;
  await p.screenshot({ path: join(EVID, `${name}.png`) });
  if (both) { await p.evaluate(() => document.documentElement.setAttribute("data-appearance", "apex")); await p.screenshot({ path: join(EVID, `${name}_apex.png`) }); await p.evaluate(() => document.documentElement.removeAttribute("data-appearance")); }
};
// Geometry of the two season date controls: never overlapping, both inside the sheet, readable width.
const dateGeom = (p) => p.evaluate(() => {
  const ins = [...document.querySelectorAll("#lgs-start, #lgs-end")].map((e) => e.getBoundingClientRect());
  const sh = document.querySelector(".lgs-sheet")?.getBoundingClientRect();
  if (ins.length !== 2 || !sh) return null;
  const [a, b] = ins; const overlap = !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
  return { overlap, inside: ins.every((r) => r.left >= sh.left - 0.5 && r.right <= sh.right + 0.5), minW: Math.min(a.width, b.width), stacked: b.top >= a.bottom - 0.5 };
});
const xCheck = (p) => p.evaluate(() => { const x = document.querySelector(".lgs-sheet .lgs-x[aria-label='Close']"); if (!x) return null; const r = x.getBoundingClientRect(); return { w: r.width, h: r.height, vis: r.top >= 0 && r.bottom <= innerHeight }; });
let taps = 0; const tap = async (loc) => { taps++; await loc.click(); };

try {
  // ---------- 1. open / dismiss ----------
  let { ctx, p } = await mkCtx({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 }, adminLs, COMM);
  await p.goto(`${base}/#/leagues/${L.code}`);
  const setup = p.getByRole("button", { name: "Set up season" }).first();
  await setup.waitFor({ timeout: 15000 });
  await setup.click();
  const dlg = p.getByRole("dialog", { name: "New season" });
  await dlg.waitFor();
  const xc = await xCheck(p);
  ok(xc && xc.w >= 44 && xc.h >= 44 && xc.vis, `visible 44x44 Close button (got ${JSON.stringify(xc)})`);
  ok(await p.locator("#lgs-sec-season[aria-expanded=true]").count() === 1 && await p.locator(".lgs-sec").count() === 5, "five progressive sections; Season open first");
  await p.keyboard.press("Escape");
  ok(await dlg.count() === 0 && (await state()).seasons.length === 0, "Escape closes the setup and creates nothing");
  ok(await p.evaluate(() => document.activeElement?.textContent?.includes("Set up season")), "focus returns to the control that opened it");
  await setup.click(); await dlg.waitFor();
  await p.mouse.click(5, 5);
  ok(await dlg.count() === 0 && (await state()).seasons.length === 0, "tapping outside closes it, nothing saved");
  await setup.click(); await dlg.waitFor();
  await p.locator(".lgs-sheet .lgs-x[aria-label='Close']").click();
  ok(await dlg.count() === 0, "X closes it");

  // ---------- 2. dates ----------
  taps = 0;
  await tap(setup); await dlg.waitFor();
  await p.fill("#lgs-start", START); await p.fill("#lgs-end", END); taps += 2;
  let g = await dateGeom(p);
  ok(g && !g.overlap && g.inside && g.stacked && g.minW >= 120, `390: Starts/Ends on their own rows, inside the sheet (got ${JSON.stringify(g)})`);
  await shot(p, "after_season_390", true);
  await p.fill("#lgs-end", "2027-04-01");
  ok(await p.getByText("The season ends before it starts.").count() === 1 && await p.locator(".lgs-foot .ag-done").isDisabled(), "end before start: explained, Create disabled");
  await p.fill("#lgs-end", END);
  ok(!(await p.locator(".lgs-foot .ag-done").isDisabled()), "valid dates re-enable Create");

  // ---------- 3. schedule ----------
  await tap(p.locator("#lgs-sec-schedule"));
  const cfg0 = S.cleanSchedule(S.DEFAULT_SCHEDULE, { start: START, end: END });
  const want = S.generateSlots({ start: START, end: END }, cfg0);
  ok(await p.locator(".lgs-slot").count() === want.length && want.length === 17, `preview lists ${want.length} weekly events (got ${await p.locator(".lgs-slot").count()})`);
  ok(await p.locator(".lgx-opt[aria-checked=true]").filter({ hasText: "Any day that week" }).count() === 1, "default: any day that week (Mon–Sun)");
  ok((await p.locator(".lgs-slot").first().textContent()).includes("May 5 – 9"), "partial first week: Wed May 5 – Sun May 9");
  await shot(p, "after_schedule_390", true);
  await tap(p.locator(".lgs-slot").nth(8).locator(".lgs-skip"));
  ok((await p.locator(".lgs-prev-h").textContent()).includes("16 events") && (await p.locator(".lgs-prev-h").textContent()).includes("1 skipped"), "skipping a week updates the count");
  // ---------- 4. scoring ----------
  await tap(p.locator("#lgs-sec-scoring"));
  ok(await p.locator(".lgs-sheet input").evaluateAll((els) => !els.some((e) => /,/.test(e.value))), "no comma-separated points field");
  ok(await p.locator(".lgs-place").count() === 8, "Standard preset: 8 labelled places");
  await tap(p.getByRole("radio", { name: /Top 5/ }));
  ok(await p.locator(".lgs-place").count() === 5 && await p.locator("#lgs-pt-0").inputValue() === "10", "Top 5 preset fills 10-7-5-3-1");
  await p.fill("#lgs-pt-0", "12"); taps++;
  ok((await p.locator(".lgs-ex span").first().textContent()).includes("12") && await p.locator(".lgs-chip.static.on").filter({ hasText: "Custom" }).count() === 1, "editing a place updates the live preview and marks it Custom");
  await tap(p.getByRole("button", { name: /Add 6th place/ }));
  ok(await p.locator(".lgs-place").count() === 6, "a place can be added");
  await tap(p.getByRole("radio", { name: "Each gets the higher" }));
  ok((await p.locator(".lgs-ex span").nth(1).textContent()).includes("7") && (await p.locator(".lgs-ex span").nth(2).textContent()).includes("7"), "ties: each tied golfer gets the higher place (7)");
  await tap(p.getByRole("button", { name: "Drop one more week" }));
  ok((await p.locator(".lgs-preview p").textContent()).includes("best 15 weeks"), "dropped weeks shown in the season preview");
  await shot(p, "after_points_390", true);
  // ---------- 5. makeup / ahead, create ----------
  await tap(p.locator("#lgs-sec-play"));
  await tap(p.locator("#lgs-adv")); await tap(p.locator("#lgs-mk"));
  ok(await p.locator("#lgs-ap[aria-checked=true]").count() === 1, "approval on by default once off-date play is allowed");
  await shot(p, "after_makeup_390", true);
  const create = p.locator(".lgs-foot .ag-done");
  ok((await create.textContent()).includes("16 events"), "primary action says what will be created");
  await tap(create);
  await dlg.waitFor({ state: "detached" });
  const st1 = await state();
  const sea = st1.seasons[0];
  ok(st1.seasons.length === 1 && sea.start === START && sea.end === END && sea.schedule?.frequency === "weekly" && sea.schedule.skip.length === 1, "season + schedule saved");
  ok(st1.events.length === 16 && st1.events.every((e) => e.windowStart >= START && e.windowEnd <= END), `16 events created inside the season in one action (got ${st1.events.length})`);
  ok(sea.points.join() === "12,7,5,3,1,0" && sea.tieRule === "high" && sea.dropWorst === 1 && sea.play.advance && sea.play.makeup && sea.play.approval, "points, ties, drops and makeup/advance policy saved exactly");
  console.log(`  taps to create a season with its 16-event schedule (incl. edits shown above): ${taps}`);
  const tapsAll = taps;
  // ---------- 6. schedule list, event page, event editor ----------
  await p.getByRole("tab", { name: "Schedule" }).click();
  ok(await p.locator(".lgx-ev").count() === 16 && (await p.locator(".lgx-ev").first().textContent()).includes("May 5 – 9"), "schedule shows each event's window");
  await shot(p, "after_schedule_list_390", true);
  await p.locator(".lgx-ev").nth(2).click();
  await p.locator(".lgs-playline").first().waitFor();
  const line = await p.locator(".lgs-playline").first().textContent();
  ok(/Play any day May 17 – 23/.test(line) && /ahead from May 10/.test(line) && /makeup until Jun 6/.test(line) && /approval/.test(line), `event page explains when golfers can play (got "${line}")`);
  await p.getByRole("button", { name: "Edit event" }).click();
  const ed = p.getByRole("dialog", { name: "Edit event" }); await ed.waitFor();
  const xe = await xCheck(p); ok(xe && xe.w >= 44 && xe.vis, "event editor has the visible Close button");
  // the course picker opens ABOVE the editor and Escape closes only the picker (found by the P4 gate)
  await p.locator(".lgs-sheet .lgx-pick").click(); await p.locator(".cp-sheet").waitFor();
  const topIsPicker = await p.evaluate(() => { const r = document.querySelector(".cp-sheet").getBoundingClientRect(); const el = document.elementFromPoint(r.left + r.width / 2, r.top + 20); return !!el?.closest(".cp-sheet"); });
  ok(topIsPicker, "course picker stacks above the event editor");
  await p.waitForFunction(() => !!document.activeElement?.closest(".cp-sheet"), null, { timeout: 5000 }); // the picker focuses its search
  await p.keyboard.press("Escape"); await p.locator(".cp-sheet").waitFor({ state: "detached", timeout: 5000 });
  ok(await ed.isVisible(), "Escape in the course picker leaves the event editor open");
  // MODAL9: the reason prompt is an in-app dialog (askText), stacked above the editor; X / Escape / Back cancel and send nothing
  {
    const cancelBtn = p.locator(".lgs-sheet button", { hasText: "Cancel this event" });
    const ask = p.locator("[data-testid='m9-ask-text']");
    const before = JSON.stringify((await state()).events.map((e) => [e.id, e.status || "", e.rev || 0]));
    await cancelBtn.click(); await ask.waitFor();
    const ax = await p.evaluate(() => { const x = document.querySelector("[data-testid='m9-ask-text'] .m9-x"); const r = x?.getBoundingClientRect(); return r ? { w: r.width, h: r.height, name: x.getAttribute("aria-label"), vis: r.top >= 0 && r.bottom <= innerHeight } : null; });
    ok(ax && ax.w >= 44 && ax.h >= 44 && ax.name === "Close" && ax.vis, "MODAL9: reason dialog has a visible 44px X named Close");
    ok(await p.evaluate(() => !!document.activeElement?.closest("[data-testid='m9-ask-text']")), "MODAL9: focus moves into the reason dialog");
    if (SHOT) { await p.screenshot({ path: evidenceDir(ROOT, "modal9", "after_reason_dialog_390.png") }); }
    await p.keyboard.press("Escape"); await ask.waitFor({ state: "detached" });
    ok(await ed.isVisible(), "MODAL9: Escape closes only the reason dialog; the event editor stays open");
    await cancelBtn.click(); await ask.waitFor(); await p.locator("[data-testid='m9-ask-text'] .m9-x").click(); await ask.waitFor({ state: "detached" });
    await cancelBtn.click(); await ask.waitFor(); await p.goBack(); await ask.waitFor({ state: "detached" });
    ok(await ed.isVisible(), "MODAL9: Back closes only the reason dialog");
    await p.waitForTimeout(300);
    ok(JSON.stringify((await state()).events.map((e) => [e.id, e.status || "", e.rev || 0])) === before, "MODAL9: closing the reason dialog (Escape, X, Back) cancels nothing");
    ok(await p.evaluate(() => document.activeElement?.textContent?.includes("Cancel this event")), "MODAL9: focus returns to the Cancel this event button");
  }
  await p.locator(".lgs-sheet select").first().selectOption("stableford");
  await p.getByRole("switch", { name: /Special event/ }).click();
  await p.getByRole("radio", { name: "x2" }).click();
  await shot(p, "after_event_editor_390", true);
  await p.locator(".lgs-foot .ag-done").click(); await ed.waitFor({ state: "detached" });
  const evS = (await state()).events.sort((a, b) => a.date.localeCompare(b.date))[2];
  ok(evS.gameId === "stableford" && evS.special?.multiplier === 2 && evS.edited === true, "per-event game + x2 special event saved on that event only");
  await p.getByRole("button", { name: "Back to season" }).click();
  await p.getByRole("tab", { name: "Schedule" }).click();
  ok((await p.locator(".lgx-ev").nth(2).textContent()).includes("Stableford") && (await p.locator(".lgx-ev").nth(2).textContent()).includes("x2"), "schedule row shows the event's game and multiplier");
  // edit season: summaries, regeneration preview keeps edited event
  await p.getByRole("button", { name: "Edit season" }).click();
  const es = p.getByRole("dialog", { name: "Edit season" }); await es.waitFor();
  ok(await p.locator(".lgs-sec-h[aria-expanded=true]").count() === 0 && (await p.locator("#lgs-sec-schedule").textContent()).includes("Weekly · any day Mon–Sun · 16 events"), "editing: all sections collapsed with one-line summaries");
  await p.locator("#lgs-sec-schedule").click();
  await p.getByRole("radio", { name: /On a set day/ }).click();
  await p.getByRole("radio", { name: "Tuesday" }).click();
  ok((await p.locator(".lgs-prev .lgs-hint").textContent()).includes("kept"), "regeneration preview says which events are kept");
  await shot(p, "after_edit_season_regen_390");
  await p.keyboard.press("Escape");
  ok((await state()).events.every((e) => e.playMode === "window"), "closing the edit without saving changes nothing");
  await ctx.close();

  // ---------- 2b. date controls at 320, landscape, iPhone 13 emulation, large text, 1280 ----------
  for (const [tag, opts] of [["320", { viewport: { width: 320, height: 640 }, deviceScaleFactor: 2 }], ["landscape", { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2 }], ["iphone13", { ...devices["iPhone 13"] }], ["1280", { viewport: { width: 1280, height: 860 } }]]) {
    ({ ctx, p } = await mkCtx(opts, adminLs, COMM));
    await p.goto(`${base}/#/leagues/${L.code}`);
    await p.getByRole("button", { name: "Edit season" }).waitFor({ timeout: 15000 });
    await p.getByRole("button", { name: "Edit season" }).click(); await p.locator("#lgs-sec-season").click();
    g = await dateGeom(p); const x = await xCheck(p);
    ok(g && !g.overlap && g.inside && g.minW >= 110, `${tag}: date controls don't overlap and stay inside the sheet (${JSON.stringify(g)})`);
    ok(x && x.w >= 44 && x.vis, `${tag}: Close button visible`);
    const footVis = await p.evaluate(() => { const r = document.querySelector(".lgs-foot .ag-done")?.getBoundingClientRect(); return !!r && r.bottom <= innerHeight + 0.5 && r.top >= 0; });
    ok(footVis, `${tag}: the primary action stays on screen while the body scrolls`);
    await p.waitForTimeout(350); await shot(p, `after_season_${tag}`);
    if (tag === "320") {
      await p.locator("#lgs-sec-scoring").click(); await p.waitForTimeout(350); await shot(p, "after_points_320");
      const over = await p.evaluate(() => [...document.querySelectorAll(".lgs-sheet *")].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX === "visible" && e.clientWidth > 0 && !(e instanceof HTMLInputElement) && !(e instanceof HTMLSelectElement)).length);
      ok(over === 0, `320: nothing in the points editor overflows (got ${over})`);
      await p.evaluate(() => { document.body.style.zoom = "1.3"; });
      await p.locator("#lgs-sec-season").click();
      g = await dateGeom(p);
      ok(g && !g.overlap, `320 + 130% zoom (large text): date controls still don't overlap (${JSON.stringify(g)})`);
      await shot(p, "after_season_320_zoom130");
    }
    if (tag === "iphone13") {
      // keyboard-open approximation: the name field focused, the sheet still dismissable and Create reachable
      await p.locator(".lgs-sheet input.lgx-in").first().focus();
      ok(await p.locator(".lgs-sheet .lgs-x[aria-label='Close']").isVisible(), "iPhone 13: with a text field focused, Close stays visible");
    }
    if (tag === "1280") { await p.keyboard.press("Escape"); await p.getByRole("tab", { name: "Season" }).click().catch(() => {}); await shot(p, "after_league_1280"); }
    await ctx.close();
  }

  // ---------- golfer view ----------
  ({ ctx, p } = await mkCtx({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 }, annLs, memAcct["Ann Fox"]));
  await p.goto(`${base}/#/leagues/${L.code}`);
  await p.getByRole("tab", { name: "Schedule" }).click({ timeout: 15000 });
  ok(await p.locator(".lgx-ev").count() === 16 && await p.getByRole("button", { name: "Add event" }).count() === 0, "golfer sees the schedule, no commissioner controls");
  await p.locator(".lgx-ev").nth(2).click();
  ok((await p.locator(".lgs-playline").first().textContent()).includes("ahead from"), "golfer sees when they can play (incl. playing ahead)");
  await shot(p, "after_golfer_event_390", true);
  await ctx.close();
  ok(errs.length === 0, `no page errors (${errs.slice(0, 2).join(" | ")})`);
  console.log(`  tap count: before = 1 + 9 form fields + per event (Add event, date, course picker 3, save = 6) x 16 = ~106; after = ${tapsAll} (with deliberate edits)`);
} catch (e) { FAIL++; console.log("  FAIL: threw", e?.stack || e); }
await browser.close(); await app.stop();
console.log(`LGSCHED9 running app: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
