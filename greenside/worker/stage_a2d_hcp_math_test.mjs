// A.2d / F4 — verify net & gross scoring are the EXISTING rules, driven by the staff-set handicap (no
// change to golf.ts). Build the shared scoring module and exercise computeStandings directly:
//   npx esbuild src/lib/golf.ts --bundle --format=esm --outfile=golf_bundle.mjs
//   node worker/stage_a2d_hcp_math_test.mjs
import { computeStandings, strokesOn, DEFAULT_COURSE } from "../golf_bundle.mjs";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };

// Two golfers on the default course; fixed gross of 5 on every hole.
const course = DEFAULT_COURSE;
const scores = { A: {}, B: {} };
for (const h of course) { scores.A[h.num] = 5; scores.B[h.num] = 5; }
const base = { code: "X", name: "T", formats: { net: true, gross: true, stableford: false, chicago: false, skins: false }, outing: true, handicapMode: "course", course, scores };

// Scratch golfer A (hcp 0, set) and a 12-handicap golfer B (set by staff).
const state = { ...base, players: [{ id: "A", name: "A", hcp: 0, hcpSet: true, group: "1" }, { id: "B", name: "B", hcp: 12, hcpSet: true, group: "1" }] };
const gross = computeStandings(state, "gross");
const net = computeStandings(state, "net");
const gA = gross.find((r) => r.id === "A"), gB = gross.find((r) => r.id === "B");
const nA = net.find((r) => r.id === "A"), nB = net.find((r) => r.id === "B");
const totalGross = course.length * 5;
ok(gA.gross === totalGross && gB.gross === totalGross, "gross total ignores handicap (both 90 on 18×5)");
// expected net = gross - total strokes received across the course
const recB = course.reduce((s, h) => s + strokesOn(12, h.si), 0);
ok(recB === 12, "a 12 handicap receives exactly 12 strokes over 18 holes (existing strokesOn rule)");
ok(nA.net === totalGross, "scratch golfer's net equals gross (0 strokes)");
ok(nB.net === totalGross - 12, "12-handicap golfer's net = gross − 12 (existing net rule, unchanged)");
ok(nB.toParNet === nB.net - course.reduce((s, h) => s + h.par, 0), "net-to-par uses the existing par math");

// A legacy round (no hcpSet field at all) computes identically for the same hcp values — proves the metadata
// flag does not affect the math.
const legacy = { ...base, players: [{ id: "A", name: "A", hcp: 0, group: "1" }, { id: "B", name: "B", hcp: 12, group: "1" }] };
const nLegacyB = computeStandings(legacy, "net").find((r) => r.id === "B");
ok(nLegacyB.net === nB.net, "net is identical with or without the hcpSet flag (metadata only; legacy parity)");

// R2-F7 — a handicap change AFTER scoring recomputes net on the EXISTING scores; gross is unchanged.
const changed = { ...base, players: [{ id: "A", name: "A", hcp: 0, hcpSet: true, group: "1" }, { id: "B", name: "B", hcp: 18, hcpSet: true, group: "1" }] };
const nChangedB = computeStandings(changed, "net").find((r) => r.id === "B");
const gChangedB = computeStandings(changed, "gross").find((r) => r.id === "B");
ok(nChangedB.net === totalGross - 18, "R2-F7: raising B's handicap to 18 after scoring recomputes net on the same scores (90 − 18)");
ok(gChangedB.gross === totalGross, "R2-F7: a handicap change does NOT alter gross (historical gross preserved)");

// R2-F7 — an UNSET handicap is reported as provisional (hcpSet:false) on the standing, even though the net
// math falls back to 0 strokes; a real scratch (hcpSet:true, hcp 0) is NOT provisional.
const prov = { ...base, players: [{ id: "A", name: "A", hcp: 0, hcpSet: true, group: "1" }, { id: "B", name: "B", hcp: 0, hcpSet: false, group: "1" }] };
const provRows = computeStandings(prov, "net");
ok(provRows.find((r) => r.id === "B").hcpSet === false, "R2-F7: an unset handicap surfaces as hcpSet:false (net is provisional)");
ok(provRows.find((r) => r.id === "A").hcpSet === true, "R2-F7: a real scratch handicap is hcpSet:true (not provisional)");

console.log(`\nA.2d handicap scoring math: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
