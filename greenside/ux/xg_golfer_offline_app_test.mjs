// XG — poor-cellular journeys found by exploratory golfer QA, driven on the real running app (worker in miniflare +
// the built SPA; the harness blocks production on every context). The phone's link is controlled per context: HTTP
// offline, the live socket cut, its acknowledgements dropped, or the socket left open but carrying nothing.
//   1  FIRST VISIT, then no signal: a golfer who has opened the app exactly once (no reload) loses signal, the tab is
//      closed, and the round is reopened offline. It used to be a blank page (the page's own script was fetched before
//      the offline worker took control and was never cached).
//   2  Side-game picks with no signal: a wolf partner and the three Bingo Bango Bongo winners tapped offline look
//      selected, are counted in the sync pill, survive the tab being closed, and reach the round on reconnect. They
//      used to look saved, were never sent, and vanished at the next state from the server.
//   3  Lost acknowledgements: scores the round received but whose answers were lost stop showing "Saving..." without
//      a reload (the app asks again; the round answers a repeat as a duplicate). Exactly one value on the server.
//   4  A socket that looks open but carries nothing: the score still reaches the round within the watchdog window
//      (the app drops the dead socket and reconnects) instead of waiting for the system to notice.
//   node ux/xg_golfer_offline_app_test.mjs   (after npx vite build and the worker bundle; XG_ROOT for a comparison build)
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import { join } from "node:path";
import { startApp, sleep, PARS, SI } from "./wsf_harness.mjs";
import { evidenceDir, shotsOff } from "./evidence_dir.mjs";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.env.XG_ROOT || process.cwd(), PORT = await freePort(process.env.XG_PORT);
const A = await startApp(ROOT, PORT); const SHOTS = evidenceDir(process.cwd(), "p12", "accept");
const shot = async (pg, name) => { if (!shotsOff()) await pg.screenshot({ path: join(SHOTS, name + ".png"), fullPage: true }); };
console.log("XG golfer poor-cellular journeys (running app)");
const until = async (fn, ms = 10000) => { const t = Date.now(); let v; while (Date.now() - t < ms) { v = await fn().catch(() => null); if (v) return v; await sleep(100); } return v; };
const browser = await chromium.launch();

