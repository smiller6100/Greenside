// Package B B-2 — scoring-correctness guardrails that the ScorePad/entry work must never regress:
// best ball derives the team result from EACH golfer's INDIVIDUAL score (never a single manually-entered
// team ball), only scramble uses a team ball, and handicap/format behavior is preserved.
//   npx esbuild src/lib/golf.ts --bundle --format=esm --outfile=golf_bundle.mjs
//   node worker/b2_scoring_correctness_test.mjs
import { computeTeams } from "../golf_bundle.mjs";

let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };

const course = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1 }));
const players = [
  { id: "a1", name: "A1", hcp: 0, group: "1" }, { id: "a2", name: "A2", hcp: 0, group: "1" },
  { id: "a3", name: "A3", hcp: 0, group: "1" }, { id: "a4", name: "A4", hcp: 0, group: "1" },
];
// Individual scores only — NO teamScores anywhere.
const scores = { a1: {}, a2: {}, a3: {}, a4: {} };
for (let h = 1; h <= 18; h++) { scores.a1[h] = 4; scores.a2[h] = 5; scores.a3[h] = 6; scores.a4[h] = 3; }

// Best ball (gross): each hole counts the single LOW individual (3), 18 holes, par 4 -> toPar = 18*(3-4) = -18.
{
  const state = { players, course, scores, teamMode: "bestball", handicapMode: "gross", teamScores: {} };
  const rows = computeTeams(state);
  const g = rows.find((r) => r.group === "1");
  ok(g && g.thru === 18, "best ball: all 18 holes counted from individual scores (no team ball needed)");
  ok(g && g.toPar === -18, `best ball: team result is DERIVED from the low individual per hole (toPar ${g?.toPar}, expected -18)`);
}

// Best 2 (gross): two lowest per hole (3 + 4 = 7) minus 2*par(8) = -1/hole -> -18 over 18.
{
  const state = { players, course, scores, teamMode: "best2", handicapMode: "gross", teamScores: {} };
  const g = computeTeams(state).find((r) => r.group === "1");
  ok(g && g.toPar === -18, `best 2: derived from the two low individuals (toPar ${g?.toPar}, expected -18)`);
}

// Scramble: uses the TEAM ball only, and IGNORES individual scores. With no team ball entered, nothing counts.
{
  const noTeam = { players, course, scores, teamMode: "scramble", handicapMode: "gross", teamScores: {} };
  ok(computeTeams(noTeam).find((r) => r.group === "1").thru === 0, "scramble: with no team ball entered, no holes count (does NOT fall back to individual scores)");
  const withTeam = { players, course, scores, teamMode: "scramble", handicapMode: "gross", teamScores: { 1: { 1: 3, 2: 4 } } };
  const g = computeTeams(withTeam).find((r) => r.group === "1");
  ok(g && g.thru === 2 && g.toPar === (3 - 4) + (4 - 4), "scramble: counts the entered team ball only (2 holes)");
}

// A best-ball team is NEVER driven by a substituted single team score: even if a stray teamScores value exists,
// best ball ignores it and uses individuals.
{
  const state = { players, course, scores, teamMode: "bestball", handicapMode: "gross", teamScores: { 1: { 1: 10 } } };
  const g = computeTeams(state).find((r) => r.group === "1");
  ok(g && g.toPar === -18, "best ball ignores any stray team-ball value and stays on individual scores");
}

console.log(`Package B B-2 scoring correctness: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
