// PICKQ — side-game picks and presses under bad signal and changing identity, on the real running app (worker in
// miniflare + the built SPA, production blocked on every context by the harness). Each phone is its own browser
// context whose link this test controls (offline, socket cut, every answer from the round lost).
//   1  LOST ANSWER: a press reaches the round but nothing comes back, then the socket drops. After the reconnect the
//      press is still on, once, and both phones show it. (A press used to be "flip it": the replay turned it off.)
//   2  TWO GOLFERS, ONE PRESS: both press the same hole with no signal, then both come back. One press, both phones
//      agree, nothing left waiting. (Two flips used to cancel out and both phones quietly dropped the tap.)
//   3  OVERTAKEN: a wolf pick made offline is older than another golfer's pick for the hole. The round keeps the
//      newer one and the first golfer is TOLD, with Try again and Dismiss. (It used to overwrite the newer pick.)
//   4  ACCOUNT SWITCH, SIGN-OUT, SIGN-IN between queueing and sending: picks queued under one account are not shown,
//      counted or sent under another account or signed out; the phone says they are kept; they are delivered when
//      that account is back. (The queue used to be keyed by round code and went out under whoever was there.)
//   5  REMOVED GOLFER: a pick queued by a golfer the host then removed is refused by the round, shown with the reason,
//      and dismissed by the golfer. (It used to be applied.)
//   6  STORAGE FAILURE: a pick the phone cannot store is not shown as saved and the golfer is told.
//   7  NO CONNECTION, actions that are not queued (chat, round settings): nothing is echoed or lost quietly; the phone
//      says it was not sent and keeps what was typed.
// The account switch in 4 writes the same storage and fires the same event as the app's account module (it is not
// driven through the sign-in screens). Chromium only: this is not an iPhone verification.
//   node ux/pickq_identity_app_test.mjs   (after npx vite build and the worker bundle; PICKQ_ROOT for a comparison build)
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import { join } from "node:path";
import { startApp, sleep, PARS, SI } from "./wsf_harness.mjs";
import { evidenceDir, shotsOff } from "./evidence_dir.mjs";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.env.PICKQ_ROOT || process.cwd(), PORT = await freePort(process.env.PICKQ_PORT);
const A = await startApp(ROOT, PORT); const SHOTS = evidenceDir(process.cwd(), "pickq", "accept");
const shot = async (pg, name) => { if (!shotsOff()) await pg.screenshot({ path: join(SHOTS, name + ".png"), fullPage: true }); };
console.log("PICKQ side-game picks: identity, lost answers, two phones (running app)");
const until = async (fn, ms = 10000) => { const t = Date.now(); let v; while (Date.now() - t < ms) { v = await fn().catch(() => null); if (v) return v; await sleep(100); } return v; };
const browser = await chromium.launch();

