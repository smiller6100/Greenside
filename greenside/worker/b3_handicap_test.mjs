// Package B B-3 — correct NINE-HOLE handicap inputs. The estimated differential normalizes by the holes
// ACTUALLY PLAYED (18/hp), so a 9-hole round (front or back) contributes a correctly-scaled differential and
// is never treated as a full 18. Course rating/slope is not used (par-normalized estimate; rating/slope is a
// Package D refinement) — so a nine-hole round never inherits a full-18 rating/slope.
import { roundDiffs, estimateHandicap } from "../golf_bundle.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) { PASS++; } else { FAIL++; console.log("  FAIL:", m); } };
const near = (a, b, e = 0.001) => Math.abs(a - b) < e;

const holes = (from, to, par = 4) => Array.from({ length: to - from + 1 }, (_, i) => ({ num: from + i, par }));
const scores = (from, to, s = 5) => { const o = {}; for (let n = from; n <= to; n++) o[n] = s; return o; };
const round = (from, to, s, date = Date.now()) => ({ me: "p1", endedAt: date, course: holes(from, to), scores: { p1: scores(from, to, s) } });

// 18 holes, 5 on every par 4 => gross 90, par 72 => diff (90-72)*(18/18) = 18.
const d18 = roundDiffs([round(1, 18, 5)]);
ok(d18.length === 1 && near(d18[0].diff, 18), `h: an 18-hole round (+18) => differential 18 (got ${d18[0]?.diff})`);

// FRONT 9 (holes 1-9), 5 on every par 4 => gross 45, par 36 => diff (45-36)*(18/9) = 18 (same as +18 over 18).
const dFront = roundDiffs([round(1, 9, 5)]);
ok(dFront.length === 1 && near(dFront[0].diff, 18), `h: a front-9 round (+9 over 9) normalizes to 18, not 9 (got ${dFront[0]?.diff})`);

// BACK 9 (holes 10-18, the real hole numbers) => identical normalization; the back nine is not treated as 18.
const dBack = roundDiffs([round(10, 18, 5)]);
ok(dBack.length === 1 && near(dBack[0].diff, 18), `h: a back-9 round (real holes 10-18) normalizes to 18 (got ${dBack[0]?.diff})`);

// A better 9-hole round (+4 over 9) => (40-36)*2 = 8, NOT 4 — the nine-hole input scales to an 18-hole basis.
const dGood9 = roundDiffs([{ me: "p1", endedAt: Date.now(), course: holes(1, 9), scores: { p1: { 1: 4, 2: 4, 3: 4, 4: 4, 5: 5, 6: 5, 7: 5, 8: 5, 9: 4 } } }]);
ok(near(dGood9[0].diff, 8), `h: a +4-over-9 round scales to an 8 differential (got ${dGood9[0]?.diff})`);

// Fewer than 9 holes is NOT eligible (an incomplete nine can't post a handicap differential).
const dShort = roundDiffs([round(1, 7, 5)]);
ok(dShort.length === 0, "h: a round under 9 holes posts no differential");

// The index aggregates 9- and 18-hole rounds on the same 18-hole basis (three +18-equivalent rounds => ~18).
const mix = roundDiffs([round(1, 18, 5, 3), round(1, 9, 5, 2), round(10, 18, 5, 1)]);
const est = estimateHandicap(mix);
ok(est && near(est.index, 18, 2.5), `h: 9- and 18-hole rounds aggregate on one 18-hole basis (index ${est?.index})`);

// P15 — a hole whose par was never recorded makes the differential unknowable: it is not "par 0" (45 over for a nine).
const noPar = round(1, 9, 5); noPar.course[3].par = null; const noneKnown = { ...round(1, 9, 5), course: Array.from({ length: 9 }, (_, i) => ({ num: i + 1 })) };
ok(roundDiffs([noPar]).length === 0 && roundDiffs([noneKnown]).length === 0, "h: a round with an unknown par posts no differential, never one against par 0");

console.log(`Package B B-3 nine-hole handicap inputs: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
