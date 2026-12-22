// Tournaments T2 + integrity — full-worker ADVERSARIAL suite (real worker/index.ts + Organization + GolfRound +
// UserProfile in workerd). Covers the parent/child model (a parent tournament with child rounds in their own
// GolfRound objects), transparent migration of a T0/T1 record, plus handicaps, check-in enforcement, REAL
// serialization of scoring vs suspend / complete-round / finalize / WD (concurrent bursts), offline replay
// ordering (transient refusal while suspended, accepted after resume), cut after round 1 (top N and ties),
// per-round course/tee snapshot, recoverable + idempotent child projections (failure injection), child-code
// resolution, playoff + correction as new official versions with consistent audit, shortened events, side
// mutations blocked, and History (one record per played round, tournament name, no duplicates).
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && \
//   npx esbuild worker/tournament.ts --bundle --format=esm --outfile=tourengine_bundle.mjs && node worker/t2_tournament_multiround_test.mjs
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
let ipn = 0; const fip = () => `198.51.100.${(++ipn) % 250 + 1}`;
const post = (p, a, b, h = {}) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip(), ...h }, body: JSON.stringify(b || {}) });
const get = (p, a, h = {}) => mf.dispatchFetch(`${base}${p}`, { headers: { ...auth(a), "cf-connecting-ip": fip(), ...h } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret, name: n }; };
async function member(org, A, role) { const m = await acct(role); const inv = await J(await post(`/api/org/${org}/invite`, A, { role })); await post(`/api/org/${org}/accept`, m, { code: inv.code }); return m; }
const rnd = (n = 10) => Math.random().toString(36).slice(2, 2 + n);

const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
const PARS2 = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5];
const SI2 = [5, 9, 17, 1, 13, 7, 15, 11, 3, 6, 10, 18, 2, 14, 8, 16, 12, 4];
const COURSE = { customCard: { reason: "test scorecard" }, id: "wan1", name: "Wanaki Golf Course", where: "Menomonee Falls, WI", teeName: "Blue", layout: "18", holeNums: PARS.map((_, i) => i + 1), pars: PARS, si: SI, yards: PARS.map(() => 380), rating: 72.3, slope: 131 };
const COURSE2 = { customCard: { reason: "test scorecard" }, id: "ces1", name: "Cedar Ridge", where: "Waukesha, WI", teeName: "White", layout: "18", holeNums: PARS2.map((_, i) => i + 1), pars: PARS2, si: SI2, yards: PARS2.map(() => 360), rating: 69.8, slope: 122 };
const sum = (a) => a.reduce((x, y) => x + y, 0);

async function connect(code) {
  const res = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; const inbox = [];
  ws.accept(); ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  await sleep(20);
  const send = (o) => ws.send(JSON.stringify(o));
  const waitFor = async (pred, ms = 1500) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const hit = inbox.find(pred); if (hit) return hit; await sleep(10); } return null; };
  return { ws, inbox, send, waitFor, close: () => { try { ws.close(); } catch { /* */ } } };
}
async function scorer(code, pid, sk) { const c = await connect(code); c.send({ type: "identify", pid, sk, rid: 1 }); await c.waitFor((m) => m.type === "identified"); return c; }
const opScore = (player, hole, value, extra = {}) => ({ opId: "op_" + rnd(12), kind: "score", player, hole, value, scorer: "dev", seq: 1, basis: 0, ...extra });
async function submit(c, op) { for (let i = c.inbox.length - 1; i >= 0; i--) if (c.inbox[i].opId === op.opId) c.inbox.splice(i, 1); c.send({ type: "op", op }); return c.waitFor((m) => (m.type === "opAck" || m.type === "opConflict") && m.opId === op.opId); }
const roundState = async (code) => J(await get(`/api/round/${code}`));

