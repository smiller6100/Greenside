// T6 — tournaments, full worker (real worker/index.ts + Organization + GolfRound + UserProfile in workerd):
//   A. names: the organizer's setting on the event page and the round API (staff / entered golfer / code holder)
//   B. golfer concessions from the phone: own match only, confirmation, audit, undo window, committee override, off
//   C. four-ball (better-ball pairs) knockout: pairs, seeding, groups of four, scoring, losers out, champion pair;
//      a 20-golfer singles bracket (beyond the old 16 cap)
//   D. multi-round team event: official team snapshot per round, teams kept together, totals over the rounds
//   E. spectator: series standings on the watch page (masked), revocation, display privacy
//   F. live match data for the Round screen's totals card
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node worker/t6_tournament_test.mjs
import mfpkg from "miniflare";
const { Miniflare } = mfpkg;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost";
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "k", TEST_MODE: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const NS = await mf.getDurableObjectNamespace("GOLF_ROUND");
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
let ipn = 0; const fip = () => `192.0.2.${(++ipn) % 250 + 1}`;
const post = (p, a, b, h = {}) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip(), ...h }, body: JSON.stringify(b || {}) });
const get = (p, a, h = {}) => mf.dispatchFetch(`${base}${p}`, { headers: { ...auth(a), "cf-connecting-ip": fip(), ...h } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret, name: n }; };
async function member(org, A, role) { const m = await acct(role); const inv = await J(await post(`/api/org/${org}/invite`, A, { role })); await post(`/api/org/${org}/accept`, m, { code: inv.code }); return m; }
const doPost = async (code, path, body) => J(await NS.get(NS.idFromName(code)).fetch("https://do" + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}) }));
const rnd = (n = 10) => Math.random().toString(36).slice(2, 2 + n);
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
const NUMS = PARS.map((_, i) => i + 1);
const COURSE = { customCard: { reason: "test scorecard" }, id: "wan1", name: "Wanaki Golf Course", where: "Menomonee Falls, WI", teeName: "Blue", layout: "18", holeNums: NUMS, pars: PARS, si: SI, yards: PARS.map(() => 380), rating: 72.3, slope: 131 };
async function connect(code) {
  const res = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; const inbox = [];
  ws.accept(); ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  await sleep(20);
  const send = (o) => ws.send(JSON.stringify(o));
  const waitFor = async (pred, ms = 3000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const hit = inbox.find(pred); if (hit) return hit; await sleep(5); } return null; };
  return { ws, inbox, send, waitFor, close: () => { try { ws.close(); } catch { /* */ } } };
}
async function scorer(code, pid, sk) { const c = await connect(code); c.send({ type: "identify", pid, sk, rid: 1 }); await c.waitFor((m) => m.type === "identified"); return c; }
const opScore = (player, hole, value) => ({ opId: "op_" + rnd(12), kind: "score", player, hole, value, scorer: "dev", seq: 1, basis: 0 });
async function submit(c, op) { c.send({ type: "op", op }); const a = await c.waitFor((m) => (m.type === "opAck" || m.type === "opConflict") && m.opId === op.opId); const i = c.inbox.indexOf(a); if (i >= 0) c.inbox.splice(i, 1); return a; }
async function playCard(code, g, pid, values) {
  const x = await J(await post(`/api/tournament/${code}/play`, g, {}));
  const c = await scorer(x.code, pid, x.sk);
  let acks = 0;
  for (const h of NUMS) { const v = values(h); if (v == null) continue; const a = await submit(c, opScore(pid, h, v)); if (a?.type === "opAck") acks++; }
  c.close(); return { code: x.code, acks };
}

