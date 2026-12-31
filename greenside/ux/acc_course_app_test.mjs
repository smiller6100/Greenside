// ACCEPT (course representative side) — defects found by driving Course Management as a club manager, on the RUNNING
// app (built SPA + real worker in miniflare; production blocked on every context by the harness, ux/p12_netguard.mjs).
//   1  Ownership is never one tap away: the staff role list has no "Owner" choice, the server refuses a role change to
//      owner (ownership moves only through Make owner: they accept, the owner confirms), and a change of role is not
//      announced as a removal.
//   2  A staff member who is removed is not left on "Course Management could not be loaded": their own list of clubs
//      follows the club's answer, they are told access ended, and they can join another club at once.
//   3  The test-club button is offered to the platform owner only (everyone else was shown a button that only refused).
//   4  "Claim this course" says what is still missing while Send is unavailable.
//   5  Outing groups, on a phone: the Auto-fill confirmation is on screen (it was laid out off the left edge, so the
//      action could not be completed), and the three group selects are 44px targets.
//   6  A club outing's title banner and leaderboard sponsor can be set from the outing page (there was no way to), and
//      they show on its registration page.
//   7  The outing's Join link is the join front door (#/join/CODE). A golfer who opens the scorecard address of a
//      registration-run outing is not offered a self-join the server refuses (they were shown as joined, then vanished).
//   8  Registration screens say so when a request does not get through: a management link (it stayed on Loading for good),
//      Manage / Cancel registration and the staff CSV import and export (they did nothing), and each works on the next try.
//   node ux/acc_course_app_test.mjs     (after npx vite build and the worker bundle)
import { join } from "node:path";
import { mkdirSync } from "node:fs";
import { startApp, chromium, until, T, text } from "./gap4_harness.mjs";
import { evidenceDir } from "./evidence_dir.mjs";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const SHOTS = evidenceDir(process.cwd(), "p12", "accept"); mkdirSync(SHOTS, { recursive: true }); const SHOT = process.env.SHOTS !== "0";
const shot = async (pg, name) => { if (SHOT) await pg.screenshot({ path: join(SHOTS, name), fullPage: false }); };
const app = await startApp(await freePort(process.env.ACC_COURSE_PORT));
console.log("ACCEPT course-side journeys (running app)");
const OWNER = await app.signup("accplat", "Sam Platform"); await app.makeOwner(OWNER);
const PAT = await app.signup("accpat", "Pat Manager"), LEE = await app.signup("acclee", "Lee Staff"), BOB = await app.signup("accbob", "Bob Rival"), GUS = await app.signup("accgus", "Gus Golfer");
const browser = await chromium.launch(); const ctxs = []; const errs = [];
const device = async (acc, w = 390, h = 844) => { const ctx = await app.newCtx(browser, w, h, { acc }); ctxs.push(ctx); const pg = await ctx.newPage(); pg.on("pageerror", (e) => errs.push(String(e).slice(0, 160))); return { ctx, pg }; };
const sect = async (name, fn) => { try { await fn(); } catch (e) { FAIL++; console.log(`  FAIL: aborted (${name}):`, String(e && e.stack || e).slice(0, 500)); } };
const nav = async (pg, n) => { await pg.locator(".cm-hamb").click(); await pg.locator(".cm-drawer-panel button", { hasText: new RegExp("^" + n) }).click(); };
const flat = (s) => s.replace(/\s+/g, " ");

const ORG = (await app.api("/api/org/create", PAT, { name: "Riverside Golf Club" })).orgId;
const ORG2 = (await app.api("/api/org/create", BOB, { name: "Kestrel Ridge Golf Club" })).orgId;
ok(!!ORG && !!ORG2, "setup: two clubs, each with its own owner");
{ const inv = await app.api(`/api/org/${ORG}/invite`, PAT, { role: "admin" }); const a = await app.api(`/api/org/${ORG}/accept`, LEE, { code: inv.code }); ok(a.ok === true, `setup: Lee is an administrator of Riverside (${a.status})`); }
const P = await device(PAT), L = await device(LEE);

