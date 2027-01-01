// P13 (Workstream I) — the Smart Caddie in the RUNNING app: real worker, built SPA, a phone at 390 px.
//   A. everyday golf: plays-like and a club on the hole view, one tap to the reasons, the wind with its true source and age
//   B. the lie: read from the map; one tap changes it and the club; unmapped ground is not called rough
//   C. wind by hand, and back to the report; an outage or an old reading changes no number
//   D. an empty bag: one question, estimates that say so, and a distance the golfer types stops being an estimate
//   E. a carry over water: lays up, and names the bolder club only as a choice
//   F. a competition round: distances stay; no club, no plays-like, no reasons, and the menu says why
//   G. off and on again; accessible names, 44 px targets, nothing wider than the phone; dark appearance
// Run: npx vite build && (worker bundle) && node ux/p13_caddie_app_test.mjs
import { mkdirSync } from "node:fs"; import { join } from "node:path";
import { startApp, chromium, T } from "./gap4_harness.mjs"; import { evidenceDir } from "./evidence_dir.mjs"; import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) { PASS++; if (process.env.V) console.log("  ok:", m); } else { FAIL++; console.log("  FAIL:", m); } };
const SHOTS = evidenceDir(process.cwd(), "p13"); mkdirSync(SHOTS, { recursive: true }); const SHOT = process.env.SHOTS !== "0";
const LAT = 43.178, LNG = -88.145, Y = 111320 * 1.0936133, up = (n) => LAT + n / Y, side = (e) => LNG + e / (Y * Math.cos((LAT * Math.PI) / 180));
const box = (n, e, h, w) => [[up(n - h), side(e - w)], [up(n + h), side(e - w)], [up(n + h), side(e + w)], [up(n - h), side(e + w)]];
// hole 1: 400 yds due north, a fairway, a bunker, rough not mapped; hole 2: the same with water from 205 to 235 yds out
const hole = (ref, hz) => ({ ref, par: 4, tee: [up(0), LNG], greenC: [up(400), LNG], green: box(400, 0, 14, 12), line: [[up(0), LNG], [up(400), LNG]], fairways: [box(200, 0, 160, 18)], rough: [], tees: [box(0, 0, 6, 6)], hazards: [{ kind: "bunker", poly: box(250, 40, 8, 8) }, ...hz], teeToGreenYds: 400 });
const HM = { available: true, counts: { holes: 2 }, holes: [hole(1, []), hole(2, [{ kind: "water", poly: box(220, 0, 15, 40) }])] };
const course = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, yards: 400, si: i + 1 }));
const C = (id, type, name, carry, i) => ({ id, type, name, carry, order: i, updatedAt: 1 });
const BAG = [["d", "driver", "Driver", 230], ["w3", "wood", "3 wood", 210], ["h4", "hybrid", "4 hybrid", 188], ["i5", "iron", "5 iron", 175], ["i6", "iron", "6 iron", 165], ["i7", "iron", "7 iron", 155], ["i8", "iron", "8 iron", 143], ["i9", "iron", "9 iron", 131], ["pw", "wedge", "Pitching wedge", 118], ["sw", "wedge", "Sand wedge", 90]].map(([a, b, c, d], i) => C(a, b, c, d, i));
const app = await startApp(await freePort(process.env.P13CAD_PORT)), browser = await chromium.launch();
const mk = (x = {}) => app.api("/api/round", null, { name: "Saturday", courseName: "Practice GC", lat: LAT, lng: LNG, customCard: { reason: "test scorecard" }, players: [{ id: "p1", name: "Dana", hcp: 10 }], course, ...x });
const R = await mk(); ok(!!R.code, "setup: a round");
const flat = (s) => String(s || "").replace(/\s+/g, " ").trim(), text = async (l) => flat(await l.innerText({ timeout: 4000 }).catch(() => ""));
const NORTH = { ok: true, kind: "observed", tempF: 70, windMph: 12, windDir: 0, gustMph: null, station: "Waukesha County Airport", miles: 6 };
const seen = { wx: 0 };
async function view({ at = 245, e = 0, acc = 4, bag = BAG, wx = NORTH, age = 22, code = R, off = false, look = null, patch = null } = {}) {
  const ctx = await app.newCtx(browser, 390, 844, {}); await ctx.grantPermissions(["geolocation"]); await ctx.setGeolocation({ latitude: up(at), longitude: side(e), accuracy: acc });
  await ctx.route(/\/api\/holemap/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(HM) }));
  await ctx.route(/\/api\/weather/, (r) => { seen.wx++; return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(wx ? { ...wx, at: Date.now() - age * 60000 } : { ok: false }) }); });
  if (patch) await ctx.routeWebSocket(/\/api\/round\//, (ws) => { const s = ws.connectToServer(); ws.onMessage((m) => s.send(m)); s.onMessage((m) => { try { const j = JSON.parse(String(m)); if (j.state) Object.assign(j.state, patch); ws.send(JSON.stringify(j)); } catch { ws.send(m); } }); });
  await ctx.addInitScript(([c, tok, b, o, l]) => { if (!location.href.startsWith("http") || sessionStorage.getItem("__i")) return; sessionStorage.setItem("__i", "1"); localStorage.setItem(`gs:me:${c}`, "p1"); localStorage.setItem(`gs:creator:${c}`, "1"); localStorage.setItem(`gs:admin:${c}`, tok); localStorage.setItem(`gs:claimed:${c}`, "1"); if (b) localStorage.setItem("gs:bag", JSON.stringify(b)); if (o) localStorage.setItem("gs:clubrec", "off"); if (l) localStorage.setItem("gs:appearance", l); }, [code.code, code.adminToken, bag, off, look]);
  const pg = await ctx.newPage(); pg.setDefaultTimeout(8000); pg.on("pageerror", (x) => ok(false, "page error: " + String(x).slice(0, 160)));
  await pg.goto(`${app.base}/#/r/${code.code}`, { waitUntil: "load" }); await pg.locator("nav.tabs button", { hasText: "Hole" }).click(); await pg.locator(".glmap-top").waitFor({ timeout: 15000 });
  return { ctx, pg };
}
const menu = async (pg) => { await pg.locator(".glmap-gearbtn").click(); await pg.locator(".glmap-menu").waitFor(); };
const gps = async (pg) => { await menu(pg); await pg.locator(".glmap-menu button", { hasText: "Show my distance" }).click(); await pg.locator(".glmap-panel .dist-cap", { hasText: "From you" }).waitFor({ timeout: 8000 }).catch(() => {}); if (await pg.locator(".glmap-menu").count()) await pg.locator(".glmap-gearbtn").click(); };
const openIt = async (pg) => { await pg.locator(T("caddie-block")).click(); await pg.locator(T("caddie-sheet")).waitFor(); };
const shot = async (pg, n) => { if (SHOT) { await pg.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running" || a.effect?.getTiming().iterations === Infinity), null, { timeout: 2000 }).catch(() => {}); await pg.screenshot({ path: join(SHOTS, n + ".png") }); } };
const small = (pg) => pg.evaluate(() => [...document.querySelectorAll("[data-testid=caddie-sheet] button, [data-testid=caddie-sheet] a, [data-testid=caddie-block]")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.height < 43.5 || r.width < 43.5); }).map((e) => (e.getAttribute("aria-label") || e.textContent).trim()));
const wide = (pg) => pg.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1 || [...document.querySelectorAll("[data-testid=caddie-sheet] *")].some((e) => e.getBoundingClientRect().right > innerWidth + 1));
const club = (pg) => text(pg.locator(T("caddie-pick")));

