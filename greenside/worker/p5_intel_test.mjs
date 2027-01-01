// F — course intelligence unit tests: hole identity (back-nine, 27-hole combos, split tees, shotgun loops),
// GPS evidence rules, measured pace from recorded progression, queue-aware bottleneck attribution with
// confidence, server-side tracking-number registry, the public TV payload shape, field adapter and the
// historical report. Pure modules (src/lib/pace.ts, paceField.ts, paceReport.ts).
// Build + run from greenside/:
//   npx esbuild worker/_intel_entry.ts --bundle --format=esm --outfile=intel_bundle.mjs
//   node worker/p5_intel_test.mjs
import {
  DEFAULT_PACE, holeMinutes, layoutOf, posOfNum, parseStartHole, teeTimes, gpsHoleOf, computePace, roundPaceInputs,
  groupTimeline, needsAttention, bottleneckText, assignTracking, tvPayload, TV_KEEP_MS, GPS_FRESH_MS,
  fieldGroupRows, computeField, buildPaceReport,
  PROV_LABEL, isFreshFix, fixAgeMs, groupActivity, tvKeys, resolveFacilities, cupFieldRounds, paceOnlyState, buildScoringStats,
} from "../intel_bundle.mjs";

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const near = (a, b, t = 0.05) => a != null && Math.abs(a - b) <= t;
const NOW = Date.UTC(2026, 11, 16, 18, 0, 0), MIN = 60000;
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 4, 5, 4, 4, 3, 4, 5];
const mins = holeMinutes(PARS, 255);
const cum = (n) => mins.slice(0, n).reduce((a, b) => a + b, 0);
const G = (over) => { const g = { eventCode: "EVT", groupId: "1", courseKey: "C1", pars: PARS, thru: 0, gpsHole: 0, done: false, teeAt: null, startHole: 1, ...over }; return { key: `${g.eventCode}:${g.groupId}`, label: `Group ${g.groupId}`, ...g }; };

// ---------------- B: hole identity ----------------
{
  const back = PARS.slice(9).map((par, i) => ({ num: 10 + i, par }));
  const L = layoutOf(back);
  ok(L.holes.length === 9 && L.holes[0].pid === "#10" && L.key === "9h:10-18", `back-nine layout keeps real hole numbers (${L.key})`);
  ok(posOfNum(L, 10) === 1 && posOfNum(L, 18) === 9 && posOfNum(L, 3) === 0, "hole number -> position on a back-nine round; a front-nine number is not in the layout");
  ok(parseStartHole("10", 9, back.map((h) => h.num))?.hole === 1, "start label '10' on a back-nine round = first position");
  ok(parseStartHole("3", 9, back.map((h) => h.num)) === null, "start label for a hole not in the layout is rejected");
  const nine = (name) => [4, 4, 3, 5, 4, 4, 3, 4, 5].map((par) => ({ par, nine: name }));
  const rw = layoutOf([...nine("Red"), ...nine("White")].map((h, i) => ({ ...h, num: i + 1 })));
  const wb = layoutOf([...nine("White"), ...nine("Blue")].map((h, i) => ({ ...h, num: i + 1 })));
  ok(rw.key === "Red+White" && wb.key === "White+Blue", "27-hole combos have distinct, stable layout keys");
  ok(rw.holes[9].pid === "White:1" && wb.holes[0].pid === "White:1", "the shared nine has the same physical hole ids in both combos (even though renumbered)");
  ok(rw.holes[0].pid === "Red:1" && wb.holes[9].pid === "Blue:1", "unshared nines keep their own ids");

  // split tees: two queues (1 and 10), each one interval apart; double shotgun waves
  const st = teeTimes(["1", "2", "3", "4"], { "1": "1", "2": "1", "3": "10", "4": "10" }, NOW, 18, DEFAULT_PACE);
  ok(st["1"].teeAt === NOW && st["2"].teeAt === NOW + 10 * MIN && st["3"].teeAt === NOW && st["4"].teeAt === NOW + 10 * MIN && st["3"].startHole === 10, "split tees: each tee is its own sequential queue");
  const ds = teeTimes(["1", "2", "3"], { "1": "1A", "2": "1B", "3": "2A" }, NOW, 18, DEFAULT_PACE);
  ok(ds["1"].teeAt === NOW && ds["2"].teeAt === NOW + 10 * MIN && ds["3"].teeAt === NOW, "double shotgun: wave B one interval later; other holes together");
  const mix = teeTimes(["1", "2", "3"], { "2": "10" }, NOW, 18, DEFAULT_PACE);
  ok(mix["1"].teeAt === NOW && mix["3"].teeAt === NOW + 10 * MIN && mix["2"].teeAt === NOW && mix["2"].startHole === 10, "unlabelled groups queue on the first tee; a labelled group starts on its own tee");
}

