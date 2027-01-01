// [INTEL-NAV] Unified course intelligence — pure parity + de-duplication suite (src/lib/intelDedup.ts with the shared
// field / pace engine). Every format (club outing, private outing, tournament round, league round, Ryder Cup match,
// everyday group) feeds the SAME operational insights, and overlapping projections of the same play count once.
// Build + run from greenside/:
//   npx esbuild worker/_intel_entry.ts --bundle --format=esm --outfile=intel_bundle.mjs
//   node worker/intelnav_unit_test.mjs
import {
  DEFAULT_PACE, computeField, resolveFacilities, cupFieldRounds, tvKeys, assignTracking, tvPayload,
  projectionDedup, intelSummary, fieldCounts, evidenceOf, EVIDENCE_LABEL, SRC_RANK, OVERLAP_SLACK_MS,
} from "../intel_bundle.mjs";

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const MIN = 60000, NOW = Date.UTC(2026, 11, 17, 18, 0, 0);
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 4, 5, 4, 4, 3, 4, 5];
const course18 = PARS.map((par, i) => ({ num: i + 1, par, si: i + 1 }));
const LAT = 43.07, LNG = -89.4;
const T0 = NOW - 70 * MIN; // tee time
// The same physical play: 4 holes finished, one stamp per hole (score submission times), 15 min per hole.
const progOf = (holes = 4, t0 = T0, startHole = 1, nums = null) => {
  const h = {};
  for (let i = 0; i < holes; i++) { const n = nums ? nums[(startHole - 1 + i) % nums.length] : ((startHole - 1 + i) % 18) + 1; h[String(n)] = { s: t0 + (i * 15 + 10) * MIN, c: t0 + (i * 15 + 14) * MIN }; }
  return { h, first: t0 + 10 * MIN, upd: t0 + ((holes - 1) * 15 + 14) * MIN };
};
const scoresFor = (pids, holes, startHole = 1, nums = null) => Object.fromEntries(pids.map((p) => [p, Object.fromEntries(Array.from({ length: holes }, (_, i) => [nums ? nums[(startHole - 1 + i) % nums.length] : ((startHole - 1 + i) % 18) + 1, 4]))]));
const round = (over) => ({ startsAt: T0, createdAt: T0 - 30 * MIN, positions: {}, ...over });
const groupRound = (code, src, g, pids, extra = {}) => round({
  code, src, _ref: code, _auth: extra._auth ?? 2,
  state: { course: course18, lat: LAT, lng: LNG, courseName: "Riverside", players: pids.map((p) => ({ id: p, name: p, group: g })), scores: scoresFor(pids, 4) },
  progress: { [g]: progOf(4) }, ...extra,
});

