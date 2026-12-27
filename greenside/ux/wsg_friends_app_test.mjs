// Workstream G — friends in the RUNNING app (built SPA + real worker in miniflare, Chromium; production blocked).
// Two golfers on their own devices, Ana (phone, 390) and Ben (desktop, 1280; then phone in dark):
//   1. Ben finds Ana by her exact username and sends a request; a wrong username finds nobody; Ana's phone shows the
//      request with Accept / Decline / Block; she accepts; both lists show the other.
//   2. Privacy is off by default: Ben opens Ana and is told she has shared nothing. Ana switches "My rounds" on: Ben
//      sees her round (course, score, date) and no statistics. She adds statistics: Ben sees them. She switches
//      rounds off: on Ben's next open the rounds are gone.
//   3. Ana removes Ben (in-app confirmation, no browser dialog): Ben's open view is refused on its next read and his
//      list is empty. A stranger with Ana's account id sees nothing.
//   4. Block: Ana blocks Ben from a new request; he is told nothing and no longer finds her; he is listed under Blocked and can be unblocked.
// Layout: every control is a 44px target, nothing overflows the screen, light and dark.
// Run: npx vite build && npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs --log-level=error && node ux/wsg_friends_app_test.mjs
import { startApp, chromium, shotDir, until } from "./wsg_harness.mjs";
import { join } from "node:path";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
console.log("Workstream G: friends (running app)");
const SHOT = process.env.SHOTS !== "0", SHOTS = shotDir();
const app = await startApp(await freePort(process.env.WSG_PORT)); const { base, api } = app;
const shot = async (pg, name) => { if (SHOT) await pg.screenshot({ path: join(SHOTS, name), fullPage: true }).catch(() => {}); };
const ANA = await app.signup("ana_golf", "Ana Ruiz"), BEN = await app.signup("ben_golf", "Ben Ross"), EVE = await app.signup("eve_golf", "Eve Stone");
const holes = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1 }));
const T = Date.parse("2026-06-14T15:00:00Z");
const put = await api("/api/account/round", ANA, { code: "WSGF1", me: "p1", savedAt: T, endedAt: T, name: "Saturday", courseName: "Pebble Creek GC", course: holes, players: [{ id: "p1", name: "Ana", hcp: 10 }, { id: "p2", name: "Hiddenpartner", hcp: 3 }], scores: { p1: Object.fromEntries(holes.map((h) => [h.num, h.num <= 6 ? 5 : 4])), p2: Object.fromEntries(holes.map((h) => [h.num, 3])) }, stats: { p1: Object.fromEntries(holes.map((h) => [h.num, { putts: 2 }])) }, source: "casual" }, "PUT");
ok(put.ok === true, "setup: Ana has one finished round (78, +6) on her account");

