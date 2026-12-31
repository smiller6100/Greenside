// P5 — pace / spacing / bottleneck / ranger-ordering unit tests for src/lib/pace.ts (pure module).
// Build + run from greenside/:
//   npx esbuild src/lib/pace.ts --bundle --format=esm --outfile=pace_bundle.mjs
//   node worker/p5_pace_test.mjs
import { roundPaceInputs, DEFAULT_PACE, normPaceSettings, holeMinutes, parseStartHole, routeFrom, teeTimes, computePace, needsAttention, paceLabel, fmtDuration } from "../pace_bundle.mjs";

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const near = (a, b, t = 0.05) => a != null && Math.abs(a - b) <= t;
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 4, 5, 4, 4, 3, 4, 5]; // par 72
const NOW = Date.UTC(2026, 11, 16, 18, 0, 0);
const MIN = 60000;
const G = (over) => { const g = { eventCode: "EVT", groupId: "1", courseKey: "C1", pars: PARS, thru: 0, gpsHole: 0, done: false, teeAt: null, startHole: 1, ...over }; return { key: g.eventCode + g.groupId, label: `Group ${g.groupId}`, ...g }; };

// ---- settings ----
{
  const d = normPaceSettings(undefined);
  ok(JSON.stringify(d) === JSON.stringify(DEFAULT_PACE), "garbage settings fall back to defaults");
  ok(DEFAULT_PACE.targetMin18 === 255, "default target is 4h15 for 18");
  const c = normPaceSettings({ targetMin18: 9999, behindMin: -4, stackGroups: "3", tightGapMin: "x", teeIntervalMin: 8.6 });
  ok(c.targetMin18 === 360 && c.behindMin === 3 && c.stackGroups === 3 && c.tightGapMin === DEFAULT_PACE.tightGapMin && c.teeIntervalMin === 9, "settings clamp + coerce");
}
// ---- par-based minutes ----
{
  const m = holeMinutes(PARS, 255);
  ok(near(m.reduce((a, b) => a + b, 0), 255, 1e-6), "hole minutes sum to the 18-hole target");
  ok(near(m[0], 255 * 4 / 72) && near(m[2], 255 * 3 / 72) && near(m[3], 255 * 5 / 72), "par 4/3/5 get par-proportional minutes");
  ok(m[3] > m[0] && m[0] > m[2], "par 5 > par 4 > par 3");
  const m9 = holeMinutes(PARS.slice(0, 9), 255);
  ok(near(m9.reduce((a, b) => a + b, 0), 127.5, 1e-6), "9-hole layout = half the 18-hole target");
  ok(near(holeMinutes([4, 0, 99], 180).reduce((a, b) => a + b, 0), 30, 1e-6), "invalid pars read as 4, scaled to 3 holes");
}
// ---- the starter's word ----
{
  const one = (o) => computePace([G({ pids: undefined, ...o })], NOW, DEFAULT_PACE).groups[0], ago = (m) => NOW - m * MIN;
  ok(one({ teeAt: ago(5) }).status === "notstarted", "a tee time alone starts nobody");
  const off = one({ teeAt: ago(20), seen: { hole: 0, at: NOW, out: ago(5) } });
  ok(off.status === "unknown" && off.curHole === 1 && off.posSource === "observed" && near(off.elapsedMin, 5) && near(off.startDelayMin, 15) && off.finishAt == null, "sent off 15 minutes late: on its first hole, clock running, no pace claimed");
  const gone = one({ teeAt: ago(80), seen: { hole: 0, at: NOW, out: ago(70) } });
  ok(gone.status === "unknown" && gone.curHole === 0, "nothing heard for an hour: it is out, where is not known");
  const plain = one({ teeAt: ago(60), thru: 3 }), late = one({ teeAt: ago(60), thru: 3, seen: { hole: 0, at: NOW, out: ago(45) } });
  ok(near(plain.deltaMin - late.deltaMin, 15) && late.prov.start === "observed" && late.anchor === "actual", "a late start is not charged to the group");
  ok(one({ teeAt: ago(200), seen: { hole: 0, at: NOW, out: ago(195), in: ago(1) } }).status === "done", "seen finishing: done, without a phone");
  ok(one({ teeAt: ago(5), seen: { hole: 0, at: NOW, out: ago(26 * 60), in: ago(22 * 60) } }).status === "notstarted", "yesterday's marks say nothing about today");
  ok(one({ teeAt: null, seen: { hole: 0, at: NOW, out: ago(30) }, thru: 2 }).status !== "unknown", "without a tee time the send-off is the clock");
}
// ---- start holes / routes / tee times ----
{
  ok(parseStartHole("10A", 18)?.hole === 10 && parseStartHole("10A", 18)?.wave === 0, "10A parses");
  ok(parseStartHole("1b", 18)?.wave === 1, "wave B = 1");
  ok(parseStartHole("19", 18) === null && parseStartHole("", 18) === null && parseStartHole(null, 18) === null, "invalid start holes rejected");
  ok(routeFrom(16, 18).join(",") === "16,17,18,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15", "shotgun route wraps 18 -> 1");
  const t = teeTimes(["2", "1", "10", "3"], {}, NOW, 18, DEFAULT_PACE);
  ok(t["1"].teeAt === NOW && t["2"].teeAt === NOW + 10 * MIN && t["3"].teeAt === NOW + 20 * MIN && t["10"].teeAt === NOW + 30 * MIN, "sequential tee times in numeric group order, 10 min apart");
  const sg = teeTimes(["1", "2", "3"], { "1": "1", "2": "10", "3": "10B" }, NOW, 18, DEFAULT_PACE);
  ok(sg["1"].teeAt === NOW && sg["2"].teeAt === NOW && sg["2"].startHole === 10 && sg["3"].teeAt === NOW + 10 * MIN, "shotgun: same start, wave B one interval later");
  const un = teeTimes(["1"], {}, null, 18, DEFAULT_PACE);
  ok(un["1"].teeAt === null, "no schedule -> unknown tee time (never invented)");
}
// ---- pace vs expected ----
const m = holeMinutes(PARS, 255);
const cum = (n) => m.slice(0, n).reduce((a, b) => a + b, 0);
{
  // Group on hole 10 (thru 9), 130 min in: expected = cum9 + half hole 10.
  const r = computePace([G({ groupId: "1", thru: 9, teeAt: NOW - 130 * MIN })], NOW).groups[0];
  ok(r.curHole === 10 && r.progress === 9, "thru 9 -> playing hole 10");
  ok(near(r.expectedMin, cum(9) + m[9] / 2), "expected minutes at position = completed holes + half of current");
  ok(near(r.deltaMin, 130 - (cum(9) + m[9] / 2)), "delta = elapsed - expected");
  ok(r.status === "onpace" && paceLabel(r) === "On pace", "within threshold = on pace");
  ok(near((r.finishAt - NOW) / MIN, 255 - r.expectedMin), "projected finish = now + remaining expected");
  const b = computePace([G({ groupId: "2", thru: 6, teeAt: NOW - 120 * MIN })], NOW).groups[0];
  ok(b.status === "wellbehind" && near(b.deltaMin, 120 - (cum(6) + m[6] / 2)), "30 min over = well behind");
  ok(paceLabel(b) === `${Math.round(b.deltaMin)} min behind`, "behind label shows minutes");
  const c = computePace([G({ groupId: "3", thru: 6, teeAt: NOW - 103 * MIN })], NOW).groups[0];
  ok(c.status === "behind", "between 1x and 2x threshold = behind");
  const a = computePace([G({ groupId: "4", thru: 9, teeAt: NOW - 100 * MIN })], NOW).groups[0];
  ok(a.status === "ahead" && paceLabel(a).endsWith("min ahead"), "well under expected = ahead");
  // GPS hole wins over scorecard
  const gp = computePace([G({ groupId: "5", thru: 3, gpsHole: 6, teeAt: NOW - 80 * MIN })], NOW).groups[0];
  ok(gp.curHole === 6 && gp.progress === 5, "live GPS hole overrides holes scored");
  // custom target changes the verdict
  const slow = computePace([G({ groupId: "1", thru: 9, teeAt: NOW - 150 * MIN })], NOW, { ...DEFAULT_PACE, targetMin18: 255 }).groups[0];
  const lax = computePace([G({ groupId: "1", thru: 9, teeAt: NOW - 150 * MIN })], NOW, { ...DEFAULT_PACE, targetMin18: 300 }).groups[0];
  ok(slow.status === "behind" && lax.status === "onpace", "org target (per settings) changes the verdict");
}
// ---- unknown never zero ----
{
  const r = computePace([
    G({ groupId: "1", thru: 4, teeAt: null }),
    G({ groupId: "2", thru: 4, teeAt: NOW - 30 * 24 * 60 * MIN }),
    G({ groupId: "3", thru: 0, teeAt: NOW - 30 * MIN }),
    G({ groupId: "4", thru: 18, done: true, teeAt: NOW - 250 * MIN }),
  ], NOW).groups;
  ok(r[0].status === "unknown" && r[0].deltaMin === null, "no tee time -> unknown, no delta");
  ok(r[1].status === "unknown", "implausible start (30 days ago) -> unknown, not thousands of minutes behind");
  ok(r[2].status === "notstarted" && r[2].curHole === 0, "nothing scored, no GPS -> not started");
  ok(r[3].status === "done" && paceLabel(r[3]) === "Finished", "finished group");
  ok(computePace([], NOW).bottlenecks.length === 0, "empty field: no bottlenecks");
}
// ---- spacing + bottleneck (the seeded scenario used by ux/p5_pace_test.mjs) ----
const field = [
  G({ groupId: "1", thru: 9, teeAt: NOW - 130 * MIN }),              // hole 10, on pace
  G({ groupId: "2", thru: 6, teeAt: NOW - 120 * MIN }),              // hole 7, well behind  <- cause
  G({ groupId: "3", thru: 6, gpsHole: 7, teeAt: NOW - 110 * MIN }),  // hole 7, behind (stacked)
  G({ groupId: "4", thru: 5, teeAt: NOW - 100 * MIN }),              // hole 6, behind
  G({ groupId: "5", thru: 0, teeAt: NOW - 90 * MIN }),               // not started
];
{
  const { groups, bottlenecks } = computePace(field, NOW);
  const by = Object.fromEntries(groups.map((g) => [g.groupId, g]));
  ok(by["1"].ahead === null, "lead group has no group ahead");
  ok(by["2"].ahead?.key === "EVT1" && by["2"].ahead.holes === 3, "group 2 is 3 holes behind group 1");
  ok(near(by["2"].ahead.minutes, (cum(9) + m[9] / 2) - (cum(6) + m[6] / 2)), "gap minutes = expected time between positions");
  ok(by["3"].ahead?.key === "EVT2" && by["3"].ahead.holes === 0 && by["3"].ahead.minutes === 0, "same hole: earlier tee time is in front, gap 0");
  ok(by["4"].ahead?.key === "EVT3" && by["4"].ahead.holes === 1, "group 4 one hole behind group 3");
  ok(by["5"].ahead === null, "not-started group has no spacing");
  ok(bottlenecks.length === 1 && bottlenecks[0].hole === 7 && bottlenecks[0].reason === "stacked", "one bottleneck: stacking at hole 7");
  ok(bottlenecks[0].causeKey === "EVT2" && bottlenecks[0].groups.length === 2, "cause = group 2 (most behind on the stacked hole)");
  ok(by["2"].isCause && by["2"].waitingBehind === 1 && !by["3"].isCause, "cause flagged with the group it is holding");
  // ranger ordering
  const rows = needsAttention(groups, {}, NOW);
  ok(rows.map((r) => r.g.groupId).join(",") === "2,4,3", "needs attention: cause first, then furthest behind; on-pace / not started excluded");
  const rows2 = needsAttention(groups, { "EVT:2": { at: NOW - 5 * MIN, by: "acc1" } }, NOW);
  ok(rows2[rows2.length - 1].g.groupId === "2" && rows2[rows2.length - 1].recent, "recently contacted group drops to the end");
  const rows3 = needsAttention(groups, { "EVT:2": { at: NOW - 45 * MIN, by: "acc1" } }, NOW);
  ok(rows3[0].g.groupId === "2" && !rows3[0].recent && rows3[0].mark, "contact older than 30 min no longer suppresses");
  const rows4 = needsAttention(groups, { "EVT:2": { at: NOW - 200 * MIN, by: "acc1" } }, NOW);
  ok(!rows4[0].recent, "a mark from before this group teed off never counts");
}
{
  // stackGroups = 3 -> the 2-group stack no longer flags
  ok(computePace(field, NOW, { ...DEFAULT_PACE, stackGroups: 3 }).bottlenecks.length === 0, "stack threshold respected");
  // tight-gap rule: widen the threshold so the 1-hole gap behind a behind-pace group flags
  const tg = computePace(field, NOW, { ...DEFAULT_PACE, stackGroups: 3, tightGapMin: 15 });
  ok(tg.bottlenecks.length === 1 && tg.bottlenecks[0].reason === "tight-gap" && tg.bottlenecks[0].hole === 7, "tight gap behind a slow group flags the slow group's hole");
  ok(tg.bottlenecks[0].causeKey === "EVT2", "tight-gap cause resolves to the slowest group at that hole");
  // congestion with nobody behind -> bottleneck without a cause
  const cong = computePace([G({ groupId: "1", thru: 4, teeAt: NOW - 70 * MIN }), G({ groupId: "2", thru: 4, teeAt: NOW - 62 * MIN })], NOW);
  ok(cong.bottlenecks.length === 1 && cong.bottlenecks[0].causeKey === null, "stack with no behind-pace group: flagged, no cause blamed");
  // different courses never interact
  const sep = computePace([G({ groupId: "1", thru: 6, teeAt: NOW - 120 * MIN }), G({ groupId: "2", thru: 6, teeAt: NOW - 110 * MIN, courseKey: "C2" })], NOW);
  ok(sep.bottlenecks.length === 0 && sep.groups.every((g) => g.ahead === null), "groups on different physical courses never stack or space");
}
{
  // shotgun spacing wraps around 18 -> 1
  const sg = computePace([
    G({ groupId: "1", thru: 2, startHole: 17, teeAt: NOW - 30 * MIN }),  // route 17,18,1 -> on hole 1
    G({ groupId: "2", thru: 1, startHole: 16, teeAt: NOW - 30 * MIN }),  // route 16,17 -> on hole 17
  ], NOW).groups;
  ok(sg[0].curHole === 1 && sg[1].curHole === 17, "shotgun current hole follows the route");
  ok(sg[1].ahead?.key === "EVT1" && sg[1].ahead.holes === 2, "shotgun gap wraps 17 -> 18 -> 1");
  ok(sg[0].ahead === null, "group on hole 1 (started 17) does not see the group on 17 as ahead");
  // sequential: a group finishing 18 does not see an early group on hole 2 as ahead
  const sq = computePace([G({ groupId: "1", thru: 17, teeAt: NOW - 240 * MIN }), G({ groupId: "9", thru: 1, teeAt: NOW - 20 * MIN })], NOW).groups;
  ok(sq[0].ahead === null && sq[1].ahead?.key === "EVT1", "standard starts: no wrap-around spacing");
}
{
  // board adapter: pars from the round, tee times from the schedule + groupStarts, course key from coords
  const rnd = { code: "AB12", startsAt: NOW - 60 * MIN, state: { lat: 43.07312, lng: -89.40119, course: PARS.map((par, i) => ({ num: i + 1, par })), groupStarts: { "2": "10" } } };
  const ins = roundPaceInputs(rnd, [{ key: "AB121", groupId: "1", label: "Group 1", thru: 3, gpsHole: 0, done: false }, { key: "AB122", groupId: "2", label: "Group 2", thru: 3, gpsHole: 0, done: false }], DEFAULT_PACE);
  ok(ins[0].courseKey === "43.0731,-89.4012" && ins[0].eventCode === "AB12" && ins[0].pars.length === 18, "adapter: course key + pars + event code");
  ok(ins[0].teeAt === NOW - 60 * MIN && ins[0].startHole === 1 && ins[1].startHole === 10 && ins[1].teeAt === NOW - 60 * MIN, "adapter: shotgun group from groupStarts, standard group at the scheduled start");
  const none = roundPaceInputs({ code: "ZZ", state: {} }, [{ key: "ZZ1", groupId: "1", label: "Group 1", thru: 2, gpsHole: 0, done: false }], DEFAULT_PACE);
  ok(none[0].teeAt === null && none[0].courseKey === "code:ZZ" && computePace(none, NOW).groups[0].status === "unknown", "adapter: no schedule -> unknown pace (createdAt is never used as a tee time)");
}
ok(fmtDuration(255) === "4h 15m" && fmtDuration(42) === "42 min", "duration formatting");

console.log(`P5 pace intelligence: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
