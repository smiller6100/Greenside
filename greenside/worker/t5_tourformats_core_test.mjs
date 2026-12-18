// WS-T5 — PURE rules for T3 (shotgun play-order navigation) and T4 (match play knockout, team stroke play):
// src/lib/tourMatch.ts, src/lib/tourTeams.ts, src/lib/holeNav.ts playStep/playPos, cleanConfig format fields.
// Build + run from greenside/:
//   npx esbuild worker/_t5_entry.ts --bundle --format=esm --outfile=t5formats_bundle.mjs && node worker/t5_tourformats_core_test.mjs
const M = await import("../t5formats_bundle.mjs");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
console.log("T5 tournament formats (pure): play order, knockout, teams");
const NUMS = Array.from({ length: 18 }, (_, i) => i + 1);
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
const COURSE = { holeNums: NUMS, pars: PARS, si: SI };

// ---- play-order navigation (shotgun / two tees)
{
  const walk = (start) => { const seq = [start]; let i = start; for (let k = 0; k < 30; k++) { const n = M.playStep(i, 18, start, 1); if (n === i) break; seq.push(n); i = n; } return seq; };
  const s13 = walk(13);
  ok(s13.length === 18 && s13[0] === 13 && s13[5] === 0 && s13[17] === 12, "start on hole 14: next runs 14..18 then wraps to 1..13 and stops on 13");
  ok(M.playStep(17, 18, 13, 1) === 0, "next after hole 18 is hole 1 for a hole-14 start");
  ok(M.playStep(12, 18, 13, 1) === 12, "the hole before the start is the last hole (no next)");
  ok(M.playStep(13, 18, 13, -1) === 13 && M.playStep(0, 18, 13, -1) === 17, "previous stops at the starting hole; previous from 1 goes back to 18");
  ok(M.playStep(17, 18, 0, 1) === 17 && M.playStep(0, 18, 0, -1) === 0 && M.playStep(4, 18, 0, 1) === 5, "a first-tee start is unchanged (no wrap)");
  ok(M.playPos(13, 18, 13) === 1 && M.playPos(0, 18, 13) === 6 && M.playPos(12, 18, 13) === 18, "progress position follows the play order");
  ok(M.playStep(8, 9, 4, 1) === 0 && M.playPos(3, 9, 4) === 9, "nine-hole shotgun wraps too");
}

// ---- config
{
  const c = M.cleanConfig({ match: { allowance: 90, method: "full", seeding: "random" } }, M.DEFAULT_CONFIG);
  ok(c.match && c.match.allowance === 90 && c.match.method === "full" && c.match.seeding === "random" && c.team === null && c.allowance === 100 && c.cut === null, "match rule cleaned; stroke allowance neutral, no cut");
  const t = M.cleanConfig({ team: { kind: "scramble", size: 4 }, rounds: 3 }, M.DEFAULT_CONFIG);
  // T6 — corrected: team events may run over several rounds now (the old assertion required the one-round cap)
  ok(t.team && t.team.allowance.join() === "25,20,15,10" && t.rounds === 3 && t.laterRounds.length === 2 && t.match === null && t.cut === null, "four-person scramble gets 25/20/15/10; three rounds kept, no cut (T6)");
  ok(M.cleanTeam({ kind: "fourball", size: 4 }).size === 2 && M.cleanTeam({ kind: "fourball" }).allowance[0] === 85, "better ball: two-person, 85%");
  ok(M.cleanTeam({ kind: "scramble" }).allowance.join() === "35,15" && M.cleanTeam({ kind: "aggregate", allowance: [100] }).allowance[0] === 100, "two-person scramble 35/15; allowance configurable");
  ok(M.cleanTeam({ kind: "nope" }) === null && M.cleanMatch(null) === null, "junk format rules are dropped");
  const both = M.cleanConfig({ match: {}, team: { kind: "fourball" } }, M.DEFAULT_CONFIG);
  ok(!!both.team && both.match === null, "match and team are exclusive (the team rule given last wins)");
}

// ---- seeding
{
  const es = [{ pid: "a", createdAt: 1, hcpIndex: 12 }, { pid: "b", createdAt: 2, hcpIndex: 3 }, { pid: "c", createdAt: 3, hcpIndex: null }, { pid: "d", createdAt: 4, hcpIndex: 3 }];
  ok(M.seedOrder(es, "handicap").join() === "b,d,a,c", "handicap seeding: lowest index first, entry order breaks ties, no index last");
  ok(M.seedOrder(es, "entry").join() === "a,b,c,d", "entry-order seeding");
  ok(M.seedOrder(es, "random", 9).join() === M.seedOrder(es, "random", 9).join() && M.seedOrder(es, "random", 9).length === 4, "random seeding is reproducible from its seed");
  ok(M.seedOrder(es, "manual", 1, ["d", "x", "d", "a"]).join() === "d,a,b,c", "manual seeds: listed first (unknown/duplicates ignored), the rest in entry order");
}

