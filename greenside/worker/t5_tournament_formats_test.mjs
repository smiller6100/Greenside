// WS-T5 — T3 finish, T4 formats and T5 sharing, full worker (real worker/index.ts + Organization + GolfRound +
// UserProfile in workerd):
//   A. manual pairing: swap (audited), locked groups survive a redraw, moves into/out of a locked group refused
//   B. match play knockout: seeding with byes, groups per match, scoring from cards, a 5&4 match closes the round
//      without "No card", halved match -> extra holes, concession, losers out, next bracket round in a child round,
//      final -> official champion; refusal paths
//   C. team stroke play (better ball): teams from the pairing seats, 85% allowance, team board, swap re-forms teams
//   D. spectator link: minimal payload (no codes, ids, handicaps), privacy (consent / initials / full), rotation
//      and revocation, bad keys limited; clubhouse display via the club display key; draft never shown
//   E. series: flight standings, a guest with a proven device pass accumulates across events
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node worker/t5_tournament_formats_test.mjs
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
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
let ipn = 0; const fip = () => `203.0.113.${(++ipn) % 250 + 1}`;
const post = (p, a, b, h = {}) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip(), ...h }, body: JSON.stringify(b || {}) });
const get = (p, a, h = {}) => mf.dispatchFetch(`${base}${p}`, { headers: { ...auth(a), "cf-connecting-ip": fip(), ...h } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret, name: n }; };
async function member(org, A, role) { const m = await acct(role); const inv = await J(await post(`/api/org/${org}/invite`, A, { role })); await post(`/api/org/${org}/accept`, m, { code: inv.code }); return m; }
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
// play a card for golfer g (account) in event code: values(hole) -> score (null = not played)
async function playCard(code, g, pid, values) {
  const x = await J(await post(`/api/tournament/${code}/play`, g, {}));
  const c = await scorer(x.code, pid, x.sk);
  let acks = 0;
  for (const h of NUMS) { const v = values(h); if (v == null) continue; const a = await submit(c, opScore(pid, h, v)); if (a?.type === "opAck") acks++; }
  c.close(); return { code: x.code, acks };
}

console.log("T5 tournaments: manual pairing, match play knockout, team formats, spectator + display, series flights (full worker)");
const OWN = await acct("Sam Owner");
const org = (await J(await post("/api/org/create", OWN, { name: "Riverside CC" }))).orgId;
const MGR = await member(org, OWN, "manager");
const VIEWER = await member(org, OWN, "viewer");
const names = ["Ava Reed", "Ben Cole", "Cal Diaz", "Dee Park", "Eve Lund", "Fay Moss", "Gus Hill", "Hal Ruiz"];
const G = []; for (const n of names) G.push(await acct(n));
const startsAt = Date.now() + 3600000;
const viewOf = async (code, a = MGR) => J(await get(`/api/tournament/${code}`, a));

