// Package 14 closeout — RYDER CUP: AN UNKNOWN HANDICAP IS NOT 0. A match that uses handicaps and has a golfer with none
// keeps every score but has no strokes, result or points until the commissioner sets the handicap or decides, on record,
// that the golfer plays at 0. Gross matches wait for nobody. The real worker, over its own sockets; results read with the
// same code the screens use.
import { kit, holes } from "./p13_kit.mjs"; import * as E from "../cup9_bundle.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL: " + m); } };
console.log("P14 Ryder Cup: golfers without a handicap");
const K = await kit(), ANA = await K.signup("ana_golf", "Ana Ruiz"), sum = (a) => (a || []).reduce((x, y) => x + y, 0);
const until = async (f, ms = 5000) => { const t = Date.now(); for (;;) { const v = await f(); if (v) return v; if (Date.now() - t > ms) return null; await new Promise((r) => setTimeout(r, 20)); } };
let n = 0;
/** A Cup with Ann (10), Ben (nobody gave a handicap), Cal (a confirmed 0) and Dee (4). */
async function cup(o = {}) {
  const c = await K.post("/api/cup/create", ANA, { name: "Cup " + ++n, method: "low", ...o, course: { customCard: { reason: "test scorecard" }, name: "Oak Hollow", holes: holes() } }), w = await K.ws(`/api/cup/${c.code}/connect`);
  const send = (m) => w.send({ ...m, token: c.adminToken }), st = async () => { const r = await K.get(`/api/cup/${c.code}`); return r.state || r; };
  send({ type: "rosterAdd", reqId: "r", players: [{ name: "Ann", hcp: 10, team: "A" }, { name: "Ben", team: "B" }, { name: "Cal", hcp: 0, team: "B" }, { name: "Dee", hcp: 4, team: "A" }] }); await w.until((m) => m.type === "rosterAdded");
  const id = Object.fromEntries((await st()).roster.map((p) => [p.name, p.id])); let q = 0;
  const pair = async (format, a, b) => { const was = (await st()); send({ type: "sessionAdd", name: "S" + ++q, format }); const s = await until(async () => (await st()).sessions[was.sessions.length]); send({ type: "matchAdd", sessionId: s.id, sideA: a.map((x) => id[x]), sideB: b.map((x) => id[x]) }); return (await until(async () => (await st()).matches[was.matches.length])).id; };
  const score = async (matchId, slot, hole, value) => { const reqId = "s" + ++q; send({ type: "score", reqId, matchId, slot, hole, value }); return w.until((m) => m.type === "ack" && m.reqId === reqId); };
  const hole = async (m, a, b, h, x, y) => { await score(m, a, h, x); return score(m, b, h, y); };
  const M = async (mid) => { const s = await st(), mt = s.matches.find((x) => x.id === mid); return { s, mt, r: E.matchResultFor(s, mt), strokes: E.matchStrokes(s, mt), standing: E.cupStanding(s), p: (nm) => s.roster.find((x) => x.name === nm) }; };
  return { ...c, id, w, send, st, pair, score, hole, M };
}

