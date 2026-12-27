// PREM-COMPETE — premium experience gate for the competition surfaces of the running app: Leagues (list, create,
// season setup, overview, standings, schedule, week, roster, commissioner sheets), Ryder Cups (home, create, setup,
// hub, teams, match, final, invite), Tournaments (list, create, golfer entry, manage, pairings, leaderboard), Outing
// registration / QR / check-in pages, the spectator page and the public clubhouse board.
//
// Real backend (miniflare worker + built dist/, wsf_harness), realistic seeded data (long names, a 24-golfer league
// with three-digit scores, a 16-golfer Cup, a 40-golfer shotgun tournament), every state opened at 390x844,
// 844x390 (landscape), 820x1180 (tablet) and 1280x800 in Coastal and Apex (+ Apex low power at 390), public boards
// also at 1920x1080. iPhone safe-area insets are EMULATED (CDP Emulation.setSafeAreaInsetsOverride), so a control
// under the home indicator or the landscape notch is measured, not assumed.
//
// Every state must pass the shared premium rules (ux/premium_checks.mjs inPageAudit): no page-level horizontal
// overflow, no overlapping controls, no overlapping text, no clipped text, no ellipsis hiding a number, touch
// targets >= 44px, small text >= 4.5:1, no emoji, every popup has a visible 44px X named "Close", no dead-end
// screen, nothing tappable inside a safe-area inset, no console/page error, no native dialog, no production contact.
//
//   node ux/prem_compete_app_test.mjs                 the gate (no screenshots)
//   PC_SHOTS=<dir> node ux/prem_compete_app_test.mjs  also writes <state>__<combo>.png to <dir>
//   PC_ONLY=id1,id2  PC_COMBOS=390-coastal,...        narrow a run while working
// Port: PC_PORT (default 26311). Prints "N passed, M failed".
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { startApp, sleep, PARS, SI, NUMS } from "./wsf_harness.mjs";
import { blockProduction } from "./p12_netguard.mjs";
import { inPageAudit, isConsoleNoise } from "./premium_checks.mjs";
import { freePort } from "./free_port.mjs";

let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), PORT = await freePort(process.env.PC_PORT);
const SHOTDIR = process.env.PC_SHOTS || ""; if (SHOTDIR) mkdirSync(SHOTDIR, { recursive: true });
const ONLY = (process.env.PC_ONLY || "").split(",").filter(Boolean), ONLYC = (process.env.PC_COMBOS || "").split(",").filter(Boolean);
const A = await startApp(ROOT, PORT);
console.log("PREM-COMPETE premium gate: leagues, Ryder Cups, tournaments, registration, spectator and public boards (running app)");
const until = async (fn, ms = 8000) => { const t = Date.now(); let v; while (Date.now() - t < ms) { v = await fn(); if (v) return v; await sleep(60); } return v; };

// ---------------- seed: realistic, deliberately awkward data ----------------
const today = new Date().toISOString().slice(0, 10);
const addDays = (d, k) => new Date(Date.parse(d + "T12:00:00Z") + k * 86400000).toISOString().slice(0, 10);
const course = await A.bankCourse({ name: "Kestrel Ridge Golf & Country Club", where: "Madison, WI" });
const HOLES = course.holes;
const CCOURSE = { customCard: { reason: "test scorecard" }, id: course.id, name: course.name, where: course.where, teeName: "Blue", layout: "18", holeNums: NUMS, pars: PARS, si: SI, yards: HOLES.map((h) => h.yards), rating: 72.3, slope: 131 };
const NAMES = ["Alexandra Montgomery-Fitzgerald", "Christopher Vandenberghe-Okonkwo", "Bo Li", "Maximilian Featherstonehaugh", "Dee Park", "Guillermo Rodriguez-Santamaria", "Eve Lund", "Bartholomew Winterbottom III", "Siobhan O'Shaughnessy", "Cy Young", "Wolfgang Schwarzenegger-Braun", "Ann Able", "Konstantinos Papadimitriou", "Hal Ruiz", "Anneliese Throckmorton-Hale", "Gus Hill", "Oluwaseun Adebayo-Williams", "Fay Moss", "Jean-Baptiste Delacroix-Moreau", "Ivy Cho", "Sebastian Hollingsworth", "Jo Day", "Evangeline Rutherford-Blake", "Kit Wu"];
const SAM = await A.acct("Samantha Riverstone-Castellanos"), AMY = await A.acct("Amelia Day"), NEW = await A.acct("Jordan Ellis");