// ---------------- B: GPS evidence ----------------
{
  const L = layoutOf(PARS.map((par, i) => ({ num: i + 1, par })));
  ok(gpsHoleOf({ hole: 7, ts: NOW - 5000, acc: 8 }, NOW, L).hole === 7, "fresh accurate fix on a layout hole is used");
  ok(gpsHoleOf({ hole: 7, ts: NOW - GPS_FRESH_MS - 1000, acc: 8 }, NOW, L).note === "stale", "stale fix is not a current position");
  ok(gpsHoleOf({ hole: 7, ts: NOW - 5000, acc: 80 }, NOW, L).note === "inaccurate", "fix worse than 50 m is not used");
  ok(gpsHoleOf({ hole: 7, ts: NOW - 5000 }, NOW, L).note === "inaccurate", "fix with no accuracy is not used (unknown is not good)");
  ok(gpsHoleOf({ hole: 7, ts: NOW + 60000, acc: 5 }, NOW, L).note === "future", "fix stamped in the future is rejected");
  ok(gpsHoleOf({ hole: 22, ts: NOW - 5000, acc: 5 }, NOW, L).note === "not-in-layout", "hole outside the layout is rejected");
  ok(gpsHoleOf({ hole: 7, ts: NaN, acc: 5 }, NOW, L).note === "no-time", "fix without a time is rejected");
  // computePace route consistency
  const behind = computePace([G({ thru: 6, gpsHole: 3, teeAt: NOW - 100 * MIN })], NOW).groups[0];
  ok(behind.curHole === 7 && behind.posSource === "score" && behind.gpsNote === "behind-scores", "GPS hole behind the scorecard is stale: scorecard wins");
  const far = computePace([G({ thru: 2, gpsHole: 12, teeAt: NOW - 40 * MIN })], NOW).groups[0];
  ok(far.curHole === 3 && far.gpsNote === "far-ahead", "GPS hole far ahead of the scorecard is not trusted");
  const good = computePace([G({ thru: 4, gpsHole: 6, teeAt: NOW - 80 * MIN })], NOW).groups[0];
  ok(good.curHole === 6 && good.posSource === "gps", "GPS a couple of holes ahead (scores not entered yet) is used");
  // adapter validates raw fixes: a stale fix falls back to holes scored
  const rnd = { code: "AB12", startsAt: NOW - 60 * MIN, state: { lat: 43, lng: -89, course: PARS.map((par, i) => ({ num: i + 1, par })) } };
  const [stale] = roundPaceInputs(rnd, [{ key: "AB12:1", groupId: "1", label: "Group 1", thru: 3, done: false, gps: { hole: 9, ts: NOW - 10 * MIN, acc: 5 } }], DEFAULT_PACE, NOW);
  ok(stale.gpsHole === 0 && stale.gpsNote === "stale" && computePace([stale], NOW).groups[0].curHole === 4, "adapter: a 10-minute-old GPS hole is never the current hole");
  // back-nine round: scores keyed 10..18, current hole is a real hole number
  const bk = { code: "BK", startsAt: NOW - 50 * MIN, state: { course: PARS.slice(9).map((par, i) => ({ num: 10 + i, par })) } };
  const [b9] = roundPaceInputs(bk, [{ key: "BK:1", groupId: "1", label: "Group 1", thru: 3, done: false, gps: { hole: 14, ts: NOW - 3000, acc: 6 } }], DEFAULT_PACE, NOW);
  const b9o = computePace([b9], NOW).groups[0];
  ok(b9.gpsHole === 14 && b9o.curHole === 14 && b9o.posSource === "gps", `back-nine: GPS hole 14 is the 5th position (${b9o.curHole})`);
  const [b9s] = roundPaceInputs(bk, [{ key: "BK:1", groupId: "1", label: "Group 1", thru: 3, done: false, gps: null }], DEFAULT_PACE, NOW);
  ok(computePace([b9s], NOW).groups[0].curHole === 13, "back-nine: thru 3 -> playing hole 13 (not hole 4)");
}

// ---------------- 27-hole cross-layout spacing ----------------
{
  const nine = (name) => [4, 4, 3, 5, 4, 4, 3, 4, 5].map((par) => ({ par, nine: name }));
  const rwC = [...nine("Red"), ...nine("White")].map((h, i) => ({ ...h, num: i + 1 }));
  const wbC = [...nine("White"), ...nine("Blue")].map((h, i) => ({ ...h, num: i + 1 }));
  const st = (course) => ({ lat: 43.1, lng: -89.1, course });
  const a = roundPaceInputs({ code: "RW", startsAt: NOW - 150 * MIN, state: st(rwC) }, [{ key: "RW:1", groupId: "1", label: "RW 1", thru: 10, done: false, gpsHole: 0 }], DEFAULT_PACE);
  const b = roundPaceInputs({ code: "WB", startsAt: NOW - 10 * MIN, state: st(wbC) }, [{ key: "WB:1", groupId: "1", label: "WB 1", thru: 0, done: false, gpsHole: 1 }], DEFAULT_PACE);
  const c = roundPaceInputs({ code: "WB2", startsAt: NOW - 40 * MIN, state: st(wbC) }, [{ key: "WB2:1", groupId: "1", label: "WB2 1", thru: 11, done: false, gpsHole: 0 }], DEFAULT_PACE);
  const out = computePace([...a, ...b, ...c], NOW).groups;
  const by = Object.fromEntries(out.map((g) => [g.key, g]));
  ok(by["RW:1"].curPid === "White:2" && by["WB:1"].curPid === "White:1", "combo groups resolve to physical White-nine holes");
  ok(by["WB:1"].ahead?.key === "RW:1" && by["WB:1"].ahead.holes === 1, "a White+Blue group sees the Red+White group one hole ahead on the shared nine");
  ok(by["WB2:1"].curPid === "Blue:3" && by["WB2:1"].ahead === null && by["RW:1"].ahead === null, "groups on unshared nines never space against each other");
}

