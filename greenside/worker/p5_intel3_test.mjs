// WS-F — course intelligence phase 3 unit tests (pure modules): physical-observation provenance (ranger
// sightings), confirmation needs a position seen on course, provenance vocabulary never calls score timing
// measured, per-section sample counts + confidence in reports (distributions, bottlenecks, ranger
// effectiveness, scoring), and tracking-number robustness (long events, suspensions, registry exhaustion,
// withdrawal tombstones, serialized concurrent callers).
// Build + run from greenside/:
//   npx esbuild worker/_intel_entry.ts --bundle --format=esm --outfile=intel_bundle.mjs
//   node worker/p5_intel3_test.mjs
import {
  DEFAULT_PACE, holeMinutes, computePace, bottleneckText, assignTracking, tvPayload, TV_KEEP_MS, OBS_FRESH_MS,
  PROV_LABEL, PROV_TAG, PROV_ORDER, computeField, buildPaceReport, buildScoringStats, confOf, CONF_RULES,
} from "../intel_bundle.mjs";

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const NOW = Date.UTC(2026, 11, 16, 18, 0, 0), MIN = 60000, H = 3600000;
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 4, 5, 4, 4, 3, 4, 5];
const mins = holeMinutes(PARS, 255);
const G = (over) => { const g = { eventCode: "EVT", groupId: "1", courseKey: "C1", pars: PARS, thru: 0, gpsHole: 0, done: false, teeAt: null, startHole: 1, ...over }; return { key: `${g.eventCode}:${g.groupId}`, label: `Group ${g.groupId}`, ...g }; };
console.log("WS-F — course intelligence phase 3 (unit)");

// ---------------- provenance vocabulary ----------------
{
  ok(PROV_LABEL.observed && /staff/i.test(PROV_LABEL.observed) && PROV_TAG.observed === "Staff sighting", "a physical observation has its own provenance (staff sighting)");
  ok(!/measured/i.test(PROV_LABEL["score-time"]) && !/measured/i.test(PROV_TAG["score-time"]), "score-entry timing is never labelled measured");
  ok(!/measured/i.test(PROV_LABEL["app-hole"]) && /device/i.test(PROV_LABEL["app-hole"]), "the app hole is device-reported, not measured");
  ok(/Estimated/.test(PROV_LABEL["est-position"]) && /Estimated/.test(PROV_LABEL["est-wait"]), "estimates say Estimated");
  ok(["observed", "gps", "app-hole", "score-time", "est-position", "est-wait", "scheduled"].every((p) => PROV_ORDER.includes(p) && PROV_TAG[p]), "legend covers every provenance with a short tag");
  ok(new Set(Object.values(PROV_TAG)).size === Object.values(PROV_TAG).length, "tags are distinct");
}

// ---------------- staff sightings as the position ----------------
{
  const tee = NOW - 60 * MIN;
  const p = (seen, over = {}) => computePace([G({ thru: 3, teeAt: tee, seen, ...over })], NOW).groups[0];
  const a = p({ hole: 5, at: NOW - 4 * MIN });
  ok(a.curHole === 5 && a.posSource === "observed" && a.prov.position === "observed", `fresh sighting positions the group (hole ${a.curHole}, ${a.prov.position})`);
  const stale = p({ hole: 5, at: NOW - OBS_FRESH_MS - MIN });
  ok(stale.curHole === 4 && stale.prov.position === "est-position", "a sighting older than 15 min is not the position");
  const behind = p({ hole: 2, at: NOW - 2 * MIN });
  ok(behind.curHole === 4 && behind.posSource === "score", "a sighting behind the scorecard is stale, not used");
  const far = p({ hole: 12, at: NOW - 2 * MIN });
  ok(far.curHole === 4 && far.posSource === "score", "a sighting far ahead of the scorecard is not used");
  const offRoute = p({ hole: 40, at: NOW - 2 * MIN });
  ok(offRoute.posSource === "score", "a hole not on the route is not used");
  const fut = p({ hole: 5, at: NOW + 10 * MIN });
  ok(fut.posSource === "score", "a future-dated sighting is not used");
  const prior = p({ hole: 5, at: tee - 3 * H });
  ok(prior.posSource === "score", "a sighting from before the tee window (a previous round) is not used");
  const gps = p({ hole: 5, at: NOW - 2 * MIN }, { gpsHole: 6 });
  ok(gps.curHole === 6 && gps.prov.position === "app-hole", "a validated app hole wins over an older sighting");
  const notStarted = computePace([G({ thru: 0, teeAt: NOW - 5 * MIN, seen: { hole: 1, at: NOW - MIN } })], NOW).groups[0];
  ok(notStarted.status !== "notstarted" && notStarted.curHole === 1 && notStarted.prov.position === "observed", "a sighting on the first tee marks the group started");
  // computeField threads sightings keyed code:group
  const rnd = { code: "OUT", startsAt: tee, state: { lat: 43, lng: -89, course: PARS.map((par, i) => ({ num: i + 1, par })), players: [{ id: "x", group: "1" }], scores: { x: { 1: 4, 2: 4, 3: 3 } } }, positions: {} };
  const f = computeField([rnd], DEFAULT_PACE, NOW, { "OUT:1": { hole: 5, at: NOW - MIN } });
  ok(f.groups[0].curHole === 5 && f.groups[0].prov.position === "observed", "field adapter applies the sighting for that group");
  ok(computeField([rnd], DEFAULT_PACE, NOW).groups[0].prov.position === "est-position", "without a sighting the position stays estimated");
  // TV: a sighting changes the hole, never adds fields
  const t = tvPayload([a], [], { "EVT:1": 512 }, "Club", DEFAULT_PACE, NOW);
  ok(t.rows[0].hole === 5 && Object.keys(t.rows[0]).sort().join() === "est,hole,kind,no,pace,status,thru", "TV row shape unchanged with a sighting");
}

