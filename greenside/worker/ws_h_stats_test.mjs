// WS-H — personal stats pipeline (pure). Fairway hit / left / right / missed-side-unknown with par-4/5
// recorded denominators; par 3s and unrecorded holes never counted; team-ball never in individual stats;
// one record per played round across History, Stats and the handicap inputs — including a round that is
// BOTH an everyday round and league-linked; filters. Bundle: pstats_bundle.mjs (built by run_all_tests.sh).
import * as S from "../pstats_bundle.mjs";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const PARS = [4, 4, 3, 5, 4, 3, 4, 5, 4];
const course = PARS.map((par, i) => ({ num: i + 1, par }));
const sc = (a) => Object.fromEntries(a.map((v, i) => [i + 1, v]));

// --- fairwayTally: the rule ---
{
  const st = { 1: { fir: true }, 2: { fir: false, fwMiss: "L" }, 3: { fir: true }, 4: { fir: false, fwMiss: "R" }, 5: { fir: false }, 7: { fir: "L" } };
  const t = S.fairwayTally(course, sc([4, 4, 3, 5, 4, 3, 4, 5, 4]), st);
  ok(t.hit === 1 && t.left === 2 && t.right === 1 && t.miss === 1, `hit/left/right/miss = 1/2/1/1 (got ${t.hit}/${t.left}/${t.right}/${t.miss}) — wire "L" echo tolerated`);
  ok(t.opps === 5, "opportunities = par 4/5 holes with a recorded result only (5)");
  ok(t.unrecorded === 2, "scored par 4/5 holes without a result are UNRECORDED (holes 8, 9), not misses");
  ok(t.par3 === 2, "par 3s are excluded even when a fir value is present");
  const u = S.fairwayTally(course, sc([4, 4, 3, 5, 4, 3, 4, 5, 4]), {});
  ok(u.opps === 0 && u.unrecorded === 7 && u.miss === 0, "nothing recorded → 0 opportunities, 7 unrecorded, 0 misses");
  const unplayed = S.fairwayTally(course, {}, {});
  ok(unplayed.unrecorded === 0, "unplayed holes are not 'unrecorded' fairways");
  const noPar = S.fairwayTally([{ num: 1, par: null }], { 1: 5 }, { 1: { fir: true } });
  ok(noPar.opps === 0, "unknown par is never a fairway opportunity");
  // Same wire semantics as the server: applyFirWire(false) clears fwMiss → missed, side unknown.
  const cell = { fir: false, fwMiss: "L" }; S.applyFirWire(cell, false);
  ok(S.fairwayOf(cell) === "miss" && S.fairwayTally([{ num: 1, par: 4 }], { 1: 5 }, { 1: cell }).miss === 1, "fir=false with no fwMiss reads as a recorded miss, direction unknown");
  // Cup's holeStats agrees with personal Stats on hit/attempt counts.
  const hs = S.holeStats(course, [4, 4, 3, 5, 4, 3, 4, 5, 4], { 0: { fir: true }, 1: { fir: false, fwMiss: "L" }, 2: { fir: true }, 3: { fir: "R" } });
  ok(hs.fwHit === 1 && hs.fwAtt === 3, `Cup holeStats uses the same rule (1 of 3, par 3 excluded; got ${hs.fwHit}/${hs.fwAtt})`);
}

// --- identity: everyday round that is ALSO league-linked ---
const now = 1_800_000_000_000, DAY = 86400000;
const local = { code: "RX", me: "p1", courseName: "Wanaki", course, scores: { p1: sc([4, 5, 3, 5, 4, 3, 6, 5, 4]) }, stats: { p1: { 1: { fir: true }, 2: { fir: false } } },
  source: "casual", env: "prod", eventId: "-", endedAt: now - 5 * DAY, savedAt: now - 5 * DAY };
const league = { ...local, source: "league", eventId: "LG", associations: ["LG"], rev: now - 4 * DAY, lifecycle: "finalized" };
const other = { ...local, code: "RY", courseName: "Blackwolf", source: "import", teamMode: "individual", endedAt: now - 40 * DAY, savedAt: now - 40 * DAY };
const third = { ...local, code: "RZ", source: "tournament", rev: now - DAY, lifecycle: "finalized", endedAt: now - DAY };
const scram = { ...local, code: "RS", teamMode: "scramble", stats: { p1: Object.fromEntries(PARS.map((_, i) => [i + 1, { fir: true }])) } };
const foursomes = { ...scram, code: "RF", teamMode: "foursomes" };
const list = [local, other, third, scram, foursomes, league];   // the same played round stored twice (local + league copy)

const dd = S.dedupeRecords(list);
ok(dd.length === 5, `dedupeRecords: 6 stored → 5 records (got ${dd.length})`);
ok(dd[0].source === "league" && dd[0].rev, "the authoritative league-linked copy wins, in the first occurrence's slot (order preserved)");
ok(S.dedupeRecords([league, local])[0] === league, "authority wins regardless of storage order");
ok(S.mergeRecords([local], [league]).length === 1, "mergeRecords (sync) agrees: one record");
ok(S.historyForDisplay(list).filter((r) => r.code === "RX").length === 1, "History shows the round ONCE");
const elig = S.eligibleForIndividualStats(list);
ok(elig.length === 3 && !elig.some((r) => r.teamMode === "scramble" || r.teamMode === "foursomes"), "individual stats: 3 rounds; scramble + foursomes (team ball) never enter");
ok(elig.filter((r) => r.code === "RX").length === 1, "Stats counts the everyday+league round ONCE");
const hcpIn = S.eligibleForHandicapInput(list);
ok(hcpIn.length === 3 && hcpIn.filter((r) => r.code === "RX").length === 1, "handicap inputs: the round contributes ONE differential");
ok(S.roundDiffs(hcpIn).length === 3, "roundDiffs: 3 differentials, not 4");
ok(S.eligibleForGrossStats(list).filter((r) => r.code === "RX").length === 1, "gross personal bests count it once");
// Different participants on the same round stay distinct (a shared device scoring two golfers is not a duplicate).
ok(S.dedupeRecords([local, { ...local, me: "p2" }]).length === 2, "same round, different participant → 2 records");

