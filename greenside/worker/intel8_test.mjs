// [INTEL8] Unified course intelligence — correctness and privacy (pure). Reviewer finding (Package 8): the INTEL-NAV
// group rule merged two different playing groups on a few shared identified accounts plus approximate time windows.
// This suite reproduces that case against the INTEL-NAV rule (kept here verbatim as OLD_RULE), then proves the new
// association model: proportion of BOTH groups' identified members, same physical course (facility + course id),
// consistent hole-by-hole timing, stable event association, honest "uncertain" marking; plus split / shotgun start
// attribution, multi-course facilities, child-round codes past R8, stable anonymous TV numbers, provenance in merged
// views and protected per-club aliases.
// Build + run from greenside/:
//   npx esbuild worker/_intel8_entry.ts --bundle --format=esm --outfile=intel8_bundle.mjs
//   node worker/intel8_test.mjs
import {
  DEFAULT_PACE, computeField, resolveFacilities, cupFieldRounds, tvKeys, assignTracking, tvPayload, layoutOf, inferStartPos,
  projectionDedup, assessPair, intelSummary, fieldCounts, groupTokens, groupWindow, OVERLAP_SLACK_MS, HOLE_CONTRA_MS, MIN_ALIGN_SINGLE,
  hmacAlias, legacyPaceAlias, scrubCodes, unalias, childCodes, TOUR_CHILD_MAX,
} from "../intel8_bundle.mjs";

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const MIN = 60000, NOW = Date.UTC(2026, 11, 17, 18, 0, 0);
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 4, 5, 4, 4, 3, 4, 5];
const course18 = PARS.map((par, i) => ({ num: i + 1, par, si: i + 1 }));
const LAT = 43.07, LNG = -89.4;
const T0 = NOW - 70 * MIN;
// Recorded progression: `holes` holes from `startHole`, 15 min per hole, beginning at t0.
const progOf = (holes = 4, t0 = T0, startHole = 1) => {
  const h = {};
  for (let i = 0; i < holes; i++) { const n = ((startHole - 1 + i) % 18) + 1; h[String(n)] = { s: t0 + (i * 15 + 10) * MIN, c: t0 + (i * 15 + 14) * MIN }; }
  return { h, first: t0 + 10 * MIN, upd: t0 + ((holes - 1) * 15 + 14) * MIN };
};
const scoresFor = (pids, holes, startHole = 1) => Object.fromEntries(pids.map((p) => [p, Object.fromEntries(Array.from({ length: holes }, (_, i) => [((startHole - 1 + i) % 18) + 1, 4]))]));
// One projection with one group. ids: pid -> account token (identified members); pids without one are guests.
const proj = (code, src, g, pids, ids, o = {}) => ({
  code, src, _ref: o._ref || code, _auth: o._auth ?? 1, paceOnly: (o._auth ?? 1) === 1, startsAt: o.startsAt ?? null, createdAt: (o.t0 ?? T0) - 5 * MIN, positions: o.positions || {},
  state: { course: course18, lat: o.lat ?? LAT, lng: LNG, courseName: o.courseName || "Riverside", players: pids.map((p) => ({ id: p, name: p, group: g })), scores: scoresFor(pids, o.holes ?? 4, o.startHole ?? 1), ...(o.courseId ? { courseId: o.courseId } : {}), ...(o.tourParent ? { tourParent: o.tourParent } : {}), ...(o.groupStarts ? { groupStarts: o.groupStarts } : {}) },
  progress: { [g]: o.prog || progOf(o.holes ?? 4, o.t0 ?? T0, o.startHole ?? 1) }, _ids: Object.fromEntries(Object.entries(ids)),
});
const dd = (rs) => projectionDedup(resolveFacilities(rs));

// The INTEL-NAV rule, verbatim in substance: same facility, >= 1 shared token and >= half the SMALLER group, windows
// overlapping with a 30-minute slack. Used only to reproduce the reviewer's finding.
function OLD_RULE(ra, ga, rb, gb) {
  if (!ra.facility || ra.facility !== rb.facility) return false;
  const A = groupTokens(ra, ga), B = groupTokens(rb, gb);
  let shared = 0; for (const t of B) if (A.has(t)) shared++;
  if (!shared || shared * 2 < Math.min(A.size, B.size)) return false;
  const [a0, a1] = groupWindow(ra, ga), [b0, b1] = groupWindow(rb, gb);
  return !!(a0 && b0) && !(a0 > b1 + 30 * MIN || b0 > a1 + 30 * MIN);
}
const oldFolds = (a, b) => { const [x, y] = resolveFacilities([a, b]); return OLD_RULE(x, Object.keys(x.progress)[0], y, Object.keys(y.progress)[0]); };