// ---- knockout from cards
const card = (v) => Object.fromEntries(NUMS.map((n, i) => [n, typeof v === "function" ? v(n, i) : v]));
{
  const seeds = ["s1", "s2", "s3", "s4", "s5", "s6"]; // 6 -> 8 bracket, byes to seeds 1 and 2
  const rule = { allowance: 100, method: "low", seeding: "handicap" };
  const ch = Object.fromEntries(seeds.map((p) => [p, 0]));
  let scores1 = {};
  const ctx = (sc) => (round) => (round === 1 ? { course: COURSE, scores: sc, courseHcp: ch } : null);
  let b = M.computeBracket({ seeds, decisions: {}, rule, ctx: ctx(scores1) });
  ok(b.rounds === 3 && b.size === 8 && b.names.join() === "Quarter-finals,Semi-finals,Final", "six golfers -> 8-draw, three rounds named");
  const r1 = b.matches[0];
  ok(r1.filter((m) => m.bye).length === 2 && r1.find((m) => m.a === "s1").bye && r1.find((m) => m.a === "s2" || m.b === "s2").bye, "byes go to the top two seeds");
  ok(b.matches[1].some((m) => m.a === "s1") && b.matches[1].some((m) => m.a === "s2" || m.b === "s2"), "bye winners appear in the next round at once");
  ok(M.openMatches(b, 1).length === 2, "two first-round matches to play");
  const g = M.matchGroups(b, 1);
  ok(new Set(Object.values(g)).size === 4 && g.s4 === g.s5 && g.s3 === g.s6 && g.s1 !== g.s2, "groups: one per match, then one per bye golfer");
  // s4 v s5: s4 wins 1..5 then halves -> 5&4 closed out early; s3 v s6 halved over 18
  scores1 = { s4: card((n) => (n <= 5 ? 3 : 4)), s5: card(4) };
  for (const n of [15, 16, 17, 18]) { delete scores1.s4[n]; delete scores1.s5[n]; }
  scores1.s3 = card(4); scores1.s6 = card(4);
  b = M.computeBracket({ seeds, decisions: {}, rule, ctx: ctx(scores1) });
  const m45 = b.matches[0].find((m) => m.a === "s4" || m.b === "s4");
  ok(m45.winner === "s4" && m45.label === "5&4", "match closed out 5&4 from the cards (holes 15-18 never played)");
  const m36 = b.matches[0].find((m) => m.a === "s3");
  ok(!m36.winner && m36.needs === "decision" && m36.label === "Halved", "halved over 18 needs extra holes");
  ok(M.openMatches(b, 1).length === 1, "round 1 cannot complete while a match is halved");
  // extra-hole result recorded by the committee
  const dec = { [m36.id]: { how: "extra-holes", winner: "s6", holes: 20, at: 1, by: "x" } };
  b = M.computeBracket({ seeds, decisions: dec, rule, ctx: ctx(scores1) });
  const m36b = b.matches[0].find((m) => m.a === "s3");
  ok(m36b.winner === "s6" && m36b.label === "Won at the 20th", "extra holes settle the halve (won at the 20th)");
  ok(M.openMatches(b, 1).length === 0 && M.losersOf(b, 1).sort().join() === "s3,s5", "round 1 decided: losers out");
  const sf = b.matches[1];
  ok(sf.every((m) => m.a && m.b) && M.matchGroups(b, 2)[sf[0].a] === "1", "semi-final pairings follow the bracket");
  // extra-holes decision on a match that is NOT halved is ignored
  const bad = { [m45.id]: { how: "extra-holes", winner: "s5", holes: 19, at: 1, by: "x" } };
  ok(M.computeBracket({ seeds, decisions: bad, rule, ctx: ctx(scores1) }).matches[0].find((m) => m.id === m45.id).winner === "s4", "an extra-holes result cannot overturn a match won on the card");
  // concession beats a live state
  const live = { s3: card(4), s6: card(4) }; for (const n of NUMS.slice(6)) { delete live.s3[n]; delete live.s6[n]; }
  const con = { [m36.id]: { how: "concession", winner: "s3", conceded: "s6", at: 1, by: "x" } };
  const bc = M.computeBracket({ seeds, decisions: con, rule, ctx: ctx(live) });
  ok(bc.matches[0].find((m) => m.a === "s3").winner === "s3" && bc.matches[0].find((m) => m.a === "s3").label === "Conceded", "a concession decides a live match");
  ok(M.progressOf(b, "s3") === "Out in the Quarter-finals" && M.progressOf(b, "s1") === "In the Semi-finals", "progress words for golfers");
}
{
  // handicap strokes: 100% of the difference off the lower handicap
  const seeds = ["lo", "hi"];
  const rule = { allowance: 100, method: "low", seeding: "handicap" };
  const sc = { lo: card(4), hi: card(5) };
  const b = M.computeBracket({ seeds, decisions: {}, rule, ctx: () => ({ course: COURSE, scores: sc, courseHcp: { lo: 0, hi: 18 } }) });
  ok(b.rounds === 1 && b.matches[0][0].label === "Halved" && b.champion === null, "two golfers: a final; 18 strokes of difference halve every hole");
  const b2 = M.computeBracket({ seeds, decisions: {}, rule: { ...rule, allowance: 50 }, ctx: () => ({ course: COURSE, scores: sc, courseHcp: { lo: 0, hi: 18 } }) });
  ok(b2.champion === "lo", "50% allowance: the lower handicap wins");
  const b3 = M.computeBracket({ seeds: ["a", "b", "c"], decisions: {}, rule, ctx: () => null });
  ok(b3.matches[0].filter((m) => m.bye).length === 1 && b3.matches[0].find((m) => !m.bye).label === "", "three golfers: one bye; unstarted match has no label");
}

