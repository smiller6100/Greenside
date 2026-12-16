// Tournaments T0/T1 — pure competition-rules layer (src/lib/tournament.ts): lifecycle table, config cleaning,
// playing handicaps (WHS + allowance + cap), gross/net boards, to-par/thru, tied positions ("T3"), card-off
// tie-breaks (last 9/6/3/1, net fractions), flights, parallel gross + net. Build + run from greenside/:
//   npx esbuild src/lib/tournament.ts --bundle --format=esm --outfile=tourcore_bundle.mjs && node worker/t1_tournament_core_test.mjs
import * as T from "../tourcore_bundle.mjs";
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
console.log("T0/T1 tournament rules layer (pure)");

// ---- lifecycle ----
ok(T.canTransition("draft", "publish") && !T.canTransition("draft", "start"), "draft publishes; cannot start a draft");
ok(T.canTransition("registration", "start") && T.canTransition("published", "start"), "start from published or registration");
ok(T.canTransition("suspended", "resume") && !T.canTransition("in_progress", "resume"), "resume only from suspended");
ok(!T.canTransition("finalized", "cancel") && T.canTransition("finalized", "correct") && T.canTransition("corrected", "correct"), "final results: only correction, never cancel");
ok(T.isScoringOpen("in_progress") && T.isScoringOpen("resumed") && !T.isScoringOpen("suspended") && !T.isScoringOpen("finalized") && !T.isScoringOpen("registration"), "scoring open only while live");
ok(Object.keys(T.STATUS_LABEL).length === 9, "nine lifecycle states labelled");

// ---- config ----
const c = T.cleanConfig({ name: "  Club Champ  ", allowance: 140, maxHcp: -3, groupSize: 9, teeInterval: 1, format: "weird", flights: [{ name: "B", max: 18 }, { name: "A", max: 9 }, { name: "C", max: 30 }] });
ok(c.name === "Club Champ" && c.allowance === 100 && c.maxHcp === 0 && c.groupSize === 5 && c.teeInterval === 5 && c.format === "net", "config clamped to safe ranges; unknown format ignored");
ok(c.flights.map((f) => f.name).join() === "A,B,C" && c.flights[2].max === null, "flights sorted ascending; last band open-ended");
ok(T.publishProblems(T.cleanConfig({})).length === 3, "a blank event lists exactly three decisions to publish");
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
const course = T.cleanTourCourse({ name: "Wanaki", teeName: "Blue", holeNums: PARS.map((_, i) => i + 1), pars: PARS, si: SI, rating: 72.3, slope: 131 });
ok(course && T.publishProblems(T.cleanConfig({ name: "X", startsAt: Date.now(), course })).length === 0, "name + date + course = publishable");
ok(T.cleanTourCourse({ name: "Bad", holeNums: [1, 2, 3] }) === null, "a course must be 9 or 18 holes");
ok(T.publishProblems(T.cleanConfig({ name: "X", startsAt: 1, course: { ...course, si: null } })).some((p) => /stroke index/.test(p)), "net needs stroke indexes");
ok(T.publishProblems(T.cleanConfig({ name: "X", startsAt: 1, format: "gross", course: { ...course, si: null } })).length === 0, "gross-only does not need stroke indexes");

// ---- handicaps ----
let h = T.playingHandicap(10.2, course, 100, 54);
ok(h.courseHcp === Math.round(10.2 * 131 / 113 + 0.3) && h.playingHcp === h.courseHcp, "WHS course handicap (index x slope/113 + rating - par)");
h = T.playingHandicap(20, course, 85, 54);
ok(h.playingHcp === Math.round(Math.round(20 * 131 / 113 + 0.3) * 0.85), "85% allowance applied to the course handicap");
ok(T.playingHandicap(40, course, 100, 36).playingHcp === 36, "max handicap caps the playing handicap");
ok(T.playingHandicap(12, { ...course, rating: null, slope: null }, 100, 54).courseHcp === 12, "without rating/slope the index is used directly");
const plus = T.playingHandicap(-2, course, 100, 54);
ok(plus.courseHcp === Math.round(-2 * 131 / 113 + 0.3) && plus.playingHcp === plus.courseHcp && plus.playingHcp < 0, "plus index keeps a NEGATIVE (plus) course/playing handicap (WHS)");
ok(T.fmtHcp(-2) === "+2" && T.fmtHcp(12) === "12" && T.parseIndex("+2.4") === -2.4 && T.parseIndex("12.4") === 12.4 && T.parseIndex("") === null, "plus handicaps display as +N and parse from '+N'");
ok(T.playingHandicap(null, course, 100, 54).playingHcp === 0, "no index = scratch");
const bands = T.cleanFlights([{ name: "A", max: 9 }, { name: "B", max: null }]);
ok(T.flightFor(bands, 9) === "A" && T.flightFor(bands, 10) === "B" && T.flightFor([], 5) === null, "flight by playing handicap band");