// ---------------- A: measured pace from recorded progression ----------------
{
  const tee = NOW - 60 * MIN;
  const prog = { h: { "1": { c: tee + 16 * MIN }, "2": { c: tee + 33 * MIN }, "3": { c: tee + 50 * MIN } } };
  const g = computePace([G({ thru: 3, teeAt: tee, prog })], NOW).groups[0];
  const expDelta = (50 - cum(3)) + Math.max(0, 10 - mins[3]);
  ok(g.basis === "measured" && near(g.deltaMin, expDelta), `measured delta from the hole-3 completion stamp (${g.deltaMin?.toFixed(2)} vs ${expDelta.toFixed(2)})`);
  ok(g.timeline.holes[1].durMin != null && near(g.timeline.holes[1].durMin, 17) && g.timeline.holes[1].arriveSrc === "score", "hole 2 duration measured from hole-1 completion to hole-2 completion");
  ok(g.timeline.holes[0].durMin === null, "hole 1 has no duration without a measured start (never invented)");
  // batch entry -> not measured
  const pb = { h: { "1": { c: tee + 50 * MIN }, "2": { c: tee + 50 * MIN + 20000 }, "3": { c: tee + 50 * MIN + 40000 } } };
  const gb = computePace([G({ thru: 3, teeAt: tee, prog: pb })], NOW).groups[0];
  ok(gb.basis === "estimated" && gb.timeline.holes.every((h) => h.durMin === null) && gb.timeline.holes[2].batch, "batch-entered holes are not timing: pace falls back to the estimate");
  // late start measured by GPS on the first tee
  const pl = { h: { "1": { gf: tee + 12 * MIN, c: tee + 27 * MIN }, "2": { c: tee + 43 * MIN } } };
  const gl = computePace([G({ thru: 2, teeAt: tee, prog: pl })], NOW).groups[0];
  ok(gl.anchor === "actual" && near(gl.startDelayMin, 12) && gl.timeline.startSrc === "gps", "late start measured from GPS on the first tee; pace clock starts there");
  ok(near(gl.timeline.holes[0].durMin, 15), "first-hole duration measured from the GPS start");
  // implausibly early GPS (practice green an hour before) is not a start
  const pe = { h: { "1": { gf: tee - 70 * MIN, c: tee + 15 * MIN } } };
  ok(computePace([G({ thru: 1, teeAt: tee, prog: pe })], NOW).groups[0].timeline.startAt === null, "GPS long before the tee window is not taken as the start");
  // unknown schedule stays unknown even with recorded holes
  ok(computePace([G({ thru: 3, teeAt: null })], NOW).groups[0].status === "unknown", "no tee time and no recorded hole times: unknown, never on pace");
  // F2 — no tee time (everyday / league / Cup) but recorded completions: the clock starts at the first hole's
  // completion (score-time), never at an invented tee time
  const nt = computePace([G({ thru: 3, teeAt: null, prog })], NOW).groups[0];
  ok(nt.anchor === "first-hole" && nt.status !== "unknown" && nt.prov.start === "score-time" && nt.basis === "measured", `no tee time: pace clock from the first hole's completion (${nt.anchor}, ${nt.status})`);
  const ntb = computePace([G({ thru: 3, teeAt: null, prog: { h: { "1": { c: tee + 16 * MIN }, "2": { c: tee + 16 * MIN + 20000 } } } })], NOW).groups[0];
  ok(ntb.status === "unknown", "no tee time and the first hole was batch-entered: still unknown");
  // timeline helper: GPS arrival when the previous hole was batch-entered
  const tl = groupTimeline({ h: { "1": { c: 1000000 }, "2": { c: 1030000, gf: 1000000 }, "3": { gf: 1500000, c: 2400000 } } }, [1, 2, 3], ["#1", "#2", "#3"], null);
  ok(tl.holes[1].batch && tl.holes[2].arriveSrc === "gps" && near(tl.holes[2].durMin, 15), "GPS arrival used when the previous completion was a batch entry");
}

// ---------------- C: queue-aware attribution + confidence ----------------
{
  const S = { ...DEFAULT_PACE, stackGroups: 3, tightGapMin: 15 };
  const field = [
    G({ groupId: "1", thru: 6, teeAt: NOW - 130 * MIN }),                 // hole 7, well behind, open ahead
    G({ groupId: "2", thru: 6, teeAt: NOW - 120 * MIN }),                 // hole 7, behind, held by 1
    G({ groupId: "3", thru: 5, teeAt: NOW - 110 * MIN }),                 // hole 6, behind, tight behind 2
    G({ groupId: "4", thru: 2, teeAt: NOW - 40 * MIN }),                  // hole 3, open
  ];
  const { groups, bottlenecks } = computePace(field, NOW, S);
  const by = Object.fromEntries(groups.map((g) => [g.groupId, g]));
  ok(bottlenecks.length === 1 && bottlenecks[0].queue.join(",") === "EVT:1,EVT:2,EVT:3", `one queue, front first, downstream in order (${bottlenecks[0]?.queue})`);
  ok(bottlenecks[0].causeKey === "EVT:1" && by["1"].isCause && by["1"].waitingBehind === 2, "cause is the FRONT group; it holds 2 groups");
  ok(!by["2"].isCause && by["2"].blockedByKey === "EVT:1" && by["3"].blockedByKey === "EVT:2" && by["3"].rootKey === "EVT:1", "slow groups behind are marked held up (propagation upstream -> downstream)");
  ok(bottlenecks[0].confidence === "suspected" && bottlenecks[0].evidence === "estimated", "estimated positions -> suspected cause, estimated congestion");
  ok(/^Likely cause: Group 1 .* holding up Group 2, Group 3\. Estimated from holes scored; confirm on course\.$/.test(bottleneckText(bottlenecks[0], (k) => `Group ${k.split(":")[1]}`)), "staff wording says 'likely' and how it was estimated");
  const rows = needsAttention(groups, {}, NOW);
  ok(rows[0].g.groupId === "1" && !rows[0].blocked && rows.slice(1).every((r) => r.blocked) && rows.length === 3, "ranger list: the cause first, held-up groups flagged as blocked");
  // a free-running slow group ranks above a held-up one
  const f2 = computePace([...field, G({ groupId: "9", eventCode: "OTH", courseKey: "C2", thru: 4, teeAt: NOW - 100 * MIN })], NOW, S);
  const r2 = needsAttention(f2.groups, {}, NOW).map((r) => r.g.key);
  ok(r2.indexOf("OTH:9") < r2.indexOf("EVT:2"), "a free-running slow group is listed before groups that are only held up");

  // front group on pace -> congestion, no cause
  const cong = computePace([G({ groupId: "1", thru: 4, teeAt: NOW - 70 * MIN }), G({ groupId: "2", thru: 4, teeAt: NOW - 62 * MIN })], NOW);
  ok(cong.bottlenecks[0].causeKey === null && cong.bottlenecks[0].confidence === "none" && /no single group is the cause/.test(bottleneckText(cong.bottlenecks[0], (k) => k)), "front group on pace: congestion without blame");
  // slow group BEHIND an on-pace front group is not blamed
  const nb = computePace([G({ groupId: "1", thru: 6, teeAt: NOW - 100 * MIN }), G({ groupId: "2", thru: 6, teeAt: NOW - 125 * MIN + 1 * MIN, key: "EVT:2" })], NOW);
  ok(!nb.groups.some((g) => g.isCause && g.status === "onpace"), "never names an on-pace group as the cause");

  // confirmed: measured completion + live GPS for the front group
  const tee = NOW - 130 * MIN;
  const prog1 = { h: Object.fromEntries([1, 2, 3, 4, 5, 6].map((h) => [String(h), { c: tee + h * 18 * MIN }])) };
  const conf = computePace([
    G({ groupId: "1", thru: 6, gpsHole: 7, teeAt: tee, prog: prog1 }),
    G({ groupId: "2", thru: 6, gpsHole: 7, teeAt: tee + 10 * MIN }),
  ], NOW);
  ok(conf.bottlenecks[0].confidence === "confirmed" && conf.bottlenecks[0].evidence === "observed", "measured + GPS-observed front group -> confirmed cause, observed congestion");
  ok(/^Confirmed: /.test(bottleneckText(conf.bottlenecks[0], (k) => k)) && conf.groups[0].causeConfidence === "confirmed", "staff wording says 'Confirmed' only with measured evidence");

  // full shotgun loop: every group is held by the next -> congestion, no front, no cause
  const loop = Array.from({ length: 18 }, (_, i) => G({ groupId: String(i + 1), startHole: i + 1, thru: 2, teeAt: NOW - 30 * MIN }));
  const lp = computePace(loop, NOW, { ...DEFAULT_PACE, tightGapMin: 30 });
  ok(lp.groups.every((g) => g.rootKey === null) && lp.bottlenecks.every((b) => b.causeKey === null), "closed shotgun loop: no root group, no cause blamed");
}