console.log("T2 tournaments: parent/child rounds, cut, integrity (full worker)");
const OWN = await acct("Sam Owner");
const org = (await J(await post("/api/org/create", OWN, { name: "Riverside CC" }))).orgId;
const MGR = await member(org, OWN, "manager"), PRO = await member(org, OWN, "proshop");
const G = [];
for (const n of ["Ava Reed", "Ben Cole", "Cal Diaz", "Dee Park", "Eve Lund", "Pat Plus"]) G.push(await acct(n));

// ---------------------------------------------------------------- 0. migration of a T0/T1 single-round record
{
  const { normalize } = await import("../tourengine_bundle.mjs");
  const v1 = { v: 1, code: "ABC123", orgId: "o", env: "test", status: "finalized", cfg: { name: "Old", startsAt: 5, tz: null, course: COURSE, format: "net", allowance: 100, maxHcp: 54, regClosesAt: null, capacity: null, waitlist: true, guests: true, groupSize: 4, teeInterval: 10, flights: [], tieBreak: "cardoff" },
    createdAt: 1, createdBy: "x", rev: 7, entries: { tp_a: { pid: "tp_a", gid: "g", name: "A", accountId: "acc", kind: "account", hcpIndex: 5, status: "active", penalties: [{ id: "p", strokes: 2, hole: 3, reason: "r", at: 1, by: "x" }], checkedIn: true, wait: false, createdAt: 1 } },
    teeTimes: { 1: 5 }, frozen: { at: 1, by: "x", course: COURSE, format: "net", allowance: 100, maxHcp: 54, tieBreak: "cardoff", flights: [], method: "whs", players: {} }, suspended: null,
    official: { version: 2, at: 9, by: "x", reason: "fix", boards: [] }, cancelled: null, startedAt: 2 };
  const t = normalize(JSON.parse(JSON.stringify(v1)));
  ok(t.rounds.length === 1 && t.rounds[0].code === "ABC123" && t.rounds[0].status === "complete" && t.cur === 1, "migration: a T0/T1 record is a parent with ONE child round hosted in the same object");
  ok(t.cfg.rounds === 1 && t.cfg.cut === null && t.cfg.checkin === "warn" && t.entries.tp_a.penalties[0].round === 1 && t.entries.tp_a.hcpSource === "self", "migration: defaults filled, penalties attributed to round 1, handicap source labelled");
  ok(t.officialLog.length === 1 && t.officialLog[0].version === 2 && t.official.version === 2 && t.rev === 7, "migration: official version preserved; no data rewritten");
  const again = normalize(JSON.parse(JSON.stringify(t)));
  ok(JSON.stringify(again.rounds) === JSON.stringify(t.rounds), "migration is idempotent");
}