console.log("A. everyday golf, 155 out, 12 mph into the golfer");
{ const { ctx, pg } = await view(); await gps(pg); await pg.locator(T("caddie-plays")).waitFor().catch(() => {});
  const c = await text(pg.locator(".glmap-panel .dist-row.hi b")), plays = await text(pg.locator(T("caddie-plays"))), nm = await text(pg.locator(T("caddie-club")));
  ok(Math.abs(Number(c) - 155) <= 2, `A: the plain distance is untouched (${c})`); ok(/^Plays 17[2-6]$/.test(plays) && nm === "5 iron", `A: plays like about 174 and it is a 5 iron, not the 155 club (${plays}, ${nm})`);
  await shot(pg, "caddie_hole_390"); await openIt(pg); const s = await text(pg.locator(T("caddie-sheet")));
  ok(/Wind: 12 mph into you/.test(s) && /Plays like 17\d/.test(s) && /Reading from Waukesha County Airport, 6 miles away, 2[23] min ago/.test(s), `A: the reasons, and the wind's own source, distance and age (${s.slice(0, 260)})`);
  ok(/Wind where you stand can differ/.test(s) && !/(accurate|exact|guarantee)/i.test(s), "A: the report is not presented as the wind on the hole");
  ok(!(await small(pg)).length && !(await wide(pg)), `G: every control is at least 44 px and fits the phone (${(await small(pg)).join(", ")})`); await shot(pg, "caddie_sheet_390");
  console.log("A2. the phone turned sideways, and a short map with larger text");
for (const [w, h, z] of [[844, 390, 1], [667, 375, 1], [320, 568, 1], [390, 844, 1.3]]) { const { ctx, pg } = await view(); await gps(pg); await pg.setViewportSize({ width: w, height: h }); if (z !== 1) await pg.evaluate((k) => { document.documentElement.style.zoom = String(k); }, z); await pg.waitForTimeout(700);
  const g = await pg.evaluate(() => { const b = (s) => { const e = document.querySelector(s); if (!e || !e.offsetHeight) return null; const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, h: r.height, w: r.width }; }; const hit = (p, q) => p && q && p.l < q.r - 1 && q.l < p.r - 1 && p.t < q.b - 1 && q.t < p.b - 1; const p = b(".glmap-panel");
    return { cad: b("[data-testid=caddie-block]"), over: [".glmap-dock", ".gsl-imgchip", ".glmap-top"].filter((s) => hit(p, b(s))) }; });
  ok(!g.over.length, `A2: ${w}x${h} x${z}: the distances cover nothing else (${g.over})`); ok(h === 568 || g.cad && g.cad.h >= 43.5 && /Plays 17/.test(await text(pg.locator(T("caddie-block")))) && /5 iron/.test(await text(pg.locator(T("caddie-block")))), `A2: ${w}x${h}: plays-like and the club are still there and tappable (${JSON.stringify(g.cad)})`);
  await shot(pg, `caddie_${w}x${h}`); if (g.cad) { await openIt(pg); ok(!(await wide(pg)), `A2: ${w}x${h} x${z}: the reasons open and fit`); } else console.log(`  note: ${w}x${h} x${z}: no room for the caddie`); await ctx.close(); }
