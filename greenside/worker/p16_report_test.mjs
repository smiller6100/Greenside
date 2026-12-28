// Package 16 — the round report (src/lib/roundReport.ts), against hand-worked numbers. Run: node worker/p16_report_test.mjs
import * as R from "../p16_bundle.mjs";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const PARS = [4, 5, 3, 4, 4, 4, 3, 5, 4, 4, 5, 3, 4, 4, 4, 3, 5, 4], DAY = 86400000, T0 = Date.UTC(2026, 5, 1);
const COURSE = PARS.map((par, i) => ({ num: i + 1, par, si: i + 1, yards: 0 }));
let n = 0;
/** over: {hole: strokes over par}; every other hole is a par. putts: per hole (number or fn) or null; fw: fn(hole) */
const round = (day, over = {}, o = {}) => {
  const course = (o.course || COURSE).slice(0, o.holes || 18), sc = {}, st = {};
  for (const h of course) { if ((o.skip || []).includes(h.num)) continue; sc[h.num] = h.par + (over[h.num] ?? 0); const c = {}; const p = typeof o.putts === "function" ? o.putts(h.num) : o.putts; if (p != null) c.putts = p; const f = o.fw && h.par > 3 ? o.fw(h.num) : null; if (f) { c.fir = f === "hit"; if (f === "L" || f === "R") c.fwMiss = f; } if (Object.keys(c).length) st[h.num] = c; }
  return { code: "R" + (++n), me: "p1", savedAt: T0 + day * DAY, endedAt: T0 + day * DAY, courseName: "Lake Hills", courseId: "c_1", course, players: [{ id: "p1", name: "Ann", hcp: o.hcp ?? 10, hcpSet: o.hcp !== null }], scores: { p1: sc }, stats: { p1: st }, formats: { net: true }, handicapMode: "course", teamMode: "individual", source: "casual", env: "prod", eventId: "-", ...(o.x || {}) };
};
const bogeys = (k) => Object.fromEntries(Array.from({ length: k }, (_, i) => [i + 1, 1]));
const past = [round(1, bogeys(12), { putts: 2 }), round(2, bogeys(10), { putts: 2 }), round(3, bogeys(14), { putts: 2 }), round(4, bogeys(12), { putts: 2 })]; // +12 +10 +14 +12

