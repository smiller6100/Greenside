// WS-SV — the shared stats derivation never counts impossible values. A hole whose putts exceed its strokes is
// UNRESOLVED: its strokes still count toward the score, but it contributes to NO statistic (GIR, putting,
// one/three-putts, scrambling, fairways) in Cup summaries (golfStats.holeStats), personal Stats
// (personalStats.roundMetrics / fairwayTally) and the History projection (history.validStatsOf / statIssuesOf).
// Unknown (null) is never 0, and 0 putts is a real value. Bundle: pstats_bundle.mjs (built by run_all_tests.sh).
import * as S from "../pstats_bundle.mjs";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const PARS = [4, 4, 3, 5, 4, 3, 4, 5, 4];
const course = PARS.map((par, i) => ({ num: i + 1, par }));

// --- the rule ---
ok(S.statIssueOf(3, { putts: 4 }) === "putts-exceed", "3 strokes, 4 putts is unresolved (putts-exceed)");
ok(S.statIssueOf(4, { putts: 4 }) === null && S.statIssueOf(4, { putts: 0 }) === null, "putts <= strokes are valid; 0 putts is valid");
ok(S.statIssueOf(null, { putts: 4 }) === null, "unknown strokes impose no constraint");
ok(S.statIssueOf("3", { putts: 4 }) === "putts-exceed", "numeric-string strokes from an old snapshot are read the same");
ok(S.statIssueOf(4, {}) === null && S.puttsOf({ putts: 0 }) === 0 && S.puttsOf({}) === null && S.puttsOf({ putts: null }) === null, "null/absent putts are unknown; 0 is 0");
ok(S.statIssueOf(4, { putts: -1 }) === "bad-putts" && S.statIssueOf(4, { putts: 2.5 }) === "bad-putts", "malformed putts are unresolved too");
ok(S.strokesBelowPutts(3, 4) && !S.strokesBelowPutts(4, 4) && !S.strokesBelowPutts(3, null), "strokesBelowPutts");
ok(S.puttsAboveStrokes(4, 3) && !S.puttsAboveStrokes(3, 3) && !S.puttsAboveStrokes(4, null), "puttsAboveStrokes");

// --- Cup / shared tally (golfStats.holeStats) ---
{
  // hole 1 (par 4): 3 strokes / 4 putts / fairway hit — impossible. Before WS-SV: GIR counted (3-4 = -1 <= 2),
  // 4 putts counted and the fairway counted. Hole 2 (par 4): 4 strokes / 2 putts / fairway miss — valid GIR.
  const gross = [3, 4, null, null, null, null, null, null, null];
  const stats = { 0: { putts: 4, fir: true }, 1: { putts: 2, fir: false } };
  const t = S.holeStats(course, gross, stats);
  ok(t.girElig === 1 && t.girC === 1, `GIR: only the valid hole counts (1/1; got ${t.girC}/${t.girElig})`);
  ok(t.puttsN === 1 && t.putts === 2, `putting: the impossible 4 putts are excluded (got ${t.putts} over ${t.puttsN})`);
  ok(t.fwAtt === 1 && t.fwHit === 0, `fairways: the unresolved hole's fairway is excluded (got ${t.fwHit}/${t.fwAtt})`);
  ok(t.excluded === 1, "the tally reports 1 excluded hole");
  const before = S.holeStats(course, gross, { 1: { putts: 2, fir: false } });
  ok(before.girC === t.girC && before.putts === t.putts && before.fwAtt === t.fwAtt, "an unresolved hole contributes exactly what an empty hole does");
  const sum = S.addTally(t, t); ok(sum.excluded === 2, "addTally carries the excluded count");
}

// --- personal Stats (roundMetrics) ---
{
  const r = { code: "R1", me: "me", endedAt: 1, course,
    scores: { me: { 1: 3, 2: 5, 3: 3, 4: 5, 5: 4, 6: 3, 7: 4, 8: 5, 9: 4 } },
    // hole 1: 3 strokes 4 putts (impossible), hole 2: missed green + saved? 5 on par 4 with 1 putt (no GIR, no scramble),
    // hole 5: 4 strokes 2 putts (GIR). hole 9: 4 strokes, 0 putts (holed out; valid, a par save).
    stats: { me: { 1: { putts: 4, fir: true }, 2: { putts: 1, fir: false, fwMiss: "L" }, 5: { putts: 2, fir: true }, 9: { putts: 0 } } } };
  const m = S.roundMetrics(r);
  ok(m.gross === 36 && m.hp === 9, "strokes on the unresolved hole still count toward the score (gross 36)");
  ok(m.statExcluded === 1, "statExcluded = 1");
  ok(m.girElig === 3 && m.girC === 1, `GIR excludes the impossible hole (1 of 3: hole 5 only; got ${m.girC}/${m.girElig})`);
  ok(m.puttsN === 3 && m.putts === 3, `putting excludes it (3 putts over 3 holes; got ${m.putts}/${m.puttsN})`);
  ok(m.putt1 === 2 && m.putt3 === 0, `one-putts (incl. a 0) and three-putts exclude it (got ${m.putt1}/${m.putt3})`);
  ok(m.scrTries === 2 && m.scrMade === 1, `scrambling excludes it (2 tries: holes 2 and 9, 1 made; got ${m.scrTries}/${m.scrMade})`);
  ok(m.fw.opps === 2 && m.fw.hit === 1 && m.fw.left === 1, `fairways exclude it (1 hit of 2; got ${m.fw.hit}/${m.fw.opps})`);
  const fixed = S.roundMetrics({ ...r, stats: { me: { ...r.stats.me, 1: { putts: 2, fir: true } } } });
  ok(fixed.statExcluded === 0 && fixed.girElig === 4 && fixed.fw.opps === 3, "once fixed (2 putts) the hole counts again");
  const ft = S.fairwayTally(course, r.scores.me, r.stats.me);
  ok(ft.opps === 2, "fairwayTally on its own also skips the unresolved hole");
}

// --- History projection ---
{
  const r = { code: "R2", me: "me", course, scores: { me: { 1: 3, 2: 4 } }, stats: { me: { 1: { putts: 4 }, 2: { putts: 2 }, 3: { putts: 1 } } } };
  const iss = S.statIssuesOf(r);
  ok(iss.length === 1 && iss[0].hole === 1 && iss[0].strokes === 3 && iss[0].putts === 4 && iss[0].issue === "putts-exceed", "statIssuesOf lists the unresolved hole with both values");
  const v = S.validStatsOf(r);
  ok(!v[1] && v[2].putts === 2 && v[3].putts === 1, "validStatsOf drops only the unresolved hole (unknown strokes keep their putts)");
  ok(S.unresolvedCells([3, 4], { 0: { putts: 4 } })[0]?.hole === 0, "Cup arrays (index-keyed) use the same rule");
}
console.log(`WS-SV stats: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
