// RV2 — Course Management journeys found in the second review, on the RUNNING app (built SPA + real worker in
// miniflare; production blocked on every context by the harness, ux/p12_netguard.mjs).
//   1  A platform owner who already belongs to a real club can open the test club for the first time from that
//      club's Overview (the button existed only on the no-club screen; the owner had to call the API by hand).
//   2  Staff "Create invite code" says what it makes (it was labelled a link and produced a code to paste).
//   3  A test-club member below administrator (Viewer) has no Settings entry, so the sandbox block (test activity
//      and their own test rounds) is on their Overview; the simulation and the reset stay with the roles that hold
//      them.
//   4  A test round's simulated-position buttons are 44 px targets.
//      Its diagram opens (it stopped with an error on a hazard drawn in the workspace, which has no centre point)
//      and, drawn in GS2, is not captioned "Diagram from OpenStreetMap".
//   5  "Reset test activity" empties the Test activity panel at once, without leaving and reopening the screen.
//   node ux/rv2_club_app_test.mjs     (after npx vite build and the worker bundle)
import { join } from "node:path";
import { startApp, chromium, shotDir, until, T, text } from "./gap4_harness.mjs";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const SHOTS = shotDir(), SHOT = process.env.SHOTS !== "0";
const shot = async (pg, name) => { if (SHOT) await pg.screenshot({ path: join(SHOTS, name), fullPage: false }); };
const app = await startApp(await freePort(process.env.RV2C_PORT));
console.log("RV2 Course Management journeys (running app)");
const OWNER = await app.signup("rv2owner", "Sam"); await app.makeOwner(OWNER);
const TESTER = await app.signup("rv2tester", "Tess Tester");
const browser = await chromium.launch(); const ctxs = [];
const errs = [];
const device = async (acc, w = 390, h = 844) => { const ctx = await app.newCtx(browser, w, h, { acc }); ctxs.push(ctx); const pg = await ctx.newPage(); pg.on("pageerror", (e) => errs.push(String(e).slice(0, 160))); return { ctx, pg }; };
const sect = async (name, fn) => { try { await fn(); } catch (e) { FAIL++; console.log(`  FAIL: aborted (${name}):`, String(e && e.stack || e).slice(0, 500)); } };
const real = await app.api("/api/org/create", OWNER, { name: "Riverside Golf Club" });
ok(real.status === 200 && !!real.orgId, `setup: the platform owner already owns a real club (${real.status})`);
ok(!((await app.api("/api/account/me", OWNER)).orgs || []).some((o) => o.orgId === "gss-test-club"), "setup: the test club has never been opened");
const O = await device(OWNER);

await sect("owner opens the test club", async () => {
  await O.pg.goto(app.base + "/#/org"); await O.pg.waitForSelector(".cm-hero");
  ok(/Riverside Golf Club/.test(await O.pg.locator(".cm-hero").innerText()), "the owner's Course Management opens on their real club");
  const panel = O.pg.locator(T("cm-open-testclub"));
  ok(await until(async () => await panel.count() === 1, 4000), "its Overview offers the test club to the platform owner");
  const btn = panel.getByRole("button", { name: "Set up / open the test club" });
  { const b = await btn.boundingBox({ timeout: 2000 }).catch(() => null); ok(!!b && b.height >= 44, `the button is a 44px target (${b && Math.round(b.height)})`); }
  await shot(O.pg, "rv2_owner_open_testclub_390.png");
  await btn.click({ timeout: 3000 });
  ok(await until(async () => /GS2 Test Golf Club/.test(await O.pg.locator(".cm-hero").innerText()) && /Sandbox \(test\)/.test(await O.pg.locator(".cm-hero").innerText())), "one tap opens the GS2 Test Golf Club, marked Sandbox (test)");
  const me = await app.api("/api/account/me", OWNER);
  ok((me.orgs || []).some((o) => o.orgId === "gss-test-club") && (me.orgs || []).some((o) => o.orgId === real.orgId), "the test club is added to the owner's clubs beside the real one");
  ok(await O.pg.locator(T("cm-open-testclub")).count() === 0, "the offer is gone once the test club is one of the owner's clubs");
});

