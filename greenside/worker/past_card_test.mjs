// Package 15, item 7 — Add a past round is one card. Turning the Simulator round switch, the holes or the kind of entry,
// in any order and any number of times, loses nothing; and what each kind of round counts for has not changed.
import * as M from "../past_bundle.mjs";
import { CARDS, PAR, SI } from "./fixtures/sim_cards.mjs";
let pass = 0, fail = 0; const T = (n, c, d) => { if (c) pass++; else { fail++; console.log("FAIL:", n, d === undefined ? "" : JSON.stringify(d).slice(0, 400)); } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b), NUMS = PAR.map((_, i) => i + 1), at = (y, m, d) => new Date(y, m - 1, d, 12).getTime();
const DAY = "2026-08-02", TODAY = "2026-12-27", WHEN = at(2026, 8, 2), SAVE = { whenTs: WHEN, name: "Ana", acct: "a1" };
// yardages a real card could print: a par 3 at 303 yards is a card in doubt, which the handicap estimate leaves out (P15)
const part = (layout, from, to) => ({ id: "c1", version: "7", name: "Alder Creek", holeNums: NUMS.slice(from, to), pars: PAR.slice(from, to), parsComplete: true, si: SI.slice(from, to), yards: NUMS.slice(from, to).map((n) => ({ 3: 150, 4: 300, 5: 500 })[PAR[n - 1]] + n), teeName: "Blue", rating: layout === "18" ? 71.2 : null, slope: layout === "18" ? 128 : null, layout, holes: to - from });
const sides = { 18: part("18", 0, 18), front9: part("front9", 0, 9), back9: part("back9", 9, 18) }, course = (l) => ({ ...sides[l], sides });
const choose = (c, pick, sim) => M.setCourse(c, M.planCourse(c, pick, sim, false), sim);
const fill = (c, scores) => ({ ...c, rows: c.rows.map((r, i) => (i ? r : NUMS.reduce((x, n) => (scores[n] ? M.withScore(x, n, scores[n]) : x), r))) });
const row = (c, fn) => ({ ...c, rows: c.rows.map((r, i) => (i === c.me ? fn(r) : r)) });
const SCORES = Object.fromEntries(PAR.map((p, i) => [i + 1, p + (i % 3 === 0 ? 1 : 0)]));