// ---------------- D: tracking-number registry + public payload ----------------
{
  let seq = 0; const rand = () => [0.5, 0.1, 0.9, 0.3, 0.7][seq++ % 5];
  const a = assignTracking({}, ["E:1", "E:2"], NOW, rand);
  ok(a.changed && a.map["E:1"] >= 101 && a.map["E:1"] <= 998 && a.map["E:1"] !== a.map["E:2"], "first appearance assigns distinct 3-digit numbers");
  const b = assignTracking(a.reg, ["E:2", "E:3"], NOW + 5 * MIN, rand);
  ok(b.map["E:2"] === a.map["E:2"], "a group keeps its number when others enter/leave the board");
  ok(b.map["E:3"] !== a.map["E:1"] && b.map["E:3"] !== a.map["E:2"], "a group that left keeps its number reserved (never reused within the event/day)");
  const c = assignTracking(b.reg, ["E:1"], NOW + 10 * MIN, rand);
  ok(c.map["E:1"] === a.map["E:1"], "a returning group gets its original number back");
  const d = assignTracking(c.reg, ["F:1"], NOW + TV_KEEP_MS + 20 * MIN, rand);
  ok(!d.reg["E:2"] && !d.reg["E:3"] && d.map["F:1"] >= 101, "assignments expire after the keep window (later day)");
  // determinism across devices: the server registry, not a client hash
  const e = assignTracking({}, Array.from({ length: 898 }, (_, i) => `Z:${i}`), NOW, () => 0.42);
  const nums = Object.values(e.map);
  ok(new Set(nums).size === 898 && Math.min(...nums) === 101 && Math.max(...nums) === 998, "full 3-digit pool used without a collision");
  const f = assignTracking(e.reg, ["Z:extra"], NOW, () => 0.42);
  ok(f.map["Z:extra"] === 1000, "pool exhausted -> 4 digits, never reuse");
  // number order does not leak tee order (random draw)
  const g = assignTracking({}, ["Q:1", "Q:2", "Q:3", "Q:4"], NOW, (() => { const v = [0.9, 0.1, 0.6, 0.3]; let i = 0; return () => v[i++]; })());
  const order = ["Q:1", "Q:2", "Q:3", "Q:4"].map((k) => g.map[k]);
  ok(!(order[0] < order[1] && order[1] < order[2] && order[2] < order[3]), `numbers are not assigned in tee order (${order})`);

  // TV payload: minimal by construction
  const pg = computePace([G({ groupId: "1", label: "Smith foursome", thru: 6, teeAt: NOW - 130 * MIN }), G({ groupId: "2", thru: 6, teeAt: NOW - 120 * MIN })], NOW);
  const p = tvPayload(pg.groups, pg.bottlenecks, { "EVT:1": 512, "EVT:2": 233 }, "Riverside", DEFAULT_PACE, NOW);
  ok(JSON.stringify(Object.keys(p).sort()) === JSON.stringify(["behind", "club", "notes", "ok", "onPace", "rows", "targetMin18", "updatedAt"]), "payload has exactly the allowed top-level fields");
  ok(p.rows.every((r) => JSON.stringify(Object.keys(r).sort()) === JSON.stringify(["est", "hole", "kind", "no", "pace", "status", "thru"])), "rows have exactly no / hole / thru / status / pace / kind / est");
  ok(p.rows.map((r) => r.no).join(",") === "233,512", "rows ordered by tracking number, not tee order");
  const js = JSON.stringify(p);
  ok(!/Smith|EVT|Group \d|groupId|eventCode|"lat|"lng|label/.test(js), "payload carries no label, event code, group id or coordinates");
  ok(p.notes.length === 1 && /waiting around hole 7/.test(p.notes[0]) && !/Group \d/.test(p.notes[0]), "delay note names the hole, never a group");
}

