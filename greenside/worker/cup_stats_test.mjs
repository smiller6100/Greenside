// Tests for the shared stat helper (lib/golfStats) and the My Cup Stats aggregation rules:
// raw-counter aggregation, unknown vs zero, par-3 fairway exclusion, GIR from gross (not net),
// honest sample sizes, and the W-L-H record (all finished formats) vs individual stats (Singles/
// Four-Ball only). Run: node worker/cup_stats_test.mjs
import { build } from "esbuild";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { tmpdir } from "os";
const here = dirname(fileURLToPath(import.meta.url));
const out = join(tmpdir(), `golfstats_${process.pid}.mjs`);
await build({ entryPoints: [join(here, "../src/lib/golfStats.ts")], bundle: true, format: "esm", outfile: out, logLevel: "silent" });
const { holeStats, addTally, emptyTally, pctLabel } = await import(out);

let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : (fail++, console.log("FAIL:", m)); };

// --- holeStats ---
{
  const holes = [{ par: 4 }, { par: 3 }, { par: 5 }, { par: 4 }];
  const gross = [4, 3, 6, 5];
  const stats = { 0: { fir: true, putts: 2 }, 1: { fir: true, putts: 1 }, 2: { fir: false, putts: 2 }, 3: {} };
  const t = holeStats(holes, gross, stats);
  ok(t.fwAtt === 2 && t.fwHit === 1, "fairways: par-3 and unknown-FIR excluded (1/2)");
  ok(t.girElig === 3 && t.girC === 1, "GIR needs gross+putts, uses gross (1 of 3)");
  ok(t.puttsN === 3 && t.putts === 5, "putts: recorded holes only");
}
{
  const t = holeStats([{ par: 4 }, { par: 4 }], [4, 4], { 0: { putts: 0 }, 1: {} });
  ok(t.puttsN === 1 && t.putts === 0, "zero putts counts; missing putts does not");
}

// --- aggregation uses raw counters, not averaged percentages ---
{
  const agg = addTally({ fwHit: 2, fwAtt: 2, girC: 0, girElig: 0, putts: 0, puttsN: 0 }, { fwHit: 3, fwAtt: 10, girC: 0, girElig: 0, putts: 0, puttsN: 0 });
  ok(agg.fwHit === 5 && agg.fwAtt === 12, "weighted FIR aggregation = 5/12 (not avg of 100% & 30%)");
  ok(pctLabel(5, 12) === "42% (5/12)", "pctLabel 5/12 -> 42% (5/12)");
  ok(pctLabel(0, 5) === "0% (0/5)", "a real 0/5 is 0%, not unavailable");
  ok(pctLabel(0, 0) === "—", "no eligible observations -> dash");
}

// --- record (all finished formats) vs individual stats (Singles/Four-Ball only) ---
function aggregate(matches, side) {
  const other = side === "A" ? "B" : "A";
  let W = 0, L = 0, H = 0, pts = 0, inProg = 0; let agg = emptyTally();
  for (const m of matches) {
    const r = m.r;
    pts += r.points[side] || 0;
    if (r.final) { const mp = r.points[side] ?? 0, op = r.points[other] ?? 0; if (mp > op) W++; else if (op > mp) L++; else H++; }
    else if (r.holesPlayed > 0) inProg++;
    if (m.format === "singles" || m.format === "fourball") agg = addTally(agg, holeStats(m.holes, m.gross, m.stats));
  }
  return { W, L, H, pts, inProg, agg };
}
{
  const h18 = Array.from({ length: 18 }, () => ({ par: 4 }));
  const matches = [
    { format: "singles", r: { final: true, points: { A: 1, B: 0 } }, holes: h18, gross: [4], stats: { 0: { fir: true } } }, // win, 1/1 fairway
    { format: "singles", r: { final: true, points: { A: 0, B: 1 } }, holes: h18, gross: [], stats: {} }, // loss
    { format: "singles", r: { final: true, points: { A: 0.5, B: 0.5 } }, holes: h18, gross: [], stats: {} }, // halve
    { format: "foursomes", r: { final: true, points: { A: 1, B: 0 } }, holes: h18, gross: [5], stats: { 0: { fir: false } } }, // team win: record only
    { format: "singles", r: { final: false, points: { A: 0, B: 0 }, holesPlayed: 5 }, holes: h18, gross: [], stats: {} }, // in progress
  ];
  const rec = aggregate(matches, "A");
  ok(rec.W === 2 && rec.L === 1 && rec.H === 1, "record 2-1-1 across all finished formats incl a team-ball win");
  ok(rec.inProg === 1, "an in-progress match is counted separately, not in W-L-H");
  ok(rec.pts === 2.5, "points your matches earned = 2.5");
  ok(rec.agg.fwAtt === 1 && rec.agg.fwHit === 1, "individual stats: Singles only — the Foursomes fairway is excluded");
  // Idempotence: aggregating the same state twice (re-render) must not inflate totals.
  const rec2 = aggregate(matches, "A");
  ok(rec2.agg.fwAtt === rec.agg.fwAtt && rec2.pts === rec.pts, "re-aggregating the same state does not inflate totals");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
