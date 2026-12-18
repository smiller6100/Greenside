// TOUR7 — WHS allowance table and Playing Handicap arithmetic: worked-example fixtures (pure, no worker).
// Each example states the inputs and the hand-worked result; the code must reproduce it.
// Build + run from greenside/:
//   npx esbuild worker/_tour7_entry.ts --bundle --format=esm --outfile=tour7_bundle.mjs && node worker/tour7_whs_test.mjs
import * as W from "../tour7_bundle.mjs";
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const near = (a, b, e = 1e-3) => Math.abs(a - b) < e;
console.log("TOUR7 WHS allowances (Appendix C) and Playing Handicap order (Rule 6.2a): worked examples");

// ---------------------------------------------------------------- the table
const T = Object.fromEntries(W.WHS_ALLOWANCES.map((r) => [r.format, r]));
ok(T["individual-stroke"].pct.join() === "95" && T["individual-stroke"].whs, "individual stroke play 95%");
ok(T["singles-match"].pct.join() === "100", "singles match play 100%");
ok(T["fourball-stroke"].pct.join() === "85", "four-ball stroke play 85%");
ok(T["fourball-match"].pct.join() === "90", "four-ball match play 90%");
ok(T["foursomes"].pct.join() === "50", "foursomes 50% of the combined team handicap");
ok(T["scramble-2"].pct.join() === "35,15", "2-player scramble 35% low / 15% high");
ok(T["scramble-4"].pct.join() === "25,20,15,10", "4-player scramble 25/20/15/10 low to high");
ok(T["all-four"].pct.join() === "100", "all four scores count 100%");
ok(T["aggregate-2"].pct.join() === "95" && T["aggregate-2"].whs === false && /Not in Appendix C/.test(T["aggregate-2"].note), "two-person aggregate: 95% labelled as a GS2 committee default, NOT WHS-prescribed");
ok(W.recommendedMatchAllowance("singles") === 100 && W.recommendedMatchAllowance("fourball") === 90 && W.recommendedMatchAllowance("foursomes") === 50, "match play defaults follow the table (foursomes added)");
ok(W.recommendedAllowance("fourball", 2).join() === "85" && W.recommendedAllowance("scramble", 2).join() === "35,15" && W.recommendedAllowance("scramble", 4).join() === "25,20,15,10" && W.recommendedAllowance("aggregate", 4).join() === "100" && W.recommendedAllowance("aggregate", 2).join() === "95", "team defaults follow the table");
ok(W.cleanMatch({ kind: "foursomes" }).kind === "foursomes" && W.cleanMatch({ kind: "foursomes" }).allowance === 50, "a foursomes match rule cleans to 50%");

// ---------------------------------------------------------------- rounding
ok(W.roundWHS(2.5) === 3 && W.roundWHS(-2.5) === -3 && W.roundWHS(13.4999) === 13 && W.roundWHS(-0.4) === 0 && Object.is(W.roundWHS(-0.4), 0), "rounding: nearest, .5 away from zero (+2.5 -> +3), never -0");

// ---------------------------------------------------------------- Ex 1: allowance on the UNROUNDED Course Handicap
// Blue tee CR 72.3 / slope 131 / par 72, index 12.2:
//   CHu = 12.2 x 131/113 + 0.3 = 14.4434   CH = 14
//   PH 95% (Rule 6.2a) = round(14.4434 x 0.95 = 13.7212) = 14       (legacy: round(14 x 0.95 = 13.3) = 13)
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
const NUMS = PARS.map((_, i) => i + 1);
const BLUE = { holeNums: NUMS, pars: PARS, si: SI, rating: 72.3, slope: 131 };
{
  const u = W.courseHandicapU(12.2, BLUE);
  ok(u.method === "whs18" && near(u.chu, 14.4434), `Ex1 CHu = 14.4434 (${u.chu})`);
  const h = W.playingHandicap(12.2, BLUE, 95, 54);
  ok(h.courseHcp === 14 && h.playingHcp === 14 && near(h.chu, 14.4434), `Ex1 PH 95% = 14 from the unrounded CH (${JSON.stringify(h)})`);
  const L = W.playingHandicap(12.2, BLUE, 95, 54, W.HCP_LEGACY);
  ok(L.courseHcp === 14 && L.playingHcp === 13, `Ex1 legacy (rounded first) = 13: the defect this fixes (${JSON.stringify(L)})`);
  // custom allowance 80%: round(14.4434 x 0.8 = 11.5547) = 12 (legacy round(11.2) = 11)
  ok(W.playingHandicap(12.2, BLUE, 80, 54).playingHcp === 12 && W.playingHandicap(12.2, BLUE, 80, 54, W.HCP_LEGACY).playingHcp === 11, "Ex1b custom 80% allowance: 12 (legacy 11)");
  ok(W.playingHandicap(12.2, BLUE, 95, 10).playingHcp === 10, "Ex1c the committee's maximum caps the Playing Handicap");
}

