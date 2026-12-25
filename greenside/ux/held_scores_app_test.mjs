// HELD — scores a phone holds that the round has not taken, on the real running app (worker in miniflare + the built SPA,
// production blocked by the harness). No such score may wait in silence, be shown as saved, be sent as someone else, or
// disappear without the golfer saying so.
//   1  ROUND GONE: the round answers "not found" while a score is held. The round's screen lists it, Home names the
//      round, a reload changes nothing, and when the round answers again the score is delivered by itself.
//   2  DISCARD is the golfer's own act: asked first, Cancel keeps everything, Discard removes exactly what was listed.
//   3  ROUND CLOSED by its organizer: the score is listed as not saved, also one entered after the closing.
//   4  THREE DEAD ROUNDS do not stop a fourth round's score from being delivered in the background.
//   5  ANOTHER SIGN-IN: the held score is off the card, not counted as this golfer's and not sent; the round and Home say
//      that something is kept without the round, name, hole or value of it; it is delivered when the first golfer is back.
//      Signing out with scores held asks first.
//   6  STORAGE FAILURE: the score is not on the card and not sent, and the notice names it until it is entered again.
//   7  OUTINGS: an organizer without a seat, and a phone without its seat key, can save scores (they stayed on "Saving"
//      for good); where the club assigns the seats, an unconfirmed phone says so instead.
// The answers "not found" and "closed" are given on the socket exactly as the round gives them (close code 4404; a
// "retired" message). Chromium only: this is not an iPhone verification.
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import { startApp, sleep, PARS, SI } from "./wsf_harness.mjs";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const PORT = await freePort(process.env.HELD_PORT), A = await startApp(process.env.HELD_ROOT || process.cwd(), PORT);
console.log("HELD scores that were not delivered (running app)");
const until = async (fn, ms = 10000) => { const t = Date.now(); let v; while (Date.now() - t < ms) { v = await fn().catch(() => null); if (v) return v; await sleep(100); } return v; };
const browser = await chromium.launch();
const RX = new RegExp(`127\\.0\\.0\\.1:${PORT}`);
async function phone(seed = {}, acct = null) {
  const D = await A.ctxFor(browser, acct, { w: 390 });
  const L = { down: false, gone: new Set(), retired: new Set(), socks: new Set() };
  await D.ctx.routeWebSocket(RX, (ws) => {
    const code = (ws.url().match(/round\/([A-Z0-9]+)/) || [])[1] || "";
    if (L.down) { ws.close({ code: 1006 }); return; }
    if (L.gone.has(code)) { ws.close({ code: 4404, reason: "round not found" }); return; }
    if (L.retired.has(code)) { ws.onMessage(() => ws.send(JSON.stringify({ type: "retired" }))); ws.send(JSON.stringify({ type: "retired" })); return; }
    const srv = ws.connectToServer(), pair = { ws, srv }; L.socks.add(pair);
    ws.onMessage((m) => { if (!L.down) srv.send(m); }); srv.onMessage((m) => { if (!L.down) ws.send(m); });
    ws.onClose(() => { L.socks.delete(pair); try { srv.close(); } catch { /* */ } });
  });
  L.cut = () => { for (const p of [...L.socks]) { try { p.ws.close({ code: 1006 }); } catch { /* */ } try { p.srv.close(); } catch { /* */ } } L.socks.clear(); };
  L.goDown = async () => { L.down = true; await D.ctx.setOffline(true); L.cut(); };
  L.sockDown = () => { L.down = true; L.cut(); };            // the round cannot be reached; pages still load
  L.goUp = async () => { L.down = false; await D.ctx.setOffline(false); };
  await D.ctx.addInitScript((kv) => { if (sessionStorage.getItem("__h")) return; sessionStorage.setItem("__h", "1"); for (const [k, v] of Object.entries(kv)) if (localStorage.getItem(k) == null) localStorage.setItem(k, v); }, seed);
  return { ...D, L };
}
const card = PARS.map((par, i) => ({ num: i + 1, par, yards: par === 3 ? 170 : par === 5 ? 520 : 380, si: SI[i] }));
const players = [{ id: "p1", name: "Sam Golfer", hcp: 10 }, { id: "p2", name: "Bo Birdie", hcp: 4 }];
const mk = (o = {}) => A.post("/api/round", null, { name: "Saturday", courseName: "Heron Point GC", customCard: { reason: "test scorecard" }, course: card, formats: { gross: true }, players, ...o });
const seat = (code, pid) => ({ [`gs:me:${code}`]: pid, [`gs:claimed:${code}`]: "1" });
const srv = (code) => A.get(`/api/round/${code}`);
const pill = async (pg) => (await pg.locator(".live").first().innerText({ timeout: 2000 }).catch(() => "")).replace(/\s+/g, " ").trim();
const txt = async (pg, id) => (await pg.locator(`[data-testid="${id}"]`).first().innerText({ timeout: 1500 }).catch(() => "")).replace(/\s+/g, " ").trim();
const play = async (pg) => { await pg.locator("nav.tabs button", { hasText: "Play" }).click(); await until(async () => await pg.locator(".pcard").count() > 0); };
const open = async (P, code) => { await P.pg.goto(`${A.base}/#/r/${code}`, { waitUntil: "domcontentloaded" }); await play(P.pg); await until(async () => await pill(P.pg) === "LIVE"); };
const set = (pg, who, n) => pg.getByLabel(`${who}: set score ${n}`).or(pg.locator(".pcard", { hasText: who }).getByLabel(`set score ${n}`)).first().click();
const shown = async (pg, who) => (await pg.locator(".pcard", { hasText: who }).first().locator("button[aria-label*='tap to log par'], button[aria-label*=' score ']:not([aria-label^='set'])").first().getAttribute("aria-label", { timeout: 1500 }).catch(() => "")) || "";
const home = async (pg) => { await pg.evaluate(() => { location.hash = "#/"; }); await until(async () => await pg.locator(".gs-topbar").count() === 1); };
const ops = (pg) => pg.evaluate(() => new Promise((res) => { const q = indexedDB.open("gss-outbox", 1); q.onsuccess = () => { const t = q.result.transaction("kv").objectStore("kv").getAll(); t.onsuccess = () => { q.result.close(); res(t.result.filter((e) => e && e.opId).map((e) => ({ code: e.code, value: e.value, hole: e.hole, authId: e.authId, un: e.unavailable || null }))); }; }; }));
const setAcct = (pg, a) => pg.evaluate((acct) => { if (acct) localStorage.setItem("gs:account", JSON.stringify(acct)); else localStorage.removeItem("gs:account"); localStorage.setItem("gs:sessionGen", String((parseInt(localStorage.getItem("gs:sessionGen") || "0", 10) || 0) + 1)); window.dispatchEvent(new Event("gs-account")); }, a);
const section = async (name, fn) => { if (process.env.HELD_ONLY && !process.env.HELD_ONLY.split(",").includes(name[0])) return; try { await fn(); } catch (e) { FAIL++; console.log(`  FAIL: aborted (${name}):`, String(e && e.stack || e).slice(0, 500)); } };

