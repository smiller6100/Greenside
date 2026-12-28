// Package 16 — the round report on the running app: End round lands on it, History opens it, simulator rounds have their
// own, nothing recorded is never a failure, and it fits a small phone, a tablet and a desktop in both appearances.
// Run: node ux/p16_report_app_test.mjs   (needs dist/ + worker_bundle.mjs)
import { join } from "node:path"; import { mkdirSync } from "node:fs";
import wspkg from "/opt/npm-tools/node_modules/ws/index.js";
import { evidenceDir } from "./evidence_dir.mjs"; import { freePort } from "./free_port.mjs";
import { startApp, chromium, until, T, text, noHScroll } from "./gap4_harness.mjs";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const SHOT = process.env.SHOTS !== "0", DIR = evidenceDir(process.cwd(), "p16", "report"); mkdirSync(DIR, { recursive: true });
const A = await startApp(await freePort(process.env.P16R_PORT)), { base, api } = A, br = await chromium.launch(), DAY = 86400000;
const PARS = [4, 4, 3, 5, 4, 3, 4, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4], C = PARS.map((par, i) => ({ num: i + 1, par, yards: par === 3 ? 165 : par === 5 ? 520 : 390, si: i + 1 }));
const FW = "HLHRHHHLHHRHHHMHHH", rec = (code, days, over, o = {}) => ({ code, me: "p1", name: "Lake Hills", courseName: "Lake Hills", courseId: "c_lake", courseLayout: "18", teeName: "Blue", course: C, players: [{ id: "p1", name: "Robin Reed", hcp: 14 }, { id: "p2", name: "Sam", hcp: 9 }],
  scores: { p1: Object.fromEntries(C.map((h, i) => [h.num, h.par + (over[i] ?? 0)])), p2: Object.fromEntries(C.map((h) => [h.num, h.par + 1])) },
  stats: o.bare ? {} : { p1: Object.fromEntries(C.map((h, i) => { const k = (o.fw || FW)[i]; return [h.num, { putts: o.putts?.[i] ?? 2, ...(h.par > 3 ? { fir: k === "H", ...(k === "L" || k === "R" ? { fwMiss: k } : {}) } : {}) }]; })) },
  formats: { net: true }, handicapMode: "course", teamMode: "individual", source: "casual", env: "prod", eventId: "-", endedAt: Date.now() - days * DAY, savedAt: Date.now() - days * DAY, ...(o.x || {}) });
const b = (...h) => PARS.map((_, i) => (h.includes(i + 1) ? 1 : 0)), dbl = (o, ...h) => o.map((v, i) => (h.includes(i + 1) ? 2 : v));
const ROUNDS = [rec("BEST", 1, b(1, 4, 6, 8, 11, 13, 16), { putts: PARS.map((_, i) => (i % 3 ? 2 : 1)) }), rec("HARD", 2, dbl(b(1, 2, 4, 5, 7, 9, 10, 12, 14, 15, 17), 3, 6, 11, 16), { putts: PARS.map((_, i) => (i % 5 ? 2 : 3)), fw: "RRHRRHRLRRHRRHRHRR" }),
  rec("OLD1", 20, b(1, 2, 4, 5, 7, 8, 9, 10, 12, 13, 14, 17)), rec("OLD2", 30, b(1, 2, 3, 4, 5, 7, 8, 9, 10, 12, 13, 17)), rec("OLD3", 40, b(1, 3, 4, 5, 7, 8, 9, 10, 12, 13, 14, 17, 18)), rec("BARE", 50, b(1, 2, 3), { bare: true }),
  rec("SCR", 5, b(1), { x: { teamMode: "scramble" } })];
