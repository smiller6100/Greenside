// WHS8 — independent WHS fixtures (pure, no worker). Every expected value below is derived BY HAND from the official
// rules and written into the fixture with its derivation; the test never calls the implementation's own helpers
// (roundWHS, courseHandicapU, teamHandicapU, strokesOffLowest, allocateStrokes...) to compute an expectation. It
// only calls the public entry points (playingHandicap, matchFromSides, teamStrokes, computeTeamBoard, teamBallCard,
// cleanConfig) and compares their output with the hand-derived numbers.
//
// Sources (the usga.org Appendix C page could not be fetched from this environment: the network proxy refused
// www.usga.org with HTTP 403 on 2026-12-17; the allowance values are the ones the owner's reviewer confirmed against
// Appendix C, Rules of Handicapping, effective 2024):
//   Rule 6.1b    Course Handicap = Handicap Index x (Slope Rating / 113) + (Course Rating - par)
//   Rule 6.1c    9-hole Course Handicap = (Handicap Index / 2) x (Slope / 113) + (9-hole Course Rating - 9-hole par)
//   Rule 6.2a    Playing Handicap = Course Handicap x handicap allowance; the allowance applies to the UNROUNDED
//                Course Handicap and the result is rounded to the nearest whole number, .5 upward (for a plus
//                handicap, .5 rounds to the higher plus figure: +2.5 -> +3)
//   Appendix C   individual stroke play 95% · singles match play 100% · four-ball stroke play 85% · four-ball match
//                play 90% · foursomes 50% of the combined team handicap · scramble 2: 35% low / 15% high ·
//                scramble 4: 25 / 20 / 15 / 10% from the lowest upward
//   Appendix C   match play: the player with the lowest Playing Handicap plays off zero and the others receive the
//                difference; singles: the difference between the two Playing Handicaps
//   Rule 6.1 / Appendix C (mixed tees): the (Course Rating - par) term already puts golfers on different tees on one
//                scale, so no further adjustment is made (2024 revision).
// Build + run from greenside/:
//   npx esbuild worker/_whs8_entry.ts --bundle --format=esm --outfile=whs8_bundle.mjs && node worker/whs8_fixtures_test.mjs
import * as W from "../whs8_bundle.mjs";
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
console.log("WHS8 independent WHS fixtures (hand-derived from the Rules of Handicapping)");

const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5];            // par 72
const SI = [5, 13, 17, 1, 9, 7, 15, 11, 3, 6, 14, 18, 2, 10, 8, 16, 12, 4];
const NUMS = PARS.map((_, i) => i + 1);
// hand-written: which holes receive a stroke for N strokes (holes whose SI <= N)
const holesWithSI = (n) => NUMS.filter((h) => SI[h - 1] <= n);

// ---------------------------------------------------------------- F1 Appendix C table (reviewer-confirmed values)
{
  const T = Object.fromEntries(W.WHS_ALLOWANCES.map((r) => [r.format, r]));
  const want = { "individual-stroke": "95", "singles-match": "100", "fourball-stroke": "85", "fourball-match": "90", foursomes: "50", "scramble-2": "35,15", "scramble-4": "25,20,15,10" };
  for (const [k, v] of Object.entries(want)) ok(T[k] && T[k].pct.join() === v && T[k].whs === true, `F1 ${k} = ${v}% and marked WHS recommended`);
  ok(T["aggregate-2"].whs === false, "F1 two-person aggregate is marked as a GS2 custom format (not in Appendix C)");
  ok(W.recommendedMatchAllowance("singles") === 100 && W.recommendedMatchAllowance("fourball") === 90 && W.recommendedMatchAllowance("foursomes") === 50, "F1 match defaults 100 / 90 / 50");
  ok(W.recommendedAllowance("scramble", 2).join() === "35,15" && W.recommendedAllowance("scramble", 4).join() === "25,20,15,10" && W.recommendedAllowance("fourball", 2).join() === "85", "F1 team defaults 85 / 35-15 / 25-20-15-10");
}

