// WS-G (P3b) — tee-specific geometry association + collision-safe map keys, pure rules (src/lib/teeAssoc.ts).
//   * associateTee: verified tee coordinates win; probable only with hole identity + direction + green distance +
//     rank-order evidence; uncertain/none otherwise ("≈ mapped tee"); never a coordinate computed from yardage.
//   * Legends hole 8 shaped fixture (card Black 410 / White 343, map line ≈409): NOT treated as resolved unless a
//     White box exists on the map or an admin confirms one.
//   * mapScope / scopedMapKey / legacyAdoptable: multi-course facility collisions.
// Run: node worker/p3b_tee_geometry_test.mjs
import { build } from "esbuild";
import { unlinkSync } from "node:fs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const cwd = process.cwd();
const out = cwd + "/_p3b_tee_bundle.mjs";
await build({ stdin: { contents: `export * from "${cwd}/src/lib/teeAssoc.ts"; export { geometryIntegrity } from "${cwd}/src/lib/holeNav.ts"; export { sanitizePrinted, scoreCandidate } from "${cwd}/src/lib/courseIdentify.ts";`, resolveDir: cwd, loader: "ts" }, bundle: true, format: "esm", outfile: out, logLevel: "silent" });
const M = await import(out + "?t=" + Date.now());
try { unlinkSync(out); } catch {}
console.log("P3b tee geometry + map keys (pure rules)");

// ---- fixture geometry: a hole running due north; offsets in metres from the green ----
const G = [42.9838, -88.2923];
const at = (northM, eastM, o = G) => [o[0] + northM / 110540, o[1] + eastM / (111320 * Math.cos((o[0] * Math.PI) / 180))];
const yd2m = (y) => y / 1.09361;
const box = (c, r = 6) => [at(r, 0, c), at(0, r, c), at(-r, 0, c), at(0, -r, c)];
const lineStart = at(-yd2m(409), 0);
const whiteC = at(-yd2m(343), 2);
const blueC = at(-yd2m(380), -3);
const hole = (tees, extra = {}) => ({ ref: 8, par: 4, line: [lineStart, at(-150, 4), G], tee: lineStart, greenC: G, green: box(G, 12), tees, ...extra });
const H8_BOTH = hole([box(lineStart), box(whiteC)]);
const H8_BLACK_ONLY = hole([box(lineStart)]);
const card = (y) => ({ num: 8, par: 4, yards: y });
const TEES2 = [{ name: "Black", yards: 410 }, { name: "White", yards: 343 }];

// 1. boxes are measured against the hole, line start detected
{ const b = M.teeBoxes(H8_BOTH);
  ok(b.length === 2 && b[0].lineStart && Math.abs(b[0].distYds - 409) <= 2 && Math.abs(b[1].distYds - 343) <= 2, `two boxes, farthest = line start ≈409, other ≈343 (${b.map((x) => x.distYds)})`);
  ok(b.every((x) => x.onHole), "both boxes pass the hole-direction test");
  const side = M.teeBoxes(hole([box(lineStart), box(at(-yd2m(360), 85))]));
  ok(side.find((x) => !x.lineStart && x.lateralM > 60)?.onHole === false, "a box 85 m off the first leg (neighbouring hole) fails the direction test");
  const ahead = M.teeBoxes(hole([box(lineStart), box(at(-60, 0))]));
  ok(ahead.find((x) => !x.lineStart)?.onHole === false, "a box near the green (past 60% of the first leg) is not a tee of this hole");
  const noPoly = M.teeBoxes(hole([]));
  ok(noPoly.length === 1 && noPoly[0].idx === -1 && noPoly[0].lineStart, "no polygons -> the line start is the only (pseudo) box");
}