console.log("B. the lie");
  ok(await pg.locator(".cad-lie button.on").innerText() === "Fairway" && await club(pg) === "5 iron", "B: the fairway is read from the map");
  await pg.locator(".cad-lie button", { hasText: "Rough" }).click(); const rough = await club(pg); ok(rough === "4 hybrid", `B: one tap says rough and the club changes (${rough})`);
  await pg.locator(".cad-lie button", { hasText: "Rough" }).click(); ok(await club(pg) === "5 iron", "B: tapping it again goes back to the map");
  console.log("C. wind by hand");
  await pg.locator(".cad-windrow button").click(); await pg.locator(".cad-dirs button", { hasText: "Helping" }).click();
  ok(/12 mph helping/.test(await text(pg.locator(T("caddie-wind")))) && /Set by you/.test(await text(pg.locator(T("caddie-wx-src")))) && ["8 iron", "7 iron"].includes(await club(pg)), `C: the golfer's own wind is used and labelled (${await club(pg)})`);
  for (let i = 0; i < 6; i++) await pg.locator('[aria-label="Less wind"]').click(); ok(await club(pg) === "7 iron" && await text(pg.locator(T("caddie-wind"))) === "Calm", `C: set to nothing it is calm and the 155 club (${await club(pg)})`); await shot(pg, "caddie_wind_390");
  await pg.getByRole("button", { name: "Use the report" }).click(); ok(await club(pg) === "5 iron", "C: and back to the report");
  await pg.keyboard.press("Escape"); await pg.locator(T("caddie-sheet")).waitFor({ state: "detached" }); ok(await pg.evaluate(() => !!document.activeElement?.closest("[data-testid=caddie-block]")), "G: closing returns the focus to the block");
  console.log("G. off and on");
  await openIt(pg); await pg.locator(T("caddie-off")).click(); await pg.locator(T("caddie-block")).waitFor({ state: "detached" }); ok((await text(pg.locator(".glmap-panel .dist-row.hi b"))) === c, "G: turned off, the distances stay"); 
  const before = seen.wx; await pg.reload(); await pg.locator("nav.tabs button", { hasText: "Hole" }).click(); await pg.locator(".glmap-top").waitFor(); await pg.waitForTimeout(700); ok(await pg.locator(T("caddie-block")).count() === 0 && seen.wx === before, `G: it stays off, and no weather is asked for (${seen.wx - before})`);
  await menu(pg); await pg.getByRole("button", { name: "Turn on Smart Caddie" }).click(); await pg.locator(T("caddie-block")).waitFor(); ok(true, "G: and on again from the tools menu"); await ctx.close(); }

