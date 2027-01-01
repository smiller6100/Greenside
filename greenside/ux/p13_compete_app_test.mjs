// P13 — competitive rounds in the RUNNING app: real worker, built SPA, 390 px.
//   A. Ana starts a round from the start form: there is no competitive switch, and the server puts on record that club
//      suggestions were on. A round started as competitive with an earlier version keeps them off
//   B. her league: an ordinary round's card says it waits for the commissioner, and why; she is offered no way to
//      approve it herself; the commissioner sees the reason, says yes, and the counted card stays marked
//   C. the commissioner's setting is one switch on the season sheet, and the week's page says which rule applies
// Run: npx vite build && (worker bundle) && node ux/p13_compete_app_test.mjs
import { startApp, chromium, shotDir, until, T, noHScroll } from "./gap4_harness.mjs";
import { join } from "node:path"; import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
console.log("P13 competitive rounds (running app)");
const SHOT = process.env.SHOTS !== "0", app = await startApp(await freePort()), { base, api } = app, browser = await chromium.launch();
const ANA = await app.signup("ana_golf", "Ana Ruiz"), COM = await app.signup("com_golf", "Com Lead");
const card = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1, yards: 360 })), day = (n) => { const d = new Date(Date.now() + n * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
await app.seed({ name: "Pine Hollow Golf Course", where: "Testville, WI", lat: 43.1, lng: -88.1, holes: card, tees: [{ name: "White", total: 6480, holes: card }], defaultTee: "White" });
await api("/api/round", COM, { name: "Seed", courseName: "Pine Hollow Golf Course", courseWhere: "Testville, WI", lat: 43.1, lng: -88.1, course: card, tees: [{ name: "White", total: 6480, holes: card }], defaultTee: "White", teeName: "White", players: [{ id: "p1", name: "Com", hcp: 8 }] });
const PINE = await until(async () => ((await api("/api/courses/search?q=pine", ANA)).courses || []).find((c) => /Pine Hollow/.test(c.name))); ok(!!PINE, "setup: a course");
const phone = async (acc, mode = "coastal") => { const ctx = await app.newCtx(browser, 390, 844, { acc, mode }), pg = await ctx.newPage(); pg.setDefaultTimeout(10000); pg.on("pageerror", (e) => ok(false, "page error " + String(e).slice(0, 160))); return { ctx, pg }; };
const go = (pg, h) => pg.goto(`${base}/${h}`, { waitUntil: "load" }), flat = (s) => String(s || "").replace(/\s+/g, " ").trim(), shot = async (pg, n) => { if (SHOT) { await pg.waitForTimeout(350); await pg.screenshot({ path: join(shotDir(), `p13_${n}.png`) }); } };

console.log("A. the start form");
const A = await phone(ANA); const begin = async () => { const p = await api("/api/play", ANA, { holes: 18, date: day(0), time: "09:00", course: { id: PINE.id, name: PINE.name, where: PINE.where } }); await go(A.pg, `#/play/${p.plan.id}`); await A.pg.locator(T("pl-begin")).click(); await A.pg.locator(".coursecard .cc-nameinput").waitFor();
  ok(await A.pg.locator(T("competitive")).count() === 0 && !/competitive|club suggestions/i.test(await A.pg.locator(".panel").first().innerText()), "A: the start form says nothing about competitive rounds");
  await A.pg.getByRole("button", { name: "Create round" }).click(); await A.pg.waitForURL(/#\/r\/[A-Z0-9]+$/); const code = A.pg.url().split("/").pop(); return { code, st: await api("/api/round/" + code, ANA) }; };
const plain = await begin(); ok(plain.st.noClubAssist === false, `A: the round is on record as one with club suggestions (${plain.st.noClubAssist})`);
const old = await api("/api/round", ANA, { name: "Sat", courseName: "Pine Hollow", course: card, players: [{ id: "p1", name: "Ana Ruiz", hcp: 8 }], noClubAssist: true }), comp = { code: old.code, st: await api("/api/round/" + old.code, ANA) }; ok(comp.st.noClubAssist === true, `A: one started as competitive with an earlier version stays so (${comp.st.noClubAssist})`);

console.log("B. an ordinary round and a league week");
const lg = await api("/api/league/create", COM, { name: "Tuesday Night", tz: Intl.DateTimeFormat().resolvedOptions().timeZone, creatorName: "Com Lead" }), H = { "x-league-admin": lg.adminSecret || "", "x-league-client": "2" }, adm = (op, b) => api(`/api/league/${lg.code}/admin`, COM, { op, ...b }, "POST", H);
const season = { name: "Season", start: day(-20), end: day(60), format: "net", points: [10, 8], participation: 1, dropWorst: 0, flightMode: "none", bands: [{ name: "A", max: null }], subsCount: true }; const sid = (await adm("season.save", { season })).seasons?.[0]?.id;
const ev = (await adm("event.save", { event: { seasonId: sid, date: day(0), holes: 18, name: "Week 1", course: { id: null, name: "Pine Hollow", where: "", teeName: "White", layout: "18", holeNums: card.map((h) => h.num), pars: card.map((h) => 4), si: card.map((h) => h.si), yards: card.map((h) => h.yards), rating: 70, slope: 113 } } })).events?.[0]; ok(!!ev, "setup: a league week today");
const j = await api(`/api/league/${lg.code}/join`, ANA, { name: "Ana Ruiz" }); ok(!!j.memberId, `setup: Ana is a member (${j.error || ""})`); const MH = { "x-league-token": j.memberToken, "x-league-client": "2" };
// play the ordinary round out on Ana's phone, through its own page (her seat key lives there)
await go(A.pg, `#/r/${plain.code}`); const sk = await until(() => A.pg.evaluate((c) => { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.includes(c) && /sk|pkey|seat/i.test(k)) return localStorage.getItem(k); } return null; }, plain.code));
await A.pg.evaluate(async ([c]) => { await new Promise((res, rej) => { const w = new WebSocket(`${location.origin.replace("http", "ws")}/api/round/${c}/connect`); w.onerror = rej; w.onopen = () => { for (let h = 1; h <= 18; h++) w.send(JSON.stringify({ type: "score", playerId: "p1", hole: h, strokes: 4 })); setTimeout(() => { w.close(); res(); }, 600); }; }); }, [plain.code]);
await until(async () => Object.keys((await api("/api/round/" + plain.code, ANA)).scores?.p1 || {}).length === 18); let raw = sk; try { const o = JSON.parse(sk); raw = o.sk || o.p1 || o.key || sk; } catch { /* plain */ }
const f = await api(`/api/league/${lg.code}/submit`, ANA, { roundCode: plain.code, eventId: ev.id, asPlayerId: "p1", playerKey: raw, localDate: day(0) }, "POST", MH); ok(f.ok && f.assisted?.length === 1, `B: her card is in, and waiting (${f.error || ""} ${f.message || ""})`);
const mine = JSON.stringify([{ code: lg.code, name: "Tuesday Night", memberId: j.memberId, memberToken: j.memberToken }]); await A.pg.evaluate((l) => localStorage.setItem("gs:leagues", l), mine); await go(A.pg, "#/"); await go(A.pg, `#/leagues/${lg.code}`); await A.pg.locator(T("lg9-card-state")).waitFor(); const c1 = flat(await A.pg.locator(T("lg9-card-state")).innerText());
ok(/Club suggestions were available in that round\. The commissioner decides if it counts/.test(c1) && await A.pg.locator(T("lg9-confirm")).count() === 0, `B: she reads why, and has no approve button (${c1})`); await shot(A.pg, "league_assisted_390");
const C = await phone(COM); await go(C.pg, "#/"); await C.pg.evaluate((l) => localStorage.setItem("gs:leagues", l), JSON.stringify([{ code: lg.code, name: "Tuesday Night", adminSecret: lg.adminSecret, owner: true }])); await go(C.pg, `#/leagues/${lg.code}`); await C.pg.reload({ waitUntil: "load" }); await C.pg.locator(".lgx-card, [data-testid=lg9-overview]").first().waitFor();
await C.pg.getByRole("tab", { name: "Schedule" }).click(); await C.pg.getByText("Week 1").first().click(); await C.pg.locator(".lgx-pendrow").waitFor(); const row = flat(await C.pg.locator(".lgx-pendrow").innerText()); ok(/Club suggestions were available in this round, and the league doesn't allow them/.test(row), `B: the commissioner reads the reason beside the card (${row.slice(0, 160)})`);
ok(/distances only, no club suggestions/.test(flat(await C.pg.locator(".lgs-playline").first().innerText())), "C: the week's page says which rule applies"); await shot(C.pg, "league_assisted_commissioner_390");
await C.pg.getByRole("button", { name: "Confirm Ana Ruiz's card" }).click(); await C.pg.locator(T("lg-assisted")).waitFor(); ok(/Club suggestions on/.test(await C.pg.locator(T("lg-assisted")).innerText()), "B: counted by the commissioner's own tap, and still marked");

console.log("C. the setting");
await go(C.pg, `#/leagues/${lg.code}`); await C.pg.reload({ waitUntil: "load" }); const edit = C.pg.getByRole("button", { name: /season settings|edit season|season/i }).first();
for (const t of ["Manage", "Admin", "Settings"]) { const x = C.pg.getByRole("tab", { name: t }); if (await x.count()) { await x.click(); break; } }
await edit.click(); await C.pg.locator("#lgs-sec-play").click(); const sw = C.pg.locator("#lgs-ca"); await sw.waitFor(); ok(await sw.getAttribute("aria-checked") === "false", "C: club suggestions start switched off"); await sw.click(); ok(await sw.getAttribute("aria-checked") === "true" && await noHScroll(C.pg), "C: one tap allows them"); await sw.scrollIntoViewIfNeeded(); await shot(C.pg, "league_setting_390");
await C.pg.locator(".lgs-foot .ag-done").click(); ok(!!(await until(async () => (await api(`/api/league/${lg.code}/state`, COM, null, "GET", H)).seasons?.[0]?.play?.clubAssist === true)), "C: saved for the season");
await browser.close(); await app.stop(); console.log(`P13 competitive rounds (app): ${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0);
