// UX regression — computeStandings must survive a FRESH outing (no course, no scores, maybe no players)
// instead of throwing and blanking the whole org dashboard that embeds the leaderboard. This is the class
// of bug the API tests missed: the engine was only ever called with fully-populated data.
//
// Build + run from greenside/:
//   npx esbuild src/lib/golf.ts --bundle --format=esm --outfile=golf_bundle.mjs
//   node worker/stage_ux_standings_test.mjs
import { computeStandings } from "../golf_bundle.mjs";
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const noThrow = (fn, m) => { try { const r = fn(); ok(true, m); return r; } catch (e) { ok(false, `${m} — threw: ${String(e.message || e).slice(0, 80)}`); return null; } };

console.log("UX — computeStandings resilience on fresh/empty outings");

// 1 — a brand-new outing: no course, no scores, no players (the exact shape that crashed CourseMgmt)
noThrow(() => { const r = computeStandings({ players: [], course: undefined, scores: undefined, handicapMode: "net", formats: { net: true } }, "net"); ok(Array.isArray(r) && r.length === 0, "1: empty outing yields an empty leaderboard, no crash"); }, "1: no throw on course=undefined");

// 2 — players present but no course yet (mid-setup)
noThrow(() => { const r = computeStandings({ players: [{ id: "a", name: "A", hcp: 0 }], course: undefined, scores: {}, handicapMode: "net", formats: { net: true } }, "net"); ok(Array.isArray(r) && r.length === 1 && r[0].thru === 0, "2: a player with no course shows thru 0, no crash"); }, "2: no throw with players but no course");

// 3 — course present, no scores (registered, not yet scoring)
noThrow(() => { const r = computeStandings({ players: [{ id: "a", name: "A", hcp: 5 }], course: [{ num: 1, par: 4, si: 1 }], scores: {}, handicapMode: "net", formats: { net: true } }, "net"); ok(Array.isArray(r) && r[0].thru === 0, "3: course but no scores -> thru 0"); }, "3: no throw with course but no scores");

// 4 — totally empty object (defensive worst case)
noThrow(() => { const r = computeStandings({}, "net"); ok(Array.isArray(r) && r.length === 0, "4: empty-object state yields []"); }, "4: no throw on {}");

// 5 — a normal populated round still computes (guard didn't change happy-path behaviour)
noThrow(() => {
  const r = computeStandings({ players: [{ id: "a", name: "A", hcp: 0 }, { id: "b", name: "B", hcp: 0 }], course: [{ num: 1, par: 4, si: 1 }, { num: 2, par: 3, si: 2 }], scores: { a: { 1: 4, 2: 3 }, b: { 1: 5, 2: 4 } }, handicapMode: "gross", formats: { gross: true } }, "gross");
  ok(r.length === 2 && r[0].gross === 7 && r[0].name === "A", "5: a populated round still ranks correctly (A 7, B 9)");
}, "5: no throw on a populated round");

console.log(`\nUX standings: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