// ---- 1. every combination of switch, holes and entry, walked twice, with everything filled in
{
  let c = choose(M.newCard("18", "Ana"), course("18"), false); c = fill(c, SCORES);
  c = row(c, (r) => M.withStat(M.withStat(r, 1, (s) => { s.putts = 2; s.fir = true; }), 12, (s) => { s.putts = 1; s.fir = false; s.fwMiss = "L"; }));
  c = row(c, (r) => M.withStat(r, 5, (s) => { s.gir = true; })); c = { ...c, platform: "Studio 9", mulligans: true };
  const full = Object.values(SCORES).reduce((a, b) => a + b, 0);
  const seen = {}; let steps = 0;
  const combos = []; for (const sim of [false, true]) for (const side of ["18", "front", "back"]) for (const mode of ["holes", "total"]) combos.push({ sim, side, mode });
  for (let lap = 0; lap < 2; lap++) for (const from of combos) for (const to of combos) {   // every combination reached from every other
    for (const k of [from, to]) {
      c = M.setMode(M.setSide(c, k.side), k.mode); steps++;
      const rec = M.recordOf(c, k.sim, { ...SAVE, code: "x" }, WHEN), id = JSON.stringify(k);
      const s = JSON.stringify({ holes: M.holesOf(c, k.sim), shown: M.shownHoles(c, k.sim), rec }); if (seen[id] === undefined) seen[id] = s; else if (seen[id] !== s) { T(`${id} saves the same thing every time it is reached`, false, [seen[id].slice(0, 200), s.slice(0, 200)]); }
    }
  }
  T("576 changes between the twelve combinations, each saving the same every time", steps === 576 && Object.keys(seen).length === 12);
  T("the scores, statistics, course and settings are all still there", eq(c.rows[0].scores, SCORES) && c.rows[0].stats[1].putts === 2 && c.rows[0].stats[12].fwMiss === "L" && c.rows[0].stats[5].gir === true && c.platform === "Studio 9" && c.mulligans === true && c.course === "Alder Creek" && c.teeName === "Blue");
  const rec = (sim, side, mode) => JSON.parse(seen[JSON.stringify({ sim, side, mode })]).rec;
  const o18 = rec(false, "18", "holes"), oF = rec(false, "front", "holes"), oB = rec(false, "back", "holes"), oT = rec(false, "18", "total"), s18 = rec(true, "18", "holes"), sB = rec(true, "back", "holes"), sT = rec(true, "18", "total");
  T("outdoor 18: hole scores, par, stroke index, yards, tee and rating as before", eq(o18.scores.ip1, SCORES) && eq(o18.course.map((h) => h.par), PAR) && eq(o18.course.map((h) => h.si), SI) && o18.course[4].yards === 305 && o18.teeName === "Blue" && o18.teeRating === 71.2 && o18.teeSlope === 128 && o18.courseLayout === "18" && !("totalOnly" in o18) && !("enteredPar" in o18));
  T("a green marked by hand exists only on a simulator round", o18.stats.ip1[5] === undefined && s18.sim.stats[5].gir === true);
  T("a nine keeps its own hole numbers and never the eighteen's rating", eq(oF.holeNums, NUMS.slice(0, 9)) && eq(oB.holeNums, NUMS.slice(9)) && oB.courseLayout === "back9" && oB.teeRating === undefined && oB.stats.ip1[12].fwMiss === "L" && oB.stats.ip1[1] === undefined && eq(Object.keys(oB.scores.ip1).map(Number), NUMS.slice(9)));
  T("simulator: the same scores, par and tee, sealed", eq(s18.sim.scores, SCORES) && eq(s18.sim.course.map((h) => h.par), PAR) && s18.teeName === "Blue" && s18.course.length === 0 && eq(s18.scores, {}) && s18.sim.platform === "Studio 9" && eq(sB.sim.course.map((h) => h.num), NUMS.slice(9)));
  T("total only starts from a full card, in both kinds", oT.totalOnly.gross === full && sT.sim.gross === full);
  T("a total holds no hole figures: nothing is spread, no par is made up", eq([oT.course, oT.scores, oT.stats, oT.holeNums], [[], {}, {}, []]) && !("par" in oT.totalOnly) && !("par" in sT.sim));
  // what each counts for
  T("outdoor holes count toward the handicap; no other kind does", [o18, oF, oB].every((r) => M.H.eligibleForHandicap(r)) && [oT, s18, sB, sT].every((r) => !M.H.eligibleForHandicap(r) && M.roundDiffs([r]).length === 0));
  T("an outdoor total and every simulator round give no outdoor statistics", [oT, s18, sB, sT].every((r) => M.roundMetrics(r) == null), [oT, s18].map((r) => M.roundMetrics(r)));
  // reopened for correction
  for (const [n, r, sim] of [["outdoor 18", o18, false], ["outdoor back", oB, false], ["outdoor total", oT, false], ["simulator 18", s18, true], ["simulator back", sB, true], ["simulator total", sT, true]]) {
    const back = M.cardFromRecord(r), again = M.recordOf(back, sim, { ...SAVE, orig: r }, WHEN + 1000);
    const pickOf = (x) => ({ code: x.code, me: x.me, sc: x.scores, st: x.stats, co: x.course, nums: x.holeNums, tee: x.teeName, id: x.courseId, l: x.courseLayout, tr: x.teeRating, tot: x.totalOnly, sim: x.sim, ex: x.handicapExcluded });
    T(`${n}: reopened and saved unchanged, it is the same round`, eq(pickOf(JSON.parse(JSON.stringify(again))), pickOf(JSON.parse(JSON.stringify(r)))) && again.savedAt > r.savedAt, [pickOf(again), pickOf(r)]);
  }
  { const m = { ...course("18"), id: "osm_w77", fromMap: true }, x = M.recordOf(choose(fill(M.newCard("18", "Ana"), SCORES), m, false), false, SAVE), y = M.recordOf(choose(fill(M.newCard("18", "Ana"), SCORES), course("18"), false), false, SAVE); T("a past round on a course only the map knows is marked, points at no saved course and stays out of the handicap; on a scorecard it counts", x.cardFrom === "map" && !x.courseId && !M.H.eligibleForHandicap(x) && !y.cardFrom && !!y.courseId && M.H.eligibleForHandicap(y)); }
  { const b = M.recordOf(M.setMode(M.setSide(c, "back"), "total"), false, SAVE); T("a back nine total reopens as the back nine", M.cardFromRecord(b).side === "back" && M.cardFromRecord(M.recordOf(M.setMode(M.setSide(c, "back"), "total"), true, SAVE)).side === "back"); }
  // corrected into the other kind of entry, and back
  const hole = M.recordOf(M.setMode(M.cardFromRecord(o18), "total"), false, { ...SAVE, orig: o18 }, WHEN + 1); T("a hole card saved as a total keeps its identity and stops counting", hole.code === o18.code && hole.totalOnly.gross === full && hole.course.length === 0 && !M.H.eligibleForHandicap(hole));
  const c2 = fill(M.setMode(M.cardFromRecord(hole), "holes"), SCORES), full2 = M.recordOf(choose(c2, course("18"), false), false, { ...SAVE, orig: hole }, WHEN + 2);
  T("and with its holes entered it counts again", full2.code === o18.code && !("totalOnly" in full2) && !("handicapExcluded" in full2) && M.H.eligibleForHandicap(full2) && eq(full2.scores[full2.me], SCORES), full2);
  const nine = M.recordOf(M.setSide(M.cardFromRecord(o18), "front"), false, { ...SAVE, orig: o18 }, WHEN + 1); T("a saved 18 corrected to its front nine has nine holes everywhere", nine.course.length === 9 && nine.holeNums.length === 9 && Object.keys(nine.scores.ip1).length === 9 && nine.teeRating === undefined);
}