const browser = await chromium.launch();
const dialogs = [];
const device = async (acc, w, h, mode) => { const ctx = await app.newCtx(browser, w, h, { acc, mode }); const pg = await ctx.newPage(); pg.on("dialog", (d) => { dialogs.push(d.message()); d.dismiss().catch(() => {}); }); await pg.goto(`${base}/#/friends`, { waitUntil: "load" }); await pg.locator('[data-testid="friends"]').waitFor({ timeout: 8000 }); await pg.waitForFunction(() => !/Loading…/.test(document.querySelector('[data-testid="fr-friends"]')?.textContent || "Loading…"), null, { timeout: 8000 }); return { ctx, pg }; };
const reload = async (pg) => { await pg.reload({ waitUntil: "load" }); await pg.locator('[data-testid="friends"]').waitFor({ timeout: 8000 }); await pg.waitForFunction(() => !/Loading…/.test(document.querySelector('[data-testid="fr-friends"]')?.textContent || "Loading…"), null, { timeout: 8000 }).catch(() => {}); };
const layout = async (pg, tag) => {
  await pg.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {})))); // a sheet still sliding in measures 43.99
  const g = await pg.evaluate(() => { const vw = document.documentElement.clientWidth; const bad = [], small = [];
    for (const e of document.querySelectorAll('[data-testid="friends"] button, [data-testid="friends"] a, [data-testid="fr-settings"] button, [data-testid="fr-settings"] input, [data-testid="fr-view"] button')) { const r = e.getBoundingClientRect(); if (!r.width || !r.height) continue;
      if (r.right > vw + 0.5 || r.left < -0.5) bad.push(e.textContent || e.getAttribute("aria-label"));
      const hit = e.matches("input") ? e.closest("label").getBoundingClientRect() : r;
      if (hit.height < 44 || hit.width < 44) small.push((e.textContent || e.getAttribute("aria-label") || e.getAttribute("data-testid")) + " " + Math.round(hit.width) + "x" + Math.round(hit.height)); }
    return { bad, small, scrollX: document.documentElement.scrollWidth > vw + 1 }; });
  ok(g.bad.length === 0 && !g.scrollX, `${tag}: nothing runs off the side of the screen (${g.bad.join(", ")})`);
  ok(g.small.length === 0, `${tag}: every control is at least 44 x 44 (${g.small.join("; ")})`);
};
// P14: the switches, the code and blocked accounts are behind the gear.
const gear = async (pg) => { if (!(await pg.locator('[data-testid="fr-settings"]').count())) await pg.locator('[data-testid="fr-gear"]').click(); await pg.locator('[data-testid="fr-privacy"]').waitFor(); };
const ungear = async (pg) => { await pg.locator('[data-testid="fr-settings"] button[aria-label="Close"]').click(); await pg.locator('[data-testid="fr-settings"]').waitFor({ state: "detached" }); };
const share = async (pg, k, on) => { await gear(pg); await pg.locator(`[data-testid="fr-share-${k}"]`)[on ? "check" : "uncheck"](); await until(async () => (await api("/api/friends", ANA)).privacy[k] === on); };
const search = (pg, q) => pg.locator('[data-testid="fr-search"]').fill(q);
const addFound = async (pg, q) => { await search(pg, q); await pg.locator('[data-testid="fr-golfers"] button', { hasText: "Add" }).click(); await until(async () => /Request sent/.test(await msg(pg).innerText().catch(() => ""))); };
const msg = (pg) => pg.locator('[data-testid="fr-msg"]');

const A = await device(ANA, 390, 844, "coastal"), B = await device(BEN, 1280, 900, "coastal");

// ---- 1. request by username, acceptance ----
ok((await B.pg.locator('[data-testid="fr-friends"] .fr-blank').innerText()) === "No friends yet. Search above, or text someone an invite.", "1: Ben starts with no friends");
await gear(B.pg);
{ const on = await B.pg.locator('[data-testid^="fr-share-"]').evaluateAll((xs) => xs.map((x) => [x.dataset.testid.slice(9), x.checked]));
  ok(JSON.stringify(on) === JSON.stringify([["name", false], ["find", true], ["list", false], ["rounds", false], ["cards", false], ["stats", false], ["hcp", false], ["friends", false]]), `1: eight separate switches; everything that shows golf, and being found by name, starts off (${JSON.stringify(on)})`); }
await layout(B.pg, "1 Ben 1280 (settings)"); await ungear(B.pg);
await search(B.pg, "ana"); await B.pg.locator('[data-testid="fr-none"]').waitFor();
ok(/^No golfer found\./.test(await B.pg.locator('[data-testid="fr-none"]').innerText()), "1: part of a username finds nobody who has not allowed it, and says what to do");
await addFound(B.pg, "@ana_golf");
ok((await msg(B.pg).innerText()) === "Request sent to Ana Ruiz.", "1: the exact username finds Ana; one tap sends a request, by name"); await search(B.pg, "");
ok((await B.pg.locator('[data-testid="fr-outgoing"] .fr-row').count()) === 1 && /Ana Ruiz\s*@ana_golf/.test(await B.pg.locator('[data-testid="fr-outgoing"] .fr-row').innerText()) && (await B.pg.locator('[data-testid="fr-friends"] .fc').count()) === 0, "1: Ben sees the request as sent and waiting; Ana is not a friend yet");
await layout(B.pg, "1 Ben 1280");
await reload(A.pg);
const inc = A.pg.locator('[data-testid="fr-incoming"] .fc');
ok((await inc.count()) === 1 && /Ben Ross\s*@ben_golf/.test(await inc.innerText()), "1: Ana's phone shows Ben's request with his name and username");
ok((await inc.locator("button").allInnerTexts()).join("|") === "Accept|Decline|Block", "1: she can Accept, Decline or Block");
await layout(A.pg, "1 Ana 390 (request waiting)");
await shot(A.pg, "wsg_friends_request_390.png");
// P13, owner report: typing the username of someone whose request is waiting must not accept it.
await search(A.pg, "@ben_golf"); await A.pg.locator('[data-testid="fr-golfers"] .fr-row').waitFor();
ok((await A.pg.locator('[data-testid="fr-golfers"] .fr-row button').allInnerTexts()).join() === "Accept" && (await api("/api/friends", ANA)).friends.length === 0, "1: Ana looks Ben up while his request waits: she is offered Accept, and nothing is accepted for her"); await search(A.pg, ""); await inc.waitFor();
await inc.locator("button", { hasText: "Accept" }).click();
await until(async () => (await A.pg.locator('[data-testid="fr-friends"] .fc').count()) === 1);
ok((await A.pg.locator('[data-testid="fr-incoming"]').count()) === 0 && /Ben Ross/.test(await A.pg.locator('[data-testid="fr-friends"] .fc').innerText()) && (await msg(A.pg).innerText()) === "You and Ben Ross are now friends.", "1: after Accept, Ben is in Ana's friends and the request is gone");
await reload(B.pg);
ok((await B.pg.locator('[data-testid="fr-friends"] .fc').count()) === 1 && (await B.pg.locator('[data-testid="fr-outgoing"]').count()) === 0, "1: Ana is now in Ben's friends; nothing is waiting");

