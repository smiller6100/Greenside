// WS-G (P3b) — later course association preserves the played round and recalculates History, Stats and the
// handicap estimate with no duplication. Uses the SAME modules the app uses: scorecardImport (build + attach),
// history (eligibility, display, merge, identity) and handicap (the one authoritative estimate).
// Run: node worker/p3b_later_assoc_test.mjs
import { build } from "esbuild";
import { unlinkSync } from "node:fs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const cwd = process.cwd();
const out = cwd + "/_p3b_assoc_bundle.mjs";
await build({ stdin: { contents: `
  export { buildImportedRound, attachCourseToRound, reviewFromRound } from "${cwd}/src/lib/scorecardImport.ts";
  export * from "${cwd}/src/lib/history.ts";
  export { estimatedHandicap } from "${cwd}/src/lib/handicap.ts";
  export { roundDiffs } from "${cwd}/src/lib/golf.ts";`, resolveDir: cwd, loader: "ts" },
  bundle: true, format: "esm", outfile: out, logLevel: "silent", alias: { react: cwd + "/worker/_mock_react.mjs" } });
globalThis.localStorage ??= { _m: new Map(), getItem(k) { return this._m.has(k) ? this._m.get(k) : null; }, setItem(k, v) { this._m.set(k, String(v)); }, removeItem(k) { this._m.delete(k); } };
const M = await import(out + "?t=" + Date.now());
try { unlinkSync(out); } catch {}
console.log("P3b later course association (History / Stats / handicap)");

const PAR = [4, 5, 4, 3, 4, 4, 5, 3, 4, 4, 4, 5, 3, 4, 4, 3, 5, 4];
const SI = [7, 3, 11, 1, 15, 5, 17, 13, 9, 8, 4, 12, 2, 16, 6, 18, 14, 10];
const YDS = PAR.map((p) => (p === 3 ? 165 : p === 5 ? 510 : 385));
const day = (d) => new Date(2026, 5, d, 12).getTime();
const review = (scores, holes = scores.map((_, i) => i + 1), names = ["Sam", "Lee"]) => ({ course: "Merril Hils", holes: holes.length, anyUncertain: false,
  players: names.map((n, pi) => ({ name: n, cells: holes.map((h, i) => ({ hole: h, value: pi === 0 ? scores[i] : scores[i] + 1, uncertain: false })) })) });
const courseOpts = (holes) => ({ coursePars: holes.map((h) => PAR[h - 1]), courseSI: holes.map((h) => SI[h - 1]), courseYards: holes.map((h) => YDS[h - 1]), courseId: "c_legends", version: "3", teeName: "White", rating: 69.0, slope: 125, layout: holes.length === 9 ? (holes[0] === 10 ? "back9" : "front9") : "18", parsComplete: true });
const s18 = (bump) => PAR.map((p, i) => p + ((i + bump) % 3 === 0 ? 1 : 0));

// History: five rounds already on a course + ONE imported round saved WITHOUT a course
const rounds = [1, 2, 3, 4, 5].map((d) => M.buildImportedRound(review(s18(d)), { whenTs: day(d), meIndex: 0, acct: "a1", ...courseOpts(PAR.map((_, i) => i + 1)) }));
const unmatchedScores = PAR.map((p) => p); unmatchedScores[0] = 3; unmatchedScores[6] = 4; // two birdies, even par otherwise -> -2
const orig = M.buildImportedRound(review(unmatchedScores), { whenTs: day(9), meIndex: 0, acct: "a1" });
orig.stats = { ip1: { 3: { putts: 1, fir: true } } };
const before = [orig, ...rounds];
const hcp0 = M.estimatedHandicap(before, new Set());
ok(M.historyForDisplay(before).length === 6, "History shows all six rounds (incl. the unmatched import)");
ok(!M.hasUsablePar(orig) && orig.parKnown === false, "unmatched import has no par: gross only");
ok(M.eligibleForHandicapInput(before).length === 5 && M.eligibleForIndividualStats(before).length === 5 && M.eligibleForGrossStats(before).length === 6, "before: handicap/par stats use 5 rounds, gross stats 6");
ok(hcp0 && hcp0.n === 5, `handicap from 5 rounds (${hcp0 && hcp0.index})`);

// Later association: the attach flow reopens the SAME round in the review model and confirms a course
const rv = M.reviewFromRound(orig);
ok(rv && rv.players[0].cells.map((c) => c.value).join() === unmatchedScores.join(), "attach review reopens the played scores unchanged");
const rebuilt = M.buildImportedRound(rv, { whenTs: day(9), meIndex: 0, acct: "a1", ...courseOpts(PAR.map((_, i) => i + 1)) });
const attached = M.attachCourseToRound(orig, rebuilt, day(30));
ok(attached.code === orig.code && M.recordId(attached) === M.recordId(orig), "same round id + same record identity (no new round)");
ok(attached.playedAt === orig.playedAt && attached.endedAt === orig.endedAt && M.playedAtOf(attached) === M.playedAtOf(orig), "played date / finalized time preserved");
ok(JSON.stringify(attached.scores) === JSON.stringify(orig.scores), "every played score preserved, same hole numbers and player ids");
ok(attached.stats.ip1[3].putts === 1 && attached.acct === "a1" && attached.env === "prod" && attached.source === "import", "stats, account, env, source preserved");
ok(attached.courseId === "c_legends" && attached.courseVersion === "3" && attached.teeName === "White" && attached.teeRating === 69 && attached.teeSlope === 125 && attached.parKnown === true, "course id/version, tee and rating/slope attached");
ok(attached.course.every((h, i) => h.num === i + 1 && h.par === PAR[i] && h.si === SI[i]), "per-hole par/SI snapshot aligned to hole numbers");
ok(attached.savedAt > orig.savedAt && attached.courseAttachedAt === day(30), "savedAt bumped so the attached copy wins sync; association time recorded");
ok(attached.importedCourseName === undefined || attached.importedCourseName === "Merril Hils", "the name as imported stays on record when it changes");