// ================= 1. The reviewer's reproduced case =================
{
  // A club outing four-ball (four identified members) and, 12 minutes behind it, a different group: an everyday round
  // that W hosts for two guests and shares signed in (W's account is its only identified member). The INTEL-NAV rule
  // folded the everyday group into the outing: one shared account was "half the smaller group" (1 of 1).
  const A = proj("OUTA", "outing", "1", ["w", "x", "y", "z"], { w: "a:W", x: "a:X", y: "a:Y", z: "a:Z" }, { _auth: 2 });
  const B = proj("EVDB", "everyday", "\u2014", ["h", "g1", "g2"], { h: "a:W" }, { t0: T0 + 12 * MIN });
  ok(oldFolds(A, B) === true, "reproduced: the INTEL-NAV rule merges the outing four-ball and a different group behind it on ONE shared account");
  const d = dd([A, B]);
  ok(d.rounds.length === 2 && d.info.groups === 0, `new rule: both groups kept (${d.rounds.length} rounds, ${d.info.groups} folded)`);
  ok(d.info.uncertain === 1 && d.info.possible[0].reason === "partial-participation", `the association is marked uncertain, not proven (${JSON.stringify(d.info.possible)})`);
  const f = computeField(d.rounds, DEFAULT_PACE, NOW, null);
  const c = fieldCounts(d.rounds, f.groups);
  ok(c.groups === 2 && c.golfers === 6, `counts: two groups; the shared account once, its guests counted (${JSON.stringify(c)})`);
  const s = intelSummary(d.rounds, f.groups, f.bottlenecks, {}, d.info);
  ok(s.groups.every((g) => g.assoc === "uncertain") && s.groups.find((g) => g.src === "outing").maybe.includes("everyday"), "staff summary: both groups say 'uncertain', each naming the other format");
  ok(s.groups.every((g) => g.also.length === 0), "nothing claims a proven 'also scored as'");

  // "A few shared accounts": two of a four-ball also appear in a league pairing teeing 25 minutes later.
  const L = proj("LGB", "league", "\u2014", ["q", "r"], { q: "a:X", r: "a:Y" }, { t0: T0 + 25 * MIN });
  ok(oldFolds(A, L) === true, "reproduced: two shared accounts (half the smaller group) and a 25-minute gap fold under the INTEL-NAV rule");
  const d2 = dd([A, L]);
  ok(d2.rounds.length === 2 && d2.info.groups === 0 && !d2.info.uncertain, "new rule: the hole-by-hole times differ by 25 min (> HOLE_CONTRA), so these are two groups; nothing is folded or marked");
  ok(HOLE_CONTRA_MS === 20 * MIN && OVERLAP_SLACK_MS === 10 * MIN && MIN_ALIGN_SINGLE === 3, "thresholds: contradiction 20 min, window slack 10 min, 3 aligned holes for a single shared golfer");
}