// ---- 2. privacy ----
const openAna = async (pg) => { await pg.locator('[data-testid="fr-friends"] button.fc-who').click(); const v = pg.locator('[data-testid="fr-view"]'); await v.waitFor(); await pg.waitForFunction(() => !/Loading…/.test(document.querySelector('[data-testid="fr-view"]').textContent), null, { timeout: 8000 }); return v; };
const closeView = async (pg) => { await pg.locator('[data-testid="fr-view"] button[aria-label="Close"]').click(); await pg.locator('[data-testid="fr-view"]').waitFor({ state: "detached" }); };
{ const v = await openAna(B.pg);
  ok((await v.locator('button[aria-label="Close"]').count()) === 1, '2: the friend view has a visible X named "Close"');
  ok((await v.locator('[data-testid="fr-view-private"]').innerText()) === "Ana Ruiz has not shared rounds or statistics with friends." && (await v.locator('[data-testid="fr-view-rounds"]').count()) === 0 && (await v.locator('[data-testid="fr-view-stats"]').count()) === 0, "2: by default an accepted friend is told nothing is shared, and sees no golf");
  ok(!/Pebble Creek|78/.test(await v.innerText()), "2: none of Ana's round is on Ben's screen");
  await closeView(B.pg); }
await share(A.pg, "rounds", true);
ok(!!(await until(async () => (await api("/api/friends", ANA)).privacy.rounds === true)) && await A.pg.locator('[data-testid="fr-share-rounds"]').isChecked(), "2: Ana switches 'My rounds' on (stored on her account)");
{ const v = await openAna(B.pg);
  const row = v.locator('[data-testid="fr-view-rounds"] .pf-cr');
  ok((await row.count()) === 1 && /^Pebble Creek GC\s*Jun 14, 2026\s*78 \(\+6\)$/.test((await row.innerText()).replace(/\n/g, " ").trim()), `2: Ben now sees her round: course with its date under it, then the score (PREMIUM: was course, score, date in three columns that wrapped) (${(await row.innerText().catch(() => "")).replace(/\n/g, " ")})`);
  ok((await v.locator('[data-testid="fr-view-stats"]').count()) === 0, "2: statistics are still closed");
  ok(!/Hiddenpartner|WSGF1/.test(await v.innerText()), "2: no other golfer from her round and no round code is shown");
  const rb = await row.boundingBox(), vb = await v.boundingBox();
  ok(rb && vb && rb.x >= vb.x && rb.x + rb.width <= vb.x + vb.width + 0.5 && rb.height >= 20, "2: the round row is drawn inside the sheet");
  await layout(B.pg, "2 Ben 1280 (friend view)");
  await shot(B.pg, "wsg_friends_view_rounds_1280.png");
  await closeView(B.pg); }