// ---------------- confirmation needs a position seen on course ----------------
{
  const tee = NOW - 130 * MIN;
  const prog1 = { h: Object.fromEntries([1, 2, 3, 4, 5, 6].map((h) => [String(h), { c: tee + h * 18 * MIN }])) };
  const run = (front) => computePace([G({ groupId: "1", thru: 6, teeAt: tee, prog: prog1, ...front }), G({ groupId: "2", thru: 6, gpsHole: 7, teeAt: tee + 10 * MIN })], NOW);
  const scoreOnly = run({});
  const bn = scoreOnly.bottlenecks[0];
  ok(bn && bn.causeKey === "EVT:1" && bn.confidence === "suspected" && bn.causeBasis === "measured", `score times alone: likely cause, not confirmed (${bn?.confidence})`);
  const txt = bottleneckText(bn, (k) => k);
  ok(/^Likely cause: .*From score submission times, position not seen on course; confirm on course\./.test(txt), `wording names the score-time basis and asks to confirm (${txt})`);
  const sighted = run({ seen: { hole: 7, at: NOW - 3 * MIN } });
  ok(sighted.bottlenecks[0]?.confidence === "confirmed" && sighted.bottlenecks[0].causeSeen === "observed", "score times + staff sighting: confirmed");
  ok(/^Confirmed: .*score submission times and a staff sighting/.test(bottleneckText(sighted.bottlenecks[0], (k) => k)), "confirmed wording names the staff sighting");
  const app = run({ gpsHole: 7 });
  ok(app.bottlenecks[0]?.confidence === "confirmed" && /the hole open in the app/.test(bottleneckText(app.bottlenecks[0], (k) => k)), "score times + app hole: confirmed, naming the app hole");
  const est = computePace([G({ groupId: "1", thru: 6, teeAt: tee }), G({ groupId: "2", thru: 6, gpsHole: 7, teeAt: tee + 10 * MIN })], NOW);
  if (est.bottlenecks[0]?.causeKey) ok(/Estimated from/.test(bottleneckText(est.bottlenecks[0], (k) => k)) && est.bottlenecks[0].confidence === "suspected", "no score times: estimated wording");
  else ok(true, "no cause without evidence");
}

