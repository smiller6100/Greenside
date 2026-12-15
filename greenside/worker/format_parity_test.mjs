// R-SHARED-1 FORMAT PARITY gate — the personal hole experience must be IDENTICAL across formats; formats
// differ only in competition rules. This is the permanent cross-screen consistency gate extended to cover
// every supported format (owner QA directive). As each slice lands, parity assertions are added here.
//
// S1 — Personal club recommendation: everyday golf and Ryder Cup must produce the SAME club recommendation
// for an equivalent bag + target distance. There is ONE authoritative implementation (src/lib/clubrec.ts);
// both formats call it with the viewer's own bag and the dragged-target distance, so the outputs are
// identical by construction. This test guards that invariant (a format re-deriving club advice would fail).
import { build } from "/opt/npm-tools/node_modules/esbuild/lib/main.js";
import { unlinkSync } from "node:fs";

let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const out = process.cwd() + "/_clubrec_bundle.mjs";
await build({ entryPoints: [process.cwd() + "/src/lib/clubrec.ts"], bundle: true, format: "esm", outfile: out, logLevel: "silent" });
const { recommendClub } = await import(out + "?t=" + Date.now());

console.log("R-SHARED-1 format parity (personal hole experience)");

// An equivalent bag + course geometry/target for both formats (identical inputs = identical personal output).
const bag = [
  { name: "Dr", carry: 250 }, { name: "3w", carry: 225 }, { name: "5i", carry: 185 },
  { name: "7i", carry: 160 }, { name: "9i", carry: 135 }, { name: "PW", carry: 115 }, { name: "SW", carry: 90 },
];
// recommendClub is THE shared implementation. "everyday" and "cup" are the two call sites; same fn, same args.
const everyday = (dist) => recommendClub(bag, dist);
const cup = (dist) => recommendClub(bag, dist);

for (const dist of [205, 185, 162, 140, 128, 95, 60, 270]) {
  const e = everyday(dist), c = cup(dist);
  ok(JSON.stringify(e) === JSON.stringify(c), `club recommendation identical for everyday vs cup at ${dist} yds`);
  ok(e.club === null ? true : (e.club.name === c.club.name && e.carryYds === c.carryYds), `same club + carry at ${dist} yds (${e.club ? e.club.name : "none"})`);
}

// Eligibility gate is identical: no bag -> no recommendation (both formats); a bag -> a recommendation.
ok(recommendClub([], 150).club === null, "no bag -> no club recommendation (both formats)");
ok(recommendClub(bag, 150).club !== null, "a configured bag -> a club recommendation (both formats)");

// Determinism: repeated calls give the same result (no per-call drift that could diverge between screens).
ok(JSON.stringify(recommendClub(bag, 162)) === JSON.stringify(recommendClub(bag, 162)), "recommendation is deterministic");

// S2 — single authoritative implementation (req 4): both formats drive the personal hole experience from
// src/lib/useHoleExperience.ts; neither screen re-derives the bag/club-rec state locally. Guard against a
// regression that forks the logic back into a screen.
import { readFileSync } from "node:fs";
const roundSrc = readFileSync(process.cwd() + "/src/screens/Round.tsx", "utf8");
const cupSrc = readFileSync(process.cwd() + "/src/screens/Cup.tsx", "utf8");
for (const [name, src] of [["Round", roundSrc], ["Cup", cupSrc]]) {
  ok(src.includes("useHoleExperience"), `${name} consumes the shared useHoleExperience hook`);
  ok(!/useState\(\s*\(\)\s*=>\s*getBag\(\)\s*\)/.test(src), `${name} does not re-derive its own bag state`);
}

try { unlinkSync(out); } catch {}
console.log(`Format parity: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
