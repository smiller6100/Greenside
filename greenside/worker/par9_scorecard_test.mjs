// PAR9 — scorecard-first course data, pure rules (src/lib/scorecardTrust.ts, src/lib/courseRecon.ts,
// worker/competition.ts snapshot gate). Fixtures: synthetic cards + the production catalog records read on
// 2026-12-18 (worker/fixtures/par9/catalog) and two production hole maps (OSM par tags = evidence only).
// Run: node worker/par9_scorecard_test.mjs
import { build } from "esbuild";
import { readFileSync, unlinkSync } from "node:fs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const cwd = process.cwd();
const out = cwd + "/_par9_pure_bundle.mjs";
await build({ stdin: { contents: `
  export * from "${cwd}/src/lib/scorecardTrust.ts";
  export * from "${cwd}/src/lib/courseRecon.ts";
  export { matchResultFor, courseForSession } from "${cwd}/src/lib/cupState.ts";
  export { snapshotInputProblems, makeSnapshot } from "${cwd}/worker/competition.ts";
  export { cupCourseCorrect } from "${cwd}/worker/courseCorrect.ts";`, resolveDir: cwd, loader: "ts" },
  bundle: true, format: "esm", outfile: out, logLevel: "silent" });
const M = await import(out + "?t=" + Date.now());
try { unlinkSync(out); } catch { /* */ }
const fx = (f) => JSON.parse(readFileSync(`${cwd}/worker/fixtures/par9/${f}`, "utf8"));
console.log("PAR9 scorecard trust (pure rules)");

// ---- The owner's hole: The Legends at Merrill Hills, White tee, hole 9 ----
const merrill = fx("catalog/c_d33c5b93.json");
const white = merrill.tees.find((t) => t.name === "White");
const h9 = white.holes.find((h) => h.num === 9);
ok(h9.par === 3 && h9.yards === 170, `catalog: Merrill Hills White hole 9 is par 3, 170 yds (${h9.par}/${h9.yards})`);
const black9 = merrill.tees.find((t) => t.name === "Black").holes.find((h) => h.num === 9);
const map = fx("map_merrill_hills.json");
const m9 = map.holes.find((h) => h.ref === 9);
ok(black9.yards === 192 && m9.teeToGreenYds === 192 && m9.par === 3, `mapped 192 = Black tee 192 (line starts at the back tee); map tags par ${m9.par}`);
// The Cup snapshot the owner played (White tee, as picked), but with hole 9 carrying par 5.
const snapHoles = white.holes.map((h) => ({ num: h.num, par: h.num === 9 ? 5 : h.par, si: h.si, yards: h.yards }));
let v = M.parDistance(5, 170);
ok(v.severity === "error" && v.likelyPar === 3, `par 5 at 170 yds is an error that plays like a par 3 (${v.msg})`);
let gate = M.competitionParGate(snapHoles);
ok(!gate.parOk && gate.suspectHoles.join() === "9", `competition gate: hole 9 in doubt on the White-tee snapshot (${gate.suspectHoles})`);
ok(M.snapshotInputProblems({ holes: snapHoles, teeName: "White", layout: "18" }).some((p) => /hole 9/.test(p)), "DO snapshot gate refuses the par-5/170 card");
ok(M.snapshotInputProblems({ holes: white.holes.map((h) => ({ num: h.num, par: h.par, si: h.si, yards: h.yards })), teeName: "White", layout: "18" }).length === 0, "the correct White card passes the gate");
// Family tee: Teal plays par 5s at 180/195 yds legitimately — never refused.
const teal = merrill.tees.find((t) => t.name === "Teal");
ok(M.snapshotInputProblems({ holes: teal.holes.map((h) => ({ num: h.num, par: h.par, si: h.si, yards: h.yards })), teeName: "Teal", layout: "18" }).length === 0, "Teal family tee (2,428 yds, par 5 at 180) passes — family tees never judge par");
ok(M.snapshotInputProblems({ holes: snapHoles.slice(0, 9), teeName: "White", layout: "front9" }).length > 0, "front-nine snapshot with the bad hole 9 refused too");
// Full card: hole 9 par 5 judged on the longest tee (Black 192).
const bad = JSON.parse(JSON.stringify(merrill));
bad.holes.find((h) => h.num === 9).par = 5; bad.tees.forEach((t) => (t.holes.find((h) => h.num === 9).par = 5));
let t = M.assessCard(bad, {});
ok(t.status === "review" && t.holes.find((h) => h.num === 9).status === "suspect" && t.issues.some((i) => i.code === "par-distance" && i.hole === 9 && /Black/.test(i.msg)), "full card: hole 9 par 5 judged on the Black 192 yds -> review");
ok(t.issues.find((i) => i.code === "par-distance" && i.hole === 9)?.suggestion?.includes("par 3"), "OCR suggestion: par 3 fits (5<->3 misread)");
// Distance alone never determines par: assessCard never returns a changed par.
ok(t.holes.find((h) => h.num === 9).par === 5, "the validator reports, it never rewrites par");