// ================= 2. Successive and unrelated groups on one shared golfer =================
{
  // Cup singles in the morning (18 holes, done 11:44), the same golfer's everyday round from 12:05.
  const amT0 = NOW - 6 * 60 * MIN;
  const cup = proj("CUPS", "cup", "m1", ["m1.acct_G", "m1.acct_O"], { "m1.acct_G": "a:G", "m1.acct_O": "a:O" }, { _ref: "cup:CUPS#AM", t0: amT0, holes: 18 });
  const pmT0 = amT0 + (17 * 15 + 14) * MIN + 11 * MIN; // first afternoon stamp 21 min after the match's last stamp
  const evd = proj("EVPM", "everyday", "\u2014", ["p1", "p2"], { p1: "a:G" }, { t0: pmT0 });
  ok(oldFolds(cup, evd) === true, "reproduced: a morning Cup match and the afternoon everyday round fold under the 30-minute slack");
  const d = dd([cup, evd]);
  ok(d.rounds.length === 2 && d.info.groups === 0 && !d.info.uncertain, "new rule: successive groups are never associated");
  ok(assessPair(...[resolveFacilities([cup, evd])].flatMap(([a, b]) => [a, "m1", b, "\u2014"])).reason === "not-simultaneous", "reason: not simultaneous");
  // Simultaneous on different tees of a split start (1st and 10th), one shared account: two groups.
  const t1 = proj("SPA", "outing", "1", ["a", "b"], { a: "a:Q", b: "a:R" }, { _auth: 2 });
  const t10 = proj("SPB", "everyday", "\u2014", ["c", "e"], { c: "a:Q" }, { startHole: 10 });
  const x = resolveFacilities([t1, t10]);
  ok(assessPair(x[0], "1", x[1], "\u2014").reason === "different-start-hole", "split start: simultaneous first holes on different tees are two groups");
  // Two sessions of the same Cup (stable association: different matches of one event) never associate.
  const s1 = proj("CUPZ", "cup", "m1", ["m1.acct_A", "m1.acct_B"], { "m1.acct_A": "a:A", "m1.acct_B": "a:B" }, { _ref: "cup:CUPZ#Fourball" });
  const s2 = proj("CUPZ", "cup", "m7", ["m7.acct_A", "m7.acct_B"], { "m7.acct_A": "a:A", "m7.acct_B": "a:B" }, { _ref: "cup:CUPZ#Singles" });
  const y = resolveFacilities([s1, s2]);
  ok(assessPair(y[0], "m1", y[1], "m7").reason === "same-event", "two matches of one Cup are different stable groups (same-event)");
  // Tournament round 1 and its round-2 child: same event.
  const r1 = proj("TOURQ", "tournament", "1", ["t1"], { t1: "a:T" }, { _auth: 2 });
  const r2 = proj("TOURQR2", "tournament", "1", ["t1"], { t1: "a:T" }, { _auth: 2, tourParent: "TOURQ" });
  const z = resolveFacilities([r1, r2]);
  ok(assessPair(z[0], "1", z[1], "1").reason === "same-event" && dd([r1, r2]).rounds.length === 2, "a tournament round and its child round never associate");
}

// ================= 3. Guest-only groups are preserved =================
{
  const outing = { ...proj("GSTO", "outing", "1", ["x", "y"], { x: "a:X", y: "a:Y" }, { _auth: 2 }) };
  outing.state = { ...outing.state, players: [...outing.state.players, { id: "g1", name: "Guest", group: "2" }, { id: "g2", name: "Guest 2", group: "2" }], scores: { ...outing.state.scores, ...scoresFor(["g1", "g2"], 4) } };
  outing.progress = { ...outing.progress, "2": progOf(4, T0 + 9 * MIN) };
  const dup = proj("GSTE", "everyday", "\u2014", ["p1", "p2"], { p1: "a:X", p2: "a:Y" }, {});
  const guests = proj("GSTG", "everyday", "\u2014", ["n1", "n2", "n3"], {}, { t0: T0 + 1 * MIN });
  const d = dd([outing, dup, guests]);
  const gs = d.rounds.flatMap((r) => [...new Set(r.state.players.map((p) => `${r.code}:${p.group}`))]);
  ok(d.info.groups === 1 && !gs.includes("GSTE:\u2014"), `the proven duplicate is folded into the outing (${gs})`);
  ok(gs.includes("GSTO:2") && gs.includes("GSTG:\u2014"), "the outing's guest group and an all-guest everyday group are both preserved");
  const f = computeField(d.rounds, DEFAULT_PACE, NOW, null);
  ok(fieldCounts(d.rounds, f.groups).groups === 3 && fieldCounts(d.rounds, f.groups).golfers === 7, `3 groups, 7 golfers (${JSON.stringify(fieldCounts(d.rounds, f.groups))})`);
}

