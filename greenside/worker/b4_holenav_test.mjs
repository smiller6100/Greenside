// Package B B-4 — intelligent hole progression + geometry QA/QC (pure logic). The on-course GPS fix itself
// is a physical-device acceptance gate; these verify the deterministic decisions: nearest-hole choice with
// hysteresis, advance suggestion (never auto-switch, manual override wins), and geometry/SI integrity that
// flags but never rewrites course data.
import { nearestHole, suggestAdvance, geometryIntegrity, siDistributionIssues, metersToYds, metersBetween, confirmRepeat } from "../holenav_bundle.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };

// A small 3-hole map near Wanaki (Menomonee Falls, WI). [lat, lon]. Tees and greens ~150–400 yds apart;
// consecutive holes a few hundred yards apart.
const holes = [
  { ref: 1, tee: [43.178, -88.145], greenC: [43.179, -88.142], teeToGreenYds: 180 },
  { ref: 2, tee: [43.181, -88.141], greenC: [43.184, -88.139], teeToGreenYds: 410 },
  { ref: 3, tee: [43.186, -88.138], greenC: [43.188, -88.141], teeToGreenYds: 330 },
];

// 1) Nearest hole — standing on hole 1's tee picks hole 1, confidently.
{ const n = nearestHole([43.178, -88.145], holes); ok(n && n.num === 1 && n.confident, "nearest: on hole-1 tee -> hole 1, confident"); }
// 2) Standing on hole 2's green picks hole 2 (green counts, not just tee).
{ const n = nearestHole([43.184, -88.139], holes); ok(n && n.num === 2, "nearest: on hole-2 green -> hole 2"); }
// 3) Far away (downtown Milwaukee) -> a hole may be nearest but NOT confident (beyond on-hole radius).
{ const n = nearestHole([43.038, -87.906], holes); ok(n && !n.confident, "nearest: far from the course -> not confident"); }
// 4) Empty / unmapped -> null.
ok(nearestHole([43.178, -88.145], []) === null, "nearest: no mapped holes -> null");
ok(nearestHole([43.178, -88.145], [{ ref: 1 }]) === null, "nearest: hole with no tee/green -> null");

// 5) Suggest advance — on hole 2 while the scorecard says hole 1 -> suggest 2.
ok(suggestAdvance({ pos: [43.184, -88.139], holes, currentNum: 1 }) === 2, "suggest: on hole 2 while scoring hole 1 -> suggest 2");
// 6) Already on the right hole -> no suggestion.
ok(suggestAdvance({ pos: [43.178, -88.145], holes, currentNum: 1 }) === null, "suggest: already on current hole -> no suggestion");
// 7) Manual override wins: a dismissed hole is never re-suggested.
ok(suggestAdvance({ pos: [43.184, -88.139], holes, currentNum: 1, dismissed: [2] }) === null, "suggest: dismissed hole is not re-suggested (manual override wins)");
// 8) Not confident -> no suggestion (never auto-switch on a weak read).
ok(suggestAdvance({ pos: [43.038, -87.906], holes, currentNum: 1 }) === null, "suggest: not confident -> no suggestion");

// 9) Geometry QA/QC — card matching the map is "consistent"; a conflicting hole is flagged; unmapped is "unknown".
{
  const card = [
    { num: 1, par: 3, yards: 185, si: 7 },   // ~ map 180 -> consistent
    { num: 2, par: 5, yards: 150, si: 1 },   // map 410 vs card 150 -> conflicting (the owner's par-3-as-par-5 shape)
    { num: 4, par: 4, yards: 400, si: 3 },   // no map hole 4 -> unknown
  ];
  const g = geometryIntegrity(card, holes);
  const by = (n) => g.find((r) => r.num === n);
  ok(by(1).status === "consistent", "geometry: card matching the map -> consistent");
  ok(by(2).status === "conflicting", "geometry: map 410 vs card 150 -> conflicting");
  ok(by(4).status === "unknown", "geometry: hole with no map geometry -> unknown (not an error)");
  ok(g.every((r) => r.cardYds === (r.num === 4 ? 400 : r.num === 1 ? 185 : 150)), "geometry: report preserves card yardage (never rewrites it)");
}
// 10) Verified map geometry that is consistent -> "verified".
{
  const card = [{ num: 1, par: 3, yards: 185, si: 7 }];
  ok(geometryIntegrity(card, holes, [1])[0].status === "verified", "geometry: a verified+consistent hole -> verified");
}
// 11) Doglegs: a map that is shorter than the card (straight line) within tolerance is still consistent.
{
  const card = [{ num: 2, par: 5, yards: 520, si: 1 }]; // map 410 is ~79% of 520 -> within 60%..112% -> consistent
  ok(geometryIntegrity(card, holes)[0].status === "consistent", "geometry: a dogleg (map shorter than card) -> consistent, not conflicting");
}