// ---- Current catalog card: consistent, with the hole-17 conflict queued for review (map + published sources) ----
t = M.assessCard(merrill, { mapHoles: map.holes });
ok(t.parErrors === 1 && t.holes.find((h) => h.num === 17).status === "suspect" && t.issues.some((i) => i.code === "map-par-conflict"), "Merrill: map tags 17 as par 5 vs card 4 -> hole 17 queued for review (card stays authoritative)");
ok(t.holes.find((h) => h.num === 9).status === "ok", "Merrill hole 9 par 3 is consistent");
ok(M.assessCard(merrill).status === "consistent", "without map evidence the card is consistent (unverified)");

// ---- Other production records ----
const wanaki = fx("catalog/c_2c27eec4.json");
t = M.assessCard(wanaki, { mapHoles: fx("map_wanaki.json").holes });
ok(t.status === "review" && t.issues.filter((i) => i.code === "par-swap").length === 2, `Wanaki: holes 2/3 and 5/6 transposed between par and yardage rows (${t.issues.filter((i) => i.code === "par-swap").map((i) => i.hole)})`);
ok(!t.issues.some((i) => i.code === "map-par-conflict"), "Wanaki: map par tags AGREE with the par row (the yardage rows are the shifted ones)");
const pew = M.assessCard(fx("catalog/c_91ac6fc4.json"));
ok(pew.issues.some((i) => i.code === "par-placeholder") && pew.parErrors === 18, "Pewaukee: 18 x par 4 = placeholder par row (provider `|| 4`)");
{ const one3 = M.assessCard({ holes: Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: i === 2 ? 3 : 4, si: i + 1 })) });
  ok(!one3.issues.some((i) => i.code === "par-placeholder") && one3.parErrors === 0, "17 x par 4 + one par 3 (no yardages) is NOT treated as a placeholder (only an all-par-4 row is)"); }
const naga = M.assessCard(fx("catalog/c_8a1cdd88.json"));
ok(naga.issues.some((i) => i.code === "tee-row-order" && i.tee === "Blue") && naga.status === "review", "Naga-Waukee: Blue row out of column order");
const sweet = M.assessCard(fx("catalog/c_05a78a26.json"));
ok(sweet.issues.some((i) => i.code === "par-swap" && i.hole === 14), "Sweetgrass: 14/15 transposed");
const iron = M.assessCard(fx("catalog/c_d9ffb1d8.json"));
ok(iron.holes.length === 27 && iron.issues.some((i) => i.code === "par-swap" && i.nine), "Ironwood 27 holes: swap found inside one labelled nine");
const brist = M.assessCard(fx("catalog/c_aac29b94.json"));
ok(!brist.issues.some((i) => i.severity === "error") && brist.status === "consistent", "Bristlecone (Teal family tee) raises no errors");
for (const id of ["c_0684376d", "c_2a01222b", "c_3aa87c34", "c_953d4225", "c_bb872ec1", "c_d2f69ea6", "c_de802a0e", "c_ff78cf7c"]) ok(M.assessCard(fx(`catalog/${id}.json`)).status === "consistent", `${id} consistent`);