console.log("T6 tournaments: privacy, golfer concessions, four-ball knockout, multi-round teams, spectator series (full worker)");
const OWN = await acct("Sam Owner");
const org = (await J(await post("/api/org/create", OWN, { name: "Lakeside GC" }))).orgId;
const MGR = await member(org, OWN, "manager");
const VIEWER = await member(org, OWN, "viewer");
const names = ["Ava Reed", "Ben Cole", "Cal Diaz", "Dee Park", "Eve Lund", "Fay Moss", "Gus Hill", "Hal Ruiz"];
const G = []; for (const n of names) G.push(await acct(n));
const STRANGER = await acct("Sid Stranger");
const startsAt = Date.now() + 3600000;
const viewOf = async (code, a = MGR, h = {}) => J(await get(`/api/tournament/${code}`, a, h));
const mk = async (cfg) => { const r = await J(await post(`/api/org/${org}/tournament`, MGR, { cfg: { startsAt, course: COURSE, checkin: "off", ...cfg } })); await J(await post(`/api/org/${org}/tournament/${r.code}/admin`, MGR, { action: "publish" })); return r.code; };
const adm = (code) => async (b, a = MGR) => J(await post(`/api/org/${org}/tournament/${code}/admin`, a, b));
const nameSet = (v) => new Set([...(v.field || []).map((f) => f.name), ...(v.groups || []).flatMap((g) => g.players.map((p) => p.name)), ...(v.boards || []).flatMap((b) => b.rows.map((r) => r.name))]);

// ================================================================ A. names
const PV = await mk({ name: "Privacy Medal", format: "net", groupSize: 4 });
const admP = adm(PV);
const pp = {};
for (let i = 0; i < 8; i++) pp[i] = (await J(await post(`/api/tournament/${PV}/register`, G[i], { name: names[i], hcpIndex: 4 + i }))).pid;
const gtok = "f".repeat(64);
const guest = await J(await post(`/api/tournament/${PV}/register`, null, { name: "Gail Guest", hcpIndex: 18, guestToken: gtok, opId: "gg1" }));
const GH = { "x-tour-guest-pid": guest.pid, "x-tour-guest": gtok };
await admP({ action: "drawGroups", order: "registration" });
let v = await viewOf(PV);
const grpOf = Object.fromEntries(v.field.map((f) => [f.pid, f.group]));
ok(v.share.names === "consent" && nameSet(v).has("Ava Reed") && nameSet(v).has("Hal Ruiz"), "staff see every full name");
let anon = await viewOf(PV, null);
ok(anon.ok && !nameSet(anon).has("Ava Reed") && nameSet(anon).has("A.R.") && nameSet(anon).has("H.R."), "a code holder sees initials (default: names by consent)");
ok(anon.privacy?.you === "visitor" && !anon.roster && !anon.audit, "code holder: no roster, no history");
let mine = await viewOf(PV, G[1]);
const g1 = grpOf[pp[1]];
const mates = Object.keys(pp).filter((i) => grpOf[pp[i]] === g1).map((i) => names[i]);
const others = Object.keys(pp).filter((i) => grpOf[pp[i]] !== g1).map((i) => names[i]);
ok(mates.length >= 2 && mates.every((n) => nameSet(mine).has(n)), "an entered golfer sees their own group in full");
ok(others.length >= 1 && others.every((n) => !nameSet(mine).has(n)), "...and initials for golfers outside their group");
ok(mine.me.name === "Ben Cole", "...and their own name in full");
r0: {
  const r = await J(await post(`/api/tournament/${PV}/x/consent`, G[7], { on: true }));
  ok(r.ok, "Hal consents to show his name");
  anon = await viewOf(PV, null);
  ok(nameSet(anon).has("Hal Ruiz") && !nameSet(anon).has("Ava Reed"), "consent: Hal's full name appears for code holders, others stay initials");
}
await J(await post(`/api/org/${org}/tournament/${PV}/share`, MGR, { action: "settings", names: "initials" }));
anon = await viewOf(PV, null);
ok(!nameSet(anon).has("Hal Ruiz") && nameSet(anon).has("H.R."), "initials only: consent is not enough");
mine = await viewOf(PV, G[1]);
ok(mates.every((n) => nameSet(mine).has(n)), "initials only: playing partners still see each other's names");
await J(await post(`/api/org/${org}/tournament/${PV}/share`, MGR, { action: "settings", names: "full" }));
anon = await viewOf(PV, null);
ok(nameSet(anon).has("Ava Reed") && nameSet(anon).has("Gail Guest"), "full names: everyone named");
await J(await post(`/api/org/${org}/tournament/${PV}/share`, MGR, { action: "settings", names: "consent" }));
// round API (GET /api/round/CODE)
await admP({ action: "start" });
const roundNames = async (a, h = {}) => { const d = await J(await get(`/api/round/${PV}`, a, h)); return new Set((d.players || []).map((p) => p.name)); };
let rn = await roundNames(null);
ok(rn.has("A.R.") && !rn.has("Ava Reed") && rn.has("Hal Ruiz"), "round API, code holder: initials except the golfer who consented");
rn = await roundNames(STRANGER);
ok(!rn.has("Ava Reed"), "round API, a signed-in stranger: initials");
rn = await roundNames(VIEWER);
ok(rn.has("Ava Reed") && rn.has("Gail Guest"), "round API, club staff: full names");
rn = await roundNames(G[1]);
ok(mates.every((n) => rn.has(n)) && others.filter((n) => n !== "Hal Ruiz").every((n) => !rn.has(n)), "round API, entered golfer: own group in full, the rest masked");
rn = await roundNames(null, GH);
const gGroup = grpOf[guest.pid];
const gMates = Object.keys(pp).filter((i) => grpOf[pp[i]] === gGroup).map((i) => names[i]);
ok(rn.has("Gail Guest") && gMates.every((n) => rn.has(n)), "round API, guest entrant (device pass): own group in full");
rn = await roundNames(null, { "x-tour-guest-pid": guest.pid, "x-tour-guest": "0".repeat(64) });
ok(!rn.has("Gail Guest"), "round API, a forged guest pass: masked");
{ const d = await J(await get(`/api/round/${PV}`, null)); ok(d.tournament === true && Array.isArray(d.players) && d.scores, "round API keeps the round shape for code holders (names only change)"); }
// an everyday (non-tournament) round is served exactly as before
{ const cr = await J(await post(`/api/round`, null, { name: "Casual", players: [{ id: "p1", name: "Casey Jones", hcp: 10 }], course: PARS.map((p, i) => ({ num: i + 1, par: p, si: SI[i], yards: 300 })) }));
  const d = cr.code ? await J(await get(`/api/round/${cr.code}`, null)) : null;
  ok(!!d && (d.players || []).some((p) => p.name === "Casey Jones"), "an everyday round's state is unchanged (full names)"); }