// ================= 4. Genuine dual projections are still prevented =================
{
  // A league round and an everyday round of the SAME group, both shared by the same golfer from two phones
  // (stamps a couple of minutes apart).
  const lg = proj("LGX", "league", "\u2014", ["l1", "l2"], { l1: "a:L" }, {});
  const shift = (p, ms) => ({ ...p, h: Object.fromEntries(Object.entries(p.h).map(([k, v]) => [k, { s: v.s + ms, c: v.c + ms }])), first: p.first + ms, upd: p.upd + ms });
  const ev = proj("EVX", "everyday", "\u2014", ["e1", "e2"], { e1: "a:L" }, { prog: shift(progOf(4), 2 * MIN) });
  let d = dd([ev, lg]);
  ok(d.rounds.length === 1 && d.rounds[0].src === "league" && d.info.groups === 1 && d.info.merged[0].evidence === "proven", `league + everyday of one group: counted once as the league round (${d.rounds.map((r) => r.src)})`);
  // A Cup match also kept as an everyday round: uncertain after one hole, proven after three.
  const cup = (holes) => proj("CUPD", "cup", "m1", ["m1.acct_H", "m1.acct_K"], { "m1.acct_H": "a:H", "m1.acct_K": "a:K" }, { _ref: "cup:CUPD#Singles", holes });
  const evd = (holes) => proj("EVDD", "everyday", "\u2014", ["p1", "p2"], { p1: "a:H" }, { holes, prog: shift(progOf(holes), MIN) });
  d = dd([evd(1), cup(1)]);
  ok(d.rounds.length === 2 && d.info.groups === 0 && d.info.uncertain === 1 && d.info.possible[0].reason === "progression-unconfirmed", `after one hole: both kept, marked uncertain (${JSON.stringify(d.info)})`);
  const f1 = computeField(d.rounds, DEFAULT_PACE, NOW, null);
  ok(f1.groups.length === 2 && f1.groups.every((g) => !g.blockedByKey) && !f1.bottlenecks.length, "possibly one group: never reported as holding itself up (no spacing / congestion between the pair)");
  ok(!JSON.stringify(d.rounds.map((r) => Object.keys(r).filter((k) => !k.startsWith("_")))).includes("maybeKeys"), "the pair's internal keys travel only in server-only fields");
  const keys1 = tvKeys(d.rounds, NOW);
  const reg1 = assignTracking({}, keys1, NOW, () => 0.37);
  const cupNo = reg1.map["CUPD:m1"];
  d = dd([evd(3), cup(3)]);
  ok(d.rounds.length === 1 && d.rounds[0].src === "cup" && d.info.groups === 1 && !d.info.uncertain, "after three aligned holes: proven, counted once as the Cup match");
  const reg2 = assignTracking(reg1.reg, tvKeys(d.rounds, NOW + MIN), NOW + MIN, () => 0.91);
  ok(reg2.map["CUPD:m1"] === cupNo && Object.keys(reg2.map).length === 1, `TV: the kept group's anonymous number is unchanged across the transition (${cupNo})`);
  // Kept side is time-stable: same rank -> the club's own projection, then the object key (never the stamp count).
  const o1 = proj("ZZOWN", "outing", "1", ["a", "b"], { a: "a:1", b: "a:2" }, { _auth: 2, holes: 2 });
  const o2 = proj("AASHR", "outing", "1", ["c", "e"], { c: "a:1", e: "a:2" }, { holes: 6 });
  d = dd([o2, o1]);
  ok(d.rounds.length === 1 && d.rounds[0].code === "ZZOWN", "same format: the club-owned projection is kept even though the shared one has more stamps (stable TV key)");
}

// ================= 5. Provenance survives a merge =================
{
  // An owned outing with a validated GPS fix absorbs an everyday duplicate: the kept group's position stays
  // "measured" from ITS OWN fix; the duplicate's score-entry stamps are not blended in or relabelled.
  const own = proj("PRVO", "outing", "1", ["x", "y"], { x: "a:X", y: "a:Y" }, { _auth: 2, startsAt: T0, positions: { x: { lat: LAT, lng: LNG, hole: 5, acc: 6, ts: NOW - 20000 } } });
  const ev = proj("PRVE", "everyday", "\u2014", ["p1", "p2"], { p1: "a:X", p2: "a:Y" }, { holes: 6 });
  const d = dd([own, ev]);
  const f = computeField(d.rounds, DEFAULT_PACE, NOW, null);
  const s = intelSummary(d.rounds, f.groups, f.bottlenecks, {}, d.info).groups[0];
  ok(d.rounds.length === 1 && s.assoc === "proven" && s.also.includes("everyday"), "merged: one group, proven, records the everyday projection");
  ok(s.paceEvidence === "score-entry" && s.thru === 4 && s.clockEvidence === "scheduled", `merged view keeps the kept projection's own evidence (thru ${s.thru}, pace ${s.paceEvidence}, clock ${s.clockEvidence}); the absorbed 6 holes are not blended in`);
  const evOnly = computeField(resolveFacilities([ev]), DEFAULT_PACE, NOW, null);
  const se = intelSummary([ev], evOnly.groups, evOnly.bottlenecks, {}, { objects: 0, groups: 0, merged: [] }).groups[0];
  ok(se.holeEvidence === "estimate" && se.paceEvidence !== "measured" && se.clockEvidence === "score-entry", "a shared projection alone: estimated position, score-entry clock, never measured");
}