// 12) SI distribution — a clean 18-hole card has no issues; a duplicate SI is flagged.
{
  const clean = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, yards: 400, si: i + 1 }));
  ok(siDistributionIssues(clean).length === 0, "si: a clean 1..18 card has no issues");
  const dup = clean.map((h, i) => (i === 5 ? { ...h, si: 1 } : h)); // two SI 1s, SI 6 missing
  const iss = siDistributionIssues(dup);
  ok(iss.some((s) => /SI 1 is used on holes/.test(s)), "si: a duplicated stroke index is flagged");
}

// 13) Distance helper sanity: ~111 m per 0.001 deg latitude.
ok(Math.abs(metersToYds(metersBetween([43.178, -88.145], [43.179, -88.145])) - metersToYds(111)) < 3, "dist: 0.001 deg lat ~= 111 m");

// 14) Restrict suggestions to the selected layout — a front-nine round (holes 1–9) never suggests hole 2
//     if it isn't in the layout, and still suggests it when it is.
ok(suggestAdvance({ pos: [43.184, -88.139], holes, currentNum: 1, layoutNums: [1, 3, 4, 5, 6, 7, 8, 9, 10] }) === null, "suggest: a hole outside the selected layout is not suggested");
ok(suggestAdvance({ pos: [43.184, -88.139], holes, currentNum: 1, layoutNums: [1, 2, 3] }) === 2, "suggest: a hole inside the selected layout is suggested");

// 15) Repeated-observation confirmation — a candidate must repeat before it's confirmed.
{
  let s = { candidate: null, count: 0 };
  s = confirmRepeat(s, 2); ok(!s.confirmed && s.count === 1, "confirm: first observation of hole 2 is not yet confirmed");
  s = confirmRepeat(s, 2); ok(s.confirmed && s.count === 2, "confirm: second consecutive observation confirms");
  s = confirmRepeat(s, 5); ok(!s.confirmed && s.count === 1, "confirm: a different candidate resets the count");
  s = confirmRepeat(s, null); ok(!s.confirmed && s.count === 0, "confirm: a null observation clears confirmation");
}

// 16) Nine-of-eighteen SI — a front nine keeps the original 18-hole stroke indexes and must NOT be flagged
//     as missing 1..9; a true standalone nine uses 1..9; duplicates and non-integers are still caught.
{
  const frontNine = [7, 3, 15, 1, 11, 5, 17, 9, 13].map((si, i) => ({ num: i + 1, par: 4, yards: 400, si }));
  ok(siDistributionIssues(frontNine).length === 0, "si: a front nine with original 18-hole SIs is NOT flagged");
  const standaloneNine = Array.from({ length: 9 }, (_, i) => ({ num: i + 1, par: 4, yards: 400, si: i + 1 }));
  ok(siDistributionIssues(standaloneNine).length === 0, "si: a standalone nine using 1..9 is clean");
  const dupNine = [7, 3, 15, 1, 11, 5, 17, 9, 7].map((si, i) => ({ num: i + 1, par: 4, yards: 400, si })); // two 7s
  ok(siDistributionIssues(dupNine).some((s) => /SI 7 is used/.test(s)), "si: a duplicate SI on a nine-of-eighteen is still caught");
  const badNine = [7, 3, 15, 1, 11, 5, 17, 9, 2.5].map((si, i) => ({ num: i + 1, par: 4, yards: 400, si }));
  ok(siDistributionIssues(badNine).some((s) => /invalid stroke index/.test(s)), "si: a non-integer SI is caught");
}

console.log(`Package B B-4 hole nav + QA/QC: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