// official boards are not corrupted by a masked read
for (let i = 0; i < 8; i++) await playCard(PV, G[i], pp[i], (h) => PARS[h - 1] + (i % 3 === 0 && h === 1 ? 1 : 0));
await admP({ action: "withdraw", pid: guest.pid, reason: "Left early" });
let fr = await admP({ action: "finalize", ncIncomplete: true });
ok(fr.ok, "privacy event finalized");
await viewOf(PV, null); await viewOf(PV, G[2]);
v = await viewOf(PV);
ok(v.official.boards[0].rows.some((x) => x.name === "Ava Reed"), "the stored official result keeps full names after masked reads");
anon = await viewOf(PV, null);
ok(anon.official.boards[0].rows.every((x) => x.name !== "Ava Reed"), "the official board is masked for code holders too");

// ================================================================ B. golfer concessions
const MP = await mk({ name: "Club Knockout", match: { seeding: "entry" } });
const admM = adm(MP);
const pm = {};
for (let i = 0; i < 4; i++) pm[i] = (await J(await post(`/api/tournament/${MP}/register`, G[i], { name: names[i], hcpIndex: 10 }))).pid;
await admM({ action: "seedBracket", mode: "entry" });
let r = await J(await post(`/api/tournament/${MP}/x/concede`, G[0], { confirm: true }));
ok(r.s === 409 && r.error === "round-closed", "no concession before the start");
await admM({ action: "start" });
v = await viewOf(MP);
const m1 = v.match.bracket.matches[0].find((m) => m.a === pm[0] || m.b === pm[0]);
const m2 = v.match.bracket.matches[0].find((m) => m.id !== m1.id);
const opp0 = m1.a === pm[0] ? m1.b : m1.a; const oppI = Object.values(pm).indexOf(opp0);
r = await J(await post(`/api/tournament/${MP}/x/concede`, STRANGER, { confirm: true }));
ok(r.s === 403 && r.error === "not-entered", "someone not in the event cannot concede");
r = await J(await post(`/api/tournament/${MP}/x/concede`, G[0], { matchId: m2.id, confirm: true }));
ok(r.s === 403 && r.error === "not-your-match", "a golfer cannot concede another match");
r = await J(await post(`/api/tournament/${MP}/x/concede`, G[0], {}));
ok(r.s === 400 && r.error === "confirm-required", "a concession needs an explicit confirmation");
r = await J(await post(`/api/tournament/${MP}/x/concede`, G[0], { matchId: m1.id, confirm: true }));
ok(r.ok && r.conceded && r.undoUntil > Date.now(), "the golfer concedes their own match from the phone");
v = await viewOf(MP);
let c1 = v.match.bracket.matches[0].find((m) => m.id === m1.id);
ok(c1.winner === opp0 && c1.label === "Conceded" && c1.decision.byGolfer === true, "the opponent wins by concession (marked as conceded by the golfer)");
ok(v.audit.some((a) => a.action === "golfer-conceded" && a.detail.pid === pm[0] && a.detail.match === m1.id), "the concession is in the event history");
r = await J(await post(`/api/tournament/${MP}/x/concede`, G[oppI], { undo: true }));
ok(r.s === 409 && r.error === "no-concession", "the winner cannot withdraw the loser's concession");
{ const mv = await viewOf(MP, G[0]); ok(mv.match.me.live?.concede?.pid === pm[0] && mv.match.me.won === false, "the conceding golfer sees their concession with its undo window"); }
r = await J(await post(`/api/tournament/${MP}/x/concede`, G[0], { undo: true }));
ok(r.ok && r.withdrawn, "the golfer withdraws the concession inside the window");
v = await viewOf(MP);
ok(!v.match.bracket.matches[0].find((m) => m.id === m1.id).winner && v.audit.some((a) => a.action === "concession-withdrawn"), "the match is live again; withdrawal audited");
await J(await post(`/api/tournament/${MP}/x/concede`, G[0], { confirm: true }));
// the window closes
{ const raw = await doPost(MP, "/tour/__test", { get: ["tour"] }); const t = raw.tour; t.decisions[m1.id].self.undoUntil = Date.now() - 1; await doPost(MP, "/tour/__test", { set: { tour: t } }); }
r = await J(await post(`/api/tournament/${MP}/x/concede`, G[0], { undo: true }));
ok(r.s === 409 && r.error === "undo-window-closed", "after the window only the committee can change it");
r = await admM({ action: "clearDecision", matchId: m1.id, reason: "Conceded by mistake; committee reinstated" });
ok(r.ok, "the committee overrides the golfer's concession");
v = await viewOf(MP);
ok(!v.match.bracket.matches[0].find((m) => m.id === m1.id).winner && v.audit.some((a) => a.action === "concession-overridden") && v.audit.some((a) => a.action === "match-decision-cleared"), "override recorded");
r = await admM({ action: "selfConcede", on: false });
ok(r.ok, "the organizer turns golfer concessions off");
r = await J(await post(`/api/tournament/${MP}/x/concede`, G[0], { confirm: true }));
ok(r.s === 403 && r.error === "concede-off", "golfer concessions refused while off");
await admM({ action: "selfConcede", on: true });
r = await admM({ action: "selfConcede", on: false }, VIEWER);
ok(r.s === 403, "a viewer cannot change the concession setting");
// decided on the cards: no concession
const m2a = Object.values(pm).indexOf(m2.a), m2b = Object.values(pm).indexOf(m2.b);
await playCard(MP, G[m2a], m2.a, (h) => (h <= 10 ? PARS[h - 1] - 1 : null));
await playCard(MP, G[m2b], m2.b, (h) => (h <= 10 ? PARS[h - 1] + 1 : null));
r = await J(await post(`/api/tournament/${MP}/x/concede`, G[m2b], { confirm: true }));
ok(r.s === 409 && r.error === "already-decided", "a match already won on the cards cannot be conceded");
// F. live match data for the Round screen
{ const mv = await viewOf(MP, G[0]); const L = mv.match.me.live;
  ok(L && L.sides.A.length === 1 && L.sides.B.length === 1 && [...L.sides.A, ...L.sides.B].includes(pm[0]) && L.roundCode === MP && typeof L.ch[pm[0]] === "number", "the golfer's view carries the live match sides, handicaps and round code");
  ok(mv.match.rule.allowance === 100 && mv.match.rule.method === "low" && mv.match.rule.kind === "singles" && mv.match.rule.selfConcede === true, "rule: singles 100% (WHS), golfer concessions on"); }

