// R-SHARED-1 S3 — pure rules behind the shared HoleExperience's format adapters:
//   * cupMatchStatus: AS / n UP / n DOWN / dormie / won / lost / halved, holes remaining, viewer-relative vs
//     spectator wording, Nassau passthrough — derived ONLY from lib/cup.ts computeMatch (no re-derivation).
//   * cupHolePops: per-entity handicap strokes on a hole, cross-checked against computeMatch's own nets
//     (singles low-man, four-ball full, foursomes team allowance, gross).
//   * targetDistances / recommendationDistance: the one dragged-target model.
//   * cardFromCatalog: the Hole 8 tee-set fix (explicit tee, default tee preferred, longest otherwise).
// Run: node worker/hole_adapter_test.mjs
import { build } from "esbuild"; // STATS-CI: pinned devDependency (was /opt/npm-tools, absent on CI)
import { unlinkSync } from "node:fs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const cwd = process.cwd();
const out = cwd + "/_hole_adapter_bundle.mjs";
await build({ stdin: { contents: `
  export { cupMatchStatus, cupHolePops } from "${cwd}/src/components/hole/cupAdapter.tsx";
  export { targetDistances, recommendationDistance } from "${cwd}/src/components/hole/useTargetDistance.ts";
  export { cardFromCatalog } from "${cwd}/src/components/hole/teeCard.ts";
  export { computeMatch, allocateStrokes } from "${cwd}/src/lib/cup.ts";`, resolveDir: cwd, loader: "ts" },
  bundle: true, format: "esm", outfile: out, logLevel: "silent", jsx: "automatic", external: ["react", "react/jsx-runtime"] });
const M = await import(out + "?t=" + Date.now());
try { unlinkSync(out); } catch {}
console.log("R-SHARED-1 hole adapters (pure rules)");

const teams = { A: { name: "Team USA", color: "#15392a" }, B: { name: "Europe", color: "#1e5fa8" } };
const sis = [7, 3, 11, 1, 15, 5, 17, 13, 9, 8, 4, 12, 2, 16, 6, 18, 14, 10];
const pars = sis.map(() => 4);
const run = (a, b, method = "gross", format = "singles", extra = {}) => M.computeMatch({ format, method, sideA: [{ id: "a", hcp: 0 }], sideB: [{ id: "b", hcp: 0 }], gross: { a, b }, course: { pars, sis }, ...extra });
const arr = (vals) => Array.from({ length: 18 }, (_, i) => (i < vals.length ? vals[i] : null));

// --- not started
{ const r = run(arr([]), arr([])); const v = M.cupMatchStatus(r, "A", teams);
  ok(v.headline === "AS" && /Not started · 18 to play/.test(v.detail), `not started -> AS, 18 to play (${v.headline} / ${v.detail})`); }
// --- 2 UP for the viewer's side, 2 DOWN for the other side, team-named for a spectator
{ const r = run(arr([3, 3, 4]), arr([4, 4, 4]));
  ok(M.cupMatchStatus(r, "A", teams).headline === "2 UP", "viewer on A leading by 2 -> 2 UP");
  ok(M.cupMatchStatus(r, "B", teams).headline === "2 DOWN", "viewer on B trailing by 2 -> 2 DOWN");
  const sp = M.cupMatchStatus(r, null, teams);
  ok(sp.headline === "USA 2 UP", `spectator -> team-named "USA 2 UP" (${sp.headline})`);
  ok(/thru 3 · 15 to play/.test(sp.detail), `holes remaining shown (${sp.detail})`);
  ok(M.cupMatchStatus(r, "A", teams).tone === "up" && M.cupMatchStatus(r, "B", teams).tone === "down", "tone up/down per viewer"); }
// --- all square mid-match
{ const r = run(arr([4, 3]), arr([3, 4])); const v = M.cupMatchStatus(r, "A", teams);
  ok(v.headline === "AS" && /All square · thru 2 · 16 to play/.test(v.detail), `AS mid-match (${v.detail})`); }
// --- dormie: 3 up with 3 to play
{ const a = arr(Array(15).fill(4).map((x, i) => (i < 3 ? 3 : 4))), b = arr(Array(15).fill(4));
  const r = run(a, b); const v = M.cupMatchStatus(r, "A", teams);
  ok(r.dormie && v.dormie && v.headline === "3 UP" && /Dormie · 3 to play/.test(v.detail), `dormie (${v.headline} / ${v.detail})`); }
// --- won / lost 3&2
{ const a = arr(Array(16).fill(4).map((x, i) => (i < 3 ? 3 : 4))), b = arr(Array(16).fill(4));
  // 3 up after 16 -> decided at 3&2
  const r = run(a, b);
  ok(r.decided, "engine decided 3&2");
  ok(M.cupMatchStatus(r, "A", teams).headline === "Won 3&2", `viewer won -> Won 3&2 (${M.cupMatchStatus(r, "A", teams).headline})`);
  ok(M.cupMatchStatus(r, "B", teams).headline === "Lost 3&2", "viewer lost -> Lost 3&2");
  ok(M.cupMatchStatus(r, null, teams).headline === "USA won 3&2", "spectator -> USA won 3&2"); }
// --- halved over 18
{ const r = run(arr(Array(18).fill(4)), arr(Array(18).fill(4))); const v = M.cupMatchStatus(r, "B", teams);
  ok(v.headline === "Halved" && v.final && v.toPlay === 0, `halved (${v.headline})`); }
// --- won 1 UP on 18
{ const a = arr(Array(18).fill(4).map((x, i) => (i === 17 ? 3 : 4))); const r = run(a, arr(Array(18).fill(4)));
  ok(M.cupMatchStatus(r, "A", teams).headline === "Won 1 UP", "won 1 UP on the last"); }