// ---- league: 24 golfers, 7 weeks (3 played with cards incl. three-digit scores, this week open, 3 to come)
const L = await A.post("/api/league/create", SAM, { name: "Kestrel Ridge Thursday Night Twilight League", tz: "UTC", creatorName: SAM.name });
const LH = { "x-league-admin": L.adminSecret, "x-league-client": "2" };
const ladm = (op, b) => A.post(`/api/league/${L.code}/admin`, SAM, { op, ...b }, LH);
const lstate = () => A.get(`/api/league/${L.code}/state`, SAM, LH);
const SID = (await ladm("season.save", { season: { name: `${today.slice(0, 4)} Thursday Twilight Season`, start: addDays(today, -40), end: addDays(today, 40), format: "net", points: [10, 8, 6, 5, 4, 3, 2, 1], participation: 1, dropWorst: 1, flightMode: "none", bands: [{ name: "A", max: null }], subsCount: true } })).seasons?.[0]?.id;
for (const [i, n] of NAMES.entries()) await ladm("member.save", { member: { name: n, hcp: (i * 7) % 36 } });
const lev = async (name, date) => (await ladm("event.save", { event: { seasonId: SID, date, holes: 18, name, course: CCOURSE } })).events.find((e) => e.name === name);
const LW = []; for (const [k, off] of [-21, -14, -7, 0, 7, 14, 21].entries()) LW.push(await lev(`Week ${k + 1}`, addDays(today, off)));
const amyJoin = await A.post(`/api/league/${L.code}/join`, AMY, { name: AMY.name, hcp: 12 });
async function rawScores(code, rows) {
  const ws = (await A.mf.dispatchFetch(`${A.base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; ws.accept(); await sleep(30);
  let n = 0; for (const [pid, f] of rows) for (const h of NUMS) { ws.send(JSON.stringify({ type: "score", playerId: pid, hole: h, strokes: f(h) })); n++; }
  await until(async () => { const d = await A.get(`/api/round/${code}`); const s = d.state || d; return Object.values(s.scores || {}).reduce((a, c) => a + Object.keys(c || {}).length, 0) >= n; });
  try { ws.close(); } catch { /* */ }
}
for (const [wk, ev] of LW.slice(0, 3).entries()) {
  for (let g = 0; g < 3; g++) {
    const four = NAMES.slice((g * 4 + wk * 2) % 20, (g * 4 + wk * 2) % 20 + 4);
    const r = await A.post("/api/round", null, { name: ev.name, courseName: course.name, customCard: { reason: "test scorecard" }, teeName: "Blue", players: four.map((n, i) => ({ id: "p" + i, name: n, hcp: (NAMES.indexOf(n) * 7) % 36 })), course: HOLES, formats: { net: true } });
    // p0 shoots a three-digit card (all double bogeys and worse), the rest scatter around par
    await rawScores(r.code, four.map((_, i) => ["p" + i, (h) => PARS[h - 1] + (i === 0 ? 2 + (h % 3 === 0 ? 1 : 0) : ((h + i + wk + g) % 4) - 1 + (i === 3 ? 1 : 0))]));
    const e = (await lstate()).events.find((x) => x.id === ev.id);
    await A.post(`/api/league/${L.code}/submit`, SAM, { roundCode: r.code, eventId: ev.id, ifRev: e.rev, override: ["date"], reason: "Card from that week", idem: `w${wk}g${g}` }, LH);
  }
  const e = (await lstate()).events.find((x) => x.id === ev.id);
  await ladm("result.confirm", { eventId: ev.id, all: true, ifRev: e.rev });
}
const L2 = await A.post("/api/league/create", SAM, { name: "Sunday Skins", tz: "UTC", creatorName: SAM.name }); // a league with no season yet (empty state)
ok(!!SID && LW.every(Boolean) && !!amyJoin.memberId && Object.keys((await lstate()).events.find((x) => x.id === LW[0].id)?.results || {}).length === 12, "seed: a 24-golfer league with three played weeks, this week and three to come");

// ---- Ryder Cups: one live (16 golfers, fourball + singles under way), one finalized
async function seedCup(name, finalize) {
  const c = await A.post("/api/cup/create", SAM, { name, method: "gross", teams: { A: { name: "Montgomery Highlanders", color: "#15392a" }, B: { name: "Rodriguez Buccaneers", color: "#9a2b2b" } }, course: { customCard: { reason: "test scorecard" }, name: course.name, where: course.where, catalogCourseId: course.id, holes: HOLES } });
  const K = await A.cupSock(c.code, c.adminToken); const cst = () => A.get(`/api/cup/${c.code}`);
  // the commissioner plays (roster entry tied to the account), plus 15 more golfers: 8 a side
  await K.ack({ type: "rosterAdd", players: [{ name: SAM.name, acctId: SAM.id, hcp: 11, team: "B" }, { name: AMY.name, acctId: AMY.id, hcp: 12, team: "A" }, ...NAMES.slice(0, 14).map((n, i) => ({ name: n, hcp: (i * 5) % 28, team: i % 2 ? "B" : "A" }))] });
  K.send({ type: "sessionAdd", name: "Friday Morning Four-Ball", format: "fourball" }); K.send({ type: "sessionAdd", name: "Sunday Singles", format: "singles" });
  let st = await until(async () => { const x = await cst(); return x.sessions?.length === 2 ? x : null; });
  const me = st.roster.find((p) => p.name === SAM.name), TA = st.roster.filter((p) => p.team === "A"), TB = st.roster.filter((p) => p.team === "B" && p.id !== me.id);
  const [S1, S2] = st.sessions;
  for (let i = 0; i < 3; i++) K.send({ type: "matchAdd", sessionId: S1.id, sideA: [TA[i * 2].id, TA[i * 2 + 1].id], sideB: [TB[i * 2].id, TB[i * 2 + 1].id] });
  K.send({ type: "matchAdd", sessionId: S2.id, sideA: [TA[0].id], sideB: [me.id] });
  for (let i = 1; i < 6; i++) K.send({ type: "matchAdd", sessionId: S2.id, sideA: [TA[i].id], sideB: [TB[i].id] });
  K.send({ type: "sessionStart", sessionId: S1.id }); K.send({ type: "sessionStart", sessionId: S2.id });
  st = await until(async () => { const x = await cst(); return x.matches?.length === 9 ? x : null; });
  for (const [mi, m] of st.matches.entries()) {
    const thru = finalize ? 18 : [18, 11, 6, 7, 18, 3, 0, 0, 0][mi] ?? 0; let last = null;
    for (let h = 0; h < thru; h++) { for (const p of m.sideA) K.send({ type: "score", matchId: m.id, slot: p, hole: h, value: PARS[h] - ((h + mi) % 5 === 0 ? 1 : 0) }); for (const p of m.sideB) last = K.ack({ type: "score", matchId: m.id, slot: p, hole: h, value: PARS[h] - ((h + mi) % 7 === 0 ? 1 : 0) }); }
    if (last) await last;
  }
  if (finalize) { K.send({ type: "cupFinalize", policy: "halve" }); await sleep(400); }
  K.send({ type: "inviteGet" }); const inv = (await K.waitFor((m) => m.type === "invite"))?.token; K.close();
  return { ...c, invite: inv, state: await A.get(`/api/cup/${c.code}`) };
}
const CUP = await seedCup("Kestrel Ridge Members' Invitational Ryder Cup", false), CUPF = await seedCup("Autumn Classic Cup", true);
ok(CUP.state.matches?.length === 9 && CUP.state.roster?.length === 16 && !!CUP.invite, `seed: a 16-golfer Cup with 9 matches (${CUP.state.matches?.length}/${CUP.state.roster?.length})`);

// ---- tournaments: a started 40-golfer shotgun with cards in (some three-digit), one still open for entries
const ORG = (await A.post("/api/org/create", SAM, { name: "Kestrel Ridge Golf & Country Club" })).orgId;
const tadm = (code) => (b) => A.post(`/api/org/${ORG}/tournament/${code}/admin`, SAM, b);
const mkT = async (cfg) => { const r = await A.post(`/api/org/${ORG}/tournament`, SAM, { cfg: { startsAt: Date.now() + 3600000, course: CCOURSE, checkin: "off", format: "gross", ...cfg }, lat: 43.07, lng: -89.4 }); await tadm(r.code)({ action: "publish" }); return r.code; };
const T1 = await mkT({ name: "Kestrel Ridge Men's Member-Guest Invitational Championship", start: "shotgun", groupSize: 4 });
const TG = []; for (const n of NAMES.slice(0, 8)) TG.push(await A.acct(n));
for (const g of [SAM, AMY, ...TG]) await A.post(`/api/tournament/${T1}/register`, g, { name: g.name, hcpIndex: 10 });
for (let i = 0; i < 30; i++) await tadm(T1)({ action: "addPlayer", name: NAMES[(i + 8) % 24] + (i >= 16 ? " Jr" : ""), hcpIndex: null, opId: "pc-" + i });
await tadm(T1)({ action: "drawGroups", order: "registration" }); const t1start = await tadm(T1)({ action: "start" });
for (const [i, g] of [SAM, AMY, ...TG].entries()) {
  const x = await A.post(`/api/tournament/${T1}/play`, g, {}); if (!x.code) continue;
  const v = await A.get(`/api/tournament/${T1}`, g); const sc = await A.scorer(x.code, v.me.pid, x.sk);
  const thru = i < 6 ? 18 : 18 - i; for (const h of NUMS.slice(0, thru)) await sc.score(v.me.pid, h, PARS[h - 1] + (i === 2 ? 2 : ((h + i) % 4) - 1)); // golfer 2: 108
  sc.close();
}
const T2 = await mkT({ name: "Spring Open" });
for (const g of [AMY, TG[0], TG[1]]) await A.post(`/api/tournament/${T2}/register`, g, { name: g.name, hcpIndex: 10 });
const T3 = await mkT({ name: "Nine & Dine" }); // published, nobody entered (empty field)
const SHARE = await A.post(`/api/org/${ORG}/tournament/${T1}/share`, SAM, { action: "create" });
const t1v = await A.get(`/api/tournament/${T1}`, SAM);
ok(t1start.ok === true && t1v.counts?.entered === 40 && !!SHARE.key, `seed: a started 40-golfer shotgun with a spectator link (${t1v.counts?.entered} ${t1start.error || ""})`);

// ---- outing with public registration (solo + teams), a check-in QR and the clubhouse display key
const OUT = await A.post(`/api/org/${ORG}/outing`, SAM, { name: "Kestrel Ridge Charity Member-Guest Scramble", courseName: course.name, customCard: { reason: "test scorecard" }, lat: 43.07, lng: -89.4, course: HOLES, players: [], formats: { gross: true }, handicapMode: "gross", teamMode: false });
const REG = await A.post(`/api/org/${ORG}/outing/${OUT.code}/registration`, SAM, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 40, collectEmail: "optional" } });
const REGPUB = (await A.get(`/api/outing/${OUT.code}/join-info`)).pub || REG.config?.pub || "none";
const TVKEY = (await A.post(`/api/org/${ORG}/tv-key`, SAM, {})).key;
ok(!!OUT.code && !!REG.regLinkId && !!TVKEY, "seed: an outing with a registration link and a clubhouse display key");

// ---------------- identities ----------------
const acc = (a) => ({ id: a.id, secret: a.secret, name: a.name, username: "u" + a.id.slice(0, 6) });
const IDS = {
  out: {},
  commish: { acct: acc(SAM), leagues: [{ code: L.code, name: L.name || "Kestrel Ridge Thursday Night Twilight League", memberId: "", adminSecret: L.adminSecret }, { code: L2.code, name: "Sunday Skins", memberId: "", adminSecret: L2.adminSecret }], cups: [{ code: CUP.code, name: CUP.state.name, ts: Date.now() }, { code: CUPF.code, name: CUPF.state.name, ts: Date.now() - 86400000 }], cupTok: { [CUP.code]: CUP.adminToken, [CUPF.code]: CUPF.adminToken } },
  member: { acct: acc(AMY), leagues: [{ code: L.code, name: "Kestrel Ridge Thursday Night Twilight League", memberId: amyJoin.memberId, memberToken: amyJoin.memberToken }], cups: [{ code: CUP.code, name: CUP.state.name, ts: Date.now() }] },
  new: { acct: acc(NEW) },
};

// ---------------- states ----------------
const S = []; const add = (id, who, hash, o = {}) => S.push({ id, who, hash, ...o });
const tab = (name) => async (p) => { await p.getByRole("tab", { name }).first().click(); };
// On a wide screen the league shows Standings and Schedule side by side under one "Season" tab.
const lgTab = (name, then) => async (p) => { const t = p.getByRole("tab", { name, exact: true }); await p.getByRole("tab", { name: "Overview", exact: true }).waitFor(); await (await t.count() ? t : p.getByRole("tab", { name: "Season", exact: true })).click(); if (then) await then(p); };
// Leagues
add("lg_list_out", "out", "#/leagues");
add("lg_list_new", "new", "#/leagues");
add("lg_list", "commish", "#/leagues");
add("lg_overview_commish", "commish", `#/leagues/${L.code}`, { ready: "[data-testid=lg9-overview]" });
add("lg_overview_member", "member", `#/leagues/${L.code}`, { ready: "[data-testid=lg9-overview]" });
add("lg_standings", "member", `#/leagues/${L.code}`, { act: lgTab("Standings"), big: true });
add("lg_schedule", "commish", `#/leagues/${L.code}`, { act: lgTab("Schedule") });
add("lg_roster", "commish", `#/leagues/${L.code}`, { act: lgTab("Roster") });
add("lg_week_played", "commish", `#/leagues/${L.code}`, { act: lgTab("Schedule", async (p) => { await p.locator(".lgx-ev", { hasText: "Week 1" }).first().click(); }), ready: "[data-testid=lg9-week]" });
add("lg_week_today_member", "member", `#/leagues/${L.code}`, { act: lgTab("Schedule", async (p) => { await p.locator(".lgx-ev", { hasText: "Week 4" }).first().click(); }), ready: "[data-testid=lg9-week]" });
add("lg_week_future", "member", `#/leagues/${L.code}`, { act: lgTab("Schedule", async (p) => { await p.locator(".lgx-ev", { hasText: "Week 6" }).first().click(); }), ready: "[data-testid=lg9-week]" });
add("lg_season_edit", "commish", `#/leagues/${L.code}`, { act: async (p) => { await p.getByRole("button", { name: "Edit season" }).click(); }, ready: "[role=dialog]" });
add("lg_add_week", "commish", `#/leagues/${L.code}`, { act: async (p) => { await p.getByRole("button", { name: "Add week" }).click(); }, ready: "[role=dialog]" });
add("lg_file_round", "commish", `#/leagues/${L.code}`, { act: async (p) => { await p.getByRole("button", { name: "File a round" }).click(); }, ready: "[role=dialog]" });
add("lg_invite", "commish", `#/leagues/${L.code}`, { act: async (p) => { await p.getByRole("button", { name: "Invite", exact: true }).click(); }, ready: "[role=dialog]" });
add("lg_member_edit", "commish", `#/leagues/${L.code}`, { act: lgTab("Roster", async (p) => { await p.getByText("Maximilian Featherstonehaugh").first().click(); }), ready: "[role=dialog]" });
add("lg_no_season", "commish", `#/leagues/${L2.code}`);
add("lg_new_season", "commish", `#/leagues/${L2.code}`, { act: async (p) => { await p.getByRole("button", { name: "Set up season" }).first().click(); }, ready: "[role=dialog]" });
add("lg_not_found", "member", "#/leagues/ZZZZZZ", { expect4xx: true });
// Ryder Cup
add("cup_home_out", "out", "#/cup");
add("cup_home", "commish", "#/cup");
add("cup_create_out", "out", "#/cup", { act: async (p) => { await p.getByRole("button", { name: "Create a new Cup" }).click(); }, ready: "[data-testid=cup-account-required]" });
add("cup_create", "commish", "#/cup", { act: async (p) => { await p.getByRole("button", { name: "Create a new Cup" }).click(); await p.locator("input.dash-pw").first().waitFor(); } });
add("cup_create_rules", "commish", "#/cup", { act: async (p) => { await p.getByRole("button", { name: "Create a new Cup" }).click(); await p.locator(".wsb-row", { hasText: "Match play" }).click(); }, ready: ".cup-method" });
add("cup_hub_commish", "commish", `#/cup/${CUP.code}`, { ready: ".cuph-next", big: true });
add("cup_hub_member", "member", `#/cup/${CUP.code}`, { big: true });
add("cup_teams", "commish", `#/cup/${CUP.code}`, { preReady: ".cuph-next", act: async (p) => { await p.getByRole("tab", { name: "Teams" }).click(); }, big: true });
add("cup_you", "commish", `#/cup/${CUP.code}`, { preReady: ".cuph-next", act: async (p) => { await p.getByRole("tab", { name: "You" }).click(); } });
add("cup_setup", "commish", `#/cup/${CUP.code}`, { preReady: ".cuph-next", act: async (p) => { await p.getByRole("button", { name: "Setup", exact: true }).click(); }, ready: ".cuc-head" });
add("cup_share", "commish", `#/cup/${CUP.code}`, { preReady: ".cuph-next", act: async (p) => { await p.getByRole("button", { name: /Share/i }).first().click(); }, ready: "[role=dialog]" });
add("cup_chat", "commish", `#/cup/${CUP.code}`, { preReady: ".cuph-next", act: async (p) => { await p.getByRole("button", { name: /Chat|Messages/i }).first().click(); } });
add("cup_match", "commish", `#/cup/${CUP.code}`, { preReady: ".cuph-next", act: async (p) => { await p.locator(".cuph-next").click(); } });
add("cup_final", "commish", `#/cup/${CUPF.code}`, { big: true, expect4xx: true }); // a finalized Cup answers 409 to the account re-link
add("cup_invite_out", "out", `#/cup/${CUP.code}?invite=${CUP.invite}`, { ready: "[data-testid=cup-join-account-required]" });
add("cup_invite_in", "new", `#/cup/${CUP.code}?invite=${CUP.invite}`, { expect4xx: true }); // not on the roster yet: the account lookup answers 404
add("cup_not_found", "out", "#/cup/ZZZZ", { expect4xx: true });
// Tournaments
add("tn_list_out", "out", "#/tournaments");
add("tn_list_new", "new", "#/tournaments");
add("tn_list", "commish", "#/tournaments", { ready: ".tn-hub" });
add("tn_new", "commish", `#/tournaments/new/${ORG}`, { ready: ".tn-setup" });
add("tn_new_options", "commish", `#/tournaments/new/${ORG}`, { preReady: ".tn-setup", act: async (p) => { await p.getByRole("button", { name: /More options/ }).click(); await p.getByRole("radio", { name: "Shotgun" }).click(); } });
add("tn_golfer_live", "member", `#/t/${T1}`, { ready: ".tn-me", big: true });
add("tn_board", "member", `#/t/${T1}`, { preReady: ".tn-me", act: tab(/Leaderboard/), big: true });
add("tn_teetimes", "member", `#/t/${T1}`, { preReady: ".tn-me", act: tab(/Tee times|Pairings|Groups/), big: true });
add("tn_manage_live", "commish", `#/t/${T1}?cm=${ORG}`, { preReady: ".tn-manage, .tn-me", act: tab(/Manage/), ready: ".tn-manage", big: true });
add("tn_manage_open", "commish", `#/t/${T2}?cm=${ORG}`, { preReady: ".tn-manage, .tn-me", act: tab(/Manage/), ready: ".tn-manage" });
add("tn_add_golfer", "commish", `#/t/${T2}?cm=${ORG}`, { preReady: ".tn-manage, .tn-me", act: async (p) => { await p.getByRole("tab", { name: /Manage/ }).click(); await p.getByRole("button", { name: "Add golfer" }).click(); }, ready: "[role=dialog]" });
add("tn_enter", "new", `#/t/${T2}`, { ready: ".tn-me" });
add("tn_empty_field", "commish", `#/t/${T3}?cm=${ORG}`, { preReady: ".tn-manage, .tn-me", act: tab(/Manage/), ready: ".tn-manage" });
add("tn_signed_out", "out", `#/t/${T2}`);
add("tn_not_found", "out", "#/t/ZZZZZZ", { expect4xx: true });
// Spectator + public boards
// A working spectator link is a read-only board by design (nothing to tap until the club maps the course); it is
// the only state exempt from the dead-end rule. Its revoked / invalid form is NOT exempt.
add("watch", "out", `#/watch/${ORG}/${SHARE.key}`, { big: true, tv: true, readOnly: true });
add("watch_bad", "out", `#/watch/${ORG}/badkey000`, { expect4xx: true });
add("clubtv", "out", `#/tv/${ORG}/${TVKEY}`, { tv: true });
add("clubtv_bad", "out", `#/tv/${ORG}/badkey000`, { expect4xx: true });
// Registration + QR
add("reg_join", "out", `#/join/${OUT.code}`);
add("reg_join_in", "member", `#/join/${OUT.code}`);
add("reg_signup", "out", `#/signup/${REG.regLinkId}`);
add("reg_signup_team", "out", `#/signup/${REG.regLinkId}`, { act: async (p) => { await p.getByRole("button", { name: /team|group/i }).first().click(); } });
add("reg_signup_bad", "out", "#/signup/nope", { expect4xx: true });
add("reg_join_bad", "out", "#/join/ZZZZ", { expect4xx: true });
add("reg_checkin", "out", `#/gci/${ORG}/${REGPUB}/1`, { expect4xx: true });
add("org_outing", "commish", "#/outing");
const STATES = S.filter((s) => !ONLY.length || ONLY.includes(s.id));

// ---------------- matrix ----------------
// [name, width, height, appearance, safe-area insets]. iPhone portrait: 34px home indicator. Landscape: 47px either
// side (notch / corner) + 21px home indicator. iPad: 20px home indicator. Desktop: none.
const PH = { top: 0, bottom: 34, left: 0, right: 0 }, LS = { top: 0, bottom: 21, left: 47, right: 47 }, TB = { top: 0, bottom: 20, left: 0, right: 0 };
const COMBOS = [
  ["390-coastal", 390, 844, "coastal", PH], ["390-apex", 390, 844, "apex", PH], ["390-lowpower", 390, 844, "lowpower", PH],
  ["land-coastal", 844, 390, "coastal", LS], ["820-coastal", 820, 1180, "coastal", TB], ["820-apex", 820, 1180, "apex", TB],
  ["1280-coastal", 1280, 800, "coastal", null], ["1280-apex", 1280, 800, "apex", null],
].filter((c) => !ONLYC.length || ONLYC.includes(c[0]));
const TV = [["1920-coastal", 1920, 1080, "coastal", null], ["1920-apex", 1920, 1080, "apex", null]].filter((c) => !ONLYC.length || ONLYC.includes(c[0]));

const browser = await chromium.launch();
const vis = (sel) => (s) => { const e = document.querySelector(s); if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
async function settle(pg, sel) {
  return pg.waitForFunction((s) => {
    if (document.getElementById("boot")) return false; if ((document.body.innerText || "").trim().length < 12) return false;
    const shown = (e) => { if (!e) return false; const r = e.getBoundingClientRect(); const c = getComputedStyle(e); return r.width > 0 && r.height > 0 && c.visibility !== "hidden"; };
    if (s) return [...document.querySelectorAll(s)].some(shown);
    for (const e of document.querySelectorAll("p,span,div,h1,h2,h3,em,small")) if (e.children.length === 0 && /^(Loading|Connecting|Fetching|Opening|Finding)\b/i.test((e.textContent || "").trim()) && shown(e)) return false;
    return true;
  }, sel || null, { timeout: 12000, polling: 100 }).then(() => true).catch(() => false);
}
const RULES = ["flow", "errors", "h-overflow", "overlap-interactive", "text-overlap", "clipped-text", "truncated-number", "tap-target", "low-contrast", "emoji", "popup-no-close", "dead-end", "safe-area"];
const tally = Object.fromEntries(RULES.map((r) => [r, 0])); const netTried = [];
async function auditOne(st, [cn, w, h, ap, safe]) {
  const id = IDS[st.who];
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: SHOTDIR && w < 1000 ? 2 : 1, hasTouch: w < 1000, colorScheme: "light" });
  const net = await blockProduction(ctx);
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|services\.arcgis|nominatim|\/api\/weather|\/api\/holemap/, (r) => r.abort());
  await ctx.addInitScript(([seed, apx]) => {
    if (sessionStorage.getItem("__pc")) return; sessionStorage.setItem("__pc", "1");
    try {
      localStorage.clear(); localStorage.setItem("gs:onboarded", "1");
      if (seed.acct) localStorage.setItem("gs:account", JSON.stringify(seed.acct));
      if (apx !== "coastal") localStorage.setItem("gs:appearance", apx);
      if (seed.leagues) localStorage.setItem("gs:leagues", JSON.stringify(seed.leagues));
      if (seed.cups) localStorage.setItem("gs:cups", JSON.stringify(seed.cups));
      for (const [c, t] of Object.entries(seed.cupTok || {})) localStorage.setItem("gs:cup:" + c + ":token", t);
    } catch { /* */ }
  }, [id, ap]);
  const pg = await ctx.newPage(); pg.setDefaultTimeout(7000);
  if (safe) { const cdp = await ctx.newCDPSession(pg); await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: safe }); }
  const errs = [], dialogs = [];
  pg.on("pageerror", (e) => errs.push("page: " + String(e.message || e).slice(0, 160)));
  pg.on("dialog", (d) => { dialogs.push(d.type() + ": " + d.message().slice(0, 60)); d.dismiss().catch(() => {}); });
  pg.on("console", (m) => { if (m.type() !== "error") return; const loc = m.location()?.url || ""; if (isConsoleNoise(m.text(), loc, st.expect4xx)) return; errs.push("console: " + m.text().slice(0, 120) + " @" + loc.replace(A.base, "").slice(0, 80)); });
  const tag = `${st.id} ${cn}`; const bad = (rule, msg) => { tally[rule]++; console.log(`  FAIL: ${tag} ${rule}: ${msg}`); };
  const found = Object.fromEntries(RULES.map((r) => [r, []]));
  try {
    await pg.goto(`${A.base}/${st.hash}`, { waitUntil: "domcontentloaded", timeout: 20000 });
    if (st.act) { await settle(pg, st.preReady || null); try { await st.act(pg); } catch (e) { found.flow.push("step: " + String(e.message || e).split("\n")[0].slice(0, 140)); } }
    if (!(await settle(pg, st.ready || null))) found.flow.push(`never settled${st.ready ? " on " + st.ready : ""}`);
    // entrance animations (frame reveal, sheet slide-up, celebration) have finished: the audit reads the resting screen
    // P15: and the loader has handed over. A screen whose code arrives late replaces the loader after the page first looked
    // settled, and its hand-off fade was then measured half way (reproduced by delaying it). Quiet = both, for 350 ms.
    await pg.waitForFunction(() => {
      const busy = document.documentElement.classList.contains("gsl-reveal") || !!document.querySelector("#root .gsl:not(.gsl-problem):not(.gsl-mapcover), #root .perf8-fb")
        || document.getAnimations().some((x) => x.playState === "running" && x.effect && Number.isFinite(x.effect.getComputedTiming().endTime));
      const now = performance.now(); if (busy || window.__pcQuiet == null) window.__pcQuiet = now; return !busy && now - window.__pcQuiet >= 350;
    }, null, { timeout: 6000, polling: 50 }).catch(() => {});
    const a = await pg.evaluate(inPageAudit, { safe });
    if (SHOTDIR) await pg.screenshot({ path: join(SHOTDIR, `${st.id}__${cn}.png`) }).catch(() => {});
    if (a.overflow) found["h-overflow"].push(`${a.overflow.scrollWidth} > ${a.overflow.width} ${a.overflow.culprits.join("; ")}`);
    for (const o of a.overlapI) found["overlap-interactive"].push(`${o.a} x ${o.b} ${o.w}x${o.h}`);
    for (const o of a.overlapT) found["text-overlap"].push(`${o.a} x ${o.b}`);
    for (const o of a.clipped) found["clipped-text"].push(`${o.sig} "${o.text}" ${o.axis}`);
    for (const o of a.truncated) if (o.num) found["truncated-number"].push(`${o.sig} "${o.text}"`);
    for (const o of a.small) found["tap-target"].push(`${o.sig} "${o.label}" ${o.w}x${o.h}`);
    for (const o of a.contrast) found["low-contrast"].push(`${o.sig} "${o.text}" ${o.ratio}:1 ${o.px}px`);
    for (const o of a.emoji) found.emoji.push(`${o.sig} "${o.text}"`);
    for (const o of a.noClose) found["popup-no-close"].push(`${o.sig} "${o.label}"`);
    for (const o of a.safeArea) found["safe-area"].push(`${o.sig} "${o.label}" under ${o.edge} [${o.box}]`);
    if (a.deadEnd && !st.readOnly) found["dead-end"].push(a.deadEnd.text);
    for (const e of errs) found.errors.push(e); for (const d of dialogs) found.errors.push("native " + d);
    for (const t of net.attempts()) netTried.push(t);
  } catch (e) { found.flow.push("harness: " + String(e.message || e).split("\n")[0].slice(0, 140)); }
  finally { await ctx.close().catch(() => {}); }
  // one assertion per (state x combo x rule): exact zero, never either-way
  for (const r of RULES) { if (found[r].length) { FAIL++; bad(r, [...new Set(found[r])].slice(0, 4).join(" | ")); } else PASS++; }
}
const jobs = []; for (const s of STATES) { for (const c of COMBOS) jobs.push([s, c]); if (s.tv) for (const c of TV) jobs.push([s, c]); }
let ji = 0; const t0 = Date.now(); const CONC = Number(process.env.PC_CONC || 4);
await Promise.all(Array.from({ length: CONC }, async () => { while (ji < jobs.length) { const [s, c] = jobs[ji++]; await auditOne(s, c); } }));
ok(netTried.length === 0, `production was never contacted (${netTried.slice(0, 3).join(", ")})`);
console.log(`matrix: ${STATES.length} states x ${COMBOS.length} combos (+${TV.length} at 1920 for public boards) = ${jobs.length} cells in ${Math.round((Date.now() - t0) / 1000)} s`);
console.log("defects by rule:", Object.entries(tally).filter(([, n]) => n).map(([k, n]) => `${k} ${n}`).join(" · ") || "none");
await browser.close(); await A.close();
console.log(`\nPREM-COMPETE premium gate: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