await sect("invite code wording", async () => {
  if (!((await app.api("/api/account/me", OWNER)).orgs || []).some((o) => o.orgId === "gss-test-club")) await app.api("/api/org/test-club", OWNER, {}); // an older build: opened by hand, as the reviewer had to
  await O.pg.goto(app.base + "/#/org/staff"); await O.pg.reload(); await O.pg.waitForSelector(".cm-panel");
  if (!/GS2 Test Golf Club/.test(await O.pg.locator(".cm-brand .bn").first().innerText().catch(() => ""))) { await O.pg.locator(".cm-hamb").click(); await O.pg.getByRole("combobox", { name: "Club" }).selectOption("gss-test-club"); await O.pg.locator(".cm-drawer-panel button", { hasText: "Staff" }).click().catch(() => {}); }
  const invite = O.pg.locator(".cm-panel", { hasText: "Invite a staff member" }); await invite.waitFor();
  ok(await invite.getByRole("button", { name: "Create invite code" }).count() === 1 && await invite.getByRole("button", { name: /invite link/i }).count() === 0, "the button reads Create invite code (not link)");
  await invite.getByRole("combobox", { name: "Role" }).selectOption("viewer");
  await invite.locator("button.cm-btn.primary").click();
  const code = invite.locator("code"); await code.waitFor();
  const val = (await code.innerText()).trim();
  ok(/^gss-test-club~[A-Za-z0-9]+$/.test(val), `what it makes is a code (${val.replace(/~.*/, "~…")})`);
  ok((await invite.innerText()).replace(/\s+/g, " ").includes('Share this one-time invite code (expires in 7 days). They sign in, open Course management and paste it under "Join with an invite".'), "and the text says where the invited person pastes it");
  const acc = await app.api("/api/org/gss-test-club/accept", TESTER, { code: val.split("~")[1] });
  ok(acc.ok === true, `setup: the tester accepts it and is a Viewer of the test club (${acc.status})`);
});

let ROUND = ""; const TC = await app.api("/api/org/test-club", OWNER, {});
const Tt = await device(TESTER);
await sect("viewer's sandbox", async () => {
  await Tt.pg.goto(app.base + "/#/org"); await Tt.pg.waitForSelector(".cm-hero");
  ok(/GS2 Test Golf Club/.test(await Tt.pg.locator(".cm-hero").innerText()) && /Viewer/.test(await Tt.pg.locator(".cm-hero").innerText()), "the tester opens the test club as a Viewer");
  await Tt.pg.locator(".cm-hamb").click();
  const nav = (await Tt.pg.locator(".cm-drawer-panel .cm-nav button").allInnerTexts()).map((s) => s.replace(/\s+/g, " ").trim());
  ok(!nav.includes("Settings") && !nav.includes("Staff") && nav.includes("Overview"), `a Viewer's menu has no Settings or Staff (${nav.join(", ")})`);
  await Tt.pg.getByRole("button", { name: "Close" }).first().click();
  const box = Tt.pg.locator(T("cm-sandbox"));
  ok(await until(async () => await box.count() === 1, 4000), "the sandbox block is on the Viewer's Overview");
  ok(await box.locator(T("cm-testactivity")).count() === 1 && await box.locator(T("cm-teststats")).count() === 1, "it holds Test activity and Your test rounds");
  ok(await until(async () => /Your test rounds 0 saved/.test((await box.locator(T("cm-teststats")).innerText().catch(() => "")).replace(/\s+/g, " ")), 6000), "Your test rounds starts at 0 saved");
  ok(await box.locator(T("cm-sim")).count() === 0 && await box.locator(T("cm-testreset-btn")).count() === 0 && await Tt.pg.getByRole("button", { name: "Reset test course" }).count() === 0, "a Viewer is not offered the simulation, the reset or the course reset");
  await shot(Tt.pg, "rv2_viewer_sandbox_390.png");
});