// 2. Legends-shaped hole 8 with a White box mapped + full card -> probable White
{ const a = M.associateTee({ mapHole: H8_BOTH, card: card(343), tee: "White", allTees: TEES2 });
  ok(a.status === "probable" && a.confidence >= 0.8 && a.box === 1, `White -> box 1, probable (${a.status} ${a.confidence})`);
  ok(a.label === "≈ White tee", `probable label is concise and still approximate (${a.label})`);
  ok(a.origin && Math.abs(a.originYds - 343) <= 2, `origin is the mapped White box ≈343 (${a.originYds})`);
  const k = M.associateTee({ mapHole: H8_BOTH, card: card(410), tee: "Black", allTees: TEES2 });
  ok(k.status === "probable" && k.box === 0, `Black -> the line-start box (${k.status} box ${k.box})`);
}
// 3. Only the Black box mapped (the repository's evidence for Legends 8) -> White is NOT resolved
{ const a = M.associateTee({ mapHole: H8_BLACK_ONLY, card: card(343), tee: "White", allTees: TEES2 });
  ok(a.status === "uncertain" && a.origin === null, `no White box on the map -> uncertain, origin unchanged (${a.status})`);
  ok(a.label === "≈ mapped tee", `uncertain keeps the concise label (${a.label})`);
  ok(a.reasons[0].length < 140, "reason is one short line, not a disclaimer");
}
// 4. Golfer-side input (selected tee only, no rank evidence) never reaches "probable" on its own
{ const a = M.associateTee({ mapHole: H8_BOTH, card: card(343), tee: "White" });
  ok(a.status === "uncertain" && a.origin === null && a.confidence < 0.8, `selected tee only -> uncertain (${a.confidence})`);
}
// 5. Ambiguity: two boxes fit the card distance
{ const h = hole([box(lineStart), box(at(-yd2m(340), 0)), box(at(-yd2m(350), 0))]);
  const a = M.associateTee({ mapHole: h, card: card(345), tee: "White", allTees: [{ name: "Black", yards: 410 }, { name: "White", yards: 345 }, { name: "Gold", yards: 348 }] });
  ok(a.status === "uncertain" && a.origin === null && /ambiguous/.test(a.reasons[0]), `two boxes fit -> ambiguous (${a.reasons[0]})`);
}
// 6. Rank order disagreement lowers confidence below probable
{ const h = hole([box(lineStart), box(whiteC), box(at(-yd2m(300), 0))]);
  const a = M.associateTee({ mapHole: h, card: card(343), tee: "White", allTees: [{ name: "Black", yards: 410 }, { name: "Blue", yards: 380 }, { name: "White", yards: 343 }] });
  ok(a.status === "uncertain" && /disagrees/.test(a.reasons.join(" ")), `rank disagreement -> uncertain (${a.confidence})`);
  const h2 = hole([box(lineStart), box(blueC), box(whiteC)]);
  const b = M.associateTee({ mapHole: h2, card: card(343), tee: "White", allTees: [{ name: "Black", yards: 410 }, { name: "Blue", yards: 380 }, { name: "White", yards: 343 }] });
  ok(b.status === "probable" && b.box === 2, `three tees, three boxes, rank agrees -> probable (${b.status} ${b.confidence})`);
}
// 7. Identity gates
{ ok(M.associateTee({ mapHole: { ...H8_BOTH, ref: 9 }, card: card(343), tee: "White", allTees: TEES2 }).status === "none", "hole number mismatch -> none");
  ok(M.associateTee({ mapHole: { ...H8_BOTH, par: 3 }, card: card(343), tee: "White", allTees: TEES2 }).status === "none", "mapped par differs -> none");
  ok(M.associateTee({ mapHole: H8_BOTH, card: card(343), tee: "White", allTees: TEES2, layoutOk: false }).status === "none", "map flagged as another course -> none");
  ok(M.associateTee({ mapHole: { ...H8_BOTH, greenC: null }, card: card(343), tee: "White", allTees: TEES2 }).status === "none", "no green -> none");
  ok(M.associateTee({ mapHole: H8_BOTH, card: card(null), tee: "White", allTees: TEES2 }).status === "uncertain", "no card yardage -> uncertain");
  ok(M.associateTee({ mapHole: null, card: card(343), tee: "White" }).status === "none", "unmapped hole -> none");
}
// 8. Verified tee-specific coordinates win (and are the ONLY way to reach "From <tee> tee")
{ const v = { ...H8_BLACK_ONLY, teeSets: { White: { c: whiteC, box: null, verified: true, src: "admin" } } };
  const a = M.associateTee({ mapHole: v, card: card(343), tee: "White" });
  ok(a.status === "verified" && a.confidence === 1 && a.label === "From White tee", `verified -> "From White tee" (${a.label})`);
  ok(a.origin[0] === whiteC[0] && a.origin[1] === whiteC[1], "verified origin is the stored coordinate exactly");
  const unv = { ...H8_BLACK_ONLY, teeSets: { White: { c: whiteC, verified: false } } };
  ok(M.associateTee({ mapHole: unv, card: card(343), tee: "White" }).status === "uncertain", "an unverified stored coordinate is ignored");
  ok(M.associateTee({ mapHole: v, card: card(410), tee: "Black", allTees: TEES2 }).status !== "verified", "verification is per tee");
}
// 9. Never infers a coordinate from yardage: every origin is a mapped box centroid / the line start / verified
{ let bad = 0, n = 0;
  for (let y = 250; y <= 460; y += 3) for (const set of [H8_BOTH, H8_BLACK_ONLY, hole([box(lineStart), box(blueC), box(whiteC)])]) {
    const a = M.associateTee({ mapHole: set, card: card(y), tee: "X", allTees: [{ name: "X", yards: y }, { name: "Y", yards: y + 40 }] });
    if (!a.origin) continue; n++;
    if (!a.boxes.some((b) => b.c[0] === a.origin[0] && b.c[1] === a.origin[1])) bad++;
  }
  ok(n > 0 && bad === 0, `sweep of card yardages: ${n} origins, all existing mapped boxes (${bad} synthesized)`);
}
// 10. holeForTee: copy with origin moved; original untouched; geometryIntegrity no longer conflicts
{ const a = M.associateTee({ mapHole: H8_BOTH, card: card(343), tee: "White", allTees: TEES2 });
  const h = M.holeForTee(H8_BOTH, a);
  ok(h !== H8_BOTH && h.tee === a.origin && Math.abs(h.teeToGreenYds - 343) <= 2 && H8_BOTH.tee === lineStart, "holeForTee returns a moved copy");
  const before = M.geometryIntegrity([{ num: 8, par: 4, yards: 343 }], [{ ...H8_BOTH, teeToGreenYds: 409 }])[0];
  const after = M.geometryIntegrity([{ num: 8, par: 4, yards: 343 }], [h])[0];
  ok(before.status === "conflicting" && after.status !== "conflicting", `card 343 vs line 409 conflicts; vs the White box it agrees (${before.status} -> ${after.status})`);
  ok(M.holeForTee(H8_BLACK_ONLY, M.associateTee({ mapHole: H8_BLACK_ONLY, card: card(343), tee: "White" })) === H8_BLACK_ONLY, "uncertain -> hole unchanged");
}
// 11. associateCourse (course-QA table)
{ const map = { holes: [H8_BOTH] };
  const c = { holes: [{ num: 7, par: 4 }, { num: 8, par: 4 }], tees: [{ name: "Black", holes: [{ num: 7, yards: 447 }, { num: 8, yards: 410 }] }, { name: "White", holes: [{ num: 7, yards: 380 }, { num: 8, yards: 343 }] }] };
  const r = M.associateCourse(c, map);
  ok(r.length === 2 && r[0].mapped === false && r[1].mapped === true && r[1].boxes.length === 2, "one row per card hole, unmapped flagged");
  ok(r[1].tees.find((t) => t.name === "White").status === "probable" && r[1].tees.find((t) => t.name === "Black").box === 0, "each tee associated with its own box");
  const r2 = M.associateCourse(c, map, { layoutOk: false });
  ok(r2[1].tees.every((t) => t.status === "none"), "layout flagged -> no associations");
}