// One phone: a context whose link this test controls. blockProduction(ctx) is applied by the harness (ctxFor).
async function phone(seed, acct) {
  const D = await A.ctxFor(browser, acct || null, { w: 390 });
  const L = { down: false, mute: false, socks: new Set() };
  await D.ctx.routeWebSocket(new RegExp(`127\\.0\\.0\\.1:${PORT}`), (ws) => {
    if (L.down) { ws.close({ code: 1006 }); return; }
    const srv = ws.connectToServer(); const pair = { ws, srv }; L.socks.add(pair);
    ws.onMessage((m) => { if (!L.down) srv.send(m); });
    srv.onMessage((m) => { if (L.down || L.mute) return; ws.send(m); });          // mute: the round hears the phone, the phone hears nothing
    ws.onClose(() => { L.socks.delete(pair); try { srv.close(); } catch { /* */ } });
  });
  L.cut = () => { for (const p of [...L.socks]) { try { p.ws.close({ code: 1006 }); } catch { /* */ } try { p.srv.close(); } catch { /* */ } } L.socks.clear(); };
  L.goDown = async () => { L.down = true; await D.ctx.setOffline(true); L.cut(); };
  L.goUp = async () => { L.down = false; await D.ctx.setOffline(false); };
  await D.ctx.addInitScript((kv) => { if (sessionStorage.getItem("__pq")) return; sessionStorage.setItem("__pq", "1"); for (const [k, v] of Object.entries(kv)) if (localStorage.getItem(k) == null) localStorage.setItem(k, v); }, seed);
  return { ...D, L };
}
const card = PARS.map((par, i) => ({ num: i + 1, par, yards: par === 3 ? 170 : par === 5 ? 520 : 380, si: SI[i] }));
const players = [{ id: "p1", name: "Sam Golfer", hcp: 10 }, { id: "p2", name: "Bo Birdie", hcp: 4 }, { id: "p3", name: "Cy Bogey", hcp: 18 }, { id: "p4", name: "Di Double", hcp: 27 }];
const newRound = async () => A.post("/api/round", null, { name: "Saturday", courseName: "Heron Point GC", customCard: { reason: "test scorecard" }, course: card, formats: { gross: true }, games: { wolf: true, bbb: true, nassau: true }, players });
const seat = (r, pid, host) => ({ [`gs:me:${r.code}`]: pid, [`gs:claimed:${r.code}`]: "1", ...(host ? { [`gs:creator:${r.code}`]: "1", [`gs:admin:${r.code}`]: r.adminToken } : {}) });
// P16 B-2: a round that is in order says nothing (the LIVE label is gone). The header still records what the connection is
// doing; "live" there, with nothing drawn, is what LIVE used to say. Anything drawn is returned as the golfer reads it.
const pill = async (pg) => pg.evaluate(() => { const t = document.querySelector(".oc-head .topbar, .topbar"), l = document.querySelector(".oc-head .live"); return l ? l.innerText.replace(/\s+/g, " ").trim() : t?.dataset.sync === "live" ? "LIVE" : t ? "\u00b7\u00b7\u00b7" : ""; }).catch(() => "");
const holeNo = async (pg) => Number(((await pg.locator(".hnum:visible").first().innerText().catch(() => "")).match(/Hole (\d+)/) || [])[1]);
const toPlay = async (pg) => { await pg.locator("nav.tabs button", { hasText: "Hole" }).click(); await until(async () => await pg.locator(".pcard").count() === 4); if (await pg.locator("button.seg-btn:visible", { hasText: /^Hole$/ }).count()) await pg.locator("button.seg-btn:visible", { hasText: /^Hole$/ }).click(); };
const gotoHole = async (pg, h) => { for (let i = 0; i < 20; i++) { const c = await holeNo(pg); if (c === h) return true; await pg.getByLabel(c < h ? "Next hole" : "Previous hole").click(); await sleep(150); } return false; };
const open = async (P, code, hole) => { await P.pg.goto(`${A.base}/#/r/${code}`, { waitUntil: "domcontentloaded" }); await toPlay(P.pg); await until(async () => await pill(P.pg) === "LIVE", 8000); if (hole) await gotoHole(P.pg, hole); };
// P16 B-2: the trays above the score bar say short names and carry the full ones for a screen reader; Bingo Bango Bongo asks one point at a time.
const wolfOn = async (pg) => (await pg.locator(".wolfbar .wolf-picks button.on").evaluateAll((l) => l.map((b) => b.getAttribute("aria-label")))).join(",");
const wolfIs = (pg) => pg.locator(".wolfbar").getAttribute("aria-label");
const bbbOn = async (pg) => (await pg.locator(".bbb-keys button").evaluateAll((l) => l.map((b) => b.getAttribute("aria-label").split(": ").pop()).filter((x) => x !== "nobody yet"))).join(",");
const bbbPick = async (pg, i, name) => { const k = pg.locator(".bbb-keys button").nth(i); if ((await k.getAttribute("aria-expanded")) !== "true") await k.click(); await pg.locator(`.bbbbar .bbbrow button[aria-label="${name}"]`).click(); };
// P15: the presses are in the Standings list, which the standing in the hole selector opens.
const sheet = (pg) => pg.locator('[data-testid="standings-sheet"]');
const openSheet = async (pg) => { if (!(await sheet(pg).count())) { await pg.locator(".hstd-tap:visible").click(); await sheet(pg).waitFor(); } return sheet(pg); };
const shutSheet = async (pg) => { if (await sheet(pg).count()) { await pg.locator('.gp-sheet button[aria-label="Close"]').click(); await sheet(pg).waitFor({ state: "detached" }); } };
const pressTxt = async (pg) => { const t = (await (await openSheet(pg)).innerText()).replace(/\s+/g, " ").trim(); await shutSheet(pg); return t; };
const lineTxt = async (pg) => (await pg.locator('[data-testid="hole-standing"]:visible .hstd-l').innerText()).replace(/\s+/g, " ").trim();
const startPress = async (pg) => { await (await openSheet(pg)).locator(".pressbtn:not(.on)").click(); await shutSheet(pg); };
const barTxt = async (pg) => (await pg.locator('[data-testid="pickbar"]').first().innerText().catch(() => "")).replace(/\s+/g, " ").trim();
const srv = (code) => A.get(`/api/round/${code}`);
const nassau = async (code) => JSON.stringify((await srv(code)).presses?.nassau || []);
// Sam/Bo lose hole 1 to Cy/Di, so the Front 9 Nassau shows Sam/Bo one down and both may press.
const frontDown = async (code) => { const s = await A.scorer(code, "", ""); for (const [p, v] of [["p1", 6], ["p2", 6], ["p3", 3], ["p4", 3]]) await s.score(p, 1, v); s.close(); };
// The account module's own storage writes and event for a sign-in / switch (account given) or a sign-out (null).
const setAcct = (pg, a) => pg.evaluate((acct) => { if (acct) localStorage.setItem("gs:account", JSON.stringify(acct)); else localStorage.removeItem("gs:account"); localStorage.setItem("gs:sessionGen", String((parseInt(localStorage.getItem("gs:sessionGen") || "0", 10) || 0) + 1)); window.dispatchEvent(new Event("gs-account")); }, a ? { id: a.id, secret: a.secret, name: a.name } : null);