// ---------------------------------------------------------------- F2 GS2 defaults (calculation policy, not rules)
{
  ok(W.ORGANIZED_STROKE_DEFAULT === 95 && W.CASUAL_DEFAULT === 100, "F2 organized net stroke play 95%; everyday/casual 100%");
  ok(W.DEFAULT_CONFIG.allowance === 95 && W.cleanConfig({ name: "New" }, W.DEFAULT_CONFIG).allowance === 95, "F2 a NEW tournament defaults to 95%");
  const old = { ...W.DEFAULT_CONFIG, allowance: 100 };
  ok(W.cleanConfig({}, old).allowance === 100, "F2 an existing event stored at 100% re-reads as 100% (normalize never changes it)");
  ok(W.cleanConfig({ allowance: 100 }, W.DEFAULT_CONFIG).allowance === 100, "F2 the committee may choose 100% before the start");
  const tpl = Object.fromEntries(W.TEMPLATES.map((t) => [t.id, t.patch]));
  ok(tpl.medal.allowance === 95 && tpl.merit.allowance === 95 && tpl.championship.allowance === 95 && tpl.shotgun.allowance === 95, "F2 organized-event templates start at 95%");
  ok(W.cleanConfig({ match: { kind: "singles" } }, W.DEFAULT_CONFIG).allowance === 100, "F2 a match play event's stroke record stays at 100% (its allowance is the match rule)");
}

// ---------------------------------------------------------------- F3 individual Playing Handicap (Rules 6.1b, 6.2a)
// Tee CR 69.5 / slope 118 / par 72 (PARS above), index 20.0:
//   CHu = 20.0 x 118/113 + (69.5 - 72) = 20.884956 - 2.5 = 18.384956   CH = 18
//   PH 95% = 18.384956 x 0.95 = 17.465708 -> 17        PH 100% = 18
//   (rounding the CH first would give 18 x 0.95 = 17.1 -> 17: same here)
// index 7.3: CHu = 7.3 x 118/113 - 2.5 = 7.623009 - 2.5 = 5.123009   CH 5
//   PH 95% = 4.866858 -> 5     (CH first: 5 x 0.95 = 4.75 -> 5)
// index 26.9: CHu = 28.090265 - 2.5 = 25.590265   CH 26
//   PH 95% = 24.310752 -> 24   (CH first: 26 x 0.95 = 24.7 -> 25: the premature rounding the 2024 order avoids)
{
  const TEE = { holeNums: NUMS, pars: PARS, si: SI, rating: 69.5, slope: 118 };
  const a = W.playingHandicap(20.0, TEE, 95, 54), a100 = W.playingHandicap(20.0, TEE, 100, 54);
  ok(a.courseHcp === 18 && a.playingHcp === 17 && a100.playingHcp === 18, `F3 index 20.0: CH 18, PH95 17, PH100 18 (${JSON.stringify(a)})`);
  ok(W.playingHandicap(7.3, TEE, 95, 54).playingHcp === 5, "F3 index 7.3: PH95 5");
  const c = W.playingHandicap(26.9, TEE, 95, 54);
  ok(c.courseHcp === 26 && c.playingHcp === 24, `F3 index 26.9: CH 26, PH95 24 from the unrounded 25.5903 (${JSON.stringify(c)})`);
  ok(W.playingHandicap(26.9, TEE, 95, 54, W.HCP_LEGACY).playingHcp === 25, "F3 a legacy-locked event keeps its stored arithmetic (25)");
}