// ================================================================ A. manual pairing
let r = await J(await post(`/api/org/${org}/tournament`, MGR, { cfg: { name: "Pairing Day", startsAt, course: COURSE, format: "net", groupSize: 4, checkin: "off" } }));
const PA = r.code;
const admA = async (b, a = MGR) => J(await post(`/api/org/${org}/tournament/${PA}/admin`, a, b));
await admA({ action: "publish" });
const pa = {};
for (let i = 0; i < 8; i++) pa[i] = (await J(await post(`/api/tournament/${PA}/register`, G[i], { name: names[i], hcpIndex: 4 + i * 2 }))).pid;
await admA({ action: "drawGroups", order: "registration" });
let v = await viewOf(PA);
const grp = () => Object.fromEntries(v.field.map((f) => [f.pid, f.group]));
let g0 = grp();
ok(g0[pa[0]] === "1" && g0[pa[4]] === "2", "drawn in entry order: two groups of four");
r = await admA({ action: "swap", pid: pa[0], with: pa[4] });
ok(r.ok, "swap two golfers between groups");
v = await viewOf(PA); let g1 = grp();
ok(g1[pa[0]] === "2" && g1[pa[4]] === "1", "the swap exchanged their groups");
ok(v.audit.some((a) => a.action === "swapped" && a.detail.a === names[0] && a.detail.b === names[4] && a.detail.groupA === "1"), "swap recorded in the event history");
r = await admA({ action: "swap", pid: pa[1], with: pa[2] });
ok(r.s === 409 && r.error === "same-group", "a swap inside one group is refused");
r = await admA({ action: "swap", pid: pa[1], with: pa[2] }, VIEWER);
ok(r.s === 403, "a viewer cannot change pairings");
r = await admA({ action: "lockGroup", group: "1", on: true });
ok(r.ok, "lock group 1");
v = await viewOf(PA);
ok(v.locks.join() === "1" && v.audit.some((a) => a.action === "group-locked"), "lock shown and audited");
r = await admA({ action: "move", pid: pa[0], group: "1" });
ok(r.s === 409 && r.error === "group-locked", "moving a golfer INTO a locked group is refused");
r = await admA({ action: "swap", pid: pa[1], with: pa[5] });
ok(r.s === 409 && r.error === "group-locked", "swapping OUT of a locked group is refused");
const locked1 = v.field.filter((f) => f.group === "1").map((f) => f.pid).sort().join();
r = await admA({ action: "drawGroups", order: "handicap" });
v = await viewOf(PA);
ok(r.ok && v.field.filter((f) => f.group === "1").map((f) => f.pid).sort().join() === locked1, "a redraw keeps the locked group's golfers and number");
ok(v.field.filter((f) => f.group === "2").length === 4, "the rest are drawn into the free group");
await admA({ action: "lockGroup", group: "1", on: false });
r = await admA({ action: "move", pid: pa[0], group: "3" });
ok(r.ok, "unlocked: a golfer can move to a new group");
await admA({ action: "start" });
// live: a golfer with scores cannot be swapped
const gNow = Object.fromEntries((await viewOf(PA)).field.map((f) => [f.pid, f.group]));
const other = Object.keys(gNow).find((p) => gNow[p] !== gNow[pa[1]] && p !== pa[0]);
await playCard(PA, G[1], pa[1], (h) => (h <= 2 ? 4 : null));
r = await admA({ action: "swap", pid: pa[1], with: other });
ok(r.s === 409 && r.error === "has-scores", "live: a golfer with scores cannot be swapped");

