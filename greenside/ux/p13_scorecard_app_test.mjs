// P13 (Workstreams B, D, E) — correcting a scorecard in the RUNNING app, with the owner's own Merrill Hills record.
// The owner's report (2026-12-26): hole 8 (343 yds) shows par 3, hole 9 (170 yds) par 5, hole 16 (115 yds) par 5, and hole
// 17 disagrees with the club. Three of those look wrong to a check; the fourth (par 4 at 463 yds) looks perfectly
// plausible, and the old editor only opened holes the check doubted, so it could not be corrected at all.
//   A. the course page says what is wrong; the three pars are corrected on the table and saved with one button; every tee
//      follows; nothing has to be written; the change log has who, when, before and after
//   B. hole 17, which nothing doubts, is corrected the same way; a golfer who opens the course gets par 5
//   C. what is still protected: two holes with one stroke index are refused in plain words and nothing is stored; a
//      scorecard somebody else changed meanwhile is not overwritten; a value outside the possible range cannot be typed
//   D. Mark verified: one question; the status changes; a later correction is listed until someone confirms it
//   E. a tee printed on the card is added by typing its yards; a course that only has a placeholder (every hole par 4,
//      no index, no yards) is entered by hand
//   F. a round already played keeps the card it was played on, and its scores
// Phone (390) for the journey, desktop (1280) for the layout. Run: npx vite build && (worker bundle) && node ux/p13_scorecard_app_test.mjs
import { readFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { startApp, chromium, T, until } from "./gap4_harness.mjs";
import { evidenceDir } from "./evidence_dir.mjs";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) { PASS++; if (process.env.V) console.log("  ok:", m); } else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), SHOTS = evidenceDir(ROOT, "p13"); mkdirSync(SHOTS, { recursive: true }); const SHOT = process.env.SHOTS !== "0";
const REC = JSON.parse(readFileSync(join(ROOT, "worker/fixtures/par9/catalog/c_d33c5b93.json"), "utf8"));
const app = await startApp(await freePort(process.env.P13SC_PORT)); const browser = await chromium.launch();
const WRONG = { 8: 3, 9: 5, 16: 5 }, bad = (hs) => hs.map((h) => ({ ...h, par: WRONG[h.num] ?? h.par }));
const { id: _i, version: _v, provenance: _p, ...rest } = REC;
const C = await app.catalog("upsert", { ...rest, holes: bad(REC.holes), tees: REC.tees.map((t) => ({ ...t, holes: bad(t.holes) })), coordSrc: null });
const raw = () => app.catalog(`getraw?id=${C.id}`); const par = (r, n, tee) => (tee ? r.tees.find((t) => t.name === tee).holes : r.holes).find((h) => h.num === n).par;
const ACC = await app.signup("p13card", "Dana");
const flat = (s) => String(s || "").replace(/\s+/g, " ").trim();
const small = (pg, sel) => pg.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.height < 43.5 || r.width < 43.5); }).map((e) => (e.getAttribute("aria-label") || e.textContent || e.tagName).trim().slice(0, 40)), sel);
const wide = (pg) => pg.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
const open = async (ctx, id) => { const pg = await ctx.newPage(); await pg.goto(`${app.base}/#/admin/course/${id}/scorecard`, { waitUntil: "load" }); await pg.locator(".admin-pw").fill("K"); await pg.getByRole("button", { name: "Log in" }).click(); await pg.locator(T("scorecard-editor")).waitFor({ timeout: 15000 }); return pg; };
const shot = async (pg, name) => { if (SHOT) await pg.screenshot({ path: join(SHOTS, name + ".png") }); };
const setPar = (pg, n, p) => pg.locator(`select[aria-label="Hole ${n} par"]`).selectOption(String(p));
const said = async (pg, re) => { await pg.locator(T("card-msg"), { hasText: re }).waitFor({ timeout: 10000 }).catch(() => {}); return flat(await pg.locator(T("card-msg")).innerText().catch(() => "")); };