// ---- Synthetic structure checks ----
const PAR = [4, 5, 4, 3, 4, 4, 5, 3, 4, 4, 4, 5, 3, 4, 4, 3, 5, 4], SI = [7, 3, 11, 1, 15, 5, 17, 13, 9, 8, 4, 12, 2, 16, 6, 18, 14, 10];
const yds = (p) => (p === 3 ? 165 : p === 5 ? 520 : 390);
const mk = (o = {}) => ({ holes: PAR.map((par, i) => ({ num: i + 1, par, si: SI[i], yards: yds(par) })), tees: [{ name: "Blue", holes: PAR.map((par, i) => ({ num: i + 1, par, yards: yds(par) + 20 })) }, { name: "White", holes: PAR.map((par, i) => ({ num: i + 1, par, yards: yds(par) })) }], ...o });
ok(M.assessCard(mk()).status === "consistent", "clean synthetic 18 is consistent");
ok(M.assessCard(mk(), { verified: true, provenance: "admin" }).status === "verified" && M.assessCard(mk(), { verified: true }).confidence >= 0.95, "verified card -> verified, confidence >= 0.95");
let c = mk(); c.holes.pop();
ok(M.assessCard(c).issues.some((i) => i.code === "hole-numbering" || i.code === "hole-count"), "missing hole reported");
c = mk(); c.holes[4].num = 4;
ok(M.assessCard(c).status === "invalid", "duplicate hole -> invalid");
c = mk(); c.holes[2].si = 7;
ok(M.assessCard(c).status === "invalid", "invalid stroke-index sequence -> invalid");
c = mk(); c.holes[3].par = 5; c.tees.forEach((tt) => (tt.holes[3].par = 5));
ok(M.assessCard(c).issues.some((i) => i.code === "par-distance" && i.hole === 4), "par 5 at 185 yds (back tee) -> par-distance error");
c = mk(); c.holes[0].par = 3; c.tees.forEach((tt) => (tt.holes[0].par = 3));
ok(M.assessCard(c).issues.some((i) => i.code === "par-distance" && i.hole === 1 && i.severity === "error"), "par 3 at 410 yds -> error");
c = mk({ printed: { out: 37, in: 36, total: 73 } });
ok(M.assessCard(c).issues.some((i) => i.code === "par-printed-total"), "printed Out total disagrees with par row -> OCR error flagged");
c = mk(); c.tees[1].holes[1].par = 4;
ok(M.assessCard(c).issues.some((i) => i.code === "tee-par" && i.tee === "White"), "tee with its own par is reported (info)");
const nine = { holes: PAR.slice(0, 9).map((par, i) => ({ num: i + 1, par, si: i + 1, yards: yds(par) })), tees: [{ name: "W", holes: PAR.slice(0, 9).map((par, i) => ({ num: i + 1, yards: yds(par) })) }] };
ok(M.assessCard(nine).status === "consistent", "9-hole course consistent");
const n27 = { holes: ["Red", "White", "Blue"].flatMap((nm) => PAR.slice(0, 9).map((par, i) => ({ num: i + 1, par, si: i + 1, yards: yds(par), nine: nm }))), tees: [] };
ok(M.assessCard(n27).status === "consistent" && M.assessCard(n27).holes.length === 27, "27-hole labelled nines consistent");
const n27u = { holes: n27.holes.map(({ nine: _n, ...h }) => h), tees: [] };
ok(M.assessCard(n27u).status === "invalid", "27 holes without nine labels -> invalid (dup hole numbers)");
c = mk();
ok(M.assessCard(c, { candidates: [{ holes: c.holes.map((h) => (h.num === 9 ? { ...h, par: 5 } : h)), provenance: { source: "scan-user" } }] }).issues.some((i) => i.code === "source-conflict"), "conflicting scorecard (candidate) -> source-conflict, hole queued");

// ---- Precedence ----
const good = { trust: M.assessCard(mk(), { provenance: "provider" }) };
const worse = M.assessCard(c = (() => { const x = mk(); x.holes[3].par = 5; return x; })(), { provenance: "provider" });
ok(!M.cardPrecedence(good, { trust: worse, source: "provider" }).replace, "a card with more holes in doubt never replaces a better one");
ok(!M.cardPrecedence({ trust: M.assessCard(mk(), { verified: true }) }, { trust: M.assessCard(mk(), { provenance: "admin" }), source: "admin" }).replace, "verified never replaced automatically");
ok(!M.cardPrecedence(good, { trust: M.assessCard(mk(), { provenance: "round" }), source: "round" }).replace, "lower-confidence (round) never replaces provider");
ok(!M.cardPrecedence(null, { trust: M.assessCard(mk()), source: "osm" }).replace && !M.cardPrecedence(good, { trust: M.assessCard(mk()), source: "crowd" }).replace, "geometry sources never write scorecard data");
ok(M.cardPrecedence({ trust: M.assessCard(mk(), { provenance: "round" }) }, { trust: M.assessCard(mk(), { provenance: "provider" }), source: "provider" }).replace, "higher-confidence equal-quality card may replace");

// ---- Official results gating ----
const gBad = M.competitionParGate(snapHoles), gOk = M.competitionParGate(white.holes);
ok(M.officialUse("gross", gBad) === "ok" && M.officialUse("gross-match", gBad) === "ok", "gross scoring always allowed (no par needed)");
ok(M.officialUse("stableford", gBad) === "block" && M.officialUse("to-par", gBad) === "flag" && M.officialUse("net", gBad) === "flag", "Stableford blocked, score-to-par/net flagged when par in doubt");
ok(M.officialUse("stableford", gOk) === "ok" && M.officialUse("net-match", gOk) === "ok", "clean card: everything official");
ok(M.officialUse("net-match", M.competitionParGate(white.holes.map((h, i) => ({ ...h, si: i === 0 ? 2 : h.si })))) === "block", "broken SI blocks net match results");
ok(!M.fairwayApplies(3) && M.fairwayApplies(4) && !M.fairwayApplies(5, "suspect") && !M.fairwayApplies(null), "fairway tracking only on a confirmed par 4+");