// Local list replaces the round in place (the flow filters by code); cloud still holds the original
const local = [attached, ...rounds];
const merged = M.mergeRecords(local, [orig, ...rounds]);
ok(merged.length === 6 && merged.filter((r) => r.code === orig.code).length === 1, `merge with the cloud copy: one record, not two (${merged.length})`);
ok(merged.find((r) => r.code === orig.code).courseId === "c_legends", "the attached copy wins the merge");
const mergedRev = M.mergeRecords([orig, ...rounds], local);
ok(mergedRev.find((r) => r.code === orig.code).courseId === "c_legends", "order-independent merge");
ok(M.historyForDisplay(merged).length === 6, "History still six rounds");
ok(M.eligibleForHandicapInput(merged).length === 6 && M.eligibleForIndividualStats(merged).length === 6 && M.eligibleForGrossStats(merged).length === 6, "after: the round now counts toward handicap and par stats (6), gross unchanged (6)");
const hcp1 = M.estimatedHandicap(merged, new Set());
const diffs = M.roundDiffs(M.eligibleForHandicapInput(merged));
ok(hcp1 && hcp1.n === 6 && diffs.some((d) => d.diff === -2 && d.date === orig.endedAt), `handicap recalculated from 6 rounds; the attached round's differential is -2 at its played date (${hcp1 && hcp1.index})`);
ok(hcp1.index < hcp0.index, `the -2 round lowers the estimate (${hcp0.index} -> ${hcp1.index})`);
const dupHcp = M.estimatedHandicap([...merged, attached], new Set());
ok(dupHcp.n === 6, "defence in depth: even a duplicated record does not change the estimate (WS-H dedupeRecords guards handicap input)");
ok(M.estimatedHandicap(M.mergeRecords([...merged], [attached]), new Set()).n === 6, "merging the attached copy again is idempotent");

// Golfer corrected one cell during attach; a blank in the review never erases an original score
{ const rv2 = M.reviewFromRound(orig); rv2.players[0].cells[4].value = 6; rv2.players[0].cells[5].value = null;
  const a2 = M.attachCourseToRound(orig, M.buildImportedRound(rv2, { whenTs: day(9), meIndex: 0, ...courseOpts(PAR.map((_, i) => i + 1)) }), day(31));
  ok(a2.scores.ip1[5] === 6 && a2.scores.ip1[6] === orig.scores.ip1[6], "a corrected cell updates; a blanked cell keeps the original score");
}
// Back nine import: hole numbers 10..18 stay 10..18; par aligned by hole
{ const nums = [10, 11, 12, 13, 14, 15, 16, 17, 18];
  const o9 = M.buildImportedRound(review(nums.map((h) => PAR[h - 1]), nums), { whenTs: day(12), meIndex: 0 });
  const a9 = M.attachCourseToRound(o9, M.buildImportedRound(M.reviewFromRound(o9), { whenTs: day(12), meIndex: 0, ...courseOpts(nums) }), day(32));
  ok(a9.holeNums.join() === nums.join() && a9.course.map((h) => h.num).join() === nums.join() && a9.course.every((h) => h.par === PAR[h.num - 1]), "back-nine association keeps 10..18 with their own par");
  ok(M.hasUsablePar(a9) && a9.courseLayout === "back9", "nine-hole association usable for par stats");
}
// Incomplete par on the chosen course: associated but still excluded from par stats/handicap
{ const opts = courseOpts(PAR.map((_, i) => i + 1)); opts.coursePars = opts.coursePars.map((p, i) => (i === 3 ? null : p));
  const aP = M.attachCourseToRound(orig, M.buildImportedRound(M.reviewFromRound(orig), { whenTs: day(9), meIndex: 0, ...opts }), day(33));
  ok(aP.courseId === "c_legends" && aP.parKnown === false && !M.eligibleForHandicap(aP), "partial par: associated, but not handicap-eligible");
}
// Re-association (golfer corrects the course): still one record
{ const again = M.attachCourseToRound(attached, { ...M.buildImportedRound(M.reviewFromRound(attached), { whenTs: day(9), meIndex: 0, ...courseOpts(PAR.map((_, i) => i + 1)) }), courseId: "c_other" }, day(40));
  const m = M.mergeRecords([again, ...rounds], merged);
  ok(m.length === 6 && m.find((r) => r.code === orig.code).courseId === "c_other", "re-association replaces the association, never duplicates");
}

console.log(`\n${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