// ---- 2. a total that was typed is not replaced by the card, and an untouched one follows it
{
  let c = fill(M.newCard("18", "Ana"), SCORES); c = M.setMode(c, "total"); const g = c.rows[0].gross; c = M.setMode(c, "holes"); c = row(c, (r) => M.withScore(r, 1, SCORES[1] + 1)); c = M.setMode(c, "total");
  T("the offered total follows the card", Number(c.rows[0].gross) === Number(g) + 1);
  c = row(c, (r) => ({ ...r, gross: "99" })); c = M.setMode(M.setMode(c, "holes"), "total"); T("a typed one stays", c.rows[0].gross === "99");
}

// ---- 3. par: only the course's own par counts
{
  let c = fill(M.newCard("18", "Ana"), SCORES); T("no par is made up", M.recordOf(c, false, SAVE).course.every((h) => h.par == null) && M.shownHoles(c, false).every((h) => h.par == null));
  NUMS.forEach((n) => { c = M.withPar(c, M.shownHoles(c, true), n, PAR[n - 1]); });
  const out = M.recordOf(c, false, SAVE), sim = M.recordOf(c, true, SAVE);
  T("par typed by hand is on both cards", eq(M.shownHoles(c, false), M.shownHoles(c, true)) && eq(sim.sim.course.map((h) => h.par), PAR) && eq(Object.values(out.enteredPar), PAR));
  T("but makes no outdoor round count, for a new or an older app", out.course.every((h) => h.par == null) && out.parKnown === false && !M.H.eligibleForHandicap(out));
  T("it is shown again on the saved card and when corrected", eq(M.withTypedPar(out).course.map((h) => h.par), PAR) && eq(M.shownHoles(M.cardFromRecord(out), false).map((h) => h.par), PAR));
  c = choose(c, course("18"), false); T("choosing the course brings its par, and the round counts", !M.ownPar(c, NUMS) && M.H.eligibleForHandicap(M.recordOf(c, false, SAVE)));
  const e = M.withPar(c, M.shownHoles(c, false), 3, 6), r = M.recordOf(e, false, SAVE); T("changing the course's par is allowed, shown, and stops the round counting", M.ownPar(e, NUMS) && M.shownHoles(e, false)[2].par === 6 && !M.H.eligibleForHandicap(r));
  T("typing the course's own par is not a change", !M.ownPar(M.withPar(c, M.shownHoles(c, false), 3, PAR[2]), NUMS));
  const patchy = { ...course("18"), sides: undefined, pars: PAR.map((p, i) => (i < 15 ? p : null)), parsComplete: false }; const p = M.recordOf(choose(fill(M.newCard("18", "Ana"), SCORES), patchy, false), false, SAVE); T("a course with gaps in its par keeps the gaps", p.course[17].par === null && p.course[0].par === PAR[0] && !M.H.eligibleForHandicap(p));
}

