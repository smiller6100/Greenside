// GAP STREAM 4 (b, c, e, g, h, i) in the RUNNING app (built SPA + real worker in miniflare):
//   b  "My leagues" follows the account: a league joined on one device is listed on a second device after sign-in
//   c  the coordinator panel's Delete group / Remove golfer ask in the app's own dialog (never a native box); the X
//      closes it with nothing removed
//   e  friend requests waiting: a discreet count on the Friends entry of the menu (P13: it was a row in Settings); gone once answered
//   g  Settings > Privacy & data: download my data; ask to delete my account (recorded only: the account keeps working)
//   h  Course Data Admin > Dashboard > System: read-only readiness and health, with no new navigation entry
//   i  "Claim this course" from Course Management onboarding; the owner reviews the evidence in System; an approved
//      claim gives the golfer no club and no administration
// Production is never contacted (ux/p12_netguard.mjs). Screenshots: docs/review/p12/final/gap4_*.png
// Run: npx vite build && npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node ux/gap4_account_app_test.mjs
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { startApp, chromium, shotDir, until, T, text, noHScroll, settledBox } from "./gap4_harness.mjs";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const SHOTS = shotDir(), SHOT = process.env.SHOTS !== "0";
const shot = async (pg, name) => { if (SHOT) await pg.screenshot({ path: join(SHOTS, name), fullPage: false }); };
const app = await startApp(await freePort(process.env.GAP4A_PORT));
const OWNER = await app.signup("g4boss", "Sam"); await app.makeOwner(OWNER);
const ANN = await app.signup("g4ann", "Ann"), BEN = await app.signup("g4ben", "Ben");
const browser = await chromium.launch();
const allCtx = [];
const device = async (acc, w = 390, h = 844, opts = {}) => { const ctx = await app.newCtx(browser, w, h, { acc, ...opts }); allCtx.push(ctx); const pg = await ctx.newPage(); return { ctx, pg }; };
const fresh = async (pg, hash) => { await pg.goto(app.base + "/" + hash); await pg.reload(); };
const closeX = (pg, testId) => pg.locator(T(testId)).getByRole("button", { name: "Close", exact: true });