// a round played on the wrong card before anything is corrected (F)
const r0raw = await raw();
const round = await app.api("/api/round", ACC, { name: "Before", courseName: rest.name, courseId: C.id, course: r0raw.tees.find((t) => t.name === "White").holes.map(({ num, par: p, si, yards }) => ({ num, par: p, si, yards })), teeName: "White", customCard: { reason: "played from this card" }, players: [{ id: "p1", name: "Dana", hcp: 10 }] });
const roundPar = async () => { const s = await app.api(`/api/round/${round.code}`, ACC); const h = (s.state?.course || s.course || s.round?.course || []); return JSON.stringify(h.map((x) => x.par)); };
const before = round.code ? await roundPar() : "";
const localRound = JSON.stringify({ code: round.code, me: "p1", players: [{ id: "p1", name: "Dana" }], course: r0raw.tees.find((t) => t.name === "White").holes.map(({ num, par: p, si, yards }) => ({ num, par: p, si, yards })), scores: { p1: Object.fromEntries(REC.holes.map((h) => [h.num, 5])) }, stats: {},
  name: "Before", courseName: rest.name, courseId: C.id, teeName: "White", endedAt: Date.now() - 864e5, playedAt: Date.now() - 864e5, savedAt: Date.now() - 864e5, parKnown: true, source: "casual", teamMode: "individual", env: "prod", eventId: "-", acct: ACC.accountId || ACC.id, formats: { gross: true } });

const ctx = await app.newCtx(browser, 390, 844, {}); const pg = await open(ctx, C.id);
console.log("A. what is wrong, and one Save");
{ const chip = pg.locator(T("card-level")), todo = flat(await pg.locator(T("card-todo")).innerText());
  ok(await chip.getAttribute("data-level") === "attention" && [8, 9, 16].every((n) => new RegExp(`\\b${n}\\b`).test(todo)), `A: the scorecard needs attention and the holes are named (${flat(await chip.innerText())}: ${todo.slice(0, 160)})`);
  ok(!/provenance|authoritative|assoc|revision|catalog|snapshot|si-|[a-z]+-[a-z]+-[a-z]+/i.test(flat(await pg.locator(T("scorecard-editor")).innerText())) && await pg.locator(T("course-advanced")).evaluate((d) => d.open === false), "A: plain words on the page; the technical parts are closed");
  ok(await pg.locator(T("card-save")).count() === 0, "A: nothing to save until something is changed");
  await shot(pg, "scorecard_wrong_390");
  await setPar(pg, 8, 4); await setPar(pg, 9, 3); await setPar(pg, 16, 3);
  ok(/Save 3 holes/.test(await pg.locator(T("card-save")).innerText()) && await pg.locator(`${T("scorecard-editor")} textarea`).count() === 0, "A: three holes are changed; one button saves them");
  const small1 = await small(pg, `${T("scorecard-editor")} button, ${T("scorecard-editor")} select, ${T("scorecard-editor")} input:not([type=checkbox])`);
  ok(!small1.length && !(await wide(pg)), `A: every control is at least 44 px and the table fits the phone (${small1.slice(0, 5).join(", ")})`);
  await pg.locator(T("card-save")).click(); const m = await said(pg, /^Saved/); const r = await raw();
  ok(/^Saved\. New rounds use this scorecard\. Rounds already played keep theirs until the golfer updates them in History\./.test(m) && await pg.locator("[data-m9-ask]").count() === 0, `A: it says it worked and what it means; nothing was asked (${m})`);
  ok([[8, 4], [9, 3], [16, 3]].every(([n, p]) => par(r, n) === p && r.tees.every((t) => par(r, n, t.name) === p)), "A: holes 8, 9 and 16 are par 4, 3 and 3 on the card and on all seven tees");
  ok(JSON.stringify(r.holes.map((h) => [h.par, h.si, h.yards])) === JSON.stringify(REC.holes.map((h) => [h.par, h.si, h.yards])), "A: and nothing else on the card changed");
  const e = (r.corrections || []).at(-1); ok(e && !!e.by && e.at > 0 && e.changes.some((x) => x.hole === 8 && x.from === 3 && x.to === 4) && !e.evidence, `A: the change log has who, when, before and after, and claims no evidence (${e && e.by})`);
  await until(async () => (await pg.locator(T("card-level")).getAttribute("data-level")) !== "attention");
  ok(["usable", "complete"].includes(await pg.locator(T("card-level")).getAttribute("data-level")), `A: the course no longer needs attention (${flat(await pg.locator(T("card-level")).innerText())}: ${flat(await pg.locator(T("card-todo")).innerText().catch(() => ""))})`);
  await shot(pg, "scorecard_fixed_390"); }