console.log("B2/C2. unmapped ground, no weather, an old reading");
{ const a = await view({ e: 45, at: 100 }), b = await view({ wx: null }), c = await view({ age: 130 });
  await Promise.all([a, b, c].map((v) => gps(v.pg)));
  await openIt(a.pg); const t = await text(a.pg.locator(".cad-lie legend")); ok(await a.pg.locator(".cad-lie button.on").count() === 0 && !/rough/i.test(t), `B: off the mapped fairway it does not claim rough (${t})`);
  for (const [v, w] of [[b, "no report"], [c, "a reading over two hours old"]]) { ok(await text(v.pg.locator(T("caddie-club"))) === "7 iron" && await v.pg.locator(T("caddie-plays")).count() === 0, `C: with ${w} the number is not adjusted`); await openIt(v.pg); ok(/No wind report/.test(await text(v.pg.locator(T("caddie-wind")))), `C: with ${w} the sheet says there is none`); }
  await Promise.all([a, b, c].map((v) => v.ctx.close())); }

console.log("C2. a reading an hour old, and an estimate");
{ const [o, m] = [await view({ age: 60 }), await view({ wx: { ...NORTH, kind: "model", station: undefined, miles: undefined }, age: 20 })]; await Promise.all([gps(o.pg), gps(m.pg)]);
  ok(await text(o.pg.locator(T("caddie-club"))) === "7 iron" && await o.pg.locator(T("caddie-plays")).count() === 0, "C2: a reading an hour old changes no number"); await openIt(o.pg); const w = await text(o.pg.locator(".cad-wind"));
  ok(/Not used: 12 mph into you/.test(w) && /1 h \d min ago\. Too old for club advice/.test(w), `C2: it is shown with its age, and called unused (${w})`); ok(!(await small(o.pg)).length && !(await wide(o.pg)), "C2: its button is big enough and fits"); await shot(o.pg, "caddie_old_wind_390");
  await o.pg.locator(T("caddie-use-old")).click(); ok(/Plays like 17\d/.test(await text(o.pg.locator(T("caddie-sheet")))) && /Set by you/.test(await text(o.pg.locator(T("caddie-wx-src")))), "C2: one tap uses it, as the golfer's own wind");
  await openIt(m.pg); ok(/Plays like 17\d/.test(await text(m.pg.locator(T("caddie-sheet")))) && /^Estimate for this area this hour, not a reading$/.test(await text(m.pg.locator(T("caddie-wx-src")))), "C2: an estimate is used and never called a reading"); await o.ctx.close(); await m.ctx.close(); }