await share(A.pg, "stats", true);
{ const v = await openAna(B.pg);
  const cells = (await v.locator('[data-testid="fr-view-stats"] .fr-stat').allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim());
  ok(cells.join("|") === "Rounds 1|Putts per hole 2.00|Greens in regulation 67%", `2: with statistics shared Ben sees her figures (${cells.join("|")})`);
  { const t = (await v.locator('[data-testid="fr-view-top"]').innerText()).replace(/\s+/g, " ").trim(); ok(t === "Average 78.0 18 holes Best round 78 18 holes", `2: average and best round come first (${t})`); }
  await closeView(B.pg); }
await share(A.pg, "rounds", false);
{ const v = await openAna(B.pg);
  ok((await v.locator('[data-testid="fr-view-rounds"]').count()) === 0 && !/Pebble Creek/.test(await v.innerText()) && (await v.locator('[data-testid="fr-view-stats"]').count()) === 1, "2: Ana switches rounds off: the next time Ben opens her, the rounds are gone and statistics remain");
  await closeView(B.pg); }
await shot(A.pg, "wsg_friends_list_390.png");
await layout(A.pg, "2 Ana 390 (friends + privacy)");

// ---- P13. one scorecard, handicap, friends list, everything private ----
for (const k of ["rounds", "cards", "hcp", "friends"]) await share(A.pg, k, true);
await api("/api/account/round", ANA, { code: "WSGF2", me: "p1", savedAt: T + 864e5, endedAt: T + 864e5, courseName: "Virtual Dunes", course: [], players: [{ id: "p1", name: "Ana" }], scores: {}, imported: true, handicapExcluded: true, eventId: "-", sim: { v: 1, holes: 18, course: holes, scores: Object.fromEntries(holes.map((h) => [h.num, 3])), stats: {} }, source: "casual" }, "PUT");
{ const v = await openAna(B.pg);
  const rows = v.locator('[data-testid="fr-view-rounds"] .pf-cr');
  ok((await rows.count()) === 2 && /^Virtual Dunes.*Simulator/.test((await rows.nth(0).innerText()).replace(/\n/g, " ")) && !/Simulator/.test(await rows.nth(1).innerText()), "P13: a simulator round carries a Simulator tag; the outdoor round does not");
  ok(/^Handicap\s*–$/i.test((await v.locator('[data-testid="fr-view-hcp"]').innerText()).trim()), "P13: with too few rounds for a handicap a dash is shown, not zero");
  await v.locator('[data-testid="fr-view-friends"]').waitFor();
  await layout(B.pg, "P13 Ben 1280 (friend view with everything shared)"); await shot(B.pg, "p13_friend_view_1280.png");
  await rows.nth(1).click(); const c = v.locator('[data-testid="fr-view-card"]'); await c.waitFor();
  const ct = (await c.innerText()).replace(/\s+/g, " ");
  ok(/78 \(\+6\)/.test(ct) && /Ana Ruiz/.test(ct) && !/Hiddenpartner|WSGF/.test(await v.innerText()), "P13: tapping the round opens Ana's scorecard: her line only");
  await layout(B.pg, "P13 Ben 1280 (scorecard)"); await shot(B.pg, "p13_friend_card_1280.png");
  await B.pg.goBack(); await rows.first().waitFor();
  ok((await c.count()) === 0 && (await v.count()) === 1, "P13: Back returns from the scorecard to Ana, not off the page");
  await closeView(B.pg); }
{ const P = await device(BEN, 390, 844, "apex"); const v = await openAna(P.pg); await v.locator('[data-testid="fr-view-friends"]').waitFor(); await layout(P.pg, "P13 Ben 390 dark (friend view)"); await shot(P.pg, "p13_friend_view_390_dark.png");
  await v.locator('[data-testid="fr-view-rounds"] .pf-cr').nth(1).click(); await v.locator('[data-testid="fr-view-card"]').waitFor(); await layout(P.pg, "P13 Ben 390 dark (scorecard)"); await shot(P.pg, "p13_friend_card_390_dark.png"); await P.ctx.close(); }
{ const c = await A.pg.evaluate(() => ["fr-share-rounds"].map((t) => { const e = document.querySelector(`[data-testid="${t}"]`); e.style.transition = "none"; const on = getComputedStyle(e).backgroundColor; e.checked = false; const off = getComputedStyle(e).backgroundColor; e.checked = true; e.style.transition = ""; return [on, off]; })[0]);
  ok(c[0] !== c[1], `P13: a switch that is on is coloured differently from one that is off (${c.join(" / ")})`); }
