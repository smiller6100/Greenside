// Package B B-5 — personal bests & highlights (pure). Derived only from eligible rounds; never fabricated.
import { roundMetrics, personalBests } from "../highlights_bundle.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };

const par72 = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: i % 6 === 4 ? 5 : i % 6 === 2 ? 3 : 4 }));
// Build a finalized, eligible prod casual round for "me" with a per-hole score map.
const round = (code, when, scoreOf) => ({ code, me: "me", endedAt: when, env: "prod", source: "casual",
  lifecycle: "finalized", teamMode: null, courseName: "Test GC", course: par72,
  scores: { me: Object.fromEntries(par72.map((h) => [h.num, scoreOf(h)])) } });

// 1) roundMetrics — gross/to-par/birdies/eagles for the viewer only.
{
  const r = round("r1", 1000, (h) => h.par); // even par everywhere
  const m = roundMetrics(r);
  ok(m && m.holesPlayed === 18 && m.gross === par72.reduce((s, h) => s + h.par, 0) && m.toPar === 0, "metrics: even-par round totals correctly");
  ok(m && m.pars === 18 && m.birdies === 0, "metrics: all pars counted");
}
// 2) Birdies / eagles counted; another player's scores ignored (only r.me).
{
  const r = round("r2", 2000, (h) => (h.par === 5 ? h.par - 2 : h.par - 1)); // eagle on par 5s, birdie elsewhere
  r.scores.other = Object.fromEntries(par72.map((h) => [h.num, 10])); // noise — must be ignored
  const m = roundMetrics(r);
  const par5s = par72.filter((h) => h.par === 5).length;
  ok(m.eagles === par5s && m.birdies === 18 - par5s, "metrics: eagles+birdies counted; other player's scores ignored");
}
// 3) personalBests across several rounds.
{
  const rounds = [
    round("a", 100, (h) => h.par + 1),       // +18
    round("b", 200, (h) => h.par),           // E (best to-par + best gross)
    round("c", 300, (h) => (h.num <= 9 ? h.par - 1 : h.par + 2)), // mixed, 9 birdies front
  ];
  const pb = personalBests(rounds);
  ok(pb.rounds === 3, "pb: counts eligible rounds");
  ok(pb.bestToPar18 && pb.bestToPar18.code === "b", "pb: best to-par 18 is the even-par round");
  ok(pb.bestGross18 && pb.bestGross18.code === "b", "pb: best gross 18 is the even-par round");
  ok(pb.mostBirdies && pb.mostBirdies.code === "c", "pb: most birdies is the front-nine-birdies round");
}
// 4) Nine-hole best is separate from 18-hole bests.
{
  const nine = { code: "n1", me: "me", endedAt: 400, env: "prod", source: "casual", lifecycle: "finalized", teamMode: null,
    courseName: "Nine", course: par72.slice(0, 9), scores: { me: Object.fromEntries(par72.slice(0, 9).map((h) => [h.num, h.par])) } };
  const pb = personalBests([nine, round("b", 200, (h) => h.par)]);
  ok(pb.bestGross9 && pb.bestGross9.code === "n1", "pb: a 9-hole round sets the best-9, not best-18");
  ok(pb.bestGross18 && pb.bestGross18.code === "b", "pb: the 18-hole best excludes the 9-hole round");
}
// 5) No eligible data -> all nulls, never fabricated.
{
  const pb = personalBests([]);
  ok(pb.rounds === 0 && !pb.bestGross18 && !pb.mostBirdies && !pb.firstEagle, "pb: empty history yields nulls, not fabricated records");
}
// 6) Ineligible rounds (hidden / provisional / wrong env) are excluded.
{
  const hidden = { ...round("h", 500, (h) => h.par - 1), hidden: true };
  const prov = { ...round("p", 600, (h) => h.par - 1), provisional: true };
  const test = { ...round("t", 700, (h) => h.par - 1), env: "test" };
  const pb = personalBests([hidden, prov, test]);
  ok(pb.rounds === 0, "pb: hidden/provisional/test rounds are excluded from bests");
}

// 7) §2D — a gross-only import (par null) COUNTS for GROSS bests but NOT for par-dependent ones, and par is
//    never treated as zero.
{
  const noPar = (code, perHole) => ({ code, me: "me", endedAt: 800, env: "prod", source: "import", lifecycle: "finalized", teamMode: "individual",
    courseName: "Scanned", course: Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: null })),
    scores: { me: Object.fromEntries(Array.from({ length: 18 }, (_, i) => [i + 1, perHole])) } });
  // Import gross 90 (5×18) vs an even-par 72 round "b": import is counted but is NOT the best gross or to-par.
  const pb = personalBests([noPar("imp1", 5), round("b", 200, (h) => h.par)]);
  ok(pb.rounds === 2, "pb: a gross-only import IS counted in the gross-eligible set");
  ok(pb.bestToPar18 && pb.bestToPar18.code === "b", "pb: a gross-only import is excluded from to-par bests (no fabricated par)");
  ok(pb.bestGross18 && pb.bestGross18.code === "b", "pb: best gross still reflects the real lower gross (72 < 90)");
  // A LOWER gross-only import DOES win the gross record (par not required for a gross total).
  const pb2 = personalBests([noPar("imp2", 3), round("b", 200, (h) => h.par)]); // import gross 54
  ok(pb2.bestGross18 && pb2.bestGross18.code === "imp2", "pb: a lower gross-only import wins the GROSS best");
  ok(pb2.bestToPar18 && pb2.bestToPar18.code === "b", "pb: ...but never the to-par best");
}

console.log(`Package B B-5 personal bests: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