// ---------------- field adapter ----------------
{
  const rnd = { code: "FX", startsAt: NOW - 70 * MIN, state: { lat: 43, lng: -89, course: PARS.map((par, i) => ({ num: i + 1, par })),
    players: [{ id: "a", name: "Amy", group: "1" }, { id: "b", name: "Ben", group: "1" }, { id: "c", name: "Cal", group: "2" }, { id: "d", name: "Dee" }],
    scores: { a: { 1: 4, 2: 5, 3: 3 }, b: { 1: 5 }, c: { 1: 4 } }, teamScores: { "2": { 1: 4, 2: 4 } } },
    positions: { a: { lat: 1, lng: 1, hole: 4, ts: NOW - 3000, acc: 5 }, b: { lat: 1, lng: 1, hole: 2, ts: NOW - 60000, acc: 5 } },
    progress: { "1": { h: { "3": { c: NOW - 2 * MIN } } } } };
  const rows = fieldGroupRows(rnd);
  ok(rows.map((r) => r.key).join(",") === "FX:1,FX:2,FX:—", "groups keyed event:group (ungrouped last)");
  ok(rows[0].thru === 3 && rows[1].thru === 2 && rows[0].gps.hole === 4, "thru = most holes scored in the group (team card counts); latest GPS report picked");
  const f = computeField([rnd], DEFAULT_PACE, NOW);
  const g1 = f.groups.find((g) => g.key === "FX:1");
  ok(g1.curHole === 4 && g1.posSource === "gps" && g1.basis === "measured", "field: validated GPS hole + measured basis from recorded progression");
}

// ---------------- E: historical report ----------------
{
  const course = PARS.map((par, i) => ({ num: i + 1, par }));
  const mk = (code, day, delays) => {
    const startsAt = NOW - day * 86400000;
    const progress = {}; const players = [];
    for (let gi = 0; gi < 3; gi++) {
      // Each group plays its allowance (+ any delay) but cannot finish a hole until 2 min after the group in
      // front finished it: a slow front group propagates waiting downstream, as on a real course.
      const tee = startsAt + gi * 10 * MIN; const h = {};
      h["1"] = { gf: tee + 1 * MIN };
      let t = tee + 1 * MIN;
      for (let n = 1; n <= 18; n++) {
        t += (mins[n - 1] + (n === 7 ? delays[gi] : 0)) * MIN;
        const front = gi > 0 ? progress[String(gi)].h[String(n)].c : 0;
        t = Math.max(t, front + 2 * MIN);
        h[String(n)] = { ...(h[String(n)] || {}), c: Math.round(t) };
      }
      progress[String(gi + 1)] = { h };
      players.push({ id: `${code}${gi}`, name: `P${gi}`, group: String(gi + 1) });
    }
    return { code, name: `Outing ${code}`, startsAt, state: { lat: 43, lng: -89, course, players, scores: {} }, progress };
  };
  // group 1 slow on hole 7 (+12), groups behind back up there in both outings
  const r1 = mk("AAA", 3, [12, 0, 0]), r2 = mk("BBB", 2, [12, 0, 0]);
  const contactAt = r1.progress["1"].h["9"].c + 30000;
  const audit = [{ code: "AAA", group: "1", action: "contacted", at: contactAt, by: "x" }];
  const rep = buildPaceReport([r1, r2], DEFAULT_PACE, audit, { from: NOW - 30 * 86400000, to: NOW });
  ok(rep.events.length === 2 && rep.coverage.groups === 6 && rep.coverage.measuredGroups === 6 && rep.coverage.confidence === "partial", `coverage counted (${JSON.stringify(rep.coverage)})`);
  const h7 = rep.holes.find((h) => h.num === 7), h3 = rep.holes.find((h) => h.num === 3);
  ok(h7 && h7.n === 6 && h7.waitShare > 0 && h7.overMin > 0, `hole 7 slower than target with waiting (${JSON.stringify(h7)})`);
  ok(h3 && near(h3.medianMin, mins[2], 0.2) && (h3.medianWaitMin || 0) < 0.5, "an unaffected hole plays to its allowance with no waiting");
  ok(rep.bottlenecks[0]?.num === 7 && rep.bottlenecks[0].recurring && rep.bottlenecks[0].events === 2, "hole 7 is a recurring bottleneck across both outings");
  ok(rep.playWait.n === 6 && rep.playWait.medianWaitMin >= 0, "playing/waiting split computed for measured groups");
  ok(rep.rounds.n === 6 && rep.rounds.medianMin > 255, `round times measured (median ${rep.rounds.medianMin})`);
  ok(rep.spacing.n > 0 && rep.spacing.medianGapMin > 0, "group spacing measured from consecutive completions");
  ok(rep.ranger.contacts === 1 && rep.ranger.evaluated === 1, `ranger contact evaluated (${JSON.stringify(rep.ranger)})`);
  // honesty: batch-only data yields no measurements and 'none' confidence
  const batch = mk("CCC", 1, [0, 0, 0]);
  for (const g of Object.values(batch.progress)) { let t = NOW - 86400000; for (const n of Object.keys(g.h)) { g.h[n] = { c: t }; t += 10000; } }
  const rb = buildPaceReport([batch], DEFAULT_PACE, [], { from: NOW - 30 * 86400000, to: NOW });
  ok(rb.coverage.confidence === "none" && rb.holes.length === 0 && rb.rounds.n === 0 && rb.coverage.batchShare === 1, "batch-entered scores produce no figures, and coverage says so");
  const empty = buildPaceReport([], DEFAULT_PACE, [], { from: 0, to: NOW });
  ok(empty.coverage.confidence === "none" && empty.events.length === 0, "empty period: no figures");
}