// One phone: a context whose link this test controls.
async function phone(seed) {
  const D = await A.ctxFor(browser, null, { w: 390 });           // blockProduction(ctx) is applied by the harness
  const L = { down: false, dropAcks: false, socks: new Set(), dropped: 0 };
  await D.ctx.routeWebSocket(new RegExp(`127\\.0\\.0\\.1:${PORT}`), (ws) => {
    if (L.down) { ws.close({ code: 1006 }); return; }
    const srv = ws.connectToServer(); const pair = { ws, srv, dead: false }; L.socks.add(pair);
    ws.onMessage((m) => { if (!L.down && !pair.dead) srv.send(m); });
    srv.onMessage((m) => { if (L.down || pair.dead) return; if (L.dropAcks && /"type":"(opAck|opConflict)"/.test(String(m))) { L.dropped++; return; } ws.send(m); });
    ws.onClose(() => { L.socks.delete(pair); try { srv.close(); } catch { /* */ } });
  });
  L.goDown = async () => { L.down = true; await D.ctx.setOffline(true); for (const p of [...L.socks]) { try { p.ws.close({ code: 1006 }); } catch { /* */ } try { p.srv.close(); } catch { /* */ } } L.socks.clear(); };
  L.goUp = async () => { L.down = false; await D.ctx.setOffline(false); };
  L.deaden = () => { for (const p of L.socks) p.dead = true; };   // open sockets stay open but carry nothing, either way
  await D.ctx.addInitScript((kv) => { if (sessionStorage.getItem("__xg")) return; sessionStorage.setItem("__xg", "1"); for (const [k, v] of Object.entries(kv)) if (localStorage.getItem(k) == null) localStorage.setItem(k, v); }, seed);
  return { ...D, L };
}
const card = PARS.map((par, i) => ({ num: i + 1, par, yards: par === 3 ? 170 : par === 5 ? 520 : 380, si: SI[i] }));
const players = [{ id: "p1", name: "Sam Golfer", hcp: 10 }, { id: "p2", name: "Bo Birdie", hcp: 4 }, { id: "p3", name: "Cy Bogey", hcp: 18 }, { id: "p4", name: "Di Double", hcp: 27 }];
const newRound = async () => { const r = await A.post("/api/round", null, { name: "Saturday", courseName: "Heron Point GC", customCard: { reason: "test scorecard" }, course: card, formats: { gross: true }, games: { wolf: true, bbb: true }, players }); return r; };
const seedFor = (r) => ({ [`gs:me:${r.code}`]: "p1", [`gs:claimed:${r.code}`]: "1", [`gs:creator:${r.code}`]: "1", [`gs:admin:${r.code}`]: r.adminToken });
// P16 B-2: a round that is in order says nothing (the LIVE label is gone). The header still records what the connection is
// doing; "live" there, with nothing drawn, is what LIVE used to say. Anything drawn is returned as the golfer reads it.
const pill = async (pg) => pg.evaluate(() => { const t = document.querySelector(".oc-head .topbar, .topbar"), l = document.querySelector(".oc-head .live"); return l ? l.innerText.replace(/\s+/g, " ").trim() : t?.dataset.sync === "live" ? "LIVE" : t ? "\u00b7\u00b7\u00b7" : ""; }).catch(() => "");
const holeNo = async (pg) => Number(((await pg.locator(".hnum:visible").first().innerText().catch(() => "")).match(/Hole (\d+)/) || [])[1]);
const toPlay = async (pg) => { await pg.locator("nav.tabs button", { hasText: "Hole" }).click(); await until(async () => await pg.locator(".pcard").count() === 4); if (await pg.locator("button.seg-btn:visible", { hasText: /^Hole$/ }).count()) await pg.locator("button.seg-btn:visible", { hasText: /^Hole$/ }).click(); };
const gotoHole = async (pg, h) => { for (let i = 0; i < 20; i++) { const c = await holeNo(pg); if (c === h) return true; await pg.getByLabel(c < h ? "Next hole" : "Previous hole").click(); await sleep(150); } return false; };
// P16 B-2: the trays above the score bar say short names and carry the full ones for a screen reader; Bingo Bango Bongo asks one point at a time.
const wolfOn = async (pg) => (await pg.locator(".wolfbar .wolf-picks button.on").evaluateAll((l) => l.map((b) => b.getAttribute("aria-label")))).join(",");
const wolfIs = (pg) => pg.locator(".wolfbar").getAttribute("aria-label");
const bbbOn = async (pg) => (await pg.locator(".bbb-keys button").evaluateAll((l) => l.map((b) => b.getAttribute("aria-label").split(": ").pop()).filter((x) => x !== "nobody yet"))).join(",");
const bbbPick = async (pg, i, name) => { const k = pg.locator(".bbb-keys button").nth(i); if ((await k.getAttribute("aria-expanded")) !== "true") await k.click(); await pg.locator(`.bbbbar .bbbrow button[aria-label="${name}"]`).click(); };