await Promise.all([
section("1 and 2: round gone, discard", async () => {
  const r = await mk(), P = await phone(seat(r.code, "p1")), pg = P.pg; await open(P, r.code);
  await P.L.goDown(); await until(async () => /^(···|Saved)/.test(await pill(pg))); await set(pg, "Sam Golfer", 5);
  ok(await until(async () => await pill(pg) === "Saved · 1 offline"), `1: a score is held on the phone (${await pill(pg)})`);
  P.L.gone.add(r.code); await P.L.goUp();
  ok(await until(async () => /1 score change not saved to the round: the round can't be found/.test(await txt(pg, "held-closed")), 15000), `1: the round is not found: the golfer is told what was not saved (${await txt(pg, "held-closed")})`);
  ok(/Sam Golfer · Hole 1 5/.test(await txt(pg, "held-closed")) && /kept on this phone until you discard/.test(await txt(pg, "held-closed")), "1: with the golfer, the hole and the score");
  await home(pg);
  ok(await until(async () => new RegExp(`${r.code}.*1 change not sent: the round can't be found`).test(await txt(pg, "held-row"))), `1: Home names the round and the reason (${await txt(pg, "held-scores")})`);
  await pg.reload({ waitUntil: "domcontentloaded" });
  ok(await until(async () => /1 change not sent/.test(await txt(pg, "held-row"))) && (await ops(pg)).length === 1, "1: a reload changes nothing: still held, still said");
  P.L.gone.delete(r.code); await pg.locator('[data-testid="held-row"]').click();
  ok(await until(async () => (await srv(r.code)).scores?.p1?.["1"] === 5, 15000), "1: the round answers again: the score is delivered without entering it twice");
  ok(await until(async () => (await ops(pg)).length === 0) && await until(async () => await txt(pg, "held-closed") === ""), "1: nothing is left and the notice is gone");

  await play(pg); await until(async () => await pill(pg) === "LIVE"); await P.L.goDown(); await until(async () => /^(···|Saved)/.test(await pill(pg))); await set(pg, "Sam Golfer", 6); await until(async () => /1 offline/.test(await pill(pg)));
  P.L.gone.add(r.code); await P.L.goUp(); await until(async () => /not saved to the round/.test(await txt(pg, "held-closed")), 15000);
  await pg.locator('[data-testid="held-closed"] button', { hasText: "Discard" }).click(); await pg.locator('[role="alertdialog"], [role="dialog"]').last().waitFor();
  await pg.locator('[role="alertdialog"] button, [role="dialog"] button', { hasText: /^Cancel$/ }).last().click(); await sleep(300);
  ok((await ops(pg)).length === 1 && /not saved to the round/.test(await txt(pg, "held-closed")), "2: Cancel keeps the score");
  await pg.locator('[data-testid="held-closed"] button', { hasText: "Discard" }).click(); await pg.locator('[role="alertdialog"] button, [role="dialog"] button', { hasText: /^Discard$/ }).last().click();
  ok(await until(async () => (await ops(pg)).length === 0 && await txt(pg, "held-closed") === ""), "2: Discard removes it and the notice");
  ok((await srv(r.code)).scores?.p1?.["1"] === 5 && P.dialogs.length === 0 && P.errs.length === 0, `2: the round keeps what it had; no native dialog, no page error (${P.errs.join(" | ")})`);
  await P.ctx.close();
}),
section("3 round closed", async () => {
  const r = await mk(), P = await phone(seat(r.code, "p1")), pg = P.pg; await open(P, r.code);
  await P.L.goDown(); await until(async () => /^(···|Saved)/.test(await pill(pg))); await set(pg, "Sam Golfer", 5); await until(async () => /1 offline/.test(await pill(pg)));
  P.L.retired.add(r.code); await P.L.goUp();
  ok(await until(async () => /1 score change not saved to the round: the round was closed by its organizer/.test(await txt(pg, "held-closed")), 15000) && await until(async () => await pill(pg) === "1 not sent"), `3: a closed round: said on the card, and the pill is not "Saving" or LIVE (${await pill(pg)})`);
  await set(pg, "Bo Birdie", 4);
  ok(await until(async () => /2 score changes not saved/.test(await txt(pg, "held-closed")) && await pill(pg) === "2 not sent"), `3: a score entered after the closing is listed at once (${await pill(pg)})`);
  await P.ctx.close();
}),
section("4 dead rounds", async () => {
  const rs = []; for (let i = 0; i < 4; i++) rs.push(await mk());
  const seed = Object.assign({}, ...rs.map((r) => seat(r.code, "p1"))), P = await phone(seed), pg = P.pg;
  for (const r of rs) { await P.L.goUp(); await open(P, r.code); await P.L.goDown(); await until(async () => /^(···|Saved)/.test(await pill(pg))); await set(pg, "Sam Golfer", 5); await until(async () => /1 offline/.test(await pill(pg))); if (r !== rs[3]) P.L.gone.add(r.code); }
  await home(pg); await P.L.goUp();
  ok(await until(async () => (await srv(rs[3].code)).scores?.p1?.["1"] === 5, 30000), "4: three rounds are gone: the fourth round's score is still delivered in the background");
  ok(await until(async () => await pg.locator('[data-testid="held-row"]').count() === 3), `4: and Home lists the three that are not (${await txt(pg, "held-scores")} ${JSON.stringify(await ops(pg))})`);
  await P.ctx.close();
}),
section("5 another sign-in", async () => {
  const r = await mk(), a = await A.acct("Cy Bogey"), b = await A.acct("Guest Of Cy"), P = await phone(seat(r.code, "p1"), a), pg = P.pg; await open(P, r.code);
  P.L.sockDown(); await until(async () => /^(···|Saved)/.test(await pill(pg))); await set(pg, "Sam Golfer", 7); await until(async () => /1 offline/.test(await pill(pg)));
  const before = await shown(pg, "Sam Golfer");
  await pg.evaluate(() => { location.hash = "#/profile"; }); await pg.locator("button", { hasText: "Sign out of this device" }).first().click();
  ok(await until(async () => /1 change you made on this phone has not been sent yet/.test(await pg.locator('[role="alertdialog"], [role="dialog"]').last().innerText())), "5: signing out with a score held asks first, and says it stays here");
  await pg.locator('[role="alertdialog"] button, [role="dialog"] button', { hasText: /^Cancel$/ }).last().click();
  ok(await pg.evaluate(() => !!localStorage.getItem("gs:account")), "5: Cancel keeps the golfer signed in");
  await pg.evaluate((c) => { location.hash = "#/r/" + c; }, r.code); await play(pg);
  await setAcct(pg, b);
  ok(await until(async () => /1 score change for this round was made on this phone under a different sign-in or seat/.test(await txt(pg, "scores-held-elsewhere"))), `5: another account signs in: the round says a score is kept (${await txt(pg, "scores-held-elsewhere")})`);
  ok(/score 7/.test(before) && await until(async () => /tap to log par/.test(await shown(pg, "Sam Golfer"))), `5: and it is off the card (was "${before}", now "${await shown(pg, "Sam Golfer")}")`);
  await P.L.goUp(); ok(await until(async () => await pill(pg) === "LIVE", 15000), `5: signal back: LIVE, nothing counted as this golfer's (${await pill(pg)})`);
  await home(pg); const h = await until(async () => { const t = await txt(pg, "held-scores"); return /1 change on this phone was made under a different sign-in/.test(t) && t; });
  ok(!!h && !h.includes(r.code) && !/Cy|Sam|Heron|Hole|7/.test(h) && await pg.locator('[data-testid="held-scores"] button').count() === 0, `5: Home says so without the round, a name, a hole or the score, and offers nothing to press (${h})`);
  await sleep(2500); ok((await srv(r.code)).scores?.p1?.["1"] == null, "5: it is not sent under the other account");
  await setAcct(pg, a); ok(await until(async () => (await srv(r.code)).scores?.p1?.["1"] === 7, 30000), "5: the first golfer is back: it is delivered");
  await P.ctx.close();
}),
section("6 storage failure", async () => {
  const r = await mk(), P = await phone(seat(r.code, "p1")), pg = P.pg; await open(P, r.code);
  await pg.evaluate(() => { const put = IDBObjectStore.prototype.put; window.__full = true; IDBObjectStore.prototype.put = function (...x) { if (window.__full) throw new DOMException("quota", "QuotaExceededError"); return put.apply(this, x); }; });
  await set(pg, "Sam Golfer", 6);
  ok(await until(async () => /A score was not saved: this phone could not store it Sam Golfer · Hole 1 tried 6/.test(await txt(pg, "score-not-stored"))) && await pill(pg) === "Save error", `6: the golfer is told which score was not saved (${await txt(pg, "score-not-stored")})`);
  ok(/tap to log par/.test(await shown(pg, "Sam Golfer")) && (await srv(r.code)).scores?.p1?.["1"] == null, `6: it is not shown as entered (${await shown(pg, "Sam Golfer")}) and was not sent`);
  await pg.evaluate(() => { window.__full = false; }); await set(pg, "Bo Birdie", 4);
  ok(await until(async () => (await srv(r.code)).scores?.p2?.["1"] === 4) && /Sam Golfer · Hole 1/.test(await txt(pg, "score-not-stored")) && await pill(pg) === "Save error", "6: another score that does save does not hide the one that did not");
  await set(pg, "Sam Golfer", 6);
  ok(await until(async () => (await srv(r.code)).scores?.p1?.["1"] === 6 && await txt(pg, "score-not-stored") === "" && await pill(pg) === "LIVE"), "6: entered again, it is saved and the notice is gone");
  await P.ctx.close();
}),
section("7 outings", async () => {
  const out = (o = {}) => mk({ outing: true, players: players.map((p) => ({ ...p, group: "1" })), ...o });
  const r = await out(), host = await phone({ [`gs:creator:${r.code}`]: "1", [`gs:admin:${r.code}`]: r.adminToken, [`gs:claimed:${r.code}`]: "1" }), nokey = await phone(seat(r.code, "p2"));
  const team = async (P, n) => { await P.pg.goto(`${A.base}/#/r/${r.code}`); await P.pg.locator("nav.tabs button", { hasText: "Play" }).click(); await until(async () => await pill(P.pg) === "LIVE"); await sleep(800); /* the round has answered: this is a settled, connected phone */ await P.pg.getByLabel(`set score ${n}`).first().click(); };
  await team(host, 5); ok(await until(async () => (await srv(r.code)).teamScores?.["1"]?.["1"] === 5 && await pill(host.pg) === "LIVE"), `7: an organizer without a seat saves a score (${await pill(host.pg)})`);
  await team(nokey, 4); ok(await until(async () => (await srv(r.code)).teamScores?.["1"]?.["1"] === 4 && await pill(nokey.pg) === "LIVE"), `7: a golfer in the group whose phone holds no seat key saves a score (${await pill(nokey.pg)})`);
  // a round whose seats the club assigns (registration): the round itself refuses an unconfirmed phone
  const boss = await A.acct("Club Manager"), org = (await A.post("/api/org/create", boss, { name: "Heron Point Golf Club" })).orgId;
  const m = await A.post(`/api/org/${org}/outing`, boss, { name: "Member Guest", courseName: "Heron Point GC", customCard: { reason: "test scorecard" }, course: card, players: players.map((p) => ({ ...p, group: "1" })), formats: { gross: true } });
  await A.post(`/api/org/${org}/outing/${m.code}/registration`, boss, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 40, collectEmail: "optional" } });
  ok((await srv(m.code)).regManaged === true, "7: (setup: the club assigns this round's seats)");
  const un = await phone(seat(m.code, "p2")); await un.pg.goto(`${A.base}/#/r/${m.code}`); await un.pg.locator("nav.tabs button", { hasText: "Play" }).click(); await un.pg.getByLabel("set score 6").first().click();
  ok(await until(async () => /this phone is not confirmed for this seat 1 change is kept on this phone\. Check in again to send it/.test(await txt(un.pg, "seat-unconfirmed")) && await pill(un.pg) === "1 not sent"), `7: an unconfirmed phone is told its score was not sent (${await txt(un.pg, "seat-unconfirmed")}; ${await pill(un.pg)})`);
  ok((await srv(m.code)).teamScores?.["1"]?.["1"] == null && await un.pg.locator('[data-testid="seat-unconfirmed"] button', { hasText: "Find my name" }).count() === 1, "7: the round took nothing, and checking in again is one tap away");
  await un.ctx.close();
  await host.ctx.close(); await nokey.ctx.close();
}),
]);
await browser.close(); await A.close();
console.log(`HELD scores: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