// ---- 4. choosing a course never drops or moves a score unasked
{
  const nine = Object.fromEntries(NUMS.slice(0, 9).map((n) => [n, SCORES[n]]));
  const typed = fill(M.newCard("front", "Ana"), nine), p = M.planCourse(typed, course("back9"), false, false); T("nine typed scores and a back nine: they move to 10-18, with their statistics", p.move && !p.ask); const moved = M.setCourse(row(typed, (r) => M.withStat(r, 2, (s) => { s.putts = 1; })), M.planCourse(row(typed, (r) => M.withStat(r, 2, (s) => { s.putts = 1; })), course("back9"), false, false), false);
  T("each to its place", moved.side === "back" && moved.rows[0].scores[10] === SCORES[1] && moved.rows[0].scores[18] === SCORES[9] && moved.rows[0].scores[1] === undefined && moved.rows[0].stats[11].putts === 1);
  T("a scanned card asks first", M.planCourse(typed, course("back9"), false, true).ask);
  const all = fill(M.newCard("18", "Ana"), SCORES), q = M.planCourse(all, course("back9"), false, false); T("eighteen scores and a back nine: asks, naming the nine left out", q.ask && !q.move && eq(q.drops, NUMS.slice(0, 9)));
  const cut = M.setCourse(all, q, false); T("and going back to 18 has them all, with the course's full card", eq(M.setSide(cut, "18").rows[0].scores, SCORES) && M.H.eligibleForHandicap(M.recordOf(M.setSide(cut, "18"), false, SAVE)) && M.recordOf(M.setSide(cut, "18"), false, SAVE).teeRating === 71.2);
  const a = choose(all, course("18"), false); T("another course asks when there are scores", M.planCourse(a, { ...course("18"), id: "c2" }, false, false).ask && M.planCourse(a, { ...course("18"), id: "c2" }, true, false).ask && !M.planCourse(M.newCard("18", "Ana"), course("18"), false, false).ask);
  const name = { id: null, version: null, name: "Moon Base", holeNums: NUMS.slice(0, 9), pars: null, parsComplete: false, si: null, yards: null, layout: "9", holes: 9 }; T("a name on its own keeps the holes chosen here", choose(M.newCard("back", "Ana"), name, true).side === "back" && choose(M.newCard("back", "Ana"), name, false).side === "back");
  const six = { ...course("18"), sides: undefined, holeNums: [1, 2, 3, 4, 5, 6], pars: PAR.slice(0, 6), si: SI.slice(0, 6), yards: null, holes: 6 }; const s = choose(M.newCard("18", "Ana"), six, false); T("a six-hole course shows six holes outdoors", eq(M.holesOf(s, false), six.holeNums) && M.recordOf(fill(s, SCORES), false, SAVE).course.length === 6);
}