// ---- Yardage alerts (admin-facing; never a par change) ----
const al = M.yardageAlerts(white.holes, map.holes);
ok(al.some((a) => a.num === 9 && a.cardYds === 170 && a.mapYds === 192), `hole 9: card 170 vs map 192 -> quality alert (${JSON.stringify(al.find((a) => a.num === 9))})`);
ok(al.find((a) => a.num === 8)?.level === "alert", "hole 8: 343 vs 409 -> alert level");
ok(M.yardageAlerts(merrill.tees.find((x) => x.name === "Black").holes, map.holes).filter((a) => a.level === "alert").length === 0, "Black tee vs the map: no alert-level discrepancies");

// ---- Reconciliation (immutable snapshot + audited overlay) ----
const snap = M.makeSnapshot({}, { catalogCourseId: "c_d33c5b93", name: merrill.name, holes: snapHoles, teeName: "White", layout: "18" });
const roster = [{ id: "a", name: "Ann", hcp: 0, team: "A" }, { id: "b", name: "Bob", hcp: 0, team: "B" }];
const scoresA = white.holes.map((h) => (h.num === 9 ? 5 : h.par)), scoresB = white.holes.map((h) => (h.num === 9 ? 3 : h.par + 1));
const state = { courses: { [snap.id]: snap }, defaultCourseId: snap.id, method: "gross", scoring: "match", roster, sessions: [{ id: "s1", name: "Day 1", format: "singles", courseId: snap.id, courseLockedAt: 1 }],
  matches: [{ id: "m1", sessionId: "s1", format: "singles", sideA: ["a"], sideB: ["b"], scores: { a: scoresA, b: scoresB } }], teams: { A: { name: "A" }, B: { name: "B" } }, audit: [] };
const frozen = JSON.stringify(snap);
const before = M.matchResultFor(state, state.matches[0]);
let r = M.cupCourseCorrect(state, { snapshotId: snap.id, holes: [{ num: 9, field: "par", to: 3 }], reason: "Published scorecard: hole 9 par 3", evidence: "GolfAdvisor card; OSM par=3; in-repo seed" }, "acct_owner");
ok(r.ok && r.correction.holes[0].from === 5 && r.correction.holes[0].to === 3, "commissioner correction recorded hole 9 par 5 -> 3");
ok(JSON.stringify(state.courses[snap.id]) === frozen, "the stored snapshot is untouched (immutable)");
const eff = M.courseForSession(state, "s1");
ok(eff.holes.find((h) => h.num === 9).par === 3 && eff.corrected?.holes?.includes(9), "effective course shows par 3 with a 'corrected' marker");
ok(M.courseForSession(state, "s1") === eff, "overlay is memoized (stable object for React)");
ok(r.correction.impact.parTapSuspects.some((s) => s.slot === "a" && s.value === 5), "impact: Ann's 5 on hole 9 equals the wrong par -> flagged as a likely one-tap par entry");
ok(r.correction.impact.resultChanges.length === 0 && JSON.stringify(M.matchResultFor(state, state.matches[0]).holeResults) === JSON.stringify(before.holeResults), "par-only correction never changes a match-play result");
ok(state.audit.some((a) => a.slot === "course:par" && a.hole === 9 && a.from === 5 && a.to === 3), "mirrored into the Cup audit trail");
ok(!M.cupCourseCorrect(state, { snapshotId: snap.id, holes: [{ num: 9, field: "par", to: 3 }], reason: "again" }, "x").ok, "no-op correction refused");
{ const st2 = JSON.parse(JSON.stringify(state)); const nr = M.cupCourseCorrect(st2, { snapshotId: snap.id, holes: [{ num: 9, field: "par", to: 4 }] }, "x");
  ok(nr.ok && /hole 9 par 3 to 4/.test(nr.correction.reason) && nr.correction.evidence === null, `P13: a routine correction needs no written reason; the log states the change itself (${nr.correction?.reason})`);
  const fin = JSON.parse(JSON.stringify(state)); fin.finalizedAt = 1;
  ok(M.cupCourseCorrect(fin, { snapshotId: snap.id, holes: [{ num: 9, field: "par", to: 4 }], reason: "" }, "x").error === "reason-required" && M.cupCourseCorrect(fin, { snapshotId: snap.id, holes: [{ num: 9, field: "par", to: 4 }], reason: "club confirmed" }, "x").ok, "a Cup that is final still says why its card changes"); }