await sect("ownership is not one tap", async () => {
  await P.pg.goto(app.base + "/#/org"); await P.pg.waitForSelector(".cm-hero"); await nav(P.pg, "Staff");
  const sel = P.pg.getByRole("combobox", { name: "Role for Lee Staff" }); await sel.waitFor();
  const opts = await sel.locator("option").allInnerTexts();
  ok(!opts.includes("Owner") && opts.includes("Administrator") && opts.includes("Viewer"), `the role list for a staff member has no Owner choice (${opts.join(", ")})`);
  ok(await P.pg.getByRole("button", { name: "Make Lee Staff the owner" }).count() === 1, "ownership is still offered through Make owner (two steps)");
  const r = await app.api(`/api/org/${ORG}/setrole`, PAT, { accountId: LEE.id, newRole: "owner" });
  const v = await app.api(`/api/org/${ORG}/get`, PAT);
  ok(r.ok === false && r.error === "use-transfer" && v.members[LEE.id] === "admin", `the server refuses a role change to owner and Lee stays an administrator (${r.status} ${r.error} / ${v.members[LEE.id]})`);
  await sel.selectOption({ label: "Viewer" });
  ok(await until(async () => /Lee Staff is now Viewer/.test(await text(P.pg))), "a change of role says the role changed");
  ok(!/Access removed/.test(await text(P.pg)), "and is not announced as a removal");
  ok((await app.api(`/api/org/${ORG}/get`, PAT)).members[LEE.id] === "viewer", "the server holds the new role");
  await shot(P.pg, "explore_course_01b_role_list_no_owner_390.png");
});

await sect("removed staff", async () => {
  await L.pg.goto(app.base + "/#/org"); await L.pg.waitForSelector(".cm-hero");
  ok(/Riverside Golf Club/.test(await L.pg.locator(".cm-hero").innerText()), "Lee has the club open");
  const rv = await app.api(`/api/org/${ORG}/revoke`, PAT, { accountId: LEE.id });
  ok(rv.ok === true, `the owner removes Lee (${rv.status})`);
  for (const p of ["get", "board", "reports", "competitions", "tv", "display"]) { const r = await app.api(`/api/org/${ORG}/${p}`, LEE); if (r.status === 200 && r.ok !== false) ok(false, `removed staff can still read ${p}`); }
  PASS++; // none of the six club reads answered a removed member
  await L.pg.reload();
  ok(await until(async () => /Create an organization/.test(await text(L.pg)), 12000), "after removal Lee's Course Management opens on the create / join forms");
  ok(await L.pg.locator(T("cm-fail")).count() === 0 && !/could not be loaded/.test(await text(L.pg)), "not on \"Course Management could not be loaded\"");
  ok(/no longer have access to that club/.test(await text(L.pg)), "and says the access ended");
  ok(((await app.api("/api/account/me", LEE)).orgs || []).length === 0, "Lee's own list of clubs no longer names the club");
  await shot(L.pg, "explore_course_04b_removed_staff_390.png");
  const inv = await app.api(`/api/org/${ORG2}/invite`, BOB, { role: "proshop" });
  await L.pg.getByPlaceholder("Paste the invite (organization~code)").fill(`${ORG2}~${inv.code}`); await L.pg.getByRole("button", { name: "Join", exact: true }).click();
  ok(await until(async () => /Kestrel Ridge Golf Club/.test(await L.pg.locator(".cm-hero").innerText().catch(() => "")), 10000), "Lee can join another club straight away");
  const x = await app.api(`/api/org/${ORG}/get`, LEE); ok(x.status === 403, `and still cannot read the first club (${x.status})`);
  const y = await app.api(`/api/org/${ORG}/get`, BOB); ok(y.status === 403, `one club's owner cannot read another club (${y.status})`);
  const z = await app.api(`/api/org/${ORG}/get`, GUS); ok(z.status === 403 && ((await app.api("/api/account/me", GUS)).orgs || []).length === 0, `a golfer has no club access (${z.status})`);
});

await sect("test club button", async () => {
  const G = await device(GUS); await G.pg.goto(app.base + "/#/org"); await G.pg.waitForSelector("text=Create an organization");
  ok(await G.pg.getByRole("button", { name: "Set up / open the test club" }).count() === 0 && !/platform owner/i.test(await text(G.pg)), "someone who is not the platform owner is not offered the test club");
  await G.pg.locator(T("cm-claim-open")).click(); await G.pg.locator(T("claim-course-name")).fill("Oak Hollow"); await G.pg.locator(T("claim-where")).fill("Dellwood"); await G.pg.locator(T("claim-role")).fill("GM"); await G.pg.locator(T("claim-contact")).fill("pro@oak.example"); await G.pg.locator(T("claim-evidence")).fill("Ask at the shop");
  ok(await G.pg.locator(T("claim-send")).isDisabled() && /at least 20 characters/.test(await G.pg.locator(T("claim-need")).innerText()), "Claim this course: while Send is unavailable it says what is missing");
  await G.pg.locator(T("claim-evidence")).fill("Ask for the general manager at the pro shop");
  ok(await G.pg.locator(T("claim-send")).isEnabled() && await G.pg.locator(T("claim-need")).count() === 0, "and the note goes once the claim can be sent");
  const O = await device(OWNER); await O.pg.goto(app.base + "/#/org"); await O.pg.waitForSelector("text=Create an organization");
  ok(await until(async () => await O.pg.getByRole("button", { name: "Set up / open the test club" }).count() === 1, 6000), "the platform owner is offered it");
});

