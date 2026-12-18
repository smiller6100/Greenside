// P3 — course & scorecard intelligence, pure rules:
//   * courseQA.validateCard: par sum/range, SI permutation (18 / per-nine / 9 odd-even / multi-nine), 9/18/27
//     composition, numbering, yardage per par, monotonic-by-tee, identical + SCALED tee rows, rating/slope.
//   * courseQA.geometryVsCard: tolerance (dogleg-aware), back/forward-tee mapping, mapped tee boxes, missing tee
//     point, wrong hole numbering, wrong course boundary (par mismatches, far holes, extra holes), Hole 8 fixture.
//   * courseIdentify: printed-text sanitizing, name similarity, confident / ambiguous / none decisions, tee +
//     layout (front/back nine) recognition from yardage columns, rating/slope association.
//   * scorecardImport: reviewFromRound (later association) + courseFromSignature (contribution payload).
//   * competition.makeSnapshot / snapshotInputProblems: explicit tee/layout/rating/slope recorded, immutable reuse.
// Run: node worker/p3_course_intel_test.mjs
import { build } from "esbuild";
import { unlinkSync } from "node:fs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const cwd = process.cwd();
const out = cwd + "/_p3_intel_bundle.mjs";
await build({ stdin: { contents: `
  export * from "${cwd}/src/lib/courseQA.ts";
  export * from "${cwd}/src/lib/courseIdentify.ts";
  export { reviewFromRound, courseFromSignature, buildImportedRound } from "${cwd}/src/lib/scorecardImport.ts";
  export { makeSnapshot, snapshotInputProblems, holesSig } from "${cwd}/worker/competition.ts";`, resolveDir: cwd, loader: "ts" },
  bundle: true, format: "esm", outfile: out, logLevel: "silent" });
const M = await import(out + "?t=" + Date.now());
try { unlinkSync(out); } catch {}
console.log("P3 course & scorecard intelligence (pure rules)");

const PAR = [4, 5, 4, 3, 4, 4, 5, 3, 4, 4, 4, 5, 3, 4, 4, 3, 5, 4];
const SI = [7, 3, 11, 1, 15, 5, 17, 13, 9, 8, 4, 12, 2, 16, 6, 18, 14, 10];
const yd = (base) => PAR.map((p, i) => (p === 3 ? 150 : p === 5 ? 500 : 380) + base + (i % 3) * 7);
const tee = (name, base, extra = {}) => ({ name, ...extra, holes: yd(base).map((y, i) => ({ num: i + 1, yards: y })) });
const holes = PAR.map((par, i) => ({ num: i + 1, par, si: SI[i] }));
const good = { holes, tees: [tee("Blue", 30, { rating: 72.1, slope: 131 }), tee("White", 0, { rating: 70.0, slope: 124 }), tee("Red", -60, { rating: 68.2, slope: 118 })], defaultTee: "White" };
const codes = (r) => r.issues.map((i) => i.code);