await shot(A.pg, "p13_privacy_390.png");
await A.pg.locator('[data-testid="fr-make-private"]').click(); await A.pg.locator('[data-testid="fr-all-private"]').waitFor();
ok(!!(await until(async () => Object.entries((await api("/api/friends", ANA)).privacy).every(([k, x]) => k === "chosen" || x === false))) && (await A.pg.locator('[data-testid^="fr-share-"]:checked').count()) === 0, "P13: one tap makes everything private, on her account");
{ const v = await openAna(B.pg); ok((await v.locator('[data-testid="fr-view-private"]').count()) === 1 && !/Pebble Creek|Virtual/.test(await v.innerText()), "P13: and Ben sees nothing the next time he opens her"); await closeView(B.pg); }
await share(A.pg, "find", true);

// ---- 3. removal is immediate; a stranger sees nothing ----
{ const E = await device(EVE, 390, 844, "coastal");
  const res = await E.pg.evaluate(async (id) => { const a = JSON.parse(localStorage.getItem("gs:account")); const h = { "x-account-id": a.id, "x-account-secret": a.secret }; const v = await fetch("/api/friends/view/" + id, { headers: h }); const c = await fetch("/api/account/card/" + id, { headers: h }); return { v: v.status, vt: await v.text(), c: c.status, ct: await c.text() }; }, ANA.id);
  ok(res.v === 403 && res.c === 403 && !/Pebble|78/.test(res.vt + res.ct), `3: a signed-in stranger holding Ana's account id is refused her golf on both routes (${res.v}/${res.c})`);
  await E.ctx.close(); }
await share(A.pg, "rounds", true); await ungear(A.pg);
{ // Ben leaves Ana's view open in another tab state: he has the list loaded
  const v = await A.pg.locator('[data-testid="fr-friends"] button.fc-who').click().then(() => A.pg.locator('[data-testid="fr-view"]')); await v.waitFor();
  await v.locator('[data-testid="fr-remove"]').click();
  const dlg = A.pg.locator('[data-testid="m9-ask-confirm"]'); await dlg.waitFor();
  ok(/Remove Ben Ross\?/.test(await dlg.innerText()) && (await dlg.locator('button[aria-label="Close"]').count()) === 1 && dialogs.length === 0, "3: removing asks in the app's own dialog (with an X), not a browser prompt");
  await dlg.locator("button", { hasText: "Remove friend" }).click();
  await until(async () => (await A.pg.locator('[data-testid="fr-friends"] .fc').count()) === 0);
  ok((await A.pg.locator('[data-testid="fr-friends"] .fr-blank').count()) === 1 && (await msg(A.pg).innerText()) === "Ben Ross is no longer a friend.", "3: Ben is gone from Ana's friends");
  // Ben's screen still lists Ana (not refreshed): opening her now is refused at once
  const bv = await openAna(B.pg);
  ok((await bv.locator(".fr-msg.err").innerText()) === "You can only view a friend's golf." && !/Pebble Creek|78/.test(await bv.innerText()), "3: on Ben's stale screen, opening Ana is refused immediately and shows none of her golf");
  await closeView(B.pg);
  await until(async () => (await B.pg.locator('[data-testid="fr-friends"] .fc').count()) === 0);
  ok((await B.pg.locator('[data-testid="fr-friends"] .fc').count()) === 0, "3: and his list then drops her"); }

// ---- 4. block / unblock; dark phone ----
await B.ctx.close();
const B2 = await device(BEN, 390, 844, "apex");
await addFound(B2.pg, "ana_golf");
await reload(A.pg);
await A.pg.locator('[data-testid="fr-incoming"] .fc button', { hasText: "Block" }).click();
{ const dlg = A.pg.locator('[data-testid="m9-ask-confirm"]'); await dlg.waitFor();
  ok(/Block Ben Ross\?/.test(await dlg.innerText()) && /They are not told\./.test(await dlg.innerText()), "4: blocking asks first and says the golfer is not told");
  await dlg.locator("button", { hasText: /^Block$/ }).click(); }