// ---------------------------------------------------------------- F4 plus handicaps
// Tee CR 73.4 / slope 128 / par 72, index +3.6 (stored -3.6):
//   CHu = -3.6 x 128/113 + 1.4 = -4.077876 + 1.4 = -2.677876  -> CH +3
//   PH 95% = -2.543982 -> +3 (nearest whole number)          PH 100% = +3
// A plus Playing Handicap GIVES strokes back from the easiest holes (SI 18, 17, 16).
{
  const TEE = { holeNums: NUMS, pars: PARS, si: SI, rating: 73.4, slope: 128 };
  const p = W.playingHandicap(-3.6, TEE, 95, 54);
  ok(p.courseHcp === -3 && p.playingHcp === -3, `F4 index +3.6: CH +3, PH95 +3 (${JSON.stringify(p)})`);
  // net board: level-par card, PH +3 -> net 75 (three strokes added on SI 16, 17, 18)
  const holes = W.boardHoles({ holeNums: NUMS, pars: PARS, si: SI });
  const sc = { p: {} }; for (const h of NUMS) sc.p[h] = PARS[h - 1];
  const b = W.computeBoard({ holes, entries: [{ pid: "p", name: "P", status: "active", playingHcp: -3, flight: null, penalty: 0 }], scores: sc, competition: "net" });
  ok(b.rows[0].gross === 72 && b.rows[0].net === 75, `F4 level par off +3 nets 75 (${b.rows[0].net})`);
  // .5 exactly: four-ball stroke play at a custom 90% of CH -5.0 = -4.5 -> +5 (whs-2024.2); Math.round gave +4
  const fb = W.teamStrokes({ kind: "fourball", size: 2, allowance: [90] }, { x: -5, y: 12 }, ["x", "y"], W.HCP_CALC);
  ok(fb.per.x === -5 && fb.per.y === 11, `F4 team strokes: -4.5 -> +5, 10.8 -> 11 (${JSON.stringify(fb.per)})`);
  const fbOld = W.teamStrokes({ kind: "fourball", size: 2, allowance: [90] }, { x: -5, y: 12 }, ["x", "y"], W.HCP_CALC_1);
  ok(fbOld.per.x === -4, "F4 an event locked under whs-2024.1 keeps its stored arithmetic (-4)");
  // scramble with a plus golfer: 35% x -10 + 15% x 0 = -3.5 -> +4 (whs-2024.2); legacy one-decimal-then-round gave +3
  ok(W.teamStrokes({ kind: "scramble", size: 2, allowance: [35, 15] }, { x: -10, y: 0 }, ["x", "y"], W.HCP_CALC).team === -4, "F4 scramble -3.5 -> +4");
  ok(W.teamStrokes({ kind: "scramble", size: 2, allowance: [35, 15] }, { x: -10, y: 0 }, ["x", "y"], W.HCP_CALC_1).team === -3, "F4 whs-2024.1 scramble keeps -3");
}

// ---------------------------------------------------------------- F5 the reviewer's scramble finding (one rounding)
// Course Handicaps 5 and 11.4, 2-player scramble 35% low / 15% high:
//   0.35 x 5 = 1.75 · 0.15 x 11.4 = 1.71 · team = 3.46 -> 3   (rounding to 3.5 first and again gives 4: the defect)
// 4-player 25/20/15/10 of 3.8, 9.6, 14.2, 21.4: 0.95 + 1.92 + 2.13 + 2.14 = 7.14 -> 7
// 4-player of 2.0, 6.0, 10.0, 15.0: 0.5 + 1.2 + 1.5 + 1.5 = 4.7 -> 5 ; order matters (lowest gets 25%):
//   same handicaps given in another order -> still 5
{
  const s2 = W.teamStrokes({ kind: "scramble", size: 2, allowance: [35, 15] }, { lo: 5, hi: 11.4 }, ["hi", "lo"], W.HCP_CALC);
  ok(s2.team === 3, `F5 CH 5 and 11.4 at 35/15: 3.46 -> 3 (got ${s2.team})`);
  const s2old = W.teamStrokes({ kind: "scramble", size: 2, allowance: [35, 15] }, { lo: 5, hi: 11.4 }, ["hi", "lo"], W.HCP_CALC_1);
  ok(s2old.team === 4, `F5 events locked under whs-2024.1 keep their stored team handicap (4) — never recalculated`);
  ok(W.teamStrokes({ kind: "scramble", size: 2, allowance: [35, 15] }, { lo: 5, hi: 11.4 }, ["hi", "lo"]).team === 4, "F5 no version given = the original arithmetic (legacy callers unchanged)");
  ok(W.teamStrokes({ kind: "scramble", size: 4, allowance: [25, 20, 15, 10] }, { a: 21.4, b: 3.8, c: 14.2, d: 9.6 }, ["a", "b", "c", "d"], W.HCP_CALC).team === 7, "F5 4-player 7.14 -> 7");
  ok(W.teamStrokes({ kind: "scramble", size: 4, allowance: [25, 20, 15, 10] }, { a: 15, b: 10, c: 6, d: 2 }, ["a", "b", "c", "d"], W.HCP_CALC).team === 5, "F5 4-player 4.7 -> 5, lowest gets 25% whatever the order");
  // through the team board: a 2-player scramble team of CH 5 and 11.4 on a level-par team card nets 72 - 3 = 69
  const holes = W.boardHoles({ holeNums: NUMS, pars: PARS, si: SI });
  const sc = { lo: {}, hi: {} }; for (const h of NUMS) sc.lo[h] = PARS[h - 1];
  const rows = W.computeTeamBoard({ holes, teams: [{ id: "1A", group: "1", pids: ["lo", "hi"] }], rule: { kind: "scramble", size: 2, allowance: [35, 15] }, scores: sc, courseHcp: { lo: 5, hi: 11.4 }, competition: "net", calc: W.HCP_CALC });
  ok(rows[0].hcp === 3 && rows[0].net === 69, `F5 team board: handicap 3, net 69 (${rows[0].hcp}/${rows[0].net})`);
}