// ---------------------------------------------------------------- 1. a 2-round event, cut after round 1, round 2 elsewhere
const startsAt = Date.now() + 2 * 3600000;
const cr = await J(await post(`/api/org/${org}/tournament`, MGR, { cfg: { name: "Club Championship", startsAt, course: COURSE, format: "both", rounds: 2, laterRounds: [{ startsAt: startsAt + 86400000, course: COURSE2 }], cut: { after: 1, mode: "top", value: 3, competition: "gross" }, checkin: "require", groupSize: 3 } }));
ok(cr.ok, "2-round championship created");
const CODE = cr.code;
const admin = (a, b) => post(`/api/org/${org}/tournament/${CODE}/admin`, a, b);
const view = async (a) => J(await get(`/api/tournament/${CODE}`, a));
let v = await view(MGR);
ok(v.multi === true && v.rounds.length === 2 && v.rounds[1].code === CODE + "R2" && v.rounds[1].status === "scheduled" && v.cutText && /top 3 and ties/.test(v.cutText), "parent shows two scheduled child rounds and the declared cut");
ok((await J(await admin(MGR, { action: "publish" }))).ok, "published");
const reg = [];
for (let i = 0; i < 6; i++) {
  const r = await J(await post(`/api/tournament/${CODE}/register`, G[i], { name: G[i].name, hcpIndex: i === 5 ? -2 : 4 + i * 3, hcpSource: i === 0 ? "gs2" : "self" }));
  reg.push(r.pid);
}
ok(reg.every(Boolean), "six golfers registered (one with a plus index)");
const [A, B, C, D, E, P] = reg;
ok((await J(await admin(MGR, { action: "drawGroups" }))).ok, "groups drawn");
v = await view(MGR);
ok(v.roster.find((x) => x.pid === A).hcpSource === "gs2" && v.roster.find((x) => x.pid === B).hcpSource === "self" && v.hcpSources.self === 5, "handicap source labelled per golfer (GS2 estimate vs self-reported)");
ok((await J(await admin(MGR, { action: "finalize" }))).error === "bad-transition", "cannot finalize before the start");
ok((await J(await admin(MGR, { action: "start" }))).ok, "started: round 1 live");
v = await view(MGR);
const pRow = v.roster.find((x) => x.pid === P);
ok(pRow.playingHcp < 0 && pRow.playingHcp === Math.round(-2 * 131 / 113 + 0.3), "plus index -> negative playing handicap (gives strokes back)");
ok(v.rounds[0].status === "live" && v.rounds[1].status === "scheduled" && v.cur === 1, "round 1 live, round 2 scheduled");
ok((await J(await admin(MGR, { action: "config", patch: { cut: null } }))).error === "rules-frozen", "cut rule frozen at the start");
ok((await J(await admin(MGR, { action: "config", patch: { laterRounds: [{ startsAt: startsAt + 86400000, course: COURSE }] } }))).error === "rules-frozen", "round 2 course/tee frozen at the start");
ok((await J(await admin(MGR, { action: "config", patch: { laterRounds: [{ startsAt: startsAt + 90000000, course: COURSE2 }] } }))).ok, "round 2 date can still move (weather) while it is scheduled");

const sk = {};
for (let i = 0; i < 6; i++) { const r = await J(await post(`/api/tournament/${CODE}/play`, G[i], {})); sk[reg[i]] = r.sk; if (i === 0) ok(r.ok && r.code === CODE && r.round === 1 && r.warn === "checkin-required", "play: round 1 credential + check-in required warning"); }
const st0 = await roundState(CODE);
const groupOf = Object.fromEntries(st0.players.map((p) => [p.id, p.group]));

// ---- check-in REQUIRED: refused (transient) until checked in ----
let cA = await scorer(CODE, A, sk[A]);
let ack = await submit(cA, opScore(A, 1, 5));
ok(ack && ack.applied === false && ack.error === "not-checked-in" && ack.transient === true, "check-in required: score refused (transient — stays queued on the device)");
for (const pid of reg) await J(await admin(PRO, { action: "checkin", pid }));
ack = await submit(cA, opScore(A, 1, 5));
ok(ack && ack.applied === true, "after check-in the score is accepted");

// ---- side mutations are blocked in a tournament round ----
cA.send({ type: "setRules", handicapMode: "gross", formats: { stableford: true } });
cA.send({ type: "removePlayer", id: B });
cA.send({ type: "contest", kind: "ctp", hole: 3, playerId: A, dist: 10 });
await sleep(150);
let st = await roundState(CODE);
ok(st.handicapMode === "perHole" && st.players.some((p) => p.id === B) && !st.contests?.ctp?.[3], "rules/roster/contest edits over the socket are refused in a tournament");