console.log("B. a wrong par nothing doubts");
{ await setPar(pg, 17, 5); await pg.locator(T("card-save")).click(); await said(pg, /^Saved/); const r = await until(async () => { const x = await raw(); return par(x, 17) === 5 ? x : null; });
  ok(r && r.tees.every((t) => par(r, 17, t.name) === 5), "B: hole 17 is par 5 on every tee");
  const g = await app.api(`/api/courses/${C.id}`); ok(g.holes?.find((h) => h.num === 17)?.par === 5 && g.tees?.every((t) => t.holes.find((h) => h.num === 17).par === 5), "B: a golfer who opens the course now gets par 5 on hole 17"); }

console.log("C. what is still protected");
{ const v = (await raw()).version; const si = pg.locator('input[aria-label="Hole 3 stroke index"]'); const was = await si.inputValue(); const other = await pg.locator('input[aria-label="Hole 4 stroke index"]').inputValue();
  await si.fill(other); ok(/Two holes have the same stroke index/.test(flat(await pg.locator(T("scorecard-editor")).innerText())), "C: a repeated stroke index is pointed out at once");
  await pg.locator(T("card-save")).click(); const m = await said(pg, /stroke index/); ok(/Change both, then save/.test(m) && (await raw()).version === v, `C: and is refused in plain words; nothing is stored (${m})`);
  await pg.getByRole("button", { name: "Undo changes" }).click(); ok(await si.inputValue() === was && await pg.locator(T("card-save")).count() === 0, "C: Undo changes puts it back");
  await si.fill("25"); ok(await si.inputValue() === was, "C: a stroke index above 18 cannot be entered");
  await si.fill(""); ok(/Fill in the empty box on hole 3, or undo the change/.test(flat(await pg.locator(T("scorecard-editor")).innerText())) && await pg.locator(T("card-save")).count() === 0 && await pg.locator(T("card-verify")).isDisabled(), "C: an emptied box is pointed out and cannot be saved");
  await pg.getByRole("button", { name: "Undo changes" }).click(); ok(await si.inputValue() === was, "C: and Undo changes restores it");
  // somebody else saves meanwhile
  const other2 = await app.api("/api/admin/courses/correct", null, { id: C.id, baseVersion: v, holes: [{ num: 1, yards: [{ tee: "White", yards: 380 }] }] }, "POST", { "x-admin-key": "K" });
  await setPar(pg, 2, 4); await pg.locator(T("card-save")).click(); const m2 = await said(pg, /Someone changed/); const r = await raw();
  ok(other2.ok && /Someone changed this scorecard meanwhile\. It has been reloaded/.test(m2) && par(r, 2) === 5 && r.tees.find((t) => t.name === "White").holes[0].yards === 380, `C: a scorecard changed by somebody else is not overwritten, and the screen says so (${m2})`);
  await until(async () => (await pg.locator('input[aria-label="Hole 1 yards"]').inputValue()) === "380"); ok(await pg.locator('input[aria-label="Hole 1 yards"]').inputValue() === "380", "C: the other person's change is on the screen after the reload"); }