// ---------------------------------------------------------------- F6 nine holes (Rule 6.1c)
// 9-hole tee CR 34.2 / slope 110 / par 35, index 18.4:
//   CH9u = 9.2 x 110/113 + (34.2 - 35) = 8.955752 - 0.8 = 8.155752   9-hole CH 8
//   PH 95% = 7.747965 -> 8 strokes over the nine; the nine's SIs are the odd numbers 1..17 here, and with 8 strokes
//   every hole except the one with SI 17 receives one.
{
  const NP = [4, 4, 3, 5, 4, 4, 3, 4, 4], NS = [5, 13, 17, 1, 9, 7, 15, 11, 3];
  const NINE = { holeNums: [1, 2, 3, 4, 5, 6, 7, 8, 9], pars: NP, si: NS, rating: 34.2, slope: 110 };
  const h = W.playingHandicap(18.4, NINE, 95, 54);
  ok(h.playingHcp === 16 && h.courseHcp === 16, `F6 PH9 = 8, stored as the 18-hole equivalent 16 (${JSON.stringify(h)})`);
  const holes = W.boardHoles({ holeNums: NINE.holeNums, pars: NP, si: NS });
  const sc = { p: {} }; for (const n of NINE.holeNums) sc.p[n] = NP[n - 1] + 1;           // bogey every hole: 44
  const b = W.computeBoard({ holes, entries: [{ pid: "p", name: "P", status: "active", playingHcp: h.playingHcp, flight: null, penalty: 0 }], scores: sc, competition: "net" });
  ok(b.rows[0].gross === 44 && b.rows[0].net === 36, `F6 bogey golf over the nine nets 44 - 8 = 36 (${b.rows[0].net})`);
  // nine-hole singles: PH9 8 v PH9 2 -> 6 strokes, on the six lowest SIs of the nine (1, 3, 5, 7, 9, 11)
  const sc2 = { a: {}, b: {} }; for (const n of NINE.holeNums) { sc2.a[n] = NP[n - 1] + 1; sc2.b[n] = NP[n - 1]; }
  // a (8) gets 6 strokes; bogey v par: a halves the 6 stroke holes and loses the 3 others (holes 2, 3, 7: SI 13, 17, 15)
  // -> b is 3 up after hole 7 with 2 to play: closed out 3&2
  const st = W.matchFromSides({ course: NINE, a: ["a"], b: ["b"], scores: sc2, courseHcp: { a: 8.155752, b: 2.1 }, allowance: 100, kind: "singles", calc: W.HCP_CALC });
  ok(st.phase === "final" && st.outcome === "B" && st.score === "3&2", `F6 nine-hole singles: 6 strokes on the six hardest of the nine -> B 3&2 (${st.score})`);
}