try {
  // ================= 1 + 2. first visit, then no signal; side-game picks made offline =================
  const r = await newRound(); const code = r.code; ok(r.s === 200 && !!code, `setup: a four-golfer round with Wolf and Bingo Bango Bongo (${code})`);
  const P = await phone(seedFor(r)); let pg = P.pg;
  await pg.goto(`${A.base}/#/r/${code}`, { waitUntil: "domcontentloaded" });      // the ONLY load of the app on this phone
  await toPlay(pg);
  ok(await holeNo(pg) === 1 && /Wolf this hole: Sam Golfer/.test(await wolfIs(pg)), "the round opens on hole 1; Sam is the wolf");
  await pg.locator(".wolfbar .wolf-picks button[aria-label='Bo Birdie']").click();
  ok(await until(async () => (await A.get(`/api/round/${code}`)).wolf?.["1"] === "p2"), "online: the wolf pick on hole 1 reaches the round");
  ok(await until(async () => await pill(pg) === "LIVE", 6000), `online, nothing waiting: the pill reads LIVE (${await pill(pg)})`);
  // the offline worker has now stored the files this page loaded, although it never controlled their requests
  const cached = await until(() => pg.evaluate(async () => { const names = [...document.querySelectorAll("script[src]")].map((s) => new URL(s.src).pathname).filter((p) => /^\/assets\//.test(p)); if (!names.length) return false; for (const n of names) if (!(await caches.match(n))) return false; return names.length; }), 15000);
  ok(!!cached, `first visit: the app's own script is in the offline cache without a second visit (${cached || "not cached"})`);

  await P.L.goDown();
  ok(await until(async () => /^(···|Saved)/.test(await pill(pg)), 5000), `no signal: the pill stops reading LIVE (${await pill(pg)})`);
  await gotoHole(pg, 2);
  ok(/Wolf this hole: Bo Birdie/.test(await wolfIs(pg)), "hole 2: Bo is the wolf");
  await pg.locator(".wolfbar .wolf-picks button[aria-label='Lone Wolf']").click();
  await bbbPick(pg, 0, "Sam Golfer"); await bbbPick(pg, 1, "Cy Bogey"); await bbbPick(pg, 2, "Di Double");
  ok(await wolfOn(pg) === "Lone Wolf" && await bbbOn(pg) === "Sam Golfer,Cy Bogey,Di Double", `offline: the four picks show as selected (${await wolfOn(pg)} / ${await bbbOn(pg)})`);
  ok(await until(async () => await pill(pg) === "Saved · 4 offline", 4000), `offline: the pill counts the four picks waiting ("${await pill(pg)}")`);
  await shot(pg, "explore_golfer_picks_offline_390");
  { const s = await A.get(`/api/round/${code}`); ok(s.wolf?.["2"] == null && s.bbb?.["2"] == null, "the round has not seen them yet (the phone really is offline)"); }

  // the tab is closed and the round reopened, still with no signal
  await pg.close(); pg = await P.ctx.newPage(); pg.setDefaultTimeout(10000);
  await pg.goto(`${A.base}/#/r/${code}`, { waitUntil: "domcontentloaded" }).catch(() => {});
  const reopened = await until(async () => await pg.locator("nav.tabs button", { hasText: "Hole" }).count() === 1, 8000);
  ok(!!reopened, "tab closed and reopened with no signal after a single visit: the round renders (it used to be a blank page)");
  await shot(pg, "explore_golfer_reopen_offline_390");
  if (reopened) {
    await toPlay(pg); await gotoHole(pg, 2);
    ok(await wolfOn(pg) === "Lone Wolf" && await bbbOn(pg) === "Sam Golfer,Cy Bogey,Di Double", `the offline picks are still shown after the reopen (${await wolfOn(pg)} / ${await bbbOn(pg)})`);
  } else ok(false, "the offline picks are still shown after the reopen (the round did not render)");
  await P.L.goUp();
  if (!reopened) { await pg.goto(`${A.base}/#/r/${code}`, { waitUntil: "domcontentloaded" }); await pg.reload({ waitUntil: "domcontentloaded" }); }
  const landed = await until(async () => { const s = await A.get(`/api/round/${code}`); return s.wolf?.["2"] === "lone" && s.bbb?.["2"]?.bingo === "p1" && s.bbb?.["2"]?.bango === "p3" && s.bbb?.["2"]?.bongo === "p4"; }, 15000);
  { const s = await A.get(`/api/round/${code}`); ok(!!landed, `signal back: the round has the hole-2 wolf pick and all three BBB winners (wolf ${JSON.stringify(s.wolf)} bbb ${JSON.stringify(s.bbb)})`);
    ok(s.wolf?.["1"] === "p2", "and the hole-1 pick made online is unchanged"); }
  ok(await until(async () => await pill(pg) === "LIVE", 8000), `nothing is left waiting: the pill reads LIVE (${await pill(pg)})`);
  ok(await until(async () => await pg.evaluate((c) => localStorage.getItem(`gs:picks:${c}`), code) === null, 5000), "the phone keeps no pick once the round shows it");
  // un-picking offline is kept too (a pick is a value, including "none")
  if (reopened) {
    await P.L.goDown(); await sleep(300);
    await pg.locator(".wolfbar .wolf-picks button[aria-label='Lone Wolf']").click();
    ok(await wolfOn(pg) === "", "offline: tapping the selected pick clears it on screen");
    await P.L.goUp();
    ok(await until(async () => (await A.get(`/api/round/${code}`)).wolf?.["2"] == null, 12000), "signal back: the round no longer has a wolf pick on hole 2");
  } else { ok(false, "offline: tapping the selected pick clears it on screen (the round did not render)"); ok(false, "signal back: the round no longer has a wolf pick on hole 2"); }
  ok(P.dialogs.length === 0, `no native dialog (${P.dialogs.join(" | ")})`);
  await P.ctx.close();
} catch (e) { FAIL++; console.log("  FAIL: aborted (1-2):", String(e && e.stack || e).slice(0, 500)); }

try {
  // ================= 3. lost acknowledgements =================
  const r = await newRound(); const code = r.code; const P = await phone(seedFor(r)); const pg = P.pg;
  await pg.goto(`${A.base}/#/r/${code}`, { waitUntil: "domcontentloaded" }); await toPlay(pg);
  P.L.dropAcks = true;
  const me = pg.locator(".pcard", { has: pg.locator(".pn", { hasText: "Sam Golfer" }) });
  await me.getByLabel("set score 5", { exact: true }).click();
  ok(await until(async () => (await A.get(`/api/round/${code}`)).scores?.p1?.["1"] === 5), "the round receives the score");
  ok(await until(async () => P.L.dropped >= 1, 4000) && await until(async () => /^Saving 1/.test(await pill(pg)), 4000), `its answer is lost: the phone still reads "Saving 1…" (${await pill(pg)})`);
  P.L.dropAcks = false;                                             // later answers get through; the lost one is never re-sent by the round
  ok(await until(async () => await pill(pg) === "LIVE", 20000), `without a reload the phone asks again and settles on LIVE (${await pill(pg)})`);
  { const s = await A.get(`/api/round/${code}`); ok(s.scores?.p1?.["1"] === 5 && Object.keys(s.scores?.p1 || {}).length === 1 && Number(s.cellMeta?.["score:p1:1"]?.rev) === 1, `the round holds the one score once (rev ${s.cellMeta?.["score:p1:1"]?.rev})`); }

  // ================= 4. a socket that looks open but carries nothing =================
  P.L.deaden();
  await me.getByLabel("set score 6", { exact: true }).click();
  await sleep(1500);
  ok((await A.get(`/api/round/${code}`)).scores?.p1?.["1"] === 5 && /^Saving/.test(await pill(pg)), `the dead socket carries nothing: the round still has 5 and the phone reads "${await pill(pg)}"`);
  const t0 = Date.now();
  ok(await until(async () => (await A.get(`/api/round/${code}`)).scores?.p1?.["1"] === 6, 30000), `the phone drops the dead socket and the score reaches the round (after ${Math.round((Date.now() - t0) / 1000)} s)`);
  ok(await until(async () => await pill(pg) === "LIVE", 8000), `and the phone settles on LIVE (${await pill(pg)})`);
  ok(P.dialogs.length === 0, `no native dialog (${P.dialogs.join(" | ")})`);
  await P.ctx.close();
} catch (e) { FAIL++; console.log("  FAIL: aborted (3-4):", String(e && e.stack || e).slice(0, 500)); }

await browser.close(); await A.close();
console.log(`XG golfer poor-cellular journeys: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