// ================= 6. Split starts / shotgun: starting-hole attribution =================
{
  const lay = layoutOf(course18);
  ok(inferStartPos(progOf(3, T0, 10), lay) === 10, "progression from the 10th tee infers start 10");
  ok(inferStartPos(progOf(3, T0, 1), lay) === 0, "a 1st-tee start is the default (nothing inferred)");
  const back = { h: { "2": { s: T0 + 10 * MIN }, "3": { s: T0 + 25 * MIN }, "4": { s: T0 + 40 * MIN }, "1": { s: T0 + 42 * MIN } } };
  ok(inferStartPos(back, lay) === 0, "hole 1 entered late (scored 2,3,4 then 1): not mistaken for a 2nd-tee start");
  const late = { h: { "5": { s: T0 + 10 * MIN }, "6": { s: T0 + 25 * MIN }, "1": { s: T0 + 26 * MIN }, "2": { s: T0 + 27 * MIN }, "3": { s: T0 + 28 * MIN }, "4": { s: T0 + 29 * MIN } } };
  ok(inferStartPos({ h: { "3": { c: T0 + 40 * MIN } } }, lay, [1, 2, 3]) === 0, "partial stamps (a shared round passes on only stamps since the share): a lone hole-3 stamp of a group that scored 1-3 is not a 3rd-tee start");
  ok(inferStartPos(progOf(3, T0, 10), lay, [10, 11, 12]) === 10, "scores on 10-12 confirm the 10th-tee start");
  ok(inferStartPos(late, lay) === 0, "holes 1-4 back-filled after 5-6 on a 1st-tee start: the 1st-tee route fits better, nothing inferred");
  // A shared Cup match on a two-tee start: Cup matches carry no start label.
  const cup = { name: "Cup", sessions: [{ id: "s", name: "Singles" }], course: { name: "Riverside", lat: LAT, lng: LNG, holes: course18 },
    matches: [{ id: "m1", sessionId: "s", format: "singles", sideA: ["a"], sideB: ["b"], scores: { a: [4, 4, 4, null, null, null, null, null, null, 4, 4, 4], b: [] } }, { id: "m2", sessionId: "s", format: "singles", sideA: ["c"], sideB: ["d"], scores: { c: [4, 4, 4], d: [] } }] };
  const pos = (n) => n; // Cup stamps are keyed by hole POSITION
  const cp = { m1: { h: { [pos(10)]: { s: T0 + 10 * MIN, c: T0 + 14 * MIN }, [pos(11)]: { s: T0 + 25 * MIN, c: T0 + 29 * MIN }, [pos(12)]: { s: T0 + 40 * MIN, c: T0 + 44 * MIN } } }, m2: progOf(3) };
  const rs = resolveFacilities(cupFieldRounds(cup, cp, "SPLITC"));
  // Hole 1-3 scores on m1 are a typo'd backfill; position comes from what was recorded (thru counts scored holes).
  rs[0].state.scores = { "m1.a": { 10: 4, 11: 4, 12: 4 }, "m2.c": { 1: 4, 2: 4, 3: 4 } };
  const f = computeField(rs, DEFAULT_PACE, NOW, null);
  const by = Object.fromEntries(f.groups.map((g) => [g.groupId, g]));
  ok(by.m1.curHole === 13 && by.m2.curHole === 4, `two-tee Cup start: match 1 on 13 (10th tee), match 2 on 4 (${by.m1.curHole}/${by.m2.curHole})`);
  const s = intelSummary(rs, f.groups, f.bottlenecks, {}, { objects: 0, groups: 0, merged: [] });
  ok(s.groups.find((g) => g.key.endsWith(":m1")).startEvidence === "progression" && s.groups.find((g) => g.key.endsWith(":m2")).startEvidence === "default", "start provenance: progression vs default");
  ok(!by.m1.blockedByKey && !by.m2.blockedByKey, "groups on opposite nines are not 'held up' by each other");
  // Explicit tee-sheet start wins over progression.
  const out = proj("TSO", "outing", "1", ["a"], {}, { _auth: 2, startHole: 10, groupStarts: { "1": "10" } });
  const fo = computeField(resolveFacilities([out]), DEFAULT_PACE, NOW, null);
  const so = intelSummary([out], fo.groups, fo.bottlenecks, {}, { objects: 0, groups: 0, merged: [] }).groups[0];
  ok(so.startEvidence === "tee-sheet" && fo.groups[0].curHole === 14, `tee-sheet start: hole 14, provenance tee-sheet (${fo.groups[0].curHole}/${so.startEvidence})`);
}