// ---------------------------------------------------------------- F7 mixed tees (Rule 6.1b; Appendix C)
// Same index 10.0 on two tees of one course:
//   white CR 70.1 / 120 / par 72: 10 x 120/113 - 1.9 = 10.619469 - 1.9 = 8.719469 -> PH100 9
//   red   CR 71.0 / 125 / par 74: 10 x 125/113 - 3.0 = 11.061947 - 3.0 = 8.061947 -> PH100 8
// Singles at 100%: the difference 9 - 8 = 1 stroke to the white-tee golfer, on SI 1 (hole 4).
{
  const RED_PARS = PARS.map((p, i) => (i === 2 || i === 6 ? p + 1 : p)); // two par 3s play as par 4: par 74
  const w = W.playingHandicap(10, { holeNums: NUMS, pars: PARS, si: SI, rating: 70.1, slope: 120 }, 100, 54);
  const r = W.playingHandicap(10, { holeNums: NUMS, pars: RED_PARS, si: SI, rating: 71.0, slope: 125 }, 100, 54);
  ok(w.playingHcp === 9 && r.playingHcp === 8, `F7 white 9, red 8 (${w.playingHcp}/${r.playingHcp})`);
  // level gross scores on every hole: the stroke on hole 4 wins it for white -> white 1 UP
  const sc = { w: {}, r: {} }; for (const h of NUMS) { sc.w[h] = PARS[h - 1]; sc.r[h] = PARS[h - 1]; }
  const st = W.matchFromSides({ course: { holeNums: NUMS, pars: PARS, si: SI }, a: ["w"], b: ["r"], scores: sc, courseHcp: { w: w.chu, r: r.chu }, allowance: 100, kind: "singles", calc: W.HCP_CALC });
  ok(st.phase === "final" && st.outcome === "A" && st.score === "1 UP", `F7 one stroke to the white-tee golfer decides the match (${st.score})`);
}

// ---------------------------------------------------------------- F8 singles: difference of ROUNDED Playing Handicaps
// CHu 10.5 and 3.4 at 100%: PH 11 (10.5 rounds up) and 3 -> 8 strokes (the unrounded difference 7.1 would give 7)
// Level gross scores: the higher handicap wins the 8 stroke holes (SI 1-8) -> clinched 8&? : simulate by hand below.
{
  const sc = { a: {}, b: {} }; for (const h of NUMS) { sc.a[h] = PARS[h - 1]; sc.b[h] = PARS[h - 1]; }
  const st = W.matchFromSides({ course: { holeNums: NUMS, pars: PARS, si: SI }, a: ["a"], b: ["b"], scores: sc, courseHcp: { a: 10.5, b: 3.4 }, allowance: 100, kind: "singles", calc: W.HCP_CALC });
  // by hand: stroke holes (SI <= 8) in play order: 1 (SI5), 4 (SI1), 6 (SI7), 9 (SI3), 10 (SI6), 13 (SI2), 15 (SI8), 18 (SI4)
  // a is 1 up after 1, 2 after 4, 3 after 6, 4 after 9, 5 after 10, 6 after 13 with 5 to play: closed out 6&5
  ok(holesWithSI(8).join() === "1,4,6,9,10,13,15,18", "F8 hand table: SI <= 8 holes");
  ok(st.phase === "final" && st.outcome === "A" && st.score === "6&5", `F8 8 strokes -> A wins 6&5 (got ${st.score}; 7 strokes would leave hole 15 halved and the match open after 13)`);
}