// ---- boards ----
const holes = T.boardHoles(course);
const card = (deltas) => Object.fromEntries(PARS.map((p, i) => [i + 1, p + (deltas[i] || 0)]));
const zeros = Array(18).fill(0);
const e = (pid, name, playingHcp = 0, extra = {}) => ({ pid, name, status: "active", playingHcp, flight: null, penalty: 0, ...extra });
// A and B tie on 72 gross; B is better over the last 9 (A bogeys 18, birdies 1).
const aD = [...zeros]; aD[0] = -1; aD[17] = 1;
const scores = { A: card(aD), B: card(zeros), C: card(zeros.map((_, i) => (i < 3 ? 1 : 0))), D: { 1: 4, 2: 5, 3: 3 }, E: {}, F: card(zeros), G: card(zeros) };
const entries = [e("A", "Ava"), e("B", "Ben"), e("C", "Cal"), e("D", "Dee"), e("E", "Eve"), e("F", "Fay", 0, { status: "dq" }), e("G", "Gus", 0, { penalty: 2 })];
let b = T.computeBoard({ holes, entries, scores, competition: "gross" });
const row = (id) => b.rows.find((r) => r.pid === id);
ok(row("A").posLabel === "T1" && row("B").posLabel === "T1" && row("A").tied && row("D").posLabel === "T1", "live board: equal to-par share the position (T1) regardless of holes played");
ok(row("C").posLabel === "5" && row("C").toPar === 3, "standard competition ranking: 1, T1, T1, 4, 5");
ok(row("G").gross === 74 && row("G").toPar === 2 && row("G").posLabel === "4", "penalty strokes count in the total");
ok(row("D").thru === 3 && !row("D").complete && T.fmtThru(row("D")) === "3" && T.fmtThru(row("A")) === "F", "thru shown as holes played / F");
ok(row("E").posLabel === "" && b.rows.indexOf(row("E")) > b.rows.indexOf(row("C")), "not-started golfers listed after the ranked field, no position");
ok(row("F").posLabel === "DQ" && b.rows[b.rows.length - 1].pid === "F", "DQ listed last, no position, scores kept");
ok(T.fmtRelPar(row("A")) === "E" && T.fmtRelPar(row("E")) === "–", "to-par formatting (E / –)");
// official: card-off
b = T.computeBoard({ holes, entries, scores, competition: "gross", breakTies: true, tieBreak: "cardoff" });
ok(row("B").posLabel === "1" && row("A").posLabel === "2" && row("B").decidedBy === "last 9", "official card-off: last 9 decides A/B");
ok(row("D").pos === 3, "an incomplete card is never carded-off: it ranks after complete cards on the same score");
b = T.computeBoard({ holes, entries, scores, competition: "gross", breakTies: true, tieBreak: "shared" });
ok(row("A").posLabel === "T1" && row("B").posLabel === "T1", "shared tie-break keeps ties");
// last 6 / last 3 / last hole cascade
const s2 = { P: card(zeros), Q: card(zeros) };
s2.P[12] = PARS[11] + 1; s2.P[11] = PARS[10]; s2.Q[11] = PARS[10] + 1; // P loses on hole 12, Q loses on 11 (both in back nine, outside last 6)
let b2 = T.computeBoard({ holes, entries: [e("P", "P"), e("Q", "Q")], scores: s2, competition: "gross", breakTies: true });
ok(b2.rows[0].pos === 1 && b2.rows[1].pos === 1, "identical last 9/6/3/1 stays tied");
const s3 = { P: card(zeros), Q: card(zeros) };
s3.P[1] = PARS[0] + 1; s3.P[16] = PARS[15] - 1; // P: worse front, better 16 (inside last 6? 16 is in last 3)
s3.Q[2] = PARS[1] + 0;
b2 = T.computeBoard({ holes, entries: [e("P", "P"), e("Q", "Q")], scores: s3, competition: "gross", breakTies: true });
ok(b2.rows[0].pid === "P" && b2.rows[0].decidedBy === "last 9", "card-off favours the better back nine");
// net with handicap fractions
const s4 = { N1: card(zeros.map((_, i) => (i === 17 ? 1 : 0))), N2: card(zeros.map((_, i) => (i === 0 ? 1 : 0))) };
const nb = T.computeBoard({ holes, entries: [e("N1", "N1", 18), e("N2", "N2", 18)], scores: s4, competition: "net", breakTies: true });
ok(nb.rows[0].toPar === nb.rows[1].toPar && nb.rows[0].pid === "N2" && nb.rows[0].decidedBy === "last 9", "net card-off on the back nine (handicap fraction applied equally)");
ok(nb.rows[0].net === nb.rows[0].gross - 18, "net = gross - strokes received (golf.ts strokesOn)");