// ---------------------------------------------------------------- Ex 2: plus handicaps
// index +2.4 (stored -2.4): CHu = -2.4 x 1.159292 + 0.3 = -2.4823 -> CH +2; PH 95% = round(-2.3582) = +2 (gives 2 strokes back)
{
  const h = W.playingHandicap(-2.4, BLUE, 95, 54);
  ok(near(h.chu, -2.4823) && h.courseHcp === -2 && h.playingHcp === -2, `Ex2 plus 2.4 -> CH +2, PH +2 (${JSON.stringify(h)})`);
  // a plus handicap gives strokes back from stroke index 18 upward
  const back = NUMS.filter((_, i) => W.strokesOn(-2, SI[i]) === -1).map((n, k) => SI[n - 1]).sort((a, b) => a - b);
  ok(back.join() === "17,18", `Ex2 +2 gives back a stroke on SI 17 and 18 (${back})`);
  // exactly half: CHu x pct = -2.5 -> +3 (legacy Math.round would give +2)
  ok(W.playingFrom(-2.5, 100) === -3 && W.playingFrom(2.5, 100) === 3, "Ex2b +2.5 rounds to +3, 2.5 to 3");
}

// ---------------------------------------------------------------- Ex 3: nine holes
// 9-hole tee CR 35.6 / slope 125 / par 36, index 15.0: CH9u = 7.5 x 125/113 - 0.4 = 7.8965 -> 8
// PH 95% = round(7.5016) = 8 strokes on the nine; stored as the 18-hole equivalent 16 so strokesOn gives exactly 8.
{
  const NINE = { holeNums: [1, 2, 3, 4, 5, 6, 7, 8, 9], pars: [4, 5, 3, 4, 4, 3, 5, 4, 4], si: [7, 3, 17, 11, 1, 15, 5, 13, 9], rating: 35.6, slope: 125 };
  const u = W.courseHandicapU(15, NINE);
  ok(u.method === "whs9" && near(u.chu, 7.8965), `Ex3 CH9u = 7.8965 (${u.chu})`);
  const h = W.playingHandicap(15, NINE, 95, 54);
  ok(h.playingHcp === 16 && h.courseHcp === 16 && near(h.chu, 7.8965), `Ex3 PH9 = 8, stored 18-equivalent 16 (${JSON.stringify(h)})`);
  const strokes = NINE.si.reduce((t, si) => t + W.strokesOn(h.playingHcp, si), 0);
  ok(strokes === 8, `Ex3 exactly 8 strokes over the nine (${strokes})`);
  // nine-hole match play differences the nine's own values (no doubling): 8 v 2 -> 6 strokes on the nine
  const sc = { a: {}, b: {} }; for (const n of NINE.holeNums) { sc.a[n] = NINE.pars[n - 1]; sc.b[n] = NINE.pars[n - 1]; }
  const st = W.matchFromSides({ course: NINE, a: ["a"], b: ["b"], scores: sc, courseHcp: { a: 7.8965, b: 1.6 }, allowance: 100, kind: "singles", calc: W.HCP_CALC });
  // b gets 8 - 2 = 6 strokes; level par cards -> a wins the 6 stroke holes: 6 & 3 possible -> match over
  ok(st.phase === "final" && st.outcome === "A", `Ex3b nine-hole singles: the higher handicap receives 6 strokes on the nine (${st.score})`);
}

