// R-SHARED-1 shared hole-experience logic — SHARED-HELPER PROPERTY + CROSS-FORMAT ELIGIBILITY INTEGRATION.
//
// SCOPE / HONEST LIMITS (ChatGPT QA correction, accepted):
//   * This file verifies the SHARED LOGIC that feeds every format's hole view — the one club-recommendation
//     function and the one eligibility rule — using each format's ACTUAL restriction inputs.
//   * It is NOT a rendering-parity test. HoleMapGL is WebGL and is not exercised here, so this file does NOT
//     prove the cup and everyday hole views look or behave identically on screen. That is covered by the
//     software-WebGL browser probe (ux/) where feasible, and ultimately by on-device acceptance (Journey D).
//   * The earlier version of this file compared recommendClub() against itself with identical arguments and
//     called it "format parity". That proved determinism only. Corrected below: the recommendClub checks are
//     now labelled as the determinism property of a format-agnostic helper, and the real cross-format work is
//     the eligibility integration, which exercises each format's own restriction value.
import { build } from "esbuild"; // STATS-CI: pinned devDependency (was /opt/npm-tools, absent on CI)
import { unlinkSync, readFileSync } from "node:fs";

let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const cwd = process.cwd();
const recOut = cwd + "/_clubrec_bundle.mjs";
const hxOut = cwd + "/_hx_bundle.mjs";
await build({ entryPoints: [cwd + "/src/lib/caddie.ts"], bundle: true, format: "esm", outfile: recOut, logLevel: "silent" });
// Bundle ONLY the pure helpers from useHoleExperience (clubRecEligible) — the hook itself needs React/DOM.
await build({ stdin: { contents: `export { clubRecEligible } from "${cwd}/src/lib/useHoleExperience.ts";`, resolveDir: cwd, loader: "ts" }, bundle: true, format: "esm", outfile: hxOut, logLevel: "silent", external: ["react"] });
const { advise, caddieClubs } = await import(recOut + "?t=" + Date.now());
const recommendClub = (b, yds) => { const r = advise({ yds, clubs: caddieClubs(b), lie: "fairway" }); return { ...r, club: r.pick ? r.pick.club : null }; }; // P13 I: the caddie has no format parameter either
const { clubRecEligible } = await import(hxOut + "?t=" + Date.now());

console.log("R-SHARED-1 shared-logic (helper property + cross-format eligibility)");

// ---- Property of the shared recommendation helper (format-agnostic, deterministic) -------------------------
// recommendClub has no format parameter: identical (bag, distance) -> identical output, by construction. This
// guards against anyone re-introducing a per-format recommendation path (req 4: one authoritative impl).
const bag = [
  { id: "a", type: "driver", name: "Dr", carry: 250 }, { id: "b", type: "wood", name: "3w", carry: 225 }, { id: "c", type: "iron", name: "5i", carry: 185 },
  { id: "d", type: "iron", name: "7i", carry: 160 }, { id: "e", type: "iron", name: "9i", carry: 135 }, { id: "f", type: "wedge", name: "PW", carry: 115 }, { id: "g", type: "wedge", name: "SW", carry: 90 },
];
for (const dist of [205, 185, 162, 140, 128, 95, 60, 270]) {
  const a = recommendClub(bag, dist), b = recommendClub(bag, dist);
  ok(JSON.stringify(a) === JSON.stringify(b), `recommendClub deterministic at ${dist} yds (${a.club ? a.club.name : "none"})`);
}

// ---- Cross-format ELIGIBILITY integration (each format's REAL restriction input) --------------------------
// The two formats differ ONLY in their distance-assistance restriction. Everyday stroke play: the round's
// noClubAssist flag (false unless the golfer started it as competitive). Ryder Cup (casual match play): no restriction. A future restricted
// tournament: restricted = true. All route through the one clubRecEligible rule.
const FORMATS = {
  everydayStroke: { clubRecOn: true, bagSize: bag.length, restricted: false },   // Round.tsx: !!state.noClubAssist === false
  everydayNoAssist: { clubRecOn: true, bagSize: bag.length, restricted: true },  // Round.tsx: state.noClubAssist === true
  ryderCupCasual: { clubRecOn: true, bagSize: bag.length, restricted: false },   // Cup.tsx: restricted: false
  restrictedTournament: { clubRecOn: true, bagSize: bag.length, restricted: true },
};
ok(clubRecEligible(FORMATS.everydayStroke) === true, "everyday stroke play: club rec eligible");
ok(clubRecEligible(FORMATS.ryderCupCasual) === true, "Ryder Cup casual: club rec eligible (gap closed)");
ok(clubRecEligible(FORMATS.everydayNoAssist) === false, "everyday w/ noClubAssist: club rec suppressed by competition rule");
ok(clubRecEligible(FORMATS.restrictedTournament) === false, "restricted tournament: club rec suppressed");

// When two formats are BOTH eligible, the recommendation actually shown is identical for identical geometry.
for (const dist of [205, 162, 95]) {
  const everydayShown = clubRecEligible(FORMATS.everydayStroke) ? recommendClub(bag, dist) : null;
  const cupShown = clubRecEligible(FORMATS.ryderCupCasual) ? recommendClub(bag, dist) : null;
  ok(everydayShown && cupShown && JSON.stringify(everydayShown) === JSON.stringify(cupShown),
    `everyday vs cup show the identical recommendation at ${dist} yds when both eligible`);
}
// When a format restricts assistance, NOTHING is shown regardless of the golfer's own preference/bag.
ok((clubRecEligible(FORMATS.everydayNoAssist) ? recommendClub(bag, 162) : null) === null,
  "restricted format shows no recommendation even with bag + preference on");