// ================= 1. Parity: every format produces the same verdict for the same play =================
{
  const formats = {
    outing: groupRound("OUT1", "outing", "1", ["o1", "o2"]),
    privateOuting: groupRound("PRV1", "outing", "1", ["v1", "v2"], { paceOnly: true, _auth: 1, startsAt: null }),
    tournament: groupRound("TRN1", "tournament", "1", ["t1", "t2"]),
    league: groupRound("LGE1", "league", "\u2014", ["l1", "l2"], { paceOnly: true, _auth: 1, startsAt: null }),
    everyday: groupRound("EVD1", "everyday", "\u2014", ["e1", "e2"], { paceOnly: true, _auth: 1, startsAt: null }),
  };
  // Ryder Cup: one singles match through the real Cup adapter (positions -> hole numbers).
  const cup = { name: "Club Cup", createdAt: T0 - 30 * MIN, sessions: [{ id: "s1", name: "Singles" }], course: { name: "Riverside", lat: LAT, lng: LNG, holes: course18 },
    matches: [{ id: "m1", sessionId: "s1", format: "singles", sideA: ["acct_A1"], sideB: ["acct_B1"], scores: { acct_A1: [4, 4, 4, 4], acct_B1: [4, 4, 4, 4] } }] };
  const cupProg = { m1: { h: Object.fromEntries(Object.entries(progOf(4).h).map(([n, v]) => [String(Number(n)), v])), first: progOf(4).first, upd: progOf(4).upd } };
  formats.cup = cupFieldRounds(cup, cupProg, "CUP1").map((r) => ({ ...r, _ref: "cup:CUP1#" + r.name, _auth: 1 }))[0];
  ok(!!formats.cup && formats.cup.src === "cup", "Ryder Cup match adapts to a field round");
  const verdict = {};
  for (const [name, r] of Object.entries(formats)) {
    // Each format alone on the course: the verdict must not depend on the organizer or the format.
    const f = computeField(resolveFacilities([r]), DEFAULT_PACE, NOW, null);
    const g = f.groups[0];
    const s = intelSummary([r], f.groups, f.bottlenecks, {}, { objects: 0, groups: 0, merged: [] }).groups[0];
    verdict[name] = { hole: s.hole, thru: s.thru, paceEvidence: s.paceEvidence, holeEvidence: s.holeEvidence, status: g.status };
  }
  const holes = new Set(Object.values(verdict).map((v) => v.hole));
  const thrus = new Set(Object.values(verdict).map((v) => v.thru));
  ok(holes.size === 1 && [...holes][0] === 5, `every format reports the same current hole (${JSON.stringify(verdict)})`);
  ok(thrus.size === 1 && [...thrus][0] === 4, "every format reports the same holes completed");
  ok(Object.values(verdict).every((v) => v.paceEvidence === "score-entry" && v.holeEvidence === "estimate"), "pace from score-entry timing and an estimated position in every format (never 'measured')");
  ok(Object.values(verdict).every((v) => v.status !== "unknown"), "every format gets a pace verdict (no format is left without operational insight)");

  // All six together on one course: each format contributes exactly once.
  const all = resolveFacilities(Object.values(formats));
  const dd = projectionDedup(all);
  ok(dd.info.objects === 0 && dd.info.groups === 0 && dd.rounds.length === 6, "six different formats with different golfers: nothing is folded");
  const f = computeField(dd.rounds, DEFAULT_PACE, NOW, null);
  const c = fieldCounts(dd.rounds, f.groups);
  // P15: an everyday group is not an event, so six formats are six groups in five events
  ok(c.groups === 6 && c.events === 5 && c.golfers === 12, `counts: 6 groups, 5 events, 12 golfers (${JSON.stringify(c)})`);
  ok(["outing", "tournament", "league", "cup", "everyday"].every((s) => c.bySource[s]?.groups >= 1) && c.bySource.outing.groups === 2, "by source: every format present, the two outings (club + private) under Outing");
  // Group spacing / bottlenecks are computed across formats on one facility.
  ok(new Set(f.groups.map((g) => g.courseKey)).size === 1, "all formats share one facility key (spaced against each other)");
  // TV: one anonymous number per group, no codes, no names.
  const keys = tvKeys(dd.rounds, NOW);
  const reg = assignTracking({}, keys, NOW, () => 0.5);
  const tv = tvPayload(f.groups, f.bottlenecks, reg.map, "Riverside", DEFAULT_PACE, NOW);
  ok(tv.rows.length === 6 && new Set(tv.rows.map((r) => r.no)).size === 6, "TV: six rows, six distinct tracking numbers");
  ok(!/OUT1|PRV1|TRN1|LGE1|EVD1|CUP1|acct_|o1|"v1"|"t1"/.test(JSON.stringify(tv)), "TV payload carries no codes, account ids or player ids for any format");
  ok(tv.rows.every((r) => r.est === false || r.est === true) && tv.rows.filter((r) => r.kind === "Outing").length === 2, "TV kind label is generic (both outings read 'Outing', never an event name)");
}

