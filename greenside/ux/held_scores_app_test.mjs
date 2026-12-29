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
//   8  STORAGE LOST: the phone drops its storage connection in the background: the next score is stored and sent all the
//      same. Storage refused altogether: the golfer is told which score was not kept, on the round and on Home; never LIVE.
//   9  NOTHING ON HOME LEADS NOWHERE: a change to review, or one made under another seat, on a round that is gone is
//      listed on the round's screen and can be discarded there.
//  10  WITHOUT A SEAT: a score entered while only watching or organizing is delivered in the background, also after a seat
//      was taken on this phone.
//  11  THREE UNCONFIRMED SEATS do not stop another round's score; Home says what those three need.
//  12  "Keep mine" on a round that was closed meanwhile is listed as not saved, not "Saving".
//  13  OLDER NEVER BEATS NEWER: scores held under an earlier seat, sent after a newer one was saved for the same hole under
//      the present seat, do not replace it: Home asks the golfer to review them.
//  14  STORAGE THAT NEVER ANSWERS: said within seconds; not on the card as entered under LIVE.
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
// P16 B-2: a round that is in order says nothing (the LIVE label is gone). The header still records what the connection is
// doing; "live" there, with nothing drawn, is what LIVE used to say. Anything drawn is returned as the golfer reads it.
const pill = async (pg) => pg.evaluate(() => { const t = document.querySelector(".oc-head .topbar, .topbar"), l = document.querySelector(".oc-head .live"); return l ? l.innerText.replace(/\s+/g, " ").trim() : t?.dataset.sync === "live" ? "LIVE" : t ? "\u00b7\u00b7\u00b7" : ""; }).catch(() => "");
const txt = async (pg, id) => (await pg.locator(`[data-testid="${id}"]`).first().innerText({ timeout: 1500 }).catch(() => "")).replace(/\s+/g, " ").trim();
const play = async (pg) => { await pg.locator("nav.tabs button", { hasText: "Hole" }).click(); await until(async () => await pg.locator(".pcard").count() > 0); };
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
  ok(await until(async () => /1 score change for this round was made on this phone under a different sign-in/.test(await txt(pg, "scores-held-elsewhere"))), `5: another account signs in: the round says a score is kept (${await txt(pg, "scores-held-elsewhere")})`);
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
  await pg.locator('[data-testid="score-not-stored"] button', { hasText: "Dismiss" }).click();
  ok(await until(async () => await txt(pg, "score-not-stored") === "" && await pill(pg) === "LIVE"), `6: dismissed: the notice and "Save error" go together (${await pill(pg)})`);
  await set(pg, "Sam Golfer", 6);
  ok(await until(async () => (await srv(r.code)).scores?.p1?.["1"] === 6 && await txt(pg, "score-not-stored") === "" && await pill(pg) === "LIVE"), "6: entered again, it is saved and the notice is gone");
  await P.ctx.close();
}),
section("7 outings", async () => {
  const out = (o = {}) => mk({ outing: true, players: players.map((p) => ({ ...p, group: "1" })), ...o });
  const r = await out(), host = await phone({ [`gs:creator:${r.code}`]: "1", [`gs:admin:${r.code}`]: r.adminToken, [`gs:claimed:${r.code}`]: "1" }), nokey = await phone(seat(r.code, "p2"));
  const team = async (P, n) => { await P.pg.goto(`${A.base}/#/r/${r.code}`); await P.pg.locator("nav.tabs button", { hasText: "Hole" }).click(); await until(async () => await pill(P.pg) === "LIVE"); await sleep(800); /* the round has answered: this is a settled, connected phone */ await P.pg.getByLabel(`set score ${n}`).first().click(); };
  await team(host, 5); ok(await until(async () => (await srv(r.code)).teamScores?.["1"]?.["1"] === 5 && await pill(host.pg) === "LIVE"), `7: an organizer without a seat saves a score (${await pill(host.pg)})`);
  await team(nokey, 4); ok(await until(async () => (await srv(r.code)).teamScores?.["1"]?.["1"] === 4 && await pill(nokey.pg) === "LIVE"), `7: a golfer in the group whose phone holds no seat key saves a score (${await pill(nokey.pg)})`);
  // a round whose seats the club assigns (registration): the round itself refuses an unconfirmed phone
  const boss = await A.acct("Club Manager"), org = (await A.post("/api/org/create", boss, { name: "Heron Point Golf Club" })).orgId;
  const m = await A.post(`/api/org/${org}/outing`, boss, { name: "Member Guest", courseName: "Heron Point GC", customCard: { reason: "test scorecard" }, course: card, players: players.map((p) => ({ ...p, group: "1" })), formats: { gross: true } });
  await A.post(`/api/org/${org}/outing/${m.code}/registration`, boss, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 40, collectEmail: "optional" } });
  ok((await srv(m.code)).regManaged === true, "7: (setup: the club assigns this round's seats)");
  const un = await phone(seat(m.code, "p2")); await un.pg.goto(`${A.base}/#/r/${m.code}`); await un.pg.locator("nav.tabs button", { hasText: "Hole" }).click(); await un.pg.getByLabel("set score 6").first().click();
  ok(await until(async () => /this phone is not confirmed for this seat 1 change is kept on this phone\. Check in again to send it/.test(await txt(un.pg, "seat-unconfirmed")) && await pill(un.pg) === "1 not sent"), `7: an unconfirmed phone is told its score was not sent (${await txt(un.pg, "seat-unconfirmed")}; ${await pill(un.pg)})`);
  ok((await srv(m.code)).teamScores?.["1"]?.["1"] == null && await un.pg.locator('[data-testid="seat-unconfirmed"] button', { hasText: "Find my name" }).count() === 1, "7: the round took nothing, and checking in again is one tap away");
  await un.ctx.close();
  await host.ctx.close(); await nokey.ctx.close();
}),
section("8 storage lost", async () => {
  const r = await mk(), P = await phone(seat(r.code, "p1")), pg = P.pg; await open(P, r.code);
  await pg.evaluate(() => { const dead = new WeakSet(), tx = IDBDatabase.prototype.transaction, open = IDBFactory.prototype.open; window.__opens = 0; window.__first = true; IDBFactory.prototype.open = function (...a) { window.__opens++; window.__first = false; return open.apply(this, a); }; IDBDatabase.prototype.transaction = function (...a) { if (window.__first || dead.has(this)) { dead.add(this); throw new DOMException("Connection to Indexed Database server lost", "UnknownError"); } return tx.apply(this, a); }; });
  await set(pg, "Sam Golfer", 6);
  ok(await until(async () => (await srv(r.code)).scores?.p1?.["1"] === 6 && await pill(pg) === "LIVE") && await pg.evaluate(() => window.__opens) >= 1, `8: the storage connection was lost: it is opened again and the score is saved (${await pill(pg)})`);
  await P.ctx.close();
  const r2 = await mk(), Q = await phone(seat(r2.code, "p1")); await Q.ctx.addInitScript(() => { IDBFactory.prototype.open = function () { throw new DOMException("denied", "SecurityError"); }; });
  await Q.pg.goto(`${A.base}/#/r/${r2.code}`); await play(Q.pg); await set(Q.pg, "Bo Birdie", 7);
  ok(await until(async () => /not saved: this phone could not store it Bo Birdie · Hole 1 tried 7/.test(await txt(Q.pg, "score-not-stored")) && await pill(Q.pg) === "Save error"), `8: storage refused: the golfer is told which score was not kept (${await txt(Q.pg, "score-not-stored")}; ${await pill(Q.pg)})`);
  ok(/tap to log par/.test(await shown(Q.pg, "Bo Birdie")) && (await srv(r2.code)).scores?.p2?.["1"] == null, "8: and it is neither on the card nor sent");
  await Q.pg.locator('[data-testid="score-not-stored"] button', { hasText: "Dismiss" }).click(); ok(await until(async () => await txt(Q.pg, "score-not-stored") === ""), "8: the notice goes when the golfer dismisses it");
  await home(Q.pg); ok(await until(async () => /storage can't be read right now/.test(await txt(Q.pg, "held-unreadable"))), "8: Home says scores cannot be kept on this phone");
  await Q.ctx.close();
}),
section("9 round gone with changes to review", async () => {
  const r = await mk(), P = await phone(seat(r.code, "p1")), pg = P.pg; await open(P, r.code);
  P.L.sockDown(); await until(async () => /^(···|Saved)/.test(await pill(pg))); await set(pg, "Sam Golfer", 5); await until(async () => /1 offline/.test(await pill(pg)));
  const s = await A.scorer(r.code, "p2", ""); await s.score("p1", 1, 4); s.close();
  await P.L.goUp(); ok(await until(async () => await pill(pg) === "Review 1", 15000), `9: (setup: another phone's score conflicts) ${await pill(pg)}`);
  P.L.gone.add(r.code); P.L.cut(); await until(async () => /Round not found/.test(await pg.locator("body").innerText()), 15000); await home(pg);
  await until(async () => /1 change to review/.test(await txt(pg, "held-row"))); await pg.locator('[data-testid="held-row"]').click();
  ok(await until(async () => /1 score change not saved to the round: the round can't be found. A golfer|1 score change not saved to the round: the round can't be found. Sam Golfer · Hole 1 5/.test(await txt(pg, "held-closed"))), `9: Home's "to review" leads to the score itself (${await txt(pg, "held-closed")})`);
  await pg.locator('[data-testid="held-closed"] button', { hasText: "Discard" }).click(); await pg.locator('[role="alertdialog"] button, [role="dialog"] button', { hasText: /^Discard$/ }).last().click();
  ok(await until(async () => (await ops(pg)).length === 0 && await txt(pg, "held-closed") === ""), "9: and it can be discarded there"); await P.ctx.close();

  const r2 = await mk(), Q = await phone(seat(r2.code, "p1")), q = Q.pg; await open(Q, r2.code);
  Q.L.sockDown(); await until(async () => /^(···|Saved)/.test(await pill(q))); await set(q, "Sam Golfer", 6); await until(async () => /1 offline/.test(await pill(q)));
  await q.evaluate((c) => localStorage.setItem("gs:me:" + c, "p2"), r2.code); await q.reload({ waitUntil: "domcontentloaded" }); await Q.L.goUp(); await play(q);
  ok(await until(async () => /1 change made on this phone under another seat is not saved to the round Sam Golfer · Hole 1 6/.test(await txt(q, "held-other-seat"))), `9: made under this phone's earlier seat: the open round lists it (${await txt(q, "held-other-seat")})`);
  Q.L.gone.add(r2.code); Q.L.cut();
  ok(await until(async () => /Sam Golfer · Hole 1 6|A golfer · Hole 1 6/.test(await txt(q, "held-closed")), 15000), `9: the round is gone: still listed (${await txt(q, "held-closed")})`);
  await q.locator('[data-testid="held-closed"] button', { hasText: "Discard" }).click(); await q.locator('[role="alertdialog"] button, [role="dialog"] button', { hasText: /^Discard$/ }).last().click();
  ok(await until(async () => (await ops(q)).length === 0), "9: and can be discarded"); await Q.ctx.close();
}),
section("a (10) without a seat", async () => {
  const r = await mk(), P = await phone({ [`gs:claimed:${r.code}`]: "1" }), pg = P.pg; await open(P, r.code);
  P.L.sockDown(); await until(async () => /^(···|Saved)/.test(await pill(pg))); await set(pg, "Sam Golfer", 5); await until(async () => /1 offline/.test(await pill(pg)));
  ok((await ops(pg))[0]?.authId === "guest:", `10: (setup: entered without a seat) ${JSON.stringify(await ops(pg))}`);
  await pg.evaluate((c) => localStorage.setItem("gs:me:" + c, "p1"), r.code); await pg.reload({ waitUntil: "domcontentloaded" }); await P.L.goUp(); await play(pg);
  ok(await until(async () => /sent after you leave this round/.test(await txt(pg, "held-other-seat"))), "10: a seat was taken since: the round says when it is sent");
  await home(pg);
  ok(await until(async () => (await srv(r.code)).scores?.p1?.["1"] === 5, 35000), "10: and after leaving the round it is");
  ok(await until(async () => (await ops(pg)).length === 0), "10: nothing is left on the phone"); await P.ctx.close();
}),
section("b (11) three unconfirmed seats", async () => {
  const boss = await A.acct("Event Manager"), org = (await A.post("/api/org/create", boss, { name: "Kestrel Ridge Golf Club" })).orgId, rs = [];
  for (let i = 0; i < 3; i++) { const m = await A.post(`/api/org/${org}/outing`, boss, { name: "Member Guest " + i, courseName: "Heron Point GC", customCard: { reason: "test scorecard" }, course: card, players: players.map((p) => ({ ...p, group: "1" })), formats: { gross: true } }); await A.post(`/api/org/${org}/outing/${m.code}/registration`, boss, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 40, collectEmail: "optional" } }); rs.push(m); }
  const last = await mk(); const P = await phone(Object.assign({}, ...rs.map((m) => seat(m.code, "p2")), seat(last.code, "p1"))), pg = P.pg;
  for (const m of rs) { await pg.goto(`${A.base}/#/r/${m.code}`); await pg.locator("nav.tabs button", { hasText: "Hole" }).click(); await pg.getByLabel("set score 6").first().click(); await until(async () => await pill(pg) === "1 not sent"); }
  await open(P, last.code); P.L.sockDown(); await until(async () => /^(···|Saved)/.test(await pill(pg))); await set(pg, "Sam Golfer", 4); await until(async () => /1 offline/.test(await pill(pg)));
  await home(pg); await P.L.goUp();
  ok(await until(async () => (await srv(last.code)).scores?.p1?.["1"] === 4, 30000), "11: three rounds wait for a check-in: another round's score is still delivered in the background");
  ok(await until(async () => await pg.locator('[data-testid="held-row"]', { hasText: "this phone is not confirmed for your seat" }).count() === 3), `11: and Home says what the three need (${await txt(pg, "held-scores")})`);
  await P.ctx.close();
}),
section("c (12) keep mine on a closed round", async () => {
  const r = await mk(), P = await phone(seat(r.code, "p1")), pg = P.pg; await open(P, r.code);
  P.L.sockDown(); await until(async () => /^(···|Saved)/.test(await pill(pg))); await set(pg, "Sam Golfer", 5); await until(async () => /1 offline/.test(await pill(pg)));
  const s = await A.scorer(r.code, "p2", ""); await s.score("p1", 1, 4); s.close();
  await P.L.goUp(); await until(async () => await pill(pg) === "Review 1", 15000); P.L.retired.add(r.code); P.L.cut(); await sleep(2500);
  await pg.locator("button.cf-keep", { hasText: "Keep mine" }).click();
  ok(await until(async () => await pill(pg) === "1 not sent" && /closed by its organizer.*Sam Golfer · Hole 1 5/.test(await txt(pg, "held-closed"))), `12: said at once as not saved (${await pill(pg)}; ${await txt(pg, "held-closed")})`);
  await P.ctx.close();
}),
section("d (13) older never beats newer", async () => {
  for (const [first, oldBuild] of [["", false], ["p1", false], ["", true]]) {
    const r = await mk(), P = await phone({ [`gs:claimed:${r.code}`]: "1", ...(first ? { [`gs:me:${r.code}`]: first } : {}) }), pg = P.pg; await open(P, r.code);
    P.L.sockDown(); await until(async () => /^(···|Saved)/.test(await pill(pg))); for (const n of [4, 5, 6]) { await set(pg, "Sam Golfer", n); await sleep(250); } await until(async () => /3 offline/.test(await pill(pg)));
    await pg.evaluate((c) => localStorage.setItem("gs:me:" + c, "p2"), r.code); await pg.reload({ waitUntil: "domcontentloaded" }); await P.L.goUp(); await play(pg); await until(async () => await pill(pg) === "LIVE");
    await set(pg, "Sam Golfer", 3); ok(await until(async () => (await srv(r.code)).scores?.p1?.["1"] === 3), "13: (setup: the newer score is saved)");
    // as an earlier build left them: no mark, and numbers higher than the newer score's
    if (oldBuild) await pg.evaluate(() => new Promise((res) => { const q = indexedDB.open("gss-outbox", 1); q.onsuccess = () => { const s = q.result.transaction("kv", "readwrite").objectStore("kv"), c = s.openCursor(); c.onsuccess = () => { const k = c.result; if (!k) { q.result.close(); res(); return; } if (k.value?.opId && k.value.authId === "guest:") { const v = { ...k.value, seq: k.value.seq + 10 }; delete v.across; k.update(v); } k.continue(); }; }; }));
    await home(pg); await until(async () => /3 changes to review/.test(await txt(pg, "held-row")), 35000);
    ok((await srv(r.code)).scores?.p1?.["1"] === 3 && /3 changes to review/.test(await txt(pg, "held-row")), `13: older scores ${oldBuild ? "queued by an earlier build" : first ? "from an earlier seat" : "from before a seat was taken"} do not replace it, and are kept for review (${(await srv(r.code)).scores?.p1?.["1"]}; ${await txt(pg, "held-row")})`);
    await P.ctx.close();
  }
}),
section("e (14) storage that never answers", async () => {
  const r = await mk(), P = await phone(seat(r.code, "p1")), pg = P.pg; await P.ctx.addInitScript(() => { IDBFactory.prototype.open = function () { return {}; }; });
  await pg.goto(`${A.base}/#/r/${r.code}`); await play(pg); await set(pg, "Sam Golfer", 6);
  ok(await until(async () => /not saved: this phone could not store it Sam Golfer · Hole 1 tried 6/.test(await txt(pg, "score-not-stored")) && await pill(pg) === "Save error", 15000), `14: said, with the score (${await pill(pg)}; ${await txt(pg, "score-not-stored")})`);
  await P.ctx.close();
}),
section("f (15) closed round, seat changed, nothing cached", async () => {
  const r = await mk(), P = await phone(seat(r.code, "p1")), pg = P.pg; await open(P, r.code);
  P.L.sockDown(); await until(async () => /^(···|Saved)/.test(await pill(pg))); await set(pg, "Sam Golfer", 5); await until(async () => /1 offline/.test(await pill(pg)));
  P.L.retired.add(r.code); await pg.evaluate((c) => localStorage.setItem("gs:me:" + c, "p2"), r.code); await pg.reload({ waitUntil: "domcontentloaded" }); await P.L.goUp();
  ok(await until(async () => /closed by its organizer.*Hole 1 5/.test(await txt(pg, "held-closed")), 15000), `15: the change is listed although the round cannot be shown (${await txt(pg, "held-closed")})`);
  await P.ctx.close();
}),
]);
await browser.close(); await A.close();
console.log(`HELD scores: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