// ================================================================ C. four-ball (better-ball pairs) knockout
const FB = await mk({ name: "Better-Ball Knockout", match: { kind: "fourball", seeding: "handicap" }, groupSize: 4 });
const admF = adm(FB);
const pf = {};
const IDX = [2, 4, 6, 8, 10, 12, 14, 16];
for (let i = 0; i < 8; i++) pf[i] = (await J(await post(`/api/tournament/${FB}/register`, G[i], { name: names[i], hcpIndex: IDX[i] }))).pid;
v = await viewOf(FB);
ok(v.cfg.match.kind === "fourball" && v.cfg.match.allowance === 90, "four-ball match play: WHS 90% recommended");
r = await admF({ action: "seedBracket" });
ok(r.s === 409 && r.error === "pairs-required", "pairs must be formed before seeding");
r = await admF({ action: "pairTeams", mode: "balanced" });
ok(r.ok && r.pairs === 4, "four pairs formed (balanced: low with high)");
v = await viewOf(FB);
ok(v.audit.some((a) => a.action === "pairs-formed" && a.detail.pairs.includes("Ava Reed / Hal Ruiz")), "pairs audited: Ava with Hal (lowest with highest)");
// manual pairs
r = await admF({ action: "pairTeams", mode: "manual", pairs: [[pf[0], pf[1]], [pf[2], pf[3]], [pf[4], pf[5]], [pf[6], pf[7]]] });
ok(r.ok, "committee sets the pairs");
r = await admF({ action: "seedBracket", mode: "handicap" });
ok(r.ok && r.seeds === 4 && r.rounds === 2, "four pairs seeded: semi-finals and a final");
v = await viewOf(FB);
ok(v.groups.length === 2 && v.groups.every((g) => g.players.length === 4), "each first-round match is one group of four");
ok(Object.values(v.match.names).includes("Reed / Cole"), "pairs are named by surnames");
const sfm = v.match.bracket.matches[0];
const sideA = sfm[0].a, sideB = sfm[0].b; // seed 1 v seed 4 : P1 (Reed/Cole) v P4 (Hill/Ruiz)
await admF({ action: "addPlayer", name: "Late Lou", hcpIndex: 20, opId: "lou1" });
r = await admF({ action: "start" });
ok(r.s === 409 && r.error === "bracket-stale", "a new entry makes the pairs bracket stale");
v = await viewOf(FB);
await admF({ action: "remove", pid: v.field.find((f) => f.name === "Late Lou").pid });
r = await admF({ action: "start" });
ok(r.ok, "four-ball knockout started");
// golfer view: my pair
{ const mv = await viewOf(FB, G[1]); ok(mv.match.mySide && mv.match.me.live.sides.A.length === 2 && mv.match.me.live.sides.B.length === 2 && mv.match.me.opponent, "a golfer sees their pair's match (two v two)"); }
// semi 1: pair A — only ONE partner needs a good score (better ball); B both par
v = await viewOf(FB);
const m0 = v.match.bracket.matches[0][0], m1b = v.match.bracket.matches[0][1];
const side = (id) => v.audit && Object.entries(pf).filter(([, pid]) => v.match.bracket && true).length && id;
void side;
const pidsOf = async (code, id) => { const t = (await doPost(code, "/tour/__test", { get: ["tour"] })).tour; return t.pairs[id]; };
const A0 = await pidsOf(FB, m0.a), B0 = await pidsOf(FB, m0.b);
const gi = (pid) => Object.values(pf).indexOf(pid);
await playCard(FB, G[gi(A0[0])], A0[0], (h) => (h <= 12 ? PARS[h - 1] - 2 : null)); // eagles: the better ball wins each hole
await playCard(FB, G[gi(A0[1])], A0[1], (h) => (h <= 12 ? PARS[h - 1] + 3 : null));
await playCard(FB, G[gi(B0[0])], B0[0], (h) => (h <= 12 ? PARS[h - 1] : null));
await playCard(FB, G[gi(B0[1])], B0[1], (h) => (h <= 12 ? PARS[h - 1] : null));
v = await viewOf(FB);
let c0 = v.match.bracket.matches[0][0];
ok(c0.winner === m0.a && /&/.test(c0.label), `better ball decided on the cards (${c0.label}) by the better score of the pair`);
// golfer concession in four-ball: one partner concedes for the pair
const A1 = await pidsOf(FB, m1b.a);
r = await J(await post(`/api/tournament/${FB}/x/concede`, G[gi(A1[1])], { confirm: true }));
ok(r.ok, "a partner concedes the pair's match");
v = await viewOf(FB);
ok(v.match.bracket.matches[0][1].winner === m1b.b, "the other pair goes through");
r = await admF({ action: "completeRound" });
ok(r.ok, "four-ball semi-finals complete");
v = await viewOf(FB);
const out = v.roster.filter((e) => e.cut?.made === false).map((e) => e.pid).sort();
ok(out.length === 4 && [...B0, ...A1].sort().join() === out.join(), "both golfers of each losing pair are out");
r = await admF({ action: "startRound" });
ok(r.ok && r.round === 2, "four-ball final started");
v = await viewOf(FB);
ok(v.groups.length === 1 && v.groups[0].players.length === 4, "the final is one group of four");
const fin = v.match.bracket.matches[1][0];
r = await admF({ action: "decideMatch", matchId: fin.id, how: "concession", pid: fin.b });
r = await admF({ action: "finalize" });
ok(r.ok, "four-ball knockout finalized");
v = await viewOf(FB);
ok(v.match.bracket.champion === fin.a && v.audit.some((a) => a.action === "finalized" && a.detail.champion === v.match.names[fin.a]), "champion pair official");
{ const cv = await viewOf(FB, G[gi(A0[1])]); ok(cv.match.me.progress === "Champion", "each partner of the winning pair is Champion"); }
// 20 golfers in one singles bracket (the old cap was 16)
const BIG = await mk({ name: "Big Draw", match: { seeding: "handicap" } });
const admB = adm(BIG);
for (let i = 0; i < 20; i++) await admB({ action: "addPlayer", name: `Golfer ${String.fromCharCode(65 + i)}${String.fromCharCode(65 + i)}`, hcpIndex: i, opId: "b" + i });
r = await admB({ action: "seedBracket" });
ok(r.ok && r.seeds === 20 && r.rounds === 5, "a 20-golfer bracket seeds into a 32-draw (five rounds)");
v = await viewOf(BIG);
ok(v.cfg.rounds === 5 && v.rounds.length === 5 && v.match.bracket.names.join() === "Round 1,Round 2,Quarter-finals,Semi-finals,Final", "five bracket rounds");
ok(v.match.bracket.matches[0].filter((m) => m.bye).length === 12, "12 byes to the top seeds");
for (let i = 20; i < 33; i++) await admB({ action: "addPlayer", name: `Extra ${i}`, hcpIndex: 10, opId: "x" + i });
r = await admB({ action: "seedBracket" });
ok(r.s === 409 && r.error === "bracket-too-large" && r.max === 32, "33 golfers: over the 32 cap");