// F8b discriminating card: the receiver makes bogey exactly on the SI <= 8 holes, par elsewhere; the other golfer par
// everywhere. 8 strokes -> every hole halved -> "Halved". 7 strokes (the unrounded difference 7.1) -> hole 15 (SI 8)
// lost -> B 1 UP.
{
  const sc = { a: {}, b: {} }; for (const h of NUMS) { sc.a[h] = PARS[h - 1] + (SI[h - 1] <= 8 ? 1 : 0); sc.b[h] = PARS[h - 1]; }
  const st = W.matchFromSides({ course: { holeNums: NUMS, pars: PARS, si: SI }, a: ["a"], b: ["b"], scores: sc, courseHcp: { a: 10.5, b: 3.4 }, allowance: 100, kind: "singles", calc: W.HCP_CALC });
  ok(st.phase === "final" && st.outcome === "halved", `F8b 8 strokes (rounded PHs 11 - 3), not 7: the match is halved (${st.score})`);
}

// ---------------------------------------------------------------- F9 four-ball match play 90%, off the lowest, unrounded
// CHu A1 2.0, A2 13.0, B1 6.0, B2 9.0 -> 90%: 1.8, 11.7, 5.4, 8.1; lowest 1.8 -> 0, 9.9 -> 10, 3.6 -> 4, 6.3 -> 6
// Only A2 (bogey everywhere, 10 strokes) and B1 (par everywhere, 4 strokes) record: per hole A2 nets bogey-1 on SI<=10,
// B1 nets par-1 on SI<=4. Hand result per hole: SI 1-4: A2 par v B1 birdie -> B; SI 5-10: A2 par v B1 par -> halve;
// SI 11-18: A2 bogey v B1 par -> B. B wins 12 holes, A none.
{
  const sc = { A1: {}, A2: {}, B1: {}, B2: {} };
  for (const h of NUMS) { sc.A2[h] = PARS[h - 1] + 1; sc.B1[h] = PARS[h - 1]; }
  const st = W.matchFromSides({ course: { holeNums: NUMS, pars: PARS, si: SI }, a: ["A1", "A2"], b: ["B1", "B2"], scores: sc, courseHcp: { A1: 2, A2: 13, B1: 6, B2: 9 }, allowance: 90, kind: "fourball", calc: W.HCP_CALC });
  // B's lead by hole (B wins a hole unless its SI is 5..10): holes 1 (SI5) halve, 2 (13) B, 3 (17) B, 4 (1) B, 5 (9) halve,
  // 6 (7) halve, 7 (15) B, 8 (11) B, 9 (3) B -> B 6 up after 9 ; 10 (6) halve, 11 (14) B 7 up with 7 to play -> 8? no:
  // after 11 holes B is 7 up with 7 to play -> not yet; 12 (18) B 8 up with 6 to play -> closed out 8&6.
  ok(st.phase === "final" && st.outcome === "B" && st.score === "8&6", `F9 four-ball 90% off the lowest -> B 8&6 (${st.score})`);
}

// ---------------------------------------------------------------- F10 foursomes: 50% of the combined CHu, one rounding
// Pair A CHu 3.2 + 8.9 = 12.1 -> 6.05 ; Pair B 15.6 + 21.0 = 36.6 -> 18.3 ; difference 12.25 -> 12 strokes to B
// A records par on every hole (one card), B bogey on every hole: B nets par on its 12 stroke holes (SI 1-12, halves)
// and loses the other 6 (SI 13-18: holes 2, 3, 7, 11, 12, 16).
// By hand: A wins 2, 3 (2 up), 7 (3), 11 (4), 12 (5 up, 6 to play); 13 and 14 halved -> 5 up with 4 to play: 5&4.
{
  const sc = { a1: {}, a2: {}, b1: {}, b2: {} };
  for (const h of NUMS) { sc.a1[h] = PARS[h - 1]; sc.b2[h] = PARS[h - 1] + 1; }
  const st = W.matchFromSides({ course: { holeNums: NUMS, pars: PARS, si: SI }, a: ["a1", "a2"], b: ["b1", "b2"], scores: sc, courseHcp: { a1: 3.2, a2: 8.9, b1: 15.6, b2: 21.0 }, allowance: 50, kind: "foursomes", calc: W.HCP_CALC });
  ok(holesWithSI(18).filter((h) => SI[h - 1] > 12).join() === "2,3,7,11,12,16", "F10 hand table: SI 13-18 holes");
  ok(st.phase === "final" && st.outcome === "A" && st.score === "5&4", `F10 foursomes 12 strokes -> A 5&4 (${st.score})`);
}