console.log("D. verified");
{ const dlg = pg.locator(T("m9-ask-confirm")); await pg.locator(T("card-verify")).click(); await dlg.waitFor(); ok(/Did you compare every hole and tee with the course's own scorecard/.test(flat(await dlg.innerText())) && await dlg.locator("input, textarea").count() === 0, "D: Mark verified asks one question, with nothing to type"); await shot(pg, "scorecard_verify_ask_390");
  await dlg.getByRole("button", { name: "Not yet" }).click(); await dlg.waitFor({ state: "detached" }); ok((await raw()).verified === false, "D: Not yet leaves it unverified");
  const yes = async () => { await dlg.waitFor(); const q = flat(await dlg.innerText()); await dlg.getByRole("button", { name: "Yes, it matches" }).click(); return q; }, level = () => pg.locator(T("card-level")).getAttribute("data-level");
  await pg.locator(T("card-verify")).click(); await yes(); const m = await said(pg, /verified|Not saved/i); await until(async () => (await level()) === "verified"); const r = await raw();
  ok(/^Saved and verified/.test(m) && await level() === "verified" && r.verified === true && r.checked?.checked === "card" && r.checked.at > 0 && /Compared with the course's own scorecard/.test(flat(await pg.locator(T("card-say")).innerText())), `D: confirmed, it is verified, and the record says what was compared (${m})`);
  await shot(pg, "scorecard_verified_390");
  // one later correction: that hole is not confirmed, the others still are
  const p17 = par(r, 17); await setPar(pg, 17, 4); await pg.locator(T("card-save")).click(); const m2 = await said(pg, /not yet confirmed/); await until(async () => /except hole 17/.test(flat(await pg.locator(T("card-say")).innerText().catch(() => "")))); const r2 = await raw();
  ok(/That hole is marked as corrected, not yet confirmed/.test(m2) && r2.verified && r2.checked.open.join() === "#17" && par(r2, 17) === 4, `D: a corrected hole is told apart from the confirmed ones (${m2})`); await shot(pg, "scorecard_corrected_390");
  await setPar(pg, 17, p17); await pg.locator(T("card-verify")).click(); const q = await yes(); await until(async () => (await raw()).checked?.open?.length === 0); const r3 = await raw(); ok(/Did you check hole 17 against/.test(q) && r3.verified && par(r3, 17) === p17, `D: and confirming it asks about that hole only (${q.slice(0, 90)})`);
}

console.log("E. a missing tee, and a course with only a placeholder card");
{ await pg.getByRole("button", { name: "Tee", exact: true }).click(); const ask = pg.locator(T("m9-ask-text")); await ask.locator("input, textarea").first().fill("Silver"); await ask.getByRole("button", { name: "Add" }).click();
  await pg.locator('.sce-tees button[aria-pressed="true"]', { hasText: "Silver" }).waitFor({ timeout: 6000 });
  ok(await pg.locator(T("card-save")).isDisabled() && /Enter every yardage for Silver/.test(flat(await pg.locator(T("scorecard-editor")).innerText())), "E: a new tee is not saved half typed");
  for (let n = 1; n <= 18; n++) await pg.locator(`input[aria-label="Hole ${n} yards"]`).fill(String(REC.holes[n - 1].yards - 12));
  await pg.locator(T("card-save")).click(); const m = await said(pg, /^Saved|Not saved/); const r = await raw(); const s = r.tees.find((t) => t.name === "Silver");
  ok(/^Saved/.test(m) && s && s.holes.length === 18 && s.holes[7].yards === 331 && par(r, 17, "Silver") === 5 && r.tees.length === 8, `E: the Silver tee is on the scorecard with its yards and the course's pars (${m})`);
  const N = await app.catalog("upsert", { name: "Plain Nine Golf Club", where: "Hartland, WI", holes: Array.from({ length: 9 }, (_, i) => ({ num: i + 1, par: 4 })), tees: [], source: "user" });
  await pg.evaluate((id) => { location.hash = `#/admin/course/${id}/scorecard`; }, N.id); await pg.locator(T("card-todo"), { hasText: /Every hole is par 4: the real pars are missing/ }).waitFor({ timeout: 10000 });
  await shot(pg, "scorecard_placeholder_390");
  const P9 = [4, 3, 5, 4, 4, 3, 4, 5, 4], Y9 = [380, 160, 510, 395, 402, 171, 366, 498, 410];
  for (let n = 1; n <= 9; n++) { await setPar(pg, n, P9[n - 1]); await pg.locator(`input[aria-label="Hole ${n} stroke index"]`).fill(String(((n * 2) % 9) + 1)); await pg.locator(`input[aria-label="Hole ${n} yards"]`).fill(String(Y9[n - 1])); }
  await pg.locator(T("card-save")).click(); const m9 = await said(pg, /^Saved|Not saved|Couldn/); const n9 = await app.catalog(`getraw?id=${N.id}`);
  ok(/^Saved/.test(m9) && n9.holes?.length === 9 && JSON.stringify(n9.holes.map((h) => h.par)) === JSON.stringify(P9) && n9.holes[2].yards === 510, `E: nine holes typed by hand become the course's scorecard (${m9})`); }

console.log("F. rounds already played");
ok(!!round.code && before.length > 20 && await roundPar() === before && JSON.parse(before)[7] === 3, `F: the round played before keeps the card it was played on (${before.slice(0, 40)})`);
{ const a = JSON.parse(localRound), hctx = await app.newCtx(browser, 390, 844, { acc: ACC, storage: { "gs:rounds": JSON.stringify([a]) } }); const h = await hctx.newPage(); await h.goto(`${app.base}/#/history`, { waitUntil: "load" });
  await h.locator(".hist-card").first().locator("button[aria-label^='Edit']").click(); const sheet = h.locator(T("hist-edit")), nw = sheet.locator(T("hist-newer")); await nw.waitFor({ timeout: 10000 }); const t = flat(await nw.innerText());
  ok(/corrected after you played/.test(t) && /Hole 8: par 3 is now 4\. Hole 9: par 5 is now 3\. Hole 16: par 5 is now 3\. Hole 17: par 4 is now 5\./.test(t), `F: the golfer is told in Edit round exactly what was corrected (${t})`);
  ok((await nw.locator("button").boundingBox()).height >= 44 && !(await wide(h)), "F: one button, big enough to tap"); await nw.scrollIntoViewIfNeeded(); await shot(h, "history_corrected_card_390");
  await nw.locator("button").click(); await h.locator(".hist-note").waitFor({ timeout: 10000 }).catch(() => {}); const now = JSON.parse(await roundPar());
  ok(now[7] === 4 && now[8] === 3 && now[15] === 3 && now[16] === 5 && /corrected scorecard\. Your scores are unchanged/.test(flat(await h.locator(".hist-note").innerText().catch(() => ""))), "F: one tap puts the corrected card on the round and says the scores did not change");
  await h.locator(".hist-card").first().locator("button[aria-label^='Edit']").click(); await sheet.locator(T("hist-fix-revert")).waitFor({ timeout: 10000 }); ok(await sheet.locator(T("hist-newer")).count() === 0, "F: it is not offered again, and the card as played can be put back"); await hctx.close(); }
ok(ctx._dialogs.length === 0, "no browser pop-up appeared"); await ctx.close();

{ const w = await app.newCtx(browser, 1280, 900, {}); const p = await open(w, C.id); const s2 = await small(p, `${T("scorecard-editor")} button`);
  ok(!(await wide(p)) && !s2.length && (await p.locator(".sce-tbl").first().evaluate((e) => e.getBoundingClientRect().width / e.querySelectorAll("thead th").length)) <= 110, "1280: every tee has its column and the columns keep a readable width and nothing runs off the screen"); await shot(p, "scorecard_1280"); await w.close(); }
await browser.close(); await app.stop();
console.log(`P13 scorecard editor (running app): ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