ok(M.cupCourseCorrect(state, { snapshotId: snap.id, holes: [{ num: 9, field: "par", to: 9 }], reason: "bad value" }, "x").error === "bad-value", "par out of range refused");
ok(M.cupCourseCorrect(state, { snapshotId: snap.id, holes: [{ num: 1, field: "si", to: 2 }], reason: "dup si" }, "x").error === "si-duplicate", "SI correction that duplicates an index refused");
// SI correction can change a net result: impact lists it.
const st2 = JSON.parse(JSON.stringify(state)); st2.method = "full"; st2.roster[1].hcp = 1; st2.courseCorrections = [];
const s2 = st2.courses[snap.id]; const si1 = s2.holes[0].si, si9 = s2.holes[8].si;
const sc = (x) => x; void sc;
st2.matches[0].scores = { a: white.holes.map((h) => h.par), b: white.holes.map((h, i) => (h.si === 1 ? h.par + 1 : h.par)) };
r = M.cupCourseCorrect(st2, { snapshotId: snap.id, holes: [{ num: 1, field: "si", to: si9 }, { num: 9, field: "si", to: si1 }], reason: "SI rows swapped" }, "x");
ok(r.ok && Array.isArray(r.correction.impact.resultChanges), `SI correction computes result impact (${r.ok ? r.correction.impact.resultChanges.length : r.error} changed)`);

// ---- P13: a corrected par stays corrected. The old copy that caused the trouble (a round or Ryder Cup played on the
// wrong card, filed as a "contributed" card) and a map tag must not put the administrator's par back in doubt.
{ const doubt = (t) => t.holes.filter((h) => h.status === "suspect").map((h) => h.num);
  const oldCopy = { holes: merrill.holes.map((h) => ({ ...h, par: { 8: 3, 9: 5, 16: 5, 17: 5 }[h.num] ?? h.par })), provenance: { source: "round", at: 5 } };
  const t0 = M.assessCard(merrill, { candidates: [oldCopy] });
  ok(JSON.stringify(doubt(t0)) === "[17]" && t0.issues.some((i) => i.code === "source-conflict"), `P13: a copy that says par 5 at 192 yds is no evidence against par 3; hole 17 (par 4 or 5 are both possible) is still queued (${doubt(t0)})`);
  const fixed = { ...merrill, holes: merrill.holes.map((h) => (h.num === 17 ? { ...h, par: 5 } : h)), tees: merrill.tees.map((x) => ({ ...x, holes: x.holes.map((h) => (h.num === 17 ? { ...h, par: 5 } : h)) })) };
  const log = [{ at: 9, changes: [{ hole: 17, field: "par", from: 4, to: 5 }] }], cand4 = { holes: merrill.holes, provenance: { source: "round", at: 12 } }, map4 = { ref: 17, par: 4 };
  const t1 = M.assessCard(fixed, { candidates: [cand4], mapHoles: [map4] }), t2 = M.assessCard(fixed, { candidates: [cand4], mapHoles: [map4], corrections: log });
  ok(JSON.stringify(doubt(t1)) === "[17]" && !doubt(t2).length && t2.issues.some((i) => i.code === "source-conflict" && i.severity === "info") && t2.issues.some((i) => i.code === "map-par-conflict" && i.severity === "info"), `P13: once the administrator has set hole 17 to par 5, the other copy and the map tag are listed but no longer doubt it (${doubt(t1)} -> ${doubt(t2)})`);
  ok(JSON.stringify(doubt(M.assessCard(fixed, { candidates: [cand4], corrections: [{ at: 9, changes: [{ hole: 17, field: "par", from: 5, to: 4 }] }] }))) === "[17]", "P13: a correction only settles the value it set: a later different value is judged again");
  ok(!doubt(M.assessCard(fixed, { candidates: [cand4], mapHoles: [map4], verified: true })).length, "P13: a card a person verified is not put in doubt by another copy");
  const wrong = { ...merrill, holes: merrill.holes.map((h) => (h.num === 9 ? { ...h, par: 5 } : h)), tees: merrill.tees.map((x) => ({ ...x, holes: x.holes.map((h) => (h.num === 9 ? { ...h, par: 5 } : h)) })) };
  ok(doubt(M.assessCard(wrong, { corrections: [{ at: 9, changes: [{ hole: 9, field: "par", from: 3, to: 5 }] }] })).includes(9), "P13: a correction that cannot be right for the hole's length is still pointed out"); }

console.log(`${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
