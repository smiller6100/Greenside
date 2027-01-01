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
const past = [round(1, bogeys(12), { putts: 2 }), round(2, bogeys(10), { putts: 2 }), round(3, bogeys(14), { putts: 2 }), round(4, bogeys(12), { putts: 2 }), round(0, bogeys(12), { putts: 2 })]; // +12 +10 +14 +12 +12

{ // A. the headline: gross, to par, net, recent rounds, this course
  const me = round(10, bogeys(8), { putts: (h) => (h <= 6 ? 1 : 2) }), r = R.buildRoundReport(me, [me, ...past]);
  ok(r.gross === 72 + 8 && r.toPar === 8 && r.kind === "full18" && r.holes === 18, `gross and to par (${r.gross} ${r.toPar})`);
  ok(r.net.score === 80 - 10 && r.net.toPar === -2, `net uses the round's own strokes: ten on a ten handicap (${JSON.stringify(r.net)})`);
  ok(r.recent.n === 5 && r.recent.avg === 12 && r.recent.diff === -4 && r.basis.n === 5 && r.basis.kind === "full18", `five earlier 18s average +12, so four better (${JSON.stringify(r.recent)})`);
  ok(r.course.n === 6 && r.course.place === 1 && r.course.best === 8 && Math.abs(r.course.avg - 68 / 6) < 1e-9 && r.course.layout === "18 holes", `course: best of six, average with this round (${JSON.stringify(r.course)})`);
  ok(r.records.map((x) => x.key).join() === "low,fewest" && r.records[0].detail === "80, was 82" && r.records[1].detail === "30, was 36", `records: lowest 18 and fewest putts (${JSON.stringify(r.records)})`);
  ok(!r.better.some((x) => x.key === "putts"), `a putts record is said once, not again as an insight (${JSON.stringify(r.better)})`);
  const r2 = R.buildRoundReport(me, [me, ...past, round(-60, bogeys(12), { putts: (h) => (h <= 7 ? 1 : 2) })]), p = r2.better.find((x) => x.key === "putts"); ok(!r2.records.some((x) => x.key === "fewest") && p && /^4\.8 fewer putts than usual$/.test(p.title) && /^30 on 18 holes, usually 3[45]/.test(p.detail), `no record: putting better than usual is said (${JSON.stringify(r2.better)})`);
  ok(r.putts.total === 30 && r.putts.usual === 36 && r.missing.join() === "Fairways", `putts and what was not recorded (${r.missing})`);
  ok(r.fairways === null && !r.work.some((x) => /airway/.test(x.title)), "fairways never recorded: no figure, no advice");
}
{ // B. where the shots are: from the round itself, no history needed
  const me = round(1, { 3: 3, 7: 2, 12: 1, 5: 2 }, { putts: (h) => (h === 3 || h === 5 || h === 9 ? 3 : 2), fw: (h) => (h % 2 ? "R" : h === 2 ? "L" : "hit") }), r = R.buildRoundReport(me, [me]);
  const by = Object.fromEntries(r.work.map((x) => [x.key, x]));
  ok(by.big?.title === "3 holes at double bogey or worse" && /Holes 3, 5, 7\. A bogey on each saves 4 shots/.test(by.big.detail), `doubles: which holes and what they cost (${JSON.stringify(by.big)})`);
  ok(by.putts?.title === "3 holes with three putts or more" && /at least 3 shots/.test(by.putts.detail), `three-putts (${JSON.stringify(by.putts)})`);
  ok(by.par3?.title === "Par 3s cost you the most" && by.par3.detail === "+6 on 4, +1.5 a hole", `the costliest par, a hole and in all (${JSON.stringify(by.par3)})`);
  // Four par 3s at +1.5 are the toughest; ten par 4s at +1 lost ten strokes. Only one of them "cost the most".
  const t = R.buildRoundReport(round(1, { 3: 2, 7: 2, 12: 1, 16: 1, ...Object.fromEntries(PARS.map((q, i) => [i + 1, q]).filter(([, q]) => q === 4).map(([h]) => [h, 1])) }), []).work.find((x) => x.key === "par3");
  ok(t?.title === "Par 3s were your toughest" && t.detail === "+1.5 a hole, +6 on 4. Par 4s cost more in all: +10 on 10", `the highest average is not called the biggest cost (${JSON.stringify(t)})`);
  const d3 = R.buildRoundReport(round(1, { 3: 2, 7: 2, 12: 2, 16: 2 }), []).work; ok(/, all par 3s\./.test(d3.find((x) => x.key === "big")?.detail) && !d3.some((x) => x.key === "par3"), "doubles that are all on the par 3s are one line, not two");
  ok(r.work.length === 3 && r.work[0].key === "par3" || r.work[0].key === "big", `at most three, the most shots first (${r.work.map((x) => x.key)})`);
  ok(!r.recent && !r.course && !r.records.length && !r.better.length, "a first round: nothing to compare, no record, no praise made up");
  const s = r.fairways.summary; ok(s.sideKnown === 8 && s.rows[0].n === 1 && s.rows[2].n === 7 && r.fairways.n + s.misses === 14, `fairway sides (${JSON.stringify(s.rows.map((x) => x.n))})`);
}
{ // C. one-sided misses, when nothing costs more
  const me = round(1, {}, { fw: (h) => (h < 8 ? "R" : "hit") }), r = R.buildRoundReport(me, [me]);
  ok(r.work.length === 1 && r.work[0].title === "Missing right off the tee" && r.work[0].detail === "5 of 5 misses with a direction", JSON.stringify(r.work));
}
{ // D. five rounds are needed, and only rounds that recorded the thing
  const two = R.buildRoundReport(round(10, bogeys(2), { putts: 1 }), past.slice(0, 2)); ok(!two.recent && !two.basis && !two.better.length && !two.records.length && two.course.n === 3, "two earlier rounds: no usual, no record; the course list may count them");
  const four = R.buildRoundReport(round(10, bogeys(2), { putts: 1 }), past.slice(0, 4)); ok(!four.recent && !four.basis && !four.better.length && four.putts.usual === null && four.records[0]?.key === "low", "four earlier rounds: still no usual; a lowest score is a fact and is said");
  const np = [round(0, bogeys(12)), round(1, bogeys(12)), round(2, bogeys(12)), round(3, bogeys(12)), round(4, bogeys(12), { putts: 2 })], r = R.buildRoundReport(round(10, bogeys(12), { putts: 1 }), np);
  ok(r.recent.n === 5 && r.putts.usual === null && !r.better.some((x) => x.key === "putts"), "putts recorded in one of five: no usual putting");
  const thin = [0, 1, 2, 3, 4].map((d) => round(d, bogeys(12), { putts: (h) => (h === 1 ? 2 : null) })), w = R.buildRoundReport(round(10, bogeys(12), { putts: 1 }), thin); ok(w.recent.n === 5 && w.putts.usual === null && !w.better.some((x) => x.key === "putts"), "five rounds with one putt entry each are five chances, not a usual");
  const wild = [27, 45, 27, 45, 36].map((t, d) => round(d, bogeys(12), { putts: (h) => Math.floor(t / 18) + (h <= t % 18 ? 1 : 0) })), v = R.buildRoundReport(round(10, bogeys(12), { putts: (h) => (h <= 4 ? 1 : 2) }), wild); ok(v.putts.usual === 36 && v.putts.total === 32 && !v.better.some((x) => x.key === "putts"), "four fewer putts mean nothing for a golfer whose rounds swing by nine");
}
{ // E. a later round never changes an earlier report
  const me = round(10, bogeys(8), { putts: 2 }), later = round(20, bogeys(1), { putts: 1 }); const a = R.buildRoundReport(me, [me, ...past]), b = R.buildRoundReport(me, [later, me, ...past]);
  ok(JSON.stringify(a) === JSON.stringify(b), "same report after a later, better round");
}
{ // F. lengths, partial rounds
  const nine = [0, 1, 2, 3, 4].map((d) => round(d, bogeys(5), { holes: 9 })), me = round(10, bogeys(3), { holes: 9 }), r = R.buildRoundReport(me, [...past, ...nine]);
  ok(r.kind === "full9" && r.recent.n === 5 && r.basis.kind === "full9" && r.recent.diff === -2 && r.records[0]?.title === "Your lowest 9", `nine against nines only (${JSON.stringify(r.recent)})`);
  const part = R.buildRoundReport(round(10, bogeys(3), { skip: [15, 16, 17, 18], putts: 2 }), past);
  ok(part.kind === "partial" && part.holes === 14 && part.onCard === 18 && !part.recent && !part.course && !part.records.length && part.missing.includes("Scores on 4 holes"), `fourteen holes: no score comparison or record, and said (${JSON.stringify(part.missing)})`);
  ok(part.putts.total === 28 && part.putts.usual === null && !part.basis && !part.better.length, "its putts are still its putts, set against nothing");
  const mix = R.buildRoundReport(round(10, bogeys(3), { holes: 9, putts: 1 }), past); ok(mix.kind === "full9" && !mix.basis && mix.putts.usual === null && !mix.better.length && mix.byPar.every((b) => b.usual === null), "nine holes are never measured by the rates of eighteen");
}
{ // G. never compared or never a report at all
  const scr = round(10, {}, { x: { teamMode: "scramble" } }); ok(R.buildRoundReport(scr, past) === null, "a scramble is nobody's own round");
  const noPar = round(10, {}); noPar.course = noPar.course.map((h) => ({ ...h, par: 0 })); ok(R.buildRoundReport(noPar, past) === null, "unknown par: no report");
  const open = round(10, {}, { skip: [18], x: { endedAt: 0 } }); ok(R.buildRoundReport(open, past) === null, "still being played: no report");
  const birdies = Object.fromEntries(PARS.map((_, i) => [i + 1, -1]));
  const cup = R.buildRoundReport(round(10, birdies, { putts: 1, x: { source: "cup", handicapExcluded: true, lifecycle: "finalized", eventId: "CUP" } }), past);
  ok(cup.match && !cup.recent && !cup.records.length && !cup.net && !cup.course && !cup.basis && !cup.better.length && cup.putts.total === 18 && cup.putts.usual === null, "match play: its own figures; no comparison of any kind (holes and putts are conceded), record or net");
  const withCup = R.buildRoundReport(round(11, bogeys(10)), [...past, round(9, {}, { x: { source: "cup", handicapExcluded: true, lifecycle: "finalized", eventId: "CUP" } })]); ok(withCup.recent.avg === 12 && withCup.recent.n === 5 && withCup.basis.n === 5, "and a Cup match is never part of the scores compared with");
  const wait = R.buildRoundReport(round(10, {}, { putts: 1, x: { source: "outing", outing: true, eventId: "ORG", provisional: true } }), past); ok(wait.waiting && !wait.recent && !wait.records.length, "an event result that is not official: no comparison, no record");
  const hidden = past.map((x) => ({ ...x, hidden: true })); ok(!R.buildRoundReport(round(10, {}), hidden).recent, "deleted rounds are not compared with");
}
{ // H. other tees and courses
  const other = COURSE.map((h) => ({ ...h, par: h.num === 2 ? 4 : h.par })), me = round(10, bogeys(8), { course: other }), r = R.buildRoundReport(me, past); ok(r.recent.n === 5 && r.course === null, "another par on a hole is another card: not set against the same course's rounds");
  const far = round(10, bogeys(8), { x: { courseId: "c_2", courseName: "Far" } }); ok(R.buildRoundReport(far, past).course === null, "another course");
  ok(R.buildRoundReport(far, past, { c_2: "c_1" }).course?.n === 6, "two catalog entries merged into one are one course");
  const nm = (x) => ({ courseId: undefined, courseName: "Lake Hills", ...x }), typed = (x) => past.map((p) => ({ ...p, ...nm(x) }));
  ok(R.buildRoundReport(round(10, bogeys(8), { x: nm({}) }), past).course === null && R.buildRoundReport(round(10, bogeys(8), { x: nm({}) }), typed({})).course === null, "a name alone is no course: not joined to the catalog's, nor to another round of that name");
  ok(R.buildRoundReport(round(10, bogeys(8), { x: nm({ courseWhere: "Wales, WI" }) }), typed({ courseWhere: "Wales, WI" })).course?.n === 6 && R.buildRoundReport(round(10, bogeys(8), { x: nm({ courseWhere: "Wales, WI" }) }), typed({ courseWhere: "Dover, OH" })).course === null, "the same name and town is one course; the same name in another town is not");
  ok(R.buildRoundReport(round(10, bogeys(8), { x: nm({ courseWhere: "Wales, WI" }) }), past.map((p) => ({ ...p, courseWhere: "Wales, WI" }))).course?.n === 6, "and joins the catalog course of that name and town");
  // Three nines of nine holes each, all numbered 1 to 9 with the same pars.
  const N = (d, k, nines) => round(d, bogeys(k), { holes: 9, x: { courseId: "c_27", ...(nines ? { nines, courseLayout: "9" } : {}) } }), red = [1, 2, 3, 4, 5].map((d) => N(d, 5, ["Red"]));
  ok(R.buildRoundReport(N(10, 2, ["Red"]), red, {}, { c_27: 3 }).course?.n === 6 && R.buildRoundReport(N(10, 2, ["White"]), red, {}, { c_27: 3 }).course === null, "Red against Red; White is not Red although both are holes 1 to 9");
  ok(R.buildRoundReport(N(10, 2), red, {}, { c_27: 3 }).course === null && R.buildRoundReport(N(10, 2), [1, 2, 3].map((d) => N(d, 5)), {}, { c_27: 3 }).course === null, "a round that does not say which nine is not compared at the course, not even with another like it");
  ok(R.buildRoundReport(N(10, 2, ["White"]), red, {}, { c_27: 3 }).recent.n === 5, "its score is still a nine-hole score");
}
{ // I. simulator: only with simulator, mulligans, automatic putting
  const sim = (day, over, o = {}) => { const b = round(day, over, { putts: 2, ...o }); return R.sealSim({ ...b }, { v: 1, holes: 18, course: b.course.map((h) => ({ num: h.num, par: h.par, si: h.si, yards: null })), scores: b.scores.p1, stats: b.stats.p1, ...(o.sim || {}) }); };
  const sims = [0, 1, 2, 3, 4].map((d) => sim(d, bogeys(6))), r = R.buildRoundReport(sim(10, bogeys(2)), [...past, ...sims]);
  ok(r.place === "simulator" && r.recent.n === 5 && r.recent.avg === 6 && !r.net && r.records[0]?.title === "Your lowest simulator 18", `simulator with simulator (${JSON.stringify([r.recent, r.records])})`);
  const out = R.buildRoundReport(round(10, bogeys(8)), [...past, ...sims]); ok(out.recent.avg === 12 && out.records[0].detail === "80, was 82", "and never in an outdoor report");
  const mul = R.buildRoundReport(sim(10, {}, { sim: { mulligans: true } }), sims); ok(mul.gross === 72 && !mul.recent && !mul.records.length && !mul.better.length, "with mulligans: its own card, no comparison");
  const auto = R.buildRoundReport(sim(10, {}, { sim: { putting: "auto" } }), sims); ok(auto.putts === null && !auto.missing.includes("Putts") && !auto.better.some((x) => x.key === "putts"), "automatic putting is not the golfer's putting");
}
{ // J. putting is not praised for missed greens
  const reg = (h) => 2, prior = [0, 1, 2, 3, 4].map((d) => round(d, {}, { putts: reg })), me = round(10, {}, { putts: 1 }), r = R.buildRoundReport(me, prior);
  ok(r.greens.n === 0 && r.greens.d === 18 && r.greens.usual === 100 && r.work.some((x) => x.key === "greens") && !r.better.some((x) => x.key === "putts") && r.better.length === 0, `one-putt pars after missing every green: greens are the work, the putts are not "better" (${JSON.stringify([r.better, r.work])})`);
}
{ // Z. What a complete round is. Nine scores scattered over an eighteen are not a nine-hole round.
  const only = (list, d = 10, over = {}, o = {}) => round(d, over, { ...o, skip: PARS.map((_, i) => i + 1).filter((h) => !list.includes(h)) }), range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  const F9 = range(1, 9), B9 = range(10, 18), ODD = [1, 3, 5, 7, 9, 11, 13, 15, 17], MID = range(5, 13), kind = (r) => R.roundMetrics(r).kind;
  ok(kind(only(ODD)) === "partial" && kind(only(MID)) === "partial" && kind(only([...range(1, 8), 10])) === "partial", `Z1 nine scattered holes, holes 5 to 13, and a front nine short of one hole are partial (${[ODD, MID].map((l) => kind(only(l)))})`);
  ok(kind(only(F9)) === "full9" && kind(only(B9)) === "full9" && kind(round(1, {}, { holes: 9 })) === "full9" && kind(round(1)) === "full18" && kind(only(range(1, 17))) === "partial", "Z1 the front nine, the back nine, a nine-hole card and all eighteen are complete");
  const two = PARS.map((par, i) => ({ num: i + 1, par, nine: i < 9 ? "Red" : "White" })), three = [...two, ...PARS.slice(0, 9).map((par, i) => ({ num: 19 + i, par, nine: "Blue" }))], on27 = (list) => { const r = round(3, {}, { course: three, holes: 27 }); for (const h of Object.keys(r.scores.p1)) if (!list.includes(Number(h))) delete r.scores.p1[h]; return r; };
  ok(kind(only(B9, 1, {}, { course: two })) === "full9" && kind(only(ODD, 1, {}, { course: two })) === "partial" && kind(on27([...range(1, 9), ...range(19, 27)])) === "full18" && kind(on27(range(5, 22))) === "partial", "Z1 named nines: White alone is a nine, Red and Blue are an eighteen, eighteen holes across three nines are not");
  // Its scores and statistics stay; it is in no average, best or record.
  const nines = [0, 1, 2, 3, 4].map((d) => only(F9, d, bogeys(5), { putts: 2 })), low = only(ODD, 5, { 1: -1, 3: -1, 5: -1 }, { putts: 1 }), all = [...nines, low], rms = all.map(R.roundMetrics), sc = R.scoringSummary(rms), pb = R.personalBests(all);
  ok(sc.full9.n === 5 && sc.full9.avgToPar === 5 && sc.full9.best.toPar === 5 && sc.partial.length === 1 && sc.partial[0].code === low.code, `Z2 Stats: the incomplete round is in no nine-hole average or best (${sc.full9.n}, ${sc.full9.avgToPar})`);
  ok(sc.perHole.holes === 54 && sc.perHole.toPar === 22 / 54 && rms[5].gross === R.roundMetrics(low).gross && rms[5].puttsN === 9 && rms[5].dist.birdie === 3, "Z2 its scores, putts and birdies stay in the figures by hole");
  ok(pb.bestGross9.gross === 38 + 5 - (38 - PARS.slice(0, 9).reduce((a, b) => a + b, 0)) && pb.bestGross9.code !== low.code && (!pb.mostBirdies || pb.mostBirdies.code !== low.code), `Z2 it holds no record (${pb.bestGross9.code}, ${low.code})`);
  const eg = only(ODD, 6, { 1: -2 }); ok(R.personalBests([eg]).firstEagle?.code === eg.code, "Z2 a first eagle is one hole and needs no complete round");
  const rl = R.buildRoundReport(low, nines); ok(rl.kind === "partial" && rl.gross === rms[5].gross && !rl.recent && !rl.course && !rl.basis && !rl.records.length && !rl.better.length && rl.missing.includes("Scores on 9 holes") && rl.putts.total === 9, `Z3 its report has its score and its own figures, and compares nothing (${JSON.stringify([rl.kind, rl.recent, rl.records])})`);
  const me = only(F9, 10, bogeys(3), { putts: 2 }), a = R.buildRoundReport(me, nines), b = R.buildRoundReport(me, all); ok(a.recent.n === 5 && a.recent.diff === -2 && JSON.stringify(a) === JSON.stringify(b) && a.records[0]?.title === "Your lowest 9" && !a.missing.some((x) => /^Scores/.test(x)), `Z3 a completed front nine is compared with five, whatever incomplete rounds there are (${JSON.stringify(b.recent)})`);
  const back = R.buildRoundReport(only(B9, 10, { 10: 1 }), nines); ok(back.kind === "full9" && back.recent.n === 5 && back.course === null, `Z4 the back nine is not the same holes as the front nine at this course (${JSON.stringify(back.course)})`);
  const f2 = R.buildRoundReport(only(F9, 10, bogeys(3)), [...nines, round(6, bogeys(2), { holes: 9 }), only(B9, 7)]); ok(f2.course.n === 7 && f2.course.layout === "Front nine", `Z4 a front nine is, on a card of nine or of eighteen (${JSON.stringify(f2.course)})`);
  const rw = R.buildRoundReport(only(B9, 10, {}, { course: two }), [only(B9, 1, {}, { course: two }), only(F9, 2, {}, { course: two }), round(3, {}, { course: two.slice(9).map((h, i) => ({ ...h, num: i + 1 })), holes: 9 })]); ok(rw.course?.n === 3 && rw.course.layout === "White", `Z4 White is White as hole 10 or as hole 1, and never Red (${JSON.stringify(rw.course)})`);
}
{ // X. Simulator rounds by the same rule: a whole nine of the eighteen is a nine, nine scattered holes are not finished.
  const sim = (d, over, list) => { const r = round(d, over, { putts: 2, skip: list ? PARS.map((_, i) => i + 1).filter((h) => !list.includes(h)) : [] }); return R.sealSim({ ...r }, { v: 1, holes: 18, course: r.course.map((h) => ({ num: h.num, par: h.par, si: h.si, yards: null })), scores: r.scores.p1, stats: r.stats.p1 }); };
  const F9 = [1, 2, 3, 4, 5, 6, 7, 8, 9], b = R.simBests(R.simEntries([sim(1, {}), sim(2, bogeys(2), F9), sim(3, {}, [1, 3, 5, 7, 9, 11, 13, 15, 17])])); ok(b.h18.n === 1 && b.h9.n === 1 && b.h9.low.gross === 38 + 2 - (38 - PARS.slice(0, 9).reduce((x, y) => x + y, 0)) && b.partial === 1, `X1 simulator bests (${JSON.stringify([b.h18.n, b.h9.n, b.h9.low?.gross, b.partial])})`);
}
{ // Y. Rounds at courses nobody can identify: each is itself.
  const at = (d, over, x) => round(d, over, { x: { courseId: undefined, courseName: "Oak Hills", ...x } }), u1 = at(1, bogeys(3)), u2 = at(2, bogeys(4)), u3 = at(3, bogeys(5)), town = at(4, bogeys(6), { courseWhere: "Dover, OH" }), cat = at(5, bogeys(7), { courseId: "c_9", courseWhere: "Dover, OH" }), old = at(6, bogeys(8), { courseId: "c_8", courseWhere: "Dover, OH" });
  const rms = R.canonicalizeCourses([u1, u2, u3, town, cat, old].map(R.roundMetrics), { c_8: "c_9", c_9: "c_9" }), o = R.filterOptions(rms).courses, keys = rms.map((r) => r.courseKey);
  ok(new Set(keys.slice(0, 3)).size === 3 && !keys.slice(0, 3).includes(keys[4]), `Y1 three rounds at an "Oak Hills" with nothing else known are three courses, and none is the catalog's Oak Hills (${keys})`);
  ok(keys[3] === "c:c_9" && keys[4] === "c:c_9" && keys[5] === "c:c_9", "Y1 the record, a merged record, and the name with its town are still one course");
  ok(o.length === 4 && o.find((c) => c.key === "c:c_9").rounds === 3 && o.filter((c) => /^Oak Hills \((May|Jun) \d+, 2026\)$/.test(c.label)).length === 3 && new Set(o.map((c) => c.label)).size === 4, `Y1 the filter offers each on its own, told apart by the day (${o.map((c) => c.label)})`);
  const pick = (course) => R.filterRounds(rms, { ...R.DEFAULT_FILTER, course }, T0).map((r) => r.code).join(); ok(pick(keys[1]) === u2.code && pick("Oak Hills") === "", "Y1 choosing one gives that round; a name chooses nothing");
  const twin = [u1, { ...u2, savedAt: u1.savedAt, endedAt: u1.endedAt }].map(R.roundMetrics); ok(new Set(R.filterOptions(twin).courses.map((c) => c.label)).size === 2, "Y1 two on one day still have two names");
  const s = R.scoringSummary(rms); ok(s.full18.n === 6 && s.full18.avgToPar === 5.5 && s.full18.best.code === u1.code && R.personalBests([u1, u2, u3, town, cat, old]).bestGross18.code === u1.code, "Y2 every round still counts in the golfer's own averages and bests");
  ok(R.courseIdent({ courseName: "Oak Hills" }).known === false && R.courseIdent({ courseName: "Oak Hills" }).key === "" && R.courseKeyOf({ code: "Z", courseName: "" }) === "", "Y2 a name alone gives no key that two rounds could share");
}
console.log(`P16 round report: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