// ---- SERIALIZATION: a burst of scores racing a suspend ----
const conns = {};
for (const pid of reg) conns[pid] = pid === A ? cA : await scorer(CODE, pid, sk[pid]);
const burst = [];
for (const pid of [B, C, D]) for (let h = 2; h <= 7; h++) burst.push(submit(conns[pid], opScore(pid, h, PARS[h - 1])).then((a) => ({ pid, h, a })));
const sus = J(await admin(MGR, { action: "suspend", reason: "Lightning" }));
const results = await Promise.all(burst); await sus;
st = await roundState(CODE);
const applied = results.filter((x) => x.a?.applied), refused = results.filter((x) => x.a && x.a.applied === false);
ok(applied.length + refused.length === results.length, `every op in the race got a definite answer (${applied.length} applied, ${refused.length} refused)`);
ok(applied.every((x) => st.scores[x.pid]?.[x.h] === PARS[x.h - 1]) && refused.every((x) => st.scores[x.pid]?.[x.h] == null && x.a.error === "tournament-suspended" && x.a.transient), "applied <=> stored; refused <=> not stored and transient (no score slipped past the suspension)");
// offline replay ordering: the refused ops replay after resume and land (same opId)
ack = await submit(conns[B], opScore(B, 8, 4, { opId: "op_offline_b8" }));
ok(ack && ack.applied === false && ack.transient, "an offline score arriving while suspended is refused transiently");
ok((await J(await admin(MGR, { action: "resume" }))).ok, "resumed");
ack = await submit(conns[B], opScore(B, 8, 4, { opId: "op_offline_b8" }));
if (!(ack && ack.applied === true)) console.log("   replay ack", JSON.stringify(ack));
ok(ack && ack.applied === true, "the same queued op replays after resume and is accepted (no loss, no duplicate)");
ack = await submit(conns[B], opScore(B, 8, 4, { opId: "op_offline_b8" }));
ok(ack && (ack.dup === true || ack.applied === false), "a second replay is a duplicate, not a second write");

// ---- WD race: a WD between two scores stops the second ----
const r1Card = { [A]: PARS.map((p, i) => p + (i === 0 ? 1 : 0)), [B]: PARS.map((p) => p), [C]: PARS.map((p, i) => p + (i < 2 ? 1 : 0)), [D]: PARS.map((p, i) => p + (i < 4 ? 1 : 0)), [E]: PARS.map((p, i) => p + (i < 6 ? 1 : 0)), [P]: PARS.map((p, i) => p + (i === 0 ? 1 : 0)) };
const playCard = async (code, c, pid, card, holes = card.map((_, i) => i + 1)) => { const s0 = await roundState(code); for (const h of holes) if (s0.scores?.[pid]?.[h] !== card[h - 1]) await submit(c, opScore(pid, h, card[h - 1], { basis: s0.cellMeta?.[`score:${pid}:${h}`]?.rev || 0 })); };
await playCard(CODE, conns[E], E, r1Card[E], [1, 2, 3]);
ok((await J(await admin(MGR, { action: "status", pid: E, status: "wd", reason: "Injury" }))).ok, "golfer E withdraws mid-round");
ack = await submit(conns[E], opScore(E, 4, 4));
ok(ack && ack.applied === false && ack.error === "entry-wd" && !ack.transient, "WD golfer's next score is refused for good");

// ---- complete round 1: open cards block; cut applied ----
ok((await J(await admin(MGR, { action: "finalize" }))).error === "rounds-remaining", "finalize refused while rounds remain (no silent shortening)");
let r = await J(await admin(MGR, { action: "completeRound" }));
ok(r.s === 409 && r.error === "unsettled" && r.unsettled.length >= 4, "complete round refused while cards are open (names + holes listed)");
for (const pid of [A, B, C, D, P]) await playCard(CODE, conns[pid], pid, r1Card[pid]);
ok((await J(await admin(MGR, { action: "penalty", pid: C, strokes: 2, hole: 5, reason: "Wrong ball" }))).ok, "R1 penalty on C");
r = await J(await admin(MGR, { action: "completeRound" }));
ok(r.ok && r.round === 1, "round 1 complete");
v = await view(MGR);
// R1 gross to par: A +1, B 0, C +2(+2 pen = +4), D +4, P +1 -> top 3 and ties: B(1) A,P (T2) -> made {A,B,P}; C, D missed
ok(v.rounds[0].status === "complete" && v.field.find((f) => f.pid === B).cut?.made === true && v.field.find((f) => f.pid === C).cut?.made === false && v.field.find((f) => f.pid === D).cut?.made === false && v.field.find((f) => f.pid === P).cut?.made === true, "cut after round 1: top 3 AND ties made it (penalty counted)");
ok(v.audit.some((x) => x.action === "cut" && x.detail.made === 3 && x.detail.missed === 2), "the cut is audited with the line and counts");
ack = await submit(conns[A], opScore(A, 1, 3));
ok(ack && ack.applied === false && ack.error === "round-complete", "a closed round accepts no further scores");
r = await J(await admin(MGR, { action: "addPlayer", name: "Late Larry", hcpIndex: 10 }));
ok(r.ok === false && r.error === "late-entry-closed", "no late entry once round 1 of a multi-round event is complete (the cut has been made)");