{ // ---- scores are kept, nothing is decided, then each way of deciding ----
  const C = await cup(), { id } = C, m1 = await C.pair("singles", ["Ann"], ["Ben"]);
  let x = await C.M(m1); ok(x.p("Ben").hcpSet === false && x.p("Cal").hcp === 0 && x.p("Cal").hcpSet === undefined, "unknown and a confirmed 0 are stored differently");
  ok(sum(x.strokes[id.Ann]) === 0 && !x.r.waiting === false && x.r.holesPlayed === 0, "before the first score no strokes are shown against a handicap nobody gave");
  const a1 = await C.hole(m1, id.Ann, id.Ben, 0, 5, 4); ok(a1?.ok === true, "the first score is accepted: nobody is stopped on the tee");
  for (let h = 1; h < 12; h++) await C.hole(m1, id.Ann, id.Ben, h, 5, 4);
  x = await C.M(m1); ok(x.mt.scores[id.Ben].filter((v) => v === 4).length === 12 && x.r.holesPlayed === 12, "every score is kept");
  ok(!x.mt.lockedHcps && x.r.waiting === true && !x.r.final && x.r.leader === null && x.r.holeResults.every((v) => v === null) && x.r.points.B === 0 && x.r.projected.B === 0 && sum(x.strokes[id.Ann]) === 0, `twelve holes in: no strokes, no leader, no result, though Ben would have won at 0 (${JSON.stringify(x.r.points)} ${x.r.statusShort})`);
  ok(x.standing.banked.B === 0 && x.standing.projected.B === 0 && !x.standing.complete && x.standing.winner === null && x.standing.clinchedBy === null, "the Cup standing counts nothing for it");
  C.send({ type: "cupFinalize", reason: "rain" }); const no = await C.w.until((m) => /waiting for a golfer's handicap/.test(JSON.stringify(m))); ok(!!no && !(await C.st()).finalizedAt, "the Cup cannot be made final around it");
  // only the commissioner decides
  C.w.send({ type: "rosterUpdate", id: id.Ben, play0: true }); await C.score(m1, id.Ann, 12, 5); ok(!(await C.M(m1)).p("Ben").hcp0, "somebody who is not the commissioner cannot decide it");
  C.send({ type: "rosterUpdate", id: id.Ben, play0: true }); await until(async () => (await C.M(m1)).mt.lockedHcps); x = await C.M(m1);
  ok(x.p("Ben").hcp0 === true && x.p("Ben").hcpSet === false && x.s.audit.some((e) => e.slot === "hcp0:" + id.Ben && e.to === 0), "Play at 0: recorded as a decision, in the audit trail, and still not a scratch handicap");
  ok(x.mt.lockedHcps[id.Ben] === 0 && x.mt.lockedHcps[id.Ann] === 10 && !x.r.waiting && sum(x.strokes[id.Ann]) === 10, "the match now has its strokes, from the scores already entered");
  { const s0 = JSON.parse(JSON.stringify(x.s)), mt0 = s0.matches[0]; s0.roster.find((p) => p.name === "Ben").hcpSet = undefined; delete mt0.lockedHcps; delete mt0.lockedCh; delete mt0.calc; const same = E.matchResultFor(s0, mt0); ok(JSON.stringify(same.holeResults) === JSON.stringify(x.r.holeResults), "hole by hole as if it had been decided before the first tee"); }
  C.send({ type: "rosterUpdate", id: id.Ben, hcp: 18 }); await until(async () => (await C.M(m1)).p("Ben").hcp === 18); const y = await C.M(m1);
  ok(y.mt.lockedHcps[id.Ben] === 0 && y.p("Ben").hcpSet === undefined && y.p("Ben").hcp0 === undefined && JSON.stringify(y.r) === JSON.stringify(x.r), "a handicap set later replaces the decision for new matches and moves nothing in this one");
  C.w.close();
}
{ // ---- a real handicap given late; taking a decision back; four-ball; foursomes ----
  const C = await cup(), { id } = C, m1 = await C.pair("singles", ["Ann"], ["Ben"]), m2 = await C.pair("singles", ["Ann"], ["Cal"]), m3 = await C.pair("fourball", ["Ann", "Dee"], ["Ben", "Cal"]), m4 = await C.pair("foursomes", ["Ann", "Dee"], ["Ben", "Cal"]);
  await C.hole(m2, id.Ann, id.Cal, 0, 5, 4); let x = await C.M(m2); ok(x.mt.lockedHcps?.[id.Cal] === 0 && !x.r.waiting && x.r.holesPlayed === 1, "a confirmed 0 plays at once, as before");
  await C.hole(m1, id.Ann, id.Ben, 0, 5, 5); for (const s of ["Ann", "Dee", "Ben", "Cal"]) await C.score(m3, id[s], 0, 4); await C.hole(m4, "A", "B", 0, 4, 5);
  ok((await C.M(m1)).r.waiting && (await C.M(m3)).r.waiting && (await C.M(m4)).r.waiting, "singles, four-ball and foursomes all wait");
  C.send({ type: "rosterUpdate", id: id.Ben, hcp: 14.4 }); await until(async () => (await C.M(m4)).mt.lockedHcps); x = await C.M(m1);
  ok(x.mt.lockedHcps[id.Ben] === 14 && x.mt.lockedCh[id.Ben] === 14.4 && sum(x.strokes[id.Ben]) === 4 && !(await C.M(m3)).r.waiting && !(await C.M(m4)).r.waiting && (await C.M(m3)).mt.lockedCh[id.Ben] === 14.4, "one handicap set: every match waiting for it goes on, with the exact figure");
  ok(!x.s.audit?.some((e) => /^hcp0/.test(e.slot)), "setting a handicap is not a decision to play at 0");
  C.w.close();
  const D = await cup(), d1 = await D.pair("singles", ["Ann"], ["Ben"]); D.send({ type: "rosterUpdate", id: D.id.Ben, play0: true }); await until(async () => (await D.M(d1)).p("Ben").hcp0); D.send({ type: "rosterUpdate", id: D.id.Ben, play0: false }); await until(async () => !(await D.M(d1)).p("Ben").hcp0);
  await D.hole(d1, D.id.Ann, D.id.Ben, 0, 5, 4); ok((await D.M(d1)).r.waiting === true, "a decision taken back before play is no decision");
  D.send({ type: "rosterUpdate", id: D.id.Cal, play0: true }); D.send({ type: "rosterUpdate", id: D.id.Ben, hcp: null }); await D.score(d1, D.id.Ann, 1, 4); x = await D.M(d1); ok(!x.p("Cal").hcp0 && x.r.waiting, "a golfer with a handicap cannot be marked; clearing an empty handicap decides nothing");
  D.send({ type: "concedeMatch", reqId: "cm", matchId: d1, side: "A" }); await D.w.until((m) => m.type === "ack" && m.reqId === "cm"); x = await D.M(d1); ok(x.r.final && x.r.points.B === 1 && x.r.how === "conceded", "a conceded match is decided without anybody's handicap"); D.w.close();
}
{ // ---- gross: never affected ----
  const C = await cup({ method: "gross" }), { id } = C, m1 = await C.pair("singles", ["Ann"], ["Ben"]); await C.hole(m1, id.Ann, id.Ben, 0, 5, 4); const x = await C.M(m1);
  ok(!x.r.waiting && x.r.leader === "B" && x.r.up === -1 && !!x.mt.lockedHcps && x.p("Ben").hcpSet === false, "gross: a result from the first hole, and Ben is still not set");
  C.send({ type: "cupFinalize", reason: "dark", unfinished: "asis" }); ok(!!(await until(async () => (await C.st()).finalizedAt)), "gross: the Cup can be made final"); C.w.close();
}
{ // ---- nassau, and Cups from before this rule ----
  const C = await cup({ scoring: "nassau" }), { id } = C, m1 = await C.pair("singles", ["Ann"], ["Ben"]); for (let h = 0; h < 10; h++) await C.hole(m1, id.Ann, id.Ben, h, 5, 4); let x = await C.M(m1);
  ok(x.r.waiting && !x.r.segments && x.standing.banked.B === 0 && x.standing.projected.B === 0, "nassau: the front nine is not won either"); C.w.close();
  const s = { method: "low", roster: [{ id: "a", name: "A", hcp: 10 }, { id: "b", name: "B", hcp: 0 }], sessions: [{ id: "s", format: "singles", courseLockedAt: 1, lockedMethod: "low" }], matches: [{ id: "m", sessionId: "s", format: "singles", sideA: ["a"], sideB: ["b"], scores: { a: [5], b: [4] }, lockedHcps: { a: 10, b: 0 } }] };
  ok(!E.matchResultFor(s, s.matches[0]).waiting && !E.matchResultFor({ ...s, roster: [s.roster[0], { ...s.roster[1], hcpSet: false }] }, s.matches[0]).waiting, "a match already under way before this rule keeps the strokes it started with");
}
await K.stop(); console.log(`P14 Cup handicaps: ${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0);