// ---------------------------------------------------------------- Ex 4: four-ball stroke play 85%
// CHu 10.4 -> round(8.84) = 9 · CHu 20.6 -> round(17.51) = 18 (team strokes from unrounded values)
{
  const s = W.teamStrokes({ kind: "fourball", size: 2, allowance: [85] }, { p: 10.4, q: 20.6 }, ["p", "q"]);
  ok(s.per.p === 9 && s.per.q === 18, `Ex4 four-ball stroke play 85%: 9 and 18 (${JSON.stringify(s.per)})`);
  // scramble 2: 35% x 6.3 + 15% x 18.7 = 2.205 + 2.805 = 5.01 -> 5 (one rounding at the end)
  const sc2 = W.teamStrokes({ kind: "scramble", size: 2, allowance: [35, 15] }, { p: 18.7, q: 6.3 }, ["p", "q"]);
  ok(sc2.team === 5, `Ex4b 2-player scramble 35/15: 5 (${sc2.team})`);
  // scramble 4: 25/20/15/10 of 4.2, 9.6, 14.4, 22.8 = 1.05 + 1.92 + 2.16 + 2.28 = 7.41 -> 7
  ok(W.teamStrokes({ kind: "scramble", size: 4, allowance: [25, 20, 15, 10] }, { a: 22.8, b: 4.2, c: 14.4, d: 9.6 }, ["a", "b", "c", "d"]).team === 7, "Ex4c 4-player scramble 25/20/15/10: 7");
  ok(near(W.teamHandicapU([22.8, 4.2, 14.4, 9.6], [25, 20, 15, 10]), 7.41), "Ex4d team handicap from unrounded values = 7.41 before rounding");
}

// ---------------------------------------------------------------- Ex 5: four-ball match play 90%, strokes off the lowest
// CHu A1 4.4, A2 12.6, B1 8.5, B2 17.4 -> adjusted 3.96, 11.34, 7.65, 15.66; lowest 3.96
//   strokes A1 0 · A2 round(7.38) = 7 · B1 round(3.69) = 4 · B2 round(11.70) = 12
// (legacy, each rounded first: CH 4, 13, 9, 17 -> 4, 12, 8, 15 -> 0, 8, 4, 11)
{
  const adj = { A1: 4.4 * 0.9, A2: 12.6 * 0.9, B1: 8.5 * 0.9, B2: 17.4 * 0.9 };
  const s = W.strokesOffLowest(adj);
  ok(s.A1 === 0 && s.A2 === 7 && s.B1 === 4 && s.B2 === 12, `Ex5 strokes off the lowest from unrounded values: ${JSON.stringify(s)}`);
  // through the match engine: only A1 (level par) and B2 (bogey everywhere) record scores, so B2's net decides each hole.
  const sc = { A1: {}, A2: {}, B1: {}, B2: {} };
  for (const n of NUMS) { sc.A1[n] = PARS[n - 1]; sc.B2[n] = PARS[n - 1] + 1; }
  const ch = { A1: 4.4, A2: 12.6, B1: 8.5, B2: 17.4 };
  const sim = (strokesB2) => { // A wins every hole where B2 gets no stroke; halves the rest
    let up = 0, thru = 0; for (const n of NUMS) { thru++; if (SI[n - 1] > strokesB2) up++; if (up > 18 - thru) return { up, left: 18 - thru }; } return { up, left: 0 };
  };
  const exp = sim(12), expL = sim(11);
  const st = W.matchFromSides({ course: BLUE, a: ["A1", "A2"], b: ["B1", "B2"], scores: sc, courseHcp: ch, allowance: 90, kind: "fourball", calc: W.HCP_CALC });
  ok(st.phase === "final" && st.outcome === "A" && st.score === (exp.left ? `${exp.up}&${exp.left}` : `${exp.up} UP`), `Ex5b engine: B2 receives 12 strokes -> ${st.score} (expected ${exp.up}&${exp.left})`);
  const lg = W.matchFromSides({ course: BLUE, a: ["A1", "A2"], b: ["B1", "B2"], scores: sc, courseHcp: { A1: 4, A2: 13, B1: 9, B2: 17 }, allowance: 90, kind: "fourball", calc: W.HCP_LEGACY });
  ok(lg.score === (expL.left ? `${expL.up}&${expL.left}` : `${expL.up} UP`), `Ex5c a legacy event keeps its arithmetic (B2 11 strokes -> ${lg.score})`);
  ok(st.score !== lg.score, "Ex5d the two calculations differ on this example (pairMatchFromCards rounded before differencing)");
}