const simRec = (code, days, over) => { const r = rec(code, days, over); return { ...r, course: [], scores: {}, stats: {}, players: [r.players[0]], formats: { gross: true }, handicapMode: "gross", source: "import", imported: true, handicapExcluded: true, playedAt: r.endedAt, sim: { v: 1, holes: 18, course: C, scores: r.scores.p1, stats: r.stats.p1, platform: "GSPro", putting: "played" } }; };
const open = async (w, h, code, o = {}) => { const c = await A.newCtx(br, w, h, { storage: { "gs:rounds": JSON.stringify(o.rounds || ROUNDS), ...(o.storage || {}) }, mode: o.mode || "coastal" }), p = await c.newPage(); p.errs = []; p.on("pageerror", (e) => p.errs.push(String(e))); await p.goto(`${base}/#/history${code ? "/" + code : ""}`, { waitUntil: "domcontentloaded" }); if (code) await p.locator(".hist-detail-acts").waitFor(); return p; };
const shot = async (p, n) => { if (SHOT) await p.locator(T("round-report")).screenshot({ path: join(DIR, n + ".png") }).catch(() => {}); };
const fits = async (p, n) => { ok(await noHScroll(p), `${n}: nothing scrolls sideways`); const bad = await p.evaluate(() => [...document.querySelectorAll(".rr *")].filter((e) => e.children.length === 0 && e.textContent.trim() && (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== "inline" || parseFloat(getComputedStyle(e).fontSize) < 11)).map((e) => e.className + ":" + e.textContent.slice(0, 30))); ok(!bad.length, `${n}: no cut or tiny text ${JSON.stringify(bad.slice(0, 4))}`); ok(!p.errs.length, `${n}: no page error ${p.errs[0] || ""}`); };
try {
  { // 1. a good round, from History
    const p = await open(390, 844, "BEST"), t = async (id) => (await p.locator(T(id)).innerText()).replace(/\s+/g, " ");
    ok(/^79 ?\+7/.test(await t("round-report").then((x) => x.trim())), "gross and to par lead: " + (await t("round-report")).slice(0, 40)); ok(/^Net 65 \(-7\)$/.test(await t("rr-net")), "net " + await t("rr-net"));
    ok(/better than your last 5 full rounds/.test(await t("rr-recent")), await t("rr-recent")); ok(/greens than usual/.test(await t("rr-better")), "what went well " + await t("rr-better"));
    ok(/fewest putts over 18 holes/i.test(await t("rr-records")), "a record is said " + await t("rr-records")); ok(/rounds here/.test(await t("rr-course")), await t("rr-course")); ok(!(await p.locator(T("rr-stats")).isVisible()), "the figures behind it wait until asked for"); await shot(p, "good_first_390"); ok(await p.evaluate(() => document.querySelector(".rd-board, .scard").getBoundingClientRect().top + scrollY) < 844, "the scorecard starts within the first screen"); ok(!/putts than usual/.test(await t("rr-better")), "the putts record is not said a second time"); await p.locator(T("rr-details") + " > summary").click(); ok(/Hit/.test(await t("rr-dir")) && /Left/.test(await t("rr-dir")), "fairway direction");
    await p.reload(); await p.locator(T("round-report")).waitFor(); ok(/BEST/.test(p.url()), "a refresh keeps the round open"); await p.getByRole("button", { name: "Back to history" }).click(); await p.locator('[data-rid="HARD:p1"]').click(); await p.locator(T("rr-work")).waitFor(); ok(await p.evaluate(() => location.hash) === "#/history", "back in the list the address is the list again"); await p.goto(`${base}/#/history/BEST`); await p.locator(T("rr-better")).waitFor();
    ok(await p.locator(".rd-board, .scard, .rd-brow").count() > 0, "the scorecard and result are still there, under the report"); await fits(p, "390"); await shot(p, "good_390"); await p.context().close();
  }
  { // 2. a hard round: advice with numbers, on the smallest phone and in the dark
    const p = await open(320, 640, "HARD", { mode: "apex" }), w = (await p.locator(T("rr-work")).innerText()).replace(/\s+/g, " "); ok(/double bogey or worse/.test(w) && /Holes 3, 6, 11, 16/.test(w) && /three putts/.test(w) && /12 of 13 misses went right/.test(w), w); ok(await p.locator(T("rr-work") + " li").count() <= 3, "three things at most"); await fits(p, "320 dark"); await shot(p, "hard_320_dark"); await p.context().close();
  }
  { // 3. no statistics recorded: said once, never as a poor result
    const p = await open(390, 844, "BARE"), t = (await p.locator(T("round-report")).innerText()).replace(/\s+/g, " "); ok(/Not recorded: putts, fairways\./.test(t) && !/0%|0 of/.test(t) && await p.locator(T("rr-stats")).count() === 0, t); ok(await p.locator(T("rr-details")).count() === 0 && await p.locator(T("rr-par")).isVisible(), "with nothing to advise, the scoring is simply there, with no statistics to open"); await fits(p, "bare"); await shot(p, "bare_390"); await p.context().close();
    const s = await open(390, 844, "SCR"); ok(await s.locator(T("round-report")).count() === 0 && await s.locator(".scard, .rd-board").count() > 0, "a scramble has its card and no personal report"); await s.context().close();
  }
  { // 4. simulator with simulator
    const sims = [simRec("SIM1", 1, b(1, 2)), simRec("SIM2", 11, b(1, 2, 3, 4, 5, 7)), simRec("SIM3", 12, b(1, 2, 3, 4, 5, 7)), simRec("SIM4", 13, b(1, 2, 3, 4, 5, 7))], p = await open(390, 844, "SIM1", { rounds: [...ROUNDS, ...sims] }), t = (await p.locator(T("round-report")).innerText()).replace(/\s+/g, " ");
    ok(/Your lowest simulator 18 74, was 78/.test(t) && /your last 3 full rounds/.test(t) && !/Net/.test(t), t.slice(0, 200)); await fits(p, "simulator"); await shot(p, "sim_390"); await p.context().close();
  }
  for (const [w, h, m] of [[820, 1180, "coastal"], [1440, 900, "coastal"], [1440, 900, "apex"]]) { const p = await open(w, h, "HARD", { mode: m }); ok(await p.locator(T("round-report")).isVisible(), `${w} ${m}: shown`); await fits(p, `${w} ${m}`); await shot(p, `hard_${w}_${m}`); await p.context().close(); }
  { // 5. a live round: End round lands on the report; Done and Back go Home; History keeps it
    const r = await api("/api/round", null, { name: "Lake Hills", courseName: "Lake Hills", course: C, players: [{ id: "p1", name: "Robin Reed", hcp: 14 }] }); ok(!!r.code, "a round");
    const ws = new wspkg(`${base.replace("http", "ws")}/api/round/${r.code}/connect`); const inbox = []; ws.on("message", (d) => { try { inbox.push(JSON.parse(d.toString())); } catch {} }); await new Promise((y, n) => { ws.on("open", y); ws.on("error", n); });
    ws.send(JSON.stringify({ type: "identify", pid: "p1", rid: 1 })); await until(async () => inbox.some((m) => m.type === "identified" || m.type === "session"), 3000);
    for (let i = 0; i < 18; i++) { ws.send(JSON.stringify({ type: "op", op: { opId: `o${i}`, kind: "score", player: "p1", hole: i + 1, value: PARS[i] + (i < 9 ? 1 : 0), seq: i + 1, basis: 0 } })); await until(async () => inbox.some((m) => m.type === "opAck" && m.opId === `o${i}`), 4000); } ws.close();
    const c = await A.newCtx(br, 390, 844, { storage: { "gs:rounds": JSON.stringify(ROUNDS), [`gs:me:${r.code}`]: "p1", [`gs:admin:${r.code}`]: r.adminToken || "" } }), p = await c.newPage(); p.errs = []; p.on("pageerror", (e) => p.errs.push(String(e)));
    await p.goto(`${base}/#/r/${r.code}`, { waitUntil: "domcontentloaded" }); await p.getByRole("button", { name: "Leave round" }).first().waitFor();
    await until(() => p.evaluate((x) => Object.keys(((JSON.parse(localStorage.getItem("gs:rounds")).find((y) => y.code === x) || {}).scores || {}).p1 || {}).length === 18, r.code)); await p.getByRole("button", { name: /Robin Reed/ }).last().click({ timeout: 4000 }).catch(() => {}); const close = p.locator(T("invite-sheet")).getByRole("button", { name: "Start scoring" }); await close.waitFor({ timeout: 4000 }).then(() => close.click()).catch(() => {}); await p.locator(T("invite-sheet")).waitFor({ state: "detached" }).catch(() => {});
    await p.getByRole("button", { name: "Leave round" }).first().click(); await p.locator(T("leave-sheet")).getByRole("button", { name: "End round" }).click(); await p.locator(T("round-report")).waitFor({ timeout: 8000 });
    const t = (await p.locator(T("round-report")).innerText()).replace(/\s+/g, " "); ok(/^\s*81 ?\+9/.test(t), "End round shows this round's report: " + t.slice(0, 60)); ok(await p.locator(T("hist-done")).isVisible(), "with Done"); if (SHOT) await p.screenshot({ path: join(DIR, "after_end_390.png") });
    await p.locator(T("hist-done")).click(); await until(() => p.evaluate(() => !location.hash.startsWith("#/history"))); ok(await p.evaluate(() => !/#\/(history|r)/.test(location.hash)), "Done goes Home");
    await p.goto(`${base}/#/history`); await p.locator(`[data-rid="${r.code}:p1"]`).click(); await p.locator(T("round-report")).waitFor(); ok(await p.locator(T("hist-done")).count() === 0 && await p.getByRole("button", { name: "Back to history" }).count() === 1, "from History the same report, and Back is History"); ok(!p.errs.length, "no page error " + (p.errs[0] || "")); await c.close();
  }
} catch (e) { fail++; console.log("  FAIL: stopped:", String(e.stack || e).slice(0, 500)); }
await br.close(); await A.stop(); console.log(`P16 round report (app): ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
