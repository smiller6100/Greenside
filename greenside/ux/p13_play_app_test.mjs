// Package 13 (H and K) — invitations and planned rounds in the RUNNING app (built SPA + real worker in miniflare,
// Chromium; production blocked). Four phones and a desktop, following what each golfer taps:
//   1. Ana plans a round from Everyday golf: course from the picker, date, time, a friend and a name. The invite sheet
//      opens; the text reads like a text; the friend is told inside GS2.
//   2. Cal, no account, opens the texted link, says who they are, is in, and suggests another time.
//   3. Ben, a friend on a desktop, finds the invitation on Everyday golf and answers.
//   4. Ana takes the suggestion; earlier answers are marked; Cal answers again; calendar file and link.
//   5. Ana starts it: course and golfers are already filled in. A second device that starts it too lands in the same round.
//   6. A round's own invitation: sent link, landing, code typed under Join, cancelled link.
//   7. A league invitation opened signed out: sign in, and the code is still there.
//   8. The same group again.
// Run: npx vite build && npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs --log-level=error && node ux/p13_play_app_test.mjs
import { startApp, chromium, shotDir, until, T, noHScroll } from "./gap4_harness.mjs";
import { readFileSync } from "node:fs"; import { join } from "node:path";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
console.log("P13: invitations and planned rounds (running app)");
const SHOT = process.env.SHOTS !== "0", SHOTS = shotDir();
const app = await startApp(await freePort(process.env.P13_PORT), { outbound: (req) => (new URL(req.url).hostname === "api.open-meteo.com" ? Response.json({ hourly: { temperature_2m: Array(24).fill(71.6), precipitation_probability: Array(24).fill(20), wind_speed_10m: Array(24).fill(9) } }) : new Response("no network in test", { status: 599 })) });
const { base, api } = app;
const ANA = await app.signup("ana_golf", "Ana Ruiz"), BEN = await app.signup("ben_golf", "Ben Ross"), DEE = await app.signup("dee_golf", "Dee Park");
await api("/api/friends/request", BEN, { username: "ana_golf" }); await api("/api/friends/respond", ANA, { id: BEN.id, accept: true });
const card = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: i % 6 === 2 ? 3 : 4, si: i + 1, yards: 360 }));
const seed = await api("/api/round", DEE, { name: "Seed", courseName: "Pine Hollow Golf Course", courseWhere: "Testville, WI", lat: 43.1, lng: -88.1, course: card, tees: [{ name: "White", total: 6480, holes: card }], defaultTee: "White", teeName: "White", players: [{ id: "p1", name: "Dee", hcp: 8 }] });
ok(!!(await until(async () => ((await api("/api/courses/search?q=pine", ANA)).courses || []).some((c) => /Pine Hollow/.test(c.name)))), `setup: the course is in the catalog (${seed.code})`);
const day = (n) => { const d = new Date(Date.now() + n * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

const browser = await chromium.launch();
const all = [];
const phone = async (acc, w = 390, h = 844, mode = "coastal") => { const ctx = await app.newCtx(browser, w, h, { acc, mode }); all.push(ctx); await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: base }); const pg = await ctx.newPage(); return { ctx, pg }; };
const go = (pg, hash) => pg.goto(`${base}/${hash}`, { waitUntil: "load" });
const settle = (pg) => pg.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
const shot = async (pg, n) => { if (SHOT) { await settle(pg); await pg.screenshot({ path: join(SHOTS, `p13_${n}.png`), fullPage: true }).catch(() => {}); } };
const layout = async (pg, tag, scope) => { await settle(pg);
  const bad = await pg.evaluate((sel) => { const vw = document.documentElement.clientWidth, out = []; const root = document.querySelector(sel); if (!root) return ["missing " + sel];
    for (const e of root.querySelectorAll("button, a[href], input, select")) { let r = e.getBoundingClientRect(); if (!r.width || !r.height || e.closest(".sr-only, .qrs-src")) continue; if (e.matches('input[type="checkbox"]')) r = (e.closest("label") || e).getBoundingClientRect();
      const inText = e.matches("a") && getComputedStyle(e).display === "inline"; const n = (e.getAttribute("aria-label") || e.textContent || e.placeholder || "").trim().slice(0, 30);
      if (r.right > vw + 0.5 || r.left < -0.5) out.push(n + " off screen"); if (!inText && (r.height < 43.9 || r.width < 43.9)) out.push(`${n} ${Math.round(r.width)}x${Math.round(r.height)}`); }
    return out; }, scope);
  ok(!bad.length && await noHScroll(pg), `${tag}: every control is a 44px target and nothing runs off the side (${bad.slice(0, 5).join("; ")})`); };