// ---------------- validateCard ----------------
{ const r = M.validateCard(good);
  ok(r.ok && r.composition === "18" && r.parTotal === 72, `clean 18 passes (par ${r.parTotal}, ${codes(r).join(",")})`);
  ok(r.teesByLength.join(",") === "Blue,White,Red", "tees ordered longest first"); }
{ const bad = { ...good, holes: holes.map((h, i) => (i === 4 ? { ...h, si: 7 } : h)) };   // SI 7 twice, 15 missing
  const r = M.validateCard(bad); ok(!r.ok && codes(r).includes("si-permutation") && /repeats 7/.test(r.issues.find((i) => i.code === "si-permutation").msg), "duplicate SI -> si-permutation error naming the repeat"); }
{ const r = M.validateCard({ ...good, holes: holes.map((h, i) => (i === 3 ? { ...h, par: 5 } : h)) });
  ok(r.ok && r.parTotal === 74, "par-3 read as par-5 still structurally valid (sum 74) — caught by cross-checks, never auto-fixed"); }
{ const r = M.validateCard({ ...good, holes: holes.map((h, i) => (i === 3 ? { ...h, par: 9 } : h)) }); ok(!r.ok && codes(r).includes("par-range"), "par 9 -> par-range error"); }
{ const r = M.validateCard({ ...good, holes: holes.map((h, i) => (i === 3 ? { ...h, par: null } : h)) }); ok(!r.ok && codes(r).includes("par-missing") && r.parTotal === null, "missing par -> error, total unknown (not zero)"); }
{ const r = M.validateCard({ holes: holes.map((h, i) => (i === 17 ? { ...h, num: 17 } : h)) }); ok(!r.ok && codes(r).includes("dup-hole"), "duplicate hole number -> error"); }
{ const r = M.validateCard({ holes: holes.slice(0, 9).map((h, i) => ({ ...h, si: [1, 3, 5, 7, 9, 11, 13, 15, 17][i] })) }); ok(r.ok && r.composition === "9", "9-hole card with odd half of an 18 allocation is valid"); }
{ const r = M.validateCard({ holes: holes.slice(0, 9).map((h, i) => ({ ...h, si: i + 1 })) }); ok(r.ok, "9-hole card with SI 1..9 valid"); }
{ const nine = (label, off) => PAR.slice(0, 9).map((par, i) => ({ num: i + 1, par, si: ((i + off) % 9) + 1, nine: label }));
  const r = M.validateCard({ holes: [...nine("Lakes", 0), ...nine("Woods", 3), ...nine("Pines", 6)] });
  ok(r.ok && r.composition === "27" && r.nines.length === 3, "27-hole multi-nine with per-nine SI valid");
  const r2 = M.validateCard({ holes: [...nine("Lakes", 0), ...nine("Woods", 3)].concat(nine("Pines", 6).slice(0, 8)) });
  ok(!r2.ok && codes(r2).includes("nine-size"), "incomplete nine -> nine-size error");
  const r3 = M.validateCard({ holes: Array.from({ length: 27 }, (_, i) => ({ num: i + 1, par: 4, si: (i % 18) + 1 })) });
  ok(codes(r3).includes("nines-unlabeled"), "27 holes without nine labels -> warning"); }
{ const r = M.validateCard({ holes: holes.map((h) => ({ ...h, si: h.num <= 9 ? h.num : h.num - 9 })) }); ok(r.ok && codes(r).includes("si-per-nine"), "18 holes ranked 1-9 per side -> valid (info)"); }
{ const inv = { ...good, tees: [tee("Blue", 30), { name: "White", holes: yd(0).map((y, i) => ({ num: i + 1, yards: i === 7 ? y + 60 : y })) }] };
  const r = M.validateCard(inv); ok(codes(r).includes("tee-order") && /hole 8/.test(r.issues.find((i) => i.code === "tee-order").msg), "monotonic-by-tee: shorter tee longer on hole 8 -> warning"); }
{ const blk = yd(40), f = 0.88;
  const scaled = { ...good, tees: [{ name: "Black", holes: blk.map((y, i) => ({ num: i + 1, yards: y })) }, { name: "White", holes: blk.map((y, i) => ({ num: i + 1, yards: Math.round(y * f) })) }] };
  ok(codes(M.validateCard(scaled)).includes("tee-scaled"), "a tee row that is an exact proportional scaling of another is flagged (fabrication pattern)");
  ok(!codes(M.validateCard(good)).includes("tee-scaled"), "real offset rows are not flagged as scaled");
  const same = { ...good, tees: [tee("Blue", 0), tee("White", 0)] }; ok(codes(M.validateCard(same)).includes("tee-identical"), "identical tee rows -> warning"); }
{ const r = M.validateCard({ ...good, tees: [tee("Blue", 30, { rating: 92, slope: 160 })] }); ok(codes(r).includes("rating-range") && codes(r).includes("slope-range") && !r.ok, "rating/slope out of range flagged (slope = error)"); }
{ const r = M.validateCard({ ...good, tees: [{ name: "White", holes: yd(0).map((y, i) => ({ num: i + 1, yards: i === 3 ? 520 : y })) }] }); ok(codes(r).includes("yards-par"), "520 yds on a par 3 -> implausible warning"); }