// ================================================================ D. multi-round team event
const TM = await mk({ name: "Two-Day Better Ball", team: { kind: "fourball" }, format: "gross", groupSize: 4, rounds: 2 });
const admT = adm(TM);
v = await viewOf(TM);
ok(v.cfg.team.kind === "fourball" && v.cfg.rounds === 2 && v.rounds.length === 2, "a two-round team event");
const pt = {};
for (let i = 0; i < 8; i++) pt[i] = (await J(await post(`/api/tournament/${TM}/register`, G[i], { name: names[i], hcpIndex: 10 }))).pid;
await admT({ action: "drawGroups", order: "registration" });
r = await admT({ action: "start" });
ok(r.ok, "team event started");
v = await viewOf(TM);
const teams1 = v.team.teams.map((t) => t.pids.slice().sort().join());
ok(v.team.teams.length === 4 && v.team.multi === true && v.team.fixed === false, "four teams from the round-1 pairings (not fixed yet)");
// round 1: team 0 (first two golfers of group 1) shoots one under on the better ball
const teamOf = (pid) => v.team.teams.find((t) => t.pids.includes(pid));
for (let i = 0; i < 8; i++) await playCard(TM, G[i], pt[i], (h) => PARS[h - 1] + (i === 0 && h === 2 ? -1 : 0) + (i >= 4 && h === 3 ? 1 : 0));
r = await admT({ action: "completeRound" });
ok(r.ok, "round 1 complete");
v = await viewOf(TM);
const r1 = v.team.rounds.find((x) => x.n === 1);
ok(r1.official === true && r1.boards[0].rows.length === 4, "round 1's team result is an official snapshot");
ok(v.team.fixed === true && v.audit.some((a) => a.action === "team-round-official" && a.detail.round === 1), "teams fixed after round 1; snapshot audited");
const lead1 = r1.boards[0].rows[0];
ok(lead1.pids.includes(pt[0]) && lead1.toPar === -1, "round 1 leader: Ava's team at -1 (better ball)");
r = await admT({ action: "startRound" });
ok(r.ok && r.round === 2, "round 2 started");
v = await viewOf(TM);
const together = v.team.teams.every((t) => { const gs = new Set(t.pids.map((p) => v.groups.find((g) => g.players.some((q) => q.pid === p))?.group)); return gs.size === 1; });
ok(together && v.team.teams.map((t) => t.pids.slice().sort().join()).sort().join("|") === teams1.slice().sort().join("|"), "round 2 pairings keep every team together (same teams)");
const leadGroup = v.groups.find((g) => g.players.some((q) => q.pid === pt[0])).group;
ok(leadGroup === String(v.groups.length), "leaders out last");
for (let i = 0; i < 8; i++) await playCard(TM, G[i], pt[i], (h) => PARS[h - 1] + (i === 4 && h === 5 ? -2 : 0));
v = await viewOf(TM);
const tot = v.team.boards[0].rows;
const tA = tot.find((x) => x.pids.includes(pt[0])), tE = tot.find((x) => x.pids.includes(pt[4]));
ok(tA.toPar === -1 && tE.toPar === -1 && tA.posLabel === "T1" && tE.posLabel === "T1", "event standings add the rounds: two teams tied at -1");
ok(v.team.rounds.find((x) => x.n === 2).official === false, "round 2 is live (not yet official)");
r = await admT({ action: "finalize" });
ok(r.ok && r.status === "finalized", "team event finalized");
v = await viewOf(TM);
ok(v.team.official && v.team.boards[0].rows.find((x) => x.pids.includes(pt[0])).toPar === -1 && v.team.rounds.every((x) => x.official), "official team standings with both rounds official");
{ const raw = (await doPost(TM, "/tour/__test", { get: ["tour"] })).tour; ok(raw.official.teams && raw.official.teams.rounds.length === 2 && raw.teamSnaps["1"], "the official record stores the team standings and each round's snapshot"); }