// ---- 5. pictures: several golfers, unread scores, and the switch turned after reading
{
  const scan = M.readSimReply(CARDS.find((c) => c.id === "wide-three").reply); let c = M.cardFromSimScan(scan); T("three golfers: nobody is chosen for the golfer", c.me === null && /which golfer is you/i.test(M.pastProblem(c, true, DAY, TODAY)) && M.recordOf(c, true, SAVE) === null);
  c = M.chooseMe(c, 1); const sim = M.recordOf(c, true, SAVE), out = M.recordOf(c, false, SAVE); T("a simulator round holds their own row only", !JSON.stringify(sim).includes(scan.players[0].name) && Object.keys(sim.sim.scores).length === 18); T("turned off, it is the whole card with them marked", out.players.length === 3 && out.me === "ip2" && eq(out.scores.ip2, sim.sim.scores));
  const rv = M.normalizeScan({ course: "Alder Creek", players: [{ name: "Ana", scores: [5, 4, 0, 4, 4, 5, 4, 3, 4] }, { name: "Ben", scores: [5, 0, 4, 4, 4, 5, 4, 3, 4] }] }, { holes: 9 }); let b = M.chooseMe(M.cardFromReview(rv, "back"), 0);
  T("a finished back nine read as holes 10-18; unread cells stay blank and marked", b.rows[0].scores[10] === 5 && b.rows[0].scores[12] === undefined && b.rows[0].unsure[12] === true);
  T("outdoors both golfers' unread scores must be looked at, on a simulator only their own", /highlighted scores/.test(M.pastProblem(b, false, DAY, TODAY)) && /highlighted score first/.test(M.pastProblem(b, true, DAY, TODAY)));
  b = row(b, (r) => M.withScore(r, 12, 4)); T("then the simulator round is ready and the outdoor one is not", M.pastProblem(b, true, DAY, TODAY) === "" && M.pastProblem(b, false, DAY, TODAY) !== "");
}

// ---- 6. what stops a round reads the same for both
{
  const e = M.newCard("18", "Ana"), bad = row(fill(e, { 1: 2 }), (r) => M.withStat(r, 1, (s) => { s.putts = 3; })), tot = (g, p = "") => row(M.setMode(e, "total"), (r) => ({ ...r, gross: g, parTotal: p }));
  for (const [n, c, want] of [["nothing entered", e, /at least one score/], ["more putts than strokes", bad, /Putts are more than strokes on hole 1\b/], ["no total", tot(""), /Enter your total/], ["31 for 18", tot("31"), /Check the total for 18/], ["par 12 for 18", tot("90", "12"), /Check the par/], ["ready", tot("90", "72"), /^$/]]) T(`${n}: the same answer outdoors and on a simulator`, want.test(M.pastProblem(c, false, DAY, TODAY)) && M.pastProblem(c, false, DAY, TODAY) === M.pastProblem(c, true, DAY, TODAY), M.pastProblem(c, false, DAY, TODAY));
  T("not a date in the future, or none", /future/.test(M.pastProblem(fill(e, SCORES), false, "2026-12-28", TODAY)) && /date/.test(M.pastProblem(fill(e, SCORES), true, "", TODAY)));
}

// ---- 7. the same round twice
{
  const c = choose(fill(M.newCard("18", "Ana"), SCORES), course("18"), false), t = M.setMode(c, "total"), full = { ...M.recordOf(c, false, SAVE), code: "imp_1" }, total = { ...M.recordOf(t, false, SAVE), code: "imp_2" }, sim = { ...M.recordOf(c, true, SAVE), code: "sim_1" };
  const find = (k, isSim, list, o = SAVE) => M.findPastDuplicate(k, M.recordOf(k, isSim, { ...o, code: "draft" }), isSim, list);
  T("the same card: may update the one entered before", find(c, false, [full])?.update === true); T("a total never replaces the card with its holes", find(t, false, [full])?.holes === true && find(t, false, [full]).update === false); T("the holes may replace a total", find(c, false, [total])?.update === true); T("the same total twice", find(t, false, [total])?.update === true);
  T("a round played in GS2 is mentioned, never replaced", find(c, false, [{ ...full, code: "ABCD", source: "casual" }])?.update === false); T("another day, another golfer's account, or the other kind of round is not the same", !find(c, false, [full], { ...SAVE, whenTs: at(2026, 8, 3) }) && !find(c, false, [{ ...full, acct: "b2" }]) && !find(c, false, [sim]) && !find(c, true, [full]));
}
console.log(`past card: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