// ---- an outing with registration
const HOLES = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4].map((par, i) => ({ num: i + 1, par, si: i + 1, yards: par * 100 }));
await app.seed({ name: "Riverside Golf Club", where: "Madison, WI", lat: 43.07, lng: -89.4, holes: HOLES, tees: [{ name: "Blue", rating: 72.3, slope: 131, holes: HOLES }], defaultTee: "Blue" });
const bank = await app.api("/api/round", null, { name: "Casual", courseName: "Riverside Golf Club", courseWhere: "Madison, WI", lat: 43.07, lng: -89.4, players: [{ name: "A" }], formats: { gross: true }, course: HOLES, tees: [{ name: "Blue", rating: 72.3, slope: 131, holes: HOLES }], teeName: "Blue" });
const CID = (((await app.api("/api/courses/search?q=Riverside")).courses || []).find((c) => c.name === "Riverside Golf Club") || {}).id;
const out = await app.api(`/api/org/${ORG}/outing`, PAT, { name: "Spring Charity Scramble", courseName: "Riverside Golf Club", courseId: CID, lat: 43.07, lng: -89.4, course: HOLES.map((h) => ({ num: h.num, par: h.par, si: h.si })), teeName: "Blue", players: [] });
const OC = out.code;
ok(bank.status === 200 && !!CID && !!OC, `setup: a club outing on a catalog course (${bank.status} ${CID} ${out.status} ${OC})`);
const reg = await app.api(`/api/org/${ORG}/outing/${OC}/registration`, PAT, { rotate: true, patch: { mode: "individual", capacity: 20, collectEmail: "off" } });
const SIGNUP = `${app.base}/#/signup/${reg.regLinkId}`;
ok(!!reg.regLinkId, "setup: its registration is open");

await sect("registration, groups and the auto-fill confirmation", async () => {
  for (const nm of ["Ann Solo", "Ben Solo"]) { const R = await device(null); await R.pg.goto(SIGNUP); await R.pg.getByPlaceholder("Full name").fill(nm); await R.pg.getByRole("button", { name: "Register" }).click(); await R.pg.getByText("You're registered").waitFor(); await R.ctx.close(); }
  await P.pg.goto(`${app.base}/#/org/outing/${ORG}/${OC}`); await P.pg.getByRole("button", { name: "Auto-fill unassigned" }).waitFor({ timeout: 15000 });
  const small = await P.pg.locator(".sa-bulk select").evaluateAll((els) => els.filter((e) => e.offsetParent).map((e) => `${e.getAttribute("aria-label")} ${Math.round(e.getBoundingClientRect().height)}`).filter((s) => Number(s.split(" ").pop()) < 44));
  ok(small.length === 0, `the group selects are 44px targets on a phone ${small.join(" | ")}`);
  await P.pg.getByRole("button", { name: "Auto-fill unassigned" }).click();
  const place = P.pg.getByRole("button", { name: "Place them" }); await place.waitFor();
  await place.scrollIntoViewIfNeeded();
  const b = await place.boundingBox(), c = await P.pg.locator(T("sa-fill-confirm")).boundingBox();
  ok(!!b && b.x >= 0 && b.x + b.width <= 390 && b.height >= 44, `the Auto-fill confirmation's Place them button is on screen (${b && Math.round(b.x)}..${b && Math.round(b.x + b.width)}, ${b && Math.round(b.height)}px tall)`);
  ok(!!c && c.x >= 0 && c.x + c.width <= 390, `and so is its question (${c && Math.round(c.x)}..${c && Math.round(c.x + c.width)})`);
  await shot(P.pg, "explore_course_02b_autofill_confirm_390.png");
  await place.click();
  const placed = await until(async () => { const s = await app.api(`/api/round/${OC}`); return (s.players || []).length === 2 && s.players.every((p) => p.group) ? s : null; }, 8000);
  ok(!!placed, "Place them puts the two registered golfers into a group on the server");
});