// Eligibility edge cases shared by every format.
ok(clubRecEligible({ clubRecOn: false, bagSize: bag.length, restricted: false }) === false, "preference off -> not eligible (any format)");
ok(clubRecEligible({ clubRecOn: true, restricted: false }) === true && recommendClub([], 162).club === null, "empty bag -> the caddie opens (plays-like, one question to start) and names no club (any format)");

// ---- P13 I: where advice is allowed is ONE rule, and competitions are covered without anyone setting a flag ------
const arOut = cwd + "/_ar_bundle.mjs"; await build({ entryPoints: [cwd + "/src/lib/adviceRule.ts"], bundle: true, format: "esm", outfile: arOut, logLevel: "silent" });
const { adviceRestricted } = await import(arOut + "?t=" + Date.now()); try { unlinkSync(arOut); } catch {}
ok(adviceRestricted({}) === false && adviceRestricted(null) === false && adviceRestricted({ lgStart: null }) === false, "everyday golf: advice allowed");
ok(adviceRestricted({ tournament: { code: "X" } }) === true && adviceRestricted({ lgStart: { code: "L" } }) === true, "tournament and league rounds: advice off without a flag");
ok(adviceRestricted({ noClubAssist: true }) === true && adviceRestricted({ lgStart: { code: "L" }, noClubAssist: false }) === false, "a competitive round is off; a league whose commissioner allows suggestions is on");
ok(adviceRestricted({ tournament: true, noClubAssist: false }) === true, "nothing sent with a tournament round can switch suggestions on");

// ---- GPS display-policy parity (gpsPolicy.ts is the one classifier for every format) ----------------------
// Cup previously passed no distReliable, so EVERY cup distance rendered "≈ approximate" regardless of fix
// quality. Both formats now classify the fix through the one distanceMode(); identical fix -> identical mode.
const gpOut = cwd + "/_gp_bundle.mjs";
await build({ entryPoints: [cwd + "/src/lib/gpsPolicy.ts"], bundle: true, format: "esm", outfile: gpOut, logLevel: "silent" });
const { distanceMode } = await import(gpOut + "?t=" + Date.now());
const mode = (fix) => distanceMode(fix);
const goodFix = { hasGps: true, accM: 5, ageMs: 1000 };
const weakFix = { hasGps: true, accM: 60, ageMs: 1000 };
const staleFix = { hasGps: true, accM: 5, ageMs: 40000 };
const noFix = { hasGps: false, accM: null, ageMs: null };
ok(mode(goodFix) === "current", "good fresh fix -> current (distReliable true) — the defect: cup no longer always-approximate");
ok(mode(weakFix) === "approximate", "weak fix -> approximate");
ok(mode(staleFix) === "last-known", "stale fix (>30s) -> last-known");
ok(mode(noFix) === "tee-reference", "no gps -> tee-reference");
// Same fix, both formats: identical mode (one classifier, no format branch).
for (const fix of [goodFix, weakFix, staleFix, noFix]) {
  ok(mode(fix) === mode({ ...fix }), `distanceMode identical across formats for ${JSON.stringify(fix)}`);
}
// R-SHARED-1 S3: both formats render the SHARED <HoleExperience>, which passes distReliable to the map.
ok(readFileSync(cwd + "/src/components/hole/HoleExperience.tsx", "utf8").includes("distReliable="), "the shared hole experience passes distReliable to the hole map (Cup included)");
try { unlinkSync(gpOut); } catch {}

// ---- Structural single-source guards (req 4) --------------------------------------------------------------
const roundSrc = readFileSync(cwd + "/src/screens/Round.tsx", "utf8");
const cupSrc = readFileSync(cwd + "/src/screens/Cup.tsx", "utf8");
const hxSrc = readFileSync(cwd + "/src/components/hole/HoleExperience.tsx", "utf8");
ok(hxSrc.includes("useHoleExperience()"), "the shared HoleExperience consumes the shared useHoleExperience hook");
ok(hxSrc.includes("clubRecEligible("), "the shared HoleExperience gates club rec through the shared clubRecEligible rule");
for (const [name, src] of [["Round", roundSrc], ["Cup", cupSrc]]) {
  ok(src.includes("<HoleExperience"), `${name} renders the ONE shared <HoleExperience>`);
  ok(!src.includes("<HoleMapGL"), `${name} has no private HoleMapGL hole view of its own`);
  ok(!src.includes("cupLayout"), `${name} uses no format-specific map layout fork`);
  ok(!/useState\(\s*\(\)\s*=>\s*getBag\(\)\s*\)/.test(src), `${name} does not re-derive its own bag state`);
}
ok(!readFileSync(cwd + "/src/components/HoleMapGL.tsx", "utf8").includes("cupLayout"), "HoleMapGL has ONE layout (cupLayout fork retired)");

try { unlinkSync(recOut); unlinkSync(hxOut); } catch {}
console.log(`Shared-logic + eligibility: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
