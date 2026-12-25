// P12R3 — UNIVERSAL OSM MAPPING ENGINE + a previously unseen worldwide corpus.
//
// What is real and what is not, stated once:
//  * Every fixture in worker/fixtures/osm/ is real OpenStreetMap data ((c) OpenStreetMap contributors, ODbL), fetched
//    from api.openstreetmap.org on the date in its _fetched field; bbox, source and OSM ids are in the fixture / below.
//  * NO official scorecard was reachable for any course in the R3 corpus. Every one of them is
//    "geometry only - not verified against an official scorecard". What is asserted is STRUCTURE: holes found,
//    numbering, loops, ambiguity flagged, containment, routing continuity, and that no hole is fabricated.
//  * Cards named SYNTHETIC are built here from the mapped lengths (and, where a par is needed by the catalog, the par
//    TAG in OpenStreetMap). They exercise metric cards, loop choice by card and wrong-association detection. They are
//    never official and are never called verified.
//  * The four Legend Clubs cards (worker/fixtures/corpus_p12/) ARE official; they carry the per-tee before / after.
//  * Sections F.* use small SYNTHETIC OpenStreetMap documents (generated geometry) for conventions the real corpus
//    does not happen to contain (relation membership, inner rings, tee / green points, full-width digits).
//
// Run: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs --log-level=error
//      npx esbuild src/lib/holeAssoc.ts --bundle --format=esm --outfile=assoc_bundle.mjs --log-level=error
//      node worker/p12r3_universal_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as ENG from "../assoc_bundle.mjs";
const { parseHoleRef, groupHoles, groupMatchesName, structuralEvidence, measureHole, assocReport, cardFromRecord, teeFits, teeMismatch, inferCardUnit, declaredUnit, geoMeters } = ENG;
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(); const J = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8")); const osmOf = (slug) => J(`worker/fixtures/osm/${slug}.json`);
const GEO_ONLY = "geometry only - not verified against an official scorecard";
console.log("P12R3 universal OSM mapping engine + worldwide corpus");

// =================================================================== A. hole identification (pure)
console.log("\n== A. hole identification: number + loop from ref / name / course tags");
{
  const T = [
    [{ ref: "1" }, 1, null], [{ ref: "01" }, 1, null], [{ ref: "1N" }, 1, "n"], [{ ref: "N1" }, 1, "n"], [{ ref: "East 3" }, 3, "east"], [{ ref: "Red 7" }, 7, "red"], [{ ref: "A1" }, 1, "a"],
    [{ ref: "10 (Blue)" }, 10, "blue"], [{ ref: "Hole 4" }, 4, null], [{ ref: "Loch 4" }, 4, null], [{ ref: "Trou 4" }, 4, null], [{ ref: "Hoyo 4" }, 4, null], [{ ref: "１２" }, 12, null], [{ ref: "７番" }, 7, null],
    [{ ref: "Birr - 1" }, 1, "birr"], [{ ref: "COLT 10" }, 10, "colt"], [{ ref: "18W" }, 18, "w"], [{ ref: "#5" }, 5, null], [{ ref: "No. 6" }, 6, null], [{ ref: "n°4" }, 4, null],
    [{ ref: "1", name: "VAN HENGEL 1" }, 1, "vanhengel"], [{ ref: "12", name: "West No. 12" }, 12, "west"], [{ name: "East Hole 2" }, 2, "east"], [{ ref: "4", name: "L'Aigle - Trou n°4" }, 4, "laigle"],
    [{ ref: "17", name: "Road" }, 17, null], [{ ref: "5", name: "Hole O'Cross (Out)" }, 5, null], [{ ref: "3", "golf:course:name": "Eden Course" }, 3, "edencourse"], [{ ref: "9", name: "Hole 9" }, 9, null],
    [{}, null, null], [{ ref: "practice" }, null, "practice"],
  ];
  for (const [tags, num, group] of T) { const r = parseHoleRef(tags); ok(r.num === num && r.group === group, `parseHoleRef(${JSON.stringify(tags)}) -> ${num}/${group} (got ${r.num}/${r.group})`); }
  const c = parseHoleRef({ ref: "4", name: "Cashen 10" }); ok(c.num === 4 && c.group === "cashen" && c.nameNum === 10, `a name whose number disagrees with ref is kept as evidence, not applied blindly (${JSON.stringify(c)})`);
  ok(parseHoleRef({ ref: "1/10" }).num === 1 && parseHoleRef({ ref: "1/10" }).alt === 10, "a shared hole \"1/10\" is hole 1 with 10 recorded as its second number");
  ok(groupMatchesName({ key: "n", label: "n" }, "north") && !groupMatchesName({ key: "n", label: "n" }, "south") && groupMatchesName({ key: "vanhengel", label: "van hengel" }, "vanhengel") && groupMatchesName({ key: "oldcourse", label: "old course" }, "Old") && groupMatchesName({ key: "west", label: "west" }, "西コース") && groupMatchesName({ key: "east", label: "east" }, "Ost") && !groupMatchesName({ key: "east", label: "east" }, "西コース") && !groupMatchesName({ key: "e", label: "e" }, "evergreen country"),
    "a nine / course name names a loop: equal, the initial of a one-letter loop, or the same compass word in another language; never a loose guess");
}

// =================================================================== B. loops (pure, SYNTHETIC geometry)
// A loop of n holes laid round a circle: hole k runs from angle k*step to k*step + 0.8*step.
const LAT0 = 10, LON0 = 20; const P = (x, y) => [LAT0 + y / 110540, LON0 + x / (111320 * Math.cos(LAT0 * Math.PI / 180))];
const ring = (cx, cy, r, n, rot = 0) => Array.from({ length: n }, (_, k) => { const a0 = rot + (k / n) * 2 * Math.PI, a1 = rot + ((k + 0.8) / n) * 2 * Math.PI; return { tee: P(cx + r * Math.cos(a0), cy + r * Math.sin(a0)), green: P(cx + r * Math.cos(a1), cy + r * Math.sin(a1)) }; });
console.log("\n== B. loops from labels and from routing (SYNTHETIC geometry)");
{
  const A = ring(0, 0, 450, 9), B = ring(1400, 0, 450, 9), C = ring(700, 1300, 450, 9);
  const items = (loops, lab) => loops.flatMap((L, li) => L.map((h, k) => ({ num: k + 1, group: lab ? lab[li] : null, label: lab ? lab[li] : null, tee: h.tee, green: h.green, id: li * 100 + k })));
  const g1 = groupHoles(items([A, B, C], ["n", "e", "s"]));
  ok(g1.determined && g1.how === "labels" && g1.groups.length === 3 && g1.groups.every((g) => g.holes === 9 && g.nums.join() === "1,2,3,4,5,6,7,8,9" && g.source === "label"), "three labelled nines are three loops of 9");
  const g2 = groupHoles(items([A, B, C], null));
  ok(g2.determined && g2.how === "routing" && g2.groups.length === 3 && g2.groups.every((g) => g.holes === 9 && g.source === "routing") && [0, 1, 2].every((li) => new Set(g2.assign.slice(li * 9, li * 9 + 9)).size === 1) && new Set(g2.assign).size === 3,
    `three UNLABELLED nines, each numbered 1-9, are separated by routing — every synthetic loop comes back whole (${g2.groups.map((g) => g.holes).join("/")})`);
  // two loops laid on top of each other: routing cannot tell them apart -> undetermined, never a guess
  const g3 = groupHoles(items([A, ring(0, 0, 450, 9, 0.02)], null));
  ok(!g3.determined && g3.how === "undetermined", `two interleaved unlabelled loops are reported undetermined (${g3.how})`);
  const single = groupHoles(items([A], null)); ok(single.determined && single.groups.length === 1 && single.how === "single" && single.groups[0].key === "", "one loop needs no grouping");
  // an unlabelled hole beside labelled loops joins the loop that lacks its number; a duplicate is repaired from the hole's own name
  const it = items([A, B], ["old", "cashen"]); it[9 + 3].group = null; it[9 + 3].label = null; // cashen 4 loses its label
  it[9 + 6].num = 2; it[9 + 6].nameNum = 7; // cashen 7 is tagged ref 2 but named "... 7"
  const g4 = groupHoles(it); const cash = g4.groups.find((g) => g.key === "cashen");
  ok(g4.determined && cash && cash.holes === 9 && cash.nums.join() === "1,2,3,4,5,6,7,8,9" && !cash.dup.length && g4.assign[12] === "cashen" && g4.nums[15] === 7, `an unlabelled hole joins the loop it completes, and a mis-tagged number is repaired from the hole's own name (${cash && cash.nums.join()})`);
}

// =================================================================== C. structural evidence (pure)
console.log("\n== C. structural evidence: numbering, routing continuity, reversed / swapped / shifted, containment (SYNTHETIC loop, then mutated)");
{
  const L = ring(0, 0, 900, 18); const mk = () => L.map((h, k) => ({ ref: k + 1, tee: h.tee, greenC: h.green, line: [h.tee, h.green] }));
  const box = [P(-1200, -1200), P(1200, -1200), P(1200, 1200), P(-1200, 1200), P(-1200, -1200)];
  const s0 = structuralEvidence({ holes: mk() }, { rings: [box] });
  ok(s0.ok && s0.complete && s0.expected === 18 && !s0.duplicates.length && !s0.missing.length && !s0.continuityBreaks.length && !s0.reversed.length && s0.contained === 18 && s0.links === 17 && s0.shiftSuspect == null && !s0.swapSuspect.length, `a clean 18: complete, continuous, contained (median green-to-tee ${s0.medianLinkM} m)`);
  ok(s0.twoNode.length === 18 && s0.missingGreen.length === 18 && s0.holes[0].notes.some((n) => /two-point/.test(n)), "two-point hole lines and holes with no mapped green are reported hole by hole, not hidden");
  const rev = mk(); [rev[6].tee, rev[6].greenC] = [rev[6].greenC, rev[6].tee]; rev[6].line = [rev[6].tee, rev[6].greenC];
  const s1 = structuralEvidence({ holes: rev }); ok(s1.reversed.join() === "7" && !s1.ok && s1.holes.find((h) => h.num === 7).reversedSuspect, `hole 7 drawn green-to-tee is suspected reversed (${s1.reversed})`);
  const sw = mk(); sw[3].ref = 12; sw[11].ref = 4;
  const s2 = structuralEvidence({ holes: sw }); ok(s2.swapSuspect.some((p) => p.join() === "4,12") && s2.continuityBreaks.length >= 2 && !s2.ok, `numbers 4 and 12 exchanged: routing breaks (${s2.continuityBreaks}) and the pair is named (${JSON.stringify(s2.swapSuspect)})`);
  // a half-loop: holes 1..18 along an arc that does NOT close, numbered with a shift of 5 -> one break inside, 18 runs into 1
  const arc = Array.from({ length: 18 }, (_, k) => { const a0 = (k / 24) * 2 * Math.PI, a1 = ((k + 0.8) / 24) * 2 * Math.PI; return { tee: P(1500 * Math.cos(a0), 1500 * Math.sin(a0)), green: P(1500 * Math.cos(a1), 1500 * Math.sin(a1)) }; });
  const sh = arc.map((h, k) => ({ ref: ((k + 5) % 18) + 1, tee: h.tee, greenC: h.green, line: [h.tee, h.green] }));
  const s3 = structuralEvidence({ holes: sh }); ok(s3.shiftSuspect === 5 && s3.continuityBreaks.join() === "5", `a numbering shifted by 5 is suspected from the single routing break (break after ${s3.continuityBreaks}, shift ${s3.shiftSuspect})`);
  const s3b = structuralEvidence({ holes: arc.map((h, k) => ({ ref: k + 1, tee: h.tee, greenC: h.green, line: [h.tee, h.green] })) }); ok(s3b.shiftSuspect == null && !s3b.continuityBreaks.length, "the same holes numbered correctly raise no shift suspicion");
  const dup = mk(); dup[4].ref = 4; const s4 = structuralEvidence({ holes: dup }); ok(s4.duplicates.join() === "4" && s4.missing.join() === "5" && !s4.complete, `a duplicated number and the gap it leaves are both reported (${s4.flags.join("; ")})`);
  const out = mk(); out[9].greenC = P(2000, 0); const s5 = structuralEvidence({ holes: out }, { rings: [box] }); ok(s5.outside.join() === "10" && s5.contained === 17 && !s5.ok, `a hole whose green lies outside the boundary is reported (${s5.outside})`);
  const inner = [P(850, -60), P(950, -60), P(950, 60), P(850, 60), P(850, -60)]; const s6 = structuralEvidence({ holes: mk() }, { rings: [box], inner: [inner] }); ok(s6.outside.includes(1), "an inner ring (a hole cut out of the boundary) counts as outside");
  ok(structuralEvidence({ holes: mk() }).contained === null, "with no boundary containment is not judged (null), never assumed");
  const far = mk(); far[8].greenC = P(-900, 500); const s7 = structuralEvidence({ holes: far.slice(0, 12) }); ok(s7.missing.length === 6 && s7.expected === 18, "12 of 18 mapped: the 6 missing numbers are listed");
}