// ================= F2 — phase 2: provenance, sources, facility identity, TV lifetime, scoring stats =================
{
  // ---- provenance: never label an estimate as measured ----
  const tee = NOW - 60 * MIN;
  const prog = { h: { "1": { c: tee + 16 * MIN }, "2": { c: tee + 33 * MIN }, "3": { c: tee + 50 * MIN } } };
  const est = computePace([G({ thru: 3, teeAt: tee })], NOW).groups[0];
  ok(est.basis === "estimated" && est.prov.pace === "est-position" && est.prov.position === "est-position" && est.prov.start === "scheduled", `estimated group: pace + position labelled estimated (${JSON.stringify(est.prov)})`);
  const meas = computePace([G({ thru: 3, teeAt: tee, prog })], NOW).groups[0];
  ok(meas.prov.pace === "score-time" && meas.prov.position === "est-position", "score stamps: pace from score submission times; position still an estimate without GPS");
  const app = computePace([G({ thru: 3, gpsHole: 4, teeAt: tee, prog })], NOW).groups[0];
  ok(app.prov.position === "app-hole" && app.posSource === "gps", "validated GPS hole is labelled device-reported app hole, not a geofenced measurement");
  ok(PROV_LABEL["est-wait"].startsWith("Estimated") && PROV_LABEL["est-position"].startsWith("Estimated") && !/measured/i.test(PROV_LABEL["app-hole"]), "provenance labels: estimates say Estimated; the app hole is never called measured");
  // TV marks estimates
  const tvp = tvPayload([est, { ...meas, key: "EVT:2" }].map((g, i) => ({ ...g, key: `EVT:${i + 1}`, status: "behind", deltaMin: 12 })), [], { "EVT:1": 301, "EVT:2": 302 }, "C", DEFAULT_PACE, NOW);
  ok(tvp.rows.find((r) => r.no === 301).est === true && tvp.rows.find((r) => r.no === 302).est === false, "TV row flags the estimated pace figure (est) and not the score-time one");
  ok(tvp.rows.every((r) => r.kind === "Outing"), "TV row carries only the generic event type");
  // Confirmed wording names its evidence
  const conf = computePace([
    G({ groupId: "1", thru: 5, gpsHole: 6, teeAt: NOW - 120 * MIN, prog: { h: { "5": { c: NOW - 3 * MIN }, "4": { c: NOW - 20 * MIN } } } }),
    G({ groupId: "2", thru: 5, gpsHole: 6, teeAt: NOW - 110 * MIN }),
  ], NOW);
  const bt = conf.bottlenecks[0] ? bottleneckText(conf.bottlenecks[0], (k) => k) : "";
  ok(!/\(measured\)/.test(bt) && (/^Confirmed: .*score submission times/.test(bt) || /^Likely cause|queued/.test(bt)), `bottleneck wording names score submission times, never "(measured)" (${bt.slice(0, 90)})`);

  // ---- missing GPS timestamps are never fresh ----
  ok(!isFreshFix({ ts: undefined }, NOW) && !isFreshFix({ ts: 0 }, NOW) && !isFreshFix({ ts: "abc" }, NOW) && !isFreshFix(null, NOW) && !isFreshFix({}, NOW), "fix without a usable time is never fresh");
  ok(fixAgeMs({ ts: 0 }, NOW) === null && fixAgeMs({ ts: NOW - 5000 }, NOW) === 5000, "fix age is null (not 0) without a time");
  ok(isFreshFix({ ts: NOW - 10000 }, NOW) && !isFreshFix({ ts: NOW - 50000 }, NOW) && !isFreshFix({ ts: NOW + 60000 }, NOW), "fresh window 45 s; far-future fix not fresh");
  const fr = fieldGroupRows({ code: "NT", state: { course: [{ num: 1, par: 4 }], players: [{ id: "a", group: "1" }] }, positions: { a: { lat: 1, lng: 1, hole: 1, acc: 5 } } });
  ok(fr[0].gps === null, "field adapter: a stored fix with no time is not the group's latest fix");
  ok(groupActivity({ code: "NT", state: { players: [{ id: "a", group: "1" }] }, positions: { a: { hole: 1 } } }, "1", NOW) === 0, "a fix with no time is not activity either");

  // ---- tracking numbers follow activity (long events, delays, suspension, exhaustion) ----
  const H = 3600000;
  let reg = assignTracking({}, [{ k: "LONG:1", act: NOW }], NOW).reg;
  const n0 = reg["LONG:1"].n;
  // a 3-day event: the group is active every 10 h; boards polled only now and then
  let t = NOW, keep = true;
  for (let i = 1; i <= 7; i++) { t += 10 * H; const r = assignTracking(reg, [{ k: "LONG:1", act: t - H }], t); reg = r.reg; keep = keep && r.map["LONG:1"] === n0; }
  ok(keep && t - NOW >= 70 * H, "an active group in a 70-hour event keeps its number");
  // nobody polled for 37 h but the group kept playing (activity from its own stamps): still the same number
  const r37 = assignTracking(reg, [{ k: "LONG:1", act: t + 37 * H - 5 * MIN }], t + 37 * H);
  ok(r37.map["LONG:1"] === n0, "activity is merged before expiry: no renumbering after an unpolled 37 h stretch");
  // suspension overnight (14 h of no activity): same number on resumption
  const s1 = assignTracking(r37.reg, [{ k: "LONG:1", act: t + 37 * H }], t + 37 * H + 14 * H);
  ok(s1.map["LONG:1"] === n0, "a 14-hour weather suspension keeps the number");
  // inactive for > 36 h: released, and an idle key is not given a fresh number
  const gone = assignTracking(s1.reg, [{ k: "LONG:1", act: t + 37 * H }], t + 37 * H + 37 * H);
  ok(!gone.reg["LONG:1"] && gone.map["LONG:1"] == null, "36 h after the last activity the number is released and the idle group is off the board");
  // delays: a tee-time delay changes nothing (activity, not schedule, drives the lifetime)
  const dl = assignTracking({}, [{ k: "D:1", act: NOW }, { k: "D:2", act: NOW }], NOW);
  const dl2 = assignTracking(dl.reg, [{ k: "D:1", act: NOW + 3 * H }, { k: "D:2", act: NOW + 3 * H }], NOW + 3 * H);
  ok(dl2.map["D:1"] === dl.map["D:1"] && dl2.map["D:2"] === dl.map["D:2"], "a 3-hour delay keeps both numbers");
  // exhaustion: 898 live groups use every 3-digit number; the 899th goes to 4 digits; when old groups go idle the pool refills
  const many = Array.from({ length: 898 }, (_, i) => ({ k: `X:${i}`, act: NOW }));
  const ex = assignTracking({}, many, NOW, () => 0.5);
  ok(new Set(Object.values(ex.map)).size === 898 && Math.max(...Object.values(ex.map)) === 998, "898 concurrent groups: every 3-digit number, no collision");
  const ex2 = assignTracking(ex.reg, [...many, { k: "X:new", act: NOW }], NOW + MIN, () => 0.5);
  ok(ex2.map["X:new"] === 1000 && Object.keys(ex2.map).length === 899 && many.every((m) => ex2.map[m.k] === ex.map[m.k]), "registry exhaustion: the next group gets 1000, nobody is renumbered");
  const ex3 = assignTracking(ex2.reg, [{ k: "Y:1", act: NOW + 40 * H }], NOW + 40 * H, () => 0.5);
  ok(ex3.map["Y:1"] >= 101 && ex3.map["Y:1"] <= 998 && Object.keys(ex3.reg).length === 1, "after the field goes idle the 3-digit pool is free again");
  // groupActivity / tvKeys
  const rnd = { code: "TK", startsAt: NOW + 50 * H, state: { players: [{ id: "a", group: "1" }, { id: "b", group: "2" }] }, progress: { "1": { h: { "1": { c: NOW - 2 * H } }, upd: NOW - 2 * H } }, positions: {} };
  const ks = tvKeys([rnd], NOW);
  ok(ks.length === 1 && ks[0].k === "TK:1" && ks[0].act === NOW - 2 * H, "tvKeys: only groups with activity in the window (an event 50 h away is not yet on the board)");
  ok(tvKeys([{ ...rnd, startsAt: NOW + 2 * H }], NOW).length === 2, "an event starting within the window puts its groups on the board");

  // ---- stable facility identity ----
  const R = (code, lat, lng, name) => ({ code, state: { lat, lng, courseName: name, course: [{ num: 1, par: 4 }], players: [] } });
  const fx = resolveFacilities([R("A1", 43.0, -89.0, "Riverside GC"), R("A2", 43.002, -89.002, "Riverside"), R("B1", 43.1, -89.0, "Hilltop"), { code: "C1", state: { courseName: "Riverside Golf Club", course: [] } }, { code: "D1", state: {} }]);
  ok(fx[0].facility === fx[1].facility && fx[0].facility === fx[3].facility, "rounds 300 m apart and a coordinate-less round with the same course name share one facility");
  ok(fx[2].facility !== fx[0].facility && fx[4].facility === "code:D1", "a course 11 km away is a different facility; a round with nothing to match stays on its own");
  const fx2 = resolveFacilities([R("A2", 43.002, -89.002, "Riverside"), R("A1", 43.0, -89.0, "Riverside GC")]);
  ok(fx2[0].facility === fx[0].facility, "facility key is stable regardless of round order");
  // computeField spaces two events on one facility against each other even with differing coordinates
  const ev = (code, lat, startsAt, thru) => ({ code, startsAt, state: { lat, lng: -89, course: PARS.map((par, i) => ({ num: i + 1, par })), players: [{ id: code + "p", group: "1" }], scores: { [code + "p"]: Object.fromEntries(Array.from({ length: thru }, (_, i) => [i + 1, 4])) } } });
  const cf = computeField([ev("EV1", 43.0, NOW - 100 * MIN, 5), ev("EV2", 43.003, NOW - 90 * MIN, 5)], DEFAULT_PACE, NOW);
  ok(cf.groups.find((g) => g.key === "EV2:1").ahead?.key === "EV1:1", "groups from two events on the same course (coordinates 330 m apart) are spaced against each other");

  // ---- Ryder Cup adapter ----
  const cup = { name: "Club Cup", createdAt: NOW - H, defaultCourseId: "cs1", courses: { cs1: { id: "cs1", name: "Riverside", lat: 43, lng: -89, holes: PARS.slice(0, 9).map((par, i) => ({ num: 10 + i, par, si: i + 1 })) } },
    sessions: [{ id: "s1", name: "Fourballs" }, { id: "s2", name: "Foursomes" }],
    matches: [
      { id: "m1", sessionId: "s1", format: "fourball", sideA: ["a1", "a2"], sideB: ["b1", "b2"], scores: { a1: [4, 5, 3, null, null, null, null, null, null], a2: [5, 5, 4, null, null, null, null, null, null], b1: [4, 4, 3, null, null, null, null, null, null], b2: [4, 6, 3, null, null, null, null, null, null] } },
      { id: "m2", sessionId: "s2", format: "foursomes", sideA: ["a1", "a2"], sideB: ["b1", "b2"], scores: { A: [4, 4, null, null, null, null, null, null, null], B: [5, 4, null, null, null, null, null, null, null] } },
    ] };
  const cr = cupFieldRounds(cup, { m1: { h: { "1": { c: NOW - 30 * MIN }, "3": { c: NOW - 5 * MIN } }, upd: NOW - 5 * MIN } }, "CUPX");
  ok(cr.length === 2 && cr.every((r) => r.src === "cup" && r.paceOnly), "Cup: one shared round per session, labelled Ryder Cup");
  const cg = fieldGroupRows(cr[0]);
  ok(cg.length === 1 && cg[0].key === "CUPX:m1" && cg[0].thru === 3 && cg[0].label === "Match 1", `Cup match is a group (thru ${cg[0]?.thru}, ${cg[0]?.label})`);
  ok(cr[0].progress.m1.h["10"] && cr[0].progress.m1.h["12"] && !cr[0].progress.m1.h["1"], "Cup progression (hole position) is mapped onto the course's real hole numbers");
  ok(cr[1].state.cupTeamBall.m2 === true && cr[0].state.cupTeamBall.m1 === false, "foursomes flagged team-ball");
  // ---- pace-only view of a shared round ----
  const po = paceOnlyState({ name: "Sam's Saturday", courseName: "Riverside", lat: 43, lng: -89, course: [{ num: 1, par: 4 }, { num: 2, par: 3 }], groupNames: { "1": "The Smiths" }, players: [{ id: "x9", name: "Sam Smith", group: "1", hcp: 8 }], scores: { x9: { 1: 5 } } });
  const pj = JSON.stringify(po);
  ok(!/Sam|Smith|Saturday|x9|hcp/.test(pj) && po.scores.g1["1"] === 0 && fieldGroupRows({ code: "Q", state: po })[0].thru === 1, "pace-only view: no names, ids, group names or scores; thru still correct");

  // ---- reports: facility-scoped holes, sources, provenance ----
  const mkR = (code, src, lat, name) => {
    const startsAt = NOW - 86400000, players = [], progress = {}, scores = {};
    for (let gi = 0; gi < 3; gi++) {
      const tee = startsAt + gi * 10 * MIN; const h = {}; let tt = tee;
      for (let n = 1; n <= 9; n++) { tt += mins[n - 1] * MIN + gi * 1000; h[String(n)] = { c: Math.round(tt) }; }
      progress[String(gi + 1)] = { h, upd: tt };
      players.push({ id: `${code}${gi}`, name: "P", group: String(gi + 1) });
      scores[`${code}${gi}`] = Object.fromEntries(PARS.slice(0, 9).map((p, i) => [i + 1, p + (i === 2 ? 1 : 0)]));
    }
    return { code, name: code, src, startsAt: src === "outing" ? startsAt : null, state: { lat, lng: -89, courseName: name, course: PARS.slice(0, 9).map((par, i) => ({ num: i + 1, par })), players, scores }, progress };
  };
  const rp = buildPaceReport([mkR("O1", "outing", 43, "North"), mkR("L1", "league", 43.0005, "North"), mkR("O2", "outing", 44, "South")], DEFAULT_PACE, [], { from: 0, to: NOW });
  ok(rp.facilities.length === 2 && rp.holes.filter((h) => h.num === 2).length === 2 && new Set(rp.holes.filter((h) => h.num === 2).map((h) => h.facility)).size === 2, "two courses of one club: hole 2 reported once per course, never merged");
  ok(rp.coverage.bySource.map((b) => b.src).join(",") === "outing,league" && rp.events.find((e) => e.code === "L1").srcLabel === "League", "coverage and events carry their source");
  ok(rp.provenance.waiting === "est-wait" && [].concat(rp.provenance.roundTimes).includes("score-time") && !JSON.stringify(rp.provenance).includes("gps") && [].concat(rp.provenance.playing).includes("est-wait"), "report provenance: waiting is estimated; times are score submission times; playing is never measured (WS-F)");
  ok(rp.nine.n === 6 && rp.rounds.n === 0, "nine-hole rounds are timed by themselves, never in the eighteen-hole figure (P18A); round time only for groups with a known start (the league round has no tee time)");

  // ---- scoring statistics: eligible individual cards only ----
  const st9 = (code, extra) => ({ code, src: "outing", state: { lat: 43, lng: -89, courseName: "North", course: PARS.slice(0, 9).map((par, i) => ({ num: i + 1, par })), players: [], scores: {}, ...extra } });
  const card = (bump = 0) => Object.fromEntries(PARS.slice(0, 9).map((p, i) => [i + 1, p + (i === 0 ? bump : 0)]));
  const ind = st9("IND", { players: [{ id: "a", group: "1" }, { id: "b", group: "1" }, { id: "c", group: "2" }, { id: "d", group: "2" }], scores: { a: card(1), b: card(0), c: card(2), d: { 1: 9 } } });
  const scr = st9("SCR", { teamMode: "scramble", players: [{ id: "s", group: "1" }], scores: { s: card(-3) } });
  const tsc = st9("TSC", { players: [{ id: "t", group: "1" }], scores: { t: card(-3) }, teamScores: { "1": { 1: 3 } } });
  const ss = buildScoringStats([ind, scr, tsc, ...cr]);
  const north = ss.holes.filter((h) => h.facility === ss.facilities[0].facility);
  const h1 = north.find((h) => h.num === 1);
  ok(h1 && h1.n === 3 && h1.avg === 5 && h1.vsPar === 1, `hole 1: 3 eligible cards averaging +1 (scramble, team-score and partial cards excluded) (${JSON.stringify(h1)})`);
  ok(h1.dist.par === 0.33 && h1.dist.bogey === 0.33 && h1.dist.doublePlus === 0.33, "score distribution per hole");
  ok(ss.facilities[0].avgVsPar18 === 2 && ss.facilities[0].cards === 3, `average to par per 18 from complete cards (${ss.facilities[0].avgVsPar18})`);
  ok(ss.holes.filter((h) => h.num >= 10).length === 0, "Cup cards with under half the holes (and every foursomes card) are not eligible");
  const cupFull = { ...cup, matches: [{ ...cup.matches[0], scores: Object.fromEntries(["a1", "a2", "b1", "b2"].map((p) => [p, [4, 4, 3, 5, 4, 4, 3, 4, 5]])) }, cup.matches[1]] };
  const ssc = buildScoringStats(cupFieldRounds(cupFull, {}, "CUPX")).holes;
  ok(ssc.length === 9 && ssc.every((h) => h.n === 4 && h.vsPar === 0), "Cup fourball individual balls are eligible cards (4 per hole); foursomes never");
  ok(!JSON.stringify(ss).match(/"a"|"b"|"c"|IND/), "scoring output carries no player ids or event codes");
  const nines = (name) => [4, 4, 3, 5, 4, 4, 3, 4, 5].map((par) => ({ par, nine: name }));
  const combo = (code, a, b) => ({ code, src: "outing", state: { lat: 43, lng: -89, courseName: "Tri", course: [...nines(a), ...nines(b)].map((h, i) => ({ ...h, num: i + 1 })), players: [{ id: "p1" }, { id: "p2" }, { id: "p3" }], scores: { p1: Object.fromEntries([...Array(18)].map((_, i) => [i + 1, 5])), p2: Object.fromEntries([...Array(18)].map((_, i) => [i + 1, 5])), p3: Object.fromEntries([...Array(18)].map((_, i) => [i + 1, 5])) } } });
  const cs = buildScoringStats([combo("RW", "Red", "White"), combo("WB", "White", "Blue")]);
  const w1 = cs.holes.find((h) => h.pid === "White:1");
  ok(w1 && w1.n === 6 && cs.holes.filter((h) => h.pid.startsWith("Red")).every((h) => h.n === 3), "27-hole combos: the shared nine's holes pool across combos by physical id; other nines stay separate");
}

console.log(`F course intelligence (unit): ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