// F10b discriminating card: B makes bogey exactly on the SI <= 13 holes, par elsewhere; A par everywhere.
// 12 strokes (one rounding of 12.25) -> hole 2 (SI 13) lost -> A 1 UP.
// 13 strokes (Course Handicaps rounded first: (3 + 9) x 0.5 = 6 and (16 + 21) x 0.5 = 18.5 -> 19) -> "Halved".
{
  const sc = { a1: {}, a2: {}, b1: {}, b2: {} };
  for (const h of NUMS) { sc.a1[h] = PARS[h - 1]; sc.b1[h] = PARS[h - 1] + (SI[h - 1] <= 13 ? 1 : 0); }
  const st = W.matchFromSides({ course: { holeNums: NUMS, pars: PARS, si: SI }, a: ["a1", "a2"], b: ["b1", "b2"], scores: sc, courseHcp: { a1: 3.2, a2: 8.9, b1: 15.6, b2: 21.0 }, allowance: 50, kind: "foursomes", calc: W.HCP_CALC });
  ok(st.phase === "final" && st.outcome === "A" && st.score === "1 UP", `F10b 12 strokes, not 13: A 1 UP (${st.score})`);
}

// ---------------------------------------------------------------- F11 foursomes team ball: conflicts are explicit
{
  const sc = { a1: { 1: 4, 2: 5, 3: 3 }, a2: { 1: 4, 2: 6 } };           // hole 1 agreed, hole 2 conflict, hole 3 single
  const strict = W.teamBallCard(["a1", "a2"], [1, 2, 3, 4], sc, null, true);
  ok(strict.card.join() === "4,,3," && strict.conflicts.length === 1 && strict.conflicts[0].hole === 2, `F11 whs-2024.2: agreed 4, conflict -> no score, single 3, empty -> none (${strict.card})`);
  const lenient = W.teamBallCard(["a1", "a2"], [1, 2, 3, 4], sc, null, false);
  ok(lenient.card.join() === "4,5,3," && lenient.conflicts.length === 1, "F11 earlier versions: the lower value (stored arithmetic), conflict still reported");
  const res = { 2: { v: 6, cards: { a1: 5, a2: 6 } } };
  const r1 = W.teamBallCard(["a1", "a2"], [1, 2, 3], sc, res, true);
  ok(r1.card.join() === "4,6,3" && !r1.conflicts.length && r1.resolved.join() === "2", "F11 a committee resolution for exactly these cards sets the side's one score (6)");
  const sc2 = { a1: { ...sc.a1, 2: 7 }, a2: sc.a2 };
  const r2 = W.teamBallCard(["a1", "a2"], [1, 2, 3], sc2, res, true);
  ok(r2.card[1] == null && r2.conflicts.length === 1, "F11 a later edit to either card re-opens the hole (fail closed)");
  const sc3 = { a1: { ...sc.a1, 2: 6 }, a2: sc.a2 };
  ok(W.teamBallCard(["a1", "a2"], [1, 2, 3], sc3, null, true).card[1] === 6, "F11 the pair correcting a card resolves it (cards agree)");
  ok(W.pairKey(["b", "a"]) === "a+b", "F11 a side's resolution key is its golfers, sorted");
  const cf = W.foursomesConflicts({ holeNums: NUMS, a: ["a1", "a2"], b: ["b1", "b2"], scores: { ...sc, b1: { 1: 5 }, b2: { 1: 4 } }, calc: W.HCP_CALC });
  ok(cf.length === 2 && cf.some((k) => k.side === "A" && k.hole === 2) && cf.some((k) => k.side === "B" && k.hole === 1), "F11 both sides' conflicts are listed for the committee");
}