const plan = (pg) => pg.locator(T("pl-plan"));
const people = (pg, g) => pg.locator(`[data-group="${g}"] li`).evaluateAll((xs) => xs.map((x) => x.dataset.person));

// ---- 1. Ana plans ----
const A = await phone(ANA); await go(A.pg, "#/");
ok((await A.pg.locator(T("home-upcoming")).count()) === 0, "1: nothing planned, nothing extra on Everyday golf");
await A.pg.locator(T("home-invite-play")).click(); await A.pg.locator(T("pl-form")).waitFor();
await layout(A.pg, "1 form 390", T("pl-form")); await shot(A.pg, "form_390");
{ const box = A.pg.locator(T("pl-form")).locator('input[type="search"], input[placeholder*="ourse"]').first(); await box.click(); await box.fill("pine hollow"); await A.pg.locator("button", { hasText: "Pine Hollow Golf Course" }).first().click(); await A.pg.locator(T("pl-course")).waitFor(); }
await A.pg.locator(T("pl-date")).fill(day(5)); await A.pg.locator(T("pl-time")).fill("08:30");
await A.pg.locator(".addgolfers").click(); await A.pg.locator(".ag-sheet, [role=dialog]").first().waitFor();
await A.pg.locator("[role=dialog] button", { hasText: "Ben Ross" }).first().click();
{ const q = A.pg.locator("[role=dialog] input").first(); await q.fill("Cal"); await A.pg.locator("[role=dialog] button", { hasText: /guest/i }).first().click(); }
await A.pg.locator("[role=dialog] .ag-done").click(); await A.pg.locator(".selp", { hasText: "Cal" }).waitFor();
ok((await A.pg.locator(".selp").allInnerTexts()).join("|").replace(/\s+/g, " ").includes("Ben Ross"), "1: a friend and a plain name are on the list");
await shot(A.pg, "form_filled_390");
await A.pg.locator(T("pl-create")).click();
const sheet = A.pg.locator(T("invite-any")); await sheet.locator(T("iv-code")).waitFor();
ok(/#\/play\/[A-Z0-9]{10}$/.test(A.pg.url()), "1: the plan has its own page, and the invite sheet is open on it");
const planId = A.pg.url().slice(-10);
const sms = decodeURIComponent(await sheet.locator(".ci-sms").getAttribute("href"));
const d5 = new Date(day(5) + "T12:00:00Z"), wd = d5.toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" }), md = d5.toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
ok(sms.startsWith(`sms:?&body=Golf ${wd}?\nPine Hollow Golf Course\n${md} at 8:30 AM\n18 holes\nLet me know if you're in.\n${base}/#/i/`), `1: the text message reads like a text (${JSON.stringify(sms)})`);
const link = sms.match(/https?:\/\/\S+$/)[0], code = link.slice(-12);
ok((await sheet.locator(T("iv-code")).innerText()).replace(/ /g, "") === code, "1: the code to type is the same invitation");
await sheet.locator(".ci-copy").click(); ok(await until(async () => (await A.pg.evaluate(() => navigator.clipboard.readText())) === link), "1: Copy link copies it");
await layout(A.pg, "1 invite sheet 390", T("invite-any")); await shot(A.pg, "invite_sheet_390");
await sheet.getByRole("button", { name: "Close", exact: true }).click(); await sheet.waitFor({ state: "detached" });
ok(/Proposed time, no tee time booked/.test(await A.pg.locator(T("pl-state")).innerText()) && (await people(A.pg, "in")).join() === "Ana Ruiz" && (await people(A.pg, "none")).join() === "Ben Ross,Cal", "1: Ana is in, the others have not answered, and no tee time is claimed");
ok(!!(await until(async () => /72°F, 20% chance of rain, wind to 9 mph/.test(await A.pg.locator(T("pl-wx")).innerText().catch(() => "")))), "1: the forecast for that morning is shown with its source");
await layout(A.pg, "1 plan 390", T("pl-plan")); await shot(A.pg, "plan_organizer_390");

// ---- 2. Cal, a guest ----
const C = await phone(null, 390, 844, "apex"); await C.pg.goto(link, { waitUntil: "load" }); await plan(C.pg).waitFor();
ok(C.pg.url().endsWith(`#/play/${planId}`), "2: the texted link opens the plan itself, with no sign-in");
ok((await C.pg.locator(T("iv-installed")).innerText()).includes(code.replace(/(.{4})(?=.)/g, "$1 ")), "2: someone with GS2 on the home screen is told which code to type there");
await C.pg.locator(T("pl-r-in")).click(); ok(await until(async () => /Add your name/.test(await C.pg.locator(".err").innerText().catch(() => ""))), "2: an answer without a name asks for one");
await C.pg.locator(".pl-names button", { hasText: "Cal" }).click(); await C.pg.locator(T("pl-r-in")).click();
ok(!!(await until(async () => (await people(C.pg, "in")).includes("Cal"))) && (await people(C.pg, "none")).join() === "Ben Ross", "2: one tap on the name and one on I'm in: Cal is in");
await layout(C.pg, "2 plan 390 dark", T("pl-plan")); await shot(C.pg, "plan_guest_390_dark");
await C.pg.locator(T("pl-suggest")).click(); const sg = C.pg.locator(T("pl-sheet")); await sg.waitFor(); await sg.locator(T("pl-time")).fill("10:15"); await shot(C.pg, "suggest_390_dark"); await sg.locator(T("pl-save")).click(); await sg.waitFor({ state: "detached" });
ok(/You suggested 10:15 AM/.test(await plan(C.pg).innerText()), "2: Cal suggests 10:15; the plan itself is unchanged");
await go(C.pg, "#/"); await C.pg.locator(`[data-play="${planId}"]`).waitFor(); ok(/Pine Hollow/.test(await C.pg.locator(T("home-upcoming")).innerText()), "2: the round waits on Cal's Everyday golf, without an account");
await shot(C.pg, "home_upcoming_390_dark");

// ---- 3. Ben, a friend ----
const B = await phone(BEN, 1280, 900); await go(B.pg, "#/"); const wait = B.pg.locator(T("home-upcoming")); await wait.waitFor();
ok(/Ana Ruiz invited you to play golf/.test(await wait.innerText()), "3: Ben's Everyday golf says who invited him");
await shot(B.pg, "home_invited_1280");
await wait.locator("[data-invite] a").click(); await plan(B.pg).waitFor(); ok((await B.pg.locator(T("pl-name")).count()) === 0, "3: signed in, Ben is not asked who he is");
await B.pg.locator(T("pl-r-maybe")).click(); await until(async () => (await people(B.pg, "maybe")).includes("Ben Ross")); ok((await people(B.pg, "maybe")).join() === "Ben Ross" && (await people(B.pg, "none")).length === 0, "3: his answer lands on his own name");
await layout(B.pg, "3 plan 1280", T("pl-plan")); await shot(B.pg, "plan_friend_1280");
await go(B.pg, "#/play"); await B.pg.locator(`[data-play="${planId}"]`).waitFor(); ok((await B.pg.locator("[data-invite]").count()) === 0, "3: once answered it is listed once, as a round");

// ---- 4. Ana takes the suggestion ----
await A.pg.reload({ waitUntil: "load" }); await plan(A.pg).waitFor();
ok(/Suggests 10:15 AM/.test(await A.pg.locator('[data-person="Cal"]').innerText()), "4: Ana sees Cal's suggestion beside the name");
await A.pg.locator(T("pl-use")).click(); await until(async () => /10:15 AM/.test(await A.pg.locator(T("pl-when")).innerText()));
ok(/10:15 AM/.test(await A.pg.locator(T("pl-when")).innerText()) && /Answered before the change/.test(await A.pg.locator('[data-person="Cal"]').innerText()) && !/Answered before/.test(await A.pg.locator('[data-person="Ana Ruiz"]').innerText()), "4: one tap moves the round; earlier answers are marked as from before it");
await go(C.pg, `#/play/${planId}`); await plan(C.pg).waitFor(); ok(/The plan changed. Still in\?/.test(await plan(C.pg).innerText()), "4: Cal is asked again"); await C.pg.locator(T("pl-r-in")).click(); await until(async () => !/Still in/.test(await plan(C.pg).innerText()));
{ const [dl] = await Promise.all([C.pg.waitForEvent("download"), C.pg.locator(T("pl-ics")).click()]); const t = readFileSync(await dl.path(), "utf8");
  ok(t.includes(`DTSTART:${day(5).replace(/-/g, "")}T101500`) && t.includes("BEGIN:VALARM") && /golf-.*\.ics$/.test(dl.suggestedFilename()), "4: the calendar file carries the new time and a reminder");
  const g = new URL(await C.pg.locator(T("pl-gcal")).getAttribute("href")); ok(g.hostname === "calendar.google.com" && g.searchParams.get("dates").startsWith(day(5).replace(/-/g, "") + "T101500"), "4: so does the Google Calendar link"); }

// ---- 5. start ----
const A2 = await phone(ANA, 1280, 900, "apex"); await go(A2.pg, `#/play/${planId}`); await A2.pg.locator(T("pl-begin")).waitFor(); await shot(A2.pg, "plan_organizer_1280_dark"); // the same golfer's other device, page already open
const start = async (pg) => { await pg.locator(T("pl-begin")).click(); await pg.locator(T("plan-start")).waitFor(); await pg.locator(".coursecard .cc-nameinput").waitFor();
  const seen = { course: await pg.locator(".coursecard .cc-nameinput").inputValue(), who: (await pg.locator(".selp .selp-nm").allInnerTexts()).join() };
  await pg.getByRole("button", { name: "Create round" }).click(); await pg.waitForURL(/#\/r\/[A-Z0-9]+$/); return { ...seen, code: pg.url().split("/").pop() }; };
await A.pg.reload({ waitUntil: "load" }); await A.pg.locator(T("pl-begin")).waitFor();
await A.pg.locator(T("pl-begin")).click(); await A.pg.locator(T("plan-start")).waitFor(); await A.pg.locator(".coursecard .cc-nameinput").waitFor(); await shot(A.pg, "start_filled_390"); await A.pg.goBack(); await A.pg.locator(T("pl-begin")).waitFor();
const s1 = await start(A.pg);
ok(s1.course === "Pine Hollow Golf Course" && s1.who === "Cal", `5: the course and the golfers who are in are already there (${JSON.stringify(s1)})`);
const s2 = await start(A2.pg); ok(s2.code === s1.code, `5: starting it again on another device opens the same round (${s1.code} / ${s2.code})`);
{ const st = await api("/api/round/" + s1.code); ok(st.players?.map((p) => p.name).join() === "Ana Ruiz,Cal" && st.course?.length === 18, "5: one round, with both golfers and the full card"); }
await go(B.pg, `#/play/${planId}`); await B.pg.locator(T("pl-open")).waitFor(); await B.pg.locator(T("pl-open")).click(); await B.pg.waitForURL(new RegExp(`#/r/${s1.code}$`)); ok(true, "5: Ben, who said maybe, opens the round from the plan");

// ---- 6. a round's own invitation ----
await A.pg.evaluate((c) => sessionStorage.setItem("gs:inviteOnOpen", c), s1.code); await A.pg.reload({ waitUntil: "load" });
const rs = A.pg.locator(T("invite-sheet")); await rs.locator(".ci-sms").waitFor();
ok((await rs.locator(".rd-qr").getAttribute("data-join-url")) === `${base}/#/r/${s1.code}`, "6: the QR code shown in person is still the round's own join code");
const rl = decodeURIComponent(await rs.locator(".ci-sms").getAttribute("href")).match(/https?:\/\/\S+$/)[0]; ok(/#\/i\/[A-Z0-9]{12}$/.test(rl), "6: the link that is sent is an invitation that ends");
await layout(A.pg, "6 round invite 390", T("invite-sheet")); await shot(A.pg, "round_invite_390");
const E = await phone(null, 320, 700); await E.pg.goto(rl, { waitUntil: "load" }); await E.pg.locator(T("invite-open")).waitFor();
ok(/You're invited to a round/i.test(await E.pg.locator(T("invite-landing")).innerText()) && /Pine Hollow/.test(await E.pg.locator(T("invite-landing")).innerText()), "6: a signed-out golfer sees what it is"); await layout(E.pg, "6 landing 320", T("invite-landing")); await shot(E.pg, "landing_320");
await E.pg.locator(T("invite-open")).click(); await E.pg.waitForURL(new RegExp(`#/r/${s1.code}$`)); ok(true, "6: and one tap opens it");
{ const c = rl.slice(-12); await go(E.pg, "#/history"); await go(E.pg, "#/"); await E.pg.getByRole("button", { name: "Join", exact: true }).click(); await E.pg.locator(".code-in").fill(c.replace(/(.{4})(?=.)/g, "$1 ").toLowerCase()); await E.pg.getByRole("button", { name: "Join round" }).click(); await E.pg.locator(T("invite-open")).waitFor(); ok(E.pg.url().endsWith(c), "6: typed under Join, the code opens the same invitation"); }
await rs.locator(".ci-reset").click(); await rs.locator(".ci-reset-go").click(); await until(async () => /new one/.test(await rs.innerText()));
await E.pg.goto("about:blank"); await E.pg.goto(rl, { waitUntil: "load" }); await until(async () => /no longer open/.test(await E.pg.locator(T("invite-landing")).innerText())); ok(/no longer open/.test(await E.pg.locator(T("invite-landing")).innerText()) && (await E.pg.locator(T("home-link")).count()) === 1, "6: a cancelled link says so and leads somewhere");
ok(decodeURIComponent(await rs.locator(".ci-sms").getAttribute("href")).match(/https?:\/\/\S+$/)[0] !== rl, "6: Ana has a fresh link at once");

// ---- 7. a league, signed out ----
const lg = await api("/api/league/create", ANA, { name: "Thursday Night", creatorName: "Ana Ruiz" }); const iv = await api("/api/invite", ANA, { to: `#/leagues/${lg.code}`, key: "k".repeat(20) });
await E.pg.goto("about:blank"); await E.pg.goto(`${base}/#/i/${iv.token}`, { waitUntil: "load" }); await E.pg.locator(T("invite-open")).click(); await E.pg.locator(T("league-account-required")).waitFor();
await E.pg.locator(T("league-account-required")).getByRole("button").click(); await E.pg.waitForURL(/#\/profile/);
ok((await E.pg.evaluate(() => sessionStorage.getItem("gs:returnTo") || JSON.stringify({ ...sessionStorage }))).includes(`#/leagues/${lg.code}`), "7: after signing in the golfer comes back to that league, code and all");
{ const F = await phone(DEE); await go(F.pg, `#/i/${iv.token}`); await F.pg.locator(T("invite-open")).click(); await until(async () => (await F.pg.locator("#lgx-join").inputValue().catch(() => "")) === lg.code); ok((await F.pg.locator("#lgx-join").inputValue()) === lg.code, "7: signed in, the league's code is already filled in"); }

// ---- 8. the same group again ----
await api(`/api/play/${planId}/cancel`, ANA, {}); await go(A.pg, "#/play"); await A.pg.locator(`[data-play="${planId}"]`).click(); await A.pg.locator(T("pl-again-btn")).click(); await A.pg.locator(T("pl-again")).waitFor();
ok(/Pine Hollow/.test(await A.pg.locator(T("pl-course")).innerText()), "8: the same course is filled in"); await A.pg.locator(T("pl-create")).click(); await A.pg.locator(T("iv-code")).waitFor();
ok((await people(A.pg, "none")).sort().join() === "Ben Ross,Cal" && !A.pg.url().endsWith(planId), "8: a new plan with everyone from last time, waiting for new answers");
await go(B.pg, "#/"); await B.pg.locator("[data-invite]").waitFor(); ok(true, "8: and Ben is told again");
await go(A.pg, "#/friends"); await A.pg.locator('[data-testid="fr-friends"] button').first().click(); await A.pg.locator(T("fr-invite")).click(); await A.pg.locator(".selp", { hasText: "Ben Ross" }).waitFor(); ok(true, "8: Invite to play from a friend starts a plan with that friend on it");
{ const S = await phone(ANA, 320, 700, "apex"); await go(S.pg, "#/play"); await S.pg.locator(".pl-row").first().waitFor(); await layout(S.pg, "8 list 320 dark", "main.pl"); await shot(S.pg, "list_320_dark"); await S.pg.locator(".pl-row").first().click(); await plan(S.pg).waitFor(); await layout(S.pg, "8 plan 320 dark", T("pl-plan")); }

// ---- 9. a tournament's organizer invites a friend; the friend opens it from Everyday golf ----
{ const tn = await api("/api/tournaments/private", ANA, { cfg: { name: "Buddies Open", startsAt: Date.now() + 864e5, course: { customCard: { reason: "test scorecard" }, name: "Pine Hollow", holes: card }, checkin: "off" } }); await api(`/api/tournament/${tn.code}/organize`, ANA, { action: "publish" });
  await go(A.pg, `#/t/${tn.code}/manage`); await A.pg.locator(T("tn-invite")).click(); const ts = A.pg.locator(T("invite-any")); await ts.locator(T("iv-friends")).click(); await ts.locator(".iv-f", { hasText: "Ben Ross" }).click(); await layout(A.pg, "9 tournament invite 390", T("invite-any")); await shot(A.pg, "tournament_invite_390");
  await ts.locator(T("iv-send")).click(); await until(async () => /They'll see it when they open GS2/.test(await ts.innerText())); ok(/Sent\. They'll see it when they open GS2/.test(await ts.innerText()), "9: one friend is picked and told inside GS2, nowhere else");
  const tl = decodeURIComponent(await ts.locator(".ci-mail").getAttribute("href")); ok(/Buddies Open/.test(tl) && /#\/i\/[A-Z0-9]{12}$/.test(tl) && !/manage/.test(tl), "9: the email names the tournament and carries only the invitation");
  await go(B.pg, "#/play"); await B.pg.reload({ waitUntil: "load" }); await B.pg.locator("[data-invite]", { hasText: "Buddies Open" }).locator("a").click(); await B.pg.locator(T("invite-open")).click(); await B.pg.waitForURL(new RegExp(`#/t/${tn.code}$`)); await until(async () => /Buddies Open/.test(await B.pg.locator("body").innerText()));
  ok(/Buddies Open/.test(await B.pg.locator("body").innerText()) && !(await B.pg.locator(T("tn-invite")).count()), "9: Ben lands on the tournament as a golfer, with none of the organizer's controls"); }
ok(all.every((c) => c._dialogs.length === 0), `no browser dialog anywhere (${all.flatMap((c) => c._dialogs)})`);
await browser.close(); await app.stop();
console.log(`\nP13 invitations and planned rounds: ${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0);