try {
  // ================= 1. the round's answer is lost, then the socket drops =================
  const r = await newRound(); const code = r.code; await frontDown(code);
  const P1 = await phone(seat(r, "p1", true)), P2 = await phone(seat(r, "p2"));
  await open(P1, code, 2); await open(P2, code, 2);
  ok(await lineTxt(P1.pg) === "Nassau · Front 9 · Sam/Bo 1 down Press" && /Nassau · Front 9 Sam\/Bo 1 down Press from hole 2/.test(await pressTxt(P1.pg)) && await (await openSheet(P1.pg)).locator(".pressbtn:not(.on)").count() === 1, `setup: Sam's side is one down on the front nine and may press (${await lineTxt(P1.pg)}; ${await pressTxt(P1.pg)})`);
  P1.L.mute = true;                                   // from here Sam's phone hears nothing from the round
  await startPress(P1.pg);
  ok(await until(async () => await nassau(code) === "[2]"), `1: the press reaches the round (${await nassau(code)})`);
  ok(/Press from 2/.test(await pressTxt(P1.pg)) && await until(async () => /^Saving 1/.test(await pill(P1.pg)), 4000), `1: Sam's phone shows the press and one change waiting for the round's answer (${await pill(P1.pg)})`);
  P1.L.cut(); P1.L.mute = false;                      // the socket drops; the app reconnects by itself
  ok(await until(async () => await pill(P1.pg) === "LIVE", 15000), `1: after the reconnect nothing is left waiting (${await pill(P1.pg)})`);
  ok(await nassau(code) === "[2]", `1: the press is still on, once (round holds ${await nassau(code)}; a replayed flip turned it off)`);
  ok(await until(async () => /Press from 2/.test(await pressTxt(P1.pg)) && /Press from 2/.test(await pressTxt(P2.pg))), "1: both phones show the press from hole 2");
  ok(Number((await srv(code)).cellMeta?.["pick:p:nassau:2"]?.rev) === 1, "1: the round changed that press exactly once");
  ok(await barTxt(P1.pg) === "" && await barTxt(P2.pg) === "", "1: no notice is shown on either phone");
  await shot(P1.pg, "pickq_press_after_lost_answer_390");

  // rapid undo / press / undo on one phone, online: the round ends on the last tap and both phones agree
  { const s = await openSheet(P1.pg); await s.locator(".pressbtn.on").click(); await s.locator(".pressbtn:not(.on)").click(); await s.locator(".pressbtn.on").click(); await shutSheet(P1.pg); }
  ok(await until(async () => await pill(P1.pg) === "LIVE" && await nassau(code) === "[]", 8000), `1: undo, press, undo in quick succession ends with no press (${await nassau(code)}, ${await pill(P1.pg)})`);
  ok(await until(async () => !/Press from \d/.test(await pressTxt(P1.pg)) && !/Press from \d/.test(await pressTxt(P2.pg))), "1: and both phones show none");

  // ================= 2. two golfers press the same hole with no signal =================
  await P1.L.goDown(); await P2.L.goDown();
  ok(await until(async () => /^(···|Saved)/.test(await pill(P1.pg)) && /^(···|Saved)/.test(await pill(P2.pg)), 6000), "2: both phones have no signal");
  await startPress(P1.pg); await startPress(P2.pg);
  ok(/Press from 2/.test(await pressTxt(P1.pg)) && /Press from 2/.test(await pressTxt(P2.pg)) && await until(async () => await pill(P1.pg) === "Saved · 1 offline" && await pill(P2.pg) === "Saved · 1 offline", 4000), `2: each shows its press and one change saved on the phone (${await pill(P1.pg)} / ${await pill(P2.pg)})`);
  ok(await nassau(code) === "[]", "2: the round has seen neither");
  await P1.L.goUp(); await P2.L.goUp();
  ok(await until(async () => await pill(P1.pg) === "LIVE" && await pill(P2.pg) === "LIVE", 15000), `2: signal back: both phones settle (${await pill(P1.pg)} / ${await pill(P2.pg)})`);
  ok(await nassau(code) === "[2]", `2: one press on hole 2 (round holds ${await nassau(code)}; two flips cancelled out)`);
  ok(await until(async () => /Press from 2/.test(await pressTxt(P1.pg)) && /Press from 2/.test(await pressTxt(P2.pg))), "2: both phones show it");
  ok(await barTxt(P1.pg) === "" && await barTxt(P2.pg) === "", "2: neither golfer is told anything was lost, because nothing was");

  // ================= 3. a pick made offline is older than another golfer's =================
  await P1.L.goDown();
  ok(await until(async () => /^(···|Saved)/.test(await pill(P1.pg)), 6000), "3: Sam has no signal");
  await P1.pg.locator(".wolfbar .wolf-picks button[aria-label='Lone Wolf']").click();
  ok(await wolfOn(P1.pg) === "Lone Wolf", "3: Sam picks Lone Wolf on hole 2, offline");
  await P2.pg.locator(".wolfbar .wolf-picks button[aria-label='Cy Bogey']").click();
  ok(await until(async () => (await srv(code)).wolf?.["2"] === "p3"), "3: meanwhile Bo, online, picks Cy; the round has it");
  await P1.L.goUp();
  ok(await until(async () => /Wolf partner on hole 2: Lone Wolf/.test(await barTxt(P1.pg)), 15000), `3: signal back: Sam is told his pick was not saved (${await barTxt(P1.pg)})`);
  ok(/Not saved: someone else changed it after you did, so the round kept theirs\./.test(await barTxt(P1.pg)), "3: with the reason in plain words");
  ok((await srv(code)).wolf?.["2"] === "p3" && await wolfOn(P2.pg) === "Cy Bogey", "3: the round and Bo's phone keep the newer pick (the older one used to overwrite it)");
  ok(await until(async () => await wolfOn(P1.pg) === "Cy Bogey") && await pill(P1.pg) === "Review 1", `3: Sam's phone now shows what the round holds, and is not LIVE while this waits for him (${await wolfOn(P1.pg)}, ${await pill(P1.pg)})`);
  await shot(P1.pg, "pickq_overtaken_notice_390");
  { const bar = P1.pg.locator('[data-testid="pickbar"]'); const b = await bar.locator("button").evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { t: e.textContent, h: r.height, w: r.width }; }));
    ok(b.length === 2 && b[0].t === "Try again" && b[1].t === "Dismiss" && b.every((x) => x.h >= 36 && x.w >= 44), `3: Try again and Dismiss are offered (${JSON.stringify(b)})`); }
  await P1.pg.locator('[data-testid="pickbar"] button', { hasText: "Try again" }).click();
  ok(await until(async () => (await srv(code)).wolf?.["2"] === "lone"), "3: Try again asks against the pick as it now stands: the round takes Lone Wolf");
  ok(await until(async () => await barTxt(P1.pg) === "" && await pill(P1.pg) === "LIVE" && await wolfOn(P2.pg) === "Lone Wolf", 8000), "3: the notice is gone, Sam is LIVE, and Bo's phone shows Lone Wolf");
  ok(P1.dialogs.length === 0 && P2.dialogs.length === 0 && P1.errs.length === 0 && P2.errs.length === 0, `3: no native dialog, no page error (${[...P1.dialogs, ...P2.dialogs, ...P1.errs, ...P2.errs].join(" | ")})`);

  // ================= 6. the phone cannot store a pick =================
  await gotoHole(P1.pg, 3);
  await P1.pg.evaluate(() => { IDBObjectStore.prototype.put = function () { throw new DOMException("quota", "QuotaExceededError"); }; });
  await P1.pg.locator(".wolfbar .wolf-picks button[aria-label='Lone Wolf']").click();
  ok(await until(async () => await P1.pg.locator('[data-testid="pick-store-error"]').count() === 1, 5000), "6: storage refuses the write: the golfer is told the pick was not kept");
  ok(/could not store your last pick/.test(await barTxt(P1.pg)) && await until(async () => await wolfOn(P1.pg) === "") && await pill(P1.pg) === "Save error", `6: it is not shown as selected, and the pill reads Save error (${await wolfOn(P1.pg)}, ${await pill(P1.pg)})`);
  await sleep(600); ok((await srv(code)).wolf?.["3"] == null, "6: and nothing was sent");
  await P1.pg.locator('[data-testid="pick-store-error"] button', { hasText: "Dismiss" }).click();
  ok(await until(async () => await P1.pg.locator('[data-testid="pick-store-error"]').count() === 0), "6: the notice can be dismissed");

  // ================= 7. actions that are not queued, with no connection =================
  await P2.L.goDown();
  ok(await until(async () => /^(···|Saved)/.test(await pill(P2.pg)), 6000), "7: Bo has no signal");
  await P2.pg.getByLabel("Group chat").click();
  const box = P2.pg.locator('input[placeholder="Message your group…"]'); await box.fill("On the tee in five");
  await box.press("Enter");
  ok(await until(async () => await P2.pg.locator('[data-testid="live-blocked"]').count() === 1, 4000), "7: sending a chat message offline: the phone says it was not sent");
  ok(/No connection\. Your message was not sent/.test(await P2.pg.locator('[data-testid="live-blocked"]').innerText()) && await box.inputValue() === "On the tee in five", `7: in plain words, and the text is still in the box (${await box.inputValue()})`);
  await shot(P2.pg, "pickq_no_connection_notice_390");
  await P2.L.goUp();
  ok(await until(async () => await P2.pg.locator('[data-testid="live-blocked"]').count() === 0, 12000), "7: the notice clears when the connection is back");
  await box.press("Enter");
  ok(await until(async () => ((await srv(code)).chat || []).some((m) => m.text === "On the tee in five")) && await until(async () => await box.inputValue() === ""), "7: sent again online, the message reaches the round and the box empties");
  ok(((await srv(code)).chat || []).filter((m) => m.text === "On the tee in five").length === 1, "7: once");
  ok(P2.dialogs.length === 0, `7: no native dialog (${P2.dialogs.join(" | ")})`);
  await P1.ctx.close(); await P2.ctx.close();
} catch (e) { FAIL++; console.log("  FAIL: aborted (1-3, 6-7):", String(e && e.stack || e).slice(0, 600)); }