// ---------------------------------------------------------------- F12 shortened competitions
// Stroke play shortened to holes 1-12: a golfer on PH 14 receives strokes only on the holes PLAYED whose SI <= 14:
//   holes 1-12 SIs 5,13,17,1,9,7,15,11,3,6,14,18 -> SI <= 14 on holes 1,2,4,5,6,8,9,10,11 = 9 strokes.
// Bogey golf over 12 holes: gross 50 + 12 = 62 (pars 4,4,3,5,4,4,3,4,5,4,4,3 = 47 -> 59) ... by hand: par 47, gross 59,
// net 59 - 9 = 50.
{
  const holes = W.boardHoles({ holeNums: NUMS, pars: PARS, si: SI }).slice(0, 12);
  const sc = { p: {} }; for (const h of NUMS) sc.p[h] = PARS[h - 1] + 1;
  const b = W.computeBoard({ holes, entries: [{ pid: "p", name: "P", status: "active", playingHcp: 14, flight: null, penalty: 0 }], scores: sc, competition: "net" });
  ok(PARS.slice(0, 12).reduce((a, c) => a + c, 0) === 47, "F12 hand table: par 47 over holes 1-12");
  ok(b.rows[0].gross === 59 && b.rows[0].net === 50, `F12 shortened stroke play: 9 strokes on the 12 holes played (gross ${b.rows[0].gross}, net ${b.rows[0].net})`);
  // Match play shortened by the committee to 12 holes: GS2 allocates the stroke difference over the holes in the match
  // by their stroke-index order (the same rule as a 9-hole match). Recorded here as current GS2 behaviour; whether a
  // committee prefers SI <= difference on the 18-hole table is a policy question listed in docs/review/whs8/NOTES.md.
  const sc2 = { a: {}, b: {} }; for (const h of NUMS) { sc2.a[h] = PARS[h - 1]; sc2.b[h] = PARS[h - 1]; }
  const st = W.matchFromSides({ course: { holeNums: NUMS.slice(0, 12), pars: PARS, si: SI }, a: ["a"], b: ["b"], scores: sc2, courseHcp: { a: 4, b: 0 }, allowance: 100, kind: "singles", calc: W.HCP_CALC });
  // 4 strokes over holes 1-12 -> the four lowest SIs among them: 4 (SI1), 9 (SI3), 1 (SI5), 10 (SI6); level cards:
  // A wins 1, 4, 9, 10 -> 4 up after 10 with 2 to play: 4&2. (On the 18-hole table, SI <= 4 inside holes 1-12 is only
  // holes 4 and 9: 2 strokes.)
  ok(st.phase === "final" && st.outcome === "A" && st.score === "4&2", `F12 shortened 12-hole match: 4 strokes on the 4 hardest holes played (${st.score})`);
}

// ---------------------------------------------------------------- F13 version stamp and rollback readability
{
  ok(W.CALC_STAMP.calc === "whs-2024.1" && W.CALC_STAMP.calcRev === 2, "F13 new events store calc whs-2024.1 + calcRev 2");
  ok(W.eventCalc(W.CALC_STAMP) === W.HCP_CALC && W.eventCalc({ calc: "whs-2024.1" }) === W.HCP_CALC_1 && W.eventCalc({}) === W.HCP_LEGACY && W.eventCalc(null) === W.HCP_CALC, "F13 eventCalc: rev 2 -> whs-2024.2, TOUR7 -> whs-2024.1, none -> legacy, not locked -> current");
  // the Package 7 build's reader, verbatim: calcOf = (v) => (v === "whs-2024.1" ? "whs-2024.1" : "legacy")
  const p7calcOf = (v) => (v === "whs-2024.1" ? "whs-2024.1" : "legacy");
  ok(p7calcOf(W.CALC_STAMP.calc) === "whs-2024.1", "F13 rollback: a pre-WHS8 build still reads these events as the unrounded sequence (PH and matches unchanged)");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