// ================= 7. Multi-course facilities: course attribution =================
{
  const north = proj("NOR", "outing", "1", ["a", "b"], { a: "a:A", b: "a:B" }, { _auth: 2, courseId: "c_north", courseName: "Oak Hills" });
  const south = proj("SOU", "everyday", "\u2014", ["p1", "p2"], { p1: "a:A", p2: "a:B" }, { courseId: "c_south", courseName: "Oak Hills" });
  const rs = resolveFacilities([north, south]);
  ok(rs[0].facility !== rs[1].facility && rs[0].facility.startsWith(rs[1].facility.split("|")[0]), `two courses of one club get two keys (${rs[0].facility} / ${rs[1].facility})`);
  ok(assessPair(rs[0], "1", rs[1], "\u2014").reason === "different-course" && dd([north, south]).rounds.length === 2, "same golfers on North and South are never associated (identical timing notwithstanding)");
  const pre = [{ ...north, facility: "club:oak" }, { ...south, facility: "club:oak" }]; // a caller-supplied shared facility key
  ok(assessPair(pre[0], "1", pre[1], "\u2014").reason === "different-course", "defence in depth: even on one facility key, two catalog course ids are two courses");
  const f = computeField(rs, DEFAULT_PACE, NOW, null);
  ok(f.groups.every((g) => !g.blockedByKey && !g.ahead), "North #5 and South #5 are not spaced against each other");
  const one = resolveFacilities([proj("ONE1", "outing", "1", ["a"], {}, { courseId: "c_one" }), proj("ONE2", "everyday", "\u2014", ["b"], {}, { courseId: "c_one" })]);
  ok(one[0].facility === one[1].facility && !one[0].facility.includes("|"), "a single-course facility keeps its plain key (tracking and spacing unchanged)");
  // Nine-hole layouts on one facility that share no holes are different courses too.
  const front = { ...proj("NF", "outing", "1", ["a"], { a: "a:A" }), state: { ...proj("NF", "outing", "1", ["a"], {}).state, course: course18.slice(0, 9) } };
  const backN = { ...proj("NB", "everyday", "\u2014", ["b"], { b: "a:A" }), state: { ...proj("NB", "everyday", "\u2014", ["b"], {}).state, course: course18.slice(9) } };
  const fb = resolveFacilities([front, backN]);
  ok(assessPair(fb[0], "1", fb[1], "\u2014").reason === "different-course", "front-nine and back-nine loops with no common hole are different courses");
  // Multi-course Cup: each session's catalog course id travels with its projection.
  const cup2 = { name: "Two-course Cup", sessions: [{ id: "a", name: "AM", courseId: "c1" }, { id: "b", name: "PM", courseId: "c2" }],
    courses: { c1: { name: "Oak Hills North", catalogCourseId: "c_north", lat: LAT, lng: LNG, holes: course18 }, c2: { name: "Oak Hills South", catalogCourseId: "c_south", lat: LAT, lng: LNG, holes: course18 } },
    matches: [{ id: "m1", sessionId: "a", format: "singles", sideA: ["x"], sideB: ["y"], scores: { x: [4], y: [4] } }, { id: "m2", sessionId: "b", format: "singles", sideA: ["u"], sideB: ["v"], scores: { u: [4], v: [4] } }] };
  const cr = resolveFacilities(cupFieldRounds(cup2, {}, "MC2"));
  ok(cr.length === 2 && cr[0].state.courseId === "c_north" && cr[1].state.courseId === "c_south" && cr[0].facility !== cr[1].facility, "multi-course Cup at one club: each session on its own course key");
}