// ---- teams
{
  const groupOf = { a: "1", b: "1", c: "1", d: "1", e: "2", f: "2" };
  const seat = { d: 1, a: 2, c: 3, b: 4 };
  const teams = M.teamsFromGroups(groupOf, seat, 2);
  ok(teams.map((t) => t.id + ":" + t.pids.join("")).join(" ") === "1A:da 1B:cb 2A:ef", "teams are formed from seats inside each group");
  const holes = NUMS.map((num, i) => ({ num, par: PARS[i], si: SI[i] }));
  const fb = M.cleanTeam({ kind: "fourball" });
  const sc = { a: card(5), d: card((n) => (n === 1 ? 3 : 6)), c: card(4), b: card(4) };
  let rows = M.computeTeamBoard({ holes, teams: teams.slice(0, 2), rule: fb, scores: sc, courseHcp: { a: 0, b: 0, c: 0, d: 0 }, competition: "gross" });
  const da = rows.find((r) => r.id === "1A"), cb = rows.find((r) => r.id === "1B");
  ok(da.gross === 3 + 17 * 5 && cb.gross === 72 && cb.pos === 1 && da.pos === 2, "better ball takes the lower score per hole");
  const strokes = M.teamStrokes(fb, { a: 20, d: 10 }, ["a", "d"]);
  ok(strokes.per.a === 17 && strokes.per.d === 9 && strokes.team === null, "85% of each course handicap (rounded)");
  rows = M.computeTeamBoard({ holes, teams: [teams[0]], rule: fb, scores: { a: card(5), d: card(5) }, courseHcp: { a: 20, d: 0 }, competition: "net" });
  ok(rows[0].net === 90 - 17 && rows[0].toPar === 90 - 17 - 72, "net better ball uses each partner's strokes");
  const ag = M.cleanTeam({ kind: "aggregate" });
  const half = { a: card(4), d: card(4) }; delete half.d[18];
  rows = M.computeTeamBoard({ holes, teams: [teams[0]], rule: ag, scores: half, courseHcp: {}, competition: "gross" });
  ok(rows[0].thru === 17 && rows[0].gross === 17 * 8 && !rows[0].complete, "aggregate counts a hole only when every partner has a score");
  rows = M.computeTeamBoard({ holes, teams: [teams[0]], rule: ag, scores: half, courseHcp: {}, competition: "gross", out: (p) => p === "d" });
  ok(rows[0].out && rows[0].posLabel === "NR", "aggregate team with a partner out has no result");
  const sr = M.cleanTeam({ kind: "scramble" });
  const t2 = M.teamStrokes(sr, { a: 10, d: 20 }, ["a", "d"]);
  ok(t2.team === Math.round(10 * 0.35 + 20 * 0.15), "two-person scramble team handicap 35% low + 15% high");
  const t4 = M.teamStrokes(M.cleanTeam({ kind: "scramble", size: 4 }), { a: 4, b: 8, c: 12, d: 16 }, ["d", "c", "b", "a"]);
  ok(t4.team === Math.round(4 * .25 + 8 * .2 + 12 * .15 + 16 * .1), "four-person scramble 25/20/15/10 lowest first");
  const scr = { a: card(4), d: {} }; scr.d[3] = 2; scr.a[3] = 3;
  rows = M.computeTeamBoard({ holes, teams: [teams[0]], rule: sr, scores: scr, courseHcp: { a: 0, d: 0 }, competition: "gross" });
  ok(rows[0].gross === 17 * 4 + 2 && rows[0].conflicts.join() === "3", "scramble: lowest recorded team score counts and a disagreement is flagged");
  ok(M.teamName(["Ava Reed", "Ben Cole"]) === "Reed / Cole" && M.teamName(["Cher"]) === "Cher", "team name from surnames");
  const tie = M.computeTeamBoard({ holes, teams: [{ id: "1A", group: "1", pids: ["a"] }, { id: "1B", group: "1", pids: ["b"] }], rule: ag, scores: { a: card(4), b: card(4) }, courseHcp: {}, competition: "gross" });
  ok(tie.every((r) => r.posLabel === "T1"), "tied teams share the position");
}

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