// ================= 2. De-duplication of overlapping projections =================
{
  // (a) the SAME scoring object twice (owned event + shared link) -> once, the organizer's projection wins.
  const own = groupRound("SAME1", "outing", "1", ["a", "b"], { _auth: 2 });
  const shr = groupRound("SAME1", "everyday", "1", ["a", "b"], { _auth: 1, paceOnly: true });
  let d = projectionDedup(resolveFacilities([shr, own]));
  ok(d.rounds.length === 1 && d.rounds[0]._auth === 2 && d.info.objects === 1, "same object through two projections: counted once, the organizer's (owned) projection kept");
  // (b) a Ryder Cup match that is ALSO an everyday round shared by the host (same golfers, same course, same time).
  const cupR = { ...groupRound("CUPX", "cup", "m1", ["m1.acct_H", "m1.acct_K"], { _auth: 1, paceOnly: true, _ref: "cup:CUPX#Singles" }), _ids: { "m1.acct_H": "a:H", "m1.acct_K": "a:K" } };
  const evd = { ...groupRound("EVDX", "everyday", "\u2014", ["p1", "p2"], { _auth: 1, paceOnly: true }), _ids: { p1: "a:H" } };
  d = projectionDedup(resolveFacilities([evd, cupR]));
  ok(d.rounds.length === 1 && d.rounds[0].src === "cup", `a Cup match that is also a round is counted once, as the Cup match (${d.rounds.map((r) => r.src)})`);
  ok(d.info.groups === 1 && d.info.merged[0].kept === "cup" && d.info.merged[0].also === "everyday", "the fold is reported (kept cup, also everyday) without codes or names");
  ok(JSON.stringify(d.rounds[0]._also) === JSON.stringify({ m1: ["everyday"] }), "the kept group records the other projection");
  let f = computeField(d.rounds, DEFAULT_PACE, NOW, null);
  let c = fieldCounts(d.rounds, f.groups);
  ok(c.groups === 1 && c.golfers === 2 && c.events === 1, `counts after the fold: 1 group, 2 golfers, 1 event (${JSON.stringify(c)})`);
  let tv = tvPayload(f.groups, f.bottlenecks, assignTracking({}, tvKeys(d.rounds, NOW), NOW).map, "R", DEFAULT_PACE, NOW);
  ok(tv.rows.length === 1, "the TV shows the group once");
  const sum = intelSummary(d.rounds, f.groups, f.bottlenecks, {}, d.info);
  ok(sum.groups[0].also.includes("everyday") && sum.dedup.groups === 1, "intel summary exposes 'also scored as' for staff");
  // (c) same golfers on a DIFFERENT course: two real groups, never folded.
  const far = { ...evd, state: { ...evd.state, lat: LAT + 0.2, lng: LNG, courseName: "Elsewhere" } };
  d = projectionDedup(resolveFacilities([far, cupR]));
  ok(d.rounds.length === 2 && d.info.groups === 0, "same golfers on another facility are not folded");
  // (d) same golfers, same course, a different time of day (morning Cup, evening everyday round): not folded.
  const later = { ...evd, createdAt: NOW + 5 * 60 * MIN, startsAt: null, progress: { "\u2014": progOf(4, NOW + 5 * 60 * MIN) } };
  d = projectionDedup(resolveFacilities([later, cupR]));
  ok(d.rounds.length === 2 && d.info.groups === 0, "same golfers, same course, hours apart: two rounds, not folded");
  ok(OVERLAP_SLACK_MS === 10 * MIN, "overlap slack is 10 minutes ([INTEL8]: the INTEL-NAV 30-minute slack let successive groups associate)");
  // (e) partial overlap below half of the smaller group: kept apart, but the shared golfer is counted once.
  const four1 = { ...groupRound("FOURA", "outing", "1", ["w", "x", "y", "z"]), _ids: { w: "a:W", x: "a:X", y: "a:Y", z: "a:Z" } };
  const four2 = { ...groupRound("FOURB", "league", "\u2014", ["q", "r", "s", "t"], { _auth: 1, paceOnly: true }), _ids: { q: "a:W", r: "a:R", s: "a:S", t: "a:T" } };
  d = projectionDedup(resolveFacilities([four1, four2]));
  f = computeField(d.rounds, DEFAULT_PACE, NOW, null);
  c = fieldCounts(d.rounds, f.groups);
  ok(d.rounds.length === 2 && c.groups === 2 && c.golfers === 7, `1 of 4 shared: two groups, but 7 golfers not 8 (${JSON.stringify(c)})`);
  // (f) chain: outing ~ league ~ everyday -> all fold into the strongest (outing).
  const o = { ...groupRound("CHO", "outing", "1", ["a1", "a2"]), _ids: { a1: "a:1", a2: "a:2" } };
  const l = { ...groupRound("CHL", "league", "\u2014", ["b1", "b2"], { _auth: 1, paceOnly: true }), _ids: { b1: "a:1", b2: "a:2" } };
  const e = { ...groupRound("CHE", "everyday", "\u2014", ["c1"], { _auth: 1, paceOnly: true }), _ids: { c1: "a:2" } };
  d = projectionDedup(resolveFacilities([e, l, o]));
  ok(d.rounds.length === 1 && d.rounds[0].src === "outing" && d.info.groups === 2 && JSON.stringify([...d.rounds[0]._also["1"]].sort()) === JSON.stringify(["everyday", "league"]), "three projections of one group fold into the strongest (outing), recording league + everyday");
  // (g) tournament rounds 1 and 2 (parent + child object, same golfers, different days) stay two rounds.
  const r1 = { ...groupRound("TOURP", "tournament", "1", ["t1", "t2"], { createdAt: NOW - 30 * 60 * MIN, startsAt: NOW - 26 * 60 * MIN, progress: { "1": progOf(18, NOW - 26 * 60 * MIN) } }), _ids: { t1: "a:T1", t2: "a:T2" } };
  const r2 = { ...groupRound("TOURPR2", "tournament", "1", ["t1", "t2"]), _ids: { t1: "a:T1", t2: "a:T2" } };
  d = projectionDedup(resolveFacilities([r1, r2]));
  ok(d.rounds.length === 2 && d.info.groups === 0 && d.info.objects === 0, "tournament round 1 (yesterday) and round 2 (today) are two rounds, never folded");
  // (h) no identity: never folded by guesswork.
  const anonA = groupRound("ANA", "everyday", "\u2014", ["p1", "p2"], { _auth: 1, paceOnly: true });
  const anonB = groupRound("ANB", "cup", "m1", ["m1.g1", "m1.g2"], { _auth: 1, paceOnly: true, _ref: "cup:ANB#S" });
  d = projectionDedup(resolveFacilities([anonA, anonB]));
  ok(d.rounds.length === 2, "projections without proven identity are never merged by guesswork");
  ok(SRC_RANK.tournament > SRC_RANK.outing && SRC_RANK.outing > SRC_RANK.league && SRC_RANK.league > SRC_RANK.cup && SRC_RANK.cup > SRC_RANK.everyday, "competition context outranks an everyday projection");
}