// ---- start round 2 on the other course ----
r = await J(await admin(MGR, { action: "startRound" }));
ok(r.ok && r.round === 2 && r.code === CODE + "R2" && r.projection === "delivered", "round 2 started in its own child round object (projection delivered)");
const CODE2 = r.code;
v = await view(MGR);
ok(v.rounds[1].status === "live" && v.rounds[1].course?.name === "Cedar Ridge" && v.rounds[1].course?.teeName === "White" && v.cur === 2, "per-round course/tee snapshot");
const st2 = await roundState(CODE2);
ok(st2.tournament && st2.tourParent === CODE && st2.players.length === 3 && !st2.players.some((p) => p.id === C || p.id === D || p.id === E), "round 2 field = golfers who made the cut");
const aR2 = st2.players.find((p) => p.id === A).hcp, aR1 = v.roster.find((x) => x.pid === A).playingHcp;
ok(typeof aR2 === "number" && aR2 === Math.round(4 * 122 / 113 + (69.8 - sum(PARS2))) && aR1 === aR2, "round 2 playing handicap from round 2's tee (index x slope/113 + rating - par)");
ok(v.groups.length >= 1 && v.groups[v.groups.length - 1].players.some((p) => p.pid === B), "round 2 pairings: the leader goes out last");
const pC = await J(await post(`/api/tournament/${CODE}/play`, G[2], {}));
ok(pC.ok && pC.code === CODE && pC.round === 1, "a missed-cut golfer's play opens their round 1 card, not round 2");
const p2 = await J(await post(`/api/tournament/${CODE}/play`, G[0], {}));
ok(p2.ok && p2.code === CODE2 && p2.round === 2 && p2.sk, "a made-cut golfer gets a round 2 credential in the child round");
const via = await J(await get(`/api/tournament/${CODE2}`, MGR));
ok(via.ok && via.code === CODE, "the round 2 code resolves to the parent tournament (one identity)");
const sk2 = {};
for (const [i, pid] of [[0, A], [1, B], [5, P]]) sk2[pid] = (await J(await post(`/api/tournament/${CODE}/play`, G[i], {}))).sk;
const c2 = {}; for (const pid of [A, B, P]) c2[pid] = await scorer(CODE2, pid, sk2[pid]);
ack = await submit(c2[A], opScore(A, 1, 4));
ok(ack && ack.applied === false && ack.error === "not-checked-in", "check-in is per round: round 2 needs a fresh check-in");
for (const pid of [A, B, P]) await J(await admin(PRO, { action: "checkin", pid }));
ack = await submit(c2[A], opScore(A, 1, 4));
ok(ack && ack.applied === true, "made-cut golfer scores round 2 in the child round");
const cCut = await scorer(CODE2, C, "forged");
ack = await submit(cCut, opScore(C, 1, 4));
ok(ack && ack.applied === false, "a missed-cut golfer cannot score in round 2");
cCut.close();