// ---- map keys ----
ok(M.mapScope("The Legends at Merrill Hills") === "thelegendsatmerrillhills", "scope = normalised course name");
ok(M.mapScope("crowd") === null && M.mapScope("") === null && M.mapScope(null) === null && M.mapScope("ab") === null, "no scope for placeholder / empty names");
ok(M.legacyMapKey(42.98381, -88.29229) === "42.9838,-88.2923", "legacy key unchanged (4 dp)");
ok(M.scopedMapKey(42.98381, -88.29229, "Brown Deer North") === "42.9838,-88.2923|browndeernorth", "scoped key appends the course");
ok(M.scopedMapKey(42.98381, -88.29229, "crowd") === "42.9838,-88.2923", "no course -> legacy key (old behaviour)");
ok(M.scopedMapKey(1, 2, "Brown Deer North") !== M.scopedMapKey(1, 2, "Brown Deer South"), "two courses at one coordinate get different keys");
const LA = M.legacyAdoptable;
ok(LA({ scope: "north", legacyName: "osm", legacyHoles: 18, wantHoles: 18 }).ok, "unclaimed OSM legacy map adopted");
ok(!LA({ scope: "south", legacyName: "osm", legacyHoles: 18, wantHoles: 18, claimedBy: ["north"] }).ok, "legacy map already claimed by another course -> not adopted");
ok(LA({ scope: "north", legacyName: "osm", legacyHoles: 18, wantHoles: 18, claimedBy: ["north"] }).ok, "own claim is fine");
ok(!LA({ scope: "south", legacyName: "Brown Deer North", legacyHoles: 9, wantHoles: 18 }).ok, "crowd map recorded under another course name -> not adopted");
ok(LA({ scope: "browndeernorth", legacyName: "Brown Deer North", legacyHoles: 18, wantHoles: 18 }).ok, "crowd map under the same name -> adopted");
ok(!LA({ scope: "north", legacyName: "osm", legacyMapScope: "south", legacyHoles: 18 }).ok, "map stamped for another course -> not adopted");
ok(!LA({ scope: "north", legacyName: "osm", legacyHoles: 27, wantHoles: 18 }).ok, "27-hole facility map is not handed to an 18");
ok(LA({ scope: "north", legacyName: "osm", legacyHoles: 18, wantHoles: 9 }).ok, "an 18-hole map serves a 9-hole round of it");
ok(!LA({ scope: "browndeersouth", courseName: "Brown Deer South", legacyName: "osm", legacyOsmName: "Brown Deer North", legacyHoles: 18, wantHoles: 18 }).ok, "OSM map parsed from another named boundary -> not adopted");
ok(LA({ scope: "browndeerpark", courseName: "Brown Deer Park", legacyName: "osm", legacyOsmName: "Brown Deer Park Golf Course", legacyHoles: 18, wantHoles: 18 }).ok, "OSM boundary name matching the course -> adopted");
ok(!LA({ scope: "browndeer", legacyName: "Brown Deer North", legacyHoles: 18, wantHoles: 18 }).ok, "a name that merely contains the scope is another course");