// --- metrics + filters ---
const rms = elig.map(S.roundMetrics).filter(Boolean);
ok(rms.length === 3 && rms.every((r) => r.fw && typeof r.fw.opps === "number"), "roundMetrics carries a fairway tally per round");
const ex = rms.find((r) => r.code === "RX");
ok(ex.source === "league" && ex.fw.hit === 1 && ex.fw.miss === 1 && ex.fw.unrecorded === 5, "league copy: 1 hit, 1 side-unknown miss, 5 unrecorded");
const F = (f) => S.filterRounds(rms, { ...S.DEFAULT_FILTER, ...f }, now).map((r) => r.code).sort().join(",");
ok(F({}) === "RX,RY,RZ", "no filter → all eligible");
ok(F({ range: "30" }) === "RX,RZ", "last 30 days drops the 40-day-old import");
ok(F({ kind: "import" }) === "RY", "format filter: imported");
ok(F({ kind: "league" }) === "RX", "format filter: league (the league-linked everyday round)");
const wan = rms.find((r) => r.code === "RZ").courseKey; ok(F({ kind: "tournament", course: wan }) === "RZ" && F({ kind: "league", course: wan }) === "" && F({ course: "Wanaki" }) === "", "format + course combine; a bare name is not a course (P16)");
ok(F({ course: "Nowhere" }) === "", "unknown course → empty (UI shows a clear-filters state)");
const o = S.filterOptions(rms);
ok(o.kinds.join(",") === "import,league,tournament" && o.courses.length === 3 && o.courses[0].label === "Blackwolf" && o.courses.slice(1).every((c) => /^Wanaki \(/.test(c.label) && c.rounds === 1) && o.courses[1].label !== o.courses[2].label, `filter options only offer values that have data; two rounds that only say "Wanaki" are two (P16) (${o.courses.map((c) => c.label)})`);
// P11 — canonical course identity: catalog ids resolved through merges group as ONE course; two different courses
// sharing a name stay apart; a round without an id joins the one catalog course played under its name AND its town (P16 review: never by name alone).
{ const mk = (code, courseId, courseName, courseWhere = "") => ({ ...rms[0], id: code, code, courseName, courseWhere, courseKey: S.courseKeyOf({ courseId, courseName, courseWhere }) });
  const xs = [mk("A1", "c_aaaa1", "Legend at Brandybrook"), mk("A2", "c_bbbb2", "The Legends of Brandybrook", "Wales, WI"), mk("A3", null, "The Legends of Brandybrook", "Wales, WI"),
    mk("A4", null, "The Legends of Brandybrook"), mk("A5", null, "The Legends of Brandybrook", "Dover, OH"),
    mk("M1", "c_mmm01", "Merrill Hills"), mk("M2", "c_mmm02", "Merrill Hills")];
  ok(S.catalogIdsOf(xs).sort().join(",") === "c_aaaa1,c_bbbb2,c_mmm01,c_mmm02", "catalog ids of the rounds are collected for one canonical lookup");
  const cx = S.canonicalizeCourses(xs, { c_aaaa1: "c_bbbb2", c_bbbb2: "c_bbbb2", c_mmm01: "c_mmm01", c_mmm02: "c_mmm02" });
  const oc = S.filterOptions(cx).courses;
  const bb = oc.find((c) => c.key === "c:c_bbbb2");
  ok(oc.filter((c) => /Brandybrook/.test(c.label)).length === 3 && new Set(oc.map((c) => c.label)).size === oc.length && bb.rounds === 3, `a merged course is ONE course (both ids and the round of its name and town); the name alone, or in another town, is not: ${JSON.stringify(oc.map((c) => [c.label, c.rounds]))}`);
  ok(S.filterRounds(cx, { ...S.DEFAULT_FILTER, course: bb.key }, now).map((r) => r.code).sort().join(",") === "A1,A2,A3", "filtering by that course returns all three rounds");
  ok(oc.filter((c) => /^Merrill Hills/.test(c.label)).length === 2 && new Set(oc.filter((c) => /^Merrill Hills/.test(c.label)).map((c) => c.label)).size === 2, "two different catalog courses with the same name stay apart, labelled distinctly");
  ok(S.courseKeyOf({ courseName: "Wanaki", courseWhere: "Menomonee Falls" }) !== S.courseKeyOf({ courseName: "Wanaki", courseWhere: "Elsewhere" }), "name-only identity includes the town"); }
ok(S.isFiltered({ ...S.DEFAULT_FILTER }) === false && S.isFiltered({ ...S.DEFAULT_FILTER, course: "x" }) === true, "isFiltered");
ok(S.pct(0, 0) === null && S.pct(0, 5) === 0 && S.pct(3, 4) === 75, "pct: no denominator → null (shown as no data), real 0/5 → 0%");

console.log(`\nWS-H personal stats pipeline: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