// ---- recoverable projection: injected delivery failure, then retry ----
ok((await J(await admin(MGR, { action: "__failChild", n: 2, on: true }))).ok, "child projection failure injected (TEST_MODE)");
r = await J(await admin(MGR, { action: "status", pid: P, status: "wd", reason: "Left for work" }));
ok(r.ok, "WD recorded in the parent even though the child is unreachable");
v = await view(MGR);
ok(v.rounds[1].pending === true, "the undelivered projection is visible (pending)");
await J(await admin(MGR, { action: "__failChild", n: 2, on: false }));
r = await J(await admin(MGR, { action: "sync" }));
ok(r.ok && r.pending.length === 0, "retry delivers the projection (recoverable)");
ack = await submit(c2[P], opScore(P, 2, 4));
ok(ack && ack.applied === false && ack.error === "entry-wd", "after delivery the child refuses the WD golfer");
r = await J(await admin(MGR, { action: "sync" }));
ok(r.ok && r.pending.length === 0, "a repeated sync is idempotent (nothing pending, nothing re-applied)");
ok((await J(await admin(MGR, { action: "status", pid: P, status: "active", reason: "Returned" }))).ok, "P reinstated (audited)");

// ---- live aggregate board: R1/R2/Total, thru, movement, cut line ----
const r2Card = { [A]: PARS2.map((p) => p), [B]: PARS2.map((p, i) => p + (i < 1 ? 1 : 0)), [P]: PARS2.map((p, i) => p + (i < 3 ? 1 : 0)) };
await playCard(CODE2, c2[A], A, r2Card[A], [1, 2, 3, 4, 5, 6]);
v = await view(null);
const gAgg = v.agg.find((b) => b.competition === "gross");
const rowA = gAgg.rows.find((x) => x.pid === A);
ok(rowA.rounds.length === 2 && rowA.rounds[0].toPar === 1 && rowA.rounds[1].thru === 6 && rowA.thru === 6 && rowA.toPar === 1, "aggregate row: R1, R2 (thru 6) and total to par");
ok(gAgg.cutLine && gAgg.cutLine.after === 1 && gAgg.cutLine.projected === false && gAgg.cutLine.made === 3, "the applied cut line is on the gross board");
ok(gAgg.rows.some((x) => typeof x.move === "number"), "position movement since round 1 is shown while round 2 is live");
ok(gAgg.rows.filter((x) => x.posLabel === "MC").length === 2 && gAgg.rows.find((x) => x.pid === E).posLabel === "WD", "missed cut shown MC; withdrawn WD");

// ---- SERIALIZATION: finalize racing a burst in the CHILD round ----
await playCard(CODE2, c2[B], B, r2Card[B]);
await playCard(CODE2, c2[A], A, r2Card[A]);
await playCard(CODE2, c2[P], P, r2Card[P], [1, 2, 3, 4, 5, 6]);
const rest = []; for (let h = 7; h <= 18; h++) rest.push(submit(c2[P], opScore(P, h, r2Card[P][h - 1])).then((a) => ({ h, a })));
const fin = J(await admin(MGR, { action: "finalize", ncIncomplete: true }));
const rr = await Promise.all(rest); const fr = await fin;
ok(fr.ok && fr.status === "finalized" && fr.version === 1, "finalized while scores were still arriving");
const st2f = await roundState(CODE2);
v = await view(MGR);
const offP = v.official.agg.find((b) => b.competition === "gross").rows.find((x) => x.pid === P);
const storedP = Object.values(st2f.scores[P] || {});
ok(offP.rounds[1].strokes === sum(storedP) && rr.filter((x) => x.a?.applied).every((x) => st2f.scores[P][x.h] != null), `official R2 strokes (${offP.rounds[1].strokes}) == the child's authoritative card (${sum(storedP)}): no score landed after the official read`);
ok(rr.every((x) => x.a && (x.a.applied || x.a.error === "round-complete" || x.a.error === "tournament-finalized")), "every racing score was applied before the close or refused after it");
const ackLate = await submit(c2[B], opScore(B, 1, 3));
ok(ackLate && ackLate.applied === false, "finalized round 2 accepts nothing");