// ---- parallel competitions + flights ----
const fl = T.cleanFlights([{ name: "Championship", max: 9 }, { name: "Senior", max: null }]);
const fe = [e("A", "Ava", 4, { flight: "Championship" }), e("B", "Ben", 20, { flight: "Senior" }), e("C", "Cal", 6, { flight: "Championship" })];
const boards = T.computeBoards({ holes, entries: fe, scores, format: "both", flights: fl, tieBreak: "cardoff", breakTies: false });
ok(boards.length === 4 && boards.filter((x) => x.competition === "net").length === 2 && boards.filter((x) => x.competition === "gross").length === 2, "gross + net x two flights = four boards from ONE scorecard");
const champNet = boards.find((x) => x.competition === "net" && x.flight === "Championship");
ok(champNet.rows.length === 2 && champNet.rows.every((r) => r.flight === "Championship"), "flight board holds only its flight");
const g = boards.find((x) => x.competition === "gross" && x.flight === "Senior").rows[0], n = boards.find((x) => x.competition === "net" && x.flight === "Senior").rows[0];
ok(g.gross === n.gross && n.net === g.gross - 20, "the same card feeds gross and net (no second entry)");
ok(T.competitionsOf("net").join() === "net" && T.competitionsOf("both").join() === "net,gross", "format to competitions");
ok(T.teeTimeFor(1000, 10, 3) === 1000 + 20 * 60000 && T.teeTimeFor(null, 10, 2) === null, "tee time from first tee + interval");

// ---- plus handicaps on the board: strokes are GIVEN BACK from stroke index 18 down (WHS) ----
{
  const card = Object.fromEntries(PARS.map((p, i) => [i + 1, p]));
  const pb = T.computeBoard({ holes, entries: [e("P", "Pat Plus", -2)], scores: { P: card }, competition: "net" }).rows[0];
  ok(pb.gross === 72 && pb.net === 74 && pb.toPar === 2, "+2 golfer shooting level gross is +2 net (gives 2 strokes back)");
  const si17 = SI.indexOf(17) + 1, si18 = SI.indexOf(18) + 1, si1 = SI.indexOf(1) + 1;
  const one = (hole) => T.computeBoard({ holes: holes.filter((x) => x.num === hole), entries: [e("P", "Pat", -2)], scores: { P: { [hole]: 4 } }, competition: "net" }).rows[0].net;
  ok(one(si18) === 5 && one(si17) === 5 && one(si1) === 4, "strokes given back on the stroke index 18 and 17 holes only");
}

// ---- T2: multi-round config ----
{
  const mc = T.cleanConfig({ name: "Club Champ", startsAt: 1000, course, rounds: 2, cut: { after: 1, mode: "top", value: 4, competition: "gross" } });
  ok(mc.rounds === 2 && mc.laterRounds.length === 1 && mc.laterRounds[0].startsAt === 1000 + 86400000 && mc.laterRounds[0].course === null, "2 rounds: round 2 defaults to the next day on the same course");
  ok(mc.cut && mc.cut.after === 1 && mc.cut.mode === "top" && mc.cut.value === 4, "cut rule kept");
  ok(T.cleanConfig({ rounds: 1, cut: { after: 1 } }).cut === null, "no cut in a one-round event");
  ok(T.cleanConfig({ rounds: 3, cut: { after: 9, mode: "within", value: 10 } }).cut.after === 2, "cut is clamped to before the final round");
  ok(T.publishProblems(T.cleanConfig({ name: "X", startsAt: 5000, course, rounds: 2, laterRounds: [{ startsAt: 4000 }] })).some((p) => /Round 2 must start after/.test(p)), "later rounds must start after the previous round");
  const old = T.cleanConfig({}, { ...T.DEFAULT_CONFIG, rounds: undefined, laterRounds: undefined, cut: undefined, checkin: undefined });
  ok(old.rounds === 1 && old.laterRounds.length === 0 && old.cut === null && old.checkin === "warn", "a T0/T1 record normalizes to one round, no cut, check-in warn");
  ok(T.cleanConfig({ checkin: "require" }).checkin === "require" && T.cleanConfig({ checkin: "x" }).checkin === "warn", "check-in mode off/warn/require");
  const c2 = T.cleanTourCourse({ name: "Other", teeName: "Red", holeNums: PARS.map((_, i) => i + 1), pars: PARS, si: SI, rating: 69, slope: 120 });
  const mc2 = T.cleanConfig({ rounds: 2, laterRounds: [{ startsAt: 9e12, course: c2 }], course });
  ok(T.roundCourse(mc2, 2).name === "Other" && T.roundCourse(mc2, 1).name === "Wanaki", "per-round course/tee");
}