await sect("sponsor and banner on a club outing", async () => {
  const btn = P.pg.locator(T("od-brand")); await btn.waitFor();
  { const b = await btn.boundingBox(); ok(!!b && b.x >= 0 && b.x + b.width <= 390, `the outing page has Sponsor and banner, on screen at 390 (${b && Math.round(b.x)}..${b && Math.round(b.x + b.width)})`); }
  await btn.click(); await P.pg.locator(T("evb-sheet")).waitFor();
  await P.pg.locator(T("evb-title-in")).fill("Spring Charity Day"); await P.pg.locator(T("evb-name-in")).fill("Lakeside Motors");
  await P.pg.locator(T("evb-file")).setInputFiles(join(process.cwd(), "public", "gs2-logo.png"));
  ok(await until(async () => await P.pg.locator(T("evb-prev")).count() === 1, 6000), "a sponsor logo can be added");
  await shot(P.pg, "explore_course_05b_outing_sponsor_sheet_390.png");
  await P.pg.locator(T("evb-save")).click();
  ok(await until(async () => await P.pg.locator(T("evb-sheet")).count() === 0, 6000), "saving closes the sheet");
  const br = await app.api(`/api/org/${ORG}/event-brand/${OC}`, PAT);
  ok(br.brand?.title === "Spring Charity Day" && br.brand?.banner?.name === "Lakeside Motors" && /^data:image\/png/.test(br.brand?.banner?.img || ""), "the outing holds the title banner, the sponsor name and its logo");
  const R = await device(null); await R.pg.goto(SIGNUP); await R.pg.getByPlaceholder("Full name").waitFor();
  ok(await until(async () => /Spring Charity Day/.test(await text(R.pg)) && await R.pg.locator(`${T("evb-sponsor")} img`).count() === 1, 6000), "the registration page shows the banner and the sponsor logo");
  await shot(R.pg, "explore_course_05c_outing_sponsor_on_signup_390.png");
  const x = await app.api(`/api/org/${ORG}/event-brand/${OC}`, BOB, { title: "Hacked" }); ok(x.status === 403, `another club cannot change it (${x.status})`);
});

await sect("join link and the scorecard address", async () => {
  await P.pg.evaluate(() => { navigator.clipboard.writeText = async (t) => { window.__copied = t; }; });
  await P.pg.getByRole("button", { name: "Join link" }).click();
  const copied = await until(() => P.pg.evaluate(() => window.__copied || ""), 4000);
  ok(copied === `${app.base}/#/join/${OC}`, `the outing's Join link is the join front door (${copied})`);
  const before = ((await app.api(`/api/round/${OC}`)).players || []).length;
  const G = await device(GUS); await G.pg.goto(`${app.base}/#/r/${OC}`);
  const sheet = G.pg.locator(T("join-sheet")); await sheet.waitFor({ timeout: 15000 });
  ok(await sheet.locator(T("join-managed")).count() === 1 && await sheet.getByPlaceholder("Your name").count() === 0 && await sheet.getByRole("button", { name: /^Join Group/ }).count() === 0, "a golfer at the scorecard address of a registration-run outing is not offered a self-join");
  ok(/The club sets the groups for this outing/.test(await sheet.innerText()), "they are told the club sets the groups");
  await shot(G.pg, "explore_course_03b_join_managed_390.png");
  await sheet.getByRole("button", { name: "Find my name" }).click();
  ok(await until(async () => await G.pg.evaluate(() => location.hash) === `#/join/${OC}` && /Find your name to join your group/.test(await text(G.pg)), 8000), "Find my name opens the outing's find-your-name step");
  ok(((await app.api(`/api/round/${OC}`)).players || []).length === before, "nobody was added to the outing");
  // an outing that does NOT run registration keeps the ordinary self-join
  const plain = await app.api(`/api/org/${ORG}/outing`, PAT, { name: "Friday Nine", courseName: "Riverside Golf Club", courseId: CID, lat: 43.07, lng: -89.4, course: HOLES.map((h) => ({ num: h.num, par: h.par, si: h.si })), teeName: "Blue", players: [] });
  const H = await device(GUS); await H.pg.goto(`${app.base}/#/r/${plain.code}`); const s2 = H.pg.locator(T("join-sheet")); await s2.waitFor({ timeout: 15000 });
  ok(await s2.locator(T("join-managed")).count() === 0 && await s2.getByRole("button", { name: /^Join Group 1/ }).count() === 1, "an outing without registration keeps the ordinary Join Group sheet");
  await s2.getByRole("button", { name: /^Join Group 1/ }).click();
  ok(await until(async () => ((await app.api(`/api/round/${plain.code}`)).players || []).some((p) => p.name === "Gus Golfer"), 8000), "and joining it adds the golfer on the server");
});