// ---- playoff + correction: new official versions, audit consistent ----
const offG = v.official.agg.find((b) => b.competition === "gross");
const leaders = offG.rows.filter((x) => x.status === "active" && !x.missedCut && x.toPar === offG.rows[0].toPar);
const cands = (v.playoffCandidates || []).find((x) => x.competition === "gross");
ok((await J(await admin(MGR, { action: "playoff", competition: "gross", order: [A, C], method: "sudden-death", reason: "x" }))).error === "not-tied", "a playoff between golfers not tied for first is refused");
if (cands && leaders.length > 1) {
  const order = [...cands.pids].reverse();
  r = await J(await admin(MGR, { action: "playoff", competition: "gross", order, method: "sudden-death", detail: "Won on the 2nd extra hole", reason: "Playoff for the title" }));
  ok(r.ok && r.version === 2, "playoff recorded as official v2");
  v = await view(MGR);
  const top = v.official.agg.find((b) => b.competition === "gross").rows[0];
  ok(top.pid === order[0] && top.pos === 1 && /playoff/.test(top.decidedBy || ""), "playoff winner is first on the official board");
} else ok(false, `expected A and B tied for first on gross (candidates ${JSON.stringify(cands)})`);
const vBefore = v.official.version;
r = await J(await admin(MGR, { action: "correct", pid: B, round: 2, hole: 1, strokes: PARS2[0] - 1, reason: "Attested birdie on 1" }));
ok(r.ok && r.version === vBefore + 1, "round 2 score correction publishes a new official version");
ok((await roundState(CODE2)).scores[B][1] === PARS2[0] - 1, "the correction is written to the child's authoritative card");
v = await view(MGR);
const auditVersions = v.audit.filter((x) => (x.action === "correction" || x.action === "finalized") && x.detail?.version).map((x) => x.detail.version).sort((a, b) => a - b);
ok(JSON.stringify(auditVersions) === JSON.stringify(v.officialLog.map((x) => x.version)), `every official version has exactly one audit entry (${auditVersions.join(",")})`);

// ---- history: one record per played round, tournament identity, no duplicates ----
await sleep(300);
const me = await J(await get(`/api/account/me`, G[0]));
const recs = [...(me.rounds || []), ...(me.testRounds || [])].filter((x) => x.eventId === CODE);
ok(recs.length === 2 && recs.map((x) => x.code).sort().join() === [CODE, CODE2].sort().join(), "made-cut golfer: exactly two history records (R1, R2)");
ok(recs.every((x) => x.tournament?.name === "Club Championship" && x.tournament.rounds === 2 && x.source === "tournament"), "records carry the tournament name and Round n of N");
const meC = await J(await get(`/api/account/me`, G[2]));
ok([...(meC.rounds || []), ...(meC.testRounds || [])].filter((x) => x.eventId === CODE).length === 1, "missed-cut golfer: one record (round 1 only)");
// the Round screen's copy of round 2 binds to the same participant (no duplicate)
const put = await J(await mf.dispatchFetch(`${base}/api/account/round`, { method: "PUT", headers: { ...auth(G[0]), "content-type": "application/json" }, body: JSON.stringify({ code: CODE2, me: A, savedAt: Date.now(), scores: { [A]: { 1: 9 } }, outing: true }) }));
const me2 = await J(await get(`/api/account/me`, G[0]));
ok([...(me2.rounds || []), ...(me2.testRounds || [])].filter((x) => x.code === CODE2).length === 1 && put.s < 500, "a device copy of round 2 never duplicates the official record");