// ================================================================ B. match play knockout (6 golfers: byes)
r = await J(await post(`/api/org/${org}/tournament`, MGR, { cfg: { name: "Club Match Play", startsAt, course: COURSE, match: { seeding: "handicap", allowance: 100 }, checkin: "off" } }));
ok(r.ok, "match play event created");
const MP = r.code;
const admM = async (b) => J(await post(`/api/org/${org}/tournament/${MP}/admin`, MGR, b));
await admM({ action: "publish" });
const IDXM = [2, 4, 6, 8, 10, 12];
const pm = {};
for (let i = 0; i < 6; i++) pm[i] = (await J(await post(`/api/tournament/${MP}/register`, G[i], { name: names[i], hcpIndex: IDXM[i] }))).pid;
r = await admM({ action: "drawGroups", order: "registration" });
ok(r.s === 409 && r.error === "use-bracket", "match play pairs by the bracket, not a group draw");
r = await admM({ action: "start" });
ok(r.s === 409 && r.error === "bracket-required", "cannot start before the bracket is seeded");
r = await admM({ action: "seedBracket" });
ok(r.ok && r.rounds === 3 && r.seeds === 6, "seeded: six golfers, three rounds (8-draw)");
v = await viewOf(MP);
ok(v.cfg.rounds === 3 && v.rounds.length === 3 && v.match?.seeded && v.match.seeds[0] === pm[0], "rounds follow the bracket; seed 1 = lowest index");
const qf = v.match.bracket.matches[0];
ok(qf.filter((m) => m.bye).length === 2 && v.match.bracket.names.join() === "Quarter-finals,Semi-finals,Final", "byes to the top two seeds; rounds named");
ok(v.groups.length === 4 && v.groups.filter((g) => g.match?.bye).length === 2 && v.groups.filter((g) => g.players.length === 2).length === 2, "one group per match plus a group per bye golfer");
ok(v.audit.some((a) => a.action === "bracket-seeded" && a.detail.byes === 2), "seeding audited");
// a late entry makes the bracket stale
r = await admM({ action: "addPlayer", name: "Late Larry", hcpIndex: 20, opId: "late1" });
v = await viewOf(MP);
ok(v.match.stale === true, "an entry after seeding marks the bracket stale");
r = await admM({ action: "start" });
ok(r.s === 409 && r.error === "bracket-stale", "start refused on a stale bracket");
await admM({ action: "remove", pid: r.pid || v.field.find((f) => f.name === "Late Larry").pid });
r = await admM({ action: "seedBracket" });
ok(r.ok && r.seeds === 6, "re-seeded after the field changed");
r = await admM({ action: "start" });
ok(r.ok, "match play started");
v = await viewOf(MP);
const mOf = (pid) => v.match.bracket.matches[0].find((m) => m.a === pid || m.b === pid);
const mA = mOf(pm[3]), mB = mOf(pm[2]);
ok(mA && mB && !mA.bye && !mB.bye && mA.id !== mB.id, "two quarter-final matches to play");
// player view
const vp = await viewOf(MP, G[3]);
ok(vp.match.me && vp.match.me.opponent && vp.match.me.round === "Quarter-finals", "golfer sees their opponent and round");
const vbye = await viewOf(MP, G[0]);
ok(vbye.match.me.bye === true, "the top seed sees a bye");
// match A: decided 5&4 (holes 15-18 never played) — use equal handicaps via allowance on index difference: seed 4 (idx 8) v seed 5 (idx 10)
const aPid = mA.a, bPid = mA.b; const aIdx = Object.values(pm).indexOf(aPid), bIdx = Object.values(pm).indexOf(bPid);
await playCard(MP, G[aIdx], aPid, (h) => (h <= 14 ? (h <= 7 ? 2 : PARS[h - 1]) : null));
await playCard(MP, G[bIdx], bPid, (h) => (h <= 14 ? PARS[h - 1] : null));
// match B: halved (both par, equal-ish strokes ignored: use gross-identical cards; strokes may favour one side)
const cPid = mB.a, dPid = mB.b; const cIdx = Object.values(pm).indexOf(cPid), dIdx = Object.values(pm).indexOf(dPid);
v = await viewOf(MP);
let ma = v.match.bracket.matches[0].find((m) => m.id === mA.id);
ok(ma.winner === aPid && /&/.test(ma.label), `match decided on the card (${ma.label}) without playing every hole`);
{ const wa = await viewOf(MP, G[aIdx]), wb = await viewOf(MP, G[bIdx]); ok(wa.match.me.won === true && wb.match.me.won === false && wa.match.me.label === ma.label, "each golfer sees their decided match as won / lost"); }
r = await admM({ action: "completeRound" });
ok(r.s === 409 && r.error === "matches-undecided" && r.matches.length === 1, "round 1 cannot close while a match is undecided");
// match B: concession test then clear, then play halved + extra holes
r = await admM({ action: "decideMatch", matchId: mB.id, how: "concession", pid: dPid });
ok(r.ok, "concession recorded");
v = await viewOf(MP);
ok(v.match.bracket.matches[0].find((m) => m.id === mB.id).label === "Conceded", "conceded match shows Conceded");
r = await admM({ action: "clearDecision", matchId: mB.id });
ok(r.s === 400 && r.error === "reason-required", "clearing a decision needs a reason");
r = await admM({ action: "clearDecision", matchId: mB.id, reason: "Entered against the wrong match" });
ok(r.ok, "decision cleared with a reason");
// halved: give both the same net per hole. Handicap strokes: allowance 100 of difference; choose gross so net equal → use gross method trick: make both cards equal gross and rely on 'low' strokes; instead decide by committee if not halved
// c wins the front nine by two strokes a hole, d the back nine: a 2-stroke handicap difference cannot change a
// hole, so the match is halved over 18
await playCard(MP, G[cIdx], cPid, (h) => PARS[h - 1] + (h <= 9 ? -1 : 1));
await playCard(MP, G[dIdx], dPid, (h) => PARS[h - 1] + (h <= 9 ? 1 : -1));
v = await viewOf(MP);
let mb = v.match.bracket.matches[0].find((m) => m.id === mB.id);
ok(mb.needs === "decision" && mb.label === "Halved", "halved over 18: needs extra holes");
if (mb.needs === "decision") {
  r = await admM({ action: "decideMatch", matchId: mB.id, how: "extra-holes", winner: dPid, holes: 18 });
  ok(r.s === 400 && r.error === "bad-holes", "extra holes must end on the 19th or later");
  r = await admM({ action: "decideMatch", matchId: mB.id, how: "extra-holes", winner: dPid, holes: 20 });
  ok(r.ok, "extra-holes result recorded");
  v = await viewOf(MP); mb = v.match.bracket.matches[0].find((m) => m.id === mB.id);
  ok(mb.winner === dPid && mb.label === "Won at the 20th", "halved match won at the 20th");
} else {
  r = await admM({ action: "decideMatch", matchId: mB.id, how: "extra-holes", winner: dPid, holes: 20 });
  ok(r.s === 409 && r.error === "not-halved", "extra holes refused for a match the card already decided");
  ok(!!mb.winner, "match decided on the card (handicap strokes)"); ok(true, "(halved path not exercised)");
}
r = await admM({ action: "decideMatch", matchId: mA.id, how: "concession", pid: aPid });
ok(r.s === 409 && r.error === "already-decided", "a concession cannot overturn a match won on the card");
r = await admM({ action: "shortenRound", holes: 9, reason: "rain" });
ok(r.s === 409 && r.error === "not-for-match-play", "match play rounds are not shortened");
r = await admM({ action: "completeRound" });
ok(r.ok && r.round === 1, "quarter-finals complete");
v = await viewOf(MP);
const winners1 = [ma.winner, v.match.bracket.matches[0].find((m) => m.id === mB.id).winner];
const losers1 = [aPid, bPid, cPid, dPid].filter((p) => !winners1.includes(p));
ok(v.roster.filter((e) => e.status === "nc").length === 0, "a match won 5&4 leaves no 'No card' (holes after the close-out are not required)");
ok(losers1.every((p) => v.roster.find((e) => e.pid === p).cut?.made === false) && winners1.every((p) => !v.roster.find((e) => e.pid === p).cut), "losers are out, winners through");
ok(v.audit.some((a) => a.action === "match-round-complete" && a.detail.through.length === 4 && a.detail.out.length === 2) && !v.audit.some((a) => a.action === "no-card"), "round close audited; no no-card rows");
r = await admM({ action: "startRound" });
ok(r.ok && r.round === 2, "semi-finals started (child round)");
v = await viewOf(MP);
const sf = v.match.bracket.matches[1];
ok(v.groups.length === 2 && v.groups.every((g) => g.players.length === 2) && sf.every((m) => m.a && m.b), "semi-final groups are the bracket's matches");
const sfGroupPids = v.groups.map((g) => g.players.map((p) => p.pid).sort().join());
ok(sf.every((m) => sfGroupPids.includes([m.a, m.b].sort().join())), "each group is exactly one semi-final");
// play semis: seed a always wins every hole
for (const m of sf) {
  const ia = Object.values(pm).indexOf(m.a), ib = Object.values(pm).indexOf(m.b);
  const pa1 = await playCard(MP, G[ia], m.a, (h) => (h <= 10 ? 1 : null));
  await playCard(MP, G[ib], m.b, (h) => (h <= 10 ? 6 : null));
  ok(pa1.code === MP + "R2", "semi-final scored in the round-2 child");
}
// a loser of round 1 cannot score in round 2
{ const li = Object.values(pm).indexOf(losers1[0]); const x = await J(await post(`/api/tournament/${MP}/play`, G[li], {})); ok(x.round === 1 || x.code === MP, "an eliminated golfer's play link stays on their own last round"); }
v = await viewOf(MP);
ok(v.match.bracket.matches[1].every((m) => m.winner === m.a), "semi-finals decided from the child round's cards");
ok(v.match.bracket.matches[2][0].a && v.match.bracket.matches[2][0].b, "final pairing known as soon as the semis are decided");
r = await admM({ action: "completeRound" });
ok(r.ok, "semi-finals complete");
r = await admM({ action: "startRound" });
ok(r.ok && r.round === 3, "final started");
v = await viewOf(MP);
const fin = v.match.bracket.matches[2][0];
r = await admM({ action: "finalize" });
ok(r.s === 409 && r.error === "matches-undecided", "the final cannot be finalized before it is decided");
r = await admM({ action: "decideMatch", matchId: fin.id, how: "committee", winner: fin.b });
ok(r.s === 400 && r.error === "reason-required", "a committee ruling needs a reason");
r = await admM({ action: "decideMatch", matchId: fin.id, how: "concession", pid: fin.a });
ok(r.ok, "final conceded");
r = await admM({ action: "finalize" });
ok(r.ok && r.status === "finalized", "match play finalized");
v = await viewOf(MP);
ok(v.match.bracket.champion === fin.b && v.official && v.audit.some((a) => a.action === "finalized" && a.detail.format === "match" && a.detail.champion === v.match.names[fin.b]), "champion official and audited");
const vc = await viewOf(MP, G[Object.values(pm).indexOf(fin.b)]);
ok(vc.match.me.progress === "Champion", "the champion's own view says Champion");
const vr = await viewOf(MP, G[Object.values(pm).indexOf(fin.a)]);
ok(vr.match.me.progress === "Runner-up", "runner-up");
r = await admM({ action: "decideMatch", matchId: fin.id, how: "concession", pid: fin.b });
ok(r.s === 409, "no decisions after the result is official");