// =================================================================== D. per-tee association (OFFICIAL Legend cards)
console.log("\n== D. per-tee association — OFFICIAL Legend Clubs cards vs real OSM geometry (rows = card, columns = geometry)");
const LEG = ["legend_merrill_hills", "legend_brandybrook", "legend_bristlecone", "legend_bergamont"].map((slug) => { const card = J(`worker/fixtures/corpus_p12/p12_${slug}_card.json`), osm = osmOf(slug);
  const tees = card.tees.map((t) => ({ name: t.name, holes: t.yards.map((y, i) => ({ num: i + 1, par: card.rows[t.parRow][i], yards: y })) }));
  const holes = osm.elements.filter((e) => e.type === "way" && e.tags.golf === "hole").map((w) => ({ ref: Number(w.tags.ref), line: w.geometry.map((p) => [p.lat, p.lon]) })).sort((a, b) => a.ref - b.ref);
  return { slug, short: slug.replace("legend_", ""), card, tees, rows: cardFromRecord(tees[0].holes, tees), holes }; });
{
  const noTees = (rows) => rows.map(({ tees, ...r }) => r); // the round-2 engine: all-tee range only
  const pad = (s, n) => String(s).padEnd(n);
  console.log("   " + pad("card \\ geometry", 16) + LEG.map((g) => pad(g.short, 26)).join(""));
  let weakest = null, ownMaxOff = 0, crossMinOff = 99;
  for (const a of LEG) { const cells = [];
    for (const g of LEG) { const before = assocReport(g.holes, noTees(a.rows)), after = assocReport(g.holes, a.rows); const pt = after.perTee;
      cells.push(pad(`${before.status}/${before.fails}f -> ${after.status}/${pt ? pt.off : "-"}off`, 26));
      if (a === g) { ownMaxOff = Math.max(ownMaxOff, pt.off);
        ok(after.status === "ok" && pt && pt.off <= 2 && !teeMismatch(pt) && pt.medianPct <= 5 && pt.rho >= 0.9, `${a.short}: its own official card follows one tee hole by hole (tee ${pt.tee + 1} "${a.tees[pt.tee].name}", ${pt.off} of ${pt.n} off, median ${pt.medianPct}%, rho ${pt.rho})`);
        ok(after.unit && after.unit.unit === "yd" && after.unit.source === "assumed", `${a.short}: an undeclared yard card is compared as yards and says the unit was assumed, not declared`); }
      else { crossMinOff = Math.min(crossMinOff, pt.off);
        ok(after.status === "mismatch" && teeMismatch(pt) && pt.off >= 8, `card ${a.short} on ${g.short} geometry: no tee is followed (${pt.off} of ${pt.n} holes off, median ${pt.medianPct}%)`);
        if (!weakest || before.fails < weakest.before) weakest = { k: `${a.short} card / ${g.short} geometry`, before: before.fails, after: pt.off, n: pt.n, bs: before.status }; } }
    console.log("   " + pad(a.short, 16) + cells.join("")); }
  console.log(`   (cell = round-2 all-tee range: status/holes failing  ->  now: status/holes off the best-following tee)`);
  console.log(`   weakest wrong-course pair: ${weakest.k} — BEFORE ${weakest.before} of 18 holes failed (${weakest.bs}, exactly at the threshold of 2); AFTER ${weakest.after} of ${weakest.n} holes are off the best-following tee`);
  ok(weakest.before <= 2 && weakest.after >= 8, `the weakest pair went from ${weakest.before} to ${weakest.after} holes of 18`);
  ok(ownMaxOff <= 2 && crossMinOff >= 8, `separation: own courses at most ${ownMaxOff} holes off, wrong courses at least ${crossMinOff}`);
  // what the range alone misses: nine-hole comparisons (front vs front, back vs back) of the same wrong pairs
  let missedBefore = 0, missedAfter = 0, total = 0, ownBad = 0;
  for (const a of LEG) for (const g of LEG) for (const half of [0, 9]) { const rows = a.rows.slice(half, half + 9), hs = g.holes.slice(half, half + 9);
    const b = assocReport(hs, noTees(rows)), af = assocReport(hs, rows);
    if (a === g) { if (af.status === "mismatch") ownBad++; continue; }
    total++; if (b.status !== "mismatch") missedBefore++; if (af.status !== "mismatch") missedAfter++; }
  console.log(`   nine-hole wrong-course comparisons (${total}): the all-tee range alone missed ${missedBefore}; with per-tee association ${missedAfter} are missed; own nines wrongly rejected: ${ownBad}`);
  // GAP1(c): the last two were accepted on rank correlation alone; a multi-tee card none of whose tees is followed (or anchored by a tee box) is now a mismatch.
  ok(missedBefore === 4 && missedAfter === 0 && ownBad === 0, `per-tee association catches every wrong nine the range alone let through (${missedBefore} -> ${missedAfter} missed of ${total}) without rejecting a course's own nine`);
  // A card that prints ONE tee (what a golfer's device sends: the tee being played). A forward tee of the right course
  // misses the back-tee offsets, so offsets alone would reject the golfer's own course; the shape (rank correlation)
  // must fail too. Every single tee of every Legend card, on its own course and on each other course:
  let newReject = 0, ownN = 0, crossN = 0, crossBefore = 0, crossAfter = 0; const offButKept = [];
  for (const a of LEG) for (const g of LEG) a.tees.forEach((t) => { const rows = cardFromRecord(t.holes, null); const af = assocReport(g.holes, rows);
    // the round-2 verdict on the same per-hole results: mismatch only on range failures (2+ and 20% of the holes, or 1 with a renumbering)
    const rangeOnly = { status: af.fails >= Math.max(2, Math.ceil(af.measured * 0.2)) || (af.fails >= 1 && af.suggestion) ? "mismatch" : "other" };
    if (a === g) { ownN++; if (af.status === "mismatch" && rangeOnly.status !== "mismatch") newReject++; if (af.status !== "mismatch" && af.perTee && af.perTee.off >= 9) offButKept.push(`${a.short} ${t.name}: ${af.perTee.off} off, rho ${af.perTee.rho}`); }
    else { crossN++; if (rangeOnly.status === "mismatch") crossBefore++; if (af.status === "mismatch") crossAfter++; } });
  console.log(`   single-tee cards: own course, ${ownN} tees — newly rejected by per-tee association: ${newReject}; kept although half the holes miss the offsets (shape still follows): ${offButKept.join(" | ") || "none"}`);
  console.log(`   single-tee cards on a WRONG course (${crossN}): mismatch before ${crossBefore}, now ${crossAfter}`);
  ok(newReject === 0 && offButKept.length >= 1, `no tee of a course's own card is newly rejected; forward tees that miss the offsets are kept on shape (${offButKept.length} such tees)`);
  ok(crossAfter === crossN && crossAfter > crossBefore, `every single tee of a wrong course's card is a mismatch (${crossBefore} -> ${crossAfter} of ${crossN})`);
}