try {
  // ================================================================ e. friend requests waiting
  const A = await device(ANN);
  const FR = '.drawer-nav [data-nav="friends"]';
  const openMenu = async (pg) => { await fresh(pg, "#/"); await pg.locator(".gs-topbar-btn").first().click(); await pg.locator(FR).waitFor(); await pg.waitForLoadState("networkidle"); };
  await openMenu(A.pg);
  ok((await A.pg.locator(T("nav-friend-requests")).count()) === 0, "e: with no request waiting, the Friends row carries no count");
  { const r = await app.api("/api/friends/request", BEN, { username: "g4ann" }); ok(r.ok === true && r.state === "sent", `e: (setup) Ben sends Ann a friend request (${r.status})`); }
  await openMenu(A.pg); await A.pg.locator(T("nav-friend-requests")).waitFor();
  { const b = A.pg.locator(T("nav-friend-requests")); const box = await settledBox(b), row = await settledBox(A.pg.locator(FR));
    ok((await b.innerText()).trim() === "1" && (await b.getAttribute("aria-label")) === "1 friend request waiting", "e: the Friends row shows 1, announced as \"1 friend request waiting\"");
    ok(box.height <= 24 && box.y >= row.y && box.y + box.height <= row.y + row.height && row.height >= 44 && (await noHScroll(A.pg)), `e: the count sits inside the existing row (${Math.round(box.width)}x${Math.round(box.height)} in a ${Math.round(row.height)}px row); nothing else was added`); }
  await shot(A.pg, "gap4e_friend_request_count_390.png");
  await A.pg.locator(FR).click(); await A.pg.waitForURL(/#\/friends/);
  await until(async () => /Ben/.test(await text(A.pg)));
  if (process.env.G4_DEBUG) console.log("  friends:", (await text(A.pg)).slice(0, 400));
  ok(/Ben/.test(await text(A.pg)), "e: the row opens Friends, where the request from Ben is waiting");
  { const r = await app.api("/api/friends/respond", ANN, { id: BEN.id, accept: true }); ok(r.ok === true, "e: (setup) Ann accepts"); }
  await openMenu(A.pg);
  ok((await A.pg.locator(T("nav-friend-requests")).count()) === 0, "e: once answered, the count is gone");
  await fresh(A.pg, "#/profile"); await A.pg.locator(".acct-list .pf-link").first().waitFor();
  { const rows = (await A.pg.locator(".acct-list .pf-link").allInnerTexts()).map((x) => x.trim()).join("|"); ok(rows === "Personal information|Handicap|Golf preferences|Appearance|Security & devices|Privacy & data|Report an issue", `e: Settings has its six entries and Report an issue (Package 16); Friends is not listed twice (${rows})`); }

  // ================================================================ g. export + deletion request
  await A.pg.getByRole("button", { name: /Privacy & data/ }).click(); await A.pg.locator(T("acct-data")).waitFor();
  { const [dl] = await Promise.all([A.pg.waitForEvent("download"), A.pg.locator(T("acct-export")).click()]);
    const file = JSON.parse(readFileSync(await dl.path(), "utf8"));
    ok(dl.suggestedFilename() === "gs2-account-export.json" && JSON.stringify(file).includes(ANN.id) && JSON.stringify(file).includes("g4ann") && !JSON.stringify(file).includes(ANN.secret), `g: Download my data saves gs2-account-export.json holding this account's record and not its secret (keys: ${Object.keys(file).slice(0, 8).join(",")})`);
    ok(/downloaded as gs2-account-export\.json/.test(await A.pg.locator(T("acct-data-msg")).innerText()), "g: the screen confirms the download"); }
  { const b1 = await settledBox(A.pg.locator(T("acct-export"))), b2 = await settledBox(A.pg.locator(T("acct-delete-ask"))); ok(b1.height >= 44 && b2.height >= 44, `g: both controls are at least 44px tall (${Math.round(b1.height)}/${Math.round(b2.height)})`); }
  await A.pg.locator(T("acct-delete-ask")).scrollIntoViewIfNeeded();
  await shot(A.pg, "gap4g_privacy_data_390.png");
  // the confirmation closes with its X and records nothing
  await A.pg.locator(T("acct-delete-ask")).click(); await A.pg.locator(T("m9-ask-confirm")).waitFor();
  { const d = A.pg.locator(T("m9-ask-confirm")); const x = await settledBox(closeX(A.pg, "m9-ask-confirm"));
    ok(/Ask GS2 to delete your account\?/.test(await d.innerText()) && /Nothing is deleted when you send it/.test(await d.innerText()) && x.width >= 44 && x.height >= 44, "g: the request is confirmed in the app's own dialog, which says nothing is deleted, with a 44px Close X"); }
  await shot(A.pg, "gap4g_delete_confirm_390.png");
  await closeX(A.pg, "m9-ask-confirm").click(); await A.pg.locator(T("m9-ask-confirm")).waitFor({ state: "detached" });
  { const r = await app.api("/api/account/deletion-request", ANN); ok(r.ok === true && r.request === null && (await A.pg.locator(T("acct-delete-ask")).isVisible()), "g: closing with the X records no request"); }
  await A.pg.locator(T("acct-delete-ask")).click(); await A.pg.locator(T("m9-ask-confirm")).getByRole("button", { name: "Send request" }).click();
  await A.pg.locator(T("acct-delete-status")).waitFor();
  { const st = (await A.pg.locator(T("acct-delete-status")).innerText()).replace(/\s+/g, " "); const r = await app.api("/api/account/deletion-request", ANN), me = await app.api("/api/account/me", ANN), fr = await app.api("/api/friends", ANN);
    ok(/^Requested on /.test(st) && /Nothing has been deleted\./.test(st), `g: the screen shows the request and that nothing has been deleted ("${st.slice(0, 70)}")`);
    ok(r.request && r.request.status === "requested" && r.executed === false && me.status === 200 && me.username === "g4ann" && fr.ok === true && fr.friends.length === 1 && fr.friends[0].id === BEN.id, "g: the request is recorded, and the account still signs in with its username and its friend"); }
  await shot(A.pg, "gap4g_delete_requested_390.png");

  // ================================================================ i. claim this course (onboarding)
  const B = await device(BEN);
  await fresh(B.pg, "#/org"); await B.pg.locator(T("cm-claim")).waitFor();
  ok((await B.pg.locator(T("cm-claim-list")).count()) === 0 && (await settledBox(B.pg.locator(T("cm-claim-open")))).height >= 44, "i: Course Management onboarding offers \"Claim this course\" (44px) and lists no claims yet");
  await B.pg.locator(T("cm-claim-open")).click(); await B.pg.locator(T("claim-course")).waitFor();
  { const x = await settledBox(closeX(B.pg, "claim-course")); ok(x.width >= 44 && x.height >= 44 && (await B.pg.locator(T("claim-send")).isDisabled()) && /does not change your access/.test(await B.pg.locator(T("claim-course")).innerText()), "i: the form opens in the shared sheet (44px Close X), says it changes no access, and cannot be sent empty"); }
  await B.pg.locator(T("claim-course-name")).fill("Zqx Pines Golf Club"); await B.pg.locator(T("claim-where")).fill("Dellwood");
  await B.pg.locator(T("claim-role")).fill("Head professional"); await B.pg.locator(T("claim-contact")).fill("proshop@zqxpines.example");
  ok(await B.pg.locator(T("claim-send")).isDisabled(), "i: without evidence the claim cannot be sent");
  await B.pg.locator(T("claim-evidence")).fill("I am listed as head professional on the staff page of the course website; write to the pro shop address to confirm.");
  await shot(B.pg, "gap4i_claim_form_390.png");
  ok((await noHScroll(B.pg)) && !(await B.pg.locator(T("claim-send")).isDisabled()), "i: the completed form fits a 390px phone and can be sent");
  await B.pg.locator(T("claim-send")).click(); await B.pg.locator(T("claim-sent")).waitFor();
  ok(/Your claim is recorded\./.test(await B.pg.locator(T("claim-sent")).innerText()) && /A person at GS2 will review it and contact you\./.test(await B.pg.locator(T("claim-sent")).innerText()), "i: the golfer is told the claim is recorded and what happens next (that it changes no access is on the form)");
  await B.pg.locator(T("claim-sent")).getByRole("button", { name: "Done" }).click();
  await B.pg.locator(T("cm-claim-list")).waitFor();
  ok(/Zqx Pines Golf Club\s*Waiting for GS2 to review/.test((await B.pg.locator(T("cm-claim-list")).innerText()).replace(/\s+/g, " ")), "i: the onboarding screen lists the claim as waiting for review");
  await shot(B.pg, "gap4i_claim_waiting_390.png");
  const noAccess = async (when) => { const me = await app.api("/api/account/me", BEN), acc = await app.api("/api/admin/access", BEN), courses = await app.api("/api/admin/courses", BEN), sess = await app.api("/api/admin/session", BEN, {});
    ok(Array.isArray(me.orgs) && me.orgs.length === 0 && acc.role === null && courses.status === 401 && sess.status === 404, `i: ${when}, the golfer is in no club and has no administration (orgs ${me.orgs && me.orgs.length}, role ${acc.role}, admin read ${courses.status}, admin sign-in ${sess.status})`); };
  await noAccess("after sending the claim");

  // ================================================================ h. System (owner, Course Data Admin)
  const O = await device(OWNER, 390, 844);
  await fresh(O.pg, "#/admin"); await O.pg.locator(T("cda-auth")).waitFor();
  await O.pg.getByLabel("Admin password").fill("K"); await O.pg.getByRole("button", { name: "Log in" }).click();
  await O.pg.locator(T("cda-find")).waitFor();
  { const nav = (await O.pg.locator(".cda-nav button").evaluateAll((els) => els.map((e) => e.getAttribute("title")))).join("|");
    ok(nav === "Find a Course|Course Database|Needs Review|Statewide Imports", `h: Course Data Admin has its four sections; System is not a navigation entry (${nav})`);
    await O.pg.locator(T("cda-more") + " > button").click(); await O.pg.locator(T("cda-more")).getByRole("button", { name: "System" }).click(); await O.pg.locator(T("cda-dashboard")).waitFor(); await O.pg.locator(T("cda-system")).waitFor();
    ok((await O.pg.locator(T("sys-toggle")).getAttribute("aria-expanded")) === "false" && (await O.pg.locator(T("sys-readiness")).count()) === 0 && (await settledBox(O.pg.locator(T("sys-toggle")))).height >= 44, "h: System is in the header's menu, its readiness collapsed behind one 44px row"); }
  await O.pg.locator(T("sys-toggle")).click(); await O.pg.locator(T("sys-readiness")).waitFor(); await O.pg.locator(T("sys-health")).waitFor();
  { const checks = await O.pg.locator(T("sys-readiness") + " li").evaluateAll((els) => els.map((e) => e.getAttribute("data-check") + "=" + e.getAttribute("data-pass")));
    const api = await app.api("/api/admin/readiness", null, null, "GET", { "x-admin-key": "K" });
    ok(checks.length === 6 && checks.join(",") === api.checks.map((c) => c.id + "=" + (c.pass ? "1" : "0")).join(","), `h: readiness lists the six preflight checks exactly as the server reports them (${checks.join(", ")})`);
    ok(checks.includes("key-configured=1") && checks.includes("owners-listed=1") && checks.includes("accounts-on=0"), "h: here the key is set, an owner is listed, and account sign-in is off (not switched on by this work)");
    const h = (await O.pg.locator(T("sys-health")).innerText()).replace(/\s+/g, " "); const hv = await app.api("/api/admin/health", null, null, "GET", { "x-admin-key": "K" });
    ok(new RegExp("Courses " + hv.counts.courses + "\\b").test(h) && /Requests and errors Not counted \(off\)/.test(h) && /Live rounds \d/.test(h), `h: health shows the catalog's own figures (${h.slice(0, 120)})`);
    ok((await O.pg.locator(T("cda-system") + " input, " + T("cda-system") + " select, " + T("cda-system") + " textarea").count()) === 0 && (await noHScroll(O.pg)), "h: readiness and health are read-only (no field to edit) and fit a 390px phone"); }
  await O.pg.locator(T("sys-readiness")).scrollIntoViewIfNeeded(); await shot(O.pg, "gap4h_system_390.png");

  // ---- g (owner side): the deletion request with its preview; acknowledging deletes nothing
  await O.pg.locator(T("sys-deletions")).waitFor();
  { const row = O.pg.locator(T("sys-deletions") + " .sys-req"); const t = (await row.innerText()).replace(/\s+/g, " ");
    ok((await row.count()) === 1 && /@g4ann/.test(t) && /Waiting/.test(t), `g: the owner sees Ann's request waiting (${t.slice(0, 80)})`);
    await row.locator("summary").click(); const p = (await row.locator(T("sys-del-preview")).innerText()).replace(/\s+/g, " ");
    ok(/Would be removed/.test(p) && /Friendships \(removed from both golfers\): 1/.test(p) && /Username and password \(the username becomes free\): 1/.test(p) && /Would be kept without the golfer's identity/.test(p) && /League roster spots held by this account: 0/.test(p) && /Not checked here/.test(p), `g: the preview states precisely what deletion would do, from the account's own contents (${p.slice(0, 150)})`);
    await row.scrollIntoViewIfNeeded(); await shot(O.pg, "gap4g_owner_deletion_preview_390.png");
    ok((await row.getByRole("button").allInnerTexts()).join("|") === "Acknowledge|Decline", "g: the owner can acknowledge or decline; there is no delete control");
    await row.getByRole("button", { name: "Acknowledge" }).click(); await O.pg.locator(T("m9-ask-text")).waitFor();
    await O.pg.locator(T("m9-ask-text")).locator("input, textarea").first().fill("Will write to the golfer"); await O.pg.locator(T("m9-ask-text")).getByRole("button", { name: "Record" }).click();
    await O.pg.locator(T("sys-deletions") + ' .sys-req[data-status="acknowledged"]').waitFor();
    ok(/Recorded\. No access or data was changed\./.test(await O.pg.locator(T("sys-msg")).innerText()), "g: the decision is recorded with its note"); }
  { const me = await app.api("/api/account/me", ANN), fr = await app.api("/api/friends", ANN), login = await app.api("/api/account/login", null, { username: "g4ann", password: "secret123" });
    ok(me.status === 200 && me.username === "g4ann" && fr.friends.length === 1 && login.ok === true && login.accountId === ANN.id, "g: after the owner's decision the account is intact: it signs in with its password and still has its friend"); }
  await fresh(A.pg, "#/profile"); await A.pg.getByRole("button", { name: /Privacy & data/ }).click(); await A.pg.locator(T("acct-delete-status")).waitFor();
  ok((await A.pg.locator(T("acct-delete-status")).getAttribute("data-status")) === "acknowledged" && /GS2 has seen your request and will contact you\./.test(await A.pg.locator(T("acct-delete-status")).innerText()), "g: the golfer's screen shows that GS2 has seen the request");

  // ---- i (owner side): the claim with its evidence; approval grants nothing
  { const row = O.pg.locator(T("sys-claims") + " .sys-req"); const t = (await row.innerText()).replace(/\s+/g, " ");
    ok((await row.count()) === 1 && /Zqx Pines Golf Club, Dellwood/.test(t) && /Head professional · proshop@zqxpines\.example/.test(t) && /listed as head professional on the staff page/.test(t), `i: the owner sees the claim with the course, role, contact and the evidence text (${t.slice(0, 90)})`);
    await row.scrollIntoViewIfNeeded(); await shot(O.pg, "gap4i_owner_claim_review_390.png");
    await row.getByRole("button", { name: "Approve" }).click(); await O.pg.locator(T("m9-ask-text")).waitFor();
    ok(!(await O.pg.locator(T("m9-ask-text")).getByRole("button", { name: "Record" }).isDisabled()), "i: a note is optional (P13)");
    await O.pg.locator(T("m9-ask-text")).locator("input, textarea").first().fill("Confirmed by phone with the pro shop"); await O.pg.locator(T("m9-ask-text")).getByRole("button", { name: "Record" }).click();
    await O.pg.locator(T("sys-claims") + ' .sys-req[data-status="approved"]').waitFor();
    const log = await O.pg.locator(T("sys-security") + " li").evaluateAll((els) => els.map((e) => e.getAttribute("data-op")));
    ok(log.includes("course-claim-approved") && log.includes("course-claim-requested") && log.includes("account-delete-acknowledged") && log.includes("account-delete-requested"), `i/g: the security log lists the requests and both decisions (${log.slice(0, 6).join(", ")})`); }
  await noAccess("after the owner approves the claim");
  await fresh(B.pg, "#/org"); await B.pg.locator(T("cm-claim-list")).waitFor();
  ok(/Confirmed by GS2\. We will contact you about access\./.test(await B.pg.locator(T("cm-claim-list")).innerText()) && (await B.pg.locator(".cm-hero").count()) === 0 && /You're not in a course organization yet/.test(await text(B.pg)), "i: the golfer sees the claim confirmed and is still on the onboarding screen, in no club");
  await fresh(B.pg, "#/admin"); await B.pg.locator(T("cda-auth")).waitFor();
  ok((await B.pg.locator(T("course-data-admin")).count()) === 0, "i: Course Data Admin does not open for the golfer");
  ok(O.ctx._dialogs.length + A.ctx._dialogs.length + B.ctx._dialogs.length === 0, "g/h/i: no native browser dialog appeared on any device");

  // ================================================================ b. My leagues follows the account
  { await fresh(A.pg, "#/leagues"); await A.pg.locator("#lgx-new").fill("Zqx Wednesday League"); await A.pg.getByRole("button", { name: "Create league" }).click();
    await A.pg.waitForURL(/#\/leagues\/[A-Z0-9]+/); const code = A.pg.url().split("#/leagues/")[1];
    const cloud = await until(async () => { const r = await app.api("/api/account/leagues", ANN); return r.leagues && r.leagues.some((l) => l.code === code) ? r : null; });
    ok(!!cloud && cloud.leagues.length === 1 && cloud.leagues[0].name === "Zqx Wednesday League", `b: a league started on one device is on the account's list (${code})`);
    const A2 = await device(ANN); // a second device: same account, empty storage
    await fresh(A2.pg, "#/leagues");
    const item = A2.pg.locator(".lg-item", { hasText: "Zqx Wednesday League" }); await item.waitFor({ timeout: 12000 });
    ok((await A2.pg.locator(".lg-item").count()) === 1 && (await item.innerText()).includes(code), "b: on a second device, signed in to the same account, My leagues lists it without typing the code");
    await shot(A2.pg, "gap4b_my_leagues_second_device_390.png");
    await item.click(); await until(async () => (await text(A2.pg)).includes("Zqx Wednesday League") && /#\/leagues\//.test(A2.pg.url()));
    ok((await A2.pg.locator(T("test-club-only")).count()) === 0 && (await text(A2.pg)).includes("Zqx Wednesday League"), "b: and it opens there");
    const B2 = await device(BEN); await fresh(B2.pg, "#/leagues"); await B2.pg.locator("#lgx-join").waitFor(); await B2.pg.waitForLoadState("networkidle");
    ok((await B2.pg.locator(".lg-item").count()) === 0, "b: another account's device lists none of it"); }

  // ================================================================ c. coordinator panel: in-app confirmation
  { const holes = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, yards: 380, si: i + 1 }));
    const R = await app.api("/api/round", ANN, { name: "Zqx Charity Day", outing: true, roundType: "outing", groupCount: 4, formats: ["net"], course: holes, courseName: "Zqx Pines", customCard: { reason: "Charity day played from the club card" }, players: [{ id: "p1", name: "Cara", hcp: 8, group: "1" }, { id: "p2", name: "Dev", hcp: 12, group: "1" }, { id: "p3", name: "Eli", hcp: 5, group: "2" }] });
    ok(!!R.code && !!R.adminToken, `c: (setup) an outing with two foursomes exists (${R.status} ${JSON.stringify(R).slice(0, 200)})`);
    const D = await device(ANN, 390, 844, { storage: { [`gs:admin:${R.code}`]: R.adminToken, [`gs:claimed:${R.code}`]: "1" } });
    const groups = async () => { const s = await app.api(`/api/round/${R.code}`, ANN); return (s.players || []).map((p) => p.name + ":" + p.group).sort().join(","); };
    await fresh(D.pg, "#/r/" + R.code); await D.pg.getByRole("button", { name: "Leave round" }).click(); await D.pg.locator(T("leave-sheet")).waitFor();
    const g2 = D.pg.locator(".admingroup", { hasText: "Group 2" }); await g2.scrollIntoViewIfNeeded();
    { const del = await settledBox(g2.locator(".ag-del")); ok(del.height >= 44 && del.width >= 44, `c: Delete is a 44px target (${Math.round(del.width)}x${Math.round(del.height)})`); }
    await g2.locator(".ag-del").click(); await D.pg.locator(T("m9-ask-confirm")).waitFor();
    { const t = (await D.pg.locator(T("m9-ask-confirm")).innerText()).replace(/\s+/g, " "); const x = await settledBox(closeX(D.pg, "m9-ask-confirm"));
      ok(/Delete Group 2\?/.test(t) && /every score entered for it will be removed/.test(t) && x.width >= 44 && x.height >= 44 && D.ctx._dialogs.length === 0, `c: Delete asks in the app's own dialog with a 44px Close X, not a browser box ("${t.slice(0, 60)}")`); }
    await shot(D.pg, "gap4c_delete_group_confirm_390.png");
    await closeX(D.pg, "m9-ask-confirm").click(); await D.pg.locator(T("m9-ask-confirm")).waitFor({ state: "detached" });
    ok((await groups()) === "Cara:1,Dev:1,Eli:2" && (await D.pg.locator(T("leave-sheet")).count()) === 1, "c: the X closes the question with nothing removed, back on the same sheet");
    await g2.locator(".ag-del").click(); await D.pg.locator(T("m9-ask-confirm")).getByRole("button", { name: "Delete group" }).click();
    ok((await until(async () => (await groups()) === "Cara:1,Dev:1")) === true, `c: confirmed, Group 2 is removed (${await groups()})`);
    const chip = D.pg.locator(".admingroup .ag-chip", { hasText: "Dev" });
    await chip.getByRole("button", { name: "Remove Dev" }).click(); await D.pg.locator(T("m9-ask-confirm")).waitFor();
    ok(/Remove Dev\?/.test(await D.pg.locator(T("m9-ask-confirm")).innerText()), "c: Remove golfer asks the same way, naming the golfer");
    await D.pg.locator(T("m9-ask-confirm")).getByRole("button", { name: "Cancel" }).click();
    ok((await groups()) === "Cara:1,Dev:1", "c: Cancel removes nobody");
    await chip.getByRole("button", { name: "Remove Dev" }).click(); await D.pg.locator(T("m9-ask-confirm")).getByRole("button", { name: "Remove", exact: true }).click();
    ok((await until(async () => (await groups()) === "Cara:1")) === true && D.ctx._dialogs.length === 0, `c: confirmed, Dev is removed; no native dialog at any point (${await groups()})`); }

  { const tried = allCtx.flatMap((c) => c._net.attempts().filter((a) => a.startsWith("http"))); ok(tried.length === 0, `production was never requested over HTTP by any device (${tried.length})`); }
} catch (e) { FAIL++; console.log("  FAIL (threw):", String(e && e.stack || e).slice(0, 900)); }
finally { await browser.close(); await app.stop(); }
console.log(`GAP-4 account, System and claims in the running app: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