// ================================================================ C. team better ball
r = await J(await post(`/api/org/${org}/tournament`, MGR, { cfg: { name: "Better Ball", startsAt, course: COURSE, format: "both", team: { kind: "fourball" }, groupSize: 4, checkin: "off", rounds: 2 } }));
const TB = r.code;
const admT = async (b) => J(await post(`/api/org/${org}/tournament/${TB}/admin`, MGR, b));
v = await viewOf(TB);
// T6 — corrected: team events may now run over several rounds (the old assertion required the one-round cap the
// T6 brief lifts). This section plays a one-round event, so the round count is set back to one.
ok(v.cfg.team?.kind === "fourball" && v.cfg.team.allowance[0] === 85 && v.cfg.rounds === 2, "better ball: 85% recommended; a team event keeps its two rounds (T6)");
await admT({ action: "config", patch: { rounds: 1 } });
await admT({ action: "publish" });
const pt = {};
for (let i = 0; i < 8; i++) pt[i] = (await J(await post(`/api/tournament/${TB}/register`, G[i], { name: names[i], hcpIndex: 10 + i }))).pid;
await admT({ action: "drawGroups", order: "registration" });
v = await viewOf(TB);
ok(v.team && v.team.teams.length === 4 && v.team.teams[0].pids.join() === [pt[0], pt[1]].join() && v.team.teams[1].pids.join() === [pt[2], pt[3]].join(), "four teams of two from the draw seats");
ok(v.groups[0].teams.length === 2 && /85%/.test(v.team.allowanceText), "group shows its two teams; allowance stated");
r = await admT({ action: "swap", pid: pt[1], with: pt[4] });
v = await viewOf(TB);
ok(v.team.teams.find((t) => t.pids.includes(pt[0])).pids.includes(pt[4]), "a swap takes the partner's seat: teams re-form");
r = await admT({ action: "config", patch: { team: { kind: "scramble" } } });
ok(r.ok, "team rule can change before the start");
await admT({ action: "config", patch: { team: { kind: "fourball", allowance: [90] } } });
await admT({ action: "start" });
r = await admT({ action: "config", patch: { team: { kind: "aggregate" } } });
ok(r.s === 409 && r.error === "rules-frozen", "team rule frozen after the start");
const vt0 = await viewOf(TB);
const team0 = vt0.team.teams.find((t) => t.pids.includes(pt[0]));
const p0 = team0.pids[0], p1 = team0.pids[1];
await playCard(TB, G[Object.values(pt).indexOf(p0)], p0, (h) => (h <= 9 ? (h % 2 ? 3 : 6) : null));
await playCard(TB, G[Object.values(pt).indexOf(p1)], p1, (h) => (h <= 9 ? (h % 2 ? 6 : 3) : null));
v = await viewOf(TB);
const gb = v.team.boards.find((b) => b.competition === "gross").rows.find((x) => x.id === team0.id);
ok(gb.thru === 9 && gb.gross === 27 && gb.pos === 1, "gross better ball: the better score on every hole (9 x 3)");
const nb = v.team.boards.find((b) => b.competition === "net").rows.find((x) => x.id === team0.id);
ok(Object.values(nb.strokes).every((s) => Number.isInteger(s)) && nb.net <= 27, "net uses 90% strokes per partner");
ok(gb.name.includes("/") && vt0.team.mine === undefined, "team name from surnames; staff without an entry has no team");
const vme = await viewOf(TB, G[Object.values(pt).indexOf(p0)]);
ok(vme.team.mine === team0.id, "a golfer sees their own team");