await sect("registration screens when the connection drops", async () => {
  // A golfer's own registration: every failed request ends in a sentence, never in an endless "Loading" or a button that does nothing.
  const R = await device(null); await R.pg.goto(SIGNUP); await R.pg.getByPlaceholder("Full name").fill("Cal Solo"); await R.pg.getByRole("button", { name: "Register" }).click(); await R.pg.getByText("You're registered").waitFor();
  const held = await R.pg.evaluate((lnk) => JSON.parse(localStorage.getItem("gs:reg:" + lnk.slice(0, 80)) || "null"), reg.regLinkId);
  await R.ctx.route("**/api/reg/recover", (r) => r.abort("failed"));
  await R.pg.getByRole("button", { name: "Manage my registration" }).click();
  ok(await until(async () => /Couldn't reach the server/.test(await text(R.pg)), 5000), "Manage my registration with no connection says so (it did nothing)");
  const M = await R.ctx.newPage(); M.on("pageerror", (e) => errs.push(String(e).slice(0, 160))); await M.goto(`${app.base}/#/manage/${held.orgId}/${held.pub}~${held.mgmtSecret}`);
  ok(await until(async () => /Couldn't load your registration/.test(await text(M)), 5000), "a management link opened with no connection says so (it stayed on Loading for good)");
  await R.ctx.unroute("**/api/reg/recover"); await M.reload();
  const cancel = M.getByRole("button", { name: "Cancel registration" }); await cancel.waitFor({ timeout: 8000 });
  ok(/Cal Solo/.test(await text(M)), "and works from the same page once the connection is back");
  await R.ctx.route("**/api/reg/manage", (r) => r.abort("failed")); await cancel.click();
  ok(await until(async () => /Couldn't confirm the cancellation/.test(await text(M)), 5000), "a cancellation that did not get through is not silent");
  await R.ctx.unroute("**/api/reg/manage"); await R.ctx.route("**/api/reg/manage", (r) => r.fulfill({ status: 429, contentType: "application/json", body: '{"ok":false,"error":"rate-limited"}' })); await cancel.click();
  ok(await until(async () => /was not cancelled/.test(await text(M)), 5000) && !/cancelled/i.test(await M.locator(".ps-status").innerText()), "a cancellation the server refused says it was not cancelled, and the status still says registered");
  await R.ctx.unroute("**/api/reg/manage"); await cancel.click();
  ok(await until(async () => /cancelled/i.test(await M.locator(".ps-status").innerText()) && !/Couldn't confirm/.test(await text(M)), 5000), "trying again cancels it and clears the message");
  await R.ctx.close();
  // Staff CSV import (check, then commit).
  await P.pg.goto(`${app.base}/#/org/outing/${ORG}/${OC}`); const file = P.pg.locator('.rm-file input[type="file"]').first(); await file.waitFor({ state: "attached", timeout: 15000 });
  const csv = { name: "field.csv", mimeType: "text/csv", buffer: Buffer.from("name\nDee Import\n") }, wire = "**/registrations/import";
  await P.ctx.route(wire, (r) => r.abort("failed")); await file.setInputFiles(csv);
  ok(await until(async () => /Network error/.test(await text(P.pg)), 5000), "checking an import file with no connection says so");
  await P.ctx.unroute(wire); await file.setInputFiles(csv);
  const go = P.pg.getByRole("button", { name: /^Import \d+/ }); await go.waitFor({ timeout: 8000 });
  await until(async () => !/Network error/.test(await text(P.pg)), 8000);
  await P.ctx.route(wire, (r) => r.abort("failed")); await go.click();
  ok(await until(async () => /Network error/.test(await text(P.pg)), 5000) && await go.isVisible(), "an import that did not get through says so and keeps the preview for another try");
  await P.ctx.unroute(wire); await go.click();
  const regs = await until(async () => { const l = (await app.api(`/api/org/${ORG}/outing/${OC}/registrations?limit=50`, PAT)).registrations || []; const n = l.filter((x) => (x.golfers || []).some((g) => g.name === "Dee Import")).length; return n ? n : null; }, 8000);
  ok(regs === 1, `trying again imports the golfer exactly once (${regs})`);
  await until(async () => !/Network error/.test(await text(P.pg)), 8000); await P.ctx.route("**/registrations/export", (r) => r.abort("failed")); await P.pg.locator(".rm-ghost", { hasText: "Export" }).first().click();
  ok(await until(async () => /Network error/.test(await text(P.pg)), 5000), "an export that did not get through says so"); await P.ctx.unroute("**/registrations/export");
});

ok(errs.length === 0, `no page errors (${errs.slice(0, 2).join(" | ")})`);
ok(ctxs.every((c) => c._dialogs.length === 0), "no native dialogs");
ok(ctxs.every((c) => c._net.attempts().length === 0), "production was never contacted");
await browser.close(); await app.stop();
console.log(`\n${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
