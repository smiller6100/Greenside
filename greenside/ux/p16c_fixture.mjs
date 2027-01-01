// Package 16 B part 2 - one real course and every playing format, for the on-course tests and their pictures:
//   solo, group (four golfers, Nassau and Wolf), league round, tournament, outing (two groups), Ryder Cup (four-ball Nassau).
// The course geometry is real OpenStreetMap data stored in worker/fixtures/osm (never fetched), read by the real worker.
// `imagery: true` lets the browser load the satellite tiles (pictures only); a gate runs without any outside request.
import { readFileSync } from "node:fs"; import { join } from "node:path";
import { startApp, chromium, until } from "./gap4_harness.mjs"; import { freePort } from "./free_port.mjs";
export { chromium, until };
const J = (p) => JSON.parse(readFileSync(join(process.cwd(), p), "utf8"));
export const LAT = 43.4527, LNG = -79.7169, NAME = "Oakfield Golf Club";
const osm = J("worker/fixtures/osm/glen_abbey_ca.json");
export const BAG = [["d", "driver", "Driver", 245], ["w3", "wood", "3 wood", 222], ["h4", "hybrid", "4 hybrid", 198], ["i5", "iron", "5 iron", 184], ["i6", "iron", "6 iron", 172], ["i7", "iron", "7 iron", 160], ["i8", "iron", "8 iron", 147], ["i9", "iron", "9 iron", 134], ["pw", "wedge", "Pitching wedge", 120], ["sw", "wedge", "Sand wedge", 92]].map(([id, type, name, carry], order) => ({ id, type, name, carry, order, updatedAt: 1 }));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function onCourse({ dist = null, imagery = false } = {}) {
  const outbound = async (req) => { const u = new URL(req.url); return /overpass/.test(u.hostname) ? new Response(JSON.stringify({ elements: osm.elements }), { headers: { "content-type": "application/json" } }) : new Response("no network in test", { status: 599 }); };
  const app = await startApp(await freePort(), { dist, outbound }), { api, base } = app;
  const map = await api(`/api/holemap?lat=${LAT}&lng=${LNG}&holes=18&course=${encodeURIComponent(NAME)}&hv=1`);
  if (!map.available || (map.holes || []).length !== 18) throw new Error("fixture: the stored course did not map: " + JSON.stringify(map).slice(0, 200));
  const holes = [...map.holes].sort((a, b) => a.ref - b.ref);
  const course = holes.map((h, i) => ({ num: h.ref, par: h.par || 4, yards: Math.round(h.teeToGreenYds || 380), si: ((i * 7) % 18) + 1 }));
  const card = { courseName: NAME, lat: LAT, lng: LNG, teeName: "White", customCard: { reason: "test scorecard" }, course };
  const people = [["Sam Miller", "ocsam", 10], ["Alex Reed", "ocalex", 14], ["Bo Larsen", "ocbo", 4], ["Cy Moreau", "occy", 8]];
  const accts = []; for (const [n, u] of people) accts.push(await app.signup(u, n)); const SAM = accts[0];
  const four = people.map(([name, , hcp], i) => ({ id: "p" + (i + 1), name, hcp }));
  const socket = async (path) => { const mf = await fetch(base + "/").then(() => null); void mf; const { default: ws } = await import("/opt/npm-tools/node_modules/ws/index.js"); const s = new ws(base.replace("http", "ws") + path); await new Promise((r, x) => { s.once("open", r); s.once("error", x); }); return { send: (o) => s.send(JSON.stringify(o)), close: () => s.close() }; };
  const deltas = { p1: [0, 1, 0, -1, 1, 0, 0, 1, 0], p2: [1, 1, 0, 0, 1, 2, 0, 1, 1], p3: [0, 0, -1, 0, 0, 1, 0, 0, 0], p4: [1, 0, 0, 1, 0, 0, 1, 0, 1] };
  const seed = async (code, ids, upto, team) => { const s = await socket(`/api/round/${code}/connect`); await sleep(60); for (const id of ids) for (let i = 0; i < upto; i++) { s.send({ type: "score", playerId: id, hole: course[i].num, strokes: course[i].par + deltas[id][i % 9] }); if (id === "p1") { s.send({ type: "stat", playerId: id, hole: course[i].num, key: "putts", value: 2 }); if (course[i].par > 3) s.send({ type: "stat", playerId: id, hole: course[i].num, key: "fir", value: i % 3 !== 1 }); } } void team; await sleep(350); s.close(); };
  const round = async (body) => { const r = await api("/api/round", null, { ...card, name: "Saturday", ...body }); if (!r.code) throw new Error("fixture: round " + JSON.stringify(r).slice(0, 200)); return r; };
  const R = {};
  R.solo = await round({ players: four.slice(0, 1), formats: { net: true, gross: true } }); await seed(R.solo.code, ["p1"], 3);
  R.group = await round({ players: four, formats: { net: true, gross: true, skins: true }, games: { nassau: true, wolf: true }, teams: ["p1", "p2"], stakes: { nassau: 5 } }); await seed(R.group.code, ["p1", "p2", "p3", "p4"], 3);
  R.league = await round({ players: four.slice(0, 2), roundType: "league", name: "Thursday League", formats: { net: true } }); await seed(R.league.code, ["p1", "p2"], 3);
  R.outing = await round({ outing: true, teamMode: "best2", name: "Member Outing", players: four.map((p, i) => ({ ...p, group: i < 2 ? "1" : "2" })), formats: { net: true, gross: true } }); await seed(R.outing.code, ["p1", "p2", "p3", "p4"], 3);
  // tournament: a club, an event with the same card, four entrants, started
  const org = (await api("/api/org/create", SAM, { name: "Oakfield Golf Club" })).orgId;
  const code = (await api(`/api/org/${org}/tournament`, SAM, { cfg: { name: "Club Championship", startsAt: Date.now() + 7200e3, tz: "America/Toronto" } })).code;
  const adm = (b) => api(`/api/org/${org}/tournament/${code}/admin`, SAM, b);
  await adm({ action: "config", patch: { course: { customCard: { reason: "test scorecard" }, id: "oak1", name: NAME, where: "Test", teeName: "White", layout: "18", holeNums: course.map((h) => h.num), pars: course.map((h) => h.par), si: course.map((h) => h.si), yards: course.map((h) => h.yards), rating: 72, slope: 125, lat: LAT, lng: LNG }, capacity: 8, groupSize: 2 } });
  await adm({ action: "publish" }); for (let i = 0; i < 4; i++) await api(`/api/tournament/${code}/register`, accts[i], { name: people[i][0], hcpIndex: people[i][2] });
  await adm({ action: "drawGroups", order: "handicap" }); const st = await adm({ action: "start" }), seat = await api(`/api/tournament/${code}/play`, SAM, {});
  if (!st.ok || !seat.sk) throw new Error("fixture: tournament " + JSON.stringify([st, seat]).slice(0, 300)); R.tournament = { code, seat };
  // Ryder Cup: four-ball, Nassau points, Sam in a seat of his own account
  const cup = await api("/api/cup/create", accts[1], { name: "Lakeside Cup", method: "low", teams: { A: { name: "Team USA", color: "#b3261e" }, B: { name: "Europe", color: "#1e5fa8" } }, course: { customCard: { reason: "test scorecard" }, name: NAME, where: "", lat: LAT, lng: LNG, teeName: "White", holes: course } });
  const cs = await socket(`/api/cup/${cup.code}`), A = (o) => cs.send({ ...o, token: cup.adminToken }), state = () => api(`/api/cup/${cup.code}`);
  A({ type: "meta", statsOn: true, statEntryMode: "personal", scoring: "nassau" });
  A({ type: "rosterAdd", reqId: "seed", players: [{ name: "Sam Miller", acctId: SAM.id, hcp: 10, team: "A" }, { name: "Alex Reed", hcp: 14, team: "A" }, { name: "Bo Larsen", hcp: 4, team: "B" }, { name: "Cy Moreau", hcp: 8, team: "B" }, { name: "Dee Dalton", hcp: 6, team: "A" }, { name: "Eve Ellis", hcp: 9, team: "B" }] }); await sleep(300);
  let cu = await state(); const id = (f) => cu.roster.find((p) => p.name.startsWith(f)).id, ME = "acct_" + SAM.id;
  A({ type: "sessionAdd", name: "Day 1 Four-Ball", format: "fourball" }); await sleep(150); A({ type: "sessionAdd", name: "Sunday Singles", format: "singles" }); await sleep(200); cu = await state();
  A({ type: "matchAdd", sessionId: cu.sessions[0].id, sideA: [ME, id("Alex")], sideB: [id("Bo"), id("Cy")] }); A({ type: "matchAdd", sessionId: cu.sessions[1].id, sideA: [id("Dee")], sideB: [id("Eve")] }); await sleep(250); cu = await state();
  const m = cu.matches[0], keys = [ME, id("Alex"), id("Bo"), id("Cy")], m2 = cu.matches[1];
  for (let h = 0; h < 3; h++) keys.forEach((k, i) => A({ type: "score", matchId: m.id, slot: k, hole: h, value: course[h].par + deltas["p" + (i + 1)][h] }));
  for (let h = 0; h < 18; h++) { A({ type: "score", matchId: m2.id, slot: id("Dee"), hole: h, value: course[h].par }); A({ type: "score", matchId: m2.id, slot: id("Eve"), hole: h, value: course[h].par + (h % 3 ? 0 : 1) }); }
  await sleep(700); cs.close(); R.cup = { code: cup.code, matchId: m.id, adminToken: cup.adminToken };

  const browser = await chromium.launch();
  /** One golfer (Sam) on one device, on the playing screen of a format. */
  const open = async (kind, { w = 390, h = 844, mode = "coastal", hole = null, at = null, acc = 5, bag = BAG, wx = null, zoom = 1, inset = null, patchMap = null, go = true, viewer = false, init = null, storage = {}, scale = imagery ? 2 : 1 } = {}) => {
    const cupish = kind === "cup", rc = kind === "tournament" ? code : cupish ? cup.code : R[kind].code;
    const ctx = await app.newCtx(browser, w, h, { mode, acc: (cupish || kind === "tournament") && !viewer ? SAM : null, extra: { deviceScaleFactor: scale }, storage: { "gs:bag": JSON.stringify(bag), ...storage } });
    if (imagery) await ctx.unroute(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|services\.arcgis/);
    if (init) await ctx.addInitScript(init);
    if (at) { await ctx.grantPermissions(["geolocation"]); await ctx.setGeolocation({ latitude: at[0], longitude: at[1], accuracy: acc }); }
    await ctx.route(/\/api\/weather/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(wx ? { ok: true, kind: "observed", at: Date.now() - 12 * 60000, ...wx } : { ok: false }) }));
    await ctx.route(/\/api\/geocode/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ lat: LAT, lng: LNG }) })); // a tournament round looks its course up by name
    if (patchMap) await ctx.route(/\/api\/holemap/, async (r) => { const real = await r.fetch(); await r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(patchMap(await real.json())) }); });
    await ctx.addInitScript(([k, c, tok, s, b, sam, watch, ins]) => { try {
      if (ins) document.addEventListener("DOMContentLoaded", () => { for (const [n, v] of Object.entries(ins)) document.documentElement.style.setProperty(n, v); });
      if (sessionStorage.getItem("__oc")) return; sessionStorage.setItem("__oc", "1"); if (watch) { localStorage.setItem(`gs:claimed:${c}`, "1"); return; }
      if (k === "tournament") { localStorage.setItem(`gs:me:${c}`, s.pid); localStorage.setItem(`gs:sk:${c}:${s.pid}`, s.sk); localStorage.setItem(`gs:claimed:${c}`, "1"); }
      else if (k !== "cup") { localStorage.setItem(`gs:me:${c}`, "p1"); localStorage.setItem(`gs:claimed:${c}`, "1"); if (k !== "outing") { localStorage.setItem(`gs:creator:${c}`, "1"); localStorage.setItem(`gs:admin:${c}`, tok); } }
      if (sam) localStorage.setItem("gs:bag:" + sam.id, b);
    } catch { /* about:blank */ } }, [kind, rc, R[kind]?.adminToken || "", { pid: seat.pid, sk: seat.sk }, JSON.stringify(bag), SAM, viewer, inset]);
    const pg = await ctx.newPage(), errs = []; pg.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
    await pg.goto(`${base}/#/${cupish ? "cup" : "r"}/${rc}`, { waitUntil: "load" });
    if (cupish) { await pg.locator(".cuph").waitFor(); if (!viewer) await until(() => pg.evaluate((c) => !!localStorage.getItem("gs:cup:" + c + ":ptoken"), rc)); await sleep(300); await pg.locator(viewer ? ".cuph-matches .cx-match" : ".cuph-next").first().click(); }
    else if (go) { const b = pg.locator("nav.tabs button, .oc-nav button").filter({ hasText: /^(Play|Hole)$/ }); await b.first().waitFor(); await b.first().click(); }
    if (go) { await pg.locator(".glmap-top").waitFor({ timeout: 15000 }); await pg.waitForFunction(() => !document.querySelector(".glmap-framing"), null, { timeout: 25000 }); if (hole) await toHole(pg, hole); }
    if (zoom !== 1) await pg.evaluate((z) => { document.documentElement.style.zoom = String(z); }, zoom);
    return { ctx, pg, errs };
  };
  const toHole = async (pg, n) => { for (let i = 0; i < 20; i++) { const c = Number((await pg.locator(".gm-hn b").innerText()).trim()); if (c === n) return; await pg.locator(`.gm-navbtn[aria-label='${c < n ? "next" : "previous"} hole']`).click(); await sleep(60); } };
  /** satellite tiles in, nothing moving */
  const still = async (pg, ms = 15000) => { await pg.waitForFunction(() => { const m = document.querySelector(".glmap-canvas")?.__gsMap; return !m || (m.loaded() && !m.isMoving()); }, null, { timeout: ms }).catch(() => {}); await sleep(400); };
  const stop = async () => { await browser.close(); await app.stop(); };
  return { app, api, base, map, holes, course, R, accts, SAM, browser, open, toHole, still, stop, sleep };
}
/** Tracked shots of earlier rounds, for `storage` on a signed-out phone. `rows`: { club, name, d, side? } played one a hole, `per` a round, on real rounds. */
export function trackedShots(rows, per = 6, now = Date.now()) {
  const out = {}, src = {};
  for (let r = 0; r * per < rows.length; r++) {
    const code = "OLD" + (r + 1), holes = {};
    rows.slice(r * per, r * per + per).forEach((x, i) => { holes[i + 1] = [{ id: `sold${r}x${i}`, clubId: x.club, club: x.name, lat: 43.1 + r / 100, lng: -79.1, recordedAt: now - (30 - r) * 86400000 + i * 1000, fixTs: now - (30 - r) * 86400000 + i * 1000, dist: x.d, acc: 4, acc0: 4, from: "stood", lie: "tee", ...(x.side != null ? { aim: [43.2, -79.1], side: x.side } : {}) }]; });
    out[`gs:shots:${code}:guest`] = JSON.stringify(holes); src["r:" + code] = { e: "prod" };
  }
  out["gs:shotsrc"] = JSON.stringify(src); return out;
}