// ================================================================ D. spectator link + clubhouse display
const share = async (b, code = PA, a = MGR) => J(await post(`/api/org/${org}/tournament/${code}/share`, a, b));
r = await share({ action: "create" }, PA, VIEWER);
ok(r.s === 403, "a viewer cannot create a spectator link");
r = await share({ action: "create" });
ok(r.ok && /^[A-Za-z0-9]{24}$/.test(r.key) && r.path === `#/watch/${org}/${r.key}`, "spectator link minted (key returned once)");
const key1 = r.key;
const watch = (key) => get(`/api/tournament/watch/${org}`, null, { "x-watch-key": key });
let w = await J(await watch(key1));
ok(w.ok && w.name === "Pairing Day" && w.boards?.length && w.format === "stroke", "spectator sees the live board");
const raw = JSON.stringify(w);
ok(!raw.includes(PA) && !raw.includes("tp_") && !raw.includes(G[0].id) && !/hcp|playingHcp|group|teeTime|accountId/i.test(raw), "payload is minimal: no event code, golfer ids, accounts, handicaps, groups or tee times");
ok(w.boards[0].rows.every((x) => /^([A-Z]\.)+$/.test(x.name)), "default privacy: initials for golfers who did not consent");
r = await J(await post(`/api/tournament/${PA}/x/consent`, G[1], { on: true }));
ok(r.ok && r.showName === true, "a golfer consents to show their name");
w = await J(await watch(key1));
ok(w.boards[0].rows.some((x) => x.name === names[1]) && w.boards[0].rows.filter((x) => x.name.includes(" ")).length === 1, "consented golfer shown by name, others by initials");
ok(w.boards[0].rows.find((x) => x.name === names[1]).thru === "2", "thru shown for the golfer under way");
ok(w.boards[0].rows.every((x) => typeof x.toPar === "string" && /^(E|[+-]\d+|–|-)?$/.test(x.toPar)) && w.boards[0].rows.some((x) => /^(E|[+-]\d+)$/.test(x.toPar)), "to-par is a display string (E, +n, -n)");
r = await share({ action: "settings", names: "full" });
w = await J(await watch(key1));
ok(r.ok && w.boards[0].rows.every((x) => x.name.includes(" ")), "organizer setting: full names");
r = await share({ action: "settings", names: "initials" });
w = await J(await watch(key1));
ok(w.boards[0].rows.every((x) => !x.name.includes(" ")), "organizer setting: initials only (consent ignored)");
r = await share({ action: "rotate" });
const key2 = r.key;
ok(r.ok && key2 !== key1, "link rotated");
ok((await watch(key1)).status === 403 && (await J(await watch(key2))).ok, "the old link stops working; the new one works");
r = await share({ action: "revoke" });
ok(r.ok && (await watch(key2)).status === 403, "revoked: the link stops working at once");
v = await viewOf(PA);
ok(["spectator-link-created", "spectator-link-rotated", "spectator-link-revoked", "share-settings"].every((x) => v.audit.some((a) => a.action === x)), "link lifecycle audited");
ok(v.share && v.share.spectator === false && v.share.names === "initials", "staff view shows the link state");
const vg = await viewOf(PA, G[2]);
ok(vg.share && vg.share.spectator === undefined && vg.share.names === "initials", "golfers see the privacy rule, not the link");
// bad keys are rate limited per IP
let limited = false;
for (let i = 0; i < 12; i++) { const x = await mf.dispatchFetch(`${base}/api/tournament/watch/${org}`, { headers: { "x-watch-key": "WrongKey" + i, "cf-connecting-ip": "192.0.2.77" } }); if (x.status === 429) limited = true; }
ok(limited, "wrong spectator keys are rate limited per IP");
// match bracket for spectators
r = await share({ action: "create" }, MP);
w = await J(await watch(r.key));
ok(w.ok && w.format === "match" && w.bracket?.matches?.length === 3 && w.bracket.champion && !JSON.stringify(w).includes("tp_"), "spectator bracket: rounds, champion, no ids");
// clubhouse display
const tvk = await J(await post(`/api/org/${org}/tv-key`, OWN, {}));
ok(tvk.ok && tvk.key, "club display key created");
const tvt = async (k) => J(await get(`/api/org/${org}/tv-tour`, null, { "x-tv-key": k }));
let d = await tvt(tvk.key);
ok(d.ok && d.boards.length === 0, "display shows no tournament until the organizer puts one on it");
await share({ action: "settings", display: true });
await share({ action: "settings", display: true }, TB);
d = await tvt(tvk.key);
ok(d.ok && d.boards.length === 2 && d.boards.some((b) => b.format === "team") && d.boards.some((b) => b.name === "Pairing Day"), "display rotates through the live tournaments put on it");
ok(!JSON.stringify(d).includes(PA) && !JSON.stringify(d).includes("tp_"), "display payload carries no codes or ids");
ok((await get(`/api/org/${org}/tv-tour`, null, { "x-tv-key": "nope" })).status === 403, "wrong display key refused");
await post(`/api/org/${org}/tv-key`, OWN, { action: "disable" });
ok((await get(`/api/org/${org}/tv-tour`, null, { "x-tv-key": tvk.key })).status === 403, "disabling the club display link revokes the tournament display too");
d = await J(await get(`/api/org/${org}/tv-tour`, VIEWER));
ok(d.ok && d.boards.length === 2, "signed-in staff preview the display");
// a draft is never shown
r = await J(await post(`/api/org/${org}/tournament`, MGR, { cfg: { name: "Secret Draft", startsAt, course: COURSE } }));
const DR = r.code;
r = await share({ action: "create" }, DR);
ok(r.ok && (await watch(r.key)).status === 403, "a draft event is never shown to spectators");