// ---- T2: aggregate standings, cut, playoff ----
{
  const card = (pid, offs) => Object.fromEntries(PARS.map((p, i) => [i + 1, p + (offs[i] || 0)]));
  const ents = ["A", "B", "C", "D", "E"].map((id) => ({ pid: id, name: "Golfer " + id, status: "active", flight: null, missedCut: false, playingHcp: 0 }));
  const zero = {}; for (const x of ents) zero[x.pid] = 0;
  const r1 = { n: 1, status: "complete", holes, hcp: zero, penalty: zero, scores: { A: card("A", [1]), B: card("B", []), C: card("C", [1, 1]), D: card("D", [2, 2, 2]), E: card("E", [1]) } };
  const r2 = { n: 2, status: "live", holes, hcp: zero, penalty: { ...zero, B: 2 }, scores: { A: card("A", [-1]), B: Object.fromEntries(Object.entries(card("B", [])).slice(0, 9)), C: card("C", []) } };
  const agg = T.computeAggregateBoard({ rounds: [r1, r2], entries: ents, competition: "gross" });
  const row = (id) => agg.rows.find((r) => r.pid === id);
  ok(row("A").toPar === 0 && row("A").rounds[0].toPar === 1 && row("A").rounds[1].toPar === -1, "R1 + R2 = total to par");
  ok(row("B").rounds[1].thru === 9 && row("B").thru === 9 && row("B").toPar === 2 && !row("B").complete, "a round in progress counts holes played (thru 9), penalties per round");
  ok(row("D").rounds[1].toPar === null && row("D").toPar === 6, "a golfer yet to start R2 keeps their R1 total");
  ok(row("A").pos === 1 && agg.rows[0].pid === "A", "aggregate leader first");
  const cutB = T.computeAggregateBoard({ rounds: [r1], entries: ents, competition: "gross" });
  const top = T.applyCut(cutB, { after: 1, mode: "top", value: 2, competition: "gross" });
  ok(top.made.has("B") && top.made.has("A") && top.made.has("E") && !top.made.has("C") && top.line === 1, "top 2 AND TIES make the cut (A, E tied 2nd)");
  const within = T.applyCut(cutB, { after: 1, mode: "within", value: 2, competition: "gross" });
  ok(within.made.size === 4 && !within.made.has("D"), "within 2 strokes of the lead");
  const withCut = T.computeAggregateBoard({ rounds: [r1, r2], entries: ents.map((x) => ({ ...x, missedCut: !top.made.has(x.pid) })), competition: "gross" });
  ok(withCut.rows.find((r) => r.pid === "C").posLabel === "MC" && withCut.rows.find((r) => r.pid === "D").posLabel === "MC" && withCut.rows.slice(-2).every((r) => r.posLabel === "MC"), "missed-cut golfers shown MC after the field");
  const cancelled = T.computeAggregateBoard({ rounds: [r1, { ...r2, status: "cancelled" }], entries: ents, competition: "gross" });
  ok(cancelled.rows.find((r) => r.pid === "A").toPar === 1 && cancelled.rows.find((r) => r.pid === "A").rounds[1].counted === false, "a cancelled round does not count (shortened event)");
  const short = T.computeAggregateBoard({ rounds: [{ ...r1, holes: holes.slice(0, 9) }], entries: ents, competition: "gross" });
  ok(short.rows.find((r) => r.pid === "D").toPar === 6 && short.rows.find((r) => r.pid === "A").complete, "a shortened round counts only the declared holes");
  // playoff
  const tiedRows = [{ pid: "A", status: "active", toPar: 0, complete: true, thru: 18 }, { pid: "B", status: "active", toPar: 0, complete: true, thru: 18 }, { pid: "C", status: "active", toPar: 2, complete: true, thru: 18 }];
  ok(T.playoffCandidates(tiedRows).join() === "A,B", "playoff candidates = tied for first with complete cards");
  ok(T.playoffCandidates([{ ...tiedRows[0] }, { ...tiedRows[1], complete: false }]).length === 0, "no playoff with an incomplete card");
  const rows = [{ pid: "A", pos: 1, posLabel: "1", tied: false, decidedBy: "last 9" }, { pid: "B", pos: 2, posLabel: "2", tied: false, decidedBy: "last 9" }, { pid: "C", pos: 3, posLabel: "3", tied: false, decidedBy: null }];
  const po = T.applyPlayoffs(rows, { id: "p", competition: "gross", flight: null, order: ["B", "A"], method: "sudden-death", detail: "", at: 1, by: "x" });
  ok(po[0].pid === "B" && po[0].pos === 1 && po[1].pos === 2 && po[0].decidedBy === "sudden-death playoff" && po[2].pid === "C" && po[2].pos === 3, "a recorded playoff overrides the card-off for first place");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