// ---------------------------------------------------------------- Ex 6: foursomes match play 50% of the combined handicap
// Pair A CHu 6.4 + 13.4 = 19.8 -> 9.9 · Pair B 10.4 + 20.4 = 30.8 -> 15.4 · B receives round(5.5) = 6
// (rounded first: (6 + 13) x 0.5 = 9.5 -> 10 and (10 + 20) x 0.5 = 15 -> 5 strokes)
{
  const sc = { a1: {}, a2: {}, b1: {}, b2: {} };
  // the side's score is recorded on either partner's card (alternate shot): A on a1, B on b2; B makes bogey everywhere
  for (const n of NUMS) { sc.a1[n] = PARS[n - 1]; sc.b2[n] = PARS[n - 1] + 1; }
  const sim = (k) => { let up = 0, thru = 0; for (const n of NUMS) { thru++; if (SI[n - 1] > k) up++; if (up > 18 - thru) return `${up}&${18 - thru}`; } return `${up} UP`; };
  const st = W.matchFromSides({ course: BLUE, a: ["a1", "a2"], b: ["b1", "b2"], scores: sc, courseHcp: { a1: 6.4, a2: 13.4, b1: 10.4, b2: 20.4 }, allowance: 50, kind: "foursomes", calc: W.HCP_CALC });
  ok(st.phase === "final" && st.outcome === "A" && st.score === sim(6), `Ex6 foursomes: B receives 6 strokes -> ${st.score} (expected ${sim(6)}; 5 strokes would give ${sim(5)})`);
  // a partner recording a different score: the lowest recorded counts (as the scramble team ball)
  const sc2 = JSON.parse(JSON.stringify(sc)); for (const n of NUMS) sc2.a2[n] = PARS[n - 1] + 2;
  // WHS8 corrected: this asserted that the lower of two DISAGREEING partner cards silently counts. That stays true only
  // for events locked under whs-2024.1 (their stored arithmetic); under whs-2024.2 the hole has no team score until
  // the pair or the committee resolves it (worker/whs8_fixtures_test.mjs covers the resolution).
  const st2 = W.matchFromSides({ course: BLUE, a: ["a1", "a2"], b: ["b1", "b2"], scores: sc2, courseHcp: { a1: 6.4, a2: 13.4, b1: 10.4, b2: 20.4 }, allowance: 50, kind: "foursomes", calc: W.HCP_CALC_1 });
  ok(st2.score === st.score, "Ex6b whs-2024.1 event: the side's lowest recorded score counts (unchanged)");
  const st3 = W.matchFromSides({ course: BLUE, a: ["a1", "a2"], b: ["b1", "b2"], scores: sc2, courseHcp: { a1: 6.4, a2: 13.4, b1: 10.4, b2: 20.4 }, allowance: 50, kind: "foursomes", calc: W.HCP_CALC });
  ok(st3.thru === 0 && st3.phase !== "final", `Ex6c whs-2024.2: disagreeing partner cards leave every hole unscored (thru ${st3.thru})`);
}

// ---------------------------------------------------------------- Ex 7: different tees (CR - par is in the Course Handicap)
// index 18.0 · white CR 70.1/120 par 72 -> 18 x 120/113 - 1.9 = 17.2150 -> 17
//            · blue  CR 72.3/131 par 72 -> 18 x 131/113 + 0.3 = 21.1673 -> 21
//            · red   CR 71.0/125 par 74 -> 18 x 125/113 - 3.0 = 16.9115 -> 17
{
  const tee = (rating, slope, par18) => ({ holeNums: NUMS, pars: par18, si: SI, rating, slope });
  const RED_PARS = PARS.map((p, i) => (i === 2 || i === 10 ? p + 1 : p)); // two par-3s play as par 4: par 74
  const w = W.courseHandicapU(18, tee(70.1, 120, PARS)), b = W.courseHandicapU(18, tee(72.3, 131, PARS)), r = W.courseHandicapU(18, tee(71.0, 125, RED_PARS));
  ok(near(w.chu, 17.2150) && near(b.chu, 21.1673) && near(r.chu, 16.9115), `Ex7 white ${w.chu.toFixed(4)} · blue ${b.chu.toFixed(4)} · red ${r.chu.toFixed(4)}`);
  ok(W.playingHandicap(18, tee(70.1, 120, PARS), 100, 54).courseHcp === 17 && W.playingHandicap(18, tee(72.3, 131, PARS), 100, 54).courseHcp === 21 && W.playingHandicap(18, tee(71.0, 125, RED_PARS), 100, 54).courseHcp === 17, "Ex7b Course Handicaps 17 / 21 / 17");
  // singles between a blue-tee and a red-tee golfer: the difference of the Playing Handicaps (21 v 17 -> 4)
  const sc = { b: {}, r: {} }; for (const n of NUMS) { sc.b[n] = PARS[n - 1]; sc.r[n] = PARS[n - 1]; }
  const st = W.matchFromSides({ course: BLUE, a: ["r"], b: ["b"], scores: sc, courseHcp: { b: b.chu, r: r.chu }, allowance: 100, kind: "singles", calc: W.HCP_CALC });
  ok(st.phase === "final" && st.outcome === "B", `Ex7c the blue-tee golfer receives 4 strokes from the red-tee golfer (${st.score})`);
}