console.log("D. an empty bag");
{ const { ctx, pg } = await view({ bag: null }); await gps(pg); ok(await text(pg.locator(T("caddie-club"))) === "Set up clubs" && /Plays 17/.test(await text(pg.locator(T("caddie-plays")))), "D: with no clubs the plays-like distance still shows and one tap sets them up");
  await openIt(pg); await shot(pg, "caddie_setup_390"); for (let i = 0; i < 3; i++) await pg.locator('[aria-label="More"]').click(); await pg.locator(T("caddie-setup-go")).click(); await pg.locator(T("caddie-main")).waitFor();
  const s = await text(pg.locator(T("caddie-sheet"))); ok(/Estimate/.test(s) && /Some distances are estimates/.test(s), `D: one answer is enough, and the club says it is an estimate (${await club(pg)})`);
  await pg.keyboard.press("Escape"); await pg.goto(`${app.base}/#/bag`); await pg.locator(".bagrow").first().waitFor(); const seven = pg.locator(".bagrow", { hasText: "7 iron" }), eight = pg.locator(".bagrow", { hasText: "8 iron" });
  ok(/155/.test(await text(seven)) && !/est\./.test(await text(seven)) && /est\./.test(await text(eight)), `D: in My Bag the 7 iron is theirs and the rest are marked (${await text(eight)})`); await shot(pg, "caddie_bag_390");
  await eight.locator(".bagrow-edit").click(); const inp = pg.getByLabel(/carry/i).first(); await inp.fill("146"); await pg.getByRole("button", { name: /^Save/ }).first().click(); await pg.waitForFunction(() => !document.querySelector("[role=dialog]")).catch(() => {}); ok(/146/.test(await text(eight)) && !/est\./.test(await text(eight)), `D: a distance they type is no longer an estimate (${await text(eight)})`); await ctx.close(); }

console.log("E. water to carry (hole 2)");
{ const { ctx, pg } = await view({ at: 0, wx: { ...NORTH, windMph: 0, windDir: null } }); await pg.locator('.glmap-top button[aria-label*="ext"]').click(); await pg.waitForTimeout(400); await gps(pg); await openIt(pg); const s = await text(pg.locator(T("caddie-main"))), p = await club(pg);
  ok(/Lay up/.test(s) && /Short of the water at about 20[3-7]/.test(s) && !["Driver", "3 wood"].includes(p), `E: from the tee it stops short of water in driving range (${s})`); await shot(pg, "caddie_water_390"); await ctx.close(); }

console.log("F. competition rounds");
for (const [n, patch] of [["tournament", { tournament: { code: "TT1", name: "Club Open" } }], ["league", { lgStart: { code: "LG1" }, noClubAssist: undefined }], ["started as competitive", null]]) { const w0 = seen.wx; const { ctx, pg } = await view({ patch, code: patch ? R : await mk({ noClubAssist: true }) }); await gps(pg); await pg.waitForTimeout(500);
  ok(Math.abs(Number(await text(pg.locator(".glmap-panel .dist-row.hi b"))) - 155) <= 2 && await pg.locator(".glmap-panel .gp-dist .dist-row").count() === 3, `F: ${n}: front, center and back stay`); ok(await pg.locator(`${T("caddie-block")}, .gpcl-name, .gpcl-plays`).count() === 0 && seen.wx === w0, `F: ${n}: no club, no plays-like, no weather asked for`);
  await menu(pg); ok(/Club suggestions are off in this competition/.test(await text(pg.locator(T("advice-off")))) && await pg.getByRole("button", { name: /Smart Caddie/ }).count() === 0, `F: ${n}: the menu says why, and it cannot be switched on`); if (n === "tournament") await shot(pg, "caddie_competition_390"); await ctx.close(); }

console.log("G2. dark appearance"); { const { ctx, pg } = await view({ look: "apex" }); await gps(pg); await openIt(pg); await shot(pg, "caddie_sheet_dark_390"); ok(!(await wide(pg)), "G: dark: fits"); await ctx.close(); }
await browser.close(); await app.stop(); console.log(`P13 caddie app: ${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0);
