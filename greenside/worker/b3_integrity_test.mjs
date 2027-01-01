// Package B B-3 — basic course-data integrity (golfer-facing), per the owner's actual defect: a par-3 shown
// as a par-5. courseIntegrityReport flags par that is out of range OR grossly inconsistent with the selected
// tee's yardage (a short "par 5", a long "par 3"), plus an unusual total par — WITHOUT auto-correcting or
// fabricating. Regression fixtures from the owner directive. (Geometry/cross-source QA/QC is B4/Package C.)
import { courseIntegrityReport } from "../golf_bundle.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) { PASS++; } else { FAIL++; console.log("  FAIL:", m); } };
const flagged = (course, num) => courseIntegrityReport(course).issues.some((i) => i.num === num);

// A clean 18-hole course (par 72, sensible yardages) — baseline, no issues.
const clean = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: i % 6 === 4 ? 5 : i % 6 === 2 ? 3 : 4, yards: i % 6 === 4 ? 540 : i % 6 === 2 ? 160 : 410 }));
ok(courseIntegrityReport(clean).issues.length === 0 && !courseIntegrityReport(clean).totalNote, "i: a clean scorecard raises no integrity issues");

// FIXTURE — the owner's defect: a 145-yard hole incorrectly labeled par 5.
{ const c = clean.map((h, i) => (i === 3 ? { num: 4, par: 5, yards: 145 } : h));
  ok(flagged(c, 4), "i: a 145-yard hole labeled par 5 is FLAGGED (the owner's actual defect)"); }

// FIXTURE — a valid par 5 (540 yds) is NOT flagged.
{ const c = clean.map((h, i) => (i === 3 ? { num: 4, par: 5, yards: 540 } : h));
  ok(!flagged(c, 4), "i: a valid 540-yard par 5 is NOT flagged"); }

// FIXTURE — a valid par 3 (150 yds) is NOT flagged; a long "par 3" (480 yds) IS flagged.
{ const c = clean.map((h, i) => (i === 2 ? { num: 3, par: 3, yards: 150 } : h));
  ok(!flagged(c, 3), "i: a valid 150-yard par 3 is NOT flagged"); }
{ const c = clean.map((h, i) => (i === 2 ? { num: 3, par: 3, yards: 480 } : h));
  ok(flagged(c, 3), "i: a 480-yard hole labeled par 3 is FLAGGED (looks like a par 4/5)"); }

// FIXTURE — wrong tee yardages (a par 5 with a par-4-ish 300-yard tee value) is flagged.
{ const c = clean.map((h, i) => (i === 4 ? { num: 5, par: 5, yards: 300 } : h));
  ok(flagged(c, 5), "i: a par 5 with a clearly-too-short 300-yard tee value is FLAGGED"); }

// FIXTURE — out-of-range par (par 7).
{ const c = clean.map((h, i) => (i === 0 ? { num: 1, par: 7, yards: 600 } : h));
  ok(flagged(c, 1), "i: an out-of-range par (7) is FLAGGED"); }

// FIXTURE — missing yardage is NOT yardage-flagged (unknown, not conflicting); par still range-checked.
{ const c = clean.map((h, i) => (i === 5 ? { num: 6, par: 5, yards: 0 } : h));
  ok(!flagged(c, 6), "i: a par-5 hole with no yardage yet is NOT yardage-flagged (unknown, not conflicting)"); }

// FIXTURE — unusual TOTAL par (a par-62 "18-hole" card) raises a total note.
{ const c = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 3, yards: 150 }));
  ok(/unusual for 18 holes/.test(courseIntegrityReport(c).totalNote), "i: an unusual total par (18 holes) raises a total-par note"); }

// Does NOT auto-correct: the report never changes par — it only reports (the input is read-only here).
{ const c = clean.map((h, i) => (i === 3 ? { num: 4, par: 5, yards: 145 } : h)); courseIntegrityReport(c);
  ok(c[3].par === 5, "i: the integrity report NEVER changes par from distance (report-only, no auto-correct)"); }

console.log(`Package B B-3 course-data integrity: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