// ================= 3. Evidence vocabulary (measured vs reported vs score-entry vs estimate) =================
{
  ok(evidenceOf("gps") === "measured" && evidenceOf("observed") === "measured", "a validated GPS fix and a staff sighting are measured");
  ok(evidenceOf("app-hole") === "reported", "an app-reported hole is reported, not measured");
  ok(evidenceOf("score-time") === "score-entry", "score submission timing is score-entry, not measured");
  ok(evidenceOf("est-position") === "estimate" && evidenceOf("est-wait") === "estimate", "estimates stay estimates");
  ok(evidenceOf("scheduled") === "scheduled" && evidenceOf(undefined) === "none", "tee sheet and unknown");
  ok(EVIDENCE_LABEL["score-entry"] === "Score-entry timing" && EVIDENCE_LABEL.measured === "Measured", "labels");
  // A staff sighting turns the position measured; the pace basis stays score-entry.
  const r = groupRound("OBS1", "everyday", "\u2014", ["p1"], { _auth: 1, paceOnly: true });
  const f = computeField([r], DEFAULT_PACE, NOW, { "OBS1:\u2014": { hole: 5, at: NOW - 2 * MIN } });
  const s = intelSummary([r], f.groups, f.bottlenecks, {}, { objects: 0, groups: 0, merged: [] }).groups[0];
  ok(s.holeEvidence === "measured" && s.paceEvidence === "score-entry", `sighting: hole measured, pace score-entry (${s.holeEvidence}/${s.paceEvidence})`);
  // A group with no stamps and no tee time: unknown pace, never invented.
  const bare = round({ code: "BARE", src: "everyday", startsAt: null, _ref: "BARE", state: { course: course18, lat: LAT, lng: LNG, players: [{ id: "p1" }], scores: scoresFor(["p1"], 3) }, progress: {} });
  const fb = computeField([bare], DEFAULT_PACE, NOW, null);
  const sb = intelSummary([bare], fb.groups, fb.bottlenecks, {}, { objects: 0, groups: 0, merged: [] }).groups[0];
  ok(sb.paceEvidence === "none" || sb.paceEvidence === "estimate", `no stamps, no tee time: pace is not reported as measured or score-entry (${sb.paceEvidence})`);
}