// ---------------- reports: sample counts + confidence everywhere ----------------
{
  ok(confOf(0, 3, 8) === "none" && confOf(2, 3, 8) === "low" && confOf(3, 3, 8) === "partial" && confOf(8, 3, 8) === "good", "confidence ladder: none / low / partial / good");
  const course = PARS.map((par, i) => ({ num: i + 1, par }));
  const mk = (code, day, delays, nG = 3) => {
    const startsAt = NOW - day * 86400000; const progress = {}; const players = []; const scores = {};
    for (let gi = 0; gi < nG; gi++) {
      const tee = startsAt + gi * 10 * MIN; const h = {}; let t = tee + MIN;
      for (let n = 1; n <= 18; n++) {
        t += (mins[n - 1] + (n === 7 ? delays[gi] || 0 : 0)) * MIN;
        const front = gi > 0 ? progress[String(gi)].h[String(n)].c : 0;
        t = Math.max(t, front + 2 * MIN);
        h[String(n)] = { c: Math.round(t) };
      }
      progress[String(gi + 1)] = { h };
      for (let k = 0; k < 2; k++) { const id = `${code}${gi}${k}`; players.push({ id, name: "", group: String(gi + 1) }); scores[id] = Object.fromEntries(course.map((c) => [c.num, c.par + ((gi + k + c.num) % 3 === 0 ? 1 : 0)])); }
    }
    return { code, name: `Outing ${code}`, startsAt, state: { lat: 43, lng: -89, courseName: "Test Links", course, players, scores }, progress };
  };
  const rs = [mk("AAA", 3, [12]), mk("BBB", 2, [12]), mk("CCC", 1, [12])];
  const contact = (r, g, n) => ({ code: r.code, group: g, action: "contacted", at: r.progress[g].h[String(n)].c + 30000, by: "x" });
  const audit = [contact(rs[0], "1", 9), contact(rs[1], "1", 9), { code: "ZZZ", group: "1", action: "contacted", at: NOW - H, by: "x" }, { code: "AAA", group: "2", action: "seen", hole: 5, at: NOW - 2 * 86400000, by: "x" }];
  const rep = buildPaceReport(rs, DEFAULT_PACE, audit, { from: NOW - 30 * 86400000, to: NOW });
  ok(rep.rounds.n === 9 && rep.rounds.conf === "partial", `round times: n=${rep.rounds.n}, ${rep.rounds.conf}`);
  { // staff send a group off and see it finish: a round time without one phone in the group; a start taken back counts for nothing; a late start is not play
    const quiet = { ...rs[0], code: "QQQ", progress: {}, state: { ...rs[0].state, scores: {} } }, at = quiet.startsAt, row = (group, action, min) => ({ code: "QQQ", group, action, at: at + min * MIN, by: "x" });
    const q = buildPaceReport([quiet], DEFAULT_PACE, [row("1", "out", 12), row("1", "in", 252), row("2", "out", 20), row("2", "notout", 21), row("2", "in", 262), row("3", "out", 30)], { from: 0, to: NOW });
    ok(q.rounds.n === 1 && q.rounds.medianMin === 240, `staff's start and finish are a round time (${q.rounds.n}, ${q.rounds.medianMin})`);
    ok(buildPaceReport([quiet], DEFAULT_PACE, [], { from: 0, to: NOW }).rounds.n === 0, "without them there is none");
  }
  ok(rep.playWait.n === 9 && ["partial", "good", "low"].includes(rep.playWait.conf), "waiting: sample count and confidence");
  ok(rep.spacing.n > 40 && rep.spacing.conf === "good", `spacing: n=${rep.spacing.n} good`);
  const h7 = rep.holes.find((h) => h.num === 7);
  ok(h7.n === 9 && h7.conf === "good" && h7.p25 != null && h7.p75 >= h7.p25 && h7.waitN === 9, `hole distribution: middle half and confidence (${JSON.stringify(h7)})`);
  const bn7 = rep.bottlenecks.find((b) => b.num === 7);
  ok(bn7 && bn7.recurring && bn7.events === 3 && ["partial", "good"].includes(bn7.conf), `recurring bottleneck has a confidence (${JSON.stringify(bn7)})`);
  const one = buildPaceReport([mk("DDD", 1, [85], 14)], DEFAULT_PACE, [], { from: NOW - 30 * 86400000, to: NOW });
  const bnOne = one.bottlenecks.find((b) => b.num === 7);
  ok(bnOne && bnOne.events === 1 && bnOne.waits >= CONF_RULES.bottleneck[1] && bnOne.conf === "partial", `a bottleneck from one event stays indicative however many waits (${bnOne?.waits} waits, ${bnOne?.conf})`);
  ok(rep.ranger.contacts === 2 && rep.ranger.evaluated === 2 && rep.ranger.notEvaluable === 0 && rep.ranger.conf === "low", `ranger effectiveness: only contacts with groups of this report (P18A), evaluated, confidence low (${JSON.stringify(rep.ranger)})`);
  ok(rep.ranger.sightings === 1 && [].concat(rep.provenance.ranger).includes("observed"), "ranger section counts sightings and labels them observed");
  ok([].concat(rep.provenance.playing).includes("est-wait") && rep.provenance.waiting === "est-wait" && rep.provenance.bottlenecks === "est-wait", "playing, waiting and bottlenecks are labelled as estimates");
  ok(!JSON.stringify(rep.provenance).includes("gps"), "no figure is labelled a measured GPS observation");
  // scoring
  const sc = buildScoringStats(rs);
  const f = sc.facilities[0];
  ok(f.cards === 18 && f.conf === "partial", `scoring: card count + confidence per course (${f.cards}, ${f.conf})`);
  ok(sc.holes.every((h) => h.n === 18 && h.conf === "partial"), "scoring: every hole carries its card count + confidence");
  const few = buildScoringStats([mk("EEE", 1, [], 1)]);
  ok(few.holes.every((h) => h.suppressed && h.conf === "none"), "scoring: fewer than 3 cards is withheld with confidence none");
  const empty = buildPaceReport([], DEFAULT_PACE, [], { from: 0, to: NOW });
  ok(empty.rounds.conf === "none" && empty.spacing.conf === "none" && empty.ranger.conf === "none" && empty.playWait.conf === "none", "empty period: every section says none");
}