// ---------------- geometryVsCard ----------------
// Points: a green at origin, tees placed due south at the wanted distance (yards -> metres).
const G = [43.0, -88.3];
const south = (yds) => [G[0] - (yds / 1.09361) / 111320, G[1]];
const mh = (ref, mapYds, extra = {}) => ({ ref, par: PAR[ref - 1], tee: south(mapYds), greenC: G, line: [south(mapYds), G], tees: [], ...extra });
{ const card = good; const white = yd(0);
  const map = { available: true, counts: { courses: 1 }, holes: [mh(1, white[0] - 5), mh(2, white[1] - 60), mh(3, yd(30)[2]), mh(4, white[3] + 3)] };
  const g = M.geometryVsCard(card, map, { tee: "White", courseLat: G[0], courseLng: G[1] });
  const h = (n) => g.holes.find((x) => x.num === n);
  ok(h(1).status === "ok", "within tolerance -> ok");
  ok(h(2).status === "ok", "map 60 yds SHORTER on a 500-yd hole (dogleg straight line) -> ok, not flagged");
  ok(h(3).status === "flag" && h(3).matchedTee === "Blue" && /Back-tee mapping/.test(h(3).causes[0]), `map = Blue yardage while card is White -> back-tee mapping (${h(3).causes[0]})`);
  ok(h(5).status === "nomap", "unmapped hole -> nomap");
  ok(g.compared === 4 && g.flagged === 1 && /1 of 4/.test(g.summary), `summary counts (${g.summary})`); }
{ // tee box polygon at the card distance -> "card tee is mapped, line starts at another box"
  const white = yd(0), box = (yds) => { const c = south(yds); return [[c[0] + 0.00005, c[1]], [c[0], c[1] + 0.00005], [c[0] - 0.00005, c[1]], [c[0], c[1] - 0.00005]]; };
  const map = { available: true, holes: [mh(1, white[0] + 70, { tees: [box(white[0]), box(white[0] + 70)] })] };
  const g = M.geometryVsCard(good, map, { tee: "White" });
  ok(g.holes[0].causes.some((c) => /mapped tee box sits/.test(c)), "mapped tee box at card distance is reported"); }
{ const map = { available: true, holes: [{ ref: 1, par: 4, greenC: G, tee: null, line: null }] };
  ok(M.geometryVsCard(good, map, { tee: "White" }).holes[0].status === "notee", "green but no tee point -> notee (missing tee point)"); }
{ // wrong course boundary: mapped par differs on several holes + a hole 5 km away + extra holes
  const far = [G[0] + 0.05, G[1]];
  const map = { available: true, counts: { courses: 3 }, holes: [
    mh(1, yd(0)[0], { par: 3 }), mh(2, yd(0)[1], { par: 4 }), mh(3, yd(0)[2], { par: 5 }),
    { ref: 4, par: 3, tee: [far[0] - 0.0015, far[1]], greenC: far, teeToGreenYds: 180 },
    ...Array.from({ length: 16 }, (_, i) => mh(5 + i, yd(0)[(4 + i) % 18])) ] };
  const g = M.geometryVsCard(good, map, { tee: "White", courseLat: G[0], courseLng: G[1] });
  const fc = g.facility.map((f) => f.code);
  ok(fc.includes("boundary-par") && fc.includes("boundary-far") && fc.includes("extra-holes") && fc.includes("multi-course"), `facility boundary findings (${fc.join(",")})`);
  ok(g.holes.find((x) => x.num === 4).causes.some((c) => /3 km/.test(c)), "far hole explained as another course's geometry"); }
{ // numbering mix-up: map hole 1 has hole 9's distance (both par 4)
  const white = yd(0); const map = { available: true, holes: [mh(1, white[8] + 40)] };
  const card = { holes, tees: [{ name: "White", holes: white.map((y, i) => ({ num: i + 1, yards: i === 8 ? y + 40 : y })) }] };
  const g = M.geometryVsCard(card, map, { tee: "White" });
  ok(g.holes[0].causes.some((c) => /matches card hole 9/.test(c)), `numbering mix-up detected (${g.holes[0].causes.join(" | ")})`); }