// ================= 4. Layouts: nine holes, split starts, multi-course, course changes =================
{
  // Nine-hole layout (back nine): every format reports positions in real hole numbers.
  const back = PARS.slice(9).map((par, i) => ({ num: 10 + i, par, si: i + 1 }));
  const nums = back.map((h) => h.num);
  const mk = (code, src, g) => round({ code, src, _ref: code, startsAt: T0, state: { course: back, lat: LAT, lng: LNG, players: [{ id: code + "p", group: g }], scores: scoresFor([code + "p"], 3, 1, nums) }, progress: { [g]: progOf(3, T0, 1, nums) } });
  const rs = [mk("N9O", "outing", "1"), mk("N9L", "league", "\u2014"), mk("N9E", "everyday", "\u2014")];
  const f = computeField(rs, DEFAULT_PACE, NOW, null);
  ok(f.groups.every((g) => g.curHole === 13), `nine-hole back-nine layout: every format on hole 13 (${f.groups.map((g) => g.curHole)})`);
  // Split start (10th tee) in an outing next to a 1st-tee everyday group.
  const split = round({ code: "SPL", src: "outing", _ref: "SPL", state: { course: course18, lat: LAT, lng: LNG, players: [{ id: "s1", group: "1" }, { id: "s2", group: "2" }], groupStarts: { "1": "1", "2": "10" }, scores: { ...scoresFor(["s1"], 2), ...scoresFor(["s2"], 2, 10) } }, progress: { "1": progOf(2), "2": progOf(2, T0, 10) } });
  const fs = computeField([split], DEFAULT_PACE, NOW, null);
  const byG = Object.fromEntries(fs.groups.map((g) => [g.groupId, g.curHole]));
  ok(byG["1"] === 3 && byG["2"] === 12, `split start: group 1 on hole 3, group 2 (10th tee) on hole 12 (${JSON.stringify(byG)})`);
  // Multi-course event: a Cup with sessions on two courses -> two facilities, never spaced against each other.
  const cup2 = { name: "Two-course Cup", sessions: [{ id: "a", name: "AM", courseId: "c1" }, { id: "b", name: "PM", courseId: "c2" }],
    courses: { c1: { name: "North", lat: LAT, lng: LNG, holes: course18 }, c2: { name: "South Links", lat: LAT + 0.3, lng: LNG, holes: course18 } },
    matches: [{ id: "m1", sessionId: "a", format: "singles", sideA: ["x"], sideB: ["y"], scores: { x: [4, 4], y: [4, 4] } }, { id: "m2", sessionId: "b", format: "singles", sideA: ["u"], sideB: ["v"], scores: { u: [4], v: [4] } }] };
  const cr = resolveFacilities(cupFieldRounds(cup2, {}, "MC1").map((r) => ({ ...r, _ref: "cup:MC1#" + r.name })));
  ok(cr.length === 2 && cr[0].facility !== cr[1].facility, "multi-course Cup: one round per session, each on its own facility");
  const dd = projectionDedup(cr);
  ok(dd.rounds.length === 2 && dd.info.objects === 0, "the two sessions of one Cup are two projections (not de-duplicated as one object)");
  const fc = computeField(dd.rounds, DEFAULT_PACE, NOW, null);
  ok(fieldCounts(dd.rounds, fc.groups).events <= 1, "a multi-session Cup counts as one event");
  // Course change mid-event: stamps for holes no longer in the layout are ignored; the tracking key is unchanged.
  const before = round({ code: "CHG", src: "outing", _ref: "CHG", state: { course: course18, lat: LAT, lng: LNG, players: [{ id: "c1", group: "1" }], scores: scoresFor(["c1"], 4) }, progress: { "1": progOf(4) } });
  const after = { ...before, state: { ...before.state, course: back, scores: {} } };
  const k1 = tvKeys([before], NOW).map((x) => x.k), k2 = tvKeys([after], NOW).map((x) => x.k);
  ok(JSON.stringify(k1) === JSON.stringify(k2) && k1[0] === "CHG:1", "a course change keeps the group's tracking key (same anonymous number)");
  const fa = computeField([after], DEFAULT_PACE, NOW, null);
  ok(fa.groups[0].curHole === 0 || nums.includes(fa.groups[0].curHole), `after a course change no position on a hole outside the new layout (${fa.groups[0].curHole})`);
}

console.log(`INTEL-NAV unified intelligence (unit): ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