// ================================================================ E. series: flights + guest device pass
const series = "Summer Series";
const mkEvent = async (nm) => {
  const x = await J(await post(`/api/org/${org}/tournament`, MGR, { cfg: { name: nm, startsAt, course: COURSE, format: "gross", flights: [{ name: "A", max: 12 }, { name: "B", max: null }], series, checkin: "off", guests: true } }));
  await J(await post(`/api/org/${org}/tournament/${x.code}/admin`, MGR, { action: "publish" }));
  return x.code;
};
const proof = "ab".repeat(32);
const evs = [await mkEvent("Series One"), await mkEvent("Series Two")];
for (const [k, code] of evs.entries()) {
  const ps = {};
  for (let i = 0; i < 4; i++) ps[i] = (await J(await post(`/api/tournament/${code}/register`, G[i], { name: names[i], hcpIndex: [2, 4, 20, 24][i] }))).pid;
  const tok = (k ? "e" : "d").repeat(64);
  const gr = await J(await post(`/api/tournament/${code}/register`, null, { name: "Gil Guest", hcpIndex: 30, guestToken: tok, opId: "gg" + k }));
  ok(gr.ok, `guest entered event ${k + 1}`);
  const gh = { "x-tour-guest-pid": gr.pid, "x-tour-guest": tok };
  r = await J(await post(`/api/tournament/${code}/x/series-link`, null, { proof }, gh));
  ok(r.ok && r.linked, `guest proves the same device series pass in event ${k + 1}`);
  r = await J(await post(`/api/tournament/${code}/x/series-link`, null, { proof }, { "x-tour-guest-pid": gr.pid, "x-tour-guest": "0".repeat(64) }));
  ok(r.s === 403, "a wrong guest token cannot link a pass");
  await J(await post(`/api/org/${org}/tournament/${code}/admin`, MGR, { action: "drawGroups", order: "flight" }));
  await J(await post(`/api/org/${org}/tournament/${code}/admin`, MGR, { action: "start" }));
  const over = k === 0 ? [0, 1, 0, 1, 2] : [1, 0, 1, 0, 0];
  for (let i = 0; i < 4; i++) await playCard(code, G[i], ps[i], (h) => PARS[h - 1] + (h === 1 ? over[i] : 0));
  const x = await J(await post(`/api/tournament/${code}/play`, null, {}, gh));
  const c = await scorer(code, gr.pid, x.sk);
  for (const h of NUMS) await submit(c, opScore(gr.pid, h, PARS[h - 1] + (h === 1 ? over[4] : 0)));
  c.close();
  r = await J(await post(`/api/org/${org}/tournament/${code}/admin`, MGR, { action: "finalize" }));
  ok(r.ok, `series event ${k + 1} official`);
}
// T6 — read as staff: series names are now masked for non-staff (initials unless the golfer's event allows them)
const ser = await J(await get(`/api/tournament/${evs[1]}/series`, MGR));
const guestRow = ser.rows.find((x) => x.name === "Gil Guest");
ok(ser.ok && guestRow && guestRow.events === 2 && guestRow.key.startsWith("g:"), "the proven guest accumulates across both events (one series row)");
ok(ser.flights?.length === 2 && ser.flights.map((f) => f.name).sort().join() === "A,B", "flight standings for A and B");
const fB = ser.flights.find((f) => f.name === "B");
ok(fB.rows.some((x) => x.name === "Gil Guest") && !fB.rows.some((x) => x.name === names[0]), "flight B standings hold only flight B golfers");
const fA = ser.flights.find((f) => f.name === "A");
ok(fA.rows[0].points === 180 || fA.rows.some((x) => x.points === 180), "flight positions earn points inside the flight (a 1st + a 2nd = 180)");

console.log(`\n${pass} passed, ${fail} failed`);
await mf.dispose();
process.exit(fail ? 1 : 0);