// ---------------------------------------------------------------- 2. shortened events
const sc = await J(await post(`/api/org/${org}/tournament`, MGR, { cfg: { name: "Spring Two-Day", startsAt, course: COURSE, format: "gross", rounds: 2, checkin: "off" } }));
const S = sc.code; const sAdm = (b) => post(`/api/org/${org}/tournament/${S}/admin`, MGR, b);
await J(await sAdm({ action: "publish" }));
const sp = []; for (const i of [0, 1]) sp.push((await J(await post(`/api/tournament/${S}/register`, G[i], { name: G[i].name, hcpIndex: 5 }))).pid);
await J(await sAdm({ action: "start" }));
const sks = []; for (const i of [0, 1]) sks.push((await J(await post(`/api/tournament/${S}/play`, G[i], {}))).sk);
const sconn = [await scorer(S, sp[0], sks[0]), await scorer(S, sp[1], sks[1])];
ack = await submit(sconn[0], opScore(sp[0], 1, 4));
ok(ack && ack.applied === true, "check-in off: scoring without check-in");
ok((await J(await sAdm({ action: "shortenRound", holes: 9 }))).error === "reason-required", "shortening needs a reason");
ok((await J(await sAdm({ action: "shortenRound", holes: 9, reason: "Darkness" }))).ok, "round 1 shortened to 9 holes (declared rule)");
for (let k = 0; k < 2; k++) for (let h = 1; h <= 9; h++) await submit(sconn[k], opScore(sp[k], h, PARS[h - 1] + k));
r = await J(await sAdm({ action: "completeRound" }));
ok(r.ok, "a 9-hole card completes the shortened round");
ok((await J(await sAdm({ action: "finalize" }))).error === "rounds-remaining", "finalize from round 1 needs an explicit shortened-event declaration");
ok((await J(await sAdm({ action: "finalize", shorten: true }))).error === "reason-required", "the shortened-event declaration needs a reason");
r = await J(await sAdm({ action: "finalize", shorten: true, reason: "Course flooded for day two" }));
ok(r.ok && r.status === "finalized", "finalized over fewer rounds");
const sv = await J(await get(`/api/tournament/${S}`, MGR));
ok(sv.rounds[1].status === "cancelled" && sv.official.rule && /over 1 round/.test(sv.official.rule) && /holes 1-9/.test(sv.official.rule), "official result states the shortening rule (rounds + holes)");
ok(sv.official.agg[0].rows[0].pid === sp[0] && sv.official.agg[0].rows[0].toPar === 0 && sv.official.agg[0].rows[1].toPar === 9, "result counts only the declared holes and rounds");
sconn.forEach((c) => c.close());

// ---------------------------------------------------------------- 3. single-round event = parent with one child; finalize race in round 1
const one = await J(await post(`/api/org/${org}/tournament`, MGR, { cfg: { name: "Twilight Open", startsAt, course: COURSE, format: "gross", checkin: "off" } }));
const O = one.code; const oAdm = (b) => post(`/api/org/${org}/tournament/${O}/admin`, MGR, b);
await J(await oAdm({ action: "publish" }));
const op1 = (await J(await post(`/api/tournament/${O}/register`, G[3], { name: G[3].name }))).pid;
await J(await oAdm({ action: "start" }));
const ov = await J(await get(`/api/tournament/${O}`, MGR));
ok(ov.multi === false && ov.rounds.length === 1 && ov.rounds[0].code === O && ov.agg === null, "a single-round event is a parent with one child round in the same object");
const oc = await scorer(O, op1, (await J(await post(`/api/tournament/${O}/play`, G[3], {}))).sk);
for (let h = 1; h <= 12; h++) await submit(oc, opScore(op1, h, 4));
const race = []; for (let h = 13; h <= 18; h++) race.push(submit(oc, opScore(op1, h, 5)).then((a) => ({ h, a })));
const ofin = J(await oAdm({ action: "finalize", ncIncomplete: true }));
const orr = await Promise.all(race); const of = await ofin;
const ost = await roundState(O);
const oview = await J(await get(`/api/tournament/${O}`, MGR));
const orow = oview.official.boards[0].rows[0];
const storedSum = sum(Object.values(ost.scores[op1]));
ok(of.ok && orow.gross === storedSum, `round-1 finalize race: official gross ${orow.gross} == authoritative card ${storedSum}`);
ok(orr.every((x) => x.a && (x.a.applied ? ost.scores[op1][x.h] === 5 : ost.scores[op1][x.h] == null)), "each racing score is either in the official card or refused");
const complete = Object.keys(ost.scores[op1]).length === 18;
ok(complete ? orow.status === "active" : oview.official.boards[0].rows[0].status === "nc", "status follows the settled card (complete -> ranked, incomplete -> NC)");
oc.close();

Object.values(conns).forEach((c) => c.close()); Object.values(c2).forEach((c) => c.close());
await mf.dispose();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