// ---------------- tracking numbers: long events, suspensions, exhaustion, tombstones, concurrency ----------------
{
  let rng = 7; const rand = () => { rng = (rng * 16807) % 2147483647; return rng / 2147483647; };
  // a 5-day event: the group plays a few holes each day (activity daily); the board is polled only twice a day
  let reg = {}; const n0 = assignTracking(reg, [{ k: "LONG:1", act: NOW }], NOW, rand); reg = n0.reg;
  let stable = true;
  for (let d = 1; d <= 5; d++) {
    const t = NOW + d * 24 * H;
    const x = assignTracking(reg, [{ k: "LONG:1", act: t - 2 * H }, { k: `DAY${d}:1`, act: t }], t, rand); reg = x.reg;
    if (x.map["LONG:1"] !== n0.map["LONG:1"]) stable = false;
  }
  ok(stable, "a 5-day event: an active group keeps its number every day");
  // suspension: a 30-hour weather suspension (no activity, no polls), then play resumes
  const t30 = NOW + 5 * 24 * H + 30 * H;
  const sus = assignTracking(reg, [{ k: "LONG:1", act: t30 }], t30, rand);
  ok(sus.map["LONG:1"] === n0.map["LONG:1"], "a 30-hour suspension keeps the number");
  // 37 h idle: released, the group is off the board; a returning group gets a fresh number
  const t37 = t30 + 37 * H;
  const gone = assignTracking(sus.reg, [], t37, rand);
  ok(!gone.reg["LONG:1"], "37 h idle after the last activity: released");
  // exhaustion: 898 live groups use every 3-digit number; overflow continues at 1000, 1001; nobody is renumbered
  const many = Array.from({ length: 898 }, (_, i) => ({ k: `M${i}:1`, act: NOW }));
  const ex = assignTracking({}, many, NOW, rand);
  const ex2 = assignTracking(ex.reg, [...many, { k: "X:1", act: NOW }, { k: "X:2", act: NOW }], NOW + MIN, rand);
  ok(ex2.map["X:1"] === 1000 && ex2.map["X:2"] === 1001 && many.every((m) => ex2.map[m.k] === ex.map[m.k]), "registry exhaustion: overflow at 1000, 1001; no renumbering");
  // when part of the pool frees up (idle groups expire), new groups go back to 3 digits; live 4-digit groups keep theirs
  const later = NOW + TV_KEEP_MS + 2 * H;
  const ex3 = assignTracking(ex2.reg, [{ k: "X:1", act: later }, { k: "Y:1", act: later }], later, rand);
  ok(ex3.map["X:1"] === 1000 && ex3.map["Y:1"] >= 101 && ex3.map["Y:1"] <= 998, "after expiry a new group gets a 3-digit number; a live 4-digit group keeps its number");
  // withdrawal tombstone: the number stays reserved (not reused) until it expires, with no link to the round
  const base = assignTracking({}, [{ k: "SHR:—", act: NOW }], NOW, rand);
  const tomb = { ["~wd:abc"]: base.reg["SHR:—"] };
  const fill = assignTracking(tomb, Array.from({ length: 897 }, (_, i) => ({ k: `F${i}:1`, act: NOW })), NOW, rand);
  ok(!Object.values(fill.map).includes(base.map["SHR:—"]), "a withdrawn group's number is not handed out while its tombstone is live");
  const tombLater = assignTracking(fill.reg, [], NOW + TV_KEEP_MS + MIN, rand);
  ok(!tombLater.reg["~wd:abc"], "the tombstone expires on the normal 36 h schedule");
  // concurrency: the Organization DO serializes requests, so overlapping callers apply one after another
  let shared = {}; const seen = {};
  let dup = false;
  for (let c = 0; c < 12; c++) {
    const keys = Array.from({ length: 15 }, (_, i) => ({ k: `C${(c * 5 + i) % 40}:1`, act: NOW }));
    const out = assignTracking(shared, keys, NOW + c, rand); shared = out.reg;
    for (const [k, n] of Object.entries(out.map)) { if (seen[k] != null && seen[k] !== n) dup = true; seen[k] = n; }
  }
  const vals = Object.values(seen);
  ok(!dup && new Set(vals).size === vals.length, `overlapping callers: one number per group, never two groups per number (${vals.length} groups)`);
}

console.log(`WS-F course intelligence (unit): ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