// --- Nassau passthrough uses the engine's own status
{ const r = run(arr([3]), arr([4]), "gross", "singles", { scoring: "nassau" }); const v = M.cupMatchStatus(r, "A", teams);
  ok(v.tone === "neutral" && v.headline.startsWith("Nassau"), `nassau headline (${v.headline})`); }

// --- pops cross-checked against the engine: net = gross - pops must reproduce computeMatch's hole results
function popsAgree(format, method, sideA, sideB) {
  const n = 18; const gross = {};
  const ids = format === "foursomes" ? ["A", "B"] : [...sideA, ...sideB].map((p) => p.id);
  for (const id of ids) gross[id] = Array.from({ length: n }, (_, h) => 4 + ((h + id.length) % 2));
  const r = M.computeMatch({ format, method, sideA, sideB, gross, course: { pars, sis } });
  let good = true;
  for (let h = 0; h < n; h++) {
    const pops = M.cupHolePops({ format, method, sideA, sideB, sis, h });
    const net = (id) => gross[id][h] - (pops[id] || 0);
    const side = (s) => format === "foursomes" ? net(s) : Math.min(...(s === "A" ? sideA : sideB).map((p) => net(p.id)));
    const exp = side("A") < side("B") ? "A" : side("B") < side("A") ? "B" : "halve";
    if (exp !== r.holeResults[h]) good = false;
  }
  return good;
}
ok(popsAgree("singles", "low", [{ id: "a", hcp: 12 }], [{ id: "b", hcp: 4 }]), "singles low-man pops reproduce the engine");
ok(popsAgree("singles", "full", [{ id: "a", hcp: 21 }], [{ id: "b", hcp: 4 }]), "singles full-handicap pops (incl. 2 on SI1-3) reproduce the engine");
ok(popsAgree("fourball", "low", [{ id: "a1", hcp: 10 }, { id: "a2", hcp: 18 }], [{ id: "b1", hcp: 6 }, { id: "b2", hcp: 14 }]), "four-ball individual-ball pops reproduce the engine");
ok(popsAgree("foursomes", "low", [{ id: "a1", hcp: 10 }, { id: "a2", hcp: 20 }], [{ id: "b1", hcp: 4 }, { id: "b2", hcp: 8 }]), "foursomes team-ball pops reproduce the engine");
{ const p = M.cupHolePops({ format: "singles", method: "gross", sideA: [{ id: "a", hcp: 20 }], sideB: [{ id: "b", hcp: 0 }], sis, h: 3 });
  ok(p.a === 0 && p.b === 0, "gross match play gives no pops"); }
{ const p = M.cupHolePops({ format: "singles", method: "low", sideA: [{ id: "a", hcp: 12 }], sideB: [{ id: "b", hcp: 4 }], sis, h: sis.indexOf(1) });
  ok(p.a === 1 && p.b === 0, "low-man: 8-stroke difference pops on SI 1 for the higher handicap only"); }
{ const p = M.cupHolePops({ format: "foursomes", method: "low", sideA: [{ id: "a1", hcp: 10 }, { id: "a2", hcp: 20 }], sideB: [{ id: "b1", hcp: 4 }, { id: "b2", hcp: 8 }], sis, h: 0 });
  ok(Object.keys(p).sort().join() === "A,B", "foursomes pops are keyed by the team ball (A/B), not players"); }

// --- target distance model
{ const tee = [-88.1450, 43.1780], green = [-88.1442, 43.1792];
  const none = M.targetDistances(tee, green, green);
  ok(none.show === false, "target on the green -> no target readout");
  const mid = [-88.1446, 43.1786];
  const t = M.targetDistances(tee, mid, green);
  ok(t.show && t.toTarget > 50 && t.targetToGreen > 50, `dragged target -> to-target ${t.toTarget} + remaining ${t.targetToGreen}`);
  ok(M.recommendationDistance(t, 999) === t.toTarget, "club rec uses the target distance while aiming");
  ok(M.recommendationDistance(none, 160) === 160, "club rec uses the green-center distance otherwise");
  ok(M.targetDistances(tee, mid, green, true).show === false, "no target readout in capture mode");
  ok(M.targetDistances(null, mid, green).toTarget === null, "no origin -> honest null, never a fabricated distance"); }

// --- Hole 8: tee-set resolution for the Cup scorecard
{ const holes = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1, yards: 300 + i }));  // last round's (forward) tee
  const tee = (name, add) => ({ name, holes: holes.map((h) => ({ ...h, yards: h.yards + add })) });
  const d = { holes, tees: [tee("Red", 0), tee("White", 40), tee("Blue", 66)], defaultTee: "White" };
  const c = M.cardFromCatalog(d);
  ok(c.teeName === "White" && c.holes[7].yards === 347, `default tee chosen explicitly (hole 8 = ${c.holes[7].yards} White)`);
  const c2 = M.cardFromCatalog({ ...d, defaultTee: null });
  ok(c2.teeName === "Blue" && c2.holes[7].yards === 373, "no default -> the longest tee (closest to the mapped back-tee line)");
  const c3 = M.cardFromCatalog({ holes, tees: null });
  ok(c3.teeName === null && c3.holes[7].yards === 307, "no tee sets -> the catalog card unchanged, tee unknown (UI says so)");
  ok(c.holes.every((h, i) => h.num === i + 1 && h.par === 4 && h.si === i + 1), "hole identity / par / SI preserved");
  const nines = [...holes.slice(0, 9), ...holes.slice(0, 9)];
  ok(M.cardFromCatalog({ holes: nines, tees: d.tees, defaultTee: "White" }).teeName === null, "nine-based (repeated numbers) catalog left untouched"); }

console.log(`Hole adapters: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