// ---- Hole 8 fixture (The Legend at Merrill Hills). Card data: par / SI / Black per-hole yardages exactly as
// stored IN THIS REPO (legacy worker/seed.ts, "exact per-hole yardage for the longest tee"); White yardages ONLY
// for the three holes the owner reported (1: 374, 6: 301, 8: 343) — every other White hole is UNKNOWN (null),
// never invented. Map distances are the owner-observed values (1: 413, 6: 383, 8: ~409). No network data.
{ const MH_PAR = [4, 5, 4, 5, 3, 4, 4, 4, 3, 4, 4, 3, 5, 4, 4, 3, 5, 4];
  const MH_SI = [8, 4, 6, 10, 18, 14, 2, 12, 16, 5, 9, 15, 3, 11, 13, 17, 1, 7];
  const BLACK = [448, 522, 391, 490, 205, 375, 447, 410, 192, 428, 370, 157, 532, 387, 354, 152, 527, 412];
  const WHITE = BLACK.map((_, i) => ({ 1: 374, 6: 301, 8: 343 })[i + 1] ?? null);
  const card = { holes: MH_PAR.map((par, i) => ({ num: i + 1, par, si: MH_SI[i] })),
    tees: [{ name: "Black", holes: BLACK.map((y, i) => ({ num: i + 1, yards: y })) }, { name: "White", holes: WHITE.map((y, i) => ({ num: i + 1, yards: y })) }], defaultTee: "White" };
  const map = { available: true, counts: { courses: 1 }, holes: [mh(1, 413, { par: 4 }), mh(6, 383, { par: 4 }), mh(8, 409, { par: 4 })] };
  const g = M.geometryVsCard(card, map, { tee: "White" });
  const h8 = g.holes.find((x) => x.num === 8), h6 = g.holes.find((x) => x.num === 6), h1 = g.holes.find((x) => x.num === 1);
  ok(h8.status === "flag" && h8.cardYds === 343 && h8.mapYds === 409 && h8.delta === 66, "Hole 8: card 343 vs map 409 flagged (+66)");
  ok(h8.matchedTee === "Black" && /Back-tee mapping.*Black tee \(410 yds\)/.test(h8.causes[0]), `Hole 8 cause: back-tee mapping, map ≈ Black 410 (${h8.causes[0]})`);
  ok(h6.status === "flag" && h6.matchedTee === "Black", "Hole 6 (301 vs 383) also follows the Black tee (375)");
  ok(h1.status === "flag" && h1.matchedTee === null && /Unexplained/.test(h1.causes[h1.causes.length - 1]), "Hole 1 (374 vs 413) between tees -> honest 'unexplained', no guessed tee");
  ok(g.facility.some((f) => f.code === "systematic-tee" && /Black/.test(f.msg)), "systematic finding: map lines start near the Black tee");
  ok(g.holes.filter((x) => x.status === "nomap").length === 15 && g.holes.filter((x) => x.status === "nocard").length === 0, "unknown White holes are not compared (nomap here), never filled in");
  const v = M.validateCard({ holes: card.holes, tees: [card.tees[0]] });
  ok(v.ok && v.parTotal === 72, `stored Merrill Hills par/SI pass structural QA (par ${v.parTotal})`);
  // The legacy seed derived every shorter tee by scaling Black to a published total — the QA flags that pattern.
  const scaledWhite = BLACK.map((y) => Math.round(y * 5982 / 6799));
  ok(scaledWhite[7] === 361 && M.looksScaled(BLACK, scaledWhite), "legacy seed's scaled White (hole 8 = 361, not 343) is detected as scaled — the live 343 is NOT from that seed"); }

// ---------------- courseIdentify ----------------
ok(M.nameSimilarity("The Legends at Merrill Hills", "Legend at Merrill Hills Golf Club") === 1 || M.nameSimilarity("The Legends at Merrill Hills", "Legend at Merrill Hills Golf Club") > 0.9, "name similarity ignores 'The/Golf Club' and plurals");
ok(M.nameSimilarity("Pine Ridge", "Oak Ridge") > 0 && M.nameSimilarity("Pine Ridge", "Oak Ridge") < 0.6, "partial name overlap is partial");
{ const p = M.sanitizePrinted({ course: "Pine Ridge GC", city: "Asheville", par: [4, 5, 9, 3], tees: [{ name: "Blue", yards: [400, 520, 150, 2000, 410, 300, 380, 390, 170], rating: 71.3, slope: 300 }] }, 9);
  ok(p.pars[2] === null && p.tees[0].yards[3] === null && p.tees[0].slope === null && p.tees[0].rating === 71.3, "printed values outside sane ranges become null (never clamped)"); }