await A.pg.locator('[data-testid="fr-incoming"]').waitFor({ state: "detached" }); await gear(A.pg); await until(async () => (await A.pg.locator('[data-testid="fr-blocked"] .fr-row').count()) === 1);
ok(/Ben Ross/.test(await A.pg.locator('[data-testid="fr-blocked"] .fr-row').innerText()) && (await A.pg.locator('[data-testid="fr-incoming"]').count()) === 0, "4: Ben is under Blocked and his request is gone");
await layout(A.pg, "4 Ana 390 (blocked)");
// Blocked, and not told: his phone gives the very answer it gives for a username nobody has, and a request sent past the screen never reaches her.
const none = async (q) => { await search(B2.pg, ""); await B2.pg.locator('[data-testid="fr-none"]').waitFor({ state: "detached" }); await search(B2.pg, q); await until(async () => /No golfer found/.test(await B2.pg.locator('[data-testid="fr-none"]').innerText({ timeout: 500 }).catch(() => "")));
  return { rows: await B2.pg.locator('[data-testid="fr-golfers"]').count(), text: await B2.pg.locator('[data-testid="fr-none"]').innerText({ timeout: 2000 }).catch(() => "still finds somebody") }; };
{ const her = await none("ana_golf"), nobody = await none("nobody_here"); ok(her.rows === 0 && /No golfer found/.test(her.text) && JSON.stringify(her) === JSON.stringify(nobody), `4: a blocked golfer who looks for Ana sees what he sees for a username nobody has (${JSON.stringify(her)})`); }
const r2 = await api("/api/friends/request", BEN, { username: "ana_golf" }), r3 = await api("/api/friends/request", BEN, { username: "nobody_here" }); await search(B2.pg, "");
await reload(A.pg);
ok(r2.ok === false && JSON.stringify(r2) === JSON.stringify(r3), `4: and a request to her is answered like a request to nobody (${JSON.stringify(r2)})`);
ok((await A.pg.locator('[data-testid="fr-incoming"]').count()) === 0, "4: nothing he sends reaches Ana"); await gear(A.pg);
ok(!/block/i.test(await B2.pg.locator('[data-testid="friends"]').innerText()), "4: nothing on his Friends screen says he is blocked");
await layout(B2.pg, "4 Ben 390 dark");
const dark = await B2.pg.evaluate(() => { const L = (c) => { const m = c.match(/[\d.]+/g).map(Number); const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]); };
  const bgOf = (el) => { for (let n = el; n; n = n.parentElement) { const c = getComputedStyle(n).backgroundColor; const m = c.match(/[\d.]+/g); if (m && (m[3] === undefined || Number(m[3]) > 0.5)) return c; } return "rgb(255,255,255)"; };
  return [...document.querySelectorAll('[data-testid="friends"] .fr-sec h3, [data-testid="friends"] .fr-tabs a, [data-testid="friends"] .fr-plan b, [data-testid="friends"] .fr-plan small, [data-testid="friends"] .fr-who b, [data-testid="friends"] .fr-btn')].map((e) => { const a = L(getComputedStyle(e).color), b = L(bgOf(e)); return { t: e.textContent.slice(0, 18), r: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) }; }); });
ok(dark.length >= 6 && dark.every((d) => d.r >= 4.5), `4: in the dark appearance every label and button on the Friends screen has at least 4.5:1 contrast (${dark.filter((d) => d.r < 4.5).map((d) => d.t + " " + d.r.toFixed(1)).join("; ") || "min " + Math.min(...dark.map((d) => d.r)).toFixed(1)})`);
await shot(B2.pg, "wsg_friends_dark_390.png");
await A.pg.locator('[data-testid="fr-blocked"] .fr-row button', { hasText: "Unblock" }).click();
await until(async () => (await A.pg.locator('[data-testid="fr-blocked"]').count()) === 0);
ok((await A.pg.locator('[data-testid="fr-blocked"]').count()) === 0 && (await A.pg.locator('[data-testid="fr-friends"] .fc').count()) === 0, "4: unblocking clears the list and does not restore the friendship");
ok(dialogs.length === 0, "no browser prompt / confirm / alert appeared anywhere in the journey");
ok(A.ctx._net.attempts().length === 0 && B2.ctx._net.attempts().length === 0, "nothing tried to reach production");
// desktop evidence of the list
{ const D = await device(ANA, 1280, 900, "coastal"); await D.pg.waitForTimeout(500); await layout(D.pg, "Ana 1280"); await shot(D.pg, "wsg_friends_list_1280.png"); await D.ctx.close(); }

await browser.close(); await app.stop();
console.log(`\nWorkstream G friends app: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