ok(!M.sameCourseName("Brown Deer North", "Brown Deer South") && M.sameCourseName("Brown Deer Park", "Brown Deer Park Golf Course") && M.sameCourseName("The Legends at Merrill Hills", "Legends at Merrill Hills"), "sameCourseName separates facility courses, tolerates suffixes");
// ---- identification safety rules added from the corpus findings ----
{ const par = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 4, 5, 4, 4, 3, 4, 5];
  const yB = par.map((p, i) => (p === 3 ? 180 : p === 5 ? 520 : 400) + i), yW = yB.map((y, i) => y - 30 - (i % 4));
  const cand = { id: "c1", name: "Fox Hollow Golf Club", where: "Hartland, WI", holes: par.map((p, i) => ({ num: i + 1, par: p })), tees: [{ name: "Black", holes: yB.map((y, i) => ({ num: i + 1, yards: y })) }, { name: "White", holes: yW.map((y, i) => ({ num: i + 1, yards: y })) }] };
  const garbled = par.map(() => 111);
  const sigDropped = M.sanitizePrinted({ course: "Fox Hollow Golf Club", par, tees: [{ name: "Black", yards: yB }, { name: "?", yards: garbled }] }, 18);
  ok(M.scoreCandidate(sigDropped, cand).tee === null, "one matching row among several read rows -> no tee named");
  const sigRows = M.sanitizePrinted({ course: "Fox Hollow Golf Club", par, rows: 2, tees: [{ name: "Black", yards: yB }] }, 18);
  ok(sigRows.teeRows === 2 && M.scoreCandidate(sigRows, cand).tee === null, "reader reports 2 printed rows but parsed 1 -> no tee named");
  const sigOne = M.sanitizePrinted({ course: "Fox Hollow Golf Club", par, rows: 1, tees: [{ name: "White", yards: yW }] }, 18);
  ok(M.scoreCandidate(sigOne, cand).tee === "White", "single printed row -> tee named (golfer still confirms)");
  ok(M.sanitizePrinted({ course: "X", rows: 99 }, 18).teeRows === undefined, "implausible row count dropped");
  const fac = { id: "f", name: "Brookside Links", where: "Pewaukee, WI", holes: [1, 2, 3, 4, 5, 6, 7, 8, 9].flatMap((n) => ["Red", "White", "Blue"].map((nine) => ({ num: n, par: 4, nine }))), tees: [] };
  const sc = M.scoreCandidate(M.sanitizePrinted({ course: "Brookside Links", city: "Pewaukee, WI" }, 18), fac);
  ok(sc.confidence <= 0.75 && sc.evidence.some((e) => /nines/.test(e)), `multi-nine facility capped below confident (${sc.confidence})`);
}
console.log(`\n${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