const cat = (id, name, where, pars = PAR, tees = good.tees, si = SI) => ({ id, name, where, holes: pars.map((par, i) => ({ num: i + 1, par, si: si[i] })), tees });
const PINE = cat("c_pine", "Pine Ridge Golf Club", "Asheville, NC");
const PINE2 = cat("c_pine2", "Pine Ridge Country Club", "Pinehurst, NC", PAR, [tee("Gold", 90), tee("Silver", 70)]);
const OAK = cat("c_oak", "Oak Hollow", "Asheville, NC", [4, 4, 4, 3, 5, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5], [tee("White", 12)]);
{ // two printed tee rows: the course is clear, but WHICH tee the golfer played is not -> no tee guessed
  const sig = { name: "PINE RIDGE G.C.", where: "Asheville", holes: 18, pars: PAR, tees: [{ name: "WHITE", yards: yd(0), rating: 70.0, slope: 124 }, { name: "RED", yards: yd(-60) }] };
  const d = M.decide(M.rankCandidates(sig, [PINE, PINE2, OAK]));
  ok(d.status === "confident" && d.top.id === "c_pine" && d.top.tee === null && d.top.evidence.some((e) => /Yardage rows match White, Red/.test(e)), `full card: confident course, tee left to the golfer (${d.top?.tee} / ${d.top?.evidence.join("; ")})`); }
{ // single printed row (+ rating/slope) -> confident, White recognised
  const sig = { name: "PINE RIDGE G.C.", where: "Asheville", holes: 18, pars: PAR, tees: [{ name: "WHITE", yards: yd(0), rating: 70.0, slope: 124 }] };
  const d = M.decide(M.rankCandidates(sig, [PINE, PINE2, OAK]));
  ok(d.status === "confident" && d.top.id === "c_pine" && d.top.tee === "White" && d.top.rating === 70 && d.top.slope === 124, `confident match with tee + rating/slope (${d.status} ${d.top?.id} ${d.top?.tee} ${d.top?.confidence})`);
  ok(d.top.evidence.some((e) => /yardages match White on 18\/18/.test(e)), "evidence lists the yardage match"); }
{ // name only, two similar courses -> ambiguous (golfer chooses)
  const d = M.decide(M.rankCandidates({ name: "Pine Ridge", holes: 18 }, [PINE, PINE2, OAK]));
  ok(d.status === "ambiguous" && d.candidates.length >= 2 && d.candidates.every((c) => /Pine Ridge/.test(c.name)), `name-only two Pine Ridges -> ambiguous (${d.status}, ${d.candidates.map((c) => c.id + ":" + c.confidence).join(" ")})`);
  ok(d.top.confidence <= 0.7, "a name alone is capped below the confident threshold"); }
{ // yardages decide between the two Pine Ridges even with the ambiguous name
  const d = M.decide(M.rankCandidates({ name: "Pine Ridge", holes: 18, pars: PAR, tees: [{ name: "", yards: yd(90) }] }, [PINE, PINE2]));
  ok(d.status === "confident" && d.top.id === "c_pine2" && d.top.tee === "Gold", `yardage columns disambiguate + recognise the Gold tee (${d.top?.id} ${d.top?.tee})`); }
{ // 9-hole scan of the BACK nine of an 18 -> layout back9, no 18-hole rating borrowed
  const sig = { name: "Pine Ridge Golf Club", holes: 9, pars: PAR.slice(9), tees: [{ name: "White", yards: yd(0).slice(9), rating: 70.0, slope: 124 }] };
  const s = M.scoreCandidate(sig, PINE);
  ok(s.layout === "back9" && s.tee === "White" && s.rating === null && s.slope === null, `back-nine recognised; 18-hole rating not applied to a nine (${s.layout} ${s.tee} ${s.rating})`); }
{ const d = M.decide(M.rankCandidates({ name: "Totally Unknown Links", holes: 18, pars: [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3] }, [PINE, OAK]));
  ok(d.status === "none" && d.top === null, "no plausible course -> none (nothing invented)"); }
ok(M.recognizeTee(yd(-60), good.tees, PAR.map((_, i) => i + 1)) === "Red" && M.recognizeTee(yd(-200), good.tees, PAR.map((_, i) => i + 1)) === null, "recognizeTee: Red row recognised; unrelated row -> null");
ok(M.candidateTokens({ name: "The Legends at Merrill Hills", where: "Waukesha, WI" }).join(",") === "legend,merrill,hill,waukesha", `candidate tokens drop stop-words (${M.candidateTokens({ name: "The Legends at Merrill Hills", where: "Waukesha, WI" })})`);