try {
  // ================= 4. account switch, sign-out and sign-in between queueing and sending =================
  const r = await newRound(); const code = r.code;
  const acctA = await A.acct("Cy Bogey"), acctB = await A.acct("Guest Of Cy");
  const P = await phone(seat(r, "p3"), acctA); const pg = P.pg;
  await open(P, code, 3);
  ok(/Wolf this hole: Cy Bogey/.test(await wolfIs(pg)), "4: Cy, signed in, is the wolf on hole 3");
  await P.L.goDown();
  ok(await until(async () => /^(···|Saved)/.test(await pill(pg)), 6000), "4: no signal");
  await pg.locator(".wolfbar .wolf-picks button[aria-label='Lone Wolf']").click();
  await bbbPick(pg, 0, "Cy Bogey");
  ok(await wolfOn(pg) === "Lone Wolf" && await bbbOn(pg) === "Cy Bogey" && await until(async () => await pill(pg) === "Saved · 2 offline", 4000), `4: two picks are held on the phone under Cy's account (${await pill(pg)})`);
  ok(await pg.evaluate((c) => localStorage.getItem(`gs:picks:${c}`), code) === null, "4: nothing is kept under a key that names only the round");

  await setAcct(pg, acctB);                                   // someone else signs in on this phone, still offline
  ok(await until(async () => await wolfOn(pg) === "" && await bbbOn(pg) === "", 5000), `4: another account signs in: Cy's picks are no longer shown as this golfer's (${await wolfOn(pg)} / ${await bbbOn(pg)})`);
  ok(await until(async () => !/offline|Saving/.test(await pill(pg)), 4000), `4: and are not counted as this golfer's unsynced changes (${await pill(pg)})`);
  ok(await until(async () => /2 side-game picks made on this phone under a different sign-in or seat are kept/.test(await barTxt(pg)), 4000), `4: the phone says two picks are kept for the other sign-in (${await barTxt(pg)})`);
  ok(await pg.locator('[data-testid="pickbar"] button').count() === 0, "4: the other account is given no way to send or delete them");
  await shot(pg, "pickq_held_for_other_account_390");
  await P.L.goUp();
  ok(await until(async () => await pill(pg) === "LIVE", 15000), "4: signal back under the other account");
  // prove this socket IS sending for the new account, then that Cy's picks did not go with it
  await gotoHole(pg, 4); await pg.locator(".wolfbar .wolf-picks button[aria-label='Sam Golfer']").click();
  ok(await until(async () => (await srv(code)).wolf?.["4"] === "p1"), "4: the new account's own pick (hole 4) reaches the round");
  { const s = await srv(code); ok(s.wolf?.["3"] == null && s.bbb?.["3"] == null, `4: Cy's two picks were NOT sent under the other account (wolf ${JSON.stringify(s.wolf)} bbb ${JSON.stringify(s.bbb)})`); }

  // the app is reloaded under the other account: still held, still not sent. (A reload, not a new tab: the harness
  // signs its first account in again whenever a new tab opens.)
  await pg.reload({ waitUntil: "domcontentloaded" }); await toPlay(pg); await until(async () => await pill(pg) === "LIVE", 8000); await gotoHole(pg, 3);
  ok(await pg.evaluate(() => JSON.parse(localStorage.getItem("gs:account") || "null")?.id) === acctB.id, "4: (the reload kept the other account signed in)");
  ok(await wolfOn(pg) === "" && await until(async () => /2 side-game picks .* are kept/.test(await barTxt(pg)), 5000), `4: after reloading the app the picks are still held, not shown as selected (${await wolfOn(pg)} / "${await barTxt(pg)}")`);
  { const s = await srv(code); ok(s.wolf?.["3"] == null && s.bbb?.["3"] == null, "4: and still not sent"); }
  await setAcct(pg, null);                                    // sign out
  await sleep(300); await gotoHole(pg, 5); await pg.locator(".wolfbar .wolf-picks button[aria-label='Lone Wolf']").click();
  ok(await until(async () => (await srv(code)).wolf?.["5"] === "lone"), "4: signed out, a new pick (hole 5) reaches the round");
  { const s = await srv(code); ok(s.wolf?.["3"] == null && s.bbb?.["3"] == null, "4: Cy's picks were not sent while signed out either"); }

  await setAcct(pg, acctA);                                   // Cy signs back in
  ok(await until(async () => { const s = await srv(code); return s.wolf?.["3"] === "lone" && s.bbb?.["3"]?.bingo === "p3"; }, 15000), "4: Cy signs back in: both picks are delivered");
  await gotoHole(pg, 3);
  ok(await until(async () => await pill(pg) === "LIVE" && await barTxt(pg) === "" && await wolfOn(pg) === "Lone Wolf" && await bbbOn(pg) === "Cy Bogey", 8000), `4: nothing is left waiting and the picks show (${await pill(pg)}, "${await barTxt(pg)}")`);
  { const s = await srv(code); ok(s.wolf?.["4"] === "p1" && s.wolf?.["5"] === "lone", "4: the picks made under the other identities are unchanged"); }
  ok(P.dialogs.length === 0 && P.errs.length === 0, `4: no native dialog, no page error (${[...P.dialogs, ...P.errs].join(" | ")})`);
  await P.ctx.close();
} catch (e) { FAIL++; console.log("  FAIL: aborted (4):", String(e && e.stack || e).slice(0, 600)); }