await sect("test round", async () => {
  await Tt.pg.goto(app.base + "/#/"); await Tt.pg.locator(".cpi .searchbox input").waitFor();
  await Tt.pg.locator(".cpi .searchbox input").fill("GS2 Test");
  await Tt.pg.locator(".cpi button.srow", { hasText: "GS2 Test Golf Club" }).first().click(); await Tt.pg.locator(".coursecard").waitFor();
  await Tt.pg.locator("button.primary", { hasText: /Create round/ }).click();
  await Tt.pg.waitForFunction(() => /#\/r\//.test(location.hash));
  ROUND = await Tt.pg.evaluate(() => (location.hash.match(/#\/r\/([A-Za-z0-9]+)/) || [])[1] || "");
  ok(/^[A-Z0-9]{4,}$/.test(ROUND), `the tester starts a round on the test course (${ROUND})`);
  await Tt.pg.locator("nav.tabs button", { hasText: "Play" }).click();
  const bar = Tt.pg.locator(T("sim-bar")); await bar.waitFor({ timeout: 20000 });
  const sizes = await bar.locator("button").evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [e.textContent.trim(), Math.round(r.width), Math.round(r.height)]; }));
  ok(sizes.length === 4 && sizes.map((x) => x[0]).join("|") === "Off|Tee|Mid-hole|Green", `the simulated-position buttons are Off, Tee, Mid-hole, Green (${sizes.map((x) => x[0]).join("|")})`);
  ok(sizes.every((x) => x[1] >= 44 && x[2] >= 44), `each is a 44px target (${sizes.map((x) => `${x[1]}x${x[2]}`).join(", ")})`);
  ok(await Tt.pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "the strip does not make the round scroll sideways at 390");
  await shot(Tt.pg, "rv2_sim_bar_390.png");
  // the test course's map was drawn in GS2, not taken from OpenStreetMap: its diagram says so
  await Tt.pg.goto(`${app.base}/#/r/${ROUND}?nomap=1`); await Tt.pg.reload(); await Tt.pg.locator("nav.tabs button", { hasText: "Play" }).click(); // the diagram presentation of the hole
  const note = Tt.pg.locator(".hm-note"); await note.waitFor({ timeout: 15000 });
  const mapProv = (await app.api(`/api/holemap?lat=${TC.course.lat}&lng=${TC.course.lng}&holes=18&cid=${encodeURIComponent(TC.course.id)}`, TESTER)).provenance;
  ok(await Tt.pg.locator("svg.holemap, .holemap svg, .hm-svg").count() >= 1 && await Tt.pg.locator(".hm-bunker, .hm-water").count() >= 1, `the diagram draws the hole with its workspace-drawn hazards (${await Tt.pg.locator(".hm-bunker, .hm-water").count()} drawn)`);
  const posted = (await app.api("/api/holemap", TESTER, { lat: TC.course.lat, lng: TC.course.lng, holes: 18, card: [], hv: 1, courseId: TC.course.id, layout: null })).provenance;
  ok(mapProv === "admin" && posted === "admin", `the test-course map is served as drawn in GS2 on both read paths (GET ${mapProv}, POST ${posted}; the app's own read used to say "osm")`);
  ok(/^Course diagram mapped in GS2 \(may include © OpenStreetMap data\) · straight-line yards/.test(await note.innerText()), `its caption does not credit OpenStreetMap as the source (${(await note.innerText()).slice(0, 90)})`);
});

await sect("reset re-reads the list", async () => {
  await O.pg.goto(app.base + "/#/org/settings"); await O.pg.reload(); await O.pg.waitForSelector(".cm-panel");
  if (!/GS2 Test Golf Club/.test(await O.pg.locator(".cm-brand .bn").first().innerText().catch(() => ""))) { await O.pg.locator(".cm-hamb").click(); await O.pg.getByRole("combobox", { name: "Club" }).selectOption("gss-test-club"); await O.pg.locator(".cm-drawer-panel button", { hasText: "Settings" }).click().catch(() => {}); }
  const act = O.pg.locator(T("cm-testactivity")); await act.waitFor({ timeout: 15000 }); await act.scrollIntoViewIfNeeded();
  const rows = O.pg.locator(`${T("cm-testrounds")} .cm-roster`);
  ok(await until(async () => await rows.count() === 1), "the administrator's Test activity lists the tester's round");
  ok(/^Tess Tester · in progress/.test((await rows.first().innerText().catch(() => "")).replace(/\s+/g, " ")), `it reads "Tess Tester · in progress" (${(await rows.first().innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 60)})`);
  const rb = O.pg.locator(T("cm-testreset-btn")); await rb.scrollIntoViewIfNeeded(); await rb.click();
  const dlg = O.pg.locator(T("m9-ask-confirm")); await dlg.waitFor(); await dlg.getByRole("button", { name: "Reset test activity" }).click();
  await O.pg.locator(".cm-msg", { hasText: "Test activity reset" }).waitFor();
  const emptied = await until(async () => await rows.count() === 0 && /No test rounds yet/.test(await act.innerText()), 6000);
  ok(emptied === true, `the panel empties at once, on the same screen (${(await act.innerText()).replace(/\s+/g, " ").slice(0, 110)})`);
  ok(/#\/org\/settings/.test(O.pg.url()), "the administrator never left Settings");
  ok(((await app.api("/api/org/test-club/activity", OWNER)).rounds || []).length === 0, "server: no test round is listed any more");
  await shot(O.pg, "rv2_reset_empties_activity_390.png");
});

ok(errs.length === 0, `no page error on any screen (${errs.slice(0, 3).join(" | ")})`);
ok(ctxs.every((c) => c._dialogs.length === 0), `no native dialog was shown (${ctxs.flatMap((c) => c._dialogs).join(" | ")})`);
ok(ctxs.every((c) => c._net.attempts().length === 0), `production was never contacted (${ctxs.flatMap((c) => c._net.attempts()).join(", ")})`);
await browser.close(); await app.stop();
console.log(`\nRV2 Course Management journeys: ${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0);
