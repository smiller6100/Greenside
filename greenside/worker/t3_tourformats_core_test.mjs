// Tournaments T3/T4 — PURE rules (src/lib/tourFormats.ts + the T3 additions to src/lib/tournament.ts): starts
// (tee / two tees / shotgun, waves), pairings (entry order, handicap, seeded random, flights), eligibility,
// templates + duplication, per-group counted holes for shortened split/shotgun rounds, thru labels, playoffs for
// any prize position, tournament skins, order-of-merit points and standings, match play from cards via the shared
// cup.ts engine, seeded brackets.
// Build + run from greenside/:
//   npx esbuild src/lib/tourFormats.ts --bundle --format=esm --outfile=tourformats_bundle.mjs && \
//   npx esbuild src/lib/tournament.ts --bundle --format=esm --outfile=tourcore_bundle.mjs && node worker/t3_tourformats_core_test.mjs
const F = await import("../tourformats_bundle.mjs");
const T = await import("../tourcore_bundle.mjs");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
console.log("T3/T4 tournament formats (pure)");

const NUMS = Array.from({ length: 18 }, (_, i) => i + 1);
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
const T0 = Date.UTC(2027, 5, 1, 13, 0);

// ---- starts
{
  const tee = F.planStarts({ groups: 4, plan: { type: "tee", waves: 1, waveGap: 300 }, holeNums: NUMS, pars: PARS, first: T0, interval: 10 });
  ok(Object.values(tee).every((s) => s.label === "1") && tee[4].teeTime === T0 + 30 * 60000, "tee times: every group off hole 1, 10 minutes apart");
  const split = F.planStarts({ groups: 5, plan: { type: "split", waves: 1, waveGap: 300 }, holeNums: NUMS, pars: PARS, first: T0, interval: 10 });
  ok(split[1].label === "1" && split[2].label === "10" && split[1].teeTime === split[2].teeTime && split[3].teeTime === T0 + 600000 && split[5].label === "1", "two tees: groups alternate 1 and 10, pairs go off together");
  const sg = F.planStarts({ groups: 22, plan: { type: "shotgun", waves: 1, waveGap: 300 }, holeNums: NUMS, pars: PARS, first: T0, interval: 10 });
  ok(Object.values(sg).every((s) => s.teeTime === T0), "shotgun: everyone off at the same time");
  // P11 owner rule (supersedes T3's "every group A, B groups on par 5s first"): compress a small field from the back;
  // double holes only when needed, from hole 1 in course order; A/B only on doubled holes.
  const L = (n, extra = {}) => { const r = F.planStarts({ groups: n, plan: { type: "shotgun", waves: 1, waveGap: 300, ...extra }, holeNums: NUMS, pars: PARS, first: T0, interval: 10 }); return Object.keys(r).sort((a, b) => a - b).map((k) => r[k].label).join(","); };
  ok(L(2) === "1,18", `shotgun 2 groups: 1,18 (${L(2)})`);
  ok(L(4) === "1,16,17,18", `shotgun 4 groups: 1,16,17,18 (${L(4)})`);
  ok(L(10) === "1,10,11,12,13,14,15,16,17,18", `shotgun 10 groups: 1,10-18 (${L(10)})`);
  ok(L(18) === NUMS.join(","), "shotgun 18 groups: one per hole, no letters");
  ok(L(19) === "1A,1B," + NUMS.slice(1).join(","), `shotgun 19 groups: double hole 1 (${L(19)})`);
  ok(L(20) === "1A,1B,2A,2B," + NUMS.slice(2).join(","), `shotgun 20 groups: double holes 1 and 2 (${L(20)})`);
  ok(L(22).split(",").filter((x) => /B$/.test(x)).length === 4 && sg[22].label === "18", "shotgun 22 groups: four doubled holes, singles keep bare numbers");
  ok(L(36).split(",").every((x) => /[AB]$/.test(x)), "shotgun 36 groups: every hole doubled (capacity)");
  ok(L(3, { unavailable: [18] }) === "1,16,17", `unavailable hole 18 is skipped (${L(3, { unavailable: [18] })})`);
  ok(F.waveCapacity({ type: "shotgun", unavailable: [18] }, 18) === 34, "capacity drops with an unavailable hole");
  ok(L(1) === "1", "shotgun 1 group: hole 1");
  const nine = F.planStarts({ groups: 3, plan: { type: "shotgun", waves: 1, waveGap: 300 }, holeNums: NUMS.slice(0, 9), pars: PARS.slice(0, 9), first: T0, interval: 10 });
  ok([nine[1], nine[2], nine[3]].map((x) => x.label).join(",") === "1,8,9", "nine-hole shotgun: 1,8,9");
  ok(F.waveCapacity({ type: "shotgun" }, 18) === 36 && F.waveCapacity({ type: "tee" }, 18) === Infinity, "shotgun capacity: 36 groups on 18 holes (A + B)");
  const w2 = F.planStarts({ groups: 6, plan: { type: "tee", waves: 2, waveGap: 300 }, holeNums: NUMS, pars: PARS, first: T0, interval: 10 });
  ok(w2[1].wave === 0 && w2[3].wave === 0 && w2[4].wave === 1 && w2[4].teeTime === T0 + 300 * 60000 && w2[6].teeTime === T0 + 320 * 60000, "two waves: second half of the groups 5 hours later");
  const back9 = F.planStarts({ groups: 2, plan: { type: "split", waves: 1, waveGap: 300 }, holeNums: [10, 11, 12, 13, 14, 15, 16, 17, 18], pars: PARS.slice(9), first: T0, interval: 10 });
  ok(back9[1].label === "10" && back9[2].label === "10" && back9[2].teeTime === T0 + 600000, "nine-hole course: a split start falls back to one tee (hole numbers kept)");
  ok(F.cleanStart({ type: "x", waves: 7 }).type === "tee" && F.cleanStart({ waves: 2 }).waves === 2, "start plan normalized");
  ok(/Shotgun/.test(F.startSummary({ type: "shotgun", waves: 1, waveGap: 300 }, 4, 10)), "start summary text");
}
// ---- play order, counted holes, thru
{
  ok(F.playOrder(NUMS, 10).join(",") === "10,11,12,13,14,15,16,17,18,1,2,3,4,5,6,7,8,9", "play order from the 10th tee wraps to hole 1");
  const bh = T.boardHoles({ holeNums: NUMS, pars: PARS, si: SI });
  const c10 = F.countedHoles(bh, 10, 9).map((h) => h.num);
  ok(c10.join(",") === "10,11,12,13,14,15,16,17,18", "shortened to nine: a 10th-tee group counts 10-18");
  ok(F.countedHoles(bh, 16, 4).map((h) => h.num).join(",") === "1,16,17,18", "shotgun from 16, four holes: 16, 17, 18, 1 (card order kept)");
  ok(F.countedHoles(bh, 1, null).length === 18, "not shortened: every hole counts");
  ok(F.thruLabel(5, false, 10, 1) === "5*" && F.thruLabel(5, false, 1, 1) === "5" && F.thruLabel(18, true, 10, 1) === "F" && F.thruLabel(0, false, 10, 1) === "–", "thru shows * for a non-first-tee start");
}
// ---- board with per-golfer counted holes (shortened shotgun)
{
  const bh = T.boardHoles({ holeNums: NUMS, pars: PARS, si: SI });
  const sc = { a: {}, b: {} };
  for (const n of [10, 11, 12, 13, 14, 15, 16, 17, 18]) sc.a[n] = PARS[n - 1];       // a started on 10: counted nine, all par
  for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9]) sc.b[n] = PARS[n - 1] + (n === 1 ? 1 : 0); // b started on 1: one over
  sc.a[1] = 9; // a's 10th hole of play (hole 1) does not count
  const entries = [
    { pid: "a", name: "A", status: "active", playingHcp: 0, flight: null, penalty: 0, holes: F.countedHoles(bh, 10, 9), start: 10 },
    { pid: "b", name: "B", status: "active", playingHcp: 0, flight: null, penalty: 0, holes: F.countedHoles(bh, 1, 9), start: 1 },
  ];
  const b = T.computeBoard({ holes: bh.slice(0, 9), entries, scores: sc, competition: "gross", breakTies: true });
  const ra = b.rows.find((r) => r.pid === "a"), rb = b.rows.find((r) => r.pid === "b");
  ok(ra.complete && ra.toPar === 0 && ra.thru === 9 && ra.start === 10, "10th-tee golfer complete over 10-18; hole 1 (played later) not counted");
  ok(rb.complete && rb.toPar === 1 && ra.pos === 1 && rb.pos === 2, "each golfer is ranked over their own counted holes");
}
// ---- pairings
{
  const E = Array.from({ length: 12 }, (_, i) => ({ pid: "p" + i, createdAt: i, playingHcp: (i * 7) % 30, flight: (i * 7) % 30 <= 12 ? "A" : "B" }));
  ok(F.pairingBuckets(E, "registration")[0].join() === E.map((e) => e.pid).join(), "entry order");
  const h = F.pairingBuckets(E, "handicap")[0];
  ok(h.every((p, i) => i === 0 || E.find((e) => e.pid === h[i - 1]).playingHcp <= E.find((e) => e.pid === p).playingHcp), "by handicap: ascending playing handicap");
  const r1 = F.pairingBuckets(E, "random", 42)[0], r2 = F.pairingBuckets(E, "random", 42)[0], r3 = F.pairingBuckets(E, "random", 43)[0];
  ok(r1.join() === r2.join() && r1.join() !== r3.join() && [...r1].sort().join() === E.map((e) => e.pid).sort().join(), "random: reproducible from the recorded seed, a permutation of the field");
  const fb = F.pairingBuckets(E, "flight", 1, ["A", "B"]);
  ok(fb.length === 2 && fb[0].every((p) => E.find((e) => e.pid === p).flight === "A") && fb[1].every((p) => E.find((e) => e.pid === p).flight === "B"), "by flight: one bucket per flight, in flight order");
  const asg = F.drawGroupsFrom(fb, 4);
  const groups = {}; for (const [p, g] of Object.entries(asg)) (groups[g] ||= []).push(E.find((e) => e.pid === p).flight);
  ok(Object.values(groups).every((fl) => new Set(fl).size === 1), "no group mixes flights");
  ok(F.balanced(["a", "b", "c", "d", "e"], 4).map((g) => g.length).join() === "3,2", "balanced groups (no lonely single)");
}
// ---- eligibility
{
  const el = F.cleanEligibility({ minIndex: 30, maxIndex: 5, requireIndex: true });
  ok(el.minIndex === 5 && el.maxIndex === 30, "eligibility range normalized (min <= max)");
  ok(F.eligibilityProblem({ minIndex: null, maxIndex: 18, requireIndex: false }, 18.4) === "index-too-high" && F.eligibilityProblem({ minIndex: null, maxIndex: 18, requireIndex: false }, 18) === null, "max index enforced");
  ok(F.eligibilityProblem({ minIndex: 0, maxIndex: null, requireIndex: false }, -1.2) === "index-too-low", "plus index below a minimum of 0 refused");
  ok(F.eligibilityProblem({ minIndex: null, maxIndex: 18, requireIndex: false }, null) === "index-required" && F.eligibilityProblem({ minIndex: null, maxIndex: null, requireIndex: false }, null) === null, "an index limit implies an index is needed");
  ok(/18 or lower/.test(F.eligibilityText({ minIndex: null, maxIndex: 18, requireIndex: false })) && F.eligibilityText(F.DEFAULT_ELIGIBILITY) === null, "eligibility text");
}
// ---- config, templates, duplication
{
  const c = T.cleanConfig({ name: "X", start: { type: "shotgun" }, eligibility: { maxIndex: 20 }, skins: { competition: "gross" }, series: "  Summer   OoM ", prizePlaces: 99 });
  ok(c.start.type === "shotgun" && c.eligibility.maxIndex === 20 && c.skins.competition === "gross" && c.series === "Summer OoM" && c.prizePlaces === 10, "T3 config fields cleaned");
  const old = T.cleanConfig({}, { ...T.DEFAULT_CONFIG, start: undefined, eligibility: undefined, skins: undefined, series: undefined, prizePlaces: undefined });
  ok(old.start.type === "tee" && old.eligibility.maxIndex === null && old.skins === null && old.prizePlaces === 3, "older records get T3 defaults on read");
  const pf = T.cleanConfig({ rounds: 2, cut: { after: 1, mode: "top", value: 5, perFlight: true } });
  ok(pf.cut && pf.cut.perFlight === false, "per-flight cut needs flights");
  const pf2 = T.cleanConfig({ rounds: 2, flights: [{ name: "A", max: 10 }, { name: "B", max: null }], cut: { after: 1, mode: "top", value: 5, perFlight: true } });
  ok(pf2.cut.perFlight === true && /in each flight/.test(T.cutText(pf2.cut)), "per-flight cut kept with flights; stated in the rule");
  const base = T.cleanConfig({ name: "Spring Medal", startsAt: T0, course: { name: "C", holeNums: NUMS, pars: PARS, si: SI } });
  const ch = T.cleanConfig(F.applyTemplate(base, "championship"), base);
  ok(ch.rounds === 2 && ch.cut && ch.format === "both" && ch.name === "Spring Medal" && ch.course.name === "C" && ch.start.type === "split", "template applies rules and keeps name/date/course");
  ok(F.TEMPLATES.length >= 4 && F.TEMPLATES.every((t) => t.name && t.blurb), "templates listed");
  const src = T.cleanConfig({ name: "Club Champs", startsAt: T0, regClosesAt: T0 - 86400000, rounds: 2, laterRounds: [{ startsAt: T0 + 86400000 }], course: { name: "C", holeNums: NUMS, pars: PARS, si: SI }, flights: [{ name: "A", max: 9 }, { name: "B", max: null }] });
  const d = T.cleanConfig(F.duplicateConfig(src, T0 + 365 * 86400000));
  ok(d.name === "Club Champs (copy)" && d.startsAt === T0 + 365 * 86400000 && d.laterRounds[0].startsAt === T0 + 366 * 86400000 && d.regClosesAt === T0 + 364 * 86400000, "duplicate: every date keeps its spacing on the new date");
  ok(d.flights.length === 2 && d.course.name === "C" && T.cleanConfig(F.duplicateConfig(src, null, "Champs 2027")).name === "Champs 2027", "duplicate: rules, flights, course carry over; a new name may be given");
}
// ---- playoffs beyond first
{
  const rows = [
    { pid: "a", status: "active", toPar: -3, complete: true, thru: 18 },
    { pid: "b", status: "active", toPar: -1, complete: true, thru: 18 },
    { pid: "c", status: "active", toPar: -1, complete: true, thru: 18 },
    { pid: "d", status: "active", toPar: 2, complete: true, thru: 18 },
  ];
  ok(T.playoffCandidates(rows).length === 0, "no tie for first");
  ok(T.playoffCandidates(rows, 2).join() === "b,c" && T.playoffCandidates(rows, 3).length === 0, "tie for second found at position 2 (not again at 3)");
  ok(JSON.stringify(T.playoffTies(rows, 3)) === JSON.stringify([{ pos: 2, pids: ["b", "c"] }]), "playoff ties over prize places");
  const br = [{ pid: "a", pos: 1, posLabel: "1", tied: false, decidedBy: null }, { pid: "b", pos: 2, posLabel: "T2", tied: true, decidedBy: null }, { pid: "c", pos: 2, posLabel: "T2", tied: true, decidedBy: null }, { pid: "d", pos: 4, posLabel: "4", tied: false, decidedBy: null }];
  const out = T.applyPlayoffs(br, { id: "x", competition: "net", flight: null, pos: 2, order: ["c", "b"], method: "sudden-death", detail: "", at: 1, by: "x" });
  ok(out.map((r) => r.pid).join() === "a,c,b,d" && out[1].posLabel === "2" && out[2].posLabel === "3", "playoff for second: winner 2nd, runner-up 3rd, order kept around them");
}
// ---- skins
{
  const holes = T.boardHoles({ holeNums: [1, 2, 3], pars: [4, 4, 3], si: [1, 2, 3] });
  const sc = { a: { 1: 4, 2: 5, 3: 3 }, b: { 1: 5, 2: 5, 3: 2 }, c: { 1: 5, 2: 5 } };
  const g = F.computeTourSkins({ holes, entries: [{ pid: "a", name: "A", playingHcp: 0 }, { pid: "b", name: "B", playingHcp: 2 }, { pid: "c", name: "C", playingHcp: 0 }], scores: sc, competition: "gross" });
  ok(g.won.a === 1 && g.won.b === 0 && g.holes[1].tie === 3 && g.holes[2].settled === false && g.settled === 2, "gross skins: outright low wins, ties void (no carry), unfinished hole open");
  const n = F.computeTourSkins({ holes, entries: [{ pid: "a", name: "A", playingHcp: 0 }, { pid: "b", name: "B", playingHcp: 2 }, { pid: "c", name: "C", playingHcp: 0 }], scores: sc, competition: "net", closed: true });
  ok(n.holes[0].tie === 2 && n.won.b === 2, "net skins: strokes on SI 1-2; closed round settles holes with missing scores");
}
// ---- order of merit
{
  const p = F.meritPoints([{ key: "a", pos: 1 }, { key: "b", pos: 2 }, { key: "c", pos: 2 }, { key: "d", pos: 4 }, { key: "e", pos: null }]);
  ok(p.a === 100 && p.b === 72.5 && p.c === 72.5 && p.d === 55 && p.e === undefined, "merit points: ties share the positions' points; WD/MC earn none");
  const st = F.seriesStandings([
    { code: "E1", name: "One", at: 1, rows: [{ key: "a", name: "Ava", pos: 1 }, { key: "b", name: "Ben", pos: 2 }] },
    { code: "E2", name: "Two", at: 2, rows: [{ key: "b", name: "Ben", pos: 1 }, { key: "a", name: "Ava", pos: 2 }, { key: "c", name: "Cal", pos: 3 }] },
  ]);
  ok(st[0].points === 180 && st[1].points === 180 && st[0].posLabel === "T1" && st[2].name === "Cal" && st[2].points === 65, "series standings: points summed, ties labelled");
  ok(st[0].perEvent.E1 != null && st[0].events === 2 && st[0].wins === 1, "series row carries per-event points, events and wins");
}
// ---- match play (shared cup.ts engine + matchStatus language)
{
  const course = { holeNums: NUMS, pars: PARS, si: SI };
  const scores = { a: {}, b: {} };
  for (let h = 1; h <= 14; h++) { scores.a[h] = PARS[h - 1]; scores.b[h] = PARS[h - 1] + (h <= 5 ? 1 : 0); }
  const m = F.matchFromCards({ course, a: { pid: "a", playingHcp: 0 }, b: { pid: "b", playingHcp: 0 }, scores });
  ok(m.status.score === "5&4" && m.status.phase === "final" && m.result.holesPlayed === 14, "gross singles from cards: 5 up with 4 to play is 5&4 (shared engine + language)");
  const m2 = F.matchFromCards({ course, a: { pid: "a", playingHcp: 0 }, b: { pid: "b", playingHcp: 4 }, scores });
  ok(m2.status.phase === "live" && m2.status.score === "2 UP" && m2.result.holeResults[11] === "B" && m2.result.holeResults[1] === "halve", "net: strokes on SI 1-4 halve holes 2 and 5 and win 12 for the higher handicap (2 UP)");
  const m3 = F.matchFromCards({ course, a: { pid: "a", playingHcp: 0 }, b: { pid: "b", playingHcp: 8 }, scores, allowance: 50 });
  ok(m3.status.score === "2 UP", "allowance 50 % of an 8 difference = 4 strokes");
}
// ---- brackets
{
  ok(F.bracketOrder(8).join() === "1,8,4,5,2,7,3,6", "8-seed bracket order (1 v 8, 4 v 5 ...)");
  const r1 = F.seedBracket(["s1", "s2", "s3", "s4", "s5", "s6"]);
  ok(r1.length === 4 && r1[0].a === "s1" && r1[0].bye && r1[0].winner === "s1" && r1.filter((m) => m.bye).length === 2, "6 seeds: top two seeds get byes");
  r1[1].winner = r1[1].a; r1[2].winner = r1[2].b; r1[3].winner = r1[3].a;
  const r2 = F.nextBracketRound(r1);
  ok(r2.length === 2 && r2[0].a === "s1" && r2[0].round === 2, "next round from winners");
  ok(F.bracketRounds(6) === 3 && F.bracketRoundName(3, 3) === "Final" && F.bracketRoundName(2, 3) === "Semi-finals", "round names");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