// ================================================================ E. spectator: series, revocation, display privacy
const series = "Winter Series";
const s1 = await mk({ name: "Series Day 1", format: "gross", series });
const ps1 = {};
for (let i = 0; i < 3; i++) ps1[i] = (await J(await post(`/api/tournament/${s1}/register`, G[i], { name: names[i], hcpIndex: 5 }))).pid;
await J(await post(`/api/tournament/${s1}/x/consent`, G[0], { on: true }));
await adm(s1)({ action: "drawGroups", order: "registration" });
await adm(s1)({ action: "start" });
for (let i = 0; i < 3; i++) await playCard(s1, G[i], ps1[i], (h) => PARS[h - 1] + (h === 1 ? i : 0));
r = await adm(s1)({ action: "finalize" });
ok(r.ok, "series event 1 official");
const s2 = await mk({ name: "Series Day 2", format: "gross", series });
const sh = await J(await post(`/api/org/${org}/tournament/${s2}/share`, MGR, { action: "create" }));
ok(sh.ok && sh.key, "spectator link for the second series event");
const watch = (k) => mf.dispatchFetch(`${base}/api/tournament/watch/${org}`, { headers: { "x-watch-key": k, "cf-connecting-ip": fip() } });
let w = await J(await watch(sh.key));
ok(w.ok && w.series === series && w.seriesBoard && w.seriesBoard.rows.length === 3, "the spectator page carries the series standings");
ok(w.seriesBoard.rows.some((x) => x.name === "Ava Reed") && w.seriesBoard.rows.some((x) => x.name === "B.C.") && !JSON.stringify(w.seriesBoard).includes("a:"), "series names follow consent (Ava consented); no keys in the payload");
{ const sv = await J(await get(`/api/tournament/${s2}/series`, null)); ok(sv.rows.some((x) => x.name === "C.D.") && !sv.rows.some((x) => x.name === "Cal Diaz"), "series API for a code holder: masked"); }
{ const sv = await J(await get(`/api/tournament/${s2}/series`, G[2])); ok(sv.rows.some((x) => x.name === "Cal Diaz") && sv.rows.some((x) => x.name === "B.C."), "series API for a golfer: their own row in full"); }
{ const sv = await J(await get(`/api/tournament/${s2}/series`, MGR)); ok(sv.rows.some((x) => x.name === "Ben Cole"), "series API for staff: full"); }
r = await J(await post(`/api/org/${org}/tournament/${s2}/share`, MGR, { action: "rotate" }));
ok((await watch(sh.key)).status === 403 && (await watch(r.key)).status === 200, "rotation: the old link stops at once, the new one works");
await J(await post(`/api/org/${org}/tournament/${s2}/share`, MGR, { action: "revoke" }));
ok((await watch(r.key)).status === 403, "revoked: the link stops");
{ const d = await J(await post(`/api/org/${org}/tournament/${s2}/share`, MGR, { action: "revoke" })); ok(d.s === 409 && d.error === "no-link", "revoking twice is refused"); }
{ const vv = await viewOf(s2); ok(vv.share.spectator === false && vv.audit.some((a) => a.action === "spectator-link-revoked") && vv.audit.some((a) => a.action === "spectator-link-rotated"), "rotation and revocation audited"); }
// display privacy: an event on the clubhouse display shows initials for non-consenting golfers
const tvk = await J(await post(`/api/org/${org}/tv-key`, OWN, {}));
const s3 = await mk({ name: "Display Day", format: "gross" });
const ps3 = {}; for (let i = 0; i < 2; i++) ps3[i] = (await J(await post(`/api/tournament/${s3}/register`, G[i], { name: names[i], hcpIndex: 5 }))).pid;
await adm(s3)({ action: "drawGroups", order: "registration" });
await adm(s3)({ action: "start" });
await J(await post(`/api/org/${org}/tournament/${s3}/share`, MGR, { action: "settings", display: true }));
let d = await J(await get(`/api/org/${org}/tv-tour`, null, { "x-tv-key": tvk.key }));
let bd = d.boards.find((b) => b.name === "Display Day");
ok(bd && JSON.stringify(bd).includes("A.R.") && !JSON.stringify(bd).includes("Ava Reed"), "clubhouse display: initials by default");
await J(await post(`/api/org/${org}/tournament/${s3}/share`, MGR, { action: "settings", display: false }));
d = await J(await get(`/api/org/${org}/tv-tour`, null, { "x-tv-key": tvk.key }));
ok(!d.boards.some((b) => b.name === "Display Day"), "taking it off the display removes it at once");
await post(`/api/org/${org}/tv-key`, OWN, { action: "disable" });
ok((await get(`/api/org/${org}/tv-tour`, null, { "x-tv-key": tvk.key })).status === 403, "a disabled display key shows nothing");

console.log(`\n${pass} passed, ${fail} failed`);
await mf.dispose();
process.exit(fail ? 1 : 0);