{ // A. the headline: gross, to par, net, recent rounds, this course
  const me = round(10, bogeys(8), { putts: (h) => (h <= 6 ? 1 : 2) }), r = R.buildRoundReport(me, [me, ...past]);
  ok(r.gross === 72 + 8 && r.toPar === 8 && r.kind === "full18" && r.holes === 18, `gross and to par (${r.gross} ${r.toPar})`);
  ok(r.net.score === 80 - 10 && r.net.toPar === -2, `net uses the round's own strokes: ten on a ten handicap (${JSON.stringify(r.net)})`);
  ok(r.recent.n === 4 && r.recent.avg === 12 && r.recent.diff === -4, `four earlier 18s average +12, so four better (${JSON.stringify(r.recent)})`);
  ok(r.course.n === 5 && r.course.place === 1 && r.course.best === 8 && Math.abs(r.course.avg - 56 / 5) < 1e-9, `course: best of five, average with this round (${JSON.stringify(r.course)})`);
  ok(r.records.map((x) => x.key).join() === "low,fewest" && r.records[0].detail === "80, was 82" && r.records[1].detail === "30, was 36", `records: lowest 18 and fewest putts (${JSON.stringify(r.records)})`);
  ok(!r.better.some((x) => x.key === "putts"), `a putts record is said once, not again as an insight (${JSON.stringify(r.better)})`);
  const r2 = R.buildRoundReport(me, [me, ...past, round(-60, bogeys(12), { putts: (h) => (h <= 7 ? 1 : 2) })]), p = r2.better.find((x) => x.key === "putts"); ok(!r2.records.some((x) => x.key === "fewest") && p && /^4\.6 fewer putts than usual$/.test(p.title) && /^30 on 18 holes, usually 3[45]/.test(p.detail), `no record: putting better than usual is said (${JSON.stringify(r2.better)})`);
  ok(r.putts.total === 30 && r.putts.usual === 36 && r.missing.join() === "Fairways", `putts and what was not recorded (${r.missing})`);
  ok(r.fairways === null && !r.work.some((x) => /airway/.test(x.title)), "fairways never recorded: no figure, no advice");
}
{ // B. where the shots are: from the round itself, no history needed
  const me = round(1, { 3: 3, 7: 2, 12: 1, 5: 2 }, { putts: (h) => (h === 3 || h === 5 || h === 9 ? 3 : 2), fw: (h) => (h % 2 ? "R" : h === 2 ? "L" : "hit") }), r = R.buildRoundReport(me, [me]);
  const by = Object.fromEntries(r.work.map((x) => [x.key, x]));
  ok(by.big?.title === "3 holes at double bogey or worse" && /Holes 3, 5, 7\. A bogey on each saves 4 shots/.test(by.big.detail), `doubles: which holes and what they cost (${JSON.stringify(by.big)})`);
  ok(by.putts?.title === "3 holes with three putts or more" && /at least 3 shots/.test(by.putts.detail), `three-putts (${JSON.stringify(by.putts)})`);
  ok(by.par3?.title === "Par 3s cost you the most" && by.par3.detail === "+6 on 4, +1.5 a hole", `the costliest par (${JSON.stringify(by.par3)})`);
  ok(r.work.length === 3 && r.work[0].key === "par3" || r.work[0].key === "big", `at most three, the most shots first (${r.work.map((x) => x.key)})`);
  ok(!r.recent && !r.course && !r.records.length && !r.better.length, "a first round: nothing to compare, no record, no praise made up");
  const s = r.fairways.summary; ok(s.sideKnown === 8 && s.rows[0].n === 1 && s.rows[2].n === 7 && r.fairways.n + s.misses === 14, `fairway sides (${JSON.stringify(s.rows.map((x) => x.n))})`);
}
{ // C. one-sided misses, when nothing costs more
  const me = round(1, {}, { fw: (h) => (h < 8 ? "R" : "hit") }), r = R.buildRoundReport(me, [me]);
  ok(r.work.length === 1 && r.work[0].title === "Missing right off the tee" && r.work[0].detail === "5 of 5 misses with a direction", JSON.stringify(r.work));
}
{ // D. three rounds are needed, and only rounds that recorded the thing
  const two = R.buildRoundReport(round(10, bogeys(2), { putts: 1 }), past.slice(0, 2)); ok(!two.recent && !two.better.length && !two.records.length && two.course.n === 3, "two earlier rounds: no usual, no record; the course list may count them");
  const np = [round(1, bogeys(12)), round(2, bogeys(12)), round(3, bogeys(12)), round(4, bogeys(12), { putts: 2 })], r = R.buildRoundReport(round(10, bogeys(12), { putts: 1 }), np);
  ok(r.recent.n === 4 && r.putts.usual === null && !r.better.some((x) => x.key === "putts"), "putts recorded in one of four: no usual putting");
}
{ // E. a later round never changes an earlier report
  const me = round(10, bogeys(8), { putts: 2 }), later = round(20, bogeys(1), { putts: 1 }); const a = R.buildRoundReport(me, [me, ...past]), b = R.buildRoundReport(me, [later, me, ...past]);
  ok(JSON.stringify(a) === JSON.stringify(b), "same report after a later, better round");
}
{ // F. lengths, partial rounds
  const nine = [1, 2, 3].map((d) => round(d, bogeys(5), { holes: 9 })), me = round(10, bogeys(3), { holes: 9 }), r = R.buildRoundReport(me, [...past, ...nine]);
  ok(r.kind === "full9" && r.recent.n === 3 && r.recent.diff === -2 && r.records[0]?.title === "Your lowest 9", `nine against nines only (${JSON.stringify(r.recent)})`);
  const part = R.buildRoundReport(round(10, bogeys(3), { skip: [15, 16, 17, 18], putts: 2 }), past);
  ok(part.kind === "partial" && part.holes === 14 && part.onCard === 18 && !part.recent && !part.course && !part.records.length && part.missing.includes("Scores on 4 holes"), `fourteen holes: no score comparison or record, and said (${JSON.stringify(part.missing)})`);
  ok(part.putts.total === 28, "its putts are still its putts");
}
{ // G. never compared or never a report at all
  const scr = round(10, {}, { x: { teamMode: "scramble" } }); ok(R.buildRoundReport(scr, past) === null, "a scramble is nobody's own round");
  const noPar = round(10, {}); noPar.course = noPar.course.map((h) => ({ ...h, par: 0 })); ok(R.buildRoundReport(noPar, past) === null, "unknown par: no report");
  const open = round(10, {}, { skip: [18], x: { endedAt: 0 } }); ok(R.buildRoundReport(open, past) === null, "still being played: no report");
  const birdies = Object.fromEntries(PARS.map((_, i) => [i + 1, -1]));
  const cup = R.buildRoundReport(round(10, birdies, { putts: 1, x: { source: "cup", handicapExcluded: true, lifecycle: "finalized", eventId: "CUP" } }), past);
  ok(cup.match && !cup.recent && !cup.records.length && !cup.net && !cup.course && cup.better.some((x) => x.key === "putts"), "match play: no score comparison, record or net; its putting counts");
  const withCup = R.buildRoundReport(round(11, bogeys(10)), [...past, round(9, {}, { x: { source: "cup", handicapExcluded: true, lifecycle: "finalized", eventId: "CUP" } })]); ok(withCup.recent.avg === 12 && withCup.recent.n === 4, "and a Cup match is never part of the scores compared with");
  const wait = R.buildRoundReport(round(10, {}, { putts: 1, x: { source: "outing", outing: true, eventId: "ORG", provisional: true } }), past); ok(wait.waiting && !wait.recent && !wait.records.length, "an event result that is not official: no comparison, no record");
  const hidden = past.map((x) => ({ ...x, hidden: true })); ok(!R.buildRoundReport(round(10, {}), hidden).recent, "deleted rounds are not compared with");
}
{ // H. other tees and courses
  const other = COURSE.map((h) => ({ ...h, par: h.num === 2 ? 4 : h.par })), me = round(10, bogeys(8), { course: other }), r = R.buildRoundReport(me, past); ok(r.recent.n === 4 && r.course === null, "another par on a hole is another card: not set against the same course's rounds");
  const far = round(10, bogeys(8), { x: { courseId: "c_2", courseName: "Far" } }); ok(R.buildRoundReport(far, past).course === null, "another course");
  ok(R.buildRoundReport(far, past, { c_2: "c_1" }).course?.n === 5, "two catalog entries merged into one are one course");
}
{ // I. simulator: only with simulator, mulligans, automatic putting
  const sim = (day, over, o = {}) => { const b = round(day, over, { putts: 2, ...o }); return R.sealSim({ ...b }, { v: 1, holes: 18, course: b.course.map((h) => ({ num: h.num, par: h.par, si: h.si, yards: null })), scores: b.scores.p1, stats: b.stats.p1, ...(o.sim || {}) }); };
  const sims = [sim(1, bogeys(6)), sim(2, bogeys(6)), sim(3, bogeys(6))], r = R.buildRoundReport(sim(10, bogeys(2)), [...past, ...sims]);
  ok(r.place === "simulator" && r.recent.n === 3 && r.recent.avg === 6 && !r.net && r.records[0]?.title === "Your lowest simulator 18", `simulator with simulator (${JSON.stringify([r.recent, r.records])})`);
  const out = R.buildRoundReport(round(10, bogeys(8)), [...past, ...sims]); ok(out.recent.avg === 12 && out.records[0].detail === "80, was 82", "and never in an outdoor report");
  const mul = R.buildRoundReport(sim(10, {}, { sim: { mulligans: true } }), sims); ok(mul.gross === 72 && !mul.recent && !mul.records.length && !mul.better.length, "with mulligans: its own card, no comparison");
  const auto = R.buildRoundReport(sim(10, {}, { sim: { putting: "auto" } }), sims); ok(auto.putts === null && !auto.missing.includes("Putts") && !auto.better.some((x) => x.key === "putts"), "automatic putting is not the golfer's putting");
}
{ // J. putting is not praised for missed greens
  const reg = (h) => 2, prior = [1, 2, 3, 4].map((d) => round(d, {}, { putts: reg })), me = round(10, {}, { putts: 1 }), r = R.buildRoundReport(me, prior);
  ok(r.greens.n === 0 && r.greens.d === 18 && r.greens.usual === 100 && r.work.some((x) => x.key === "greens") && !r.better.some((x) => x.key === "putts") && r.better.length === 0, `one-putt pars after missing every green: greens are the work, the putts are not "better" (${JSON.stringify([r.better, r.work])})`);
}
console.log(`P16 round report: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