// ---------------- scorecardImport helpers ----------------
{ const rv = { course: "", holes: 9, players: [{ name: "Pat", cells: Array.from({ length: 9 }, (_, i) => ({ hole: i + 1, value: i === 4 ? null : 4, uncertain: false })) }], anyUncertain: false };
  const r = M.buildImportedRound(rv, { whenTs: Date.UTC(2026, 10, 3, 17), meIndex: 0 });
  const back = M.reviewFromRound(r);
  ok(back && back.holes === 9 && back.players[0].cells[4].value === null && back.players[0].cells[0].value === 4, "reviewFromRound keeps scores by hole, blanks stay blank");
  ok(M.reviewFromRound({ ...r, imported: false }) === null, "only imported rounds can be re-associated"); }
{ const sig = { name: "Pine Ridge GC", where: "Asheville", pars: PAR, si: SI, tees: [{ name: "", yards: yd(30) }, { name: "", yards: yd(0) }, { name: "Red", yards: yd(-60).map((y, i) => (i === 3 ? null : y)) }] };
  const c = M.courseFromSignature(sig, 18);
  ok(c && c.tees.length === 2 && c.tees[0].name === "Tee 1" && c.tees[1].name === "Tee 2", "contribution: partial row dropped, unnamed rows labelled Tee 1/2 longest first");
  ok(M.validateCard(c).ok, "contribution payload passes structural QA");
  ok(M.courseFromSignature({ ...sig, pars: PAR.map((p, i) => (i === 2 ? null : p)) }, 18) === null, "no contribution when any par is unknown"); }

// ---------------- competition snapshots ----------------
{ const base = { catalogCourseId: "c_pine", name: "Pine Ridge", holes: PAR.map((par, i) => ({ num: i + 1, par, si: SI[i], yards: yd(0)[i] })), teeName: "White", layout: "18", rating: 70.0, slope: 124, catalogVersion: "3", qa: { ok: true, errors: [], warnings: 1, geometry: "All 18 compared holes agree" } };
  const reg = {};
  const s1 = M.makeSnapshot(reg, base); reg[s1.id] = s1;
  ok(s1.teeName === "White" && s1.layout === "18" && s1.rating === 70 && s1.slope === 124 && s1.teeTotal === yd(0).reduce((a, b) => a + b, 0) && s1.catalogVersion === "3" && s1.qa.ok, "snapshot records tee, layout, rating/slope, tee total, version, QA");
  ok(M.makeSnapshot(reg, base).id === s1.id, "identical selection reuses the immutable snapshot");
  const blue = M.makeSnapshot(reg, { ...base, teeName: "Blue", holes: base.holes.map((h, i) => ({ ...h, yards: yd(30)[i] })), rating: 72.1, slope: 131 });
  ok(blue.id !== s1.id && blue.teeName === "Blue", "a different tee is a new snapshot (old one untouched)");
  const sameCardOtherRating = M.makeSnapshot(reg, { ...base, rating: 69.5 });
  ok(sameCardOtherRating.id !== s1.id, "same card with different rating is not merged into the old snapshot");
  const back9 = M.makeSnapshot(reg, { ...base, layout: "back9", holes: base.holes.slice(9), rating: null, slope: null });
  ok(back9.holes[0].num === 10 && back9.layout === "back9" && back9.rating === null, "back nine keeps hole ids 10..18, no borrowed rating");
  ok(M.makeSnapshot(reg, { ...base, rating: 140, slope: 300 }).rating === null, "implausible rating/slope never stored");
  ok(M.snapshotInputProblems(base).length === 0, "valid card passes the server gate");
  ok(M.snapshotInputProblems({ ...base, layout: "back9", holes: base.holes.slice(9) }).length === 0, "back nine (10..18) passes the gate");
  ok(M.snapshotInputProblems({ ...base, holes: base.holes.map((h, i) => (i === 2 ? { ...h, si: 7 } : h)) }).some((m) => /Stroke index/.test(m)), "duplicate SI rejected by the gate");
  ok(M.snapshotInputProblems({ ...base, holes: base.holes.map((h, i) => (i === 2 ? { ...h, par: null } : h)) }).some((m) => /missing par/.test(m)), "missing par rejected by the gate"); }

console.log(`${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