// ================= 8. Tournament child rounds past R8 =================
{
  ok(TOUR_CHILD_MAX >= 8 && childCodes("tq1", 12).length === 11 && childCodes("tq1", 12)[10].code === "TQ1R12", "children R2..R12 are all listed (R9+ no longer dropped)");
  ok(childCodes("TQ1", 500).length === TOUR_CHILD_MAX - 1 && childCodes("TQ1", 1).length === 0 && childCodes("TQ1", NaN).length === 0, "bounded: a corrupt round count cannot fan out; one round has no children");
}

// ================= 9. TV numbers: stable and anonymous across sources =================
{
  const rs = dd([
    proj("TVO", "outing", "1", ["o1"], { o1: "a:O1" }, { _auth: 2 }), proj("TVL", "league", "\u2014", ["l1"], { l1: "a:L1" }, { t0: T0 + 30 * MIN }),
    proj("TVE", "everyday", "\u2014", ["e1"], { e1: "a:E1" }, { t0: T0 + 45 * MIN }), proj("TVC", "cup", "m1", ["m1.acct_C"], { "m1.acct_C": "a:C" }, { _ref: "cup:TVC#S", t0: T0 + 60 * MIN }),
  ]).rounds;
  let reg = assignTracking({}, tvKeys(rs, NOW), NOW, () => 0.5);
  const first = { ...reg.map };
  for (let i = 1; i <= 5; i++) reg = assignTracking(reg.reg, tvKeys(rs, NOW + i * 5 * MIN), NOW + i * 5 * MIN, () => Math.random());
  ok(JSON.stringify(reg.map) === JSON.stringify(first) && new Set(Object.values(first)).size === 4, "four formats, four numbers, unchanged over five polls");
  const f = computeField(rs, DEFAULT_PACE, NOW, null);
  const tv = tvPayload(f.groups, f.bottlenecks, reg.map, "Riverside", DEFAULT_PACE, NOW);
  ok(!/TVO|TVL|TVE|TVC|acct_|"o1"|a:O1|S[0-9A-F]{10}/.test(JSON.stringify(tv)), "TV payload: no codes, aliases, account tokens or player ids for any source");
}

// ================= 10. Protected per-club aliases =================
{
  const K1 = "11".repeat(32), K2 = "22".repeat(32);
  const a1 = await hmacAlias(K1, "abc123"), a1b = await hmacAlias(K1, "ABC123"), a2 = await hmacAlias(K2, "ABC123");
  ok(/^S[0-9A-F]{10}$/.test(a1) && a1 === a1b, `alias format unchanged and stable for the club (${a1})`);
  ok(a1 !== a2, "unlinkable across clubs: two club keys give unrelated aliases for the same code");
  const leg = await legacyPaceAlias("org_1", "ABC123");
  ok(a1 !== leg, "not the INTEL-NAV public-input hash (that one is computable by anyone who knows the code and club id)");
  ok(await hmacAlias(K1, "ABC124") !== a1, "different codes, different aliases");
  const scrub = scrubCodes({ key: "ABC123:1", ABC123: 5, list: ["ABC123"] }, new Map([["ABC123", a1]]));
  ok(JSON.stringify(scrub) === JSON.stringify({ key: a1 + ":1", [a1]: 5, list: [a1] }), "scrub replaces values, keys and '<code>:' prefixes");
  // Without a club key (store unavailable) the alias is random per call: never a code, never derivable.
  const u1 = await unalias("org_1", [{ code: "ABC123" }], leg); // no club store bound in this pure test
  ok(u1 === "ABC123", "inbound: a legacy alias still resolves to the club's own shared code during the transition");
}

console.log(`INTEL8 unified intelligence correctness + privacy (unit): ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