// =================================================================== E. units (SYNTHETIC cards from geometry)
// SYNTHETIC: three "tees" derived from the mapped centerline lengths (x1.00, x0.93, x0.86). Not a scorecard.
const M2Y = 1.0936133;
const synthTees = (lengthsYds, unit) => [["SYNTHETIC back", 1], ["SYNTHETIC middle", 0.93], ["SYNTHETIC forward", 0.86]].map(([name, f]) => ({ name, ...(unit && unit !== "undeclared-m" ? { unit } : {}), holes: lengthsYds.map((l, i) => ({ num: i + 1, yards: Math.round((l * f) / (unit === "m" || unit === "undeclared-m" ? M2Y : 1)) })) }));
const waysOf = (osm) => osm.elements.filter((e) => e.type === "way" && e.tags.golf === "hole");
const asHoles = (ways) => ways.map((w) => ({ ref: parseHoleRef(w.tags).num, line: w.geometry.map((p) => [p.lat, p.lon]) })).sort((a, b) => a.ref - b.ref);
console.log("\n== E. units — SYNTHETIC cards derived from geometry (never official)");
{
  const nz = asHoles(waysOf(osmOf("paraparaumu_nz"))), ca = asHoles(waysOf(osmOf("glen_abbey_ca"))); const L = nz.map((h) => measureHole(h).lineYds);
  ok(declaredUnit({ unit: "m" }) === "m" && declaredUnit({ unit: "Metres" }) === "m" && declaredUnit({ yardageUnit: "yards" }) === "yd" && declaredUnit({}) === null && declaredUnit({ unit: "furlongs" }) === null, "a declared unit is read from the record (m / metres / yd / yards); anything else is not a declaration");
  const tm = synthTees(L, "m"); const rowsM = cardFromRecord(tm[0].holes, tm); const rM = assocReport(nz, rowsM);
  ok(rowsM.every((r) => r.unit === "m") && Math.abs(rowsM[0].yardsMax - L[0]) <= 1 && tm[0].holes[0].yards < L[0] * 0.93, `SYNTHETIC metric card, unit DECLARED: converted to yards before comparison (hole 1: ${tm[0].holes[0].yards} m -> ${rowsM[0].yardsMax} yds, mapped ${L[0]})`);
  ok(rM.status === "ok" && rM.unit.unit === "m" && rM.unit.source === "declared" && rM.perTee.off === 0 && Math.abs(rM.perTee.scale - 1) < 0.01, `  ... and fits with no scale left over (status ${rM.status}, scale ${rM.perTee.scale}, unit ${rM.unit.unit}/${rM.unit.source})`);
  const tu = synthTees(L, "undeclared-m"); const rowsU = cardFromRecord(tu[0].holes, tu); const rU = assocReport(nz, rowsU);
  ok(rowsU.every((r) => r.unit === undefined) && rU.unit.unit === "m" && rU.unit.source === "inferred" && rU.issues.some((i) => /look like metres \(inferred/.test(i)) && rU.status === "ok" && Math.abs(rU.perTee.scale - 1) < 0.01,
    `the same metric numbers with NO declared unit: metres is INFERRED and reported as an inference (${rU.unit.unit}/${rU.unit.source}; "${rU.issues[0]}")`);
  const ty = synthTees(L, null); const rY = assocReport(nz, cardFromRecord(ty[0].holes, ty)); ok(rY.unit.unit === "yd" && rY.unit.source === "assumed" && rY.status === "ok" && !rY.issues.some((i) => /metres/.test(i)), "SYNTHETIC yard card, undeclared: compared as yards, source \"assumed\" (never \"declared\")");
  const tyd = synthTees(L, "yd"); const rYd = assocReport(nz, cardFromRecord(tyd[0].holes, tyd)); ok(rYd.unit.source === "declared" && rYd.unit.unit === "yd", "a declared yard card says declared");
  // the failure this guards: metric numbers DECLARED as yards are 8.6% short on every hole — visible as a scale, and a declared unit is never overridden by inference
  const twrong = synthTees(L, "undeclared-m").map((t) => ({ ...t, unit: "yd" })); const rW = assocReport(nz, cardFromRecord(twrong[0].holes, twrong));
  ok(rW.unit.source === "declared" && rW.unit.unit === "yd" && rW.perTee.scale >= 1.075, `metric numbers wrongly DECLARED as yards are not silently re-interpreted; the 8.6% shows as the tee scale (${rW.perTee.scale})`);
  // wrong association with a metric card: New Zealand SYNTHETIC metric card on Canadian geometry
  const rX = assocReport(ca, rowsM), rXu = assocReport(ca, rowsU);
  ok(rX.status === "mismatch" && teeMismatch(rX.perTee) && rXu.status === "mismatch" && rXu.unit.source !== "inferred", `SYNTHETIC metric card of one course on another course's geometry is a mismatch, declared or not (${rX.perTee.off} of ${rX.perTee.n} off; no unit is inferred from a wrong course: ${rXu.unit.unit}/${rXu.unit.source})`);
}

// =================================================================== the real worker
let CUR = null, osmCalls = 0;
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  outboundService: async (req) => { const u = new URL(req.url);
    if (/overpass/.test(u.hostname)) { osmCalls++; return new Response(JSON.stringify({ elements: CUR ? CUR.elements : [] }), { headers: { "content-type": "application/json" } }); }
    if (u.hostname === "api.openstreetmap.org") return new Response("unavailable", { status: 503 });
    return new Response("no network in test", { status: 599 }); },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = "http://127.0.0.1:8787"; let ip = 20;
const HV = (p) => (p.startsWith("/api/holemap?") ? p + "&hv=1" : p); // hv=1: read as the current app does (it enforces holds itself); the older-client answer is asserted in p12r3_integrity_test (section I)
const get = async (p, h = {}) => { const r = await mf.dispatchFetch(base + HV(p), { headers: { "cf-connecting-ip": `198.51.100.${ip++ % 250}`, ...h } }); let j = {}; try { j = await r.json(); } catch { /* */ } j._status = r.status; return j; };
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
const up = async (b) => (await CAT.fetch("https://do/upsert", { method: "POST", body: JSON.stringify(b) })).json();
const holemap = async (osm, { lat, lng, holes, name, cid, layout }) => { CUR = osm; const before = osmCalls;
  const m = await get(`/api/holemap?lat=${lat}&lng=${lng}&holes=${holes}&course=${encodeURIComponent(name)}${cid ? `&cid=${cid}` : ""}${layout ? `&layout=${encodeURIComponent(layout)}` : ""}`);
  m._live = osmCalls > before; return m; };
const saved = async (key) => (await CAT.fetch(`https://do/getmap?key=${encodeURIComponent(key)}&adopt=0`)).json(); // what is banked for everyone under a key
const refsOf = (m) => (m.holes || []).map((h) => h.ref);
const seq = (n, from = 1) => Array.from({ length: n }, (_, i) => from + i).join();
// which fixture way a returned hole came from (either drawing direction); -1 = not a way of the fixture = fabricated
const wayIdx = (ways, h) => ways.findIndex((w) => { const g = w.geometry, a = g[0], z = g[g.length - 1]; const d = (p, q) => Math.abs(p[0] - q.lat) + Math.abs(p[1] - q.lon); const s = h.line[0], e = h.line[h.line.length - 1]; return (d(s, a) < 2e-6 && d(e, z) < 2e-6) || (d(s, z) < 2e-6 && d(e, a) < 2e-6); });
const real = (ways, m) => { const ix = (m.holes || []).map((h) => wayIdx(ways, h)); return ix.every((i) => i >= 0) && new Set(ix).size === ix.length; };
const neverVerified = (m) => !m.assoc && !m.trusted && m.geoState !== "verified" && m.geoState !== "plausible";

// =================================================================== F. SYNTHETIC OpenStreetMap documents through the worker
console.log("\n== F. SYNTHETIC OpenStreetMap documents (generated geometry) through the real parser");
const ll = (p) => ({ lat: p[0], lon: p[1] }); let SID = 9000000;
const holeWay = (h, tags, opt = {}) => ({ type: "way", id: SID++, tags: { golf: "hole", ...tags }, geometry: (opt.reverse ? [h.green, h.tee] : opt.mid ? [h.tee, opt.mid, h.green] : [h.tee, h.green]).map(ll) });
const sq = (cx, cy, r) => [P(cx - r, cy - r), P(cx + r, cy - r), P(cx + r, cy + r), P(cx - r, cy + r), P(cx - r, cy - r)];
const areaWay = (golf, c, r = 9) => ({ type: "way", id: SID++, tags: { golf }, geometry: sq(...c, r).map(ll) });
const QP = P(0, 0);
{ // F1. boundary = multipolygon relation whose OUTER ring is split over three ways, with an INNER ring
  const L = ring(0, 0, 600, 9); const outer = sq(0, 0, 1000); // 5 points, closed
  const parts = [[outer[0], outer[1], P(1000, 0)], [P(1000, 0), outer[2], outer[3]], [outer[3], outer[4]]];
  const innerC = [-300, 300]; const decoy = { tee: P(-340, 300), green: P(-260, 300) }; // a "hole 5" inside the inner ring: not this course's
  const doc = { elements: [
    { type: "relation", id: 7000001, tags: { leisure: "golf_course", type: "multipolygon", name: "Synthetic Split Boundary Golf Club" }, members: [...parts.map((g, i) => ({ type: "way", ref: 7100000 + i, role: "outer", geometry: g.map(ll) })), { type: "way", ref: 7100009, role: "inner", geometry: sq(...innerC, 120).map(ll) }] },
    ...L.map((h, k) => holeWay(h, { ref: String(k + 1) })), holeWay(decoy, { ref: "5" }) ] };
  const m = await holemap(doc, { lat: QP[0], lng: QP[1], holes: 9, name: "Synthetic Split Boundary Golf Club" });
  ok(m.available && m._live && m.osmName === "Synthetic Split Boundary Golf Club" && m.counts.stitchedBoundaries === 1 && m.counts.courses === 1, `F1: an outer ring split over three member ways is stitched into ONE boundary (courses ${m.counts?.courses}, stitched ${m.counts?.stitchedBoundaries})`);
  ok(refsOf(m).join() === seq(9) && !m.ambiguous && m.holes.every((h) => h.q && h.q.in === 1) && !m.holes.some((h) => Math.abs(h.tee[0] - decoy.tee[0]) < 1e-9 && Math.abs(h.tee[1] - decoy.tee[1]) < 1e-9), "F1: the 9 holes inside the boundary are returned, each stamped contained; the hole inside the INNER ring is not part of the course and causes no ambiguity");
  // the same holes with the boundary's members left unjoined would have no course at all: prove the stitch matters
  const broken = { elements: doc.elements.map((e) => (e.type === "relation" ? { ...e, members: e.members.slice(0, 2) } : e)) };
  const mb = await holemap(broken, { lat: QP[0] + 0.0002, lng: QP[1], holes: 9, name: "Synthetic Split Boundary Golf Club" });
  ok(mb.available && !mb.counts.stitchedBoundaries && (mb.ambiguous || mb.counts.courses === 0), `F1 control: with a member way missing the ring does not close and is not treated as a boundary (courses ${mb.counts?.courses}; the duplicate "5" then shows as ambiguous: ${!!mb.ambiguous})`);
}
{ // F2. two loops told apart ONLY by relation membership (hole refs are plain 1..9 in both)
  const R = ring(-500, 0, 420, 9), B = ring(500, 0, 420, 9, 0.3); const rw = R.map((h, k) => holeWay(h, { ref: String(k + 1) })), bw = B.map((h, k) => holeWay(h, { ref: String(k + 1) }));
  const doc = { elements: [{ type: "way", id: SID++, tags: { leisure: "golf_course", name: "Synthetic Relation Golf Club" }, geometry: sq(0, 0, 1200).map(ll) }, ...rw, ...bw,
    { type: "relation", id: 7000010, tags: { type: "golf_course", name: "Red" }, members: rw.map((w) => ({ type: "way", ref: w.id, role: "" })) },
    { type: "relation", id: 7000011, tags: { type: "route", route: "golf", name: "Blue Nine" }, members: bw.map((w) => ({ type: "way", ref: w.id, role: "" })) }] };
  const q = (d, name, layout) => holemap(doc, { lat: QP[0] + d, lng: QP[1], holes: layout ? 18 : 9, name, layout });
  const none = await q(0.0001, "Synthetic Relation Golf Club");
  ok(none.available && none.ambiguous && /nothing says which/.test(none.ambiguous.why || "") && none.guidance === "withheld" && none.loops && none.loops.map((l) => l.key).sort().join() === "bluenine,red" && none.loops.every((l) => l.holes === 9), `F2: two loops known only from relation membership are listed (${(none.loops || []).map((l) => l.label).join(" / ")}); with no evidence which is meant the result is ambiguous and withheld`);
  const red = await q(0.0002, "Synthetic Relation Golf Club — Red"), blue = await q(0.0003, "Synthetic Relation Golf Club Blue");
  ok(red.loop && red.loop.join() === "red" && red.loopBy === "name" && !red.ambiguous && real(rw, red) && refsOf(red).join() === seq(9), "F2: the course name's distinguishing word picks the Red loop (all 9 are Red ways)");
  ok(blue.loop && blue.loop.join() === "bluenine" && real(bw, blue) && !blue.ambiguous, "F2: ... and Blue picks the other; the two names never get the same holes");
  const lay = await q(0.0004, "Synthetic Relation Golf Club", "n:blue+red");
  ok(lay.loopBy === "layout" && lay.loop.join() === "bluenine,red" && refsOf(lay).join() === seq(18) && real(bw, { holes: lay.holes.slice(0, 9) }) && real(rw, { holes: lay.holes.slice(9) }) && !lay.ambiguous, "F2: layout n:blue+red composes Blue as 1-9 and Red as 10-18, in play order");
  const bad = await q(0.0005, "Synthetic Relation Golf Club", "n:blue+white");
  ok(bad.available && bad.ambiguous && /do not name loops/.test(bad.ambiguous.why) && bad.guidance === "withheld" && !bad.loop, "F2: a nine that names no mapped loop is not guessed: ambiguous, withheld, loops listed");
}
{ // F3. greens / tees as points, a way drawn green-to-tee, two-point lines, localized and full-width refs
  const L = ring(0, 0, 600, 9); const refs = ["1", "02", "3", "4", "5", "Hole 6", "７", "Loch 8", "Trou n°9"];
  const mid5 = P(600 * Math.cos(((4.4) / 9) * 2 * Math.PI) * 1.08, 600 * Math.sin((4.4 / 9) * 2 * Math.PI) * 1.08);
  const el = [{ type: "way", id: SID++, tags: { leisure: "golf_course", name: "Synthetic Points Golf Club" }, geometry: sq(0, 0, 1000).map(ll) },
    ...L.map((h, k) => holeWay(h, { ref: refs[k] }, { reverse: k === 2, mid: k === 4 ? mid5 : null })),
    // hole 3 is drawn green-to-tee; a tee POINT at its real tee and a pin at its real green say so
    { type: "node", id: SID++, lat: L[2].tee[0], lon: L[2].tee[1], tags: { golf: "tee" } }, { type: "node", id: SID++, lat: L[2].green[0], lon: L[2].green[1], tags: { golf: "pin" } },
    // hole 4: green mapped as a point 20 m beyond the end of the line
    { type: "node", id: SID++, lat: L[3].green[0] + 20 / 110540, lon: L[3].green[1], tags: { golf: "green" } },
    // hole 1: a green outline and a tee box
    areaWay("green", [600 * Math.cos((0.8 / 9) * 2 * Math.PI), 600 * Math.sin((0.8 / 9) * 2 * Math.PI)]), areaWay("tee", [600, 0], 5) ];
  const m = await holemap({ elements: el }, { lat: QP[0] + 0.0006, lng: QP[1], holes: 9, name: "Synthetic Points Golf Club" }); const H = (n) => (m.holes || []).find((h) => h.ref === n);
  ok(m.available && refsOf(m).join() === seq(9) && !m.ambiguous, `F3: refs "02", "Hole 6", full-width "７", "Loch 8", "Trou n°9" are holes 2, 6, 7, 8, 9 (${refsOf(m).join()})`);
  ok(H(3) && H(3).q.rev === 1 && geoMeters(H(3).tee, L[2].tee) < 1 && H(3).q.t === "node" && H(3).q.g === "node", "F3: hole 3, drawn green-to-tee, is turned round on the evidence of a tee point and a pin, and says so (q.rev)");
  ok(H(4) && H(4).q.g === "node" && geoMeters(H(4).greenC, L[3].green) > 15 && H(4).green === null, "F3: a green mapped as a point is used as the green centre and reported as a point (no outline invented)");
  ok(H(1).q.g === "area" && H(1).q.t === "area" && Array.isArray(H(1).green) && H(6).q.g === "end" && H(6).q.t === "end" && H(6).q.two === 1 && !H(5).q.two, "F3: per hole: outline / point / line-end for tee and green, and two-point lines, are reported");
  const st = structuralEvidence(m); ok(st.complete && !st.reversed.length && !st.continuityBreaks.length && st.missingGreen.length === 6 && st.twoNode.length === 8 && m.struct && m.struct.complete === true && m.struct.noGreen === 6, `F3: structural evidence on the response — complete, continuous, 6 holes with no mapped green (${st.missingGreen}), 8 two-point lines`);
  // control: the same reversed way with NO point evidence is not silently flipped — routing flags it instead
  const m2 = await holemap({ elements: el.filter((e) => e.type !== "node") }, { lat: QP[0] + 0.0007, lng: QP[1], holes: 9, name: "Synthetic Points Golf Club" }); const s2 = structuralEvidence(m2);
  ok(!(m2.holes.find((h) => h.ref === 3).q.rev) && s2.reversed.join() === "3" && m2.struct.reversed.join() === "3" && !m2.struct.ok, "F3 control: without tee / green evidence the way is left as drawn and hole 3 is flagged \"possibly reversed\" from routing");
}

// =================================================================== G. the R3 corpus: real OSM, geometry only
console.log(`\n== G. R3 corpus — real OpenStreetMap geometry, previously unseen. Every course below: ${GEO_ONLY}.`);
const TABLE = []; const row = (o) => TABLE.push(o);
const FIX = {
  timber_ridge_east_lansing: { country: "USA (Michigan)", osm: "way 378698160 \"Timber Ridge Golf Club\"", has: "18 hole ways ref 1-18, tees, greens, fairways, bunkers" },
  glen_abbey_ca: { country: "Canada", osm: "way 32837716 \"Glen Abbey\"", has: "18 hole ways ref 1-18, full detail" },
  paraparaumu_nz: { country: "New Zealand", osm: "way 132798945 \"Paraparaumu Beach Golf Club\"", has: "18 hole ways, 9 of them two-point lines, 3 holes without a tee box, pins as nodes" },
  anstruther_gb: { country: "Scotland", osm: "way 40952557 \"Anstruther Golf Club\"", has: "9 hole ways with hole names (no number in the name)" },
  golden_gate_park_us: { country: "USA (California), municipal", osm: "way 30903221 \"Golden Gate Park Golf Course\"", has: "9 par-3 holes, all two-point lines" },
  rancho_park_us: { country: "USA (California), municipal", osm: "relation 16064599 \"Rancho Park Golf Course\" (multipolygon, 1 outer) + way 1090343871 \"Rancho Park 3 Par Course\" + way 24655757 \"Hillcrest Country Club\"", has: "18 + a 9-hole par-3 course + 8 holes of a neighbouring club" },
  st_andrews_links_gb: { country: "Scotland", osm: "ways 1019045811 Old, 68283334 New, 68283454 Jubilee, 158718157 Eden, 158718555 Strathtyrum, 158718591 Balgove", has: "99 hole ways on six courses, one boundary each; shared double greens on the Old Course" },
  ballybunion_ie: { country: "Ireland", osm: "relation 19920899 \"Ballybunion Golf Club\" (multipolygon, 2 outers)", has: "36 hole ways named \"Old Course n\" / \"Cashen n\"; one mis-tagged ref, one hole with no name" },
  kennemer_nl: { country: "Netherlands", osm: "way 757288966 \"Kennemer Golf & Country Club\"", has: "27 hole ways: names \"VAN HENGEL 1-9\", \"PENNINK 1-9\", refs \"COLT 10-18\"" },
  eichenried_de: { country: "Germany", osm: "way 15561076 \"Golfclub München Eichenried\" + way 131542974 \"Open 9 Golf Eichenried\"", has: "27 hole ways, three nines each ref 1-9 with no label; the Open 9 boundary has no hole ways" },
  golf_national_fr: { country: "France", osm: "way 290619725 \"Golf National\"", has: "40 hole ways named \"L'Albatros - Trou n°N\", \"L'Aigle - ...\", \"L'Oiselet - ...\" (4 of 9)" },
  el_prat_es: { country: "Spain", osm: "relation 2754990 \"Real Club de Golf el Prat\" (multipolygon, 4 outer members, 2 of them an unclosed pair) + relation 18016683 \"Vallès Pitch & Putt & Driving Range\"", has: "only the 9 pitch-and-putt holes are mapped; the club's 45 holes are not" },
  kasumigaseki_jp: { country: "Japan", osm: "way 237641600 \"霞ヶ関カンツリー倶楽部\" + way 87661374 \"東京ゴルフ倶楽部\"", has: "36 hole ways named \"West Hole n\" / \"East Hole n\" (one with no ref); the neighbouring club has no hole ways" },
  royal_melbourne_au: { country: "Australia", osm: "relation 4180358 \"Royal Melbourne Golf Club\" (multipolygon, 4 outers; one outer way is itself tagged a course) + way 28663780 \"Victoria Golf Club\" + way 182809847 \"Cheltenham Golf Club\"", has: "78 hole ways: refs 1W-18W, 1E-18E, Victoria 1-18, 6 holes of Cheltenham, 18 holes outside every boundary" },
  durban_cc_za: { country: "South Africa", osm: "way 25744060 \"Durban Country Club Golf Course\" + way 25744061 \"Windsor Park Golf Course\" + way 1100668213 \"Mashie Course, Windsor Park\"", has: "18 + 7 of 18 + 7 of 9 hole ways" },
  royal_nairobi_ke: { country: "Kenya", osm: "way 25538560 \"Royal Nairobi Golf Club\"", has: "16 hole ways, none numbered" },
};
for (const [slug, f] of Object.entries(FIX)) { const o = osmOf(slug); f.osmDoc = o; f.ways = waysOf(o);
  ok(/api\.openstreetmap\.org/.test(o._source) && /^\d{4}-\d{2}-\d{2}$/.test(o._fetched) && Array.isArray(o._bbox) && o._bbox.length === 4 && o._label, `${slug}: fixture records its source, fetch date (${o._fetched}), bbox and label`); }
const describe = (label, q, m) => { const st = m.available ? structuralEvidence(m) : null;
  console.log(`\n   ${label} — ${GEO_ONLY}`);
  console.log(`     asked for ${q.holes} holes as "${q.name}"${q.layout ? ` layout ${q.layout}` : ""} -> ${m.available ? `${m.holes.length} holes from "${m.osmName || "?"}"` : `unavailable (${m.detail || m.reason || "?"})`}${m.ambiguous ? ` · AMBIGUOUS: ${m.ambiguous.why || "duplicate numbers"}` : ""}${m.loop ? ` · loop ${m.loop.join("+")} by ${m.loopBy}` : ""} · geoState ${m.geoState ?? "-"}${m.guidance ? " · guidance " + m.guidance : ""}`);
  if (m.loops) console.log(`     loops mapped here: ${m.loops.map((l) => `"${l.label}" ${l.holes}h${l.missing.length ? ` (missing ${l.missing.join(",")})` : ""} [${l.source}]`).join("; ")}`);
  if (m.loopNotes) console.log(`     notes: ${m.loopNotes.join(" | ")}`);
  if (st) console.log(`     holes: ${m.holes.map((h) => `${h.ref ?? "?"}:${measureHole(h).lineYds}`).join(" ")}\n     structure: ${st.complete ? "complete" : "incomplete"} · contained ${st.contained}/${st.count} · links ${st.links} (median ${st.medianLinkM ?? "-"} m, long ${st.longWalks.join(",") || "none"}, breaks ${st.continuityBreaks.join(",") || "none"}) · no tee box ${st.missingTee.length} · no green outline ${st.missingGreen.length} · two-point lines ${st.twoNode.length}${st.flags.length ? " · FLAGS: " + st.flags.join("; ") : ""}`);
  return st; };
const run = async (slug, label, q) => { const f = FIX[slug]; const m = await holemap(f.osmDoc, q); const st = describe(label, q, m); return { m, st, f }; };
// a clean single course: n holes numbered 1..n, real ways only, contained, continuous, never called verified
const clean = (id, r, n, name) => {
  ok(r.m.available && r.m._live && r.m.osmName === name, `${id}: the map is derived live by the parser from the course named "${name}" (${r.m.osmName})`);
  ok(refsOf(r.m).join() === seq(n) && !r.m.ambiguous, `${id}: ${n} holes numbered 1..${n}, each once, not ambiguous (${refsOf(r.m).join()})`);
  ok(real(r.f.ways, r.m), `${id}: every returned hole is a hole way of the fixture — none fabricated, none twice`);
  ok(r.st.complete && r.st.contained === n && !r.st.continuityBreaks.length && !r.st.reversed.length && r.st.measurable === n, `${id}: complete, all ${n} contained in the boundary, routing continuous, none suspected reversed`);
  ok(neverVerified(r.m) && r.m.geoState === "unchecked" && r.m.guidance === "withheld" && r.m.guidanceWhy === "unvalidated" && r.m.holes.every((h) => !h.held), `${id}: with no scorecard the state is "unchecked" — never verified or plausible; WCA: nothing validates it, so it gives no distances (the geometry is still in the answer for a caller that draws it)`);
};

// ---- G1. Timber Ridge: the owner's reference is East Lansing, Michigan. The Minocqua, Wisconsin course is a DIFFERENT course with the same name.
{
  const el = await run("timber_ridge_east_lansing", "Timber Ridge Golf Club — East Lansing, Michigan, USA (the owner's reference course)", { lat: 42.7796, lng: -84.4273, holes: 18, name: "Timber Ridge Golf Club" });
  clean("timber ridge (east lansing)", el, 18, "Timber Ridge Golf Club");
  const b = el.f.osmDoc.elements.find((e) => e.tags.leisure === "golf_course");
  ok(b.type === "way" && b.id === 378698160 && b.tags.name === "Timber Ridge Golf Club" && el.m.holes.every((h) => Math.abs(h.tee[0] - 42.78) < 0.02 && Math.abs(h.tee[1] + 84.43) < 0.03), "timber ridge (east lansing): OSM way 378698160 named \"Timber Ridge Golf Club\", all holes at 42.78 N, 84.43 W");
  const other = osmOf("same_name_timber_ridge_minocqua_wi"); const mw = await holemap(other, { lat: 45.8225, lng: -89.7449, holes: 18, name: "Timber Ridge Golf Club" });
  describe("SAME NAME, DIFFERENT COURSE: Timber Ridge Golf Club — Minocqua, Wisconsin, USA (disambiguation case)", { holes: 18, name: "Timber Ridge Golf Club" }, mw);
  ok(mw.available && mw.osmName === "Timber Ridge Golf Club" && refsOf(mw).join() === seq(18) && mw.holes.every((h) => h.tee[0] > 45), "same name (minocqua): also \"Timber Ridge Golf Club\" in OSM, 18 holes, at 45.8 N");
  ok(geoMeters(el.m.holes[0].tee, mw.holes[0].tee) > 400000 && !mw.holes.some((h) => wayIdx(el.f.ways, h) >= 0), "the two Timber Ridges are 400+ km apart and share no geometry: the name alone never identifies the course");
  // the East Lansing point never yields the Wisconsin holes, even when the provider only has Wisconsin data in range (nothing near)
  const cross = await holemap(other, { lat: 42.7797, lng: -84.4273, holes: 18, name: "Timber Ridge Golf Club" });
  // (review) asserted as what it IS, not as an either-way note: this stub hands back the Wisconsin data whatever point is
  // asked for, and the parser builds exactly those holes, with no identity and nothing saved. The point of the case:
  // only the query location (the catalog coordinate) keeps a same-name course out, never the name.
  ok(cross.available === true && cross.holes.length === 18 && cross.holes.every((h) => h.tee[0] > 45) && !cross.cid && cross.trusted !== true && cross.geoState !== "verified" && cross.geoState !== "plausible", `documented limit: the parser trusts the provider's radius (given Wisconsin data it builds Wisconsin holes), unidentified and unverified (${cross.geoState})`);
  row({ course: "Timber Ridge GC (East Lansing)", country: FIX.timber_ridge_east_lansing.country, holes: 18, config: "single 18", outcome: "18/18, numbered, contained, continuous", limits: `${el.st.missingTee.length} hole without a tee box, ${el.st.missingGreen.length} without a green outline, ${el.st.twoNode.length} two-point lines` });
  row({ course: "Timber Ridge GC (Minocqua) — same name, other course", country: "USA (Wisconsin)", holes: 18, config: "single 18", outcome: "18/18; kept as a same-name disambiguation case", limits: "not the owner's reference" });
}
// ---- G2. plain 18s on other continents
{
  const ca = await run("glen_abbey_ca", "Glen Abbey — Oakville, Ontario, Canada", { lat: 43.4527, lng: -79.7169, holes: 18, name: "Glen Abbey Golf Club" });
  clean("glen abbey", ca, 18, "Glen Abbey"); ok(ca.st.longWalks.length === 0 && ca.st.holes.find((h) => h.num === 9).linkToNextM > 250, `glen abbey: the long 9-to-10 walk (${ca.st.holes.find((h) => h.num === 9).linkToNextM} m) is within the generous limit, not a break`);
  row({ course: "Glen Abbey", country: FIX.glen_abbey_ca.country, holes: 18, config: "single 18", outcome: "18/18, numbered, contained, continuous", limits: `${ca.st.twoNode.length} two-point lines` });
  const nz = await run("paraparaumu_nz", "Paraparaumu Beach Golf Club — New Zealand", { lat: -40.8896, lng: 174.9888, holes: 18, name: "Paraparaumu Beach Golf Club" });
  clean("paraparaumu", nz, 18, "Paraparaumu Beach Golf Club");
  ok(nz.st.twoNode.length === 9 && nz.st.missingTee.length === 3 && nz.m.holes.filter((h) => h.q.t === "end").map((h) => h.ref).join() === "6,9,10", `paraparaumu: 9 two-point lines and 3 holes with no tee box (6, 9, 10) are reported per hole (${nz.st.missingTee})`);
  row({ course: "Paraparaumu Beach GC", country: FIX.paraparaumu_nz.country, holes: 18, config: "single 18 (links)", outcome: "18/18, numbered, contained, continuous", limits: "9 two-point lines (doglegs not followed); 3 holes without a tee box" });
  const za = await run("durban_cc_za", "Durban Country Club — KwaZulu-Natal, South Africa", { lat: -29.8213, lng: 31.0346, holes: 18, name: "Durban Country Club" });
  clean("durban cc", za, 18, "Durban Country Club Golf Course");
  row({ course: "Durban Country Club", country: FIX.durban_cc_za.country, holes: 18, config: "single 18, two other courses in range", outcome: "18/18; neighbours not mixed in", limits: "-" });
  // sparse neighbours: what exists is returned, nothing is padded, and a neighbour's holes are not borrowed
  const wp = await run("durban_cc_za", "Windsor Park Golf Course — Durban (sparse: 7 of 18 holes mapped)", { lat: -29.8133, lng: 31.0262, holes: 18, name: "Windsor Park Golf Course" });
  ok(wp.m.available && wp.m.osmName === "Windsor Park Golf Course" && refsOf(wp.m).join() === "1,2,9,10,11,17,18" && real(wp.f.ways, wp.m) && !wp.m.ambiguous, `windsor park: asked for 18, the 7 mapped holes are returned with their own numbers (${refsOf(wp.m).join()}) — the Mashie course inside it is NOT used to pad the count`);
  ok(!wp.st.complete && wp.st.missing.length === 11 && wp.m.struct.missing.length === 11, `windsor park: reported incomplete — ${wp.st.missing.length} numbers missing (${wp.st.missing.join(",")})`);
  const ms = await run("durban_cc_za", "Mashie Course, Windsor Park — Durban (short course, 7 of 9 mapped)", { lat: -29.8166, lng: 31.0302, holes: 9, name: "Mashie Course, Windsor Park" });
  ok(ms.m.available && ms.m.osmName === "Mashie Course, Windsor Park" && refsOf(ms.m).join() === "1,4,5,6,7,8,9" && real(ms.f.ways, ms.m) && ms.st.missing.join() === "2,3" && !ms.m.holes.some((h) => wp.m.holes.some((x) => x.tee[0] === h.tee[0] && x.tee[1] === h.tee[1])), "mashie course: 7 of 9, holes 2 and 3 reported missing; shares no hole with Windsor Park");
  row({ course: "Windsor Park GC", country: FIX.durban_cc_za.country, holes: "7 of 18", config: "sparse 18 with a short course inside its boundary", outcome: "7 holes, own numbers, reported incomplete", limits: "11 holes not in OSM" });
  row({ course: "Mashie Course, Windsor Park", country: FIX.durban_cc_za.country, holes: "7 of 9", config: "short course nested in another course", outcome: "7 holes, 2 and 3 missing", limits: "2 holes not in OSM" });
}
// ---- G3. nine-hole and par-3 / short courses
{
  const an = await run("anstruther_gb", "Anstruther Golf Club — Fife, Scotland (9 holes)", { lat: 56.2169, lng: -2.7116, holes: 9, name: "Anstruther Golf Club" });
  clean("anstruther", an, 9, "Anstruther Golf Club"); ok(!an.m.loops, "anstruther: hole names with no number (\"Rockies\", \"Magazine\") are not mistaken for nine labels");
  const an18 = await run("anstruther_gb", "Anstruther asked for as 18 holes", { lat: 56.2170, lng: -2.7116, holes: 18, name: "Anstruther Golf Club" });
  ok(an18.m.available && refsOf(an18.m).join() === seq(9), "anstruther: asked for 18, the 9 that exist are returned; none invented");
  row({ course: "Anstruther GC", country: FIX.anstruther_gb.country, holes: 9, config: "9 holes", outcome: "9/9, numbered, contained, continuous", limits: `${an.st.twoNode.length} two-point lines` });
  const gg = await run("golden_gate_park_us", "Golden Gate Park Golf Course — San Francisco, USA (municipal 9-hole par-3)", { lat: 37.7683, lng: -122.5050, holes: 9, name: "Golden Gate Park Golf Course" });
  clean("golden gate park", gg, 9, "Golden Gate Park Golf Course"); const gy = gg.m.holes.map((h) => measureHole(h).lineYds);
  ok(Math.max(...gy) < 200 && gg.m.holes.every((h) => h.par == null || h.par === 3), `golden gate park: a short course is mapped as it is (holes ${Math.min(...gy)}-${Math.max(...gy)} yds); par comes only from OSM tags when present and is never inferred from length`);
  row({ course: "Golden Gate Park GC", country: FIX.golden_gate_park_us.country, holes: 9, config: "9-hole par-3", outcome: "9/9, numbered, contained, continuous", limits: "all 9 are two-point lines" });
  const rp = await run("rancho_park_us", "Rancho Park Golf Course — Los Angeles, USA (municipal 18; boundary is a multipolygon relation)", { lat: 34.0456, lng: -118.4128, holes: 18, name: "Rancho Park Golf Course" });
  clean("rancho park", rp, 18, "Rancho Park Golf Course"); ok(rp.f.osmDoc.elements.some((e) => e.type === "relation" && e.id === 16064599 && e.tags.type === "multipolygon" && e.tags.leisure === "golf_course"), "rancho park: its boundary is relation 16064599 (type=multipolygon), handled like a closed way");
  const p3 = await run("rancho_park_us", "Rancho Park 3 Par Course — Los Angeles (9-hole par-3 beside the 18)", { lat: 34.0478, lng: -118.4129, holes: 9, name: "Rancho Park 3 Par Course" });
  clean("rancho park 3 par", p3, 9, "Rancho Park 3 Par Course"); ok(!p3.m.holes.some((h) => wayIdx(rp.f.ways, h) >= 0 && rp.m.holes.some((x) => x.tee[0] === h.tee[0])), "rancho park 3 par: shares no hole with the 18");
  const p318 = await run("rancho_park_us", "Rancho Park 3 Par Course asked for as 18 holes", { lat: 34.0479, lng: -118.4129, holes: 18, name: "Rancho Park 3 Par Course" });
  ok(p318.m.available && refsOf(p318.m).join() === seq(9) && !p318.m.ambiguous && p318.m.osmName === "Rancho Park 3 Par Course", `rancho park 3 par: asked for 18, it is NOT topped up with the neighbouring 18's back nine (${refsOf(p318.m).join()})`);
  const hc = await run("rancho_park_us", "Hillcrest Country Club — Los Angeles (sparse: 8 of 18 holes mapped)", { lat: 34.0473, lng: -118.4021, holes: 18, name: "Hillcrest Country Club" });
  ok(hc.m.available && hc.m.osmName === "Hillcrest Country Club" && refsOf(hc.m).join() === "1,2,3,9,10,16,17,18" && real(hc.f.ways, hc.m) && hc.st.missing.length === 10 && !hc.st.complete, "hillcrest: 8 mapped holes with their own numbers, 10 reported missing, nothing borrowed from Rancho Park");
  row({ course: "Rancho Park GC", country: FIX.rancho_park_us.country, holes: 18, config: "18; boundary = multipolygon relation", outcome: "18/18, numbered, contained, continuous", limits: "-" });
  row({ course: "Rancho Park 3 Par", country: FIX.rancho_park_us.country, holes: 9, config: "9-hole par-3 beside an 18", outcome: "9/9; asked as 18 still 9", limits: "all two-point lines" });
  row({ course: "Hillcrest CC", country: "USA (California)", holes: "8 of 18", config: "sparse", outcome: "8 holes, reported incomplete", limits: "10 holes not in OSM; most without tee boxes" });
}
// ---- G4. several courses on one property, one boundary each (St Andrews Links: shared double greens)
{
  const C = [["Old Course", 56.3520, -2.8140, 18], ["New Course", 56.3550, -2.8100, 18], ["Jubilee Course", 56.3600, -2.8120, 18], ["Eden Course", 56.3540, -2.8250, 18], ["Strathtyrum Course", 56.3480, -2.8300, 18], ["Balgove Course", 56.3450, -2.8330, 9]];
  const maps = [];
  for (const [name, lat, lng, n] of C) { const r = await run("st_andrews_links_gb", `St Andrews Links — ${name} (Fife, Scotland)`, { lat, lng, holes: n, name });
    ok(r.m.available && r.m._live && r.m.osmName === name && refsOf(r.m).join() === seq(n) && !r.m.ambiguous && real(r.f.ways, r.m) && r.st.complete && !r.st.continuityBreaks.length && neverVerified(r.m), `st andrews ${name}: ${n} holes 1..${n} of that course, continuous, real ways only, never verified`);
    maps.push(r); row({ course: `St Andrews — ${name}`, country: "Scotland", holes: n, config: "one of six courses on one property", outcome: `${n}/${n}, numbered, continuous`, limits: `${r.st.outside.length ? `hole ${r.st.outside.join(",")} drawn partly outside its boundary; ` : ""}${r.st.twoNode.length} two-point lines` }); }
  const all = maps.flatMap((r) => r.m.holes.map((h) => wayIdx(r.f.ways, h))); ok(all.length === 99 && new Set(all).size === 99 && FIX.st_andrews_links_gb.ways.length === 99, "st andrews: the six maps use all 99 hole ways exactly once — no hole belongs to two courses");
  const old = maps[0].m; const greens = old.holes.filter((h) => h.green).map((h) => JSON.stringify(h.green[0])); const shared = greens.length - new Set(greens).size;
  console.log(`     Old Course: ${shared} holes share a green outline with another hole (double greens)`);
  ok(shared >= 4 && maps[0].st.complete, `st andrews old course: shared double greens (${shared} holes on a shared outline) do not break numbering or continuity`);
  const bal18 = await run("st_andrews_links_gb", "Balgove Course asked for as 18 holes", { lat: 56.3451, lng: -2.8330, holes: 18, name: "Balgove Course" });
  ok(refsOf(bal18.m).join() === seq(9) && bal18.m.osmName === "Balgove Course", "st andrews balgove: asked for 18, the neighbouring Strathtyrum holes are not pulled in");
}
// ---- G5. two courses inside ONE boundary, told apart by name tags (Ballybunion, Kasumigaseki, Golf National)
{
  const Q = (name, d = 0) => ({ lat: 52.4961 + d, lng: -9.6787, holes: 18, name });
  const o = await run("ballybunion_ie", "Ballybunion Golf Club — Old Course (County Kerry, Ireland)", Q("Ballybunion Golf Club — Old Course")), c = await run("ballybunion_ie", "Ballybunion Golf Club — Cashen Course", Q("Ballybunion Golf Club — Cashen Course", 0.0001)), n = await run("ballybunion_ie", "Ballybunion Golf Club (no course named)", Q("Ballybunion Golf Club", 0.0002));
  for (const [id, r, key] of [["old", o, "oldcourse"], ["cashen", c, "cashen"]]) ok(r.m.available && refsOf(r.m).join() === seq(18) && !r.m.ambiguous && r.m.loop.join() === key && r.m.loopBy === "name" && real(r.f.ways, r.m) && r.st.complete && !r.st.continuityBreaks.length && r.m.guidanceWhy === "unvalidated" /* WCA: no scorecard judged it, so it is neither ambiguous nor a mismatch, and it gives no distances until validated */, `ballybunion ${id}: the named course's 18 holes, complete and continuous (loop ${r.m.loop})`);
  ok(!o.m.holes.some((h) => c.m.holes.some((x) => x.tee[0] === h.tee[0] && x.tee[1] === h.tee[1])), "ballybunion: Old and Cashen share no hole");
  ok(o.m.holes.every((h) => /^Old Course/.test(o.f.ways[wayIdx(o.f.ways, h)].tags.name || "")), "ballybunion old: every hole is an OSM way named \"Old Course n\"");
  const c10 = c.m.holes.find((h) => h.ref === 10), w10 = c.f.ways[wayIdx(c.f.ways, c10)], c11 = c.m.holes.find((h) => h.ref === 11), w11 = c.f.ways[wayIdx(c.f.ways, c11)];
  ok(w10.tags.ref === "4" && w10.tags.name === "Cashen 10" && (c.m.loopNotes || []).some((x) => /named hole 10/.test(x)), "ballybunion cashen: the way tagged ref 4 but named \"Cashen 10\" is hole 10 (10 was otherwise missing) and the repair is noted");
  ok(w11.tags.ref === "11" && !w11.tags.name && (c.m.loopNotes || []).some((x) => /hole 11 carries no loop label/.test(x)), "ballybunion cashen: the unnamed way ref 11 joins Cashen — the only loop lacking 11 — and that is noted");
  ok(n.m.available && n.m.ambiguous && /nothing says which/.test(n.m.ambiguous.why) && n.m.guidance === "withheld" && n.m.geoState === "conflicting" && n.m.loops.length === 2, "ballybunion with no course named: ambiguous, guidance withheld, both loops listed — never a blend offered as a course");
  ok(n.st.continuityBreaks.length >= 2, `  (the first-of-each-number build it withholds really is a blend: routing breaks after ${n.st.continuityBreaks.join(", ")})`);
  row({ course: "Ballybunion — Old / Cashen", country: FIX.ballybunion_ie.country, holes: "36", config: "two 18s in one multipolygon boundary, told apart by name tags", outcome: "each 18/18 by course name; no name = ambiguous, withheld", limits: "one ref repaired from the hole's name, one unnamed hole placed by elimination (both noted)" });
}
{
  const Q = (name, d = 0) => ({ lat: 35.9006 + d, lng: 139.4064, holes: 18, name });
  const e = await run("kasumigaseki_jp", "霞ヶ関カンツリー倶楽部 (Kasumigaseki CC, Japan) — East Course", Q("霞ヶ関カンツリー倶楽部 East Course")), w = await run("kasumigaseki_jp", "霞ヶ関カンツリー倶楽部 — 西コース (West, named in Japanese)", Q("霞ヶ関カンツリー倶楽部 西コース", 0.0001)), n = await run("kasumigaseki_jp", "霞ヶ関カンツリー倶楽部 (no course named)", Q("霞ヶ関カンツリー倶楽部", 0.0002));
  ok(e.m.osmName === "霞ヶ関カンツリー倶楽部" && e.m.loop.join() === "east" && refsOf(e.m).join() === seq(18) && real(e.f.ways, e.m) && e.st.complete && !e.st.continuityBreaks.length && !e.m.ambiguous, "kasumigaseki east: 18 holes of the East course under a non-Latin course name");
  const e2 = e.f.ways[wayIdx(e.f.ways, e.m.holes.find((h) => h.ref === 2))]; ok(e2.tags.ref === undefined && e2.tags.name === "East Hole 2", "kasumigaseki east: hole 2 has no ref tag; its number comes from its name \"East Hole 2\"");
  ok(w.m.loop && w.m.loop.join() === "west" && w.m.loopBy === "name" && refsOf(w.m).join() === seq(18) && !w.m.ambiguous && w.st.complete && !w.st.continuityBreaks.length && !w.m.holes.some((h) => e.m.holes.some((x) => x.tee[0] === h.tee[0])), "kasumigaseki west: \"西コース\" names the West loop (compass word), disjoint from East");
  ok(n.m.ambiguous && n.m.guidance === "withheld" && n.m.loops.length === 2, "kasumigaseki with no course named: ambiguous, withheld");
  const tk = await run("kasumigaseki_jp", "東京ゴルフ倶楽部 (Tokyo GC — the neighbouring club; boundary mapped, no holes)", { lat: 35.8940, lng: 139.4077, holes: 18, name: "東京ゴルフ倶楽部" });
  ok(!tk.m.available && tk.m.detail === "no-holes-mapped" && tk.m.osmName === "東京ゴルフ倶楽部", `tokyo gc: a mapped boundary with no hole ways is "no holes mapped" — the neighbour's 36 holes are not offered (${tk.m.detail})`);
  row({ course: "霞ヶ関カンツリー倶楽部 (Kasumigaseki) East / West", country: FIX.kasumigaseki_jp.country, holes: 36, config: "36 holes in one boundary; non-Latin course name; loops in name tags", outcome: "each 18/18 by course word (East, 西コース); none named = ambiguous", limits: "a nine named only in kana/kanji other than a compass word would not match" });
  row({ course: "東京ゴルフ倶楽部 (Tokyo GC)", country: FIX.kasumigaseki_jp.country, holes: 0, config: "boundary only, next to a mapped club", outcome: "unavailable: no holes mapped", limits: "no hole ways in OSM" });
}
{
  const Q = (name, n, d = 0) => ({ lat: 48.7506 + d, lng: 2.0868, holes: n, name });
  const al = await run("golf_national_fr", "Le Golf National — L'Albatros (Guyancourt, France)", Q("Le Golf National — L'Albatros", 18)), ai = await run("golf_national_fr", "Le Golf National — L'Aigle", Q("Le Golf National — L'Aigle", 18, 0.0001)), oi = await run("golf_national_fr", "Le Golf National — L'Oiselet (9-hole short course, 4 holes mapped)", Q("Le Golf National — L'Oiselet", 9, 0.0002));
  for (const [id, r, key] of [["albatros", al, "lalbatros"], ["aigle", ai, "laigle"]]) ok(r.m.loop.join() === key && refsOf(r.m).join() === seq(18) && real(r.f.ways, r.m) && r.st.complete && !r.st.continuityBreaks.length && !r.m.ambiguous, `golf national ${id}: 18 holes from name tags "… - Trou n°N" (loop ${key})`);
  ok(oi.m.loop.join() === "loiselet" && refsOf(oi.m).join() === "5,6,7,8" && oi.st.missing.join() === "1,2,3,4,9" && real(oi.f.ways, oi.m), "golf national oiselet: only 4 of 9 holes are mapped; they are returned as 5-8 and 1-4, 9 are reported missing");
  const allIx = [al, ai, oi].flatMap((r) => r.m.holes.map((h) => wayIdx(r.f.ways, h))); ok(new Set(allIx).size === 40 && allIx.length === 40, "golf national: the three courses use all 40 hole ways once each");
  row({ course: "Le Golf National — Albatros / Aigle / Oiselet", country: FIX.golf_national_fr.country, holes: "40 (18+18+4 of 9)", config: "three courses in one boundary, French name tags", outcome: "18/18, 18/18, 4 of 9 by course name", limits: "Oiselet: 5 holes not in OSM; its hole 7 is drawn 536 yds long in OSM (reported as mapped, not corrected)" });
}
// ---- G6. suffix refs + a boundary relation with several outers (Royal Melbourne) and neighbouring clubs
{
  const Q = (name, d = 0) => ({ lat: -37.9718 + d, lng: 145.0324, holes: 18, name });
  const w = await run("royal_melbourne_au", "Royal Melbourne Golf Club — West Course (Victoria, Australia)", Q("Royal Melbourne Golf Club — West Course")), e = await run("royal_melbourne_au", "Royal Melbourne Golf Club — East Course", Q("Royal Melbourne Golf Club (East)", 0.0001)), n = await run("royal_melbourne_au", "Royal Melbourne Golf Club (no course named)", Q("Royal Melbourne Golf Club", 0.0002));
  for (const [id, r, sfx] of [["west", w, "W"], ["east", e, "E"]]) ok(r.m.loop.join() === sfx.toLowerCase() && r.m.loopBy === "name" && refsOf(r.m).join() === seq(18) && real(r.f.ways, r.m) && r.m.holes.every((h) => new RegExp(`^\\d+${sfx}$`).test(r.f.ways[wayIdx(r.f.ways, h)].tags.ref)) && r.st.complete && !r.st.continuityBreaks.length && !r.m.ambiguous, `royal melbourne ${id}: the 18 ways tagged n${sfx}, numbered 1..18, continuous`);
  const rel = w.f.osmDoc.elements.find((x) => x.type === "relation" && x.id === 4180358); const dupWay = w.f.osmDoc.elements.find((x) => x.type === "way" && x.id === 28738733);
  ok(rel.members.filter((m) => m.role === "outer").length === 4 && dupWay && dupWay.tags.leisure === "golf_course" && w.m.holes.filter((h) => [13, 14, 15, 16].includes(h.ref)).every((h) => h.q.in === 1), "royal melbourne west: holes 13W-16W lie in an outer ring that is ALSO tagged as a course on its own way; it is the same course, so West is complete (it was 14 of 18 before that rule)");
  ok(n.m.ambiguous && n.m.guidance === "withheld" && n.m.loops.map((l) => l.key).sort().join() === "e,w", "royal melbourne with no course named: ambiguous, withheld, loops W and E listed");
  const v = await run("royal_melbourne_au", "Victoria Golf Club — the neighbouring club", { lat: -37.9684, lng: 145.0434, holes: 18, name: "Victoria Golf Club" });
  clean("victoria gc", v, 18, "Victoria Golf Club");
  const ch = await run("royal_melbourne_au", "Cheltenham Golf Club — neighbouring 9-hole club (sparse: 6 holes mapped)", { lat: -37.9676, lng: 145.0489, holes: 9, name: "Cheltenham Golf Club" });
  ok(ch.m.osmName === "Cheltenham Golf Club" && refsOf(ch.m).join() === "1,2,3,7,8,9" && ch.st.missing.join() === "4,5,6" && real(ch.f.ways, ch.m), "cheltenham: 6 of 9 mapped, 4-6 reported missing");
  row({ course: "Royal Melbourne — West / East", country: FIX.royal_melbourne_au.country, holes: 36, config: "36 holes, refs 1W-18W / 1E-18E; boundary relation with 4 outer rings", outcome: "each 18/18 by course name; none named = ambiguous", limits: "18 further hole ways lie outside every boundary in OSM and belong to no course here" });
  row({ course: "Victoria GC / Cheltenham GC (neighbours)", country: FIX.royal_melbourne_au.country, holes: "18 / 6 of 9", config: "adjacent clubs in the same extract", outcome: "18/18; 6 holes reported incomplete", limits: "Cheltenham: 3 holes not in OSM" });
}
// ---- G7. 27 holes with NAMED nines (Kennemer) and with UNNAMED nines (Eichenried)
{
  const Q = (layout, n, d = 0) => ({ lat: 52.3729 + d, lng: 4.5575, holes: n, name: "Kennemer Golf & Country Club", layout });
  const all = await run("kennemer_nl", "Kennemer Golf & Country Club — Zandvoort, Netherlands (27 holes, no nines named)", Q(null, 27));
  ok(all.m.available && all.m.ambiguous && all.m.guidance === "withheld" && all.m.loops.map((l) => `${l.key}:${l.nums[0]}-${l.nums[l.nums.length - 1]}`).join() === "vanhengel:1-9,pennink:1-9,colt:10-18", `kennemer: three named nines are found (${all.m.loops.map((l) => l.label).join(", ")}); with no nines named the result is ambiguous and withheld`);
  const vp = await run("kennemer_nl", "Kennemer — Van Hengel + Pennink", Q("n:vanhengel+pennink", 18, 0.0001)), pc = await run("kennemer_nl", "Kennemer — Pennink + Colt", Q("n:pennink+colt", 18, 0.0002)), cv = await run("kennemer_nl", "Kennemer — Colt + Van Hengel", Q("n:colt+vanhengel", 18, 0.0003)), p9 = await run("kennemer_nl", "Kennemer — Pennink nine only", Q("n:pennink", 9, 0.0004));
  const nameOf = (r, h) => { const t = r.f.ways[wayIdx(r.f.ways, h)].tags; return (t.name || t.ref).replace(/\s*\d+$/, ""); };
  for (const [id, r, a, b] of [["van hengel + pennink", vp, "VAN HENGEL", "PENNINK"], ["pennink + colt", pc, "PENNINK", "COLT"], ["colt + van hengel", cv, "COLT", "VAN HENGEL"]])
    ok(r.m.loopBy === "layout" && refsOf(r.m).join() === seq(18) && !r.m.ambiguous && real(r.f.ways, r.m) && r.m.holes.slice(0, 9).every((h) => nameOf(r, h) === a) && r.m.holes.slice(9).every((h) => nameOf(r, h) === b) && r.st.complete && !r.st.continuityBreaks.length, `kennemer ${id}: holes 1-9 are the ${a} nine, 10-18 the ${b} nine, in play order, continuous through the turn`);
  ok(pc.m.holes[0].line.join() === vp.m.holes[9].line.join() && cv.m.holes[0].line.join() === pc.m.holes[9].line.join(), "kennemer: the same physical nine is holes 10-18 in one layout and 1-9 in another (Colt, tagged 10-18 in OSM, plays as 1-9 when it comes first)");
  ok(p9.m.loop.join() === "pennink" && refsOf(p9.m).join() === seq(9) && p9.m.holes.every((h) => nameOf(p9, h) === "PENNINK"), "kennemer: one nine can be asked for on its own");
  row({ course: "Kennemer G&CC", country: FIX.kennemer_nl.country, holes: 27, config: "27 holes, three NAMED nines (name tags / ref prefix)", outcome: "any nine or ordered pair of nines selected by layout; no layout = ambiguous, withheld", limits: "layout nine names must match OSM's (van hengel / pennink / colt); A/B/C would need an admin to map them" });
  const ei = await run("eichenried_de", "Golfclub München Eichenried — Bavaria, Germany (27 holes, three nines each numbered 1-9, NO label)", { lat: 48.2702, lng: 11.7690, holes: 27, name: "Golfclub München Eichenried" });
  ok(ei.m.available && ei.m.ambiguous && /cannot be told apart/.test(ei.m.ambiguous.why) && ei.m.guidance === "withheld" && ei.m.geoState === "conflicting" && FIX.eichenried_de.ways.length === 27, "eichenried: 27 hole ways, three unlabelled nines; routing is NOT clear at every step, so the loops are reported as undetermined and the build is withheld (honest failure: not solved)");
  const o9 = await run("eichenried_de", "Open 9 Golf Eichenried — separate 9-hole boundary with no hole ways", { lat: 48.2687, lng: 11.7546, holes: 9, name: "Open 9 Golf Eichenried" });
  ok(!o9.m.available && o9.m.detail === "no-holes-mapped", "eichenried open 9: no holes mapped — the main club's holes are not offered for it");
  row({ course: "GC München Eichenried", country: FIX.eichenried_de.country, holes: 27, config: "27 holes, three UNNAMED nines numbered 1-9", outcome: "AMBIGUOUS (withheld): loops not separable", limits: "NOT SOLVED: two of the nines run side by side and green-to-tee distances do not separate them at holes 4-5 and 6-7; needs a card or an administrator" });
  row({ course: "Open 9 Golf Eichenried", country: FIX.eichenried_de.country, holes: 0, config: "boundary only", outcome: "unavailable: no holes mapped", limits: "no hole ways in OSM" });
}
// ---- G8. sparse / incomplete data
{
  const ep = await run("el_prat_es", "Real Club de Golf El Prat — Terrassa, Spain (45-hole club; none of its holes are in OSM)", { lat: 41.5687, lng: 2.0585, holes: 18, name: "Real Club de Golf El Prat" });
  ok(!ep.m.available && ep.m.detail === "no-holes-mapped" && ep.m.osmName === "Real Club de Golf el Prat", "el prat: the club's boundary is mapped but no holes: unavailable, \"no holes mapped\" — the pitch-and-putt next door is not shown as El Prat");
  const pp = await run("el_prat_es", "Vallès Pitch & Putt — the 9 short holes that ARE mapped (boundary: two unclosed member ways)", { lat: 41.5561, lng: 2.0636, holes: 9, name: "Vallès Pitch & Putt" });
  ok(pp.m.available && pp.m.osmName === "Vallès Pitch & Putt & Driving Range" && refsOf(pp.m).join() === seq(9) && real(pp.f.ways, pp.m) && pp.m.counts.stitchedBoundaries >= 1 && pp.st.contained === 9 && pp.st.missingTee.length === 9, "vallès pitch & putt: its boundary is a relation whose outer ring is two open ways — stitched — and the 9 holes inside belong to it (no tee boxes mapped: reported)");
  const rel = pp.f.osmDoc.elements.find((x) => x.type === "relation" && x.id === 18016683); ok(rel.members.length === 2 && rel.members.every((m) => { const g = m.geometry; return !(g[0].lat === g[g.length - 1].lat && g[0].lon === g[g.length - 1].lon); }), "  (fixture fact: both members of relation 18016683 are unclosed ways — neither is a ring on its own)");
  row({ course: "Real Club de Golf El Prat", country: FIX.el_prat_es.country, holes: 0, config: "boundary relation (4 outer members), 45-hole club", outcome: "unavailable: no holes mapped", limits: "no hole ways in OSM for the club's courses" });
  row({ course: "Vallès Pitch & Putt", country: FIX.el_prat_es.country, holes: 9, config: "pitch-and-putt; boundary = relation with a split outer ring", outcome: "9/9 after stitching the ring", limits: "no tee boxes or fairways mapped; 53-107 yd holes" });
  const ke = await run("royal_nairobi_ke", "Royal Nairobi Golf Club — Kenya (sparse: 16 hole ways, none numbered)", { lat: -1.3054, lng: 36.7956, holes: 18, name: "Royal Nairobi Golf Club" });
  ok(ke.m.available && ke.m.holes.length === 16 && ke.m.holes.every((h) => h.ref == null) && real(ke.f.ways, ke.m) && ke.st.unnumbered === 16 && !ke.st.complete && ke.m.struct.complete === false && neverVerified(ke.m), "royal nairobi: 16 unnumbered holes are returned unnumbered — no number is invented, 16 is not padded to 18, and the structure says incomplete");
  row({ course: "Royal Nairobi GC", country: FIX.royal_nairobi_ke.country, holes: "16 of 18", config: "sparse: no hole numbers", outcome: "16 unnumbered holes, reported incomplete", limits: "numbers would need an authoritative card or an administrator; 2 holes not in OSM" });
}

// =================================================================== H. catalog flows through the worker
console.log("\n== H. through the catalog (identity, layouts, loop chosen by card, units) — SYNTHETIC cards where a card is needed");
{ // H1. a 27-hole catalog course: the layout's nine names select OSM loops. INTEGRATION (round 3): a selection of nines
  // has no hole-by-hole validation against an authoritative scorecard yet, so (shared-map rule 2: only a positively
  // validated map is shared) it is served for that answer as "unchecked" and is NOT banked under cid:<id>/n:a+b.
  const nine = (n, off) => Array.from({ length: 9 }, (_, i) => ({ num: off + i + 1, par: 4, si: i + 1, yards: 0, nine: n }));
  const rec = await up({ name: "Kennemer Golf & Country Club", where: "Zandvoort, NL", lat: 52.3737, lng: 4.5575, holes: [...nine("Van Hengel", 0), ...nine("Pennink", 9), ...nine("Colt", 18)], source: "provider", coordSrc: "provider" });
  const osm = FIX.kennemer_nl.osmDoc; const q = (layout) => holemap(osm, { lat: 52.3737, lng: 4.5575, holes: 18, name: "Kennemer Golf & Country Club", cid: rec.id, layout });
  const a = await q("n:pennink+colt");
  ok(a.available && a._live && a.cid === rec.id && a.layout === "n:pennink+colt" && a.loopBy === "layout" && refsOf(a).join() === seq(18) && !a.ambiguous && a.guidanceWhy === "unvalidated" /* WCA: no scorecard judged it, so it is neither ambiguous nor a mismatch, and it gives no distances until validated */, `H1: catalog course + layout n:pennink+colt -> the Pennink and Colt loops as holes 1-18 (cid ${a.cid}, layout ${a.layout})`);
  const sv = await saved(`cid:${rec.id}/n:pennink+colt`), svWhole = await saved(`cid:${rec.id}`);
  ok(!sv.found && !svWhole.found && a.geoState === "unchecked" && !a.assoc && !a.validation && !a.trusted, "H1: the composed map is served unchecked for this answer and is banked nowhere (not under cid:<id>/n:pennink+colt, not under the bare course id) until nines are validated");
  const a2 = await q("n:pennink+colt"); ok(a2.available && a2.holes.length === 18 && a2.holes[0].line.join() === a.holes[0].line.join() && a2.loopBy === "layout" && a2.geoState === "unchecked" && !(await saved(`cid:${rec.id}/n:pennink+colt`)).found, "H1: asked again, the same loops are selected again and it is still not banked");
  const b = await q("n:vanhengel+pennink"); ok(b._live && b.holes[9].line.join() === a.holes[0].line.join() && b.holes[0].line.join() !== a.holes[0].line.join(), "H1: another pair of nines is a different map under a different key (Pennink is 10-18 here)");
  const none = await q(null); console.log(`   no layout: available ${none.available}, reason ${none.reason}, holes ${none.holes?.length}, ambiguous ${!!none.ambiguous}, guidance ${none.guidance}`);
  ok(none.available === true && !!none.ambiguous && none.guidance === "withheld" && none.trusted !== true && !(await saved(`cid:${rec.id}`)).found, "H1: a three-nine catalog course asked for with no layout is never given one nine's map as \"the course\"");
  // catalog nines whose names OSM does not use: nothing is guessed
  const rec2 = await up({ name: "Kennemer Twenty Seven", where: "Zandvoort, NL", lat: 52.3725, lng: 4.5575, holes: [...nine("Red", 0), ...nine("White", 9), ...nine("Blue", 18)], source: "provider", coordSrc: "provider" });
  const c = await holemap(osm, { lat: 52.3725, lng: 4.5575, holes: 18, name: "Kennemer Twenty Seven", cid: rec2.id, layout: "n:red+white" });
  ok(c.available && c.ambiguous && /do not name loops/.test(c.ambiguous.why) && c.guidance === "withheld" && c.loops.length === 3, "H1: catalog nines \"Red / White\" name no OSM loop: ambiguous, withheld, with the three OSM loops listed for an administrator to map");
  ok(!(await saved(`cid:${rec2.id}/n:red+white`)).found, "H1: an ambiguous build is not banked");
}
{ // H2. two 18s in one boundary with NO labels (Grand Geneva): routing separates them; a card says which is which
  const osm = osmOf("grand_geneva_36"), ways = waysOf(osm); const g1 = ways.slice(0, 18), g2 = ways.slice(18);
  const synth = (ws) => { const hs = asHoles(ws); const L = hs.map((h) => measureHole(h).lineYds); const par = (n) => Number(ws.find((w) => Number(w.tags.ref) === n).tags.par); // par = the OSM tag (SYNTHETIC card)
    return synthTees(L, null).map((t) => ({ ...t, holes: t.holes.map((h) => ({ ...h, par: par(h.num), si: h.num })) })); };
  const tA = synth(g1), tB = synth(g2);
  const A = await up({ name: "SYNTHETIC Card Course A", where: "Lake Geneva, WI", holes: tA[0].holes, tees: tA, defaultTee: tA[0].name, source: "provider", coordSrc: "provider", lat: 42.6092, lng: -88.3940 });
  const B = await up({ name: "SYNTHETIC Card Course B", where: "Lake Geneva, WI", holes: tB[0].holes, tees: tB, defaultTee: tB[0].name, source: "provider", coordSrc: "provider", lat: 42.6093, lng: -88.3940 });
  const mA = await holemap(osm, { lat: 42.6092, lng: -88.3940, holes: 18, name: "SYNTHETIC Card Course A", cid: A.id }), mB = await holemap(osm, { lat: 42.6093, lng: -88.3940, holes: 18, name: "SYNTHETIC Card Course B", cid: B.id });
  const ixA = mA.holes.map((h) => wayIdx(ways, h)), ixB = mB.holes.map((h) => wayIdx(ways, h));
  console.log(`   Grand Geneva (two unlabelled 18s, one boundary): loops ${(mA.loops || []).map((l) => `${l.label} ${l.holes}h`).join("; ")}`);
  ok(mA.loops && mA.loops.length === 2 && mA.loops.every((l) => l.source === "routing" && l.holes === 18 && !l.missing.length && !l.dup.length), "H2: the two unlabelled 18s are separated by routing into two complete loops");
  ok(mA.loopBy === "card" && !mA.ambiguous && ixA.every((i) => i >= 0 && i < 18) && mA.assoc.status === "ok" && mA.guidance !== "withheld", `H2: with SYNTHETIC card A in the catalog the first 18 is chosen by the card (${mA.loopBy}; assoc ${mA.assoc?.status})`);
  ok(mB.loopBy === "card" && !mB.ambiguous && ixB.every((i) => i >= 18) && mB.assoc.status === "ok", "H2: ... and card B gets the other 18");
  ok(!ixA.some((i) => ixB.includes(i)), "H2: the two catalog courses never receive the same holes");
  const nA = await holemap(osm, { lat: 42.6095, lng: -88.3940, holes: 18, name: "Grand Geneva Resort — The Brute" }), nB = await holemap(osm, { lat: 42.6096, lng: -88.3940, holes: 18, name: "Grand Geneva Resort — The Highlands" });
  ok(nA.ambiguous && nB.ambiguous && nA.guidance === "withheld" && nB.guidance === "withheld" && nA.geoState === "conflicting" && nA.loops.length === 2, "H2: with only names OSM does not carry (\"The Brute\", \"The Highlands\") both stay ambiguous and withheld — neither name is shown holes as its own");
}
{ // H3. a metric SYNTHETIC card through the catalog, and a wrong association judged per tee
  const osm = FIX.paraparaumu_nz.osmDoc; const hs = asHoles(FIX.paraparaumu_nz.ways); const L = hs.map((h) => measureHole(h).lineYds);
  const parTag = (n) => Number(FIX.paraparaumu_nz.ways.find((w) => Number(w.tags.ref) === n).tags.par); // the catalog requires a par: the OSM par TAG is used (SYNTHETIC card; par is never derived from length)
  const tees = synthTees(L, "undeclared-m").map((t) => ({ ...t, holes: t.holes.map((h) => ({ ...h, par: parTag(h.num), si: h.num })) }));
  const rec = await up({ name: "SYNTHETIC Metric Card Links", where: "Paraparaumu, NZ", holes: tees[0].holes, tees, defaultTee: tees[0].name, source: "provider", coordSrc: "provider", lat: -40.8897, lng: 174.9888 });
  const m = await holemap(osm, { lat: -40.8897, lng: 174.9888, holes: 18, name: "SYNTHETIC Metric Card Links", cid: rec.id });
  console.log(`   SYNTHETIC metric card (metres, unit not declared) through the catalog: assoc ${m.assoc?.status}, unit ${m.assoc?.unit}/${m.assoc?.unitSource}, tee off ${m.assoc?.teeOff}/${m.assoc?.teeN}`);
  ok(m.available && m.assoc && m.assoc.status === "ok" && m.guidance !== "withheld" && m.assoc.unit === "m" && m.assoc.unitSource === "inferred" && m.assoc.teeOff === 0 && m.assoc.issues.some((i) => /metres \(inferred/.test(i)), "H3: the response says the card was read as metres and that this was INFERRED");
  // the same card with the unit DECLARED on each tee ("unit": "m"), as a provider or an administrator would record it
  const teesD = tees.map((t) => ({ ...t, unit: "m" }));
  const recD = await up({ name: "SYNTHETIC Metric Card Links Declared", where: "Paraparaumu, NZ", holes: teesD[0].holes, tees: teesD, defaultTee: teesD[0].name, source: "provider", coordSrc: "provider", lat: -40.8899, lng: 174.9888 });
  const mD = await holemap(osm, { lat: -40.8899, lng: 174.9888, holes: 18, name: "SYNTHETIC Metric Card Links Declared", cid: recD.id });
  console.log(`   ... with "unit": "m" declared on each tee: assoc ${mD.assoc?.status}, unit ${mD.assoc?.unit}/${mD.assoc?.unitSource}`);
  ok(mD.assoc && mD.assoc.status === "ok" && mD.assoc.unit === "m" && mD.assoc.unitSource === "declared" && !mD.assoc.issues.some((i) => /inferred/.test(i)), "H3: a unit declared on the catalog record's tees survives storage and is reported as declared (no inference)");
  // the weakest Legend pair through the worker: Bergamont's OFFICIAL card placed on Bristlecone's ground
  const bg = LEG[3], bc = osmOf("legend_bristlecone"); const tt = bg.tees.map((t) => ({ name: t.name, holes: t.holes.map((h, i) => ({ ...h, si: bg.card.si[i] })) }));
  const wr = await up({ name: "P12R3 Control Course", where: "Hartland, WI", holes: tt[1].holes, tees: tt, defaultTee: tt[1].name, source: "provider", coordSrc: "provider", lat: 43.1144, lng: -88.3225 });
  const wm = await holemap(bc, { lat: 43.1144, lng: -88.3225, holes: 18, name: "P12R3 Control Course", cid: wr.id });
  console.log(`   weakest pair through the worker (Bergamont OFFICIAL card on Bristlecone ground): available ${!!wm.available}, assoc ${wm.assoc?.status} (${wm.assoc?.fails} range fails, ${wm.assoc?.teeOff}/${wm.assoc?.teeN} off the best tee), guidance ${wm.guidance ?? "shown"}`);
  ok(wm.available === true && wm.guidance === "withheld" && wm.assoc.status === "mismatch" && wm.assoc.teeOff >= 8 && wm.trusted !== true, "H3: the weakest wrong-course pair is answered WITH the mismatch verdict and its guidance withheld, most holes off every tee (it stood on 2 of 18 before)");
  ok(!(await saved(`cid:${wr.id}`)).found, "H3: the mismatching geometry was not banked for that course");
}
{ // H4. admin: the loops of an ambiguous ground are offered one by one
  const osm = FIX.kennemer_nl.osmDoc; CUR = osm; const nine = (n, off) => Array.from({ length: 9 }, (_, i) => ({ num: off + i + 1, par: 4, si: i + 1, yards: 0, nine: n }));
  const rec = await up({ name: "Kennemer Admin Case", where: "Zandvoort, NL", lat: 52.3733, lng: 4.5575, holes: [...nine("A", 0), ...nine("B", 9), ...nine("C", 18)], source: "provider", coordSrc: "provider" });
  const d = await get(`/api/admin/courses/osmcourses?id=${rec.id}`, { "x-admin-key": "K" }); const cs = d.courses || [];
  ok(d.ok && cs.some((c) => !c.loop && c.ambiguous) && ["vanhengel", "pennink", "colt"].every((k) => cs.some((c) => c.loop === k && c.holes === 9 && !c.ambiguous && c.sig && c.struct && c.struct.dup.length === 0)), `H4: the admin list offers the whole (ambiguous) ground and each of its three loops separately (${cs.map((c) => c.loop || "all").join(", ")})`);
  const nonAdmin = await get(`/api/admin/courses/osmcourses?id=${rec.id}`); ok(nonAdmin._status === 401 || nonAdmin._status === 403 || nonAdmin.ok !== true, "H4: the list is an admin route");
}

// =================================================================== I. independent review: engine fixes
console.log("\n== I. review fixes: hole number from a name, one-letter loops, consecutive nines, unit inference, forward tees, rescued holes");
{ // I1. the hole number is the number the hole word marks, never a par / handicap / yardage after it
  const T = [
    [{ name: "Hole 7 Par 3" }, 7, null], [{ name: "Hole 7 (Par 4)" }, 7, null], [{ name: "Hole 12 HCP 4" }, 12, null], [{ name: "Hole 3 (Men 320m / Ladies 280m)" }, 3, null], [{ name: "Hoyo 3 Par 5" }, 3, null],
    [{ name: "East 3 Par 4" }, 3, "east"], [{ name: "Hole 18, Hcp 2" }, 18, null], [{ name: "Hole 3 White 150" }, 3, null], [{ ref: "3", name: "1st Hole" }, 3, null], [{ name: "第4洞" }, 4, null], [{ name: "3番ホール" }, 3, null], [{ name: "4번 홀" }, 4, null],
    // words in a hole's own name are not a loop label
    [{ ref: "5", name: "Hole 5 - Burn" }, 5, null], [{ ref: "4", name: "Agujero 4" }, 4, null], [{ ref: "4", name: "Dołek 4" }, 4, null], [{ ref: "4", name: "Hola 4" }, 4, null], [{ ref: "4", name: "Fairway 4" }, 4, null],
    // ... while real loop labels keep working
    [{ ref: "M1" }, 1, "m"], [{ ref: "1M" }, 1, "m"], [{ ref: "Red 7" }, 7, "red"], [{ ref: "7e" }, 7, "e"],
  ];
  for (const [tags, num, group] of T) { const r = parseHoleRef(tags); ok(r.num === num && r.group === group, `I1: parseHoleRef(${JSON.stringify(tags)}) -> ${num}/${group} (got ${r.num}/${r.group})`); }
  const L = ring(0, 0, 700, 18); const pars = [4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 4, 3, 5, 4, 4, 3, 4, 5];
  const d1 = { elements: [...L.map((h, k) => holeWay(h, { name: `Hole ${k + 1} Par ${pars[k]}` }))] };
  const m1 = await holemap(d1, { lat: P(0, 0)[0] + 0.3, lng: P(0, 0)[1], holes: 18, name: "Synthetic Named Par Golf Club" });
  const m1b = await holemap({ elements: d1.elements.map((e) => ({ ...e })) }, { lat: P(0, 0)[0], lng: P(0, 0)[1] + 0.0004, holes: 18, name: "Synthetic Named Par Golf Club" });
  void m1;
  ok(m1b.available && refsOf(m1b).join() === seq(18) && !m1b.ambiguous && m1b.holes.every((h, k) => geoMeters(h.tee, L[k].tee) < 2), `I1: 18 ways named "Hole N Par P" with no ref are holes 1-18 in order, not numbered by their par (${refsOf(m1b).join()})`);
  // I2. each hole's own name ("4 - Tea Olive") is not a loop: no junk loops, no ambiguity
  const names = ["Tea Olive", "Pink Dogwood", "Flowering Peach", "Flowering Crab Apple", "Magnolia", "Juniper", "Pampas", "Yellow Jasmine", "Carolina Cherry", "Camellia", "White Dogwood", "Golden Bell", "Azalea", "Chinese Fir", "Firethorn", "Redbud", "Nandina", "Holly"];
  const d2 = { elements: [...L.map((h, k) => holeWay(h, { ref: String(k + 1), name: `${k + 1} - ${names[k]}` }))] };
  const m2 = await holemap(d2, { lat: P(0, 0)[0], lng: P(0, 0)[1] + 0.0008, holes: 18, name: "Synthetic Named Holes Golf Club" });
  ok(m2.available && refsOf(m2).join() === seq(18) && !m2.ambiguous && !(m2.loops && m2.loops.length > 1) && m2.guidanceWhy === "unvalidated" /* WCA: no scorecard judged it, so it is neither ambiguous nor a mismatch, and it gives no distances until validated */, `I2: holes that each carry their own name are one course of 18, not eighteen "loops" (loops ${JSON.stringify((m2.loops || []).map((l) => l.key || l))})`);
}
{ // I3. a one-letter loop is named by a compass word, never by the initial of some other word in the course's name
  ok(!groupMatchesName({ key: "e", label: "e" }, "Elkhorn") && !groupMatchesName({ key: "e", label: "e" }, "Event") && !groupMatchesName({ key: "w", label: "w" }, "Wisconsin") && !groupMatchesName({ key: "s", label: "s" }, "Sandbelt") && !groupMatchesName({ key: "w", label: "w" }, "Women"), "I3: E / W / S are not Elkhorn, Event, Wisconsin, Sandbelt or Women");
  ok(groupMatchesName({ key: "e", label: "e" }, "East") && groupMatchesName({ key: "e", label: "e" }, "Est") && groupMatchesName({ key: "w", label: "w" }, "西コース") && groupMatchesName({ key: "n", label: "n" }, "Nord") && groupMatchesName({ key: "r", label: "r" }, "Red", { initial: true }) && !groupMatchesName({ key: "r", label: "r" }, "Red"), "I3: a compass word in any supported language still names its one-letter loop; a nine's own name matches by initial only where a NINE is being named (layout)");
  const ev = osmOf("evergreen_27"); const w0 = ev.elements.find((e) => e.type === "way" && e.tags && e.tags.golf === "hole"); let k = 0;
  for (const name of ["Evergreen Golf Club Elkhorn", "Evergreen Golf Club - Elkhorn, Wisconsin", "Evergreen Golf Club Southeast Wisconsin", "Evergreen Golf Club & Event Center"]) {
    const m = await holemap(ev, { lat: w0.geometry[0].lat + (k += 0.0003), lng: w0.geometry[0].lon, holes: 18, name });
    ok(m.available && !m.loop && !!m.ambiguous && m.guidance === "withheld", `I3: evergreen (real OSM, loops N / E / S) asked for as "${name}": no loop is picked from the town or marketing words (loop ${JSON.stringify(m.loop || null)}, ${m.ambiguous ? "ambiguous, withheld" : "NOT flagged"})`); }
  const mN = await holemap(ev, { lat: w0.geometry[0].lat + (k += 0.0003), lng: w0.geometry[0].lon, holes: 18, name: "Evergreen Golf Club North" });
  ok(mN.available && (mN.loop || []).join() === "n" && mN.loopBy === "name" && !mN.ambiguous, `I3: (control) "Evergreen Golf Club North" still selects the N loop (${JSON.stringify(mN.loop)})`);
  const rm = osmOf("royal_melbourne_au"); let j = 0;
  for (const name of ["Royal Melbourne Golf Club Est. 1891", "The Royal Melbourne Golf Club Sandbelt Experience", "Royal Melbourne Golf Club Women's"]) {
    const m = await holemap(rm, { lat: -37.97, lng: 145.03 + (j += 0.0003), holes: 18, name });
    ok(m.available && !m.loop && !!m.ambiguous && m.guidance === "withheld", `I3: royal melbourne (real OSM, 1W-18W / 1E-18E) asked for as "${name}": neither course is picked from an unrelated word (loop ${JSON.stringify(m.loop || null)})`); }
}
{ // I4. catalog nines by name when OpenStreetMap numbers the three nines 1-27 consecutively
  const A = ring(0, 0, 450, 9), B = ring(1400, 0, 450, 9), C = ring(700, 1300, 450, 9); const QQ = P(700, 600);
  const bound = (name, cx, cy, r) => ({ type: "way", id: SID++, tags: { leisure: "golf_course", name }, geometry: sq(cx, cy, r).map(ll) });
  const nine = (n, off) => Array.from({ length: 9 }, (_, i) => ({ num: off + i + 1, par: 4, si: i + 1, yards: 0, nine: n }));
  const doc = { elements: [bound("Synthetic Tri Golf Club", 700, 600, 2000), ...[A, B, C].flatMap((Lp, li) => Lp.map((h, i) => holeWay(h, { ref: String(li * 9 + i + 1), name: `${["Red", "White", "Blue"][li]} ${li * 9 + i + 1}` })))] };
  const at = { lat: QQ[0] + 0.4, lng: QQ[1] };
  const docAt = doc; void at;
  const rec = await up({ name: "Synthetic Tri Golf Club", where: "Nowhere", lat: QQ[0], lng: QQ[1], holes: [...nine("Red", 0), ...nine("White", 9), ...nine("Blue", 18)], source: "provider", coordSrc: "provider" });
  const m = await holemap(docAt, { lat: QQ[0], lng: QQ[1], holes: 18, name: "Synthetic Tri Golf Club", cid: rec.id, layout: "n:blue+red" });
  const h1 = m.holes && m.holes.find((h) => h.ref === 1), h10 = m.holes && m.holes.find((h) => h.ref === 10);
  ok(m.available && m.holes.length === 18 && refsOf(m).join() === seq(18) && m.loopBy === "layout" && (m.loop || []).join() === "blue,red" && h1 && geoMeters(h1.tee, C[0].tee) < 2 && h10 && geoMeters(h10.tee, A[0].tee) < 2,
    `I4: layout n:blue+red on nines numbered 1-9 / 10-18 / 19-27 serves Blue then Red as holes 1-18 (hole 1 is OSM 19, hole 10 is OSM 1), not OSM holes 1-18 (${JSON.stringify(m.loop || null)} by ${m.loopBy})`);
  const wh = await holemap(docAt, { lat: QQ[0], lng: QQ[1], holes: 18, name: "Synthetic Tri Golf Club", cid: rec.id, layout: "n:white+blue" });
  const w1 = wh.holes && wh.holes.find((h) => h.ref === 1);
  ok(wh.available && (wh.loop || []).join() === "white,blue" && w1 && geoMeters(w1.tee, B[0].tee) < 2, "I4: another pair (White + Blue) is its own selection");
}
{ // I5. unit inference on OFFICIAL yard cards: a tee that merely sits about 9% forward is not read as metres
  for (const g of LEG) for (let drop = 1; drop < g.tees.length; drop++) { const tees = g.tees.slice(drop); const rows = cardFromRecord(tees[0].holes, tees); const u = inferCardUnit(g.holes.map((h) => measureHole(h).lineYds), rows);
    ok(u.unit === "yd" && u.source === "assumed", `I5: ${g.short} official card without its ${drop} back tee(s) (${tees.map((t) => t.name).join("/")}) is still read as yards (${u.unit}/${u.source})`); }
  for (const g of LEG) for (const t of g.tees) { const u = inferCardUnit(g.holes.map((h) => measureHole(h).lineYds), cardFromRecord(t.holes, null)); ok(u.unit === "yd", `I5: ${g.short} "${t.name}" alone, as a golfer's device sends it, is read as yards (${u.unit}/${u.source})`); }
  // (control) a card that really is the same lengths in metres is still inferred as metres
  const g0 = LEG[2]; const metric = g0.holes.map((h, i) => ({ num: i + 1, par: g0.tees[0].holes[i].par, yards: Math.round(measureHole(h).lineYds / 1.0936133) }));
  const um = inferCardUnit(g0.holes.map((h) => measureHole(h).lineYds), cardFromRecord(metric, null));
  ok(um.unit === "m" && um.source === "inferred", `I5: (control, SYNTHETIC) the mapped lengths written in metres are still inferred as metres (${um.unit}/${um.source})`);
}
{ // I6. a golfer playing a forward tee: the device's one-tee card is a floor for the mapped (back-tee) centerline
  const { selectedTeeRows, holeFit } = ENG; let ownBad = [], crossOk = [], n = 0, exactBad = 0;
  for (const a of LEG) for (const g of LEG) a.tees.forEach((t) => { const rows = selectedTeeRows(t.holes.map((h) => ({ num: h.num, par: h.par, yards: h.yards }))); const rep = assocReport(g.holes, rows);
    const exact = assocReport(g.holes, t.holes.map((h) => ({ num: h.num, par: h.par, yardsMin: h.yards, yardsMax: h.yards })));
    if (a === g) { n++; if (exact.status !== "ok") exactBad++; if (rep.status === "mismatch") ownBad.push(`${a.short} ${t.name}`); } else if (rep.status !== "mismatch") crossOk.push(`${a.short} ${t.name} on ${g.short}`); });
  console.log(`   one-tee cards as the device sends them (${n} official tees on their own course): rejected ${ownBad.length} (${ownBad.join(", ") || "none"}); read as an exact length instead, ${exactBad} would not be "ok"; wrong-course pairs accepted: ${crossOk.length}`);
  ok(typeof selectedTeeRows === "function" && typeof holeFit === "function" && ownBad.length === 0 && exactBad > 4, `I6: no tee of a course's own official card is rejected by the one-tee check (P12F: the two far-forward tees that still were are now judged on par) (${ownBad.length} of ${n} are: ${ownBad.join(", ") || "none"}; ${exactBad} were not ok as exact lengths)`);
  ok(crossOk.length === 0, `I6: every tee of a WRONG course's card is still a mismatch under the same reading (${crossOk.length} accepted)`);
}
{ // I7. a boundary drawn round the first nine only: the second nine is rescued by numbering + routing and then NOT held
  const F = ring(0, 0, 450, 9), G = ring(1000, 0, 450, 9, Math.PI); const O = P(0, 0);
  const doc3 = { elements: [{ type: "way", id: SID++, tags: { leisure: "golf_course", name: "Synthetic Half Boundary Golf Club" }, geometry: sq(0, 0, 520).map(ll) }, ...F.map((h, i) => holeWay(h, { ref: String(i + 1) })), ...G.map((h, i) => holeWay(h, { ref: String(i + 10) }))] };
  const m3 = await holemap(doc3, { lat: O[0], lng: O[1] + 0.0012, holes: 18, name: "Synthetic Half Boundary Golf Club" });
  const outM = (m3.holes || []).filter((h) => h.q && h.q.out >= 250).length;
  ok(m3.available && refsOf(m3).join() === seq(18) && outM >= 5 && !m3.holdHoles && !(m3.struct && m3.struct.held) && m3.guidanceWhy === "unvalidated" /* WCA: no scorecard judged it, so it is neither ambiguous nor a mismatch, and it gives no distances until validated */, `I7: holes 10-18 lie up to 900 m outside the drawn boundary (${outM} of them 250 m or more) and follow on from hole 9: none is held (${JSON.stringify(m3.holdHoles || [])})`);
  // (control) a hole far away that nothing joins is still held
  const far = { tee: P(6000, 6000), green: P(6300, 6000) };
  const doc4 = { elements: [...doc3.elements.filter((e) => e.tags.ref !== "14").map((e) => ({ ...e })), holeWay(far, { ref: "14" })] };
  const m4 = await holemap(doc4, { lat: O[0], lng: O[1] + 0.0016, holes: 18, name: "Synthetic Half Boundary Golf Club" });
  ok(m4.available && (!m4.holes.some((h) => h.ref === 14 && geoMeters(h.tee, far.tee) < 2) || (Array.isArray(m4.holdHoles) && m4.holdHoles.includes(14))), `I7: (control) a "hole 14" six kilometres away is either not taken into the course or held (${JSON.stringify(m4.holdHoles || [])})`);
}

await mf.dispose();
// =================================================================== corpus table
console.log(`\n== R3 corpus summary (${TABLE.length} courses / facilities; all: ${GEO_ONLY})`);
for (const r of TABLE) console.log(`   | ${r.course} | ${r.country} | ${r.holes} | ${r.config} | ${r.outcome} | ${r.limits} |`);
ok(TABLE.length >= 20 && new Set(TABLE.map((r) => r.country.split(" (")[0].split(",")[0])).size >= 11, `the R3 corpus covers ${TABLE.length} courses in ${new Set(TABLE.map((r) => r.country.split(" (")[0].split(",")[0])).size} countries`);
console.log(`P12R3 universal mapping: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