try {
  // ================= 5. a golfer the host removed =================
  const r = await newRound(); const code = r.code;
  const P = await phone(seat(r, "p4")); const pg = P.pg;
  await open(P, code, 2);
  await P.L.goDown();
  ok(await until(async () => /^(···|Saved)/.test(await pill(pg)), 6000), "5: Di has no signal");
  await pg.locator(".wolfbar .wolf-picks button[aria-label='Lone Wolf']").click();
  ok(await wolfOn(pg) === "Lone Wolf" && await until(async () => await pill(pg) === "Saved · 1 offline", 4000), "5: Di's pick is held on the phone");
  { const ws = (await A.mf.dispatchFetch(`${A.base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; ws.accept(); ws.send(JSON.stringify({ type: "removePlayer", token: r.adminToken, id: "p4" }));
    ok(await until(async () => !(await srv(code)).players.some((p) => p.id === "p4")), "5: the host removes Di from the round"); ws.close(); }
  await P.L.goUp();
  ok(await until(async () => /Wolf partner on hole 2: Lone Wolf/.test(await barTxt(pg)) && /Not saved: you are no longer in this round\./.test(await barTxt(pg)), 15000), `5: signal back: Di is told the pick was not saved, and why (${await barTxt(pg)})`);
  ok((await srv(code)).wolf?.["2"] == null, "5: the round did not take it (it used to)");
  ok(await pg.locator('[data-testid="pick-refused"] button').count() === 1, "5: only Dismiss is offered (asking again cannot work)");
  await pg.locator('[data-testid="pick-refused"] button', { hasText: "Dismiss" }).click();
  ok(await until(async () => await barTxt(pg) === "", 5000), "5: dismissed: the notice is gone");
  await pg.reload({ waitUntil: "domcontentloaded" });
  ok(await until(async () => await pg.locator("nav.tabs button", { hasText: "Hole" }).count() === 1) && await barTxt(pg) === "", "5: and it does not come back after a reload");
  ok((await srv(code)).wolf?.["2"] == null && P.dialogs.length === 0, "5: nothing was sent afterwards; no native dialog");
  await P.ctx.close();
} catch (e) { FAIL++; console.log("  FAIL: aborted (5):", String(e && e.stack || e).slice(0, 600)); }

await browser.close(); await A.close();
console.log(`PICKQ side-game picks: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