// ---------------------------------------------------------------- Ex 8: extra holes
// Strokes on extra holes follow the stroke index of the hole being replayed (as in the stipulated round).
{
  const alloc = W.allocateStrokes(6, SI);           // 6 strokes: SI 1..6
  const onHole = (n) => alloc[n - 1];
  ok(alloc.reduce((a, b) => a + b, 0) === 6 && onHole(5) === 1 && onHole(1) === 0 && onHole(2) === 1, "Ex8 6 strokes fall on SI 1-6 (hole 5 SI 1 yes; hole 1 SI 7 no)");
  ok(onHole(1) === W.allocateStrokes(6, SI)[0] && onHole(2) === 1, "Ex8b extra hole 19 (= hole 1) gives no stroke, extra hole 20 (= hole 2, SI 3) gives one");
}

// ---------------------------------------------------------------- Ex 9: full vs shortened events
// PH 14 over 18 holes: 14 strokes. Shortened to 12 holes: strokes only on the 12 holes played (SI <= 14 among them).
{
  const holes = W.boardHoles({ holeNums: NUMS, pars: PARS, si: SI });
  const scores = { p: {} }; for (const n of NUMS) scores.p[n] = PARS[n - 1] + 1;  // bogey golf
  const full = W.computeBoard({ holes, entries: [{ pid: "p", name: "P", status: "active", playingHcp: 14, flight: null, penalty: 0 }], scores, competition: "net" });
  ok(full.rows[0].gross === 90 && full.rows[0].net === 76, `Ex9 full 18: gross 90, net 76 (${full.rows[0].gross}/${full.rows[0].net})`);
  const short = W.computeBoard({ holes: holes.slice(0, 12), entries: [{ pid: "p", name: "P", status: "active", playingHcp: 14, flight: null, penalty: 0 }], scores, competition: "net" });
  const exp = holes.slice(0, 12).reduce((t, h) => t + W.strokesOn(14, h.si), 0);
  const g12 = holes.slice(0, 12).reduce((t, h) => t + h.par + 1, 0);
  ok(short.rows[0].gross === g12 && short.rows[0].net === g12 - exp, `Ex9b shortened to 12 holes: ${exp} strokes on the holes played (net ${short.rows[0].net})`);
}

// ---------------------------------------------------------------- versioning
// WHS8 corrected: new events lock under whs-2024.2 (team rounding / foursomes conflicts); whs-2024.1 events keep their own version
ok(W.HCP_CALC === "whs-2024.2" && W.calcOf(undefined) === W.HCP_LEGACY && W.calcOf("whs-2024.1") === W.HCP_CALC_1 && W.isUnrounded("whs-2024.1") && W.isUnrounded(W.HCP_CALC), "calc versions: absent = legacy (events locked before TOUR7); whs-2024.1 kept");
{
  // legacy keeps the old function exactly (rounded CH, then Math.round of the allowance)
  let same = true; for (let i = -40; i <= 360; i++) { const idx = i / 10; for (const pct of [100, 95, 90, 85, 80]) { const L = W.playingHandicap(idx, BLUE, pct, 54, W.HCP_LEGACY); const ch = W.courseHandicapWHS(idx, BLUE).ch; const ph = Math.max(-15, Math.min(54, Math.round(ch * pct / 100))); if (L.courseHcp !== ch || L.playingHcp !== (ph === 0 ? 0 : ph)) same = false; } }
  ok(same, "a legacy-locked event reproduces the pre-TOUR7 values for every index from +4.0 to 36.0 at 80-100%");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
